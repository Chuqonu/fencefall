/**
 * Fencefall — Canonical Pseudo-3D (2.5D) Elevated-Rampart Perspective Camera
 * & GTA 6 Vice-Noir × Cyberpunk 2077 Cohesive Biome Lighting Rig.
 *
 * Coordinate Convention (360×640 logical space):
 *   - Battlefield street plane: wy ∈ [-24 .. 512], wz = 0
 *       wy = -24 (spawn mist) -> sy ≈ 112 (horizonY)
 *       wy = 0   (far road)   -> sy = 118 (fieldTopY),  roadHalf = 72,  scale = 0.40
 *       wy = 512 (lower fence)-> sy = 478 (fenceBaseY), roadHalf = 196, scale = 1.08
 *   - Vertical fortress wall & elevated parapet lip: sy ∈ [478 .. 534]
 *       parapetTopY = 504 .. parapetBottomY = 534
 *   - Elevated rampart command deck: wy > 512
 *       wy = 560 (HERO_POS.y) -> sy = 574 (deckHeroY), scale = 1.18
 *       wy = 612 (back row)   -> sy = 617.33,          scale = 1.245
 *
 * Uses true pinhole reciprocal foreshortening (`1 / Z`) so straight road lanes
 * project to straight converging lines and `unprojectScreen` is the exact
 * analytical inverse of `projectPoint(wx, wy, 0)`.
 */
import { ARENA, HERO_POS, clamp } from '../shared.js';
import { CHAPTERS, getChapterForStage } from '../data/expeditions.js';

export const CAMERA_3D = Object.freeze({
  width: ARENA.width,          // 360
  height: ARENA.height,        // 640
  vanishX: 180,
  horizonY: 112,
  fieldTopY: 118,              // screen Y for worldY = 0
  fenceBaseY: 478,             // screen Y for worldY = 512, wz = 0
  parapetTopY: 504,            // elevated wall battlement lip top
  parapetBottomY: 534,         // elevated wall battlement lip bottom / deck start
  deckHeroY: 574,              // elevated rampart platform where Hero stands
  roadHalfTop: 72,             // half-width of road at wy = 0
  roadHalfBottom: 196,         // half-width of road at wy = 512
  scaleNear: 1.08,             // sprite scale at wy = 512
  scaleFar: 0.40,              // sprite scale at wy = 0
  heroElevationZ: 74,          // Hero elevated firing muzzle Z height above street
  // Canonical derived geometry constants
  worldFenceY: ARENA.fenceY,   // 512
  worldMinY: -24,              // spawn horizon floor
  zScale: 0.85,                // vertical screen lift multiplier: sy -= wz * scale * zScale
  deckScale: 1.18,             // foreground rampart deck scale at deckHeroY
  perspRatio: 2.7,             // true pinhole Z_far / Z_near (1.08 / 0.40 = 2.7)
});

const HALF_W = CAMERA_3D.width * 0.5;                                    // 180
const FIELD_SPAN_Y = CAMERA_3D.fenceBaseY - CAMERA_3D.fieldTopY;         // 360
const ROAD_HALF_SPAN = CAMERA_3D.roadHalfBottom - CAMERA_3D.roadHalfTop; // 124
const SCALE_SPAN = CAMERA_3D.scaleNear - CAMERA_3D.scaleFar;             // 0.68
const PERSP_R = CAMERA_3D.perspRatio;                                    // 2.7
const PERSP_R_M1 = PERSP_R - 1;                                          // 1.7
const DECK_WORLD_SPAN = CAMERA_3D.height - CAMERA_3D.worldFenceY;        // 128
const DECK_SLOPE = (CAMERA_3D.deckHeroY - CAMERA_3D.parapetBottomY)
  / (HERO_POS.y - CAMERA_3D.worldFenceY);                                // 40 / 48 = 5/6

function rawPerspectiveT(wy) {
  const u = wy / CAMERA_3D.worldFenceY;
  const denom = PERSP_R - PERSP_R_M1 * u;
  if (denom <= 0.05) return 1;
  return u / denom;
}

const MIN_T_RAW = rawPerspectiveT(CAMERA_3D.worldMinY);
const MIN_SCREEN_Y = CAMERA_3D.fieldTopY + MIN_T_RAW * FIELD_SPAN_Y; // ~111.93 ≈ horizonY

/**
 * Normalized nonlinear perspective depth in [0..1] for wy ∈ [-24..512].
 * Matches true 3D pinhole foreshortening (objects accelerate visually as wy -> 512).
 */
export function depthT(wy) {
  if (!Number.isFinite(wy)) return 0;
  if (wy <= 0) return 0;
  if (wy >= CAMERA_3D.worldFenceY) return 1;
  return clamp(rawPerspectiveT(wy), 0, 1);
}

/**
 * Unclamped perspective depth parameter allowing smooth emergence from wy ∈ [-24..0).
 */
export function rawDepthT(wy) {
  if (!Number.isFinite(wy)) return 0;
  const safeY = clamp(wy, CAMERA_3D.worldMinY, CAMERA_3D.worldFenceY);
  return rawPerspectiveT(safeY);
}

/**
 * Projects world coordinates (wx, wy, wz) into 2.5D screen space:
 * returns `{ sx, sy, scale, depth, fog, groundSy, onDeck }`.
 *
 * - wy <= 512: perspective boulevard converging toward vanishX as wy -> 0;
 *   wz > 0 lifts sy upward (`sy -= wz * scale * 0.85`).
 * - wy > 512: elevated foreground rampart deck (`deckHeroY` at wy = 560, scale ~1.18).
 */
export function projectPoint(wx, wy, wz = 0) {
  const x = Number.isFinite(wx) ? wx : CAMERA_3D.vanishX;
  const y = Number.isFinite(wy) ? wy : 0;
  const z = Number.isFinite(wz) ? wz : 0;

  if (y > CAMERA_3D.worldFenceY) {
    const deckDy = y - CAMERA_3D.worldFenceY;
    const deckU = deckDy / DECK_WORLD_SPAN;
    const scale = 1.12 + 0.16 * clamp(deckU, 0, 1.25);
    const groundSy = CAMERA_3D.parapetBottomY + deckDy * DECK_SLOPE;
    const sy = groundSy - z * scale * CAMERA_3D.zScale;
    return {
      sx: x,
      sy,
      scale,
      depth: 1,
      fog: 0,
      groundSy,
      onDeck: true,
    };
  }

  const safeY = Math.max(CAMERA_3D.worldMinY, y);
  const tRaw = rawPerspectiveT(safeY);
  const depth = clamp(tRaw, 0, 1);
  const roadHalf = CAMERA_3D.roadHalfTop + ROAD_HALF_SPAN * tRaw;
  const scale = Math.max(0.28, CAMERA_3D.scaleFar + SCALE_SPAN * tRaw);
  const nx = (x - CAMERA_3D.vanishX) / HALF_W;
  const sx = CAMERA_3D.vanishX + nx * roadHalf;
  const groundSy = CAMERA_3D.fieldTopY + tRaw * FIELD_SPAN_Y;
  const sy = groundSy - z * scale * CAMERA_3D.zScale;
  const fog = clamp(Math.pow(1 - depth, 1.8), 0, 1);

  return {
    sx,
    sy,
    scale,
    depth,
    fog,
    groundSy,
    onDeck: false,
  };
}

/**
 * Exact analytical inverse of `projectPoint(wx, wy, 0)` for `sy <= CAMERA_3D.fenceBaseY`
 * and clean inverse / pass-through on the elevated rampart deck.
 * Returns `{ wx, wy, x, y, onDeck }`.
 */
export function unprojectScreen(sx, sy) {
  const x = Number.isFinite(sx) ? sx : CAMERA_3D.vanishX;
  const y = Number.isFinite(sy) ? sy : CAMERA_3D.fenceBaseY;

  if (y <= CAMERA_3D.fenceBaseY) {
    const clampedSy = Math.max(MIN_SCREEN_Y, y);
    const tRaw = (clampedSy - CAMERA_3D.fieldTopY) / FIELD_SPAN_Y;
    const denom = 1 + PERSP_R_M1 * tRaw;
    const u = denom > 0.02 ? (PERSP_R * tRaw) / denom : 0;
    const wy = u * CAMERA_3D.worldFenceY;
    const roadHalf = Math.max(12, CAMERA_3D.roadHalfTop + ROAD_HALF_SPAN * tRaw);
    const wx = CAMERA_3D.vanishX + ((x - CAMERA_3D.vanishX) / roadHalf) * HALF_W;
    return { wx, wy, x: wx, y: wy, onDeck: false };
  }

  // Lower fortress wall face between street fence base and parapet lip
  if (y <= CAMERA_3D.parapetTopY) {
    const wx = CAMERA_3D.vanishX + ((x - CAMERA_3D.vanishX) / CAMERA_3D.roadHalfBottom) * HALF_W;
    const wy = CAMERA_3D.worldFenceY;
    return { wx, wy, x: wx, y: wy, onDeck: false };
  }

  // Parapet lip transition band
  if (y < CAMERA_3D.parapetBottomY) {
    const frac = (y - CAMERA_3D.parapetTopY) / Math.max(1, CAMERA_3D.parapetBottomY - CAMERA_3D.parapetTopY);
    const wy = CAMERA_3D.worldFenceY + frac * 0.5;
    return { wx: x, wy, x, y: wy, onDeck: true };
  }

  // Elevated rampart deck (exact inverse of deck projection)
  const wy = CAMERA_3D.worldFenceY + (y - CAMERA_3D.parapetBottomY) / DECK_SLOPE;
  return { wx: x, wy, x, y: wy, onDeck: true };
}

/**
 * Road edge metrics at a given world Y coordinate.
 * Returns `{ left, right, width, halfWidth, center, sy, wy, scale, depth, fog }`.
 */
export function roadEdgesAtWorldY(wy) {
  const safeY = clamp(Number.isFinite(wy) ? wy : 0, CAMERA_3D.worldMinY, CAMERA_3D.worldFenceY);
  const tRaw = rawPerspectiveT(safeY);
  const depth = clamp(tRaw, 0, 1);
  const halfWidth = CAMERA_3D.roadHalfTop + ROAD_HALF_SPAN * tRaw;
  const scale = Math.max(0.28, CAMERA_3D.scaleFar + SCALE_SPAN * tRaw);
  const sy = CAMERA_3D.fieldTopY + tRaw * FIELD_SPAN_Y;
  const fog = clamp(Math.pow(1 - depth, 1.8), 0, 1);
  return {
    left: CAMERA_3D.vanishX - halfWidth,
    right: CAMERA_3D.vanishX + halfWidth,
    width: halfWidth * 2,
    halfWidth,
    center: CAMERA_3D.vanishX,
    sy,
    wy: safeY,
    scale,
    depth,
    fog,
  };
}

/**
 * Road edge metrics at a given screen Y coordinate (`horizonY .. parapetBottomY`).
 * Returns `{ left, right, width, halfWidth, center, sy, wy, scale, depth, fog }`.
 */
export function roadEdgesAtScreenY(sy) {
  const y = Number.isFinite(sy) ? sy : CAMERA_3D.fieldTopY;
  const clampedSy = clamp(y, MIN_SCREEN_Y, CAMERA_3D.parapetBottomY);
  const tRaw = (clampedSy - CAMERA_3D.fieldTopY) / FIELD_SPAN_Y;
  const depth = clamp(tRaw, 0, 1);
  const halfWidth = Math.max(12, CAMERA_3D.roadHalfTop + ROAD_HALF_SPAN * tRaw);
  const scale = Math.max(0.25, CAMERA_3D.scaleFar + SCALE_SPAN * tRaw);
  const denom = 1 + PERSP_R_M1 * tRaw;
  const u = denom > 0.02 ? (PERSP_R * tRaw) / denom : 0;
  const wy = clamp(u * CAMERA_3D.worldFenceY, CAMERA_3D.worldMinY, CAMERA_3D.worldFenceY);
  const fog = clamp(Math.pow(1 - depth, 1.8), 0, 1);
  return {
    left: CAMERA_3D.vanishX - halfWidth,
    right: CAMERA_3D.vanishX + halfWidth,
    width: halfWidth * 2,
    halfWidth,
    center: CAMERA_3D.vanishX,
    sy: clampedSy,
    wy,
    scale,
    depth,
    fog,
  };
}

/**
 * Perspective-foreshortened ground-plane span (for shadows, puddles, AoE rings, craters).
 * Returns `{ sx, sy, rx, ry, width, height, scale, depth, fog, squash }`.
 */
export function projectSpan(wx, wy, halfW, halfH = halfW, wz = 0) {
  const p = projectPoint(wx, wy, wz);
  const hw = Math.abs(Number.isFinite(halfW) ? halfW : 0);
  const hh = Math.abs(Number.isFinite(halfH) ? halfH : hw);

  if (p.onDeck) {
    const squash = 0.56;
    const rx = hw * p.scale;
    const ry = hh * p.scale * squash;
    return {
      sx: p.sx,
      sy: p.sy,
      rx,
      ry,
      width: rx * 2,
      height: ry * 2,
      scale: p.scale,
      depth: p.depth,
      fog: p.fog,
      squash,
    };
  }

  const safeY = Math.max(CAMERA_3D.worldMinY, Number.isFinite(wy) ? wy : 0);
  const tRaw = rawPerspectiveT(safeY);
  const roadHalf = CAMERA_3D.roadHalfTop + ROAD_HALF_SPAN * tRaw;
  const worldXScale = roadHalf / HALF_W;
  const squash = 0.38 + 0.20 * p.depth;
  const rx = hw * worldXScale;
  const ry = hh * worldXScale * squash;
  return {
    sx: p.sx,
    sy: p.sy,
    rx,
    ry,
    width: rx * 2,
    height: ry * 2,
    scale: p.scale,
    depth: p.depth,
    fog: p.fog,
    squash,
  };
}

/**
 * Computes the projected screen-space angle of a 3D velocity vector (vx, vy, vz)
 * at world point (wx, wy, wz), so tracers/spears/vehicles align with perspective lines.
 */
export function projectVelocityAngle(wx, wy, vx, vy, wz = 0, vz = 0) {
  const speed = Math.hypot(vx || 0, vy || 0);
  if (!(speed > 1e-4)) return -Math.PI / 2;
  const step = 6 / speed;
  const p0 = projectPoint(wx, wy, wz);
  const p1 = projectPoint(wx + vx * step, wy + vy * step, wz + vz * step);
  const dx = p1.sx - p0.sx;
  const dy = p1.sy - p0.sy;
  if (dx === 0 && dy === 0) return Math.atan2(vy, vx);
  return Math.atan2(dy, dx);
}

// =========================================================================
// COLOR UTILITIES (`lerpColor`, `rgba`)
// =========================================================================
function parseRgb(input) {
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
  return [255, 255, 255];
}

function toHex(r, g, b) {
  const hr = clamp(Math.round(r), 0, 255).toString(16).padStart(2, '0');
  const hg = clamp(Math.round(g), 0, 255).toString(16).padStart(2, '0');
  const hb = clamp(Math.round(b), 0, 255).toString(16).padStart(2, '0');
  return `#${hr}${hg}${hb}`;
}

/**
 * Linearly interpolates between two hex/rgb colors by t ∈ [0..1]. Returns `#rrggbb`.
 */
export function lerpColor(colorA, colorB, t) {
  const k = clamp(Number.isFinite(t) ? t : 0, 0, 1);
  const [r1, g1, b1] = parseRgb(colorA);
  const [r2, g2, b2] = parseRgb(colorB);
  return toHex(r1 + (r2 - r1) * k, g1 + (g2 - g1) * k, b1 + (b2 - b1) * k);
}

/**
 * Formats any hex/rgb color with an alpha value into `rgba(r, g, b, a)`.
 */
export function rgba(color, alpha = 1) {
  const [r, g, b] = parseRgb(color);
  const a = clamp(Number.isFinite(alpha) ? alpha : 1, 0, 1);
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

// =========================================================================
// GTA 6 VICE-NOIR × CYBERPUNK 2077 BIOME LIGHTING RIG (ALL 20 CHAPTERS)
// =========================================================================
function makeRig(chapter, biome, cfg) {
  return Object.freeze({
    chapter,
    biome,
    ...cfg,
    fogRgb: Object.freeze(parseRgb(cfg.fogColor)),
    neonPrimaryRgb: Object.freeze(parseRgb(cfg.neonPrimary)),
    neonSecondaryRgb: Object.freeze(parseRgb(cfg.neonSecondary)),
    keyLightRgb: Object.freeze(parseRgb(cfg.keyLight)),
    rimRgb: Object.freeze(parseRgb(cfg.rimColor)),
  });
}

export const BIOME_LIGHTING = Object.freeze({
  wasteland: makeRig(1, 'wasteland', {
    skyTop: '#080c1a', skyMid: '#1a1f36', skyHorizon: '#522938',
    fogColor: '#3a2636', keyLight: '#ffb85c', neonPrimary: '#38f2ff', neonSecondary: '#ff4f7a',
    rimColor: '#56e8ff', ambientDark: '#070a12', roadTint: '#1a202c', puddleSky: '#ff6d88',
    searchlight: '#ffda9e', weather: 'rain', vignetteColor: '#05060d', exposure: 1.04,
  }),
  harbor: makeRig(2, 'harbor', {
    skyTop: '#050d1c', skyMid: '#0c2238', skyHorizon: '#1c4d66',
    fogColor: '#173d54', keyLight: '#82e4ff', neonPrimary: '#34f2ff', neonSecondary: '#ff9638',
    rimColor: '#48f0ff', ambientDark: '#050a14', roadTint: '#14202c', puddleSky: '#3ee8ff',
    searchlight: '#b4f2ff', weather: 'rain', vignetteColor: '#040810', exposure: 1.02,
  }),
  tundra: makeRig(3, 'tundra', {
    skyTop: '#061124', skyMid: '#102846', skyHorizon: '#285a7c',
    fogColor: '#204868', keyLight: '#bceeff', neonPrimary: '#78f4ff', neonSecondary: '#b26eff',
    rimColor: '#8cf6ff', ambientDark: '#060c18', roadTint: '#182838', puddleSky: '#86e8ff',
    searchlight: '#d0f8ff', weather: 'snow', vignetteColor: '#040a16', exposure: 1.06,
  }),
  industrial: makeRig(4, 'industrial', {
    skyTop: '#100a0d', skyMid: '#261718', skyHorizon: '#58291c',
    fogColor: '#3f211b', keyLight: '#ff9442', neonPrimary: '#ff8a34', neonSecondary: '#38e2ff',
    rimColor: '#ffa64c', ambientDark: '#0c0708', roadTint: '#201b1c', puddleSky: '#ff8838',
    searchlight: '#ffd28e', weather: 'embers', vignetteColor: '#0a0506', exposure: 1.05,
  }),
  canyon: makeRig(5, 'canyon', {
    skyTop: '#140910', skyMid: '#341622', skyHorizon: '#6e2e24',
    fogColor: '#502522', keyLight: '#ff784c', neonPrimary: '#ff5e42', neonSecondary: '#2ef2e0',
    rimColor: '#ff8858', ambientDark: '#10070a', roadTint: '#261a1c', puddleSky: '#ff6c52',
    searchlight: '#ffcca0', weather: 'neon_mist', vignetteColor: '#0c0508', exposure: 1.05,
  }),
  shadow_factory: makeRig(6, 'shadow_factory', {
    skyTop: '#080516', skyMid: '#180f32', skyHorizon: '#3c1e60',
    fogColor: '#2c184a', keyLight: '#c88aff', neonPrimary: '#bd6eff', neonSecondary: '#34f6ff',
    rimColor: '#cc82ff', ambientDark: '#070410', roadTint: '#1a1529', puddleSky: '#c074ff',
    searchlight: '#e2ccff', weather: 'rain', vignetteColor: '#06030e', exposure: 1.05,
  }),
  scorched: makeRig(7, 'scorched', {
    skyTop: '#140506', skyMid: '#38100d', skyHorizon: '#762214',
    fogColor: '#521912', keyLight: '#ff6832', neonPrimary: '#ff4e24', neonSecondary: '#ffd44c',
    rimColor: '#ff743c', ambientDark: '#100404', roadTint: '#241412', puddleSky: '#ff5a28',
    searchlight: '#ffb878', weather: 'embers', vignetteColor: '#0e0303', exposure: 1.08,
  }),
  storm_tower: makeRig(8, 'storm_tower', {
    skyTop: '#050b1c', skyMid: '#0e1d3e', skyHorizon: '#223e6a',
    fogColor: '#1b3256', keyLight: '#ffe85c', neonPrimary: '#ffe44a', neonSecondary: '#44e8ff',
    rimColor: '#ffe96e', ambientDark: '#040814', roadTint: '#141d2e', puddleSky: '#68dcff',
    searchlight: '#fff4a8', weather: 'storm', vignetteColor: '#030610', exposure: 1.06,
  }),
  frost_citadel: makeRig(9, 'frost_citadel', {
    skyTop: '#050e22', skyMid: '#0e2444', skyHorizon: '#22507a',
    fogColor: '#1b4166', keyLight: '#7ce8ff', neonPrimary: '#5ce4ff', neonSecondary: '#e462ff',
    rimColor: '#78eeff', ambientDark: '#040a18', roadTint: '#152436', puddleSky: '#6ee6ff',
    searchlight: '#ccf6ff', weather: 'snow', vignetteColor: '#040814', exposure: 1.05,
  }),
  chaos_front: makeRig(10, 'chaos_front', {
    skyTop: '#12051e', skyMid: '#2a0d3e', skyHorizon: '#5e1a6e',
    fogColor: '#441654', keyLight: '#ff5ce8', neonPrimary: '#ff3ce0', neonSecondary: '#36fff0',
    rimColor: '#ff66ea', ambientDark: '#0d0414', roadTint: '#20112a', puddleSky: '#ff4ce0',
    searchlight: '#ffc4f8', weather: 'spores', vignetteColor: '#0b0312', exposure: 1.08,
  }),
  polar_zone: makeRig(11, 'polar_zone', {
    skyTop: '#040c1b', skyMid: '#0a1f38', skyHorizon: '#184860',
    fogColor: '#153b52', keyLight: '#76ffe0', neonPrimary: '#52ffd8', neonSecondary: '#66dcff',
    rimColor: '#68ffe2', ambientDark: '#030914', roadTint: '#122232', puddleSky: '#58ffe0',
    searchlight: '#c2fff4', weather: 'aurora', vignetteColor: '#030812', exposure: 1.06,
  }),
  magma_abyss: makeRig(12, 'magma_abyss', {
    skyTop: '#180505', skyMid: '#3c0d09', skyHorizon: '#802010',
    fogColor: '#581910', keyLight: '#ff7e32', neonPrimary: '#ff6220', neonSecondary: '#ffd048',
    rimColor: '#ff8a3c', ambientDark: '#120404', roadTint: '#241210', puddleSky: '#ff6c24',
    searchlight: '#ffc476', weather: 'embers', vignetteColor: '#100303', exposure: 1.10,
  }),
  mech_graveyard: makeRig(13, 'mech_graveyard', {
    skyTop: '#090d14', skyMid: '#171f2c', skyHorizon: '#303e4e',
    fogColor: '#24313e', keyLight: '#a6e4ff', neonPrimary: '#72e8ff', neonSecondary: '#ffa248',
    rimColor: '#8eeeff', ambientDark: '#070a10', roadTint: '#1a2028', puddleSky: '#7ce0ff',
    searchlight: '#d2eefc', weather: 'rain', vignetteColor: '#06080e', exposure: 1.02,
  }),
  plague_city: makeRig(14, 'plague_city', {
    skyTop: '#06110a', skyMid: '#0f2816', skyHorizon: '#234e28',
    fogColor: '#1b3e22', keyLight: '#96ff64', neonPrimary: '#7cff48', neonSecondary: '#ffe048',
    rimColor: '#92ff5e', ambientDark: '#050c07', roadTint: '#152218', puddleSky: '#82ff52',
    searchlight: '#d8ffae', weather: 'spores', vignetteColor: '#040a06', exposure: 1.05,
  }),
  void_rift: makeRig(15, 'void_rift', {
    skyTop: '#080416', skyMid: '#180a36', skyHorizon: '#40186e',
    fogColor: '#2d124e', keyLight: '#d67eff', neonPrimary: '#c85cff', neonSecondary: '#ff3468',
    rimColor: '#d876ff', ambientDark: '#060312', roadTint: '#180f2a', puddleSky: '#cf66ff',
    searchlight: '#ecc4ff', weather: 'spores', vignetteColor: '#050210', exposure: 1.08,
  }),
  dark_abbey: makeRig(16, 'dark_abbey', {
    skyTop: '#0e0714', skyMid: '#24112c', skyHorizon: '#4e1f4c',
    fogColor: '#38183a', keyLight: '#ff84b6', neonPrimary: '#ff5c9c', neonSecondary: '#ffd068',
    rimColor: '#ff7cb0', ambientDark: '#0a0510', roadTint: '#1e1424', puddleSky: '#ff6aa4',
    searchlight: '#ffd8ea', weather: 'rain', vignetteColor: '#08040e', exposure: 1.04,
  }),
  sky_cliff: makeRig(17, 'sky_cliff', {
    skyTop: '#061228', skyMid: '#122f56', skyHorizon: '#2b6292',
    fogColor: '#224e78', keyLight: '#98e8ff', neonPrimary: '#62deff', neonSecondary: '#ff9666',
    rimColor: '#82e6ff', ambientDark: '#050d1c', roadTint: '#18283a', puddleSky: '#74e0ff',
    searchlight: '#daf6ff', weather: 'neon_mist', vignetteColor: '#040a16', exposure: 1.06,
  }),
  iron_throne: makeRig(18, 'iron_throne', {
    skyTop: '#0b0a10', skyMid: '#1c1a28', skyHorizon: '#3e3646',
    fogColor: '#2e293a', keyLight: '#ffd268', neonPrimary: '#ffc852', neonSecondary: '#74dcff',
    rimColor: '#ffd470', ambientDark: '#08070c', roadTint: '#1d1b26', puddleSky: '#ffcf64',
    searchlight: '#ffebb0', weather: 'embers', vignetteColor: '#07060a', exposure: 1.05,
  }),
  doomsday: makeRig(19, 'doomsday', {
    skyTop: '#180406', skyMid: '#420a0e', skyHorizon: '#8a1618',
    fogColor: '#601316', keyLight: '#ff5248', neonPrimary: '#ff3438', neonSecondary: '#ff9e32',
    rimColor: '#ff5a52', ambientDark: '#120304', roadTint: '#261012', puddleSky: '#ff3e40',
    searchlight: '#ff9e8a', weather: 'embers', vignetteColor: '#100203', exposure: 1.12,
  }),
  ruined_temple: makeRig(20, 'ruined_temple', {
    skyTop: '#0e0718', skyMid: '#241038', skyHorizon: '#522662',
    fogColor: '#3c1e4a', keyLight: '#ffdc68', neonPrimary: '#ffd452', neonSecondary: '#46f6e8',
    rimColor: '#ffe074', ambientDark: '#0a0512', roadTint: '#20152c', puddleSky: '#ffd862',
    searchlight: '#fff0b8', weather: 'aurora', vignetteColor: '#080410', exposure: 1.08,
  }),
});

export const CHAPTER_BIOMES = Object.freeze(CHAPTERS.map((ch) => ch.biome));

const BOSS_CACHE = new Map();

function applyBossShift(rig) {
  let shifted = BOSS_CACHE.get(rig.biome);
  if (shifted) return shifted;
  shifted = makeRig(rig.chapter, rig.biome, {
    ...rig,
    skyTop: lerpColor(rig.skyTop, '#1c040b', 0.62),
    skyMid: lerpColor(rig.skyMid, '#4a0c1c', 0.58),
    skyHorizon: lerpColor(rig.skyHorizon, '#921c2a', 0.56),
    fogColor: lerpColor(rig.fogColor, '#641624', 0.52),
    keyLight: lerpColor(rig.keyLight, '#ff5c4c', 0.45),
    rimColor: lerpColor(rig.rimColor, '#ff4868', 0.48),
    puddleSky: lerpColor(rig.puddleSky, '#ff3e5c', 0.52),
    searchlight: lerpColor(rig.searchlight, '#ff8e78', 0.45),
    exposure: Math.min(1.18, rig.exposure + 0.06),
  });
  BOSS_CACHE.set(rig.biome, shifted);
  return shifted;
}

function resolveBiomeKey(chapterOrBiomeOrState) {
  if (typeof chapterOrBiomeOrState === 'string') {
    if (BIOME_LIGHTING[chapterOrBiomeOrState]) return chapterOrBiomeOrState;
    const ch = getChapterForStage(chapterOrBiomeOrState);
    if (ch && BIOME_LIGHTING[ch.biome]) return ch.biome;
    return 'wasteland';
  }
  if (typeof chapterOrBiomeOrState === 'number' && Number.isFinite(chapterOrBiomeOrState)) {
    const idx = clamp(Math.floor(chapterOrBiomeOrState), 1, CHAPTER_BIOMES.length) - 1;
    return CHAPTER_BIOMES[idx] || 'wasteland';
  }
  if (chapterOrBiomeOrState && typeof chapterOrBiomeOrState === 'object') {
    const s = chapterOrBiomeOrState;
    if (typeof s.biome === 'string' && BIOME_LIGHTING[s.biome]) return s.biome;
    const stageRef = s.stageNum ?? s.stageNumber ?? s.stageId ?? s.expedition;
    if (stageRef != null) {
      const ch = getChapterForStage(stageRef);
      if (ch && BIOME_LIGHTING[ch.biome]) return ch.biome;
    }
    if (Number.isFinite(s.chapter)) {
      const idx = clamp(Math.floor(s.chapter), 1, CHAPTER_BIOMES.length) - 1;
      if (CHAPTER_BIOMES[idx]) return CHAPTER_BIOMES[idx];
    }
  }
  return 'wasteland';
}

/**
 * Resolves the GTA 6 Vice-Noir × Cyberpunk 2077 lighting rig for a chapter (1..20),
 * biome key, or run state object. Optional `isBoss` intensifies crimson/magenta mood.
 */
export function getBiomeLighting(chapterOrBiomeOrState = 1, isBoss = false) {
  const key = resolveBiomeKey(chapterOrBiomeOrState);
  const rig = BIOME_LIGHTING[key] || BIOME_LIGHTING.wasteland;
  return isBoss ? applyBossShift(rig) : rig;
}
