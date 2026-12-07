/**
 * Fencefall — Cinematic HDR Post-Processing Pipeline (WebGL 2 / GLSL 300 es).
 * Zero-dependency pure ESM.
 *
 * Pipeline Stages:
 *   1. Full-Res HDR Scene Render Target (`RGBA16F` when renderable, seamless `RGBA8` fallback)
 *      with 24-bit hardware depth buffer (`DEPTH_COMPONENT24`).
 *   2. 4-Level Dual-Kawase Optical Bloom Pyramid (1/2 -> 1/4 -> 1/8 -> 1/16 -> 1/8 -> 1/4 -> 1/2):
 *      - Pass 0: Soft-knee bright-pass prefilter with Karis luma firefly suppression
 *      - Passes 1..3: 5-tap bilinear Dual-Kawase downsample chain
 *      - Passes 4..6: 8-tap additive Dual-Kawase tent upsample chain (<1ms GPU cost)
 *   3. Final Filmic Composite Pass:
 *      - Dynamic radial Chromatic Aberration (spikes on explosions / boss slams / hits)
 *      - Weighted multi-octave Kawase optical bloom fusion
 *      - ACES Filmic Tone Mapping (Narkowicz fit)
 *      - Wet-rain Cyberpunk/Vice-Noir atmospheric grading & radial vignette + hit threat pulse
 *      - Linear -> sRGB gamma encoding + Interleaved Gradient Noise anti-banding dither
 *
 * Color Space Contract:
 *   Scene passes should render LINEAR HDR light values into `sceneTarget` (decode sRGB albedo
 *   textures via `pow(tex.rgb, vec3(2.2))` in world/actor shaders). `postprocess.js` executes
 *   bloom in linear space, tone-maps via ACES, and encodes final sRGB output (`pow(c, 1/2.2)`).
 */

import { clamp } from '../../shared.js';
import {
  createShaderProgram,
  createFullscreenVao,
  createRenderTarget,
  getGLCaps,
} from './context.js';

const BLOOM_LEVELS = 4;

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

in vec2 vUv;
out vec4 fragColor;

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

  // 1. Sample unshifted center texel first so CAS micro-contrast sharpening never amplifies CA color fringes (BUG-12 fix)
  vec3 centerRaw = texture(uScene, vUv).rgb;
  float microScale = 1.0;
  if (uSharpness > 0.005) {
    vec2 ts = uSceneTexelSize;
    vec3 nC = texture(uScene, clamp(vUv + vec2(0.0,  ts.y), vec2(0.0005), vec2(0.9995))).rgb;
    vec3 sC = texture(uScene, clamp(vUv + vec2(0.0, -ts.y), vec2(0.0005), vec2(0.9995))).rgb;
    vec3 eC = texture(uScene, clamp(vUv + vec2( ts.x, 0.0), vec2(0.0005), vec2(0.9995))).rgb;
    vec3 wC = texture(uScene, clamp(vUv + vec2(-ts.x, 0.0), vec2(0.0005), vec2(0.9995))).rgb;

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
    float r = texture(uScene, clamp(vUv + caShift, vec2(0.0005), vec2(0.9995))).r;
    float b = texture(uScene, clamp(vUv - caShift, vec2(0.0005), vec2(0.9995))).b;
    sceneCol = vec3(r, centerRaw.g, b) * microScale;
  } else {
    sceneCol = centerRaw * microScale;
  }

  // 2. Optical Dual-Kawase Bloom fusion
  vec3 bloomCol = uBloomIntensity > 0.0001
    ? texture(uBloom, vUv).rgb * uBloomTint * uBloomIntensity
    : vec3(0.0);
  vec3 hdr = max(sceneCol + bloomCol, vec3(0.0));

  // 3. Exposure + ACES Filmic Tone Mapping
  vec3 mapped = acesFilm(hdr * uExposure);

  // 4. Wet-Rain Vice-Noir Atmospheric Grading (subtle split-tone & vibrance polish)
  float lum = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
  vec3 shadowLift = mix(vec3(0.94, 0.98, 1.06), uGradeTint, smoothstep(0.08, 0.65, lum));
  mapped *= shadowLift;
  mapped = mix(vec3(lum), mapped, 1.07);
  mapped = clamp(mapped, 0.0, 1.0);

  // 5. Cinematic Vignette + Wall-Hit / Boss Threat Edge Pulse
  float vig = smoothstep(0.18, 0.88, dist2 * 1.95);
  mapped = mix(mapped, uVignetteColor, vig * uVignetteStrength);

  if (uDamageFlash > 0.001) {
    float rim = smoothstep(0.14, 0.76, dist2 * 2.15);
    mapped += vec3(0.95, 0.12, 0.20) * (rim * uDamageFlash * 0.58);
  }

  // 6. Linear -> sRGB Gamma + Sub-LSB Anti-Banding Dither
  vec3 srgb = pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / max(uGamma, 0.5)));
  float dither = (ign(gl_FragCoord.xy + fract(uTime) * 37.0) - 0.5) / 255.0;
  fragColor = vec4(clamp(srgb + dither, 0.0, 1.0), 1.0);
}
`;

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
 * ACES Filmic Tone Mapping + Dynamic Chromatic Aberration post-processor.
 *
 * Returns `null` cleanly if WebGL 2 resources fail to allocate.
 */
export function createPostProcessor(gl, width = 360, height = 640, useHalfFloat = undefined) {
  if (!gl) return null;

  const caps = getGLCaps(gl);
  const wantHalfFloat = useHalfFloat === undefined
    ? Boolean(caps?.hdrSupported)
    : Boolean(useHalfFloat && caps?.hdrSupported);

  let curW = Math.max(2, Math.round(width || 360));
  let curH = Math.max(2, Math.round(height || 640));

  const fsVao = createFullscreenVao(gl);
  if (!fsVao) return null;

  const prefilterProg = createShaderProgram(gl, FULLSCREEN_VS, BLOOM_PREFILTER_FS, 'post:prefilter');
  const downProg = createShaderProgram(gl, FULLSCREEN_VS, BLOOM_DOWN_FS, 'post:kawase-down');
  const upProg = createShaderProgram(gl, FULLSCREEN_VS, BLOOM_UP_FS, 'post:kawase-up');
  const compositeProg = createShaderProgram(gl, FULLSCREEN_VS, COMPOSITE_FS, 'post:composite');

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

  for (let i = 0; i < BLOOM_LEVELS; i += 1) {
    const bw = Math.max(2, curW >> (i + 1));
    const bh = Math.max(2, curH >> (i + 1));
    const rt = createRenderTarget(gl, bw, bh, {
      hdr: actualHalfFloat,
      depth: false,
      filter: gl.LINEAR,
      wrap: gl.CLAMP_TO_EDGE,
    });
    if (!rt) {
      for (const prev of bloomTargets) prev.dispose();
      sceneTarget.dispose();
      prefilterProg.dispose();
      downProg.dispose();
      upProg.dispose();
      compositeProg.dispose();
      fsVao.dispose();
      return null;
    }
    bloomTargets.push(rt);
  }

  let disposed = false;

  function beginScene(clearColor = null) {
    if (disposed) return;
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

  let lastBloomPasses = BLOOM_LEVELS;
  let lastBloomDraws = BLOOM_LEVELS * 2 - 1;

  function renderBloom(opts = {}) {
    if (disposed) return null;
    const reqPasses = Number.isFinite(opts.bloomPasses) ? Math.round(opts.bloomPasses) : BLOOM_LEVELS;
    const passes = clamp(reqPasses, 1, BLOOM_LEVELS);
    lastBloomPasses = passes;

    const threshold = Number.isFinite(opts.bloomThreshold)
      ? opts.bloomThreshold
      : (actualHalfFloat ? 1.02 : 0.78);
    const knee = Number.isFinite(opts.bloomKnee) ? opts.bloomKnee : 0.35;
    const radius = Number.isFinite(opts.bloomRadius) ? opts.bloomRadius : 1.0;
    const upWeight = Number.isFinite(opts.bloomUpWeight) ? opts.bloomUpWeight : 0.72;
    const clampMax = actualHalfFloat ? 6.0 : 3.0;
    // Slightly widen prefilter footprint on 1-pass lite mode so bloom remains smooth without deeper mips
    const prefilterSpread = passes === 1 ? 1.45 : 1.0;

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    // TBDR optimization: discard scene 24-bit depth buffer in tile SRAM before switching FBOs!
    sceneTarget.invalidateDepth?.(gl);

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
        // Discard consumed transient bloom mip in tile SRAM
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
    const vigColor = parseColorVec3(opts.vignetteColor, [0.015, 0.022, 0.048]);
    const gradeTint = parseColorVec3(opts.gradeTint, [0.98, 1.01, 1.04]);
    const damageFlash = clamp(Number.isFinite(opts.damageFlash) ? opts.damageFlash : 0, 0, 1);
    const gamma = Number.isFinite(opts.gamma) && opts.gamma > 0.5 ? opts.gamma : 2.2;
    const time = Number.isFinite(opts.time) ? opts.time : 0;

    compositeProg.use();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneTarget.texture);
    gl.uniform1i(compositeProg.uniform('uScene'), 0);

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

    fsVao.draw(gl);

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
    for (let i = 0; i < BLOOM_LEVELS; i += 1) {
      const bw = Math.max(2, curW >> (i + 1));
      const bh = Math.max(2, curH >> (i + 1));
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
    lastBloomPasses,
    lastBloomDraws,
    sceneTarget,
    bloomTargets,
    beginScene,
    renderBloom,
    composite,
    endScene,
    resize,
    dispose,
  };

  return api;
}
