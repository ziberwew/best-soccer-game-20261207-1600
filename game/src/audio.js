// audio.js — all sound is synthesized with WebAudio: no audio files, no
// network, nothing to ship. Whistle, kick thump, and a crowd-cheer swell
// made from filtered noise. Safe to call before any user gesture: the
// context is created lazily and every call is guarded.

export function createAudio() {
  return { ctx: null, enabled: true };
}

function ensure(audio) {
  if (!audio.enabled) return null;
  try {
    if (!audio.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audio.ctx = new AC();
    }
    if (audio.ctx.state === 'suspended') audio.ctx.resume();
    return audio.ctx;
  } catch {
    return null;
  }
}

function tone(ctx, freq0, freq1, dur, type, gain) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq0, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, freq1), ctx.currentTime + dur);
  g.gain.setValueAtTime(gain, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + dur);
}

function noiseSwell(ctx, dur, gain) {
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const env = Math.sin((i / len) * Math.PI);
    data[i] = (Math.random() * 2 - 1) * env * 0.5;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 900;
  filter.Q.value = 0.6;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(filter).connect(g).connect(ctx.destination);
  src.start();
}

export function playKick(audio) {
  const ctx = ensure(audio);
  if (ctx) tone(ctx, 160, 55, 0.12, 'sine', 0.5);
}

export function playWhistle(audio, long = false) {
  const ctx = ensure(audio);
  if (!ctx) return;
  tone(ctx, 2350, 2350, long ? 0.7 : 0.22, 'square', 0.12);
  setTimeout(() => {
    const c2 = ensure(audio);
    if (c2) tone(c2, 2350, 2350, long ? 0.5 : 0.18, 'square', 0.12);
  }, long ? 750 : 240);
}

export function playCheer(audio) {
  const ctx = ensure(audio);
  if (ctx) noiseSwell(ctx, 1.8, 0.5);
}

export function playClick(audio) {
  const ctx = ensure(audio);
  if (ctx) tone(ctx, 660, 520, 0.06, 'triangle', 0.2);
}

export function playSave(audio) {
  const ctx = ensure(audio);
  if (ctx) {
    tone(ctx, 320, 140, 0.25, 'sawtooth', 0.15);
    noiseSwell(ctx, 0.7, 0.25);
  }
}
