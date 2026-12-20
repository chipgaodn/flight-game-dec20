// Cinderwing: Ashfall Survey — a sunset survey flight over a volcanic
// archipelago. Thread ten sensor rings through ash plumes and caldera
// rims, manage throttle, stall and hull, then land at Saffra Flat.
//
// Controls: mouse steers (or A/D + arrows), W/S or Shift/Ctrl throttle,
// Space ember boost, C camera, P pause, R restart, M mute.
import {
  v3, clamp, lerp, rad, flightBasis,
  mat4Multiply, mat4Perspective, mat4LookAt, mat4Basis, mat4RotateAxis, mat4Translate,
  projectToScreen,
} from './math3d.js';
import { RINGS, RING_RADIUS, RUNWAY, START, PAR_TIME, SUN_DIR, ISLANDS, terrainHeight } from './world.js';
import { Renderer, plumeBillboards } from './render.js';
import { drawHud, drawTitle, drawDebrief, drawPaused, formatTime } from './hud.js';
import { FlightAudio } from './audio.js';

// Ring facings follow the course line; the last gate faces the runway.
const rings = RINGS.map((ring, i) => {
  const prev = i === 0 ? START.pos : RINGS[i - 1].pos;
  const next = i === RINGS.length - 1 ? [RUNWAY.x, RUNWAY.height + 60, RUNWAY.z] : RINGS[i + 1].pos;
  return { ...ring, normal: v3.norm(v3.sub(next, prev)) };
});

const glCanvas = document.getElementById('gl');
const hudCanvas = document.getElementById('hud');
const hudCtx = hudCanvas.getContext('2d');
const statusEl = document.getElementById('status');
const renderer = new Renderer(glCanvas);
renderer.buildWorld(rings);
const audio = new FlightAudio();

const params = new URLSearchParams(location.search);
const shot = params.get('shot');

const state = {};
function reset(mode = 'title') {
  Object.assign(state, {
    mode, // title | flying | paused | debrief
    pos: [...START.pos], yaw: START.yaw, pitch: START.pitch, roll: 0,
    speed: START.speed, throttle: 0.62, verticalSpeed: 0,
    ringIndex: 0, score: 0, time: 0, clock: 0, hull: 100,
    camera: 'chase', message: '', messageUntil: 0,
    stalled: false, terrainWarning: false, inAsh: false,
    flash: 0, propAngle: 0, boostHeat: 0, landed: false, grade: '',
    prevRingSide: null, shake: 0,
  });
}
reset();

// Screenshot scenes: fixed poses over the real world so the cover shots
// show exactly what a player sees (chase view, ring ahead, lit HUD).
function applyShot(name) {
  reset('flying');
  const scenes = {
    // Cover: south flank of Vesskar, gold ring ahead, crater beyond.
    cover: { pos: [-1170, 612, -235], yaw: rad(-3), pitch: rad(0), roll: rad(-13),
      speed: 88, throttle: 0.74, ringIndex: 2, score: 2450, time: 74, hull: 92, clock: 41 },
    // Homeward: Saffra Flat strip and hangars below, final gate ahead.
    runway: { pos: [655, 252, 3585], yaw: rad(-26), pitch: rad(-5), roll: rad(9),
      speed: 66, throttle: 0.44, ringIndex: 10, score: 13150, time: 268, hull: 86, clock: 97 },
    // Cockpit: dashboard lit, Tormire caldera ring filling the glass.
    cockpit: { pos: [1411, 592, -1453], yaw: rad(136), pitch: rad(-2), roll: rad(-7),
      speed: 92, throttle: 0.8, ringIndex: 5, score: 6400, time: 138, hull: 95, clock: 63, camera: 'cockpit' },
    // Banking over the Vesskar crater, lava lake and ash plume below.
    crater: { pos: [-1576, 792, -1409], yaw: rad(41), pitch: rad(-4), roll: rad(28),
      speed: 97, throttle: 0.83, ringIndex: 3, score: 3900, time: 101, hull: 90, clock: 55 },
  };
  const scene = scenes[name] ?? scenes.cover;
  Object.assign(state, scene);
  state.message = name === 'runway' ? 'All rings threaded — land northbound at Saffra Flat' :
    name === 'cockpit' ? 'Tormire caldera — mind the ash' :
    name === 'crater' ? 'Over the Vesskar crater — sensors hot' :
    'Ring 3 — Vesskar south flank';
  state.messageUntil = state.clock + 999;
}
if (shot) applyShot(shot);

// --- input ---------------------------------------------------------------
const keys = new Set();
let mouseX = 0, mouseY = 0, mouseActive = false;
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  audio.start();
  if (e.code === 'Enter' && state.mode === 'title') startFlight();
  if (e.code === 'KeyR' && state.mode !== 'title') { reset('flying'); say('New survey — thread the rings'); }
  if (e.code === 'KeyC') state.camera = state.camera === 'chase' ? 'cockpit' : 'chase';
  if (e.code === 'KeyM') say(audio.toggleMute() ? 'Sound off' : 'Sound on');
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (state.mode === 'flying') state.mode = 'paused';
    else if (state.mode === 'paused') state.mode = 'flying';
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('mousemove', (e) => {
  mouseX = (e.clientX / innerWidth - 0.5) * 2;
  mouseY = (e.clientY / innerHeight - 0.5) * 2;
  mouseActive = true;
});
addEventListener('wheel', (e) => {
  state.throttle = clamp(state.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
}, { passive: true });
addEventListener('pointerdown', () => {
  audio.start();
  if (state.mode === 'title') startFlight();
  else if (state.mode === 'debrief') { reset('flying'); say('New survey — thread the rings'); }
});

function say(message, seconds = 4) {
  state.message = message;
  state.messageUntil = state.clock + seconds;
  statusEl.textContent = message;
}
function startFlight() {
  reset('flying');
  say('Thread the ten survey rings, then land at Saffra Flat', 6);
}

// --- flight model ----------------------------------------------------------
function stepFlight(dt) {
  const rollInput = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0)
    - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
    + (mouseActive ? clamp(mouseX * 1.15, -1, 1) : 0);
  const pitchInput = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0)
    + (mouseActive ? clamp(-mouseY * 1.05, -1, 1) : 0);
  if (keys.has('KeyW') || keys.has('ShiftLeft') || keys.has('ShiftRight'))
    state.throttle = clamp(state.throttle + dt * 0.55, 0, 1);
  if (keys.has('KeyS') || keys.has('ControlLeft') || keys.has('ControlRight'))
    state.throttle = clamp(state.throttle - dt * 0.55, 0, 1);

  // Ash plumes buffet the airframe and bleed speed.
  state.inAsh = ISLANDS.some((isle) => isle.volcano
    && Math.hypot(state.pos[0] - isle.x, state.pos[2] - isle.z) < isle.r * 0.42
    && state.pos[1] < 1150);
  const gust = state.inAsh ? Math.sin(state.clock * 7.3) * 0.16 + Math.sin(state.clock * 13.7) * 0.08 : 0;

  const targetRoll = clamp(rollInput, -1, 1) * rad(58) + gust;
  state.roll = lerp(state.roll, targetRoll, 1 - Math.exp(-dt * 3.2));
  state.pitch = clamp(state.pitch + pitchInput * dt * 0.85 + gust * dt * 0.4, rad(-42), rad(38));
  if (Math.abs(pitchInput) < 0.05) state.pitch = lerp(state.pitch, rad(1.5), dt * 0.35);

  const boosting = keys.has('Space') && state.boostHeat < 1;
  state.boostHeat = clamp(state.boostHeat + dt * (boosting ? 0.30 : -0.16), 0, 1);
  const targetSpeed = 26 + state.throttle * 96 + (boosting ? 34 : 0)
    - Math.sin(state.pitch) * 46 - (state.inAsh ? 7 : 0);
  state.speed = lerp(state.speed, clamp(targetSpeed, 18, 175), 1 - Math.exp(-dt * 0.55));

  state.stalled = state.speed < 40;
  if (state.stalled) {
    state.pitch = lerp(state.pitch, rad(-24), dt * 1.6);
    state.shake = Math.max(state.shake, 0.5);
  }
  // Coordinated turn from bank angle.
  state.yaw += Math.tan(clamp(state.roll, -1.1, 1.1)) * (26 / Math.max(state.speed, 30)) * dt;

  const basis = flightBasis(state.yaw, state.pitch, state.roll);
  const prevPos = [...state.pos];
  state.pos = v3.add(state.pos, v3.scale(basis.fwd, state.speed * dt));
  state.verticalSpeed = (state.pos[1] - prevPos[1]) / Math.max(dt, 1e-4);
  state.propAngle += dt * (14 + state.throttle * 95);
  state.time += dt;
  state.shake = Math.max(0, state.shake - dt * 1.8);
  state.flash = Math.max(0, state.flash - dt * 2.2);

  checkRing(prevPos);
  checkGround();
  const ground = Math.max(terrainHeight(state.pos[0], state.pos[2]), 0);
  state.terrainWarning = state.pos[1] - ground < 85 && state.verticalSpeed < -4;
}

function checkRing(prevPos) {
  if (state.ringIndex >= rings.length) return;
  const ring = rings[state.ringIndex];
  const side = (p) => v3.dot(v3.sub(p, ring.pos), ring.normal);
  const before = side(prevPos), after = side(state.pos);
  if (before === 0 || Math.sign(before) === Math.sign(after)) return;
  // Where the flight path pierced the ring plane.
  const t = before / (before - after);
  const hit = v3.lerp(prevPos, state.pos, t);
  const radial = v3.len(v3.sub(hit, ring.pos));
  if (radial > RING_RADIUS) {
    say(`Missed the ${ring.label} ring — circle back`, 4);
    return;
  }
  const quality = 1 - radial / RING_RADIUS;
  const points = Math.round(600 + quality * 900);
  state.score += points;
  state.ringIndex++;
  audio.chime(quality);
  if (state.ringIndex >= rings.length)
    say('All rings threaded — land northbound at Saffra Flat', 7);
  else
    say(`Ring ${state.ringIndex} clean · +${points} · next: ${rings[state.ringIndex].label}`, 4.5);
}

function checkGround() {
  const [x, y, z] = state.pos;
  const ground = terrainHeight(x, z);
  const floor = Math.max(ground, 0);
  if (y > floor + 3.2) return;
  const onStrip = Math.abs(x - RUNWAY.x) < RUNWAY.width / 2 + 6
    && Math.abs(z - RUNWAY.z) < RUNWAY.length / 2;
  const headingDeg = ((state.yaw * 180 / Math.PI) % 360 + 360) % 360;
  const aligned = headingDeg < 28 || headingDeg > 332;
  if (onStrip && state.ringIndex >= rings.length && aligned
      && state.speed < 92 && state.verticalSpeed > -16 && Math.abs(state.roll) < 0.45) {
    land();
    return;
  }
  if (onStrip && state.ringIndex < rings.length && state.speed < 92 && aligned) {
    // Touch-and-go on the home strip: bounce back into the survey.
    state.pos[1] = floor + 26;
    state.pitch = Math.max(state.pitch, rad(7));
    state.speed = Math.max(state.speed, 64);
    say('Touch-and-go — rings still out there', 4);
    return;
  }
  crash(floor <= 0.5 ? 'Ditched in the swell' : 'Struck the island');
}

function land() {
  state.mode = 'debrief';
  state.landed = true;
  const timeBonus = Math.max(0, Math.round((PAR_TIME - state.time) * 14));
  const hullBonus = Math.round(state.hull * 18);
  state.score += 1500 + timeBonus + hullBonus;
  state.grade = state.score >= 19000 ? 'S' : state.score >= 16500 ? 'A'
    : state.score >= 13500 ? 'B' : 'C';
  audio.fanfare();
  say(`Down safe in ${formatTime(state.time)} — grade ${state.grade}`, 8);
}

function crash(reason) {
  state.hull -= 34;
  state.flash = 1;
  state.shake = 1;
  audio.thud();
  if (state.hull <= 0) {
    state.hull = 0;
    state.mode = 'debrief';
    state.landed = false;
    say(`${reason} — survey aborted`, 8);
    return;
  }
  // Air-start respawn above the home strip, course progress kept.
  state.pos = [RUNWAY.x, 420, RUNWAY.z + 1150];
  state.yaw = 0; state.pitch = rad(2); state.roll = 0;
  state.speed = 76; state.throttle = Math.max(state.throttle, 0.62);
  say(`${reason} — hull ${Math.round(state.hull)}%, back over Saffra Flat`, 6);
}

// Title screen: the aircraft flies a slow scenic circuit on autopilot.
function stepTitle(dt) {
  state.clock += dt;
  const t = state.clock * 0.045;
  const cx = -500, cz = -700, r = 2100;
  state.pos = [cx + Math.cos(t) * r, 640 + Math.sin(state.clock * 0.3) * 60, cz + Math.sin(t) * r];
  const ahead = [cx + Math.cos(t + 0.05) * r, state.pos[1], cz + Math.sin(t + 0.05) * r];
  state.yaw = Math.atan2(ahead[0] - state.pos[0], -(ahead[2] - state.pos[2]));
  state.pitch = rad(1);
  state.roll = rad(-16);
  state.speed = 86;
  state.propAngle += dt * 72;
}

// --- rendering -------------------------------------------------------------
function cameraPose() {
  const basis = flightBasis(state.yaw, state.pitch, state.roll);
  const shakeAmp = state.shake * 0.55 + (state.inAsh && state.mode === 'flying' ? 0.22 : 0);
  const jitter = shakeAmp ? [
    Math.sin(state.clock * 61) * shakeAmp,
    Math.sin(state.clock * 53 + 2) * shakeAmp,
    Math.sin(state.clock * 47 + 4) * shakeAmp,
  ] : [0, 0, 0];
  if (state.camera === 'cockpit' && state.mode !== 'title') {
    const eye = v3.add(state.pos, v3.add(v3.scale(basis.up, 2.1), v3.scale(basis.fwd, 0.6)));
    return {
      eye: v3.add(eye, jitter),
      center: v3.add(eye, v3.scale(basis.fwd, 120)),
      up: basis.up, basis,
    };
  }
  // Chase: behind and above, lagging the bank a little for feel.
  const camBasis = flightBasis(state.yaw, state.pitch * 0.72, state.roll * 0.45);
  const eye = v3.add(state.pos,
    v3.add(v3.scale(camBasis.fwd, -28), v3.scale(camBasis.up, 8.2)));
  return {
    eye: v3.add(eye, jitter),
    center: v3.add(state.pos, v3.add(v3.scale(basis.fwd, 72), [0, 3, 0])),
    up: camBasis.up, basis,
  };
}

function render() {
  const W = innerWidth, H = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, 1.6);
  const { eye, center, up, basis } = cameraPose();
  const view = mat4LookAt(eye, center, up);
  const proj = mat4Perspective(rad(62), W / H, 0.5, 26000);
  const viewProj = mat4Multiply(proj, view);

  renderer.beginFrame(Math.round(W * dpr), Math.round(H * dpr), state.clock, eye);
  // Sun position on the sky pass (direction projected like a far point).
  const sunPoint = projectToScreen(viewProj, v3.add(eye, v3.scale(SUN_DIR, 9000)), 2, 2);
  const sunScreen = sunPoint ? [sunPoint.x - 1, 1 - sunPoint.y] : [2.5, 0.4];
  renderer.drawSky(sunScreen, W / H);

  renderer.draw('sea', viewProj, { mode: 1 });
  renderer.draw('terrain', viewProj);
  renderer.draw('lava', viewProj, { mode: 2, tint: [1, 0.9, 0.8] });
  renderer.draw('props', viewProj);

  // Rings: gold and pulsing for the target, teal ahead, dim when done.
  rings.forEach((ring, i) => {
    if (i < state.ringIndex) renderer.draw(`ring${i}`, viewProj, { mode: 2, tint: [0.35, 0.38, 0.4], alpha: 0.55 });
    else if (i === state.ringIndex) renderer.draw(`ring${i}`, viewProj, { mode: 2, tint: [1.55, 0.95, 0.22] });
    else renderer.draw(`ring${i}`, viewProj, { mode: 2, tint: [0.15, 0.85, 0.78], alpha: 0.85 });
  });
  // Beacon pillar over the active ring (or the strip, once rings are done).
  const beaconAt = state.ringIndex < rings.length
    ? rings[state.ringIndex].pos : [RUNWAY.x, RUNWAY.height + 90, RUNWAY.z];
  const beacon = [];
  for (let i = 0; i < 9; i++)
    beacon.push({
      pos: [beaconAt[0], beaconAt[1] + i * 62, beaconAt[2]],
      size: 20 - i * 1.2, color: [1, 0.72, 0.25], alpha: 0.09, squash: 1.7,
    });

  // The aircraft and its spinning propeller (hidden inside the cockpit).
  if (!(state.camera === 'cockpit' && state.mode !== 'title')) {
    const model = mat4Basis(basis.right, basis.up, v3.scale(basis.fwd, -1), state.pos);
    renderer.draw('aircraft', mat4Multiply(viewProj, model));
    const propLocal = mat4Multiply(mat4Translate(0, 0, -7.35),
      mat4RotateAxis([0, 0, 1], state.propAngle));
    renderer.draw('prop', mat4Multiply(viewProj, mat4Multiply(model, propLocal)));
    renderer.draw('propDisc', mat4Multiply(viewProj, mat4Multiply(model, mat4Translate(0, 0, -7.3))),
      { alpha: 0.08 });
  } else {
    // Nose and prop arc visible over the dashboard.
    const nosePos = v3.add(state.pos, v3.scale(basis.fwd, 2.5));
    const model = mat4Basis(basis.right, basis.up, v3.scale(basis.fwd, -1),
      v3.sub(nosePos, v3.scale(basis.up, 0.85)));
    renderer.draw('aircraft', mat4Multiply(viewProj, model));
    const propLocal = mat4Multiply(mat4Translate(0, 0, -7.35),
      mat4RotateAxis([0, 0, 1], state.propAngle));
    renderer.draw('prop', mat4Multiply(viewProj, mat4Multiply(model, propLocal)), { alpha: 0.55 });
  }

  // Clouds, smoke, embers and ash, far to near for clean blending.
  const camRight = v3.norm(v3.cross(v3.sub(center, eye), up));
  const camUp = v3.cross(camRight, v3.norm(v3.sub(center, eye)));
  const cloudItems = renderer.clouds.map((cloud) => ({
    pos: cloud.pos, size: cloud.size,
    color: v3.lerp([0.98, 0.72, 0.58], [0.62, 0.52, 0.72], cloud.warm),
    alpha: 0.20, squash: 0.34,
  }));
  const billboards = [...cloudItems, ...plumeBillboards(state.clock, state.pos), ...beacon]
    .sort((a, b) => v3.len(v3.sub(b.pos, eye)) - v3.len(v3.sub(a.pos, eye)));
  renderer.drawBillboards(billboards, viewProj, camRight, camUp);

  // HUD at CSS resolution for crisp text.
  if (hudCanvas.width !== W || hudCanvas.height !== H) {
    hudCanvas.width = W; hudCanvas.height = H;
  }
  const target = state.ringIndex < rings.length ? rings[state.ringIndex].pos
    : [RUNWAY.x, RUNWAY.height + 40, RUNWAY.z];
  const objective = {
    distance: v3.len(v3.sub(target, state.pos)),
    screen: projectToScreen(viewProj, target, W, H),
  };
  if (state.mode === 'title') drawTitle(hudCtx, W, H, state);
  else if (state.mode === 'debrief') drawDebrief(hudCtx, W, H, state);
  else if (state.mode === 'paused') drawPaused(hudCtx, W, H, state);
  else drawHud(hudCtx, W, H, state, objective);
}

// --- main loop ---------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (!shot) {
    if (state.mode === 'flying') { state.clock += dt; stepFlight(dt); }
    else if (state.mode === 'title') stepTitle(dt);
    else state.clock += dt * 0.25;
    audio.update(state.throttle, state.speed, state.mode === 'flying');
  } else {
    state.propAngle = 0.7; // frozen blade angle for the stills
  }
  render();
  requestAnimationFrame(frame);
}
render(); // first paint immediately, before the loop settles
requestAnimationFrame(frame);
