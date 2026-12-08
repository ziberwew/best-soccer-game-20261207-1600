// crowd.js — the stands around Lantern Quay: seeded dots that never move,
// flags that ripple, and the wave that rolls around the ground when a goal
// goes in. The crowd is the game's memory: it reacts, and the players feel it.

import { CANVAS_W, COLORS, PITCH } from './config.js';
import { mulberry32, range } from './random.js';

export function createCrowd(seed) {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const dots = [];
  // Stands run along the top, bottom, left and right of the pitch.
  const zones = [
    { x0: 8, y0: 60, x1: CANVAS_W - 8, y1: PITCH.y - 10 }, // top
    { x0: 8, y0: PITCH.y + PITCH.h + 10, x1: CANVAS_W - 8, y1: 676 }, // bottom
    { x0: 8, y0: PITCH.y - 6, x1: PITCH.x - 10, y1: PITCH.y + PITCH.h + 6 }, // left
    { x0: PITCH.x + PITCH.w + 10, y0: PITCH.y - 6, x1: CANVAS_W - 8, y1: PITCH.y + PITCH.h + 6 }, // right
  ];
  for (const z of zones) {
    const count = Math.floor(((z.x1 - z.x0) * (z.y1 - z.y0)) / 95);
    for (let i = 0; i < count; i++) {
      const x = range(rng, z.x0, z.x1);
      const y = range(rng, z.y0, z.y1);
      dots.push({
        x,
        y,
        c: COLORS.crowdDot[Math.floor(rng() * COLORS.crowdDot.length)],
        r: range(rng, 1.6, 2.6),
        // Angle around the pitch centre: the wave travels by angle.
        a: Math.atan2(y - (PITCH.y + PITCH.h / 2), x - (PITCH.x + PITCH.w / 2)),
        jump: range(rng, 0, 6.28),
      });
    }
  }
  return {
    dots,
    waveT: -10, // time since the wave started; negative = no wave
    waveTeam: 'home',
    flare: [], // {x, y, t, life}
    chant: null, // {text, t, life}
  };
}

// Start the wave + a flare + a chant when a team scores.
export function celebrateGoal(crowd, team, rng) {
  crowd.waveT = 0;
  crowd.waveTeam = team;
  crowd.flare.push({
    x: range(rng, PITCH.x + 80, PITCH.x + PITCH.w - 80),
    y: range(rng, PITCH.y + PITCH.h - 60, PITCH.y + PITCH.h - 10),
    t: 0,
    life: 2.2,
  });
  crowd.chant = {
    text: team === 'home' ? 'LANTERNS! LANTERNS!' : 'BREAK THE TIDE!',
    t: 0,
    life: 2.4,
  };
}

export function updateCrowd(crowd, dt) {
  if (crowd.waveT >= 0) crowd.waveT += dt;
  if (crowd.waveT > 6) crowd.waveT = -10;
  for (const f of crowd.flare) f.t += dt;
  crowd.flare = crowd.flare.filter((f) => f.t < f.life);
  if (crowd.chant) {
    crowd.chant.t += dt;
    if (crowd.chant.t > crowd.chant.life) crowd.chant = null;
  }
}

// How high a crowd dot jumps right now: the wave is a travelling bump in
// angle space, strongest just after a goal.
export function dotJump(crowd, dot, time) {
  if (crowd.waveT < 0 || crowd.waveT > 4) return 0;
  const waveAngle = -Math.PI / 2 + crowd.waveT * 2.1;
  let d = Math.abs(dot.a - waveAngle);
  if (d > Math.PI) d = 2 * Math.PI - d;
  const bump = Math.max(0, 1 - d / 0.9);
  return bump * bump * 7 * Math.max(0, 1 - crowd.waveT / 4);
}

// The crowd's response tier, explicit so one frame can show it: 0 = calm
// (a level game), 1 = pressing (one side has the run of it), 2 = surging
// (a goal just went in, or momentum is overwhelming). The render sizes the
// flare glow and the momentum label from this same tier.
export function crowdTier(momentum, waveT) {
  if (waveT >= 0 && waveT <= 4) return 2;
  const m = Math.abs(momentum);
  if (m > 40) return 2;
  if (m > 15) return 1;
  return 0;
}

// Fog wisps drifting in off the harbour, drawn over the pitch edge.
export function fogWisps(time) {
  const wisps = [];
  for (let i = 0; i < 5; i++) {
    const speed = 6 + i * 2.2;
    const x = ((time * speed + i * 260) % (CANVAS_W + 320)) - 160;
    wisps.push({ x, y: 110 + i * 118, w: 220 + i * 26, h: 26 + (i % 3) * 8, a: 0.05 + (i % 2) * 0.02 });
  }
  return wisps;
}
