/**
 * Fencefall — Procedural 512x512 GPU PBR Surface Generator & HD-2.5D 3-Channel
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
 *     `R` = roughness (`0.05` standing mirror puddles .. `0.82` dry aggregate asphalt)
 *     `G` = puddle mask (`0.0` dry -> `1.0` standing water puddle)
 *     `B` = ambient occlusion (`0.42..1.0`)
 *     `A` = emissive crack mask (`0.0` normal, `>0` volcanic lava / void / bio fissures)
 * - Rampart `roughnessTex` channel packing (RGBA8):
 *     `R` = roughness, `G` = metallic, `B` = ambient occlusion, `A` = LED emissive strip
 * - Facade Atlas (`512x512`) packs 4 vertical architectural styles in U quarters:
 *     `[0.00..0.25]` Corporate glass arcology
 *     `[0.25..0.50]` Brutalist Night City megablock
 *     `[0.50..0.75]` Neon district signage tower
 *     `[0.75..1.00]` High-tech exoskeleton billboard spire
 */

import { clamp } from '../../shared.js';
import { getBiomeLighting } from '../camera3d.js';
import { drawEnemy, enemySize } from '../enemies.js';
import { drawDefender, defenderSize } from '../defenders.js';
import { uploadTexture2D } from './context.js';

const SURFACE_SIZE = 512;
const NOISE_GRID = 128;

const VOLCANIC_BIOMES = new Set(['scorched', 'magma_abyss', 'doomsday']);
const FROZEN_BIOMES = new Set(['tundra', 'frost_citadel', 'polar_zone']);
const BIO_VOID_BIOMES = new Set(['plague_city', 'chaos_front', 'void_rift']);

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

// =========================================================================
// FAST DETERMINISTIC PERIODIC NOISE & COLOR HELPERS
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
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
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

function buildPeriodicFbmGrid(size, basePeriod, octaves, seed) {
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

function sampleGrid512(grid, x, y) {
  const x0 = x >> 2;
  const y0 = y >> 2;
  const x1 = (x0 + 1) & 127;
  const y1 = (y0 + 1) & 127;
  const fx = (x & 3) * 0.25;
  const fy = (y & 3) * 0.25;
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
function heightFieldToNormalMap(heightField, size, strength = 3.2, flatMask = null) {
  const out = new Uint8Array(size * size * 4);
  const mask = size - 1;
  const isPow2 = (size & mask) === 0;

  for (let y = 0; y < size; y += 1) {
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
// 1. WET ASPHALT STREET PBR TRIO (512x512)
// =========================================================================

/**
 * Generates a seamless 512x512 Wet Asphalt Street PBR material trio:
 * `{ albedoTex, normalTex, roughnessTex, size, biome, dispose }`.
 */
export function generateRoadPBR(gl, biomeOrLighting = 'wasteland') {
  if (!gl) return null;
  const rig = resolveLightingRig(biomeOrLighting);
  const biome = rig.biome || 'wasteland';
  const seed = hashString(`road_${biome}`);
  const S = SURFACE_SIZE;

  const isVolcanic = VOLCANIC_BIOMES.has(biome);
  const isFrozen = FROZEN_BIOMES.has(biome);
  const isBioVoid = BIO_VOID_BIOMES.has(biome);

  const roadTint = hexToRgb(rig.roadTint, [20, 25, 38]);
  const neonPrim = hexToRgb(rig.neonPrimary, [54, 244, 255]);
  const neonSec = hexToRgb(rig.neonSecondary, [255, 63, 124]);

  // Low-frequency periodic fields computed at 128x128 (~2.5ms) and bilinearly upsampled
  const puddleGrid = buildPeriodicFbmGrid(NOISE_GRID, 4, 4, seed + 17);
  const macroGrid = buildPeriodicFbmGrid(NOISE_GRID, 4, 4, seed + 131);
  const crackGridA = buildPeriodicFbmGrid(NOISE_GRID, 5, 3, seed + 409);
  const crackGridB = buildPeriodicFbmGrid(NOISE_GRID, 6, 3, seed + 823);
  const oilGrid = buildPeriodicFbmGrid(NOISE_GRID, 4, 3, seed + 1451);

  const albedo = new Uint8Array(S * S * 4);
  const roughData = new Uint8Array(S * S * 4);
  const height = new Float32Array(S * S);
  const puddleArr = new Float32Array(S * S);

  const puddleThresh = isVolcanic ? 0.78 : (isFrozen ? 0.54 : 0.58);
  const invS = 1 / S;

  // Precompute 1D tire-rut & curb-gutter LUT along X (avoids 262k Math.exp calls!)
  const tireRutLut = new Float32Array(S);
  const gutterLut = new Float32Array(S);
  for (let x = 0; x < S; x += 1) {
    const u = x * invS;
    const dl = (u - 0.30) / 0.085;
    const dr = (u - 0.70) / 0.085;
    tireRutLut[x] = clamp(Math.exp(-dl * dl) + Math.exp(-dr * dr), 0, 1);
    gutterLut[x] = (u < 0.11 || u > 0.89) ? 0.065 : 0;
  }

  for (let y = 0; y < S; y += 1) {
    const v = y * invS;
    const row = y * S;
    // Dashed centerline pattern along V (2 dashes per 512px tile)
    const dashPhase = (v * 2.0) % 1.0;
    const inDash = dashPhase > 0.14 && dashPhase < 0.68;

    for (let x = 0; x < S; x += 1) {
      const u = x * invS;
      const idx = row + x;

      const macro = sampleGrid512(macroGrid, x, y);
      const pNoise = sampleGrid512(puddleGrid, x, y);
      const cA = sampleGrid512(crackGridA, x, y);
      const cB = sampleGrid512(crackGridB, x, y);
      const oilN = sampleGrid512(oilGrid, x, y);

      // Multi-scale crisp mineral asphalt aggregate grain at full 512x512 resolution
      const grainFine = hash2i(x, y, seed + 31);
      const grainMed = hash2i(x >> 1, y >> 1, seed + 73);
      const pebble = grainFine * 0.55 + grainMed * 0.45;

      const tireRut = tireRutLut[x];
      const puddleRaw = pNoise + tireRut * 0.06 + gutterLut[x] - 0.025;
      // Wide, organic puddle feathering (0.18 span) prevents cartoon black outline rings!
      const puddle = smoothstep(puddleThresh - 0.04, puddleThresh + 0.14, puddleRaw);
      const dampHalo = smoothstep(puddleThresh - 0.18, puddleThresh + 0.06, puddleRaw);
      puddleArr[idx] = puddle;

      // Organic fissures: bold lava/bio cracks on volcanic/void biomes, subtle hairline stress cracks on wet city asphalt
      const ridgeA = 1.0 - Math.abs(cA * 2.0 - 1.0);
      const ridgeB = 1.0 - Math.abs(cB * 2.0 - 1.0);
      const crackWidth = isVolcanic ? 0.935 : (isBioVoid ? 0.945 : 0.978);
      const crack = Math.max(
        smoothstep(crackWidth, 0.992, ridgeA),
        smoothstep(crackWidth + 0.010, 0.996, ridgeB) * 0.65
      );

      // Sleek Cyberpunk wet midnight slate-obsidian asphalt (cool deep night tone, never sandy-brown!)
      const darkCharR = Math.min(18, roadTint[0] * 0.40 + 4);
      const darkCharG = Math.min(23, roadTint[1] * 0.44 + 6);
      const darkCharB = Math.min(34, roadTint[2] * 0.58 + 10);
      let r = darkCharR + (macro - 0.5) * 4.5 + (pebble - 0.5) * 5.0;
      let g = darkCharG + (macro - 0.5) * 5.0 + (pebble - 0.5) * 5.5;
      let b = darkCharB + (macro - 0.5) * 6.5 + (pebble - 0.5) * 6.5;

      // Subtle cool mineral aggregate micro-glint
      if (grainFine > 0.976 && puddle < 0.35) {
        const sp = (grainFine - 0.976) * 210;
        r += sp * 0.8; g += sp * 0.95; b += sp * 1.15;
      }

      // Tire track rubber darkening & slight sheen smoothing
      const rutDark = 1.0 - tireRut * 0.14;
      r *= rutDark; g *= rutDark; b *= rutDark;

      // Subtle oil sheen near damp road shoulders
      const oilPatch = smoothstep(0.74, 0.88, oilN) * (1 - puddle * 0.5) * dampHalo;
      if (oilPatch > 0.02 && !isVolcanic && !isFrozen) {
        const phase = oilN * 24.0 + u * 8.0;
        r += (Math.sin(phase) * 0.5 + 0.5) * 8 * oilPatch;
        g += (Math.sin(phase + 2.1) * 0.5 + 0.5) * 8 * oilPatch;
        b += (Math.sin(phase + 4.2) * 0.5 + 0.5) * 12 * oilPatch;
      }

      // Crisp weathered cyber-highway lane markings
      const wearMask = smoothstep(0.24, 0.50, macro * 0.65 + grainMed * 0.35);
      let paintMask = 0;
      let paintIsYellow = false;

      // Double dashed cyber-yellow center divider around u = 0.50
      const distCenter = Math.abs(u - 0.5);
      if (inDash && distCenter < 0.014) {
        paintMask = smoothstep(0.014, 0.008, distCenter) * wearMask;
        paintIsYellow = true;
      }
      // Crisp worn white shoulder edge stripes at u ≈ 0.068 and u ≈ 0.932
      const distEdgeL = Math.abs(u - 0.068);
      const distEdgeR = Math.abs(u - 0.932);
      const edgeLine = Math.max(
        smoothstep(0.011, 0.006, distEdgeL),
        smoothstep(0.011, 0.006, distEdgeR)
      ) * (0.45 + 0.55 * wearMask);
      if (edgeLine > paintMask) {
        paintMask = edgeLine;
        paintIsYellow = false;
      }

      if (paintMask > 0.01) {
        const pr = paintIsYellow ? 216 : 182;
        const pg = paintIsYellow ? 172 : 198;
        const pb = paintIsYellow ? 46 : 218;
        const pm = paintMask * 0.78;
        r = r + (pr - r) * pm;
        g = g + (pg - g) * pm;
        b = b + (pb - b) * pm;
      }

      // Frozen biome crystalline frost rime along edges and cracks
      if (isFrozen) {
        const frost = clamp(crack * 0.65 + smoothstep(0.60, 0.86, macro) * 0.22 * (1 - puddle), 0, 1);
        r += (150 - r) * frost * 0.45;
        g += (208 - g) * frost * 0.45;
        b += (242 - b) * frost * 0.52;
      }

      // Smooth wet internal absorption (no abrupt dark ring around puddle border!)
      const wetFactor = clamp(dampHalo * 0.10 + puddle * 0.14, 0, 0.22);
      r *= (1 - wetFactor);
      g *= (1 - wetFactor);
      b *= (1 - wetFactor * 0.92);

      // Cracks & emissive lava/bio/void fissures
      let emissive = 0;
      if (crack > 0.02) {
        if (isVolcanic) {
          const core = smoothstep(0.35, 0.92, crack);
          r = r * (1 - crack * 0.7) + (255 * core + 190 * crack * (1 - core));
          g = g * (1 - crack * 0.7) + (155 * core + 48 * crack * (1 - core));
          b = b * (1 - crack * 0.7) + (34 * core + 10 * crack * (1 - core));
          emissive = clamp(crack * 1.15, 0, 1);
        } else if (isBioVoid) {
          const core = smoothstep(0.40, 0.92, crack);
          r = r * (1 - crack * 0.65) + neonPrim[0] * core * 0.95;
          g = g * (1 - crack * 0.65) + neonPrim[1] * core * 0.95;
          b = b * (1 - crack * 0.65) + neonPrim[2] * core * 0.95;
          emissive = clamp(crack * 0.82, 0, 1);
        } else {
          // Subtle hairline wet stress crack
          const cDark = 1 - crack * 0.18;
          r *= cDark; g *= cDark; b *= cDark;
        }
      }

      // Smooth micro-textured asphalt heightfield (zero mud-crack ridges!)
      const dryWeight = 1.0 - puddle * 0.88;
      const crackDepth = (isVolcanic || isBioVoid) ? 0.22 : 0.05;
      const hVal =
        0.50
        + ((macro - 0.5) * 0.06 + (pebble - 0.5) * 0.08) * dryWeight
        - tireRut * 0.03
        + paintMask * 0.02
        - crack * crackDepth * dryWeight;
      height[idx] = hVal;

      // Roughness: sleek damp night tarmac ~0.52 -> damp halo ~0.24 -> standing mirror puddle ~0.06
      let rough = 0.54 - tireRut * 0.12 - paintMask * 0.08 + (pebble - 0.5) * 0.06;
      rough = rough * (1 - dampHalo * 0.42) + 0.24 * (dampHalo * 0.42);
      rough = rough * (1 - puddle) + 0.06 * puddle;
      if (isFrozen) rough = Math.min(rough, 0.16 + (1 - puddle) * 0.26);
      if (oilPatch > 0.1) rough = Math.min(rough, 0.18);
      rough = clamp(rough, 0.05, 0.90);

      // Smooth Ambient Occlusion (no dark cartoon lines!)
      const ao = clamp(0.95 - crack * ((isVolcanic || isBioVoid) ? 0.30 : 0.08) - (1 - pebble) * 0.06 * dryWeight - tireRut * 0.04, 0.62, 1.0);

      if (oilPatch > 0.35 && !isVolcanic && !isFrozen) {
        r = r * 0.95 + neonSec[0] * 0.05;
        b = b * 0.95 + neonSec[2] * 0.05;
      }

      const o = idx * 4;
      albedo[o] = byteClamp(r);
      albedo[o + 1] = byteClamp(g);
      albedo[o + 2] = byteClamp(b);
      albedo[o + 3] = 255;

      roughData[o] = byteClamp(rough * 255);
      roughData[o + 1] = byteClamp(puddle * 255);
      roughData[o + 2] = byteClamp(ao * 255);
      roughData[o + 3] = byteClamp(emissive * 255);
    }
  }

  const normalData = heightFieldToNormalMap(height, S, 1.35, puddleArr);

  const texOpts = { width: S, height: S, wrap: gl.REPEAT, mipmap: true, anisotropy: 4 };
  const albedoTex = uploadTexture2D(gl, albedo, texOpts);
  const normalTex = uploadTexture2D(gl, normalData, texOpts);
  const roughnessTex = uploadTexture2D(gl, roughData, texOpts);

  let disposed = false;
  return {
    albedoTex,
    normalTex,
    roughnessTex,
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
// 2. FORTRESS CONCRETE / TITANIUM RAMPART PBR TRIO (512x512)
// =========================================================================

/**
 * Generates a seamless 512x512 Armored Fortress Rampart PBR material trio
 * (beveled titanium/concrete armor panels, recessed bolts, hazard chevrons, grime):
 * `{ albedoTex, normalTex, roughnessTex, size, biome, dispose }`.
 */
export function generateRampartPBR(gl, biomeOrLighting = 'wasteland') {
  if (!gl) return null;
  const rig = resolveLightingRig(biomeOrLighting);
  const biome = rig.biome || 'wasteland';
  const seed = hashString(`rampart_${biome}`);
  const S = SURFACE_SIZE;

  const neonPrim = hexToRgb(rig.neonPrimary, [54, 244, 255]);
  const grimeGrid = buildPeriodicFbmGrid(NOISE_GRID, 4, 4, seed + 53);
  const concreteGrid = buildPeriodicFbmGrid(NOISE_GRID, 8, 3, seed + 227);

  const albedo = new Uint8Array(S * S * 4);
  const roughData = new Uint8Array(S * S * 4);
  const height = new Float32Array(S * S);

  const panels = 4; // 4x4 armored panel grid (128x128 per panel)
  const panelSize = S / panels;
  const invS = 1 / S;

  for (let y = 0; y < S; y += 1) {
    const v = y * invS;
    const row = y * S;
    const py = y % panelSize;
    const pyNorm = py / panelSize;
    const edgeY = Math.min(py, panelSize - 1 - py);

    // Top weathered industrial hazard chevron strip (v ∈ [0.02..0.11])
    const inHazardBand = v >= 0.025 && v <= 0.108;
    const inLedStrip = v >= 0.118 && v <= 0.132;

    for (let x = 0; x < S; x += 1) {
      const u = x * invS;
      const idx = row + x;
      const px = x % panelSize;
      const pxNorm = px / panelSize;
      const edgeX = Math.min(px, panelSize - 1 - px);
      const edgeDist = Math.min(edgeX, edgeY);

      const grime = sampleGrid512(grimeGrid, x, y);
      const conc = sampleGrid512(concreteGrid, x, y);
      const grain = hash2i(x, y, seed + 91);
      // Horizontal brushed-titanium micro-striations
      const brush = hash2i(x >> 2, y, seed + 177);

      // Panel seam groove (width ~3px) + chamfered bevel (3..10px)
      const isSeam = edgeDist < 2.5;
      const bevel = smoothstep(2.0, 9.5, edgeDist);
      const isBevelEdge = edgeDist >= 2.5 && edgeDist < 9.5;

      // Alternating armor panel material: titanium trim border + heavy brutalist composite core
      const panelCol = x >> 7;
      const panelRow = y >> 7;
      const isTitaniumPanel = ((panelCol + panelRow) & 1) === 0 || edgeDist < 15;

      // Corner hex bolts (4 bolts per panel at inset 14px)
      const bx = Math.min(Math.abs(px - 14), Math.abs(px - (panelSize - 14)));
      const by = Math.min(Math.abs(py - 14), Math.abs(py - (panelSize - 14)));
      const boltDist = Math.sqrt(bx * bx + by * by);
      const isBoltHead = boltDist < 4.8;
      const isBoltRing = boltDist >= 4.8 && boltDist < 6.4;

      // Subtle rain drip streaks falling down from horizontal panel seams
      const dripNoise = hash2i(x >> 1, panelRow, seed + 307);
      const dripStrength = dripNoise > 0.62 ? Math.exp(-pyNorm * 4.5) * (dripNoise - 0.62) * 1.4 : 0;

      let r, g, b;
      let rough, metallic, ao;
      let hVal = 0.56;
      let emissive = 0;

      if (isTitaniumPanel) {
        const base = 66 + (brush - 0.5) * 16 + (grime - 0.5) * 18;
        r = base * 0.90;
        g = base * 1.00;
        b = base * 1.14;
        rough = 0.30 + (grime - 0.5) * 0.16 + (grain - 0.5) * 0.06;
        metallic = 0.84;
        ao = 0.94;
        hVal = 0.62 + (brush - 0.5) * 0.04;
      } else {
        const base = 56 + (conc - 0.5) * 26 + (grain - 0.5) * 14;
        r = base * 0.96;
        g = base * 0.99;
        b = base * 1.05;
        rough = 0.72 + (conc - 0.5) * 0.18;
        metallic = 0.08;
        ao = 0.90 - (1 - conc) * 0.14;
        hVal = 0.52 + (conc - 0.5) * 0.10 + (grain - 0.5) * 0.05;
      }

      // Chamfered bevel specular highlight & slope
      if (isBevelEdge) {
        const lift = (1 - bevel) * 22;
        r += lift; g += lift * 1.05; b += lift * 1.12;
        rough = Math.min(rough, 0.26);
        metallic = Math.max(metallic, 0.78);
        hVal = 0.22 + bevel * 0.40;
      }

      // Deep armor plate expansion seam
      if (isSeam) {
        r *= 0.24; g *= 0.26; b *= 0.30;
        rough = 0.85;
        metallic = 0.2;
        ao = 0.28;
        hVal = 0.10;
      }

      // Recessed metallic bolt socket + raised hex head
      if (isBoltRing) {
        r *= 0.35; g *= 0.35; b *= 0.38;
        ao = 0.38;
        hVal = 0.26;
      } else if (isBoltHead) {
        const cap = 1.0 - (boltDist / 4.8) * 0.35;
        r = 128 * cap; g = 142 * cap; b = 158 * cap;
        rough = 0.22;
        metallic = 0.92;
        ao = 0.95;
        hVal = 0.82 - (boltDist / 4.8) * 0.16;
      }

      // Weathered diagonal black/amber hazard stripe band along parapet lip
      if (inHazardBand && !isSeam) {
        const stripe = (((u * 12.0 + v * 12.0) % 1.0) + 1.0) % 1.0;
        const isYellow = stripe < 0.52;
        const chip = smoothstep(0.24, 0.42, grime * 0.65 + conc * 0.35);
        const tr = isYellow ? 228 : 18;
        const tg = isYellow ? 168 : 20;
        const tb = isYellow ? 26 : 24;
        const blend = 0.86 * chip;
        r = r + (tr - r) * blend;
        g = g + (tg - g) * blend;
        b = b + (tb - b) * blend;
        rough = rough * (1 - blend) + (isYellow ? 0.44 : 0.64) * blend;
        metallic *= (1 - blend * 0.8);
      }

      // Subtle biomechanical/cyber LED edge strip below hazard band
      if (inLedStrip && !isSeam) {
        const seg = (pxNorm > 0.14 && pxNorm < 0.86) ? 1 : 0;
        if (seg) {
          r = neonPrim[0];
          g = neonPrim[1];
          b = neonPrim[2];
          rough = 0.15;
          metallic = 0.1;
          emissive = 0.92;
          hVal = 0.70;
        }
      }

      // Apply rain-grime drip weathering
      if (dripStrength > 0.02 && emissive === 0) {
        const dark = 1 - clamp(dripStrength, 0, 0.42);
        r *= dark; g *= dark; b *= dark;
        rough = clamp(rough - dripStrength * 0.22, 0.16, 0.95);
        ao *= (1 - dripStrength * 0.25);
      }

      height[idx] = hVal;

      const o = idx * 4;
      albedo[o] = byteClamp(r);
      albedo[o + 1] = byteClamp(g);
      albedo[o + 2] = byteClamp(b);
      albedo[o + 3] = 255;

      roughData[o] = byteClamp(clamp(rough, 0.06, 0.96) * 255);
      roughData[o + 1] = byteClamp(clamp(metallic, 0, 1) * 255);
      roughData[o + 2] = byteClamp(clamp(ao, 0.2, 1) * 255);
      roughData[o + 3] = byteClamp(clamp(emissive, 0, 1) * 255);
    }
  }

  const normalData = heightFieldToNormalMap(height, S, 3.8, null);

  const texOpts = { width: S, height: S, wrap: gl.REPEAT, mipmap: true, anisotropy: 4 };
  const albedoTex = uploadTexture2D(gl, albedo, texOpts);
  const normalTex = uploadTexture2D(gl, normalData, texOpts);
  const roughnessTex = uploadTexture2D(gl, roughData, texOpts);

  let disposed = false;
  return {
    albedoTex,
    normalTex,
    roughnessTex,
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
// 3. CYBERPUNK / GTA 6 BUILDING FACADE ATLAS (512x512, 4 STYLES)
// =========================================================================

/**
 * Generates a 512x512 procedural Cyberpunk 2077 / GTA 6 High-Rise Facade PBR Atlas
 * with 4 distinct architectural vertical strips (`u ∈ [0..0.25..0.5..0.75..1]`), lit/unlit
 * window grids, recessed frames, and holographic neon signage:
 * `{ albedoTex, normalTex, emissiveTex, roughnessTex, size, biome, dispose }`.
 */
export function generateFacadeAtlas(gl, biomeOrLighting = 'wasteland') {
  if (!gl) return null;
  const rig = resolveLightingRig(biomeOrLighting);
  const biome = rig.biome || 'wasteland';
  const seed = hashString(`facade_${biome}`);
  const S = SURFACE_SIZE;

  const neonPrim = hexToRgb(rig.neonPrimary, [54, 244, 255]);
  const neonSec = hexToRgb(rig.neonSecondary, [255, 63, 124]);
  const keyRgb = hexToRgb(rig.keyLight, [255, 190, 98]);

  const grimeGrid = buildPeriodicFbmGrid(NOISE_GRID, 4, 3, seed + 61);

  const albedo = new Uint8Array(S * S * 4);
  const emissive = new Uint8Array(S * S * 4);
  const roughData = new Uint8Array(S * S * 4);
  const height = new Float32Array(S * S);

  const stripW = S / 4; // 128px per architectural style
  const invS = 1 / S;

  for (let y = 0; y < S; y += 1) {
    const v = y * invS;
    const row = y * S;
    for (let x = 0; x < S; x += 1) {
      const u = x * invS;
      const idx = row + x;
      const style = Math.min(3, Math.floor(x / stripW));
      const lx = (x - style * stripW) / stripW; // [0..1) inside this building strip

      const grime = sampleGrid512(grimeGrid, x, y);
      const fine = hash2i(x, y, seed + 13);

      // Default architectural concrete / gunmetal frame
      let ar = 26 + (grime - 0.5) * 14 + (fine - 0.5) * 8;
      let ag = 30 + (grime - 0.5) * 14 + (fine - 0.5) * 8;
      let ab = 40 + (grime - 0.5) * 16 + (fine - 0.5) * 8;
      let er = 0, eg = 0, eb = 0;
      let rough = 0.72;
      let metallic = 0.25;
      let ao = 0.90;
      let glassMask = 0.0;
      let hVal = 0.72;

      if (style === 0) {
        // Style 0: Sleek Glass & Chrome Corporate Arcology
        const cols = 6;
        const rows = 20;
        const cx = Math.floor(lx * cols);
        const cy = Math.floor(v * rows);
        const fx = (lx * cols) - cx;
        const fy = (v * rows) - cy;
        const isWin = fx > 0.14 && fx < 0.86 && fy > 0.20 && fy < 0.84;
        const isFloorSlab = fy <= 0.16 || fy >= 0.88;

        if (isFloorSlab) {
          ar = 36 + grime * 14; ag = 44 + grime * 14; ab = 58 + grime * 16;
          rough = 0.34; metallic = 0.76; hVal = 0.86;
        } else if (isWin) {
          glassMask = 1.0;
          rough = 0.08; metallic = 0.15; hVal = 0.28; ao = 0.78;
          // Recessed dark reflective glass
          ar = 10; ag = 16; ab = 28;
          const floorRoll = hash2i(cy, 11, seed + 501);
          const cellRoll = hash2i(cx, cy, seed + 509);
          const lit = (floorRoll > 0.42 && cellRoll > 0.36) || cellRoll > 0.84;
          if (lit) {
            const tintRoll = hash2i(cx + 7, cy + 3, seed + 521);
            const grad = 0.58 + 0.42 * (1 - fy); // ceiling lights brighter near top of window
            const blind = ((Math.floor(fy * 6) & 1) === 0) ? 1.0 : 0.76;
            const lum = (0.55 + cellRoll * 0.45) * grad * blind;
            if (tintRoll < 0.52) {
              er = keyRgb[0] * lum; eg = keyRgb[1] * lum * 0.92; eb = keyRgb[2] * lum * 0.72;
            } else if (tintRoll < 0.86) {
              er = neonPrim[0] * lum * 0.78; eg = neonPrim[1] * lum * 0.92; eb = neonPrim[2] * lum;
            } else {
              er = 255 * lum * 0.95; eg = 244 * lum * 0.92; eb = 224 * lum * 0.88;
            }
          }
        } else {
          // Chrome vertical mullions
          ar = 46; ag = 54; ab = 68; rough = 0.28; metallic = 0.82; hVal = 0.80;
        }
        // Horizontal cyan penthouse accent line at top of tile
        if (v < 0.022 || (v > 0.485 && v < 0.502)) {
          er = neonPrim[0]; eg = neonPrim[1]; eb = neonPrim[2];
          ar = neonPrim[0] * 0.5; ag = neonPrim[1] * 0.5; ab = neonPrim[2] * 0.5;
          rough = 0.15; hVal = 0.90;
        }
      } else if (style === 1) {
        // Style 1: Brutalist Night City Residential Megablock
        const cols = 4;
        const rows = 16;
        const cx = Math.floor(lx * cols);
        const cy = Math.floor(v * rows);
        const fx = (lx * cols) - cx;
        const fy = (v * rows) - cy;
        const isPilaster = lx < 0.09 || lx > 0.91 || Math.abs(lx - 0.5) < 0.05;
        const isWin = !isPilaster && fx > 0.18 && fx < 0.82 && fy > 0.24 && fy < 0.76;

        if (isPilaster) {
          ar = 38 + grime * 16; ag = 40 + grime * 14; ab = 48 + grime * 14;
          rough = 0.80; metallic = 0.10; hVal = 0.92;
        } else if (isWin) {
          glassMask = 0.9;
          rough = 0.14; metallic = 0.10; hVal = 0.22; ao = 0.68;
          ar = 12; ag = 14; ab = 22;
          const cellRoll = hash2i(cx, cy, seed + 613);
          if (cellRoll > 0.52) {
            const warm = hash2i(cx + 3, cy + 9, seed + 641);
            const lum = 0.48 + (cellRoll - 0.52) * 1.1;
            if (warm < 0.65) {
              er = 255 * lum; eg = 178 * lum; eb = 84 * lum;
            } else if (warm < 0.88) {
              er = neonSec[0] * lum; eg = neonSec[1] * lum; eb = neonSec[2] * lum;
            } else {
              er = neonPrim[0] * lum; eg = neonPrim[1] * lum; eb = neonPrim[2] * lum;
            }
          }
        } else {
          // Ribbed concrete balcony ledge
          const ledge = fy > 0.76 && fy < 0.90;
          ar = ledge ? 22 : 32 + grime * 14;
          ag = ledge ? 24 : 34 + grime * 14;
          ab = ledge ? 32 : 42 + grime * 14;
          ao = ledge ? 0.52 : 0.88;
          hVal = ledge ? 0.85 : 0.66;
        }
      } else if (style === 2) {
        // Style 2: Neon District Commercial Tower with Glowing Vertical Holo-Signage
        const isLeftSign = lx > 0.10 && lx < 0.36 && v > 0.08 && v < 0.88;
        const isRightBanner = lx > 0.64 && lx < 0.92 && v > 0.18 && v < 0.56;
        if (isLeftSign) {
          // Vertical holographic cyber-glyph blade sign
          const sx = (lx - 0.10) / 0.26;
          const sy = (v - 0.08) / 0.80;
          const border = sx < 0.12 || sx > 0.88 || sy < 0.03 || sy > 0.97;
          const glyphRow = Math.floor(sy * 10);
          const gy = (sy * 10) - glyphRow;
          const gx = sx;
          const glyphBit = hash2i(Math.floor(gx * 4), glyphRow * 3 + Math.floor(gy * 3), seed + 733);
          const inGlyph = !border && gx > 0.20 && gx < 0.80 && gy > 0.16 && gy < 0.84 && glyphBit > 0.44;
          const scan = 0.86 + 0.14 * Math.sin(y * 1.4);
          ar = 16; ag = 12; ab = 26;
          rough = 0.12; metallic = 0.2; hVal = 0.94; glassMask = 0.8;
          if (border) {
            er = neonSec[0] * 1.15 * scan; eg = neonSec[1] * 1.15 * scan; eb = neonSec[2] * 1.15 * scan;
          } else if (inGlyph) {
            er = (neonSec[0] * 0.55 + 120) * scan;
            eg = (neonSec[1] * 0.55 + 115) * scan;
            eb = (neonSec[2] * 0.55 + 120) * scan;
          } else {
            er = neonSec[0] * 0.18; eg = neonSec[1] * 0.18; eb = neonSec[2] * 0.18;
          }
        } else if (isRightBanner) {
          const sx = (lx - 0.64) / 0.28;
          const sy = (v - 0.18) / 0.38;
          const border = sx < 0.10 || sx > 0.90 || sy < 0.06 || sy > 0.94;
          const bar = ((Math.floor(sy * 7) & 1) === 0) && sx > 0.18 && sx < 0.82;
          const scan = 0.84 + 0.16 * Math.sin(y * 1.8);
          ar = 10; ag = 18; ab = 26;
          rough = 0.10; metallic = 0.2; hVal = 0.92; glassMask = 0.85;
          if (border || bar) {
            er = neonPrim[0] * 1.1 * scan; eg = neonPrim[1] * 1.1 * scan; eb = neonPrim[2] * 1.1 * scan;
          } else {
            er = neonPrim[0] * 0.20; eg = neonPrim[1] * 0.20; eb = neonPrim[2] * 0.20;
          }
        } else {
          // Industrial corrugated wall + sparse recessed lit slits
          const corr = Math.sin(v * Math.PI * 64) * 0.5 + 0.5;
          ar = 22 + corr * 10 + grime * 10;
          ag = 25 + corr * 10 + grime * 10;
          ab = 34 + corr * 12 + grime * 12;
          rough = 0.58; metallic = 0.55; hVal = 0.58 + corr * 0.14;
          const slitRow = Math.floor(v * 24);
          const sfy = (v * 24) - slitRow;
          if (lx > 0.42 && lx < 0.58 && sfy > 0.32 && sfy < 0.64) {
            const lit = hash2i(slitRow, 5, seed + 773) > 0.48;
            hVal = 0.25; glassMask = 0.8; rough = 0.12;
            if (lit) {
              er = keyRgb[0] * 0.85; eg = keyRgb[1] * 0.78; eb = keyRgb[2] * 0.62;
            }
          }
        }
      } else {
        // Style 3: Tech Exoskeleton Monolith / Animated-Look Billboard Spire
        const diagA = Math.abs(((lx * 2 + v * 6) % 1) - 0.5);
        const diagB = Math.abs((((1 - lx) * 2 + v * 6) % 1) - 0.5);
        const isBrace = diagA < 0.055 || diagB < 0.055 || lx < 0.06 || lx > 0.94;
        const isBigScreen = !isBrace && v > 0.14 && v < 0.44 && lx > 0.10 && lx < 0.90;

        if (isBrace) {
          ar = 42; ag = 50; ab = 64;
          rough = 0.32; metallic = 0.86; hVal = 0.95; ao = 0.95;
        } else if (isBigScreen) {
          const sx = (lx - 0.10) / 0.80;
          const sy = (v - 0.14) / 0.30;
          const scan = 0.82 + 0.18 * Math.sin(y * 2.1);
          const wave = Math.sin(sx * 10.0 + sy * 6.0) * 0.5 + 0.5;
          const t = smoothstep(0.15, 0.85, sy * 0.7 + wave * 0.3);
          er = (neonPrim[0] * (1 - t) + neonSec[0] * t) * scan * 1.05;
          eg = (neonPrim[1] * (1 - t) + neonSec[1] * t) * scan * 1.05;
          eb = (neonPrim[2] * (1 - t) + neonSec[2] * t) * scan * 1.05;
          ar = 12; ag = 16; ab = 24;
          rough = 0.08; metallic = 0.1; glassMask = 1.0; hVal = 0.40;
        } else {
          // Server rack light strips behind dark smoked glass
          const rows = 32;
          const cy = Math.floor(v * rows);
          const fy = (v * rows) - cy;
          const cols = 8;
          const cx = Math.floor(lx * cols);
          const fx = (lx * cols) - cx;
          ar = 12; ag = 15; ab = 24;
          rough = 0.16; metallic = 0.35; glassMask = 0.75; hVal = 0.32;
          if (fy > 0.30 && fy < 0.62 && fx > 0.18 && fx < 0.82) {
            const rBit = hash2i(cx, cy, seed + 881);
            if (rBit > 0.62) {
              const hot = rBit > 0.90;
              const col = hot ? neonSec : neonPrim;
              const lum = hot ? 1.1 : 0.72;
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

  const normalData = heightFieldToNormalMap(height, S, 3.6, null);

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

/**
 * Bounded LRU cache of per-biome GPU PBR surface sets (`{ road, rampart, facade, lighting, biome }`).
 * Automatically evicts and disposes GPU textures when exceeding `maxBiomes`.
 */
export function createBiomePBRCache(gl, maxBiomes = 4) {
  const cap = Math.max(1, Math.floor(maxBiomes || 4));
  const map = new Map();
  let disposed = false;

  function evictIfNeeded() {
    while (map.size > cap) {
      const oldestKey = map.keys().next().value;
      const entry = map.get(oldestKey);
      map.delete(oldestKey);
      if (entry) {
        entry.road?.dispose?.();
        entry.rampart?.dispose?.();
        entry.facade?.dispose?.();
      }
    }
  }

  return {
    get(biomeOrLighting = 'wasteland') {
      if (disposed || !gl) return null;
      const lighting = resolveLightingRig(biomeOrLighting);
      const key = lighting.biome || 'wasteland';
      const hit = map.get(key);
      if (hit) {
        // Refresh LRU recency
        map.delete(key);
        map.set(key, hit);
        return hit;
      }
      const road = generateRoadPBR(gl, lighting);
      const rampart = generateRampartPBR(gl, lighting);
      const facade = generateFacadeAtlas(gl, lighting);
      const entry = { biome: key, lighting, road, rampart, facade };
      map.set(key, entry);
      evictIfNeeded();
      return entry;
    },
    clear() {
      for (const entry of map.values()) {
        entry.road?.dispose?.();
        entry.rampart?.dispose?.();
        entry.facade?.dispose?.();
      }
      map.clear();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      this.clear();
    },
  };
}

// =========================================================================
// 4. HD-2.5D 3-CHANNEL PBR ACTOR SPRITE BAKER (`ActorAtlasCache`)
//    Derives: Albedo + Inflated-Dome Sobel Normal + Chroma/Luma Emissive
// =========================================================================

/**
 * Fast 2-pass Chamfer 3-4 distance transform inside opaque silhouette (`alpha > 18`),
 * then combines smooth cylindrical/spherical silhouette dome inflation with 3x3
 * luminance Sobel relief to synthesize a sculptural 3D normal map + clean optical
 * emissive extraction (glowing eyes, fire/plasma/acid cores, Hero visor & coils).
 */
function deriveActorPBRBuffers(rgbaData, width, height) {
  const n = width * height;
  const dist = new Float32Array(n);
  const lum = new Float32Array(n);
  const INF = 1e4;

  // Initialize distance field (0 outside silhouette, INF inside) & perceptual luminance
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    const a = rgbaData[o + 3];
    if (a > 18) {
      dist[i] = INF;
      lum[i] = (0.299 * rgbaData[o] + 0.587 * rgbaData[o + 1] + 0.114 * rgbaData[o + 2]) / 255;
    } else {
      dist[i] = 0;
      lum[i] = 0;
    }
  }

  // Pass 1: Top-left -> bottom-right Chamfer distance pass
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

  // Pass 2: Bottom-right -> top-left Chamfer distance pass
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

  // Smooth inflated dome height profile: curved spherical shoulder at rim -> smooth interior
  const domeRadius = Math.max(8, Math.min(20, width * 0.125));
  const invDomeR = 1 / domeRadius;
  const domeH = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const t = Math.min(1, dist[i] * invDomeR);
    // Smooth spherical dome: sqrt(2t - t^2) curves gracefully right at the rim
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
        normalBuf[o] = 128;
        normalBuf[o + 1] = 128;
        normalBuf[o + 2] = 255;
        normalBuf[o + 3] = 0;
        emissiveBuf[o] = 0;
        emissiveBuf[o + 1] = 0;
        emissiveBuf[o + 2] = 0;
        emissiveBuf[o + 3] = 0;
        continue;
      }

      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < width ? x + 1 : width - 1;

      // 3x3 Sobel on dome height (cylindrical/spherical 3D volume curvature)
      const dDx =
        (domeH[rowM + xp] + 2 * domeH[row0 + xp] + domeH[rowP + xp])
        - (domeH[rowM + xm] + 2 * domeH[row0 + xm] + domeH[rowP + xm]);
      const dDy =
        (domeH[rowP + xm] + 2 * domeH[rowP + x] + domeH[rowP + xp])
        - (domeH[rowM + xm] + 2 * domeH[rowM + x] + domeH[rowM + xp]);

      // 3x3 Sobel on perceptual luminance (cloth folds, armor edges, facial/bone relief)
      const lDx =
        (lum[rowM + xp] + 2 * lum[row0 + xp] + lum[rowP + xp])
        - (lum[rowM + xm] + 2 * lum[row0 + xm] + lum[rowP + xm]);
      const lDy =
        (lum[rowP + xm] + 2 * lum[rowP + x] + lum[rowP + xp])
        - (lum[rowM + xm] + 2 * lum[rowM + x] + lum[rowM + xp]);

      // OpenGL tangent normal: T x B = (-dH/dx, +dH/dy_canvas, 1)
      let nx = -dDx * 0.92 - lDx * 0.58;
      let ny = dDy * 0.92 + lDy * 0.58;
      // Add subtle upward shoulder bias so overhead lights sculpt heads cleanly
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1.0);
      nx *= invLen;
      ny *= invLen;
      const nzz = invLen;

      normalBuf[o] = byteClamp((nx * 0.5 + 0.5) * 255);
      normalBuf[o + 1] = byteClamp((ny * 0.5 + 0.5) * 255);
      normalBuf[o + 2] = byteClamp((nzz * 0.5 + 0.5) * 255);
      normalBuf[o + 3] = a;

      // Smart Optical Emissive Extraction:
      // Separates genuinely glowing neon eyes, visors, plasma/fire/acid cores from neutral highlights
      const rf = rgbaData[o] / 255;
      const gf = rgbaData[o + 1] / 255;
      const bf = rgbaData[o + 2] / 255;
      const maxC = Math.max(rf, gf, bf);
      const minC = Math.min(rf, gf, bf);
      const sat = maxC > 1e-4 ? (maxC - minC) / maxC : 0;
      const l = lum[idx];

      // Neon/chromatic glow gate (vibrant bright hues) + hot white incandescent core gate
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
        emissiveBuf[o] = 0;
        emissiveBuf[o + 1] = 0;
        emissiveBuf[o + 2] = 0;
        emissiveBuf[o + 3] = 0;
      }
    }
  }

  return { normalBuf, emissiveBuf };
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

/**
 * Bounded LRU GPU Texture Cache that bakes any Fencefall Enemy (all 30+ types),
 * the Hero (with weapon element & quantized aim pose), or any Turret into a
 * 3-channel HD-2.5D PBR Sprite Trio (`albedoTex`, `normalTex`, `emissiveTex`).
 */
export class ActorAtlasCache {
  constructor(gl, opts = {}) {
    this.gl = gl || null;
    this.maxEntries = Math.max(24, Math.floor(opts.maxEntries || 192));
    this.enemySizePx = opts.enemySizePx || 128;
    this.bossSizePx = opts.bossSizePx || 192;
    this.heroSizePx = opts.heroSizePx || 192;
    this.turretSizePx = opts.turretSizePx || 128;

    this._cache = new Map();
    this._surfaces = new Map(); // Reusable offscreen 2D canvases keyed by pixel size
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
      hits: this._hits,
      misses: this._misses,
      evictions: this._evictions,
    };
  }

  _getSurface(pxSize) {
    let surf = this._surfaces.get(pxSize);
    if (surf) return surf;
    surf = createOffscreenCanvas2D(pxSize, pxSize);
    if (surf) this._surfaces.set(pxSize, surf);
    return surf;
  }

  _deleteEntry(entry) {
    if (!entry || !this.gl) return;
    if (entry.albedoTex) this.gl.deleteTexture(entry.albedoTex);
    if (entry.normalTex) this.gl.deleteTexture(entry.normalTex);
    if (entry.emissiveTex) this.gl.deleteTexture(entry.emissiveTex);
  }

  _store(key, entry) {
    this._cache.set(key, entry);
    while (this._cache.size > this.maxEntries) {
      const oldestKey = this._cache.keys().next().value;
      const oldest = this._cache.get(oldestKey);
      this._cache.delete(oldestKey);
      this._deleteEntry(oldest);
      this._evictions += 1;
    }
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
    const { canvas, ctx, width, height } = surf;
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

    const albedoTex = uploadTexture2D(gl, canvas, spriteTexOpts);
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
      ...meta,
    };
    return this._store(key, entry);
  }

  /**
   * Returns (or bakes & caches) the 3-channel PBR sprite trio for any Enemy kind/pose.
   * Accepts either an enemy object or a kind string.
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

    const surf = this._getSurface(pxSize);
    if (!surf) return null;

    this._misses += 1;
    const { ctx } = surf;
    ctx.clearRect(0, 0, pxSize, pxSize);

    // Safe margin keeps claws, wings, shields, boss crowns, and elite auras 100% unclipped
    const padW = Math.max(sz.width * 2.05, sz.width + 26);
    const padH = Math.max(sz.height * 1.56, sz.height + 24);
    const bakeScale = Math.min((pxSize * 0.86) / padW, (pxSize * 0.84) / padH);

    const footU = 0.5;
    const footV = 0.87;
    const cx = pxSize * footU;
    const footY = pxSize * footV;

    // 4 distinct stride phases across one cycle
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
   * Returns (or bakes & caches) the 3-channel PBR sprite trio for the Rampart Hero.
   */
  getHeroSprite(opts = {}) {
    if (this._disposed || !this.gl) return null;
    const element = String(opts.element || 'physical').toLowerCase();
    const overdrive = Boolean(opts.overdrive || opts.overdriveActive);
    const reloading = Boolean(opts.reloading);
    const totalLevels = Number.isFinite(opts.totalLevels) ? Math.min(12, Math.floor(opts.totalLevels / 3) * 3) : 0;
    const { idx: aimBucket, snapped: snappedAimAngle } = quantizeAimAngle(opts.aimAngle, 15);
    const pxSize = opts.size || this.heroSizePx;

    const key = `h|${element}|a${aimBucket}|od${overdrive ? 1 : 0}|rl${reloading ? 1 : 0}|lv${totalLevels}|s${pxSize}`;
    const cached = this._touch(key);
    if (cached) return cached;

    const surf = this._getSurface(pxSize);
    if (!surf) return null;

    this._misses += 1;
    const { ctx } = surf;
    ctx.clearRect(0, 0, pxSize, pxSize);

    const sz = defenderSize({ kind: 'hero', type: 'hero' });
    // Hero extends roughly [-44..+44] horizontally and [-88..+18] vertically around boots (0, 0)
    const logicalSpanW = 108;
    const logicalSpanH = 114;
    const bakeScale = Math.min((pxSize * 0.94) / logicalSpanW, (pxSize * 0.94) / logicalSpanH);

    const footU = 0.5;
    const footV = 0.82;
    const cx = pxSize * footU;
    const footY = pxSize * footV;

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
        gun: reloading ? { mag: 0, maxMag: 30, reloadTimer: 0.75, reloadTime: 1.5 } : null,
        overdriveActive: overdrive,
        totalLevels,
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
      element,
      snappedAimAngle,
      overdrive,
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

    const surf = this._getSurface(pxSize);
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
   * Clears all cached actor textures (e.g. before rebuilding on `webglcontextrestored`).
   */
  clear() {
    for (const entry of this._cache.values()) {
      this._deleteEntry(entry);
    }
    this._cache.clear();
  }

  /**
   * Permanently releases all GPU textures and scratch surfaces.
   */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.clear();
    this._surfaces.clear();
    this.gl = null;
  }
}

export function createActorAtlasCache(gl, opts = {}) {
  return new ActorAtlasCache(gl, opts);
}
