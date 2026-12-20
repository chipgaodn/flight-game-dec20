// Cockpit HUD drawn on a 2D canvas over the WebGL view: compass tape,
// speed and altitude tapes, artificial horizon, gauges, minimap, the
// objective marker, and the title / debrief panels. Amber-on-glass
// styling keeps every instrument readable against the sunset.
import { clamp, lerp, deg } from './math3d.js';
import { ISLANDS, RUNWAY, RINGS } from './world.js';

const AMBER = '#ffb347', PALE = '#ffe9c9', TEAL = '#4fe3c1', RED = '#ff5a4e';
const PANEL = 'rgba(16,14,24,0.55)', EDGE = 'rgba(255,179,71,0.75)';

function panel(ctx, x, y, w, h, r = 10) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}
function text(ctx, str, x, y, size, color = PALE, align = 'center', weight = 700) {
  ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10,8,16,0.75)';
  ctx.fillText(str, x + 1.5, y + 1.5);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
export function formatTime(seconds) {
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function compassTape(ctx, W, headingDeg) {
  const w = 430, x = W / 2 - w / 2, y = 16, h = 40;
  panel(ctx, x, y, w, h, 8);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 6); ctx.clip();
  const pxPerDeg = 3.4;
  for (let d = -70; d <= 70; d += 5) {
    const heading = ((Math.round(headingDeg / 5) * 5 + d) % 360 + 360) % 360;
    const px = W / 2 + (d - (headingDeg % 5)) * pxPerDeg;
    const major = heading % 30 === 0;
    ctx.strokeStyle = major ? AMBER : 'rgba(255,233,201,0.5)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(px, y + h - 4);
    ctx.lineTo(px, y + h - (major ? 16 : 10));
    ctx.stroke();
    if (major && px > x + 26 && px < x + w - 26) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[heading] ?? String(heading / 10).padStart(2, '0');
      text(ctx, label, px, y + 14, 15, heading % 90 === 0 ? AMBER : PALE);
    }
  }
  ctx.restore();
  ctx.fillStyle = TEAL;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 8, y + h + 2); ctx.lineTo(W / 2 + 8, y + h + 2); ctx.lineTo(W / 2, y + h + 12);
  ctx.closePath(); ctx.fill();
  text(ctx, `${String(Math.round(headingDeg) % 360).padStart(3, '0')}°`, W / 2, y + h + 26, 17, TEAL);
}

function tape(ctx, x, y, h, value, step, label, unit, color) {
  panel(ctx, x, y, 86, h, 9);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, 80, h - 6, 7); ctx.clip();
  const pxPerUnit = h / (step * 6);
  const base = Math.round(value / step) * step;
  for (let i = -4; i <= 4; i++) {
    const v = base + i * step;
    if (v < 0) continue;
    const py = y + h / 2 - (v - value) * pxPerUnit;
    ctx.strokeStyle = 'rgba(255,233,201,0.55)';
    ctx.beginPath(); ctx.moveTo(x + 8, py); ctx.lineTo(x + 24, py); ctx.stroke();
    if (py > y + 15 && py < y + h - 15) text(ctx, String(v), x + 52, py, 14, PALE);
  }
  ctx.restore();
  // Current-value window in the middle of the tape.
  ctx.beginPath(); ctx.roundRect(x + 6, y + h / 2 - 17, 74, 34, 6);
  ctx.fillStyle = 'rgba(10,20,22,0.88)'; ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, String(Math.round(value)), x + 43, y + h / 2, 24, color);
  text(ctx, `${label} ${unit}`, x + 43, y - 14, 13, AMBER);
}

function horizon(ctx, cx, cy, r, pitch, roll) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-roll);
  const pitchPx = clamp(deg(pitch), -45, 45) * (r / 32);
  ctx.fillStyle = '#3a6ea8';
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#8a5a33';
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.strokeStyle = PALE; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(-r * 1.6, pitchPx); ctx.lineTo(r * 1.6, pitchPx); ctx.stroke();
  ctx.lineWidth = 1.4;
  for (const p of [-20, -10, 10, 20]) {
    const py = pitchPx - p * (r / 32), w = p % 20 === 0 ? r * 0.42 : r * 0.26;
    ctx.beginPath(); ctx.moveTo(-w, py); ctx.lineTo(w, py); ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = EDGE; ctx.lineWidth = 2.4; ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = AMBER; ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.22, cy); ctx.lineTo(cx - r * 0.22, cy + 7);
  ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.22, cy); ctx.lineTo(cx + r * 0.22, cy + 7);
  ctx.stroke();
  ctx.fillStyle = AMBER;
  ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, Math.PI * 2); ctx.fill();
}

function bar(ctx, x, y, w, frac, color, label, valueText) {
  text(ctx, label, x, y - 11, 12.5, AMBER, 'left');
  if (valueText) text(ctx, valueText, x + w, y - 11, 12.5, PALE, 'right');
  ctx.beginPath(); ctx.roundRect(x, y, w, 11, 5);
  ctx.fillStyle = 'rgba(10,10,18,0.7)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,233,201,0.4)'; ctx.lineWidth = 1; ctx.stroke();
  if (frac > 0.01) {
    ctx.beginPath(); ctx.roundRect(x + 1.5, y + 1.5, (w - 3) * clamp(frac, 0, 1), 8, 4);
    ctx.fillStyle = color; ctx.fill();
  }
}

function minimap(ctx, cx, cy, r, state) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = 'rgba(8,34,48,0.82)';
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  const scale = r / 5200;
  const px = (x) => cx + x * scale, py = (z) => cy + z * scale;
  for (const isle of ISLANDS) {
    const grad = ctx.createRadialGradient(px(isle.x), py(isle.z), 2, px(isle.x), py(isle.z), isle.r * scale);
    grad.addColorStop(0, isle.volcano ? '#ff8a3c' : '#7a9a52');
    grad.addColorStop(0.55, '#4c6b3f');
    grad.addColorStop(1, 'rgba(60,80,55,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(px(isle.x), py(isle.z), isle.r * scale, 0, Math.PI * 2); ctx.fill();
  }
  // Course line and rings.
  ctx.strokeStyle = 'rgba(79,227,193,0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  RINGS.forEach((ring, i) => {
    const [x, , z] = ring.pos;
    if (i === 0) ctx.moveTo(px(x), py(z)); else ctx.lineTo(px(x), py(z));
  });
  ctx.stroke();
  RINGS.forEach((ring, i) => {
    const [x, , z] = ring.pos;
    ctx.beginPath(); ctx.arc(px(x), py(z), i === state.ringIndex ? 6 : 3.6, 0, Math.PI * 2);
    ctx.fillStyle = i < state.ringIndex ? 'rgba(160,160,160,0.8)' : i === state.ringIndex ? AMBER : TEAL;
    ctx.fill();
  });
  // Runway tick and the aircraft arrow.
  ctx.fillStyle = PALE;
  ctx.fillRect(px(RUNWAY.x) - 2, py(RUNWAY.z) - 9, 4, 18);
  ctx.translate(px(state.pos[0]), py(state.pos[2]));
  ctx.rotate(state.yaw);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -10); ctx.lineTo(6.5, 8); ctx.lineTo(0, 4); ctx.lineTo(-6.5, 8);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = EDGE; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, 'N', cx, cy - r - 12, 14, AMBER);
}

function cockpitPanel(ctx, W, H, state) {
  // Dashboard coaming with three lit dials, for the cockpit camera.
  const top = H * 0.70;
  const grad = ctx.createLinearGradient(0, top, 0, H);
  grad.addColorStop(0, '#2b2438');
  grad.addColorStop(0.25, '#1c1828');
  grad.addColorStop(1, '#100d18');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, top + 46);
  ctx.quadraticCurveTo(W * 0.5, top - 58, W, top + 46);
  ctx.lineTo(W, H);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,179,71,0.5)'; ctx.lineWidth = 2.4; ctx.stroke();
  const dial = (cx, cy, r, frac, label, value, color) => {
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#0d1420'; ctx.fill();
    ctx.strokeStyle = EDGE; ctx.lineWidth = 2.6; ctx.stroke();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      ctx.strokeStyle = 'rgba(255,233,201,0.7)'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 9), cy + Math.sin(a) * (r - 9));
      ctx.lineTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3));
      ctx.stroke();
    }
    const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = color; ctx.lineWidth = 3.6;
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12)); ctx.stroke();
    ctx.fillStyle = AMBER;
    ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
    text(ctx, label, cx, cy + r * 0.52, 12, AMBER);
    text(ctx, value, cx, cy + r * 0.78, 15, PALE);
  };
  const cy = H * 0.875, r = Math.min(74, H * 0.105);
  dial(W * 0.335, cy, r, state.speed / 180, 'KNOTS', String(Math.round(state.speed * 1.94)), TEAL);
  dial(W * 0.5, cy - 8, r * 1.12, state.throttle, 'THROTTLE', `${Math.round(state.throttle * 100)}%`, AMBER);
  dial(W * 0.665, cy, r, state.pos[1] / 1000, 'ALT · M', String(Math.round(state.pos[1])), TEAL);
  // Yoke and warning lamps.
  ctx.strokeStyle = '#0a0a12'; ctx.lineWidth = 13;
  ctx.beginPath(); ctx.arc(W * 0.5, H * 1.02, 92, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,179,71,0.65)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(W * 0.5, H * 1.02, 92, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
  const lamps = [
    ['ASH', state.inAsh], ['STALL', state.stalled], ['GEAR', state.ringIndex >= RINGS.length],
  ];
  lamps.forEach(([label, on], i) => {
    const x = W * 0.5 + (i - 1) * 96, y = H * 0.735;
    ctx.beginPath(); ctx.roundRect(x - 38, y - 13, 76, 26, 6);
    ctx.fillStyle = on ? (label === 'GEAR' ? 'rgba(30,90,60,0.95)' : 'rgba(140,40,25,0.95)') : 'rgba(20,20,30,0.9)';
    ctx.fill();
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1.2; ctx.stroke();
    text(ctx, label, x, y, 13, on ? '#ffffff' : 'rgba(255,233,201,0.45)');
  });
}

export function drawHud(ctx, W, H, state, objective) {
  ctx.clearRect(0, 0, W, H);
  const headingDeg = ((deg(state.yaw) % 360) + 360) % 360;
  if (state.camera === 'cockpit') cockpitPanel(ctx, W, H, state);
  compassTape(ctx, W, headingDeg);
  tape(ctx, 26, H * 0.30, H * 0.40, state.speed * 1.94, 20, 'SPEED', 'KT', TEAL);
  tape(ctx, W - 112, H * 0.425, H * 0.32, state.pos[1], 100, 'ALTITUDE', 'M', AMBER);
  horizon(ctx, 118, H - 118, 72, state.pitch, state.roll);
  // Vertical speed + throttle + hull cluster, bottom centre-left
  // (the cockpit dashboard carries its own dials instead).
  const bx = 216, by = H - 64;
  if (state.camera !== 'cockpit') {
  panel(ctx, bx - 14, by - 66, 252, 96, 10);
  bar(ctx, bx, by - 38, 224, state.throttle, AMBER, 'THROTTLE', `${Math.round(state.throttle * 100)}%`);
  bar(ctx, bx, by - 4, 224, state.hull / 100, state.hull > 45 ? TEAL : RED, 'HULL', `${Math.round(state.hull)}%`);
  text(ctx, `V/S ${state.verticalSpeed >= 0 ? '+' : ''}${state.verticalSpeed.toFixed(1)} m/s`,
    bx + 112, by + 18, 13.5, PALE);
  }
  // Score block, top left.
  panel(ctx, 22, 18, 218, 104, 10);
  text(ctx, 'CINDERWING SURVEY', 36, 40, 14, AMBER, 'left');
  text(ctx, `SCORE ${state.score.toLocaleString('en-US')}`, 36, 68, 23, PALE, 'left');
  text(ctx, `TIME ${formatTime(state.time)}   RINGS ${Math.min(state.ringIndex, RINGS.length)}/${RINGS.length}`,
    36, 96, 15, TEAL, 'left');
  // Objective block, top right, plus minimap under it.
  panel(ctx, W - 300, 18, 278, 78, 10);
  const done = state.ringIndex >= RINGS.length;
  text(ctx, done ? 'LAND AT SAFFRA FLAT' : `RING ${state.ringIndex + 1} · ${RINGS[state.ringIndex].label.toUpperCase()}`,
    W - 161, 44, 14.5, AMBER);
  text(ctx, objective ? `${Math.round(objective.distance)} m` : '—', W - 161, 72, 21, PALE);
  minimap(ctx, W - 118, 188, 76, state);
  // Flight-path marker at screen centre.
  ctx.strokeStyle = 'rgba(79,227,193,0.95)'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 13, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 30, H / 2); ctx.lineTo(W / 2 - 14, H / 2);
  ctx.moveTo(W / 2 + 14, H / 2); ctx.lineTo(W / 2 + 30, H / 2);
  ctx.moveTo(W / 2, H / 2 - 14); ctx.lineTo(W / 2, H / 2 - 24);
  ctx.stroke();
  // Objective diamond, clamped to the screen edge when off-view.
  if (objective && objective.screen) {
    const { x, y } = objective.screen;
    const cx = clamp(x, 70, W - 70), cy = clamp(y, 110, H - 110);
    const off = cx !== x || cy !== y;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = AMBER; ctx.lineWidth = 3;
    ctx.strokeRect(-13, -13, 26, 26);
    ctx.restore();
    if (off) {
      const a = Math.atan2(y - cy, x - cx);
      ctx.fillStyle = AMBER;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(30, 0); ctx.lineTo(16, -8); ctx.lineTo(16, 8); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    text(ctx, `${Math.round(objective.distance)}m`, cx, cy + 34, 14, AMBER);
  }
  // Warnings and transient message.
  const warnings = [];
  if (state.stalled) warnings.push(['STALL — NOSE DOWN', RED]);
  if (state.terrainWarning) warnings.push(['TERRAIN', RED]);
  if (state.inAsh) warnings.push(['ASH PLUME — TURBULENCE', AMBER]);
  warnings.forEach(([msg, color], i) => {
    if (Math.floor(state.clock * 2.4) % 2 === 0 || color === AMBER) {
      panel(ctx, W / 2 - 170, H * 0.20 + i * 44, 340, 38, 8);
      text(ctx, msg, W / 2, H * 0.20 + i * 44 + 19, 19, color);
    }
  });
  if (state.message && state.clock < state.messageUntil) {
    const my = state.camera === 'cockpit' ? H * 0.615 : H - 172;
    panel(ctx, W / 2 - 260, my, 520, 44, 9);
    text(ctx, state.message, W / 2, my + 22, 19, PALE);
  }
  if (state.flash > 0) {
    ctx.fillStyle = `rgba(255,70,40,${state.flash * 0.35})`;
    ctx.fillRect(0, 0, W, H);
  }
  // Vignette to seat the HUD in the sunset.
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(20,8,20,0)');
  vg.addColorStop(1, 'rgba(20,8,20,0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

export function drawTitle(ctx, W, H, state) {
  drawHud(ctx, W, H, state, null);
  ctx.fillStyle = 'rgba(18,10,28,0.38)';
  ctx.fillRect(0, 0, W, H);
  text(ctx, 'CINDERWING', W / 2, H * 0.30, 92, '#ffd9a0', 'center', 900);
  text(ctx, 'A S H F A L L   S U R V E Y', W / 2, H * 0.30 + 62, 27, TEAL, 'center', 700);
  const lines = [
    'Last light over a volcanic chain. Thread the ten survey rings',
    'through ash plumes and caldera rims, then put her down at Saffra Flat.',
  ];
  lines.forEach((line, i) => text(ctx, line, W / 2, H * 0.30 + 112 + i * 30, 20, PALE));
  panel(ctx, W / 2 - 330, H * 0.585, 660, 150, 12);
  const controls = [
    'MOUSE steer · W/S or SHIFT/CTRL throttle · SPACE ember boost',
    'A/D or ←/→ bank · ↑/↓ pitch · C camera · P pause · R restart · M mute',
  ];
  controls.forEach((line, i) => text(ctx, line, W / 2, H * 0.585 + 38 + i * 32, 17.5, PALE));
  const pulse = 0.72 + 0.28 * Math.sin(state.clock * 3.2);
  ctx.globalAlpha = pulse;
  text(ctx, 'CLICK OR PRESS ENTER TO FLY', W / 2, H * 0.585 + 116, 22, AMBER);
  ctx.globalAlpha = 1;
}

export function drawDebrief(ctx, W, H, state) {
  drawHud(ctx, W, H, state, null);
  ctx.fillStyle = 'rgba(14,10,24,0.55)';
  ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 300, H * 0.22, 600, 380, 16);
  text(ctx, state.landed ? 'SURVEY COMPLETE' : 'SURVEY ABORTED', W / 2, H * 0.22 + 56, 40, '#ffd9a0', 'center', 900);
  text(ctx, state.landed ? 'Down safe at Saffra Flat as the ash turns gold.' : 'The Cinderwing is down. The chain keeps its secrets tonight.',
    W / 2, H * 0.22 + 102, 17, PALE);
  const rows = [
    ['Rings threaded', `${Math.min(state.ringIndex, RINGS.length)} / ${RINGS.length}`],
    ['Flight time', formatTime(state.time)],
    ['Hull remaining', `${Math.round(state.hull)}%`],
    ['Final score', state.score.toLocaleString('en-US')],
  ];
  rows.forEach(([label, value], i) => {
    text(ctx, label, W / 2 - 220, H * 0.22 + 156 + i * 42, 19, AMBER, 'left');
    text(ctx, value, W / 2 + 220, H * 0.22 + 156 + i * 42, 21, PALE, 'right');
  });
  if (state.landed) {
    ctx.beginPath(); ctx.arc(W / 2, H * 0.22 + 156 + 4 * 42 + 6, 34, 0, Math.PI * 2);
    ctx.strokeStyle = TEAL; ctx.lineWidth = 3; ctx.stroke();
    text(ctx, state.grade, W / 2, H * 0.22 + 156 + 4 * 42 + 8, 40, TEAL, 'center', 900);
  }
  text(ctx, 'PRESS R OR CLICK TO FLY AGAIN', W / 2, H * 0.22 + 380 - 34, 18, AMBER);
}

export function drawPaused(ctx, W, H, state) {
  drawHud(ctx, W, H, state, null);
  ctx.fillStyle = 'rgba(14,10,24,0.45)';
  ctx.fillRect(0, 0, W, H);
  text(ctx, 'PAUSED', W / 2, H * 0.44, 54, '#ffd9a0', 'center', 900);
  text(ctx, 'P to resume · R to restart · mouse steers, W/S throttle', W / 2, H * 0.44 + 52, 19, PALE);
}
