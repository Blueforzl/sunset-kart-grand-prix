// render.js — everything the player sees: karts with drivers and shadows,
// particles, the big readable HUD (position, lap, speed, item, minimap),
// and the title, pause and results screens over the live circuit.

import { VIEW_W, VIEW_H, CENTERLINE, WORLD, TOTAL_LAPS, drawTrack } from './track.js';
import { drawItems, drawItemIcon, ITEM_DEFS } from './items.js';

export function formatTime(seconds) {
  if (seconds == null || seconds < 0) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}

export function ordinal(n) {
  return n + (['th', 'st', 'nd', 'rd'][((n % 100) > 10 && (n % 100) < 14) ? 0 : Math.min(n % 10, 4)] || 'th');
}

// ---------- particles ----------

export function spawnParticles(state, x, y, opts) {
  const count = opts.count || 8;
  for (let i = 0; i < count; i++) {
    const a = (opts.angle ?? Math.random() * Math.PI * 2) + (Math.random() - 0.5) * (opts.spread ?? Math.PI * 2);
    const sp = (opts.speed || 60) * (0.4 + Math.random() * 0.9);
    state.particles.push({
      x, y,
      vx: Math.cos(a) * sp + (opts.vx || 0),
      vy: Math.sin(a) * sp + (opts.vy || 0),
      life: opts.life || 0.6, maxLife: opts.life || 0.6,
      size: opts.size || 7, color: opts.color || 'rgba(255,255,255,0.8)',
      grow: opts.grow || 10,
    });
  }
}

export function updateParticles(state, dt) {
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.life -= dt;
    if (p.life <= 0) { state.particles.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.max(0, 1 - 2.2 * dt);
    p.vy *= Math.max(0, 1 - 2.2 * dt);
    p.size += p.grow * dt;
  }
}

function drawParticles(ctx, state) {
  for (const p of state.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1, p.size), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ---------- karts ----------

function drawWheel(ctx, x, y, steer) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(steer);
  ctx.fillStyle = '#22222a';
  ctx.beginPath();
  ctx.roundRect(-8, -5.5, 16, 11, 4);
  ctx.fill();
  ctx.fillStyle = '#c9c9d4';
  ctx.beginPath();
  ctx.arc(0, 0, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawKart(ctx, kart, time) {
  ctx.save();
  ctx.translate(kart.x, kart.y);

  // boost flames behind the exhausts
  if (kart.boostT > 0) {
    const flick = 26 + Math.sin(time * 42 + kart.slot * 2) * 9;
    for (const side of [-9, 9]) {
      ctx.save();
      ctx.translate(-24, side);
      ctx.rotate(kart.angle + Math.PI);
      const flame = ctx.createLinearGradient(0, 0, flick + 22, 0);
      flame.addColorStop(0, 'rgba(255,240,180,0.95)');
      flame.addColorStop(0.4, 'rgba(255,150,40,0.9)');
      flame.addColorStop(1, 'rgba(230,57,70,0)');
      ctx.fillStyle = flame;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(flick + 22, 0);
      ctx.lineTo(0, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.rotate(kart.angle);
  // soft shadow
  ctx.fillStyle = 'rgba(20,16,40,0.30)';
  ctx.beginPath();
  ctx.ellipse(3, 7, 30, 19, 0, 0, Math.PI * 2);
  ctx.fill();

  drawWheel(ctx, 17, -17, kart.steerVis * 0.45);
  drawWheel(ctx, 17, 17, kart.steerVis * 0.45);
  drawWheel(ctx, -17, -18, 0);
  drawWheel(ctx, -17, 18, 0);

  // body shell with a sunset sheen
  const shell = ctx.createLinearGradient(-26, -16, 28, 16);
  shell.addColorStop(0, kart.color);
  shell.addColorStop(0.55, kart.color);
  shell.addColorStop(1, kart.accent);
  ctx.fillStyle = shell;
  ctx.strokeStyle = 'rgba(30,20,50,0.55)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(30, 0);
  ctx.quadraticCurveTo(28, -13, 12, -15);
  ctx.lineTo(-16, -16);
  ctx.quadraticCurveTo(-27, -15, -27, -6);
  ctx.lineTo(-27, 6);
  ctx.quadraticCurveTo(-27, 15, -16, 16);
  ctx.lineTo(12, 15);
  ctx.quadraticCurveTo(28, 13, 30, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // nose stripe and side pods
  ctx.fillStyle = kart.accent;
  ctx.beginPath();
  ctx.moveTo(30, 0); ctx.lineTo(8, -6); ctx.lineTo(8, 6);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(-14, -19, 20, 6);
  ctx.fillRect(-14, 13, 20, 6);
  // rear wing
  ctx.fillStyle = kart.accent;
  ctx.strokeStyle = 'rgba(30,20,50,0.5)';
  ctx.beginPath();
  ctx.roundRect(-31, -19, 9, 38, 3);
  ctx.fill(); ctx.stroke();
  // seat and driver
  ctx.fillStyle = '#2b2b36';
  ctx.beginPath();
  ctx.ellipse(-6, 0, 13, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = kart.color;
  ctx.beginPath();
  ctx.ellipse(-4, 0, 9.5, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  // steering wheel
  ctx.strokeStyle = '#1d1d26';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.arc(8, 0, 6.5, 0, Math.PI * 2);
  ctx.stroke();
  // helmet with visor and stripe
  ctx.fillStyle = kart.helmet;
  ctx.strokeStyle = 'rgba(30,20,50,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(-5, 0, 8.6, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = kart.color;
  ctx.fillRect(-13.4, -2.6, 17, 5.2);
  ctx.fillStyle = '#22304a';
  ctx.beginPath();
  ctx.ellipse(1.5, 0, 3.6, 6.4, 0, -Math.PI / 2, Math.PI / 2);
  ctx.fill();

  ctx.restore();

  // shield bubble
  if (kart.shieldT > 0) {
    ctx.save();
    ctx.translate(kart.x, kart.y);
    const pulse = 1 + Math.sin(time * 5 + kart.slot) * 0.05;
    const bubble = ctx.createRadialGradient(-12, -14, 6, 0, 0, 46 * pulse);
    bubble.addColorStop(0, 'rgba(255,255,255,0.10)');
    bubble.addColorStop(0.75, 'rgba(120,230,220,0.16)');
    bubble.addColorStop(1, 'rgba(78,205,196,0.55)');
    ctx.fillStyle = bubble;
    ctx.strokeStyle = 'rgba(190,255,248,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 44 * pulse, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.ellipse(-16, -20, 11, 5, -0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // spin stars
  if (kart.spinT > 0) {
    ctx.save();
    ctx.translate(kart.x, kart.y - 30);
    for (let i = 0; i < 3; i++) {
      const a = time * 7 + (i / 3) * Math.PI * 2;
      const sx = Math.cos(a) * 20, sy = Math.sin(a) * 7;
      ctx.fillStyle = '#ffd93d';
      ctx.strokeStyle = '#9a6a00';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const r = k % 2 ? 3.4 : 7.5;
        const aa = -Math.PI / 2 + (k / 10) * Math.PI * 2 + time * 3;
        const px = sx + Math.cos(aa) * r, py = sy + Math.sin(aa) * r;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  // name plate
  ctx.save();
  ctx.translate(kart.x, kart.y - 44);
  ctx.font = '800 16px "Trebuchet MS", Verdana, sans-serif';
  const label = kart.isPlayer ? 'YOU' : kart.name;
  const w = ctx.measureText(label).width + 18;
  ctx.fillStyle = kart.isPlayer ? 'rgba(230,57,70,0.92)' : 'rgba(29,24,54,0.78)';
  ctx.beginPath();
  ctx.roundRect(-w / 2, -13, w, 24, 12);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, 0);
  if (kart.isPlayer) {
    ctx.fillStyle = '#e63946';
    ctx.beginPath();
    ctx.moveTo(-7, 12); ctx.lineTo(7, 12); ctx.lineTo(0, 21);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// ---------- HUD ----------

function panel(ctx, x, y, w, h, radius = 16) {
  ctx.save();
  ctx.fillStyle = 'rgba(29,24,54,0.72)';
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawMinimap(ctx, state, x, y, w, h) {
  panel(ctx, x, y, w, h, 14);
  const sx = (w - 24) / (WORLD.maxX - WORLD.minX);
  const sy = (h - 24) / (WORLD.maxY - WORLD.minY);
  const s = Math.min(sx, sy);
  const ox = x + w / 2 - ((WORLD.minX + WORLD.maxX) / 2) * s;
  const oy = y + h / 2 - ((WORLD.minY + WORLD.maxY) / 2) * s;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  CENTERLINE.forEach((p, i) => {
    const px = ox + p.x * s, py = oy + p.y * s;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = '#ffb26b';
  ctx.lineWidth = 3.4;
  ctx.stroke();
  for (const kart of state.karts) {
    ctx.fillStyle = kart.color;
    ctx.strokeStyle = kart.isPlayer ? '#ffffff' : 'rgba(29,24,54,0.8)';
    ctx.lineWidth = kart.isPlayer ? 3 : 1.6;
    ctx.beginPath();
    ctx.arc(ox + kart.x * s, oy + kart.y * s, kart.isPlayer ? 7 : 5.4, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

export function drawHUD(ctx, state, time) {
  const player = state.player;
  ctx.save();
  ctx.textBaseline = 'middle';

  // position + lap, top left, huge
  panel(ctx, 22, 20, 252, 128);
  ctx.fillStyle = '#ffb26b';
  ctx.font = '900 21px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('POSITION', 42, 48);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 62px "Arial Black", Verdana, sans-serif';
  ctx.fillText(ordinal(player.position), 40, 98);
  ctx.font = '900 30px "Arial Black", Verdana, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText('/ 8', 168, 104);

  panel(ctx, 22, 160, 252, 84);
  ctx.fillStyle = '#ffb26b';
  ctx.font = '900 20px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillText('LAP', 42, 184);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 46px "Arial Black", Verdana, sans-serif';
  ctx.fillText(Math.min(player.lap, TOTAL_LAPS) + ' / ' + TOTAL_LAPS, 40, 220);

  // race clock + best lap, top right
  panel(ctx, VIEW_W - 292, 20, 270, 104);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffb26b';
  ctx.font = '900 19px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillText('TIME', VIEW_W - 44, 44);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 40px "Arial Black", Verdana, sans-serif';
  ctx.fillText(formatTime(state.raceTime), VIEW_W - 44, 78);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '800 20px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillText('BEST LAP  ' + formatTime(player.bestLap || -1), VIEW_W - 44, 108);

  // live standings strip, right side
  panel(ctx, VIEW_W - 292, 136, 270, 8 * 30 + 18);
  ctx.textAlign = 'left';
  state.order.forEach((kart, i) => {
    const y = 160 + i * 30;
    ctx.fillStyle = kart.color;
    ctx.beginPath();
    ctx.roundRect(VIEW_W - 276, y - 11, 22, 22, 6);
    ctx.fill();
    ctx.fillStyle = kart.isPlayer ? '#ffd93d' : '#ffffff';
    ctx.font = (kart.isPlayer ? '900' : '700') + ' 21px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillText((i + 1) + '. ' + kart.name, VIEW_W - 244, y + 1);
    if (kart.finished) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.font = '700 18px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillText(formatTime(kart.finishTime), VIEW_W - 44, y + 1);
      ctx.textAlign = 'left';
    }
  });

  // item slot, bottom left
  panel(ctx, 22, VIEW_H - 168, 252, 146);
  ctx.fillStyle = '#ffb26b';
  ctx.font = '900 19px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('ITEM  [E]', 42, VIEW_H - 140);
  if (player.item) {
    const pop = 1 + Math.max(0, 0.35 - player.itemAge) * 0.9;
    drawItemIcon(ctx, player.item, 92, VIEW_H - 84, 84 * pop);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 24px "Arial Black", Verdana, sans-serif';
    const name = ITEM_DEFS[player.item].name;
    const words = name.split(' ');
    words.forEach((word, i) => ctx.fillText(word, 148, VIEW_H - 98 + i * 30));
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.roundRect(56, VIEW_H - 122, 74, 74, 14);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '800 20px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillText('grab a', 148, VIEW_H - 98);
    ctx.fillText('glowing box!', 148, VIEW_H - 70);
  }
  if (player.shieldT > 0) {
    ctx.fillStyle = '#7ef0e4';
    ctx.font = '900 19px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillText('SHIELD UP', 42, VIEW_H - 36);
  }

  // speedometer, bottom right
  const kmh = Math.round(Math.abs(player.forwardSpeed) * 0.32);
  panel(ctx, VIEW_W - 292, VIEW_H - 150, 270, 128);
  ctx.textAlign = 'right';
  ctx.fillStyle = player.boostT > 0 ? '#ffd93d' : '#ffffff';
  ctx.font = '900 68px "Arial Black", Verdana, sans-serif';
  ctx.fillText(String(kmh), VIEW_W - 118, VIEW_H - 92);
  ctx.fillStyle = '#ffb26b';
  ctx.font = '900 24px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillText('km/h', VIEW_W - 44, VIEW_H - 70);
  // speed bar
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  ctx.roundRect(VIEW_W - 268, VIEW_H - 50, 224, 16, 8);
  ctx.fill();
  const frac = Math.min(1, Math.abs(player.forwardSpeed) / 585);
  const barGrad = ctx.createLinearGradient(VIEW_W - 268, 0, VIEW_W - 44, 0);
  barGrad.addColorStop(0, '#4ecdc4');
  barGrad.addColorStop(0.6, '#ffd93d');
  barGrad.addColorStop(1, '#e63946');
  ctx.fillStyle = barGrad;
  ctx.beginPath();
  ctx.roundRect(VIEW_W - 268, VIEW_H - 50, Math.max(16, 224 * frac), 16, 8);
  ctx.fill();
  if (player.drifting) {
    ctx.fillStyle = player.driftCharge > 1.15 ? '#ff9f1c' : '#7ef0e4';
    ctx.font = '900 21px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillText(player.driftCharge > 1.15 ? 'DRIFT BOOST READY!' : 'DRIFTING...', VIEW_W - 44, VIEW_H - 128);
  } else if (player.surface === 'grass') {
    ctx.fillStyle = '#a7e08b';
    ctx.font = '900 21px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillText('OFF ROAD!', VIEW_W - 44, VIEW_H - 128);
  } else if (player.surface === 'dirt') {
    ctx.fillStyle = '#e9c46a';
    ctx.font = '900 21px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillText('DIRT CUT!', VIEW_W - 44, VIEW_H - 128);
  }

  drawMinimap(ctx, state, VIEW_W - 292, VIEW_H - 356, 270, 192);

  // center announcements
  if (state.message && time < state.message.until) {
    const remain = state.message.until - time;
    const scale = remain > state.message.dur - 0.22 ? 1.35 - (state.message.dur - remain) * 1.6 : 1;
    ctx.save();
    ctx.translate(VIEW_W / 2, 190);
    ctx.scale(scale, scale);
    ctx.globalAlpha = Math.min(1, remain / 0.35);
    ctx.textAlign = 'center';
    ctx.font = '900 64px "Arial Black", Verdana, sans-serif';
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(29,24,54,0.85)';
    ctx.strokeText(state.message.text, 0, 0);
    ctx.fillStyle = state.message.color || '#ffd93d';
    ctx.fillText(state.message.text, 0, 0);
    if (state.message.sub) {
      ctx.font = '800 27px "Trebuchet MS", Verdana, sans-serif';
      ctx.lineWidth = 7;
      ctx.strokeText(state.message.sub, 0, 52);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(state.message.sub, 0, 52);
    }
    ctx.restore();
  }
  ctx.restore();
}

// ---------- full scene ----------

export function drawScene(ctx, state, time) {
  const cam = state.camera;
  ctx.save();
  // sunset sky frame around the world view
  const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  sky.addColorStop(0, '#3d1d5e');
  sky.addColorStop(0.5, '#b56576');
  sky.addColorStop(1, '#ff9a76');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.translate(VIEW_W / 2 - cam.x, VIEW_H / 2 - cam.y);
  drawTrack(ctx, cam, time);
  drawItems(ctx, state, time);
  drawParticles(ctx, state);
  const sorted = [...state.karts].sort((a, b) => a.y - b.y);
  for (const kart of sorted) drawKart(ctx, kart, time);
  ctx.restore();

  // warm vignette
  const vig = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.42, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.95);
  vig.addColorStop(0, 'rgba(255,140,60,0)');
  vig.addColorStop(1, 'rgba(61,29,94,0.34)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

// ---------- screens ----------

function bigTitle(ctx, y, size) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const grad = ctx.createLinearGradient(0, y - size, 0, y + size);
  grad.addColorStop(0, '#fff3d6');
  grad.addColorStop(0.45, '#ffd93d');
  grad.addColorStop(0.75, '#ff7b54');
  grad.addColorStop(1, '#e63946');
  ctx.font = '900 ' + size + 'px "Arial Black", Verdana, sans-serif';
  ctx.lineWidth = size / 6;
  ctx.strokeStyle = 'rgba(43,16,85,0.92)';
  ctx.lineJoin = 'round';
  ctx.strokeText('SUNSET KART', VIEW_W / 2, y);
  ctx.fillStyle = grad;
  ctx.fillText('SUNSET KART', VIEW_W / 2, y);
  ctx.font = '900 ' + Math.round(size * 0.62) + 'px "Arial Black", Verdana, sans-serif';
  ctx.lineWidth = size / 9;
  ctx.strokeText('GRAND PRIX', VIEW_W / 2, y + size * 0.82);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('GRAND PRIX', VIEW_W / 2, y + size * 0.82);
  ctx.restore();
}

export function drawTitle(ctx, state, time) {
  ctx.save();
  ctx.fillStyle = 'rgba(43,16,85,0.34)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  bigTitle(ctx, 128, 92);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 27px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillText('8 karts · 3 laps · items, drifts and a dirt shortcut at Sunset Bay', VIEW_W / 2, 312);

  panel(ctx, VIEW_W / 2 - 430, 348, 860, 252, 22);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffb26b';
  ctx.font = '900 24px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillText('HOW TO RACE', VIEW_W / 2 - 392, 386);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 25px "Trebuchet MS", Verdana, sans-serif';
  const lines = [
    'W / Up ............ accelerate        S / Down ..... brake + reverse',
    'A D / Arrows ...... steer             Shift / Space  drift, release to boost',
    'E / Enter ......... use item          P pause        M mute        R restart',
  ];
  lines.forEach((line, i) => ctx.fillText(line, VIEW_W / 2 - 392, 428 + i * 40));
  // item legend
  const kinds = ['turbo', 'shield', 'oil', 'plane'];
  kinds.forEach((kind, i) => {
    const x = VIEW_W / 2 - 392 + i * 214;
    drawItemIcon(ctx, kind, x + 26, 552, 50);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 18px "Trebuchet MS", Verdana, sans-serif';
    ctx.textAlign = 'left';
    const words = ITEM_DEFS[kind].name.split(' ');
    words.forEach((word, w) => ctx.fillText(word, x + 58, 552 + (w - (words.length - 1) / 2) * 22));
  });

  const blink = 0.65 + 0.35 * Math.sin(time * 4);
  ctx.save();
  ctx.globalAlpha = blink;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd93d';
  ctx.font = '900 40px "Arial Black", Verdana, sans-serif';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(43,16,85,0.9)';
  ctx.strokeText('PRESS ENTER OR CLICK TO RACE', VIEW_W / 2, 676);
  ctx.fillText('PRESS ENTER OR CLICK TO RACE', VIEW_W / 2, 676);
  ctx.restore();
  ctx.restore();
}

export function drawCountdown(ctx, state) {
  const n = Math.ceil(state.countdownT);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const frac = state.countdownT - Math.floor(state.countdownT);
  const scale = 1 + frac * 0.45;
  ctx.translate(VIEW_W / 2, 262);
  ctx.scale(scale, scale);
  ctx.font = '900 158px "Arial Black", Verdana, sans-serif';
  ctx.lineWidth = 26;
  ctx.strokeStyle = 'rgba(43,16,85,0.92)';
  ctx.lineJoin = 'round';
  const text = state.countdownT > 0.05 ? String(Math.max(1, n)) : 'GO!';
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = text === 'GO!' ? '#7bf1a8' : '#ffd93d';
  ctx.fillText(text, 0, 0);
  ctx.restore();
  // start lights
  ctx.save();
  const lit = 4 - Math.max(1, n);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < lit ? '#e63946' : 'rgba(29,24,54,0.75)';
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(VIEW_W / 2 - 70 + i * 70, 112, 26, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

export function drawFinish(ctx, state, time) {
  ctx.save();
  ctx.fillStyle = 'rgba(43,16,85,0.42)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const player = state.player;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 74px "Arial Black", Verdana, sans-serif';
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(43,16,85,0.92)';
  ctx.lineJoin = 'round';
  const headline = player.position === 1 ? 'YOU WIN!' : 'FINISHED ' + ordinal(player.position).toUpperCase();
  ctx.strokeText(headline, VIEW_W / 2, 104);
  const grad = ctx.createLinearGradient(0, 60, 0, 150);
  grad.addColorStop(0, '#fff3d6');
  grad.addColorStop(1, '#ff7b54');
  ctx.fillStyle = grad;
  ctx.fillText(headline, VIEW_W / 2, 104);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 27px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillText(
    'Total ' + formatTime(player.finishTime) + '   ·   Best lap ' + formatTime(player.bestLap),
    VIEW_W / 2, 162);

  panel(ctx, VIEW_W / 2 - 330, 196, 660, 8 * 52 + 30, 22);
  state.order.forEach((kart, i) => {
    const y = 238 + i * 52;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,217,61,0.22)';
      ctx.beginPath();
      ctx.roundRect(VIEW_W / 2 - 308, y - 23, 616, 46, 12);
      ctx.fill();
    }
    ctx.fillStyle = kart.color;
    ctx.beginPath();
    ctx.roundRect(VIEW_W / 2 - 292, y - 17, 34, 34, 9);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = kart.isPlayer ? '#ffd93d' : '#ffffff';
    ctx.font = '900 30px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillText(ordinal(i + 1) + '  ' + kart.name, VIEW_W / 2 - 240, y + 1);
    ctx.textAlign = 'right';
    ctx.font = '700 26px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(kart.finished ? formatTime(kart.finishTime) : 'DNF', VIEW_W / 2 + 292, y + 1);
  });

  const blink = 0.65 + 0.35 * Math.sin(time * 4);
  ctx.save();
  ctx.globalAlpha = blink;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd93d';
  ctx.font = '900 34px "Arial Black", Verdana, sans-serif';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(43,16,85,0.9)';
  ctx.strokeText('PRESS R OR CLICK TO RACE AGAIN', VIEW_W / 2, 716);
  ctx.fillText('PRESS R OR CLICK TO RACE AGAIN', VIEW_W / 2, 716);
  ctx.restore();
  ctx.restore();
}

export function drawPause(ctx) {
  ctx.save();
  ctx.fillStyle = 'rgba(43,16,85,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 76px "Arial Black", Verdana, sans-serif';
  ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2 - 40);
  ctx.font = '800 27px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillText('P / Esc to resume · R to restart · M to mute', VIEW_W / 2, VIEW_H / 2 + 36);
  ctx.restore();
}
