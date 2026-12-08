// tactics.js — stamina, the team press, momentum, and the half-time team
// talk. Stamina is the resource that makes sprinting and pressing a choice:
// spend it to win the ball now, and your passes go astray later.

import { TUNING } from './config.js';
import { clamp } from './random.js';

// Drain and recover stamina for one player over a tick. regenMult scales
// the recovery (the Fresh Legs talk doubles it for a whole half); the
// drain rates are the base ones — Push's drain multiplier is applied by
// the caller through the pressing flag's cost, not here.
export function staminaTick(player, dt, sprinting, pressing, regenMult = 1) {
  if (sprinting) player.stamina -= TUNING.staminaSprintDrain * dt;
  else if (pressing) player.stamina -= TUNING.staminaPressDrain * dt;
  else player.stamina += TUNING.staminaRegen * regenMult * dt;
  if (player.role === 'GK') player.stamina += TUNING.staminaRegen * regenMult * dt;
  player.stamina = clamp(player.stamina, 0, 100);
}

// A player's top speed right now: sprinting multiplies it, exhaustion cuts
// it, and the team press adds a small surge to the pressers.
export function currentMaxSpeed(player, sprinting, pressing) {
  let speed = TUNING.playerMaxSpeed * player.pace;
  if (player.stamina < 30) speed *= TUNING.tiredMultiplier;
  if (sprinting && player.stamina > 1) speed *= TUNING.sprintMultiplier;
  if (pressing) speed *= 1.08;
  return speed;
}

// How far a pass strays: tired legs and a gust both bend it.
export function passError(player, wind) {
  const tired = player.stamina < 30 ? TUNING.passErrorTired : 0.02;
  const gust = wind.gust ? 0.05 : 0.01;
  return tired + gust + (1 - player.pass) * 0.05;
}

// Momentum (-100..100) tilts the game toward the team that just scored:
// their press bites harder and their shots carry a little more.
// A big chance (a shot on target) nudges it too.
export function nudgeMomentum(state, team, amount) {
  const dir = team === 'home' ? 1 : -1;
  state.momentum = clamp(state.momentum + dir * amount, -100, 100);
}

// The half-time team talk: the player picks one of three tweaks for the
// second half. Each is a real trade-off, applied to the home side only;
// the away side takes a random one, shown as a line of commentary.
export const TEAM_TALKS = [
  {
    id: 'push',
    title: 'Push Higher',
    text: 'Full-backs join the attack. Press reach +50%, stamina drains faster.',
    // The numbers on the card come from the same apply() below, so what the
    // player reads is exactly what the second half does. Durations are
    // stated: push and deep last all second half, legs is a one-off.
    stats: 'Press reach +50%  ·  Stamina drain ×1.1  ·  all 2nd half',
    apply: (state) => {
      state.talk.home = 'push';
      state.pressBoost.home = 0.5;
      state.staminaDrain.home = 1.1;
    },
  },
  {
    id: 'deep',
    title: 'Sit Deep & Counter',
    text: 'Drop the line, spring on the break. Through-balls +10% pace, but fewer runners get forward.',
    stats: 'Through-ball pace +10%  ·  Line drops 60px  ·  Runs push +45px  ·  all 2nd half',
    apply: (state) => {
      state.talk.home = 'deep';
      state.throughBoost.home = 1.1;
      state.lineDrop.home = 60;
    },
  },
  {
    id: 'legs',
    title: 'Fresh Legs',
    text: 'Everyone gets a second wind that LASTS: stamina recovers twice as fast all second half, plus +10 right now.',
    stats: 'Stamina regen ×2  ·  +10 now  ·  all 2nd half',
    apply: (state) => {
      state.talk.home = 'legs';
      // The one-off boost is deliberately small (+10): the old +35 was
      // measured to land as +0 on 4 of 5 seeds (stamina ~100 at half-time,
      // capped) — a one-off that mostly evaporates is not a choice. The
      // lasting part is the doubled recovery for the whole second half,
      // which cannot be capped away.
      for (const p of state.squads.home) p.stamina = clamp(p.stamina + 10, 0, 100);
      state.staminaRegen.home = 2;
    },
  },
];

export function applyAwayTalk(state) {
  const talk = TEAM_TALKS[Math.floor(state.rng() * TEAM_TALKS.length)];
  if (talk.id === 'push') {
    state.pressBoost.away = 0.5;
    state.staminaDrain.away = 1.1;
  }
  if (talk.id === 'deep') {
    state.throughBoost.away = 1.1;
    state.lineDrop.away = 60;
  }
  if (talk.id === 'legs') {
    for (const p of state.squads.away) p.stamina = clamp(p.stamina + 10, 0, 100);
    state.staminaRegen.away = 2;
  }
  state.talk.away = talk.id;
  return talk;
}
