// The Cinderwing archipelago: a volcanic island chain at last light.
// Terrain is an analytic heightfield (island cones + crater dips + fbm
// ridges), so collision, colouring and the minimap all read one function.
import { clamp, lerp, smoothstep, fbm, hash2, v3 } from './math3d.js';

export const WORLD_RADIUS = 7600;
export const SUN_DIR = v3.norm([-0.66, 0.17, -0.73]); // low in the north-west
export const FOG_COLOR = [0.93, 0.62, 0.47]; // peach ash haze

export const ISLANDS = [
  { name: 'Mount Vesskar', x: -1150, z: -1900, r: 1950, h: 660, volcano: true },
  { name: 'Tormire', x: 1800, z: -1050, r: 1350, h: 400, volcano: true },
  { name: 'Pellu Ridge', x: -2550, z: 550, r: 1250, h: 310, volcano: false },
  { name: 'Saffra Flat', x: 250, z: 2750, r: 1650, h: 150, volcano: false },
  { name: 'Nul Cay', x: 2550, z: 1550, r: 1450, h: 430, volcano: true },
  { name: 'the Ember Teeth', x: -500, z: -4300, r: 1500, h: 360, volcano: false },
  { name: 'Vey Shoal', x: 3400, z: -3200, r: 1100, h: 200, volcano: false },
  { name: 'Ossic Isle', x: -3900, z: -2600, r: 1200, h: 280, volcano: false },
];

// Saffra Flat airstrip: a north-south strip on a flattened plateau.
export const RUNWAY = { x: 250, z: 2750, length: 760, width: 48, height: 30, heading: 0 };

export function terrainHeight(x, z) {
  let h = -26;
  for (const isle of ISLANDS) {
    const dx = x - isle.x, dz = z - isle.z;
    const d = Math.hypot(dx, dz);
    if (d > isle.r * 1.6) continue;
    const t = d / isle.r;
    // Cone with a shoulder, roughened by ridged noise on the flanks.
    let cone = isle.h * Math.exp(-t * t * 1.55);
    const ridge = 1 - Math.abs(2 * fbm(x * 0.0016 + isle.x, z * 0.0016 + isle.z, 4) - 1);
    cone *= 0.72 + 0.5 * ridge * smoothstep(0.05, 0.55, t);
    cone += 26 * fbm(x * 0.004, z * 0.004, 3) * smoothstep(1.15, 0.35, t);
    if (isle.volcano) {
      // Scoop the crater bowl out of the summit.
      cone -= isle.h * 0.30 * Math.exp(-((d / (isle.r * 0.20)) ** 2));
    }
    h = Math.max(h, cone - 18);
  }
  // Gentle swell under the sea so the shoreline shelves instead of cliffs.
  h += 7 * fbm(x * 0.0007 + 40, z * 0.0007 - 17, 3) - 3;
  // Flatten the airstrip plateau (and its apron) into Saffra Flat.
  const rdx = Math.abs(x - RUNWAY.x), rdz = Math.abs(z - RUNWAY.z);
  const plateau = smoothstep(300, 130, rdx) * smoothstep(560, 430, rdz);
  if (plateau > 0) h = lerp(h, RUNWAY.height, plateau);
  return h;
}

export function craterFloor(isle) {
  return terrainHeight(isle.x, isle.z);
}

// Vertex colour for a terrain point: basalt, ash, sulfur, scrub and the
// glowing lava streaks that run down each volcano's flanks.
export function terrainColor(x, z, h, slope) {
  const n = fbm(x * 0.006 + 9, z * 0.006 - 4, 3);
  let c;
  if (h < 2) c = [0.76, 0.62, 0.42]; // wet sand
  else if (h < 95) c = v3.lerp([0.20, 0.42, 0.30], [0.34, 0.52, 0.28], n); // scrub green
  else if (h < 270) c = v3.lerp([0.38, 0.44, 0.26], [0.52, 0.38, 0.24], n); // dry grass to rust
  else if (h < 430) c = v3.lerp([0.46, 0.32, 0.24], [0.36, 0.30, 0.30], n); // rust to ash
  else c = v3.lerp([0.34, 0.31, 0.33], [0.55, 0.50, 0.48], n); // pale ash cap
  // Steep faces are bare basalt whatever the altitude.
  c = v3.lerp(c, [0.23, 0.21, 0.24], smoothstep(0.55, 1.05, slope));
  // Sulfur staining near crater rims.
  for (const isle of ISLANDS) {
    if (!isle.volcano) continue;
    const d = Math.hypot(x - isle.x, z - isle.z);
    const rim = smoothstep(isle.r * 0.42, isle.r * 0.20, d) * smoothstep(120, 300, h);
    if (rim > 0) c = v3.lerp(c, [0.78, 0.62, 0.30], rim * 0.42);
    // Lava streaks: angular channels from the crater, brightest up high.
    if (d < isle.r * 0.85 && h > 170) {
      const ang = Math.atan2(z - isle.z, x - isle.x);
      const channel = Math.sin(ang * 7 + isle.x * 0.01 + d * 0.0035);
      const flow = smoothstep(0.972, 0.999, channel) * smoothstep(isle.r * 0.85, isle.r * 0.25, d);
      if (flow > 0) c = v3.lerp(c, [1.30, 0.35, 0.06], flow * 0.88);
    }
  }
  const shade = 0.92 + 0.16 * hash2(Math.round(x / 40), Math.round(z / 40));
  return [c[0] * shade, c[1] * shade, c[2] * shade];
}

// The survey course: ten sensor rings threading the chain, then home.
// Each ring's facing is derived from its neighbours in main.js.
export const RINGS = [
  { pos: [250, 300, 1650], label: 'Saffra climb-out' },
  { pos: [-450, 430, 350], label: 'Pellu shoulder' },
  { pos: [-1150, 540, -850], label: 'Vesskar south flank' },
  { pos: [-1150, 760, -1900], label: 'over the Vesskar crater' },
  { pos: [150, 640, -2350], label: 'the ash narrows' },
  { pos: [1800, 560, -1050], label: 'Tormire caldera' },
  { pos: [2650, 470, 250], label: 'Nul approach' },
  { pos: [2550, 600, 1550], label: 'Nul Cay summit' },
  { pos: [1300, 380, 2250], label: 'homeward reach' },
  { pos: [250, 240, 2050], label: 'final approach gate' },
];
export const RING_RADIUS = 58;

export const START = { pos: [250, 300, 3650], yaw: 0, pitch: 0.02, speed: 74 };
export const PAR_TIME = 300; // seconds for a clean survey
