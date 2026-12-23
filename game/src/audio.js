// audio.js — every sound is synthesized with WebAudio: a two-oscillator
// engine that follows the player's speed, plus short effects for pickups,
// boosts, hits, the countdown and the finish fanfare. No audio files.

let ctx = null;
let master = null;
let engineOsc = null;
let engineOsc2 = null;
let engineGain = null;
let engineFilter = null;
export let muted = false;

// Browsers only allow audio after a user gesture; main.js calls this from
// the first key press or click.
export function initAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.9;
  master.connect(ctx.destination);

  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  engineOsc2 = ctx.createOscillator();
  engineOsc2.type = 'square';
  engineFilter = ctx.createBiquadFilter();
  engineFilter.type = 'lowpass';
  engineFilter.frequency.value = 700;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  engineOsc.connect(engineFilter);
  engineOsc2.connect(engineFilter);
  engineFilter.connect(engineGain);
  engineGain.connect(master);
  engineOsc.start();
  engineOsc2.start();
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.9;
  return muted;
}

// speed01: 0..1 of top speed; racing: engine audible at all.
export function updateEngine(speed01, racing, boosting) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const base = 55 + speed01 * 165 + (boosting ? 35 : 0);
  engineOsc.frequency.setTargetAtTime(base, t, 0.05);
  engineOsc2.frequency.setTargetAtTime(base * 1.5 + 3, t, 0.05);
  engineFilter.frequency.setTargetAtTime(500 + speed01 * 1600, t, 0.08);
  engineGain.gain.setTargetAtTime(racing ? 0.045 + speed01 * 0.05 : 0, t, 0.09);
}

function tone(freq, dur, type, vol, slideTo, delay = 0) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain);
  gain.connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noiseBurst(dur, vol, filterFreq, delay = 0) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = filterFreq;
  const gain = ctx.createGain();
  gain.gain.value = vol;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  src.start(t0);
}

export function sfxCountdown(final) {
  tone(final ? 880 : 440, final ? 0.55 : 0.22, 'square', 0.16);
}

export function sfxPickup() {
  tone(660, 0.10, 'triangle', 0.20);
  tone(880, 0.10, 'triangle', 0.20, null, 0.07);
  tone(1320, 0.16, 'triangle', 0.20, null, 0.14);
}

export function sfxBoost() {
  noiseBurst(0.45, 0.30, 1400);
  tone(300, 0.45, 'sawtooth', 0.10, 900);
}

export function sfxDriftBoost(big) {
  noiseBurst(big ? 0.6 : 0.35, 0.28, 1800);
  tone(big ? 420 : 340, 0.4, 'sawtooth', 0.09, big ? 1180 : 860);
}

export function sfxCrash() {
  noiseBurst(0.18, 0.32, 300);
  tone(120, 0.20, 'sine', 0.28, 55);
}

export function sfxSpin() {
  tone(900, 0.55, 'sine', 0.18, 240);
  noiseBurst(0.4, 0.14, 900);
}

export function sfxShieldPop() {
  tone(520, 0.18, 'sine', 0.20, 980);
  noiseBurst(0.15, 0.12, 2400);
}

export function sfxPlaneLaunch() {
  tone(500, 0.35, 'triangle', 0.16, 1400);
  noiseBurst(0.3, 0.10, 2000);
}

export function sfxOilDrop() {
  tone(300, 0.22, 'sine', 0.16, 90);
}

export function sfxLap(finalLap) {
  tone(784, 0.14, 'square', 0.14);
  tone(1046, 0.22, 'square', 0.14, null, 0.13);
  if (finalLap) tone(1318, 0.34, 'square', 0.16, null, 0.28);
}

export function sfxPositionUp() {
  tone(587, 0.10, 'triangle', 0.16);
  tone(880, 0.16, 'triangle', 0.16, null, 0.09);
}

export function sfxFinish(win) {
  const notes = win ? [523, 659, 784, 1046, 784, 1046] : [523, 494, 440, 392];
  notes.forEach((f, i) => tone(f, 0.30, 'triangle', 0.22, null, i * 0.16));
  if (win) noiseBurst(0.8, 0.10, 3200, 0.5);
}

export function sfxClick() {
  tone(740, 0.07, 'triangle', 0.14);
}
