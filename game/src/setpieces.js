// setpieces.js — dead-ball moments: free kicks, corners, goal kicks,
// throw-ins and the penalty shoot-out. A set piece is a designed move, not
// a lottery: the taker aims with the mouse, bends it with curl, and charges
// power — then the ball rises and the wind bends it.

import { GOAL_MOUTH, PITCH, TUNING } from './config.js';
import { angleTo, clamp, dist } from './random.js';
import { goalMouthBottom, goalMouthTop, looseBall, predictSetPieceLanding } from './physics.js';
import { attackGoalX } from './ai.js';

const MATCH_PENS = 5; // penalty shoot-out rounds per side // penalty shoot-out rounds per side

// Place the ball and freeze play for a restart. `kind` is one of
// 'kickoff' | 'free-kick' | 'corner' | 'goal-kick' | 'throw-in'.
// `team` takes the ball; `spot` is where it is placed.
export function setupRestart(state, kind, team, spot) {
  const ball = state.ball;
  looseBall(state);
  ball.x = spot.x;
  ball.y = spot.y;
  ball.z = 0;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.lastTouch = team;
  state.restart = { kind, team, timer: kind === 'kickoff' ? 1.0 : 0.9, taken: false };
  state.phase = 'restart';
  // Everyone returns to shape; the taker stands over the ball.
  resetShape(state, team);
  const taker = nearestOutfielder(state, team, spot.x, spot.y);
  if (taker) {
    taker.x = spot.x - (team === 'home' ? 26 : -26) * (spot.x < PITCH.x + PITCH.w / 2 ? 1 : -1);
    taker.y = spot.y + 18;
    taker.vx = 0;
    taker.vy = 0;
    state.restart.taker = taker;
  }
  if (kind === 'free-kick' || kind === 'corner') {
    state.setPiece = {
      kind,
      team,
      aimX: attackGoalX(state, team),
      aimY: PITCH.y + PITCH.h / 2,
      curl: 0,
      power: 0.45,
      charging: false,
    };
  } else {
    state.setPiece = null;
  }
}

export function nearestOutfielder(state, team, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const p of state.squads[team]) {
    if (p.role === 'GK') continue;
    const d = dist(p.x, p.y, x, y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

// Everyone back to formation spots for a restart (keepers to their lines).
export function resetShape(state, exceptTeam) {
  for (const side of ['home', 'away']) {
    const dir = side === 'home' ? (state.half === 1 ? 1 : -1) : (state.half === 1 ? -1 : 1);
    for (const p of state.squads[side]) {
      const fx = dir === 1 ? p.fx : 1 - p.fx;
      p.x = PITCH.x + fx * PITCH.w;
      p.y = PITCH.y + p.fy * PITCH.h;
      p.vx = 0;
      p.vy = 0;
      p.targetX = p.x;
      p.targetY = p.y;
    }
  }
}

// Aim the set piece with the mouse: the aim point is clamped to the
// attacking goal mouth (plus a little either side for a near-post ball).
export function aimSetPiece(state, mx, my) {
  const sp = state.setPiece;
  if (!sp) return;
  const gx = attackGoalX(state, sp.team);
  const cy = PITCH.y + PITCH.h / 2;
  sp.aimX = gx;
  sp.aimY = clamp(my, cy - GOAL_MOUTH / 2 - 30, cy + GOAL_MOUTH / 2 + 30);
  sp.curl = clamp((mx - gx) / 260, -1, 1);
}

// Take the set piece: the ball leaves with speed from the power bar, rises
// with it, and curls sideways while it flies.
export function takeSetPiece(state) {
  const sp = state.setPiece;
  const ball = state.ball;
  if (!sp || !state.restart || state.restart.taken) return false;
  const taker = state.restart.taker;
  const speed = 380 + sp.power * 420;
  const a = angleTo(ball.x, ball.y, sp.aimX, sp.aimY);
  ball.vx = Math.cos(a) * speed;
  ball.vy = Math.sin(a) * speed;
  ball.vz = 130 + sp.power * 60; // rises over the wall, dips under the bar
  ball.spin = sp.curl * 340; // sideways bend while airborne
  ball.lastTouch = sp.team;
  ball.lastAction = 'set-piece';
  ball.lastSetPieceKind = sp.kind;
  if (taker) {
    taker.passes += 1;
    taker.passesOk += 1;
  }
  state.restart.taken = true;
  state.phase = 'play';
  // Keep the kick on record while it flies: power, curl and the wind drift
  // the designer predicted, from the same physics — the HUD shows these
  // numbers with the ball, so the player sees the input AND its result.
  // The two landing points are predicted by simulating the flight
  // (predictSetPieceLanding): the no-wind landing (curl still bends it)
  // and the with-wind landing. The drift is the distance between them,
  // and the flight frame draws both rings from these numbers.
  const noWind = predictSetPieceLanding(ball.x, ball.y, sp.aimX, sp.aimY, sp.power, sp.curl, { ...state.wind, strength: 0, gust: false }, state.half);
  const withWind = predictSetPieceLanding(ball.x, ball.y, sp.aimX, sp.aimY, sp.power, sp.curl, state.wind, state.half);
  // The drift is computed from the ROUNDED landing coordinates — the same
  // integers the rings are drawn at — so the pill's number matches the
  // rings a reader measures on screen (the float drift was 39 while the
  // rounded coordinates differ by 40).
  const noWindX = Math.round(noWind.x);
  const noWindY = Math.round(noWind.y);
  const windX = Math.round(withWind.x);
  const windY = Math.round(withWind.y);
  const drift = Math.hypot(windX - noWindX, windY - noWindY);
  state.lastKick = {
    kind: sp.kind,
    power: Math.round(sp.power * 100),
    curl: Math.round(sp.curl * 10) / 10,
    drift: Math.round(drift),
    driftDx: windX - noWindX,
    driftDy: windY - noWindY,
    // How the prediction stopped: 'goal' means the with-wind point is
    // where the ball CROSSES the goal line (still airborne), 'ground'
    // means it lands on the pitch. The UI names it correctly instead of
    // calling every predicted point a "landing".
    landing: withWind.result,
    aimX: sp.aimX,
    aimY: sp.aimY,
    noWindX,
    noWindY,
    windX,
    windY,
    at: state.time,
  };
  state.setPiece = null;
  state.events.push({ type: 'set-piece', kind: sp.kind, team: sp.team, at: state.clock });
  return true;
}

// ---- Penalty shoot-out ----
// A shoot-out is its own little state machine on the same pitch: aim with
// the mouse inside the goal mouth, click to shoot, the keeper dives at a
// zone. A ball aimed wide of the mouth misses outright.

export function startShootout(state) {
  state.phase = 'pens';
  state.pens = {
    round: 1,
    taker: 'home',
    score: { home: 0, away: 0 },
    taken: { home: 0, away: 0 },
    aimX: PITCH.x + PITCH.w,
    aimY: PITCH.y + PITCH.h / 2,
    stage: 'aim', // aim | flying | resolved
    stageT: 0,
    result: null, // 'goal' | 'saved' | 'miss'
    keeperZone: 0,
    winner: null,
    log: [],
  };
  placePenaltyBall(state);
}

export function placePenaltyBall(state) {
  const pens = state.pens;
  const gx = attackGoalX(state, pens.taker);
  const cy = PITCH.y + PITCH.h / 2;
  looseBall(state);
  // Ball on the spot, 150px out from the goal the taker attacks.
  state.ball.x = gx + (pens.taker === 'home' ? -150 : 150);
  state.ball.y = cy;
  state.ball.z = 0;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  // Keeper on his line, taker behind the ball.
  const keeper = state.squads[pens.taker === 'home' ? 'away' : 'home'][0];
  keeper.x = gx + (pens.taker === 'home' ? 14 : -14);
  keeper.y = cy;
  keeper.vx = 0;
  keeper.vy = 0;
  const taker = nearestOutfielder(state, pens.taker, state.ball.x, state.ball.y);
  if (taker) {
    taker.x = state.ball.x - (pens.taker === 'home' ? 30 : -30);
    taker.y = state.ball.y + 14;
    pens.shooter = taker;
  }
  pens.stage = 'aim';
  pens.stageT = 0;
  pens.result = null;
}

export function aimPenalty(state, my) {
  const pens = state.pens;
  if (!pens || pens.stage !== 'aim') return;
  const cy = PITCH.y + PITCH.h / 2;
  pens.aimY = clamp(my, goalMouthTop() - 46, goalMouthBottom() + 46);
}

export function shootPenalty(state) {
  const pens = state.pens;
  if (!pens || pens.stage !== 'aim') return;
  const cy = PITCH.y + PITCH.h / 2;
  const gx = attackGoalX(state, pens.taker);
  const wide = pens.aimY < goalMouthTop() || pens.aimY > goalMouthBottom();
  // The keeper reads the run-up: he guesses a zone, and guesses right more
  // often when the shot is central.
  const central = 1 - Math.min(1, Math.abs(pens.aimY - cy) / (GOAL_MOUTH / 2));
  const zone = pens.aimY < cy - 25 ? -1 : pens.aimY > cy + 25 ? 1 : 0;
  const keeperGuesses = state.rng() < 0.3 + central * 0.45;
  pens.keeperZone = keeperGuesses ? zone : (state.rng() < 0.5 ? -1 : 1) * (zone === 0 ? 1 : -zone);
  pens.result = wide ? 'miss' : keeperGuesses && zone === pens.keeperZone ? 'saved' : 'goal';
  const ball = state.ball;
  const speed = 620;
  const a = angleTo(ball.x, ball.y, gx, pens.aimY);
  ball.vx = Math.cos(a) * speed;
  ball.vy = Math.sin(a) * speed;
  ball.vz = 40;
  const keeper = state.squads[pens.taker === 'home' ? 'away' : 'home'][0];
  keeper.vy = pens.keeperZone * TUNING.keeperDiveSpeed;
  keeper.targetX = gx + (pens.taker === 'home' ? 10 : -10);
  keeper.targetY = cy + pens.keeperZone * 55;
  pens.stage = 'flying';
  pens.stageT = 0;
}

// Advance the shoot-out after the ball settles; returns the winner's side
// ('home' | 'away') once decided, else null.
export function stepShootout(state, dt) {
  const pens = state.pens;
  if (!pens) return null;
  if (pens.stage === 'flying') {
    pens.stageT += dt;
    if (pens.stageT > 0.85) {
      pens.stage = 'resolved';
      pens.stageT = 0;
      if (pens.result === 'goal') {
        pens.score[pens.taker] += 1;
        const shooter = pens.shooter;
        if (shooter) shooter.goals += 1;
      }
      pens.taken[pens.taker] += 1;
      pens.log.push(`${pens.taker === 'home' ? 'HAR' : 'TID'} ${pens.result.toUpperCase()} (${pens.score.home}-${pens.score.away})`);
      const h = pens.taken.home;
      const a = pens.taken.away;
      const hMax = pens.score.home + (MATCH_PENS - h);
      const aMax = pens.score.away + (MATCH_PENS - a);
      if (pens.score.home > aMax) return finishShootout(state, 'home');
      if (pens.score.away > hMax) return finishShootout(state, 'away');
      if (h >= MATCH_PENS && a >= MATCH_PENS) {
        if (pens.score.home !== pens.score.away) {
          return finishShootout(state, pens.score.home > pens.score.away ? 'home' : 'away');
        }
        // Sudden death: next round decides.
        pens.round += 1;
      }
      // Swap taker; after both have taken in a round, the round advances.
      if (pens.taker === 'home') {
        pens.taker = 'away';
      } else {
        pens.taker = 'home';
        pens.round += 1;
      }
      placePenaltyBall(state);
    }
  }
  return null;
}

function finishShootout(state, winner) {
  state.pens.winner = winner;
  state.phase = 'fulltime';
  state.winner = winner;
  state.events.push({ type: 'pens', winner, at: state.clock });
  return winner;
}
