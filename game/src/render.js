// render.js — everything the eye sees: the floodlit pitch at Lantern Quay,
// the stands and their wave, the players and the ball, the scoreboard, the
// wind meter, the set-piece designer, and the half-time / full-time screens.
// Canvas 2D only, no images: every pixel is drawn from the match state, so
// the screenshots are true renders of the game's own code.

import { CANVAS_H, CANVAS_W, COLORS, GOAL_DEPTH, HINT_Y, HUD_H, PITCH, PLAYER_R, TUNING } from './config.js';
import { clamp } from './random.js';
import { TEAMS } from './teams.js';
import { crowdTier, dotJump, fogWisps } from './crowd.js';
import { goalMouthBottom, goalMouthTop, pitchCentreY, predictSetPieceLanding } from './physics.js';
import { passError, TEAM_TALKS } from './tactics.js';
import { secondHalfGoals } from './match.js';

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function fmtClock(state) {
  const m = Math.floor(state.clock);
  const s = Math.floor((state.clock - m) * 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function halfLabel(state) {
  if (state.phase === 'pens') return 'PENALTIES';
  if (state.extraTime) return 'EXTRA TIME';
  if (state.half === 1) return '1ST HALF';
  return '2ND HALF';
}

// The drift direction, as an arrow, so "+39px" is unambiguous: the wind
// carries the ball from the amber ring toward the green dot. The arrow
// points along the larger component (left/right when the drift is mostly
// horizontal, up/down when mostly vertical).
function driftArrow(dx, dy) {
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? '→' : '←';
  return dy >= 0 ? '↓' : '↑';
}

export function drawGame(ctx, state) {
  drawBackground(ctx, state);
  drawStands(ctx, state);
  drawPitch(ctx);
  drawGoals(ctx);
  drawFog(ctx, state);
  for (const side of ['home', 'away']) {
    for (const p of state.squads[side]) drawPlayer(ctx, state, p);
  }
  drawBall(ctx, state);
  drawFx(ctx, state);
  drawHud(ctx, state);
  if (state.phase === 'goal') drawGoalBanner(ctx, state);
  if (state.setPiece && state.phase === 'restart') drawSetPieceOverlay(ctx, state);
  if (state.phase === 'halftime') drawHalftime(ctx, state);
  if (state.phase === 'fulltime') drawFulltime(ctx, state);
  if (state.phase === 'pens') drawPensOverlay(ctx, state);
  if (state.paused) drawPause(ctx);
}

function drawBackground(ctx, state) {
  ctx.fillStyle = '#0a0e18';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  // Floodlight glow from the four corners.
  for (const [gx, gy] of [[0, 0], [CANVAS_W, 0], [0, CANVAS_H], [CANVAS_W, CANVAS_H]]) {
    const g = ctx.createRadialGradient(gx, gy, 10, gx, gy, 520);
    g.addColorStop(0, 'rgba(255,244,200,0.10)');
    g.addColorStop(1, 'rgba(255,244,200,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  }
  // The harbour beyond the far stand: dark water, a ship's lights.
  ctx.fillStyle = '#0c1a26';
  ctx.fillRect(0, 0, CANVAS_W, 54);
  ctx.fillStyle = '#e8c46a';
  for (let i = 0; i < 8; i++) {
    const x = 120 + i * 140 + Math.sin(state.time * 0.3 + i) * 6;
    ctx.globalAlpha = 0.5 + 0.3 * Math.sin(state.time + i * 2);
    ctx.fillRect(x, 18 + (i % 3) * 8, 5, 3);
  }
  ctx.globalAlpha = 1;
  // No fixture line here: the wind panel (left) and the momentum panel
  // (right) already fill the strip, and any text between them is covered.
}

function drawStands(ctx, state) {
  ctx.fillStyle = COLORS.stand;
  ctx.fillRect(0, HUD_H, CANVAS_W, PITCH.y - HUD_H); // top stands
  ctx.fillRect(0, PITCH.y + PITCH.h + 20, CANVAS_W, HINT_Y - (PITCH.y + PITCH.h + 20)); // bottom stands
  ctx.fillRect(0, PITCH.y, PITCH.x - 8, PITCH.h); // left stands
  ctx.fillRect(PITCH.x + PITCH.w + 8, PITCH.y, CANVAS_W - (PITCH.x + PITCH.w + 8), PITCH.h); // right stands
  // Ad boards along the pitch edge.
  const ads = ['LANTERN QUAY', 'HARBOUR LIGHTS FC', 'TIDEBREAK', 'FOGHORN ALES', 'GULL & ANCHOR'];
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (let i = 0; i < ads.length; i++) {
    const x = PITCH.x + ((i + 0.5) / ads.length) * PITCH.w;
    ctx.fillStyle = i % 2 ? '#f5a623' : '#2ec4b6';
    ctx.globalAlpha = 0.9;
    ctx.fillRect(x - 62, PITCH.y + PITCH.h + 4, 124, 14);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#101623';
    ctx.fillText(ads[i], x, PITCH.y + PITCH.h + 15);
  }
  // The crowd itself.
  for (const d of state.crowd.dots) {
    const jump = dotJump(state.crowd, d, state.time);
    ctx.fillStyle = d.c;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(d.x, d.y - jump, d.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Flares. The glow grows with the crowd tier (calm / pressing / surging),
  // so a goal frame shows the atmosphere a tier up from a level game.
  const tier = crowdTier(state.momentum, state.crowd.waveT);
  for (const f of state.crowd.flare) {
    const a = 1 - f.t / f.life;
    const radius = 46 + tier * 22;
    const g = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, radius);
    g.addColorStop(0, `rgba(255,120,40,${0.75 * a})`);
    g.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(f.x, f.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPitch(ctx) {
  const { x, y, w, h } = PITCH;
  // Mowing stripes.
  const stripes = 11;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? COLORS.pitchA : COLORS.pitchB;
    ctx.fillRect(x + (i * w) / stripes, y, w / stripes + 1, h);
  }
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  // Halfway line + centre circle + spot.
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y);
  ctx.lineTo(x + w / 2, y + h);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h / 2, 62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = COLORS.line;
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h / 2, 3, 0, Math.PI * 2);
  ctx.fill();
  // Boxes, penalty arcs, corner arcs, spots.
  const boxW = 150;
  const boxH = 300;
  const sixW = 62;
  const sixH = 170;
  for (const left of [true, false]) {
    const bx = left ? x : x + w - boxW;
    ctx.strokeRect(bx, y + (h - boxH) / 2, boxW, boxH);
    const sx = left ? x : x + w - sixW;
    ctx.strokeRect(sx, y + (h - sixH) / 2, sixW, sixH);
    const px = left ? x + 104 : x + w - 104;
    ctx.beginPath();
    ctx.arc(px, y + h / 2, 3, 0, Math.PI * 2);
    ctx.fill();
    // Penalty arc.
    ctx.beginPath();
    ctx.arc(px, y + h / 2, 52, left ? -0.9 : Math.PI - 0.9, left ? 0.9 : Math.PI + 0.9);
    ctx.stroke();
    // Corner arcs.
    for (const top of [true, false]) {
      const cx = left ? x : x + w;
      const cy = top ? y : y + h;
      ctx.beginPath();
      ctx.arc(cx, cy, 14, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function drawGoals(ctx) {
  const cy = pitchCentreY();
  const top = goalMouthTop();
  const bottom = goalMouthBottom();
  for (const left of [true, false]) {
    const gx = left ? PITCH.x : PITCH.x + PITCH.w;
    const nx = left ? gx - GOAL_DEPTH : gx;
    // Net box.
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(nx, top, GOAL_DEPTH, bottom - top);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(nx + (GOAL_DEPTH * i) / 4, top);
      ctx.lineTo(nx + (GOAL_DEPTH * i) / 4, bottom);
      ctx.stroke();
    }
    for (let i = 1; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(nx, top + ((bottom - top) * i) / 5);
      ctx.lineTo(nx + GOAL_DEPTH, top + ((bottom - top) * i) / 5);
      ctx.stroke();
    }
    // Posts + crossbar.
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(gx, top);
    ctx.lineTo(gx, bottom);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(gx, top, 5, 0, Math.PI * 2);
    ctx.arc(gx, bottom, 5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFog(ctx, state) {
  for (const w of fogWisps(state.time)) {
    ctx.fillStyle = `rgba(220,230,240,${w.a})`;
    ctx.beginPath();
    ctx.ellipse(w.x, w.y, w.w / 2, w.h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPlayer(ctx, state, p) {
  const team = TEAMS[p.team];
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + PLAYER_R - 2, PLAYER_R, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Controlled player: a thick ring + amber halo + name + stamina arc, so
  // the active man reads at a glance even when the frame is shrunk.
  if (state.controlled === p) {
    ctx.strokeStyle = 'rgba(245,166,35,0.55)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(p.x, p.y, PLAYER_R + 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, PLAYER_R + 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.name.toUpperCase(), p.x, p.y - PLAYER_R - 9);
    // Stamina arc.
    ctx.strokeStyle = p.stamina < 30 ? '#e4572e' : '#7dc383';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, PLAYER_R + 9, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * p.stamina) / 100);
    ctx.stroke();
  }
  // Kit circle + trim + number.
  ctx.fillStyle = team.shirt;
  ctx.beginPath();
  ctx.arc(p.x, p.y, PLAYER_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = team.trim;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = p.team === 'home' ? '#16233f' : '#ffffff';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(p.num), p.x, p.y + 0.5);
  ctx.textBaseline = 'alphabetic';
  // Ball owner: a small white ring so the carrier always reads.
  if (state.ball.owner === p) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, PLAYER_R + 2.5, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Low stamina: a tired marker.
  if (p.stamina < 30 && p.role !== 'GK') {
    ctx.fillStyle = '#e4572e';
    ctx.beginPath();
    ctx.arc(p.x + PLAYER_R - 2, p.y - PLAYER_R + 2, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBall(ctx, state) {
  const b = state.ball;
  const speed = Math.hypot(b.vx, b.vy);
  // Trail when the ball flies: length follows speed, and it bends with the
  // ball's spin — the same spin the physics applies while it is airborne —
  // so a curled free kick reads as a curve, not a straight line.
  if (speed > 260) {
    const len = Math.min(90, 26 + speed / 14);
    const ux = b.vx / speed;
    const uy = b.vy / speed;
    const bend = clamp((b.spin || 0) / 340, -1, 1) * 26;
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.quadraticCurveTo(
      b.x - ux * len * 0.5 - uy * bend,
      b.y - uy * len * 0.5 + ux * bend,
      b.x - ux * len,
      b.y - uy * len,
    );
    ctx.stroke();
  }
  // Shadow stays on the grass; the ball rises above it.
  const lift = b.z * 1.6;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(b.x, b.y + 4, 8 - Math.min(4, b.z / 12), 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // An airborne ball gets a soft halo, so it stays readable at speed and
  // against the dark stands behind the goal.
  if (b.z > 8) {
    const g = ctx.createRadialGradient(b.x, b.y - lift, 2, b.x, b.y - lift, 20);
    g.addColorStop(0, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(b.x, b.y - lift, 20, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = COLORS.ball;
  ctx.beginPath();
  ctx.arc(b.x, b.y - lift, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1c1c22';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = COLORS.ballPanel;
  ctx.beginPath();
  ctx.arc(b.x - 2, b.y - lift - 1, 2.2, 0, Math.PI * 2);
  ctx.fill();
}

function drawFx(ctx, state) {
  for (const f of state.fx) {
    if (f.kind === 'ring') {
      const a = 1 - f.t / f.life;
      ctx.strokeStyle = `rgba(255,255,255,${a})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(f.x, f.y, 6 + (1 - a) * 22, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function drawHud(ctx, state) {
  // Scoreboard, top centre.
  const cx = CANVAS_W / 2;
  ctx.fillStyle = COLORS.hudBg;
  rr(ctx, cx - 190, 6, 380, 42, 8);
  ctx.fill();
  ctx.strokeStyle = COLORS.hudLine;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f5a623';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('HAR', cx - 140, 28);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText(`${state.score.home} – ${state.score.away}`, cx - 78, 28);
  ctx.fillStyle = '#2ec4b6';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('TID', cx - 16, 28);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText(fmtClock(state), cx + 62, 28);
  ctx.fillStyle = '#9fb2c8';
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillText(halfLabel(state), cx + 140, 28);
  ctx.textBaseline = 'alphabetic';

  // Wind widget, top left.
  const w = state.wind;
  ctx.fillStyle = COLORS.hudBg;
  rr(ctx, 12, 6, 216, 42, 8);
  ctx.fill();
  ctx.strokeStyle = COLORS.hudLine;
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fb2c8';
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.fillText('HARBOUR WIND', 22, 20);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 15px system-ui, sans-serif';
  const arrow = w.dirX < 0 ? '◀' : '▶';
  ctx.fillText(`${arrow} ${Math.round(w.speedKmh)} km/h`, 22, 39);
  // Gust bar.
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(118, 28, 96, 7);
  ctx.fillStyle = w.gust ? '#e4572e' : '#7dc383';
  ctx.fillRect(118, 28, 96 * w.strength, 7);
  ctx.fillStyle = w.gust ? '#ffb199' : '#9fb2c8';
  ctx.font = '10px system-ui, sans-serif';
  ctx.fillText(w.gust ? 'GUST!' : `gust in ${Math.ceil(w.gustIn)}s`, 118, 20);

  // Momentum bar, top right. The label sits on the top row and the
  // pressing line on its own row under the bar, so the two never overlap.
  ctx.fillStyle = COLORS.hudBg;
  rr(ctx, CANVAS_W - 228, 6, 216, 56, 8);
  ctx.fill();
  ctx.strokeStyle = COLORS.hudLine;
  ctx.stroke();
  ctx.fillStyle = '#9fb2c8';
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('MOMENTUM', CANVAS_W - 218, 20);
  const midX = CANVAS_W - 120;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(midX - 80, 28, 160, 7);
  ctx.fillStyle = '#2ec4b6';
  if (state.momentum < 0) ctx.fillRect(midX + state.momentum * 0.8, 28, -state.momentum * 0.8, 7);
  ctx.fillStyle = '#f5a623';
  if (state.momentum > 0) ctx.fillRect(midX, 28, state.momentum * 0.8, 7);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(midX - 1, 25, 2, 13);
  ctx.fillStyle = '#9fb2c8';
  ctx.font = '10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  // One tier, one label: the HUD, the flare glow and the crowd wave all
  // read the same crowdTier() — a goal just scored says "surging", never
  // "pressing", in every place at once.
  const tier = crowdTier(state.momentum, state.crowd.waveT);
  const side = state.momentum > 15 ? 'Lanterns' : state.momentum < -15 ? 'Breakers' : null;
  const word = tier === 2 ? 'surging' : tier === 1 ? 'pressing' : 'even';
  const label = side ? `${side} ${word}` : tier === 2 ? 'Crowd surging' : 'Even';
  ctx.fillText(label, CANVAS_W - 120, 52);
  ctx.textAlign = 'left';

  // Controlled player's stamina, top left under the wind widget (over the
  // top stands, so it never covers the pitch). The pass figure is the same
  // passError() the simulation uses to stray a pass — tired legs and a gust
  // lower it, so the player reads the risk before passing, not after. It
  // sits in its own pill beside the stamina panel, also over the stands.
  const ctrl = state.controlled;
  if (ctrl) {
    ctx.fillStyle = COLORS.hudBg;
    rr(ctx, 12, 60, 220, 34, 8);
    ctx.fill();
    ctx.strokeStyle = COLORS.hudLine;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${ctrl.num} ${ctrl.name.toUpperCase()}`, 22, 82);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(118, 72, 100, 8);
    ctx.fillStyle = ctrl.stamina < 30 ? '#e4572e' : '#7dc383';
    ctx.fillRect(118, 72, 100 * (ctrl.stamina / 100), 8);
    ctx.fillStyle = '#9fb2c8';
    ctx.font = '10px system-ui, sans-serif';
    ctx.fillText('STAMINA', 118, 68);
    // Pass error as an angle, not a fake success chance: passError() is the
    // half-spread of the pass direction in radians, so "±4°" says exactly
    // how far a pass can stray — the same number the simulation uses to
    // stray it. Tired legs and a gust widen it; fresh legs keep it tight.
    // Hidden while a set-piece kick is in flight: the ball is loose and
    // the last-kick pill carries the shot numbers — a passing indicator
    // there would fight the shot for attention. "In flight" is the ball
    // state (airborne or rolling loose after the kick), not a timer.
    const kickFlying = state.lastKick && state.phase === 'play' && !state.ball.owner && state.time - state.lastKick.at < 5 && (state.ball.z > 0 || Math.hypot(state.ball.vx, state.ball.vy) > 80);
    if (!kickFlying) {
      const passErrDeg = Math.round(passError(ctrl, state.wind) * 57.2958);
      ctx.fillStyle = COLORS.hudBg;
      rr(ctx, 240, 60, 128, 34, 8);
      ctx.fill();
      ctx.strokeStyle = COLORS.hudLine;
      ctx.stroke();
      ctx.fillStyle = passErrDeg > 8 ? '#e4572e' : '#c7d2e0';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`PASS ±${passErrDeg}°`, 304, 82);
      ctx.textAlign = 'left';
    }
  }
  // Team press costs stamina, and the half-time talk changes the second
  // half: while either is live, say so in the empty slot of the top strip
  // (between the wind panel and the scoreboard), where nothing is covered.
  const badges = [];
  if (state.pressing.home) badges.push({ text: 'TEAM PRESS', bg: 'rgba(228,87,46,0.9)', fg: '#ffffff', w: 104 });
  if (state.talk.home) {
    const talk = TEAM_TALKS.find((t) => t.id === state.talk.home);
    if (talk) badges.push({ text: `TALK: ${talk.title.toUpperCase()}`, bg: 'rgba(245,166,35,0.92)', fg: '#16233f', w: 168 });
  }
  badges.forEach((b, i) => {
    const y = 8 + i * 22;
    ctx.fillStyle = b.bg;
    rr(ctx, 240, y, b.w, 18, 6);
    ctx.fill();
    ctx.fillStyle = b.fg;
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(b.text, 248, y + 13);
  });

  // Shot-charge bar while the player holds shoot.
  if (state.shotCharge) {
    const p = state.shotCharge.player;
    ctx.fillStyle = 'rgba(10,14,24,0.85)';
    rr(ctx, p.x - 40, p.y - 44, 80, 10, 5);
    ctx.fill();
    ctx.fillStyle = state.shotCharge.power > 0.8 ? '#e4572e' : '#f5a623';
    ctx.fillRect(p.x - 38, p.y - 42, 76 * state.shotCharge.power, 6);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('POWER', p.x, p.y - 48);
    ctx.textAlign = 'left';
  }

  // Toast (goal, foul, restart notes).
  if (state.toast) {
    const a = Math.min(1, (state.toast.life - state.toast.t) / 0.5);
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(10,14,24,0.88)';
    ctx.font = 'bold 17px system-ui, sans-serif';
    const tw = ctx.measureText(state.toast.text).width;
    rr(ctx, CANVAS_W / 2 - tw / 2 - 16, 60, tw + 32, 32, 8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(state.toast.text, CANVAS_W / 2, 77);
    ctx.textBaseline = 'alphabetic';
    ctx.globalAlpha = 1;
  }

  // The kick just taken, with its numbers: power, curl and the wind drift
  // the designer predicted — shown while the ball flies and for a breath
  // after it lands, so the player sees the input AND its result in one
  // frame. Labelled as the kick, never as the ball's live state. The two
  // landing rings are drawn with it: the amber ring is where the ball
  // lands without wind, the green dot where the wind carries it — so the
  // flight frame proves the designer, the wind, and the airborne shot
  // together. The summary is tied to the BALL, not a timer: it shows
  // while the ball is airborne or still rolling loose after the kick, and
  // ends when the ball is controlled, goes out, or play stops (the phase
  // guard) — a 5s cap is only a fallback for a ball that never settles.
  const kickFlying = state.lastKick && state.phase === 'play' && !state.ball.owner && state.time - state.lastKick.at < 5 && (state.ball.z > 0 || Math.hypot(state.ball.vx, state.ball.vy) > 80);
  if (kickFlying) {
    const lk = state.lastKick;
    if (lk.noWindX !== undefined && lk.windX !== undefined && Math.hypot(lk.windX - lk.noWindX, lk.windY - lk.noWindY) > 6) {
      ctx.strokeStyle = '#f5a623';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(lk.noWindX, lk.noWindY, 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#7dc383';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(lk.noWindX, lk.noWindY);
      ctx.lineTo(lk.windX, lk.windY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#7dc383';
      ctx.beginPath();
      ctx.arc(lk.windX, lk.windY, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    const label = `${lk.kind === 'free-kick' ? 'FREE KICK' : lk.kind.toUpperCase()} — Power ${lk.power}% · Curl ${lk.curl >= 0 ? '+' : ''}${lk.curl.toFixed(1)} · Wind drift +${lk.drift}px ${driftArrow(lk.driftDx, lk.driftDy)}${lk.landing === 'goal' ? ' · on course for goal' : lk.landing === 'ground' ? ' · lands' : lk.landing === 'out' ? ' · goes out' : lk.landing === 'timeout' ? ' · still flying' : ''}`;
    ctx.fillStyle = 'rgba(10,14,24,0.88)';
    ctx.font = 'bold 13px system-ui, sans-serif';
    const lw = ctx.measureText(label).width;
    rr(ctx, CANVAS_W / 2 - lw / 2 - 14, 100, lw + 28, 26, 8);
    ctx.fill();
    ctx.strokeStyle = '#f5a623';
    ctx.stroke();
    ctx.fillStyle = '#f5a623';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, CANVAS_W / 2, 114);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
  }

  // Controls hint, bottom.
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('WASD move  ·  SPACE pass  ·  X through-ball  ·  hold C + release shoot  ·  SHIFT sprint  ·  T tackle  ·  F team press  ·  Q switch  ·  P pause', CANVAS_W / 2, HINT_Y + 22);
  ctx.textAlign = 'left';
}

function drawGoalBanner(ctx, state) {
  ctx.save();
  ctx.globalAlpha = Math.min(1, state.phaseT * 2);
  ctx.fillStyle = '#f5a623';
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 18;
  ctx.fillText('GOAL!', CANVAS_W / 2, 300);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText(`${TEAMS[state.ball.lastTouch].name}  ${state.score.home} – ${state.score.away}`, CANVAS_W / 2, 340);
  // The chant rolls across the pitch under the banner while it lasts.
  if (state.crowd.chant) {
    const c = state.crowd.chant;
    ctx.globalAlpha = Math.min(1, (c.life - c.t) / 0.6);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText(c.text, CANVAS_W / 2, 392);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  ctx.textAlign = 'left';
}

function drawSetPieceOverlay(ctx, state) {
  const sp = state.setPiece;
  const ball = state.ball;
  // Aim line from the ball to the target, dashed, with a curl arrow.
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 7]);
  ctx.beginPath();
  ctx.moveTo(ball.x, ball.y);
  ctx.lineTo(sp.aimX, sp.aimY);
  ctx.stroke();
  ctx.setLineDash([]);
  // Two landing references for the same kick, both predicted by simulating
  // the flight (predictSetPieceLanding — the same equations the physics
  // steps): the amber ring is where the ball lands with NO wind (curl
  // still bends it — the ring is the simulated landing, not the aim), the
  // green dot is where the wind carries it. The gap between them IS the
  // wind's contribution, readable on a thumbnail — not just a number in
  // the HUD. The dashed line still runs from the ball to the aim, so the
  // player sees what they asked for and what the wind does to it.
  // The drift direction, as an arrow, so "+39px" is unambiguous: the wind
  // carries the ball from the amber ring toward the green dot. The arrow
  // points along the larger component (left/right when the drift is
  // mostly horizontal, up/down when mostly vertical).
  function driftArrow(dx, dy) {
    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? '→' : '←';
    return dy >= 0 ? '↓' : '↑';
  }
  const noWind = predictSetPieceLanding(ball.x, ball.y, sp.aimX, sp.aimY, sp.power, sp.curl, { ...state.wind, strength: 0, gust: false }, state.half);
  const withWind = predictSetPieceLanding(ball.x, ball.y, sp.aimX, sp.aimY, sp.power, sp.curl, state.wind, state.half);
  const driftLen = Math.hypot(withWind.x - noWind.x, withWind.y - noWind.y);
  // The amber ring sits on the no-wind landing, not on the aim: with curl
  // the ball does not land where it is aimed, and the ring must say where
  // it lands. (The aim itself is the end of the dashed line.)
  ctx.strokeStyle = '#f5a623';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(noWind.x, noWind.y, 12, 0, Math.PI * 2);
  ctx.stroke();
  // Only worth drawing when the wind actually moves the ball: below ~6px
  // the drift is noise and its label would crowd the keeper. A long free
  // kick in a howling gust bends ~30px; a short one in a breeze bends ~9px.
  if (driftLen > 6) {
    ctx.strokeStyle = '#7dc383';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(noWind.x, noWind.y);
    ctx.lineTo(withWind.x, withWind.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#7dc383';
    ctx.beginPath();
    ctx.arc(withWind.x, withWind.y, 4, 0, Math.PI * 2);
    ctx.fill();
    // No text on the pitch here: the aim sits on the goal line, so a
    // label would run off the pitch or over the keeper. The rings are
    // named in the panel below instead (amber = no wind, green = wind).
  }
  // Curl indicator.
  if (Math.abs(sp.curl) > 0.15) {
    ctx.fillStyle = '#f5a623';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(sp.curl < 0 ? '↶ CURL' : 'CURL ↷', (ball.x + sp.aimX) / 2, (ball.y + sp.aimY) / 2 - 14);
  }
  ctx.restore();
  // Panel: kind + power + instruction + live values.
  ctx.fillStyle = 'rgba(10,14,24,0.9)';
  rr(ctx, CANVAS_W / 2 - 220, CANVAS_H - 140, 440, 78, 10);
  ctx.fill();
  ctx.strokeStyle = COLORS.hudLine;
  ctx.stroke();
  // Live values for this kick: power, curl, and the wind drift the designer
  // predicts from the same physics — the HUD follows the action, so the
  // player aims with numbers, not vibes. The drift is the distance between
  // the two simulated landings, so it matches the rings above and the pill
  // after the kick.
  const driftLiveLen = driftLen;
  ctx.fillStyle = '#f5a623';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    `Power ${Math.round(sp.power * 100)}%  ·  Curl ${sp.curl >= 0 ? '+' : ''}${sp.curl.toFixed(1)}  ·  Wind drift +${Math.round(driftLiveLen)}px ${driftArrow(withWind.x - noWind.x, withWind.y - noWind.y)}`,
    CANVAS_W / 2,
    CANVAS_H - 118,
  );
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText(`${sp.kind === 'free-kick' ? 'FREE KICK' : 'CORNER'} — move mouse to aim, A/D curl`, CANVAS_W / 2, CANVAS_H - 96);
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillStyle = '#9fb2c8';
  // The two landing rings are named here, not on the pitch: the aim sits
  // on the goal line, so a label there would run off the pitch or over
  // the keeper. Amber ring = where the ball lands without wind (the aim);
  // green dot = where the wind carries it.
  ctx.fillText(driftLiveLen > 6 ? 'Click or SPACE to take it  ·  amber ring = no wind, green dot = with wind' : 'Click or SPACE to take it  ·  wind bends the ball', CANVAS_W / 2, CANVAS_H - 76);
  ctx.textAlign = 'left';
}

function drawHalftime(ctx, state) {
  ctx.fillStyle = 'rgba(8,11,20,0.82)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText('HALF-TIME', CANVAS_W / 2, 150);
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillStyle = '#f5a623';
  ctx.fillText(`${TEAMS.home.name} ${state.score.home} – ${state.score.away} ${TEAMS.away.name}`, CANVAS_W / 2, 190);
  ctx.fillStyle = '#9fb2c8';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText('Your team talk decides the second half. Click a card, or press 1 / 2 / 3.', CANVAS_W / 2, 224);
  const cw = 300;
  const ch = 150;
  const gap = 24;
  const x0 = CANVAS_W / 2 - (cw * 3 + gap * 2) / 2;
  TEAM_TALKS.forEach((talk, i) => {
    const x = x0 + i * (cw + gap);
    const y = 260;
    ctx.fillStyle = '#141b2c';
    rr(ctx, x, y, cw, ch, 12);
    ctx.fill();
    ctx.strokeStyle = '#f5a623';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#f5a623';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText(`[${i + 1}]`, x + cw / 2, y + 30);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillText(talk.title, x + cw / 2, y + 62);
    ctx.fillStyle = '#c7d2e0';
    ctx.font = '13px system-ui, sans-serif';
    wrapText(ctx, talk.text, x + cw / 2, y + 92, cw - 36, 18);
    // The numbers, from the same apply() the game runs: what the card
    // promises is exactly what the second half does.
    ctx.fillStyle = '#f5a623';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText(talk.stats, x + cw / 2, y + ch - 16);
  });
  ctx.fillStyle = '#9fb2c8';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText('The wind holds off the sea all match — the teams swap ends, so the side that had it at their back now faces it.', CANVAS_W / 2, 460);
  ctx.textAlign = 'left';
}

function wrapText(ctx, text, cx, y, maxW, lh) {
  const words = text.split(' ');
  let line = '';
  let yy = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, cx, yy);
      line = w;
      yy += lh;
    } else {
      line = test;
    }
  }
  ctx.fillText(line, cx, yy);
}

function drawFulltime(ctx, state) {
  ctx.fillStyle = 'rgba(8,11,20,0.86)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.textAlign = 'center';
  const title = state.winner === 'draw' ? 'FULL-TIME — A DRAW' : state.winner === 'home' ? 'FULL-TIME — LANTERNS WIN!' : 'FULL-TIME — BREAKERS WIN';
  ctx.fillStyle = state.winner === 'home' ? '#f5a623' : '#ffffff';
  ctx.font = 'bold 38px system-ui, sans-serif';
  ctx.fillText(title, CANVAS_W / 2, 120);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 52px system-ui, sans-serif';
  ctx.fillText(`${state.score.home} – ${state.score.away}`, CANVAS_W / 2, 190);
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = '#9fb2c8';
  ctx.fillText('Harbour Lights  vs  Tidebreak United  ·  Lantern Quay, night', CANVAS_W / 2, 224);
  // Stats table.
  const rows = [
    ['Shots', state.stats.shots.home, state.stats.shots.away],
    ['On target', state.stats.onTarget.home, state.stats.onTarget.away],
    ['Possession', `${possPct(state, 'home')}%`, `${possPct(state, 'away')}%`],
    ['Pass accuracy', `${passPct(state, 'home')}%`, `${passPct(state, 'away')}%`],
    ['Tackles won', state.stats.tackles.home, state.stats.tackles.away],
    ['Corners', state.stats.corners.home, state.stats.corners.away],
  ];
  ctx.font = '15px system-ui, sans-serif';
  let y = 268;
  ctx.fillStyle = '#f5a623';
  ctx.fillText('HAR', CANVAS_W / 2 - 130, y);
  ctx.fillStyle = '#2ec4b6';
  ctx.fillText('TID', CANVAS_W / 2 + 130, y);
  y += 8;
  for (const [label, h, a] of rows) {
    y += 30;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(h), CANVAS_W / 2 - 130, y);
    ctx.fillText(String(a), CANVAS_W / 2 + 130, y);
    ctx.fillStyle = '#9fb2c8';
    ctx.fillText(label, CANVAS_W / 2, y);
  }
  if (state.motm) {
    y += 52;
    ctx.fillStyle = '#f5a623';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText(`MAN OF THE MATCH — ${state.motm.name} (#${state.motm.num}), ${TEAMS[state.motm.team].name}: ${state.motm.goals} goal${state.motm.goals === 1 ? '' : 's'}, ${state.motm.assists} assist${state.motm.assists === 1 ? '' : 's'}`, CANVAS_W / 2, y);
  }
  // The talk's consequence, from the recorded events: the half-time choice
  // and the goals each side scored after it — in the second half of normal
  // time only (period 2). A golden goal in extra time is not a
  // second-half goal and is never counted here.
  if (state.talkPicked && state.talkPicked.home) {
    const talk = TEAM_TALKS.find((t) => t.id === state.talkPicked.home);
    const h2 = secondHalfGoals(state);
    y += 34;
    ctx.fillStyle = '#c7d2e0';
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText(`Team talk: ${talk ? talk.title : state.talkPicked.home} — 2nd half ${h2.home}–${h2.away}`, CANVAS_W / 2, y);
  }
  if (state.pens) {
    y += 34;
    ctx.fillStyle = '#c7d2e0';
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText(`Penalties ${state.pens.score.home}–${state.pens.score.away}  ·  ${state.pens.log.join('  ·  ')}`, CANVAS_W / 2, y);
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText('Press R for a rematch', CANVAS_W / 2, CANVAS_H - 60);
  ctx.textAlign = 'left';
}

function possPct(state, team) {
  const total = state.stats.possession.home + state.stats.possession.away;
  if (total <= 0) return 50;
  return Math.round((state.stats.possession[team] / total) * 100);
}

function passPct(state, team) {
  const p = state.stats.passes[team];
  if (p <= 0) return 100;
  return Math.round((state.stats.passesOk[team] / p) * 100);
}

function drawPensOverlay(ctx, state) {
  const pens = state.pens;
  ctx.fillStyle = 'rgba(10,14,24,0.88)';
  rr(ctx, CANVAS_W / 2 - 260, 60, 520, 44, 10);
  ctx.fill();
  ctx.strokeStyle = COLORS.hudLine;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  const roundText = pens.round > 5 ? `Sudden death — round ${pens.round}` : `Round ${pens.round} of 5`;
  ctx.fillText(`PENALTY SHOOT-OUT  ·  ${roundText}  ·  HAR ${pens.score.home} – ${pens.score.away} TID`, CANVAS_W / 2, 88);
  if (pens.stage === 'aim') {
    ctx.strokeStyle = '#f5a623';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(pens.aimX, pens.aimY, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText('Move the mouse to aim — click to shoot', CANVAS_W / 2, 130);
  } else if (pens.stage === 'flying' || pens.stage === 'resolved') {
    ctx.fillStyle = pens.result === 'goal' ? '#7dc383' : pens.result === 'saved' ? '#e4572e' : '#e4572e';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText(pens.result === 'goal' ? 'GOAL!' : pens.result === 'saved' ? 'SAVED!' : 'WIDE!', CANVAS_W / 2, 140);
  }
  ctx.textAlign = 'left';
}

function drawPause(ctx) {
  ctx.fillStyle = 'rgba(8,11,20,0.6)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 36px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PAUSED — press P to play on', CANVAS_W / 2, CANVAS_H / 2);
  ctx.textAlign = 'left';
}
