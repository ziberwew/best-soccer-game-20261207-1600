// shots.js — the four scripted screenshot scenes. Each one puts the match
// in a fixed, seeded state and renders a single frame, so the screenshots
// are deterministic: the same seed always draws the same cover.
// Shot names are the screenshot file names (without extension).

import { PITCH } from './config.js';
import { createMatch, setToast } from './match.js';
import { celebrateGoal } from './crowd.js';
import { setupRestart } from './setpieces.js';
import { attackGoalX } from './ai.js';
import { recordMatch } from './replay.js';
import { predictSetPieceLanding } from './physics.js';

function midfieldBattle(state) {
  // A busy second half: 1-1, 67th minute, the ball mid-pass from Gull to
  // the winger Ferry, both teams spread across the pitch, a gust blowing.
  // The shapes mirror for the second half: home attacks the LEFT goal now,
  // so the pass runs left, toward the goal home is attacking.
  state.clock = 67.4;
  state.half = 2;
  state.score = { home: 1, away: 1 };
  state.wind.gust = true;
  state.wind.strength = 0.85;
  state.wind.speedKmh = 27;
  state.momentum = 22;
  const home = state.squads.home;
  const away = state.squads.away;
  const spots = {
    home: [
      [0.08, 0.5], [0.3, 0.2], [0.28, 0.78], [0.52, 0.52], [0.62, 0.16], [0.58, 0.84], [0.78, 0.5],
    ],
    away: [
      [0.92, 0.5], [0.7, 0.24], [0.72, 0.76], [0.5, 0.44], [0.42, 0.2], [0.46, 0.8], [0.3, 0.5],
    ],
  };
  for (const side of ['home', 'away']) {
    state.squads[side].forEach((p, i) => {
      // Second half: mirror the shape, so each side attacks the end it is
      // actually attacking after the swap.
      const [fx, fy] = spots[side][i];
      p.x = PITCH.x + (1 - fx) * PITCH.w;
      p.y = PITCH.y + fy * PITCH.h;
      p.vx = 0;
      p.vy = 0;
      p.targetX = p.x;
      p.targetY = p.y;
      p.stamina = 55 + ((i * 7) % 40);
    });
  }
  // Gull (home 8) has just released the pass; the ball flies to Ferry on
  // the overlap — toward the left goal, the one home attacks this half.
  const gull = home[3];
  const ferry = home[5];
  state.controlled = ferry;
  state.ball.owner = null;
  state.ball.x = gull.x - 60;
  state.ball.y = gull.y - 24;
  state.ball.vx = -430;
  state.ball.vy = -120;
  state.ball.vz = 30;
  state.ball.lastTouch = 'home';
  state.ball.lastTouchPlayer = gull;
  state.pendingReceiver = ferry;
  gull.passes += 1;
  setToast(state, '67:24 — Gull threads it to Ferry on the overlap', 2.2);
}

function setPieceScene(state) {
  // Free kick, 31 metres out, into a howling gust: the designer is open,
  // aim on the top corner, curl set, power high. A long flight in a gust
  // is where the wind shows: the ball bends further, the drift reads
  // bigger, and the trail curves — the moment that sells the Harbour Wind.
  // The pose is chosen from the simulated landings (predictSetPieceLanding):
  // at 320px out, power 0.8, curl -0.7, the no-wind landing and the
  // with-wind landing are 32px apart and BOTH in the goal — so the two
  // rings sit at the goal mouth, far enough apart to read on a thumbnail.
  state.clock = 34.1;
  state.half = 1;
  state.score = { home: 0, away: 0 };
  state.wind.strength = 1.0;
  state.wind.speedKmh = 34;
  state.wind.gust = true;
  const spot = { x: PITCH.x + PITCH.w - 320, y: PITCH.y + PITCH.h * 0.42 };
  setupRestart(state, 'free-kick', 'home', spot);
  const sp = state.setPiece;
  sp.aimX = attackGoalX(state, 'home');
  sp.aimY = PITCH.y + PITCH.h / 2 - 58;
  sp.curl = -0.7;
  sp.power = 0.8;
  state.controlled = state.restart.taker;
  // The wall: three Breakers between ball and goal.
  const away = state.squads.away;
  away[1].x = spot.x + 96;
  away[1].y = spot.y - 30;
  away[2].x = spot.x + 96;
  away[2].y = spot.y + 2;
  away[3].x = spot.x + 96;
  away[3].y = spot.y + 34;
  away[0].x = PITCH.x + PITCH.w - 18;
  away[0].y = PITCH.y + PITCH.h / 2 - 30;
  setToast(state, 'Free kick — Beacon over the ball, 31 metres out', 2.2);
}

function freeKickFlight(state) {
  // The same free kick, a heartbeat later: the ball has left Beacon's boot,
  // cleared the wall, and is curling toward the top corner while the keeper
  // dives for it. This is the frame that proves a shot rises and bends —
  // the designer panel is gone, the moment is the shot itself.
  setPieceScene(state);
  const sp = state.setPiece;
  const spot = { x: state.ball.x, y: state.ball.y };
  // Ball mid-flight, on the aim line past the wall: high, curling, with
  // the spin the designer set. It is already dipping (vz < 0) so it drops
  // under the bar into the top corner — a ball still rising at the line
  // would sail over it. Its shadow sits on the grass below it.
  state.ball.owner = null;
  state.ball.x = spot.x + 150;
  state.ball.y = spot.y - 9;
  state.ball.z = 34;
  state.ball.vx = 600;
  state.ball.vy = -90;
  state.ball.vz = -60;
  state.ball.spin = sp.curl * 340;
  state.ball.lastTouch = 'home';
  state.ball.lastTouchPlayer = state.restart.taker;
  // The keeper dives at the corner he guessed: off his line, stretched
  // toward the top corner the ball is curling for.
  const keeper = state.squads.away[0];
  keeper.x = PITCH.x + PITCH.w - 30;
  keeper.y = sp.aimY + 10;
  keeper.diveY = sp.aimY;
  keeper.diveUntil = state.time + 0.5;
  // Play resumes: the designer goes away, the moment stays.
  state.setPiece = null;
  state.phase = 'play';
  // The kick just taken, recorded the way takeSetPiece records it: power
  // and curl from the designer, and the two landing points predicted by
  // simulating the flight — so the summary pill AND the two rings the HUD
  // draws for a flying set piece show here too.
  const noWind = predictSetPieceLanding(spot.x, spot.y, sp.aimX, sp.aimY, sp.power, sp.curl, { ...state.wind, strength: 0, gust: false }, state.half);
  const withWind = predictSetPieceLanding(spot.x, spot.y, sp.aimX, sp.aimY, sp.power, sp.curl, state.wind, state.half);
  // Drift from the ROUNDED landing coordinates, so the pill matches the
  // rings on screen (see takeSetPiece).
  const noWindX = Math.round(noWind.x);
  const noWindY = Math.round(noWind.y);
  const windX = Math.round(withWind.x);
  const windY = Math.round(withWind.y);
  state.lastKick = {
    kind: 'free-kick',
    power: Math.round(sp.power * 100),
    curl: Math.round(sp.curl * 10) / 10,
    drift: Math.round(Math.hypot(windX - noWindX, windY - noWindY)),
    driftDx: windX - noWindX,
    driftDy: windY - noWindY,
    landing: withWind.result,
    aimX: sp.aimX,
    aimY: sp.aimY,
    noWindX,
    noWindY,
    windX,
    windY,
    at: state.time,
  };
  setToast(state, 'Free kick — Beacon curls it over the wall!', 2.6);
}

function goalScene(state) {
  // A goal just went in: Beacon wheeling away, the ball in the net, the
  // crowd wave mid-roll, a flare lit, the board reading 2-1. Second half,
  // so home attacks the LEFT goal: the ball is in the left net, found from
  // attackGoalX, not hard-coded to the right.
  midfieldBattle(state);
  state.clock = 78.2;
  state.score = { home: 2, away: 1 };
  state.momentum = 48;
  const goalX = attackGoalX(state, 'home');
  const beacon = state.squads.home[6];
  beacon.x = goalX + 150;
  beacon.y = PITCH.y + PITCH.h / 2 - 60;
  state.ball.owner = null;
  state.ball.x = goalX + 8;
  state.ball.y = PITCH.y + PITCH.h / 2 + 20;
  state.ball.z = 0;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.lastTouch = 'home';
  state.ball.lastTouchPlayer = beacon;
  beacon.goals = 2;
  celebrateGoal(state.crowd, 'home', state.rng);
  state.crowd.waveT = 0.9;
  state.phase = 'goal';
  state.phaseT = 0.7;
  setToast(state, 'GOAL! Beacon — Harbour Lights 2-1 Tidebreak', 2.6);
}

export const SHOTS = {
  '1-cover': midfieldBattle,
  '2-play': freeKickFlight,
  '3-goal': goalScene,
  // '4-end' is not a pose: it is built from a replayed match (below).
};

// The end scene's match: the CLOSEST real replay the game produces.
// recordMatch(1) (the old end) finished 19-1 — a procession, not a match.
// Across seeds 1-120 and all three talks the tightest final is seed 15
// with Push Higher: 11-5. No draw (and therefore no shootout) occurs in
// 120 seeds — the bot wins every match — so a shootout end is not a real
// replay the game can show, and the closest honest replay is this one.
// The replay test reads these constants, so the scene and its proof
// cannot drift apart.
export const END_SEED = 15;
export const END_TALK = 0; // Push Higher

// Build a fresh seeded match and pose it for the named shot.
//
// Provenance: shots 1-3 are buildShot(name, 1) — createMatch(1) posed by
// a fixed function, rendered once, never animated away from. The same seed
// always draws the same frame. The end scene is different on purpose: it
// IS a replayed match's final state (recordMatch(END_SEED, END_TALK) from
// replay.js — the same bot and script the replay test replays), so the
// score, the stats table, the talk line and the man of the match on that
// screen are the numbers a match actually produced. The replay test
// compares them exactly against a fresh replay, so the scene cannot drift
// from the simulation it claims to show.
export function buildShot(shotName, seed = 1) {
  if (shotName === '4-end') {
    const { state } = recordMatch(END_SEED, END_TALK);
    state.toast = null; // the midfield toast must not show through the overlay
    state.time = 12.5; // fixed fog + crowd phase, so the frame is stable
    return state;
  }
  const state = createMatch(seed);
  state.time = 12.5; // fixed fog + crowd phase, so the frame is stable
  const pose = SHOTS[shotName];
  if (!pose) throw new Error(`unknown shot: ${shotName}`);
  pose(state);
  return state;
}

// The order the dossier reads the screenshots in (by file name).
export const SHOT_ORDER = ['1-cover', '2-play', '3-goal', '4-end'];
