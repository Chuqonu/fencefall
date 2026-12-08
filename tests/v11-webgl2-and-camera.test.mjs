import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DAMAGE_TYPES, RARITIES } from '../src/shared.js';
import { CAMERA_3D, BIOME_LIGHTING } from '../src/render/camera3d.js';
import { buildBattleCamera3D } from '../src/render/gl/math3d.js';
import {
  TONE_MAP_MODES,
  AGX_MIN_EV,
  AGX_MAX_EV,
  AGX_INSET_MAT3,
  AGX_OUTSET_MAT3,
  POSTPROCESS_SHADERS,
  agxDefaultContrastApprox,
  agxBastionLook,
  toneMapAgX,
  toneMapACES,
  createPostProcessor,
} from '../src/render/gl/postprocess.js';
import {
  MENU_CAMERA_MODES,
  MENU_CAMERA_PRESETS,
  isValidMenuCameraMode,
  computeDampedSpringMotionParams,
  stepDampedSpring,
  createSpringState,
  evalIdleBreathingParallax,
  createMenuCameraController,
  applyCameraRigToCamera3D,
} from '../src/render/gl/camera.js';
import {
  SURFACE_BACKGROUNDS,
  DEFAULT_ELEMENT_PALETTE,
  OKABE_ITO_ELEMENT_PALETTE,
  DEFAULT_RARITY_PALETTE,
  OKABE_ITO_RARITY_PALETTE,
  ELEMENT_MARKERS,
  RARITY_MARKERS,
  relativeLuminance,
  contrastRatio,
  wcagRating,
  setColorblindMode,
  isColorblindMode,
  onColorblindModeChange,
  getElementColor,
  getElementLinearRgb,
  getRarityColor,
  getActivePalette,
} from '../src/render/gl/palette-cvd.js';
import {
  BASTION_ATMOSPHERE_NORTH_STAR,
  computeWetAsphaltParams,
} from '../src/render/gl/world3d.js';
import { invalidateDefaultFramebuffer } from '../src/render/gl/context.js';
import * as glIndex from '../src/render/gl/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readRepo(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function mulMat3ColMajor(a, b) {
  const out = new Array(9).fill(0);
  for (let col = 0; col < 3; col += 1) {
    for (let row = 0; row < 3; row += 1) {
      out[col * 3 + row] = (
        a[0 * 3 + row] * b[col * 3 + 0]
        + a[1 * 3 + row] * b[col * 3 + 1]
        + a[2 * 3 + row] * b[col * 3 + 2]
      );
    }
  }
  return out;
}

function detMat3ColMajor(m) {
  const a00 = m[0], a10 = m[1], a20 = m[2];
  const a01 = m[3], a11 = m[4], a21 = m[5];
  const a02 = m[6], a12 = m[7], a22 = m[8];
  return (
    a00 * (a22 * a11 - a12 * a21)
    + a01 * (-a22 * a10 + a12 * a20)
    + a02 * (a21 * a10 - a11 * a20)
  );
}

function maxIdentityError(m) {
  let err = 0;
  for (let col = 0; col < 3; col += 1) {
    for (let row = 0; row < 3; row += 1) {
      const target = row === col ? 1.0 : 0.0;
      err = Math.max(err, Math.abs(m[col * 3 + row] - target));
    }
  }
  return err;
}

function rgbToHueDeg([r, g, b]) {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  if (d < 1e-9) return 0;
  let h;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

function maxHueDriftDeg(hues) {
  let maxD = 0;
  for (let i = 0; i < hues.length; i += 1) {
    for (let j = i + 1; j < hues.length; j += 1) {
      const diff = Math.abs(hues[i] - hues[j]);
      maxD = Math.max(maxD, Math.min(diff, 360 - diff));
    }
  }
  return maxD;
}

function stripGlslComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
}

function validateGlsl300(src, label) {
  const trimmed = src.trimStart();
  assert.ok(trimmed.startsWith('#version 300 es'), `${label}: must start with #version 300 es`);
  assert.match(trimmed, /precision\s+highp\s+float\s*;/, `${label}: must declare precision highp float`);

  const clean = stripGlslComments(trimmed);

  // Balanced {}, (), []
  const stack = [];
  const pairs = { '}': '{', ')': '(', ']': '[' };
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '{' || ch === '(' || ch === '[') {
      stack.push(ch);
    } else if (pairs[ch]) {
      assert.equal(stack.pop(), pairs[ch], `${label}: unbalanced delimiter '${ch}' at index ${i}`);
    }
  }
  assert.equal(stack.length, 0, `${label}: unclosed delimiters: ${stack.join('')}`);

  // No duplicate uniform symbols
  const uniforms = new Set();
  const uniRe = /^\s*uniform\s+[a-zA-Z0-9_]+\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s*\[[^\]]*\])?\s*;/gm;
  let m;
  while ((m = uniRe.exec(clean)) !== null) {
    const name = m[1];
    assert.ok(!uniforms.has(name), `${label}: duplicate uniform '${name}'`);
    uniforms.add(name);
  }

  // No duplicate top-level function definitions (brace depth 0)
  const fnNames = new Set();
  let depth = 0;
  const lines = clean.split('\n');
  for (const line of lines) {
    if (depth === 0) {
      const fnMatch = line.match(/^\s*(?:void|float|int|uint|bool|vec[234]|ivec[234]|mat[234])\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\([^;]*\)\s*\{/);
      if (fnMatch) {
        const fn = fnMatch[1];
        assert.ok(!fnNames.has(fn), `${label}: duplicate function '${fn}'`);
        fnNames.add(fn);
      }
    }
    for (const ch of line) {
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
    }
  }
  assert.ok(fnNames.has('main'), `${label}: missing void main()`);
  return { uniforms, fnNames, clean };
}

function makeMockWebGL2(opts = {}) {
  const supportInvalidate = opts.supportInvalidate !== false;
  const invalidated = [];
  const uniformInts = new Map();
  const uniformFloats = new Map();
  let nextId = 1;
  let boundFbo = null;
  let boundTex = null;
  let boundRb = null;

  const gl = {
    NO_ERROR: 0,
    FRAMEBUFFER: 0x8d40,
    FRAMEBUFFER_BINDING: 0x8ca6,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    RENDERBUFFER: 0x8d41,
    RENDERBUFFER_BINDING: 0x8ca7,
    TEXTURE_2D: 0x0de1,
    TEXTURE_BINDING_2D: 0x8069,
    TEXTURE0: 0x84c0,
    TEXTURE1: 0x84c1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    LINEAR: 0x2601,
    NEAREST: 0x2600,
    CLAMP_TO_EDGE: 0x812f,
    RGBA: 0x1908,
    RGB: 0x1907,
    RGBA8: 0x8058,
    RGBA16F: 0x881a,
    R11F_G11F_B10F: 0x8c3a,
    UNSIGNED_BYTE: 0x1401,
    UNSIGNED_INT: 0x1405,
    HALF_FLOAT: 0x140b,
    UNSIGNED_INT_10F_11F_11F_REV: 0x8c3b,
    DEPTH_COMPONENT: 0x1902,
    DEPTH_COMPONENT24: 0x81a6,
    DEPTH_COMPONENT16: 0x81a5,
    COLOR_ATTACHMENT0: 0x8ce0,
    DEPTH_ATTACHMENT: 0x8d00,
    DEPTH: 0x1801,
    STENCIL: 0x1802,
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    TRIANGLES: 0x0004,
    COLOR_BUFFER_BIT: 0x4000,
    DEPTH_BUFFER_BIT: 0x0100,
    DEPTH_TEST: 0x0b71,
    LEQUAL: 0x0203,
    BLEND: 0x0be2,
    CULL_FACE: 0x0b44,
    FUNC_ADD: 0x8006,
    ONE: 1,
    MAX_TEXTURE_SIZE: 0x0d33,
    MAX_RENDERBUFFER_SIZE: 0x84e8,
    MAX_VERTEX_UNIFORM_VECTORS: 0x8dfb,
    MAX_FRAGMENT_UNIFORM_VECTORS: 0x8dfd,
    MAX_COLOR_ATTACHMENTS: 0x8cdf,
    RENDERER: 0x1f01,
    VENDOR: 0x1f00,

    getError: () => 0,
    getExtension: (name) => (name === 'EXT_color_buffer_float' ? {} : null),
    getParameter: (p) => {
      if (p === 0x8ca6) return boundFbo;
      if (p === 0x8069) return boundTex;
      if (p === 0x8ca7) return boundRb;
      if (p === 0x0d33 || p === 0x84e8) return 4096;
      if (p === 0x1f01) return 'MockGPU';
      if (p === 0x1f00) return 'MockVendor';
      return 256;
    },
    createShader: () => ({ id: nextId++ }),
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    deleteShader: () => {},
    createProgram: () => ({ id: nextId++ }),
    attachShader: () => {},
    detachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    useProgram: () => {},
    deleteProgram: () => {},
    getUniformLocation: (_prog, name) => ({ name }),
    uniform1i: (loc, v) => { if (loc?.name) uniformInts.set(loc.name, v); },
    uniform1f: (loc, v) => { if (loc?.name) uniformFloats.set(loc.name, v); },
    uniform2f: () => {},
    uniform3f: () => {},
    createVertexArray: () => ({ id: nextId++ }),
    bindVertexArray: () => {},
    deleteVertexArray: () => {},
    createBuffer: () => ({ id: nextId++ }),
    bindBuffer: () => {},
    bufferData: () => {},
    deleteBuffer: () => {},
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    createFramebuffer: () => ({ id: nextId++, tag: 'fbo' }),
    bindFramebuffer: (_t, fbo) => { boundFbo = fbo ?? null; },
    deleteFramebuffer: () => {},
    framebufferTexture2D: () => {},
    framebufferRenderbuffer: () => {},
    checkFramebufferStatus: () => 0x8cd5,
    createRenderbuffer: () => ({ id: nextId++, tag: 'rb' }),
    bindRenderbuffer: (_t, rb) => { boundRb = rb ?? null; },
    renderbufferStorage: () => {},
    deleteRenderbuffer: () => {},
    createTexture: () => ({ id: nextId++, tag: 'tex' }),
    bindTexture: (_t, tex) => { boundTex = tex ?? null; },
    activeTexture: () => {},
    texParameteri: () => {},
    texImage2D: () => {},
    texStorage2D: () => {},
    deleteTexture: () => {},
    viewport: () => {},
    colorMask: () => {},
    depthMask: () => {},
    clearColor: () => {},
    clearDepth: () => {},
    clear: () => {},
    enable: () => {},
    disable: () => {},
    depthFunc: () => {},
    blendEquation: () => {},
    blendFunc: () => {},
    drawArrays: () => {},
  };

  if (supportInvalidate) {
    gl.invalidateFramebuffer = (_target, attachments) => {
      invalidated.push({ fbo: boundFbo, attachments: [...attachments] });
    };
  }

  return { gl, invalidated, uniformInts, uniformFloats, getBoundFbo: () => boundFbo };
}

// =========================================================================
// 1. AGX TONE MAPPING NUMERICAL & HUE STABILITY TESTS
// =========================================================================

test('AgX inset*outset matrix invertibility error is strictly < 1e-6 (f64, f32 & GLSL literals)', () => {
  const det = detMat3ColMajor(AGX_INSET_MAT3);
  assert.ok(Number.isFinite(det) && det > 0.5 && det < 0.8, `unexpected det(inset)=${det}`);

  const errIO64 = maxIdentityError(mulMat3ColMajor(AGX_INSET_MAT3, AGX_OUTSET_MAT3));
  const errOI64 = maxIdentityError(mulMat3ColMajor(AGX_OUTSET_MAT3, AGX_INSET_MAT3));
  assert.ok(errIO64 < 1e-12, `f64 INSET*OUTSET identity error too large: ${errIO64}`);
  assert.ok(errOI64 < 1e-12, `f64 OUTSET*INSET identity error too large: ${errOI64}`);

  // Float32 precision simulating GLSL ES 3.00 highp float
  const in32 = AGX_INSET_MAT3.map(Math.fround);
  const out32 = AGX_OUTSET_MAT3.map(Math.fround);
  const errIO32 = maxIdentityError(mulMat3ColMajor(in32, out32));
  assert.ok(errIO32 < 1e-6, `f32 INSET*OUTSET identity error must be < 1e-6, got ${errIO32}`);

  // Parse literal mat3 coefficients directly from COMPOSITE_FS GLSL source
  const parseGlslMat3 = (name) => {
    const re = new RegExp(`const\\s+mat3\\s+${name}\\s*=\\s*mat3\\(([^)]+)\\)`);
    const match = POSTPROCESS_SHADERS.COMPOSITE_FS.match(re);
    assert.ok(match, `missing ${name} in COMPOSITE_FS`);
    const nums = match[1].split(',').map((s) => Number(s.trim()));
    assert.equal(nums.length, 9, `${name} must have 9 floats`);
    return nums;
  };
  const glslInset = parseGlslMat3('AGX_INSET_MAT');
  const glslOutset = parseGlslMat3('AGX_OUTSET_MAT');
  for (let i = 0; i < 9; i += 1) {
    assert.ok(Math.abs(glslInset[i] - AGX_INSET_MAT3[i]) < 1e-12, `inset[${i}] GLSL mismatch`);
    assert.ok(Math.abs(glslOutset[i] - AGX_OUTSET_MAT3[i]) < 1e-12, `outset[${i}] GLSL mismatch`);
  }
  const errGlsl = maxIdentityError(mulMat3ColMajor(glslInset, glslOutset));
  assert.ok(errGlsl < 1e-6, `GLSL INSET*OUTSET identity error must be < 1e-6, got ${errGlsl}`);

  // Verify Log2 EV bounds
  assert.equal(AGX_MIN_EV, -12.47393);
  assert.equal(AGX_MAX_EV, 4.026069);
  assert.match(POSTPROCESS_SHADERS.COMPOSITE_FS, /AGX_MIN_EV\s*=\s*-12\.47393/);
  assert.match(POSTPROCESS_SHADERS.COMPOSITE_FS, /AGX_MAX_EV\s*=\s*4\.026069/);
});

test('AgX 6th-order sigmoid polynomial & full pipeline are strictly highlight-monotonic', () => {
  // Polynomial strictly increasing across [0, 1]
  let prevP = agxDefaultContrastApprox(0);
  for (let i = 1; i <= 2000; i += 1) {
    const x = i / 2000;
    const y = agxDefaultContrastApprox(x);
    assert.ok(y > prevP, `agxDefaultContrastApprox not strictly increasing at x=${x}`);
    prevP = y;
  }

  // Exact black floor
  const blk = toneMapAgX([0, 0, 0], { punch: 1.0 });
  assert.deepEqual(blk, [0, 0, 0], 'black must remain exact [0, 0, 0]');

  // Monotonic luma across 19+ stops [0, 512] for neutral, sodium-amber (#f5a60a), cyan & primaries
  const lumaOf = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const swatches = [
    ['neutral', [1, 1, 1]],
    ['sodiumAmber', [0.92, 0.39, 0.004]],
    ['stormSlate', [0.08, 0.14, 0.22]],
    ['neonBlue', [0.02, 0.12, 1.0]],
    ['neonRed', [1.0, 0.04, 0.02]],
    ['pureCyan', [0.0, 1.0, 1.0]],
  ];
  for (const [label, base] of swatches) {
    let prevL = -1;
    for (let i = 0; i <= 300; i += 1) {
      const k = i === 0 ? 0 : Math.pow(2, -12 + (i / 300) * 21);
      const out = toneMapAgX(base.map((c) => c * k), { punch: 1.0 });
      for (const ch of out) {
        assert.ok(Number.isFinite(ch) && ch >= 0 && ch <= 1, `${label}@${k}: out of [0,1]`);
      }
      const L = lumaOf(out);
      // Strict monotonicity across full AgX encoding range [-12.47, +4.03] EV (k <= 16.29) & entire neutral axis [0, 512];
      // far past white clip (k > 100), canonical negative outset off-diagonals settle within <1e-4 (<< 1/255 LSB).
      const tol = (label === 'neutral' || k <= Math.pow(2, AGX_MAX_EV)) ? 1e-12 : 1e-4;
      assert.ok(L + tol >= prevL, `${label}: non-monotonic luma at k=${k} (${prevL} -> ${L})`);
      prevL = L;
    }
  }

  // Bastion punch=0 acts as clean identity clamp on [0,1]
  const id = agxBastionLook([0.2, 0.5, 0.8], 0);
  assert.deepEqual(id, [0.2, 0.5, 0.8]);
});

test('AgX preserves pure neon blue/red hue stability far better than ACES & desaturates pure primaries smoothly', () => {
  const exposures = [0.25, 1.0, 4.0, 16.0];
  const toSrgb = (v) => v.map((c) => Math.pow(Math.max(0, c), 1 / 2.2));

  // Neon blue: ACES skews heavily toward cyan (~39.6°), AgX cuts hue drift by >2x (~17.5°)
  const neonBlue = [0.02, 0.12, 1.0];
  const agxBlueDrift = maxHueDriftDeg(exposures.map((k) => rgbToHueDeg(toSrgb(toneMapAgX(neonBlue.map((c) => c * k))))));
  const acesBlueDrift = maxHueDriftDeg(exposures.map((k) => rgbToHueDeg(toSrgb(toneMapACES(neonBlue.map((c) => c * k))))));
  assert.ok(agxBlueDrift < acesBlueDrift * 0.55, `Expected AgX neon blue drift (${agxBlueDrift.toFixed(2)}°) < 0.55 * ACES (${acesBlueDrift.toFixed(2)}°)`);

  // Neon red: ACES burns orange-yellow (~26°), AgX holds red cleanly (~8.7°)
  const neonRed = [1.0, 0.04, 0.02];
  const agxRedDrift = maxHueDriftDeg(exposures.map((k) => rgbToHueDeg(toSrgb(toneMapAgX(neonRed.map((c) => c * k))))));
  const acesRedDrift = maxHueDriftDeg(exposures.map((k) => rgbToHueDeg(toSrgb(toneMapACES(neonRed.map((c) => c * k))))));
  assert.ok(agxRedDrift < acesRedDrift * 0.45, `Expected AgX neon red drift (${agxRedDrift.toFixed(2)}°) < 0.45 * ACES (${acesRedDrift.toFixed(2)}°)`);

  // Pure primary high-exposure highlight attenuation (AgX attenuates gracefully toward white instead of hard clipping!)
  const pureBlueAgX = toSrgb(toneMapAgX([0, 0, 16]));
  const pureBlueACES = toSrgb(toneMapACES([0, 0, 16]));
  assert.ok(pureBlueAgX[0] > 0.5 && pureBlueAgX[1] > 0.5, `AgX pure blue 16x should roll off toward white: ${pureBlueAgX}`);
  assert.equal(pureBlueACES[0], 0, 'ACES Narkowicz leaves pure blue zero-desaturated');
  const pureBlueHueDrift = maxHueDriftDeg(exposures.map((k) => rgbToHueDeg(toSrgb(toneMapAgX([0, 0, k])))));
  assert.ok(pureBlueHueDrift < 0.25, `Pure blue hue drift too high: ${pureBlueHueDrift}°`);

  const pureRedAgX = toSrgb(toneMapAgX([16, 0, 0]));
  assert.ok(pureRedAgX[1] > 0.45 && pureRedAgX[2] > 0.45, `AgX pure red 16x should roll off toward white: ${pureRedAgX}`);
  const pureRedHueDrift = maxHueDriftDeg(exposures.map((k) => rgbToHueDeg(toSrgb(toneMapAgX([k, 0, 0])))));
  assert.ok(pureRedHueDrift < 0.25, `Pure red hue drift too high: ${pureRedHueDrift}°`);
});

// =========================================================================
// 2. RYAN JUCKETT ANALYTICAL DAMPED SPRING & LIVE 3D BASTION CAMERA TESTS
// =========================================================================

test('Ryan Juckett damped spring is analytically dt-invariant across 60Hz, 120Hz & variable steps in all 3 regimes', () => {
  const totalTime = 1.0;
  const regimes = [
    ['under-damped', 6.5, 0.45],
    ['critically-damped', 5.8, 1.0],
    ['over-damped', 7.2, 1.65],
  ];

  // Irregular variable frame-time sequence summing cleanly to 1.0s
  const varSteps = [
    1 / 30, 1 / 144, 1 / 24, 1 / 60, 1 / 120, 0.045, 0.003, 1 / 48, 0.072, 1 / 90,
    1 / 15, 0.011, 0.019, 1 / 240, 0.088, 0.025, 1 / 50, 0.064, 0.017,
  ];
  const varSum = varSteps.reduce((a, b) => a + b, 0);
  varSteps.push(totalTime - varSum);

  for (const [name, omega, zeta] of regimes) {
    // 1 single exact analytical step of 1.0s
    const exact = createSpringState(-120, 42);
    stepDampedSpring(exact, 85, computeDampedSpringMotionParams(totalTime, omega, zeta));

    // 60Hz (60 steps of 1/60s)
    const s60 = createSpringState(-120, 42);
    const p60 = computeDampedSpringMotionParams(1 / 60, omega, zeta);
    for (let i = 0; i < 60; i += 1) stepDampedSpring(s60, 85, p60);

    // 120Hz (120 steps of 1/120s)
    const s120 = createSpringState(-120, 42);
    const p120 = computeDampedSpringMotionParams(1 / 120, omega, zeta);
    for (let i = 0; i < 120; i += 1) stepDampedSpring(s120, 85, p120);

    // Variable uneven steps
    const sVar = createSpringState(-120, 42);
    const pScratch = { posPos: 1, posVel: 0, velPos: 0, velVel: 1 };
    for (const dt of varSteps) {
      stepDampedSpring(sVar, 85, computeDampedSpringMotionParams(dt, omega, zeta, pScratch));
    }

    assert.ok(Math.abs(s60.pos - exact.pos) < 1e-10, `${name} 60Hz pos drift: ${Math.abs(s60.pos - exact.pos)}`);
    assert.ok(Math.abs(s60.vel - exact.vel) < 1e-10, `${name} 60Hz vel drift: ${Math.abs(s60.vel - exact.vel)}`);
    assert.ok(Math.abs(s120.pos - exact.pos) < 1e-10, `${name} 120Hz pos drift: ${Math.abs(s120.pos - exact.pos)}`);
    assert.ok(Math.abs(s120.vel - exact.vel) < 1e-10, `${name} 120Hz vel drift: ${Math.abs(s120.vel - exact.vel)}`);
    assert.ok(Math.abs(sVar.pos - exact.pos) < 1e-10, `${name} var-dt pos drift: ${Math.abs(sVar.pos - exact.pos)}`);
    assert.ok(Math.abs(sVar.vel - exact.vel) < 1e-10, `${name} var-dt vel drift: ${Math.abs(sVar.vel - exact.vel)}`);
  }

  // Zero overshoot for critically damped step from rest (0 -> 100)
  const crit = createSpringState(0, 0);
  const pc = computeDampedSpringMotionParams(1 / 120, 6.0, 1.0);
  for (let i = 0; i < 400; i += 1) {
    stepDampedSpring(crit, 100, pc);
    assert.ok(crit.pos <= 100 + 1e-12 && crit.pos >= 0, `critical spring overshot: ${crit.pos}`);
  }
});

test('Live 3D Bastion Camera Staging supports exact 9 presets, rejects masteries, converges & satisfies North Star framing', () => {
  const expectedModes = ['battle', 'lobby', 'gear', 'runes', 'skills', 'bastion', 'supply', 'codex', 'results'];
  assert.deepEqual([...MENU_CAMERA_MODES], expectedModes);
  assert.equal(MENU_CAMERA_MODES.includes('masteries'), false, 'NO masteries mode allowed');
  assert.equal(isValidMenuCameraMode('masteries'), false);
  assert.equal(isValidMenuCameraMode('unknown_tab'), false);

  const modeEvents = [];
  const rig = createMenuCameraController('battle', {
    onModeChange: (next, prev) => modeEvents.push([prev, next]),
  });

  // Invalid mode rejected without mutating state or firing callback
  assert.equal(rig.setMenuCameraMode('masteries'), false);
  assert.equal(rig.getMenuCameraMode(), 'battle');
  assert.equal(modeEvents.length, 0);

  // Settled battle camera leaves buildBattleCamera3D bit-for-bit identical
  const baseCam = buildBattleCamera3D(CAMERA_3D, 360 / 640);
  const testCam = buildBattleCamera3D(CAMERA_3D, 360 / 640);
  const battlePose = rig.update(1 / 60);
  assert.equal(battlePose.battleLocked, true);
  applyCameraRigToCamera3D(testCam, battlePose);
  for (let i = 0; i < 16; i += 1) {
    assert.equal(testCam.viewProj[i], baseCam.viewProj[i], `battle viewProj[${i}] drifted`);
  }

  // Convergence & 3D validity for EVERY preset
  for (const mode of expectedModes) {
    rig.reset('battle');
    assert.equal(rig.setMenuCameraMode(mode), true);
    const preset = MENU_CAMERA_PRESETS[mode];

    // Simulate 4.5 seconds at 60Hz (sufficient for even slowest omega=4.4 to settle < 1e-4)
    for (let f = 0; f < 270; f += 1) {
      rig.update(1 / 60);
    }
    const poseNoBreath = rig.getPose({ breathing: false });
    assert.equal(poseNoBreath.settled, true, `preset '${mode}' failed to settle within 4.5s`);
    assert.ok(Math.abs(poseNoBreath.offsetX - preset.offsetX) < 1e-4, `${mode} offsetX`);
    assert.ok(Math.abs(poseNoBreath.offsetY - preset.offsetY) < 1e-4, `${mode} offsetY`);
    assert.ok(Math.abs(poseNoBreath.offsetZ - preset.offsetZ) < 1e-4, `${mode} offsetZ`);
    assert.ok(Math.abs(poseNoBreath.yaw - preset.yaw) < 1e-4, `${mode} yaw`);
    assert.ok(Math.abs(poseNoBreath.pitch - preset.pitch) < 1e-4, `${mode} pitch`);
    assert.ok(Math.abs(poseNoBreath.fovScale - preset.fovScale) < 1e-4, `${mode} fovScale`);

    // Apply pose to 3D camera & validate bounds + orthonormal basis + invertibility
    const cam = buildBattleCamera3D(CAMERA_3D, 360 / 640);
    applyCameraRigToCamera3D(cam, poseNoBreath);
    assert.ok(cam.eye[1] >= 200, `${mode}: eyeY=${cam.eye[1]} too low`);
    assert.ok(Math.abs(cam.eye[0]) < 160, `${mode}: eyeX=${cam.eye[0]} clips skyscraper canyon`);
    assert.ok(cam.eye[2] > 200, `${mode}: eyeZ=${cam.eye[2]} clips hero deck`);

    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    assert.ok(Math.abs(dot(cam.right, cam.forward)) < 1e-5, `${mode}: right not ortho to forward`);
    assert.ok(Math.abs(dot(cam.up, cam.forward)) < 1e-5, `${mode}: up not ortho to forward`);
    assert.ok(Math.abs(dot(cam.right, cam.up)) < 1e-5, `${mode}: right not ortho to up`);
    assert.ok(Math.abs(Math.hypot(...cam.forward) - 1) < 1e-5, `${mode}: forward not unit`);

    // Idle breathing check
    const b1 = rig.getPose({ time: 0.7 });
    const b2 = rig.getPose({ time: 3.1 });
    if (mode === 'battle') {
      assert.equal(b1.offsetX, 0);
      assert.equal(b2.offsetX, 0);
    } else {
      assert.notEqual(b1.offsetX, b2.offsetX, `${mode}: expected idle breathing motion`);
      const red = rig.getPose({ time: 3.1, reducedMotion: true });
      assert.equal(red.offsetX, red.spring.offsetX, `${mode}: reducedMotion disables breathing`);
    }
  }

  // Locked Visual North Star framing verification
  assert.equal(MENU_CAMERA_PRESETS.lobby.negativeSpace, 'upper-left');
  assert.ok(MENU_CAMERA_PRESETS.lobby.yaw > 0.1, 'lobby pans left so bastion wall looms on right');
  assert.ok(MENU_CAMERA_PRESETS.lobby.pitch < -0.3, 'lobby tilts upward for clean upper-left stormy sky');

  // Verify upper-left title anchor (ndcX=-0.5, ndcY=+0.55) points cleanly ABOVE horizon into stormy sky in 'lobby'
  const lobbyCam = buildBattleCamera3D(CAMERA_3D, 360 / 640);
  rig.reset('lobby');
  applyCameraRigToCamera3D(lobbyCam, rig.getPose({ breathing: false }));
  const tanHalfFov = Math.tan(lobbyCam.fovY * 0.5);
  const upperLeftDirY = lobbyCam.forward[1] + 0.55 * tanHalfFov * lobbyCam.up[1];
  assert.ok(upperLeftDirY > 0.05, `lobby upper-left title zone should aim above horizon (dirY=${upperLeftDirY.toFixed(3)})`);

  // Gear zooms close onto defender/turret parapet
  assert.ok(MENU_CAMERA_PRESETS.gear.fovScale < 0.85, 'gear uses tighter zoom FOV');
  assert.ok(MENU_CAMERA_PRESETS.gear.offsetZ < -150, 'gear pushes close onto parapet');
  // Runes frames bastion gate + sodium floodlights with left breathing room
  assert.equal(MENU_CAMERA_PRESETS.runes.negativeSpace, 'left');
  assert.ok(MENU_CAMERA_PRESETS.runes.yaw > 0.12, 'runes opens left breathing room');
  // Skills tilts sharply upward toward towering concrete gun battery buttresses
  assert.ok(MENU_CAMERA_PRESETS.skills.pitch <= -0.4, 'skills tilts upward toward gun battery buttresses');
  // Codex gives clean low-angle establishing shot
  assert.ok(MENU_CAMERA_PRESETS.codex.offsetY < -250 && MENU_CAMERA_PRESETS.codex.pitch < -0.3, 'codex is low-angle establishing shot');

  // Verify idle breathing parallax clamps extreme pointers safely
  const pOut = evalIdleBreathingParallax(0, 1.0, 999, -999);
  const pClamped = evalIdleBreathingParallax(0, 1.0, 1, -1);
  assert.deepEqual(pOut, pClamped);

  // Verify controller returns cleanly to 'battle' from 'lobby'
  rig.reset('lobby');
  rig.setMenuCameraMode('battle');
  for (let f = 0; f < 240; f += 1) rig.update(1 / 60);
  assert.equal(rig.isBattleLocked(), true);
});

// =========================================================================
// 3. GLSL ES 3.00 SHADER VALIDATION
// =========================================================================

test('All GLSL ES 3.00 shaders in postprocess.js and world3d.js have balanced braces, unique symbols & required uniforms/outputs', () => {
  // Postprocess shaders
  for (const [name, src] of Object.entries(POSTPROCESS_SHADERS)) {
    const info = validateGlsl300(src, `postprocess:${name}`);
    if (name.endsWith('_VS')) {
      assert.match(info.clean, /\bgl_Position\s*=/, `${name}: must assign gl_Position`);
    } else {
      assert.match(info.clean, /\bout\s+vec4\s+fragColor\s*;/, `${name}: must declare out vec4 fragColor`);
      assert.match(info.clean, /\bfragColor\s*=/, `${name}: must assign fragColor`);
    }
  }

  const comp = validateGlsl300(POSTPROCESS_SHADERS.COMPOSITE_FS, 'postprocess:COMPOSITE_FS');
  for (const req of [
    'uScene', 'uBloom', 'uSceneTexelSize', 'uSharpness', 'uBloomIntensity',
    'uBloomTint', 'uExposure', 'uChromaticAberration', 'uVignetteStrength',
    'uVignetteColor', 'uGradeTint', 'uDamageFlash', 'uGamma', 'uTime',
    'uToneMapMode', 'uAgxPunch',
  ]) {
    assert.ok(comp.uniforms.has(req), `COMPOSITE_FS missing required uniform ${req}`);
  }
  assert.ok(comp.fnNames.has('agxFilm'), 'COMPOSITE_FS missing agxFilm()');
  assert.ok(comp.fnNames.has('agxDefaultContrastApprox'), 'COMPOSITE_FS missing agxDefaultContrastApprox()');
  assert.ok(comp.fnNames.has('agxBastionLook'), 'COMPOSITE_FS missing agxBastionLook()');
  assert.ok(comp.fnNames.has('acesFilm'), 'COMPOSITE_FS missing ACES fallback acesFilm()');

  // Extract every template literal shader starting with #version 300 es in world3d.js
  const worldSrc = readRepo('src/render/gl/world3d.js');
  const shaderRe = /const\s+([A-Z0-9_]+)\s*=\s*`(#version 300 es[\s\S]*?)`;/g;
  const worldShaders = {};
  let sm;
  while ((sm = shaderRe.exec(worldSrc)) !== null) {
    const resolved = sm[2].replace(/\$\{MAX_DYNAMIC_LIGHTS\}/g, '48');
    worldShaders[sm[1]] = validateGlsl300(resolved, `world3d:${sm[1]}`);
  }
  assert.ok(Object.keys(worldShaders).length >= 6, `expected >= 6 shaders in world3d.js, found ${Object.keys(worldShaders).length}`);
  assert.ok(worldShaders.SKY_FS?.uniforms.has('uBastionAtmoMix'), 'SKY_FS missing uBastionAtmoMix');
  for (const req of [
    'uWeatherRain', 'uWetAsphaltRoughness', 'uWetAsphaltSheen',
    'uBastionAtmoMix', 'uSodiumAmber', 'uSodiumAmberDeep', 'uFogDensity',
  ]) {
    assert.ok(worldShaders.ROAD_FS?.uniforms.has(req), `ROAD_FS missing required uniform ${req}`);
  }
  assert.match(worldShaders.ROAD_FS.clean, /\bout\s+vec4\s+fragColor\s*;/);
});

// =========================================================================
// 4. MOBILE TBDR FRAMEBUFFER INVALIDATION & NORTH STAR WET-ASPHALT TESTS
// =========================================================================

test('Mobile TBDR invalidateFramebuffer fires on scene depth (bloom on & off), bloom mips, transient color & default FBO', () => {
  // With bloom enabled (3 passes)
  const mock = makeMockWebGL2({ supportInvalidate: true });
  const pp = createPostProcessor(mock.gl, 360, 640, true);
  assert.ok(pp, 'createPostProcessor should succeed on mock WebGL2');
  assert.equal(pp.getToneMapMode(), 'agx', 'default tone map mode is AgX');

  pp.beginScene();
  pp.endScene({ bloomPasses: 3, viewportWidth: 360, viewportHeight: 640 });
  assert.equal(mock.uniformInts.get('uToneMapMode'), TONE_MAP_MODES.agx);

  const depthInvalidations = mock.invalidated.filter(
    (x) => x.fbo === pp.sceneTarget.fbo && x.attachments.includes(mock.gl.DEPTH_ATTACHMENT)
  );
  const sceneColorInvalidations = mock.invalidated.filter(
    (x) => x.fbo === pp.sceneTarget.fbo && x.attachments.includes(mock.gl.COLOR_ATTACHMENT0)
  );
  const bloomColorInvalidations = mock.invalidated.filter(
    (x) => pp.bloomTargets.some((bt) => bt.fbo === x.fbo) && x.attachments.includes(mock.gl.COLOR_ATTACHMENT0)
  );
  const defaultFboInvalidations = mock.invalidated.filter(
    (x) => x.fbo === null && x.attachments.includes(mock.gl.DEPTH)
  );

  assert.equal(depthInvalidations.length, 1, 'scene depth invalidated exactly once');
  assert.equal(sceneColorInvalidations.length, 1, 'transient scene color invalidated after composite');
  assert.equal(bloomColorInvalidations.length, 3, 'all 3 bloom mip colors invalidated (2 upsample + bloom0 post-composite)');
  assert.equal(defaultFboInvalidations.length, 1, 'default FBO transient DEPTH invalidated');

  // With bloom disabled: scene depth MUST still be invalidated! Also verify ACES fallback toggle.
  mock.invalidated.length = 0;
  pp.setToneMapMode('aces');
  assert.equal(pp.getToneMapMode(), 'aces');
  pp.beginScene();
  pp.endScene({ bloom: false, viewportWidth: 360, viewportHeight: 640 });
  assert.equal(mock.uniformInts.get('uToneMapMode'), TONE_MAP_MODES.aces);
  assert.equal(
    mock.invalidated.filter((x) => x.fbo === pp.sceneTarget.fbo && x.attachments.includes(mock.gl.DEPTH_ATTACHMENT)).length,
    1,
    'scene depth must be invalidated even when bloom is disabled'
  );
  assert.equal(
    mock.invalidated.filter((x) => x.fbo === pp.sceneTarget.fbo && x.attachments.includes(mock.gl.COLOR_ATTACHMENT0)).length,
    1,
    'scene color invalidated after bloom-off composite'
  );
  pp.dispose();

  // Safe fallback when gl.invalidateFramebuffer is unavailable
  const legacy = makeMockWebGL2({ supportInvalidate: false });
  assert.equal(invalidateDefaultFramebuffer(legacy.gl), false);
  const ppLegacy = createPostProcessor(legacy.gl, 360, 640, false);
  assert.ok(ppLegacy);
  assert.doesNotThrow(() => {
    ppLegacy.beginScene();
    ppLegacy.endScene({ bloomPasses: 2 });
  });
  ppLegacy.dispose();
});

test('Locked brutalist rainy bastion North Star atmosphere & wet-asphalt params react across all weathers & modes', () => {
  assert.equal(BASTION_ATMOSPHERE_NORTH_STAR.fogColor.toLowerCase(), '#232f3a');
  assert.equal(BASTION_ATMOSPHERE_NORTH_STAR.sodiumPrimary.toLowerCase(), '#f5a60a');
  assert.equal(BASTION_ATMOSPHERE_NORTH_STAR.sodiumSecondary.toLowerCase(), '#d97706');

  const storm = computeWetAsphaltParams({ weather: 'storm', biome: 'storm_tower' }, { menuMode: 'battle' });
  const rain = computeWetAsphaltParams({ weather: 'rain', biome: 'wasteland' }, { menuMode: 'battle' });
  const embers = computeWetAsphaltParams({ weather: 'embers', biome: 'magma_abyss' }, { menuMode: 'battle' });
  const lobby = computeWetAsphaltParams({ weather: 'rain', biome: 'wasteland' }, { menuMode: 'lobby' });

  assert.ok(storm.roughnessScale < rain.roughnessScale, 'storm asphalt should be slicker than standard rain');
  assert.ok(rain.roughnessScale < embers.roughnessScale, 'rain asphalt should be slicker than dry embers');
  assert.ok(storm.sheen > rain.sheen && rain.sheen > embers.sheen, 'wet sheen scales storm > rain > embers');
  assert.ok(lobby.bastionAtmoMix >= 0.8, 'lobby boosts brutalist rainy bastion atmosphere contrast');
  assert.ok(lobby.sheen > rain.sheen, 'lobby enhances wet sodium puddle sheen');

  // Every registered biome lighting rig yields valid finite bounded params
  for (const [key, rig] of Object.entries(BIOME_LIGHTING)) {
    const p = computeWetAsphaltParams(rig, { menuMode: 'battle' });
    assert.ok(p.roughnessScale >= 0.35 && p.roughnessScale <= 1.35, `${key} roughnessScale out of bounds`);
    assert.ok(p.sheen >= 0 && p.sheen <= 1.25, `${key} sheen out of bounds`);
    assert.ok(p.bastionAtmoMix >= 0 && p.bastionAtmoMix <= 1, `${key} bastionAtmoMix out of bounds`);
  }
});

// =========================================================================
// 5. OKABE-ITO CVD-SAFE PALETTE & WCAG 2.2 AA/AAA CONTRAST TESTS
// =========================================================================

test('Okabe-Ito 6-element and 7-rarity palettes pass WCAG 2.2 AA/AAA contrast on #0d0f12 and #0b1426', () => {
  assert.equal(SURFACE_BACKGROUNDS.obsidian, '#0d0f12');
  assert.equal(SURFACE_BACKGROUNDS.bastion, '#0b1426');

  // Exact required 6-element Okabe-Ito hex codes
  assert.deepEqual(
    DAMAGE_TYPES.map((k) => OKABE_ITO_ELEMENT_PALETTE[k]),
    ['#E2E8F0', '#D95B00', '#66CCFF', '#F0E442', '#009E73', '#D474B4']
  );

  // Every element clears WCAG 2.2 AA (>= 4.5:1) on BOTH dark backgrounds
  const elemSymbols = new Set();
  for (const key of DAMAGE_TYPES) {
    const hex = OKABE_ITO_ELEMENT_PALETTE[key];
    const cObs = contrastRatio(hex, '#0d0f12');
    const cBas = contrastRatio(hex, '#0b1426');
    assert.ok(cObs >= 4.5, `element ${key} (${hex}) contrast on #0d0f12 = ${cObs.toFixed(2)}:1 < 4.5`);
    assert.ok(cBas >= 4.5, `element ${key} (${hex}) contrast on #0b1426 = ${cBas.toFixed(2)}:1 < 4.5`);
    assert.ok(['AA', 'AAA'].includes(wcagRating(Math.min(cObs, cBas))));
    assert.ok(ELEMENT_MARKERS[key]?.symbol, `missing shape marker for ${key}`);
    elemSymbols.add(ELEMENT_MARKERS[key].symbol);
  }
  assert.equal(elemSymbols.size, 6, 'all 6 elements have distinct geometric markers');

  // Every rarity (7 tiers) clears WCAG 2.2 AA (>= 4.5:1) on BOTH dark backgrounds
  const rarSymbols = new Set();
  assert.equal(RARITIES.length, 7);
  for (const r of RARITIES) {
    const hex = OKABE_ITO_RARITY_PALETTE[r];
    assert.ok(hex, `missing CVD rarity color for ${r}`);
    const cObs = contrastRatio(hex, '#0d0f12');
    const cBas = contrastRatio(hex, '#0b1426');
    assert.ok(cObs >= 4.5, `rarity ${r} (${hex}) contrast on #0d0f12 = ${cObs.toFixed(2)}:1 < 4.5`);
    assert.ok(cBas >= 4.5, `rarity ${r} (${hex}) contrast on #0b1426 = ${cBas.toFixed(2)}:1 < 4.5`);
    assert.ok(RARITY_MARKERS[r]?.symbol, `missing marker for rarity ${r}`);
    rarSymbols.add(RARITY_MARKERS[r].symbol);
  }
  assert.equal(rarSymbols.size, 7, 'all 7 rarities have distinct geometric markers');

  // Sanity check reference WCAG luminance values
  assert.equal(relativeLuminance('#000000'), 0);
  assert.ok(Math.abs(relativeLuminance('#ffffff') - 1) < 1e-12);
  assert.ok(Math.abs(contrastRatio('#ffffff', '#000000') - 21) < 1e-12);

  // Runtime toggle (non-breaking default false)
  setColorblindMode(false);
  try {
    assert.equal(isColorblindMode(), false);
    assert.equal(getElementColor('fire'), DEFAULT_ELEMENT_PALETTE.fire);
    assert.equal(getRarityColor('mythic'), DEFAULT_RARITY_PALETTE.mythic);

    const seen = [];
    const unsub = onColorblindModeChange((v) => seen.push(v));
    setColorblindMode(true);
    assert.equal(isColorblindMode(), true);
    assert.equal(getElementColor('fire'), '#D95B00');
    assert.equal(getElementColor('frost'), '#66CCFF'); // alias check
    assert.equal(getElementColor('lightning'), '#F0E442'); // alias check
    assert.equal(getRarityColor('mythic'), OKABE_ITO_RARITY_PALETTE.mythic);
    assert.equal(getActivePalette().colorblind, true);
    const linIce = getElementLinearRgb('ice');
    assert.ok(linIce[2] > linIce[1] && linIce[1] > linIce[0], 'linear ice RGB channel ordering');
    assert.deepEqual(seen, [true]);
    unsub();
  } finally {
    setColorblindMode(false);
  }
});

// =========================================================================
// 6. MODULE EXPORTS & ZERO TOP-LEVEL AWAIT / ZERO NPM DEPS GUARD
// =========================================================================

test('src/render/gl/ re-exports v11 APIs cleanly with zero top-level await and zero npm deps', () => {
  assert.equal(typeof glIndex.createMenuCameraController, 'function');
  assert.equal(typeof glIndex.setColorblindMode, 'function');
  assert.equal(typeof glIndex.isColorblindMode, 'function');
  assert.equal(typeof glIndex.computeWetAsphaltParams, 'function');
  assert.equal(typeof glIndex.isValidMenuCameraMode, 'function');
  assert.deepEqual([...glIndex.MENU_CAMERA_MODES], [...MENU_CAMERA_MODES]);
  assert.equal(glIndex.TONE_MAP_MODES.agx, 0);
  assert.equal(glIndex.TONE_MAP_MODES.aces, 1);

  const glDir = path.join(ROOT, 'src/render/gl');
  for (const file of fs.readdirSync(glDir).filter((f) => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(glDir, file), 'utf8');
    // No bare npm package imports (all imports must start with ./ or ../)
    const impRe = /^\s*import\s+[\s\S]*?from\s+['"]([^'"]+)['"]/gm;
    let im;
    while ((im = impRe.exec(src)) !== null) {
      assert.ok(im[1].startsWith('./') || im[1].startsWith('../'), `${file}: disallowed bare import '${im[1]}'`);
    }
    // No top-level await
    assert.doesNotMatch(src, /^await\s+/m, `${file}: top-level await is forbidden by scripts/build.mjs`);
  }
});
