// Procedural meshes: terrain, sea, the survey aircraft, rings and props.
// Lighting is baked per-vertex against the low sun, so the shader stays
// tiny and the sunset look is identical on every machine.
import { v3, clamp, lerp, hash2 } from './math3d.js';
import { SUN_DIR, ISLANDS, RUNWAY, RING_RADIUS, terrainHeight, terrainColor, craterFloor } from './world.js';

export class MeshBuilder {
  constructor() { this.pos = []; this.col = []; }
  tri(a, b, c, color, lit = true) {
    let shade = 1;
    if (lit) {
      const n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
      const diff = Math.max(0, v3.dot(n, SUN_DIR));
      // Warm sun + cool sky fill; back faces still get ash-haze ambient.
      shade = 0.60 + 0.66 * diff + Math.max(0, n[1]) * 0.20;
    }
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(color[0] * shade, color[1] * shade, color[2] * shade);
    }
  }
  quad(a, b, c, d, color, lit = true) { // a-b-c-d around the loop
    this.tri(a, b, c, color, lit);
    this.tri(a, c, d, color, lit);
  }
  // Axis-aligned box, optionally rotated by a basis (right/up/back axes).
  box(center, size, color, basis = null) {
    const [hx, hy, hz] = [size[0] / 2, size[1] / 2, size[2] / 2];
    const corner = (sx, sy, sz) => {
      const local = [sx * hx, sy * hy, sz * hz];
      if (!basis) return v3.add(center, local);
      return v3.add(center, v3.add(
        v3.add(v3.scale(basis[0], local[0]), v3.scale(basis[1], local[1])),
        v3.scale(basis[2], local[2])));
    };
    const c = [
      corner(-1, -1, -1), corner(1, -1, -1), corner(1, 1, -1), corner(-1, 1, -1),
      corner(-1, -1, 1), corner(1, -1, 1), corner(1, 1, 1), corner(-1, 1, 1),
    ];
    const faces = [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]];
    for (const f of faces) this.quad(c[f[0]], c[f[1]], c[f[2]], c[f[3]], color);
  }
  cylinder(a, b, radius, color, sides = 10, radiusB = null) {
    const axis = v3.norm(v3.sub(b, a));
    const helper = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = v3.norm(v3.cross(helper, axis));
    const w = v3.cross(axis, u);
    const rb = radiusB ?? radius;
    for (let i = 0; i < sides; i++) {
      const t0 = (i / sides) * Math.PI * 2, t1 = ((i + 1) / sides) * Math.PI * 2;
      const ring = (t, center, r) => v3.add(center,
        v3.add(v3.scale(u, Math.cos(t) * r), v3.scale(w, Math.sin(t) * r)));
      this.quad(ring(t0, a, radius), ring(t1, a, radius), ring(t1, b, rb), ring(t0, b, rb), color);
    }
  }
  cone(base, apex, radius, color, sides = 9) {
    const axis = v3.norm(v3.sub(apex, base));
    const helper = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = v3.norm(v3.cross(helper, axis));
    const w = v3.cross(axis, u);
    for (let i = 0; i < sides; i++) {
      const t0 = (i / sides) * Math.PI * 2, t1 = ((i + 1) / sides) * Math.PI * 2;
      const p = (t) => v3.add(base, v3.add(v3.scale(u, Math.cos(t) * radius), v3.scale(w, Math.sin(t) * radius)));
      this.tri(p(t0), p(t1), apex, color);
    }
  }
  sphere(center, radius, color, squashY = 1, sides = 12, rings = 8) {
    const pt = (theta, phi) => [
      center[0] + radius * Math.sin(phi) * Math.cos(theta),
      center[1] + radius * Math.cos(phi) * squashY,
      center[2] + radius * Math.sin(phi) * Math.sin(theta),
    ];
    for (let j = 0; j < rings; j++) {
      const p0 = (j / rings) * Math.PI, p1 = ((j + 1) / rings) * Math.PI;
      for (let i = 0; i < sides; i++) {
        const t0 = (i / sides) * Math.PI * 2, t1 = ((i + 1) / sides) * Math.PI * 2;
        this.quad(pt(t0, p0), pt(t1, p0), pt(t1, p1), pt(t0, p1), color);
      }
    }
  }
  build() {
    return {
      positions: new Float32Array(this.pos),
      colors: new Float32Array(this.col),
      count: this.pos.length / 3,
    };
  }
}

// --- terrain & sea -------------------------------------------------------
export function buildTerrain() {
  const b = new MeshBuilder();
  const N = 264, EXTENT = 8200, step = (EXTENT * 2) / N;
  const heights = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N; i++)
      heights[j * (N + 1) + i] = terrainHeight(-EXTENT + i * step, -EXTENT + j * step);
  const at = (i, j) => [-EXTENT + i * step, heights[j * (N + 1) + i], -EXTENT + j * step];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = at(i, j), c = at(i + 1, j), d = at(i + 1, j + 1), e = at(i, j + 1);
      for (const [p, q, r] of [[a, e, d], [a, d, c]]) {
        const cx = (p[0] + q[0] + r[0]) / 3, cz = (p[2] + q[2] + r[2]) / 3;
        const ch = (p[1] + q[1] + r[1]) / 3;
        const n = v3.norm(v3.cross(v3.sub(q, p), v3.sub(r, p)));
        const slope = 1 - Math.abs(n[1]);
        // Colour per-vertex would need indexed geometry; flat facets read
        // as stylised low-poly rock and keep the sunset shading crisp.
        b.tri(p, q, r, terrainColor(cx, cz, ch, slope * 1.6));
      }
    }
  }
  return b.build();
}

export function buildSea() {
  const b = new MeshBuilder();
  const EXTENT = 16000;
  // One huge quad; the fragment shader animates the swell and sun glitter.
  b.quad([-EXTENT, 0, -EXTENT], [EXTENT, 0, -EXTENT], [EXTENT, 0, EXTENT], [-EXTENT, 0, EXTENT],
    [0.05, 0.30, 0.38], false);
  return b.build();
}

export function buildLavaLakes() {
  const b = new MeshBuilder();
  for (const isle of ISLANDS) {
    if (!isle.volcano) continue;
    const y = craterFloor(isle) + 6, r = isle.r * 0.13;
    const sides = 22;
    for (let i = 0; i < sides; i++) {
      const t0 = (i / sides) * Math.PI * 2, t1 = ((i + 1) / sides) * Math.PI * 2;
      b.tri([isle.x, y, isle.z],
        [isle.x + Math.cos(t0) * r, y, isle.z + Math.sin(t0) * r],
        [isle.x + Math.cos(t1) * r, y, isle.z + Math.sin(t1) * r],
        [1.9, 0.45, 0.08], false);
    }
  }
  return b.build();
}

// --- survey rings --------------------------------------------------------
export function buildRing(center, normal) {
  const b = new MeshBuilder();
  const helper = Math.abs(normal[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = v3.norm(v3.cross(helper, normal));
  const w = v3.cross(normal, u);
  const SEG = 40, TUBE = 3.4, SIDES = 8;
  const ringPoint = (t, s) => {
    const c = v3.add(center, v3.add(v3.scale(u, Math.cos(t) * RING_RADIUS), v3.scale(w, Math.sin(t) * RING_RADIUS)));
    const out = v3.add(v3.scale(u, Math.cos(t)), v3.scale(w, Math.sin(t)));
    return v3.add(c, v3.add(v3.scale(out, Math.cos(s) * TUBE), v3.scale(normal, Math.sin(s) * TUBE)));
  };
  for (let i = 0; i < SEG; i++) {
    const t0 = (i / SEG) * Math.PI * 2, t1 = ((i + 1) / SEG) * Math.PI * 2;
    // Alternating chevron segments so the ring reads as built hardware.
    const color = i % 2 ? [1, 1, 1] : [0.75, 0.78, 0.82];
    for (let j = 0; j < SIDES; j++) {
      const s0 = (j / SIDES) * Math.PI * 2, s1 = ((j + 1) / SIDES) * Math.PI * 2;
      b.quad(ringPoint(t0, s0), ringPoint(t1, s0), ringPoint(t1, s1), ringPoint(t0, s1), color, false);
    }
  }
  // Four sensor pods on the ring, blinking in the emissive pass colour.
  for (let k = 0; k < 4; k++) {
    const t = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const c = v3.add(center, v3.add(v3.scale(u, Math.cos(t) * RING_RADIUS), v3.scale(w, Math.sin(t) * RING_RADIUS)));
    b.sphere(c, 6.5, [1, 1, 1], 1, 8, 6);
  }
  return b.build();
}

// --- the aircraft --------------------------------------------------------
// Twin-boom survey plane "Cinderwing": cream fuselage, ember-orange wing
// tips and fins, teal belly, glass canopy, sensor pod slung underneath.
// Authored nose toward -z, span along x, ~17 m wingspan.
export function buildAircraft() {
  const b = new MeshBuilder();
  const cream = [1.08, 1.0, 0.86], orange = [0.98, 0.42, 0.10],
    teal = [0.05, 0.42, 0.46], dark = [0.16, 0.17, 0.20], glass = [0.35, 0.62, 0.78];
  // Fuselage lathe: radius profile from spinner backplate to tail cone.
  const profile = [
    [-7.2, 0.55], [-6.6, 1.05], [-5.2, 1.35], [-3.4, 1.5], [-1.2, 1.55],
    [1.2, 1.45], [3.2, 1.2], [5.0, 0.85], [6.4, 0.45], [7.0, 0.12],
  ];
  const SIDES = 16;
  const ringPt = ([z, r], t) => [Math.cos(t) * r, Math.sin(t) * r * 0.92, z];
  for (let s = 0; s < profile.length - 1; s++) {
    for (let i = 0; i < SIDES; i++) {
      const t0 = (i / SIDES) * Math.PI * 2, t1 = ((i + 1) / SIDES) * Math.PI * 2;
      const midY = Math.sin((t0 + t1) / 2);
      const color = midY < -0.25 ? teal : (midY > 0.90 ? orange : cream);
      b.quad(ringPt(profile[s], t0), ringPt(profile[s], t1),
        ringPt(profile[s + 1], t1), ringPt(profile[s + 1], t0), color);
    }
  }
  // Canopy bubble and its frame spine.
  b.sphere([0, 1.15, -2.2], 1.28, glass, 0.78, 14, 9);
  b.box([0, 1.95, -2.2], [0.18, 0.22, 3.4], orange);
  // High wing with dihedral: centre section plus two tapered panels.
  const wingPanel = (x0, x1, y0, y1, chord0, chord1, color) => {
    const zc = -0.7;
    const top = [[x0, y0 + 0.14, zc - chord0 / 2], [x1, y1 + 0.14, zc - chord1 / 2],
      [x1, y1 + 0.14, zc + chord1 / 2], [x0, y0 + 0.14, zc + chord0 / 2]];
    const bot = top.map((p) => [p[0], p[1] - 0.28, p[2]]);
    b.quad(top[0], top[1], top[2], top[3], color);
    b.quad(bot[1], bot[0], bot[3], bot[2], teal);
    b.quad(top[1], top[0], bot[0], bot[1], color); // leading edge
    b.quad(top[3], top[2], bot[2], bot[3], color); // trailing edge
    b.quad(top[2], top[1], bot[1], bot[2], orange); // tip cap
  };
  wingPanel(-3.4, 3.4, 1.62, 1.62, 3.1, 3.1, cream);
  wingPanel(3.4, 8.6, 1.62, 2.35, 3.1, 1.9, cream);
  wingPanel(-8.6, -3.4, 2.35, 1.62, 1.9, 3.1, cream);
  // Ember tips painted over the outer panels.
  wingPanel(6.9, 8.62, 2.12, 2.36, 2.24, 1.88, orange);
  wingPanel(-8.62, -6.9, 2.36, 2.12, 1.88, 2.24, orange);
  // Twin booms to the tailplane, twin fins.
  for (const sx of [-1, 1]) {
    b.cylinder([sx * 3.4, 1.45, -0.4], [sx * 3.4, 1.75, 6.6], 0.34, cream, 10, 0.22);
    b.box([sx * 3.4, 3.0, 6.35], [0.22, 2.6, 1.7], orange); // fin
    b.box([sx * 3.4, 4.15, 6.35], [0.26, 0.5, 1.2], teal); // fin cap
    // Main gear: leg, spat and wheel.
    b.cylinder([sx * 2.1, -0.9, 0.4], [sx * 2.45, -2.05, 0.4], 0.16, dark, 6);
    b.cylinder([sx * 2.28, -2.3, 0.4], [sx * 2.62, -2.3, 0.4], 0.58, dark, 12);
    b.sphere([sx * 8.6, 2.35, -0.7], 0.30, sx < 0 ? [1.6, 0.15, 0.15] : [0.15, 1.6, 0.4], 1, 8, 6);
  }
  b.box([0, 1.78, 6.5], [7.6, 0.2, 1.8], cream); // tailplane
  b.box([0, 1.78, 6.5], [7.6, 0.24, 0.5], orange); // tailplane stripe
  b.cylinder([0, -1.1, -4.6], [0, -1.95, -4.4], 0.14, dark, 6); // nose leg
  b.cylinder([-0.18, -2.18, -4.4], [0.18, -2.18, -4.4], 0.48, dark, 12);
  // Survey sensor pod with a glowing lens, slung under the belly.
  b.cylinder([0, -1.75, -1.6], [0, -1.75, 1.8], 0.62, orange, 12, 0.4);
  b.sphere([0, -1.75, -1.75], 0.58, [0.4, 1.4, 1.5], 1, 10, 7);
  // Exhaust stubs and wing walk stripes.
  for (const sx of [-1, 1]) b.cylinder([sx * 1.2, -0.7, -5.4], [sx * 1.55, -0.95, -4.4], 0.17, dark, 6);
  return b.build();
}

export function buildPropeller() {
  const b = new MeshBuilder();
  const dark = [0.13, 0.13, 0.16], tip = [0.98, 0.72, 0.12];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const dir = [Math.cos(a), Math.sin(a), 0], side = [-Math.sin(a), Math.cos(a), 0];
    const pt = (along, across, z) => v3.add(v3.scale(dir, along), v3.add(v3.scale(side, across), [0, 0, z]));
    // Tapered blade with a yellow tip band.
    b.quad(pt(0.5, -0.30, 0), pt(3.1, -0.20, 0.12), pt(3.1, 0.20, 0.12), pt(0.5, 0.30, 0), dark, false);
    b.quad(pt(3.1, -0.20, 0.12), pt(3.75, -0.10, 0.18), pt(3.75, 0.10, 0.18), pt(3.1, 0.20, 0.12), tip, false);
  }
  b.cone([0, 0, 0.25], [0, 0, -1.15], 0.62, [0.98, 0.42, 0.10], 12); // spinner
  return b.build();
}

// Translucent prop disc, drawn alpha-blended over the blades.
export function buildPropDisc() {
  const b = new MeshBuilder();
  const SEG = 36;
  for (let i = 0; i < SEG; i++) {
    const t0 = (i / SEG) * Math.PI * 2, t1 = ((i + 1) / SEG) * Math.PI * 2;
    b.tri([0, 0, 0], [Math.cos(t0) * 3.8, Math.sin(t0) * 3.8, 0],
      [Math.cos(t1) * 3.8, Math.sin(t1) * 3.8, 0], [0.9, 0.85, 0.8], false);
  }
  return b.build();
}

// --- airstrip & island props ---------------------------------------------
export function buildProps() {
  const b = new MeshBuilder();
  const { x: rx, z: rz, length, width, height } = RUNWAY;
  const top = height + 0.6;
  // Strip, threshold piano keys, centreline dashes, edge lights.
  b.box([rx, height + 0.3, rz], [width, 0.6, length], [0.16, 0.16, 0.19]);
  for (let i = -2; i <= 2; i++) {
    b.box([rx + i * 8, top + 0.06, rz - length / 2 + 26], [3.4, 0.12, 34], [0.95, 0.95, 0.92]);
    b.box([rx + i * 8, top + 0.06, rz + length / 2 - 26], [3.4, 0.12, 34], [0.95, 0.95, 0.92]);
  }
  for (let z = -length / 2 + 70; z < length / 2 - 60; z += 56)
    b.box([rx, top + 0.06, rz + z], [2.2, 0.12, 26], [0.95, 0.9, 0.7]);
  for (let z = -length / 2; z <= length / 2; z += 64)
    for (const sx of [-1, 1])
      b.sphere([rx + sx * (width / 2 + 4), top + 1.2, rz + z], 1.15, [1.7, 1.15, 0.35], 1, 7, 5);
  // Apron, two hangars, tower, fuel drums, windsock.
  b.box([rx + 95, height + 0.25, rz + 120], [130, 0.5, 190], [0.42, 0.42, 0.44]);
  const hangar = (hx, hz, color) => {
    b.box([hx, height + 11, hz], [56, 22, 44], color);
    b.cone([hx, height + 22, hz], [hx, height + 34, hz], 34, [0.55, 0.30, 0.18], 4);
    b.box([hx - 28.4, height + 9, hz], [0.8, 18, 34], [0.12, 0.13, 0.16]);
  };
  hangar(rx + 105, rz + 60, [0.72, 0.62, 0.48]);
  hangar(rx + 105, rz + 185, [0.30, 0.52, 0.52]);
  b.box([rx + 78, height + 26, rz - 60], [16, 52, 16], [0.88, 0.84, 0.74]); // tower shaft
  b.box([rx + 78, height + 57, rz - 60], [24, 10, 24], [0.25, 0.45, 0.58]); // cab glass
  b.box([rx + 78, height + 64, rz - 60], [28, 3, 28], [0.98, 0.42, 0.10]); // tower roof
  for (let i = 0; i < 7; i++)
    b.cylinder([rx + 52 + (i % 3) * 7, height + 0.5, rz + 150 + Math.floor(i / 3) * 8],
      [rx + 52 + (i % 3) * 7, height + 7, rz + 150 + Math.floor(i / 3) * 8], 2.6,
      i % 2 ? [0.85, 0.45, 0.12] : [0.20, 0.45, 0.48], 9);
  b.cylinder([rx - 52, height, rz - 150], [rx - 52, height + 26, rz - 150], 0.5, [0.9, 0.9, 0.9], 6);
  b.cone([rx - 52, height + 25, rz - 150], [rx - 38, height + 23.4, rz - 150], 2.6, [0.98, 0.5, 0.1], 8);
  // Lighthouse on Pellu Ridge point, antenna masts on two summits.
  const lh = { x: -1850, z: 1150 };
  const lhY = Math.max(terrainHeight(lh.x, lh.z), 4);
  for (let i = 0; i < 5; i++)
    b.cylinder([lh.x, lhY + i * 13, lh.z], [lh.x, lhY + (i + 1) * 13, lh.z], 7 - i * 0.7,
      i % 2 ? [0.92, 0.90, 0.85] : [0.85, 0.30, 0.16], 12, 6.3 - i * 0.7);
  b.sphere([lh.x, lhY + 70, lh.z], 5.5, [1.8, 1.4, 0.6], 1, 10, 7);
  b.cone([lh.x, lhY + 74, lh.z], [lh.x, lhY + 86, lh.z], 8, [0.16, 0.17, 0.2], 10);
  for (const [mx, mz] of [[-1150, -1900], [1800, -1050]]) {
    const my = terrainHeight(mx + 260, mz + 180);
    b.cylinder([mx + 260, my, mz + 180], [mx + 260, my + 90, mz + 180], 1.6, [0.3, 0.3, 0.34], 6);
    b.sphere([mx + 260, my + 92, mz + 180], 3.2, [1.8, 0.2, 0.2], 1, 8, 6);
  }
  // Scrub pines on the green slopes and basalt boulders near shores.
  let placed = 0;
  for (let i = 0; i < 2600 && placed < 520; i++) {
    const x = (hash2(i, 7) - 0.5) * 12000, z = (hash2(i, 13) - 0.5) * 12000;
    const h = terrainHeight(x, z);
    if (h < 6 || h > 150) continue;
    if (Math.abs(x - rx) < 190 && Math.abs(z - rz) < 560) continue;
    const s = 0.8 + hash2(i, 29) * 0.9;
    b.cylinder([x, h - 1, z], [x, h + 7 * s, z], 0.9 * s, [0.32, 0.22, 0.14], 5);
    b.cone([x, h + 5 * s, z], [x, h + 24 * s, z], 6.5 * s,
      [0.10 + hash2(i, 31) * 0.1, 0.34, 0.22], 7);
    placed++;
  }
  for (let i = 0; i < 130; i++) {
    const x = (hash2(i, 41) - 0.5) * 11000, z = (hash2(i, 43) - 0.5) * 11000;
    const h = terrainHeight(x, z);
    if (h < -4 || h > 70) continue;
    const s = 3 + hash2(i, 47) * 9;
    b.cone([x, h - 2, z], [x + s * 0.3, h + s, z], s, [0.30, 0.28, 0.30], 6);
  }
  // Fishing boats riding the swell between the islands.
  const boat = (bx, bz, heading, hull) => {
    const fwd = [Math.sin(heading), 0, -Math.cos(heading)];
    const right = [Math.cos(heading), 0, Math.sin(heading)];
    const pt = (r, y, f) => v3.add([bx, y, bz], v3.add(v3.scale(right, r), v3.scale(fwd, f)));
    b.quad(pt(-7, 1, -16), pt(7, 1, -16), pt(5, 5, 12), pt(-5, 5, 12), hull);
    b.tri(pt(-5, 5, 12), pt(5, 5, 12), pt(0, 4, 22), hull);
    b.cylinder(pt(0, 4, 2), pt(0, 34, 2), 0.7, [0.4, 0.3, 0.2], 6);
    b.tri(pt(0, 33, 2), pt(0, 7, 2), pt(0, 7, -13), [0.96, 0.93, 0.85], false);
    b.tri(pt(0, 30, 2), pt(0, 7, 14), pt(0, 7, 2), [0.98, 0.55, 0.2], false);
  };
  boat(-600, 900, 0.7, [0.75, 0.25, 0.16]);
  boat(950, -350, -0.5, [0.15, 0.45, 0.5]);
  boat(1500, 2450, 2.4, [0.9, 0.7, 0.25]);
  boat(-1700, -500, 1.9, [0.3, 0.35, 0.6]);
  return b.build();
}
