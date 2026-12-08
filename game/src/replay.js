// replay.js — the auto-player and the deterministic input replay, shared
// by the tests and the screenshot poses. The replay test replays the
// recorded script, and the end screenshot is built from a replayed
// match's real final state — so the score, the stats table and the man of
// the match on that screen are the numbers a match actually produced,
// not a posed fixture.

import { createMatch, stepMatch } from './match.js';
import { PITCH } from './config.js';

export function blankInput() {
  return {
    move: { x: 0, y: 0 }, sprint: false, press: false, shootHeld: false,
    shootReleased: false, passPressed: false, throughPressed: false,
    tacklePressed: false, switchPressed: false, pauseToggle: false,
    choice: null, confirm: false, mouse: { x: 640, y: 360 },
    mouseClicked: false, restartMatch: false,
  };
}

// The auto-player: chases the ball, passes when pressed, shoots in range,
// presses when defending, switches control on a fixed beat, picks a talk
// at half-time, takes set pieces and penalties. Its decisions are logged
// as an input script — the replay re-runs the LOG, not the player, so the
// second run cannot adapt its way to a different match.
export function makeBot(talkChoice = 1, usePress = true) {
  let charge = 0;
  let tick = 0;
  return (state) => {
    const input = blankInput();
    const ctrl = state.controlled;
    const ball = state.ball;
    tick++;
    if (!ctrl) return input;
    const goalX = state.half === 1 ? PITCH.x + PITCH.w : PITCH.x;
    const goalY = PITCH.y + PITCH.h / 2;
    if (state.phase === 'halftime') { input.choice = talkChoice; return input; }
    if (state.phase === 'pens') {
      // Aim from the tick, never from the match RNG: the bot must not
      // consume the stream the match itself draws from, or the replay
      // would diverge.
      input.mouse = { x: 640, y: goalY + (tick % 2 === 0 ? -50 : 50) };
      if (state.pens && state.pens.stage === 'aim') input.mouseClicked = true;
      return input;
    }
    if (state.phase === 'restart' && state.setPiece && state.setPiece.team === 'home') {
      input.mouse = { x: goalX, y: goalY - 40 };
      input.confirm = true;
      return input;
    }
    if (state.phase !== 'play') return input;
    const dx = ball.x - ctrl.x;
    const dy = ball.y - ctrl.y;
    const d = Math.hypot(dx, dy) || 1;
    if (ball.owner === ctrl) {
      const gd = Math.hypot(goalX - ctrl.x, goalY - ctrl.y);
      input.move = { x: (goalX - ctrl.x) / (gd || 1), y: (goalY - ctrl.y) / (gd || 1) };
      let nearest = Infinity;
      for (const opp of state.squads.away) nearest = Math.min(nearest, Math.hypot(opp.x - ctrl.x, opp.y - ctrl.y));
      if (gd < 210) {
        input.shootHeld = true;
        charge++;
        if (charge > 24) { input.shootReleased = true; charge = 0; }
      } else if (nearest < 48) {
        input.passPressed = true;
      }
    } else {
      input.move = { x: dx / d, y: dy / d };
      if (d > 200) input.sprint = true;
      if (ball.owner && ball.owner.team === 'away' && d < 40) input.tacklePressed = true;
      if (usePress && ball.owner && ball.owner.team === 'away') input.press = true;
    }
    // Switch control on a fixed beat, like a player tapping Q.
    if (tick % 900 === 450) input.switchPressed = true;
    return input;
  };
}

// Run one full match with the bot, recording the input script and an
// interaction log. Returns { state, script, log, steps }.
export function recordMatch(seed, talkChoice = 1, usePress = true) {
  const bot = makeBot(talkChoice, usePress);
  const state = createMatch(seed);
  const script = [];
  const log = {
    phases: [],
    passes: 0,
    shots: 0,
    switches: 0,
    presses: 0,
    tackles: 0,
    restarts: 0,
    talk: null,
  };
  let lastPhase = state.phase;
  let lastControlled = state.controlled;
  let steps = 0;
  while (state.phase !== 'fulltime' && steps < 40000) {
    const input = bot(state);
    script.push(input);
    if (input.passPressed) log.passes++;
    if (input.shootReleased) log.shots++;
    if (input.switchPressed) log.switches++;
    if (input.press) log.presses++;
    if (input.tacklePressed) log.tackles++;
    stepMatch(state, input, 1 / 60);
    if (state.controlled !== lastControlled) log.switches++;
    lastControlled = state.controlled;
    if (state.phase !== lastPhase) {
      log.phases.push(`${lastPhase}->${state.phase}@${state.clock.toFixed(1)}'`);
      if (state.phase === 'restart') log.restarts++;
      lastPhase = state.phase;
    }
    if (state.talk.home) log.talk = state.talk.home;
    steps++;
  }
  return { state, script, log, steps };
}

// Replay a recorded script from the same seed, with no player at all.
export function replayMatch(seed, script) {
  const state = createMatch(seed);
  let steps = 0;
  for (const input of script) {
    if (state.phase === 'fulltime') break;
    stepMatch(state, input, 1 / 60);
    steps++;
  }
  return { state, steps };
}
