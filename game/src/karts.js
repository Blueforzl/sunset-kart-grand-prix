// karts.js — kart physics with drift-and-boost, the AI drivers that chase
// the racing line (and sometimes the dirt shortcut), kart-to-kart contact,
// and progress tracking that turns centerline position into laps and places.

import {
  CENTERLINE, SAMPLES, TRACK_LENGTH, HALF_W, SHORTCUT,
  pointAt, nearestIndex, surfaceAt, distanceToShortcut, BOOST_PADS,
} from './track.js';

export const RACERS = [
  { name: 'YOU',    color: '#e63946', accent: '#ffffff', helmet: '#ffd93d' },
  { name: 'Coral',  color: '#ff7b54', accent: '#3d1d5e', helmet: '#ffffff' },
  { name: 'Mango',  color: '#ffb703', accent: '#7a3b12', helmet: '#e63946' },
  { name: 'Breeze', color: '#2ec4e6', accent: '#083b4c', helmet: '#ffffff' },
  { name: 'Coco',   color: '#8a5a3b', accent: '#ffe8c9', helmet: '#4ecdc4' },
  { name: 'Dune',   color: '#e9c46a', accent: '#6d4c2f', helmet: '#264653' },
  { name: 'Marina', color: '#4361ee', accent: '#caf0f8', helmet: '#ffb703' },
  { name: 'Sol',    color: '#9b5de5', accent: '#f1fa8c', helmet: '#ff6b6b' },
];

const BASE_TOP = 428;      // world units per second on asphalt
const BOOST_TOP = 585;
const REVERSE_TOP = 150;

export function makeKart(spec, slot, isPlayer) {
  // grid: two columns behind the line, player starts fifth
  const row = Math.floor(slot / 2);
  const col = slot % 2 === 0 ? -44 : 44;
  const s = -46 - row * 62;
  const p = pointAt(s, col);
  return {
    name: spec.name, color: spec.color, accent: spec.accent, helmet: spec.helmet,
    isPlayer, slot,
    x: p.x, y: p.y, vx: 0, vy: 0,
    angle: Math.atan2(p.ty, p.tx), steerVis: 0,
    idx: p.index, s, total: s, lap: 1, position: slot + 1,
    finished: false, finishTime: 0,
    item: null, itemAge: 0,
    boostT: 0, spinT: 0, spinDir: 1, shieldT: 0,
    drifting: false, driftDir: 0, driftCharge: 0,
    surface: 'asphalt', speed: 0, forwardSpeed: 0,
    lapStart: 0, lastLap: 0, bestLap: 0, crossedLine: false,
    ai: isPlayer ? null : {
      skill: 0.90 + Math.random() * 0.10,
      lane: (Math.random() * 2 - 1) * 46,
      wobble: Math.random() * Math.PI * 2,
      itemDelay: 1 + Math.random() * 3,
      shortcutLap: Math.random() < 0.55 ? 1 + Math.floor(Math.random() * 3) : -1,
      aggression: 0.5 + Math.random() * 0.5,
    },
  };
}

function angleDelta(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Advance one kart by dt under input {throttle -1..1, steer -1..1, drift}.
// fx: {onDriftBoost(kart, big), onPad(kart)} for sound and particles.
export function stepKart(kart, input, dt, fx) {
  kart.boostT = Math.max(0, kart.boostT - dt);
  kart.shieldT = Math.max(0, kart.shieldT - dt);
  kart.itemAge += dt;

  const fxv = Math.cos(kart.angle), fyv = Math.sin(kart.angle);
  let fwd = kart.vx * fxv + kart.vy * fyv;
  let lat = -kart.vx * fyv + kart.vy * fxv;

  if (kart.spinT > 0) {
    kart.spinT -= dt;
    kart.angle += kart.spinDir * 11 * dt;
    kart.drifting = false;
    kart.driftCharge = 0;
    const decay = Math.max(0, 1 - 3.2 * dt);
    kart.vx *= decay; kart.vy *= decay;
    kart.x += kart.vx * dt;
    kart.y += kart.vy * dt;
    kart.speed = Math.hypot(kart.vx, kart.vy);
    kart.forwardSpeed = 0;
    trackProgress(kart, dt);
    return;
  }

  kart.surface = surfaceAt(kart.x, kart.y, kart.idx);
  const surfaceTop = kart.surface === 'grass' ? 0.42 : kart.surface === 'dirt' ? 0.76 : 1;
  const surfaceAccel = kart.surface === 'grass' ? 0.5 : kart.surface === 'dirt' ? 0.82 : 1;

  // drift state: hold drift while steering at speed to charge a mini-turbo
  const wantDrift = input.drift && Math.abs(input.steer) > 0.25 && fwd > 190;
  if (wantDrift && !kart.drifting) {
    kart.drifting = true;
    kart.driftDir = Math.sign(input.steer);
    kart.driftCharge = 0;
  }
  if (kart.drifting) {
    if (!input.drift || fwd < 120) {
      // release: pay out the charge as boost
      if (kart.driftCharge > 0.45) {
        kart.boostT = Math.max(kart.boostT, kart.driftCharge > 1.15 ? 1.25 : 0.7);
        fx.onDriftBoost(kart, kart.driftCharge > 1.15);
      }
      kart.drifting = false;
      kart.driftCharge = 0;
    } else {
      kart.driftCharge = Math.min(1.6, kart.driftCharge + dt);
    }
  }

  // steering: sharper while drifting, calmer at full speed
  const speed01 = Math.min(1, Math.abs(fwd) / BASE_TOP);
  let turnRate = (2.55 - speed01 * 0.75) * (kart.drifting ? 1.5 : 1);
  if (kart.surface === 'grass') turnRate *= 0.8;
  const steerAmount = kart.drifting
    ? kart.driftDir * (0.55 + 0.45 * Math.abs(input.steer))
    : input.steer;
  if (Math.abs(fwd) > 12) {
    kart.angle += steerAmount * turnRate * dt * Math.sign(fwd);
  }
  kart.steerVis += (input.steer - kart.steerVis) * Math.min(1, dt * 10);

  // engine, brake and boost along the nose
  const top = (kart.boostT > 0 ? BOOST_TOP : BASE_TOP) * surfaceTop;
  if (input.throttle > 0) {
    const accel = (kart.boostT > 0 ? 520 : 330) * surfaceAccel;
    fwd += accel * input.throttle * dt * Math.max(0, 1 - fwd / (top * 1.12));
  } else if (input.throttle < 0) {
    if (fwd > 20) fwd -= 560 * dt;                       // brake
    else fwd = Math.max(-REVERSE_TOP, fwd - 240 * dt);  // reverse
  }
  // rolling drag toward the surface top speed
  if (fwd > top) fwd = Math.max(top, fwd - 300 * dt);
  fwd -= fwd * 0.16 * dt;
  if (kart.surface === 'grass') fwd -= fwd * 0.9 * dt;

  // grip: kill sideways slide, less of it while drifting or on dirt
  const grip = kart.drifting ? 2.1 : kart.surface === 'dirt' ? 5.5 : 8.5;
  lat *= Math.exp(-grip * dt);
  if (kart.drifting) lat += kart.driftDir * fwd * 0.55 * dt;

  const nfx = Math.cos(kart.angle), nfy = Math.sin(kart.angle);
  kart.vx = nfx * fwd - nfy * lat;
  kart.vy = nfy * fwd + nfx * lat;
  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  kart.speed = Math.hypot(kart.vx, kart.vy);
  kart.forwardSpeed = fwd;

  // boost pads
  if (kart.boostT <= 0.15) {
    for (const pad of BOOST_PADS) {
      if (Math.hypot(kart.x - pad.x, kart.y - pad.y) < 42) {
        kart.boostT = Math.max(kart.boostT, 1.1);
        fx.onPad(kart);
        break;
      }
    }
  }

  trackProgress(kart, dt);
}

// Map the kart onto the centerline and accumulate race distance. The window
// search in nearestIndex lets the dirt shortcut register as progress, while
// the per-step clamp stops a spin or a shove from farming distance.
function trackProgress(kart, dt) {
  const idx = nearestIndex(kart.x, kart.y, kart.idx);
  kart.idx = idx;
  const s = CENTERLINE[idx].s;
  let delta = s - kart.s;
  if (delta > TRACK_LENGTH / 2) delta -= TRACK_LENGTH;
  if (delta < -TRACK_LENGTH / 2) delta += TRACK_LENGTH;
  const cap = Math.max(26, kart.speed * dt * 2.6);
  delta = Math.max(-cap, Math.min(cap, delta));
  kart.total += delta;
  kart.s = s;
}

// AI driver: aim at a point up the racing line, brake for curvature, take
// the dirt cut on its chosen lap, and use items after a human-ish delay.
// Returns {input, useItem}.
export function aiDrive(kart, state, dt) {
  const ai = kart.ai;
  const look = 130 + kart.speed * 0.55;
  let target;
  const onShortcutLap = ai.shortcutLap === kart.lap;
  const cutEntryS = TRACK_LENGTH * 0.425;
  const cutExitS = TRACK_LENGTH * 0.63;
  const sNow = ((kart.s % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  const nearCut = distanceToShortcut(kart.x, kart.y) < 300;
  const takingCut = onShortcutLap
    && sNow > cutEntryS - 340 && sNow < cutExitS - 60
    && (sNow < cutEntryS + 90 || nearCut);
  if (takingCut) {
    // follow waypoints along the dirt chord, then rejoin past the hairpin
    const dx = SHORTCUT.bx - SHORTCUT.ax, dy = SHORTCUT.by - SHORTCUT.ay;
    const t = ((kart.x - SHORTCUT.ax) * dx + (kart.y - SHORTCUT.ay) * dy) / (dx * dx + dy * dy);
    if (t < 0.12) target = { x: SHORTCUT.ax + dx * 0.18, y: SHORTCUT.ay + dy * 0.18 };
    else if (t < 0.45) target = { x: SHORTCUT.ax + dx * 0.55, y: SHORTCUT.ay + dy * 0.55 };
    else if (t < 0.8) target = { x: SHORTCUT.ax + dx * 0.92, y: SHORTCUT.ay + dy * 0.92 };
    else target = pointAt(cutExitS + 300, 0);
  } else {
    const lane = ai.lane + Math.sin(state.raceTime * 0.35 + ai.wobble) * 22;
    target = pointAt(kart.s + look, Math.max(-HALF_W + 26, Math.min(HALF_W - 26, lane)));
  }
  const want = Math.atan2(target.y - kart.y, target.x - kart.x);
  const err = angleDelta(want, kart.angle);
  const steer = Math.max(-1, Math.min(1, err * 2.4));

  // curvature ahead sets the cornering speed
  const here = CENTERLINE[kart.idx];
  const ahead = CENTERLINE[(kart.idx + 46) % SAMPLES];
  const bend = Math.abs(angleDelta(Math.atan2(ahead.ty, ahead.tx), Math.atan2(here.ty, here.tx)));
  let cornerTop = BASE_TOP * (1 - Math.min(0.52, bend * 0.85));
  if (takingCut) cornerTop = BASE_TOP * 0.82; // the chord is straight, just dusty
  // gentle rubber-banding keeps the pack honest but beatable
  const player = state.player;
  const gap = kart.total - player.total;
  let pace = ai.skill;
  if (gap < -900) pace *= 1.045;
  else if (gap > 1100) pace *= 0.955;
  cornerTop *= pace;

  let throttle = 1;
  if (kart.forwardSpeed > cornerTop + 26) throttle = -0.55;
  else if (kart.forwardSpeed > cornerTop) throttle = 0.15;
  if (Math.abs(err) > 2.2) throttle = -1; // facing backwards: reverse out

  const drift = Math.abs(err) > 0.62 && kart.forwardSpeed > 265 && bend > 0.55;

  let useItem = false;
  if (kart.item) {
    ai.itemDelay -= dt;
    if (ai.itemDelay <= 0) {
      useItem = true;
      ai.itemDelay = 1.2 + Math.random() * 3.2;
    }
  }
  return { input: { throttle, steer, drift }, useItem };
}

// Soft body contact: push overlapping karts apart and scrub a little speed.
export function collideKarts(state, fx) {
  const karts = state.karts;
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i], b = karts[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const minD = 46;
      if (d > 0.01 && d < minD) {
        const push = (minD - d) / 2;
        const nx = dx / d, ny = dy / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel < 0) {
          const impulse = -rel * 0.42;
          a.vx -= nx * impulse; a.vy -= ny * impulse;
          b.vx += nx * impulse; b.vy += ny * impulse;
          if (-rel > 130) fx.onCrash(a, b);
        }
      }
    }
  }
}

// Rank by finished time, then by race distance.
export function rankKarts(karts) {
  const order = [...karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.total - a.total;
  });
  order.forEach((kart, i) => { kart.position = i + 1; });
  return order;
}
