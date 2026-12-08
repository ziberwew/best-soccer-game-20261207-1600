// match.js — the match itself: clock, halves, goals, restarts, extra time
// and penalties, plus every player action (pass, through-ball, shot,
// tackle) and the switching of the controlled Lantern. Pure logic: no
// canvas, no DOM, no sound — stepMatch returns the sounds to play, so the
// headless simulation imports this file and plays a whole match in Node.

import { CANVAS_W, GOAL_MOUTH, MATCH, PITCH, TUNING } from './config.js';
import { clamp, dist, mulberry32 } from './random.js';
import { buildSquads, formationSpot } from './teams.js';
import { createCrowd, celebrateGoal, updateCrowd } from './crowd.js';
import { createWind, refreshWindAtHalfTime, updateWind } from './wind.js';
import { aiPlayerTick, attackDir, attackGoalX, choosePassTarget, controlledTarget, ownGoalX } from './ai.js';
import { TEAM_TALKS, applyAwayTalk, currentMaxSpeed, nudgeMomentum, passError, staminaTick } from './tactics.js';
import { goalMouthBottom, goalMouthTop, looseBall, stepBall, stepPlayer, separatePlayers, tryTrapBall } from './physics.js';
import { aimPenalty, aimSetPiece, setupRestart, shootPenalty, startShootout, stepShootout, takeSetPiece } from './setpieces.js';

export function createMatch(seed = 1) {
  const rng = mulberry32(seed);
  const state = {
    seed,
    rng,
    time: 0, // real seconds elapsed (drives crowd + fog)
    clock: 0, // game minutes 0..90 (+ extra time to 105)
    half: 1,
    extraTime: false,
    phase: 'restart', // restart | play | goal | halftime | fulltime | pens
    phaseT: 0,
    score: { home: 0, away: 0 },
    squads: buildSquads(),
    ball: { x: PITCH.x + PITCH.w / 2, y: PITCH.y + PITCH.h / 2, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, owner: null, lastTouch: 'home', lastTouchPlayer: null, shotId: null, deflectedByKeeper: false, lastAction: null, lastSetPieceKind: null },
    wind: createWind(rng),
    crowd: createCrowd(seed),
    momentum: 0,
    controlled: null,
    manualSwitchT: -99, // when the player last pressed Q; the switch sticks 1.5s
    restart: null,
    setPiece: null,
    pens: null,
    talk: { home: null, away: null },
    talkPicked: { home: null, away: null }, // the talk chosen at half-time, kept after the modifiers end
    pressBoost: { home: 0, away: 0 },
    throughBoost: { home: 1, away: 1 },
    lineDrop: { home: 0, away: 0 },
    staminaDrain: { home: 1, away: 1 },
    staminaRegen: { home: 1, away: 1 },
    pressing: { home: false, away: false },
    pressActiveUntil: { home: -1, away: -1 }, // the press counts as active for 2s after release — a recovery it caused is still its recovery
    stats: {
      shots: { home: 0, away: 0 },
      onTarget: { home: 0, away: 0 },
      possession: { home: 0, away: 0 },
      passes: { home: 0, away: 0 },
      passesOk: { home: 0, away: 0 },
      tackles: { home: 0, away: 0 },
      corners: { home: 0, away: 0 },
      fouls: { home: 0, away: 0 },
      recoveries: { home: 0, away: 0 }, // possession regains in the attacking third
      pressRecoveries: { home: 0, away: 0 }, // the subset won while team-pressing
    },
    recoveryLog: [], // {team, minute} — the balance test counts chances after a recovery from this
    events: [],
    toast: null,
    fx: [],
    winner: null,
    motm: null,
    lastPass: null, // {player, at} for assists
    pendingPass: null,
    pendingShot: null,
    shotCharge: null, // {player, power} while the player holds shoot
    tackle: null, // {player, t, resolved} active lunge window
    looseTimer: 0,
    sounds: [],
    autoPickT: 0,
    // Evidence, not decoration: every shot is logged with the conditions
    // that shaped it (shooter stamina, distance, aim error, gust), and the
    // stamina cost of pressing is traced across the match (lowest stamina,
    // seconds spent tired, seconds the press was actually held). The
    // balance test reads these — the end screen never has to guess.
    shotLog: [], // {team, stamina, dist, err, dev, onTarget, gust}
    pressSeconds: { home: 0, away: 0 },
    staminaTrace: { min: { home: 100, away: 100 }, tiredSeconds: { home: 0, away: 0 } },
    lastKick: null, // {kind, power, curl, drift, at} — the set piece just taken
  };
  placeKickoff(state, 'home');
  state.controlled = state.squads.home[3]; // Gull, the central midfielder
  return state;
}

function placeKickoff(state, team) {
  // Formation spots, ball dead centre, kick-off team takes it.
  for (const side of ['home', 'away']) {
    const dir = attackDir(state, side);
    for (const p of state.squads[side]) {
      const spot = formationSpot(p, dir === 1, PITCH);
      p.x = spot.x;
      p.y = spot.y;
      p.vx = 0;
      p.vy = 0;
      p.targetX = spot.x;
      p.targetY = spot.y;
      p.decideAt = 0;
    }
  }
  looseBall(state);
  state.ball.x = PITCH.x + PITCH.w / 2;
  state.ball.y = PITCH.y + PITCH.h / 2;
  state.ball.z = 0;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  state.ball.lastTouch = team;
  state.restart = { kind: 'kickoff', team, timer: 1.2, taken: false, taker: state.squads[team][6] };
  state.setPiece = null;
  state.phase = 'restart';
  state.phaseT = 0;
  // The kick-off taker stands over the ball.
  const taker = state.squads[team][6];
  taker.x = state.ball.x - (attackDir(state, team) === 1 ? 22 : -22);
  taker.y = state.ball.y;
}

export function setToast(state, text, life = 2.2) {
  state.toast = { text, t: 0, life };
}

function addEvent(state, type, data) {
  state.events.push({ type, minute: state.clock, ...data });
}

// Resolve the shot whose ball is still flying: goal, saved (keeper parry
// or catch), blocked (a defender traps it), or miss (it crosses a line
// wide of the goal). A shot whose flight never ends (full-time blows
// while it flies) stays 'open' — the audit counts resolved shots only.
// "On target" here is the RESULT, not the aim: a shot counts as on target
// when it scores or is saved. A blocked shot is NOT counted: a defender
// trapping the ball does not prove the ball was heading into the mouth —
// the aim alone cannot say that after wind and spin have bent the flight.
// A shot aimed inside the mouth but bent wide by wind or spin is a miss,
// and the end screen must not call it on target.
function resolveShot(state, outcome) {
  const ball = state.ball;
  if (ball.shotId == null) return;
  const rec = state.shotLog[ball.shotId];
  if (rec && rec.outcome === 'open') {
    rec.outcome = outcome;
    if (outcome === 'goal' || outcome === 'saved') {
      state.stats.onTarget[rec.team] += 1;
    }
  }
  ball.shotId = null;
}

// Goals scored in the second half of normal time — period 2 only. A
// golden goal in extra time is period 'et', not a second-half goal: the
// end screen's "2nd half" line must not claim it.
export function secondHalfGoals(state) {
  let home = 0;
  let away = 0;
  for (const e of state.events) {
    if (e.type === 'goal' && e.period === 2) {
      if (e.team === 'home') home++;
      else away++;
    }
  }
  return { home, away };
}

// ---- player actions ----

function executePass(state, player, through) {
  const ball = state.ball;
  if (ball.owner !== player) return false;
  const aimAngle = state.aimAngle !== undefined ? state.aimAngle : 0;
  const target = choosePassTarget(state, player, aimAngle, through);
  if (!target) return false;
  const speed = (through ? TUNING.throughSpeed : TUNING.passSpeed) * (through ? state.throughBoost[player.team] : 1);
  const err = passError(player, state.wind);
  const a = Math.atan2(target.leadY - player.y, target.leadX - player.x) + (state.rng() - 0.5) * 2 * err;
  ball.owner = null;
  player.hasBall = false;
  ball.x = player.x;
  ball.y = player.y;
  ball.vx = Math.cos(a) * speed;
  ball.vy = Math.sin(a) * speed;
  ball.vz = through ? 90 : 30;
  ball.lastTouch = player.team;
  ball.lastTouchPlayer = player;
  ball.lastAction = 'pass';
  player.passes += 1;
  state.stats.passes[player.team] += 1;
  state.lastPass = { player, at: state.clock };
  state.pendingReceiver = target.mate;
  return true;
}

export function executeShot(state, player, power) {
  const ball = state.ball;
  if (ball.owner !== player) return false;
  const gx = attackGoalX(state, player.team);
  const cy = PITCH.y + PITCH.h / 2;
  // The player aims with his movement keys; the AI picks a corner. Tired
  // legs and a gust can pull a shot wide: the aim strays by the same error
  // that strays a pass, and the window is wider than the mouth — a wild
  // shot misses the goal instead of always finding the target.
  const err = passError(player, state.wind);
  const aimOffset = player === state.controlled ? (state.aimY ?? 0) : (state.rng() - 0.5) * 110;
  const dev = (state.rng() - 0.5) * 2 * err * 300;
  const aimY = clamp(cy + aimOffset + dev, cy - GOAL_MOUTH / 2 - 40, cy + GOAL_MOUTH / 2 + 40);
  const speed = TUNING.shotSpeed * (0.62 + 0.5 * power);
  const a = Math.atan2(aimY - player.y, gx - player.x);
  ball.owner = null;
  player.hasBall = false;
  ball.x = player.x;
  ball.y = player.y;
  ball.vx = Math.cos(a) * speed;
  ball.vy = Math.sin(a) * speed;
  ball.vz = 60 + power * 100; // the shot rises — but stays under the bar
  ball.spin = (state.rng() - 0.5) * 60;
  ball.lastTouch = player.team;
  ball.lastTouchPlayer = player;
  ball.lastAction = 'shot';
  player.shots += 1;
  state.stats.shots[player.team] += 1;
  const onTarget = aimY > goalMouthTop() && aimY < goalMouthBottom();
  // Log the shot with the conditions that shaped it: shooter stamina,
  // distance, the aim error that applied, the deviation it produced, and
  // whether a gust was blowing. This is the record the balance test uses
  // to prove — or disprove — that tired legs and gusts cost accuracy.
  // `aim` is the aim offset from the mouth's centre (0 = dead centre,
  // ±55 = a corner); `outcome` is filled in when the ball's flight ends
  // (goal / saved / blocked / miss) so the audit can link each shot to
  // what actually happened to it, not just where it was aimed. `onTarget`
  // is the AIM diagnostic (was the aim inside the mouth); the stats table
  // counts the RESULT instead — resolveShot adds to stats.onTarget only
  // for goal / saved. A blocked shot is not on-target by aim alone.
  // `period` is the half the shot was taken in ('et' for extra time), so second-half counts never
  // borrow a shot from another period.
  state.shotLog.push({
    team: player.team,
    stamina: Math.round(player.stamina),
    dist: Math.round(Math.hypot(gx - player.x, cy - player.y)),
    aim: Math.round(aimOffset),
    err: Math.round(err * 1000) / 1000,
    dev: Math.round(dev),
    onTarget,
    gust: state.wind.gust > 0,
    minute: Math.round(state.clock * 10) / 10,
    period: state.extraTime ? 'et' : state.half,
    outcome: 'open',
  });
  ball.shotId = state.shotLog.length - 1;
  ball.deflectedByKeeper = false;
  // The keeper reads the shot: he dives at the corner he guesses, and
  // guesses right about two times in three — a wrong guess leaves the
  // corner open, a right one still has to get there in time.
  if (onTarget) {
    const keeper = state.squads[player.team === 'home' ? 'away' : 'home'][0];
    const cy = PITCH.y + PITCH.h / 2;
    const readsIt = state.rng() < 0.72;
    keeper.diveY = readsIt ? aimY : cy - (aimY - cy);
    keeper.diveUntil = state.time + 0.5;
  }
  state.sounds.push('kick');
  return true;
}

function executeTackle(state, player) {
  const ball = state.ball;
  if (!ball.owner || ball.owner.team === player.team) return false;
  if (ball.owner.role === 'GK') return false; // never tackle a keeper holding the ball
  if (state.time - player.tackleAt < TUNING.tackleCooldown) return false;
  player.tackleAt = state.time;
  state.tackle = { player, t: 0, resolved: false };
  // Lunge toward the carrier.
  const a = Math.atan2(ball.owner.y - player.y, ball.owner.x - player.x);
  player.vx = Math.cos(a) * 420;
  player.vy = Math.sin(a) * 420;
  return true;
}

function resolveTackle(state) {
  const t = state.tackle;
  if (!t || t.resolved) return;
  const carrier = state.ball.owner;
  if (!carrier || carrier.team === t.player.team) {
    t.resolved = true;
    return;
  }
  const d = dist(t.player.x, t.player.y, carrier.x, carrier.y);
  if (d > TUNING.tackleRange + 14) return; // still closing in
  t.resolved = true;
  const winP = TUNING.tackleWinBase + (t.player.stamina - carrier.stamina) / 400;
  if (state.rng() < winP) {
    // Won it: the ball spills loose UP-FIELD, away from the tackler's own
    // goal — never back toward it, or every tackle in the box is an own goal.
    // And away from the goal mouth: a spill aimed straight at the carrier
    // in front of goal used to run in untouched (41 of 335 goals in the
    // balance audit were tackle spills, not shots). The spill keeps its
    // up-field direction but bends hard toward the touchline on the
    // carrier's side, so a won tackle starts an attack up the wing
    // instead of scoring by accident.
    const ball = state.ball;
    ball.owner = null;
    carrier.hasBall = false;
    const ownX = (t.player.team === 'home') === (state.half === 1) ? PITCH.x : PITCH.x + PITCH.w;
    const cy = PITCH.y + PITCH.h / 2;
    const a = Math.atan2(carrier.y - cy, carrier.x - ownX) + (state.rng() - 0.5) * 0.7 + (carrier.y < cy ? -0.9 : 0.9);
    ball.vx = Math.cos(a) * 150;
    ball.vy = Math.sin(a) * 150;
    ball.lastTouch = t.player.team;
    ball.lastTouchPlayer = t.player;
    ball.lastAction = 'tackle';
    t.player.tackles += 1;
    state.stats.tackles[t.player.team] += 1;
    countRecovery(state, t.player);
    setToast(state, `${t.player.name} wins it back!`);
  } else if (state.rng() < 0.14) {
    // Late challenge: a foul, and a free kick for the other side.
    state.stats.fouls[t.player.team] += 1;
    setToast(state, `Foul by ${t.player.name} — free kick`);
    state.sounds.push('whistle');
    setupRestart(state, 'free-kick', carrier.team, { x: carrier.x, y: carrier.y });
  } else {
    // Beaten: the tackler stumbles and the carrier bursts past.
    t.player.stamina = Math.max(0, t.player.stamina - 8);
  }
}

// ---- goals, restarts, clock ----

function onGoal(state, scoringTeam) {
  const scorer = state.ball.lastTouchPlayer;
  const scorerPlayer = scorer && scorer.team === scoringTeam ? scorer : nearestAttacker(state, scoringTeam);
  state.score[scoringTeam] += 1;
  if (scorerPlayer) {
    scorerPlayer.goals += 1;
    const lp = state.lastPass;
    if (lp && lp.player !== scorerPlayer && lp.player.team === scoringTeam && state.clock - lp.at < 5) {
      lp.player.assists += 1;
    }
  }
  nudgeMomentum(state, scoringTeam, 35);
  celebrateGoal(state.crowd, scoringTeam, state.rng);
  setToast(state, `GOAL! ${scoringTeam === 'home' ? 'HARBOUR LIGHTS' : 'TIDEBREAK'} — ${state.score.home}-${state.score.away}`, 2.6);
  // Every goal carries its source, so the audit can reconcile ALL goals,
  // not just the ones that came from a shot: a set piece taken straight
  // at goal, a defender's pass back, a tackle spill, or a pass that runs
  // in are goals too, and each must be countable. The shot link is
  // captured before resolveShot clears it.
  const shotId = state.ball.shotId;
  const lastAction = state.ball.lastAction;
  const lastTouch = state.ball.lastTouch;
  let source = 'loose-ball';
  if (shotId != null) source = 'shot';
  else if (lastAction === 'set-piece') source = `set-piece:${state.ball.lastSetPieceKind || 'free-kick'}`;
  else if (lastAction === 'tackle') source = 'tackle-spill';
  else if (lastAction === 'pass' || lastAction === 'restart-pass') source = lastTouch === scoringTeam ? 'pass' : 'own-goal';
  addEvent(state, 'goal', { team: scoringTeam, scorer: scorerPlayer ? scorerPlayer.name : '?', period: state.extraTime ? 'et' : state.half, source, shotId: shotId ?? null });
  // The shot that produced this goal is resolved as one: the audit can
  // link every shot to its outcome.
  resolveShot(state, 'goal');
  state.sounds.push('cheer');
  state.phase = 'goal';
  state.phaseT = 0;
  looseBall(state);
}

// A possession regain in the attacking third: the ball was last touched
// by the opponent and this team now has it (trap or tackle win). Counted
// only in the third nearest the goal this team attacks — a regain there
// is a chance in the making, and the press is judged on it.
function countRecovery(state, player) {
  const gx = attackGoalX(state, player.team);
  const attackingRight = gx > PITCH.x + PITCH.w / 2;
  const inThird = attackingRight ? player.x > PITCH.x + PITCH.w * 2 / 3 : player.x < PITCH.x + PITCH.w / 3;
  if (!inThird) return;
  state.stats.recoveries[player.team] += 1;
  // A recovery counts as a press recovery if the team was pressing when
  // it happened — or within 2 seconds after, while the press was still
  // forcing the turnover. The press flag itself drops the moment the ball
  // goes loose, so without the window the press would never be credited
  // for the recovery it caused.
  if (state.pressing[player.team] || state.time <= state.pressActiveUntil[player.team]) state.stats.pressRecoveries[player.team] += 1;
  state.recoveryLog.push({ team: player.team, minute: state.clock });
}

function nearestAttacker(state, team) {
  let best = null;
  let bestD = Infinity;
  for (const p of state.squads[team]) {
    const d = dist(p.x, p.y, state.ball.x, state.ball.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

function checkOutOfBounds(state) {
  const ball = state.ball;
  if (ball.owner) return;
  // Touchlines: throw-in to the other side of the last touch.
  if (ball.y < PITCH.y - 2 || ball.y > PITCH.y + PITCH.h + 2) {
    resolveShot(state, ball.deflectedByKeeper ? 'saved' : 'miss');
    const team = ball.lastTouch === 'home' ? 'away' : 'home';
    setupRestart(state, 'throw-in', team, {
      x: clamp(ball.x, PITCH.x + 30, PITCH.x + PITCH.w - 30),
      y: ball.y < PITCH.y ? PITCH.y + 4 : PITCH.y + PITCH.h - 4,
    });
    return;
  }
  // Goal lines outside the mouth: corner or goal kick.
  if (ball.x < PITCH.x - 4 || ball.x > PITCH.x + PITCH.w + 4) {
    resolveShot(state, ball.deflectedByKeeper ? 'saved' : 'miss');
    const leftSide = ball.x < PITCH.x;
    const defending = leftSide
      ? (attackDir(state, 'home') === 1 ? 'home' : 'away')
      : (attackDir(state, 'home') === 1 ? 'away' : 'home');
    const attacking = defending === 'home' ? 'away' : 'home';
    if (ball.lastTouch === attacking) {
      setupRestart(state, 'goal-kick', defending, {
        x: leftSide ? PITCH.x + 60 : PITCH.x + PITCH.w - 60,
        y: PITCH.y + PITCH.h / 2 + (ball.y < PITCH.y + PITCH.h / 2 ? -60 : 60),
      });
    } else {
      state.stats.corners[attacking] += 1;
      setupRestart(state, 'corner', attacking, {
        x: leftSide ? PITCH.x + 8 : PITCH.x + PITCH.w - 8,
        y: ball.y < PITCH.y + PITCH.h / 2 ? PITCH.y + 8 : PITCH.y + PITCH.h - 8,
      });
    }
  }
}

function clockEnd(state) {
  if (state.half === 1) {
    state.phase = 'halftime';
    state.phaseT = 0;
    state.autoPickT = 0;
    state.sounds.push('whistle');
    setToast(state, 'Half-time — pick your team talk', 3);
    return;
  }
  if (state.extraTime) {
    if (state.clock >= 105) {
      startShootout(state);
      setToast(state, 'Full-time after extra time — penalties!', 3);
    }
    return;
  }
  if (state.score.home === state.score.away) {
    state.extraTime = true;
    // The team-talk cards promise "all 2nd half" — extra time is not the
    // second half, so their modifiers end here and the slate is clean.
    // Fresh Legs already happened (stamina is a value, not a modifier, and
    // it stays capped at 100); only the ongoing modifiers are cleared.
    state.pressBoost = { home: 0, away: 0 };
    state.throughBoost = { home: 1, away: 1 };
    state.lineDrop = { home: 0, away: 0 };
    state.staminaDrain = { home: 1, away: 1 };
    state.staminaRegen = { home: 1, away: 1 };
    state.talk = { home: null, away: null };
    setToast(state, 'Level at 90 — golden-goal extra time! Talk modifiers end.', 3);
    state.sounds.push('whistle');
    return;
  }
  endMatch(state);
}

function endMatch(state) {
  state.phase = 'fulltime';
  state.phaseT = 0;
  state.winner = state.score.home > state.score.away ? 'home' : state.score.home < state.score.away ? 'away' : 'draw';
  computeMotm(state);
  state.sounds.push('whistle-long');
}

function computeMotm(state) {
  let best = null;
  let bestScore = -Infinity;
  for (const side of ['home', 'away']) {
    for (const p of state.squads[side]) {
      const s = p.goals * 3 + p.assists * 2 + p.tackles * 0.4 + p.passesOk * 0.05 + p.shots * 0.2;
      if (s > bestScore) {
        bestScore = s;
        best = p;
      }
    }
  }
  state.motm = best;
}

// ---- the step ----

// Which half-time talk card a click lands on, or null. The cards are drawn
// in render.js (300 wide, 150 tall, 24 apart, top at y 260, centred); this
// mirrors that layout exactly, so a click can only pick the card it hits.
export function halftimeCardAt(mx, my) {
  const cw = 300;
  const ch = 150;
  const gap = 24;
  const y = 260;
  const x0 = CANVAS_W / 2 - (cw * 3 + gap * 2) / 2;
  if (my < y || my > y + ch) return null;
  const i = Math.floor((mx - x0) / (cw + gap));
  if (i < 0 || i > 2) return null;
  const x = x0 + i * (cw + gap);
  return mx >= x && mx <= x + cw ? i : null;
}

export function stepMatch(state, input, dt) {
  state.sounds = [];
  state.time += dt;
  if (state.toast) {
    state.toast.t += dt;
    if (state.toast.t > state.toast.life) state.toast = null;
  }
  for (const f of state.fx) f.t += dt;
  state.fx = state.fx.filter((f) => f.t < f.life);
  updateCrowd(state.crowd, dt);
  if (input.pauseToggle) {
    state.paused = !state.paused;
    return state.sounds;
  }
  if (state.paused) return state.sounds;

  if (state.phase === 'fulltime') return state.sounds;

  if (state.phase === 'halftime') {
    state.autoPickT += dt;
    // A click on a card picks it — the same choice a 1/2/3 key makes. The
    // cards are drawn in render.js (300x150, gap 24, y 260); this mirrors
    // that layout, so a click that lands on a card can only pick that card.
    const clicked = input.mouseClicked && input.mouse ? halftimeCardAt(input.mouse.x, input.mouse.y) : null;
    const choice = input.choice ?? clicked ?? (state.autoPickT > 15 ? 1 : null);
    if (choice !== null && choice !== undefined) {
      // Choice 3 is the harness baseline: NO home talk (no modifier), so
      // the balance test can measure each talk against a neutral second
      // half. The player never sees it — the UI offers only three cards
      // (choice 0/1/2). The away side still takes its random talk, drawn
      // from the same RNG point, so it is identical across all talks on
      // the same seed.
      const homeTalkId = choice === 3 ? 'none' : TEAM_TALKS[choice].id;
      if (choice !== 3) TEAM_TALKS[choice].apply(state);
      else state.talk.home = 'none';
      const awayTalk = applyAwayTalk(state);
      state.talkPicked = { home: homeTalkId, away: awayTalk.id };
      state.half = 2;
      refreshWindAtHalfTime(state.wind, state.rng);
      state.clock = 45;
      setToast(state, `Tidebreak switch to "${awayTalk.title}" — the wind holds off the sea, now at your back`, 3);
      placeKickoff(state, 'away');
    }
    return state.sounds;
  }

  if (state.phase === 'pens') {
    stepBall(state, dt);
    const winner = stepShootout(state, dt);
    if (winner) {
      state.winner = winner;
      computeMotm(state);
      state.sounds.push('whistle-long');
    }
    if (input.mouseClicked) {
      // A click during 'aim' shoots; clicks are consumed by main.js.
      shootPenalty(state);
    }
    if (input.mouse) aimPenalty(state, input.mouse.y);
    return state.sounds;
  }

  if (state.phase === 'goal') {
    state.phaseT += dt;
    stepBall(state, dt);
    if (state.phaseT > 2.6) {
      if (state.extraTime) {
        endMatch(state); // golden goal ends it
      } else {
        // The conceding team kicks off: the last touch was the scorer's.
        placeKickoff(state, state.ball.lastTouch === 'home' ? 'away' : 'home');
      }
    }
    return state.sounds;
  }

  if (state.phase === 'restart') {
    const r = state.restart;
    r.timer -= dt;
    if (state.setPiece && input.mouse) aimSetPiece(state, input.mouse.x, input.mouse.y);
    if (state.setPiece && (input.confirm || input.passPressed)) {
      takeSetPiece(state);
      return state.sounds;
    }
    if (r.timer <= 0 && !r.taken) {
      if (r.kind === 'kickoff') {
        r.taken = true;
        // The taker taps it to a mate and play begins.
        const taker = r.taker;
        if (taker) {
          state.ball.owner = taker;
          taker.hasBall = true;
          state.ball.lastTouch = r.team;
          state.ball.lastTouchPlayer = taker;
        }
        state.phase = 'play';
      } else if (state.setPiece) {
        // takeSetPiece marks the restart taken and resumes play itself;
        // marking it here first would make it refuse and strand the match.
        takeSetPiece(state);
      } else {
        // Throw-in / goal-kick: short pass to the nearest mate.
        r.taken = true;
        const taker = r.taker;
        const mates = state.squads[r.team].filter((p) => p !== taker && p.role !== 'GK');
        let best = null;
        let bestD = Infinity;
        for (const m of mates) {
          const d = dist(m.x, m.y, state.ball.x, state.ball.y);
          if (d < bestD) {
            bestD = d;
            best = m;
          }
        }
        if (taker && best) {
          state.ball.owner = null;
          const a = Math.atan2(best.y - state.ball.y, best.x - state.ball.x);
          state.ball.vx = Math.cos(a) * 260;
          state.ball.vy = Math.sin(a) * 260;
          state.ball.vz = 40;
          state.ball.lastTouch = r.team;
          state.ball.lastAction = 'restart-pass';
          taker.passes += 1;
          state.pendingReceiver = best;
        }
        state.phase = 'play';
      }
      state.phaseT = 0;
    }
    return state.sounds;
  }

  // ---- phase 'play' ----
  state.phaseT += dt;
  state.clock += dt * MATCH.minPerSec;
  updateWind(state.wind, state.rng, dt);

  // Aim from the input: movement direction, else toward the attack goal.
  const move = input.move || { x: 0, y: 0 };
  if (move.x !== 0 || move.y !== 0) {
    state.aimAngle = Math.atan2(move.y, move.x);
    state.aimY = move.y * 55;
  } else {
    const gx = attackGoalX(state, 'home');
    state.aimAngle = Math.atan2(PITCH.y + PITCH.h / 2 - state.controlled.y, gx - state.controlled.x);
    state.aimY = 0;
  }

  // Team press (home only — the player presses F).
  state.pressing.home = !!input.press;

  // Controlled player: switch to the ball's owner when we have it, else the
  // nearest Lantern to the ball (with a margin so it never flickers). A
  // manual switch (Q) sticks for 1.5s: without the lock, the nearest-player
  // rule would snap control straight back to the player the user just
  // switched away from while the ball is loose.
  const ball = state.ball;
  if (ball.owner && ball.owner.team === 'home') {
    state.controlled = ball.owner;
  } else if (state.time - (state.manualSwitchT ?? -99) > 1.5) {
    let best = null;
    let bestD = Infinity;
    for (const p of state.squads.home) {
      if (p.role === 'GK') continue;
      const d = dist(p.x, p.y, ball.x, ball.y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best && (!state.controlled || bestD < dist(state.controlled.x, state.controlled.y, ball.x, ball.y) - 25)) {
      state.controlled = best;
    }
  }

  // Player actions on the controlled Lantern.
  const ctrl = state.controlled;
  if (input.switchPressed) {
    let best = null;
    let bestD = Infinity;
    for (const p of state.squads.home) {
      if (p.role === 'GK' || p === ctrl) continue;
      const d = dist(p.x, p.y, ball.x, ball.y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best) {
      state.controlled = best;
      state.manualSwitchT = state.time; // the switch sticks (see above)
    }
  }
  if (input.passPressed && ball.owner === ctrl) executePass(state, ctrl, false);
  if (input.throughPressed && ball.owner === ctrl) executePass(state, ctrl, true);
  if (input.tacklePressed) executeTackle(state, ctrl);
  if (input.shootHeld && ball.owner === ctrl) {
    if (!state.shotCharge) state.shotCharge = { player: ctrl, power: 0.1 };
    state.shotCharge.power = Math.min(1, state.shotCharge.power + dt / 0.8);
  }
  if (input.shootReleased && state.shotCharge) {
    executeShot(state, state.shotCharge.player, state.shotCharge.power);
    state.shotCharge = null;
  }
  if (!input.shootHeld) state.shotCharge = null;

  // Loose ball: the nearest outfielder of each side chases it. Computed
  // before the movement loop so the chaser moves exactly once per tick.
  const chasers = new Set();
  if (!ball.owner) {
    for (const side of ['home', 'away']) {
      let best = null;
      let bestD = Infinity;
      for (const p of state.squads[side]) {
        if (p.role === 'GK') continue;
        const d = dist(p.x, p.y, ball.x, ball.y);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      if (best) chasers.add(best);
    }
  }

  // Everyone moves: the controlled Lantern from input, the rest from AI.
  const allPlayers = [...state.squads.home, ...state.squads.away];
  for (const p of allPlayers) {
    const sprinting = p === ctrl && !!input.sprint && p.stamina > 1;
    const defending = ball.owner ? ball.owner.team !== p.team : true;
    const pressingNow = (p.team === 'home' ? state.pressing.home : state.pressing.away) && defending && ball.owner;
    staminaTick(p, dt, sprinting, pressingNow, state.staminaRegen[p.team]);
    p.maxSpeed = currentMaxSpeed(p, sprinting, pressingNow);
    if (p.diving) p.maxSpeed *= 2.1; // a keeper's dive is a burst, not a run
    if (p === ctrl) {
      const t = controlledTarget(p, move, PITCH);
      p.targetX = t.x;
      p.targetY = t.y;
    } else if (chasers.has(p)) {
      p.targetX = ball.x;
      p.targetY = ball.y;
    } else {
      aiPlayerTick(state, p, dt, ctrl);
    }
    stepPlayer(p, dt);
  }
  // Separate overlapping players (a few passes keep it cheap).
  for (let i = 0; i < allPlayers.length; i++) {
    for (let j = i + 1; j < allPlayers.length; j++) {
      separatePlayers(allPlayers[i], allPlayers[j]);
    }
  }

  // The ball carrier dribbles it with him.
  if (ball.owner) {
    ball.x = ball.owner.x + Math.cos(state.time * 2) * 2;
    ball.y = ball.owner.y + 16;
    ball.vx = 0;
    ball.vy = 0;
  } else {
    const result = stepBall(state, dt);
    if (result === 'goal-home' || result === 'goal-away') {
      onGoal(state, result === 'goal-home' ? 'home' : 'away');
      return state.sounds;
    }
    if (result === 'post') state.sounds.push('post');
    if (result === 'bar') state.sounds.push('post');
    // Interceptions: a defender close to a flying pass cuts it out.
    if (Math.hypot(ball.vx, ball.vy) > 200 && ball.z < 20) {
      for (const side of ['home', 'away']) {
        for (const p of state.squads[side]) {
          if (p.role === 'GK') continue;
          if (dist(p.x, p.y, ball.x, ball.y) < 24 && state.rng() < 0.5) {
            const prevTouch = ball.lastTouch;
            if (tryTrapBall(state, p)) {
              if (prevTouch !== p.team) countRecovery(state, p);
              resolveShot(state, ball.deflectedByKeeper ? 'saved' : 'blocked');
              if (state.pendingReceiver && state.pendingReceiver.team === p.team) {
                state.stats.passesOk[p.team] += 1;
                p.passesOk += 1;
              }
              state.pendingReceiver = null;
              state.sounds.push('kick');
            }
          }
        }
      }
    }
    // Anyone can trap a slow loose ball.
    for (const p of allPlayers) {
      const prevTouch = ball.lastTouch;
      if (tryTrapBall(state, p)) {
        if (prevTouch !== p.team) countRecovery(state, p);
        resolveShot(state, p.role === 'GK' || ball.deflectedByKeeper ? 'saved' : 'blocked');
        if (state.pendingReceiver === p) {
          state.stats.passesOk[p.team] += 1;
          p.passesOk += 1;
          state.pendingReceiver = null;
        }
        if (p.team === 'home') state.controlled = p;
        break;
      }
    }
  }

  // AI's pending pass / shot from the carrier.
  if (state.pendingShot && ball.owner === state.pendingShot.player) {
    const s = state.pendingShot;
    state.pendingShot = null;
    executeShot(state, s.player, s.power);
  }
  if (state.pendingPass && ball.owner === state.pendingPass.player) {
    const pp = state.pendingPass;
    state.pendingPass = null;
    state.aimAngle = Math.atan2(pp.target.leadY - pp.player.y, pp.target.leadX - pp.player.x);
    executePass(state, pp.player, pp.through);
  }

  // AI tackles: a defender close to the carrier lunges for the ball, so a
  // carrier cannot dribble through the whole team untouched. The player
  // tackles with T; the AI tackles on the same rules (see resolveTackle).
  if (!state.tackle && ball.owner) {
    const defendingSide = ball.owner.team === 'home' ? 'away' : 'home';
    for (const p of state.squads[defendingSide]) {
      if (p.role === 'GK' || p === ctrl) continue;
      if (dist(p.x, p.y, ball.owner.x, ball.owner.y) < 34 && state.time - p.tackleAt > 1.1 && state.rng() < 0.4) {
        executeTackle(state, p);
        break;
      }
    }
  }

  // Tackle resolution window.
  if (state.tackle) {
    state.tackle.t += dt;
    if (!state.tackle.resolved) resolveTackle(state);
    if (state.tackle.t > 0.6) state.tackle = null;
  }

  // Possession clock.
  if (ball.owner) state.stats.possession[ball.owner.team] += dt;

  // Stamina cost, traced live: seconds the press was actually held, the
  // lowest stamina each side reached, and seconds spent with any player
  // below the game's tired threshold (30 — the same number passError and
  // currentMaxSpeed use, where passes and shots start to stray).
  if (state.pressing.home) { state.pressSeconds.home += dt; state.pressActiveUntil.home = state.time + 2; }
  if (state.pressing.away) { state.pressSeconds.away += dt; state.pressActiveUntil.away = state.time + 2; }
  for (const team of ['home', 'away']) {
    let min = 100;
    let tired = false;
    for (const p of state.squads[team]) {
      if (p.stamina < min) min = p.stamina;
      if (p.stamina < 30) tired = true;
    }
    if (min < state.staminaTrace.min[team]) state.staminaTrace.min[team] = Math.round(min);
    if (tired) state.staminaTrace.tiredSeconds[team] += dt;
  }

  // Spin bends a curling ball while it flies.
  if (ball.z > 0 && ball.spin) {
    ball.vy += ball.spin * dt * 0.4;
    ball.spin *= Math.exp(-0.8 * dt);
  }

  checkOutOfBounds(state);
  if (state.phase !== 'play') return state.sounds;

  // Clock: half-time, full-time, extra time, golden goal.
  const limit = state.half === 1 ? 45 : state.extraTime ? 105 : 90;
  if (state.clock >= limit) clockEnd(state);
  return state.sounds;
}
