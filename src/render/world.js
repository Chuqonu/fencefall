/**
 * Fencefall — Pseudo-3D (2.5D) Elevated-Rampart Battlefield Environment
 * GTA 6 Vice-Noir × Cyberpunk 2077 Night City Edition (360×640 logical space).
 *
 * Architectural Layers:
 *   1. `drawWorld(ctx, state, opts)` — Distant & street-level backdrop below the Hero:
 *      - Dramatic twilight/neon sky gradients, volumetric under-lit clouds, stars/aurora
 *      - 3-layer mega-city & biome skyline with baked glowing window grids, pulsing
 *        aviation beacons, vertical holographic cyber-billboards, & flying AV light trails
 *      - Perspective wet-asphalt boulevard (cached 2× HD offscreen texture) with curbs,
 *        sidewalks, converging lane markings, tire tracks, grime, & neon-reflecting rain puddles
 *      - Flanking 3D perspective canyon architecture tailored to all 20 chapter biomes
 *        (buildings, highway overpasses, shipping containers, magma chasms, skyway clouds,
 *        cyber-gothic arches, streetlamps with volumetric light cones, palms & car wrecks)
 *      - Lower fortress trench, street-level kill-zone chevrons & sweeping searchlight cones
 *   2. `drawRampartForeground(ctx, state, opts)` — Elevated foreground drawn AFTER enemies,
 *      BEFORE the Hero & rampart defenders:
 *      - Street-level reinforced steel & glowing plasma/electric perimeter fence rails
 *      - Steep foreshortened brutalist concrete & titanium drop wall + deep cast drop shadow
 *        proving the Hero overlooks the zombie-filled street from high up on the city wall
 *      - Glowing hexagonal Aegis Wall Immunity barrier & stack badge
 *      - High beveled rampart parapet & battlement embrasures with dynamic damage cracks,
 *        wall-skill hardware (`reinforced_armor`, `electric_fence`, `deflect_ranged`), & muzzle bounce
 *      - Elevated high command deck with perspective steel plating, power conduits, flanking
 *        defense hardpoint bays, ammo crates, & glowing central Commander firing pad
 *
 * Simulation state is strictly read-only. Safe minimal-ctx fallback preserved for unit tests.
 */
import { ARENA, clamp } from '../shared.js';
import { CHAPTERS, getChapterForStage } from '../data/expeditions.js';
import {
  CAMERA_3D,
  projectPoint,
  projectSpan,
  roadEdgesAtWorldY,
  roadEdgesAtScreenY,
  getBiomeLighting,
  lerpColor,
  rgba,
} from './camera3d.js';

const W = CAMERA_3D.width;               // 360
const H = CAMERA_3D.height;              // 640
const VANISH_X = CAMERA_3D.vanishX;      // 180
const HORIZON_Y = CAMERA_3D.horizonY;    // 112
const FIELD_TOP_Y = CAMERA_3D.fieldTopY; // 118
const FENCE_BASE_Y = CAMERA_3D.fenceBaseY;       // 478
const PARAPET_TOP_Y = CAMERA_3D.parapetTopY;     // 504
const PARAPET_BOT_Y = CAMERA_3D.parapetBottomY;  // 534
const DECK_HERO_Y = CAMERA_3D.deckHeroY;         // 574
const FENCE_Y = ARENA.fenceY;            // 512

// =========================================================================
// DETERMINISTIC SEEDED NOISE & PRNG (ZERO Math.random JITTER)
// =========================================================================
function hashU32(n) {
  let x = (n | 0) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

function makeRng(seed) {
  let s = (seed | 0) || 1337;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFromString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || 'wasteland');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// =========================================================================
// 20 CHAPTER BIOME ARCHITECTURAL & ENVIRONMENTAL PROFILES
// =========================================================================
const BIOME_PROFILES = Object.freeze({
  wasteland: {
    skyline: 'vice_metro', flank: 'vice_canyon', roadStyle: 'highway',
    puddleDensity: 1.0, palms: true, avTraffic: true, streetLamps: true,
    billboards: ['VICE-01', 'OUTPOST', 'FUEL'], moon: 'crescent',
    curbColor: '#485664', curbHi: '#8ea2b4', stripeColor: '#f4c056',
    accent: '#d89b52',
  },
  harbor: {
    skyline: 'harbor_cranes', flank: 'harbor_dock', roadStyle: 'dockyard',
    puddleDensity: 1.25, palms: true, avTraffic: true, streetLamps: true,
    billboards: ['PIER-09', 'CARGO', 'PORT'], moon: 'crescent',
    curbColor: '#3a556a', curbHi: '#74acc8', stripeColor: '#66dcff',
    accent: '#62b2d8',
  },
  tundra: {
    skyline: 'arctic_peaks', flank: 'ice_bunker', roadStyle: 'icy',
    puddleDensity: 0.9, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['CRYO-3', 'SECTOR'], moon: 'crescent',
    curbColor: '#5c84a2', curbHi: '#bceaff', stripeColor: '#8ae8ff',
    accent: '#8de2ff',
  },
  industrial: {
    skyline: 'refinery', flank: 'foundry', roadStyle: 'grated',
    puddleDensity: 0.85, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['SMELT', 'FORGE-4', 'WARN'], moon: 'haze',
    curbColor: '#584840', curbHi: '#9e7c68', stripeColor: '#ff9d44',
    accent: '#e08b46',
  },
  canyon: {
    skyline: 'mesa_comms', flank: 'red_canyon', roadStyle: 'highway',
    puddleDensity: 0.7, palms: true, avTraffic: true, streetLamps: true,
    billboards: ['RIFT-05', 'NEXUS'], moon: 'crescent',
    curbColor: '#6d4438', curbHi: '#b4745c', stripeColor: '#ff8a54',
    accent: '#ef6e48',
  },
  shadow_factory: {
    skyline: 'arcology', flank: 'cyber_monolith', roadStyle: 'conduit',
    puddleDensity: 1.15, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['CORP', 'BLK-06', 'SYNTH'], moon: 'none',
    curbColor: '#483c66', curbHi: '#8a76be', stripeColor: '#be84ff',
    accent: '#a87dff',
  },
  scorched: {
    skyline: 'ruined_city', flank: 'inferno_ruins', roadStyle: 'lava_cracks',
    puddleDensity: 0.45, palms: false, avTraffic: false, streetLamps: false,
    billboards: ['DANGER', 'FALLOUT'], moon: 'blood',
    curbColor: '#5e2e24', curbHi: '#b45a3a', stripeColor: '#ff6e36',
    accent: '#ff5d2e',
  },
  storm_tower: {
    skyline: 'tesla_spires', flank: 'night_city', roadStyle: 'mirror_wet',
    puddleDensity: 1.4, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['VOLT-8', 'CYBER', 'NEXUS'], moon: 'none',
    curbColor: '#3f506c', curbHi: '#84a2cc', stripeColor: '#ffe458',
    accent: '#ffe14f',
  },
  frost_citadel: {
    skyline: 'frost_fortress', flank: 'ice_crystals', roadStyle: 'icy',
    puddleDensity: 1.0, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['CITADEL', 'ZERO-K'], moon: 'crescent',
    curbColor: '#4e7ea2', curbHi: '#a4e6ff', stripeColor: '#76e2ff',
    accent: '#63d8ff',
  },
  chaos_front: {
    skyline: 'void_obelisks', flank: 'rift_ruins', roadStyle: 'conduit',
    puddleDensity: 1.1, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['CHAOS', 'RIFT-X'], moon: 'rift',
    curbColor: '#5c3370', curbHi: '#be72e4', stripeColor: '#ff58e8',
    accent: '#e05cff',
  },
  polar_zone: {
    skyline: 'arctic_peaks', flank: 'ice_bunker', roadStyle: 'icy',
    puddleDensity: 1.05, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['POLAR', 'RADAR'], moon: 'aurora',
    curbColor: '#487692', curbHi: '#9ef0ff', stripeColor: '#66ffe0',
    accent: '#75e8ff',
  },
  magma_abyss: {
    skyline: 'volcanic_crags', flank: 'magma_chasm', roadStyle: 'lava_cracks',
    puddleDensity: 0.4, palms: false, avTraffic: false, streetLamps: false,
    billboards: ['CORE-12'], moon: 'blood',
    curbColor: '#662b1c', curbHi: '#d46634', stripeColor: '#ff7e32',
    accent: '#ff6e26',
  },
  mech_graveyard: {
    skyline: 'titan_hulls', flank: 'salvage_yard', roadStyle: 'grated',
    puddleDensity: 1.0, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['TITAN', 'SCRAP'], moon: 'crescent',
    curbColor: '#4e5b68', curbHi: '#96aab8', stripeColor: '#98d8f0',
    accent: '#b9c8d6',
  },
  plague_city: {
    skyline: 'quarantine_metro', flank: 'quarantine_blocks', roadStyle: 'toxic_wet',
    puddleDensity: 1.25, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['BIO-14', 'LOCKDN', 'HAZARD'], moon: 'haze',
    curbColor: '#3a5842', curbHi: '#7ab67c', stripeColor: '#86f258',
    accent: '#7ee058',
  },
  void_rift: {
    skyline: 'void_obelisks', flank: 'rift_ruins', roadStyle: 'conduit',
    puddleDensity: 1.2, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['VOID-15', 'OMEGA'], moon: 'rift',
    curbColor: '#503276', curbHi: '#b07cf4', stripeColor: '#ce68ff',
    accent: '#c06bff',
  },
  dark_abbey: {
    skyline: 'gothic_spires', flank: 'gothic_arches', roadStyle: 'cobble_wet',
    puddleDensity: 1.15, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['ABBEY', 'NOCTIS'], moon: 'crescent',
    curbColor: '#543c5e', curbHi: '#a87cb4', stripeColor: '#ff76ae',
    accent: '#d8769c',
  },
  sky_cliff: {
    skyline: 'cloud_towers', flank: 'skybridge', roadStyle: 'aero_deck',
    puddleDensity: 0.95, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['SKY-17', 'STRATO'], moon: 'crescent',
    curbColor: '#5a7896', curbHi: '#b4dcfa', stripeColor: '#76e0ff',
    accent: '#72d4ff',
  },
  iron_throne: {
    skyline: 'citadel_deco', flank: 'gilded_colonnade', roadStyle: 'runic',
    puddleDensity: 0.95, palms: false, avTraffic: true, streetLamps: true,
    billboards: ['THRONE', 'APEX-18'], moon: 'crescent',
    curbColor: '#5e564e', curbHi: '#d4b26e', stripeColor: '#ffd060',
    accent: '#f2b857',
  },
  doomsday: {
    skyline: 'ruined_city', flank: 'magma_chasm', roadStyle: 'lava_cracks',
    puddleDensity: 0.55, palms: false, avTraffic: false, streetLamps: false,
    billboards: ['ZERO-HR', 'ALERT'], moon: 'blood',
    curbColor: '#6c2420', curbHi: '#e05846', stripeColor: '#ff4e3c',
    accent: '#ff4838',
  },
  ruined_temple: {
    skyline: 'cyber_temple', flank: 'temple_pillars', roadStyle: 'runic',
    puddleDensity: 1.0, palms: false, avTraffic: false, streetLamps: true,
    billboards: ['SANCTM', 'FINALE'], moon: 'aurora',
    curbColor: '#6d5642', curbHi: '#ebc878', stripeColor: '#ffd65c',
    accent: '#ffcf54',
  },
});

const CHAPTER_BY_BIOME = Object.freeze(
  Object.fromEntries(CHAPTERS.map((ch) => [ch.biome, ch]))
);

// Static layout coordinates (world-space) for wet rain puddles & road details
const ROAD_PUDDLES = Object.freeze([
  { wx: 108, wy: 145, rx: 34, ry: 22, seed: 11 },
  { wx: 256, wy: 195, rx: 38, ry: 24, seed: 23 },
  { wx: 168, wy: 268, rx: 44, ry: 26, seed: 37 },
  { wx: 86,  wy: 332, rx: 34, ry: 22, seed: 53 },
  { wx: 274, wy: 368, rx: 40, ry: 26, seed: 71 },
  { wx: 148, wy: 428, rx: 46, ry: 25, seed: 89 },
  { wx: 242, wy: 458, rx: 38, ry: 20, seed: 107 },
]);

const ROAD_CRACKS_WORLD = Object.freeze([
  [[78, 128], [96, 154], [88, 182], [108, 204]],
  [[268, 172], [250, 198], [262, 228], [244, 248]],
  [[118, 266], [136, 286], [126, 314], [146, 332]],
  [[280, 316], [262, 340], [272, 368]],
  [[92, 386], [112, 408], [104, 434], [122, 448]],
  [[228, 412], [244, 432], [236, 456]],
]);

const ROAD_SCORCHES_WORLD = Object.freeze([
  [112, 192, 24, 18], [248, 252, 28, 20], [156, 344, 26, 18], [264, 404, 24, 18],
]);

const STREET_LAMP_WYS = Object.freeze([76, 192, 316, 422]);

const CANYON_TIERS = Object.freeze([
  { wyFar: -12, wyNear: 154, hFar: 62, hNear: 96,  seed: 101 },
  { wyFar: 162, wyNear: 292, hFar: 88, hNear: 128, seed: 202 },
  { wyFar: 300, wyNear: 402, hFar: 112, hNear: 152, seed: 303 },
  { wyFar: 410, wyNear: 484, hFar: 132, hNear: 174, seed: 404 },
]);

const STARS = Object.freeze([
  [18, 11, 1.15, false], [46, 22, 0.9, false], [74, 9, 1.35, true],
  [112, 19, 0.95, false], [148, 8, 1.1, false], [192, 16, 1.3, true],
  [226, 10, 1.0, false], [264, 24, 0.85, false], [304, 12, 1.2, false],
  [338, 18, 1.0, true], [34, 34, 0.8, false], [134, 31, 0.85, false],
  [244, 33, 0.9, false], [322, 32, 0.85, false],
]);

// =========================================================================
// SAFE CONTEXT HELPERS & OFFSCREEN 2× HD CACHE (LRU MAX 3)
// =========================================================================
function isRichCtx(ctx) {
  return Boolean(
    ctx
    && typeof ctx.beginPath === 'function'
    && typeof ctx.arc === 'function'
    && typeof ctx.createLinearGradient === 'function'
    && typeof ctx.createRadialGradient === 'function'
  );
}

function safeClip(ctx) {
  if (typeof ctx.clip === 'function') {
    ctx.clip();
    return true;
  }
  return false;
}

function drawEllipsePath(ctx, cx, cy, rx, ry, rot = 0, start = 0, end = Math.PI * 2) {
  const arx = Math.max(0.1, rx);
  const ary = Math.max(0.1, ry);
  if (typeof ctx.ellipse === 'function') {
    ctx.beginPath();
    ctx.ellipse(cx, cy, arx, ary, rot, start, end);
    return;
  }
  ctx.save();
  ctx.translate(cx, cy);
  if (rot && typeof ctx.rotate === 'function') ctx.rotate(rot);
  if (typeof ctx.scale === 'function') ctx.scale(arx, ary);
  ctx.beginPath();
  ctx.arc(0, 0, 1, start, end);
  ctx.restore();
}

function rRect(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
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

const STATIC_CACHE = new Map();
const MAX_CACHE_ENTRIES = 3;
const CACHE_SCALE = 2; // 2× Retina crisp offscreen cache (720×1280)

function createOffscreenSurface(width, height) {
  try {
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(width, height);
      const octx = c.getContext('2d');
      if (isRichCtx(octx)) return { canvas: c, ctx: octx };
    }
  } catch { /* fallback below */ }
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const octx = c.getContext && c.getContext('2d');
      if (isRichCtx(octx)) return { canvas: c, ctx: octx };
    }
  } catch { /* no offscreen canvas available in headless Node */ }
  return null;
}

// =========================================================================
// STATE & THEME RESOLUTION (BACKWARD-COMPATIBLE `getBiomeTheme`)
// =========================================================================
export function getBiomeTheme(biomeOrStage) {
  const lighting = getBiomeLighting(biomeOrStage || 1, false);
  const profile = BIOME_PROFILES[lighting.biome] || BIOME_PROFILES.wasteland;
  return {
    biome: lighting.biome,
    skyTop: lighting.skyTop,
    skyMid: lighting.skyMid,
    skyBot: lighting.skyHorizon,
    glow: rgba(lighting.neonPrimary, 0.28),
    mesa: lerpColor(lighting.ambientDark, lighting.skyMid, 0.35),
    mesaRim: rgba(lighting.rimColor, 0.42),
    horizon: profile.skyline,
    shoulderA: lerpColor(lighting.ambientDark, lighting.roadTint, 0.65),
    shoulderB: lighting.roadTint,
    roadA: lighting.roadTint,
    roadB: lerpColor(lighting.roadTint, lighting.fogColor, 0.28),
    curb: profile.curbColor,
    curbHi: profile.curbHi,
    stripe: rgba(profile.stripeColor, 0.32),
    accent: profile.accent,
    weather: lighting.weather,
    moonColor: lighting.keyLight,
    lighting,
    profile,
  };
}

function resolveBiomeProfile(lighting) {
  return BIOME_PROFILES[lighting?.biome] || BIOME_PROFILES.wasteland;
}

function fenceRatio(state) {
  const fence = state && state.fence;
  const max = fence && fence.maxHp;
  const hp = fence && fence.hp;
  if (!Number.isFinite(max) || max <= 0 || !Number.isFinite(hp)) return 1;
  if (hp <= 0) return 0;
  if (hp >= max) return 1;
  return hp / max;
}

function hasLiveBoss(state) {
  if (!state) return false;
  if (state.director && state.director.hasBoss === true) return true;
  if (state.wave && state.wave.bossSpawned === true) {
    const enemies = state.enemies;
    if (!Array.isArray(enemies) || enemies.some((e) => e && !e.dead && (e.isBoss || String(e.kind || '').startsWith('boss')))) {
      return true;
    }
  }
  if (Array.isArray(state.enemies)) {
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (e && !e.dead && (e.isBoss || e.kind === 'boss' || String(e.kind || '').startsWith('boss_'))) return true;
    }
  }
  return false;
}

function wallImmunityCount(state) {
  const fromFence = state?.fence?.immunityHits;
  if (Number.isFinite(fromFence) && fromFence > 0) return Math.floor(fromFence);
  const legacy = state?.wallImmunity;
  if (Number.isFinite(legacy) && legacy > 0) return Math.floor(legacy);
  return 0;
}

function unlockedWallSkillSet(state) {
  const raw = state?.metaStats?.unlockedWallSkills || state?.metaStats?.wallSkills;
  if (Array.isArray(raw)) return new Set(raw);
  return new Set();
}

function heroUpgrades(state) {
  if (state?.upgrades && typeof state.upgrades === 'object') return state.upgrades;
  const slots = state?.slots;
  if (!Array.isArray(slots)) return {};
  for (const s of slots) {
    if (s?.unit && (s.unit.kind === 'hero' || s.unit.type === 'hero')) {
      return s.unit.upgrades || {};
    }
  }
  return {};
}

// =========================================================================
// STATIC LAYER 1: SKY, VOLUMETRIC CLOUDS & 3-LAYER MEGA-CITY SKYLINE
// =========================================================================
function drawStaticSky(ctx, lighting, profile, hasBoss) {
  // Multi-stop GTA 6 Vice-Noir × Cyberpunk twilight sky
  const skyGrad = ctx.createLinearGradient(0, 0, 0, HORIZON_Y + 12);
  skyGrad.addColorStop(0, lighting.skyTop);
  skyGrad.addColorStop(0.45, lighting.skyMid);
  skyGrad.addColorStop(0.84, lighting.skyHorizon);
  skyGrad.addColorStop(1, lerpColor(lighting.skyHorizon, lighting.keyLight, 0.24));
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, W, HORIZON_Y + 12);

  // Dual Vice-City / Night City horizon light-pollution domes
  const leftDome = ctx.createRadialGradient(54, HORIZON_Y + 2, 8, 54, HORIZON_Y + 2, 145);
  leftDome.addColorStop(0, rgba(lighting.neonPrimary, hasBoss ? 0.22 : 0.28));
  leftDome.addColorStop(0.55, rgba(lighting.neonPrimary, 0.08));
  leftDome.addColorStop(1, rgba(lighting.neonPrimary, 0));
  ctx.fillStyle = leftDome;
  ctx.fillRect(0, 0, W, HORIZON_Y + 10);

  const rightDome = ctx.createRadialGradient(306, HORIZON_Y + 2, 8, 306, HORIZON_Y + 2, 150);
  rightDome.addColorStop(0, rgba(lighting.neonSecondary, hasBoss ? 0.32 : 0.28));
  rightDome.addColorStop(0.55, rgba(lighting.neonSecondary, 0.09));
  rightDome.addColorStop(1, rgba(lighting.neonSecondary, 0));
  ctx.fillStyle = rightDome;
  ctx.fillRect(0, 0, W, HORIZON_Y + 10);

  // Center horizon sun/neon atmospheric bloom behind vanishing point
  const centerGlow = ctx.createRadialGradient(VANISH_X, HORIZON_Y - 2, 6, VANISH_X, HORIZON_Y - 2, 155);
  centerGlow.addColorStop(0, rgba(lighting.keyLight, hasBoss ? 0.44 : 0.34));
  centerGlow.addColorStop(0.42, rgba(lighting.puddleSky, 0.16));
  centerGlow.addColorStop(1, rgba(lighting.skyHorizon, 0));
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, W, HORIZON_Y + 10);

  // Celestial feature: Moon / Blood Moon / Gravitational Void Rift
  const mx = 286;
  const my = 28;
  if (profile.moon === 'rift') {
    const riftGlow = ctx.createRadialGradient(VANISH_X, 42, 4, VANISH_X, 42, 66);
    riftGlow.addColorStop(0, rgba('#ffffff', 0.35));
    riftGlow.addColorStop(0.28, rgba(lighting.neonPrimary, 0.48));
    riftGlow.addColorStop(0.65, rgba(lighting.neonSecondary, 0.20));
    riftGlow.addColorStop(1, rgba(lighting.skyTop, 0));
    ctx.fillStyle = riftGlow;
    ctx.fillRect(VANISH_X - 70, 0, 140, 112);

    ctx.save();
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.72);
    ctx.lineWidth = 1.8;
    drawEllipsePath(ctx, VANISH_X, 42, 34, 11, -0.18);
    ctx.stroke();
    ctx.strokeStyle = rgba(lighting.neonSecondary, 0.55);
    ctx.lineWidth = 1.1;
    drawEllipsePath(ctx, VANISH_X, 42, 23, 7, -0.18);
    ctx.stroke();
    ctx.fillStyle = '#07030f';
    ctx.beginPath();
    ctx.arc(VANISH_X, 42, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (profile.moon !== 'none') {
    const isBlood = hasBoss || profile.moon === 'blood';
    const moonHalo = ctx.createRadialGradient(mx, my, 4, mx, my, 44);
    moonHalo.addColorStop(0, rgba(isBlood ? '#ff5444' : lighting.keyLight, isBlood ? 0.50 : 0.32));
    moonHalo.addColorStop(0.55, rgba(isBlood ? '#ff3848' : lighting.puddleSky, 0.12));
    moonHalo.addColorStop(1, rgba(lighting.skyTop, 0));
    ctx.fillStyle = moonHalo;
    ctx.beginPath();
    ctx.arc(mx, my, 44, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isBlood ? '#ff6b58' : lerpColor(lighting.keyLight, '#fff8e8', 0.55);
    if (isBlood || profile.moon === 'haze') {
      ctx.beginPath();
      ctx.arc(mx, my, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgba(lighting.skyTop, 0.25);
      ctx.beginPath();
      ctx.arc(mx - 3, my - 2, 4, 0, Math.PI * 2);
      ctx.arc(mx + 4, my + 3, 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(mx, my, 10.5, 0.32 * Math.PI, 1.68 * Math.PI, false);
      ctx.quadraticCurveTo(mx - 3.5, my, mx + Math.cos(0.32 * Math.PI) * 10.5, my + Math.sin(0.32 * Math.PI) * 10.5);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Volumetric layered cloud decks with lit undersides
  const rng = makeRng(seedFromString(lighting.biome) + 17);
  const cloudDark = lerpColor(lighting.skyTop, lighting.ambientDark, 0.55);
  const cloudMid = lerpColor(lighting.skyMid, lighting.ambientDark, 0.30);
  const cloudRim = lerpColor(lighting.puddleSky, lighting.keyLight, 0.45);
  for (let band = 0; band < 2; band++) {
    const baseY = band === 0 ? 34 : 58;
    const count = band === 0 ? 7 : 9;
    for (let i = 0; i < count; i++) {
      const cx = (i / count) * W + (rng() - 0.5) * 44;
      const cy = baseY + (rng() - 0.5) * 14;
      const rx = (band === 0 ? 36 : 28) + rng() * 30;
      const ry = (band === 0 ? 9 : 7) + rng() * 5;

      // Lit underside rim
      ctx.fillStyle = rgba(cloudRim, band === 0 ? 0.17 : 0.22);
      drawEllipsePath(ctx, cx, cy + 2.4, rx * 0.96, ry * 0.68);
      ctx.fill();

      // Dark cloud belly
      const cg = ctx.createLinearGradient(cx, cy - ry, cx, cy + ry);
      cg.addColorStop(0, rgba(cloudDark, 0.72));
      cg.addColorStop(0.75, rgba(cloudMid, 0.58));
      cg.addColorStop(1, rgba(cloudRim, 0.14));
      ctx.fillStyle = cg;
      drawEllipsePath(ctx, cx, cy, rx, ry);
      ctx.fill();
    }
  }
}

function drawSkylineTower(ctx, x, w, topY, baseY, fill, rim, rng, neonA, neonB, hasWindows) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, topY, w, baseY - topY);

  // Subtle architectural setback or angled cyber roof
  const style = Math.floor(rng() * 4);
  if (style === 1 && w >= 14) {
    const sw = w * 0.62;
    const sh = 7 + rng() * 10;
    ctx.fillRect(x + (w - sw) * 0.5, topY - sh, sw, sh);
    // Rooftop antenna mast
    ctx.fillStyle = rgba(rim, 0.55);
    ctx.fillRect(x + w * 0.5 - 0.5, topY - sh - 9, 1, 9);
  } else if (style === 2 && w >= 12) {
    ctx.beginPath();
    ctx.moveTo(x, topY);
    ctx.lineTo(x + w, topY - 7);
    ctx.lineTo(x + w, topY);
    ctx.closePath();
    ctx.fill();
  } else if (style === 3 && w >= 14) {
    ctx.fillStyle = rgba(rim, 0.5);
    ctx.fillRect(x + w * 0.3, topY - 8, 1, 8);
    ctx.fillRect(x + w * 0.7, topY - 5, 1, 5);
  }

  // Rim highlight on side facing vanishing point glow
  const rimOnRight = x + w * 0.5 < VANISH_X;
  ctx.fillStyle = rgba(rim, 0.24);
  ctx.fillRect(rimOnRight ? x + w - 1.2 : x, topY, 1.2, baseY - topY);
  ctx.fillRect(x, topY, w, 1);

  if (!hasWindows) return;

  // Baked micro-pixel Cyberpunk glowing window grids
  const cols = Math.max(2, Math.floor((w - 4) / 3.4));
  const winW = Math.max(1.2, (w - 4) / cols - 1.2);
  const startY = topY + 4;
  const endY = baseY - 6;
  const litColorWarm = '#ffd996';
  for (let wy = startY; wy < endY; wy += 4.2) {
    const bandLit = rng() < 0.22; // illuminated office floor stripe
    if (bandLit) {
      ctx.fillStyle = rgba(rng() < 0.55 ? litColorWarm : neonA, 0.36);
      ctx.fillRect(x + 2, wy, w - 4, 1.5);
      continue;
    }
    for (let c = 0; c < cols; c++) {
      const r = rng();
      if (r < 0.26) {
        ctx.fillStyle = r < 0.14 ? rgba(litColorWarm, 0.42)
          : r < 0.21 ? rgba(neonA, 0.50)
          : rgba(neonB, 0.46);
        ctx.fillRect(x + 2 + c * ((w - 4) / cols), wy, winW, 1.6);
      }
    }
  }
}

function drawStaticHorizonSkyline(ctx, lighting, profile, hasBoss) {
  const rng = makeRng(seedFromString(lighting.biome) + 909);
  const baseY = HORIZON_Y + 6;
  const farFill = lerpColor(lighting.skyMid, lighting.ambientDark, 0.54);
  const nearFill = lerpColor(lighting.ambientDark, lighting.skyTop, 0.24);
  const rimColor = hasBoss ? '#ff6454' : lighting.rimColor;
  const kind = profile.skyline;

  // LAYER A: Far Atmospheric Mountains / Mega-Arcologies / Biome Landmarks
  ctx.save();
  if (kind === 'arctic_peaks' || kind === 'volcanic_crags' || kind === 'mesa_comms') {
    ctx.fillStyle = farFill;
    ctx.beginPath();
    ctx.moveTo(0, baseY);
    const pts = kind === 'mesa_comms'
      ? [[0, 74], [32, 62], [68, 62], [86, 82], [128, 70], [162, 70], [180, 86], [218, 60], [262, 60], [282, 82], [320, 66], [360, 74]]
      : [[0, 78], [28, 44], [62, 74], [104, 36], [148, 76], [192, 48], [238, 70], [286, 32], [328, 68], [360, 58]];
    for (const [px, py] of pts) ctx.lineTo(px, py);
    ctx.lineTo(W, baseY);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba(rimColor, 0.34);
    ctx.lineWidth = 1.1;
    ctx.stroke();
  } else if (kind === 'cyber_temple') {
    // Stepped ancient cyber-pyramid centered on horizon
    ctx.fillStyle = farFill;
    ctx.beginPath();
    ctx.moveTo(96, baseY);
    ctx.lineTo(132, 54);
    ctx.lineTo(156, 54);
    ctx.lineTo(164, 38);
    ctx.lineTo(196, 38);
    ctx.lineTo(204, 54);
    ctx.lineTo(228, 54);
    ctx.lineTo(264, baseY);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.45);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // Glowing sanctum beam line down pyramid center
    ctx.fillStyle = rgba(lighting.neonPrimary, 0.35);
    ctx.fillRect(178, 40, 4, baseY - 40);
  } else {
    // Colossal distant Cyberpunk megastructures / arcology silhouettes
    for (let x = -4; x < W; ) {
      const bw = 18 + Math.floor(rng() * 24);
      const centerDip = Math.abs(x + bw * 0.5 - VANISH_X) < 56 ? 12 : 0;
      const bh = 26 + Math.floor(rng() * 44) - centerDip;
      const topY = baseY - Math.max(16, bh);
      drawSkylineTower(ctx, x, bw - 2, topY, baseY, farFill, rimColor, rng, lighting.neonPrimary, lighting.neonSecondary, false);
      x += bw - 2;
    }
  }

  // Atmospheric veil separating far skyline from mid skyline
  const midMist = ctx.createLinearGradient(0, 46, 0, baseY);
  midMist.addColorStop(0, rgba(lighting.fogColor, 0));
  midMist.addColorStop(1, rgba(lighting.fogColor, 0.42));
  ctx.fillStyle = midMist;
  ctx.fillRect(0, 46, W, baseY - 46);

  // LAYER B: Mid-Horizon Detailed Silhouette Landmarks (Biome-Specific)
  if (kind === 'harbor_cranes') {
    // Iconic backlit harbor cargo gantry cranes + container stacks
    ctx.fillStyle = nearFill;
    ctx.fillRect(0, 92, W, baseY - 92);
    for (const [cx, dir] of [[42, 1], [116, 1], [244, -1], [312, -1]]) {
      ctx.fillStyle = nearFill;
      ctx.fillRect(cx - 3, 52, 6, baseY - 52);
      ctx.fillRect(cx - 12, 76, 24, 5);
      // Boom arm
      ctx.strokeStyle = nearFill;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(cx - 10 * dir, 56);
      ctx.lineTo(cx + 38 * dir, 46);
      ctx.stroke();
      ctx.strokeStyle = rgba(lighting.neonPrimary, 0.42);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, 48);
      ctx.lineTo(cx + 36 * dir, 46);
      ctx.stroke();
    }
  } else if (kind === 'refinery') {
    // Smokestacks, silos, steel trusses
    for (let x = 6; x < W - 12; x += 32) {
      const sw = 9 + (x % 5);
      const topY = 48 + ((x * 13) % 34);
      ctx.fillStyle = nearFill;
      ctx.fillRect(x, topY, sw, baseY - topY);
      ctx.fillStyle = rgba(lighting.neonPrimary, 0.55);
      ctx.fillRect(x, topY + 4, sw, 2);
      // Glowing flare flame tip on alternating stacks
      if ((x / 32) % 2 === 0) {
        const fg = ctx.createRadialGradient(x + sw * 0.5, topY - 4, 1, x + sw * 0.5, topY - 4, 14);
        fg.addColorStop(0, rgba('#ffd87a', 0.8));
        fg.addColorStop(0.5, rgba(lighting.neonPrimary, 0.35));
        fg.addColorStop(1, rgba(lighting.neonPrimary, 0));
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(x + sw * 0.5, topY - 4, 14, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (kind === 'gothic_spires') {
    for (const [sx, sh] of [[24, 68], [66, 52], [108, 76], [252, 74], [294, 56], [336, 70]]) {
      ctx.fillStyle = nearFill;
      ctx.beginPath();
      ctx.moveTo(sx - 16, baseY);
      ctx.lineTo(sx - 10, baseY - sh * 0.55);
      ctx.lineTo(sx, baseY - sh);
      ctx.lineTo(sx + 10, baseY - sh * 0.55);
      ctx.lineTo(sx + 16, baseY);
      ctx.closePath();
      ctx.fill();
      // Glowing gothic rose window
      ctx.fillStyle = rgba(lighting.neonPrimary, 0.55);
      ctx.beginPath();
      ctx.arc(sx, baseY - sh * 0.36, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'void_obelisks') {
    for (const [ox, oh] of [[28, 72], [82, 56], [126, 44], [234, 46], [278, 60], [332, 74]]) {
      ctx.fillStyle = nearFill;
      ctx.beginPath();
      ctx.moveTo(ox - 10, baseY);
      ctx.lineTo(ox - 6, baseY - oh + 12);
      ctx.lineTo(ox, baseY - oh);
      ctx.lineTo(ox + 6, baseY - oh + 12);
      ctx.lineTo(ox + 10, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba(lighting.neonPrimary, 0.45);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = rgba(lighting.neonSecondary, 0.65);
      ctx.fillRect(ox - 1, baseY - oh + 16, 2, oh - 24);
    }
  } else if (kind === 'titan_hulls') {
    // Fallen giant mech silhouettes on horizon
    ctx.fillStyle = nearFill;
    for (const [mx, sc] of [[68, 1.0], [286, 1.1]]) {
      ctx.beginPath();
      ctx.moveTo(mx - 42 * sc, baseY);
      ctx.lineTo(mx - 26 * sc, baseY - 38 * sc);
      ctx.lineTo(mx - 6 * sc, baseY - 46 * sc);
      ctx.lineTo(mx + 18 * sc, baseY - 30 * sc);
      ctx.lineTo(mx + 40 * sc, baseY);
      ctx.closePath();
      ctx.fill();
      // Faint glowing mech optic eye
      ctx.fillStyle = rgba(lighting.neonPrimary, 0.72);
      ctx.fillRect(mx - 16 * sc, baseY - 32 * sc, 7 * sc, 2.2);
      ctx.fillStyle = nearFill;
    }
  }

  // Dense Cyberpunk Skyscraper clusters framing left & right of vanishing boulevard
  const blocks = [
    [0, 22, 34], [20, 20, 46], [38, 24, 30], [60, 18, 52], [76, 20, 62],
    [94, 16, 74], [250, 16, 72], [264, 20, 58], [282, 18, 48],
    [298, 24, 36], [320, 22, 44], [340, 22, 32],
  ];
  const isNatural = kind === 'arctic_peaks' || kind === 'volcanic_crags' || kind === 'cyber_temple';
  for (let i = 0; i < blocks.length; i++) {
    const [bx, bw, baseTop] = blocks[i];
    if (isNatural && (i === 4 || i === 5 || i === 6 || i === 7)) continue;
    const jitter = Math.floor((rng() - 0.5) * 14);
    const topY = clamp(baseTop + jitter + (isNatural ? 22 : 0), 22, baseY - 14);
    drawSkylineTower(
      ctx,
      bx,
      bw,
      topY,
      baseY,
      nearFill,
      rimColor,
      rng,
      lighting.neonPrimary,
      lighting.neonSecondary,
      !isNatural || i % 2 === 0
    );
  }

  // Distant center megacity spires receding behind the road entrance
  for (let x = 116; x < 244; x += 14) {
    const distFromCenter = Math.abs(x + 6 - VANISH_X);
    const topY = 74 + Math.floor(rng() * 20) - (distFromCenter > 28 ? 8 : 0);
    drawSkylineTower(
      ctx,
      x,
      11,
      topY,
      baseY,
      lerpColor(nearFill, lighting.fogColor, 0.35),
      rimColor,
      rng,
      lighting.neonPrimary,
      lighting.neonSecondary,
      !isNatural
    );
  }

  // Vertical glowing Holographic Cyber-Billboards on skyline rooftops
  const signs = [
    { x: 46,  y: 44, w: 9,  h: 32, col: lighting.neonPrimary },
    { x: 84,  y: 58, w: 12, h: 24, col: lighting.neonSecondary },
    { x: 266, y: 54, w: 11, h: 28, col: lighting.neonPrimary },
    { x: 306, y: 40, w: 10, h: 34, col: lighting.neonSecondary },
  ];
  for (let i = 0; i < signs.length; i++) {
    const sg = signs[i];
    // Soft bloom halo behind billboard
    const bh = ctx.createRadialGradient(sg.x + sg.w * 0.5, sg.y + sg.h * 0.5, 2, sg.x + sg.w * 0.5, sg.y + sg.h * 0.5, 26);
    bh.addColorStop(0, rgba(sg.col, 0.38));
    bh.addColorStop(1, rgba(sg.col, 0));
    ctx.fillStyle = bh;
    ctx.fillRect(sg.x - 20, sg.y - 16, sg.w + 40, sg.h + 32);

    ctx.fillStyle = rgba(lighting.ambientDark, 0.85);
    ctx.fillRect(sg.x, sg.y, sg.w, sg.h);
    ctx.strokeStyle = rgba(sg.col, 0.88);
    ctx.lineWidth = 1.1;
    ctx.strokeRect(sg.x, sg.y, sg.w, sg.h);

    // Stylized glowing cyber-glyph horizontal bars inside sign
    ctx.fillStyle = rgba(sg.col, 0.85);
    for (let gy = sg.y + 3; gy < sg.y + sg.h - 3; gy += 4) {
      const gw = sg.w - 3 - ((gy * 7 + i) % 3);
      ctx.fillRect(sg.x + 1.5, gy, Math.max(2, gw), 1.6);
    }
  }

  // Horizon entry highway overpass gantry framing the vanishing road entrance
  const topEdge = roadEdgesAtScreenY(FIELD_TOP_Y);
  ctx.fillStyle = lerpColor(nearFill, lighting.fogColor, 0.25);
  ctx.fillRect(topEdge.left - 10, HORIZON_Y - 12, topEdge.width + 20, 4.5);
  ctx.fillRect(topEdge.left - 8, HORIZON_Y - 12, 4, 18);
  ctx.fillRect(topEdge.right + 4, HORIZON_Y - 12, 4, 18);
  // Gantry overhead neon sign panel
  ctx.fillStyle = rgba(lighting.neonPrimary, 0.72);
  ctx.fillRect(VANISH_X - 24, HORIZON_Y - 14, 48, 3);
  ctx.restore();
}

// =========================================================================
// STATIC LAYER 2: PERSPECTIVE WET-ASPHALT BOULEVARD & FLANKING 3D CANYON
// =========================================================================
function drawPerspectiveQuad(ctx, x1, y1, x2, y2, x3, y3, x4, y4) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
}

function drawStaticBoulevard(ctx, lighting, profile, hasBoss) {
  const rng = makeRng(seedFromString(lighting.biome) + 404);
  const topEdge = roadEdgesAtScreenY(HORIZON_Y);
  const botEdge = roadEdgesAtScreenY(FENCE_BASE_Y + 12);

  // 1. Base flanking ground/abyss fill seamlessly fading in from horizon mist (zero hard cutoff line!)
  const flankGrad = ctx.createLinearGradient(0, HORIZON_Y, 0, FENCE_BASE_Y + 12);
  if (profile.flank === 'magma_chasm') {
    flankGrad.addColorStop(0, rgba(lighting.skyHorizon, 0.25));
    flankGrad.addColorStop(0.10, '#6e1a0c');
    flankGrad.addColorStop(0.50, '#c43a10');
    flankGrad.addColorStop(1, '#f06218');
  } else if (profile.flank === 'harbor_dock') {
    flankGrad.addColorStop(0, rgba(lighting.fogColor, 0.2));
    flankGrad.addColorStop(0.12, '#081b2a');
    flankGrad.addColorStop(0.55, '#0c263a');
    flankGrad.addColorStop(1, '#061522');
  } else if (profile.flank === 'skybridge') {
    flankGrad.addColorStop(0, rgba(lighting.skyHorizon, 0.15));
    flankGrad.addColorStop(0.14, lerpColor(lighting.skyHorizon, '#5ea8de', 0.22));
    flankGrad.addColorStop(0.58, lerpColor(lighting.skyMid, '#3876a8', 0.30));
    flankGrad.addColorStop(1, lighting.skyTop);
  } else {
    flankGrad.addColorStop(0, rgba(lighting.fogColor, 0.12));
    flankGrad.addColorStop(0.10, lerpColor(lighting.fogColor, lighting.ambientDark, 0.45));
    flankGrad.addColorStop(0.45, lerpColor(lighting.roadTint, lighting.ambientDark, 0.48));
    flankGrad.addColorStop(1, lighting.ambientDark);
  }
  ctx.fillStyle = flankGrad;
  ctx.fillRect(0, HORIZON_Y, W, FENCE_BASE_Y + 16 - HORIZON_Y);

  // Biome special full-flank ocean / magma / cloud strata backdrops
  if (profile.flank === 'harbor_dock') {
    // Shimmering neon & moon vertical water reflections across both harbor flanks
    for (const [rx, col] of [[24, lighting.neonPrimary], [58, lighting.neonSecondary], [302, lighting.neonPrimary], [336, lighting.keyLight]]) {
      const wg = ctx.createLinearGradient(rx, HORIZON_Y + 8, rx, FENCE_BASE_Y);
      wg.addColorStop(0, rgba(col, 0.32));
      wg.addColorStop(0.55, rgba(col, 0.12));
      wg.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = wg;
      ctx.fillRect(rx - 10, HORIZON_Y + 8, 20, FENCE_BASE_Y - HORIZON_Y - 12);
    }
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.20);
    ctx.lineWidth = 1;
    for (let y = HORIZON_Y + 18; y < FENCE_BASE_Y - 30; y += 16) {
      for (const sx of [6, 36, 304, 334]) {
        ctx.beginPath();
        ctx.moveTo(sx, y);
        ctx.lineTo(sx + 18 + (y % 9), y);
        ctx.stroke();
      }
    }
  } else if (profile.flank === 'magma_chasm') {
    // Churning bright gold-orange molten lava streams with dark cooled basalt crust islands
    for (const side of [-1, 1]) {
      const lx = side < 0 ? 18 : W - 18;
      const mg = ctx.createLinearGradient(lx - 26, HORIZON_Y, lx + 26, FENCE_BASE_Y);
      mg.addColorStop(0, rgba('#ffdd58', 0.45));
      mg.addColorStop(0.45, rgba('#ff8624', 0.52));
      mg.addColorStop(1, rgba('#ffbe3c', 0.58));
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.moveTo(side < 0 ? 0 : W, HORIZON_Y + 12);
      ctx.lineTo(side < 0 ? 78 : W - 78, HORIZON_Y + 12);
      ctx.lineTo(side < 0 ? 4 : W - 4, FENCE_BASE_Y - 40);
      ctx.lineTo(side < 0 ? 0 : W, FENCE_BASE_Y - 40);
      ctx.closePath();
      ctx.fill();
      // Molten bright glowing flow veins
      ctx.strokeStyle = rgba('#fff096', 0.62);
      ctx.lineWidth = 2.4;
      for (let v = 0; v < 3; v++) {
        ctx.beginPath();
        const sx0 = side < 0 ? 16 + v * 22 : W - 16 - v * 22;
        ctx.moveTo(sx0, HORIZON_Y + 18);
        ctx.quadraticCurveTo(sx0 - side * 12, 220 + v * 18, side < 0 ? 6 + v * 8 : W - 6 - v * 8, 360 + v * 16);
        ctx.stroke();
      }
    }
  } else if (profile.flank === 'skybridge') {
    // Sweeping backlit volumetric stratosphere cloud strata drifting below the skyway
    for (let row = 0; row < 7; row++) {
      const cy = HORIZON_Y + 22 + row * 46;
      const alpha = 0.14 + (row % 3) * 0.06;
      const cg = ctx.createLinearGradient(0, cy - 18, 0, cy + 20);
      cg.addColorStop(0, rgba('#ffffff', alpha * 1.15));
      cg.addColorStop(0.55, rgba(lighting.puddleSky, alpha));
      cg.addColorStop(1, rgba(lighting.skyMid, 0));
      ctx.fillStyle = cg;
      drawEllipsePath(ctx, 26 + (row % 2) * 18, cy, 74, 16 + (row % 3) * 4);
      ctx.fill();
      drawEllipsePath(ctx, W - 26 - (row % 2) * 18, cy + 12, 76, 17 + (row % 2) * 5);
      ctx.fill();
    }
  }

  // 2. Main Perspective Wet-Asphalt Road Surface
  ctx.save();
  drawPerspectiveQuad(
    ctx,
    topEdge.left, topEdge.sy,
    topEdge.right, topEdge.sy,
    botEdge.right, botEdge.sy,
    botEdge.left, botEdge.sy
  );
  const roadGrad = ctx.createLinearGradient(0, HORIZON_Y, 0, FENCE_BASE_Y + 12);
  roadGrad.addColorStop(0, lerpColor(lighting.fogColor, lighting.roadTint, 0.40));
  roadGrad.addColorStop(0.24, lerpColor(lighting.roadTint, lighting.fogColor, 0.14));
  roadGrad.addColorStop(0.75, lerpColor(lighting.roadTint, lighting.ambientDark, 0.30));
  roadGrad.addColorStop(1, lerpColor(lighting.roadTint, lighting.ambientDark, 0.56));
  ctx.fillStyle = roadGrad;
  ctx.fill();

  // Clip road surface details strictly inside the perspective asphalt trapezoid
  const clipped = safeClip(ctx);

  // Wet-asphalt specular center sheen & cyberpunk curb neon gutter reflections!
  const sheenGrad = ctx.createLinearGradient(0, 0, W, 0);
  sheenGrad.addColorStop(0, rgba(lighting.neonPrimary, 0.14));
  sheenGrad.addColorStop(0.14, rgba(lighting.ambientDark, 0.40));
  sheenGrad.addColorStop(0.32, rgba(lighting.neonPrimary, 0.06));
  sheenGrad.addColorStop(0.50, rgba(lighting.puddleSky, 0.16));
  sheenGrad.addColorStop(0.68, rgba(lighting.neonSecondary, 0.07));
  sheenGrad.addColorStop(0.86, rgba(lighting.ambientDark, 0.40));
  sheenGrad.addColorStop(1, rgba(lighting.neonSecondary, 0.14));
  ctx.fillStyle = sheenGrad;
  ctx.fillRect(0, HORIZON_Y, W, FENCE_BASE_Y + 12 - HORIZON_Y);

  // Vertical Neon Gutter Specular Streaks reflecting flanking storefronts onto wet asphalt!
  for (const [wx, col, alpha] of [
    [22, lighting.neonPrimary, 0.16],
    [36, lighting.neonSecondary, 0.10],
    [324, lighting.neonPrimary, 0.10],
    [338, lighting.neonSecondary, 0.16],
  ]) {
    const p0 = projectPoint(wx, 10);
    const p1 = projectPoint(wx, 504);
    ctx.strokeStyle = rgba(col, alpha);
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(p0.sx, p0.sy);
    ctx.lineTo(p1.sx, p1.sy);
    ctx.stroke();
  }

  // Procedural asphalt micro-grain & aggregate speckle texture (fast & crisp at 2×!)
  for (let i = 0; i < 480; i++) {
    const wy = rng() * 512;
    const wx = 10 + rng() * 340;
    const p = projectPoint(wx, wy);
    const sz = (0.7 + rng() * 1.45) * p.scale;
    const bright = rng() < 0.44;
    ctx.fillStyle = bright
      ? rgba(lighting.puddleSky, (0.04 + rng() * 0.08) * (1 - p.fog * 0.6))
      : rgba(lighting.ambientDark, (0.14 + rng() * 0.18) * (1 - p.fog * 0.5));
    ctx.fillRect(p.sx, p.sy, sz * 1.6, sz * 0.85);
  }

  // Biome-specific road surface texture patterns
  if (profile.roadStyle === 'grated') {
    ctx.strokeStyle = rgba(lighting.ambientDark, 0.34);
    ctx.lineWidth = 1;
    for (let wy = 24; wy <= 500; wy += 28) {
      const e = roadEdgesAtWorldY(wy);
      ctx.beginPath();
      ctx.moveTo(e.left, e.sy);
      ctx.lineTo(e.right, e.sy);
      ctx.stroke();
    }
  } else if (profile.roadStyle === 'cobble_wet') {
    ctx.strokeStyle = rgba(lighting.puddleSky, 0.08);
    ctx.lineWidth = 0.8;
    for (let wy = 32; wy <= 500; wy += 20) {
      const e = roadEdgesAtWorldY(wy);
      ctx.beginPath();
      ctx.moveTo(e.left, e.sy);
      ctx.lineTo(e.right, e.sy);
      ctx.stroke();
    }
  } else if (profile.roadStyle === 'conduit' || profile.roadStyle === 'runic' || profile.roadStyle === 'aero_deck') {
    for (const wx of [44, 316]) {
      const pTop = projectPoint(wx, 0);
      const pBot = projectPoint(wx, 512);
      ctx.strokeStyle = rgba(lighting.neonPrimary, 0.28);
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(pTop.sx, pTop.sy);
      ctx.lineTo(pBot.sx, pBot.sy);
      ctx.stroke();
      ctx.strokeStyle = rgba('#ffffff', 0.32);
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
  } else if (profile.roadStyle === 'icy') {
    // Soft feathered black-ice specular glare patches across frozen road
    for (const [wx, wy, rx, ry] of [[126, 130, 56, 26], [234, 252, 62, 28], [156, 386, 68, 30]]) {
      const sp = projectSpan(wx, wy, rx, ry);
      const ig = ctx.createRadialGradient(sp.sx, sp.sy, 2, sp.sx, sp.sy, Math.max(4, sp.rx));
      ig.addColorStop(0, rgba('#ccf6ff', 0.16 * (1 - sp.fog * 0.5)));
      ig.addColorStop(0.6, rgba('#82dcff', 0.08 * (1 - sp.fog * 0.5)));
      ig.addColorStop(1, rgba('#82dcff', 0));
      ctx.fillStyle = ig;
      drawEllipsePath(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
      ctx.fill();
    }
  }

  // Worn perspective tire tracks in all 4 lanes
  for (const twx of [68, 122, 238, 292]) {
    const p0 = projectPoint(twx, 6);
    const p1 = projectPoint(twx, 504);
    ctx.strokeStyle = rgba(lighting.ambientDark, 0.24);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(p0.sx, p0.sy);
    ctx.lineTo(p1.sx, p1.sy);
    ctx.stroke();
  }

  // Perspective shoulder edge stripes & converging dashed lane markings
  const stripeCol = hasBoss ? '#ff8864' : profile.stripeColor;
  for (const swx of [16, 344]) {
    const p0 = projectPoint(swx, 4);
    const p1 = projectPoint(swx, 508);
    ctx.strokeStyle = rgba(stripeCol, 0.34);
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(p0.sx, p0.sy);
    ctx.lineTo(p1.sx, p1.sy);
    ctx.stroke();
  }

  // Double center boulevard lines (true perspective foreshortening!)
  for (let wy = 16; wy < 462; wy += 48) {
    const wyEnd = Math.min(468, wy + 26);
    for (const ox of [-3.5, 3.5]) {
      const a = projectPoint(VANISH_X + ox, wy);
      const b = projectPoint(VANISH_X + ox, wyEnd);
      const wTop = 1.1 * a.scale;
      const wBot = 1.3 * b.scale;
      ctx.fillStyle = rgba(stripeCol, 0.40 * (1 - a.fog * 0.55));
      drawPerspectiveQuad(
        ctx,
        a.sx - wTop, a.sy, a.sx + wTop, a.sy,
        b.sx + wBot, b.sy, b.sx - wBot, b.sy
      );
      ctx.fill();
    }
    // Flanking lane dashed markings at wx = 94 and 266
    for (const lwx of [94, 266]) {
      const a = projectPoint(lwx, wy + 8);
      const b = projectPoint(lwx, Math.min(472, wyEnd + 6));
      ctx.fillStyle = rgba('#d8e8f4', 0.20 * (1 - a.fog * 0.6));
      const wt = 0.8 * a.scale;
      const wb = 1.0 * b.scale;
      drawPerspectiveQuad(
        ctx,
        a.sx - wt, a.sy, a.sx + wt, a.sy,
        b.sx + wb, b.sy, b.sx - wb, b.sy
      );
      ctx.fill();
    }
  }

  // Perspective blast scorch marks & weathered asphalt cracks
  for (const [sx, sy, rx, ry] of ROAD_SCORCHES_WORLD) {
    const sp = projectSpan(sx, sy, rx, ry);
    const sg = ctx.createRadialGradient(sp.sx, sp.sy, 1, sp.sx, sp.sy, Math.max(2, sp.rx));
    sg.addColorStop(0, rgba('#06080c', 0.42 * (1 - sp.fog * 0.5)));
    sg.addColorStop(1, rgba('#06080c', 0));
    ctx.fillStyle = sg;
    drawEllipsePath(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
    ctx.fill();
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const poly of ROAD_CRACKS_WORLD) {
    ctx.beginPath();
    const p0 = projectPoint(poly[0][0], poly[0][1]);
    ctx.moveTo(p0.sx, p0.sy);
    for (let i = 1; i < poly.length; i++) {
      const pi = projectPoint(poly[i][0], poly[i][1]);
      ctx.lineTo(pi.sx, pi.sy);
    }
    ctx.strokeStyle = rgba('#060a0e', 0.56);
    ctx.lineWidth = 1.6 * p0.scale;
    ctx.stroke();

    if (profile.roadStyle === 'lava_cracks') {
      ctx.strokeStyle = rgba('#ff8428', 0.78);
      ctx.lineWidth = 1.1 * p0.scale;
      ctx.stroke();
    }
  }

  // Weathered Kill-Zone Perspective Warning Line right ahead of the lower fence (wy = 474 .. 495)
  const kTop = roadEdgesAtWorldY(472);
  const kBot = roadEdgesAtWorldY(496);
  ctx.fillStyle = rgba('#090d14', 0.36);
  drawPerspectiveQuad(ctx, kTop.left, kTop.sy, kTop.right, kTop.sy, kBot.right, kBot.sy, kBot.left, kBot.sy);
  ctx.fill();
  ctx.fillStyle = rgba(hasBoss ? '#ff5844' : '#f4c648', 0.21);
  for (let wx = 12; wx < 348; wx += 26) {
    const a = projectPoint(wx, 476);
    const b = projectPoint(wx + 12, 476);
    const c = projectPoint(wx + 7, 492);
    const d = projectPoint(wx - 5, 492);
    drawPerspectiveQuad(ctx, a.sx, a.sy, b.sx, b.sy, c.sx, c.sy, d.sx, d.sy);
    ctx.fill();
  }
  // Tire scuff wear streaks darkening over the painted chevrons
  for (const twx of [68, 122, 238, 292]) {
    const p0 = projectPoint(twx, 470);
    const p1 = projectPoint(twx, 498);
    ctx.strokeStyle = rgba('#0a0e14', 0.45);
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(p0.sx, p0.sy);
    ctx.lineTo(p1.sx, p1.sy);
    ctx.stroke();
  }

  if (clipped) ctx.restore();
  else ctx.restore();

  // 3. Raised 3D Perspective Concrete Curbs & Sidewalks (Left & Right)
  drawPerspectiveCurbs(ctx, lighting, profile);

  // 4. Flanking 3D Canyon Architecture (Left & Right, Back-to-Front)
  drawFlankingCanyon(ctx, lighting, profile, hasBoss);
}

function drawPerspectiveCurbs(ctx, lighting, profile) {
  const eTop = roadEdgesAtScreenY(HORIZON_Y);
  const eBot = roadEdgesAtScreenY(FENCE_BASE_Y + 8);
  const curbTopW = 5;
  const curbBotW = 14;
  const walkTopW = 14;
  const walkBotW = 40;

  for (const side of [-1, 1]) {
    const rTop = side < 0 ? eTop.left : eTop.right;
    const rBot = side < 0 ? eBot.left : eBot.right;

    // Raised Sidewalk Deck
    ctx.fillStyle = lerpColor(profile.curbColor, lighting.ambientDark, 0.48);
    drawPerspectiveQuad(
      ctx,
      rTop + side * curbTopW, eTop.sy,
      rTop + side * walkTopW, eTop.sy,
      rBot + side * walkBotW, eBot.sy,
      rBot + side * curbBotW, eBot.sy
    );
    ctx.fill();

    // Curb Top Bevel Face
    ctx.fillStyle = profile.curbColor;
    drawPerspectiveQuad(
      ctx,
      rTop, eTop.sy,
      rTop + side * curbTopW, eTop.sy,
      rBot + side * curbBotW, eBot.sy,
      rBot, eBot.sy
    );
    ctx.fill();

    // Bright Specular Curb Lip Highlight
    ctx.strokeStyle = rgba(profile.curbHi, 0.72);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(rTop + side * 1.2, eTop.sy);
    ctx.lineTo(rBot + side * 2.5, eBot.sy);
    ctx.stroke();

    // Dark Gutter AO Seam along road edge
    ctx.strokeStyle = rgba('#04070b', 0.78);
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(rTop, eTop.sy);
    ctx.lineTo(rBot, eBot.sy);
    ctx.stroke();

    // Perspective sidewalk expansion joints & neon curb studs
    for (let wy = 40; wy <= 470; wy += 44) {
      const e = roadEdgesAtWorldY(wy);
      const rx = side < 0 ? e.left : e.right;
      const cw = 5 + 8 * e.depth;
      const ww = 14 + 24 * e.depth;
      ctx.strokeStyle = rgba('#060a0f', 0.45);
      ctx.lineWidth = 1.1 * e.scale;
      ctx.beginPath();
      ctx.moveTo(rx, e.sy);
      ctx.lineTo(rx + side * ww, e.sy);
      ctx.stroke();

      // Tiny luminous cyber-reflector stud on curb
      ctx.fillStyle = rgba(wy % 88 === 40 ? lighting.neonPrimary : lighting.neonSecondary, 0.65 * (1 - e.fog * 0.5));
      ctx.fillRect(rx + side * (cw * 0.45) - 1, e.sy - 1, 2.2 * e.scale, 2.0 * e.scale);
    }
  }
}

function drawPalmSilhouette(ctx, baseX, baseY, scale, dir, lighting) {
  const h = 42 * scale;
  const topX = baseX + dir * 10 * scale;
  const topY = baseY - h;
  ctx.save();
  // Curved trunk
  ctx.strokeStyle = lerpColor(lighting.ambientDark, '#141822', 0.35);
  ctx.lineWidth = Math.max(1.8, 3.6 * scale);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(baseX, baseY);
  ctx.quadraticCurveTo(baseX + dir * 2 * scale, baseY - h * 0.55, topX, topY);
  ctx.stroke();

  // Neon rim edge on trunk
  ctx.strokeStyle = rgba(lighting.neonSecondary, 0.35);
  ctx.lineWidth = Math.max(0.6, 1.0 * scale);
  ctx.beginPath();
  ctx.moveTo(baseX - dir * 1, baseY);
  ctx.quadraticCurveTo(baseX + dir * 1.2 * scale, baseY - h * 0.55, topX - dir * 0.8, topY);
  ctx.stroke();

  // Palm fronds fanning from crown
  const fronds = [-2.4, -1.7, -0.9, -0.2, 0.4, 1.1];
  for (const ang of fronds) {
    const len = (16 + Math.abs(Math.cos(ang)) * 7) * scale;
    const fx = topX + Math.cos(ang) * len;
    const fy = topY + Math.sin(ang) * len * 0.55 + 6 * scale;
    ctx.strokeStyle = lerpColor(lighting.ambientDark, '#10161e', 0.3);
    ctx.lineWidth = Math.max(1.2, 2.6 * scale);
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo((topX + fx) * 0.5, topY - 4 * scale, fx, fy);
    ctx.stroke();
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.25);
    ctx.lineWidth = Math.max(0.5, 0.8 * scale);
    ctx.stroke();
  }
  ctx.restore();
}

function drawAbandonedCar(ctx, x, y, scale, side, lighting) {
  // Compact perspective rusted/cyber sedan silhouette along curb shoulder
  const w = 18 * scale;
  const h = 11 * scale;
  ctx.save();
  // Ground shadow
  ctx.fillStyle = rgba('#020408', 0.58);
  drawEllipsePath(ctx, x, y + 2 * scale, w * 0.66, h * 0.38);
  ctx.fill();

  // Lower chassis
  const bodyCol = lerpColor(lighting.ambientDark, '#28303b', 0.42);
  ctx.fillStyle = bodyCol;
  rRect(ctx, x - w * 0.5, y - h * 0.65, w, h * 0.72, 2 * scale);
  ctx.fill();

  // Sloped cabin roof
  ctx.fillStyle = lerpColor(bodyCol, lighting.skyMid, 0.28);
  ctx.beginPath();
  ctx.moveTo(x - w * 0.36, y - h * 0.62);
  ctx.lineTo(x - w * 0.20, y - h * 1.15);
  ctx.lineTo(x + w * 0.24, y - h * 1.15);
  ctx.lineTo(x + w * 0.38, y - h * 0.62);
  ctx.closePath();
  ctx.fill();

  // Specular hood rim & faint crimson cyber tail-light
  ctx.strokeStyle = rgba(lighting.rimColor, 0.38);
  ctx.lineWidth = Math.max(0.7, 1.0 * scale);
  ctx.beginPath();
  ctx.moveTo(x - w * 0.34, y - h * 0.65);
  ctx.lineTo(x + w * 0.34, y - h * 0.65);
  ctx.stroke();

  const tailX = side < 0 ? x + w * 0.32 : x - w * 0.42;
  ctx.fillStyle = rgba('#ff3b48', 0.82);
  ctx.fillRect(tailX, y - h * 0.48, 3.2 * scale, 1.8 * scale);
  ctx.restore();
}

function drawCanyonBuildingTier(ctx, tier, side, lighting, profile, hasBoss) {
  const rng = makeRng(seedFromString(lighting.biome) + tier.seed + (side < 0 ? 11 : 73));
  const eFar = roadEdgesAtWorldY(tier.wyFar);
  const eNear = roadEdgesAtWorldY(tier.wyNear);
  const walkFar = 10 + 6 * eFar.depth;
  const walkNear = 12 + 12 * eNear.depth;

  const sxFar = (side < 0 ? eFar.left : eFar.right) + side * walkFar;
  const sxNear = (side < 0 ? eNear.left : eNear.right) + side * walkNear;
  const outerX = side < 0 ? -4 : W + 4;

  // Skip if near edge already swept past screen boundary
  if (side < 0 && sxFar < -2 && sxNear < -2) return;
  if (side > 0 && sxFar > W + 2 && sxNear > W + 2) return;

  // Staggered realistic building heights so skyline steps up/down organically
  const heightMult = tier.seed === 202 ? 1.18 : tier.seed === 303 ? 0.92 : 1.05;
  const hFar = tier.hFar * heightMult * (0.88 + rng() * 0.28);
  const hNear = tier.hNear * heightMult * (0.88 + rng() * 0.26);
  const topFarY = eFar.sy - hFar;
  const topNearY = eNear.sy - hNear;

  const flank = profile.flank;

  // SPECIAL NON-BUILDING FLANK BIOMES
  if (flank === 'skybridge') {
    // Sleek neon aero-guardrail + aerodynamic glass-titanium wind pylons over cloud abyss
    ctx.save();
    const rFarY = eFar.sy - 12 * eFar.scale;
    const rNearY = eNear.sy - 18 * eNear.scale;
    ctx.fillStyle = rgba(lighting.neonPrimary, 0.16);
    drawPerspectiveQuad(ctx, sxFar, rFarY, sxNear, rNearY, sxNear, eNear.sy, sxFar, eFar.sy);
    ctx.fill();
    // Glowing top aero rail + mid rail
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.85);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(sxFar, rFarY);
    ctx.lineTo(sxNear, rNearY);
    ctx.stroke();
    ctx.strokeStyle = rgba('#ffffff', 0.48);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(sxFar, rFarY + 4 * eFar.scale);
    ctx.lineTo(sxNear, rNearY + 6 * eNear.scale);
    ctx.stroke();
    // Swept aerodynamic steel wind-pylon
    const pyH = 38 * eNear.scale;
    ctx.fillStyle = '#243a4e';
    ctx.beginPath();
    ctx.moveTo(sxNear, eNear.sy);
    ctx.lineTo(sxNear + side * 6 * eNear.scale, eNear.sy);
    ctx.lineTo(sxNear + side * 14 * eNear.scale, eNear.sy - pyH);
    ctx.lineTo(sxNear + side * 9 * eNear.scale, eNear.sy - pyH);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = rgba(lighting.neonPrimary, 0.9);
    ctx.beginPath();
    ctx.arc(sxNear + side * 11 * eNear.scale, eNear.sy - pyH, 2.2 * eNear.scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (flank === 'magma_chasm') {
    // Vivid glowing molten lava channel right beside causeway curb + jagged basalt volcanic crags behind!
    ctx.save();
    const channelW = Math.min(20 * eNear.scale, Math.abs(sxNear - outerX) * 0.48);
    const rockNearX = sxNear + side * channelW;
    const rockFarX = sxFar + side * (channelW * 0.65);

    // Bright molten orange-gold heat spill along road curb lip
    const heatG = ctx.createLinearGradient(sxNear, eNear.sy, rockNearX, eNear.sy);
    heatG.addColorStop(0, rgba('#ffdf64', 0.72));
    heatG.addColorStop(0.55, rgba('#ff6618', 0.56));
    heatG.addColorStop(1, rgba('#a82008', 0.25));
    ctx.fillStyle = heatG;
    drawPerspectiveQuad(ctx, sxFar, eFar.sy, rockFarX, eFar.sy, rockNearX, eNear.sy, sxNear, eNear.sy);
    ctx.fill();

    // Jagged obsidian basalt spire rising out of the lava behind the glowing channel
    if ((side < 0 && rockNearX > 4) || (side > 0 && rockNearX < W - 4)) {
      const spireG = ctx.createLinearGradient(rockNearX, topNearY + 24, outerX, eNear.sy);
      spireG.addColorStop(0, '#5a1e12');
      spireG.addColorStop(0.45, '#1e0b0a');
      spireG.addColorStop(1, '#100505');
      ctx.fillStyle = spireG;
      ctx.beginPath();
      ctx.moveTo(outerX, eNear.sy);
      ctx.lineTo(outerX, topNearY + 34);
      ctx.lineTo(rockNearX + side * 6, topNearY + 52);
      ctx.lineTo(rockFarX + side * 4, topFarY + 34);
      ctx.lineTo(rockFarX, eFar.sy);
      ctx.lineTo(rockNearX, eNear.sy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba('#ff9a38', 0.78);
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (flank === 'harbor_dock') {
    // Pier edge retaining wall + multi-tiered corrugated shipping containers over shimmering harbor water
    ctx.save();
    const chFar = 22 * eFar.scale;
    const chNear = 30 * eNear.scale;
    const palette = ['#21485e', '#6d2d30', '#4f4826', '#283f52'];
    const contCol = palette[(tier.seed + (side < 0 ? 0 : 1)) % palette.length];
    const contColTop = palette[(tier.seed + (side < 0 ? 2 : 3)) % palette.length];
    const contXOuter = sxNear + side * Math.min(54 * eNear.scale, Math.abs(sxNear - outerX));
    const contXOuterFar = sxFar + side * Math.min(36 * eFar.scale, Math.abs(sxFar - outerX));

    // Lower shipping container front face + perspective side face
    ctx.fillStyle = lerpColor(contCol, lighting.ambientDark, 0.42);
    drawPerspectiveQuad(ctx, contXOuter, eNear.sy - chNear, sxNear, eNear.sy - chNear, sxNear, eNear.sy, contXOuter, eNear.sy);
    ctx.fill();
    ctx.fillStyle = lerpColor(contCol, lighting.ambientDark, 0.18);
    drawPerspectiveQuad(ctx, sxFar, eFar.sy - chFar, sxNear, eNear.sy - chNear, sxNear, eNear.sy, sxFar, eFar.sy);
    ctx.fill();
    // Roof of lower container
    ctx.fillStyle = lerpColor(contCol, '#88b4cc', 0.22);
    drawPerspectiveQuad(ctx, contXOuterFar, eFar.sy - chFar, sxFar, eFar.sy - chFar, sxNear, eNear.sy - chNear, contXOuter, eNear.sy - chNear);
    ctx.fill();

    // Stacked upper container on alternating tiers for dramatic dock silhouette
    if (tier.seed === 101 || tier.seed === 303) {
      ctx.fillStyle = lerpColor(contColTop, lighting.ambientDark, 0.36);
      drawPerspectiveQuad(ctx, contXOuter, eNear.sy - chNear * 1.9, sxNear, eNear.sy - chNear * 1.9, sxNear, eNear.sy - chNear, contXOuter, eNear.sy - chNear);
      ctx.fill();
      ctx.fillStyle = lerpColor(contColTop, lighting.ambientDark, 0.14);
      drawPerspectiveQuad(ctx, sxFar, eFar.sy - chFar * 1.9, sxNear, eNear.sy - chNear * 1.9, sxNear, eNear.sy - chNear, sxFar, eFar.sy - chFar);
      ctx.fill();
    }

    // Crisp rim highlight + white industrial hazard stencil & amber maritime beacon
    ctx.strokeStyle = rgba(lighting.rimColor, 0.45);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sxFar, eFar.sy - chFar);
    ctx.lineTo(sxNear, eNear.sy - chNear);
    ctx.lineTo(sxNear, eNear.sy);
    ctx.stroke();
    ctx.fillStyle = rgba(lighting.neonSecondary, 0.65);
    drawPerspectiveQuad(ctx, sxFar, eFar.sy - chFar * 0.56, sxNear, eNear.sy - chNear * 0.56, sxNear, eNear.sy - chNear * 0.44, sxFar, eFar.sy - chFar * 0.44);
    ctx.fill();
    ctx.restore();
    return;
  }

  // STANDARD 3D PERSPECTIVE URBAN / BIOME CANYON ARCHITECTURE (BOTH FRONT + SIDE FACADES!)
  ctx.save();
  const baseDark = lerpColor(lighting.ambientDark, lighting.skyMid, 0.30);
  const frontDark = lerpColor(lighting.ambientDark, lighting.skyMid, 0.20);
  const frontLeft = side < 0 ? outerX : sxNear;
  const frontRight = side < 0 ? sxNear : outerX;
  const frontW = Math.max(0, frontRight - frontLeft);
  const frontH = Math.max(10, eNear.sy - topNearY);

  // 1. Roof plane receding into distance
  ctx.fillStyle = lerpColor(lighting.ambientDark, lighting.skyHorizon, 0.26);
  drawPerspectiveQuad(ctx, outerX, topFarY, sxFar, topFarY, sxNear, topNearY, outerX, topNearY);
  ctx.fill();

  // 2. FRONT-FACING WALL (facing camera/Hero — packed with architectural floors, lit windows & cyber billboards!)
  const frontGrad = ctx.createLinearGradient(frontLeft, topNearY, frontRight, eNear.sy);
  frontGrad.addColorStop(0, lerpColor(frontDark, lighting.skyHorizon, 0.16));
  frontGrad.addColorStop(0.6, frontDark);
  frontGrad.addColorStop(1, lerpColor(lighting.ambientDark, '#05070c', 0.35));
  ctx.fillStyle = frontGrad;
  ctx.fillRect(frontLeft, topNearY, frontW, frontH);

  // Front facade architectural details (floors, glowing window grid, wall billboard, balconies)
  const floors = 5 + Math.floor(rng() * 3);
  const neonA = lighting.neonPrimary;
  const neonB = lighting.neonSecondary;
  const storeCol = (tier.seed + (side < 0 ? 0 : 1)) % 2 === 0 ? neonA : neonB;

  if (frontW > 10) {
    // Horizontal concrete floor slabs & lit apartment/office window rows across front facade!
    const winStepX = Math.max(4.5, 6.2 * eNear.scale);
    const pad = 4;
    for (let fl = 1; fl <= floors; fl++) {
      const fy = topNearY + (frontH * fl) / (floors + 1);
      // Dark floor ledge shadow
      ctx.fillStyle = rgba('#04070c', 0.58);
      ctx.fillRect(frontLeft, fy, frontW, 1.6);
      // Subtle top highlight on concrete ledge
      ctx.fillStyle = rgba(lighting.rimColor, 0.12);
      ctx.fillRect(frontLeft, fy - 0.8, frontW, 0.8);

      if (fl < floors) {
        const winH = Math.max(2.0, 3.6 * eNear.scale);
        const wy = fy - winH - 2.0;
        const winW = winStepX * 0.58;
        for (let wx = frontLeft + pad; wx < frontRight - pad - winW; wx += winStepX) {
          const r = rng();
          if (r < 0.42) {
            const wCol = r < 0.22 ? '#ffd996' : r < 0.33 ? neonA : neonB;
            ctx.fillStyle = rgba(wCol, 0.34 + rng() * 0.34);
            ctx.fillRect(wx, wy, winW, winH);
          } else if (r < 0.65) {
            ctx.fillStyle = rgba(lighting.skyMid, 0.26);
            ctx.fillRect(wx, wy, winW, winH);
          }
        }
      }
    }

    // Large glowing Cyberpunk Wall Holo-Billboard mounted on the front facade!
    if (frontW > 22 && (tier.seed === 202 || tier.seed === 303 || tier.seed === 101)) {
      const bw = Math.min(frontW - 10, 26 * eNear.scale);
      const bh = Math.min(frontH * 0.34, 34 * eNear.scale);
      const bx = side < 0 ? sxNear - bw - 5 : sxNear + 5;
      const by = topNearY + frontH * 0.22;
      const bCol = tier.seed === 202 ? neonB : neonA;

      const bhGlow = ctx.createRadialGradient(bx + bw * 0.5, by + bh * 0.5, 2, bx + bw * 0.5, by + bh * 0.5, bw * 1.1);
      bhGlow.addColorStop(0, rgba(bCol, 0.32));
      bhGlow.addColorStop(1, rgba(bCol, 0));
      ctx.fillStyle = bhGlow;
      ctx.fillRect(bx - bw * 0.6, by - bh * 0.4, bw * 2.2, bh * 1.8);

      const bGrad = ctx.createLinearGradient(bx, by, bx, by + bh);
      bGrad.addColorStop(0, rgba(bCol, 0.36));
      bGrad.addColorStop(1, rgba(lighting.ambientDark, 0.92));
      ctx.fillStyle = bGrad;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = rgba(bCol, 0.85);
      ctx.lineWidth = 1.1;
      ctx.strokeRect(bx, by, bw, bh);
      // Stylized cyber typography / bar graphics on billboard
      ctx.fillStyle = rgba('#ffffff', 0.72);
      ctx.fillRect(bx + 2.5, by + 3, bw * 0.65, 2.2);
      ctx.fillStyle = rgba(bCol, 0.88);
      for (let ly = by + 8; ly < by + bh - 3; ly += 4.2) {
        ctx.fillRect(bx + 2.5, ly, bw * (0.4 + ((ly * 11) % 5) * 0.1), 1.8);
      }
    }

    // Glowing front ground-level storefront awning & spill
    const stH = 18 * eNear.scale;
    ctx.fillStyle = rgba(storeCol, 0.22);
    ctx.fillRect(frontLeft, eNear.sy - stH, frontW, stH - 1);
    ctx.fillStyle = rgba(storeCol, 0.78);
    ctx.fillRect(frontLeft, eNear.sy - stH, frontW, 1.8);
  }

  // 3. PERSPECTIVE STREET-FACING SIDE FACADE (angled inward along boulevard!)
  const facadeGrad = ctx.createLinearGradient(sxNear, topNearY, sxNear, eNear.sy);
  facadeGrad.addColorStop(0, lerpColor(baseDark, lighting.skyHorizon, 0.28));
  facadeGrad.addColorStop(0.55, baseDark);
  facadeGrad.addColorStop(1, lerpColor(lighting.ambientDark, '#05070c', 0.40));
  ctx.fillStyle = facadeGrad;
  drawPerspectiveQuad(ctx, sxFar, topFarY, sxNear, topNearY, sxNear, eNear.sy, sxFar, eFar.sy);
  ctx.fill();

  // Perspective floor ledges & glowing window bands receding cleanly along side wall
  for (let fl = 1; fl <= floors; fl++) {
    const frac = fl / (floors + 1);
    const yFar = topFarY + (eFar.sy - topFarY) * frac;
    const yNear = topNearY + (eNear.sy - topNearY) * frac;
    ctx.strokeStyle = rgba('#04070c', 0.60);
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(sxFar, yFar);
    ctx.lineTo(sxNear, yNear);
    ctx.stroke();

    if (fl < floors && rng() < 0.72) {
      const winCol = rng() < 0.48 ? '#ffd68e' : storeCol;
      const winH = Math.max(1.8, 3.8 * eNear.scale);
      ctx.fillStyle = rgba(winCol, 0.36 + rng() * 0.30);
      drawPerspectiveQuad(
        ctx,
        sxFar, yFar - winH * 0.7,
        sxNear, yNear - winH,
        sxNear, yNear - 1.2,
        sxFar, yFar - 0.8
      );
      ctx.fill();
    }
  }

  // Crisp glowing vertical corner rim highlight facing the neon street
  ctx.strokeStyle = rgba(hasBoss ? '#ff6458' : lighting.rimColor, 0.52);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(sxNear, topNearY);
  ctx.lineTo(sxNear, eNear.sy);
  ctx.stroke();

  // Roofline neon trim / cornice highlight
  ctx.strokeStyle = rgba(lighting.keyLight, 0.42);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(outerX, topNearY);
  ctx.lineTo(sxNear, topNearY);
  ctx.lineTo(sxFar, topFarY);
  ctx.stroke();

  // Ground-floor neon storefront glow spilling onto the wet sidewalk
  const storeHFar = 14 * eFar.scale;
  const storeHNear = 21 * eNear.scale;
  ctx.fillStyle = rgba(storeCol, 0.28);
  drawPerspectiveQuad(
    ctx,
    sxFar, eFar.sy - storeHFar,
    sxNear, eNear.sy - storeHNear,
    sxNear, eNear.sy - 2,
    sxFar, eFar.sy - 1
  );
  ctx.fill();
  ctx.strokeStyle = rgba(storeCol, 0.90);
  ctx.lineWidth = Math.max(1.4, 2.2 * eNear.scale);
  ctx.beginPath();
  ctx.moveTo(sxFar, eFar.sy - storeHFar);
  ctx.lineTo(sxNear, eNear.sy - storeHNear);
  ctx.stroke();

  // Projecting vertical glowing Cyberpunk neon blade-sign over sidewalk
  const signT = 0.54;
  const signX = sxFar + (sxNear - sxFar) * signT - side * (4.2 * eNear.scale);
  const signBaseY = eFar.sy + (eNear.sy - eFar.sy) * signT - 26 * eNear.scale;
  const signH = 28 * eNear.scale;
  const signW = Math.max(4.0, 6.8 * eNear.scale);
  const sg = ctx.createRadialGradient(signX, signBaseY - signH * 0.5, 1, signX, signBaseY - signH * 0.5, 26 * eNear.scale);
  sg.addColorStop(0, rgba(storeCol, 0.44));
  sg.addColorStop(1, rgba(storeCol, 0));
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(signX, signBaseY - signH * 0.5, 26 * eNear.scale, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = rgba('#060912', 0.92);
  ctx.fillRect(signX - signW * 0.5, signBaseY - signH, signW, signH);
  ctx.strokeStyle = rgba(storeCol, 0.95);
  ctx.lineWidth = 1.2;
  ctx.strokeRect(signX - signW * 0.5, signBaseY - signH, signW, signH);
  ctx.fillStyle = rgba(storeCol, 0.90);
  for (let gy = signBaseY - signH + 3; gy < signBaseY - 3; gy += 3.6) {
    ctx.fillRect(signX - signW * 0.3, gy, signW * 0.6, 1.6);
  }

  // Biome-specific architectural ornaments on flanks
  if (flank === 'ice_crystals' || flank === 'ice_bunker') {
    const cx = sxNear - side * (4 * eNear.scale);
    ctx.fillStyle = rgba('#82f4ff', 0.72);
    ctx.beginPath();
    ctx.moveTo(cx, eNear.sy - 26 * eNear.scale);
    ctx.lineTo(cx + 7 * eNear.scale, eNear.sy);
    ctx.lineTo(cx - 6 * eNear.scale, eNear.sy);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = rgba('#ffffff', 0.45);
    ctx.beginPath();
    ctx.moveTo(cx, eNear.sy - 26 * eNear.scale);
    ctx.lineTo(cx + 2 * eNear.scale, eNear.sy);
    ctx.lineTo(cx - 2 * eNear.scale, eNear.sy);
    ctx.closePath();
    ctx.fill();
  } else if (flank === 'gilded_colonnade' || flank === 'temple_pillars') {
    // Glowing gilded runic vertical pillar bands
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.76);
    ctx.lineWidth = 2.2 * eNear.scale;
    ctx.beginPath();
    ctx.moveTo(sxNear - side * 2, topNearY + 8);
    ctx.lineTo(sxNear - side * 2, eNear.sy - 6);
    ctx.stroke();
    ctx.strokeStyle = rgba(lighting.neonSecondary, 0.58);
    ctx.lineWidth = 1.2 * eNear.scale;
    ctx.beginPath();
    ctx.moveTo(sxNear + side * 8 * eNear.scale, topNearY + 14);
    ctx.lineTo(sxNear + side * 8 * eNear.scale, eNear.sy - 8);
    ctx.stroke();
  } else if (flank === 'gothic_arches') {
    // Illuminated crimson-rose gothic lancet arch recessed on front face
    if (frontW > 14) {
      const ax = side < 0 ? sxNear - frontW * 0.45 : sxNear + frontW * 0.45;
      const aw = Math.min(14, frontW * 0.34);
      const ay = eNear.sy - 32 * eNear.scale;
      ctx.fillStyle = rgba(lighting.neonPrimary, 0.34);
      ctx.beginPath();
      ctx.moveTo(ax - aw * 0.5, eNear.sy - 4);
      ctx.lineTo(ax - aw * 0.5, ay);
      ctx.quadraticCurveTo(ax, ay - 12 * eNear.scale, ax + aw * 0.5, ay);
      ctx.lineTo(ax + aw * 0.5, eNear.sy - 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba(lighting.neonPrimary, 0.72);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawFlankingCanyon(ctx, lighting, profile, hasBoss) {
  // Draw back-to-front canyon tiers on left & right
  for (let i = 0; i < CANYON_TIERS.length; i++) {
    const tier = CANYON_TIERS[i];
    drawCanyonBuildingTier(ctx, tier, -1, lighting, profile, hasBoss);
    drawCanyonBuildingTier(ctx, tier, 1, lighting, profile, hasBoss);
  }

  // Tall Vice-City backlit palm trees rising along coastal/wasteland/canyon sidewalks
  if (profile.palms) {
    for (const [wy, side] of [[68, -1], [94, 1], [198, -1], [224, 1], [326, -1], [352, 1]]) {
      const e = roadEdgesAtWorldY(wy);
      const px = (side < 0 ? e.left - 8 * e.scale : e.right + 8 * e.scale);
      drawPalmSilhouette(ctx, px, e.sy, e.scale * 1.28, -side, lighting);
    }
  }

  // Concrete Jersey Barriers & Abandoned Cyber-Car Silhouettes tucked along shoulders
  for (const [wy, side] of [[176, -1], [260, 1], [356, -1]]) {
    const e = roadEdgesAtWorldY(wy);
    const bx = side < 0 ? e.left + 8 * e.scale : e.right - 8 * e.scale;
    drawAbandonedCar(ctx, bx, e.sy, e.scale * 0.94, side, lighting);
  }

  for (const [wy, side] of [[104, 1], [220, -1], [336, 1], [412, -1]]) {
    const e = roadEdgesAtWorldY(wy);
    const jx = side < 0 ? e.left + 3 * e.scale : e.right - 3 * e.scale;
    const jw = 12 * e.scale;
    const jh = 5.5 * e.scale;
    ctx.fillStyle = '#2d3742';
    ctx.fillRect(jx - jw * 0.5, e.sy - jh, jw, jh);
    ctx.fillStyle = '#687b8c';
    ctx.fillRect(jx - jw * 0.5, e.sy - jh, jw, 1.5 * e.scale);
    ctx.fillStyle = rgba('#f4c048', 0.72);
    ctx.fillRect(jx - jw * 0.25, e.sy - jh * 0.55, jw * 0.5, 1.4 * e.scale);
  }

  // Cantilevered Cyberpunk Streetlamp Poles reaching cleanly OVER the road curbs!
  if (profile.streetLamps) {
    for (const wy of STREET_LAMP_WYS) {
      const e = roadEdgesAtWorldY(wy);
      for (const side of [-1, 1]) {
        const baseX = (side < 0 ? e.left - 2 * e.scale : e.right + 2 * e.scale);
        if (baseX < -22 || baseX > W + 22) continue;
        const poleH = 48 * e.scale;
        const armLen = 22 * e.scale;
        const headX = baseX - side * armLen;
        const headY = e.sy - poleH;

        ctx.strokeStyle = '#141d26';
        ctx.lineWidth = Math.max(1.4, 2.6 * e.scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(baseX, e.sy);
        ctx.lineTo(baseX, headY + 3 * e.scale);
        ctx.lineTo(headX, headY);
        ctx.stroke();

        // Metallic rim highlight on pole & lamp housing bar
        ctx.strokeStyle = rgba(lighting.rimColor, 0.45);
        ctx.lineWidth = Math.max(0.7, 1.0 * e.scale);
        ctx.beginPath();
        ctx.moveTo(baseX - side * 0.7, e.sy);
        ctx.lineTo(baseX - side * 0.7, headY + 3 * e.scale);
        ctx.lineTo(headX, headY);
        ctx.stroke();
      }
    }
  }

  // Seamless Atmospheric Horizon Distance Mist (bridges sky into far boulevard & canyon!)
  const fogGrad = ctx.createLinearGradient(0, HORIZON_Y - 18, 0, FIELD_TOP_Y + 145);
  fogGrad.addColorStop(0, rgba(lighting.fogColor, 0));
  fogGrad.addColorStop(0.14, rgba(lighting.fogColor, 0.62));
  fogGrad.addColorStop(0.36, rgba(lighting.fogColor, 0.30));
  fogGrad.addColorStop(0.70, rgba(lighting.fogColor, 0.08));
  fogGrad.addColorStop(1, rgba(lighting.fogColor, 0));
  ctx.fillStyle = fogGrad;
  ctx.fillRect(0, HORIZON_Y - 18, W, 168);
}

// =========================================================================
// STATIC CACHE BUILDER (2× RETINA OFFSCREEN BACKDROP PER BIOME + BOSS)
// =========================================================================
function renderStaticBackdrop(ctx, lighting, profile, hasBoss) {
  drawStaticSky(ctx, lighting, profile, hasBoss);
  drawStaticHorizonSkyline(ctx, lighting, profile, hasBoss);
  drawStaticBoulevard(ctx, lighting, profile, hasBoss);

  // Lower wall trench shadow & base deck underfill (keeps frame solid beneath rampart)
  const trenchGrad = ctx.createLinearGradient(0, FENCE_BASE_Y - 6, 0, PARAPET_TOP_Y + 4);
  trenchGrad.addColorStop(0, rgba('#05080d', 0.25));
  trenchGrad.addColorStop(0.45, '#121922');
  trenchGrad.addColorStop(1, '#080c12');
  ctx.fillStyle = trenchGrad;
  ctx.fillRect(0, FENCE_BASE_Y - 6, W, PARAPET_TOP_Y + 10 - (FENCE_BASE_Y - 6));

  ctx.fillStyle = '#0e141c';
  ctx.fillRect(0, PARAPET_TOP_Y, W, H - PARAPET_TOP_Y);
}

function getCachedBackdrop(lighting, profile, hasBoss) {
  const key = `${lighting.biome}|${hasBoss ? 1 : 0}`;
  const hit = STATIC_CACHE.get(key);
  if (hit) {
    // Refresh LRU order
    STATIC_CACHE.delete(key);
    STATIC_CACHE.set(key, hit);
    return hit;
  }
  const surface = createOffscreenSurface(W * CACHE_SCALE, H * CACHE_SCALE);
  if (!surface) return null;
  surface.ctx.save();
  if (typeof surface.ctx.scale === 'function') {
    surface.ctx.scale(CACHE_SCALE, CACHE_SCALE);
  }
  renderStaticBackdrop(surface.ctx, lighting, profile, hasBoss);
  surface.ctx.restore();

  if (STATIC_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = STATIC_CACHE.keys().next().value;
    if (oldestKey !== undefined) STATIC_CACHE.delete(oldestKey);
  }
  STATIC_CACHE.set(key, surface.canvas);
  return surface.canvas;
}

// =========================================================================
// LIVE ANIMATED LAYERS (60 FPS LIGHTWEIGHT DYNAMIC EFFECTS)
// =========================================================================
function drawLiveSkyAnimation(ctx, lighting, profile, time, reduced, hasBoss) {
  // 1. Polar / Sanctum Volumetric Aurora Borealis Vertical Curtains
  if (!hasBoss && lighting.weather === 'aurora') {
    ctx.save();
    for (let s = 0; s < 22; s++) {
      const f = s / 21;
      const ax = 16 + f * (W - 32);
      const undulate = reduced ? 0 : Math.sin(time * 1.2 + f * 5.2) * 8;
      const baseY = 48 + Math.sin(f * Math.PI * 2.1 + 0.6) * 14 + undulate;
      const rayH = 26 + Math.sin(f * 7.4 + (reduced ? 0 : time * 1.6)) * 10;
      const col = s % 3 === 0 ? lighting.neonSecondary : lighting.neonPrimary;
      const alpha = (0.14 + 0.14 * Math.sin(f * Math.PI)) * (reduced ? 0.9 : 0.72 + 0.28 * Math.sin(time * 2.2 + s * 0.7));
      const rg = ctx.createLinearGradient(ax, baseY - rayH, ax, baseY + 6);
      rg.addColorStop(0, rgba(col, 0));
      rg.addColorStop(0.55, rgba(col, alpha));
      rg.addColorStop(0.88, rgba('#ffffff', alpha * 0.55));
      rg.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = rg;
      ctx.fillRect(ax - 7, baseY - rayH, 14, rayH + 6);
    }
    ctx.restore();
  }

  // 2. Subtle Twinkling Stars
  for (let i = 0; i < STARS.length; i++) {
    const [sx, sy, sr, warm] = STARS[i];
    const tw = reduced ? 0.72 : 0.35 + 0.65 * Math.sin(time * 2.1 + i * 1.9);
    ctx.save();
    ctx.globalAlpha = tw * (hasBoss ? 0.38 : 0.78);
    ctx.fillStyle = warm ? '#ffe8a8' : '#d8f4ff';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 3. Distant City Sweeping Sky-Beams (subtle Cyberpunk atmosphere)
  if (!reduced) {
    ctx.save();
    for (const [bx, col, spd, phase] of [
      [78, lighting.neonPrimary, 0.55, 0.3],
      [282, lighting.neonSecondary, 0.48, 2.4],
    ]) {
      const ang = Math.sin(time * spd + phase) * 0.32;
      const topX = bx + Math.sin(ang) * 96;
      const beamG = ctx.createLinearGradient(bx, HORIZON_Y, topX, 6);
      beamG.addColorStop(0, rgba(col, 0.16));
      beamG.addColorStop(0.55, rgba(col, 0.05));
      beamG.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = beamG;
      ctx.beginPath();
      ctx.moveTo(bx - 3, HORIZON_Y);
      ctx.lineTo(bx + 3, HORIZON_Y);
      ctx.lineTo(topX + 18, 6);
      ctx.lineTo(topX - 18, 6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 4. Pulsing Red Aviation Warning Beacons on Skyscraper Antennas
  const beacons = [
    [28, 30, 0.0], [68, 42, 1.1], [100, 62, 2.2],
    [258, 60, 0.7], [308, 28, 1.8], [344, 34, 2.9],
  ];
  for (let i = 0; i < beacons.length; i++) {
    const [bx, by, ph] = beacons[i];
    const pulse = reduced ? 0.8 : 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(time * 3.4 + ph), 3);
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.fillStyle = rgba('#ff3448', 0.34);
    ctx.beginPath();
    ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff6a76';
    ctx.beginPath();
    ctx.arc(bx, by, 1.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 5. Flying AV / Spinner Traffic Light Trails streaking across the Night City skyline
  if (profile.avTraffic && !reduced) {
    ctx.save();
    for (let i = 0; i < 4; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      const spd = 28 + i * 11;
      const raw = ((time * spd + i * 97) % (W + 80)) - 40;
      const ax = dir > 0 ? raw : W - raw;
      const ay = 52 + i * 10;
      const col = dir > 0 ? lighting.neonPrimary : '#ff465c';
      const trailGrad = ctx.createLinearGradient(ax, ay, ax - dir * 18, ay);
      trailGrad.addColorStop(0, rgba(col, 0.85));
      trailGrad.addColorStop(1, rgba(col, 0));
      ctx.strokeStyle = trailGrad;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - dir * 18, ay);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ax - 0.8, ay - 0.7, 1.6, 1.4);
    }
    ctx.restore();
  }

  // 6. Storm Lightning Distant Flash (storm_tower / doomsday)
  if ((lighting.weather === 'storm' || lighting.biome === 'doomsday') && !reduced) {
    const boltCycle = Math.sin(time * 1.9) * Math.sin(time * 7.3);
    if (boltCycle > 0.86) {
      const alpha = (boltCycle - 0.86) * 2.2;
      ctx.save();
      ctx.fillStyle = rgba(lighting.keyLight, Math.min(0.22, alpha));
      ctx.fillRect(0, 0, W, HORIZON_Y);
      ctx.strokeStyle = rgba('#ffffff', Math.min(0.85, alpha * 3));
      ctx.lineWidth = 1.4;
      const lx = 110 + ((Math.floor(time * 2) * 89) % 140);
      ctx.beginPath();
      ctx.moveTo(lx, 4);
      ctx.lineTo(lx - 7, 34);
      ctx.lineTo(lx + 4, 58);
      ctx.lineTo(lx - 5, 86);
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawWetRainPuddles(ctx, lighting, profile, time, reduced, muzzleFlash) {
  const density = profile.puddleDensity ?? 1.0;
  const shown = Math.max(2, Math.round(ROAD_PUDDLES.length * Math.min(1, density)));
  const isToxic = profile.roadStyle === 'toxic_wet';
  const isLava = profile.roadStyle === 'lava_cracks';

  for (let i = 0; i < shown; i++) {
    const pd = ROAD_PUDDLES[i];
    const sp = projectSpan(pd.wx, pd.wy, pd.rx * 1.25, pd.ry * 1.12);
    const fade = 1 - sp.fog * 0.72;
    if (fade <= 0.1) continue;

    ctx.save();
    // 1. Softly feathered dark wet-asphalt mirror stain (multi-lobe radial gradients, zero hard border!)
    const lobes = [
      [0, 0, 1.0, 0.85],
      [0.42, 0.16, 0.62, 0.56],
      [-0.44, -0.10, 0.58, 0.50],
    ];
    for (let l = 0; l < lobes.length; l++) {
      const [ox, oy, sx, sy] = lobes[l];
      const lx = sp.sx + sp.rx * ox;
      const ly = sp.sy + sp.ry * oy;
      const lrx = Math.max(2, sp.rx * sx);
      const lry = Math.max(1.5, sp.ry * sy);
      const darkG = ctx.createRadialGradient(lx, ly, lrx * 0.08, lx, ly, lrx);
      if (isToxic) {
        darkG.addColorStop(0, rgba('#15361a', 0.56 * fade));
        darkG.addColorStop(0.65, rgba('#0c2210', 0.28 * fade));
        darkG.addColorStop(1, rgba('#0c2210', 0));
      } else if (isLava) {
        darkG.addColorStop(0, rgba('#30100a', 0.54 * fade));
        darkG.addColorStop(0.65, rgba('#1c0806', 0.26 * fade));
        darkG.addColorStop(1, rgba('#1c0806', 0));
      } else {
        darkG.addColorStop(0, rgba(lighting.ambientDark, 0.58 * fade));
        darkG.addColorStop(0.60, rgba(lighting.ambientDark, 0.28 * fade));
        darkG.addColorStop(1, rgba(lighting.ambientDark, 0));
      }
      ctx.fillStyle = darkG;
      drawEllipsePath(ctx, lx, ly, lrx, lry);
      ctx.fill();
    }

    // 2. Soft ray-traced neon sky & building specular reflection smears melting into the puddle!
    const shimmer = reduced ? 0 : Math.sin(time * 3.6 + pd.seed) * 1.4;
    const reflColA = isToxic ? '#86ff5c' : isLava ? '#ffa438' : lighting.neonPrimary;
    const reflColB = isToxic ? '#e6ff5c' : isLava ? '#ff4418' : lighting.neonSecondary;
    const reflSky = isToxic ? '#4ee048' : isLava ? '#ff6c20' : lighting.puddleSky;

    // Reflected sky horizon gleam across puddle core
    const skyG = ctx.createRadialGradient(sp.sx, sp.sy, 1, sp.sx, sp.sy, Math.max(3, sp.rx * 0.92));
    skyG.addColorStop(0, rgba(reflSky, (0.28 + muzzleFlash * 0.14) * fade));
    skyG.addColorStop(0.55, rgba(reflColA, 0.14 * fade));
    skyG.addColorStop(1, rgba(reflSky, 0));
    ctx.fillStyle = skyG;
    drawEllipsePath(ctx, sp.sx, sp.sy, sp.rx * 0.92, sp.ry * 0.64);
    ctx.fill();

    // Softly tapered vertical neon specular columns inside puddle
    for (const [ox, rxF, ryF, col, a] of [
      [-0.36, 0.24, 0.72, reflColA, 0.34],
      [0.04,  0.18, 0.60, lighting.keyLight, 0.24],
      [0.34,  0.24, 0.68, reflColB, 0.32],
    ]) {
      const bx = sp.sx + sp.rx * ox + shimmer * (ox < 0 ? 0.5 : -0.5);
      const brx = Math.max(1.5, sp.rx * rxF);
      const bry = Math.max(1.2, sp.ry * ryF);
      const bg = ctx.createRadialGradient(bx, sp.sy, 0.5, bx, sp.sy, Math.max(brx, bry));
      bg.addColorStop(0, rgba(col, (a + muzzleFlash * 0.20) * fade));
      bg.addColorStop(0.55, rgba(col, (a * 0.45 + muzzleFlash * 0.10) * fade));
      bg.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = bg;
      drawEllipsePath(ctx, bx, sp.sy, brx, bry);
      ctx.fill();
    }

    // Dynamic gunfire specular bounce flash on near/mid wet puddles!
    if (muzzleFlash > 0.02 && sp.depth > 0.30) {
      const fg = ctx.createRadialGradient(sp.sx, sp.sy, 1, sp.sx, sp.sy, Math.max(3, sp.rx * 0.85));
      fg.addColorStop(0, rgba('#ffe8ad', Math.min(0.42, muzzleFlash * 0.40 * sp.depth)));
      fg.addColorStop(1, rgba('#ffe8ad', 0));
      ctx.fillStyle = fg;
      drawEllipsePath(ctx, sp.sx, sp.sy, sp.rx * 0.85, sp.ry * 0.62);
      ctx.fill();
    }

    // Subtle raindrop expanding ripple ring in wet biomes
    if (!reduced && (lighting.weather === 'rain' || lighting.weather === 'storm')) {
      const cyc = (time * 0.95 + pd.seed * 0.13) % 1;
      ctx.strokeStyle = rgba('#e4f8ff', (1 - cyc) * 0.30 * fade);
      ctx.lineWidth = 0.75;
      drawEllipsePath(ctx, sp.sx + (pd.seed % 9 - 4), sp.sy, sp.rx * 0.08 + cyc * sp.rx * 0.38, sp.ry * 0.08 + cyc * sp.ry * 0.38);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawStreetlampCones(ctx, lighting, profile, time, reduced) {
  if (!profile.streetLamps) return;
  ctx.save();
  for (let i = 0; i < STREET_LAMP_WYS.length; i++) {
    const wy = STREET_LAMP_WYS[i];
    const e = roadEdgesAtWorldY(wy);
    const fade = 1 - e.fog * 0.65;
    for (const side of [-1, 1]) {
      const baseX = (side < 0 ? e.left - 2 * e.scale : e.right + 2 * e.scale);
      if (baseX < -22 || baseX > W + 22) continue;
      const poleH = 48 * e.scale;
      const armLen = 22 * e.scale;
      const headX = baseX - side * armLen;
      const headY = e.sy - poleH;
      const lampCol = i % 2 === 0 ? lighting.keyLight : lighting.neonPrimary;
      const flicker = reduced ? 1 : (i === 1 && side === 1 ? (0.86 + 0.14 * Math.sin(time * 19)) : 1);

      // Volumetric downward light cone onto wet asphalt
      const coneW = 28 * e.scale;
      const coneG = ctx.createLinearGradient(headX, headY, headX, e.sy + 10 * e.scale);
      coneG.addColorStop(0, rgba(lampCol, 0.30 * fade * flicker));
      coneG.addColorStop(0.55, rgba(lampCol, 0.10 * fade * flicker));
      coneG.addColorStop(1, rgba(lampCol, 0));
      ctx.fillStyle = coneG;
      ctx.beginPath();
      ctx.moveTo(headX - 2.6 * e.scale, headY);
      ctx.lineTo(headX + 2.6 * e.scale, headY);
      ctx.lineTo(headX + coneW, e.sy + 10 * e.scale);
      ctx.lineTo(headX - coneW, e.sy + 10 * e.scale);
      ctx.closePath();
      ctx.fill();

      // Glowing specular asphalt pool + smeared vertical wet streak beneath streetlamp
      const poolG = ctx.createRadialGradient(headX, e.sy + 2 * e.scale, 1, headX, e.sy + 2 * e.scale, coneW * 1.05);
      poolG.addColorStop(0, rgba(lampCol, 0.30 * fade * flicker));
      poolG.addColorStop(1, rgba(lampCol, 0));
      ctx.fillStyle = poolG;
      drawEllipsePath(ctx, headX, e.sy + 2 * e.scale, coneW * 1.05, 9 * e.scale);
      ctx.fill();

      const streakG = ctx.createLinearGradient(headX, e.sy, headX, e.sy + 24 * e.scale);
      streakG.addColorStop(0, rgba(lampCol, 0.32 * fade * flicker));
      streakG.addColorStop(1, rgba(lampCol, 0));
      ctx.fillStyle = streakG;
      ctx.fillRect(headX - 3.5 * e.scale, e.sy, 7 * e.scale, 24 * e.scale);

      // Bright LED fixture bar + crisp lens flare halo
      const bulbG = ctx.createRadialGradient(headX, headY, 0.6, headX, headY, 11 * e.scale);
      bulbG.addColorStop(0, rgba('#ffffff', 0.98 * flicker));
      bulbG.addColorStop(0.32, rgba(lampCol, 0.80 * flicker));
      bulbG.addColorStop(1, rgba(lampCol, 0));
      ctx.fillStyle = bulbG;
      ctx.beginPath();
      ctx.arc(headX, headY, 11 * e.scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawWallSearchlights(ctx, lighting, time, reduced, hasBoss) {
  // Twin sweeping volumetric searchlight cones mounted high on the fortress wall
  // illuminating the kill-zone below (drawn in drawWorld so beams wash under/around zombies)
  const sweep = reduced ? 0 : Math.sin(time * 0.85) * 34;
  const originY = FENCE_BASE_Y + 6;
  const targetY = FIELD_TOP_Y + 84;
  const beamCol = hasBoss ? '#ff7a64' : lighting.searchlight;

  ctx.save();
  for (const [lx, dir] of [[78, -1], [282, 1]]) {
    const tipX = lx + sweep * dir + dir * 18;
    const beamGrad = ctx.createLinearGradient(lx, originY, tipX, targetY);
    beamGrad.addColorStop(0, rgba(beamCol, hasBoss ? 0.26 : 0.20));
    beamGrad.addColorStop(0.38, rgba(beamCol, hasBoss ? 0.11 : 0.08));
    beamGrad.addColorStop(0.78, rgba(beamCol, 0.025));
    beamGrad.addColorStop(1, rgba(beamCol, 0));
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(lx - 8, originY);
    ctx.lineTo(lx + 8, originY);
    ctx.lineTo(tipX + 68, targetY);
    ctx.lineTo(tipX - 68, targetY);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawBackdropWeather(ctx, lighting, profile, time, reduced, hasBoss) {
  if (reduced) return;
  const w = lighting.weather;

  if (w === 'rain' || w === 'storm') {
    const count = w === 'storm' ? 30 : 18;
    ctx.save();
    ctx.strokeStyle = rgba(lerpColor('#c6e6ff', lighting.neonPrimary, 0.25), w === 'storm' ? 0.30 : 0.20);
    ctx.lineWidth = 0.9;
    for (let i = 0; i < count; i++) {
      const rx = ((i * 59 + time * (55 + (i % 3) * 18)) % (W + 24)) - 12;
      const ry = HORIZON_Y + ((i * 83 + time * (260 + (i % 4) * 45)) % (FENCE_BASE_Y - HORIZON_Y));
      const len = 9 + (i % 3) * 4;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 2.6, ry + len);
      ctx.stroke();
    }
    ctx.restore();
  } else if (w === 'snow') {
    ctx.save();
    ctx.fillStyle = 'rgba(226, 248, 255, 0.56)';
    for (let i = 0; i < 20; i++) {
      const fx = ((i * 53 + Math.sin(time * 1.4 + i) * 14 + time * 14) % W + W) % W;
      const fy = HORIZON_Y + ((i * 71 + time * (28 + (i % 3) * 12)) % (FENCE_BASE_Y - HORIZON_Y));
      ctx.beginPath();
      ctx.arc(fx, fy, 1.0 + (i % 3) * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (w === 'embers' || w === 'spores') {
    ctx.save();
    const col = w === 'embers' ? '#ff8e3c' : lighting.neonPrimary;
    for (let i = 0; i < 16; i++) {
      const fx = ((i * 67 + Math.sin(time * 2.0 + i * 1.3) * 18) % W + W) % W;
      const fy = FENCE_BASE_Y - ((i * 49 + time * (24 + (i % 3) * 10)) % (FENCE_BASE_Y - HORIZON_Y));
      ctx.fillStyle = rgba(col, 0.35 + (i % 3) * 0.16);
      ctx.beginPath();
      ctx.arc(fx, fy, 1.1 + (i % 2) * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Harbor shimmering water ripples on flanks
  if (profile.flank === 'harbor_dock') {
    ctx.save();
    ctx.strokeStyle = rgba(lighting.neonPrimary, 0.28);
    ctx.lineWidth = 1.1;
    const shift = (time * 16) % 28;
    for (let wy = 70; wy <= 390; wy += 48) {
      const e = roadEdgesAtWorldY(wy);
      const ry = e.sy + shift * 0.25;
      if (e.left > 28) {
        ctx.beginPath();
        ctx.moveTo(6, ry);
        ctx.quadraticCurveTo(16, ry - 2, 26, ry);
        ctx.stroke();
      }
      if (W - e.right > 28) {
        ctx.beginPath();
        ctx.moveTo(W - 26, ry);
        ctx.quadraticCurveTo(W - 16, ry - 2, W - 6, ry);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Boss crimson tension haze wash over street
  if (hasBoss) {
    const pulse = 0.08 + 0.04 * Math.sin(time * 2.4);
    const wash = ctx.createLinearGradient(0, HORIZON_Y, 0, FENCE_BASE_Y);
    wash.addColorStop(0, `rgba(220, 34, 58, ${pulse.toFixed(3)})`);
    wash.addColorStop(1, 'rgba(180, 24, 42, 0.02)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, HORIZON_Y, W, FENCE_BASE_Y - HORIZON_Y);
  }
}

// =========================================================================
// ELEVATED RAMPART FOREGROUND (DRAWN AFTER ENEMIES, BEFORE HERO!)
// =========================================================================
function drawLowerPerimeterFence(ctx, ratio, wallSkills, lighting, time, reduced) {
  // Street-level reinforced steel & plasma/electric perimeter fence at sy = FENCE_BASE_Y (478)
  // Drawn AFTER ground enemies so lower boots/feet tuck behind the barricade rail!
  const baseY = FENCE_BASE_Y;
  const railTopY = baseY - 12;
  const critical = ratio <= 0.35;
  const damaged = ratio <= 0.65;
  const hasElecFence = wallSkills.has('electric_fence');

  ctx.save();
  // Ground contact shadow right under street barricade
  const baseSh = ctx.createLinearGradient(0, baseY - 4, 0, baseY + 6);
  baseSh.addColorStop(0, 'rgba(0, 0, 0, 0)');
  baseSh.addColorStop(0.55, 'rgba(2, 4, 8, 0.64)');
  baseSh.addColorStop(1, 'rgba(2, 4, 8, 0.82)');
  ctx.fillStyle = baseSh;
  ctx.fillRect(0, baseY - 4, W, 10);

  // Horizontal glowing plasma / high-voltage laser-wire strands between stanchions
  const wireCol = hasElecFence
    ? '#6cf4ff'
    : critical ? '#ff4c36' : lighting.neonPrimary;
  const flicker = reduced ? 0.85 : (critical ? (0.35 + 0.65 * Math.abs(Math.sin(time * 18))) : (0.72 + 0.28 * Math.sin(time * 6)));

  for (const wy of [railTopY + 2, railTopY + 7]) {
    // Soft neon plasma wire glow
    ctx.strokeStyle = rgba(wireCol, 0.32 * flicker);
    ctx.lineWidth = hasElecFence ? 5.2 : 3.4;
    ctx.beginPath();
    ctx.moveTo(0, wy);
    if (hasElecFence && !reduced) {
      for (let x = 16; x <= W; x += 16) {
        ctx.lineTo(x, wy + Math.sin(time * 30 + x * 0.4) * 1.9);
      }
    } else {
      ctx.lineTo(W, wy);
    }
    ctx.stroke();

    // Crisp bright laser core
    ctx.strokeStyle = rgba(hasElecFence ? '#fff4b0' : '#e4fcff', 0.86 * flicker);
    ctx.lineWidth = hasElecFence ? 1.3 : 0.9;
    ctx.stroke();
  }

  // Armored angled steel barricade stanchion posts across street width
  for (let px = 14; px < W; px += 36) {
    // Stanchion body
    const pg = ctx.createLinearGradient(px - 4, railTopY - 2, px + 4, baseY + 3);
    pg.addColorStop(0, critical ? '#765650' : '#7a8f9e');
    pg.addColorStop(0.5, critical ? '#483430' : '#3a4a56');
    pg.addColorStop(1, '#121820');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.moveTo(px - 3.5, railTopY - 2);
    ctx.lineTo(px + 3.5, railTopY - 2);
    ctx.lineTo(px + 5.2, baseY + 3);
    ctx.lineTo(px - 5.2, baseY + 3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#090d12';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Stanchion cap LED emitter
    ctx.fillStyle = hasElecFence ? '#8ef6ff' : (critical ? '#ff4a36' : lighting.neonPrimary);
    ctx.beginPath();
    ctx.arc(px, railTopY - 1.5, hasElecFence ? 2.4 : 1.7, 0, Math.PI * 2);
    ctx.fill();
  }

  // Low armored blast-curb skirt right at street foot (sy = 476..484)
  const skirtG = ctx.createLinearGradient(0, baseY - 2, 0, baseY + 6);
  skirtG.addColorStop(0, critical ? '#6a4840' : '#4a5c6c');
  skirtG.addColorStop(1, '#141c24');
  ctx.fillStyle = skirtG;
  ctx.fillRect(0, baseY - 2, W, 8);
  ctx.fillStyle = rgba(damaged ? '#ff8a4c' : lighting.rimColor, 0.42);
  ctx.fillRect(0, baseY - 2, W, 1.2);
  ctx.restore();
}

function drawSteepFortressCliffFace(ctx, ratio, wallSkills, lighting, time, reduced) {
  // Steep foreshortened brutalist concrete & titanium lower wall face (sy = 482 .. 506)
  // rising up to the elevated overhanging rampart parapet!
  const topY = FENCE_BASE_Y + 4;   // 482
  const botY = PARAPET_TOP_Y + 2;  // 506
  const h = botY - topY;
  const critical = ratio <= 0.35;
  const damaged = ratio <= 0.65;
  const hasArmor = wallSkills.has('reinforced_armor');
  const hasDeflector = wallSkills.has('deflect_ranged');

  ctx.save();
  // Massive shadowed wall vertical face gradient (darkest right beneath overhanging parapet!)
  const wallG = ctx.createLinearGradient(0, topY, 0, botY);
  if (critical) {
    wallG.addColorStop(0, '#3a2826');
    wallG.addColorStop(0.5, '#261a18');
    wallG.addColorStop(1, '#120b0a');
  } else if (damaged) {
    wallG.addColorStop(0, '#3e4a56');
    wallG.addColorStop(0.5, '#28323c');
    wallG.addColorStop(1, '#121820');
  } else {
    wallG.addColorStop(0, hasArmor ? '#4c6072' : '#445564');
    wallG.addColorStop(0.55, '#27333e');
    wallG.addColorStop(1, '#10161e');
  }
  ctx.fillStyle = wallG;
  ctx.fillRect(0, topY, W, h);

  // Subtle recessed armored panel grooves & rain streaks down the wall face
  for (let x = 0; x < W; x += 30) {
    ctx.fillStyle = 'rgba(4, 7, 12, 0.55)';
    ctx.fillRect(x, topY, 1.8, h);
    ctx.fillStyle = 'rgba(180, 214, 240, 0.08)';
    ctx.fillRect(x + 2, topY, 1, h);
  }

  // Heavy angled vertical armored concrete buttresses & machicolation piers
  const buttresses = [16, 78, 134, 226, 282, 344];
  for (const bx of buttresses) {
    const bw = bx === 78 || bx === 282 ? 22 : 16;
    const bg = ctx.createLinearGradient(bx - bw * 0.5, topY, bx + bw * 0.5, topY);
    bg.addColorStop(0, '#161e26');
    bg.addColorStop(0.45, critical ? '#6a4c46' : (hasArmor ? '#748da0' : '#5e7282'));
    bg.addColorStop(1, '#121820');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(bx - bw * 0.42, topY);
    ctx.lineTo(bx + bw * 0.42, topY);
    ctx.lineTo(bx + bw * 0.56, botY);
    ctx.lineTo(bx - bw * 0.56, botY);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#090d12';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Twin searchlight / deflector emitter pods at x = 78 & 282
    if (bx === 78 || bx === 282) {
      const blink = critical ? (0.4 + 0.6 * Math.sin(time * 10)) : 1;
      const lensCol = critical ? '#ff4634' : (hasDeflector ? '#6ef6ff' : lighting.searchlight);
      ctx.save();
      ctx.globalAlpha = blink;
      const lg = ctx.createRadialGradient(bx, topY + 6, 1, bx, topY + 6, 11);
      lg.addColorStop(0, '#ffffff');
      lg.addColorStop(0.4, rgba(lensCol, 0.85));
      lg.addColorStop(1, rgba(lensCol, 0));
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(bx, topY + 6, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Deep Drop Shadow cast downward by the overhanging high rampart parapet!
  // Visually cements the towering vertical elevation gap above the street trench.
  const overhangShadow = ctx.createLinearGradient(0, PARAPET_TOP_Y - 14, 0, PARAPET_TOP_Y + 2);
  overhangShadow.addColorStop(0, 'rgba(2, 4, 8, 0)');
  overhangShadow.addColorStop(0.45, 'rgba(2, 4, 8, 0.68)');
  overhangShadow.addColorStop(1, 'rgba(2, 4, 8, 0.94)');
  ctx.fillStyle = overhangShadow;
  ctx.fillRect(0, PARAPET_TOP_Y - 14, W, 16);

  // Heavy cantilevered machicolation support brackets jutting out beneath the high parapet
  for (let mx = 34; mx < W; mx += 48) {
    ctx.fillStyle = '#0c1118';
    ctx.beginPath();
    ctx.moveTo(mx - 6, PARAPET_TOP_Y + 1);
    ctx.lineTo(mx + 6, PARAPET_TOP_Y + 1);
    ctx.lineTo(mx + 3.5, PARAPET_TOP_Y - 10);
    ctx.lineTo(mx - 3.5, PARAPET_TOP_Y - 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = rgba(lighting.rimColor, 0.24);
    ctx.fillRect(mx - 2.5, PARAPET_TOP_Y - 9, 5, 1.5);
  }
  ctx.restore();
}

function drawAegisWallShield(ctx, count, shieldTimer, lighting, time, reduced) {
  const hasShield = count > 0 || shieldTimer > 0;
  if (!hasShield) return;
  const pulse = reduced ? 0.86 : 0.72 + 0.28 * Math.sin(time * 4.6);
  const y = FENCE_BASE_Y - 6;

  ctx.save();
  // Translucent curved cyberpunk Fresnel plasma shield curtain
  const shieldG = ctx.createLinearGradient(0, y - 22, 0, y + 14);
  shieldG.addColorStop(0, 'rgba(62, 232, 255, 0)');
  shieldG.addColorStop(0.45, `rgba(74, 238, 255, ${(0.30 * pulse).toFixed(3)})`);
  shieldG.addColorStop(1, 'rgba(32, 162, 230, 0.08)');
  ctx.fillStyle = shieldG;
  ctx.fillRect(0, y - 22, W, 36);

  // Subtle holographic hex-segment shimmer lines
  ctx.strokeStyle = `rgba(128, 246, 255, ${(0.22 * pulse).toFixed(3)})`;
  ctx.lineWidth = 0.9;
  for (let hx = 12; hx < W; hx += 24) {
    ctx.beginPath();
    ctx.moveTo(hx, y - 10);
    ctx.lineTo(hx + 8, y - 4);
    ctx.lineTo(hx + 8, y + 4);
    ctx.lineTo(hx, y + 8);
    ctx.stroke();
  }

  // Glowing upper plasma arc crest
  ctx.strokeStyle = `rgba(138, 246, 255, ${(0.92 * pulse).toFixed(3)})`;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(4, y + 2);
  ctx.quadraticCurveTo(W * 0.5, y - 14, W - 4, y + 2);
  ctx.stroke();

  ctx.strokeStyle = `rgba(255, 255, 255, ${(0.82 * pulse).toFixed(3)})`;
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(14, y);
  ctx.quadraticCurveTo(W * 0.5, y - 13, W - 14, y);
  ctx.stroke();

  // Holographic Shield Stack Pips + Badge
  if (count > 0) {
    const shown = Math.min(8, Math.floor(count));
    const spacing = 12;
    const startX = W * 0.5 - ((shown - 1) * spacing) * 0.5;
    for (let i = 0; i < shown; i++) {
      const px = startX + i * spacing;
      const py = y - 11;
      ctx.fillStyle = '#092434';
      ctx.beginPath();
      ctx.moveTo(px, py - 5);
      ctx.lineTo(px + 4.4, py - 2);
      ctx.lineTo(px + 3.4, py + 3);
      ctx.lineTo(px, py + 5.2);
      ctx.lineTo(px - 3.4, py + 3);
      ctx.lineTo(px - 4.4, py - 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#76f2ff';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.fillStyle = '#b4fbff';
      ctx.beginPath();
      ctx.arc(px, py, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (count > 8 && typeof ctx.fillText === 'function') {
      const bx = startX + shown * spacing + 10;
      const by = y - 11;
      rRect(ctx, bx - 12, by - 6, 24, 12, 6);
      ctx.fillStyle = 'rgba(8, 28, 42, 0.94)';
      ctx.fill();
      ctx.strokeStyle = '#7ef4ff';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillStyle = '#e0fcff';
      ctx.font = '800 8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`x${count}`, bx, by + 0.5);
    }
  }
  ctx.restore();
}

function drawElevatedParapet(ctx, ratio, wallSkills, lighting, time, reduced, muzzleFlash) {
  // High Elevated Rampart Parapet & Battlement Lip (sy = 504 .. 534)
  const topY = PARAPET_TOP_Y;    // 504
  const botY = PARAPET_BOT_Y;    // 534
  const h = botY - topY;         // 30
  const critical = ratio <= 0.35;
  const damaged = ratio <= 0.65;
  const hasArmor = wallSkills.has('reinforced_armor');

  ctx.save();
  // 1. Main 3D Beveled Concrete & Brushed-Titanium Parapet Top Ledge (504..521)
  const topSlabG = ctx.createLinearGradient(0, topY, 0, topY + 18);
  if (critical) {
    topSlabG.addColorStop(0, '#8e6b62');
    topSlabG.addColorStop(0.28, '#5a423e');
    topSlabG.addColorStop(1, '#322422');
  } else if (damaged) {
    topSlabG.addColorStop(0, '#99a8b4');
    topSlabG.addColorStop(0.28, '#60707e');
    topSlabG.addColorStop(1, '#34404a');
  } else {
    topSlabG.addColorStop(0, hasArmor ? '#cbdce8' : '#b2c4d2');
    topSlabG.addColorStop(0.25, hasArmor ? '#7c94a8' : '#6c8090');
    topSlabG.addColorStop(1, '#354452');
  }
  ctx.fillStyle = topSlabG;
  ctx.fillRect(0, topY, W, 18);

  // Crisp top sky-lit rim bevel along outer parapet crest (sy = 504)
  ctx.fillStyle = critical ? '#d49a8a' : lerpColor('#e8f6ff', lighting.keyLight, 0.25);
  ctx.fillRect(0, topY, W, hasArmor ? 3.0 : 2.2);

  // Dynamic Muzzle-Flash Bounce Reflection across the center firing embrasure!
  if (muzzleFlash > 0.02) {
    const mg = ctx.createRadialGradient(VANISH_X, topY + 6, 4, VANISH_X, topY + 6, 94);
    mg.addColorStop(0, rgba('#ffe8a8', Math.min(0.68, muzzleFlash * 0.65)));
    mg.addColorStop(0.5, rgba(lighting.keyLight, Math.min(0.32, muzzleFlash * 0.32)));
    mg.addColorStop(1, rgba(lighting.keyLight, 0));
    ctx.fillStyle = mg;
    ctx.fillRect(VANISH_X - 96, topY - 2, 192, 22);
  }

  // Raised Armored Battlement Merlons (flanking the central Hero firing embrasure x = 128..232!)
  const merlons = [
    [0, 56], [68, 56], [236, 56], [304, 56],
  ];
  for (const [mx, mw] of merlons) {
    const mg = ctx.createLinearGradient(mx, topY - 6, mx, topY + 14);
    mg.addColorStop(0, critical ? '#9e7c72' : (hasArmor ? '#d4e6f2' : '#bcced8'));
    mg.addColorStop(0.35, critical ? '#624842' : '#6d8292');
    mg.addColorStop(1, '#26323c');
    rRect(ctx, mx + 1, topY - 5, mw - 2, 18, 2.5);
    ctx.fillStyle = mg;
    ctx.fill();
    ctx.strokeStyle = '#0c1218';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Glowing Cyberpunk tactical LED strip embedded on merlon top
    const ledCol = critical ? '#ff4636' : lighting.neonPrimary;
    ctx.fillStyle = rgba(ledCol, 0.85);
    ctx.fillRect(mx + 8, topY - 2.5, mw - 16, 2.0);
    // Corner hex bolts
    ctx.fillStyle = '#18222a';
    ctx.fillRect(mx + 4, topY + 5, 2.2, 2.2);
    ctx.fillRect(mx + mw - 6.2, topY + 5, 2.2, 2.2);
  }

  // Central Hero Blast-Shield Embrasure Notch (x = 126..234) — recessed armored firing lip
  ctx.fillStyle = '#1c2630';
  ctx.fillRect(126, topY + 1, 108, 13);
  ctx.strokeStyle = rgba(lighting.keyLight, 0.72);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(128, topY + 2.5);
  ctx.lineTo(232, topY + 2.5);
  ctx.stroke();
  // Tactical aim degree ticks along the embrasure lip
  ctx.fillStyle = rgba(lighting.neonPrimary, 0.68);
  for (let tx = 136; tx <= 224; tx += 11) {
    const tall = tx === 180 ? 5 : 2.5;
    ctx.fillRect(tx - 0.6, topY + 5, 1.2, tall);
  }

  // 2. Tactical Caution Chevron Trim Strip (sy = 520..526)
  const bandY = topY + 16;
  const bandH = 6.5;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, bandY, W, bandH);
  const bandClipped = safeClip(ctx);
  ctx.fillStyle = '#141a20';
  ctx.fillRect(0, bandY, W, bandH);
  ctx.fillStyle = critical ? '#e25634' : damaged ? '#d89e3c' : '#f2c444';
  const startX = bandClipped ? -10 : 0;
  const endX = bandClipped ? W + 16 : W - 12;
  for (let sx = startX; sx < endX; sx += 18) {
    ctx.beginPath();
    ctx.moveTo(sx, bandY + bandH);
    ctx.lineTo(sx + 8, bandY + bandH);
    ctx.lineTo(sx + 13, bandY);
    ctx.lineTo(sx + 5, bandY);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 3. Inner Shadowed Vertical Parapet Step Down to Command Deck (sy = 526..535)
  const innerG = ctx.createLinearGradient(0, bandY + bandH, 0, botY + 2);
  innerG.addColorStop(0, '#2a3742');
  innerG.addColorStop(0.55, '#19222a');
  innerG.addColorStop(1, '#0b1016');
  ctx.fillStyle = innerG;
  ctx.fillRect(0, bandY + bandH, W, botY + 2 - (bandY + bandH));

  // Inner parapet neon under-strip lighting the deck floor edge
  ctx.fillStyle = rgba(critical ? '#ff4636' : lighting.neonPrimary, 0.42);
  ctx.fillRect(0, botY - 1.5, W, 1.5);

  // 4. Progressive Damage Cracks, Glowing Embers & Rising Smoke on Damaged Parapet
  if (damaged) {
    const cracks = [
      [[42, topY - 2], [48, topY + 7], [43, topY + 15]],
      [[148, topY + 2], [142, topY + 10], [150, topY + 18]],
      [[218, topY + 1], [225, topY + 9], [219, topY + 17]],
      [[314, topY - 2], [308, topY + 8], [316, topY + 16]],
    ];
    const shown = critical ? cracks.length : 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < shown; i++) {
      const pts = cracks[i];
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j][0], pts[j][1]);
      ctx.strokeStyle = '#0d0908';
      ctx.lineWidth = critical ? 2.4 : 1.8;
      ctx.stroke();
      if (critical) {
        ctx.strokeStyle = '#ff6a28';
        ctx.lineWidth = 1.0;
        ctx.stroke();
      }
    }
  }

  if (critical && !reduced) {
    for (let i = 0; i < 3; i++) {
      const sx = 58 + i * 122;
      const cyc = (time * 0.85 + i * 0.34) % 1;
      const sy = topY + 2 - cyc * 26;
      ctx.save();
      ctx.globalAlpha = (1 - cyc) * 0.38;
      ctx.fillStyle = '#1d1616';
      ctx.beginPath();
      ctx.arc(sx + Math.sin(time * 3.2 + i) * 5, sy, 4 + cyc * 8, 0, Math.PI * 2);
      ctx.fill();
      // Tiny flying electrical spark
      if (cyc < 0.45) {
        ctx.globalAlpha = (0.45 - cyc) * 1.8;
        ctx.fillStyle = '#ffaa44';
        ctx.fillRect(sx + Math.cos(time * 9 + i) * 7, sy + 6, 2, 2);
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawElevatedCommandDeck(ctx, state, lighting, time, reduced, muzzleFlash) {
  // High Elevated Rampart Command Deck (sy = PARAPET_BOT_Y 534 .. 640)
  const deckTop = PARAPET_BOT_Y;
  const deckH = H - deckTop;

  ctx.save();
  // Wet-sheened dark gunmetal steel floor gradient
  const deckG = ctx.createLinearGradient(0, deckTop, 0, H);
  deckG.addColorStop(0, '#16202a');
  deckG.addColorStop(0.28, '#1b2632');
  deckG.addColorStop(0.68, '#131b24');
  deckG.addColorStop(1, '#0b1016');
  ctx.fillStyle = deckG;
  ctx.fillRect(0, deckTop, W, deckH);

  // Subtle rim-light reflections from neon city & gunfire spilling onto the wet deck!
  const deckGlow = ctx.createRadialGradient(VANISH_X, deckTop + 6, 10, VANISH_X, deckTop + 12, 195);
  deckGlow.addColorStop(0, rgba(muzzleFlash > 0.05 ? '#ffd480' : lighting.neonPrimary, 0.14 + muzzleFlash * 0.22));
  deckGlow.addColorStop(0.55, rgba(lighting.neonSecondary, 0.06));
  deckGlow.addColorStop(1, rgba(lighting.ambientDark, 0));
  ctx.fillStyle = deckGlow;
  ctx.fillRect(0, deckTop, W, deckH);

  // Perspective Steel Floor Plating Grid (diverging cleanly from vanishX!)
  ctx.strokeStyle = 'rgba(130, 184, 212, 0.11)';
  ctx.lineWidth = 1;
  for (const y of [deckTop + 18, deckTop + 42, deckTop + 70, deckTop + 98]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  for (const topX of [48, 114, 180, 246, 312]) {
    const spread = (topX - VANISH_X) * 1.28;
    ctx.beginPath();
    ctx.moveTo(topX, deckTop);
    ctx.lineTo(VANISH_X + spread, H);
    ctx.stroke();
  }

  // Inspect unlocked skills/upgrades to color deck power conduits dynamically
  const upg = heroUpgrades(state);
  const learned = Array.isArray(state?.learnedSkills) ? state.learnedSkills : [];
  const hasFire = (upg.napalm || 0) > 0 || (upg.shrapnel || 0) > 0 || learned.includes('thermobaric') || learned.includes('fuel_bomb');
  const hasFrost = (upg.cryo_barrage || 0) > 0 || (upg.frostbite || 0) > 0 || learned.includes('dry_ice') || learned.includes('ice_storm');
  const hasTech = (upg.orbital_beam || 0) > 0 || (upg.ricochet || 0) > 0 || learned.includes('high_energy_ray') || learned.includes('guided_laser') || learned.includes('electro_pierce') || learned.includes('arc_electron');
  const hasCar = (upg.armored_car || 0) > 0 || learned.includes('armored_car') || learned.includes('airstrike') || learned.includes('drone');
  const hasWind = learned.includes('cyclone') || learned.includes('air_blade');

  const cx = VANISH_X;
  const cy = DECK_HERO_Y + 14; // 588 — centers cleanly beneath Hero boots (anchorY = 592)

  // Recessed tactical deck ventilation grates near front parapet step
  for (const gx of [46, 282]) {
    ctx.fillStyle = '#0c1219';
    ctx.fillRect(gx, deckTop + 8, 32, 11);
    ctx.fillStyle = '#222f3c';
    for (let sx = gx + 3; sx < gx + 30; sx += 5) {
      ctx.fillRect(sx, deckTop + 10, 2.2, 7);
    }
    ctx.strokeStyle = 'rgba(130, 184, 212, 0.16)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(gx, deckTop + 8, 32, 11);
  }

  // Armored Recessed Power Conduits connecting Flanking Defense Bays -> Central Firing Pad
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#090e14';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(72, 592);
  ctx.lineTo(126, 592);
  ctx.lineTo(cx, cy + 2);
  ctx.lineTo(234, 592);
  ctx.lineTo(288, 592);
  ctx.stroke();

  ctx.strokeStyle = '#2d3f4e';
  ctx.lineWidth = 3.6;
  ctx.stroke();

  const conduitActive = hasFire || hasFrost || hasTech || hasCar || hasWind;
  const conduitPulse = reduced ? 0.72 : 0.45 + 0.45 * Math.sin(time * 4.2);
  const conduitCol = hasTech ? '#5cf4ff'
    : hasFire ? '#ff8238'
    : hasFrost ? '#82ecff'
    : hasWind ? '#5ceea4'
    : lighting.neonPrimary;
  ctx.strokeStyle = rgba(conduitCol, conduitActive ? conduitPulse : 0.25);
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Flanking Cyberpunk Defense Hardpoint Bays (x = 72, x = 288, y = 592)
  for (const [px, accent, lit] of [
    [72, hasFire ? '#ff7c32' : hasCar ? '#f4c64e' : lighting.neonPrimary, hasFire || hasCar],
    [288, hasFrost ? '#78f0ff' : hasWind ? '#60e8a4' : lighting.neonSecondary, hasFrost || hasTech || hasWind],
  ]) {
    const py = 592;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    drawEllipsePath(ctx, px, py + 7, 25, 11);
    ctx.fill();

    // Chamfered octagonal steel bay plate
    const padG = ctx.createLinearGradient(px - 20, py - 11, px + 20, py + 11);
    padG.addColorStop(0, '#465a6a');
    padG.addColorStop(0.5, '#2b3844');
    padG.addColorStop(1, '#161f28');
    rRect(ctx, px - 21, py - 11, 42, 22, 6);
    ctx.fillStyle = padG;
    ctx.fill();
    ctx.strokeStyle = '#0a1016';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Inner recessed socket + glowing core LED
    rRect(ctx, px - 14, py - 6.5, 28, 13, 3.5);
    ctx.fillStyle = '#111820';
    ctx.fill();

    const pulse = reduced ? 0.82 : 0.52 + 0.48 * Math.sin(time * 3.6 + px);
    ctx.fillStyle = rgba(lit ? accent : lighting.neonPrimary, lit ? pulse : 0.34);
    ctx.beginPath();
    ctx.arc(px, py, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba('#ffffff', lit ? 0.65 * pulse : 0.2);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Tactical Cyber Ammo Crates & Battery Packs tucked on outer deck corners
  for (const [bx, by] of [[12, 580], [322, 580]]) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(bx + 2, by + 3, 26, 16);
    rRect(ctx, bx, by, 26, 16, 2.5);
    const cg = ctx.createLinearGradient(bx, by, bx, by + 16);
    cg.addColorStop(0, '#3e4e44');
    cg.addColorStop(1, '#1c2622');
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = '#0a100e';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#607668';
    ctx.fillRect(bx + 2, by + 2, 22, 3.2);
    ctx.fillStyle = lighting.keyLight;
    ctx.fillRect(bx + 9, by + 8, 8, 2.5);
  }

  // CENTRAL COMMANDER ELEVATED FIRING PAD (cx = 180, cy = 588)
  const platRx = 54;
  const platRy = 22;

  // Ambient deck glow beneath firing pad
  const padHalo = ctx.createRadialGradient(cx, cy, 10, cx, cy, 66);
  padHalo.addColorStop(0, rgba(lighting.neonPrimary, 0.22 + muzzleFlash * 0.28));
  padHalo.addColorStop(0.55, rgba(lighting.keyLight, 0.12 + muzzleFlash * 0.16));
  padHalo.addColorStop(1, rgba(lighting.neonPrimary, 0));
  ctx.fillStyle = padHalo;
  drawEllipsePath(ctx, cx, cy, 66, 32);
  ctx.fill();

  // Ground drop shadow
  ctx.fillStyle = '#070b10';
  drawEllipsePath(ctx, cx, cy + 4.5, platRx + 2.5, platRy + 2.5);
  ctx.fill();

  // Outer beveled titanium ring
  const outerG = ctx.createLinearGradient(cx, cy - platRy, cx, cy + platRy);
  outerG.addColorStop(0, '#728a9c');
  outerG.addColorStop(0.45, '#3b4d5c');
  outerG.addColorStop(1, '#1b2630');
  ctx.fillStyle = outerG;
  drawEllipsePath(ctx, cx, cy, platRx, platRy);
  ctx.fill();
  ctx.strokeStyle = '#090e14';
  ctx.lineWidth = 2.0;
  ctx.stroke();

  // Inner carbon-steel pad floor
  const innerPadG = ctx.createRadialGradient(cx, cy - 4, 4, cx, cy, platRx - 6);
  innerPadG.addColorStop(0, '#263442');
  innerPadG.addColorStop(1, '#121a22');
  ctx.fillStyle = innerPadG;
  drawEllipsePath(ctx, cx, cy, platRx - 8, platRy - 4.5);
  ctx.fill();

  // Glowing Cyberpunk Holographic Tactical Ring on pad
  const ringPulse = reduced ? 0.78 : 0.56 + 0.34 * Math.sin(time * 2.8);
  ctx.strokeStyle = rgba(lighting.neonPrimary, ringPulse);
  ctx.lineWidth = 2.0;
  drawEllipsePath(ctx, cx, cy, platRx - 7.5, platRy - 4.0);
  ctx.stroke();

  // Inner gold commander tactical ring
  ctx.strokeStyle = rgba(lighting.keyLight, ringPulse * 0.72);
  ctx.lineWidth = 1.1;
  drawEllipsePath(ctx, cx, cy, platRx - 16, platRy - 8.5);
  ctx.stroke();

  // Forward firing chevrons on pad pointing over the parapet toward the zombies!
  ctx.strokeStyle = rgba(lighting.keyLight, 0.52 + muzzleFlash * 0.38);
  ctx.lineWidth = 1.6;
  for (const dy of [-10, -15]) {
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy + dy + 3);
    ctx.lineTo(cx, cy + dy);
    ctx.lineTo(cx + 8, cy + dy + 3);
    ctx.stroke();
  }

  // Cardinal glowing pad lock lights
  ctx.fillStyle = lighting.keyLight;
  for (const [tx, ty] of [[cx, cy - platRy + 2.5], [cx, cy + platRy - 2.5], [cx - platRx + 5.5, cy], [cx + platRx - 5.5, cy]]) {
    ctx.beginPath();
    ctx.arc(tx, ty, 2.0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

// =========================================================================
// MINIMAL-CTX FALLBACK (for unit tests with fillRect-only stubs)
// =========================================================================
function drawMinimalFallback(ctx, ratio, lighting) {
  // 1. Sky
  ctx.fillStyle = lighting.skyMid || '#1a2c38';
  ctx.fillRect(0, 0, W, HORIZON_Y);
  // 2. Street boulevard
  ctx.fillStyle = lighting.roadTint || '#2a3940';
  ctx.fillRect(0, HORIZON_Y, W, FENCE_BASE_Y - HORIZON_Y);
  // 3. Fortified wall & rampart spanning full width across ARENA.fenceY (512)
  ctx.fillStyle = ratio > 0.35 ? '#8ca0ae' : '#6c4d48';
  ctx.fillRect(0, FENCE_BASE_Y, W, PARAPET_BOT_Y - FENCE_BASE_Y);
  // 4. Elevated command deck (zero 48x48 tower grid cells!)
  ctx.fillStyle = '#16202a';
  ctx.fillRect(0, PARAPET_BOT_Y, W, H - PARAPET_BOT_Y);
}

// =========================================================================
// PUBLIC EXPORTS: `drawWorld`, `drawRampartForeground`, `drawIcon`
// =========================================================================
export function drawWorld(ctx, state, options) {
  if (!ctx || typeof ctx.fillRect !== 'function') return;
  const opts = options || {};
  const time = Number.isFinite(opts.time) ? opts.time : 0;
  const reduced = Boolean(opts.reducedMotion || opts.settings?.reducedMotion);
  const ratio = fenceRatio(state);
  const hasBoss = typeof opts.hasBoss === 'boolean' ? opts.hasBoss : hasLiveBoss(state);
  const lighting = opts.lighting || getBiomeLighting(state, hasBoss);
  const profile = resolveBiomeProfile(lighting);
  const muzzleFlash = clamp(Number.isFinite(opts.muzzleFlash) ? opts.muzzleFlash : 0, 0, 1);

  if (!isRichCtx(ctx)) {
    drawMinimalFallback(ctx, ratio, lighting);
    return;
  }

  ctx.save();
  try {
    // 1. Blit 2× Retina cached static backdrop (or render directly if offscreen/drawImage unavailable)
    const cached = typeof ctx.drawImage === 'function' ? getCachedBackdrop(lighting, profile, hasBoss) : null;
    if (cached) {
      ctx.drawImage(cached, 0, 0, W, H);
    } else {
      renderStaticBackdrop(ctx, lighting, profile, hasBoss);
    }

    // 2. Dynamic animated sky (stars, aurora, beacons, flying AVs, sky-beams, lightning)
    drawLiveSkyAnimation(ctx, lighting, profile, time, reduced, hasBoss);

    // 3. Dynamic wet rain puddles with neon reflections + muzzle flash bounce
    drawWetRainPuddles(ctx, lighting, profile, time, reduced, muzzleFlash);

    // 4. Volumetric cyberpunk streetlamp cones & asphalt pools
    drawStreetlampCones(ctx, lighting, profile, time, reduced);

    // 5. Twin sweeping wall-mounted searchlight cones across kill-zone
    drawWallSearchlights(ctx, lighting, time, reduced, hasBoss);

    // 6. Ambient biome street weather & boss crimson tension wash
    drawBackdropWeather(ctx, lighting, profile, time, reduced, hasBoss);
  } finally {
    ctx.restore();
  }
}

/**
 * Elevated Rampart Foreground Layer — called by `renderer.js` AFTER ground/air
 * zombies and BEFORE the Hero & rampart defenders, establishing unmistakable 3D
 * vertical height above the street perimeter fence!
 */
export function drawRampartForeground(ctx, state, options) {
  if (!ctx || typeof ctx.fillRect !== 'function') return;
  const opts = options || {};
  const time = Number.isFinite(opts.time) ? opts.time : 0;
  const reduced = Boolean(opts.reducedMotion || opts.settings?.reducedMotion);
  const ratio = fenceRatio(state);
  const hasBoss = typeof opts.hasBoss === 'boolean' ? opts.hasBoss : hasLiveBoss(state);
  const lighting = opts.lighting || getBiomeLighting(state, hasBoss);
  const muzzleFlash = clamp(Number.isFinite(opts.muzzleFlash) ? opts.muzzleFlash : 0, 0, 1);
  const immunity = wallImmunityCount(state);
  const shieldTimer = Number.isFinite(state?.fence?.shieldTimer) ? state.fence.shieldTimer : 0;
  const wallSkills = unlockedWallSkillSet(state);

  if (!isRichCtx(ctx)) {
    ctx.fillStyle = ratio > 0.35 ? '#7c92a2' : '#6c4d48';
    ctx.fillRect(0, PARAPET_TOP_Y, W, PARAPET_BOT_Y - PARAPET_TOP_Y);
    ctx.fillStyle = '#16202a';
    ctx.fillRect(0, PARAPET_BOT_Y, W, H - PARAPET_BOT_Y);
    return;
  }

  ctx.save();
  try {
    // 1. Street-level reinforced steel & plasma/electric perimeter fence rails
    drawLowerPerimeterFence(ctx, ratio, wallSkills, lighting, time, reduced);

    // 2. Steep foreshortened brutalist wall drop-off + deep overhanging parapet shadow
    drawSteepFortressCliffFace(ctx, ratio, wallSkills, lighting, time, reduced);

    // 3. Glowing hexagonal Aegis Wall Immunity energy barrier + stack pips
    drawAegisWallShield(ctx, immunity, shieldTimer, lighting, time, reduced);

    // 4. Elevated beveled rampart parapet, firing embrasure & battle damage cracks
    drawElevatedParapet(ctx, ratio, wallSkills, lighting, time, reduced, muzzleFlash);

    // 5. High command deck, perspective steel plating, power conduits & Hero firing pad
    drawElevatedCommandDeck(ctx, state, lighting, time, reduced, muzzleFlash);
  } finally {
    ctx.restore();
  }
}

/** Crisp 3D-styled cyber vector icon drawer (kept exported for compatibility). */
export function drawIcon(ctx, id, x, y, size = 16) {
  if (!ctx || typeof ctx.fillRect !== 'function') return;
  const s = Math.max(8, Number.isFinite(size) ? size : 16);
  const cx = x + s / 2;
  const cy = y + s / 2;
  const r = s * 0.36;
  const key = String(id || '').toLowerCase();

  if (!isRichCtx(ctx)) {
    ctx.fillStyle = '#f0cb72';
    ctx.fillRect(x + 2, y + 2, Math.max(2, s - 4), Math.max(2, s - 4));
    return;
  }

  ctx.save();
  try {
    rRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, s * 0.22);
    const bg = ctx.createLinearGradient(x, y, x, y + s);
    bg.addColorStop(0, '#1b2a38');
    bg.addColorStop(1, '#0c141d');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = '#4e748c';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const color = key.includes('fire') || key.includes('napalm') || key.includes('thermo') || key.includes('fuel') || key.includes('burn') ? '#ff6c30'
      : key.includes('frost') || key.includes('cryo') || key.includes('ice') || key.includes('slow') ? '#74efff'
      : key.includes('light') || key.includes('elec') || key.includes('arc') || key.includes('stun') ? '#ffe44a'
      : key.includes('wind') || key.includes('cyclone') || key.includes('blade') ? '#5ceea8'
      : key.includes('energy') || key.includes('ray') || key.includes('laser') || key.includes('orbital') ? '#d46eff'
      : key.includes('poison') ? '#80e85c'
      : '#f4cc6a';

    const orbG = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.28, r * 0.12, cx, cy, r);
    orbG.addColorStop(0, '#ffffff');
    orbG.addColorStop(0.35, color);
    orbG.addColorStop(1, lerpColor(color, '#0a1018', 0.55));
    ctx.fillStyle = orbG;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  } finally {
    ctx.restore();
  }
}
