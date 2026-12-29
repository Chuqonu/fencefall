/**
 * Fencefall v11 — Cinematic HDR Post-Processing Pipeline (WebGL 2 / GLSL 300 es).
 * Zero-dependency pure ESM.
 *
 * Pipeline Stages:
 *   1. Full-Res HDR Scene Render Target (`R11F_G11F_B10F` -> `RGBA16F` -> `RGBA8` fallback)
 *      with 24-bit hardware depth buffer (`DEPTH_COMPONENT24`).
 *   2. 4-Level Dual-Kawase Optical Bloom Pyramid (1/2 -> 1/4 -> 1/8 -> 1/16 -> 1/8 -> 1/4 -> 1/2):
 *      - Pass 0: Soft-knee bright-pass prefilter with Karis luma firefly suppression
 *      - Passes 1..3: 5-tap bilinear Dual-Kawase downsample chain
 *      - Passes 4..6: 8-tap additive Dual-Kawase tent upsample chain (<1ms GPU cost)
 *   3. Final Filmic Composite Pass:
 *      - Unshifted center CAS micro-contrast sharpening (BUG-12 fix)
 *      - Dynamic radial Chromatic Aberration (spikes on explosions / boss slams / hits)
 *      - Weighted multi-octave Kawase optical bloom fusion
 *      - Verified Troy Sobotka / Iolite Minimal AgX Tone Mapping (default) with
 *        Bastion punch look and selectable Narkowicz ACES fallback (`uToneMapMode`)
 *      - Wet-rain Cyberpunk/Vice-Noir atmospheric grading & radial vignette + hit threat pulse
 *      - Linear -> sRGB gamma encoding + Interleaved Gradient Noise anti-banding dither
 *   4. Mobile TBDR `gl.invalidateFramebuffer` cleanup on transient scene depth (even when
 *      bloom is disabled!), consumed bloom mip levels, transient scene/bloom0 color after
 *      composite, and default framebuffer depth/stencil.
 *
 * Color Space Contract:
 *   Scene passes render LINEAR HDR light values into `sceneTarget`. `postprocess.js`
 *   executes bloom in linear space, tone-maps via AgX (or ACES when selected), outputs
 *   linear `[0..1]` display light for grading/vignette, and encodes sRGB (`pow(c, 1/gamma)`).
 */

import { clamp } from '../../shared.js';
import {
  createShaderBatch,
  createFullscreenVao,
  createRenderTarget,
  invalidateDefaultFramebuffer,
  getGLCaps,
} from './context.js';

const BLOOM_LEVELS = 4;

// =========================================================================
// VERIFIED TROY SOBOTKA / IOLITE MINIMAL AGX CONSTANTS & JS REFERENCE
// =========================================================================

export const TONE_MAP_MODES = Object.freeze({
  agx: 0,
  aces: 1,
});

export const AGX_MIN_EV = -12.47393;
export const AGX_MAX_EV = 4.026069;

/**
 * Column-major AgX inset matrix (linear Rec.709/sRGB -> AgX log-shaper primaries).
 * Matches Troy Sobotka / Benjamin Wrensch (Iolite engine) `agx_minimal.glsl`.
 */
export const AGX_INSET_MAT3 = Object.freeze([
  0.842479062253094, 0.0423282422610123, 0.0423756549057051, // col 0
  0.0784335999999992, 0.878468636469772, 0.0784336, // col 1
  0.0792237451477643, 0.0791661274605434, 0.879142973793104, // col 2
]);

/**
 * Column-major exact inverse of `AGX_INSET_MAT3` (outset matrix).
 * Verified numerically: `max |INSET * OUTSET - I| = 4.44e-16` (f64), `4.88e-8` (f32).
 */
export const AGX_OUTSET_MAT3 = Object.freeze([
  1.196879005120174, -0.05289685175745618, -0.05297163551444381, // col 0
  -0.09802088114013681, 1.151903129904173, -0.09804345011712415, // col 1
  -0.0990297440797205, -0.09896117684484336, 1.1510736726411614, // col 2
]);

/**
 * 6th-order sigmoid polynomial fit to AgX default contrast curve (mean err^2: 3.67e-6).
 * Strictly monotonically increasing across `[0, 1]` (`min d/dx ≈ 0.1066`).
 */
export function agxDefaultContrastApprox(x) {
  const x2 = x * x;
  const x4 = x2 * x2;
  return (
    15.5 * x4 * x2
    - 40.14 * x4 * x
    + 31.96 * x4
    - 6.868 * x2 * x
    + 0.4298 * x2
    + 0.1191 * x
    - 0.00232
  );
}

function mulMat3ColMajorVec3(m, r, g, b) {
  return [
    m[0] * r + m[3] * g + m[6] * b,
    m[1] * r + m[4] * g + m[7] * b,
    m[2] * r + m[5] * g + m[8] * b,
  ];
}

/**
 * Bastion punch look applied in AgX display-encoded space after the outset matrix:
 * subtle power contrast (`1 + 0.22 * punch`) + Rec.709 luma-preserving saturation
 * (`1 + 0.26 * punch`) to preserve dark steel shadow weight and crisp tactical highlights.
 */
export function agxBastionLook(rgb, punch = 1.0) {
  const p = clamp(Number.isFinite(punch) ? punch : 1.0, 0.0, 1.5);
  let r = clamp(rgb[0], 0.0, 1.0);
  let g = clamp(rgb[1], 0.0, 1.0);
  let b = clamp(rgb[2], 0.0, 1.0);
  if (p <= 1e-6) return [r, g, b];

  const power = 1.0 + 0.22 * p;
  const sat = 1.0 + 0.26 * p;
  r = Math.pow(r, power);
  g = Math.pow(g, power);
  b = Math.pow(b, power);

  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [
    clamp(luma + sat * (r - luma), 0.0, 1.0),
    clamp(luma + sat * (g - luma), 0.0, 1.0),
    clamp(luma + sat * (b - luma), 0.0, 1.0),
  ];
}

/**
 * CPU reference implementation matching GLSL `agxFilm(vec3 val, float punch)` in `COMPOSITE_FS`:
 * inset matrix -> Log2 encoding [-12.47393, 4.026069] -> 6th-order sigmoid polynomial ->
 * outset matrix -> Bastion punch look -> linear EOTF (`pow(2.2)` unless `linearOut: false`).
 */
export function toneMapAgX(rgb, opts = {}) {
  const punch = opts.punch === undefined ? 1.0 : opts.punch;
  const linearOut = opts.linearOut !== false;
  const rIn = Math.max(0.0, Number(rgb?.[0]) || 0.0);
  const gIn = Math.max(0.0, Number(rgb?.[1]) || 0.0);
  const bIn = Math.max(0.0, Number(rgb?.[2]) || 0.0);

  // 1. Inset matrix
  const inset = mulMat3ColMajorVec3(AGX_INSET_MAT3, rIn, gIn, bIn);

  // 2. Log2 encoding normalized to [AGX_MIN_EV, AGX_MAX_EV] + 6th-order sigmoid polynomial
  const invSpan = 1.0 / (AGX_MAX_EV - AGX_MIN_EV);
  const s0 = agxDefaultContrastApprox(clamp((Math.log2(Math.max(inset[0], 1e-10)) - AGX_MIN_EV) * invSpan, 0.0, 1.0));
  const s1 = agxDefaultContrastApprox(clamp((Math.log2(Math.max(inset[1], 1e-10)) - AGX_MIN_EV) * invSpan, 0.0, 1.0));
  const s2 = agxDefaultContrastApprox(clamp((Math.log2(Math.max(inset[2], 1e-10)) - AGX_MIN_EV) * invSpan, 0.0, 1.0));

  // 3. Outset matrix back to Rec.709/sRGB display-encoded primaries
  const outset = mulMat3ColMajorVec3(AGX_OUTSET_MAT3, s0, s1, s2);

  // 4. Bastion punch look
  const graded = agxBastionLook(outset, punch);

  if (!linearOut) return graded;
  // 5. EOTF back to linear display light for downstream linear atmospheric grade & gamma pass
  return [
    Math.pow(graded[0], 2.2),
    Math.pow(graded[1], 2.2),
    Math.pow(graded[2], 2.2),
  ];
}

/**
 * CPU reference implementation matching GLSL `acesFilm(vec3 x)` (Narkowicz fit fallback).
 */
export function toneMapACES(rgb) {
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i += 1) {
    const x = Math.max(0.0, Number(rgb?.[i]) || 0.0);
    out[i] = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }
  return out;
}

function resolveToneMapMode(mode, fallback = TONE_MAP_MODES.agx) {
  if (mode === 1 || mode === 'aces' || mode === 'ACES') return TONE_MAP_MODES.aces;
  if (mode === 0 || mode === 'agx' || mode === 'AgX' || mode === 'AGX') return TONE_MAP_MODES.agx;
  return fallback;
}

// =========================================================================
// GLSL 300 ES POST-PROCESSING SHADERS
// =========================================================================

const FULLSCREEN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const BLOOM_PREFILTER_FS = `#version 300 es
precision highp float;

uniform sampler2D uSource;
uniform vec2 uTexelSize;
uniform float uThreshold;
uniform float uKnee;
uniform float uClampMax;

in vec2 vUv;
out vec4 fragColor;

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 safeSample(vec2 uv) {
  vec3 c = texture(uSource, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
  return min(max(c, vec3(0.0)), vec3(uClampMax));
}

void main() {
  vec2 o = uTexelSize;
  vec3 c0 = safeSample(vUv);
  vec3 c1 = safeSample(vUv + vec2(-o.x, -o.y));
  vec3 c2 = safeSample(vUv + vec2( o.x, -o.y));
  vec3 c3 = safeSample(vUv + vec2(-o.x,  o.y));
  vec3 c4 = safeSample(vUv + vec2( o.x,  o.y));

  // Karis luma weighting eliminates 1-pixel specular firefly flickering
  float w0 = 4.0 / (1.0 + luma(c0));
  float w1 = 1.0 / (1.0 + luma(c1));
  float w2 = 1.0 / (1.0 + luma(c2));
  float w3 = 1.0 / (1.0 + luma(c3));
  float w4 = 1.0 / (1.0 + luma(c4));
  vec3 color = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3 + c4 * w4) / max(w0 + w1 + w2 + w3 + w4, 0.0001);

  float br = max(color.r, max(color.g, color.b));
  float knee = max(uKnee, 0.0001);
  float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
  soft = (soft * soft) / (4.0 * knee);
  float contrib = max(soft, br - uThreshold) / max(br, 0.00001);
  fragColor = vec4(color * max(contrib, 0.0), 1.0);
}
`;

const BLOOM_DOWN_FS = `#version 300 es
precision highp float;

uniform sampler2D uSource;
uniform vec2 uTexelSize;

in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 o = uTexelSize;
  vec3 sum = texture(uSource, vUv).rgb * 4.0;
  sum += texture(uSource, vUv - o).rgb;
  sum += texture(uSource, vUv + o).rgb;
  sum += texture(uSource, vUv + vec2(o.x, -o.y)).rgb;
  sum += texture(uSource, vUv + vec2(-o.x, o.y)).rgb;
  fragColor = vec4(sum * 0.125, 1.0);
}
`;

const BLOOM_UP_FS = `#version 300 es
precision highp float;

uniform sampler2D uSource;
uniform vec2 uTexelSize;
uniform float uRadius;
uniform float uWeight;

in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 o = uTexelSize * uRadius;
  vec3 sum = vec3(0.0);
  sum += texture(uSource, vUv + vec2(-o.x * 2.0, 0.0)).rgb;
  sum += texture(uSource, vUv + vec2(-o.x,  o.y)).rgb * 2.0;
  sum += texture(uSource, vUv + vec2( 0.0,  o.y * 2.0)).rgb;
  sum += texture(uSource, vUv + vec2( o.x,  o.y)).rgb * 2.0;
  sum += texture(uSource, vUv + vec2( o.x * 2.0, 0.0)).rgb;
  sum += texture(uSource, vUv + vec2( o.x, -o.y)).rgb * 2.0;
  sum += texture(uSource, vUv + vec2( 0.0, -o.y * 2.0)).rgb;
  sum += texture(uSource, vUv + vec2(-o.x, -o.y)).rgb * 2.0;
  fragColor = vec4((sum / 12.0) * uWeight, 1.0);
}
`;

const COMPOSITE_FS = `#version 300 es
precision highp float;

uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uSceneTexelSize;
uniform float uSharpness;
uniform float uBloomIntensity;
uniform vec3 uBloomTint;
uniform float uExposure;
uniform float uChromaticAberration;
uniform float uVignetteStrength;
uniform vec3 uVignetteColor;
uniform vec3 uGradeTint;
uniform float uDamageFlash;
uniform float uGamma;
uniform float uTime;
uniform int uToneMapMode;
uniform float uAgxPunch;
uniform vec3 uLens; // sample offset and reciprocal zoom
uniform float uCubic;

in vec2 vUv;
out vec4 fragColor;

// Troy Sobotka / Iolite minimal AgX (column-major inset & exact inverse outset matrices)
const float AGX_MIN_EV = -12.47393;
const float AGX_MAX_EV = 4.026069;

const mat3 AGX_INSET_MAT = mat3(
  0.842479062253094,  0.0423282422610123, 0.0423756549057051,
  0.0784335999999992, 0.878468636469772,  0.0784336,
  0.0792237451477643, 0.0791661274605434, 0.879142973793104
);

const mat3 AGX_OUTSET_MAT = mat3(
   1.196879005120174,  -0.05289685175745618, -0.05297163551444381,
  -0.09802088114013681, 1.151903129904173,   -0.09804345011712415,
  -0.0990297440797205, -0.09896117684484336,  1.1510736726411614
);

// 6th-order sigmoid polynomial approximation to AgX default contrast curve (mean err^2: 3.67e-6)
vec3 agxDefaultContrastApprox(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return + 15.5    * x4 * x2
         - 40.14   * x4 * x
         + 31.96   * x4
         - 6.868   * x2 * x
         + 0.4298  * x2
         + 0.1191  * x
         - 0.00232;
}

// Bastion punch look (crisp obsidian steel contrast + luma-preserving saturation)
vec3 agxBastionLook(vec3 val, float punch) {
  vec3 c = clamp(val, 0.0, 1.0);
  if (punch <= 0.0001) return c;
  const vec3 lw = vec3(0.2126, 0.7152, 0.0722);
  float power = 1.0 + 0.22 * punch;
  float sat = 1.0 + 0.26 * punch;
  c = pow(c, vec3(power));
  float luma = dot(c, lw);
  return clamp(vec3(luma) + sat * (c - vec3(luma)), 0.0, 1.0);
}

// Inset -> Log2 [-12.47393, 4.026069] -> 6th-order sigmoid -> Outset -> Bastion punch -> Linear EOTF
vec3 agxFilm(vec3 val, float punch) {
  vec3 v = AGX_INSET_MAT * max(val, vec3(0.0));
  v = max(v, vec3(1e-10));
  v = log2(v);
  v = clamp((v - AGX_MIN_EV) / (AGX_MAX_EV - AGX_MIN_EV), 0.0, 1.0);
  v = agxDefaultContrastApprox(v);
  v = AGX_OUTSET_MAT * v;
  v = agxBastionLook(v, punch);
  return pow(v, vec3(2.2));
}

// Optional Narkowicz ACES filmic fallback (selectable via uToneMapMode == 1)
vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

// Interleaved Gradient Noise (Jimenez) eliminates 8-bit twilight sky banding
float ign(vec2 p) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(p, magic.xy)));
}

vec3 reinhardCompress(vec3 c) {
  float m = max(c.r, max(c.g, c.b));
  return c / (1.0 + max(m, 0.0));
}

void main() {
  vec2 centered = vUv - vec2(0.5);
  float dist2 = dot(centered, centered);

  vec2 sampleUv = centered * uLens.z + .5 + uLens.xy;
  // An attenuated cubic weight for software zoom. Keep the bilinear
  // sample continuous and centred, with no extra texture reads.
  if (uCubic>0.) {
    vec2 f=fract(sampleUv/uSceneTexelSize-.5);
    sampleUv+=uSceneTexelSize*(smoothstep(vec2(0.),vec2(1.),f)-f)*uCubic;
  }
  // 1. Sample unshifted center texel first so CAS micro-contrast sharpening never amplifies CA color fringes (BUG-12 fix)
  vec3 centerRaw = texture(uScene, sampleUv).rgb;
  float microScale = 1.0;
  if (uSharpness > 0.005) {
    vec2 ts = uSceneTexelSize;
    vec3 nC = texture(uScene, clamp(sampleUv + vec2(0.0,  ts.y), vec2(0.0005), vec2(0.9995))).rgb;
    vec3 sC = texture(uScene, clamp(sampleUv + vec2(0.0, -ts.y), vec2(0.0005), vec2(0.9995))).rgb;
    vec3 eC = texture(uScene, clamp(sampleUv + vec2( ts.x, 0.0), vec2(0.0005), vec2(0.9995))).rgb;
    vec3 wC = texture(uScene, clamp(sampleUv + vec2(-ts.x, 0.0), vec2(0.0005), vec2(0.9995))).rgb;

    vec3 cT = reinhardCompress(max(centerRaw, vec3(0.0)));
    vec3 nT = reinhardCompress(max(nC, vec3(0.0)));
    vec3 sT = reinhardCompress(max(sC, vec3(0.0)));
    vec3 eT = reinhardCompress(max(eC, vec3(0.0)));
    vec3 wT = reinhardCompress(max(wC, vec3(0.0)));

    vec3 mn = min(cT, min(min(nT, sT), min(eT, wT)));
    vec3 mx = max(cT, max(max(nT, sT), max(eT, wT)));
    vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(0.001)), 0.0, 1.0));
    const vec3 lumaW = vec3(0.2126, 0.7152, 0.0722);
    float cenL = dot(cT, lumaW);
    float avgL = dot((nT + sT + eT + wT) * 0.25, lumaW);
    float gain = 1.20 + dot(amp, vec3(0.3333)) * 1.15;
    float detail = clamp((cenL - avgL) * gain, -0.16, 0.22);
    microScale = clamp(1.0 + detail * uSharpness * 2.45, 0.80, 1.32);
  }

  // 1b. Dynamic radial Chromatic Aberration applied cleanly after CAS envelope computation
  vec3 sceneCol;
  if (uChromaticAberration > 0.00005) {
    vec2 caShift = centered * (uChromaticAberration * (0.45 + 1.65 * dist2));
    float r = texture(uScene, clamp(sampleUv + caShift, vec2(0.0005), vec2(0.9995))).r;
    float b = texture(uScene, clamp(sampleUv - caShift, vec2(0.0005), vec2(0.9995))).b;
    sceneCol = vec3(r, centerRaw.g, b) * microScale;
  } else {
    sceneCol = centerRaw * microScale;
  }

  // 2. Optical Dual-Kawase Bloom fusion
  vec3 bloomCol = uBloomIntensity > 0.0001
    ? texture(uBloom, sampleUv).rgb * uBloomTint * uBloomIntensity
    : vec3(0.0);
  vec3 hdr = max(sceneCol + bloomCol, vec3(0.0));

  // 3. Exposure + AgX (default) or ACES fallback Filmic Tone Mapping
  vec3 exposed = hdr * uExposure;
  vec3 mapped = (uToneMapMode == 1)
    ? acesFilm(exposed)
    : agxFilm(exposed, uAgxPunch);

  // 4. Brutalist Rainy Bastion Split-Tone: cold storm slate-blue shadows (#232f3a)
  //    contrasting against warm sodium-amber highlights (#f5a60a / #d97706)
  float lum = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
  vec3 coldShadow = vec3(0.90, 0.96, 1.05);
  vec3 warmHighlight = uGradeTint * vec3(1.03, 0.99, 0.92);
  vec3 splitGrade = mix(coldShadow, warmHighlight, smoothstep(0.06, 0.68, lum));
  mapped *= splitGrade;
  mapped = mix(vec3(lum), mapped, uToneMapMode == 1 ? 1.07 : 1.04);
  mapped = clamp(mapped, 0.0, 1.0);

  // 5. Cinematic Vignette + Wall-Hit / Boss Threat Edge Pulse
  float vig = smoothstep(0.18, 0.88, dist2 * 1.95);
  mapped = mix(mapped, uVignetteColor, vig * uVignetteStrength);

  if (uDamageFlash > 0.001) {
    float rim = smoothstep(0.22, 0.85, dist2 * 2.15);
    mapped += vec3(0.95, 0.12, 0.20) * (rim * uDamageFlash * 0.58);
  }

  // 6. Linear -> sRGB Gamma + Sub-LSB Anti-Banding Dither
  vec3 srgb = pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / max(uGamma, 0.5)));
  float dither = (ign(gl_FragCoord.xy + fract(uTime) * 37.0) - 0.5) / 255.0;
  fragColor = vec4(clamp(srgb + dither, 0.0, 1.0), 1.0);
}
`;

export const POSTPROCESS_SHADERS = Object.freeze({
  FULLSCREEN_VS,
  BLOOM_PREFILTER_FS,
  BLOOM_DOWN_FS,
  BLOOM_UP_FS,
  COMPOSITE_FS,
});

// =========================================================================
// COLOR NORMALIZATION HELPER
// =========================================================================

function parseColorVec3(input, fallback = [1, 1, 1]) {
  if (!input) return fallback;
  if (Array.isArray(input) || ArrayBuffer.isView(input)) {
    if (input.length >= 3) {
      const a = Number(input[0]);
      const b = Number(input[1]);
      const c = Number(input[2]);
      if (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c)) {
        // Auto-detect 0..255 vs 0..1
        const div = (a > 1.001 || b > 1.001 || c > 1.001) ? 255.0 : 1.0;
        return [a / div, b / div, c / div];
      }
    }
    return fallback;
  }
  if (typeof input === 'string') {
    const s = input.trim();
    if (s.startsWith('#')) {
      const hex = s.slice(1);
      if (hex.length === 3) {
        return [
          (parseInt(hex[0] + hex[0], 16) || 0) / 255,
          (parseInt(hex[1] + hex[1], 16) || 0) / 255,
          (parseInt(hex[2] + hex[2], 16) || 0) / 255,
        ];
      }
      if (hex.length >= 6) {
        return [
          (parseInt(hex.slice(0, 2), 16) || 0) / 255,
          (parseInt(hex.slice(2, 4), 16) || 0) / 255,
          (parseInt(hex.slice(4, 6), 16) || 0) / 255,
        ];
      }
    }
  }
  return fallback;
}

// =========================================================================
// POST-PROCESSOR FACTORY
// =========================================================================

/**
 * Creates the full WebGL 2 HDR scene FBO + 4-level Dual-Kawase optical bloom +
 * Troy Sobotka / Iolite AgX Filmic Tone Mapping (with ACES fallback) +
 * Dynamic Chromatic Aberration post-processor.
 *
 * Returns `null` cleanly if WebGL 2 resources fail to allocate.
 */
export function createPostProcessor(gl, width = 360, height = 640, useHalfFloat = undefined, options = {}) {
  if (!gl) return null;

  const caps = getGLCaps(gl);
  const wantHalfFloat = useHalfFloat === undefined
    ? Boolean(caps?.hdrSupported)
    : Boolean(useHalfFloat && caps?.hdrSupported);

  let curW = Math.max(2, Math.round(width || 360));
  let curH = Math.max(2, Math.round(height || 640));

  const fsVao = createFullscreenVao(gl);
  if (!fsVao) return null;

  const [prefilterProg, downProg, upProg, compositeProg] = createShaderBatch(gl, [
    [FULLSCREEN_VS, BLOOM_PREFILTER_FS, 'post:prefilter'],
    [FULLSCREEN_VS, BLOOM_DOWN_FS, 'post:kawase-down'],
    [FULLSCREEN_VS, BLOOM_UP_FS, 'post:kawase-up'],
    [FULLSCREEN_VS, COMPOSITE_FS, 'post:composite'],
  ]);

  if (!prefilterProg || !downProg || !upProg || !compositeProg) {
    prefilterProg?.dispose();
    downProg?.dispose();
    upProg?.dispose();
    compositeProg?.dispose();
    fsVao.dispose();
    return null;
  }

  const sceneTarget = createRenderTarget(gl, curW, curH, {
    hdr: wantHalfFloat,
    depth: true,
    filter: gl.LINEAR,
    wrap: gl.CLAMP_TO_EDGE,
  });

  if (!sceneTarget) {
    prefilterProg.dispose();
    downProg.dispose();
    upProg.dispose();
    compositeProg.dispose();
    fsVao.dispose();
    return null;
  }

  const actualHalfFloat = sceneTarget.isHalfFloat;
  const bloomTargets = [];
  const bloomShift = caps?.isSoftwareRenderer ? 2 : 1;

  // Allocate only the selected quality tier's bloom levels at first.
  // Promotion adds the smaller targets as needed. The standalone API
  // keeps all four by default so existing callers can inspect each mip.
  function ensureBloomLevels(requested) {
    while (bloomTargets.length<requested) {
      const shift=bloomTargets.length+bloomShift;
      const target=createRenderTarget(gl,Math.max(2,curW>>shift),Math.max(2,curH>>shift),{
        hdr:actualHalfFloat,depth:false,filter:gl.LINEAR,wrap:gl.CLAMP_TO_EDGE,
      });
      if (!target) return false;
      bloomTargets.push(target);
    }
    return true;
  }
  const initialLevels=Number.isFinite(options?.bloomPasses)
    ? clamp(Math.round(options.bloomPasses),1,BLOOM_LEVELS) : BLOOM_LEVELS;
  if (!ensureBloomLevels(initialLevels)) {
    for (const prev of bloomTargets) prev.dispose();
    sceneTarget.dispose();
    prefilterProg.dispose();
    downProg.dispose();
    upProg.dispose();
    compositeProg.dispose();
    fsVao.dispose();
    return null;
  }

  let disposed = false;
  let defaultToneMapMode = TONE_MAP_MODES.agx;
  let defaultAgxPunch = 1.0;
  let sceneDepthInvalidated = false;

  function setToneMapMode(mode) {
    defaultToneMapMode = resolveToneMapMode(mode, defaultToneMapMode);
    api.toneMapMode = defaultToneMapMode === TONE_MAP_MODES.aces ? 'aces' : 'agx';
    return api.toneMapMode;
  }

  function getToneMapMode() {
    return defaultToneMapMode === TONE_MAP_MODES.aces ? 'aces' : 'agx';
  }

  function setAgxPunch(punch) {
    if (Number.isFinite(punch)) {
      defaultAgxPunch = clamp(punch, 0.0, 1.5);
      api.agxPunch = defaultAgxPunch;
    }
    return defaultAgxPunch;
  }

  function beginScene(clearColor = null) {
    if (disposed) return;
    sceneDepthInvalidated = false;
    sceneTarget.bind(gl);
    const cr = clearColor ? (clearColor[0] ?? 0.015) : 0.015;
    const cg = clearColor ? (clearColor[1] ?? 0.022) : 0.022;
    const cb = clearColor ? (clearColor[2] ?? 0.045) : 0.045;
    const ca = clearColor ? (clearColor[3] ?? 1.0) : 1.0;
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.clearColor(cr, cg, cb, ca);
    gl.clearDepth(1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  }

  let lastBloomPasses = initialLevels;
  let lastBloomDraws = initialLevels * 2 - 1;

  function renderBloom(opts = {}) {
    if (disposed) return null;
    const reqPasses = Number.isFinite(opts.bloomPasses) ? Math.round(opts.bloomPasses) : BLOOM_LEVELS;
    const passes = clamp(reqPasses, 1, BLOOM_LEVELS);
    if (passes>bloomTargets.length && !ensureBloomLevels(passes)) {
      throw Error('WebGL2 bloom target allocation failed');
    }
    lastBloomPasses = passes;

    const threshold = Number.isFinite(opts.bloomThreshold)
      ? opts.bloomThreshold
      : (actualHalfFloat ? 1.02 : 0.78);
    const knee = Number.isFinite(opts.bloomKnee) ? opts.bloomKnee : 0.35;
    const radius = Number.isFinite(opts.bloomRadius) ? opts.bloomRadius : 1.0;
    const upWeight = Number.isFinite(opts.bloomUpWeight) ? opts.bloomUpWeight : 0.72;
    const clampMax = actualHalfFloat ? 6.0 : 3.0;
    // Slightly widen prefilter footprint on 1-pass lite mode so bloom remains smooth without deeper mips
    const prefilterSpread = bloomShift === 2 ? 1.8 : passes === 1 ? 1.45 : 1.0;

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    // TBDR optimization: discard scene 24-bit depth buffer in tile SRAM before switching FBOs
    if (!sceneDepthInvalidated) {
      sceneTarget.invalidateDepth?.(gl);
      sceneDepthInvalidated = true;
    }

    // Level 0: Bright-pass prefilter + Karis firefly suppression from HDR scene -> 1/2 res
    const b0 = bloomTargets[0];
    b0.bind(gl);
    prefilterProg.use();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneTarget.texture);
    gl.uniform1i(prefilterProg.uniform('uSource'), 0);
    gl.uniform2f(
      prefilterProg.uniform('uTexelSize'),
      prefilterSpread / sceneTarget.width,
      prefilterSpread / sceneTarget.height
    );
    gl.uniform1f(prefilterProg.uniform('uThreshold'), threshold);
    gl.uniform1f(prefilterProg.uniform('uKnee'), knee);
    gl.uniform1f(prefilterProg.uniform('uClampMax'), clampMax);
    fsVao.draw(gl);
    let bloomDraws = 1;

    // Levels 1..(passes-1): Dual-Kawase 5-tap downsample chain (dynamically skips deeper mips!)
    if (passes > 1) {
      downProg.use();
      gl.uniform1i(downProg.uniform('uSource'), 0);
      for (let i = 1; i < passes; i += 1) {
        const src = bloomTargets[i - 1];
        const dst = bloomTargets[i];
        dst.bind(gl);
        gl.bindTexture(gl.TEXTURE_2D, src.texture);
        gl.uniform2f(downProg.uniform('uTexelSize'), 1.0 / src.width, 1.0 / src.height);
        fsVao.draw(gl);
        bloomDraws += 1;
      }

      // Levels (passes-1)->...->0: Dual-Kawase 8-tap additive tent upsample chain
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE);
      upProg.use();
      gl.uniform1i(upProg.uniform('uSource'), 0);
      gl.uniform1f(upProg.uniform('uRadius'), radius);
      gl.uniform1f(upProg.uniform('uWeight'), upWeight);

      for (let i = passes - 1; i > 0; i -= 1) {
        const src = bloomTargets[i];
        const dst = bloomTargets[i - 1];
        dst.bind(gl);
        gl.bindTexture(gl.TEXTURE_2D, src.texture);
        gl.uniform2f(upProg.uniform('uTexelSize'), 1.0 / src.width, 1.0 / src.height);
        fsVao.draw(gl);
        // Discard consumed transient bloom mip in tile SRAM (avoids reload next frame)
        src.invalidateColor?.(gl);
        bloomDraws += 1;
      }

      gl.disable(gl.BLEND);
    }

    lastBloomDraws = bloomDraws;
    api.lastBloomPasses = lastBloomPasses;
    api.lastBloomDraws = lastBloomDraws;
    return b0.texture;
  }

  function composite(opts = {}) {
    if (disposed) return;
    const outFbo = opts.targetFbo ?? null;
    const outW = Number.isFinite(opts.viewportWidth) ? opts.viewportWidth : curW;
    const outH = Number.isFinite(opts.viewportHeight) ? opts.viewportHeight : curH;

    // TBDR optimization: guarantee scene depth is discarded even when bloom was skipped
    if (!sceneDepthInvalidated) {
      sceneTarget.invalidateDepth?.(gl);
      sceneDepthInvalidated = true;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, outFbo);
    gl.viewport(0, 0, outW, outH);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    const bloomDisabled = opts.bloom === false || (Number.isFinite(opts.bloomPasses) && opts.bloomPasses <= 0);
    const baseBloom = actualHalfFloat ? 0.36 : 0.48;
    const bloomIntensity = bloomDisabled
      ? 0.0
      : (Number.isFinite(opts.bloomIntensity) ? opts.bloomIntensity : baseBloom);
    const rawBloomTint = parseColorVec3(opts.bloomTint, [1, 1, 1]);
    // Keep bloom tint subtle (25% biome hue, 75% true light color) so white/gold/cyan glows stay authentic
    const tintMix = Number.isFinite(opts.bloomTintMix) ? clamp(opts.bloomTintMix, 0, 1) : 0.24;
    const bt0 = 1.0 + (rawBloomTint[0] - 1.0) * tintMix;
    const bt1 = 1.0 + (rawBloomTint[1] - 1.0) * tintMix;
    const bt2 = 1.0 + (rawBloomTint[2] - 1.0) * tintMix;

    const sharpness = Number.isFinite(opts.sharpness) ? clamp(opts.sharpness, 0, 0.85) : 0.28;
    const exposure = Number.isFinite(opts.exposure) ? opts.exposure : 1.06;
    const ca = clamp(Number.isFinite(opts.chromaticAberration) ? opts.chromaticAberration : 0.0007, 0, 0.03);
    const vigStrength = clamp(Number.isFinite(opts.vignetteStrength) ? opts.vignetteStrength : 0.34, 0, 1);
    const vigColor = parseColorVec3(opts.vignetteColor, [0.014, 0.022, 0.032]);
    const gradeTint = parseColorVec3(opts.gradeTint, [1.0, 0.98, 0.94]);
    const damageFlash = clamp(Number.isFinite(opts.damageFlash) ? opts.damageFlash : 0, 0, 1);
    const gamma = Number.isFinite(opts.gamma) && opts.gamma > 0.5 ? opts.gamma : 2.2;
    const time = Number.isFinite(opts.time) ? opts.time : 0;
    const toneMapMode = resolveToneMapMode(opts.toneMapMode, defaultToneMapMode);
    const agxPunch = Number.isFinite(opts.agxPunch) ? clamp(opts.agxPunch, 0.0, 1.5) : defaultAgxPunch;

    compositeProg.use();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneTarget.texture);
    gl.uniform1i(compositeProg.uniform('uScene'), 0);
    gl.uniform3f(compositeProg.uniform('uLens'), opts.lens?.x || 0, opts.lens?.y || 0, opts.lens?.scale || 1);
    gl.uniform1f(compositeProg.uniform('uCubic'), opts.lens || outW!==sceneTarget.width || outH!==sceneTarget.height ? .65 : 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloomTargets[0].texture);
    gl.uniform1i(compositeProg.uniform('uBloom'), 1);

    gl.uniform2f(compositeProg.uniform('uSceneTexelSize'), 1.0 / sceneTarget.width, 1.0 / sceneTarget.height);
    gl.uniform1f(compositeProg.uniform('uSharpness'), sharpness);
    gl.uniform1f(compositeProg.uniform('uBloomIntensity'), bloomIntensity);
    gl.uniform3f(compositeProg.uniform('uBloomTint'), bt0, bt1, bt2);
    gl.uniform1f(compositeProg.uniform('uExposure'), exposure);
    gl.uniform1f(compositeProg.uniform('uChromaticAberration'), ca);
    gl.uniform1f(compositeProg.uniform('uVignetteStrength'), vigStrength);
    gl.uniform3f(compositeProg.uniform('uVignetteColor'), vigColor[0], vigColor[1], vigColor[2]);
    gl.uniform3f(compositeProg.uniform('uGradeTint'), gradeTint[0], gradeTint[1], gradeTint[2]);
    gl.uniform1f(compositeProg.uniform('uDamageFlash'), damageFlash);
    gl.uniform1f(compositeProg.uniform('uGamma'), gamma);
    gl.uniform1f(compositeProg.uniform('uTime'), time);
    gl.uniform1i(compositeProg.uniform('uToneMapMode'), toneMapMode);
    gl.uniform1f(compositeProg.uniform('uAgxPunch'), agxPunch);

    fsVao.draw(gl);

    // TBDR post-composite discard: scene & bloom0 color attachments are consumed and transient
    if (opts.discardTransient !== false) {
      sceneTarget.invalidateColor?.(gl);
      if (!bloomDisabled) {
        bloomTargets[0].invalidateColor?.(gl);
      }
      if (outFbo === null) {
        invalidateDefaultFramebuffer(gl, false);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, outFbo);
      }
    }

    // Cleanly reset texture unit 0 active & depth mask
    gl.activeTexture(gl.TEXTURE0);
    gl.depthMask(true);
  }

  function endScene(opts = {}) {
    if (disposed) return 0;
    const bloomDisabled = opts.bloom === false || (Number.isFinite(opts.bloomPasses) && opts.bloomPasses <= 0);
    let draws = 1;
    if (!bloomDisabled) {
      renderBloom(opts);
      draws += lastBloomDraws;
    } else {
      // Discard transient scene depth buffer in tile SRAM even with bloom disabled
      if (!sceneDepthInvalidated) {
        sceneTarget.invalidateDepth?.(gl);
        sceneDepthInvalidated = true;
      }
      lastBloomPasses = 0;
      lastBloomDraws = 0;
      api.lastBloomPasses = 0;
      api.lastBloomDraws = 0;
    }
    composite(opts);
    return draws;
  }

  function resize(newW, newH) {
    if (disposed) return false;
    const nw = Math.max(2, Math.round(newW || 2));
    const nh = Math.max(2, Math.round(newH || 2));
    if (nw === curW && nh === curH) return false;

    curW = nw;
    curH = nh;
    sceneTarget.resize(curW, curH);
    for (let i = 0; i < bloomTargets.length; i += 1) {
      const bw = Math.max(2, curW >> (i + bloomShift));
      const bh = Math.max(2, curH >> (i + bloomShift));
      bloomTargets[i].resize(bw, bh);
    }
    api.width = curW;
    api.height = curH;
    api.isHalfFloat = sceneTarget.isHalfFloat;
    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    sceneTarget.dispose();
    for (const rt of bloomTargets) rt.dispose();
    bloomTargets.length = 0;
    prefilterProg.dispose();
    downProg.dispose();
    upProg.dispose();
    compositeProg.dispose();
    fsVao.dispose();
  }

  const api = {
    width: curW,
    height: curH,
    isHalfFloat: actualHalfFloat,
    toneMapMode: 'agx',
    agxPunch: defaultAgxPunch,
    lastBloomPasses,
    lastBloomDraws,
    sceneTarget,
    bloomTargets,
    setToneMapMode,
    getToneMapMode,
    setAgxPunch,
    beginScene,
    renderBloom,
    composite,
    endScene,
    resize,
    dispose,
  };

  return api;
}
