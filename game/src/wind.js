// wind.js — the Harbour Wind. It blows in off the sea (from the east end),
// builds into gusts, then drops. Gusts bend airborne balls and long passes;
// the HUD shows the live arrow, the strength, and a countdown to the next
// gust so a player can time a through-ball between gusts.
//
// The wind never turns: it holds off the sea all match. The TEAMS turn at
// half-time, so the side that had it at their back now faces it — the wind
// advantage swaps ends, and the second half has to be played differently.
// A wind that turned with the teams would change nothing relative to the
// attack; this one forces adaptation.

import { clamp, range } from './random.js';

export function createWind(rng) {
  return {
    // Base direction: -1 means blowing toward the left goal, +1 toward right.
    dirX: -1,
    dirY: 0.12,
    strength: 0.25, // 0 (calm) .. 1 (howling)
    gust: false,
    gustIn: range(rng, 4, 7), // seconds until the next gust starts
    gustLeft: 0, // seconds of gust remaining
    calmLeft: range(rng, 5, 9), // seconds of calm remaining
    speedKmh: 9, // displayed wind speed
    half: 1,
  };
}

// Advance the wind one step. Returns nothing; the match reads wind.strength
// and wind.gust to bend the ball and to draw the HUD meter.
export function updateWind(wind, rng, dt) {
  if (wind.gust) {
    wind.gustLeft -= dt;
    wind.strength = Math.min(1, wind.strength + dt * 0.55);
    if (wind.gustLeft <= 0) {
      wind.gust = false;
      wind.calmLeft = range(rng, 5, 10);
      wind.gustIn = wind.calmLeft;
    }
  } else {
    wind.calmLeft -= dt;
    wind.gustIn = Math.max(0, wind.calmLeft);
    wind.strength = Math.max(0.12, wind.strength - dt * 0.35);
    if (wind.calmLeft <= 0) {
      wind.gust = true;
      wind.gustLeft = range(rng, 2.5, 4.5);
    }
  }
  // The displayed speed follows the strength, with a little wobble.
  const target = 6 + wind.strength * 26;
  wind.speedKmh = clamp(wind.speedKmh + (target - wind.speedKmh) * dt * 0.8, 4, 34);
  // The cross-breeze drifts slowly so no two halves feel identical.
  wind.dirY = clamp(wind.dirY + (rng() - 0.5) * dt * 0.08, -0.35, 0.35);
}

// At half-time the tide turns, but the wind does not: it keeps blowing off
// the sea in the same world direction while the teams swap ends. The wind
// relative to the attack therefore flips sign — the tailwind you had is a
// headwind now. The breeze itself freshens with a new roll, so no two
// second halves feel identical.
export function refreshWindAtHalfTime(wind, rng) {
  wind.half = wind.half === 1 ? 2 : 1;
  wind.gust = false;
  wind.calmLeft = 4;
  wind.gustIn = 4;
  wind.strength = 0.3 + rng() * 0.35;
  wind.dirY = (rng() - 0.5) * 0.4;
}

// Acceleration the wind applies to a ball, scaled by how high it is: a ball
// on the grass barely feels it, a rising shot does.
export function windAccelOnBall(wind, ballZ, tuning) {
  const air = clamp(ballZ / 40, 0.12, 1);
  const mag = wind.strength * tuning.windMaxAccel * air;
  return { ax: wind.dirX * mag, ay: wind.dirY * mag };
}

// Where a ball aimed at (aimX, aimY) from (fromX, fromY) actually lands:
// the same wind acceleration the physics applies, integrated over the
// flight at the given ball speed. The set-piece designer draws this drift,
// so the player aims with the wind, not against it.
export function windDrift(wind, fromX, fromY, aimX, aimY, ballSpeed, tuning) {
  const dist = Math.hypot(aimX - fromX, aimY - fromY);
  const t = dist / Math.max(120, ballSpeed);
  const a = windAccelOnBall(wind, 40, tuning);
  return { dx: 0.5 * a.ax * t * t, dy: 0.5 * a.ay * t * t, seconds: t };
}
