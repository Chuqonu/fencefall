/**
 * Fencefall — Procedural PBR-Style Texture, Volumetric Noise & Optical Glow Synthesizer
 * Zero-dependency, 100% deterministic seeded synthesis with per-key caching and safe
 * headless/Node fallbacks (returns `null` / no-op when Canvas/ImageData is unavailable).
 *
 * Exports:
 *   - valueNoise2D(x, y, seed = 1)
 *   - fbm2D(x, y, octaves = 4, seed = 1)
 *   - tileFbm2D(x, y, periodX, periodY, octaves = 4, seed = 1)
 *   - getAsphaltTexture(seed = 1)        -> 128×128 seamless wet asphalt grain canvas | null
 *   - getConcreteTexture(seed = 1)       -> 128×128 seamless brutalist poured concrete canvas | null
 *   - getMetalDeckTexture(seed = 1)      -> 96×96 seamless brushed gunmetal / diamond-plate canvas | null
 *   - getCloudCanvas(key, w, h, lighting)-> painterly backlit fBm volumetric cloud deck canvas | null
 *   - getGlowSprite(color, size = 64)    -> cached smooth Gaussian+inverse-square optical bloom sprite | null
 *   - drawGlowSprite(ctx, x, y, r, color, alpha = 1, composite = 'lighter')
 *   - drawWetStreak(ctx, x, y, w, h, color, alpha = 0.55, time = 0, reduced = false)
 *   - createBloomPass(width = 360, height = 640) -> lightweight quarter-res optical bloom pipeline
 */

import { clamp } from '../shared.js';

// =========================================================================
// DETERMINISTIC INTEGER HASHING & 2D FRACTAL NOISE
// =========================================================================

function hash2i(ix, iy, seed) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 2147483647);
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function hashString(str) {
  const s = String(str ?? '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

function quintic(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Fast deterministic 2D smooth value noise returning [0..1].
 */
export function valueNoise2D(x, y, seed = 1) {
  const nx = Number.isFinite(x) ? x : 0;
  const ny = Number.isFinite(y) ? y : 0;
  const s = (Number.isFinite(seed) ? Math.floor(seed) : hashString(seed)) | 0;

  const x0 = Math.floor(nx);
  const y0 = Math.floor(ny);
  const fx = quintic(nx - x0);
  const fy = quintic(ny - y0);

  const v00 = hash2i(x0, y0, s);
  const v10 = hash2i(x0 + 1, y0, s);
  const v01 = hash2i(x0, y0 + 1, s);
  const v11 = hash2i(x0 + 1, y0 + 1, s);

  const ix0 = v00 + (v10 - v00) * fx;
  const ix1 = v01 + (v11 - v01) * fx;
  return ix0 + (ix1 - ix0) * fy;
}

/**
 * Fast deterministic 2D fractal Brownian motion returning [0..1].
 */
export function fbm2D(x, y, octaves = 4, seed = 1) {
  const oct = clamp(Math.floor(Number.isFinite(octaves) ? octaves : 4), 1, 8);
  const baseSeed = (Number.isFinite(seed) ? Math.floor(seed) : hashString(seed)) | 0;
  let freq = 1;
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  let px = Number.isFinite(x) ? x : 0;
  let py = Number.isFinite(y) ? y : 0;

  for (let i = 0; i < oct; i++) {
    sum += valueNoise2D(px * freq, py * freq, baseSeed + i * 1013) * amp;
    norm += amp;
    // Mild octave rotation/offset breaks axis-aligned artifacts
    const rx = px * 0.8 - py * 0.6 + 13.7;
    const ry = px * 0.6 + py * 0.8 + 7.3;
    px = rx;
    py = ry;
    freq *= 2.02;
    amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0;
}

function periodicValueNoise2D(x, y, periodX, periodY, seed) {
  const px = Math.max(1, Math.round(periodX));
  const py = Math.max(1, Math.round(periodY));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = quintic(x - x0);
  const fy = quintic(y - y0);

  const ix0 = ((x0 % px) + px) % px;
  const ix1 = (ix0 + 1) % px;
  const iy0 = ((y0 % py) + py) % py;
  const iy1 = (iy0 + 1) % py;

  const v00 = hash2i(ix0, iy0, seed);
  const v10 = hash2i(ix1, iy0, seed);
  const v01 = hash2i(ix0, iy1, seed);
  const v11 = hash2i(ix1, iy1, seed);

  const a = v00 + (v10 - v00) * fx;
  const b = v01 + (v11 - v01) * fx;
  return a + (b - a) * fy;
}

/**
 * Seamlessly tileable 2D fractal noise over integer domain [0..periodX) × [0..periodY).
 */
export function tileFbm2D(x, y, periodX, periodY, octaves = 4, seed = 1) {
  const oct = clamp(Math.floor(Number.isFinite(octaves) ? octaves : 4), 1, 7);
  const baseSeed = (Number.isFinite(seed) ? Math.floor(seed) : hashString(seed)) | 0;
  let mult = 1;
  let amp = 0.5;
  let sum = 0;
  let norm = 0;

  for (let i = 0; i < oct; i++) {
    sum += periodicValueNoise2D(x * mult, y * mult, periodX * mult, periodY * mult, baseSeed + i * 977) * amp;
    norm += amp;
    mult *= 2;
    amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0;
}

// =========================================================================
// OFFSCREEN CANVAS & COLOR HELPERS (100% HEADLESS-SAFE)
// =========================================================================

function createSurface(width, height) {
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
    return null;
  }
  if (!ctx) return null;
  return { canvas, ctx, width: w, height: h };
}

function canPixelWrite(ctx) {
  return Boolean(ctx && typeof ctx.createImageData === 'function' && typeof ctx.putImageData === 'function');
}

function parseRgb(input, fallback = [255, 255, 255]) {
  if (Array.isArray(input) && input.length >= 3) {
    return [clamp(Math.round(input[0]), 0, 255), clamp(Math.round(input[1]), 0, 255), clamp(Math.round(input[2]), 0, 255)];
  }
  if (input && typeof input === 'object' && Number.isFinite(input.r)) {
    return [clamp(Math.round(input.r), 0, 255), clamp(Math.round(input.g), 0, 255), clamp(Math.round(input.b), 0, 255)];
  }
  if (typeof input === 'string') {
    const s = input.trim();
    if (s.startsWith('#')) {
      const hex = s.slice(1);
      if (hex.length === 3) {
        return [
          parseInt(hex[0] + hex[0], 16) || 0,
          parseInt(hex[1] + hex[1], 16) || 0,
          parseInt(hex[2] + hex[2], 16) || 0,
        ];
      }
      if (hex.length >= 6) {
        return [
          parseInt(hex.slice(0, 2), 16) || 0,
          parseInt(hex.slice(2, 4), 16) || 0,
          parseInt(hex.slice(4, 6), 16) || 0,
        ];
      }
    }
    const m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if (m) {
      return [
        clamp(Math.round(Number(m[1])), 0, 255),
        clamp(Math.round(Number(m[2])), 0, 255),
        clamp(Math.round(Number(m[3])), 0, 255),
      ];
    }
  }
  return fallback;
}

function mixRgb(a, b, t) {
  const k = clamp(t, 0, 1);
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

function rgbStr(rgb, alpha) {
  return `rgba(${Math.round(clamp(rgb[0], 0, 255))}, ${Math.round(clamp(rgb[1], 0, 255))}, ${Math.round(clamp(rgb[2], 0, 255))}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

function cacheSetBounded(map, key, value, maxSize) {
  if (map.size >= maxSize) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, value);
  return value;
}

const ASPHALT_CACHE = new Map();
const CONCRETE_CACHE = new Map();
const METAL_CACHE = new Map();
const CLOUD_CACHE = new Map();
const GLOW_CACHE = new Map();

export function clearTextureCache() {
  ASPHALT_CACHE.clear();
  CONCRETE_CACHE.clear();
  METAL_CACHE.clear();
  CLOUD_CACHE.clear();
  GLOW_CACHE.clear();
}

// =========================================================================
// 1. SEAMLESS WET ASPHALT PBR TEXTURE (128×128)
// =========================================================================

/**
 * Generates and caches a 128×128 seamlessly tileable pixel-level dark wet asphalt
 * surface with mineral aggregate, micro-pitting, and moisture sheen variation.
 * Ready for `ctx.createPattern(tex, 'repeat')` or `ctx.drawImage`.
 * Returns `null` when Canvas/ImageData is unavailable.
 */
export function getAsphaltTexture(seed = 1) {
  const key = String(seed);
  if (ASPHALT_CACHE.has(key)) return ASPHALT_CACHE.get(key);

  const surf = createSurface(128, 128);
  if (!surf || !canPixelWrite(surf.ctx)) return null;

  const s = (Number.isFinite(seed) ? Math.floor(seed) : hashString(seed)) | 0;
  const W = 128;
  const H = 128;
  const img = surf.ctx.createImageData(W, H);
  const data = img.data;

  // First pass: heightfield & wetness mask for micro-bevel shading
  const heightMap = new Float32Array(W * H);
  const wetMap = new Float32Array(W * H);

  for (let y = 0; y < H; y++) {
    const ny = y / H;
    for (let x = 0; x < W; x++) {
      const nx = x / W;
      const idx = y * W + x;

      // Macro moisture / oil slick patches (period 3×3)
      const moisture = tileFbm2D(nx * 3, ny * 3, 3, 3, 3, s + 17);
      // Medium bitumen lumpiness (period 8×8)
      const bitumen = tileFbm2D(nx * 8, ny * 8, 8, 8, 3, s + 73);
      // Fine aggregate gravel (period 24×24)
      const gravel = tileFbm2D(nx * 24, ny * 24, 24, 24, 2, s + 199);
      // Pixel-scale mineral grit & micro-pits
      const grit = hash2i(x, y, s + 401);
      const pit = grit < 0.055 ? -0.55 : grit > 0.945 ? 0.50 : (grit - 0.5) * 0.42;

      wetMap[idx] = clamp((moisture - 0.34) * 2.1, 0, 1);
      heightMap[idx] = bitumen * 0.44 + gravel * 0.36 + pit * 0.24;
    }
  }

  for (let y = 0; y < H; y++) {
    const yPrev = (y + H - 1) & 127;
    const yNext = (y + 1) & 127;
    for (let x = 0; x < W; x++) {
      const xPrev = (x + W - 1) & 127;
      const xNext = (x + 1) & 127;
      const idx = y * W + x;

      const h = heightMap[idx];
      const wet = wetMap[idx];
      // Directional micro-facet normal from top-left sky/city light
      const dx = heightMap[y * W + xNext] - heightMap[y * W + xPrev];
      const dy = heightMap[yNext * W + x] - heightMap[yPrev * W + x];
      const bevel = (-dx * 0.55 - dy * 0.85) * (0.85 + wet * 0.95);

      // Wet tarmac darkens diffuse albedo while sharpening cool specular flecks
      const dryBase = 26 + h * 26;
      const wetDarken = 1 - wet * 0.30;
      const quartz = hash2i(x, y, s + 911);
      const specGlint = quartz > 0.968 ? (18 + wet * 24) : quartz < 0.03 ? -9 : 0;

      const r = dryBase * wetDarken + bevel * 24 + specGlint * 0.88 - wet * 3.2;
      const g = (dryBase + 2.8) * wetDarken + bevel * 27 + specGlint * 0.96 - wet * 1.4;
      const b = (dryBase + 8.5) * wetDarken + bevel * 34 + specGlint * 1.15 + wet * 3.8;

      const o = idx * 4;
      data[o] = clamp(Math.round(r), 6, 128);
      data[o + 1] = clamp(Math.round(g), 8, 138);
      data[o + 2] = clamp(Math.round(b), 12, 160);
      data[o + 3] = 255;
    }
  }

  surf.ctx.putImageData(img, 0, 0);
  return cacheSetBounded(ASPHALT_CACHE, key, surf.canvas, 16);
}

// =========================================================================
// 2. SEAMLESS BRUTALIST POURED CONCRETE TEXTURE (128×128)
// =========================================================================

/**
 * Generates and caches a 128×128 seamlessly tileable pixel-level brutalist poured
 * concrete texture with formwork seams, vertical rain-grime streaks, pores & tie dimples.
 */
export function getConcreteTexture(seed = 1) {
  const key = String(seed);
  if (CONCRETE_CACHE.has(key)) return CONCRETE_CACHE.get(key);

  const surf = createSurface(128, 128);
  if (!surf || !canPixelWrite(surf.ctx)) return null;

  const s = (Number.isFinite(seed) ? Math.floor(seed) : hashString(seed)) | 0;
  const W = 128;
  const H = 128;
  const img = surf.ctx.createImageData(W, H);
  const data = img.data;

  // Form-tie dimples (4 evenly spaced architectural recesses)
  const ties = [
    [32, 32],
    [96, 32],
    [32, 96],
    [96, 96],
  ];

  for (let y = 0; y < H; y++) {
    const ny = y / H;
    // Horizontal formwork board joints every 64px
    const seamDist = Math.min(y % 64, 64 - (y % 64));
    const seamGroove = seamDist === 0 ? -18 : seamDist === 1 ? (y % 64 === 1 ? 7 : -6) : 0;
    const panelStep = ((y >> 6) & 1) ? 3.5 : -2.5;

    for (let x = 0; x < W; x++) {
      const nx = x / W;
      // Macro mottled concrete curing clouds
      const mottle = tileFbm2D(nx * 4, ny * 4, 4, 4, 4, s + 31);
      // Anisotropic vertical rain-water grime & mineral runoff streaks
      const streak = tileFbm2D(nx * 18, ny * 3, 18, 3, 3, s + 137);
      const drip = clamp((streak - 0.56) * 2.4, 0, 1);
      // Fine sand/aggregate grain + air-bubble pores
      const fine = hash2i(x, y, s + 521);
      const pore = fine < 0.024 ? -15 : fine > 0.98 ? 7 : (fine - 0.5) * 8;

      // Subtle tie-hole dimples & rust/rain trail below each tie
      let tieShade = 0;
      let tieRunoff = 0;
      for (let t = 0; t < ties.length; t++) {
        const tx = ties[t][0];
        const ty = ties[t][1];
        const dx = x - tx;
        const dy = y - ty;
        const d = Math.hypot(dx, dy);
        if (d < 4.2) {
          if (d < 2.2) tieShade = -22 + (dy > 0 ? 5 : -4);
          else tieShade = dy > 0 ? 8 : -7;
        }
        // Rain runoff streak weeping downward from the tie hole
        if (Math.abs(dx) < 3.6 && dy > 2 && dy < 38) {
          const lateral = 1 - Math.abs(dx) / 3.6;
          const fadeY = 1 - (dy - 2) / 36;
          tieRunoff = Math.max(tieRunoff, lateral * fadeY * 0.45);
        }
      }

      const base = 44 + mottle * 28 + panelStep + seamGroove + pore + tieShade - drip * 16 - tieRunoff * 18;
      // Cool bluish-slate night concrete with faint brownish grime in streaks
      const r = base + drip * 2.5 + tieRunoff * 3.5;
      const g = base + 4.5 - drip * 1.5;
      const b = base + 12.5 - drip * 5.0 - tieRunoff * 4.5;

      const o = (y * W + x) * 4;
      data[o] = clamp(Math.round(r), 10, 148);
      data[o + 1] = clamp(Math.round(g), 13, 156);
      data[o + 2] = clamp(Math.round(b), 18, 172);
      data[o + 3] = 255;
    }
  }

  surf.ctx.putImageData(img, 0, 0);
  return cacheSetBounded(CONCRETE_CACHE, key, surf.canvas, 16);
}

// =========================================================================
// 3. SEAMLESS BRUSHED GUNMETAL / DIAMOND-PLATE STEEL TEXTURE (96×96)
// =========================================================================

/**
 * Generates and caches a 96×96 seamlessly tileable brushed gunmetal / diamond-plate
 * tactical steel deck texture for the elevated rampart command deck.
 */
export function getMetalDeckTexture(seed = 1) {
  const key = String(seed);
  if (METAL_CACHE.has(key)) return METAL_CACHE.get(key);

  const surf = createSurface(96, 96);
  if (!surf || !canPixelWrite(surf.ctx)) return null;

  const s = (Number.isFinite(seed) ? Math.floor(seed) : hashString(seed)) | 0;
  const W = 96;
  const H = 96;
  const img = surf.ctx.createImageData(W, H);
  const data = img.data;

  // Tile cell = 16×16 (6×6 seamlessly inside 96×96)
  const cell = 16;

  for (let y = 0; y < H; y++) {
    const ny = y / H;
    // Panel seam at y = 0 / 95 and y = 48
    const seamY = y === 0 || y === 48;
    const bevelY = y === 1 || y === 49;
    for (let x = 0; x < W; x++) {
      const nx = x / W;
      const seamX = x === 0;
      const bevelX = x === 1;

      // Brushed anisotropic metal grain (stretched horizontally)
      const brush = tileFbm2D(nx * 4, ny * 28, 4, 28, 2, s + 67);
      const patina = tileFbm2D(nx * 3, ny * 3, 3, 3, 3, s + 211);
      const micro = (hash2i(x, y, s + 709) - 0.5) * 5;

      // Alternating 45° / -45° embossed diamond-plate lug per 16×16 cell
      const cx = (x % cell) - cell * 0.5 + 0.5;
      const cy = (y % cell) - cell * 0.5 + 0.5;
      const parity = ((Math.floor(x / cell) + Math.floor(y / cell)) & 1) === 0 ? 1 : -1;
      const u = (cx * 0.7071 + cy * 0.7071 * parity);
      const v = (-cx * 0.7071 * parity + cy * 0.7071);

      // Almond-shaped raised tread ridge
      const dist = Math.hypot(u / 4.2, v / 1.45);
      let lugShade = 0;
      if (dist < 1.15) {
        if (dist < 0.85) {
          // Top-lit beveled diamond lug
          const topLit = (-cx * 0.35 - cy * 0.65) * 2.2;
          lugShade = 12 + topLit * 3.0;
        } else {
          // Crisp recess shadow / outer rim
          lugShade = (cy > 0 ? -11 : 6);
        }
      }

      // Corner rivets near panel joints
      let rivet = 0;
      if ((x < 7 || x > W - 7) && (y < 7 || Math.abs(y - 48) < 7)) {
        const rx = x < 7 ? x - 4 : x - (W - 4);
        const ry = y < 7 ? y - 4 : y - 52;
        const rd = Math.hypot(rx, ry);
        if (rd < 2.2) rivet = rd < 1.2 ? 14 : -9;
      }

      const seam = (seamX || seamY) ? -17 : (bevelX || bevelY) ? 8 : 0;
      const base = 24 + patina * 14 + (brush - 0.5) * 10 + micro + lugShade + seam + rivet;

      const r = base * 0.88;
      const g = base * 1.00 + 3;
      const b = base * 1.18 + 8;

      const o = (y * W + x) * 4;
      data[o] = clamp(Math.round(r), 7, 136);
      data[o + 1] = clamp(Math.round(g), 10, 152);
      data[o + 2] = clamp(Math.round(b), 14, 178);
      data[o + 3] = 255;
    }
  }

  surf.ctx.putImageData(img, 0, 0);
  return cacheSetBounded(METAL_CACHE, key, surf.canvas, 16);
}

// =========================================================================
// 4. PAINTERLY VOLUMETRIC fBm CLOUD DECK CANVAS
// =========================================================================

/**
 * Synthesizes and caches a painterly multi-octave domain-warped fBm volumetric
 * cloud deck with dramatic backlit sunset/neon undersides and wispy feathered edges.
 * Completely replaces flat vector ellipses with filmic atmospheric clouds.
 */
export function getCloudCanvas(key, width = 360, height = 120, lighting = null) {
  const w = Math.max(32, Math.round(Number.isFinite(width) ? width : 360));
  const h = Math.max(24, Math.round(Number.isFinite(height) ? height : 120));
  const rig = lighting && typeof lighting === 'object' ? lighting : {};
  const cacheKey = `${String(key ?? rig.biome ?? 'cloud')}|${w}x${h}|${rig.skyTop || ''}|${rig.skyHorizon || ''}|${rig.neonSecondary || ''}|${rig.keyLight || ''}`;
  if (CLOUD_CACHE.has(cacheKey)) return CLOUD_CACHE.get(cacheKey);

  // Bake volumetric density at silky 0.6× resolution then high-quality upscale
  const bw = clamp(Math.round(w * 0.6), 72, 240);
  const bh = clamp(Math.round(h * 0.6), 36, 128);
  const work = createSurface(bw, bh);
  const finalSurf = createSurface(w, h);
  if (!work || !finalSurf || !canPixelWrite(work.ctx) || typeof finalSurf.ctx.drawImage !== 'function') {
    return null;
  }

  const seed = hashString(cacheKey);
  const topRgb = parseRgb(rig.skyTop, [10, 14, 28]);
  const midRgb = parseRgb(rig.skyMid, [28, 32, 58]);
  const horRgb = parseRgb(rig.skyHorizon, [96, 44, 68]);
  const keyRgb = parseRgb(rig.keyLight, [255, 184, 96]);
  const neonPri = parseRgb(rig.neonPrimary, [56, 242, 255]);
  const neonSec = parseRgb(rig.neonSecondary, [255, 78, 128]);

  const coreDark = mixRgb(topRgb, [5, 7, 14], 0.42);
  const midBody = mixRgb(midRgb, horRgb, 0.36);
  const underBounce = mixRgb(horRgb, keyRgb, 0.56);
  const neonRim = mixRgb(neonSec, keyRgb, 0.42);
  const coolScatter = mixRgb(neonPri, [235, 248, 255], 0.45);

  // Precompute warped cloud density field so we can compute volumetric light gradients cleanly
  const field = new Float32Array(bw * bh);
  const xOff = ((seed & 255) / 255) * 19.3;
  const yOff = (((seed >>> 8) & 255) / 255) * 11.7;

  for (let y = 0; y < bh; y++) {
    const v = y / Math.max(1, bh - 1);
    // Natural vertical cloud deck envelope: open zenith, rich stratocumulus middle, soft horizon mist
    const topFade = clamp((v - 0.04) / 0.28, 0, 1);
    const botFade = clamp((1.0 - v) / 0.24, 0, 1);
    const bandEnv = topFade * topFade * (3 - 2 * topFade) * (0.35 + 0.65 * botFade);

    for (let x = 0; x < bw; x++) {
      const u = x / Math.max(1, bw - 1);
      // Perspective-like stretch: wider billowing clouds above, compressed layered bands near horizon
      const sx = u * (2.5 + v * 1.7) + xOff;
      const sy = v * (3.4 + v * 2.4) + yOff;

      // Subtle 2D domain warp for painterly wind-sheared wisps
      const wx = fbm2D(sx * 0.72, sy * 0.72, 2, seed + 19) - 0.5;
      const wy = fbm2D(sx * 0.72 + 4.3, sy * 0.72 + 2.1, 2, seed + 53) - 0.5;
      const baseN = fbm2D(sx + wx * 0.85, sy + wy * 0.55, 5, seed + 109);
      const detail = valueNoise2D(sx * 4.4 + wx * 1.4, sy * 4.8, seed + 271);

      // Sculpt distinct billowing cloud banks with clear dark sky gaps between them
      const raw = baseN * 0.84 + detail * 0.16;
      const sculpted = clamp((raw - 0.37) / 0.46, 0, 1) * bandEnv;
      field[y * bw + x] = sculpted;
    }
  }

  const img = work.ctx.createImageData(bw, bh);
  const data = img.data;
  const stepY = Math.max(1, Math.round(bh * 0.055));
  const stepX = Math.max(1, Math.round(bw * 0.025));

  for (let y = 0; y < bh; y++) {
    const v = y / Math.max(1, bh - 1);
    const yBelow = Math.min(bh - 1, y + stepY);
    const yAbove = Math.max(0, y - stepY);

    for (let x = 0; x < bw; x++) {
      const u = x / Math.max(1, bw - 1);
      const idx = y * bw + x;
      const d = field[idx];
      const o = idx * 4;

      if (d <= 0.015) {
        data[o] = 0;
        data[o + 1] = 0;
        data[o + 2] = 0;
        data[o + 3] = 0;
        continue;
      }

      const dBelow = field[yBelow * bw + x];
      const dAbove = field[yAbove * bw + x];
      const dSide = field[y * bw + Math.max(0, x - stepX)];

      // Cloud underside catches sunset/city horizon glow when density drops below current pixel
      const underExpose = clamp((d - dBelow) * 2.4 + v * 0.48 - d * 0.32, 0, 1);
      // Thin wispy silver-lining edges catch bright key light & neon scatter
      const wispRim = clamp((1 - Math.abs(d - 0.32) / 0.32), 0, 1) * (0.45 + 0.55 * v);
      // Subtle directional highlight from upper-left moon/sky + lower-center mega-city glow
      const cityCenter = Math.max(0, 1 - Math.abs(u - 0.5) * 1.9);
      const topShadow = clamp((dAbove - d) * 1.4 + (1 - v) * 0.55, 0, 1);
      const sideHighlight = clamp((d - dSide) * 1.8, 0, 1) * 0.35;

      // Compose painterly volumetric RGB
      let col = mixRgb(midBody, coreDark, clamp(d * 0.72 + topShadow * 0.45, 0, 0.92));
      col = mixRgb(col, underBounce, clamp(underExpose * (0.48 + 0.44 * v), 0, 0.88));
      col = mixRgb(col, neonRim, clamp(wispRim * (0.35 + 0.45 * cityCenter) * (0.4 + 0.6 * v), 0, 0.78));
      col = mixRgb(col, coolScatter, clamp(sideHighlight * (1 - v * 0.45) * 0.55, 0, 0.35));

      // Smooth alpha feathering so cloud edges dissolve organically into sky
      const alpha = clamp(Math.pow(d, 0.78) * 0.92, 0, 0.92);

      data[o] = clamp(Math.round(col[0]), 0, 255);
      data[o + 1] = clamp(Math.round(col[1]), 0, 255);
      data[o + 2] = clamp(Math.round(col[2]), 0, 255);
      data[o + 3] = Math.round(alpha * 255);
    }
  }

  work.ctx.putImageData(img, 0, 0);

  finalSurf.ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in finalSurf.ctx) finalSurf.ctx.imageSmoothingQuality = 'high';
  finalSurf.ctx.clearRect(0, 0, w, h);
  finalSurf.ctx.drawImage(work.canvas, 0, 0, w, h);

  return cacheSetBounded(CLOUD_CACHE, cacheKey, finalSurf.canvas, 32);
}

// =========================================================================
// 5. CACHED OPTICAL GLOW SPRITE (10× FASTER & SMOOTHER THAN shadowBlur)
// =========================================================================

/**
 * Returns a cached smooth optical bloom sprite (`size × size` canvas) with
 * physically inspired hot-core + exponential halo falloff (zero hard edge).
 * Ideal for `ctx.globalCompositeOperation = 'lighter'` or `'screen'`.
 */
export function getGlowSprite(color = '#ffffff', size = 64) {
  const rgb = parseRgb(color, [255, 255, 255]);
  // Quantize size to powers / clean buckets to maximize cache hit rate
  const rawSize = Number.isFinite(size) ? size : 64;
  const sz = rawSize <= 32 ? 32 : rawSize <= 64 ? 64 : rawSize <= 128 ? 128 : 192;
  const key = `${rgb[0]},${rgb[1]},${rgb[2]}|${sz}`;
  if (GLOW_CACHE.has(key)) return GLOW_CACHE.get(key);

  const surf = createSurface(sz, sz);
  if (!surf || typeof surf.ctx.createRadialGradient !== 'function') return null;

  const { ctx, canvas } = surf;
  const half = sz * 0.5;
  // Slightly hot-tinted core for authentic optical bloom roll-off
  const coreRgb = mixRgb(rgb, [255, 255, 255], 0.55);
  const midRgb = mixRgb(rgb, [255, 255, 255], 0.14);

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.00, rgbStr(coreRgb, 1.00));
  grad.addColorStop(0.14, rgbStr(midRgb, 0.82));
  grad.addColorStop(0.32, rgbStr(rgb, 0.44));
  grad.addColorStop(0.56, rgbStr(rgb, 0.16));
  grad.addColorStop(0.78, rgbStr(rgb, 0.045));
  grad.addColorStop(1.00, rgbStr(rgb, 0.00));

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, sz, sz);

  return cacheSetBounded(GLOW_CACHE, key, canvas, 160);
}

/**
 * Convenience helper: draws a cached optical glow sprite centered at (x, y) with
 * radius `radius`, gracefully falling back to a radial gradient on mock contexts.
 */
export function drawGlowSprite(ctx, x, y, radius, color, alpha = 1, composite = 'lighter') {
  if (!ctx || !(radius > 0) || !(alpha > 0.004)) return;
  const a = clamp(alpha, 0, 1);
  const sprite = typeof ctx.drawImage === 'function' ? getGlowSprite(color, radius > 48 ? 128 : 64) : null;

  ctx.save();
  if (composite && 'globalCompositeOperation' in ctx) {
    ctx.globalCompositeOperation = composite;
  }
  ctx.globalAlpha = (Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1) * a;
  if (sprite) {
    ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
  } else if (typeof ctx.createRadialGradient === 'function' && typeof ctx.beginPath === 'function' && typeof ctx.arc === 'function') {
    const rgb = parseRgb(color, [255, 255, 255]);
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, rgbStr(mixRgb(rgb, [255, 255, 255], 0.4), 0.9));
    g.addColorStop(0.42, rgbStr(rgb, 0.34));
    g.addColorStop(1, rgbStr(rgb, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// =========================================================================
// 6. WET-ASPHALT RIPPLED NEON SPECULAR REFLECTION STREAK
// =========================================================================

/**
 * Paints a physically convincing vertically-stretched, horizontally-rippled neon
 * specular reflection streak on wet asphalt (Cyberpunk 2077 / GTA 6 signature look).
 *
 * Coordinate convention:
 *   `(x, y)` is the TOP-CENTER origin of the reflection column;
 *   `w` is the nominal streak width (centered on `x`);
 *   `h` is the downward vertical stretch length (`y` -> `y + h`).
 */
export function drawWetStreak(ctx, x, y, w, h, color, alpha = 0.55, time = 0, reduced = false) {
  if (!ctx || !(w > 0.5) || !(h > 1) || !(alpha > 0.005)) return;
  if (typeof ctx.beginPath !== 'function' || typeof ctx.createLinearGradient !== 'function') return;

  const rgb = parseRgb(color, [56, 242, 255]);
  const hotRgb = mixRgb(rgb, [255, 255, 255], 0.62);
  const a = clamp(alpha, 0, 1);
  const t = reduced ? 0 : (Number.isFinite(time) ? time : 0);
  const seed = hash2i(Math.round(x * 3), Math.round(y * 3), rgb[0] * 7 + rgb[2] * 13);

  ctx.save();
  if ('globalCompositeOperation' in ctx) {
    ctx.globalCompositeOperation = 'lighter';
  }

  // 1. Soft diffuse wet-asphalt reflection column base (flares wider as it falls downward)
  const colGrad = ctx.createLinearGradient(x, y, x, y + h);
  colGrad.addColorStop(0.00, rgbStr(hotRgb, a * 0.44));
  colGrad.addColorStop(0.24, rgbStr(rgb, a * 0.32));
  colGrad.addColorStop(0.68, rgbStr(rgb, a * 0.14));
  colGrad.addColorStop(1.00, rgbStr(rgb, 0));

  ctx.fillStyle = colGrad;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.36, y);
  ctx.lineTo(x + w * 0.36, y);
  ctx.lineTo(x + w * 0.68, y + h);
  ctx.lineTo(x - w * 0.68, y + h);
  ctx.closePath();
  ctx.fill();

  // 2. Broken horizontal rain-rippled specular micro-ribbons across asphalt aggregate
  const slices = clamp(Math.round(h / 3.4), 6, 22);
  const sliceH = h / slices;
  for (let i = 0; i < slices; i++) {
    const f = (i + 0.5) / slices; // 0 (top) -> 1 (bottom)
    const sy = y + f * h;
    const hVal = hash2i(i, Math.round(seed * 997), 733);
    // Occasional dark asphalt aggregate breaks make it read as wet grain, not a flat bar
    if (hVal < 0.16 && i > 1) continue;

    const ripplePhase = t * (2.6 + (i % 3) * 0.65) + i * 1.85 + seed * 12.0;
    const shimmer = reduced ? 0.78 : (0.62 + 0.38 * Math.sin(ripplePhase));
    const jitterX = reduced
      ? (hVal - 0.5) * w * 0.18
      : Math.sin(ripplePhase * 0.7 + i) * w * (0.08 + 0.14 * f);

    const fade = Math.pow(1 - f, 0.75);
    const widthScale = (0.48 + 0.58 * hVal) * (0.72 + 0.46 * f);
    const segW = Math.max(1.5, w * widthScale);
    const segH = Math.max(0.8, sliceH * (0.42 + 0.34 * hVal));
    const segAlpha = a * fade * shimmer * 0.62;
    if (segAlpha <= 0.008) continue;

    // Chromatic neon ribbon
    ctx.fillStyle = rgbStr(rgb, segAlpha);
    ctx.fillRect(x + jitterX - segW * 0.5, sy - segH * 0.5, segW, segH);

    // Hot specular center filament (wet puddle glint)
    if (hVal > 0.38) {
      const coreW = segW * 0.42;
      ctx.fillStyle = rgbStr(hotRgb, segAlpha * 0.85);
      ctx.fillRect(x + jitterX * 0.6 - coreW * 0.5, sy - segH * 0.32, coreW, Math.max(0.6, segH * 0.64));
    }
  }

  ctx.restore();
}

// =========================================================================
// 7. QUARTER-RESOLUTION REAL-TIME OPTICAL BLOOM PASS
// =========================================================================

function supportsCanvasFilter(ctx) {
  if (!ctx || !('filter' in ctx)) return false;
  try {
    const prev = ctx.filter;
    ctx.filter = 'blur(2px)';
    const ok = typeof ctx.filter === 'string' && ctx.filter.includes('blur');
    ctx.filter = prev || 'none';
    return ok;
  } catch {
    return false;
  }
}

/**
 * Creates a lightweight quarter-resolution (`90×160` for `360×640`) real-time
 * emissive optical bloom pass with native `ctx.filter = 'blur(...)'` and a fast
 * multi-tap soft blur fallback. Safe no-op when offscreen canvas is unavailable.
 */
export function createBloomPass(width = 360, height = 640) {
  const logicalW = Math.max(16, Math.round(Number.isFinite(width) ? width : 360));
  const logicalH = Math.max(16, Math.round(Number.isFinite(height) ? height : 640));
  const bw = Math.max(24, Math.round(logicalW * 0.25));
  const bh = Math.max(24, Math.round(logicalH * 0.25));

  const src = createSurface(bw, bh);
  const blur = createSurface(bw, bh);

  if (!src || !blur || typeof src.ctx.drawImage !== 'function' || typeof blur.ctx.drawImage !== 'function') {
    return {
      supported: false,
      width: bw,
      height: bh,
      logicalWidth: logicalW,
      logicalHeight: logicalH,
      canvas: null,
      ctx: null,
      begin() {},
      addGlow() {},
      addBeam() {},
      addStreak() {},
      composite() {},
    };
  }

  const sx = bw / logicalW;
  const sy = bh / logicalH;
  const hasFilter = supportsCanvasFilter(blur.ctx);
  let dirty = false;

  src.ctx.imageSmoothingEnabled = true;
  blur.ctx.imageSmoothingEnabled = true;

  function begin() {
    src.ctx.globalCompositeOperation = 'source-over';
    src.ctx.globalAlpha = 1;
    src.ctx.clearRect(0, 0, bw, bh);
    dirty = false;
  }

  function addGlow(x, y, radius, color, alpha = 1) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(radius > 0) || !(alpha > 0.005)) return;
    const sprite = getGlowSprite(color, 64);
    if (!sprite) return;
    const bx = x * sx;
    const by = y * sy;
    const br = Math.max(2.5, radius * sx);

    src.ctx.globalCompositeOperation = 'lighter';
    src.ctx.globalAlpha = clamp(alpha, 0, 1);
    src.ctx.drawImage(sprite, bx - br, by - br, br * 2, br * 2);
    dirty = true;
  }

  function addBeam(x1, y1, x2, y2, lineWidth, color, alpha = 1) {
    if (
      !Number.isFinite(x1) || !Number.isFinite(y1)
      || !Number.isFinite(x2) || !Number.isFinite(y2)
      || !(alpha > 0.005)
    ) return;
    const rgb = parseRgb(color, [255, 255, 255]);
    const bwLine = Math.max(1.2, (Number.isFinite(lineWidth) ? lineWidth : 6) * sx);

    src.ctx.save();
    src.ctx.globalCompositeOperation = 'lighter';
    src.ctx.lineCap = 'round';
    src.ctx.strokeStyle = rgbStr(rgb, clamp(alpha * 0.72, 0, 1));
    src.ctx.lineWidth = bwLine * 1.9;
    src.ctx.beginPath();
    src.ctx.moveTo(x1 * sx, y1 * sy);
    src.ctx.lineTo(x2 * sx, y2 * sy);
    src.ctx.stroke();

    src.ctx.strokeStyle = rgbStr(mixRgb(rgb, [255, 255, 255], 0.55), clamp(alpha, 0, 1));
    src.ctx.lineWidth = Math.max(0.8, bwLine * 0.75);
    src.ctx.stroke();
    src.ctx.restore();
    dirty = true;
  }

  function addStreak(x, y, w, h, color, alpha = 1) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(w > 0) || !(h > 0) || !(alpha > 0.005)) return;
    const sprite = getGlowSprite(color, 64);
    if (!sprite) return;
    const bx = (x - w * 0.5) * sx;
    const by = (y - h * 0.5) * sy;
    const rw = Math.max(3, w * sx);
    const rh = Math.max(3, h * sy);

    src.ctx.globalCompositeOperation = 'lighter';
    src.ctx.globalAlpha = clamp(alpha, 0, 1);
    src.ctx.drawImage(sprite, bx, by, rw, rh);
    dirty = true;
  }

  function composite(targetCtx, intensity = 0.85, anchor=null) {
    if (!dirty || !targetCtx || typeof targetCtx.drawImage !== 'function') return;
    const power = clamp(Number.isFinite(intensity) ? intensity : 0.85, 0, 1.5);
    if (power <= 0.005) return;

    const bctx = blur.ctx;
    bctx.save();
    bctx.globalCompositeOperation = 'source-over';
    bctx.globalAlpha = 1;
    bctx.clearRect(0, 0, bw, bh);

    if (hasFilter) {
      // Dual-pass optical bloom: tight creamy core + wide atmospheric scatter halo
      bctx.filter = 'blur(2.6px)';
      bctx.drawImage(src.canvas, 0, 0);
      bctx.globalCompositeOperation = 'lighter';
      bctx.globalAlpha = 0.52;
      bctx.filter = 'blur(6.5px)';
      bctx.drawImage(src.canvas, 0, 0);
      bctx.filter = 'none';
    } else {
      // Fast 9-tap separable-style fallback blur
      bctx.globalCompositeOperation = 'lighter';
      bctx.globalAlpha = 0.34;
      bctx.drawImage(src.canvas, 0, 0);
      bctx.globalAlpha = 0.16;
      bctx.drawImage(src.canvas, -2, 0);
      bctx.drawImage(src.canvas, 2, 0);
      bctx.drawImage(src.canvas, 0, -2);
      bctx.drawImage(src.canvas, 0, 2);
      bctx.globalAlpha = 0.10;
      bctx.drawImage(src.canvas, -1.6, -1.6);
      bctx.drawImage(src.canvas, 1.6, -1.6);
      bctx.drawImage(src.canvas, -1.6, 1.6);
      bctx.drawImage(src.canvas, 1.6, 1.6);
    }
    bctx.restore();

    // The combat layer remains untouched. Expose a small window in the
    // quarter-resolution halo so a concentrating enemy retains its colours
    // through the brightest fire pools and the tip of a sustained volley.
    if (anchor?.size && typeof bctx.createRadialGradient==='function') {
      const x=anchor.x*sx;
      const y=(anchor.y-anchor.size.height*.59*anchor.scale)*sy;
      const r=Math.max(3,Math.max(anchor.size.height,anchor.size.width)*.96*anchor.scale*sx);
      const mask=bctx.createRadialGradient(x,y,0,x,y,r);
      mask.addColorStop(0,'rgba(0,0,0,.92)');
      mask.addColorStop(.53,'rgba(0,0,0,.78)');
      mask.addColorStop(1,'rgba(0,0,0,0)');
      bctx.save();
      bctx.globalCompositeOperation='destination-out';
      bctx.globalAlpha=1;
      bctx.fillStyle=mask;
      bctx.fillRect(x-r,y-r,r*2,r*2);
      bctx.restore();
    }

    // Composite bloom buffer onto main viewport using screen blend (filmic highlight roll-off)
    targetCtx.save();
    targetCtx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in targetCtx) targetCtx.imageSmoothingQuality = 'low';
    if ('globalCompositeOperation' in targetCtx) {
      targetCtx.globalCompositeOperation = 'screen';
    }
    targetCtx.globalAlpha = clamp(power, 0, 1);
    targetCtx.drawImage(blur.canvas, 0, 0, logicalW, logicalH);
    if (power > 0.72 && 'globalCompositeOperation' in targetCtx) {
      // Extra subtle additive sparkle punch for high-energy moments
      targetCtx.globalCompositeOperation = 'lighter';
      targetCtx.globalAlpha = clamp((power - 0.65) * 0.42, 0, 0.35);
      targetCtx.drawImage(src.canvas, 0, 0, logicalW, logicalH);
    }
    targetCtx.restore();
  }

  return {
    supported: true,
    width: bw,
    height: bh,
    logicalWidth: logicalW,
    logicalHeight: logicalH,
    canvas: blur.canvas,
    ctx: src.ctx,
    begin,
    addGlow,
    addBeam,
    addStreak,
    composite,
  };
}
