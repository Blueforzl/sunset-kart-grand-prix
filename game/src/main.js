// main.js — Sunset Kart Grand Prix game state machine: title, countdown,
// the 3-lap race against seven AI rivals, and the results. Owns keyboard
// and mouse input, lap timing, announcements, camera work, and the
// deterministic ?shot= scenes used for the entry screenshots.

import { VIEW_W, VIEW_H, TRACK_LENGTH, TOTAL_LAPS, pointAt } from './track.js';
import { RACERS, makeKart, stepKart, aiDrive, collideKarts, rankKarts } from './karts.js';
import { makeItemBoxes, useItem, updateItems, ITEM_DEFS } from './items.js';
import {
  drawScene, drawHUD, drawTitle, drawCountdown, drawFinish, drawPause,
  spawnParticles, updateParticles, ordinal,
} from './render.js';
import * as audio from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const keys = new Set();
let state = null;
let lastTimestamp = 0;
let elapsed = 0;

function freshState() {
  const karts = RACERS.map((spec, i) => makeKart(spec, i === 0 ? 4 : (i <= 4 ? i - 1 : i), i === 0));
  // grid slots: player fifth, rivals fill the rest
  const player = karts[0];
  return {
    mode: 'title',
    karts,
    player,
    order: rankKarts(karts),
    boxes: makeItemBoxes(),
    oils: [],
    planes: [],
    particles: [],
    raceTime: 0,
    countdownT: 0,
    countdownBeep: 4,
    message: null,
    camera: { x: player.x + 130, y: player.y - 40 },
    frozen: false,
    playerPrevPosition: player.position,
    messageCooldown: 0,
  };
}

function announce(text, sub, color, dur = 2.0) {
  state.message = { text, sub, color, dur, until: elapsed + dur };
}

// Sound + particle hooks handed to the physics and item systems.
const fx = {
  onPickup(kart, kind) {
    spawnParticles(state, kart.x, kart.y, { count: 14, color: 'rgba(255,214,90,0.95)', speed: 130, size: 6, life: 0.55 });
    if (kart.isPlayer) {
      audio.sfxPickup();
      announce(ITEM_DEFS[kind].name + '!', 'Press E to use it', '#ffd93d', 1.5);
    }
  },
  onBoost(kart) {
    if (kart.isPlayer) audio.sfxBoost();
    spawnParticles(state, kart.x, kart.y, { count: 16, color: 'rgba(255,150,40,0.9)', speed: 160, size: 8, life: 0.5 });
  },
  onShield(kart) {
    if (kart.isPlayer) audio.sfxShieldPop();
  },
  onOil(kart) {
    if (kart.isPlayer) audio.sfxOilDrop();
  },
  onPlane(kart) {
    if (kart.isPlayer) audio.sfxPlaneLaunch();
    if (kart.isPlayer) announce('PAPER PLANE AWAY!', 'Homing on the kart ahead', '#ffffff', 1.4);
  },
  onSpin(kart) {
    kart.spinDir = Math.random() < 0.5 ? -1 : 1;
    spawnParticles(state, kart.x, kart.y, { count: 18, color: 'rgba(255,217,61,0.95)', speed: 150, size: 6, life: 0.7 });
    if (kart.isPlayer) {
      audio.sfxSpin();
      announce('SPUN OUT!', '', '#ff8fa3', 1.3);
    }
  },
  onShieldPop(kart) {
    spawnParticles(state, kart.x, kart.y, { count: 20, color: 'rgba(126,240,228,0.95)', speed: 190, size: 6, life: 0.6 });
    if (kart.isPlayer) {
      audio.sfxShieldPop();
      announce('SHIELD SAVED YOU!', '', '#7ef0e4', 1.4);
    }
  },
  onDriftBoost(kart, big) {
    if (kart.isPlayer) audio.sfxDriftBoost(big);
    spawnParticles(state, kart.x, kart.y, {
      count: big ? 22 : 12, color: big ? 'rgba(255,159,28,0.95)' : 'rgba(126,240,228,0.9)',
      speed: 170, size: 7, life: 0.5,
    });
  },
  onPad(kart) {
    if (kart.isPlayer) audio.sfxBoost();
  },
  onCrash(a, b) {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    spawnParticles(state, mx, my, { count: 10, color: 'rgba(255,255,255,0.9)', speed: 140, size: 5, life: 0.4 });
    if (a.isPlayer || b.isPlayer) audio.sfxCrash();
  },
};

function playerInput() {
  const up = keys.has('ArrowUp') || keys.has('KeyW');
  const down = keys.has('ArrowDown') || keys.has('KeyS');
  const left = keys.has('ArrowLeft') || keys.has('KeyA');
  const right = keys.has('ArrowRight') || keys.has('KeyD');
  return {
    throttle: up ? 1 : down ? -1 : 0,
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    drift: keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Space'),
  };
}

function startRace() {
  const keepFrozen = state.frozen;
  state = freshState();
  state.frozen = keepFrozen;
  state.mode = 'countdown';
  state.countdownT = 3.2;
  state.countdownBeep = 4;
  audio.initAudio();
  audio.sfxClick();
}

function finishRace() {
  state.mode = 'finish';
  // project the rivals' times from their remaining distance so the table
  // is complete the moment the player crosses
  for (const kart of state.karts) {
    if (!kart.finished) {
      const remaining = Math.max(0, TOTAL_LAPS * TRACK_LENGTH - kart.total);
      kart.finishTime = state.raceTime + remaining / 360;
      kart.finished = true;
    }
  }
  state.order = rankKarts(state.karts);
  audio.sfxFinish(state.player.position === 1);
  const p = state.player;
  for (let i = 0; i < 5; i++) {
    spawnParticles(state, p.x + (Math.random() - 0.5) * 260, p.y - 60 - Math.random() * 80, {
      count: 26, speed: 190, size: 6, life: 1.1,
      color: ['rgba(255,217,61,0.95)', 'rgba(255,107,107,0.95)', 'rgba(78,205,196,0.95)', 'rgba(255,159,104,0.95)'][i % 4],
    });
  }
}

function updateLapTiming(kart) {
  const lap = Math.max(1, Math.min(TOTAL_LAPS, Math.floor(kart.total / TRACK_LENGTH) + 1));
  if (lap > kart.lap) {
    kart.lap = lap;
    const lapTime = state.raceTime - kart.lapStart;
    if (kart.crossedLine && lapTime > 5) {
      kart.lastLap = lapTime;
      if (!kart.bestLap || lapTime < kart.bestLap) kart.bestLap = lapTime;
    }
    kart.lapStart = state.raceTime;
    if (kart.isPlayer) {
      if (lap === TOTAL_LAPS) {
        announce('FINAL LAP!', 'Bring it home', '#ff7b54', 2.2);
        audio.sfxLap(true);
      } else {
        announce('LAP ' + lap, '', '#ffffff', 1.6);
        audio.sfxLap(false);
      }
    }
  }
  if (kart.total >= 0 && !kart.crossedLine) {
    kart.crossedLine = true;
    kart.lapStart = state.raceTime;
  }
  if (!kart.finished && kart.total >= TOTAL_LAPS * TRACK_LENGTH) {
    kart.finished = true;
    kart.finishTime = state.raceTime;
    if (kart.isPlayer) finishRace();
  }
}

function emitDrivingParticles(dt) {
  for (const kart of state.karts) {
    const backX = kart.x - Math.cos(kart.angle) * 24;
    const backY = kart.y - Math.sin(kart.angle) * 24;
    if (kart.drifting && Math.random() < 0.85) {
      spawnParticles(state, backX, backY, {
        count: 2, color: kart.driftCharge > 1.15 ? 'rgba(255,159,28,0.75)' : 'rgba(240,240,245,0.65)',
        speed: 40, size: 8, life: 0.65, grow: 26,
        vx: -kart.vx * 0.25, vy: -kart.vy * 0.25,
      });
    }
    if (kart.surface === 'grass' && kart.speed > 90 && Math.random() < 0.6) {
      spawnParticles(state, kart.x, kart.y, {
        count: 2, color: 'rgba(120,180,90,0.8)', speed: 90, size: 6, life: 0.55, grow: 12,
      });
    }
    if (kart.surface === 'dirt' && kart.speed > 120 && Math.random() < 0.7) {
      spawnParticles(state, backX, backY, {
        count: 2, color: 'rgba(201,154,99,0.85)', speed: 70, size: 8, life: 0.7, grow: 24,
        vx: -kart.vx * 0.2, vy: -kart.vy * 0.2,
      });
    }
    if (kart.boostT > 0 && Math.random() < 0.9) {
      spawnParticles(state, backX, backY, {
        count: 2, color: 'rgba(255,170,60,0.9)', speed: 60, size: 7, life: 0.35, grow: -6,
        vx: -kart.vx * 0.55, vy: -kart.vy * 0.55,
      });
    }
  }
}

function update(dt) {
  if (state.frozen) return;
  state.messageCooldown = Math.max(0, state.messageCooldown - dt);

  if (state.mode === 'title') {
    // slow drift across the grid behind the title
    const t = elapsed * 0.05;
    state.camera.x = state.player.x + 150 + Math.sin(t) * 90;
    state.camera.y = state.player.y - 60 + Math.cos(t * 0.8) * 40;
    updateParticles(state, dt);
    audio.updateEngine(0, false, false);
    return;
  }

  if (state.mode === 'countdown') {
    state.countdownT -= dt;
    const beep = Math.ceil(state.countdownT);
    if (beep < state.countdownBeep && beep >= 1) {
      state.countdownBeep = beep;
      audio.sfxCountdown(false);
    }
    // revving exhaust puffs on the grid
    for (const kart of state.karts) {
      if (Math.random() < 0.35) {
        spawnParticles(state, kart.x - Math.cos(kart.angle) * 28, kart.y - Math.sin(kart.angle) * 28, {
          count: 1, color: 'rgba(240,240,245,0.55)', speed: 55, size: 6, life: 0.6, grow: 18,
          vx: -Math.cos(kart.angle) * 90, vy: -Math.sin(kart.angle) * 90,
        });
      }
    }
    updateParticles(state, dt);
    followCamera(dt);
    audio.updateEngine(0.25 + 0.1 * Math.sin(elapsed * 9), true, false);
    if (state.countdownT <= 0) {
      state.mode = 'race';
      state.raceTime = 0;
      audio.sfxCountdown(true);
      announce('GO!', '', '#7bf1a8', 1.1);
    }
    return;
  }

  if (state.mode === 'race' || state.mode === 'finish') {
    if (state.mode === 'race') state.raceTime += dt;
    for (const kart of state.karts) {
      if (kart.isPlayer) {
        stepKart(kart, state.mode === 'race' ? playerInput() : { throttle: 0.4, steer: 0, drift: false }, dt, fx);
      } else if (kart.finished && state.mode === 'finish') {
        stepKart(kart, { throttle: 0.35, steer: 0, drift: false }, dt, fx);
      } else {
        const drive = aiDrive(kart, state, dt);
        stepKart(kart, drive.input, dt, fx);
        if (drive.useItem && state.mode === 'race') useItem(state, kart, fx);
      }
      if (state.mode === 'race') updateLapTiming(kart);
    }
    collideKarts(state, fx);
    if (state.mode === 'race') updateItems(state, dt, fx);
    emitDrivingParticles(dt);
    updateParticles(state, dt);
    state.order = rankKarts(state.karts);

    const player = state.player;
    if (state.mode === 'race' && player.position < state.playerPrevPosition && state.messageCooldown <= 0) {
      announce('POSITION ' + player.position + '!', '', '#ffd93d', 1.4);
      audio.sfxPositionUp();
      state.messageCooldown = 2.4;
    }
    state.playerPrevPosition = player.position;

    followCamera(dt);
    audio.updateEngine(
      Math.min(1, Math.abs(player.forwardSpeed) / 520),
      state.mode === 'race',
      player.boostT > 0);
  }
}

function followCamera(dt) {
  const p = state.player;
  const lookX = p.x + p.vx * 0.42;
  const lookY = p.y + p.vy * 0.42;
  const k = Math.min(1, dt * 4.2);
  state.camera.x += (lookX - state.camera.x) * k;
  state.camera.y += (lookY - state.camera.y) * k;
}

function render() {
  drawScene(ctx, state, elapsed);
  if (state.mode === 'title') {
    drawTitle(ctx, state, elapsed);
  } else {
    drawHUD(ctx, state, elapsed);
    if (state.mode === 'countdown') drawCountdown(ctx, state);
    if (state.mode === 'finish') drawFinish(ctx, state, elapsed);
    if (state.mode === 'paused') drawPause(ctx);
  }
}

function frame(timestamp) {
  const dt = Math.min(0.05, lastTimestamp ? (timestamp - lastTimestamp) / 1000 : 0.016);
  lastTimestamp = timestamp;
  if (!state.frozen && state.mode !== 'paused') {
    elapsed += dt;
    update(dt);
  }
  render();
  requestAnimationFrame(frame);
}

// ---------- input ----------

window.addEventListener('keydown', (event) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
    event.preventDefault();
  }
  if (event.repeat) return;
  keys.add(event.code);
  audio.initAudio();
  if (event.code === 'KeyM') {
    const nowMuted = audio.toggleMute();
    announce(nowMuted ? 'MUTED' : 'SOUND ON', '', '#ffffff', 1.0);
  }
  if (state.mode === 'title' && (event.code === 'Enter' || event.code === 'Space')) {
    startRace();
  } else if (state.mode === 'race' && (event.code === 'KeyE' || event.code === 'Enter')) {
    useItem(state, state.player, fx);
  } else if ((event.code === 'KeyP' || event.code === 'Escape') && (state.mode === 'race' || state.mode === 'paused')) {
    state.mode = state.mode === 'paused' ? 'race' : 'paused';
    audio.sfxClick();
  } else if (event.code === 'KeyR' && state.mode !== 'title') {
    startRace();
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
canvas.addEventListener('click', () => {
  audio.initAudio();
  if (state.mode === 'title' || state.mode === 'finish') startRace();
});

// ---------- deterministic screenshot scenes ----------
// ?shot=grid|race|item|finish poses the real game in a representative
// moment and freezes it, so screenshots show exactly what players see.

function poseKart(kart, s, lateral, speed, lap) {
  const p = pointAt(s, lateral);
  kart.x = p.x; kart.y = p.y;
  kart.angle = Math.atan2(p.ty, p.tx);
  kart.vx = p.tx * speed; kart.vy = p.ty * speed;
  kart.speed = speed; kart.forwardSpeed = speed;
  kart.idx = p.index; kart.s = ((s % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  kart.total = (lap - 1) * TRACK_LENGTH + s;
  kart.lap = lap;
  kart.crossedLine = true;
}

function setupShot(kind) {
  state = freshState();
  state.frozen = true;
  elapsed = 8.0;
  const player = state.player;
  const rivals = state.karts.filter((k) => !k.isPlayer);

  if (kind === 'grid') {
    state.mode = 'countdown';
    state.countdownT = 2.55;
    state.camera.x = player.x + 150;
    state.camera.y = player.y - 30;
  } else if (kind === 'race') {
    state.mode = 'race';
    state.raceTime = 47.3;
    player.bestLap = 24.6;
    const base = TRACK_LENGTH * 0.335;
    poseKart(player, base, -18, 392, 2);
    player.item = 'oil';
    player.itemAge = 3;
    player.drifting = true;
    player.driftDir = 1;
    player.driftCharge = 0.8;
    player.steerVis = 0.7;
    const spots = [
      [150, -40, 405], [86, 34, 398], [-70, 48, 388], [-128, -30, 380],
      [-196, 22, 372], [-262, -44, 365], [-330, 30, 358],
    ];
    rivals.forEach((kart, i) => poseKart(kart, base + spots[i][0], spots[i][1], spots[i][2], 2));
    announce('POSITION 3!', '', '#ffd93d', 2.0);
    state.camera.x = player.x + player.vx * 0.35;
    state.camera.y = player.y + player.vy * 0.35;
    for (let i = 0; i < 26; i++) {
      state.particles.push({
        x: player.x - Math.cos(player.angle) * (26 + i * 7) + (Math.sin(i * 2.7) * 12),
        y: player.y - Math.sin(player.angle) * (26 + i * 7) + (Math.cos(i * 2.3) * 12),
        vx: 0, vy: 0, life: 0.65, maxLife: 0.65,
        size: 7 + i * 0.8, color: 'rgba(240,240,245,0.55)', grow: 0,
      });
    }
  } else if (kind === 'item') {
    state.mode = 'race';
    state.raceTime = 71.8;
    player.bestLap = 23.9;
    const base = 330;
    poseKart(player, base, 6, 512, 3);
    player.item = 'turbo';
    player.itemAge = 0.12;
    player.boostT = 1.6;
    const spots = [
      [210, -38, 430], [120, 44, 445], [-96, -52, 402], [-170, 30, 396],
      [-250, -24, 388], [-330, 46, 380], [-420, -40, 372],
    ];
    rivals.forEach((kart, i) => poseKart(kart, base + spots[i][0], spots[i][1], spots[i][2], 3));
    rivals[1].shieldT = 6;
    state.oils.push({ x: player.x - 150, y: player.y + 58, life: 20, owner: rivals[3], armT: 0 });
    const leader = rivals[0];
    state.planes.push({
      x: player.x + 150, y: player.y - 90, angle: -0.18, speed: 560,
      target: leader, owner: player, life: 5,
    });
    announce('TURBO STAR!', 'Press E to boost', '#ffd93d', 2.0);
    state.camera.x = player.x + 120;
    state.camera.y = player.y - 10;
    for (let i = 0; i < 20; i++) {
      state.particles.push({
        x: player.x - Math.cos(player.angle) * (30 + i * 8),
        y: player.y - Math.sin(player.angle) * (30 + i * 8) + Math.sin(i * 3.1) * 9,
        vx: 0, vy: 0, life: 0.4, maxLife: 0.4,
        size: 8 - i * 0.25, color: 'rgba(255,170,60,0.85)', grow: 0,
      });
    }
  } else if (kind === 'finish') {
    state.mode = 'finish';
    state.raceTime = 74.2;
    const base = 90;
    poseKart(player, base, 0, 300, 3);
    player.finished = true;
    player.finishTime = 74.2;
    player.bestLap = 23.8;
    player.total = TOTAL_LAPS * TRACK_LENGTH + 90;
    const gaps = [1.8, 3.4, 5.1, 6.9, 8.6, 10.8, 13.5];
    rivals.forEach((kart, i) => {
      poseKart(kart, base - 90 - i * 74, (i % 2 ? 42 : -42), 320 - i * 12, 3);
      kart.finished = true;
      kart.finishTime = 74.2 + gaps[i];
      kart.total = TOTAL_LAPS * TRACK_LENGTH - 60 - i * 70;
    });
    state.camera.x = player.x + 60;
    state.camera.y = player.y - 20;
    const confetti = ['rgba(255,217,61,0.95)', 'rgba(255,107,107,0.95)', 'rgba(78,205,196,0.95)', 'rgba(255,159,104,0.95)'];
    for (let i = 0; i < 90; i++) {
      state.particles.push({
        x: player.x - 320 + (i * 53) % 680,
        y: player.y - 240 + (i * 37) % 300,
        vx: 0, vy: 0, life: 1.0, maxLife: 1.0,
        size: 5 + (i % 4), color: confetti[i % 4], grow: 0,
      });
    }
  }
  state.order = rankKarts(state.karts);
  state.playerPrevPosition = player.position;
}

const shotKind = new URLSearchParams(window.location.search).get('shot');
if (shotKind && ['grid', 'race', 'item', 'finish'].includes(shotKind)) {
  setupShot(shotKind);
} else {
  state = freshState();
}
render();
requestAnimationFrame(frame);
