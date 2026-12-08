// ai.js — the brains of the other thirteen players: how teammates hold
// shape, make runs and press, and how the away side dribbles, passes and
// shoots. The player controls one Lantern at a time; everyone else is here.
// Decisions run on a short tick so the game stays cheap and predictable.

import { GOAL_MOUTH, PITCH, TUNING } from './config.js';
import { angleTo, clamp, dist } from './random.js';
import { formationSpot } from './teams.js';
import { goalMouthBottom, goalMouthTop } from './physics.js';

// Which way a team attacks (x direction): home attacks right in half 1.
export function attackDir(state, team) {
  const homeRight = state.half === 1;
  if (team === 'home') return homeRight ? 1 : -1;
  return homeRight ? -1 : 1;
}

export function ownGoalX(state, team) {
  const dir = attackDir(state, team);
  return dir === 1 ? PITCH.x : PITCH.x + PITCH.w;
}

export function attackGoalX(state, team) {
  const dir = attackDir(state, team);
  return dir === 1 ? PITCH.x + PITCH.w : PITCH.x;
}

// The anchor a player returns to: his formation spot, shifted toward the
// ball when his team is chasing, and dropped deeper when sitting deep.
function anchorFor(state, player) {
  const dir = attackDir(state, player.team);
  const attackRight = dir === 1;
  const spot = formationSpot(player, attackRight, PITCH);
  const ball = state.ball;
  const drop = state.lineDrop[player.team] || 0;
  // The shape slides toward the ball: half the distance, capped.
  const slideX = clamp((ball.x - (PITCH.x + PITCH.w / 2)) * 0.28, -110, 110);
  const slideY = clamp((ball.y - (PITCH.y + PITCH.h / 2)) * 0.22, -80, 80);
  let x = spot.x + slideX;
  const y = spot.y + slideY;
  if (player.role !== 'GK') x -= dir * drop;
  return { x, y };
}

// Pick the best passing target for `from`: a teammate in roughly the
// direction `angle`, preferring forward, open, and on-side runners.
export function choosePassTarget(state, from, angle, through) {
  const dir = attackDir(state, from.team);
  const mates = state.squads[from.team].filter((p) => p !== from && p.role !== 'GK');
  let best = null;
  let bestScore = -Infinity;
  for (const mate of mates) {
    const dx = mate.x - from.x;
    const dy = mate.y - from.y;
    const d = Math.hypot(dx, dy);
    if (d < 30) continue;
    const a = Math.atan2(dy, dx);
    let diff = Math.abs(a - angle);
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    if (diff > 1.15) continue; // outside the passing cone
    const forward = (dx * dir) / (d || 1); // 1 = straight upfield
    // Openness: how far is the nearest opponent from this mate?
    let nearestOpp = Infinity;
    for (const opp of state.squads[from.team === 'home' ? 'away' : 'home']) {
      nearestOpp = Math.min(nearestOpp, dist(mate.x, mate.y, opp.x, opp.y));
    }
    const lead = through ? 46 : 0; // through-ball leads the runner
    const score = forward * 2.2 + Math.min(nearestOpp, 160) / 80 - diff * 1.4 - d / 900 + (through ? forward : 0);
    if (score > bestScore) {
      bestScore = score;
      best = { mate, leadX: mate.x + mate.vx * 0.12 + (through ? dir * lead : 0), leadY: mate.y + mate.vy * 0.12 };
    }
  }
  return best;
}

// Should the AI ball-carrier shoot? Only from range with a lane, or close.
export function aiWantsShot(state, carrier) {
  const gx = attackGoalX(state, carrier.team);
  const gy = PITCH.y + PITCH.h / 2;
  const d = dist(carrier.x, carrier.y, gx, gy);
  if (d > 260) return false;
  // A defender between carrier and goal blocks the shot.
  const oppTeam = carrier.team === 'home' ? 'away' : 'home';
  for (const opp of state.squads[oppTeam]) {
    if (opp.role === 'GK') continue;
    const t = ((opp.x - carrier.x) * (gx - carrier.x) + (opp.y - carrier.y) * (gy - carrier.y)) / (d * d || 1);
    if (t > 0.15 && t < 0.95) {
      const px = carrier.x + (gx - carrier.x) * t;
      const py = carrier.y + (gy - carrier.y) * t;
      if (dist(opp.x, opp.y, px, py) < 34) return false;
    }
  }
  const close = d < 150;
  return close ? state.rng() < 0.7 : state.rng() < 0.4;
}

// One AI tick for a single non-controlled player.
export function aiPlayerTick(state, player, dt, controlled) {
  const ball = state.ball;
  const dir = attackDir(state, player.team);
  const gx = attackGoalX(state, player.team);
  const gy = PITCH.y + PITCH.h / 2;
  const anchor = anchorFor(state, player);
  const isKeeper = player.role === 'GK';
  const myBall = ball.owner === player;
  const teamHasBall = ball.owner && ball.owner.team === player.team;

  // The intended receiver runs to meet his pass instead of holding shape.
  if (state.pendingReceiver === player && !ball.owner) {
    player.targetX = ball.x;
    player.targetY = ball.y;
    return;
  }

  if (isKeeper) {
    // A keeper who has caught the ball distributes it: hold for half a
    // second, then roll it out to a defender. He is never tackled while
    // holding it — that is a foul in real football, and a stall in this one.
    if (myBall) {
      if (player.holdT === undefined) player.holdT = state.time;
      player.targetX = player.x;
      player.targetY = player.y;
      if (state.time - player.holdT > 0.5) {
        let target = choosePassTarget(state, player, angleTo(player.x, player.y, gx, gy), false);
        if (!target) {
          // Nobody in the cone: roll it to the nearest outfielder anyway.
          let mate = null;
          let bestD = Infinity;
          for (const m of state.squads[player.team]) {
            if (m === player || m.role === 'GK') continue;
            const d = dist(m.x, m.y, player.x, player.y);
            if (d < bestD) {
              bestD = d;
              mate = m;
            }
          }
          if (mate) target = { mate, leadX: mate.x, leadY: mate.y };
        }
        if (target) state.pendingPass = { player, target, through: false };
        player.holdT = state.time + 10; // do not queue another while it flies
      }
      return;
    }
    player.holdT = undefined;
    // A dive, set when a shot is struck: burst toward the guessed corner.
    if (player.diveUntil && state.time < player.diveUntil) {
      player.targetX = ownGoalX(state, player.team) + (dir === 1 ? 14 : -14);
      player.targetY = clamp(player.diveY, goalMouthTop() - 20, goalMouthBottom() + 20);
      player.diving = true;
      return;
    }
    player.diving = false;
    // The keeper shuffles along his line with the ball, and rushes a loose
    // ball that drops close to his box. The rush is a smother — a dive
    // burst (maxSpeed x2.1 in the match loop) — because at his normal
    // shuffle a ball spilled 50px from his line reaches it before he
    // closes the gap: 41 of 335 goals in the balance audit were tackle
    // spills running in untouched.
    const looseNear =
      !ball.owner && Math.abs(ball.x - ownGoalX(state, player.team)) < 170 && Math.abs(ball.y - gy) < 170;
    if (looseNear) {
      player.targetX = ball.x;
      player.targetY = ball.y;
      player.diving = true;
    } else {
      player.targetX = ownGoalX(state, player.team) + (dir === 1 ? 22 : -22);
      player.targetY = clamp(gy + (ball.y - gy) * 0.48, goalMouthTop() - 26, goalMouthBottom() + 26);
    }
    return;
  }

  if (myBall) {
    // Dribble upfield, steer away from the nearest opponent, shoot or pass.
    const oppTeam = player.team === 'home' ? 'away' : 'home';
    let nearest = null;
    let nearestD = Infinity;
    for (const opp of state.squads[oppTeam]) {
      const d = dist(player.x, player.y, opp.x, opp.y);
      if (d < nearestD) {
        nearestD = d;
        nearest = opp;
      }
    }
    const toGoal = angleTo(player.x, player.y, gx, gy);
    let steer = toGoal;
    if (nearest && nearestD < 90) {
      // Veer away from the presser.
      const away = angleTo(nearest.x, nearest.y, player.x, player.y);
      steer = toGoal * 0.6 + away * 0.4;
    }
    const dGoal = dist(player.x, player.y, gx, gy);
    // Decisions are gated: the carrier thinks about a pass or a shot about
    // once a second, but keeps dribbling every tick.
    const canDecide = state.time >= (player.decideAt || 0);
    if (canDecide && dGoal < 260 && aiWantsShot(state, player)) {
      state.pendingShot = { player, power: clamp(1 - dGoal / 420, 0.45, 0.95) };
      player.decideAt = state.time + 1.4;
    } else if (canDecide && nearest && nearestD < 55 && state.rng() < 0.35) {
      const target = choosePassTarget(state, player, toGoal, false);
      if (target) state.pendingPass = { player, target, through: false };
      player.decideAt = state.time + 0.9;
    }
    player.targetX = player.x + Math.cos(steer) * 120;
    player.targetY = player.y + Math.sin(steer) * 120;
    return;
  }

  if (teamHasBall) {
    // Make a run: push upfield into space, widest when the ball is deep.
    // A team sitting deep pushes less far — the line drop is a defensive
    // choice with an attacking cost: fewer runners get forward in time,
    // so the counter starts from deep and scores less.
    const drop = state.lineDrop[player.team] || 0;
    const upfield = anchor.x + dir * Math.max(30, 90 - drop * 0.75);
    const spread = player.role === 'FW' ? 0 : (player.fy - 0.5) * 260;
    player.targetX = clamp(upfield, PITCH.x + 30, PITCH.x + PITCH.w - 30);
    player.targetY = clamp(anchor.y + spread * 0.4, PITCH.y + 30, PITCH.y + PITCH.h - 30);
    return;
  }

  // Defending: the nearest outfielder presses the carrier; the rest hold a
  // goal-side shape between the ball and their own goal.
  const pressBoost = state.pressBoost[player.team] || 0;
  const pressing = state.pressing[player.team] || false;
  const carrier = ball.owner;
  const myDist = carrier ? dist(player.x, player.y, carrier.x, carrier.y) : Infinity;
  let closestD = Infinity;
  for (const mate of state.squads[player.team]) {
    if (mate.role === 'GK' || mate === player) continue;
    if (carrier) closestD = Math.min(closestD, dist(mate.x, mate.y, carrier.x, carrier.y));
  }
  const iPress = carrier && myDist <= closestD + 6 && myDist < 320;
  // The team press sends everyone within reach at the carrier. A talk
  // that boosts the press widens that reach — more pressers, more tackles
  // high up — instead of only tightening the shape behind them. The reach
  // is multiplicative on the base 260px, so a +50% boost is a 390px reach
  // and the card's number is the formula, not a rounded guess.
  const pressReach = 260 * (1 + pressBoost);
  if (iPress || (pressing && myDist < pressReach)) {
    player.targetX = carrier.x;
    player.targetY = carrier.y;
    player.pressingNow = true;
    return;
  }
  player.pressingNow = false;
  // Goal-side: between the ball and our goal, tightened by the press boost.
  const gxOwn = ownGoalX(state, player.team);
  const t = 0.35 + pressBoost;
  player.targetX = clamp(anchor.x * (1 - t) + ball.x * t * 0.5 + gxOwn * 0.12, PITCH.x + 20, PITCH.x + PITCH.w - 20);
  player.targetY = clamp(anchor.y * 0.6 + ball.y * 0.4, PITCH.y + 20, PITCH.y + PITCH.h - 20);
}

// The controlled player's movement target from the input vector.
export function controlledTarget(player, move, pitch) {
  return {
    x: clamp(player.x + move.x * 160, pitch.x, pitch.x + pitch.w),
    y: clamp(player.y + move.y * 160, pitch.y, pitch.y + pitch.h),
  };
}
