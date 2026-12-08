// main.js — boot and the frame loop. The game starts straight into the
// kick-off: no title screen, no menu in the way of the match. A `?shot=`
// query poses one scripted frame instead (for screenshots); `?seed=`
// picks the seed. Everything else is the match, driven by input.js and
// drawn by render.js.

import { CANVAS_H, CANVAS_W } from './config.js';
import { createMatch, stepMatch } from './match.js';
import { drawGame } from './render.js';
import { createInput, pollInput } from './input.js';
import { buildShot } from './shots.js';
import { createAudio, playCheer, playClick, playKick, playSave, playWhistle } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = CANVAS_W;
canvas.height = CANVAS_H;

const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const seed = Number(params.get('seed') || 1) || 1;

const audio = createAudio();
const input = createInput(canvas);

let state;
let shotMode = false;
if (shotName) {
  state = buildShot(shotName, seed);
  shotMode = true;
} else {
  state = createMatch(seed);
}

function playSounds(sounds) {
  for (const s of sounds) {
    if (s === 'kick') playKick(audio);
    else if (s === 'whistle') playWhistle(audio);
    else if (s === 'whistle-long') playWhistle(audio, true);
    else if (s === 'cheer') playCheer(audio);
    else if (s === 'post') playSave(audio);
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  // Testing seam: the live match state, for the headless browser-input
  // test (and any debugging). Read-only from the outside; the game never
  // reads it back.
  window.__harbour = state;
  const polled = pollInput(input);
  if (!shotMode) {
    if (polled.restartMatch && state.phase === 'fulltime') {
      state = createMatch(seed);
      playClick(audio);
    }
    const sounds = stepMatch(state, polled, dt);
    playSounds(sounds);
    // The half-time card click is handled inside stepMatch (halftimeCardAt),
    // so the frame loop never re-implements it.
    // Clicking a Lantern during play switches control to him.
    if (state.phase === 'play' && polled.mouseClicked && !state.setPiece) {
      let best = null;
      let bestD = Infinity;
      for (const p of state.squads.home) {
        if (p.role === 'GK') continue;
        const d = Math.hypot(p.x - polled.mouse.x, p.y - polled.mouse.y);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      if (best && bestD < 40) state.controlled = best;
    }
  }
  drawGame(ctx, state);
  if (!shotMode) requestAnimationFrame(frame);
}

// In shot mode we render exactly one frame and stop: the screenshot is
// deterministic and the page never animates away from it.
if (shotMode) {
  drawGame(ctx, state);
  document.title = `HARBOUR LIGHTS — shot ${shotName}`;
} else {
  document.title = 'HARBOUR LIGHTS — 7v7 Wind Derby, Canvas 2D';
  requestAnimationFrame(frame);
}

// Status line for screen readers (and for the headless play-test).
const status = document.getElementById('status');
if (status) {
  setInterval(() => {
    status.textContent = `Harbour Lights ${state.score.home}, Tidebreak ${state.score.away}, ${state.phase}, clock ${Math.floor(state.clock)} minutes.`;
  }, 1000);
}
