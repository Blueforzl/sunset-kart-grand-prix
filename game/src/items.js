// items.js — item boxes on the racing line and the four original items:
// Turbo Star (boost), Bubble Shield, Oil Slick and the homing Paper Plane.
// Trailing karts draw stronger items, so comebacks are always live.

import { pointAt, TRACK_LENGTH } from './track.js';

export const ITEM_DEFS = {
  turbo:  { name: 'TURBO STAR',    color: '#ffb703', dark: '#9a6a00' },
  shield: { name: 'BUBBLE SHIELD', color: '#4ecdc4', dark: '#1d6f6a' },
  oil:    { name: 'OIL SLICK',     color: '#5a4a7a', dark: '#2c2140' },
  plane:  { name: 'PAPER PLANE',   color: '#f5f2ea', dark: '#8a8578' },
};

// Rows of three glowing boxes across the road at five points of the lap.
export function makeItemBoxes() {
  const boxes = [];
  for (const frac of [0.16, 0.38, 0.55, 0.72, 0.93]) {
    for (const lat of [-56, 0, 56]) {
      const p = pointAt(TRACK_LENGTH * frac, lat);
      boxes.push({ x: p.x, y: p.y, active: true, respawnT: 0, phase: frac * 20 + lat });
    }
  }
  return boxes;
}

// Position-weighted draw: the leader mostly gets defence, the back of the
// field gets the plane and the star.
export function rollItem(position, fieldSize, rnd = Math.random) {
  const back = fieldSize > 1 ? (position - 1) / (fieldSize - 1) : 0; // 0 leader, 1 last
  const weights = [
    ['turbo', 2.2 + back * 2.6],
    ['shield', 3.0 - back * 1.2],
    ['oil', 2.6 - back * 1.4],
    ['plane', 0.4 + back * 3.4],
  ];
  let total = 0;
  for (const [, w] of weights) total += w;
  let pick = rnd() * total;
  for (const [kind, w] of weights) {
    pick -= w;
    if (pick <= 0) return kind;
  }
  return 'turbo';
}

// Fire the kart's held item. fx carries sound/toast hooks from main.js so
// this module never imports audio or UI.
export function useItem(state, kart, fx) {
  const kind = kart.item;
  if (!kind || kart.spinT > 0) return;
  kart.item = null;
  if (kind === 'turbo') {
    kart.boostT = Math.max(kart.boostT, 1.9);
    fx.onBoost(kart);
  } else if (kind === 'shield') {
    kart.shieldT = 9;
    fx.onShield(kart);
  } else if (kind === 'oil') {
    const back = 44;
    state.oils.push({
      x: kart.x - Math.cos(kart.angle) * back,
      y: kart.y - Math.sin(kart.angle) * back,
      life: 22, owner: kart, armT: 0.8,
    });
    fx.onOil(kart);
  } else if (kind === 'plane') {
    // nearest rival ahead of the thrower, by race progress
    let target = null, bestGap = Infinity;
    for (const other of state.karts) {
      if (other === kart || other.finished) continue;
      const gap = other.total - kart.total;
      if (gap > -40 && gap < bestGap) { bestGap = gap; target = other; }
    }
    state.planes.push({
      x: kart.x + Math.cos(kart.angle) * 40,
      y: kart.y + Math.sin(kart.angle) * 40,
      angle: kart.angle, speed: 560, target, owner: kart, life: 6,
    });
    fx.onPlane(kart);
  }
}

// One spin, exactly once: a shield eats the hit instead.
export function hitKart(state, kart, fx) {
  if (kart.spinT > 0 || kart.finished) return;
  if (kart.shieldT > 0) {
    kart.shieldT = 0;
    fx.onShieldPop(kart);
    return;
  }
  kart.spinT = 1.15;
  kart.boostT = 0;
  kart.driftCharge = 0;
  fx.onSpin(kart);
}

export function updateItems(state, dt, fx) {
  // boxes: pickup + respawn
  for (const box of state.boxes) {
    if (!box.active) {
      box.respawnT -= dt;
      if (box.respawnT <= 0) box.active = true;
      continue;
    }
    for (const kart of state.karts) {
      if (kart.item || kart.finished) continue;
      const d = Math.hypot(kart.x - box.x, kart.y - box.y);
      if (d < 40) {
        box.active = false;
        box.respawnT = 6;
        kart.item = rollItem(kart.position, state.karts.length);
        kart.itemAge = 0;
        fx.onPickup(kart, kart.item);
        break;
      }
    }
  }
  // oil slicks
  for (let i = state.oils.length - 1; i >= 0; i--) {
    const oil = state.oils[i];
    oil.life -= dt;
    oil.armT -= dt;
    if (oil.life <= 0) { state.oils.splice(i, 1); continue; }
    if (oil.armT > 0) continue;
    for (const kart of state.karts) {
      if (kart === oil.owner || kart.spinT > 0) continue;
      if (Math.hypot(kart.x - oil.x, kart.y - oil.y) < 34) {
        state.oils.splice(i, 1);
        hitKart(state, kart, fx);
        break;
      }
    }
  }
  // homing paper planes
  for (let i = state.planes.length - 1; i >= 0; i--) {
    const plane = state.planes[i];
    plane.life -= dt;
    if (plane.life <= 0) { state.planes.splice(i, 1); continue; }
    const target = plane.target;
    if (target && !target.finished) {
      const want = Math.atan2(target.y - plane.y, target.x - plane.x);
      let turn = want - plane.angle;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      plane.angle += Math.max(-3.4 * dt, Math.min(3.4 * dt, turn));
      if (Math.hypot(target.x - plane.x, target.y - plane.y) < 38) {
        state.planes.splice(i, 1);
        hitKart(state, target, fx);
        continue;
      }
    }
    plane.x += Math.cos(plane.angle) * plane.speed * dt;
    plane.y += Math.sin(plane.angle) * plane.speed * dt;
    if (Math.random() < 0.7) {
      state.particles.push({
        x: plane.x, y: plane.y, vx: 0, vy: 0, life: 0.4, maxLife: 0.4,
        size: 5, color: 'rgba(255,255,255,0.8)', grow: 6,
      });
    }
  }
}

// ---------- drawing ----------

export function drawItemIcon(ctx, kind, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 40;
  ctx.scale(s, s);
  if (kind === 'turbo') {
    ctx.fillStyle = '#ffb703';
    ctx.strokeStyle = '#9a6a00';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 9 : 20;
      const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
      const px = Math.cos(a) * r, py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath(); ctx.arc(-4, -5, 4.5, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'shield') {
    const g = ctx.createRadialGradient(-7, -8, 3, 0, 0, 21);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.45, 'rgba(120,230,220,0.75)');
    g.addColorStop(1, 'rgba(46,160,180,0.85)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1d6f6a';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.ellipse(-8, -10, 6, 3.6, -0.7, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'oil') {
    ctx.fillStyle = '#2c2140';
    ctx.beginPath();
    ctx.ellipse(0, 4, 19, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-6, -4);
    ctx.quadraticCurveTo(0, -24, 7, -5);
    ctx.quadraticCurveTo(0, 0, -6, -4);
    ctx.fill();
    ctx.fillStyle = 'rgba(160,140,220,0.85)';
    ctx.beginPath(); ctx.ellipse(-6, 1, 7, 3.4, -0.4, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'plane') {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#8a8578';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(22, 0); ctx.lineTo(-16, -15); ctx.lineTo(-6, 0); ctx.lineTo(-16, 15);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(22, 0); ctx.lineTo(-6, 0);
    ctx.stroke();
    ctx.fillStyle = '#e63946';
    ctx.beginPath();
    ctx.moveTo(22, 0); ctx.lineTo(10, -4.5); ctx.lineTo(10, 4.5);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

export function drawItems(ctx, state, time) {
  // oil slicks under everything
  for (const oil of state.oils) {
    ctx.save();
    ctx.translate(oil.x, oil.y);
    const fade = Math.min(1, oil.life / 3);
    ctx.globalAlpha = 0.85 * fade;
    ctx.fillStyle = '#241a38';
    ctx.beginPath(); ctx.ellipse(0, 0, 34, 24, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(150,130,220,0.7)';
    ctx.beginPath(); ctx.ellipse(-9, -6, 13, 6, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(90,200,220,0.5)';
    ctx.beginPath(); ctx.ellipse(11, 7, 10, 5, 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // item boxes: spinning, bobbing, glowing cubes with a star
  for (const box of state.boxes) {
    if (!box.active) continue;
    const bob = Math.sin(time * 3 + box.phase) * 5;
    ctx.save();
    ctx.translate(box.x, box.y + bob);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(0, 26 - bob, 24, 8, 0, 0, Math.PI * 2); ctx.fill();
    const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 46);
    glow.addColorStop(0, 'rgba(255,214,90,0.75)');
    glow.addColorStop(1, 'rgba(255,160,60,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, 46, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(Math.sin(time * 2.2 + box.phase) * 0.28);
    const cube = ctx.createLinearGradient(-22, -22, 22, 22);
    cube.addColorStop(0, '#ffe29a');
    cube.addColorStop(0.5, '#ffb703');
    cube.addColorStop(1, '#fb8500');
    ctx.fillStyle = cube;
    ctx.strokeStyle = '#8a5200';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(-23, -23, 46, 46, 10);
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-16, -16, 32, 32, 7);
    ctx.stroke();
    drawItemIcon(ctx, 'turbo', 0, 0, 30);
    ctx.restore();
  }
  // paper planes in flight
  for (const plane of state.planes) {
    ctx.save();
    ctx.translate(plane.x, plane.y);
    ctx.rotate(plane.angle);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(-4, 14, 20, 6, 0, 0, Math.PI * 2); ctx.fill();
    drawItemIcon(ctx, 'plane', 0, 0, 52);
    ctx.restore();
  }
}
