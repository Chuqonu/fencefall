/**
 * Fencefall — Procedural 1024x1024 GTA 6 Vice-Noir GPU PBR Surface Generator,
 * Progressive Wall Crack Map & 256x256 HD-2.5D 3-Channel Tactical Hardware &
 * Actor PBR Sprite Baker (Albedo + Normal + Emissive).
 * Zero-dependency pure ESM, headless-Node safe.
 *
 * Texture Conventions:
 * - All textures uploaded with `UNPACK_FLIP_Y_WEBGL = false`:
 *     `uv.x = 0` is left, `uv.x = 1` is right.
 *     `uv.y = 0` is top,  `uv.y = 1` is bottom.
 * - Tangent-space normal maps use OpenGL right-handed convention:
 *     `R = nx * 0.5 + 0.5` (+X right),
 *     `G = ny * 0.5 + 0.5` (+Y up),
 *     `B = nz * 0.5 + 0.5` (+Z toward viewer / outward surface normal).
 * - Road `roughnessTex` channel packing (RGBA8):
 *     `R` = roughness (`0.05` standing mirror puddles .. `0.86` dry aggregate asphalt)
 *     `G` = puddle mask (`0.0` dry -> `1.0` standing water puddle)
 *     `B` = ambient occlusion (`0.34..1.0`)
 *     `A` = emissive crack mask (`0.0` normal, `>0` volcanic lava / void / bio fissures)
 * - Rampart `roughnessTex` channel packing (RGBA8):
 *     `R` = roughness, `G` = metallic, `B` = ambient occlusion, `A` = LED emissive strip
 * - Rampart `crackTex` channel packing (RGBA8, seamless progressive wall destruction):
 *     `R` = progressive fracture threshold (`0.72..1.0` Stage 1 <70% HP, `0.42..0.72` Stage 2 <40% HP, `0.15..0.42` Stage 3 <20% HP)
 *     `G` = fractured bevel tangent normal X (`nx * 0.5 + 0.5`)
 *     `B` = fractured bevel tangent normal Y (`ny * 0.5 + 0.5`)
 *     `A` = fracture/spall cavity alpha (`0.35..0.75`) + exposed steel rebar mask (`0.84..1.0`)
 * - Facade Atlas (`1024x1024` HW / `512x512` SW-Lite) packs 4 vertical Vice-Noir styles in U quarters:
 *     `[0.00..0.25]` Corporate glass arcology w/ lit rooms & TECH storefront
 *     `[0.25..0.50]` Brutalist megablock w/ balconies, fire escapes, AC vents & MED storefront
 *     `[0.50..0.75]` Neon district tower w/ blade signs, RAMEN & 24H neon awnings
 *     `[0.75..1.00]` High-tech exoskeleton server spire w/ billboard & 24H tech plaza
 */

import { makeWetMask } from './road-reflections.js';
import { previewPixels, PREVIEW_SIZE } from './material-preview.js';
import { beginMaterialJob } from './material-jobs.js';
import { clamp } from '../../shared.js';
import { getBiomeLighting } from '../camera3d.js';
import { drawEnemy, enemySize } from '../enemies.js';
import { drawDefender, defenderSize, heroMuzzleOffset } from '../defenders.js';
import { getGatlingAssetRev } from '../gatling-assets.js';
import { uploadTexture2D, getGLCaps } from './context.js';

const DEFAULT_HW_SURFACE_SIZE = 1024;
const DEFAULT_SW_SURFACE_SIZE = 512;
const NOISE_GRID = 128;

const VOLCANIC_BIOMES = new Set(['scorched', 'magma_abyss', 'doomsday', 'molten']);
const FROZEN_BIOMES = new Set(['tundra', 'frost_citadel', 'polar_zone']);
const BIO_VOID_BIOMES = new Set(['plague_city', 'chaos_front', 'void_rift', 'relay', 'eclipse']);

const NEUTRAL_ENEMY_LIGHT = Object.freeze({
  keyLight: '#f6f8ff',
  rimColor: '#c8dcff',
  fogColor: '#101624',
});

const NEUTRAL_HERO_LIGHTING = Object.freeze({
  keyLight: '#f6f8ff',
  rimColor: '#c8e0ff',
  neonPrimary: '#48e8ff',
  neonSecondary: '#ff4e82',
  ambientDark: '#0a0e18',
});

// Compact 5x7 pixel bitmap font for razor-sharp procedural Vice-Noir neon storefront signage
const PIXEL_FONT_5X7 = Object.freeze({
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  'A': [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  'C': [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  'D': [0x1c, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1c],
  'E': [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  'H': [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  'M': [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  'N': [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  'R': [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  'T': [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
});

function samplePixelSign(text, sx, sy) {
  // sx, sy in [0..1] inside sign inner text area
  if (sx < 0 || sx >= 1 || sy < 0 || sy >= 1) return 0;
  const len = text.length;
  const totalCols = len * 6 - 1;
  const colF = sx * totalCols;
  const row = Math.floor(sy * 7);
  if (row < 0 || row >= 7) return 0;
  const charIdx = Math.floor(colF / 6);
  const localCol = Math.floor(colF - charIdx * 6);
  if (charIdx < 0 || charIdx >= len || localCol >= 5) return 0;
  const glyph = PIXEL_FONT_5X7[text[charIdx]];
  if (!glyph) return 0;
  return (glyph[row] >> (4 - localCol)) & 1;
}

// =========================================================================
// FAST DETERMINISTIC PERIODIC NOISE, RESOLUTION & COLOR HELPERS
// =========================================================================

function hashString(str) {
  const s = String(str ?? 'wasteland');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function hash2i(ix, iy, seed) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177) | 0;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function smoothstep(edge0, edge1, x) {
  const span = edge1 - edge0;
  if (Math.abs(span) < 1e-6) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / span, 0, 1);
  return t * t * (3 - 2 * t);
}

function quintic(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function periodicNoise(x, y, period, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = quintic(x - x0);
  const fy = quintic(y - y0);
  const ix0 = ((x0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy0 = ((y0 % period) + period) % period;
  const iy1 = (iy0 + 1) % period;
  const v00 = hash2i(ix0, iy0, seed);
  const v10 = hash2i(ix1, iy0, seed);
  const v01 = hash2i(ix0, iy1, seed);
  const v11 = hash2i(ix1, iy1, seed);
  const a = v00 + (v10 - v00) * fx;
  const b = v01 + (v11 - v01) * fx;
  return a + (b - a) * fy;
}

// Shared by the worker and the single-threaded fallback. The public synchronous
// bakers also use these same loops for deterministic exports and headless tests.
function finishBake(iterator) {
  let step;
  do { step = iterator.next(); } while (!step.done);
  return step.value;
}

function* buildPeriodicFbmGrid(size, basePeriod, octaves, seed) {
  const out = new Float32Array(size * size);
  const invSize = 1 / size;
  let norm = 0;
  let amp = 0.5;
  for (let o = 0; o < octaves; o += 1) {
    norm += amp;
    amp *= 0.5;
  }
  const invNorm = 1 / norm;

  let minV = 1e9;
  let maxV = -1e9;
  for (let y = 0; y < size; y += 1) {
    if ((y & 7) === 0) yield;
    const v = y * invSize;
    const row = y * size;
    for (let x = 0; x < size; x += 1) {
      const u = x * invSize;
      let sum = 0;
      let a = 0.5;
      let p = basePeriod;
      for (let o = 0; o < octaves; o += 1) {
        sum += periodicNoise(u * p, v * p, p, seed + o * 977) * a;
        p *= 2;
        a *= 0.5;
      }
      const val = sum * invNorm;
      out[row + x] = val;
      if (val < minV) minV = val;
      if (val > maxV) maxV = val;
    }
  }
  const span = maxV - minV;
  if (span > 1e-5) {
    const invSpan = 1 / span;
    for (let i = 0; i < out.length; i += 1) {
      out[i] = (out[i] - minV) * invSpan;
    }
  }
  return out;
}

function resolveSurfaceSize(gl, opts = {}) {
  const caps = gl ? getGLCaps(gl) : null;
  const maxTex = caps?.maxTextureSize || 2048;
  const req = Number.isFinite(opts?.texSize) ? opts.texSize : (Number.isFinite(opts?.size) ? opts.size : null);
  let target = req != null
    ? req
    : (caps?.isSoftwareRenderer ? DEFAULT_SW_SURFACE_SIZE : DEFAULT_HW_SURFACE_SIZE);
  target = Math.min(target, maxTex, 1024);
  if (target >= 768) return 1024;
  if (target >= 384) return 512;
  return 256;
}

function getGridSampleConfig(texSize) {
  // NOISE_GRID = 128 (2^7)
  if (texSize >= 1024) return { stepShift: 3, stepMask: 7, invStep: 0.125 };
  if (texSize >= 512) return { stepShift: 2, stepMask: 3, invStep: 0.25 };
  return { stepShift: 1, stepMask: 1, invStep: 0.5 };
}

function sampleGrid(grid, x, y, stepShift, stepMask, invStep) {
  const x0 = (x >> stepShift) & 127;
  const y0 = (y >> stepShift) & 127;
  const x1 = (x0 + 1) & 127;
  const y1 = (y0 + 1) & 127;
  const fx = (x & stepMask) * invStep;
  const fy = (y & stepMask) * invStep;
  const r0 = y0 << 7;
  const r1 = y1 << 7;
  const v00 = grid[r0 + x0];
  const v10 = grid[r0 + x1];
  const v01 = grid[r1 + x0];
  const v11 = grid[r1 + x1];
  const top = v00 + (v10 - v00) * fx;
  const bot = v01 + (v11 - v01) * fx;
  return top + (bot - top) * fy;
}

function hexToRgb(hex, fallback = [180, 180, 180]) {
  if (Array.isArray(hex) && hex.length >= 3) {
    return [clamp(hex[0], 0, 255), clamp(hex[1], 0, 255), clamp(hex[2], 0, 255)];
  }
  if (typeof hex !== 'string') return fallback;
  const s = hex.trim();
  if (s.startsWith('#')) {
    const h = s.slice(1);
    if (h.length === 3) {
      return [
        parseInt(h[0] + h[0], 16) || 0,
        parseInt(h[1] + h[1], 16) || 0,
        parseInt(h[2] + h[2], 16) || 0,
      ];
    }
    if (h.length >= 6) {
      return [
        parseInt(h.slice(0, 2), 16) || 0,
        parseInt(h.slice(2, 4), 16) || 0,
        parseInt(h.slice(4, 6), 16) || 0,
      ];
    }
  }
  return fallback;
}

function byteClamp(v) {
  return v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0;
}

/**
 * Computes a seamless tileable tangent-space normal map (RGBA8) via 3x3 Sobel filter
 * from a scalar `heightField` (`Float32Array` of length `size * size`).
 * Optional `flatMask` (`Float32Array` in [0..1]) flattens normals toward `(0, 0, 1)`
 * inside standing puddles.
 */
function* heightFieldToNormalMap(heightField, size, strength = 3.2, flatMask = null) {
  const out = new Uint8Array(size * size * 4);
  const mask = size - 1;
  const isPow2 = (size & mask) === 0;

  for (let y = 0; y < size; y += 1) {
    if ((y & 7) === 0) yield;
    const ym = isPow2 ? ((y - 1) & mask) : ((y - 1 + size) % size);
    const yp = isPow2 ? ((y + 1) & mask) : ((y + 1) % size);
    const rowM = ym * size;
    const row0 = y * size;
    const rowP = yp * size;

    for (let x = 0; x < size; x += 1) {
      const xm = isPow2 ? ((x - 1) & mask) : ((x - 1 + size) % size);
      const xp = isPow2 ? ((x + 1) & mask) : ((x + 1) % size);

      const tl = heightField[rowM + xm];
      const tc = heightField[rowM + x];
      const tr = heightField[rowM + xp];
      const ml = heightField[row0 + xm];
      const mr = heightField[row0 + xp];
      const bl = heightField[rowP + xm];
      const bc = heightField[rowP + x];
      const br = heightField[rowP + xp];

      // OpenGL tangent-space: +X right, +Y up (opposite canvas +y), +Z outward
      const dX = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const dY = (bl + 2 * bc + br) - (tl + 2 * tc + tr);

      const idx = row0 + x;
      const damp = flatMask ? (1 - flatMask[idx] * 0.94) : 1;
      const nx = -dX * strength * damp;
      const ny = dY * strength * damp;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1.0);

      const o = idx * 4;
      out[o] = byteClamp((nx * invLen * 0.5 + 0.5) * 255);
      out[o + 1] = byteClamp((ny * invLen * 0.5 + 0.5) * 255);
      out[o + 2] = byteClamp((invLen * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

function createOffscreenCanvas2D(width, height) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  let canvas = null;
  if (typeof globalThis.document !== 'undefined' && typeof globalThis.document.createElement === 'function') {
    try {
      const el = globalThis.document.createElement('canvas');
      if (el && typeof el.getContext === 'function') {
        el.width = w;
        el.height = h;
        canvas = el;
      }
    } catch {
      canvas = null;
    }
  }
  if (!canvas && typeof globalThis.OffscreenCanvas === 'function') {
    try {
      canvas = new globalThis.OffscreenCanvas(w, h);
    } catch {
      canvas = null;
    }
  }
  if (!canvas) return null;
  let ctx = null;
  try {
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  } catch {
    try { ctx = canvas.getContext('2d'); } catch { return null; }
  }
  if (!ctx || typeof ctx.getImageData !== 'function') return null;
  return { canvas, ctx, width: w, height: h };
}

function resolveLightingRig(biomeOrLighting) {
  if (biomeOrLighting && typeof biomeOrLighting === 'object' && typeof biomeOrLighting.biome === 'string' && biomeOrLighting.roadTint) {
    return biomeOrLighting;
  }
  return getBiomeLighting(biomeOrLighting || 'wasteland', false);
}

// =========================================================================
// 1. GTA 6 VICE-NOIR WET ASPHALT STREET PBR TRIO (1024x1024 / 512x512 LITE)
// =========================================================================

/**
 * Generates a seamless 1024x1024 (or 512x512 on software/lite GPUs via `opts.texSize`)
 * GTA 6 Rain-Slicked Night Boulevard PBR material trio:
 * - Dark blue-charcoal micro-grain asphalt aggregate
 * - Weathered double-yellow center divider + dashed white lane lines + curb edge stripes
 * - Faded pedestrian crosswalk zebra bars worn along tire tracks
 * - Recessed cast-iron manhole covers & curb storm-drain grates
 * - Glossy dark bitumen tar repair cracks & rubber tire braking tracks
 * - Smooth organic rain puddles (zero harsh cartoon outlines)
 *
 * Returns `{ albedoTex, normalTex, roughnessTex, size, biome, dispose }`.
 */
export function generateRoadPBR(gl, biomeOrLighting = 'wasteland', opts = {}) {
  if (!gl) return null;
  const rig = resolveLightingRig(biomeOrLighting);
  const S = resolveSurfaceSize(gl, opts);
  return uploadRoadPBR(gl, finishBake(roadPixels(rig, S)), S, rig.biome || 'wasteland');
}

function* roadPixels(rig, S) {
  const biome = rig.biome || 'wasteland';
  const seed = hashString(`road_v9_${biome}`);
  const { stepShift, stepMask, invStep } = getGridSampleConfig(S);

  const isVolcanic = VOLCANIC_BIOMES.has(biome);
  const isFrozen = FROZEN_BIOMES.has(biome);
  const isBioVoid = BIO_VOID_BIOMES.has(biome);
  const frontierCrust = biome === 'eclipse' || biome === 'relay' || biome === 'molten';

  const roadTint = hexToRgb(rig.roadTint, [18, 24, 38]);
  const neonPrim = hexToRgb(rig.neonPrimary, [54, 244, 255]);
  const neonSec = hexToRgb(rig.neonSecondary, [255, 63, 124]);

  const puddleGrid = yield* buildPeriodicFbmGrid(NOISE_GRID, 4, 4, seed + 17);
  const macroGrid = yield* buildPeriodicFbmGrid(NOISE_GRID, 4, 4, seed + 131);
  const crackGridA = yield* buildPeriodicFbmGrid(NOISE_GRID, 5, 3, seed + 409);
  const crackGridB = yield* buildPeriodicFbmGrid(NOISE_GRID, 6, 3, seed + 823);
  const oilGrid = yield* buildPeriodicFbmGrid(NOISE_GRID, 4, 3, seed + 1451);

  const albedo = new Uint8Array(S * S * 4);
  const roughData = new Uint8Array(S * S * 4);
  const height = new Float32Array(S * S);
  const puddleArr = new Float32Array(S * S);

  const puddleThresh = isVolcanic ? 0.78 : (isFrozen ? 0.54 : 0.57);
  const invS = 1 / S;

  // Precompute 1D X-axis LUTs (tire ruts, rubber skids, gutters, lane lines, zebra bars)
  const tireRutLut = new Float32Array(S);
  const skidLut = new Float32Array(S);
  const gutterLut = new Float32Array(S);
  const dblYellowLut = new Float32Array(S);
  const midLaneLut = new Float32Array(S);
  const edgeLineLut = new Float32Array(S);
  const zebraBarLut = new Float32Array(S);

  for (let x = 0; x < S; x += 1) {
    const u = x * invS;
    const dl = (u - 0.30) / 0.082;
    const dr = (u - 0.70) / 0.082;
    tireRutLut[x] = clamp(Math.exp(-dl * dl) + Math.exp(-dr * dr), 0, 1);

    const s1 = (u - 0.275) / 0.015;
    const s2 = (u - 0.335) / 0.015;
    const s3 = (u - 0.665) / 0.015;
    const s4 = (u - 0.725) / 0.015;
    skidLut[x] = clamp(
      Math.exp(-s1 * s1) + Math.exp(-s2 * s2) + Math.exp(-s3 * s3) + Math.exp(-s4 * s4),
      0, 1
    );
    gutterLut[x] = (u < 0.095 || u > 0.905) ? 0.072 : 0;

    dblYellowLut[x] = Math.max(
      smoothstep(0.0085, 0.0045, Math.abs(u - 0.487)),
      smoothstep(0.0085, 0.0045, Math.abs(u - 0.513))
    );
    midLaneLut[x] = Math.max(
      smoothstep(0.008, 0.0042, Math.abs(u - 0.268)),
      smoothstep(0.008, 0.0042, Math.abs(u - 0.732))
    );
    edgeLineLut[x] = Math.max(
      smoothstep(0.010, 0.0052, Math.abs(u - 0.068)),
      smoothstep(0.010, 0.0052, Math.abs(u - 0.932))
    );
    if (u > 0.105 && u < 0.895) {
      const zp = ((u - 0.105) / 0.790) * 9.0;
      const zf = zp - Math.floor(zp);
      zebraBarLut[x] = smoothstep(0.10, 0.18, zf) * smoothstep(0.90, 0.82, zf);
    }
  }

  // Two recessed cast-iron street manhole locations (u, v, radius)
  const mh1U = 0.365, mh1V = 0.535, mhR = 0.044;
  const mh2U = 0.792, mh2V = 0.815;
  const mhBound = mhR * 1.18;
  const mhBound2 = mhBound * mhBound;
  const invMhR = 1 / mhR;

  const darkCharR = Math.min(18, roadTint[0] * 0.38 + 4);
  const darkCharG = Math.min(23, roadTint[1] * 0.43 + 6);
  const darkCharB = Math.min(35, roadTint[2] * 0.58 + 10);
  const crackWidth = frontierCrust ? .971 : isVolcanic ? 0.935 : (isBioVoid ? 0.945 : 0.974);
  const invCrackA = 1 / (0.993 - crackWidth);
  const crackWidthB = crackWidth + 0.009;
  const invCrackB = 1 / (0.996 - crackWidthB);
  const pLo = puddleThresh - 0.04;
  const invPSpan = 1 / 0.18;
  const dLo = puddleThresh - 0.18;
  const invDSpan = 1 / 0.24;
  const crackDepth = (isVolcanic || isBioVoid) ? 0.24 : 0.07;
  const crackAoMul = (isVolcanic || isBioVoid) ? 0.30 : 0.12;
  const s31 = (seed + 31) | 0;
  const s73 = (seed + 73) | 0;
  const s193 = (seed + 193) | 0;

  for (let y = 0; y < S; y += 1) {
    if ((y & 3) === 0) yield;
    const v = y * invS;
    const row = y * S;

    // Row-shared bilinear grid indices for all 5 fBm grids
    const y0 = (y >> stepShift) & 127;
    const y1 = (y0 + 1) & 127;
    const fy = (y & stepMask) * invStep;
    const oneMinusFy = 1.0 - fy;
    const r0 = y0 << 7;
    const r1 = y1 << 7;

    const dashPhase = (v * 3.0) % 1.0;
    const inLaneDash = dashPhase > 0.18 && dashPhase < 0.64;

    const inCrosswalkV = v >= 0.052 && v <= 0.168;
    const crossEdgeV = inCrosswalkV
      ? smoothstep(0.052, 0.060, v) * smoothstep(0.168, 0.160, v)
      : 0;

    const inDrainV1 = v >= 0.330 && v <= 0.440;
    const inDrainV2 = v >= 0.755 && v <= 0.865;
    const inDrainV = inDrainV1 || inDrainV2;
    const drainLocalV = inDrainV1 ? (v - 0.330) / 0.110 : (inDrainV2 ? (v - 0.755) / 0.110 : 0);

    const skidWaveV = smoothstep(0.22, 0.78, Math.sin(v * Math.PI * 2.0 + 0.7) * 0.5 + 0.5);
    const dv1 = v - mh1V;
    const dv2 = v - mh2V;
    const nearMh1Y = dv1 > -mhBound && dv1 < mhBound;
    const nearMh2Y = dv2 > -mhBound && dv2 < mhBound;
    const yHalf = y >> 1;
    const yQuarter = y >> 2;
    const yFineTerm = Math.imul(y, 668265263) + Math.imul(s31, 2147483647);
    const yMedTerm = Math.imul(yHalf, 668265263) + Math.imul(s73, 2147483647);
    const yCoarseTerm = Math.imul(yQuarter, 668265263) + Math.imul(s193, 2147483647);

    for (let x = 0; x < S; x += 1) {
      const u = x * invS;
      const idx = row + x;

      // Single shared bilinear coordinate calculation for all 5 periodic fBm grids
      const x0 = (x >> stepShift) & 127;
      const x1 = (x0 + 1) & 127;
      const fx = (x & stepMask) * invStep;
      const w00 = (1.0 - fx) * oneMinusFy;
      const w10 = fx * oneMinusFy;
      const w01 = (1.0 - fx) * fy;
      const w11 = fx * fy;
      const i00 = r0 + x0, i10 = r0 + x1, i01 = r1 + x0, i11 = r1 + x1;

      const macro = macroGrid[i00] * w00 + macroGrid[i10] * w10 + macroGrid[i01] * w01 + macroGrid[i11] * w11;
      const pNoise = puddleGrid[i00] * w00 + puddleGrid[i10] * w10 + puddleGrid[i01] * w01 + puddleGrid[i11] * w11;
      const cA = crackGridA[i00] * w00 + crackGridA[i10] * w10 + crackGridA[i01] * w01 + crackGridA[i11] * w11;
      const cB = crackGridB[i00] * w00 + crackGridB[i10] * w10 + crackGridB[i01] * w01 + crackGridB[i11] * w11;
      const oilN = oilGrid[i00] * w00 + oilGrid[i10] * w10 + oilGrid[i01] * w01 + oilGrid[i11] * w11;

      // Fast inline multi-scale asphalt mineral grain hash
      let h1 = (Math.imul(x, 374761393) + yFineTerm) | 0;
      h1 = Math.imul(h1 ^ (h1 >>> 13), 1274126177) | 0;
      const grainFine = ((h1 ^ (h1 >>> 16)) >>> 0) * 2.3283064365386963e-10;

      let h2 = (Math.imul(x >> 1, 374761393) + yMedTerm) | 0;
      h2 = Math.imul(h2 ^ (h2 >>> 13), 1274126177) | 0;
      const grainMed = ((h2 ^ (h2 >>> 16)) >>> 0) * 2.3283064365386963e-10;

      let h3 = (Math.imul(x >> 2, 374761393) + yCoarseTerm) | 0;
      h3 = Math.imul(h3 ^ (h3 >>> 13), 1274126177) | 0;
      const grainCoarse = ((h3 ^ (h3 >>> 16)) >>> 0) * 2.3283064365386963e-10;

      const pebble = grainFine * 0.46 + grainMed * 0.36 + grainCoarse * 0.18;

      const tireRut = tireRutLut[x];
      const puddleRaw = pNoise + tireRut * 0.06 + gutterLut[x] - 0.025;
      let pt = (puddleRaw - pLo) * invPSpan;
      let puddle = pt <= 0 ? 0 : pt >= 1 ? 1 : pt * pt * (3 - 2 * pt);
      let dt = (puddleRaw - dLo) * invDSpan;
      const dampHalo = dt <= 0 ? 0 : dt >= 1 ? 1 : dt * dt * (3 - 2 * dt);

      // Organic fissures & glossy bitumen tar repair ribbons
      const ridgeA = 1.0 - Math.abs(cA * 2.0 - 1.0);
      const ridgeB = 1.0 - Math.abs(cB * 2.0 - 1.0);
      let ctA = (ridgeA - crackWidth) * invCrackA;
      ctA = ctA <= 0 ? 0 : ctA >= 1 ? 1 : ctA * ctA * (3 - 2 * ctA);
      let ctB = (ridgeB - crackWidthB) * invCrackB;
      ctB = ctB <= 0 ? 0 : ctB >= 1 ? 1 : ctB * ctB * (3 - 2 * ctB);
      // Reserve contrast for threats in the centre lanes. Outer seams can
      // still pick up the reactor light near the loading docks and gutters.
      const seam = ctA > ctB * 0.68 ? ctA : ctB * 0.68;
      const crack = frontierCrust ? seam * (.36 + Math.abs(u-.5)*.75) : seam;

      let tarSeal = 0;
      if (!isVolcanic && !isBioVoid && ridgeA > 0.958 && macro > 0.28) {
        let tt = (ridgeA - 0.958) * 37.037037;
        tt = tt >= 1 ? 1 : tt * tt * (3 - 2 * tt);
        let mt = (macro - 0.28) * 2.941176;
        mt = mt >= 1 ? 1 : mt * mt * (3 - 2 * mt);
        tarSeal = tt * mt;
      }

      let r = darkCharR + (macro - 0.5) * 4.8 + (pebble - 0.5) * 6.2;
      let g = darkCharG + (macro - 0.5) * 5.2 + (pebble - 0.5) * 6.6;
      let b = darkCharB + (macro - 0.5) * 6.8 + (pebble - 0.5) * 7.8;

      if (grainFine > 0.972 && puddle < 0.35) {
        const sp = (grainFine - 0.972) * 225;
        r += sp * 0.78; g += sp * 0.94; b += sp * 1.18;
      }

      const skid = skidLut[x] * skidWaveV * (0.55 + 0.45 * grainMed);
      const rutDark = 1.0 - tireRut * 0.14 - skid * 0.22;
      r *= rutDark; g *= rutDark; b *= rutDark;

      let oilPatch = 0;
      if (oilN > 0.74 && dampHalo > 0.02 && !isVolcanic && !isFrozen) {
        let ot = (oilN - 0.74) * 7.142857;
        ot = ot >= 1 ? 1 : ot * ot * (3 - 2 * ot);
        oilPatch = ot * (1 - puddle * 0.5) * dampHalo;
        if (oilPatch > 0.02) {
          const phase = oilN * 24.0 + u * 8.0;
          r += (Math.sin(phase) * 0.5 + 0.5) * 8 * oilPatch;
          g += (Math.sin(phase + 2.1) * 0.5 + 0.5) * 8 * oilPatch;
          b += (Math.sin(phase + 4.2) * 0.5 + 0.5) * 12 * oilPatch;
        }
      }

      // --- CRISP WEATHERED GTA 6 ROAD MARKINGS (1D LUT driven!) ---
      let paintMask = 0;
      let paintIsYellow = false;
      const dyL = dblYellowLut[x];
      const mlL = (inLaneDash && !inCrosswalkV) ? midLaneLut[x] : 0;
      const elL = edgeLineLut[x];
      const zbL = crossEdgeV > 0.01 ? zebraBarLut[x] : 0;

      if (dyL > 0 || mlL > 0 || elL > 0 || zbL > 0) {
        let wt = (macro * 0.62 + grainMed * 0.38 - 0.22) * 3.333333;
        const wearMask = wt <= 0 ? 0 : wt >= 1 ? 1 : wt * wt * (3 - 2 * wt);
        if (dyL > 0) {
          paintMask = dyL * (0.52 + 0.48 * wearMask);
          paintIsYellow = true;
        }
        if (mlL > 0) {
          const v2 = mlL * (0.48 + 0.52 * wearMask);
          if (v2 > paintMask) { paintMask = v2; paintIsYellow = false; }
        }
        if (elL > 0) {
          const v3 = elL * (0.48 + 0.52 * wearMask);
          if (v3 > paintMask) { paintMask = v3; paintIsYellow = false; }
        }
        if (zbL > 0) {
          const rutAbrasion = Math.max(0.22, 1.0 - tireRut * 0.58 - skid * 0.35);
          const v4 = zbL * crossEdgeV * rutAbrasion * (0.36 + 0.64 * wearMask) * 0.76;
          if (v4 > paintMask) { paintMask = v4; paintIsYellow = false; }
        }
        if (paintMask > 0.01) {
          const pr = paintIsYellow ? 218 : 186;
          const pg = paintIsYellow ? 168 : 200;
          const pb = paintIsYellow ? 38 : 218;
          const pm = paintMask * 0.76;
          r += (pr - r) * pm;
          g += (pg - g) * pm;
          b += (pb - b) * pm;
        }
      }

      if (isFrozen) {
        const frost = Math.min(1, crack * 0.65 + (macro > 0.60 ? Math.min(1, (macro - 0.60) * 3.846) : 0) * 0.22 * (1 - puddle));
        r += (150 - r) * frost * 0.45;
        g += (208 - g) * frost * 0.45;
        b += (242 - b) * frost * 0.52;
      }

      const wetFactor = Math.min(0.22, dampHalo * 0.10 + puddle * 0.14);
      r *= (1 - wetFactor);
      g *= (1 - wetFactor);
      b *= (1 - wetFactor * 0.92);

      const dryWeight = 1.0 - puddle * 0.88;
      let hVal =
        0.50
        + ((macro - 0.5) * 0.055 + (pebble - 0.5) * 0.085) * dryWeight
        - tireRut * 0.03
        + paintMask * 0.022
        - crack * crackDepth * dryWeight;

      let rough = 0.56 - tireRut * 0.12 - skid * 0.10 - paintMask * 0.08 + (pebble - 0.5) * 0.07;
      rough = rough * (1 - dampHalo * 0.42) + 0.24 * (dampHalo * 0.42);
      rough = rough * (1 - puddle) + 0.06 * puddle;
      if (isFrozen) rough = Math.min(rough, 0.16 + (1 - puddle) * 0.26);
      if (oilPatch > 0.1) rough = Math.min(rough, 0.18);

      let ao = 0.95 - crack * crackAoMul - (1 - pebble) * 0.06 * dryWeight - tireRut * 0.04;
      if (ao < 0.58) ao = 0.58;

      if (tarSeal > 0.05) {
        const ts = tarSeal * 0.72;
        r *= (1 - ts * 0.55);
        g *= (1 - ts * 0.55);
        b *= (1 - ts * 0.50);
        rough = rough * (1 - ts) + 0.17 * ts;
        hVal += ts * 0.025;
      }

      let emissive = 0;
      if (crack > 0.02) {
        if (isVolcanic) {
          const core = smoothstep(0.35, 0.92, crack);
          r = r * (1 - crack * 0.7) + (255 * core + 190 * crack * (1 - core));
          g = g * (1 - crack * 0.7) + (155 * core + 48 * crack * (1 - core));
          b = b * (1 - crack * 0.7) + (34 * core + 10 * crack * (1 - core));
          emissive = Math.min(1, crack * 1.15);
        } else if (isBioVoid) {
          const core = smoothstep(0.40, 0.92, crack);
          r = r * (1 - crack * 0.65) + neonPrim[0] * core * 0.95;
          g = g * (1 - crack * 0.65) + neonPrim[1] * core * 0.95;
          b = b * (1 - crack * 0.65) + neonPrim[2] * core * 0.95;
          emissive = Math.min(1, crack * 0.82);
        } else {
          const cDark = 1 - crack * 0.24;
          r *= cDark; g *= cDark; b *= cDark;
        }
      }

      // --- RECESSED CAST-IRON MANHOLE COVERS (AABB early-out skips >99% pixels!) ---
      if (nearMh1Y || nearMh2Y) {
        let hitMh = false, lu = 0, lv = 0, d2 = 9;
        if (nearMh1Y) {
          const du = u - mh1U;
          if (du > -mhBound && du < mhBound) {
            const c2 = du * du + dv1 * dv1;
            if (c2 < mhBound2) { hitMh = true; lu = du * invMhR; lv = dv1 * invMhR; d2 = c2; }
          }
        }
        if (!hitMh && nearMh2Y) {
          const du = u - mh2U;
          if (du > -mhBound && du < mhBound) {
            const c2 = du * du + dv2 * dv2;
            if (c2 < mhBound2) { hitMh = true; lu = du * invMhR; lv = dv2 * invMhR; d2 = c2; }
          }
        }
        if (hitMh) {
          const nr = Math.sqrt(d2) * invMhR;
          if (nr > 0.96 && nr <= 1.15) {
            const seam = smoothstep(1.15, 1.04, nr) * smoothstep(0.96, 1.01, nr);
            r += (34 - r) * seam * 0.55;
            g += (38 - g) * seam * 0.55;
            b += (46 - b) * seam * 0.55;
            hVal -= seam * 0.14;
            ao = Math.min(ao, 1.0 - seam * 0.52);
            puddle *= (1 - seam * 0.8);
          } else if (nr <= 0.96) {
            const ringGroove = (Math.abs(nr - 0.86) < 0.045 || Math.abs(nr - 0.52) < 0.04) ? 1 : 0;
            const waffle = (Math.sin((lu + lv) * 28.0) * Math.sin((lu - lv) * 28.0)) > 0.15 ? 1 : 0;
            const spoke = (Math.abs(lu) < 0.07 || Math.abs(lv) < 0.07) && nr > 0.20 ? 1 : 0;
            const keyhole = nr < 0.14 ? 1 : 0;
            const ironBase = 36 + (grainFine - 0.5) * 10 + (waffle ? 10 : 0) - (ringGroove ? 16 : 0);
            r = ironBase * 0.94 + (macro > 0.6 ? 6 : 0);
            g = ironBase * 0.96;
            b = ironBase * 1.06;
            if (keyhole) { r *= 0.45; g *= 0.45; b *= 0.48; }
            hVal = 0.47 + (waffle && !ringGroove ? 0.08 : 0) + (spoke ? 0.04 : 0) - (ringGroove ? 0.12 : 0) - (keyhole ? 0.16 : 0);
            rough = clamp(0.24 + (1 - waffle) * 0.18 - puddle * 0.14, 0.08, 0.55);
            ao = ringGroove || keyhole ? 0.42 : 0.88;
            puddle *= 0.35;
          }
        }
      }

      // --- CURB STORM-DRAIN CAST-IRON GRATES ---
      if (inDrainV && (u <= 0.056 || u >= 0.944)) {
        const inDrainL = u >= 0.012 && u <= 0.056;
        const inDrainR = u >= 0.944 && u <= 0.988;
        if (inDrainL || inDrainR) {
          const du = inDrainL ? (u - 0.012) * 22.727273 : (u - 0.944) * 22.727273;
          const dv = drainLocalV;
          const isFrame = du < 0.14 || du > 0.86 || dv < 0.08 || dv > 0.92;
          const barPhase = (dv * 9.0) % 1.0;
          const isBar = barPhase < 0.44 || Math.abs(du - 0.5) < 0.09;
          if (isFrame || isBar) {
            const metal = 40 + (grainFine - 0.5) * 10;
            r = metal * 0.90; g = metal * 0.96; b = metal * 1.10;
            hVal = isFrame ? 0.46 : 0.43;
            rough = 0.28;
            ao = 0.80;
            puddle *= 0.2;
          } else {
            r = 4; g = 6; b = 10;
            hVal = 0.12;
            rough = 0.88;
            ao = 0.34;
            puddle = 0.0;
          }
        }
      }

      if (oilPatch > 0.35 && !isVolcanic && !isFrozen) {
        r = r * 0.95 + neonSec[0] * 0.05;
        b = b * 0.95 + neonSec[2] * 0.05;
      }

      puddleArr[idx] = puddle;
      height[idx] = hVal;

      const o = idx * 4;
      albedo[o] = r <= 0 ? 0 : r >= 255 ? 255 : (r + 0.5) | 0;
      albedo[o + 1] = g <= 0 ? 0 : g >= 255 ? 255 : (g + 0.5) | 0;
      albedo[o + 2] = b <= 0 ? 0 : b >= 255 ? 255 : (b + 0.5) | 0;
      albedo[o + 3] = 255;

      const rByte = (rough <= 0.05 ? 0.05 : rough >= 0.90 ? 0.90 : rough) * 255;
      roughData[o] = (rByte + 0.5) | 0;
      roughData[o + 1] = puddle <= 0 ? 0 : puddle >= 1 ? 255 : (puddle * 255 + 0.5) | 0;
      roughData[o + 2] = ao <= 0.30 ? 77 : ao >= 1 ? 255 : (ao * 255 + 0.5) | 0;
      roughData[o + 3] = emissive <= 0 ? 0 : emissive >= 1 ? 255 : (emissive * 255 + 0.5) | 0;
    }
  }

  const normalData = yield* heightFieldToNormalMap(height, S, S >= 1024 ? 1.85 : 1.35, puddleArr);

  return { albedo, normalData, roughData };
}

function uploadRoadPBR(gl, { albedo, normalData, roughData }, S, biome) {
  const texOpts = { width: S, height: S, wrap: gl.REPEAT, mipmap: true, anisotropy: 4 };
  const albedoTex = uploadTexture2D(gl, albedo, texOpts);
  const normalTex = uploadTexture2D(gl, normalData, texOpts);
  const roughnessTex = uploadTexture2D(gl, roughData, texOpts);

  let disposed = false;
  return {
    albedoTex,
    normalTex,
    roughnessTex,
    wetMask: makeWetMask(roughData,S),
    size: S,
    biome,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (albedoTex) gl.deleteTexture(albedoTex);
      if (normalTex) gl.deleteTexture(normalTex);
      if (roughnessTex) gl.deleteTexture(roughnessTex);
    },
  };
}

// =========================================================================
// 2. FORTRESS CONCRETE / TITANIUM RAMPART PBR + PROGRESSIVE WALL CRACKS
// =========================================================================

/**
 * Generates a seamless tileable `S x S` progressive concrete fracture + exposed
 * ribbed steel rebar texture (`RGBA8`) for 3-stage rampart destruction (<70% / <40% / <20% HP).
 *
 * Channels:
 * - `R`: Progressive fracture threshold (`0.72..1.0` primary cracks, `0.42..0.72` secondary branches, `0.15..0.42` spall/crazing)
 * - `G`: Tangent-space bevel normal X (`nx * 0.5 + 0.5`)
 * - `B`: Tangent-space bevel normal Y (`ny * 0.5 + 0.5`)
 * - `A`: Fracture cavity alpha (`0.35..0.75`) + exposed steel rebar mask (`0.84..1.0`)
 */
function* generateRampartCrackBuffer(S, seed) {
  const crackField = new Float32Array(S * S); // progressive threshold R in [0..1]
  const spallField = new Float32Array(S * S); // spalled crater depth in [0..1]
  const crackHeight = new Float32Array(S * S);
  crackHeight.fill(0.5);

  const mask = S - 1;
  const scaleFactor = S / 512;

  // Deterministic PRNG for branching fracture walks
  let rngState = (seed ^ 0x51a7b39d) >>> 0;
  function rand() {
    rngState = (rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function stampDisk(cx, cy, rad, threshVal, depthVal, isSpall) {
    const rInt = Math.ceil(rad);
    const r2 = rad * rad;
    const invR = 1 / Math.max(0.5, rad);
    for (let dy = -rInt; dy <= rInt; dy += 1) {
      const yy = (cy + dy) & mask;
      const row = yy * S;
      for (let dx = -rInt; dx <= rInt; dx += 1) {
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        const xx = (cx + dx) & mask;
        const idx = row + xx;
        const f = 1.0 - Math.sqrt(d2) * invR;
        const fall = f * f * (3 - 2 * f);
        const tv = threshVal * (0.45 + 0.55 * fall);
        if (tv > crackField[idx]) crackField[idx] = tv;
        if (isSpall) {
          const sv = fall * depthVal;
          if (sv > spallField[idx]) spallField[idx] = sv;
        }
        const hDrop = 0.5 - fall * depthVal * 0.45;
        if (hDrop < crackHeight[idx]) crackHeight[idx] = hDrop;
      }
    }
  }

  function traceBranch(startX, startY, angle, steps, baseRad, threshVal, depthVal, branchDepth) {
    let px = startX;
    let py = startY;
    let ang = angle;
    const stepLen = 3.2 * scaleFactor;
    for (let i = 0; i < steps; i += 1) {
      const prog = i / Math.max(1, steps);
      ang += (rand() - 0.5) * 0.56;
      const nx = px + Math.cos(ang) * stepLen;
      const ny = py + Math.sin(ang) * stepLen;
      const rad = Math.max(0.95 * scaleFactor, baseRad * (1.0 - prog * 0.62));
      const tv = threshVal * (1.0 - prog * 0.18);

      // Sub-step stamp for crisp continuous crack line
      const subSteps = Math.max(2, Math.ceil(stepLen / Math.max(1.0, rad * 0.55)));
      for (let s = 0; s < subSteps; s += 1) {
        const frac = s / subSteps;
        const sx = Math.round(px + (nx - px) * frac);
        const sy = Math.round(py + (ny - py) * frac);
        stampDisk(sx, sy, rad, tv, depthVal, false);
      }

      // Spawn secondary / tertiary fracture forks
      if (branchDepth > 0 && i > 2 && i < steps - 3 && rand() < (branchDepth === 2 ? 0.24 : 0.16)) {
        const forkDir = rand() < 0.5 ? -1 : 1;
        const forkAng = ang + forkDir * (0.42 + rand() * 0.62);
        const childThresh = branchDepth === 2 ? (0.56 + rand() * 0.16) : (0.28 + rand() * 0.16);
        traceBranch(
          nx, ny, forkAng,
          Math.floor(steps * (0.42 + rand() * 0.35)),
          rad * 0.72,
          childThresh,
          depthVal * 0.75,
          branchDepth - 1
        );
      }

      px = nx;
      py = ny;
    }
  }

  // 1. Primary impact fracture hubs & major branching fault trunks (visible below 70% HP!)
  const impactHubs = [];
  for (let h = 0; h < 6; h += 1) {
    yield;
    const hx = Math.floor(((h + 0.22 + rand() * 0.55) / 6) * S) & mask;
    const hy = Math.floor((0.20 + rand() * 0.64) * S) & mask;
    impactHubs.push({ x: hx, y: hy, rad: (16 + rand() * 14) * scaleFactor });

    // Radiate 3-4 jagged major primary cracks from each fortress impact node
    const rays = 3 + (h & 1);
    for (let r = 0; r < rays; r += 1) {
      const ang = (r / rays) * Math.PI * 2 + (rand() - 0.5) * 0.7;
      traceBranch(
        hx, hy, ang,
        Math.floor(18 + rand() * 16),
        (2.4 + rand() * 1.1) * scaleFactor,
        0.86 + rand() * 0.14,
        0.92,
        2
      );
    }

    // Angular chipped concrete spall pocket around impact hub (reveals exposed rebar below 40% / 20% HP!)
    const lobes = 5;
    for (let l = 0; l < lobes; l += 1) {
      const a = (l / lobes) * Math.PI * 2 + rand() * 0.8;
      const dist = (4 + rand() * 9) * scaleFactor;
      const lx = Math.round(hx + Math.cos(a) * dist);
      const ly = Math.round(hy + Math.sin(a) * dist);
      const lr = (8 + rand() * 9) * scaleFactor;
      stampDisk(lx, ly, lr, 0.34 + rand() * 0.20, 0.82, true);
    }
  }

  // 2. Compute tangent bevel normals from fractured heightfield & weave exposed steel rebar inside spall pockets
  const out = new Uint8Array(S * S * 4);
  const rebarPitch = Math.max(8, Math.round(14 * scaleFactor));
  const rebarHalfW = Math.max(1.2, 2.0 * scaleFactor);

  for (let y = 0; y < S; y += 1) {
    if ((y & 3) === 0) yield;
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    const rowM = ym * S;
    const row0 = y * S;
    const rowP = yp * S;

    const rebarHMod = Math.abs((y % rebarPitch) - rebarPitch * 0.5);
    const onHBar = rebarHMod < rebarHalfW;

    for (let x = 0; x < S; x += 1) {
      const idx = row0 + x;
      const crackVal = crackField[idx];
      const spallVal = spallField[idx];
      const o = idx * 4;

      if (crackVal < 0.04 && spallVal < 0.04) {
        out[o] = 0;
        out[o + 1] = 128;
        out[o + 2] = 128;
        out[o + 3] = 0;
        continue;
      }

      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;
      const dX =
        (crackHeight[rowM + xp] + 2 * crackHeight[row0 + xp] + crackHeight[rowP + xp])
        - (crackHeight[rowM + xm] + 2 * crackHeight[row0 + xm] + crackHeight[rowP + xm]);
      const dY =
        (crackHeight[rowP + xm] + 2 * crackHeight[rowP + x] + crackHeight[rowP + xp])
        - (crackHeight[rowM + xm] + 2 * crackHeight[rowM + x] + crackHeight[rowM + xp]);

      let nx = -dX * 4.5;
      let ny = dY * 4.5;

      // Exposed ribbed steel rebar grid visible inside deep spalled cavities
      const rebarVMod = Math.abs((x % rebarPitch) - rebarPitch * 0.5);
      const onVBar = rebarVMod < rebarHalfW;
      let alphaOut = clamp(Math.max(crackVal * 0.72, spallVal * 0.68), 0, 0.76);

      if (spallVal > 0.36 && (onHBar || onVBar)) {
        const distBar = onHBar && onVBar
          ? Math.min(rebarHMod, rebarVMod)
          : (onHBar ? rebarHMod : rebarVMod);
        const barProf = clamp(1.0 - distBar / rebarHalfW, 0, 1);
        // Subtle steel rebar diagonal ribs
        const rib = Math.sin((onHBar ? x : y) * (0.95 / scaleFactor)) * 0.14;
        alphaOut = clamp(0.84 + barProf * 0.16 + rib * 0.04, 0.82, 1.0);
        if (onHBar) ny += ((y % rebarPitch) - rebarPitch * 0.5) / rebarHalfW * 0.85;
        if (onVBar) nx -= ((x % rebarPitch) - rebarPitch * 0.5) / rebarHalfW * 0.85;
      }

      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1.0);
      out[o] = byteClamp(clamp(crackVal, 0, 1) * 255);
      out[o + 1] = byteClamp((nx * invLen * 0.5 + 0.5) * 255);
      out[o + 2] = byteClamp((ny * invLen * 0.5 + 0.5) * 255);
      out[o + 3] = byteClamp(alphaOut * 255);
    }
  }

  return out;
}

/**
 * Generates a seamless 1024x1024 (or 512x512 on software/lite GPUs via `opts.texSize`)
 * Armored Fortress Rampart PBR material set:
 * - Brushed dark-titanium diamond-plate command deck & beveled glacis armor
 * - Reinforced concrete panels with bolted expansion joints & recessed hex bolts
 * - Crisp yellow-black tactical warning chevrons & cyber LED rim
 * - Dedicated `crackTex` (progressive branching concrete fracture + exposed rebar alpha/normal map)
 *
 * Returns `{ albedoTex, normalTex, roughnessTex, crackTex, size, biome, dispose }`.
 */
export function generateRampartPBR(gl, biomeOrLighting = 'wasteland', opts = {}) {
  if (!gl) return null;
  const rig = resolveLightingRig(biomeOrLighting);
  const S = resolveSurfaceSize(gl, opts);
  return uploadRampartPBR(gl, finishBake(rampartPixels(rig, S)), S, rig.biome || 'wasteland');
}

function* rampartPixels(rig, S) {
  const biome = rig.biome || 'wasteland';
  const seed = hashString(`rampart_v9_${biome}`);
  const { stepShift, stepMask, invStep } = getGridSampleConfig(S);
  const pxScale = S / 512;

  const neonPrim = hexToRgb(rig.neonPrimary, [54, 244, 255]);
  const grimeGrid = yield* buildPeriodicFbmGrid(NOISE_GRID, 4, 4, seed + 53);
  const concreteGrid = yield* buildPeriodicFbmGrid(NOISE_GRID, 8, 3, seed + 227);

  const albedo = new Uint8Array(S * S * 4);
  const roughData = new Uint8Array(S * S * 4);
  const height = new Float32Array(S * S);

  const panels = 4;
  const panelSize = S / panels;
  const panelMask = panelSize - 1;
  const invPanel = 1 / panelSize;
  const invPxScale = 1 / pxScale;
  const invS = 1 / S;
  const panelShift = S >= 1024 ? 8 : (S >= 512 ? 7 : 6);

  // Power-of-two diamond-plate tread cell (32px at 1024, 16px at 512, 8px at 256)
  const diamondShift = S >= 1024 ? 5 : (S >= 512 ? 4 : 3);
  const diamondCell = 1 << diamondShift;
  const diamondMask = diamondCell - 1;
  const invDiamondCell = 1 / diamondCell;
  const dripShift = S >= 1024 ? 2 : 1;
  const s91 = (seed + 91) | 0;
  const s177 = (seed + 177) | 0;
  const s307 = (seed + 307) | 0;

  for (let y = 0; y < S; y += 1) {
    if ((y & 3) === 0) yield;
    const v = y * invS;
    const row = y * S;
    const py = y & panelMask;
    const pyNorm = py * invPanel;
    const py512 = py * invPxScale;
    const edgeY = Math.min(py, panelSize - 1 - py) * invPxScale;
    const panelRow = y >> panelShift;

    const y0 = (y >> stepShift) & 127;
    const y1 = (y0 + 1) & 127;
    const fy = (y & stepMask) * invStep;
    const oneMinusFy = 1.0 - fy;
    const r0 = y0 << 7;
    const r1 = y1 << 7;

    const byBolt = Math.min(Math.abs(py512 - 14), Math.abs(py512 - 114));
    const nearBoltY = byBolt < 6.6;
    const tieY = Math.min(Math.abs(py512 - 40), Math.abs(py512 - 88));
    const nearTieY = tieY < 3.1;
    const dcy = y >> diamondShift;
    const fyDia = (y & diamondMask) * invDiamondCell - 0.5;
    const dripDecay = Math.exp(-pyNorm * 4.5) * 1.45;
    const yGrainTerm = Math.imul(y, 668265263) + Math.imul(s91, 2147483647);
    const yBrushTerm = Math.imul(y, 668265263) + Math.imul(s177, 2147483647);
    const yDripTerm = Math.imul(panelRow, 668265263) + Math.imul(s307, 2147483647);

    const inHazardBand = v >= 0.025 && v <= 0.108;
    const inLedStrip = v >= 0.118 && v <= 0.132;
    const inDeckRegion = v >= 0.21;

    for (let x = 0; x < S; x += 1) {
      const u = x * invS;
      const idx = row + x;
      const px = x & panelMask;
      const pxNorm = px * invPanel;
      const px512 = px * invPxScale;
      const edgeX = Math.min(px, panelSize - 1 - px) * invPxScale;
      const edgeDist = edgeX < edgeY ? edgeX : edgeY;
      const panelCol = x >> panelShift;

      const x0 = (x >> stepShift) & 127;
      const x1 = (x0 + 1) & 127;
      const fx = (x & stepMask) * invStep;
      const w00 = (1.0 - fx) * oneMinusFy;
      const w10 = fx * oneMinusFy;
      const w01 = (1.0 - fx) * fy;
      const w11 = fx * fy;
      const i00 = r0 + x0, i10 = r0 + x1, i01 = r1 + x0, i11 = r1 + x1;
      const grime = grimeGrid[i00] * w00 + grimeGrid[i10] * w10 + grimeGrid[i01] * w01 + grimeGrid[i11] * w11;
      const conc = concreteGrid[i00] * w00 + concreteGrid[i10] * w10 + concreteGrid[i01] * w01 + concreteGrid[i11] * w11;

      let h1 = (Math.imul(x, 374761393) + yGrainTerm) | 0;
      h1 = Math.imul(h1 ^ (h1 >>> 13), 1274126177) | 0;
      const grain = ((h1 ^ (h1 >>> 16)) >>> 0) * 2.3283064365386963e-10;

      let h2 = (Math.imul(x >> 2, 374761393) + yBrushTerm) | 0;
      h2 = Math.imul(h2 ^ (h2 >>> 13), 1274126177) | 0;
      const brush = ((h2 ^ (h2 >>> 16)) >>> 0) * 2.3283064365386963e-10;

      const isSeam = edgeDist < 2.6;
      const isBevelEdge = edgeDist >= 2.6 && edgeDist < 9.5;
      let bevel = 1.0;
      if (isBevelEdge) {
        const bt = (edgeDist - 2.0) * 0.1333333;
        bevel = bt <= 0 ? 0 : bt >= 1 ? 1 : bt * bt * (3 - 2 * bt);
      }
      const isTitaniumPanel = ((panelCol + panelRow) & 1) === 0 || edgeDist < 16;

      // AABB-culled corner hex bolts (skips >99% pixels!)
      let boltDist = 99;
      if (nearBoltY) {
        const bx = Math.min(Math.abs(px512 - 14), Math.abs(px512 - 114));
        if (bx < 6.6) boltDist = Math.sqrt(bx * bx + byBolt * byBolt);
      }
      const isBoltHead = boltDist < 4.8;
      const isBoltRing = boltDist >= 4.8 && boltDist < 6.5;

      // AABB-culled cast-concrete formwork tie-holes
      let isTieHole = false;
      if (!isTitaniumPanel && !inHazardBand && nearTieY) {
        const tieX = Math.abs(px512 - 64);
        if (tieX < 3.1 && (tieX * tieX + tieY * tieY) < 9.0) isTieHole = true;
      }

      // Alternating 45° / -45° stamped titanium diamond-plate tread lugs
      let diamondLug = 0;
      if (isTitaniumPanel && inDeckRegion && edgeDist >= 11 && !isBoltHead && !isBoltRing) {
        const dcx = x >> diamondShift;
        const fxDia = (x & diamondMask) * invDiamondCell - 0.5;
        const flip = ((dcx + dcy) & 1) === 0 ? 1 : -1;
        const rx = (fxDia + fyDia * flip) * 0.7071;
        const ry = (-fxDia * flip + fyDia) * 0.7071;
        const lugD = rx * rx * 10.405827 + ry * ry * 82.644628;
        if (lugD < 1.0) {
          const lt = (1.0 - lugD) * 1.333333;
          diamondLug = lt >= 1 ? 1 : lt * lt * (3 - 2 * lt);
        }
      }

      let h3 = (Math.imul(x >> dripShift, 374761393) + yDripTerm) | 0;
      h3 = Math.imul(h3 ^ (h3 >>> 13), 1274126177) | 0;
      const dripNoise = ((h3 ^ (h3 >>> 16)) >>> 0) * 2.3283064365386963e-10;
      const dripStrength = dripNoise > 0.62 ? dripDecay * (dripNoise - 0.62) : 0;

      let r, g, b;
      let rough, metallic, ao;
      let hVal = 0.56;
      let emissive = 0;

      if (isTitaniumPanel) {
        const base = 60 + (brush - 0.5) * 16 + (grime - 0.5) * 18 + diamondLug * 26;
        r = base * 0.88;
        g = base * 0.99;
        b = base * 1.15;
        rough = 0.28 + (grime - 0.5) * 0.16 + (grain - 0.5) * 0.06 - diamondLug * 0.10;
        metallic = 0.86;
        ao = 0.94 + diamondLug * 0.05;
        hVal = 0.62 + (brush - 0.5) * 0.04 + diamondLug * 0.18;
      } else {
        const base = 54 + (conc - 0.5) * 28 + (grain - 0.5) * 15;
        r = base * 0.96;
        g = base * 0.99;
        b = base * 1.06;
        rough = 0.74 + (conc - 0.5) * 0.18;
        metallic = 0.08;
        ao = 0.90 - (1 - conc) * 0.15;
        hVal = 0.52 + (conc - 0.5) * 0.11 + (grain - 0.5) * 0.05;
        if (isTieHole) {
          r *= 0.36; g *= 0.38; b *= 0.42;
          ao = 0.35; hVal = 0.20;
        }
      }

      if (isBevelEdge) {
        const lift = (1 - bevel) * 24;
        r += lift; g += lift * 1.05; b += lift * 1.14;
        rough = Math.min(rough, 0.24);
        metallic = Math.max(metallic, 0.80);
        hVal = 0.22 + bevel * 0.40;
      }

      if (isSeam) {
        r *= 0.22; g *= 0.24; b *= 0.28;
        rough = 0.86;
        metallic = 0.20;
        ao = 0.26;
        hVal = 0.08;
      }

      if (isBoltRing) {
        r *= 0.32; g *= 0.34; b *= 0.38;
        ao = 0.36;
        hVal = 0.24;
      } else if (isBoltHead) {
        const cap = 1.0 - (boltDist * 0.208333) * 0.34;
        const innerSocket = boltDist < 1.85 ? 0.42 : 1.0;
        r = 134 * cap * innerSocket;
        g = 148 * cap * innerSocket;
        b = 166 * cap * innerSocket;
        rough = innerSocket < 1 ? 0.72 : 0.20;
        metallic = 0.94;
        ao = innerSocket < 1 ? 0.45 : 0.96;
        hVal = innerSocket < 1 ? 0.45 : (0.86 - (boltDist * 0.208333) * 0.16);
      }

      if (inHazardBand && !isSeam) {
        const stripe = (((u * 12.0 + v * 12.0) % 1.0) + 1.0) % 1.0;
        const isYellow = stripe < 0.52;
        const antiAlias = smoothstep(0.0, 0.025, stripe) * smoothstep(0.54, 0.50, stripe);
        const chip = smoothstep(0.22, 0.42, grime * 0.65 + conc * 0.35);
        const tr = 18 + 216 * antiAlias;
        const tg = 20 + 154 * antiAlias;
        const tb = 24;
        const blend = 0.88 * chip;
        r += (tr - r) * blend;
        g += (tg - g) * blend;
        b += (tb - b) * blend;
        rough = rough * (1 - blend) + (isYellow ? 0.40 : 0.62) * blend;
        metallic *= (1 - blend * 0.82);
      }

      if (inLedStrip && !isSeam) {
        if (pxNorm > 0.14 && pxNorm < 0.86) {
          r = neonPrim[0];
          g = neonPrim[1];
          b = neonPrim[2];
          rough = 0.14;
          metallic = 0.12;
          emissive = 0.94;
          hVal = 0.72;
        }
      }

      if (dripStrength > 0.02 && emissive === 0) {
        const ds = dripStrength > 0.42 ? 0.42 : dripStrength;
        const dark = 1 - ds;
        r *= dark; g *= dark; b *= dark;
        rough = rough - dripStrength * 0.22;
        if (rough < 0.16) rough = 0.16;
        ao *= (1 - dripStrength * 0.25);
      }

      height[idx] = hVal;

      const o = idx * 4;
      albedo[o] = r <= 0 ? 0 : r >= 255 ? 255 : (r + 0.5) | 0;
      albedo[o + 1] = g <= 0 ? 0 : g >= 255 ? 255 : (g + 0.5) | 0;
      albedo[o + 2] = b <= 0 ? 0 : b >= 255 ? 255 : (b + 0.5) | 0;
      albedo[o + 3] = 255;

      const rC = rough < 0.06 ? 0.06 : rough > 0.96 ? 0.96 : rough;
      const mC = metallic < 0 ? 0 : metallic > 1 ? 1 : metallic;
      const aC = ao < 0.2 ? 0.2 : ao > 1 ? 1 : ao;
      roughData[o] = (rC * 255 + 0.5) | 0;
      roughData[o + 1] = (mC * 255 + 0.5) | 0;
      roughData[o + 2] = (aC * 255 + 0.5) | 0;
      roughData[o + 3] = emissive <= 0 ? 0 : emissive >= 1 ? 255 : (emissive * 255 + 0.5) | 0;
    }
  }

  const normalData = yield* heightFieldToNormalMap(height, S, S >= 1024 ? 4.4 : 3.8, null);
  const crackData = yield* generateRampartCrackBuffer(S, seed + 9001);

  return { albedo, normalData, roughData, crackData };
}

function uploadRampartPBR(gl, { albedo, normalData, roughData, crackData }, S, biome) {
  const texOpts = { width: S, height: S, wrap: gl.REPEAT, mipmap: true, anisotropy: 4 };
  const albedoTex = uploadTexture2D(gl, albedo, texOpts);
  const normalTex = uploadTexture2D(gl, normalData, texOpts);
  const roughnessTex = uploadTexture2D(gl, roughData, texOpts);
  const crackTex = uploadTexture2D(gl, crackData, texOpts);

  let disposed = false;
  return {
    albedoTex,
    normalTex,
    roughnessTex,
    crackTex,
    size: S,
    biome,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (albedoTex) gl.deleteTexture(albedoTex);
      if (normalTex) gl.deleteTexture(normalTex);
      if (roughnessTex) gl.deleteTexture(roughnessTex);
      if (crackTex) gl.deleteTexture(crackTex);
    },
  };
}

// =========================================================================
// 3. GTA 6 VICE-NOIR × NIGHT CITY BUILDING FACADE ATLAS (1024x1024 / 512)
// =========================================================================

/**
 * Generates a 1024x1024 (or 512x512 on software/lite GPUs via `opts.texSize`)
 * Vice-Noir × Night City High-Rise Facade PBR Atlas with 4 vertical architectural styles:
 * - Lit interior rooms (venetian blinds, warm apartment lamps vs cyan server racks)
 * - Metal balcony railings, concrete structural pilasters, AC condenser vents & fire escapes
 * - Street-level glowing neon shopfront awnings & signs (`RAMEN`, `MED`, `24H`, `TECH`)
 *
 * Returns `{ albedoTex, normalTex, emissiveTex, roughnessTex, size, biome, dispose }`.
 */
export function generateFacadeAtlas(gl, biomeOrLighting = 'wasteland', opts = {}) {
  if (!gl) return null;
  const rig = resolveLightingRig(biomeOrLighting);
  const S = resolveSurfaceSize(gl, opts);
  return uploadFacadeAtlas(gl, finishBake(facadePixels(rig, S)), S, rig.biome || 'wasteland');
}

function* facadePixels(rig, S) {
  const biome = rig.biome || 'wasteland';
  const seed = hashString(`facade_v9_${biome}`);
  const { stepShift, stepMask, invStep } = getGridSampleConfig(S);

  const neonPrim = hexToRgb(rig.neonPrimary, [54, 244, 255]);
  const neonSec = hexToRgb(rig.neonSecondary, [255, 63, 124]);
  const keyRgb = hexToRgb(rig.keyLight, [255, 190, 98]);

  const grimeGrid = yield* buildPeriodicFbmGrid(NOISE_GRID, 4, 3, seed + 61);

  const albedo = new Uint8Array(S * S * 4);
  const emissive = new Uint8Array(S * S * 4);
  const roughData = new Uint8Array(S * S * 4);
  const height = new Float32Array(S * S);

  const stripShift = S >= 1024 ? 8 : (S >= 512 ? 7 : 6);
  const stripW = 1 << stripShift;
  const stripMask = stripW - 1;
  const invStripW = 1 / stripW;
  const invS = 1 / S;
  const s13 = (seed + 13) | 0;

  for (let y = 0; y < S; y += 1) {
    if ((y & 3) === 0) yield;
    const v = y * invS;
    const row = y * S;
    const inShopBand = v >= 0.855 && v <= 0.992;

    const y0 = (y >> stepShift) & 127;
    const y1 = (y0 + 1) & 127;
    const fyGrid = (y & stepMask) * invStep;
    const oneMinusFy = 1.0 - fyGrid;
    const r0 = y0 << 7;
    const r1 = y1 << 7;
    const yFineTerm = Math.imul(y, 668265263) + Math.imul(s13, 2147483647);

    for (let x = 0; x < S; x += 1) {
      const idx = row + x;
      const style = x >> stripShift;
      const lx = (x & stripMask) * invStripW;

      const x0 = (x >> stepShift) & 127;
      const x1 = (x0 + 1) & 127;
      const fxGrid = (x & stepMask) * invStep;
      const w00 = (1.0 - fxGrid) * oneMinusFy;
      const w10 = fxGrid * oneMinusFy;
      const w01 = (1.0 - fxGrid) * fyGrid;
      const w11 = fxGrid * fyGrid;
      const grime = grimeGrid[r0 + x0] * w00 + grimeGrid[r0 + x1] * w10 + grimeGrid[r1 + x0] * w01 + grimeGrid[r1 + x1] * w11;

      let hf = (Math.imul(x, 374761393) + yFineTerm) | 0;
      hf = Math.imul(hf ^ (hf >>> 13), 1274126177) | 0;
      const fine = ((hf ^ (hf >>> 16)) >>> 0) * 2.3283064365386963e-10;

      // Default architectural concrete / gunmetal cladding
      let ar = 24 + (grime - 0.5) * 14 + (fine - 0.5) * 8;
      let ag = 28 + (grime - 0.5) * 14 + (fine - 0.5) * 8;
      let ab = 38 + (grime - 0.5) * 16 + (fine - 0.5) * 8;
      let er = 0, eg = 0, eb = 0;
      let rough = 0.72;
      let metallic = 0.25;
      let ao = 0.90;
      let glassMask = 0.0;
      let hVal = 0.72;

      if (inShopBand) {
        // --- STREET-LEVEL GLOWING NEON SHOPFRONT AWNINGS & SIGNS (RAMEN / MED / 24H / TECH) ---
        const sv = (v - 0.855) / 0.137; // [0..1] top->bottom inside storefront
        const signText = style === 0 ? 'TECH' : style === 1 ? 'MED' : style === 2 ? 'RAMEN' : '24H';
        const signCol = style === 0
          ? neonPrim
          : style === 1
            ? [64, 255, 162]
            : style === 2
              ? [255, 86, 132]
              : [255, 206, 68];

        if (sv < 0.34) {
          // Glowing neon signboard box with recessed bevel frame + crisp 5x7 neon lettering
          const inBoxX = lx > 0.08 && lx < 0.92;
          const inBoxY = sv > 0.04 && sv < 0.31;
          if (inBoxX && inBoxY) {
            const bx = (lx - 0.08) / 0.84;
            const by = (sv - 0.04) / 0.27;
            const isBorder = bx < 0.04 || bx > 0.96 || by < 0.12 || by > 0.88;
            const tx = (bx - 0.10) / 0.80;
            const ty = (by - 0.18) / 0.64;
            const glyphOn = samplePixelSign(signText, tx, ty) === 1;
            ar = 12; ag = 14; ab = 22;
            rough = 0.14; metallic = 0.35; hVal = 0.94; glassMask = 0.6;
            if (isBorder) {
              er = signCol[0] * 0.95; eg = signCol[1] * 0.95; eb = signCol[2] * 0.95;
            } else if (glyphOn) {
              er = Math.min(255, signCol[0] * 1.15 + 65);
              eg = Math.min(255, signCol[1] * 1.15 + 65);
              eb = Math.min(255, signCol[2] * 1.15 + 65);
              ar = er; ag = eg; ab = eb;
              hVal = 0.98;
            } else {
              er = signCol[0] * 0.12; eg = signCol[1] * 0.12; eb = signCol[2] * 0.12;
            }
          } else {
            ar = 28; ag = 32; ab = 42; hVal = 0.82; rough = 0.55;
          }
        } else if (sv < 0.54) {
          // Corrugated/striped projecting shopfront awning canopy
          const stripe = ((Math.floor(lx * 14) & 1) === 0);
          const awShadow = smoothstep(0.34, 0.54, sv);
          ar = (stripe ? signCol[0] * 0.42 : 22) * (1.0 - awShadow * 0.35);
          ag = (stripe ? signCol[1] * 0.42 : 26) * (1.0 - awShadow * 0.35);
          ab = (stripe ? signCol[2] * 0.42 : 34) * (1.0 - awShadow * 0.35);
          // Warm glowing neon under-awning strip along bottom edge
          if (sv > 0.49) {
            er = signCol[0] * 0.72; eg = signCol[1] * 0.72; eb = signCol[2] * 0.72;
          }
          rough = 0.64; metallic = 0.15; hVal = 0.92 - awShadow * 0.12;
        } else {
          // Ground-floor illuminated shopfront glass display & dark steel door frames
          const isPillar = lx < 0.08 || lx > 0.92 || Math.abs(lx - 0.5) < 0.035;
          if (isPillar) {
            ar = 24; ag = 28; ab = 36; rough = 0.44; metallic = 0.72; hVal = 0.86; ao = 0.85;
          } else {
            glassMask = 1.0; rough = 0.08; metallic = 0.15; hVal = 0.24; ao = 0.78;
            const interiorGrad = 0.48 + 0.52 * (1.0 - (sv - 0.54) / 0.46);
            const shelf = Math.abs(((sv - 0.54) * 8) % 1 - 0.5) < 0.10 ? 0.55 : 1.0;
            const glowCol = style === 2 ? [255, 184, 88] : signCol;
            ar = 14; ag = 18; ab = 26;
            er = glowCol[0] * 0.68 * interiorGrad * shelf;
            eg = glowCol[1] * 0.68 * interiorGrad * shelf;
            eb = glowCol[2] * 0.68 * interiorGrad * shelf;
          }
        }
      } else if (style === 0) {
        // Style 0: Vice-Noir Corporate Glass Arcology w/ Lit Interior Rooms (blinds + server racks)
        const cols = 6;
        const rows = 18;
        const cx = Math.floor(lx * cols);
        const cy = Math.floor(v * rows);
        const fx = (lx * cols) - cx;
        const fy = (v * rows) - cy;
        const isWin = fx > 0.13 && fx < 0.87 && fy > 0.18 && fy < 0.84;
        const isFloorSlab = fy <= 0.15 || fy >= 0.88;

        if (isFloorSlab) {
          ar = 36 + grime * 14; ag = 44 + grime * 14; ab = 58 + grime * 16;
          rough = 0.30; metallic = 0.78; hVal = 0.86;
        } else if (isWin) {
          glassMask = 1.0;
          rough = 0.07; metallic = 0.16; hVal = 0.26; ao = 0.78;
          ar = 9; ag = 15; ab = 26;
          const floorRoll = hash2i(cy, 11, seed + 501);
          const cellRoll = hash2i(cx, cy, seed + 509);
          const lit = (floorRoll > 0.38 && cellRoll > 0.34) || cellRoll > 0.80;
          if (lit) {
            const roomType = hash2i(cx + 7, cy + 3, seed + 521);
            const ceilingBar = fy < 0.30 ? 1.25 : (0.58 + 0.42 * (1 - fy));
            // Venetian blinds on upper half + desk/furniture silhouette along lower sill
            const hasBlinds = cellRoll > 0.56 && fy < 0.58;
            const blindMod = hasBlinds ? (((Math.floor(fy * 14) & 1) === 0) ? 1.0 : 0.46) : 1.0;
            const deskSil = (fy > 0.68 && (fx > 0.22 && fx < 0.54 || fx > 0.66 && fx < 0.82)) ? 0.32 : 1.0;
            const lum = (0.52 + cellRoll * 0.46) * ceilingBar * blindMod * deskSil;

            if (roomType < 0.48) {
              // Warm amber apartment / office lamp
              er = keyRgb[0] * lum; eg = keyRgb[1] * lum * 0.88; eb = keyRgb[2] * lum * 0.66;
            } else if (roomType < 0.82) {
              // Cyan server rack / cyber workstation room
              const rackLed = ((Math.floor(fx * 6) & 1) === 0 && (Math.floor(fy * 10) & 1) === 0) ? 1.35 : 0.72;
              er = neonPrim[0] * lum * 0.72 * rackLed;
              eg = neonPrim[1] * lum * 0.94 * rackLed;
              eb = neonPrim[2] * lum * 1.05 * rackLed;
            } else {
              // Crisp fluorescent executive suite
              er = 255 * lum * 0.92; eg = 242 * lum * 0.90; eb = 224 * lum * 0.86;
            }
          }
        } else {
          // Brushed chrome vertical mullions
          ar = 48; ag = 56; ab = 72; rough = 0.26; metallic = 0.84; hVal = 0.80;
        }
        // Horizontal cyan penthouse LED accent band
        if (v < 0.020 || (v > 0.470 && v < 0.486)) {
          er = neonPrim[0]; eg = neonPrim[1]; eb = neonPrim[2];
          ar = neonPrim[0] * 0.5; ag = neonPrim[1] * 0.5; ab = neonPrim[2] * 0.5;
          rough = 0.14; hVal = 0.92;
        }
      } else if (style === 1) {
        // Style 1: Brutalist Night City Megablock w/ Metal Balcony Railings, AC Vents & Fire Escape
        const cols = 4;
        const rows = 14;
        const cx = Math.floor(lx * cols);
        const cy = Math.floor(v * rows);
        const fx = (lx * cols) - cx;
        const fy = (v * rows) - cy;
        const isPilaster = lx < 0.085 || lx > 0.915 || Math.abs(lx - 0.5) < 0.048;
        const isWin = !isPilaster && fx > 0.17 && fx < 0.83 && fy > 0.18 && fy < 0.72;
        const isBalconyBand = !isPilaster && fy >= 0.58 && fy <= 0.88;

        if (isPilaster) {
          const seamH = (fy < 0.06) ? 0.65 : 1.0;
          ar = (38 + grime * 16) * seamH;
          ag = (40 + grime * 14) * seamH;
          ab = (48 + grime * 15) * seamH;
          rough = 0.82; metallic = 0.10; hVal = seamH < 1 ? 0.68 : 0.94;
        } else if (isWin) {
          glassMask = 0.9; rough = 0.12; metallic = 0.12; hVal = 0.20; ao = 0.66;
          ar = 11; ag = 14; ab = 22;
          const cellRoll = hash2i(cx, cy, seed + 613);
          if (cellRoll > 0.46) {
            const warm = hash2i(cx + 3, cy + 9, seed + 641);
            const blind = fy < 0.42 && ((Math.floor(fy * 16) & 1) === 1) ? 0.55 : 1.0;
            const curtain = (fx < 0.28 || fx > 0.72) ? 0.42 : 1.0;
            const lum = (0.48 + (cellRoll - 0.46) * 1.0) * blind * curtain;
            if (warm < 0.64) {
              er = 255 * lum; eg = 176 * lum; eb = 82 * lum;
            } else if (warm < 0.86) {
              er = neonSec[0] * lum; eg = neonSec[1] * lum; eb = neonSec[2] * lum;
            } else {
              er = neonPrim[0] * lum; eg = neonPrim[1] * lum; eb = neonPrim[2] * lum;
            }
          }
          // Window mullion crosshair
          if (Math.abs(fx - 0.5) < 0.032 || Math.abs(fy - 0.44) < 0.035) {
            ar = 22; ag = 26; ab = 34; er *= 0.15; eg *= 0.15; eb *= 0.15; hVal = 0.48;
          }
        } else {
          // Concrete wall & balcony slab + exterior AC condenser unit
          const ledge = fy > 0.76 && fy < 0.90;
          ar = ledge ? 22 : 32 + grime * 14;
          ag = ledge ? 24 : 34 + grime * 14;
          ab = ledge ? 32 : 42 + grime * 14;
          ao = ledge ? 0.50 : 0.88;
          hVal = ledge ? 0.88 : 0.66;

          // Exterior AC condenser box mounted beside alternating windows
          const hasAc = hash2i(cx + 17, cy, seed + 677) > 0.58;
          if (hasAc && fx > 0.70 && fx < 0.92 && fy > 0.48 && fy < 0.75) {
            const dfx = (fx - 0.79) * 12.5;
            const dfy = (fy - 0.61) * 10.0;
            const isGrille = (dfx * dfx + dfy * dfy) < 0.7744;
            ar = isGrille ? 14 : 46; ag = isGrille ? 18 : 52; ab = isGrille ? 24 : 60;
            rough = 0.42; metallic = 0.68; hVal = isGrille ? 0.78 : 0.92; ao = isGrille ? 0.55 : 0.92;
          }
        }

        // Crisp metal balcony railings (top rail + vertical balustrade bars!)
        if (isBalconyBand && fx > 0.10 && fx < 0.90) {
          const isHandrail = fy >= 0.58 && fy <= 0.625;
          const isPost = ((Math.floor(fx * 18) & 1) === 0) && fy > 0.60 && fy < 0.82;
          if (isHandrail || isPost) {
            ar = 34; ag = 40; ab = 50;
            er *= 0.2; eg *= 0.2; eb *= 0.2;
            rough = 0.34; metallic = 0.82; hVal = 0.96; ao = 0.86;
          }
        }

        // Diagonal steel fire-escape zig-zag stair lattice climbing right bay (lx ∈ [0.56..0.88])
        if (lx > 0.56 && lx < 0.88 && v < 0.84) {
          const stairFrac = (v * 7.0) % 1.0;
          const stairDir = (Math.floor(v * 7.0) & 1) === 0 ? stairFrac : (1.0 - stairFrac);
          const stairX = 0.58 + stairDir * 0.28;
          const onRail = Math.abs(lx - stairX) < 0.022 || Math.abs(lx - (stairX + 0.032)) < 0.014;
          const onLanding = stairFrac < 0.09;
          if (onRail || onLanding) {
            ar = 22; ag = 26; ab = 34;
            er *= 0.22; eg *= 0.22; eb *= 0.22;
            rough = 0.38; metallic = 0.84; hVal = 0.98; ao = 0.74;
          }
        }
      } else if (style === 2) {
        // Style 2: Neon District Commercial Tower w/ Vertical Blade Signs & Vent Louvers
        const isLeftSign = lx > 0.08 && lx < 0.35 && v > 0.06 && v < 0.80;
        const isRightBanner = lx > 0.64 && lx < 0.93 && v > 0.14 && v < 0.52;
        if (isLeftSign) {
          const sx = (lx - 0.08) / 0.27;
          const sy = (v - 0.06) / 0.74;
          const border = sx < 0.11 || sx > 0.89 || sy < 0.025 || sy > 0.975;
          const glyphRow = Math.floor(sy * 11);
          const gy = (sy * 11) - glyphRow;
          const glyphBit = hash2i(Math.floor(sx * 4), glyphRow * 3 + Math.floor(gy * 3), seed + 733);
          const inGlyph = !border && sx > 0.18 && sx < 0.82 && gy > 0.15 && gy < 0.85 && glyphBit > 0.42;
          const scan = 0.86 + 0.14 * Math.sin(y * 1.4);
          ar = 14; ag = 10; ab = 24;
          rough = 0.10; metallic = 0.24; hVal = 0.95; glassMask = 0.8;
          if (border) {
            er = neonSec[0] * 1.15 * scan; eg = neonSec[1] * 1.15 * scan; eb = neonSec[2] * 1.15 * scan;
          } else if (inGlyph) {
            er = (neonSec[0] * 0.55 + 122) * scan;
            eg = (neonSec[1] * 0.55 + 115) * scan;
            eb = (neonSec[2] * 0.55 + 122) * scan;
          } else {
            er = neonSec[0] * 0.16; eg = neonSec[1] * 0.16; eb = neonSec[2] * 0.16;
          }
        } else if (isRightBanner) {
          const sx = (lx - 0.64) / 0.29;
          const sy = (v - 0.14) / 0.38;
          const border = sx < 0.09 || sx > 0.91 || sy < 0.05 || sy > 0.95;
          const bar = ((Math.floor(sy * 8) & 1) === 0) && sx > 0.16 && sx < 0.84;
          const scan = 0.84 + 0.16 * Math.sin(y * 1.8);
          ar = 10; ag = 18; ab = 26;
          rough = 0.10; metallic = 0.22; hVal = 0.93; glassMask = 0.85;
          if (border || bar) {
            er = neonPrim[0] * 1.1 * scan; eg = neonPrim[1] * 1.1 * scan; eb = neonPrim[2] * 1.1 * scan;
          } else {
            er = neonPrim[0] * 0.18; eg = neonPrim[1] * 0.18; eb = neonPrim[2] * 0.18;
          }
        } else {
          // Corrugated dark architectural cladding + lit loft slits + AC vent louvers
          const corr = Math.sin(v * Math.PI * 72) * 0.5 + 0.5;
          ar = 22 + corr * 10 + grime * 10;
          ag = 25 + corr * 10 + grime * 10;
          ab = 34 + corr * 12 + grime * 12;
          rough = 0.56; metallic = 0.56; hVal = 0.58 + corr * 0.14;
          const slitRow = Math.floor(v * 22);
          const sfy = (v * 22) - slitRow;
          if (lx > 0.40 && lx < 0.59 && sfy > 0.28 && sfy < 0.68) {
            const lit = hash2i(slitRow, 5, seed + 773) > 0.44;
            hVal = 0.24; glassMask = 0.85; rough = 0.10;
            if (lit) {
              const blind = ((Math.floor(sfy * 10) & 1) === 0) ? 1.0 : 0.72;
              er = keyRgb[0] * 0.88 * blind; eg = keyRgb[1] * 0.80 * blind; eb = keyRgb[2] * 0.62 * blind;
            }
          }
          // Recessed exhaust vent louvers below right banner
          if (lx > 0.66 && lx < 0.90 && v > 0.58 && v < 0.78) {
            const louv = ((Math.floor(v * 140) & 1) === 0);
            ar = louv ? 32 : 12; ag = louv ? 36 : 14; ab = louv ? 44 : 20;
            hVal = louv ? 0.76 : 0.36; ao = louv ? 0.88 : 0.45;
          }
        }
      } else {
        // Style 3: High-Tech Exoskeleton Server Spire w/ Holographic Billboard & Server Racks
        const diagA = Math.abs(((lx * 2 + v * 6) % 1) - 0.5);
        const diagB = Math.abs((((1 - lx) * 2 + v * 6) % 1) - 0.5);
        const isBrace = diagA < 0.052 || diagB < 0.052 || lx < 0.055 || lx > 0.945;
        const isBigScreen = !isBrace && v > 0.12 && v < 0.42 && lx > 0.09 && lx < 0.91;

        if (isBrace) {
          ar = 42; ag = 50; ab = 66;
          rough = 0.30; metallic = 0.88; hVal = 0.96; ao = 0.95;
        } else if (isBigScreen) {
          const sx = (lx - 0.09) / 0.82;
          const sy = (v - 0.12) / 0.30;
          const scan = 0.82 + 0.18 * Math.sin(y * 2.1);
          const wave = Math.sin(sx * 10.0 + sy * 6.0) * 0.5 + 0.5;
          const t = smoothstep(0.15, 0.85, sy * 0.7 + wave * 0.3);
          const hudBar = (sy > 0.72 && sy < 0.84 && ((Math.floor(sx * 16) & 1) === 0)) ? 1.35 : 1.0;
          er = (neonPrim[0] * (1 - t) + neonSec[0] * t) * scan * 1.05 * hudBar;
          eg = (neonPrim[1] * (1 - t) + neonSec[1] * t) * scan * 1.05 * hudBar;
          eb = (neonPrim[2] * (1 - t) + neonSec[2] * t) * scan * 1.05 * hudBar;
          ar = 12; ag = 16; ab = 24;
          rough = 0.08; metallic = 0.12; glassMask = 1.0; hVal = 0.40;
        } else {
          // Server rack light strips behind dark smoked glass
          const rows = 30;
          const cy = Math.floor(v * rows);
          const fy = (v * rows) - cy;
          const cols = 8;
          const cx = Math.floor(lx * cols);
          const fx = (lx * cols) - cx;
          ar = 11; ag = 15; ab = 24;
          rough = 0.14; metallic = 0.36; glassMask = 0.78; hVal = 0.32;
          if (fy > 0.28 && fy < 0.64 && fx > 0.16 && fx < 0.84) {
            const rBit = hash2i(cx, cy, seed + 881);
            if (rBit > 0.58) {
              const hot = rBit > 0.90;
              const col = hot ? neonSec : neonPrim;
              const lum = hot ? 1.12 : 0.76;
              er = col[0] * lum; eg = col[1] * lum; eb = col[2] * lum;
            }
          }
        }
      }

      height[idx] = hVal;

      const o = idx * 4;
      albedo[o] = byteClamp(ar);
      albedo[o + 1] = byteClamp(ag);
      albedo[o + 2] = byteClamp(ab);
      albedo[o + 3] = 255;

      emissive[o] = byteClamp(er);
      emissive[o + 1] = byteClamp(eg);
      emissive[o + 2] = byteClamp(eb);
      emissive[o + 3] = 255;

      roughData[o] = byteClamp(clamp(rough, 0.05, 0.96) * 255);
      roughData[o + 1] = byteClamp(clamp(metallic, 0, 1) * 255);
      roughData[o + 2] = byteClamp(clamp(ao, 0.2, 1) * 255);
      roughData[o + 3] = byteClamp(clamp(glassMask, 0, 1) * 255);
    }
  }

  const normalData = yield* heightFieldToNormalMap(height, S, S >= 1024 ? 4.2 : 3.6, null);

  return { albedo, normalData, emissive, roughData };
}

function uploadFacadeAtlas(gl, { albedo, normalData, emissive, roughData }, S, biome) {
  const texOpts = { width: S, height: S, wrap: gl.REPEAT, mipmap: true, anisotropy: 4 };
  const albedoTex = uploadTexture2D(gl, albedo, texOpts);
  const normalTex = uploadTexture2D(gl, normalData, texOpts);
  const emissiveTex = uploadTexture2D(gl, emissive, texOpts);
  const roughnessTex = uploadTexture2D(gl, roughData, texOpts);

  let disposed = false;
  return {
    albedoTex,
    normalTex,
    emissiveTex,
    roughnessTex,
    size: S,
    biome,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (albedoTex) gl.deleteTexture(albedoTex);
      if (normalTex) gl.deleteTexture(normalTex);
      if (emissiveTex) gl.deleteTexture(emissiveTex);
      if (roughnessTex) gl.deleteTexture(roughnessTex);
    },
  };
}

// Jobs never access WebGL, game state or the network. Only the current
// chapter's colour rig and requested size cross this boundary.
function* materialLayers(rig, size) {
  yield { name: 'road', pixels: yield* roadPixels(rig, size) };
  yield { name: 'rampart', pixels: yield* rampartPixels(rig, size) };
  yield { name: 'facade', pixels: yield* facadePixels(rig, size) };
}

function runMaterialWorker() {
  self.onmessage = ({ data }) => {
    for (const layer of materialLayers(data.rig, data.size)) {
      if (layer) self.postMessage(layer, Object.values(layer.pixels).map(array => array.buffer));
    }
    self.close();
  };
}

// Keep a single source of truth for offline index.html, the ESM build and
// restrictive hosts. These are closed-over functions and constants from the
// package itself. No names, colours or other inputs are inserted as code.
export function materialWorkerSource() {
  const funcs = [
    samplePixelSign, hashString, hash2i, smoothstep, quintic, periodicNoise,
    buildPeriodicFbmGrid, getGridSampleConfig, sampleGrid, hexToRgb, byteClamp,
    heightFieldToNormalMap, generateRampartCrackBuffer,
    roadPixels, rampartPixels, facadePixels, materialLayers, runMaterialWorker,
  ];
  return [
    '"use strict";',
    'const clamp=' + clamp.toString() + ';',
    'const NOISE_GRID=' + NOISE_GRID + ';',
    'const PIXEL_FONT_5X7=' + JSON.stringify(PIXEL_FONT_5X7) + ';',
    'const VOLCANIC_BIOMES=new Set(' + JSON.stringify([...VOLCANIC_BIOMES]) + ');',
    'const FROZEN_BIOMES=new Set(' + JSON.stringify([...FROZEN_BIOMES]) + ');',
    'const BIO_VOID_BIOMES=new Set(' + JSON.stringify([...BIO_VOID_BIOMES]) + ');',
    ...funcs.map(fn => fn.toString()),
    'runMaterialWorker();',
  ].join('\n');
}

const UPLOAD = { road: uploadRoadPBR, rampart: uploadRampartPBR, facade: uploadFacadeAtlas };

function previewMaterials(rig) {
  const seed = hashString(`road_v9_${rig.biome}`);
  // Same first octaves as the final puddle mask. A surface upgrade changes
  // detail, not the positions of the main pools of reflected light.
  const puddles = finishBake(buildPeriodicFbmGrid(32, 4, 3, seed + 17));
  return previewPixels(seed, {
    primary: hexToRgb(rig.neonPrimary),
    secondary: hexToRgb(rig.neonSecondary),
    key: hexToRgb(rig.keyLight),
    roadTint: hexToRgb(rig.roadTint, [18,24,38]),
    wetThreshold: VOLCANIC_BIOMES.has(rig.biome) ? .78 : FROZEN_BIOMES.has(rig.biome) ? .54 : .57,
  }, puddles);
}

function releaseMaterials(entry) {
  entry.road?.dispose();
  entry.rampart?.dispose();
  entry.facade?.dispose();
}

function materialBytes(entry) {
  const road = entry.road?.size || 0;
  const rampart = entry.rampart?.size || 0;
  const facade = entry.facade?.size || 0;
  return rgbaMipBytes(road,road,3) + rgbaMipBytes(rampart,rampart,4) + rgbaMipBytes(facade,facade,4);
}

/**
 * Bound resident PBR textures by bytes as well as biome count. Reserve room
 * for both preview and final mips before allocation. Only a complete group
 * can replace a preview, so the rampart never lags a chapter behind the road.
 * The synchronous API is kept for tooling and direct callers.
 */
export function createBiomePBRCache(gl, maxBiomes = 4, opts = {}) {
  const cap = Math.max(1, Math.floor(maxBiomes || 4));
  const progressive = Boolean(opts.progressive && typeof requestAnimationFrame === 'function');
  const defaultBudget = (getGLCaps(gl)?.isSoftwareRenderer ? 32 : 64) * 1024 * 1024;
  const maxBytes = Number.isSafeInteger(opts.maxBytes) && opts.maxBytes > 0 ? opts.maxBytes : defaultBudget;
  let defaultTexSize = Number.isFinite(opts.texSize) ? opts.texSize : null;
  const map = new Map();
  let disposed = false;
  let job = null;
  let active = null;
  let revision = 0;
  let drawn = 0;
  let hits = 0, misses = 0, evictions = 0, peakBytes = 0;
  let mode = 'synchronous', fallback = '', lastBakeMs = 0;

  function residentBytes() {
    let bytes = job ? materialBytes(job.staged) : 0;
    for (const entry of map.values()) bytes += materialBytes(entry);
    return bytes;
  }

  function suspend() {
    if (!job) return;
    job.stop();
    releaseMaterials(job.staged);
    job = null;
  }

  function requestDetail(entry) {
    if (!entry.preview || job?.entry === entry) return;
    const { lighting, biome, texSize } = entry;
    const start = performance.now();
    const task = { entry, staged: {} };
    job = task;
    task.stop = beginMaterialJob({
      source: materialWorkerSource,
      layers: materialLayers,
      allowWorker: opts.worker !== false,
      rig: lighting,
      size: texSize,
      status(next, reason) {
        mode = next;
        fallback = reason;
      },
      accept({ name, pixels }) {
        if (job !== task || disposed) return;
        // A blocked worker may have sent one or more layers before fallback.
        if (task.staged[name]) return;
        task.staged[name] = UPLOAD[name](gl, pixels, texSize, biome);
        peakBytes = Math.max(peakBytes, residentBytes());
        if (name !== 'facade') return;
        releaseMaterials(entry);
        Object.assign(entry, task.staged, { preview: false });
        job = null;
        revision++;
        lastBakeMs = Math.round(performance.now() - start);
      },
    });
  }

  return {
    get(biomeOrLighting = 'wasteland', callOpts = {}) {
      if (disposed || !gl) return null;
      const lighting = resolveLightingRig(biomeOrLighting);
      const biome = lighting.biome || 'wasteland';
      const texSize = resolveSurfaceSize(gl, { texSize: callOpts?.texSize ?? defaultTexSize ?? undefined });
      const key = `${biome}@${texSize}`;
      const hit = map.get(key);
      if (active?.preview && active !== hit) {
        // Never retain a second, partially baked chapter. Restart only if
        // the player actually selects it again, including BFCache restore.
        suspend();
        map.delete(`${active.biome}@${active.texSize}`);
        releaseMaterials(active);
        active = null;
      }
      if (hit) {
        hits++;
        active = hit;
        map.delete(key);
        map.set(key, hit);
        requestDetail(hit);
        return hit;
      }
      misses++;
      const wanted = rgbaMipBytes(texSize,texSize,11) + (progressive ? rgbaMipBytes(PREVIEW_SIZE,PREVIEW_SIZE,11) : 0);
      while (map.size && (map.size >= cap || residentBytes() + wanted > maxBytes)) {
        const oldestKey = map.keys().next().value;
        releaseMaterials(map.get(oldestKey));
        map.delete(oldestKey);
        evictions++;
      }
      const entry = { biome, texSize, lighting, preview: progressive };
      if (progressive) {
        const preview = previewMaterials(lighting);
        for (const name of Object.keys(UPLOAD)) {
          entry[name] = UPLOAD[name](gl, preview[name], PREVIEW_SIZE, biome);
        }
      } else {
        const genOpts = { texSize };
        entry.road = generateRoadPBR(gl, lighting, genOpts);
        entry.rampart = generateRampartPBR(gl, lighting, genOpts);
        entry.facade = generateFacadeAtlas(gl, lighting, genOpts);
      }
      map.set(key, entry);
      active = entry;
      peakBytes = Math.max(peakBytes, residentBytes());
      requestDetail(entry);
      return entry;
    },
    suspend,
    beginFrame() { drawn = revision; },
    get revision() { return revision; },
    get road() { return active?.road || null; },
    needsRedraw() { return !disposed && (drawn !== revision || Boolean(active?.preview && !job)); },
    stats() {
      return { count: map.size, hits, misses, evictions, bytes: residentBytes(), peakBytes, maxBytes,
        mode, fallback, revision, lastBakeMs, pending: !!job, size: active?.road?.size || 0,
        target: active?.texSize || 0, biome: active?.biome || null };
    },
    setTexSize(sz) {
      defaultTexSize = Number.isFinite(sz) ? sz : null;
    },
    clear() {
      suspend();
      for (const entry of map.values()) releaseMaterials(entry);
      map.clear();
      active = null;
      revision++;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      this.clear();
    },
  };
}

// =========================================================================
// 4. HD-2.5D 3-CHANNEL PBR NORMAL / EMISSIVE DERIVATION HELPERS
// =========================================================================

function computeChamferDistanceField(rgbaData, width, height, alphaThresh = 18) {
  const n = width * height;
  const dist = new Float32Array(n);
  const lum = new Float32Array(n);
  const INF = 1e4;

  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    if (rgbaData[o + 3] > alphaThresh) {
      dist[i] = INF;
      lum[i] = (0.299 * rgbaData[o] + 0.587 * rgbaData[o + 1] + 0.114 * rgbaData[o + 2]) / 255;
    } else {
      dist[i] = 0;
      lum[i] = 0;
    }
  }

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    const prevRow = (y - 1) * width;
    for (let x = 0; x < width; x += 1) {
      const idx = row + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x > 0) {
        const cand = dist[idx - 1] + 1.0;
        if (cand < d) d = cand;
      }
      if (y > 0) {
        const candU = dist[prevRow + x] + 1.0;
        if (candU < d) d = candU;
        if (x > 0) {
          const candUL = dist[prevRow + x - 1] + 1.414;
          if (candUL < d) d = candUL;
        }
        if (x + 1 < width) {
          const candUR = dist[prevRow + x + 1] + 1.414;
          if (candUR < d) d = candUR;
        }
      }
      dist[idx] = d;
    }
  }

  for (let y = height - 1; y >= 0; y -= 1) {
    const row = y * width;
    const nextRow = (y + 1) * width;
    for (let x = width - 1; x >= 0; x -= 1) {
      const idx = row + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x + 1 < width) {
        const cand = dist[idx + 1] + 1.0;
        if (cand < d) d = cand;
      }
      if (y + 1 < height) {
        const candD = dist[nextRow + x] + 1.0;
        if (candD < d) d = candD;
        if (x + 1 < width) {
          const candDR = dist[nextRow + x + 1] + 1.414;
          if (candDR < d) d = candDR;
        }
        if (x > 0) {
          const candDL = dist[nextRow + x - 1] + 1.414;
          if (candDL < d) d = candDL;
        }
      }
      dist[idx] = d;
    }
  }

  return { dist, lum };
}

/**
 * Derives sculpted 3D tangent-space normal map + auto optical emissive map for
 * legacy Canvas2D actors (enemies, hero, turrets).
 */
function deriveActorPBRBuffers(rgbaData, width, height) {
  const n = width * height;
  const { dist, lum } = computeChamferDistanceField(rgbaData, width, height, 18);

  const domeRadius = Math.max(8, Math.min(26, width * 0.125));
  const invDomeR = 1 / domeRadius;
  const domeH = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const t = Math.min(1, dist[i] * invDomeR);
    domeH[i] = t > 0 ? Math.sqrt(Math.max(0, 2 * t - t * t)) : 0;
  }

  const normalBuf = new Uint8Array(n * 4);
  const emissiveBuf = new Uint8Array(n * 4);

  for (let y = 0; y < height; y += 1) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y + 1 < height ? y + 1 : height - 1;
    const rowM = ym * width;
    const row0 = y * width;
    const rowP = yp * width;

    for (let x = 0; x < width; x += 1) {
      const idx = row0 + x;
      const o = idx * 4;
      const a = rgbaData[o + 3];

      if (a <= 4) {
        normalBuf[o] = 128; normalBuf[o + 1] = 128; normalBuf[o + 2] = 255; normalBuf[o + 3] = 0;
        emissiveBuf[o] = 0; emissiveBuf[o + 1] = 0; emissiveBuf[o + 2] = 0; emissiveBuf[o + 3] = 0;
        continue;
      }

      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < width ? x + 1 : width - 1;

      const dDx =
        (domeH[rowM + xp] + 2 * domeH[row0 + xp] + domeH[rowP + xp])
        - (domeH[rowM + xm] + 2 * domeH[row0 + xm] + domeH[rowP + xm]);
      const dDy =
        (domeH[rowP + xm] + 2 * domeH[rowP + x] + domeH[rowP + xp])
        - (domeH[rowM + xm] + 2 * domeH[rowM + x] + domeH[rowM + xp]);

      const lDx =
        (lum[rowM + xp] + 2 * lum[row0 + xp] + lum[rowP + xp])
        - (lum[rowM + xm] + 2 * lum[row0 + xm] + lum[rowP + xm]);
      const lDy =
        (lum[rowP + xm] + 2 * lum[rowP + x] + lum[rowP + xp])
        - (lum[rowM + xm] + 2 * lum[rowM + x] + lum[rowM + xp]);

      let nx = -dDx * 0.92 - lDx * 0.58;
      let ny = dDy * 0.92 + lDy * 0.58;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1.0);
      nx *= invLen;
      ny *= invLen;

      normalBuf[o] = byteClamp((nx * 0.5 + 0.5) * 255);
      normalBuf[o + 1] = byteClamp((ny * 0.5 + 0.5) * 255);
      normalBuf[o + 2] = byteClamp((invLen * 0.5 + 0.5) * 255);
      normalBuf[o + 3] = a;

      const rf = rgbaData[o] / 255;
      const gf = rgbaData[o + 1] / 255;
      const bf = rgbaData[o + 2] / 255;
      const maxC = Math.max(rf, gf, bf);
      const minC = Math.min(rf, gf, bf);
      const sat = maxC > 1e-4 ? (maxC - minC) / maxC : 0;
      const l = lum[idx];

      const neonGlow = smoothstep(0.54, 0.88, maxC) * smoothstep(0.38, 0.68, sat);
      const hotCore = smoothstep(0.84, 0.97, l);
      const glow = Math.max(neonGlow, hotCore * 0.95);

      if (glow > 0.015) {
        const boost = glow * (1.0 + sat * 0.35);
        emissiveBuf[o] = byteClamp(rgbaData[o] * boost);
        emissiveBuf[o + 1] = byteClamp(rgbaData[o + 1] * boost);
        emissiveBuf[o + 2] = byteClamp(rgbaData[o + 2] * boost);
        emissiveBuf[o + 3] = a;
      } else {
        emissiveBuf[o] = 0; emissiveBuf[o + 1] = 0; emissiveBuf[o + 2] = 0; emissiveBuf[o + 3] = 0;
      }
    }
  }

  return { normalBuf, emissiveBuf };
}

/**
 * Derives ultra-sharp Sobel + sculpted bevel normal map for 256x256 Tactical Hardware Atlases
 * (drones, landmines, armored vehicles, cryo pylons, warheads) using an explicit grayscale
 * heightfield canvas combined with silhouette bevel & panel-seam luminance relief.
 */
function deriveHardwareNormalBuffer(albedoData, heightData, width, height, opts = {}) {
  const n = width * height;
  const { dist, lum } = computeChamferDistanceField(albedoData, width, height, 24);

  const domeRadius = opts.domeRadius || Math.max(10, width * 0.085);
  const invDomeR = 1 / domeRadius;
  const domeWeight = opts.domeWeight ?? 0.65;
  const heightWeight = opts.heightWeight ?? 1.45;
  const lumWeight = opts.lumWeight ?? 0.72;

  const hField = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    if (albedoData[o + 3] <= 10) {
      hField[i] = 0;
      continue;
    }
    const t = Math.min(1, dist[i] * invDomeR);
    const bevel = t > 0 ? Math.sqrt(Math.max(0, 2 * t - t * t)) : 0;
    const explicitH = heightData ? (heightData[o] / 255) : 0.5;
    hField[i] = bevel * domeWeight + explicitH * heightWeight;
  }

  const normalBuf = new Uint8Array(n * 4);
  for (let y = 0; y < height; y += 1) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y + 1 < height ? y + 1 : height - 1;
    const rowM = ym * width;
    const row0 = y * width;
    const rowP = yp * width;

    for (let x = 0; x < width; x += 1) {
      const idx = row0 + x;
      const o = idx * 4;
      const a = albedoData[o + 3];
      if (a <= 4) {
        normalBuf[o] = 128; normalBuf[o + 1] = 128; normalBuf[o + 2] = 255; normalBuf[o + 3] = 0;
        continue;
      }

      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < width ? x + 1 : width - 1;

      const hDx =
        (hField[rowM + xp] + 2 * hField[row0 + xp] + hField[rowP + xp])
        - (hField[rowM + xm] + 2 * hField[row0 + xm] + hField[rowP + xm]);
      const hDy =
        (hField[rowP + xm] + 2 * hField[rowP + x] + hField[rowP + xp])
        - (hField[rowM + xm] + 2 * hField[rowM + x] + hField[rowM + xp]);

      const lDx =
        (lum[rowM + xp] + 2 * lum[row0 + xp] + lum[rowP + xp])
        - (lum[rowM + xm] + 2 * lum[row0 + xm] + lum[rowP + xm]);
      const lDy =
        (lum[rowP + xm] + 2 * lum[rowP + x] + lum[rowP + xp])
        - (lum[rowM + xm] + 2 * lum[rowM + x] + lum[rowM + xp]);

      const nx = -hDx * 0.85 - lDx * lumWeight;
      const ny = hDy * 0.85 + lDy * lumWeight;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1.0);

      normalBuf[o] = byteClamp((nx * invLen * 0.5 + 0.5) * 255);
      normalBuf[o + 1] = byteClamp((ny * invLen * 0.5 + 0.5) * 255);
      normalBuf[o + 2] = byteClamp((invLen * 0.5 + 0.5) * 255);
      normalBuf[o + 3] = a;
    }
  }
  return normalBuf;
}

// =========================================================================
// 5. PHOTOREALISTIC 256x256 TACTICAL HARDWARE 2D PAINTERS (ALBEDO + HEIGHT + EMISSIVE)
// =========================================================================

function polyPath(ctx, pts) {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 1) {
    if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
    else ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
}

function rRectPath(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawRegularPoly(ctx, cx, cy, r, sides, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < sides; i += 1) {
    const a = rot + (i / sides) * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawHexBolt(ctx, hCtx, x, y, r) {
  // Recessed circular steel socket
  ctx.fillStyle = '#0c1016';
  ctx.beginPath(); ctx.arc(x, y, r * 1.32, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(175, 198, 220, 0.42)';
  ctx.lineWidth = Math.max(0.8, r * 0.22);
  ctx.stroke();

  // Machined titanium hex head
  const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  g.addColorStop(0, '#c8d8e6');
  g.addColorStop(0.5, '#687b8c');
  g.addColorStop(1, '#25303b');
  drawRegularPoly(ctx, x, y, r, 6, Math.PI / 6);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#0d131a';
  ctx.lineWidth = Math.max(0.7, r * 0.16);
  ctx.stroke();

  // Inner hex Allen drive recess
  drawRegularPoly(ctx, x, y, r * 0.44, 6, Math.PI / 6);
  ctx.fillStyle = '#141b24';
  ctx.fill();

  if (hCtx) {
    hCtx.fillStyle = '#202020';
    hCtx.beginPath(); hCtx.arc(x, y, r * 1.32, 0, Math.PI * 2); hCtx.fill();
    hCtx.fillStyle = '#f2f2f2';
    drawRegularPoly(hCtx, x, y, r, 6, Math.PI / 6); hCtx.fill();
    hCtx.fillStyle = '#484848';
    drawRegularPoly(hCtx, x, y, r * 0.44, 6, Math.PI / 6); hCtx.fill();
  }
}

function drawCarbonWeaveOverlay(ctx, x, y, w, h, step = 6, alpha = 0.16) {
  ctx.save();
  ctx.fillStyle = `rgba(210, 232, 255, ${alpha})`;
  for (let yy = y; yy < y + h; yy += step) {
    const rowOff = (Math.floor((yy - y) / step) & 1) * (step * 0.5);
    for (let xx = x + rowOff; xx < x + w; xx += step) {
      ctx.fillRect(xx, yy, step * 0.48, step * 0.44);
    }
  }
  ctx.restore();
}

/**
 * 1) PHOTOREALISTIC CYBERPUNK QUAD-ROTOR MILITARY DRONE (256x256 canonical coordinate space)
 */
function paintQuadRotorDrone(ctx, emCtx, hCtx, S, { isRepair = false, isFlame = false, isBlade = false, rotorPhase = 0 }) {
  const sc = S / 256;
  ctx.save(); emCtx.save(); hCtx.save();
  ctx.scale(sc, sc); emCtx.scale(sc, sc); hCtx.scale(sc, sc);

  const cx = 128;
  const cy = 132;
  const accentHex = isRepair ? '#38ff9c' : isFlame ? '#ff7c24' : '#38f4ff';
  const accentCore = isRepair ? '#e4fff0' : isFlame ? '#fff0c4' : '#e6feff';
  const accentDark = isRepair ? '#124a30' : isFlame ? '#541a0c' : '#0f3648';

  const armSpecs = [
    { x: cx - 78, y: cy - 40, rx: 38, ry: 22, cw: 1, port: true, front: false },
    { x: cx + 78, y: cy - 40, rx: 38, ry: 22, cw: -1, port: false, front: false },
    { x: cx - 84, y: cy + 28, rx: 41, ry: 24, cw: -1, port: true, front: true },
    { x: cx + 84, y: cy + 28, rx: 41, ry: 24, cw: 1, port: false, front: true },
  ];

  // --- A. 4 Cantilevered Carbon-Fiber Arms w/ Titanium Truss Gussets & Braided Power Conduits ---
  for (let i = 0; i < armSpecs.length; i += 1) {
    const a = armSpecs[i];
    const rootX = cx + (a.port ? -18 : 18);
    const rootY = cy + (a.front ? 10 : -14);
    const dx = a.x - rootX;
    const dy = a.y - rootY;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const wRoot = 9.5;
    const wTip = 6.2;

    // Braided power cable tucked cleanly along underside of boom
    ctx.strokeStyle = '#0a0e14';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(rootX + nx * 6, rootY + ny * 6 + 3);
    ctx.quadraticCurveTo((rootX + a.x) * 0.5 + nx * 9, (rootY + a.y) * 0.5 + ny * 9 + 5, a.x, a.y + 4);
    ctx.stroke();

    // Sculpted trapezoidal carbon-fiber boom
    const armPoly = [
      [rootX + nx * wRoot, rootY + ny * wRoot],
      [a.x + nx * wTip, a.y + ny * wTip],
      [a.x - nx * wTip, a.y - ny * wTip],
      [rootX - nx * wRoot, rootY - ny * wRoot],
    ];
    const armGrad = ctx.createLinearGradient(rootX + nx * wRoot, rootY + ny * wRoot, rootX - nx * wRoot, rootY - ny * wRoot);
    armGrad.addColorStop(0, '#5a6d7e');
    armGrad.addColorStop(0.26, '#27323e');
    armGrad.addColorStop(0.75, '#131a22');
    armGrad.addColorStop(1, '#080c12');
    polyPath(ctx, armPoly);
    ctx.fillStyle = armGrad;
    ctx.fill();
    ctx.save();
    ctx.clip();
    drawCarbonWeaveOverlay(ctx, Math.min(rootX, a.x) - 16, Math.min(rootY, a.y) - 16, Math.abs(dx) + 32, Math.abs(dy) + 32, 5, 0.14);
    ctx.restore();
    polyPath(ctx, armPoly);
    ctx.strokeStyle = '#070b10';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Brushed titanium upper bevel spine highlight along boom
    ctx.strokeStyle = 'rgba(186, 214, 236, 0.48)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rootX + nx * (wRoot * 0.45), rootY + ny * (wRoot * 0.45));
    ctx.lineTo(a.x + nx * (wTip * 0.45), a.y + ny * (wTip * 0.45));
    ctx.stroke();

    // Heightfield ridge for boom
    polyPath(hCtx, armPoly);
    hCtx.fillStyle = '#929292';
    hCtx.fill();

    // Titanium joint collar & M3 hex fastener halfway along arm
    const jx = rootX + dx * 0.34;
    const jy = rootY + dy * 0.34;
    drawHexBolt(ctx, hCtx, jx, jy, 3.2);
  }

  // --- B. Rear Twin Folded Telemetry Antennas ---
  for (const side of [-1, 1]) {
    ctx.strokeStyle = '#1c2632';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(cx + side * 18, cy - 36);
    ctx.lineTo(cx + side * 30, cy - 72);
    ctx.stroke();
    ctx.strokeStyle = '#7e96ab';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(cx + side * 17.5, cy - 36);
    ctx.lineTo(cx + side * 29.5, cy - 72);
    ctx.stroke();
    ctx.fillStyle = '#384654';
    ctx.beginPath(); ctx.arc(cx + side * 30, cy - 72, 2.6, 0, Math.PI * 2); ctx.fill();
  }

  // --- C. 4 Cylindrical Brushless Motor Pods, Ducted Shroud Guards & Crisp Spinning Rotor Discs ---
  const baseRotorAngle = (rotorPhase * Math.PI) / 4; // 45° per phase across 0..3!
  for (let i = 0; i < armSpecs.length; i += 1) {
    const a = armSpecs[i];

    // Aerodynamic partial carbon ducted guard ring (lower rim + inner shadow)
    ctx.save();
    ctx.strokeStyle = '#151e28';
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.ellipse(a.x, a.y + 3, a.rx + 2, a.ry + 2, 0, 0, Math.PI * 2);
    ctx.stroke();

    const shroudGrad = ctx.createLinearGradient(a.x - a.rx, a.y - a.ry, a.x + a.rx, a.y + a.ry);
    shroudGrad.addColorStop(0, '#6a8296');
    shroudGrad.addColorStop(0.5, '#2b3946');
    shroudGrad.addColorStop(1, '#101820');
    ctx.strokeStyle = shroudGrad;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.ellipse(a.x, a.y + 1.5, a.rx + 1.5, a.ry + 1.5, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Inner metallic safety lip
    ctx.strokeStyle = 'rgba(182, 212, 236, 0.36)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.ellipse(a.x, a.y + 0.5, a.rx - 1.5, a.ry - 1.0, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Shroud height ring
    hCtx.strokeStyle = '#b4b4b4';
    hCtx.lineWidth = 4.2;
    hCtx.beginPath();
    hCtx.ellipse(a.x, a.y + 1.5, a.rx + 1.5, a.ry + 1.5, 0, 0, Math.PI * 2);
    hCtx.stroke();

    // Cylindrical brushless outrunner motor pod (machined gunmetal bell + copper stator slots)
    const podGrad = ctx.createLinearGradient(a.x - 11, a.y, a.x + 11, a.y);
    podGrad.addColorStop(0, '#1a232e');
    podGrad.addColorStop(0.35, '#6e8496');
    podGrad.addColorStop(0.70, '#2a3642');
    podGrad.addColorStop(1, '#0e141c');
    rRectPath(ctx, a.x - 10, a.y - 4, 20, 15, 4);
    ctx.fillStyle = podGrad;
    ctx.fill();
    ctx.strokeStyle = '#090d12';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Copper stator winding cooling vent glint
    ctx.fillStyle = '#c87032';
    ctx.fillRect(a.x - 6, a.y + 3, 3.5, 4.5);
    ctx.fillRect(a.x + 2.5, a.y + 3, 3.5, 4.5);
    ctx.fillStyle = '#ffbe78';
    ctx.fillRect(a.x - 5.2, a.y + 4, 1.5, 2.5);
    ctx.fillRect(a.x + 3.2, a.y + 4, 1.5, 2.5);

    // Motor pod dome in heightfield
    hCtx.fillStyle = '#dcdcdc';
    hCtx.beginPath(); hCtx.ellipse(a.x, a.y, 11, 8, 0, 0, Math.PI * 2); hCtx.fill();

    // --- CRISP TRANSLUCENT TWIN-BLADE MOTION-BLUR SPINNING ROTOR DISC + SWEPT WIND-TIP ARCS ---
    // Subtle aerodynamic air-disc sheen (translucent, never an opaque blob!)
    const discG = ctx.createRadialGradient(a.x, a.y - 2, 4, a.x, a.y - 2, a.rx);
    discG.addColorStop(0, 'rgba(210, 232, 248, 0.16)');
    discG.addColorStop(0.75, 'rgba(130, 170, 200, 0.11)');
    discG.addColorStop(0.94, 'rgba(180, 220, 245, 0.22)');
    discG.addColorStop(1, 'rgba(180, 220, 245, 0)');
    ctx.fillStyle = discG;
    ctx.beginPath();
    ctx.ellipse(a.x, a.y - 2, a.rx - 1, a.ry - 1, 0, 0, Math.PI * 2);
    ctx.fill();

    // Twin swept carbon-fiber airfoil blades + motion-blur trailing wedges (animated cleanly by rotorPhase!)
    const ang0 = baseRotorAngle * a.cw + i * 0.65;
    for (let b = 0; b < 2; b += 1) {
      const ba = ang0 + b * Math.PI;
      const trailSpan = 0.58 * a.cw;
      // Translucent motion-blur fan wedge behind blade
      ctx.fillStyle = 'rgba(26, 38, 50, 0.34)';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 2);
      ctx.ellipse(a.x, a.y - 2, a.rx - 2, a.ry - 2, 0, Math.min(ba, ba - trailSpan), Math.max(ba, ba - trailSpan));
      ctx.closePath();
      ctx.fill();

      // Crisp swept twin airfoil blade silhouette
      const tipX = a.x + Math.cos(ba) * (a.rx - 2);
      const tipY = a.y - 2 + Math.sin(ba) * (a.ry - 2);
      const leadX = a.x + Math.cos(ba + 0.14 * a.cw) * (a.rx * 0.62);
      const leadY = a.y - 2 + Math.sin(ba + 0.14 * a.cw) * (a.ry * 0.62);
      const trailX = a.x + Math.cos(ba - 0.16 * a.cw) * (a.rx * 0.56);
      const trailY = a.y - 2 + Math.sin(ba - 0.16 * a.cw) * (a.ry * 0.56);

      ctx.fillStyle = 'rgba(16, 24, 34, 0.78)';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 2);
      ctx.lineTo(leadX, leadY);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(trailX, trailY);
      ctx.closePath();
      ctx.fill();

      // Crisp painted blade-tip safety stripe + swept wind-tip vortex highlight arc
      ctx.strokeStyle = isBlade ? 'rgba(116, 248, 255, 0.88)' : 'rgba(225, 244, 255, 0.62)';
      ctx.lineWidth = isBlade ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.ellipse(a.x, a.y - 2, a.rx - 2.5, a.ry - 2.2, 0, Math.min(ba, ba - 0.78 * a.cw), Math.max(ba, ba - 0.78 * a.cw));
      ctx.stroke();

      // Thin secondary inner rotor streak
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.ellipse(a.x, a.y - 2, a.rx * 0.68, a.ry * 0.68, 0, Math.min(ba, ba - 0.52 * a.cw), Math.max(ba, ba - 0.52 * a.cw));
      ctx.stroke();
    }

    // Brushed aluminum top spinner nut
    const hubG = ctx.createRadialGradient(a.x - 1.5, a.y - 4.5, 0.8, a.x, a.y - 2.5, 6.2);
    hubG.addColorStop(0, '#eef7ff');
    hubG.addColorStop(0.55, '#687e92');
    hubG.addColorStop(1, '#1a2430');
    ctx.fillStyle = hubG;
    ctx.beginPath(); ctx.ellipse(a.x, a.y - 2.5, 6.0, 3.8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0c1218'; ctx.lineWidth = 1.0; ctx.stroke();

    // Tiny Port (Red) / Starboard (Green) Aviation Strobe LED on outer shroud edge!
    const ledX = a.x + (a.port ? -(a.rx + 2) : (a.rx + 2));
    const ledY = a.y + 1.5;
    const navCol = a.port ? '#ff2442' : '#28ff78';
    ctx.fillStyle = '#0c121a';
    ctx.beginPath(); ctx.arc(ledX, ledY, 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = navCol;
    ctx.beginPath(); ctx.arc(ledX, ledY, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(ledX - 0.6, ledY - 0.6, 1.0, 0, Math.PI * 2); ctx.fill();

    // Razor-focused pinpoint navigation LED in emissiveTex ONLY
    emCtx.fillStyle = navCol;
    emCtx.beginPath(); emCtx.arc(ledX, ledY, 3.0, 0, Math.PI * 2); emCtx.fill();
    emCtx.fillStyle = '#ffffff';
    emCtx.beginPath(); emCtx.arc(ledX, ledY, 1.3, 0, Math.PI * 2); emCtx.fill();

    ctx.restore();
  }

  // --- D. Underbelly Micro-Autocannon / Plasma Emitter (Combat) or Nanite Projector (Repair) ---
  if (isRepair) {
    // Articulated surgical nanite repair emitter underbelly pod
    rRectPath(ctx, cx - 12, cy + 38, 24, 18, 4);
    ctx.fillStyle = '#1e302c'; ctx.fill();
    ctx.strokeStyle = '#0b1412'; ctx.lineWidth = 1.4; ctx.stroke();
    // Copper induction rings + emerald projector tip
    ctx.fillStyle = '#c8803c';
    ctx.fillRect(cx - 8, cy + 44, 16, 3.5);
    ctx.fillRect(cx - 6, cy + 50, 12, 3.0);
    ctx.fillStyle = '#38ff9c';
    ctx.beginPath(); ctx.arc(cx, cy + 56, 4.2, 0, Math.PI * 2); ctx.fill();
    emCtx.fillStyle = '#38ff9c';
    emCtx.beginPath(); emCtx.arc(cx, cy + 56, 3.8, 0, Math.PI * 2); emCtx.fill();
  } else {
    // Twin perforated dark-steel micro-autocannon barrels with slotted muzzle brakes
    for (const side of [-1, 1]) {
      const bx = cx + side * 12;
      rRectPath(ctx, bx - 4, cy + 34, 8, 26, 2);
      const barG = ctx.createLinearGradient(bx - 4, 0, bx + 4, 0);
      barG.addColorStop(0, '#121820');
      barG.addColorStop(0.45, '#5a6d7e');
      barG.addColorStop(1, '#0e141a');
      ctx.fillStyle = barG; ctx.fill();
      ctx.strokeStyle = '#060a0e'; ctx.lineWidth = 1.2; ctx.stroke();
      // Cooling slots & muzzle tip
      ctx.fillStyle = '#070a0e';
      ctx.fillRect(bx - 2.2, cy + 42, 4.4, 2.2);
      ctx.fillRect(bx - 2.2, cy + 48, 4.4, 2.2);
      ctx.fillStyle = isFlame ? '#ff8830' : '#40f2ff';
      ctx.fillRect(bx - 2.0, cy + 57.5, 4.0, 2.2);
      emCtx.fillStyle = isFlame ? '#ff7c24' : '#38f4ff';
      emCtx.fillRect(bx - 2.0, cy + 57.5, 4.0, 2.2);
    }
  }

  // --- E. Sculpted Faceted Stealth Carbon-Fiber Central Fuselage ---
  const lowerHull = [
    [cx - 42, cy - 8], [cx - 26, cy - 42], [cx + 26, cy - 42], [cx + 42, cy - 8],
    [cx + 34, cy + 32], [cx + 16, cy + 44], [cx - 16, cy + 44], [cx - 34, cy + 32],
  ];
  polyPath(ctx, lowerHull);
  ctx.fillStyle = '#0e151d';
  ctx.fill();
  ctx.strokeStyle = '#060a0f';
  ctx.lineWidth = 2.0;
  ctx.stroke();

  polyPath(hCtx, lowerHull);
  hCtx.fillStyle = '#9c9c9c';
  hCtx.fill();

  // Main angled faceted upper carapace
  const upperHull = [
    [cx, cy - 46],
    [cx + 38, cy - 16],
    [cx + 32, cy + 20],
    [cx + 15, cy + 34],
    [cx - 15, cy + 34],
    [cx - 32, cy + 20],
    [cx - 38, cy - 16],
  ];
  const hullGrad = ctx.createLinearGradient(cx - 36, cy - 44, cx + 36, cy + 34);
  if (isRepair) {
    hullGrad.addColorStop(0, '#96f0c4');
    hullGrad.addColorStop(0.28, '#387e62');
    hullGrad.addColorStop(0.68, '#1a3830');
    hullGrad.addColorStop(1, '#0c1c18');
  } else if (isFlame) {
    hullGrad.addColorStop(0, '#d88256');
    hullGrad.addColorStop(0.28, '#6e2d1e');
    hullGrad.addColorStop(0.68, '#2d1818');
    hullGrad.addColorStop(1, '#120c10');
  } else {
    hullGrad.addColorStop(0, '#7892a8');
    hullGrad.addColorStop(0.26, '#364858');
    hullGrad.addColorStop(0.66, '#1b2632');
    hullGrad.addColorStop(1, '#0c121a');
  }
  polyPath(ctx, upperHull);
  ctx.fillStyle = hullGrad;
  ctx.fill();
  ctx.save();
  ctx.clip();
  drawCarbonWeaveOverlay(ctx, cx - 40, cy - 48, 80, 86, 5, 0.13);
  ctx.restore();
  polyPath(ctx, upperHull);
  ctx.strokeStyle = '#090e14';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Sculpted upper dome heightfield
  const domeG = hCtx.createRadialGradient(cx, cy - 8, 6, cx, cy - 4, 44);
  domeG.addColorStop(0, '#ffffff');
  domeG.addColorStop(0.65, '#c8c8c8');
  domeG.addColorStop(1, '#787878');
  polyPath(hCtx, upperHull);
  hCtx.fillStyle = domeG;
  hCtx.fill();

  // Left & right sloped stealth armor cheek facets (catches directional lighting!)
  polyPath(ctx, [[cx, cy - 46], [cx - 38, cy - 16], [cx - 18, cy - 10], [cx, cy - 26]]);
  ctx.fillStyle = 'rgba(218, 240, 255, 0.16)';
  ctx.fill();
  polyPath(ctx, [[cx, cy - 46], [cx + 38, cy - 16], [cx + 18, cy - 10], [cx, cy - 26]]);
  ctx.fillStyle = 'rgba(4, 10, 18, 0.28)';
  ctx.fill();

  // Recessed panel seam lines & diagonal cooling louvers on rear battery bay
  ctx.strokeStyle = 'rgba(5, 10, 16, 0.85)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 26, cy - 12); ctx.lineTo(cx, cy - 26); ctx.lineTo(cx + 26, cy - 12);
  ctx.moveTo(cx - 24, cy + 8); ctx.lineTo(cx - 12, cy - 6); ctx.lineTo(cx + 12, cy - 6); ctx.lineTo(cx + 24, cy + 8);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(195, 224, 248, 0.42)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(cx - 25, cy - 10.5); ctx.lineTo(cx, cy - 24.5); ctx.lineTo(cx + 25, cy - 10.5);
  ctx.stroke();

  // Cooling vent slits along dorsal rear deck
  for (let v = 0; v < 4; v += 1) {
    const vy = cy - 34 + v * 5;
    ctx.fillStyle = '#080c12';
    ctx.fillRect(cx - 11, vy, 8, 2.2);
    ctx.fillRect(cx + 3, vy, 8, 2.2);
    hCtx.fillStyle = '#404040';
    hCtx.fillRect(cx - 11, vy, 8, 2.2);
    hCtx.fillRect(cx + 3, vy, 8, 2.2);
  }

  // 4 brushed titanium hex fasteners anchoring the upper stealth shell
  drawHexBolt(ctx, hCtx, cx - 22, cy - 14, 2.7);
  drawHexBolt(ctx, hCtx, cx + 22, cy - 14, 2.7);
  drawHexBolt(ctx, hCtx, cx - 19, cy + 16, 2.7);
  drawHexBolt(ctx, hCtx, cx + 19, cy + 16, 2.7);

  // Narrow razor-focused core telemetry LED strip along dorsal spine
  rRectPath(ctx, cx - 12, cy - 1.5, 24, 4.4, 2);
  ctx.fillStyle = accentDark; ctx.fill();
  rRectPath(ctx, cx - 10.5, cy - 0.5, 21, 2.4, 1.2);
  ctx.fillStyle = accentHex; ctx.fill();
  rRectPath(emCtx, cx - 10.5, cy - 0.5, 21, 2.4, 1.2);
  emCtx.fillStyle = accentHex; emCtx.fill();

  // --- F. Front Articulated Optical Gimbal Sphere + Multi-Coated Targeting Lens ---
  const gy = cy + 25;
  // Machined aluminum twin gimbal yoke arms
  ctx.fillStyle = '#263442';
  ctx.strokeStyle = '#090e14';
  ctx.lineWidth = 1.4;
  rRectPath(ctx, cx - 20, gy - 10, 6, 16, 2); ctx.fill(); ctx.stroke();
  rRectPath(ctx, cx + 14, gy - 10, 6, 16, 2); ctx.fill(); ctx.stroke();

  // Dark anodized spherical sensor turret
  const sphGrad = ctx.createRadialGradient(cx - 4, gy - 5, 2, cx, gy, 15.5);
  sphGrad.addColorStop(0, '#5a7288');
  sphGrad.addColorStop(0.55, '#1d2834');
  sphGrad.addColorStop(1, '#090e14');
  ctx.fillStyle = sphGrad;
  ctx.beginPath(); ctx.arc(cx, gy, 14.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#070a0f'; ctx.lineWidth = 1.6; ctx.stroke();

  // Gimbal sphere in heightfield
  const sgH = hCtx.createRadialGradient(cx - 2, gy - 3, 1, cx, gy, 14.5);
  sgH.addColorStop(0, '#ffffff');
  sgH.addColorStop(0.7, '#d0d0d0');
  sgH.addColorStop(1, '#606060');
  hCtx.fillStyle = sgH;
  hCtx.beginPath(); hCtx.arc(cx, gy, 14.5, 0, Math.PI * 2); hCtx.fill();

  // Recessed multi-coated optical lens bezel + sharp glowing targeting iris
  ctx.fillStyle = '#060a10';
  ctx.beginPath(); ctx.arc(cx - 2, gy + 1, 9.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#7c96aa'; ctx.lineWidth = 1.1; ctx.stroke();

  const lensG = ctx.createRadialGradient(cx - 3.5, gy - 0.5, 1, cx - 2, gy + 1, 7.6);
  lensG.addColorStop(0, accentCore);
  lensG.addColorStop(0.42, accentHex);
  lensG.addColorStop(0.80, accentDark);
  lensG.addColorStop(1, '#050a10');
  ctx.fillStyle = lensG;
  ctx.beginPath(); ctx.arc(cx - 2, gy + 1, 7.4, 0, Math.PI * 2); ctx.fill();

  // Crisp optical glass specular glint
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(cx - 4.6, gy - 1.8, 2.3, 1.3, -0.45, 0, Math.PI * 2); ctx.fill();

  // Secondary micro thermal FLIR lens beside primary optic
  ctx.fillStyle = '#101822';
  ctx.beginPath(); ctx.arc(cx + 8.6, gy + 1.5, 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff6038';
  ctx.beginPath(); ctx.arc(cx + 8.6, gy + 1.5, 1.6, 0, Math.PI * 2); ctx.fill();

  // Razor-focused optical targeting lens in emissiveTex (zero blurry wash!)
  const emLens = emCtx.createRadialGradient(cx - 2, gy + 1, 0.5, cx - 2, gy + 1, 7.2);
  emLens.addColorStop(0, accentCore);
  emLens.addColorStop(0.55, accentHex);
  emLens.addColorStop(1, 'rgba(0,0,0,0)');
  emCtx.fillStyle = emLens;
  emCtx.beginPath(); emCtx.arc(cx - 2, gy + 1, 7.2, 0, Math.PI * 2); emCtx.fill();
  emCtx.fillStyle = '#ff4824';
  emCtx.beginPath(); emCtx.arc(cx + 8.6, gy + 1.5, 1.8, 0, Math.PI * 2); emCtx.fill();

  ctx.restore(); emCtx.restore(); hCtx.restore();
}

/**
 * 2) HYPER-DETAILED MILITARY ARMORED LANDMINE (`frag_mine`, 256x256)
 */
function paintArmoredMine(ctx, emCtx, hCtx, S, { armedPhase = 0 }) {
  const sc = S / 256;
  ctx.save(); emCtx.save(); hCtx.save();
  ctx.scale(sc, sc); emCtx.scale(sc, sc); hCtx.scale(sc, sc);

  const cx = 128;
  const cy = 128;
  const lit = (armedPhase & 1) === 1;

  // --- A. Heavy Chamfered Octagonal Armored Lower Base Flange w/ Deep Bevel Shadow Lip ---
  const octRot = Math.PI / 8;
  drawRegularPoly(ctx, cx, cy + 4, 114, 8, octRot);
  ctx.fillStyle = '#0d1218';
  ctx.fill();

  const outerGrad = ctx.createLinearGradient(cx - 108, cy - 108, cx + 108, cy + 108);
  outerGrad.addColorStop(0, '#6a7a70');     // olive-titanium catchlight
  outerGrad.addColorStop(0.32, '#3d4a44');
  outerGrad.addColorStop(0.72, '#222b29');
  outerGrad.addColorStop(1, '#11171a');
  drawRegularPoly(ctx, cx, cy, 110, 8, octRot);
  ctx.fillStyle = outerGrad;
  ctx.fill();
  ctx.strokeStyle = '#090d12';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Heightfield base octagon
  drawRegularPoly(hCtx, cx, cy, 110, 8, octRot);
  hCtx.fillStyle = '#787878';
  hCtx.fill();

  // Inner chamfered shoulder armor plate
  const shoulderGrad = ctx.createLinearGradient(cx - 94, cy - 94, cx + 94, cy + 94);
  shoulderGrad.addColorStop(0, '#5a6b63');
  shoulderGrad.addColorStop(0.45, '#34403b');
  shoulderGrad.addColorStop(1, '#182022');
  drawRegularPoly(ctx, cx, cy, 96, 8, octRot);
  ctx.fillStyle = shoulderGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(186, 212, 198, 0.34)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  drawRegularPoly(hCtx, cx, cy, 96, 8, octRot);
  hCtx.fillStyle = '#a8a8a8';
  hCtx.fill();

  // Subtle metallic wear scratches on octagonal chamfer corners
  ctx.strokeStyle = 'rgba(198, 216, 210, 0.32)';
  ctx.lineWidth = 1.3;
  for (let i = 0; i < 8; i += 1) {
    const a = octRot + (i / 8) * Math.PI * 2;
    const x0 = cx + Math.cos(a) * 96;
    const y0 = cy + Math.sin(a) * 96;
    const x1 = cx + Math.cos(a) * 108;
    const y1 = cy + Math.sin(a) * 108;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }

  // --- B. 16 Radial Shrapnel Fragmentation Score Grooves ---
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    const x0 = cx + Math.cos(a) * 75;
    const y0 = cy + Math.sin(a) * 75;
    const x1 = cx + Math.cos(a) * 102;
    const y1 = cy + Math.sin(a) * 102;
    ctx.strokeStyle = '#0c1115';
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.strokeStyle = 'rgba(176, 198, 190, 0.24)';
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(x0 + 1, y0 + 1); ctx.lineTo(x1 + 1, y1 + 1); ctx.stroke();

    hCtx.strokeStyle = '#282828';
    hCtx.lineWidth = 3.0;
    hCtx.beginPath(); hCtx.moveTo(x0, y0); hCtx.lineTo(x1, y1); hCtx.stroke();
  }

  // --- C. 6 Recessed Hex Anchor Bolts ---
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    drawHexBolt(ctx, hCtx, cx + Math.cos(a) * 86, cy + Math.sin(a) * 86, 6.2);
  }

  // --- D. Crisp Yellow-Black Diagonal Tactical Hazard Chevron Collar ---
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 74, 0, Math.PI * 2);
  ctx.arc(cx, cy, 52, 0, Math.PI * 2, true);
  ctx.closePath();
  ctx.clip();

  ctx.fillStyle = '#14181e';
  ctx.fillRect(cx - 76, cy - 76, 152, 152);

  // Diagonal crisp tactical amber-yellow hazard stripes
  ctx.fillStyle = '#e8b620';
  for (let s = -160; s < 160; s += 24) {
    ctx.beginPath();
    ctx.moveTo(cx + s, cy - 80);
    ctx.lineTo(cx + s + 12, cy - 80);
    ctx.lineTo(cx + s - 68, cy + 80);
    ctx.lineTo(cx + s - 80, cy + 80);
    ctx.closePath();
    ctx.fill();
  }
  // Subtle directional cylindrical shading over painted hazard collar
  const colShade = ctx.createLinearGradient(cx - 74, cy - 74, cx + 74, cy + 74);
  colShade.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  colShade.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
  colShade.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
  ctx.fillStyle = colShade;
  ctx.fillRect(cx - 76, cy - 76, 152, 152);
  ctx.restore();

  // Machined collar retainer bevel rings
  ctx.strokeStyle = '#0a0e14'; ctx.lineWidth = 3.2;
  ctx.beginPath(); ctx.arc(cx, cy, 74, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(190, 210, 224, 0.44)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(cx, cy, 72.2, 0, Math.PI * 2); ctx.stroke();

  hCtx.strokeStyle = '#383838'; hCtx.lineWidth = 3.5;
  hCtx.beginPath(); hCtx.arc(cx, cy, 74, 0, Math.PI * 2); hCtx.stroke();
  hCtx.fillStyle = '#bebebe';
  hCtx.beginPath(); hCtx.arc(cx, cy, 52, 0, Math.PI * 2); hCtx.fill();

  // --- E. Raised Concentric Central Pressure Plate ---
  ctx.fillStyle = '#090d12';
  ctx.beginPath(); ctx.arc(cx, cy, 52, 0, Math.PI * 2); ctx.fill();

  const plateGrad = ctx.createRadialGradient(cx - 12, cy - 12, 4, cx, cy, 50);
  plateGrad.addColorStop(0, '#788c98');
  plateGrad.addColorStop(0.52, '#3d4c56');
  plateGrad.addColorStop(0.88, '#222c34');
  plateGrad.addColorStop(1, '#121820');
  ctx.fillStyle = plateGrad;
  ctx.beginPath(); ctx.arc(cx, cy, 48.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(205, 226, 240, 0.42)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Concentric lathe grip grooves + 4 hinged pressure-actuator leaf gaps
  ctx.strokeStyle = 'rgba(10, 15, 20, 0.65)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(cx, cy, 38, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 29, 0, Math.PI * 2); ctx.stroke();

  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    ctx.strokeStyle = '#0a0f14';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 23, cy + Math.sin(a) * 23);
    ctx.lineTo(cx + Math.cos(a) * 48, cy + Math.sin(a) * 48);
    ctx.stroke();
    hCtx.strokeStyle = '#404040';
    hCtx.lineWidth = 2.8;
    hCtx.beginPath();
    hCtx.moveTo(cx + Math.cos(a) * 23, cy + Math.sin(a) * 23);
    hCtx.lineTo(cx + Math.cos(a) * 48, cy + Math.sin(a) * 48);
    hCtx.stroke();
  }

  // Heightfield raised pressure plate dome
  const pH = hCtx.createRadialGradient(cx, cy, 12, cx, cy, 48);
  pH.addColorStop(0, '#e8e8e8');
  pH.addColorStop(0.82, '#d2d2d2');
  pH.addColorStop(1, '#848484');
  hCtx.fillStyle = pH;
  hCtx.beginPath(); hCtx.arc(cx, cy, 47, 0, Math.PI * 2); hCtx.fill();

  // --- F. Armored Glass Central LED Beacon Dome + 4-Prong Protective Metal Cage ---
  // Cylindrical dark steel collar bezel
  const bezG = ctx.createLinearGradient(cx - 22, cy - 22, cx + 22, cy + 22);
  bezG.addColorStop(0, '#8ba0b0');
  bezG.addColorStop(0.5, '#323f4a');
  bezG.addColorStop(1, '#10161c');
  ctx.fillStyle = bezG;
  ctx.beginPath(); ctx.arc(cx, cy, 23, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#080c10'; ctx.lineWidth = 2.0; ctx.stroke();

  // Recessed armored glass LED lens dome
  const domeG = ctx.createRadialGradient(cx - 4, cy - 5, 1.5, cx, cy, 16.5);
  if (lit) {
    domeG.addColorStop(0, '#fff2f4');
    domeG.addColorStop(0.32, '#ff3448');
    domeG.addColorStop(0.75, '#b80e22');
    domeG.addColorStop(1, '#36040a');
  } else {
    domeG.addColorStop(0, '#a82230');
    domeG.addColorStop(0.45, '#5a0e16');
    domeG.addColorStop(0.85, '#26060a');
    domeG.addColorStop(1, '#100406');
  }
  ctx.fillStyle = domeG;
  ctx.beginPath(); ctx.arc(cx, cy, 16.2, 0, Math.PI * 2); ctx.fill();

  // Curved sapphire glass specular highlight
  ctx.fillStyle = lit ? 'rgba(255, 255, 255, 0.88)' : 'rgba(255, 230, 235, 0.56)';
  ctx.beginPath(); ctx.ellipse(cx - 5.2, cy - 5.8, 4.8, 2.5, -0.65, 0, Math.PI * 2); ctx.fill();

  // 4-prong machined steel protective cage around LED glass dome
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2;
    ctx.strokeStyle = '#5c7080';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14);
    ctx.lineTo(cx + Math.cos(a) * 23, cy + Math.sin(a) * 23);
    ctx.stroke();
    ctx.strokeStyle = '#0a0f14';
    ctx.lineWidth = 1.0;
    ctx.stroke();
  }

  // Heightfield spherical LED glass dome
  const lH = hCtx.createRadialGradient(cx, cy, 1, cx, cy, 17);
  lH.addColorStop(0, '#ffffff');
  lH.addColorStop(0.65, '#dcdcdc');
  lH.addColorStop(1, '#989898');
  hCtx.fillStyle = lH;
  hCtx.beginPath(); hCtx.arc(cx, cy, 17, 0, Math.PI * 2); hCtx.fill();

  // Razor-focused Emissive Map: ONLY the central glass LED beacon dome glows (ZERO muddy ring wash!)
  const emDome = emCtx.createRadialGradient(cx, cy, 1, cx, cy, 15.8);
  if (lit) {
    emDome.addColorStop(0, '#ffe8ea');
    emDome.addColorStop(0.38, '#ff263a');
    emDome.addColorStop(0.84, '#b80a1c');
    emDome.addColorStop(1, 'rgba(0,0,0,0)');
  } else {
    emDome.addColorStop(0, '#78141e');
    emDome.addColorStop(0.65, '#32060c');
    emDome.addColorStop(1, 'rgba(0,0,0,0)');
  }
  emCtx.fillStyle = emDome;
  emCtx.beginPath(); emCtx.arc(cx, cy, 15.8, 0, Math.PI * 2); emCtx.fill();

  ctx.restore(); emCtx.restore(); hCtx.restore();
}

/**
 * 3) GTA 6 × CYBERPUNK 2077 HEAVY WAR-RIG / SIEGE TANK / SCORCHED LOCOMOTIVE (256x256)
 * Oriented charging UP the 3D boulevard (V-ramming plow at top, rear armor/exhaust at bottom).
 */
function paintArmoredVehicle(ctx, emCtx, hCtx, S, kind) {
  const sc = S / 256;
  ctx.save(); emCtx.save(); hCtx.save();
  ctx.scale(sc, sc); emCtx.scale(sc, sc); hCtx.scale(sc, sc);

  const isTank = kind === 'heavy_tank';
  const isTrain = kind === 'scorched_train';
  const cx = 128;

  // --- A. FRONT WELDED ANGLED V-WEDGE STEEL RAMMING PLOW w/ REINFORCED TEETH ---
  const plowTipY = isTrain ? 14 : isTank ? 22 : 24;
  const plowBaseY = isTrain ? 62 : isTank ? 64 : 64;
  const plowHW = isTank ? 86 : isTrain ? 78 : 76;

  // Lower plow underside shadow plate
  const plowOuter = [
    [cx, plowTipY],
    [cx + plowHW, plowBaseY - 6],
    [cx + plowHW - 6, plowBaseY + 12],
    [cx, plowTipY + 26],
    [cx - plowHW + 6, plowBaseY + 12],
    [cx - plowHW, plowBaseY - 6],
  ];
  const plowGrad = ctx.createLinearGradient(cx - plowHW, plowTipY, cx + plowHW, plowBaseY);
  if (isTrain) {
    plowGrad.addColorStop(0, '#5a2218');
    plowGrad.addColorStop(0.45, '#ff8e34');
    plowGrad.addColorStop(0.55, '#ffd468');
    plowGrad.addColorStop(1, '#3d1410');
  } else if (isTank) {
    plowGrad.addColorStop(0, '#44523e');
    plowGrad.addColorStop(0.48, '#90a688');
    plowGrad.addColorStop(1, '#222c20');
  } else {
    plowGrad.addColorStop(0, '#3a4e60');
    plowGrad.addColorStop(0.48, '#a8c8dc');
    plowGrad.addColorStop(1, '#182430');
  }
  polyPath(ctx, plowOuter);
  ctx.fillStyle = plowGrad; ctx.fill();
  ctx.strokeStyle = '#090d12'; ctx.lineWidth = 2.4; ctx.stroke();

  polyPath(hCtx, plowOuter);
  hCtx.fillStyle = '#c4c4c4'; hCtx.fill();

  // Welded steel ramming teeth & diagonal reinforcement ribs along V-plow
  for (let i = -3; i <= 3; i += 1) {
    const frac = i / 3.4;
    const tx = cx + frac * (plowHW * 0.88);
    const ty = plowTipY + Math.abs(frac) * (plowBaseY - plowTipY - 4);
    ctx.fillStyle = isTrain ? '#ffae44' : '#7d92a2';
    ctx.strokeStyle = '#0c1016'; ctx.lineWidth = 1.4;
    polyPath(ctx, [[tx - 4.5, ty + 4], [tx, ty - 7], [tx + 4.5, ty + 4]]);
    ctx.fill(); ctx.stroke();
    // Scorched scrape streaks along plow bevel
    ctx.strokeStyle = 'rgba(235, 246, 255, 0.32)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(tx, ty + 2); ctx.lineTo(tx * 0.92 + cx * 0.08, ty + 18); ctx.stroke();
  }

  // Molten glowing ram edge on Scorched Train
  if (isTrain) {
    emCtx.strokeStyle = '#ff7e22';
    emCtx.lineWidth = 4.2;
    emCtx.beginPath();
    emCtx.moveTo(cx - plowHW + 6, plowBaseY - 4);
    emCtx.lineTo(cx, plowTipY + 2);
    emCtx.lineTo(cx + plowHW - 6, plowBaseY - 4);
    emCtx.stroke();
  }

  // --- B. WHEEL ARCHES / CATERPILLAR ARMORED TREADS & SIDE SKIRTS ---
  const hullTop = 58;
  const hullBot = isTrain ? 236 : 226;
  const hullHW = isTank ? 72 : isTrain ? 66 : 62;
  const treadW = isTank ? 24 : isTrain ? 19 : 16;

  for (const side of [-1, 1]) {
    const tx = side < 0 ? (cx - hullHW - treadW + 4) : (cx + hullHW - 4);
    if (isTank || isTrain) {
      // Heavy steel caterpillar armored treads with cleats & bolted armored side skirts
      rRectPath(ctx, tx, hullTop + 6, treadW, hullBot - hullTop - 10, 5);
      ctx.fillStyle = '#141a20'; ctx.fill();
      ctx.strokeStyle = '#070a0e'; ctx.lineWidth = 2.0; ctx.stroke();
      hCtx.fillStyle = '#888888';
      rRectPath(hCtx, tx, hullTop + 6, treadW, hullBot - hullTop - 10, 5); hCtx.fill();

      // Ribbed metal track cleats
      for (let ty = hullTop + 14; ty < hullBot - 12; ty += 11) {
        ctx.fillStyle = isTrain ? '#483028' : '#3d4a3a';
        ctx.fillRect(tx + 2, ty, treadW - 4, 4.5);
        ctx.fillStyle = 'rgba(210, 228, 240, 0.25)';
        ctx.fillRect(tx + 2, ty, treadW - 4, 1.3);
        hCtx.fillStyle = '#c8c8c8';
        hCtx.fillRect(tx + 2, ty, treadW - 4, 4.5);
      }
      // Bolted ERA side-skirt armor plates over inner track shoulder
      for (let k = 0; k < 4; k += 1) {
        const sy = hullTop + 22 + k * 38;
        const sx = side < 0 ? (cx - hullHW - 6) : (cx + hullHW - 12);
        rRectPath(ctx, sx, sy, 18, 32, 2);
        ctx.fillStyle = isTrain ? '#4a1d18' : '#4a5c44';
        ctx.fill();
        ctx.strokeStyle = '#0c1116'; ctx.lineWidth = 1.5; ctx.stroke();
        drawHexBolt(ctx, hCtx, sx + 9, sy + 16, 2.3);
      }
    } else {
      // Heavy armored run-flat tires protruding cleanly from reinforced wheel arches
      const wheelYs = [88, 146, 198];
      for (let w = 0; w < wheelYs.length; w += 1) {
        const wy = wheelYs[w];
        rRectPath(ctx, tx, wy - 18, treadW, 36, 5);
        ctx.fillStyle = '#12171e'; ctx.fill();
        ctx.strokeStyle = '#06090d'; ctx.lineWidth = 2.0; ctx.stroke();
        // Chunky chevron tire tread blocks
        ctx.fillStyle = '#2a343e';
        for (let k = -13; k <= 11; k += 6) {
          ctx.fillRect(tx + 2, wy + k, treadW - 4, 3);
        }
        // Armored wheel arch fender flare
        const fx = side < 0 ? (cx - hullHW - 6) : (cx + hullHW - 8);
        rRectPath(ctx, fx, wy - 20, 14, 40, 3);
        ctx.fillStyle = '#334656'; ctx.fill();
        ctx.strokeStyle = '#0a0f15'; ctx.lineWidth = 1.5; ctx.stroke();
      }
    }
  }

  // --- C. MAIN BOLTED REACTIVE COMPOSITE ARMOR CHASSIS HULL ---
  const hullGrad = ctx.createLinearGradient(cx - hullHW, hullTop, cx + hullHW, hullBot);
  if (isTrain) {
    hullGrad.addColorStop(0, '#5a231c');
    hullGrad.addColorStop(0.35, '#3b1716');
    hullGrad.addColorStop(0.75, '#220e10');
    hullGrad.addColorStop(1, '#12080a');
  } else if (isTank) {
    hullGrad.addColorStop(0, '#728868');
    hullGrad.addColorStop(0.35, '#4b5c44');
    hullGrad.addColorStop(0.75, '#2c3828');
    hullGrad.addColorStop(1, '#161e14');
  } else {
    hullGrad.addColorStop(0, '#627e96');
    hullGrad.addColorStop(0.32, '#3a4f62');
    hullGrad.addColorStop(0.72, '#1e2c38');
    hullGrad.addColorStop(1, '#101820');
  }
  rRectPath(ctx, cx - hullHW, hullTop, hullHW * 2, hullBot - hullTop, 10);
  ctx.fillStyle = hullGrad; ctx.fill();
  ctx.strokeStyle = '#090d12'; ctx.lineWidth = 2.6; ctx.stroke();

  // Chassis bevel specular border & heightfield
  rRectPath(ctx, cx - hullHW + 4, hullTop + 4, hullHW * 2 - 8, hullBot - hullTop - 8, 8);
  ctx.strokeStyle = isTrain ? 'rgba(255, 168, 84, 0.36)' : 'rgba(182, 224, 248, 0.34)';
  ctx.lineWidth = 1.6; ctx.stroke();

  rRectPath(hCtx, cx - hullHW, hullTop, hullHW * 2, hullBot - hullTop, 10);
  hCtx.fillStyle = '#b4b4b4'; hCtx.fill();

  // Bolted ERA reactive composite armor tiles across front glacis & hull flanks
  const eraCols = 4;
  const eraW = (hullHW * 2 - 22) / eraCols;
  for (let c = 0; c < eraCols; c += 1) {
    const ex = cx - hullHW + 11 + c * eraW;
    rRectPath(ctx, ex + 1.5, hullTop + 10, eraW - 3, 20, 2);
    ctx.fillStyle = isTrain ? '#481b16' : isTank ? '#5c7054' : '#42596d';
    ctx.fill();
    ctx.strokeStyle = '#0c1118'; ctx.lineWidth = 1.4; ctx.stroke();
    hCtx.fillStyle = '#d4d4d4';
    rRectPath(hCtx, ex + 1.5, hullTop + 10, eraW - 3, 20, 2); hCtx.fill();
    drawHexBolt(ctx, hCtx, ex + eraW * 0.5, hullTop + 20, 2.0);
  }

  // --- D. TWIN BRILLIANT LED HEADLIGHT HOUSINGS (FRONT FENDERS) ---
  const headCol = isTrain ? '#ff9c34' : isTank ? '#ffe278' : '#7ef6ff';
  for (const side of [-1, 1]) {
    const lx = cx + side * (hullHW - 15);
    const ly = hullTop + 5;
    rRectPath(ctx, lx - 10, ly - 4, 20, 9, 2.5);
    ctx.fillStyle = '#121820'; ctx.fill();
    ctx.strokeStyle = '#7892a6'; ctx.lineWidth = 1.2; ctx.stroke();
    rRectPath(ctx, lx - 8, ly - 2.5, 16, 6, 1.8);
    ctx.fillStyle = '#ffffff'; ctx.fill();

    // Intense twin xenon/amber headlight housings in emissiveTex
    rRectPath(emCtx, lx - 9, ly - 3, 18, 7, 2);
    emCtx.fillStyle = headCol; emCtx.fill();
    rRectPath(emCtx, lx - 6, ly - 1.5, 12, 4, 1.5);
    emCtx.fillStyle = '#ffffff'; emCtx.fill();
  }

  // --- E. SUPERSTRUCTURE SPECIFICS (WAR-RIG vs SIEGE TANK vs SCORCHED LOCOMOTIVE) ---
  if (isTank) {
    // 1. Sloped Heavy Hexagonal Siege Turret
    const turPoly = [
      [cx - 34, 88], [cx + 34, 88], [cx + 50, 118], [cx + 42, 166],
      [cx + 26, 180], [cx - 26, 180], [cx - 42, 166], [cx - 50, 118],
    ];
    const tGrad = ctx.createLinearGradient(cx - 48, 90, cx + 48, 178);
    tGrad.addColorStop(0, '#8ba680');
    tGrad.addColorStop(0.45, '#586d50');
    tGrad.addColorStop(1, '#243020');
    polyPath(ctx, turPoly);
    ctx.fillStyle = tGrad; ctx.fill();
    ctx.strokeStyle = '#090e0a'; ctx.lineWidth = 2.4; ctx.stroke();
    polyPath(hCtx, turPoly); hCtx.fillStyle = '#e8e8e8'; hCtx.fill();

    // Twin Heavy Siege Rail-Cannons protruding far forward past V-plow!
    for (const side of [-1, 1]) {
      const bx = cx + side * 14;
      const barG = ctx.createLinearGradient(bx - 6, 0, bx + 6, 0);
      barG.addColorStop(0, '#1e281d'); barG.addColorStop(0.42, '#92ab8a'); barG.addColorStop(1, '#182218');
      rRectPath(ctx, bx - 5.5, 16, 11, 82, 2);
      ctx.fillStyle = barG; ctx.fill();
      ctx.strokeStyle = '#0a0f0a'; ctx.lineWidth = 1.8; ctx.stroke();
      // Muzzle brake & thermal bore jacket
      rRectPath(ctx, bx - 7.5, 12, 15, 14, 2);
      ctx.fillStyle = '#2d3a2a'; ctx.fill(); ctx.stroke();
      rRectPath(hCtx, bx - 6, 12, 12, 86, 2); hCtx.fillStyle = '#ffffff'; hCtx.fill();
      // Subtle cyan rail accelerator coils along barrels
      ctx.fillStyle = '#48f2ff';
      ctx.fillRect(bx - 1.5, 36, 3, 28);
      emCtx.fillStyle = '#48f2ff';
      emCtx.fillRect(bx - 1.5, 36, 3, 28);
    }

    // Commander Cupola Hatch + Cyan Laser Rangefinder Optic
    ctx.fillStyle = '#3c4c38';
    ctx.beginPath(); ctx.arc(cx - 14, 142, 15, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0a0e0a'; ctx.lineWidth = 2.0; ctx.stroke();
    drawHexBolt(ctx, hCtx, cx - 14, 142, 4.2);

    rRectPath(ctx, cx + 10, 124, 16, 12, 2);
    ctx.fillStyle = '#18221c'; ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#46f6ff'; ctx.fillRect(cx + 12, 126, 12, 5);
    emCtx.fillStyle = '#46f6ff'; emCtx.fillRect(cx + 12, 126, 12, 5);

    // Rear engine deck cooling louver grille
    for (let gy = 188; gy <= 212; gy += 6) {
      ctx.fillStyle = '#0d140e';
      ctx.fillRect(cx - 42, gy, 84, 3.2);
    }
  } else if (isTrain) {
    // 1. Armored Cylindrical Hellfire Boiler + Riveted Ribs + Glowing Furnace Vents
    const bGrad = ctx.createLinearGradient(cx - 44, 0, cx + 44, 0);
    bGrad.addColorStop(0, '#18080a');
    bGrad.addColorStop(0.32, '#6c2c22');
    bGrad.addColorStop(0.54, '#441a16');
    bGrad.addColorStop(1, '#140608');
    rRectPath(ctx, cx - 44, 72, 88, 92, 16);
    ctx.fillStyle = bGrad; ctx.fill();
    ctx.strokeStyle = '#080406'; ctx.lineWidth = 2.4; ctx.stroke();
    rRectPath(hCtx, cx - 44, 72, 88, 92, 16); hCtx.fillStyle = '#e6e6e6'; hCtx.fill();

    // Heavy iron boiler bands + roaring orange-white furnace louver vents along both sides!
    for (let by = 86; by <= 152; by += 22) {
      ctx.fillStyle = '#241010';
      ctx.fillRect(cx - 44, by, 88, 5);
      for (const side of [-1, 1]) {
        const vx = cx + side * 46;
        rRectPath(ctx, vx - 6, by + 6, 12, 12, 2);
        ctx.fillStyle = '#ff6a18'; ctx.fill();
        ctx.fillStyle = '#fff2a4'; ctx.fillRect(vx - 3, by + 8, 6, 8);
        emCtx.fillStyle = '#ff7218'; emCtx.fillRect(vx - 6, by + 6, 12, 12);
        emCtx.fillStyle = '#fff4b0'; emCtx.fillRect(vx - 3, by + 8, 6, 8);
      }
    }

    // Twin Towering Smokestack Furnace Exhaust Chimneys w/ Glowing Ember Throats
    for (const sy of [96, 134]) {
      ctx.fillStyle = '#1b0d0e';
      ctx.beginPath(); ctx.arc(cx, sy, 15, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#8e4c36'; ctx.lineWidth = 2.4; ctx.stroke();
      const embG = ctx.createRadialGradient(cx, sy, 2, cx, sy, 11);
      embG.addColorStop(0, '#fff4b4'); embG.addColorStop(0.55, '#ff6818'); embG.addColorStop(1, '#360a06');
      ctx.fillStyle = embG;
      ctx.beginPath(); ctx.arc(cx, sy, 10.5, 0, Math.PI * 2); ctx.fill();
      emCtx.fillStyle = embG;
      emCtx.beginPath(); emCtx.arc(cx, sy, 10.5, 0, Math.PI * 2); emCtx.fill();
      hCtx.fillStyle = '#ffffff';
      hCtx.beginPath(); hCtx.arc(cx, sy, 15, 0, Math.PI * 2); hCtx.fill();
    }

    // Armored Engineer Cab w/ Glowing Amber Visor Slit
    rRectPath(ctx, cx - 54, 164, 108, 56, 6);
    ctx.fillStyle = '#3c1614'; ctx.fill();
    ctx.strokeStyle = '#090406'; ctx.lineWidth = 2.2; ctx.stroke();
    rRectPath(ctx, cx - 40, 168, 80, 10, 2);
    ctx.fillStyle = '#ffaa34'; ctx.fill();
    rRectPath(emCtx, cx - 38, 169, 76, 8, 2);
    emCtx.fillStyle = '#ff9824'; emCtx.fill();
  } else {
    // --- MILITECH / NCPD ARMORED WAR-RIG APC ---
    // Sloped armored hood with cooling louvers
    for (let ly = 84; ly <= 104; ly += 6) {
      ctx.fillStyle = '#0d141c';
      ctx.fillRect(cx - 34, ly, 68, 3.2);
    }

    // Armored Panoramic Windshield Visor Slit w/ Glowing Interior Cyan HUD!
    const visorPoly = [[cx - 46, 112], [cx + 46, 112], [cx + 40, 128], [cx - 40, 128]];
    polyPath(ctx, visorPoly);
    ctx.fillStyle = '#071420'; ctx.fill();
    ctx.strokeStyle = '#8aa8be'; ctx.lineWidth = 2.0; ctx.stroke();
    // Interior cyan HUD glow visible through armored glass slit
    const hudG = ctx.createLinearGradient(cx - 36, 114, cx + 36, 126);
    hudG.addColorStop(0, '#167088');
    hudG.addColorStop(0.35, '#4ef8ff');
    hudG.addColorStop(0.5, '#d8feff');
    hudG.addColorStop(0.65, '#4ef8ff');
    hudG.addColorStop(1, '#167088');
    ctx.fillStyle = hudG;
    ctx.fillRect(cx - 36, 116, 72, 7.5);
    // Armored center windshield pillar bar
    ctx.fillStyle = '#182430';
    ctx.fillRect(cx - 3, 112, 6, 16);

    emCtx.fillStyle = '#3cf4ff';
    emCtx.fillRect(cx - 35, 116.5, 31, 6.5);
    emCtx.fillRect(cx + 4, 116.5, 31, 6.5);

    // Armored Roof Cabin Deck + NCPD Red/Blue Strobe Lightbar
    rRectPath(ctx, cx - 46, 130, 92, 82, 6);
    const roofG = ctx.createLinearGradient(cx - 46, 130, cx + 46, 212);
    roofG.addColorStop(0, '#5a768c'); roofG.addColorStop(0.5, '#304352'); roofG.addColorStop(1, '#182430');
    ctx.fillStyle = roofG; ctx.fill();
    ctx.strokeStyle = '#0a1016'; ctx.lineWidth = 2.0; ctx.stroke();
    rRectPath(hCtx, cx - 46, 130, 92, 82, 6); hCtx.fillStyle = '#e0e0e0'; hCtx.fill();

    // Red/Blue NCPD Roof Lightbar right behind windshield
    rRectPath(ctx, cx - 34, 134, 68, 9, 3);
    ctx.fillStyle = '#141a22'; ctx.fill();
    ctx.fillStyle = '#ff284c'; ctx.fillRect(cx - 31, 135.5, 28, 6);
    ctx.fillStyle = '#2ef2ff'; ctx.fillRect(cx + 3, 135.5, 28, 6);
    emCtx.fillStyle = '#ff2448'; emCtx.fillRect(cx - 31, 135.5, 28, 6);
    emCtx.fillStyle = '#2ef2ff'; emCtx.fillRect(cx + 3, 135.5, 28, 6);

    // Roof-Mounted 360° Rotary Minigun Turret + Ammo Drum
    ctx.fillStyle = '#22303c';
    ctx.beginPath(); ctx.arc(cx, 174, 22, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0a1016'; ctx.lineWidth = 2.0; ctx.stroke();
    hCtx.fillStyle = '#ffffff';
    hCtx.beginPath(); hCtx.arc(cx, 174, 22, 0, Math.PI * 2); hCtx.fill();
    // Rotary multi-barrel cluster pointing forward
    for (const bx of [-4.5, 0, 4.5]) {
      ctx.fillStyle = bx === 0 ? '#9ab4c8' : '#4a5c6c';
      ctx.fillRect(cx + bx - 1.6, 138, 3.2, 34);
    }
    ctx.fillStyle = '#1a2430';
    ctx.fillRect(cx - 7, 146, 14, 4);
    ctx.fillRect(cx - 7, 158, 14, 4);
    drawHexBolt(ctx, hCtx, cx, 174, 5.2);
  }

  // --- F. REAR CRIMSON LED TAILLIGHTS & QUAD EXHAUST PIPES ---
  for (const side of [-1, 1]) {
    const tx = cx + side * (hullHW - 18);
    rRectPath(ctx, tx - 11, hullBot - 10, 22, 7, 2);
    ctx.fillStyle = '#ff2644'; ctx.fill();
    ctx.fillStyle = '#ffd2dc'; ctx.fillRect(tx - 7, hullBot - 8.2, 14, 3);
    rRectPath(emCtx, tx - 11, hullBot - 10, 22, 7, 2);
    emCtx.fillStyle = '#ff2442'; emCtx.fill();

    // Armored exhaust pipes
    const ex = cx + side * 20;
    rRectPath(ctx, ex - 6, hullBot - 5, 12, 11, 2);
    ctx.fillStyle = '#2a3642'; ctx.fill();
    ctx.strokeStyle = '#080c10'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = isTrain ? '#ff8828' : '#3eeeff';
    ctx.fillRect(ex - 4, hullBot + 2, 8, 3.5);
    emCtx.fillStyle = isTrain ? '#ff7820' : '#3eeeff';
    emCtx.fillRect(ex - 4, hullBot + 2, 8, 3.5);
  }

  ctx.restore(); emCtx.restore(); hCtx.restore();
}

/**
 * 4) CRISP 256x256 TACTICAL HAZARD PROPS & ORDNANCE WARHEADS
 * Kinds: 'cryo_pylon' | 'thermobaric_missile' | 'interceptor_missile' | 'dry_ice_spear' | 'air_blade' | 'fuel_canister'
 */
function paintHazardProp(ctx, emCtx, hCtx, S, kind, phase = 0) {
  const sc = S / 256;
  ctx.save(); emCtx.save(); hCtx.save();
  ctx.scale(sc, sc); emCtx.scale(sc, sc); hCtx.scale(sc, sc);

  const cx = 128;

  if (kind === 'cryo_pylon') {
    const pulse = (phase & 1) === 1 ? 1.0 : 0.78;
    // Heavy hexagonal titanium tripod base anchored on wet asphalt
    for (const ang of [-2.4, -0.74, 1.57]) {
      const lx = cx + Math.cos(ang) * 76;
      const ly = 204 + Math.sin(ang) * 28;
      ctx.strokeStyle = '#182430'; ctx.lineWidth = 15; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx, 196); ctx.lineTo(lx, ly); ctx.stroke();
      ctx.strokeStyle = '#607e96'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(cx, 195); ctx.lineTo(lx, ly - 1); ctx.stroke();
      drawHexBolt(ctx, hCtx, lx, ly, 5.0);
    }
    // Lower armored octagonal generator plinth
    drawRegularPoly(ctx, cx, 196, 48, 8, Math.PI / 8);
    const baseG = ctx.createLinearGradient(cx - 46, 160, cx + 46, 224);
    baseG.addColorStop(0, '#688aa4'); baseG.addColorStop(0.5, '#2b4054'); baseG.addColorStop(1, '#101c28');
    ctx.fillStyle = baseG; ctx.fill();
    ctx.strokeStyle = '#081018'; ctx.lineWidth = 2.4; ctx.stroke();
    drawRegularPoly(hCtx, cx, 196, 48, 8, Math.PI / 8); hCtx.fillStyle = '#b0b0b0'; hCtx.fill();

    // Central pressurized metallic cryogenic cylinder
    const cylG = ctx.createLinearGradient(cx - 32, 0, cx + 32, 0);
    cylG.addColorStop(0, '#162838'); cylG.addColorStop(0.32, '#78a8c6');
    cylG.addColorStop(0.66, '#365872'); cylG.addColorStop(1, '#101d2a');
    rRectPath(ctx, cx - 30, 86, 60, 114, 10);
    ctx.fillStyle = cylG; ctx.fill();
    ctx.strokeStyle = '#081018'; ctx.lineWidth = 2.4; ctx.stroke();
    rRectPath(hCtx, cx - 30, 86, 60, 114, 10); hCtx.fillStyle = '#e0e0e0'; hCtx.fill();

    // 4 Glowing Frost-Cyan Superconducting Cooling Coils wrapping cylinder
    for (let c = 0; c < 4; c += 1) {
      const cyy = 104 + c * 22;
      rRectPath(ctx, cx - 36, cyy, 72, 11, 5);
      ctx.fillStyle = '#122636'; ctx.fill();
      ctx.strokeStyle = '#7098b4'; ctx.lineWidth = 1.4; ctx.stroke();
      rRectPath(ctx, cx - 32, cyy + 2.5, 64, 6, 3);
      ctx.fillStyle = '#58f6ff'; ctx.fill();
      ctx.fillStyle = '#e6feff'; ctx.fillRect(cx - 24, cyy + 4, 48, 2.2);

      rRectPath(emCtx, cx - 32, cyy + 2.5, 64, 6, 3);
      emCtx.fillStyle = pulse > 0.9 ? '#6ef8ff' : '#32d8f0'; emCtx.fill();
    }

    // Faceted Sapphire Cryo Emitter Spire + Flanking Sharp Ice Shards
    const shards = [
      [[cx, 20], [cx + 22, 88], [cx, 100], [cx - 22, 88]],
      [[cx - 56, 66], [cx - 26, 120], [cx - 38, 134], [cx - 64, 110]],
      [[cx + 56, 66], [cx + 64, 110], [cx + 38, 134], [cx + 26, 120]],
      [[cx - 46, 148], [cx - 22, 178], [cx - 36, 198], [cx - 68, 184]],
      [[cx + 46, 148], [cx + 68, 184], [cx + 36, 198], [cx + 22, 178]],
    ];
    for (let s = 0; s < shards.length; s += 1) {
      const pts = shards[s];
      const ig = ctx.createLinearGradient(pts[0][0] - 18, pts[0][1], pts[1][0] + 16, pts[2][1]);
      ig.addColorStop(0, '#ffffff');
      ig.addColorStop(0.35, '#86f6ff');
      ig.addColorStop(0.75, '#1e84c8');
      ig.addColorStop(1, '#0c3a64');
      polyPath(ctx, pts); ctx.fillStyle = ig; ctx.fill();
      ctx.strokeStyle = '#082c4c'; ctx.lineWidth = 1.8; ctx.stroke();
      polyPath(hCtx, pts); hCtx.fillStyle = '#f8f8f8'; hCtx.fill();

      // Razor internal cryo-vein glow in emissiveTex
      emCtx.strokeStyle = '#8ef8ff';
      emCtx.lineWidth = s === 0 ? 5.0 : 2.8;
      emCtx.beginPath();
      emCtx.moveTo(pts[0][0], pts[0][1] + 6);
      emCtx.lineTo(pts[2][0], pts[2][1] - 4);
      emCtx.stroke();
    }
  } else if (kind === 'thermobaric_missile') {
    // Finned Military Thermobaric Warhead pointing UP (-Y)
    // 4 swept matte-carbon delta stabilizer fins
    const leftFin = [[cx - 24, 152], [cx - 72, 206], [cx - 66, 218], [cx - 24, 202]];
    const rightFin = [[cx + 24, 152], [cx + 72, 206], [cx + 66, 218], [cx + 24, 202]];
    for (const fin of [leftFin, rightFin]) {
      polyPath(ctx, fin);
      ctx.fillStyle = '#283038'; ctx.fill();
      ctx.strokeStyle = '#0a0e14'; ctx.lineWidth = 2.2; ctx.stroke();
      polyPath(hCtx, fin); hCtx.fillStyle = '#909090'; hCtx.fill();
    }

    // Tapered Titanium Thruster Nozzle w/ Glowing White-Orange Ignition Throat
    const noz = [[cx - 20, 202], [cx + 20, 202], [cx + 26, 228], [cx - 26, 228]];
    polyPath(ctx, noz);
    ctx.fillStyle = '#2e3842'; ctx.fill(); ctx.strokeStyle = '#0a0e14'; ctx.lineWidth = 2.0; ctx.stroke();
    const thrG = ctx.createRadialGradient(cx, 228, 3, cx, 232, 22);
    thrG.addColorStop(0, '#ffffff'); thrG.addColorStop(0.45, '#ffbe38'); thrG.addColorStop(0.85, '#ff4810'); thrG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = thrG; ctx.beginPath(); ctx.ellipse(cx, 229, 20, 11, 0, 0, Math.PI * 2); ctx.fill();
    emCtx.fillStyle = thrG; emCtx.beginPath(); emCtx.ellipse(cx, 229, 21, 13, 0, 0, Math.PI * 2); emCtx.fill();

    // Brushed Olive-Gunmetal Cylindrical Warhead Fuselage
    const bodyG = ctx.createLinearGradient(cx - 28, 0, cx + 28, 0);
    bodyG.addColorStop(0, '#20262a'); bodyG.addColorStop(0.32, '#86968e');
    bodyG.addColorStop(0.65, '#46524c'); bodyG.addColorStop(1, '#141a1c');
    rRectPath(ctx, cx - 26, 76, 52, 130, 8);
    ctx.fillStyle = bodyG; ctx.fill();
    ctx.strokeStyle = '#0a0e12'; ctx.lineWidth = 2.4; ctx.stroke();
    rRectPath(hCtx, cx - 26, 76, 52, 130, 8); hCtx.fillStyle = '#e8e8e8'; hCtx.fill();

    // High-Visibility Painted Crimson Warhead Band + Yellow-Black Hazard Collar
    ctx.fillStyle = '#d42c1a';
    ctx.fillRect(cx - 25, 86, 50, 22);
    ctx.fillStyle = '#f2be24';
    ctx.fillRect(cx - 25, 110, 50, 12);
    ctx.fillStyle = '#14181e';
    for (let sx = cx - 24; sx < cx + 24; sx += 12) ctx.fillRect(sx, 110, 6, 12);

    // Riveted structural clamp rings
    for (const ry of [140, 174]) {
      ctx.fillStyle = '#1c242c'; ctx.fillRect(cx - 27, ry, 54, 6);
      ctx.fillStyle = 'rgba(220, 236, 248, 0.45)'; ctx.fillRect(cx - 26, ry + 1, 52, 1.5);
    }

    // Tapered Matte-Ceramic Ogive Nosecone + Brass Impact Fuse Tip
    const nose = [[cx - 26, 78], [cx - 18, 44], [cx, 16], [cx + 18, 44], [cx + 26, 78]];
    const nG = ctx.createLinearGradient(cx - 24, 24, cx + 24, 78);
    nG.addColorStop(0, '#ff8048'); nG.addColorStop(0.42, '#c82e18'); nG.addColorStop(1, '#48100c');
    polyPath(ctx, nose); ctx.fillStyle = nG; ctx.fill(); ctx.strokeStyle = '#0c0a0e'; ctx.lineWidth = 2.2; ctx.stroke();
    polyPath(hCtx, nose); hCtx.fillStyle = '#f2f2f2'; hCtx.fill();

    // Brass contact fuse tip
    polyPath(ctx, [[cx - 7, 28], [cx, 12], [cx + 7, 28]]);
    ctx.fillStyle = '#f2cc58'; ctx.fill(); ctx.stroke();

    // Center dorsal stabilizer fin
    ctx.fillStyle = '#3c4854';
    ctx.fillRect(cx - 3.5, 152, 7, 52);
    ctx.strokeStyle = '#0a0e12'; ctx.lineWidth = 1.4; ctx.strokeRect(cx - 3.5, 152, 7, 52);
  } else if (kind === 'interceptor_missile') {
    // Sleek Satin-White & Slate Cyber-Seeker Interceptor Missile pointing UP (-Y)
    // Canard steering fins + clipped rear tail fins
    for (const [y0, y1, span] of [[86, 112, 42], [164, 212, 56]]) {
      for (const side of [-1, 1]) {
        const fin = [[cx + side * 18, y0], [cx + side * span, y1 - 6], [cx + side * span, y1], [cx + side * 18, y1]];
        polyPath(ctx, fin);
        ctx.fillStyle = '#2a3846'; ctx.fill(); ctx.strokeStyle = '#090e14'; ctx.lineWidth = 2.0; ctx.stroke();
        polyPath(hCtx, fin); hCtx.fillStyle = '#a0a0a0'; hCtx.fill();
      }
    }

    // Cyan Plasma Thruster Nozzle
    const noz = [[cx - 14, 208], [cx + 14, 208], [cx + 18, 228], [cx - 18, 228]];
    polyPath(ctx, noz); ctx.fillStyle = '#243240'; ctx.fill(); ctx.stroke();
    const pG = ctx.createRadialGradient(cx, 230, 2, cx, 232, 18);
    pG.addColorStop(0, '#ffffff'); pG.addColorStop(0.45, '#5cf6ff'); pG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = pG; ctx.beginPath(); ctx.ellipse(cx, 230, 16, 10, 0, 0, Math.PI * 2); ctx.fill();
    emCtx.fillStyle = pG; emCtx.beginPath(); emCtx.ellipse(cx, 230, 17, 12, 0, 0, Math.PI * 2); emCtx.fill();

    // Satin-White Composite Cylindrical Fuselage
    const bG = ctx.createLinearGradient(cx - 20, 0, cx + 20, 0);
    bG.addColorStop(0, '#5a6d7e'); bG.addColorStop(0.34, '#f2f8ff');
    bG.addColorStop(0.68, '#a4b8ca'); bG.addColorStop(1, '#263442');
    rRectPath(ctx, cx - 19, 68, 38, 142, 6);
    ctx.fillStyle = bG; ctx.fill(); ctx.strokeStyle = '#0a1018'; ctx.lineWidth = 2.2; ctx.stroke();
    rRectPath(hCtx, cx - 19, 68, 38, 142, 6); hCtx.fillStyle = '#ececec'; hCtx.fill();

    // Tactical navy stripe & guidance ring
    ctx.fillStyle = '#182838'; ctx.fillRect(cx - 18, 128, 36, 18);
    ctx.fillStyle = '#48f4ff'; ctx.fillRect(cx - 18, 66, 36, 5);
    emCtx.fillStyle = '#48f4ff'; emCtx.fillRect(cx - 18, 66, 36, 5);

    // Crimson Optical Seeker Radome Tip
    const radome = [[cx - 19, 68], [cx - 12, 34], [cx, 14], [cx + 12, 34], [cx + 19, 68]];
    const rG = ctx.createLinearGradient(cx - 16, 18, cx + 16, 68);
    rG.addColorStop(0, '#ff6854'); rG.addColorStop(0.5, '#d62230'); rG.addColorStop(1, '#4c0c14');
    polyPath(ctx, radome); ctx.fillStyle = rG; ctx.fill(); ctx.stroke();
    polyPath(hCtx, radome); hCtx.fillStyle = '#f8f8f8'; hCtx.fill();
  } else if (kind === 'dry_ice_spear') {
    // Faceted Diamond Cryo Spear pointing UP (-Y)
    const outer = [[cx, 12], [cx + 42, 108], [cx + 22, 232], [cx, 244], [cx - 22, 232], [cx - 42, 108]];
    // Left bright glacier-cyan lit facet
    const lG = ctx.createLinearGradient(cx - 42, 16, cx, 240);
    lG.addColorStop(0, '#ffffff'); lG.addColorStop(0.35, '#a4f8ff'); lG.addColorStop(0.8, '#38c8f4'); lG.addColorStop(1, '#1670b4');
    polyPath(ctx, [[cx, 12], [cx, 244], [cx - 22, 232], [cx - 42, 108]]);
    ctx.fillStyle = lG; ctx.fill();

    // Right deep refractive sapphire shadow facet
    const rG = ctx.createLinearGradient(cx, 16, cx + 42, 240);
    rG.addColorStop(0, '#c8fbff'); rG.addColorStop(0.45, '#2c9ce0'); rG.addColorStop(1, '#0c4076');
    polyPath(ctx, [[cx, 12], [cx + 42, 108], [cx + 22, 232], [cx, 244]]);
    ctx.fillStyle = rG; ctx.fill();

    // Secondary jagged frost crystal spurs near hilt
    for (const side of [-1, 1]) {
      const spur = [[cx + side * 26, 146], [cx + side * 56, 194], [cx + side * 32, 208], [cx + side * 20, 182]];
      polyPath(ctx, spur);
      ctx.fillStyle = side < 0 ? '#8ef4ff' : '#2488cc'; ctx.fill();
      ctx.strokeStyle = '#0c3e68'; ctx.lineWidth = 1.8; ctx.stroke();
      polyPath(hCtx, spur); hCtx.fillStyle = '#cccccc'; hCtx.fill();
    }

    polyPath(ctx, outer);
    ctx.strokeStyle = '#0a3860'; ctx.lineWidth = 2.4; ctx.stroke();

    // Razor-white specular crystal spine & internal cryo glow veins
    polyPath(ctx, [[cx, 20], [cx + 12, 108], [cx, 214], [cx - 12, 108]]);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)'; ctx.fill();
    polyPath(hCtx, outer); hCtx.fillStyle = '#c0c0c0'; hCtx.fill();
    polyPath(hCtx, [[cx, 20], [cx + 14, 108], [cx, 224], [cx - 14, 108]]); hCtx.fillStyle = '#ffffff'; hCtx.fill();

    polyPath(emCtx, [[cx, 22], [cx + 11, 108], [cx, 220], [cx - 11, 108]]);
    emCtx.fillStyle = '#7ef6ff'; emCtx.fill();
  } else if (kind === 'air_blade') {
    // Razor Supersonic Plasma Wind Crescent pointing UP (-Y)
    const wakeG = ctx.createLinearGradient(cx, 198, cx, 42);
    wakeG.addColorStop(0, 'rgba(64, 244, 192, 0.0)');
    wakeG.addColorStop(0.45, 'rgba(72, 255, 204, 0.72)');
    wakeG.addColorStop(0.84, '#b8ffec');
    wakeG.addColorStop(1, '#ffffff');
    ctx.fillStyle = wakeG;
    ctx.beginPath();
    ctx.moveTo(cx, 44);
    ctx.quadraticCurveTo(cx + 88, 66, cx + 116, 178);
    ctx.quadraticCurveTo(cx + 52, 114, cx, 126);
    ctx.quadraticCurveTo(cx - 52, 114, cx - 116, 178);
    ctx.quadraticCurveTo(cx - 88, 66, cx, 44);
    ctx.closePath();
    ctx.fill();

    // Crisp leading supersonic shockwave ridge
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(cx - 108, 166);
    ctx.quadraticCurveTo(cx - 64, 70, cx, 48);
    ctx.quadraticCurveTo(cx + 64, 70, cx + 108, 166);
    ctx.stroke();

    // Layered aerodynamic slipstream ribs
    ctx.strokeStyle = 'rgba(130, 255, 224, 0.65)'; ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx - 88, 152);
    ctx.quadraticCurveTo(cx - 44, 92, cx, 78);
    ctx.quadraticCurveTo(cx + 44, 92, cx + 88, 152);
    ctx.stroke();

    // Heightfield razor ridge
    hCtx.strokeStyle = '#ffffff'; hCtx.lineWidth = 10;
    hCtx.beginPath();
    hCtx.moveTo(cx - 108, 166);
    hCtx.quadraticCurveTo(cx - 64, 70, cx, 48);
    hCtx.quadraticCurveTo(cx + 64, 70, cx + 108, 166);
    hCtx.stroke();

    // Focused leading plasma edge in emissiveTex
    emCtx.strokeStyle = '#58ffc4'; emCtx.lineWidth = 11;
    emCtx.beginPath();
    emCtx.moveTo(cx - 108, 166);
    emCtx.quadraticCurveTo(cx - 64, 70, cx, 48);
    emCtx.quadraticCurveTo(cx + 64, 70, cx + 108, 166);
    emCtx.stroke();
    emCtx.strokeStyle = '#ffffff'; emCtx.lineWidth = 4;
    emCtx.stroke();
  } else {
    // 'fuel_canister' — Pressurized Ribbed Industrial Incendiary Canister
    // Twin welded top carry handles + brass pressure valve
    ctx.strokeStyle = '#384652'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 38, 64); ctx.lineTo(cx - 38, 42); ctx.lineTo(cx - 14, 42);
    ctx.moveTo(cx + 38, 64); ctx.lineTo(cx + 38, 42); ctx.lineTo(cx + 14, 42);
    ctx.stroke();
    rRectPath(ctx, cx - 14, 34, 28, 30, 4);
    ctx.fillStyle = '#c89e3c'; ctx.fill(); ctx.strokeStyle = '#18140c'; ctx.lineWidth = 2.0; ctx.stroke();
    // Red valve wheel
    rRectPath(ctx, cx - 22, 26, 44, 10, 4);
    ctx.fillStyle = '#d42c24'; ctx.fill(); ctx.stroke();

    // Pressurized crimson-steel ribbed drum body
    const drumG = ctx.createLinearGradient(cx - 56, 0, cx + 56, 0);
    drumG.addColorStop(0, '#3a0c0e'); drumG.addColorStop(0.28, '#e63c2c');
    drumG.addColorStop(0.54, '#a61c18'); drumG.addColorStop(1, '#26080a');
    rRectPath(ctx, cx - 54, 62, 108, 162, 18);
    ctx.fillStyle = drumG; ctx.fill();
    ctx.strokeStyle = '#0c080a'; ctx.lineWidth = 2.8; ctx.stroke();
    rRectPath(hCtx, cx - 54, 62, 108, 162, 18); hCtx.fillStyle = '#e0e0e0'; hCtx.fill();

    // Heavy matte-black reinforced rubber bumper rings
    for (const ry of [92, 178]) {
      rRectPath(ctx, cx - 58, ry, 116, 16, 4);
      ctx.fillStyle = '#181e24'; ctx.fill(); ctx.strokeStyle = '#080a0e'; ctx.lineWidth = 2.0; ctx.stroke();
      ctx.fillStyle = 'rgba(200, 218, 232, 0.25)'; ctx.fillRect(cx - 54, ry + 2, 108, 3);
      rRectPath(hCtx, cx - 58, ry, 116, 16, 4); hCtx.fillStyle = '#ffffff'; hCtx.fill();
    }

    // Diagonal yellow-black hazard warning band across center
    ctx.save();
    ctx.beginPath(); ctx.rect(cx - 52, 114, 104, 24); ctx.clip();
    ctx.fillStyle = '#f0ba24'; ctx.fillRect(cx - 52, 114, 104, 24);
    ctx.fillStyle = '#14181e';
    for (let sx = cx - 72; sx < cx + 72; sx += 22) {
      polyPath(ctx, [[sx, 114], [sx + 10, 114], [sx - 6, 138], [sx - 16, 138]]);
      ctx.fill();
    }
    ctx.restore();

    // Recessed armored glass volatile fuel sight-gauge strip (glowing amber-orange in emissiveTex!)
    rRectPath(ctx, cx - 10, 142, 20, 32, 4);
    ctx.fillStyle = '#12161c'; ctx.fill(); ctx.strokeStyle = '#708496'; ctx.lineWidth = 1.6; ctx.stroke();
    const fuelG = ctx.createLinearGradient(0, 145, 0, 171);
    fuelG.addColorStop(0, '#fff296'); fuelG.addColorStop(0.45, '#ff8820'); fuelG.addColorStop(1, '#d8300e');
    rRectPath(ctx, cx - 6, 145, 12, 26, 2);
    ctx.fillStyle = fuelG; ctx.fill();
    rRectPath(emCtx, cx - 6, 145, 12, 26, 2);
    emCtx.fillStyle = fuelG; emCtx.fill();
  }

  ctx.restore(); emCtx.restore(); hCtx.restore();
}

function quantizeAimAngle(angle, buckets = 15) {
  const a = Number.isFinite(angle) ? angle : -Math.PI / 2;
  const minA = -Math.PI + 0.14;
  const maxA = -0.14;
  const clamped = clamp(a, minA, maxA);
  const t = (clamped - minA) / (maxA - minA);
  const idx = Math.round(t * (buckets - 1));
  const snapped = minA + (idx / Math.max(1, buckets - 1)) * (maxA - minA);
  return { idx, snapped };
}

function normalizeHazardPropKind(rawKind) {
  const k = String(rawKind || 'cryo_pylon').toLowerCase();
  if (k === 'cryo_pylon' || k === 'ice_storm' || k === 'cryo') return 'cryo_pylon';
  if (k === 'thermobaric_missile' || k === 'thermobaric') return 'thermobaric_missile';
  if (k === 'interceptor_missile' || k === 'interceptor') return 'interceptor_missile';
  if (k === 'dry_ice_spear' || k === 'dry_ice' || k === 'dry_ice_shard' || k === 'glacier') return 'dry_ice_spear';
  if (k === 'air_blade' || k === 'cyclone_blade') return 'air_blade';
  if (k === 'fuel_canister' || k === 'fuel_bomb' || k === 'fuel_fire' || k === 'thermo_fire') return 'fuel_canister';
  return 'cryo_pylon';
}

function normalizeVehicleKind(rawKind) {
  const k = String(rawKind || 'armored_car').toLowerCase();
  if (k === 'heavy_tank' || k === 'tank') return 'heavy_tank';
  if (k === 'scorched_train' || k === 'train') return 'scorched_train';
  return 'armored_car';
}

// =========================================================================
// 6. HD-2.5D 3-CHANNEL PBR ACTOR & TACTICAL HARDWARE ATLAS CACHE
// =========================================================================

// Keep the original UVs, joint and optical centre, but skip fragments
// across large transparent borders when drawing rotating hardware. Use
// the existing albedo readback with padding for mip and bilinear support.
export function actorInkBounds(rgba,width,height) {
  let loX=width,loY=height,hiX=-1,hiY=-1;
  for(let y=0;y<height;y++) {
    for(let x=0,i=y*width*4+3;x<width;x++,i+=4) {
      if (rgba[i]<8) continue;
      if (loX>x) loX=x;
      if (hiX<x) hiX=x;
      if (loY>y) loY=y;
      hiY=y;
    }
  }
  if (hiX<0) return new Float32Array([0,0,1,1]);
  const margin=Math.max(5,Math.ceil(Math.max(width,height)*.04));
  return new Float32Array([
    Math.max(0,loX-margin)/width,Math.max(0,loY-margin)/height,
    Math.min(width,hiX+margin+1)/width,Math.min(height,hiY+margin+1)/height,
  ]);
}

// Actual RGBA8 texels, including the non-power-of-two tails of the mip
// chain. Driver allocation padding and offscreen canvases are separate.
export function rgbaMipBytes(width, height, maps = 1) {
  if (![width, height, maps].every(n => Number.isSafeInteger(n) && n > 0)) return 0;
  let w = width, h = height, area = 0;
  for (;;) {
    area += w * h;
    if (w === 1 && h === 1) return area * 4 * maps;
    w = Math.max(1, Math.floor(w / 2));
    h = Math.max(1, Math.floor(h / 2));
  }
}

/**
 * Bounded LRU GPU Texture Cache that bakes:
 * - Any Fencefall Enemy (all 30+ types), Bosses (256x256 supersampled), Hero (256x256), Turrets
 * - NEW 256x256 Photorealistic Tactical Hardware PBR Atlases:
 *     `getDroneSprite({ isRepair, rotorPhase })`
 *     `getMineSprite({ armedPhase })`
 *     `getVehicleSprite('armored_car' | 'heavy_tank' | 'scorched_train')`
 *     `getHazardPropSprite(kind, phase)`
 *
 * Every getter returns `{ key, albedoTex, normalTex, emissiveTex, width, height, logicalW, logicalH, footU, footV, ... }`.
 */
export class ActorAtlasCache {
  constructor(gl, opts = {}) {
    this.gl = gl || null;
    this.maxEntries = Math.max(32, Math.floor(opts.maxEntries || 512));
    const glCaps = this.gl ? getGLCaps(this.gl) : null;
    const budget = (glCaps?.isSoftwareRenderer ? 32 : 48) * 1024 * 1024;
    this.maxBytes = Number.isSafeInteger(opts.maxBytes) && opts.maxBytes > 0 ? opts.maxBytes : budget;
    this._bytes = this._peakBytes = this._scratchBytes = 0;
    this._frameActive = false;
    this.enemySizePx = opts.enemySizePx || 128;
    this.bossSizePx = opts.bossSizePx || 256;
    // At a 324-pixel scene width, mines occupy about 26 pixels, drones
    // and warheads 32–54. Keep supersampling above two texels per
    // displayed pixel without baking ten 256² atlases on the first wave.
    const compact = Boolean(glCaps?.isSoftwareRenderer);
    this.heroSizePx = opts.heroSizePx || (compact ? 256 : 384);
    this.turretSizePx = opts.turretSizePx || 160;
    this.assetSizePx = opts.assetSizePx || 256;
    this.droneSizePx = opts.assetSizePx || (compact ? 128 : 256);
    this.mineSizePx = opts.assetSizePx || (compact ? 96 : 256);
    this.propSizePx = opts.assetSizePx || (compact ? 128 : 256);

    this._cache = new Map();
    this._surfaces = new Map(); // Reusable offscreen 2D canvases keyed by `${slot}_${pxSize}`
    this._hits = 0;
    this._misses = 0;
    this._evictions = 0;
    this._disposed = false;
  }

  get size() {
    return this._cache.size;
  }

  stats() {
    return {
      count: this._cache.size,
      maxEntries: this.maxEntries,
      bytes: this._bytes,
      peakBytes: this._peakBytes,
      maxBytes: this.maxBytes,
      scratchBytes: this._scratchBytes,
      hits: this._hits,
      misses: this._misses,
      evictions: this._evictions,
    };
  }

  _getSurface(pxSize, slot = 'albedo') {
    const k = `${slot}_${pxSize}`;
    let surf = this._surfaces.get(k);
    if (surf) return surf;
    surf = createOffscreenCanvas2D(pxSize, pxSize);
    if (surf) {
      this._surfaces.set(k, surf);
      this._scratchBytes += 4 * surf.width * surf.height;
    }
    return surf;
  }

  _deleteEntry(entry) {
    if (!entry || !this.gl) return;
    if (entry.albedoTex) this.gl.deleteTexture(entry.albedoTex);
    if (entry.normalTex) this.gl.deleteTexture(entry.normalTex);
    if (entry.emissiveTex) this.gl.deleteTexture(entry.emissiveTex);
  }

  // A later sprite miss must never invalidate a previously collected batch.
  // Defer eviction until the current frame's draw calls have been submitted.
  beginFrame() {
    this._frameActive = true;
  }

  endFrame() {
    this._frameActive = false;
    this._trim();
  }

  _trim() {
    while (this._cache.size > 1 && (this._cache.size > this.maxEntries || this._bytes > this.maxBytes)) {
      const oldestKey = this._cache.keys().next().value;
      const oldest = this._cache.get(oldestKey);
      this._cache.delete(oldestKey);
      this._bytes -= oldest.bytes;
      this._deleteEntry(oldest);
      this._evictions += 1;
    }
  }

  _store(key, entry) {
    entry.bytes = rgbaMipBytes(entry.width, entry.height, 3);
    this._bytes += entry.bytes;
    this._peakBytes = Math.max(this._peakBytes, this._bytes);
    this._cache.set(key, entry);
    if (!this._frameActive) this._trim();
    return entry;
  }

  _touch(key) {
    const hit = this._cache.get(key);
    if (!hit) return null;
    this._cache.delete(key);
    this._cache.set(key, hit);
    this._hits += 1;
    return hit;
  }

  _bakeSurfaceToPBR(surf, key, meta) {
    const gl = this.gl;
    if (!gl || !surf) return null;
    const { ctx, width, height } = surf;
    const imgData = ctx.getImageData(0, 0, width, height);
    const { normalBuf, emissiveBuf } = deriveActorPBRBuffers(imgData.data, width, height);

    const spriteTexOpts = {
      width,
      height,
      wrap: gl.CLAMP_TO_EDGE,
      mipmap: true,
      minFilter: gl.LINEAR_MIPMAP_LINEAR,
      magFilter: gl.LINEAR,
      anisotropy: 2,
    };

    // Reuse the pixels already read for the normal map. Uploading the canvas
    // again can synchronously wait for pending GPU draws on some drivers.
    const albedoTex = uploadTexture2D(gl, new Uint8Array(imgData.data.buffer), spriteTexOpts);
    const normalTex = uploadTexture2D(gl, normalBuf, spriteTexOpts);
    const emissiveTex = uploadTexture2D(gl, emissiveBuf, spriteTexOpts);

    if (!albedoTex || !normalTex || !emissiveTex) {
      if (albedoTex) gl.deleteTexture(albedoTex);
      if (normalTex) gl.deleteTexture(normalTex);
      if (emissiveTex) gl.deleteTexture(emissiveTex);
      return null;
    }

    const entry = {
      key,
      albedoTex,
      normalTex,
      emissiveTex,
      width,
      height,
      bounds:actorInkBounds(imgData.data,width,height),
      ...meta,
    };
    return this._store(key, entry);
  }

  _bakeHardwareSurfacesToPBR(albedoSurf, emissiveSurf, heightSurf, key, meta, normalOpts = {}) {
    const gl = this.gl;
    if (!gl || !albedoSurf || !emissiveSurf || !heightSurf) return null;
    const { width, height } = albedoSurf;
    const albedoImg = albedoSurf.ctx.getImageData(0, 0, width, height);
    const heightImg = heightSurf.ctx.getImageData(0, 0, width, height);
    const normalBuf = deriveHardwareNormalBuffer(albedoImg.data, heightImg.data, width, height, normalOpts);

    const spriteTexOpts = {
      width,
      height,
      wrap: gl.CLAMP_TO_EDGE,
      mipmap: true,
      minFilter: gl.LINEAR_MIPMAP_LINEAR,
      magFilter: gl.LINEAR,
      anisotropy: 4,
    };

    const albedoTex = uploadTexture2D(gl, new Uint8Array(albedoImg.data.buffer), spriteTexOpts);
    const normalTex = uploadTexture2D(gl, normalBuf, spriteTexOpts);
    const emissiveTex = uploadTexture2D(gl, emissiveSurf.canvas, spriteTexOpts);

    if (!albedoTex || !normalTex || !emissiveTex) {
      if (albedoTex) gl.deleteTexture(albedoTex);
      if (normalTex) gl.deleteTexture(normalTex);
      if (emissiveTex) gl.deleteTexture(emissiveTex);
      return null;
    }

    const entry = {
      key,
      albedoTex,
      normalTex,
      emissiveTex,
      width,
      height,
      bounds:actorInkBounds(albedoImg.data,width,height),
      ...meta,
    };
    return this._store(key, entry);
  }

  /**
   * Returns (or bakes & caches) the 3-channel PBR sprite trio for any Enemy kind/pose.
   * Bosses default to 256x256 supersampled detail.
   */
  getEnemySprite(enemyOrKind, opts = {}) {
    if (this._disposed || !this.gl) return null;
    const isObj = enemyOrKind && typeof enemyOrKind === 'object';
    const kind = isObj ? (enemyOrKind.kind || 'walker') : String(enemyOrKind || 'walker');
    const sz = enemySize({ kind });
    const isBoss = Boolean(opts.isBoss ?? (isObj ? enemyOrKind.isBoss : false) ?? (sz.width >= 48 || kind.startsWith('boss')));
    const isElite = Boolean(!isBoss && (opts.isElite ?? (isObj ? enemyOrKind.isElite : false)));
    const attacking = Boolean(opts.attacking ?? (isObj ? enemyOrKind.attacking : false));

    let variant = opts.variant;
    if (!variant) {
      if (kind === 'burrower') {
        variant = (isObj && enemyOrKind.burrowed) ? 'burrow' : 'surf';
      } else if (isObj && (enemyOrKind.enraged || (kind === 'berserker' && enemyOrKind.invulnTimer > 0))) {
        variant = 'rage';
      } else {
        variant = 'norm';
      }
    }

    let phase;
    if (Number.isFinite(opts.phase)) {
      phase = ((Math.floor(opts.phase) % 4) + 4) & 3;
    } else {
      const t = Number.isFinite(opts.time) ? opts.time : 0;
      const drift = isObj && Number.isFinite(enemyOrKind.driftPhase) ? enemyOrKind.driftPhase * 0.7 : 0;
      const speedMul = attacking ? 1.8 : 1.15;
      phase = Math.floor((((t * speedMul + drift) % 1) + 1) % 1 * 4) & 3;
    }

    const pxSize = opts.size || (isBoss ? this.bossSizePx : this.enemySizePx);
    const key = `e|${kind}|p${phase}|a${attacking ? 1 : 0}|v${variant}|el${isElite ? 1 : 0}|s${pxSize}`;
    const cached = this._touch(key);
    if (cached) return cached;

    const surf = this._getSurface(pxSize, 'albedo');
    if (!surf) return null;

    this._misses += 1;
    const { ctx } = surf;
    ctx.clearRect(0, 0, pxSize, pxSize);

    const padW = Math.max(sz.width * 2.05, sz.width + 26);
    const padH = Math.max(sz.height * 1.56, sz.height + 24);
    const bakeScale = Math.min((pxSize * 0.86) / padW, (pxSize * 0.84) / padH);

    const footU = 0.5;
    const footV = 0.87;
    const cx = pxSize * footU;
    const footY = pxSize * footV;

    const phaseTime = (phase / 4) * (Math.PI * 2 / 6.2);
    const synthEnemy = {
      id: `glbake_${kind}`,
      kind,
      driftPhase: 0,
      attacking,
      enraged: variant === 'rage',
      burrowed: variant === 'burrow',
      invulnTimer: (kind === 'berserker' && variant === 'rage') ? 1 : 0,
      isBoss,
      isElite,
      hp: 100,
      maxHp: 100,
    };

    ctx.save();
    try {
      drawEnemy(ctx, synthEnemy, cx, footY, {
        scale: bakeScale,
        time: phaseTime,
        fog: 0,
        depth: 1,
        skipShadow: true,
        skipGroundBase: true,
        skipAltitude: true,
        wetDetail: 0,
        keyLight: NEUTRAL_ENEMY_LIGHT.keyLight,
        rimColor: NEUTRAL_ENEMY_LIGHT.rimColor,
        fogColor: NEUTRAL_ENEMY_LIGHT.fogColor,
        reducedMotion: false,
      });
    } finally {
      ctx.restore();
    }

    return this._bakeSurfaceToPBR(surf, key, {
      logicalW: pxSize / bakeScale,
      logicalH: pxSize / bakeScale,
      bakeScale,
      footU,
      footV,
      entityW: sz.width,
      entityH: sz.height,
      isBoss,
      isElite,
      kind,
      phase,
    });
  }

  /**
   * Bake a fixed plinth and a barrel assembly facing straight up. Keeping
   * azimuth, recoil and reload dip in the vertex transform avoids generating
   * new mip chains on every touch drag. The legacy composite remains available
   * to standalone callers. Spin wraps at one barrel pitch (6–16 barrels).
   */
  getHeroSprite(opts = {}) {
    if (this._disposed || !this.gl) return null;
    const base = opts.heroLayer === 'base';
    const assembly = opts.heroLayer === 'assembly';
    const layer = base ? 'base' : assembly ? 'assembly' : 'composite';
    const element = String(opts.element || 'physical').toLowerCase();
    const overdrive = Boolean(opts.overdrive || opts.overdriveActive);
    const reloading = !base && Boolean(opts.reloading);
    const totalLevels = opts.totalLevels >= 6 ? 6 : !assembly && opts.totalLevels >= 4 ? 4 : 0;
    const volleyTier = base ? 1 : clamp(Math.floor(Number(opts.volleyCount) || 1), 1, 6);
    const pitchStep = (Math.PI * 2) / (6 + (volleyTier - 1) * 2);
    const rawAngle = !base && Number.isFinite(opts.barrelAngle) ? opts.barrelAngle : 0;
    const normPhase = (((rawAngle % pitchStep) + pitchStep) % pitchStep) / pitchStep;
    const spinFrame = Math.floor(normPhase * 6) % 6;
    const bakedBarrelAngle = (spinFrame / 6) * pitchStep;
    const spinSpeedVal = !base && Number.isFinite(opts.spinSpeed) ? opts.spinSpeed : 0;
    const spinBlur = spinSpeedVal > 24 ? 2 : (spinSpeedVal > 14 ? 1 : 0);
    const { idx: aimBucket, snapped: snappedAimAngle } = base || assembly
      ? { idx: 0, snapped: -Math.PI / 2 }
      : quantizeAimAngle(opts.aimAngle, 36);
    const pxSize = opts.size || (assembly ? Math.round(this.heroSizePx * .75) : this.heroSizePx);
    const assetRev = getGatlingAssetRev();

    const key = `hero|${layer}|r${assetRev}|${element}|a${aimBucket}|v${volleyTier}|sp${spinFrame}|sb${spinBlur}|od${overdrive ? 1 : 0}|rl${reloading ? 1 : 0}|lv${totalLevels}|s${pxSize}`;
    const cached = this._touch(key);
    if (cached) return cached;

    const surf = this._getSurface(pxSize, 'albedo');
    if (!surf) return null;

    this._misses += 1;
    const { ctx } = surf;
    ctx.clearRect(0, 0, pxSize, pxSize);

    const sz = defenderSize({ kind: 'hero', type: 'hero' });
    const logicalSpan = assembly ? 104 : 140;
    const bakeScale = pxSize * .94 / logicalSpan;
    const footU = .5;
    const footV = assembly ? .5 : .79;
    const cx = pxSize * footU;
    const pivotY = assembly ? heroMuzzleOffset(snappedAimAngle).pivotY : 0;
    const footY = pxSize * footV - pivotY * bakeScale;

    const heroUnit = {
      id: 'glbake_hero',
      kind: 'hero',
      type: 'hero',
      rank: 1,
    };

    ctx.save();
    try {
      drawDefender(ctx, heroUnit, cx, footY, {
        aimAngle: snappedAimAngle,
        element,
        recoil: 0,
        flash: 0,
        scale: bakeScale,
        time: 0,
        heroLayer: layer,
        gun: reloading ? { element, mag: 0, maxMag: 30, reloadTimer: .75, reloadTime: 1.5 } : null,
        volleyCount: volleyTier,
        barrelAngle: bakedBarrelAngle,
        spinSpeed: spinBlur === 2 ? 32 : (spinBlur === 1 ? 18 : 6),
        overdriveActive: overdrive,
        totalLevels,
        reducedMotion: spinBlur === 0,
        lighting: NEUTRAL_HERO_LIGHTING,
      });
    } finally {
      ctx.restore();
    }

    return this._bakeSurfaceToPBR(surf, key, {
      logicalW: pxSize / bakeScale,
      logicalH: pxSize / bakeScale,
      bakeScale,
      footU,
      footV,
      entityW: sz.width,
      entityH: sz.height,
      element,
      snappedAimAngle,
      overdrive,
      volleyTier,
      spinFrame,
    });
  }

  /**
   * Returns (or bakes & caches) the 3-channel PBR sprite trio for any Rampart Turret.
   */
  getTurretSprite(unitOrType, opts = {}) {
    if (this._disposed || !this.gl) return null;
    const isObj = unitOrType && typeof unitOrType === 'object';
    const type = String((isObj ? unitOrType.type : unitOrType) || 'bolt').toLowerCase();
    const rank = clamp(Math.floor(opts.rank ?? (isObj ? unitOrType.rank : 1) ?? 1), 1, 5);
    const { idx: aimBucket, snapped: snappedAimAngle } = quantizeAimAngle(opts.aimAngle, 12);
    const pxSize = opts.size || this.turretSizePx;

    const key = `t|${type}|r${rank}|a${aimBucket}|s${pxSize}`;
    const cached = this._touch(key);
    if (cached) return cached;

    const surf = this._getSurface(pxSize, 'albedo');
    if (!surf) return null;

    this._misses += 1;
    const { ctx } = surf;
    ctx.clearRect(0, 0, pxSize, pxSize);

    const sz = defenderSize({ kind: 'tower', type });
    const logicalSpan = 64;
    const bakeScale = (pxSize * 0.90) / logicalSpan;

    const footU = 0.5;
    const footV = 0.76;
    const cx = pxSize * footU;
    const footY = pxSize * footV;

    ctx.save();
    try {
      drawDefender(ctx, { id: `glbake_t_${type}`, kind: 'tower', type, rank }, cx, footY, {
        aimAngle: snappedAimAngle,
        recoil: 0,
        flash: 0,
        scale: bakeScale,
        time: 0,
        reducedMotion: true,
        lighting: NEUTRAL_HERO_LIGHTING,
      });
    } finally {
      ctx.restore();
    }

    return this._bakeSurfaceToPBR(surf, key, {
      logicalW: pxSize / bakeScale,
      logicalH: pxSize / bakeScale,
      bakeScale,
      footU,
      footV,
      entityW: sz.width,
      entityH: sz.height,
      type,
      rank,
      snappedAimAngle,
    });
  }

  /**
   * NEW: Returns (or bakes & caches) the photorealistic 256x256 3-Channel PBR Quad-Rotor
   * Military Drone sprite trio (`{ key, albedoTex, normalTex, emissiveTex, width, height, logicalW, logicalH, footU, footV }`).
   * Caches 4 crisp spinning rotor animation phases (`0..3`) once!
   */
  getDroneSprite(opts = {}) {
    if (this._disposed || !this.gl) return null;
    const cfg = (opts && typeof opts === 'object') ? opts : { isRepair: Boolean(opts) };
    const isRepair = Boolean(cfg.isRepair || cfg.kind === 'repair_drone');
    const isFlame = Boolean(!isRepair && (cfg.isFlame || cfg.flameDrone || cfg.evolved));
    const isBlade = Boolean(!isRepair && (cfg.isBlade || cfg.bladeDrone));
    const rotorPhase = ((Math.floor(cfg.rotorPhase ?? cfg.phase ?? 0) % 4) + 4) & 3;
    const pxSize = cfg.size || this.droneSizePx;

    const variant = isRepair ? 'rep' : isFlame ? 'flm' : isBlade ? 'bld' : 'cbt';
    const key = `drn|${variant}|p${rotorPhase}|s${pxSize}`;
    const cached = this._touch(key);
    if (cached) return cached;

    const albedoSurf = this._getSurface(pxSize, 'albedo');
    const emissiveSurf = this._getSurface(pxSize, 'emissive');
    const heightSurf = this._getSurface(pxSize, 'height');
    if (!albedoSurf || !emissiveSurf || !heightSurf) return null;

    this._misses += 1;
    albedoSurf.ctx.clearRect(0, 0, pxSize, pxSize);
    emissiveSurf.ctx.clearRect(0, 0, pxSize, pxSize);
    heightSurf.ctx.clearRect(0, 0, pxSize, pxSize);

    paintQuadRotorDrone(albedoSurf.ctx, emissiveSurf.ctx, heightSurf.ctx, pxSize, {
      isRepair,
      isFlame,
      isBlade,
      rotorPhase,
    });

    return this._bakeHardwareSurfacesToPBR(
      albedoSurf,
      emissiveSurf,
      heightSurf,
      key,
      {
        logicalW: 54,
        logicalH: 54,
        footU: 0.5,
        footV: 0.52,
        isRepair,
        isFlame,
        isBlade,
        rotorPhase,
      },
      { domeWeight: 0.45, heightWeight: 1.55, lumWeight: 0.62 }
    );
  }

  /**
   * NEW: Returns (or bakes & caches) the hyper-detailed 256x256 3-Channel PBR Armored Landmine
   * (`frag_mine`) sprite trio (`{ key, albedoTex, normalTex, emissiveTex, width, height, logicalW, logicalH, footU, footV }`).
   * Caches 2 armed LED blink phases (`0` = dim ruby, `1` = bright tactical blinking crimson).
   */
  getMineSprite(opts = {}) {
    if (this._disposed || !this.gl) return null;
    const cfg = (opts && typeof opts === 'object') ? opts : { armedPhase: Number(opts) || 0 };
    const armedPhase = ((Math.floor(cfg.armedPhase ?? cfg.phase ?? 0) % 2) + 2) & 1;
    const pxSize = cfg.size || this.mineSizePx;

    const key = `mine|p${armedPhase}|s${pxSize}`;
    const cached = this._touch(key);
    if (cached) return cached;

    const albedoSurf = this._getSurface(pxSize, 'albedo');
    const emissiveSurf = this._getSurface(pxSize, 'emissive');
    const heightSurf = this._getSurface(pxSize, 'height');
    if (!albedoSurf || !emissiveSurf || !heightSurf) return null;

    this._misses += 1;
    albedoSurf.ctx.clearRect(0, 0, pxSize, pxSize);
    emissiveSurf.ctx.clearRect(0, 0, pxSize, pxSize);
    heightSurf.ctx.clearRect(0, 0, pxSize, pxSize);

    paintArmoredMine(albedoSurf.ctx, emissiveSurf.ctx, heightSurf.ctx, pxSize, { armedPhase });

    return this._bakeHardwareSurfacesToPBR(
      albedoSurf,
      emissiveSurf,
      heightSurf,
      key,
      {
        logicalW: 26,
        logicalH: 26,
        footU: 0.5,
        footV: 0.5,
        armedPhase,
      },
      { domeWeight: 0.55, heightWeight: 1.85, lumWeight: 0.72 }
    );
  }

  /**
   * NEW: Returns (or bakes & caches) the 256x256 3-Channel PBR Heavy Armored Vehicle sprite trio
   * for `'armored_car' | 'heavy_tank' | 'scorched_train'`.
   */
  getVehicleSprite(kindOrOpts = 'armored_car', opts = {}) {
    if (this._disposed || !this.gl) return null;
    const isObj = kindOrOpts && typeof kindOrOpts === 'object';
    const kind = normalizeVehicleKind(isObj ? kindOrOpts.kind : kindOrOpts);
    const cfg = isObj ? kindOrOpts : (opts || {});
    const pxSize = cfg.size || this.assetSizePx;

    const key = `veh|${kind}|s${pxSize}`;
    const cached = this._touch(key);
    if (cached) return cached;

    const albedoSurf = this._getSurface(pxSize, 'albedo');
    const emissiveSurf = this._getSurface(pxSize, 'emissive');
    const heightSurf = this._getSurface(pxSize, 'height');
    if (!albedoSurf || !emissiveSurf || !heightSurf) return null;

    this._misses += 1;
    albedoSurf.ctx.clearRect(0, 0, pxSize, pxSize);
    emissiveSurf.ctx.clearRect(0, 0, pxSize, pxSize);
    heightSurf.ctx.clearRect(0, 0, pxSize, pxSize);

    paintArmoredVehicle(albedoSurf.ctx, emissiveSurf.ctx, heightSurf.ctx, pxSize, kind);

    const dims = kind === 'scorched_train'
      ? { logicalW: 78, logicalH: 118, footU: 0.5, footV: 0.85 }
      : kind === 'heavy_tank'
        ? { logicalW: 80, logicalH: 98, footU: 0.5, footV: 0.84 }
        : { logicalW: 68, logicalH: 90, footU: 0.5, footV: 0.84 };

    return this._bakeHardwareSurfacesToPBR(
      albedoSurf,
      emissiveSurf,
      heightSurf,
      key,
      {
        ...dims,
        kind,
      },
      { domeWeight: 0.50, heightWeight: 1.65, lumWeight: 0.68 }
    );
  }

  /**
   * NEW: Returns (or bakes & caches) the 256x256 3-Channel PBR Tactical Hazard Prop / Warhead
   * sprite trio for:
   * `'cryo_pylon' | 'thermobaric_missile' | 'interceptor_missile' | 'dry_ice_spear' | 'air_blade' | 'fuel_canister'`.
   */
  getHazardPropSprite(kind, phaseOrOpts = 0, opts = {}) {
    if (this._disposed || !this.gl) return null;
    const normKind = normalizeHazardPropKind(kind);
    const isPhaseObj = phaseOrOpts && typeof phaseOrOpts === 'object';
    const cfg = isPhaseObj ? phaseOrOpts : (opts || {});
    const rawPhase = isPhaseObj ? (phaseOrOpts.phase ?? 0) : phaseOrOpts;
    const phase = normKind === 'cryo_pylon' ? (((Math.floor(rawPhase) % 2) + 2) & 1) : 0;
    const pxSize = cfg.size || this.propSizePx;

    const key = `prop|${normKind}|p${phase}|s${pxSize}`;
    const cached = this._touch(key);
    if (cached) return cached;

    const albedoSurf = this._getSurface(pxSize, 'albedo');
    const emissiveSurf = this._getSurface(pxSize, 'emissive');
    const heightSurf = this._getSurface(pxSize, 'height');
    if (!albedoSurf || !emissiveSurf || !heightSurf) return null;

    this._misses += 1;
    albedoSurf.ctx.clearRect(0, 0, pxSize, pxSize);
    emissiveSurf.ctx.clearRect(0, 0, pxSize, pxSize);
    heightSurf.ctx.clearRect(0, 0, pxSize, pxSize);

    paintHazardProp(albedoSurf.ctx, emissiveSurf.ctx, heightSurf.ctx, pxSize, normKind, phase);

    const dimsByKind = {
      cryo_pylon: { logicalW: 54, logicalH: 64, footU: 0.5, footV: 0.84 },
      thermobaric_missile: { logicalW: 36, logicalH: 52, footU: 0.5, footV: 0.5 },
      interceptor_missile: { logicalW: 30, logicalH: 48, footU: 0.5, footV: 0.5 },
      dry_ice_spear: { logicalW: 30, logicalH: 48, footU: 0.5, footV: 0.5 },
      air_blade: { logicalW: 58, logicalH: 38, footU: 0.5, footV: 0.5 },
      fuel_canister: { logicalW: 36, logicalH: 48, footU: 0.5, footV: 0.82 },
    };

    return this._bakeHardwareSurfacesToPBR(
      albedoSurf,
      emissiveSurf,
      heightSurf,
      key,
      {
        ...(dimsByKind[normKind] || dimsByKind.cryo_pylon),
        kind: normKind,
        phase,
      },
      { domeWeight: 0.52, heightWeight: 1.65, lumWeight: 0.70 }
    );
  }

  /**
   * Clears all cached actor & hardware textures (e.g. before rebuilding on `webglcontextrestored`).
   */
  clear() {
    for (const entry of this._cache.values()) {
      this._deleteEntry(entry);
    }
    this._cache.clear();
    this._frameActive = false;
    this._bytes = 0;
  }

  /**
   * Permanently releases all GPU textures and scratch surfaces.
   */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.clear();
    this._surfaces.clear();
    this._scratchBytes = 0;
    this.gl = null;
  }
}

export function createActorAtlasCache(gl, opts = {}) {
  return new ActorAtlasCache(gl, opts);
}
