// track.js — the Sunset Bay circuit: centerline geometry, surface tests,
// the dirt shortcut across the hairpin, boost pads and all trackside art.
// Everything is drawn with canvas paths; there are no image assets.

export const VIEW_W = 1280;
export const VIEW_H = 800;
export const HALF_W = 96;          // half the asphalt width, world units
export const DIRT_HALF_W = 58;     // half the shortcut dirt width
export const TOTAL_LAPS = 3;

// Control points of the closed loop, start/finish on the south straight,
// racing east. The north hairpin (points 7..11) can be cut by the dirt
// shortcut chord defined below.
const CONTROL = [
  [0, 720], [520, 745], [980, 720], [1300, 580], [1460, 320], [1400, 60],
  [1150, -110], [820, -130], [720, -400], [470, -470], [360, -250],
  [90, -170], [-220, -260], [-470, -140], [-560, 120], [-450, 380],
  [-640, 620], [-380, 765], [-140, 740],
];

// Dirt shortcut: a straight chord that skips the hairpin. Shorter than the
// asphalt arc but grip and top speed drop on dirt, so it rewards nerve.
export const SHORTCUT = { ax: 800, ay: -128, bx: 110, by: -168 };

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Sample the spline into an evenly usable polyline with tangents, normals
// and cumulative arc length.
function buildCenterline() {
  const pts = [];
  const n = CONTROL.length;
  const perSeg = 40;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n], p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n], p3 = CONTROL[(i + 2) % n];
    for (let j = 0; j < perSeg; j++) {
      const [x, y] = catmullRom(p0, p1, p2, p3, j / perSeg);
      pts.push({ x, y, tx: 1, ty: 0, nx: 0, ny: 1, s: 0 });
    }
  }
  let length = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    a.s = length;
    length += Math.hypot(b.x - a.x, b.y - a.y);
  }
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const next = pts[(i + 1) % pts.length];
    const dx = next.x - prev.x, dy = next.y - prev.y;
    const m = Math.hypot(dx, dy) || 1;
    pts[i].tx = dx / m; pts[i].ty = dy / m;
    pts[i].nx = -pts[i].ty; pts[i].ny = pts[i].tx;
  }
  return { pts, length };
}

const built = buildCenterline();
export const CENTERLINE = built.pts;
export const TRACK_LENGTH = built.length;
export const SAMPLES = CENTERLINE.length;

export function wrapS(s) {
  const L = TRACK_LENGTH;
  return ((s % L) + L) % L;
}

// Point on the racing surface at arc length s, offset sideways by lateral
// (positive = left of travel direction).
export function pointAt(s, lateral = 0) {
  const target = wrapS(s);
  // binary search the sample whose s brackets target
  let lo = 0, hi = SAMPLES - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (CENTERLINE[mid].s <= target) lo = mid; else hi = mid - 1;
  }
  const a = CENTERLINE[lo];
  const b = CENTERLINE[(lo + 1) % SAMPLES];
  const segLen = (lo === SAMPLES - 1 ? TRACK_LENGTH - a.s : b.s - a.s) || 1;
  const t = Math.min(1, Math.max(0, (target - a.s) / segLen));
  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  const nx = a.nx + (b.nx - a.nx) * t;
  const ny = a.ny + (b.ny - a.ny) * t;
  const tx = a.tx + (b.tx - a.tx) * t;
  const ty = a.ty + (b.ty - a.ty) * t;
  return { x: x + nx * lateral, y: y + ny * lateral, tx, ty, nx, ny, index: lo };
}

// Nearest centerline sample near a hint index (window search, so a kart on
// the shortcut still maps to the hairpin arc it is skipping).
export function nearestIndex(x, y, hint) {
  let best = hint, bestD = Infinity;
  const W = 150;
  for (let k = -W; k <= W; k++) {
    const i = ((hint + k) % SAMPLES + SAMPLES) % SAMPLES;
    const p = CENTERLINE[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

export function distanceToShortcut(x, y) {
  const { ax, ay, bx, by } = SHORTCUT;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = ((x - ax) * dx + (y - ay) * dy) / len2;
  t = Math.min(1, Math.max(0, t));
  const px = ax + dx * t, py = ay + dy * t;
  return Math.hypot(x - px, y - py);
}

// What a kart at (x, y) is driving on: 'asphalt' | 'dirt' | 'grass'.
// idx is the kart's tracked centerline sample.
export function surfaceAt(x, y, idx) {
  const p = CENTERLINE[idx];
  if (Math.hypot(x - p.x, y - p.y) <= HALF_W) return 'asphalt';
  if (distanceToShortcut(x, y) <= DIRT_HALF_W) return 'dirt';
  return 'grass';
}

// Boost pads: glowing chevron strips on the fast straights.
export const BOOST_PADS = [];
for (const frac of [0.055, 0.315, 0.685, 0.86]) {
  for (const lat of [-44, 44]) {
    const p = pointAt(TRACK_LENGTH * frac, lat);
    BOOST_PADS.push({ x: p.x, y: p.y, angle: Math.atan2(p.ty, p.tx) });
  }
}

// Deterministic scenery, placed once with a seeded generator and kept clear
// of the asphalt and the shortcut.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clearOfTrack(x, y, margin) {
  for (let i = 0; i < SAMPLES; i += 6) {
    const p = CENTERLINE[i];
    if (Math.hypot(x - p.x, y - p.y) < HALF_W + margin) return false;
  }
  return distanceToShortcut(x, y) > DIRT_HALF_W + margin;
}

export const DECOR = (() => {
  const rnd = mulberry32(20261223);
  const palms = [], tires = [], umbrellas = [], rocks = [];
  const scatter = (list, count, margin) => {
    let guard = 0;
    while (list.length < count && guard++ < count * 60) {
      const x = -950 + rnd() * 2750;
      const y = -780 + rnd() * 1900;
      if (clearOfTrack(x, y, margin)) list.push({ x, y, r: rnd() });
    }
  };
  scatter(palms, 90, 46);
  scatter(tires, 46, 26);
  scatter(umbrellas, 26, 60);
  scatter(rocks, 40, 30);
  return { palms, tires, umbrellas, rocks };
})();

// World bounds, for the minimap and camera clamping.
export const WORLD = { minX: -980, minY: -800, maxX: 1850, maxY: 1150 };

// ---------- drawing ----------

function tracePath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function strokeCenterline(ctx, width, style, dash) {
  ctx.save();
  ctx.lineWidth = width;
  ctx.strokeStyle = style;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  tracePath(ctx, CENTERLINE);
  ctx.stroke();
  ctx.restore();
}

function drawGround(ctx, cam) {
  // sunset-warm grass with mowing bands and a sandy infield wash
  const g = ctx.createLinearGradient(0, cam.y - VIEW_H / 2, 0, cam.y + VIEW_H / 2);
  g.addColorStop(0, '#7fb069');
  g.addColorStop(0.55, '#5da85c');
  g.addColorStop(1, '#4c9455');
  ctx.fillStyle = g;
  ctx.fillRect(cam.x - VIEW_W / 2 - 4, cam.y - VIEW_H / 2 - 4, VIEW_W + 8, VIEW_H + 8);
  ctx.save();
  ctx.globalAlpha = 0.10;
  ctx.fillStyle = '#ffffff';
  const band = 170;
  const x0 = Math.floor((cam.x - VIEW_W / 2) / band) * band;
  for (let x = x0; x < cam.x + VIEW_W / 2; x += band * 2) {
    ctx.fillRect(x, cam.y - VIEW_H / 2, band, VIEW_H);
  }
  ctx.restore();
  // infield lagoon
  ctx.save();
  ctx.fillStyle = '#3d9db8';
  ctx.beginPath();
  ctx.ellipse(430, 300, 330, 190, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(350, 250, 200, 90, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#e9d8a6';
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.ellipse(430, 300, 338, 198, -0.25, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawShortcut(ctx) {
  const { ax, ay, bx, by } = SHORTCUT;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#a97c50';
  ctx.lineWidth = DIRT_HALF_W * 2 + 22;
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  ctx.strokeStyle = '#c99a63';
  ctx.lineWidth = DIRT_HALF_W * 2;
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  // wheel ruts
  ctx.strokeStyle = 'rgba(120,82,45,0.55)';
  ctx.lineWidth = 7;
  for (const off of [-30, 30]) {
    const dx = bx - ax, dy = by - ay;
    const m = Math.hypot(dx, dy);
    const nx = -dy / m, ny = dx / m;
    ctx.beginPath();
    ctx.moveTo(ax + nx * off, ay + ny * off);
    ctx.lineTo(bx + nx * off, by + ny * off);
    ctx.stroke();
  }
  ctx.restore();
}

function drawStartLine(ctx) {
  const p = pointAt(0, 0);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(Math.atan2(p.ty, p.tx));
  const rows = 3, cols = 12, cell = (HALF_W * 2) / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 ? '#1d1d22' : '#f5f2ea';
      ctx.fillRect(-cell * 0.8 + r * cell * 0.55, -HALF_W + c * cell, cell * 0.55, cell);
    }
  }
  ctx.restore();
  // start gantry with the circuit name
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(Math.atan2(p.ty, p.tx));
  ctx.fillStyle = '#5b3a8c';
  ctx.fillRect(-14, -HALF_W - 74, 28, 74);
  ctx.fillRect(-14, HALF_W, 28, 74);
  const banner = ctx.createLinearGradient(0, -HALF_W - 78, 0, HALF_W + 78);
  banner.addColorStop(0, '#ff7b54');
  banner.addColorStop(0.5, '#ffb26b');
  banner.addColorStop(1, '#ff7b54');
  ctx.fillStyle = banner;
  ctx.fillRect(-16, -HALF_W - 78, 32, (HALF_W + 78) * 2);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = '#3d1d5e';
  ctx.font = '900 30px "Arial Black", Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SUNSET BAY', 0, 2);
  ctx.restore();
}

function drawBoostPads(ctx, time) {
  for (const pad of BOOST_PADS) {
    ctx.save();
    ctx.translate(pad.x, pad.y);
    ctx.rotate(pad.angle);
    const pulse = 0.75 + 0.25 * Math.sin(time * 6);
    ctx.fillStyle = 'rgba(46,196,230,' + (0.30 * pulse).toFixed(3) + ')';
    ctx.fillRect(-34, -30, 68, 60);
    ctx.strokeStyle = 'rgba(160,240,255,' + pulse.toFixed(3) + ')';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    for (const ox of [-20, 2]) {
      ctx.beginPath();
      ctx.moveTo(ox, -20); ctx.lineTo(ox + 20, 0); ctx.lineTo(ox, 20);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawPalm(ctx, x, y, r) {
  const lean = (r - 0.5) * 0.5;
  const h = 44 + r * 26;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath(); ctx.ellipse(8, 6, 26, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8a5a3b';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(lean * 22, -h * 0.6, lean * 40, -h);
  ctx.stroke();
  const tx = lean * 40, ty = -h;
  ctx.strokeStyle = '#2e7d46';
  ctx.lineWidth = 6;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + r * 3;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(
      tx + Math.cos(a) * 30, ty + Math.sin(a) * 22 - 12,
      tx + Math.cos(a) * 46, ty + Math.sin(a) * 34 + 8);
    ctx.stroke();
  }
  ctx.fillStyle = '#6d4c2f';
  ctx.beginPath(); ctx.arc(tx - 5, ty + 5, 5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(tx + 6, ty + 6, 5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawTireStack(ctx, x, y, r) {
  const cols = ['#e63946', '#f5f2ea', '#2a9d8f', '#f4a261'];
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.20)';
  ctx.beginPath(); ctx.ellipse(4, 5, 20, 9, 0, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = cols[Math.floor(r * 4 + i) % 4];
    ctx.beginPath(); ctx.arc(0, -i * 9, 16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#33333a';
    ctx.beginPath(); ctx.arc(0, -i * 9, 8, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawUmbrella(ctx, x, y, r) {
  const cols = ['#ff6b6b', '#ffd93d', '#4ecdc4', '#ff9f68'];
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.beginPath(); ctx.ellipse(10, 8, 34, 12, 0, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff' : cols[Math.floor(r * 4) % 4];
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 36, (i / 8) * Math.PI * 2, ((i + 1) / 8) * Math.PI * 2);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#8a5a3b';
  ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawGrandstand(ctx) {
  // main stand south of the start straight, crowd as confetti dots
  const x = 120, y = 905, w = 620, h = 120;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(x + 10, y + 14, w, h);
  ctx.fillStyle = '#6d4c9f';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#553a80';
  for (let row = 0; row < 5; row++) ctx.fillRect(x, y + 16 + row * 21, w, 9);
  const rnd = mulberry32(777);
  const cols = ['#ffd93d', '#ff6b6b', '#4ecdc4', '#ffffff', '#ff9f68', '#a8dadc'];
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = cols[Math.floor(rnd() * cols.length)];
    ctx.beginPath();
    ctx.arc(x + 12 + rnd() * (w - 24), y + 14 + rnd() * (h - 40), 4.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffb26b';
  ctx.fillRect(x - 8, y - 26, w + 16, 30);
  ctx.fillStyle = '#3d1d5e';
  ctx.font = '900 22px "Arial Black", Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SUNSET KART GRAND PRIX', x + w / 2, y - 10);
  ctx.restore();
}

function drawShortcutSign(ctx) {
  ctx.save();
  ctx.translate(SHORTCUT.ax + 30, SHORTCUT.ay + 96);
  ctx.rotate(-0.06);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(-58, -24, 124, 52);
  ctx.fillStyle = '#f4a261';
  ctx.fillRect(-62, -28, 124, 52);
  ctx.strokeStyle = '#7a3b12';
  ctx.lineWidth = 4;
  ctx.strokeRect(-62, -28, 124, 52);
  ctx.fillStyle = '#5c2e0e';
  ctx.font = '900 21px "Arial Black", Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DIRT CUT', 0, -8);
  ctx.font = '900 24px "Arial Black", Verdana, sans-serif';
  ctx.fillText('<--', 0, 14);
  ctx.restore();
}

// Full circuit render in world space; caller sets the camera transform.
export function drawTrack(ctx, cam, time) {
  drawGround(ctx, cam);
  drawGrandstand(ctx);
  drawShortcut(ctx);
  // kerbs: white base ring, red dashes over it, asphalt covers the middle
  strokeCenterline(ctx, HALF_W * 2 + 34, '#f2ede2');
  strokeCenterline(ctx, HALF_W * 2 + 34, '#d64541', [46, 46]);
  strokeCenterline(ctx, HALF_W * 2 + 6, '#8d8d96');
  const asphalt = ctx.createLinearGradient(cam.x - 700, cam.y - 500, cam.x + 700, cam.y + 500);
  asphalt.addColorStop(0, '#4a4a55');
  asphalt.addColorStop(0.5, '#3c3c46');
  asphalt.addColorStop(1, '#464652');
  strokeCenterline(ctx, HALF_W * 2, asphalt);
  // edge lines and a faint racing-line guide through the middle
  strokeCenterline(ctx, HALF_W * 2 - 14, 'rgba(255,255,255,0.0)');
  ctx.save();
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.setLineDash([26, 34]);
  tracePath(ctx, CENTERLINE);
  ctx.stroke();
  ctx.restore();
  drawStartLine(ctx);
  drawBoostPads(ctx, time);
  drawShortcutSign(ctx);
  // scenery, roughly sorted so nearer items overlap farther ones
  const items = [];
  for (const p of DECOR.palms) items.push({ y: p.y, f: () => drawPalm(ctx, p.x, p.y, p.r) });
  for (const t of DECOR.tires) items.push({ y: t.y, f: () => drawTireStack(ctx, t.x, t.y, t.r) });
  for (const u of DECOR.umbrellas) items.push({ y: u.y, f: () => drawUmbrella(ctx, u.x, u.y, u.r) });
  for (const r of DECOR.rocks) {
    items.push({
      y: r.y,
      f: () => {
        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.fillStyle = '#9a938a';
        ctx.beginPath();
        ctx.ellipse(0, 0, 14 + r.r * 12, 10 + r.r * 7, r.r * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.ellipse(-4, -4, 8, 5, r.r * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      },
    });
  }
  items.sort((a, b) => a.y - b.y);
  for (const it of items) {
    if (Math.abs(it.y - cam.y) < VIEW_H / 2 + 140) it.f();
  }
}
