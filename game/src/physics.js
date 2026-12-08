// physics.js — ball and player movement: friction, gravity on a rising
// shot, wind on an airborne ball, goal-post and crossbar bounces, and the
// soft body collisions that keep players and the ball from overlapping.
// Pure functions over the match state; no canvas, no DOM, so the headless
// simulation imports this file directly.

import { BALL_R, CROSSBAR_Z, GOAL_DEPTH, GOAL_MOUTH, PITCH, PLAYER_R, TUNING } from './config.js';
import { clamp, dist } from './random.js';
import { windAccelOnBall } from './wind.js';

export function pitchCentreY() {
  return PITCH.y + PITCH.h / 2;
}

export function goalMouthTop() {
  return pitchCentreY() - GOAL_MOUTH / 2;
}

export function goalMouthBottom() {
  return pitchCentreY() + GOAL_MOUTH / 2;
}

// Is (x, y) inside the goal mouth's vertical span?
export function inMouth(y) {
  return y >= goalMouthTop() && y <= goalMouthBottom();
}

// Predict where a set piece kicked from (fromX, fromY) toward (aimX, aimY)
// with this power and curl actually lands, under this wind — by stepping
// the SAME flight equations the game uses (stepBall for wind/gravity/drag
// plus the spin bend), on a copy of the ball, until it lands, crosses a
// goal line, or 3s elapse. The set-piece designer draws its two landing
// rings from this, not from a closed-form guess: the amber ring is the
// landing with the wind set to zero (curl still bends it), the green dot
// is the landing with the real wind. The difference between them is the
// wind's contribution, including how curl and wind interact.
export function predictSetPieceLanding(fromX, fromY, aimX, aimY, power, curl, wind, half = 1) {
  const speed = 380 + power * 420;
  const a = Math.atan2(aimY - fromY, aimX - fromX);
  const ball = {
    x: fromX, y: fromY, z: 0,
    vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
    vz: 130 + power * 60, spin: curl * 340,
    owner: null, lastTouch: 'home', lastTouchPlayer: null,
    shotId: null, deflectedByKeeper: false,
  };
  const fake = { ball, wind, half, fx: [] };
  const dt = 1 / 60;
  let t = 0;
  for (let i = 0; i < 180; i++) {
    const result = stepBall(fake, dt);
    // Spin bends a curling ball while it flies — the same bend the match
    // loop applies (match.js), in the same order (after stepBall).
    if (ball.z > 0 && ball.spin) {
      ball.vy += ball.spin * dt * 0.4;
      ball.spin *= Math.exp(-0.8 * dt);
    }
    t += dt;
    if (result === 'goal-home' || result === 'goal-away') return { x: ball.x, y: ball.y, seconds: t, result: 'goal' };
    if (ball.z <= 0 && t > 0.05) return { x: ball.x, y: ball.y, seconds: t, result: 'ground' };
    if (ball.x < PITCH.x - 4 || ball.x > PITCH.x + PITCH.w + 4 || ball.y < PITCH.y - 4 || ball.y > PITCH.y + PITCH.h + 4) return { x: ball.x, y: ball.y, seconds: t, result: 'out' };
  }
  return { x: ball.x, y: ball.y, seconds: t, result: 'timeout' };
}

// Step the ball one tick: velocity, friction, gravity on z, wind when
// airborne, and bounces off the posts and crossbar. Returns 'goal-home',
// 'goal-away', 'post', 'bar' or null when the ball crosses a goal line.
export function stepBall(state, dt) {
  const ball = state.ball;
  const windAcc = windAccelOnBall(state.wind, ball.z, TUNING);
  ball.vx += windAcc.ax * dt;
  ball.vy += windAcc.ay * dt;
  const drag = ball.z > 0.5 ? TUNING.ballAirDrag : TUNING.ballFriction;
  const damp = Math.exp(-drag * dt);
  ball.vx *= damp;
  ball.vy *= damp;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  if (ball.z > 0 || ball.vz > 0) {
    ball.vz -= TUNING.gravity * dt;
    ball.z += ball.vz * dt;
    if (ball.z <= 0) {
      ball.z = 0;
      ball.vz = 0;
    }
  }
  // Posts: the ball bounces off the two uprights of either goal.
  for (const gx of [PITCH.x, PITCH.x + PITCH.w]) {
    for (const gy of [goalMouthTop(), goalMouthBottom()]) {
      const d = dist(ball.x, ball.y, gx, gy);
      if (d < BALL_R + 5 && ball.z < CROSSBAR_Z) {
        const nx = (ball.x - gx) / (d || 1);
        const ny = (ball.y - gy) / (d || 1);
        const dot = ball.vx * nx + ball.vy * ny;
        if (dot < 0) {
          ball.vx -= 2 * dot * nx;
          ball.vy -= 2 * dot * ny;
          ball.vx *= 0.7;
          ball.vy *= 0.7;
          state.fx.push({ kind: 'ring', x: gx, y: gy, t: 0, life: 0.5 });
          return 'post';
        }
      }
    }
  }
  // Crossbar: a ball at bar height that crosses the line comes back.
  if (ball.z >= CROSSBAR_Z - 4 && ball.z <= CROSSBAR_Z + 14) {
    if (ball.x < PITCH.x || ball.x > PITCH.x + PITCH.w) {
      if (inMouth(ball.y)) {
        ball.vx *= -0.55;
        ball.x = clamp(ball.x, PITCH.x + 2, PITCH.x + PITCH.w - 2);
        state.fx.push({ kind: 'ring', x: ball.x, y: ball.y, t: 0, life: 0.5 });
        return 'bar';
      }
    }
  }
  // Goal lines: inside the mouth and under the bar is a goal — for the team
  // attacking that end, which swaps at half-time.
  if (ball.x < PITCH.x - 2) {
    if (inMouth(ball.y) && ball.z < CROSSBAR_Z) return state.half === 1 ? 'goal-away' : 'goal-home';
  }
  if (ball.x > PITCH.x + PITCH.w + 2) {
    if (inMouth(ball.y) && ball.z < CROSSBAR_Z) return state.half === 1 ? 'goal-home' : 'goal-away';
  }
  return null;
}

// Step one player toward his target velocity with acceleration, then clamp
// him inside the pitch (keepers may step a little behind their line).
export function stepPlayer(player, dt) {
  const max = player.maxSpeed || TUNING.playerMaxSpeed;
  const tx = player.targetX;
  const ty = player.targetY;
  const dx = tx - player.x;
  const dy = ty - player.y;
  const d = Math.hypot(dx, dy);
  let wantX = 0;
  let wantY = 0;
  if (d > 4) {
    wantX = (dx / d) * max;
    wantY = (dy / d) * max;
  }
  player.vx += (wantX - player.vx) * Math.min(1, (TUNING.playerAccel / max) * dt);
  player.vy += (wantY - player.vy) * Math.min(1, (TUNING.playerAccel / max) * dt);
  player.x += player.vx * dt;
  player.y += player.vy * dt;
  const margin = player.role === 'GK' ? GOAL_DEPTH + 6 : 4;
  player.x = clamp(player.x, PITCH.x - margin, PITCH.x + PITCH.w + margin);
  player.y = clamp(player.y, PITCH.y - 2, PITCH.y + PITCH.h + 2);
}

// Keep two players from standing inside each other.
export function separatePlayers(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = PLAYER_R * 2 - 2;
  if (d > 0.01 && d < min) {
    const push = (min - d) / 2;
    const nx = dx / d;
    const ny = dy / d;
    a.x -= nx * push;
    a.y -= ny * push;
    b.x += nx * push;
    b.y += ny * push;
  }
}

// A player traps a loose ball at his feet when it arrives slowly enough;
// a fast ball is parried (keeper) or bounces off (outfield).
export function tryTrapBall(state, player) {
  const ball = state.ball;
  if (ball.owner) return false;
  if (ball.z > 26) return false;
  const d = dist(player.x, player.y, ball.x, ball.y);
  if (d > PLAYER_R + BALL_R + 6) return false;
  const speed = Math.hypot(ball.vx, ball.vy);
  if (player.role === 'GK' && speed > 320) {
    // A hard shot is parried away from the goal the keeper defends — never
    // into it. The goal he defends depends on the half, not on where he
    // happens to stand when the shot comes. The parry is a touch: it sets
    // the last touch, so the restart after it goes the right way. It is
    // also the save: the shot is resolved here even though the ball flies on.
    const homeAttacksRight = state.half === 1;
    const defendsLeft = (player.team === 'home') === homeAttacksRight;
    const out = defendsLeft ? 1 : -1;
    ball.vx = out * (200 + state.rng() * 140);
    ball.vy = (state.rng() - 0.5) * 320 + (ball.y - player.y) * 1.5;
    ball.vz = 60;
    ball.lastTouch = player.team;
    ball.lastTouchPlayer = player;
    ball.deflectedByKeeper = true;
    return false;
  }
  // A pass to you is yours to take: the intended receiver traps a ball at
  // full pass pace, anyone else only a ball that has slowed down.
  const trapLimit = state.pendingReceiver === player ? 480 : 380;
  if (speed > trapLimit && player.role !== 'GK') return false;
  ball.owner = player;
  ball.lastTouch = player.team;
  ball.x = player.x;
  ball.y = player.y;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.z = 0;
  player.hasBall = true;
  return true;
}

// A loose ball keeps its last touch so restarts go the right way.
export function looseBall(state) {
  state.ball.owner = null;
  for (const side of ['home', 'away']) {
    for (const p of state.squads[side]) p.hasBall = false;
  }
}
