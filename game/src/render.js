// WebGL renderer: one shader, five modes (lit vertex colour, animated
// sea, emissive pulse, sunset sky, soft billboards). Fog is the peach
// ash haze that ties the whole archipelago together at last light.
import { v3, clamp, hash2 } from './math3d.js';
import { SUN_DIR, FOG_COLOR, ISLANDS, craterFloor } from './world.js';
import { buildTerrain, buildSea, buildLavaLakes, buildProps, buildAircraft, buildPropeller, buildPropDisc, buildRing } from './mesh.js';

const VERT = `
attribute vec3 aPos;
attribute vec3 aCol;
attribute vec2 aUv;
uniform mat4 uMvp;
varying vec3 vCol;
varying vec3 vWorld;
varying vec2 vUv;
void main() {
  vCol = aCol;
  vWorld = aPos;
  vUv = aUv;
  gl_Position = uMvp * vec4(aPos, 1.0);
}`;

const FRAG = `
precision mediump float;
uniform int uMode;
uniform float uTime;
uniform vec3 uTint;
uniform float uAlpha;
uniform vec3 uCamPos;
uniform vec3 uFog;
uniform vec2 uSunScreen;
uniform float uAspect;
uniform sampler2D uTex;
varying vec3 vCol;
varying vec3 vWorld;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  vec3 col;
  float alpha = uAlpha;
  if (uMode == 3) {
    // Sunset sky: indigo zenith, ember band, peach horizon, sun + glow.
    vec2 p = vUv * 2.0 - 1.0;
    float h = clamp(p.y * 0.5 + 0.5, 0.0, 1.0);
    col = mix(vec3(0.99, 0.62, 0.38), vec3(0.55, 0.34, 0.52), smoothstep(0.42, 0.72, h));
    col = mix(col, vec3(0.13, 0.17, 0.38), smoothstep(0.68, 1.0, h));
    col = mix(vec3(0.96, 0.55, 0.36), col, smoothstep(0.30, 0.46, h));
    vec2 d = (p - uSunScreen) * vec2(uAspect, 1.0);
    float dist = length(d);
    col += vec3(1.0, 0.55, 0.22) * 0.55 * exp(-dist * 3.2);
    col += vec3(1.0, 0.78, 0.45) * 0.9 * exp(-dist * 14.0);
    col += vec3(1.0, 0.72, 0.42) * smoothstep(0.042, 0.028, dist);
    // Early stars and drifting ash in the upper sky.
    vec2 cell = floor(vUv * vec2(220.0, 130.0));
    float star = step(0.997, hash(cell)) * smoothstep(0.62, 0.95, h);
    col += vec3(star * 0.8);
    // Stratus bands catching the light.
    float bands = sin(vUv.y * 90.0 + sin(vUv.x * 9.0) * 2.2) * 0.5 + 0.5;
    col += vec3(0.30, 0.12, 0.10) * bands * smoothstep(0.75, 0.45, h) * smoothstep(0.34, 0.5, h);
    gl_FragColor = vec4(col, 1.0);
    return;
  }
  float dist = length(vWorld - uCamPos);
  float fog = 1.0 - exp(-dist * 0.000115);
  if (uMode == 1) {
    // Sea: deep teal swell, foam flecks, and a glitter path to the sun.
    vec2 p = vWorld.xz;
    float wave = sin(p.x * 0.055 + uTime * 1.4) * sin(p.y * 0.047 - uTime * 1.1);
    float wave2 = sin((p.x + p.y) * 0.013 + uTime * 0.5);
    col = mix(vec3(0.03, 0.24, 0.34), vec3(0.07, 0.42, 0.48), wave * 0.5 + 0.5);
    col = mix(col, vec3(0.35, 0.30, 0.48), clamp(wave2 * 0.5 + 0.28, 0.0, 1.0) * 0.35);
    float sparkle = pow(max(0.0, sin(p.x * 0.34 + uTime * 2.2) * sin(p.y * 0.31 - uTime * 1.8)), 8.0);
    col += vec3(1.0, 0.55, 0.25) * sparkle * 0.5 * exp(-dist * 0.0011);
    float foam = smoothstep(0.965, 1.0, sin(p.x * 0.021 + p.y * 0.017 + uTime * 0.7));
    col += vec3(0.5, 0.45, 0.4) * foam * 0.35;
  } else if (uMode == 2) {
    col = vCol * uTint * (0.88 + 0.28 * sin(uTime * 3.4));
  } else if (uMode == 4) {
    vec4 tex = texture2D(uTex, vUv);
    col = uTint;
    alpha *= tex.a;
    fog *= 0.55;
  } else {
    col = vCol * uTint;
  }
  col = mix(col, uFog, clamp(fog, 0.0, 0.94));
  gl_FragColor = vec4(col, alpha);
}`;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true });
    if (!gl) throw new Error('WebGL is not available in this browser.');
    this.gl = gl;
    this.program = this.#program(VERT, FRAG);
    gl.useProgram(this.program);
    this.loc = {};
    for (const name of ['aPos', 'aCol', 'aUv'])
      this.loc[name] = gl.getAttribLocation(this.program, name);
    for (const name of ['uMvp', 'uMode', 'uTime', 'uTint', 'uAlpha', 'uCamPos', 'uFog', 'uSunScreen', 'uAspect', 'uTex'])
      this.loc[name] = gl.getUniformLocation(this.program, name);
    this.softTexture = this.#softTexture();
    this.buffers = new Map();
    this.dynamic = {
      pos: gl.createBuffer(), col: gl.createBuffer(), uv: gl.createBuffer(),
    };
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  #shader(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  #program(vert, frag) {
    const gl = this.gl;
    const program = gl.createProgram();
    gl.attachShader(program, this.#shader(gl.VERTEX_SHADER, vert));
    gl.attachShader(program, this.#shader(gl.FRAGMENT_SHADER, frag));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program));
    return program;
  }
  #softTexture() {
    // Radial falloff sprite for clouds, smoke and embers, painted once.
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  upload(name, mesh) {
    const gl = this.gl;
    const make = (data) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return buf;
    };
    const uvs = new Float32Array(mesh.count * 2);
    this.buffers.set(name, {
      pos: make(mesh.positions), col: make(mesh.colors), uv: make(uvs), count: mesh.count,
    });
  }

  buildWorld(rings) {
    this.upload('terrain', buildTerrain());
    this.upload('sea', buildSea());
    this.upload('lava', buildLavaLakes());
    this.upload('props', buildProps());
    this.upload('aircraft', buildAircraft());
    this.upload('prop', buildPropeller());
    this.upload('propDisc', buildPropDisc());
    rings.forEach((ring, i) => this.upload(`ring${i}`, buildRing(ring.pos, ring.normal)));
    // Static cloud deck: billboards re-aimed at the camera each frame.
    this.clouds = [];
    for (let i = 0; i < 110; i++) {
      const a = hash2(i, 3) * Math.PI * 2;
      const r = 900 + hash2(i, 5) * 6500;
      this.clouds.push({
        pos: [Math.cos(a) * r, 780 + hash2(i, 7) * 620, Math.sin(a) * r],
        size: 340 + hash2(i, 11) * 620,
        warm: hash2(i, 13),
      });
    }
  }

  #bind(buffer, loc, size) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  }

  draw(name, mvp, { mode = 0, tint = [1, 1, 1], alpha = 1 } = {}) {
    const gl = this.gl;
    const buf = this.buffers.get(name);
    if (!buf) return;
    this.#bind(buf.pos, this.loc.aPos, 3);
    this.#bind(buf.col, this.loc.aCol, 3);
    this.#bind(buf.uv, this.loc.aUv, 2);
    gl.uniformMatrix4fv(this.loc.uMvp, false, mvp);
    gl.uniform1i(this.loc.uMode, mode);
    gl.uniform3fv(this.loc.uTint, tint);
    gl.uniform1f(this.loc.uAlpha, alpha);
    if (alpha < 1) gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, buf.count);
    if (alpha < 1) gl.depthMask(true);
  }

  // Camera-facing soft quads: clouds, crater smoke, embers, ash motes.
  drawBillboards(items, viewProj, camRight, camUp) {
    if (!items.length) return;
    const gl = this.gl;
    const pos = new Float32Array(items.length * 18);
    const col = new Float32Array(items.length * 18);
    const uv = new Float32Array(items.length * 12);
    items.forEach((item, i) => {
      const r = v3.scale(camRight, item.size), u = v3.scale(camUp, item.size * (item.squash ?? 0.62));
      const corners = [
        v3.sub(v3.sub(item.pos, r), u), v3.sub(v3.add(item.pos, r), u),
        v3.add(v3.add(item.pos, r), u), v3.add(v3.sub(item.pos, r), u),
      ];
      const order = [0, 1, 2, 0, 2, 3];
      const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
      order.forEach((ci, k) => {
        pos.set(corners[ci], (i * 6 + k) * 3);
        col.set(item.color, (i * 6 + k) * 3);
        uv.set(uvs[ci], (i * 6 + k) * 2);
      });
    });
    const fill = (buffer, data) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    };
    fill(this.dynamic.pos, pos); fill(this.dynamic.col, col); fill(this.dynamic.uv, uv);
    this.#bind(this.dynamic.pos, this.loc.aPos, 3);
    this.#bind(this.dynamic.col, this.loc.aCol, 3);
    this.#bind(this.dynamic.uv, this.loc.aUv, 2);
    gl.uniformMatrix4fv(this.loc.uMvp, false, viewProj);
    gl.uniform1i(this.loc.uMode, 4);
    gl.depthMask(false);
    // One draw per item so each keeps its own tint and alpha.
    items.forEach((item, i) => {
      gl.uniform3fv(this.loc.uTint, item.color);
      gl.uniform1f(this.loc.uAlpha, item.alpha);
      gl.drawArrays(gl.TRIANGLES, i * 6, 6);
    });
    gl.depthMask(true);
  }

  drawSky(sunScreen, aspect) {
    const gl = this.gl;
    const pos = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
    const col = new Float32Array(9);
    const uv = new Float32Array([0, 0, 2, 0, 0, 2]);
    const fill = (buffer, data) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    };
    fill(this.dynamic.pos, pos); fill(this.dynamic.col, col); fill(this.dynamic.uv, uv);
    this.#bind(this.dynamic.pos, this.loc.aPos, 3);
    this.#bind(this.dynamic.col, this.loc.aCol, 3);
    this.#bind(this.dynamic.uv, this.loc.aUv, 2);
    gl.uniformMatrix4fv(this.loc.uMvp, false,
      [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    gl.uniform1i(this.loc.uMode, 3);
    gl.uniform2fv(this.loc.uSunScreen, sunScreen);
    gl.uniform1f(this.loc.uAspect, aspect);
    gl.disable(gl.DEPTH_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
  }

  beginFrame(width, height, time, camPos) {
    const gl = this.gl;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(FOG_COLOR[0], FOG_COLOR[1], FOG_COLOR[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(this.loc.uTime, time);
    gl.uniform3fv(this.loc.uCamPos, camPos);
    gl.uniform3fv(this.loc.uFog, FOG_COLOR);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.softTexture);
    gl.uniform1i(this.loc.uTex, 0);
  }
}

// Smoke columns, embers and drifting ash, generated from the clock so
// screenshot scenes and live play share one deterministic plume.
export function plumeBillboards(time, camPos) {
  const items = [];
  for (const isle of ISLANDS) {
    if (!isle.volcano) continue;
    const baseY = craterFloor(isle) + 30;
    for (let i = 0; i < 26; i++) {
      const life = ((time * 0.045 + i / 26 + hash2(i, isle.x) * 0.05) % 1);
      const drift = life * 520;
      items.push({
        pos: [
          isle.x + drift * 0.82 + Math.sin(life * 9 + i) * 26 * life,
          baseY + life * 640,
          isle.z + drift * 0.38 + Math.cos(life * 7 + i * 2) * 22 * life,
        ],
        size: 60 + life * 300,
        color: [0.42 + life * 0.25, 0.36 + life * 0.16, 0.42 + life * 0.14],
        alpha: 0.34 * (1 - life) * clamp(life * 6, 0, 1),
        squash: 0.8,
      });
    }
    for (let i = 0; i < 22; i++) {
      const life = ((time * 0.22 + i / 22) % 1);
      const a = hash2(i, isle.z) * Math.PI * 2;
      items.push({
        pos: [
          isle.x + Math.cos(a) * life * 130,
          baseY + life * 210 - life * life * 130,
          isle.z + Math.sin(a) * life * 130,
        ],
        size: 5 + hash2(i, 3) * 7,
        color: [1.6, 0.55, 0.12],
        alpha: 0.85 * (1 - life),
        squash: 1,
      });
    }
  }
  // Ash motes streaming past the aircraft sell the speed.
  for (let i = 0; i < 28; i++) {
    const span = 260;
    const x = camPos[0] + ((hash2(i, 17) * span + time * 14) % span) - span / 2;
    const y = camPos[1] + ((hash2(i, 19) * 130 + time * 3) % 130) - 65;
    const z = camPos[2] + ((hash2(i, 23) * span) % span) - span / 2;
    items.push({
      pos: [x, Math.max(y, 6), z], size: 0.9 + hash2(i, 29) * 1.4,
      color: [1, 0.9, 0.8], alpha: 0.22, squash: 1,
    });
  }
  return items;
}

export { SUN_DIR };
