// config.js — tuning constants for HARBOUR LIGHTS, a 7-a-side night derby
// at Lantern Quay. One job: every number the game balances on, in one place.

export const CANVAS_W = 1280;
export const CANVAS_H = 720;

// Layout: HUD strip, top stands, pitch, bottom stands, hint bar.
export const HUD_H = 54;
export const STAND_TOP = 92;
export const PITCH = { x: 96, y: 92, w: 1088, h: 556 };
export const HINT_Y = 682;

export const GOAL_MOUTH = 150; // goal-mouth height in px (centred on pitch middle)
export const GOAL_DEPTH = 26; // how far the net sticks out past the goal line
export const CROSSBAR_Z = 30; // ball height (z) that clears the bar
export const BALL_R = 7;
export const PLAYER_R = 13;

export const MATCH = {
  halfSeconds: 75, // real seconds per half; the clock runs 0:00-45:00
  minPerSec: 0.6, // game minutes per real second
  extraSeconds: 30, // golden-goal extra time, real seconds
  pensRounds: 5, // penalty shoot-out rounds per side
};

export const TUNING = {
  playerAccel: 950, // px/s^2 toward the intended velocity
  playerMaxSpeed: 238, // px/s at full stamina
  sprintMultiplier: 1.32,
  tiredMultiplier: 0.72, // below 30 stamina
  staminaSprintDrain: 13, // per second while sprinting
  staminaRegen: 7, // per second while not sprinting
  staminaPressDrain: 4, // extra per second while team-pressing
  ballFriction: 0.9, // ground damping, per second (velocity *= e^-k*dt)
  ballAirDrag: 0.15,
  gravity: 540, // px/s^2 pulling the ball's height (z) back down
  passSpeed: 440,
  throughSpeed: 530,
  shotSpeed: 660,
  shotMaxZ: 46, // highest a charged shot rises
  tackleRange: 32,
  tackleCooldown: 0.9, // seconds between tackles
  tackleWinBase: 0.62, // base chance a timed tackle wins the ball
  keeperRange: 220, // how far a keeper strays from his line
  keeperDiveSpeed: 520,
  interceptRadius: 26, // a defender within this of a pass line cuts it
  passErrorTired: 0.16, // extra pass-angle error when exhausted
  windMaxAccel: 95, // px/s^2 on an airborne ball at full gust
  windPassFactor: 0.35, // how much wind bends a long pass
};

export const COLORS = {
  pitchA: '#2e7d46',
  pitchB: '#2a7240',
  line: 'rgba(255,255,255,0.92)',
  stand: '#101623',
  crowdDot: ['#e8c46a', '#e07a5f', '#7fb3d5', '#f2f2f2', '#c98bb9'],
  homeShirt: '#f5a623', // Harbour Lights amber
  homeShorts: '#16233f',
  homeTrim: '#16233f',
  awayShirt: '#2ec4b6', // Tidebreak teal
  awayShorts: '#f2f2f2',
  awayTrim: '#0b3d3a',
  ball: '#f8f8f2',
  ballPanel: '#1c1c22',
  hudBg: 'rgba(10,14,24,0.92)',
  hudLine: 'rgba(255,255,255,0.16)',
  accent: '#f5a623',
  danger: '#e4572e',
  good: '#7dc383',
};
