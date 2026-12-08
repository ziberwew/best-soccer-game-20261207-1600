// teams.js — the two fictional clubs of the Lantern Quay derby, their kits,
// squads and 7-a-side formations. Formation spots are fractions of the pitch
// (0..1 across, 0..1 down) from the team's own attacking direction; the home
// side attacks left-to-right, the away side right-to-left.

export const TEAMS = {
  home: {
    id: 'home',
    name: 'Harbour Lights',
    short: 'HAR',
    nickname: 'The Lanterns',
    shirt: '#f5a623',
    shorts: '#16233f',
    trim: '#16233f',
    sock: '#f5a623',
    chant: 'LANTERNS! LANTERNS!',
  },
  away: {
    id: 'away',
    name: 'Tidebreak United',
    short: 'TID',
    nickname: 'The Breakers',
    shirt: '#2ec4b6',
    shorts: '#f2f2f2',
    trim: '#0b3d3a',
    sock: '#2ec4b6',
    chant: 'BREAK THE TIDE!',
  },
};

// 7-a-side: 1 keeper + 2 defenders + 3 midfielders + 1 striker.
const FORMATION = [
  { role: 'GK', num: 1, name: 'Marsh', fx: 0.045, fy: 0.5, pace: 0.86, pass: 0.7, shot: 0.4 },
  { role: 'DF', num: 4, name: 'Quay', fx: 0.22, fy: 0.24, pace: 0.9, pass: 0.78, shot: 0.55 },
  { role: 'DF', num: 5, name: 'Rope', fx: 0.22, fy: 0.76, pace: 0.9, pass: 0.78, shot: 0.55 },
  { role: 'MF', num: 8, name: 'Gull', fx: 0.42, fy: 0.5, pace: 1.0, pass: 0.92, shot: 0.72 },
  { role: 'MF', num: 7, name: 'Buoy', fx: 0.46, fy: 0.18, pace: 1.04, pass: 0.85, shot: 0.78 },
  { role: 'MF', num: 11, name: 'Ferry', fx: 0.46, fy: 0.82, pace: 1.04, pass: 0.85, shot: 0.78 },
  { role: 'FW', num: 9, name: 'Beacon', fx: 0.66, fy: 0.5, pace: 1.08, pass: 0.8, shot: 0.95 },
];

const AWAY_NAMES = ['Tallow', 'Mast', 'Keel', 'Current', 'Harbour', 'Swell', 'Lighthouse'];

// Build the two squads. `attackRight` is true when the team attacks toward
// increasing x (home in the first half; the sides swap at half-time).
export function buildSquads() {
  const squads = {};
  for (const side of ['home', 'away']) {
    const team = TEAMS[side];
    squads[side] = FORMATION.map((spot, i) => ({
      id: `${side}-${i}`,
      team: side,
      num: spot.num,
      name: side === 'home' ? spot.name : AWAY_NAMES[i],
      role: spot.role,
      fx: spot.fx,
      fy: spot.fy,
      pace: spot.pace,
      pass: spot.pass,
      shot: spot.shot,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      stamina: 100,
      tackleAt: -10, // last tackle time (match clock), for the cooldown
      targetX: 0,
      targetY: 0,
      hasBall: false,
      goals: 0,
      assists: 0,
      passes: 0,
      passesOk: 0,
      tackles: 0,
      shots: 0,
      rating: 6.0,
    }));
  }
  return squads;
}

// Where a player stands at kick-off, from his formation spot and the side
// his team attacks. `attackRight` flips the formation horizontally.
export function formationSpot(player, attackRight, pitch) {
  const fx = attackRight ? player.fx : 1 - player.fx;
  return { x: pitch.x + fx * pitch.w, y: pitch.y + player.fy * pitch.h };
}
