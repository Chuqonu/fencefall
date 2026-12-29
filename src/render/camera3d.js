/**
 * Fencefall — Canonical Pseudo-3D (2.5D) Elevated-Rampart Perspective Camera
 * & GTA 6 Vice-Noir × Cyberpunk 2077 Cohesive Biome Lighting Rig.
 *
 * Coordinate Convention (360×640 logical space):
 *   - Battlefield street plane: wy ∈ [-24 .. 512], wz = 0
 *       wy = -24 (spawn mist) -> sy ≈ 95  (horizonY = 96)
 *       wy = 0   (far road)   -> sy = 102 (fieldTopY),  roadHalf = 68,  scale = 0.38
 *       wy = 512 (lower fence)-> sy = 530 (fenceBaseY), roadHalf = 196, scale = 1.06
 *   - Compressed fortress wall & elevated parapet lip: sy ∈ [530 .. 564]
 *       parapetTopY = 546 .. parapetBottomY = 564
 *   - Elevated rampart command deck: wy > 512
 *       wy = 560 (HERO_POS.y) -> sy = 604 (deckHeroY), scale = 1.12
 *       wy = 612 (back row)   -> sy = 647.33,          scale = 1.185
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
  horizonY: 96,
  fieldTopY: 102,              // screen Y for worldY = 0
  fenceBaseY: 530,             // screen Y for worldY = 512, wz = 0 (428px road = ~67% of height)
  parapetTopY: 546,            // compressed elevated wall battlement lip top
  parapetBottomY: 564,         // compressed elevated wall battlement lip bottom / deck start
  deckHeroY: 604,              // elevated rampart platform where Hero stands
  roadHalfTop: 68,             // half-width of road at wy = 0
  roadHalfBottom: 196,         // half-width of road at wy = 512
  scaleNear: 1.06,             // sprite scale at wy = 512
  scaleFar: 0.38,              // sprite scale at wy = 0
  heroElevationZ: 74,          // Hero elevated firing muzzle Z height above street
  // Canonical derived geometry constants
  worldFenceY: ARENA.fenceY,   // 512
  worldMinY: -24,              // spawn horizon floor
  zScale: 0.85,                // vertical screen lift multiplier: sy -= wz * scale * zScale
  deckScale: 1.12,             // foreground rampart deck scale at deckHeroY
  perspRatio: 2.75,            // true pinhole Z_far / Z_near (1.06 / 0.38 ≈ 2.75)
});

const HALF_W = CAMERA_3D.width * 0.5;                                    // 180
const FIELD_SPAN_Y = CAMERA_3D.fenceBaseY - CAMERA_3D.fieldTopY;         // 428
const ROAD_HALF_SPAN = CAMERA_3D.roadHalfBottom - CAMERA_3D.roadHalfTop; // 128
const SCALE_SPAN = CAMERA_3D.scaleNear - CAMERA_3D.scaleFar;             // 0.68
const PERSP_R = CAMERA_3D.perspRatio;                                    // 2.75
const PERSP_R_M1 = PERSP_R - 1;                                          // 1.75
const DECK_WORLD_SPAN = CAMERA_3D.height - CAMERA_3D.worldFenceY;        // 128
const DECK_SLOPE = (CAMERA_3D.deckHeroY - CAMERA_3D.parapetBottomY)
  / (HERO_POS.y - CAMERA_3D.worldFenceY);                                // 40 / 48 = 5/6
const HERO_DECK_U = (HERO_POS.y - CAMERA_3D.worldFenceY) / DECK_WORLD_SPAN; // 48 / 128 = 0.375
const DECK_SCALE_SLOPE = (CAMERA_3D.deckScale - CAMERA_3D.scaleNear) / HERO_DECK_U; // 0.06 / 0.375 = 0.16

function rawPerspectiveT(wy) {
  const u = wy / CAMERA_3D.worldFenceY;
  const denom = PERSP_R - PERSP_R_M1 * u;
  if (denom <= 0.05) return 1;
  return u / denom;
}

const MIN_T_RAW = rawPerspectiveT(CAMERA_3D.worldMinY);
const MIN_SCREEN_Y = CAMERA_3D.fieldTopY + MIN_T_RAW * FIELD_SPAN_Y; // ~94.92 ≈ horizonY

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
 * - wy > 512: elevated foreground rampart deck (`deckHeroY` = 604 at wy = 560, scale = 1.12).
 */
export function projectPoint(wx, wy, wz = 0, approach = false) {
  const x = Number.isFinite(wx) ? wx : CAMERA_3D.vanishX;
  const y = Number.isFinite(wy) ? wy : 0;
  const z = Number.isFinite(wz) ? wz : 0;

  if (y > CAMERA_3D.worldFenceY) {
    const deckDy = y - CAMERA_3D.worldFenceY;
    const deckU = deckDy / DECK_WORLD_SPAN;
    const scale = CAMERA_3D.scaleNear + DECK_SCALE_SLOPE * clamp(deckU, 0, 1.25);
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

  const safeY = Math.max(approach ? -180 : CAMERA_3D.worldMinY, y);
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

/**
 * Computes subtle cinematic aim-follow micro-parallax offsets for the elevated
 * rampart deck, foreground weather, and distant skyline based on Hero screen aim.
 * Returns `{ x, y, rampartX, rampartY, skyX, skyY }` — strictly `{ 0, 0 }` when
 * aiming dead-center (`-Math.PI / 2`).
 */
export function cameraParallaxOffset(aimAngle = -Math.PI / 2, strength = 1) {
  if (!Number.isFinite(aimAngle)) {
    return { x: 0, y: 0, rampartX: 0, rampartY: 0, skyX: 0, skyY: 0 };
  }
  const k = clamp(Number.isFinite(strength) ? strength : 1, 0, 2);
  const lateral = clamp(Math.cos(aimAngle), -1, 1);
  // Subtle S-curve weighting keeps dead-center rock-steady while sweeping smoothly on flanks
  const easedLat = lateral * (0.72 + 0.28 * Math.abs(lateral));
  const pitchDown = clamp(Math.sin(aimAngle) + 1, 0, 1);
  const rampartX = -easedLat * 2.8 * k;
  const rampartY = pitchDown * 1.2 * k;
  const skyX = easedLat * 1.6 * k;
  const skyY = -pitchDown * 0.55 * k;
  return {
    x: rampartX,
    y: rampartY,
    rampartX,
    rampartY,
    skyX,
    skyY,
  };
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
// Per-chapter lighting, generated without material or texture allocation
// =========================================================================
function makeRig(chapter, biome, cfg) {
  const bloomTint = cfg.bloomTint || lerpColor(cfg.neonPrimary, cfg.keyLight, 0.35);
  return Object.freeze({
    chapter,
    biome,
    ...cfg,
    bloomTint,
    fogDensity: Number.isFinite(cfg.fogDensity) ? cfg.fogDensity : 1.0,
    fogRgb: Object.freeze(parseRgb(cfg.fogColor)),
    neonPrimaryRgb: Object.freeze(parseRgb(cfg.neonPrimary)),
    neonSecondaryRgb: Object.freeze(parseRgb(cfg.neonSecondary)),
    keyLightRgb: Object.freeze(parseRgb(cfg.keyLight)),
    rimRgb: Object.freeze(parseRgb(cfg.rimColor)),
    bloomTintRgb: Object.freeze(parseRgb(bloomTint)),
  });
}

export const BIOME_LIGHTING = Object.freeze({
  wasteland: makeRig(1, 'wasteland', {
    skyTop: '#050816', skyMid: '#151934', skyHorizon: '#62283e',
    fogColor: '#40243a', keyLight: '#ffbe62', neonPrimary: '#36f4ff', neonSecondary: '#ff3f7c',
    rimColor: '#48f0ff', ambientDark: '#04060d', roadTint: '#141926', puddleSky: '#ff5c86',
    searchlight: '#ffde9c', weather: 'rain', vignetteColor: '#03040a', exposure: 1.06,
    bloomTint: '#ff6488', fogDensity: 1.06,
  }),
  harbor: makeRig(2, 'harbor', {
    skyTop: '#030a18', skyMid: '#091e36', skyHorizon: '#1c5472',
    fogColor: '#163f5a', keyLight: '#7ce8ff', neonPrimary: '#2ef5ff', neonSecondary: '#ff8e36',
    rimColor: '#46f4ff', ambientDark: '#030710', roadTint: '#101b27', puddleSky: '#38ecff',
    searchlight: '#baf4ff', weather: 'rain', vignetteColor: '#02050c', exposure: 1.04,
    bloomTint: '#36eeff', fogDensity: 1.08,
  }),
  tundra: makeRig(3, 'tundra', {
    skyTop: '#040d20', skyMid: '#0d2342', skyHorizon: '#2a6288',
    fogColor: '#1e4b6e', keyLight: '#c4f2ff', neonPrimary: '#70f6ff', neonSecondary: '#bc6aff',
    rimColor: '#88f8ff', ambientDark: '#040914', roadTint: '#142232', puddleSky: '#80ecff',
    searchlight: '#d8faff', weather: 'snow', vignetteColor: '#030712', exposure: 1.07,
    bloomTint: '#78f2ff', fogDensity: 1.12,
  }),
  industrial: makeRig(4, 'industrial', {
    skyTop: '#0b060a', skyMid: '#221216', skyHorizon: '#682a1a',
    fogColor: '#451f18', keyLight: '#ff9840', neonPrimary: '#ff822c', neonSecondary: '#30e8ff',
    rimColor: '#ffaa4a', ambientDark: '#080406', roadTint: '#1a1518', puddleSky: '#ff7e30',
    searchlight: '#ffd890', weather: 'embers', vignetteColor: '#070305', exposure: 1.07,
    bloomTint: '#ff8834', fogDensity: 1.08,
  }),
  canyon: makeRig(5, 'canyon', {
    skyTop: '#0e060d', skyMid: '#2f1222', skyHorizon: '#7c2e22',
    fogColor: '#562422', keyLight: '#ff7e4a', neonPrimary: '#ff543c', neonSecondary: '#26f6e4',
    rimColor: '#ff8c56', ambientDark: '#0a0408', roadTint: '#201518', puddleSky: '#ff644c',
    searchlight: '#ffd2a2', weather: 'neon_mist', vignetteColor: '#080306', exposure: 1.06,
    bloomTint: '#ff6446', fogDensity: 1.05,
  }),
  shadow_factory: makeRig(6, 'shadow_factory', {
    skyTop: '#050312', skyMid: '#150b30', skyHorizon: '#441c6e',
    fogColor: '#301654', keyLight: '#ce8cff', neonPrimary: '#c268ff', neonSecondary: '#2ef8ff',
    rimColor: '#d284ff', ambientDark: '#04020c', roadTint: '#151024', puddleSky: '#c66eff',
    searchlight: '#e8d2ff', weather: 'rain', vignetteColor: '#04020a', exposure: 1.07,
    bloomTint: '#c872ff', fogDensity: 1.10,
  }),
  scorched: makeRig(7, 'scorched', {
    skyTop: '#0e0305', skyMid: '#340b0b', skyHorizon: '#882212',
    fogColor: '#5a1810', keyLight: '#ff6c2e', neonPrimary: '#ff481e', neonSecondary: '#ffdc48',
    rimColor: '#ff7a3a', ambientDark: '#0b0203', roadTint: '#1e100e', puddleSky: '#ff5624',
    searchlight: '#ffc07a', weather: 'embers', vignetteColor: '#090202', exposure: 1.10,
    bloomTint: '#ff5c26', fogDensity: 1.12,
  }),
  storm_tower: makeRig(8, 'storm_tower', {
    skyTop: '#030818', skyMid: '#0b183a', skyHorizon: '#224476',
    fogColor: '#1a345e', keyLight: '#ffee58', neonPrimary: '#ffe844', neonSecondary: '#3ceeff',
    rimColor: '#ffef6e', ambientDark: '#03050f', roadTint: '#101828', puddleSky: '#62e2ff',
    searchlight: '#fff8b0', weather: 'storm', vignetteColor: '#02040c', exposure: 1.08,
    bloomTint: '#6ae8ff', fogDensity: 1.14,
  }),
  frost_citadel: makeRig(9, 'frost_citadel', {
    skyTop: '#030a1c', skyMid: '#0b2042', skyHorizon: '#225888',
    fogColor: '#1a446e', keyLight: '#80ecff', neonPrimary: '#54e8ff', neonSecondary: '#ec5cff',
    rimColor: '#7cf2ff', ambientDark: '#030714', roadTint: '#111e30', puddleSky: '#68ecff',
    searchlight: '#d4f8ff', weather: 'snow', vignetteColor: '#020610', exposure: 1.06,
    bloomTint: '#62eaff', fogDensity: 1.10,
  }),
  chaos_front: makeRig(10, 'chaos_front', {
    skyTop: '#0c0318', skyMid: '#26093c', skyHorizon: '#6e187c',
    fogColor: '#4c145e', keyLight: '#ff56ee', neonPrimary: '#ff34e2', neonSecondary: '#2efff2',
    rimColor: '#ff66ee', ambientDark: '#090210', roadTint: '#1a0d24', puddleSky: '#ff44e4',
    searchlight: '#ffcaff', weather: 'spores', vignetteColor: '#08020d', exposure: 1.10,
    bloomTint: '#ff48e6', fogDensity: 1.12,
  }),
  polar_zone: makeRig(11, 'polar_zone', {
    skyTop: '#020916', skyMid: '#081b36', skyHorizon: '#16526c',
    fogColor: '#12405a', keyLight: '#76ffe4', neonPrimary: '#4affda', neonSecondary: '#62e0ff',
    rimColor: '#66ffe4', ambientDark: '#020610', roadTint: '#0e1d2c', puddleSky: '#52ffe2',
    searchlight: '#c8fff6', weather: 'aurora', vignetteColor: '#02060e', exposure: 1.07,
    bloomTint: '#50ffe0', fogDensity: 1.08,
  }),
  magma_abyss: makeRig(12, 'magma_abyss', {
    skyTop: '#120304', skyMid: '#3a0908', skyHorizon: '#90200e',
    fogColor: '#62180e', keyLight: '#ff802e', neonPrimary: '#ff5c1a', neonSecondary: '#ffd844',
    rimColor: '#ff903a', ambientDark: '#0c0203', roadTint: '#1e0e0c', puddleSky: '#ff6820',
    searchlight: '#ffca78', weather: 'embers', vignetteColor: '#0a0202', exposure: 1.12,
    bloomTint: '#ff6824', fogDensity: 1.14,
  }),
  mech_graveyard: makeRig(13, 'mech_graveyard', {
    skyTop: '#060910', skyMid: '#131b28', skyHorizon: '#324256',
    fogColor: '#243344', keyLight: '#ace8ff', neonPrimary: '#6cecff', neonSecondary: '#ffa442',
    rimColor: '#92f2ff', ambientDark: '#05070c', roadTint: '#151b23', puddleSky: '#78e4ff',
    searchlight: '#d8f2ff', weather: 'rain', vignetteColor: '#04060b', exposure: 1.04,
    bloomTint: '#78e8ff', fogDensity: 1.06,
  }),
  plague_city: makeRig(14, 'plague_city', {
    skyTop: '#040c08', skyMid: '#0c2414', skyHorizon: '#24582a',
    fogColor: '#1a4424', keyLight: '#9aff62', neonPrimary: '#7aff42', neonSecondary: '#ffe444',
    rimColor: '#94ff5e', ambientDark: '#030805', roadTint: '#111d14', puddleSky: '#80ff4e',
    searchlight: '#dcffb2', weather: 'spores', vignetteColor: '#030704', exposure: 1.06,
    bloomTint: '#84ff4e', fogDensity: 1.12,
  }),
  void_rift: makeRig(15, 'void_rift', {
    skyTop: '#050212', skyMid: '#150834', skyHorizon: '#48167c',
    fogColor: '#32105a', keyLight: '#dc7cff', neonPrimary: '#cc54ff', neonSecondary: '#ff2e6a',
    rimColor: '#de78ff', ambientDark: '#04020d', roadTint: '#140b24', puddleSky: '#d460ff',
    searchlight: '#f0c8ff', weather: 'spores', vignetteColor: '#03010b', exposure: 1.10,
    bloomTint: '#d45eff', fogDensity: 1.14,
  }),
  dark_abbey: makeRig(16, 'dark_abbey', {
    skyTop: '#0a0410', skyMid: '#200d2a', skyHorizon: '#581e54',
    fogColor: '#3e1642', keyLight: '#ff86ba', neonPrimary: '#ff549c', neonSecondary: '#ffd666',
    rimColor: '#ff7eb4', ambientDark: '#07030c', roadTint: '#181020', puddleSky: '#ff64a6',
    searchlight: '#ffdcee', weather: 'rain', vignetteColor: '#05020a', exposure: 1.06,
    bloomTint: '#ff62a4', fogDensity: 1.08,
  }),
  sky_cliff: makeRig(17, 'sky_cliff', {
    skyTop: '#040d22', skyMid: '#0f2b54', skyHorizon: '#2e6ca0',
    fogColor: '#225484', keyLight: '#9eecff', neonPrimary: '#5ce2ff', neonSecondary: '#ff9662',
    rimColor: '#86ecff', ambientDark: '#030916', roadTint: '#142234', puddleSky: '#72e4ff',
    searchlight: '#e0f8ff', weather: 'neon_mist', vignetteColor: '#020712', exposure: 1.07,
    bloomTint: '#6ce4ff', fogDensity: 1.06,
  }),
  iron_throne: makeRig(18, 'iron_throne', {
    skyTop: '#07060c', skyMid: '#181524', skyHorizon: '#44384e',
    fogColor: '#30293e', keyLight: '#ffd864', neonPrimary: '#ffca4c', neonSecondary: '#6ee0ff',
    rimColor: '#ffda72', ambientDark: '#050408', roadTint: '#171520', puddleSky: '#ffd25e',
    searchlight: '#fff0b8', weather: 'embers', vignetteColor: '#040407', exposure: 1.06,
    bloomTint: '#ffd05c', fogDensity: 1.06,
  }),
  doomsday: makeRig(19, 'doomsday', {
    skyTop: '#120204', skyMid: '#3c070c', skyHorizon: '#981418',
    fogColor: '#681116', keyLight: '#ff5044', neonPrimary: '#ff2e34', neonSecondary: '#ffa22e',
    rimColor: '#ff5c52', ambientDark: '#0c0203', roadTint: '#200c0e', puddleSky: '#ff3a3e',
    searchlight: '#ffa48c', weather: 'embers', vignetteColor: '#0a0102', exposure: 1.14,
    bloomTint: '#ff403c', fogDensity: 1.16,
  }),
  ruined_temple: makeRig(20, 'ruined_temple', {
    skyTop: '#0a0414', skyMid: '#200c36', skyHorizon: '#5e2470',
    fogColor: '#421c52', keyLight: '#ffe066', neonPrimary: '#ffd64c', neonSecondary: '#3ef8ea',
    rimColor: '#ffe678', ambientDark: '#07030e', roadTint: '#1a1026', puddleSky: '#ffdc5e',
    searchlight: '#fff4be', weather: 'aurora', vignetteColor: '#06020c', exposure: 1.09,
    bloomTint: '#ffda58', fogDensity: 1.08,
  }),
  convoy: makeRig(21, 'convoy', {
    skyTop: '#081626', skyMid: '#122938', skyHorizon: '#255675',
    fogColor: '#23364a', keyLight: '#ffcb79', neonPrimary: '#ffc960', neonSecondary: '#53cdff',
    rimColor: '#61deff', ambientDark: '#030917', roadTint: '#14202e', puddleSky: '#ffb349',
    searchlight: '#ffc85b', weather: 'rain', vignetteColor: '#060b16', exposure: 1.02,
    bloomTint: '#ffcc61', fogDensity: .95,
  }),
  tide: makeRig(22, 'tide', {
    skyTop: '#051427', skyMid: '#0b3041', skyHorizon: '#288588',
    fogColor: '#11515a', keyLight: '#a3f8f7', neonPrimary: '#67f4d5', neonSecondary: '#43a9ff',
    rimColor: '#79ffe2', ambientDark: '#020811', roadTint: '#0b202d', puddleSky: '#83fae8',
    searchlight: '#7fe7fc', weather: 'rain', vignetteColor: '#020913', exposure: 1.03,
    bloomTint: '#68faff', fogDensity: 1.16,
  }),
  relay: makeRig(23, 'relay', {
    skyTop: '#090c27', skyMid: '#201648', skyHorizon: '#624389',
    fogColor: '#321d53', keyLight: '#a4cfff', neonPrimary: '#d78fff', neonSecondary: '#68e5ff',
    rimColor: '#e879ff', ambientDark: '#080819', roadTint: '#1a1b32', puddleSky: '#ad51ee',
    searchlight: '#fbdaff', weather: 'aurora', vignetteColor: '#030314', exposure: 1.06,
    bloomTint: '#f176fb', fogDensity: .86,
  }),
  siege: makeRig(24, 'siege', {
    skyTop: '#0b1219', skyMid: '#202f29', skyHorizon: '#53604c',
    fogColor: '#343936', keyLight: '#faad79', neonPrimary: '#ffa36b', neonSecondary: '#b5f6ae',
    rimColor: '#ffc672', ambientDark: '#060e0b', roadTint: '#1c2321', puddleSky: '#91cf9f',
    searchlight: '#ffe0a2', weather: 'neon_mist', vignetteColor: '#040b09', exposure: 1.04,
    bloomTint: '#ffac60', fogDensity: .92,
  }),
  molten: makeRig(25, 'molten', {
    skyTop: '#1b0912', skyMid: '#35161c', skyHorizon: '#8a351b',
    fogColor: '#552526', keyLight: '#ffd057', neonPrimary: '#ffd057', neonSecondary: '#fa5931',
    rimColor: '#ffc35c', ambientDark: '#12070a', roadTint: '#241918', puddleSky: '#ff8839',
    searchlight: '#ffd56e', weather: 'embers', vignetteColor: '#110606', exposure: 1.07,
    bloomTint: '#ffa53c', fogDensity: 1.15,
  }),
  eclipse: makeRig(26, 'eclipse', {
    skyTop: '#050618', skyMid: '#17152e', skyHorizon: '#47396f',
    fogColor: '#332751', keyLight: '#dce5ff', neonPrimary: '#c3d6ff', neonSecondary: '#a064ff',
    rimColor: '#b4a2ff', ambientDark: '#060513', roadTint: '#18162c', puddleSky: '#b59dfc',
    searchlight: '#e2ccff', weather: 'spores', vignetteColor: '#050512', exposure: 1.04,
    bloomTint: '#bcbbff', fogDensity: 1.07,
  }),
  tether: makeRig(27, 'tether', {
    skyTop: '#071424', skyMid: '#193051', skyHorizon: '#716a7f',
    fogColor: '#293e56', keyLight: '#ffb876', neonPrimary: '#ff9954', neonSecondary: '#78b6f3',
    rimColor: '#deebff', ambientDark: '#0c1120', roadTint: '#27232e', puddleSky: '#ffac65',
    searchlight: '#ffc18a', weather: 'rain', vignetteColor: '#080a18', exposure: 1.05,
    bloomTint: '#ffa761', fogDensity: .93,
  }),
  beacon: makeRig(28, 'beacon', {
    skyTop: '#051c24', skyMid: '#0f3c48', skyHorizon: '#66b9b9',
    fogColor: '#195865', keyLight: '#ffdc95', neonPrimary: '#7df0dc', neonSecondary: '#fac66d',
    rimColor: '#bbf5ff', ambientDark: '#031414', roadTint: '#152730', puddleSky: '#6be3ec',
    searchlight: '#fff1bc', weather: 'neon_mist', vignetteColor: '#02141c', exposure: 1.03,
    bloomTint: '#83e9db', fogDensity: 1.13,
  }),
  rail: makeRig(29, 'rail', {
    skyTop: '#291c2a', skyMid: '#45252b', skyHorizon: '#bd6f49',
    fogColor: '#703934', keyLight: '#ffe3a5', neonPrimary: '#ff8e43', neonSecondary: '#84d7e6',
    rimColor: '#ffbf88', ambientDark: '#170d13', roadTint: '#301f23', puddleSky: '#e27844',
    searchlight: '#ffd36f', weather: 'embers', vignetteColor: '#160d10', exposure: 1.01,
    bloomTint: '#ff985a', fogDensity: 1.01,
  }),
  citadel: makeRig(30, 'citadel', {
    skyTop: '#153754', skyMid: '#4882a6', skyHorizon: '#f9d993',
    fogColor: '#588198', keyLight: '#ffe3a7', neonPrimary: '#ffe397', neonSecondary: '#70eef2',
    rimColor: '#e8fcff', ambientDark: '#111d31', roadTint: '#132b39', puddleSky: '#ffe0a3',
    searchlight: '#fff4db', weather: 'aurora', vignetteColor: '#091528', exposure: 1.01,
    bloomTint: '#fff1b7', fogDensity: .77,
  }),
  rescue: makeRig(31, 'rescue', {
    skyTop:'#10263a',skyMid:'#25505c',skyHorizon:'#6eaaa6',
    fogColor:'#487884',keyLight:'#ffdd9e',neonPrimary:'#ffc36e',neonSecondary:'#58ccd6',
    rimColor:'#a5eaf6',ambientDark:'#101e24',roadTint:'#19303b',puddleSky:'#c0dcc4',
    searchlight:'#ffcb73',weather:'rain',vignetteColor:'#0c1522',exposure:1.01,
    bloomTint:'#b8fff2',fogDensity:.87,
  }),
  refraction: makeRig(32, 'refraction', {
    skyTop:'#151a39',skyMid:'#292c5c',skyHorizon:'#8077bd',
    fogColor:'#393462',keyLight:'#e7d3ff',neonPrimary:'#86edff',neonSecondary:'#ef9fff',
    rimColor:'#afd8ff',ambientDark:'#101628',roadTint:'#22213b',puddleSky:'#9dc1f4',
    searchlight:'#eda5ff',weather:'aurora',vignetteColor:'#101222',exposure:1.03,
    bloomTint:'#a8ceff',fogDensity:.98,
  }),
  sluice: makeRig(33, 'sluice', {
    skyTop:'#0e2c3f',skyMid:'#185363',skyHorizon:'#87c4bf',
    fogColor:'#478791',keyLight:'#c5ecf5',neonPrimary:'#60ebf2',neonSecondary:'#ffd589',
    rimColor:'#6cfaff',ambientDark:'#0a202d',roadTint:'#183447',puddleSky:'#8ed8e0',
    searchlight:'#72e0ff',weather:'rain',vignetteColor:'#04182a',exposure:1.02,
    bloomTint:'#68ecff',fogDensity:.81,
  }),
  airlift: makeRig(34, 'airlift', {
    skyTop:'#1c1843',skyMid:'#3c4168',skyHorizon:'#dc9c78',
    fogColor:'#777495',keyLight:'#ffe2ad',neonPrimary:'#ffbc46',neonSecondary:'#86cbff',
    rimColor:'#ffde97',ambientDark:'#19172c',roadTint:'#26263e',puddleSky:'#dcac9e',
    searchlight:'#ffc45a',weather:'neon_mist',vignetteColor:'#13152c',exposure:1.02,
    bloomTint:'#ffe966',fogDensity:.85,
  }),
  salvage: makeRig(35, 'salvage', {
    skyTop:'#2b2436',skyMid:'#60343a',skyHorizon:'#c3844e',
    fogColor:'#8f5849',keyLight:'#ffdf9c',neonPrimary:'#ffc752',neonSecondary:'#65ddff',
    rimColor:'#ffd283',ambientDark:'#21181f',roadTint:'#332430',puddleSky:'#e49f65',
    searchlight:'#ffa364',weather:'embers',vignetteColor:'#1c1118',exposure:1.01,
    bloomTint:'#ffc45f',fogDensity:.96,
  }),
  fortress: makeRig(36, 'fortress', {
    skyTop:'#1b152f',skyMid:'#39263f',skyHorizon:'#ad5353',
    fogColor:'#753f58',keyLight:'#ffdcaf',neonPrimary:'#ff7856',neonSecondary:'#9fd7ff',
    rimColor:'#ff946b',ambientDark:'#191326',roadTint:'#231d31',puddleSky:'#d36967',
    searchlight:'#ff9173',weather:'rain',vignetteColor:'#120c1d',exposure:1.03,
    bloomTint:'#ff8869',fogDensity:.89,
  }),
});

export const CHAPTER_BIOMES = Object.freeze(CHAPTERS.map((ch) => ch.biome));

const BOSS_CACHE = new Map();

function applyBossShift(rig) {
  let shifted = BOSS_CACHE.get(rig.biome);
  if (shifted) return shifted;
  // Retain enough of the dawn and fog palettes to read each arena while
  // the boss takes the field. The foreground warning still uses red.
  const weight = rig.chapter >= 27 ? .46 : 1;
  shifted = makeRig(rig.chapter, rig.biome, {
    ...rig,
    skyTop: lerpColor(rig.skyTop, '#180209', 0.64 * weight),
    skyMid: lerpColor(rig.skyMid, '#4a091a', 0.60 * weight),
    skyHorizon: lerpColor(rig.skyHorizon, '#9e1828', 0.58 * weight),
    fogColor: lerpColor(rig.fogColor, '#6c1424', 0.54 * weight),
    keyLight: lerpColor(rig.keyLight, '#ff5848', 0.48 * weight),
    rimColor: lerpColor(rig.rimColor, '#ff4268', 0.50 * weight),
    puddleSky: lerpColor(rig.puddleSky, '#ff3858', 0.54 * weight),
    searchlight: lerpColor(rig.searchlight, '#ff8e78', 0.46 * weight),
    bloomTint: lerpColor(rig.bloomTint, '#ff3a5e', 0.56 * weight),
    fogDensity: Math.min(1.25, (rig.fogDensity || 1) + 0.08),
    exposure: Math.min(1.20, rig.exposure + 0.06),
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
