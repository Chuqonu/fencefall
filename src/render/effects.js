/**
 * Fencefall — Next-Gen Cyberpunk 2077 × GTA 6 3D Combat VFX, Hazards, Vehicles & Holographic Combat Numbers.
 *
 * Integrated with the canonical Pseudo-3D Elevated-Rampart perspective (`./camera3d.js`).
 *
 * Exports:
 *   - describeFeedback(event)
 *   - collectFeedback(events, limits)
 *   - formatDamageNumber(value, lang)
 *   - createEffects() -> { ingest(events), update(dt), draw(ctx, options), drawGroundDecals(ctx, options), clear(), setLanguage(lang) }
 *   - drawHazardsGround(ctx, hazards, time, reduced)
 *   - drawHazardsOverhead(ctx, hazards, time, reduced)
 *   - drawRunEffects(ctx, runEffects, time, reduced)
 *
 * Simulation state and gameplay RNG are never mutated.
 * Minimal stub-ctx (`!isRich(ctx)`) fallback is strictly preserved for unit tests.
 */
import { ARENA, clamp, formatCompactNumber, slotGeometry } from '../shared.js';
import { getFeedback } from '../feedback-table.js';
import { admitImpact, visibilityGain } from './impact-layer.js';
import { admitFeedback, clusterReactions, labelWidth, placeNumber, reactionText } from './combat-labels.js';
import { readCssPalette } from '../motion.js';
import {
  CAMERA_3D,
  projectPoint,
  projectSpan,
  roadEdgesAtWorldY,
  rgba,
} from './camera3d.js';
import {
  valueNoise2D,
  fbm2D,
  drawGlowSprite,
  drawWetStreak,
} from './textures.js';

const MAX_PARTICLES = 360;
const MAX_FLOATERS = 64;
const MAX_RINGS = 40;
const MAX_DECALS = 48;
const MAX_XP_MOTES = 72;
const MAX_XP_FLASHES = 12;
const MAX_TELEGRAPHS = 16;
const XP_BAR_TARGET_X = 180;
const XP_BAR_TARGET_Y = 52;
const NON_CRIT_AGG_WINDOW_SEC = 0.16;
const SCAN_LIMIT = 400;
const INK = '#0a0f16';

const LIMITS = Object.freeze({
  shot: 10,
  hit: 24,
  popup: 16,
  skill_cast: 8,
  kill: 12,
  xp_orb: 24,
  level_up: 2,
  elite_drop: 4,
  fence_hit: 6,
  wall_skill: 4,
  wave_start: 2,
  wave_surge: 2,
  upgrade_tower: 3,
  merge: 3,
  draft: 2,
  victory: 1,
  defeat: 1,
  ui: 4,
  status: 6,
  boss: 2,
  leap: 6,
  split: 6,
  mend: 6,
  phase: 6,
  fence_surge: 1,
  corpse_explode: 4,
  cloud_spawn: 4,
  knockback: 6,
  field_build: 3,
  field_hit: 4,
  field_destroy: 3,
  field_repair: 4,
  field_remove: 2,
  energy_gain: 4,
  wave_horde: 1,
  draft_reroll: 1,
  targeting_change: 1,
  napalm_blast: 3,
  armored_car: 2,
  cryo_barrage: 2,
  orbital_beam: 2,
  em_strike: 3,
  wall_immune: 4,
  bullet_split: 8,
  cryo_shatter: 6,
  reaction: 6,
  overdrive_start: 1,
  overdrive_ready: 1,
  telegraph: 6,
  combo_milestone: 2,
  fire_tornado: 2,
  evolution: 2,
  reload_start: 2,
  reload_done: 2,
});

const PALETTES = Object.freeze({
  physical: { core: '#ffffff', hot: '#f8fafc', mid: '#e2c46a', dim: '#6d5424' },
  bolt: { core: '#fff6d2', hot: '#ffe56a', mid: '#e2a63a', dim: '#7a4e16' },
  fire: { core: '#fff1c9', hot: '#ff6e30', mid: '#e23b16', dim: '#6a160e' },
  ice: { core: '#f4fdff', hot: '#78eeff', mid: '#3ec4e0', dim: '#1c5f8a' },
  frost: { core: '#f4fdff', hot: '#b9f3ff', mid: '#3ec4e0', dim: '#1c5f8a' },
  electric: { core: '#ffffff', hot: '#ffe85c', mid: '#5cc8ff', dim: '#264498' },
  lightning: { core: '#ffffff', hot: '#d5e4ff', mid: '#7aa2ff', dim: '#2a3e98' },
  wind: { core: '#ecfff6', hot: '#64f0b4', mid: '#34b882', dim: '#14523a' },
  energy: { core: '#fff0ff', hot: '#e078ff', mid: '#a842e8', dim: '#46166c' },
  poison: { core: '#f2ffc8', hot: '#b6e84a', mid: '#4f8f1e', dim: '#1e320c' },
  support: { core: '#fff8e6', hot: '#f0cb72', mid: '#5ec8b0', dim: '#1f564c' },
  hero: { core: '#fff8e8', hot: '#f0cb72', mid: '#e09a3a', dim: '#6d3c12' },
  neutral: { core: '#f2f5f4', hot: '#f8fafc', mid: '#8aa097', dim: '#3d524c' },
  brittle: { core: '#fff8ee', hot: '#f0cb72', mid: '#d7a25a', dim: '#6a4a28' },
  fence: { core: '#fff2dd', hot: '#e7c89a', mid: '#9b7951', dim: '#5c4128' },
  kill: { core: '#fff4ea', hot: '#ffd0a8', mid: '#d07048', dim: '#5a241c' },
  victory: { core: '#fff8dc', hot: '#f0cb72', mid: '#8fd18a', dim: '#2f6a48' },
  defeat: { core: '#ffd0c8', hot: '#e07068', mid: '#a33b3b', dim: '#4a1c22' },
  ui: { core: '#e7eef0', hot: '#c5d4d8', mid: '#7f989e', dim: '#31464c' },
  draft: { core: '#fff6d4', hot: '#f0cb72', mid: '#d7a441', dim: '#6a4a16' },
  boss: { core: '#ffe8ff', hot: '#e2a0ea', mid: '#8d3eae', dim: '#3c1848' },
  heal: { core: '#f3fff8', hot: '#78f2a8', mid: '#3eae86', dim: '#145445' },
  surge: { core: '#ffffff', hot: '#9ef0ff', mid: '#4ac8f0', dim: '#185470' },
  steam: { core: '#ffffff', hot: '#e6fbff', mid: '#ffaa5a', dim: '#3c7a90' },
  catalyst: { core: '#ffffff', hot: '#e4ff7a', mid: '#b0ff3a', dim: '#3e6a14' },
  napalm: { core: '#fff8d6', hot: '#ff9638', mid: '#e83814', dim: '#6a120a' },
  orbital: { core: '#ffffff', hot: '#9ef4ff', mid: '#3ac8f8', dim: '#124a6e' },
  aegis: { core: '#ffffff', hot: '#94f0ff', mid: '#46c6f0', dim: '#164d68' },
});

const HYBRID_PALETTES = Object.freeze([
  { core: '#fff0e0', hot: '#ffb15a', mid: '#e25a3a', dim: '#6a2418' },
  { core: '#f3fbff', hot: '#9fd4ff', mid: '#4a78e0', dim: '#1c2a66' },
  { core: '#f4ffe4', hot: '#c6e86a', mid: '#3e9a8a', dim: '#14322c' },
  { core: '#fff4f8', hot: '#f0a0c8', mid: '#c45a8a', dim: '#5a2040' },
  { core: '#f3f6ff', hot: '#c9d4ff', mid: '#6a7ad0', dim: '#242848' },
  { core: '#fff8e8', hot: '#e6c36a', mid: '#c47a3a', dim: '#4a3014' },
  { core: '#eefcf6', hot: '#8ee0c0', mid: '#2a9a78', dim: '#12382c' },
  { core: '#fff2ea', hot: '#ffc2a0', mid: '#d06040', dim: '#4a2018' },
]);

const ELEMENT_BEHAVIOR = Object.freeze({
  physical: 'physical',
  bolt: 'bolt',
  gun: 'physical',
  armored_car: 'bolt',
  airstrike: 'bolt',
  drone: 'bolt',
  fire: 'fire',
  burn: 'fire',
  napalm: 'fire',
  shrapnel: 'fire',
  thermobaric: 'fire',
  fuel_bomb: 'fire',
  ice: 'ice',
  frost: 'frost',
  slow: 'frost',
  freeze: 'ice',
  frostbite: 'ice',
  cryo_barrage: 'frost',
  dry_ice: 'ice',
  ice_storm: 'ice',
  electric: 'electric',
  lightning: 'lightning',
  paralyze: 'electric',
  stun: 'lightning',
  electro_pierce: 'electric',
  arc_electron: 'electric',
  orbital_beam: 'lightning',
  ricochet: 'lightning',
  wind: 'wind',
  cyclone: 'wind',
  air_blade: 'wind',
  energy: 'energy',
  high_energy_ray: 'energy',
  guided_laser: 'energy',
  brittle: 'brittle',
  poison: 'poison',
  support: 'support',
  aura: 'support',
  heal: 'support',
  buff: 'support',
  hero: 'hero',
  split_shot: 'hero',
});

// Bilingual Text Popup table for `event.type === 'popup'` and Wave-1 dramatic callouts
const POPUP_STYLES = Object.freeze({
  immune: { en: 'IMMUNE', zh: '免疫', color: '#d0dce6', scale: 2.0, life: 0.72 },
  instakill: { en: 'INSTAKILL!', zh: '秒杀!', color: '#ff2e52', scale: 3.1, life: 0.92, crit: true, badge: true },
  teleport: { en: 'WARP', zh: '传送', color: '#d678ff', scale: 2.3, life: 0.78 },
  frozen: { en: 'FROZEN', zh: '冻结', color: '#82f2ff', scale: 2.1, life: 0.70 },
  paralyze: { en: 'SHOCK', zh: '麻痹', color: '#ffe854', scale: 2.1, life: 0.70 },
  shield_break: { en: 'BREAK!', zh: '破盾!', color: '#6eeaff', scale: 2.5, life: 0.80, crit: true, badge: true },
  resist: { en: 'RESIST', zh: '抵抗', color: '#9ca8b4', scale: 1.75, life: 0.62 },
  weak: { en: 'WEAK!', zh: '弱点!', color: '#ffbf38', scale: 2.25, life: 0.68 },
  heal: { en: 'HEAL', zh: '治疗', color: '#6ef29e', scale: 1.9, life: 0.66 },
  wall_immune: { en: 'BLOCK', zh: '防线免疫', color: '#84f4ff', scale: 2.4, life: 0.78, badge: true },
  deflect: { en: 'DEFLECT!', zh: '偏折!', color: '#ffd45c', scale: 2.4, life: 0.76, badge: true },
  enrage: { en: 'ENRAGE!', zh: '狂暴!', color: '#ff4232', scale: 2.7, life: 0.86, crit: true, badge: true },
  reaction_steam: { en: 'THERMAL SHOCK!', zh: '热冲击!', color: '#7cf4ff', scale: 2.8, life: 0.92, crit: true, badge: true },
  reaction_catalyst: { en: 'OVERLOAD!', zh: '超载!', color: '#ffe84d', scale: 2.85, life: 0.92, crit: true, badge: true },
  reaction_shatter: { en: 'SHATTER!', zh: '碎冰!', color: '#98f6ff', scale: 2.85, life: 0.92, crit: true, badge: true },
  overdrive_start: { en: 'OVERDRIVE!', zh: '超载狂热!', color: '#5cf4ff', scale: 3.3, life: 1.15, crit: true, badge: true },
  overdrive_ready: { en: 'OVERDRIVE READY', zh: '超载就绪', color: '#ffe45c', scale: 2.35, life: 0.85, badge: true },
  fire_tornado: { en: 'FIRE TORNADO!', zh: '火焰龙卷!', color: '#ff8028', scale: 3.0, life: 1.05, crit: true, badge: true },
  evolution: { en: 'AWAKENED!', zh: '觉醒!', color: '#ffe44d', scale: 3.35, life: 1.22, crit: true, badge: true },
  level_up: { en: 'LEVEL UP!', zh: '升级!', color: '#38f2ff', scale: 3.05, life: 1.05, crit: true, badge: true },
});

const FEEDBACK = new Set([
  'shot', 'hit', 'popup', 'skill_cast', 'kill', 'xp_orb', 'level_up', 'elite_drop', 'fence_hit', 'wall_skill',
  'wave_start', 'wave_surge', 'upgrade_tower', 'draft', 'victory', 'defeat', 'ui', 'status', 'boss',
  'leap', 'split', 'mend', 'phase',
  'fence_surge', 'corpse_explode', 'cloud_spawn', 'knockback',
  'wave_horde', 'draft_reroll', 'targeting_change',
  'napalm_blast', 'armored_car', 'cryo_barrage', 'orbital_beam',
  'em_strike', 'wall_immune', 'bullet_split', 'cryo_shatter',
  'reaction', 'overdrive_start', 'overdrive_ready', 'telegraph',
  'combo_milestone', 'fire_tornado', 'evolution',
  'reload_start', 'reload_done', 'mission_claim', 'crate_open', 'equip',
]);

const TELLS = new Set(['leap', 'split', 'mend', 'phase']);

const LEAP_INK = Object.freeze({ core: '#fff1d0', hot: '#e2a23a', mid: '#e2a23a', dim: '#6e5424' });
const SPLIT_CHIPS = Object.freeze(['#efe6d2', '#d7c4a4', '#8c8374']);
const REDUCED_TRAILS = new Set(['spark', 'mote', 'orbit', 'arc', 'streak', 'needle', 'jump', 'burst', 'smoke', 'ember', 'shard', 'splatter', 'gib', 'sweepwave']);

const ALIAS = Object.freeze({
  fencehit: 'fence_hit',
  fence_damage: 'fence_hit',
  fence_attack: 'fence_hit',
  wall_hit: 'fence_hit',
  death: 'kill',
  enemy_kill: 'kill',
  enemy_killed: 'kill',
  killed: 'kill',
  draft_open: 'draft',
  win: 'victory',
  lose: 'defeat',
  lost: 'defeat',
  click: 'ui',
  button: 'ui',
  boss_spawn: 'boss',
  boss_enter: 'boss',
  boss_approach: 'boss',
  boss_warning: 'boss',
  boss_enrage: 'boss',
});

const CRIT_TYPES = new Set(['crit', 'critical', 'critical_hit']);
const SKIP_TAG = new Set(['crit', 'critical', 'splash', 'pierce', 'chain', 'aoe']);

// Minimal-ctx pixel glyphs (for unit tests using fillRect-only stubs)
const GLYPHS = Object.freeze({
  0: ['111', '101', '101', '101', '111'],
  1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'],
  3: ['111', '001', '111', '001', '111'],
  4: ['101', '101', '111', '001', '001'],
  5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'],
  7: ['111', '001', '010', '010', '010'],
  8: ['111', '101', '111', '101', '111'],
  9: ['111', '101', '111', '001', '111'],
  '.': ['000', '000', '000', '000', '010'],
  '+': ['000', '010', '111', '010', '000'],
  '!': ['010', '010', '010', '000', '010'],
  K: ['101', '101', '110', '101', '101'],
  M: ['101', '111', '101', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  T: ['111', '010', '010', '010', '010'],
});

const STYLE = Object.freeze({
  physical: { jitter: 3, sparks: 4, speed: 72, gravity: 0, up: false, arc: true },
  bolt: { jitter: 3, sparks: 4, speed: 78, gravity: 0, up: false, arc: true },
  fire: { jitter: 7, sparks: 6, speed: 48, gravity: -30, up: true, arc: true },
  ice: { jitter: 2, sparks: 5, speed: 34, gravity: 0, up: false, arc: true },
  frost: { jitter: 2, sparks: 5, speed: 30, gravity: 0, up: false, arc: true },
  electric: { jitter: 16, sparks: 4, speed: 96, gravity: 0, up: false, arc: true },
  lightning: { jitter: 16, sparks: 3, speed: 96, gravity: 0, up: false, arc: true },
  wind: { jitter: 6, sparks: 5, speed: 62, gravity: -12, up: false, arc: true },
  energy: { jitter: 4, sparks: 5, speed: 84, gravity: 0, up: false, arc: true },
  poison: { jitter: 2, sparks: 5, speed: 26, gravity: 110, up: false, arc: false },
  support: { jitter: 0, sparks: 0, speed: 0, gravity: 0, up: false, arc: false, ring: true },
  hero: { jitter: 4, sparks: 4, speed: 64, gravity: 16, up: false, arc: true },
  brittle: { jitter: 2, sparks: 4, speed: 38, gravity: 20, up: false, arc: false },
  neutral: { jitter: 3, sparks: 4, speed: 44, gravity: 0, up: false, arc: true },
  hybrid: { jitter: 6, sparks: 5, speed: 52, gravity: 0, up: false, arc: true },
});

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function safeR(value, min = 0.5) {
  return Number.isFinite(value) && value > min ? value : min;
}

function normName(value) {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function hashString(text) {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mix(n) {
  let x = n >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

function rand01(seed) {
  return mix(seed) / 4294967296;
}

function saneX(x) {
  return x >= -80 && x <= ARENA.width + 80;
}

function saneY(y) {
  return y >= -120 && y <= ARENA.height + 120;
}

function isRich(ctx) {
  return Boolean(
    ctx
    && typeof ctx.beginPath === 'function'
    && typeof ctx.arc === 'function'
    && typeof ctx.stroke === 'function'
    && typeof ctx.createLinearGradient === 'function'
    && typeof ctx.createRadialGradient === 'function'
  );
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

function chamferRect(ctx, x, y, w, h, cut) {
  const c = Math.max(0, Math.min(cut, w * 0.35, h * 0.45));
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

function drawEllipse(ctx, x, y, rx, ry, rot = 0, start = 0, end = Math.PI * 2) {
  const rX = safeR(rx, 0.4);
  const rY = safeR(ry, 0.4);
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(x, y, rX, rY, rot, start, end);
  } else {
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.scale(rX, rY);
    ctx.arc(0, 0, 1, start, end);
    ctx.restore();
  }
}

function polyPath(ctx, pts) {
  if (!pts || pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].sx, pts[0].sy);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].sx, pts[i].sy);
  }
  ctx.closePath();
}

/**
 * Continuous boulevard street-plane projection that never jumps onto the elevated
 * rampart deck when a vehicle or wake extends slightly past `wy = 512` under the gate.
 */
function projectStreet(wx, wy, wz = 0) {
  const y = Number.isFinite(wy) ? wy : 0;
  if (y <= CAMERA_3D.worldFenceY) return projectPoint(wx, y, wz);
  const x = Number.isFinite(wx) ? wx : CAMERA_3D.vanishX;
  const z = Number.isFinite(wz) ? wz : 0;
  const safeY = Math.min(CAMERA_3D.worldFenceY + 56, y);
  const u = safeY / CAMERA_3D.worldFenceY;
  const denom = Math.max(0.45, CAMERA_3D.perspRatio - (CAMERA_3D.perspRatio - 1) * u);
  const tRaw = u / denom;
  const roadHalf = CAMERA_3D.roadHalfTop + (CAMERA_3D.roadHalfBottom - CAMERA_3D.roadHalfTop) * tRaw;
  const scale = CAMERA_3D.scaleFar + (CAMERA_3D.scaleNear - CAMERA_3D.scaleFar) * tRaw;
  const nx = (x - CAMERA_3D.vanishX) / (CAMERA_3D.width * 0.5);
  const sx = CAMERA_3D.vanishX + nx * roadHalf;
  const groundSy = CAMERA_3D.fieldTopY + tRaw * (CAMERA_3D.fenceBaseY - CAMERA_3D.fieldTopY);
  const sy = groundSy - z * scale * CAMERA_3D.zScale;
  return { sx, sy, scale, depth: 1, fog: 0, groundSy, onDeck: false };
}

function withAdditive(ctx, fn) {
  const prev = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  try {
    fn();
  } finally {
    ctx.globalCompositeOperation = prev || 'source-over';
  }
}

function drawWetSheen(ctx, sx, sy, rx, ry, colorA, colorB, alpha, time = 0, reduced = false) {
  if (!(alpha > 0.01)) return;
  const rX = safeR(rx, 2);
  const rY = safeR(ry, 1.5);
  const reflH = Math.max(8, rY * 2.45);
  // Vertically stretched, rain-rippled specular street streak (Cyberpunk 2077 wet asphalt)
  drawWetStreak(ctx, sx, sy - rY * 0.12, rX * 1.15, reflH, colorA, alpha * 0.72, time, reduced);
  withAdditive(ctx, () => {
    const g = ctx.createLinearGradient(sx, sy - rY * 0.35, sx, sy + reflH * 0.95);
    g.addColorStop(0, rgba(colorA, alpha * 0.34));
    g.addColorStop(0.5, rgba(colorB, alpha * 0.22));
    g.addColorStop(1, rgba(colorB, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    drawEllipse(ctx, sx, sy + reflH * 0.28, rX * 0.88, reflH * 0.56);
    ctx.fill();
  });
}

// =========================================================================
// PERFORMANCE CACHES: FONT STRINGS, VOLUMETRIC SMOKE SPRITE & DECAL SPRITES
// =========================================================================

const FONT_CACHE = Object.create(null);
const FONT_STACK = 'Orbitron, Rajdhani, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

function getCachedFont(slant, weight, size) {
  const s = Math.max(8, size | 0);
  const key = (slant ? 1 : 0) | ((weight >= 800 ? 1 : 0) << 1) | (s << 2);
  let cached = FONT_CACHE[key];
  if (!cached) {
    cached = `${slant ? 'italic ' : ''}${weight} ${s}px ${FONT_STACK}`;
    FONT_CACHE[key] = cached;
  }
  return cached;
}

function createSpriteCanvas(size) {
  const sz = Math.max(8, size | 0);
  let canvas = null;
  if (typeof globalThis.document !== 'undefined' && typeof globalThis.document.createElement === 'function') {
    try {
      const el = globalThis.document.createElement('canvas');
      if (el && typeof el.getContext === 'function') {
        el.width = sz;
        el.height = sz;
        canvas = el;
      }
    } catch {
      canvas = null;
    }
  }
  if (!canvas && typeof globalThis.OffscreenCanvas === 'function') {
    try {
      canvas = new globalThis.OffscreenCanvas(sz, sz);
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
  if (!ctx || typeof ctx.createRadialGradient !== 'function') return null;
  return { canvas, ctx, size: sz };
}

let SMOKE_PUFF_SPRITE = undefined;

function getSmokePuffSprite() {
  if (SMOKE_PUFF_SPRITE !== undefined) return SMOKE_PUFF_SPRITE;
  const surf = createSpriteCanvas(64);
  if (!surf) {
    SMOKE_PUFF_SPRITE = null;
    return null;
  }
  const { ctx, canvas, size } = surf;
  const half = size * 0.5;
  const sg = ctx.createRadialGradient(half, half * 0.92, size * 0.03, half, half, half);
  sg.addColorStop(0.00, 'rgba(18, 13, 22, 1.00)');
  sg.addColorStop(0.40, 'rgba(14, 11, 19, 0.72)');
  sg.addColorStop(0.74, 'rgba(12, 10, 17, 0.25)');
  sg.addColorStop(1.00, 'rgba(10, 9, 15, 0.00)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, size, size);
  SMOKE_PUFF_SPRITE = canvas;
  return canvas;
}

const DECAL_SPRITE_CACHE = new Map();

function getDecalSprite(subKind, variant) {
  const v = ((variant | 0) % 3 + 3) % 3;
  const key = `${subKind}|${v}`;
  if (DECAL_SPRITE_CACHE.has(key)) return DECAL_SPRITE_CACHE.get(key);
  const surf = createSpriteCanvas(96);
  if (!surf) {
    DECAL_SPRITE_CACHE.set(key, null);
    return null;
  }
  const { ctx, canvas, size } = surf;
  const half = size * 0.5;
  const r = size * 0.41;
  const seed = hashString(key) ^ 0x517cc1b7;

  if (subKind === 'scorch') {
    traceNoiseEllipse(ctx, half, half, r * 1.02, r * 1.02, 14, 0.21, seed);
    const sg = ctx.createRadialGradient(half, half, r * 0.08, half, half, r * 1.12);
    sg.addColorStop(0.00, 'rgba(6, 4, 7, 0.78)');
    sg.addColorStop(0.58, 'rgba(12, 7, 10, 0.48)');
    sg.addColorStop(1.00, 'rgba(8, 5, 9, 0)');
    ctx.fillStyle = sg;
    ctx.fill();
  } else if (subKind === 'frost') {
    const pts = 12;
    ctx.beginPath();
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const jag = (i % 2 === 0 ? 1.06 : 0.68) + (rand01(seed + i * 19) - 0.5) * 0.22;
      const px = half + Math.cos(a) * r * jag;
      const py = half + Math.sin(a) * r * jag;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const fg = ctx.createRadialGradient(half, half, r * 0.06, half, half, r * 1.08);
    fg.addColorStop(0.00, 'rgba(216, 252, 255, 0.48)');
    fg.addColorStop(0.55, 'rgba(74, 206, 255, 0.28)');
    fg.addColorStop(1.00, 'rgba(36, 134, 218, 0)');
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(202, 248, 255, 0.56)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  } else if (subKind === 'acid') {
    traceNoiseEllipse(ctx, half, half, r * 0.96, r * 0.96, 14, 0.20, seed + 7);
    const ag = ctx.createRadialGradient(half, half, r * 0.08, half, half, r * 1.05);
    ag.addColorStop(0.00, 'rgba(18, 44, 10, 0.68)');
    ag.addColorStop(0.65, 'rgba(48, 122, 22, 0.40)');
    ag.addColorStop(1.00, 'rgba(42, 92, 18, 0)');
    ctx.fillStyle = ag;
    ctx.fill();
    ctx.strokeStyle = 'rgba(156, 246, 68, 0.52)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  } else {
    // Plasma / Electric radial scorch star
    traceNoiseEllipse(ctx, half, half, r * 0.92, r * 0.92, 12, 0.24, seed + 13);
    const pg = ctx.createRadialGradient(half, half, r * 0.05, half, half, r * 1.02);
    pg.addColorStop(0.00, 'rgba(6, 8, 18, 0.70)');
    pg.addColorStop(0.62, 'rgba(12, 18, 34, 0.42)');
    pg.addColorStop(1.00, 'rgba(8, 12, 24, 0)');
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(116, 232, 255, 0.46)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  DECAL_SPRITE_CACHE.set(key, canvas);
  return canvas;
}

function drawAnamorphicFlare(ctx, sx, sy, halfLen, halfH, color, alpha, tintShift = '#64f4ff') {
  if (!(alpha > 0.01) || !(halfLen > 2)) return;
  const len = safeR(halfLen, 4);
  const hh = safeR(halfH, 1.2);
  withAdditive(ctx, () => {
    // Wide subtle chromatic horizontal anamorphic streak
    const outer = ctx.createLinearGradient(sx - len, sy, sx + len, sy);
    outer.addColorStop(0, rgba(tintShift, 0));
    outer.addColorStop(0.22, rgba(tintShift, alpha * 0.28));
    outer.addColorStop(0.45, rgba(color, alpha * 0.68));
    outer.addColorStop(0.5, rgba('#ffffff', alpha * 0.96));
    outer.addColorStop(0.55, rgba(color, alpha * 0.68));
    outer.addColorStop(0.78, rgba(tintShift, alpha * 0.28));
    outer.addColorStop(1, rgba(tintShift, 0));
    ctx.fillStyle = outer;
    ctx.beginPath();
    ctx.moveTo(sx - len, sy);
    ctx.quadraticCurveTo(sx, sy - hh * 1.45, sx + len, sy);
    ctx.quadraticCurveTo(sx, sy + hh * 1.45, sx - len, sy);
    ctx.closePath();
    ctx.fill();

    // Tight razor-hot white optical filament core (only on bright peaks)
    if (alpha > 0.34) {
      const coreLen = len * 0.58;
      ctx.fillStyle = rgba('#fff9e4', alpha * 0.85);
      ctx.beginPath();
      ctx.moveTo(sx - coreLen, sy);
      ctx.quadraticCurveTo(sx, sy - hh * 0.42, sx + coreLen, sy);
      ctx.quadraticCurveTo(sx, sy + hh * 0.42, sx - coreLen, sy);
      ctx.closePath();
      ctx.fill();
    }
  });
}

/**
 * Draws an organic turbulent volumetric smoke plume with 100% feathered atmospheric
 * edges using cached smoke & optical glow sprites (ZERO per-frame radial gradients!).
 */
function drawBacklitSmokePuff(ctx, sx, sy, rx, ry, smokeAlpha, litColor, litAlpha, seed = 1) {
  if (!(smokeAlpha > 0.015)) return;
  const rX = safeR(rx, 2.5);
  const rY = safeR(ry, 2.0);
  const aS = clamp(smokeAlpha, 0, 0.78);
  const sprite = typeof ctx.drawImage === 'function' ? getSmokePuffSprite() : null;
  const prevAlpha = Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1;

  if (sprite) {
    // 2-3 asymmetric overlapping feathered sub-billows blitted from cached sprite
    for (let i = 0; i < 3; i++) {
      const ox = (rand01(seed + i * 19) - 0.5) * rX * 0.70;
      const oy = (rand01(seed + i * 37) - 0.5) * rY * 0.52 - i * rY * 0.10;
      const scale = i === 0 ? 1.0 : (0.68 + rand01(seed + i * 53) * 0.26);
      const rw = rX * scale;
      const rh = rY * scale;
      ctx.globalAlpha = prevAlpha * aS * (i === 0 ? 0.58 : 0.34);
      ctx.drawImage(sprite, sx + ox - rw, sy + oy - rh, rw * 2, rh * 2);
    }
    ctx.globalAlpha = prevAlpha;
  } else {
    // Fast gradient-free fallback for headless mock contexts lacking drawImage
    ctx.fillStyle = `rgba(16, 12, 20, ${(aS * 0.44).toFixed(3)})`;
    ctx.beginPath();
    drawEllipse(ctx, sx, sy, rX, rY);
    ctx.fill();
    ctx.fillStyle = `rgba(14, 11, 18, ${(aS * 0.28).toFixed(3)})`;
    ctx.beginPath();
    drawEllipse(ctx, sx + (rand01(seed + 19) - 0.5) * rX * 0.5, sy - rY * 0.14, rX * 0.74, rY * 0.72);
    ctx.fill();
  }

  // Soft warm lower-belly fire backlighting via cached optical glow sprite
  if (litAlpha > 0.02 && litColor) {
    const la = clamp(litAlpha * 0.54, 0, 0.56);
    const bx = sx + (rand01(seed + 71) - 0.5) * rX * 0.3;
    const by = sy + rY * 0.30;
    const lr = safeR(Math.max(rX * 0.82, rY * 0.72), 2);
    drawGlowSprite(ctx, bx, by, lr, litColor, la, 'lighter');
  }
}

function traceNoiseEllipse(ctx, sx, sy, rx, ry, segments, amp, seed, phase = 0) {
  const segs = Math.max(8, segments | 0);
  const rX = safeR(rx, 1.5);
  const rY = safeR(ry, 1);
  ctx.beginPath();
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const n = fbm2D(Math.cos(a) * 1.7 + phase, Math.sin(a) * 1.7 + (seed % 97) * 0.1, 2, seed);
    const mod = 1 + (n - 0.5) * 2 * amp;
    const px = sx + Math.cos(a) * rX * mod;
    const py = sy + Math.sin(a) * rY * mod;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function readTags(event) {
  if (Array.isArray(event.tags)) return event.tags;
  if (typeof event.tags === 'string') return [event.tags];
  return [];
}

function isCrit(event) {
  if (!event || typeof event !== 'object') return false;
  if (event.crit === true || event.critical === true || event.isCrit === true) return true;
  if (event.crit === 1 || event.critical === 1) return true;
  if (typeof event.crit === 'number' && Number.isFinite(event.crit) && event.crit > 1) return true;
  const tags = readTags(event);
  for (let i = 0; i < tags.length; i++) {
    const name = normName(tags[i]);
    if (name === 'crit' || name === 'critical') return true;
  }
  return false;
}

function readDamage(event) {
  const direct = finite(event.damage);
  if (direct != null) return direct;
  return finite(event.amount);
}

function readRatio(event) {
  const value = finite(event.ratio);
  if (value == null) return null;
  return Math.min(1, Math.max(0, value));
}

function readHeal(event, hint) {
  const direct = finite(event.heal);
  if (direct != null && direct > 0) return direct;
  const alt = finite(event.healing);
  if (alt != null && alt > 0) return alt;
  if (hint === 'heal' || hint === 'buff') {
    const amount = finite(event.amount);
    if (amount != null && amount > 0) return amount;
    const damage = finite(event.damage);
    if (damage != null && damage > 0) return damage;
  }
  return null;
}

function readRank(event) {
  const n = finite(event.rank);
  if (n == null) return null;
  const rounded = Math.round(n);
  if (rounded > 4) return 4;
  if (rounded < 1) return null;
  return rounded;
}

function readSplash(event) {
  if (event.splash === true) return 18;
  const n = finite(event.splash);
  if (n != null && n > 0) return Math.max(8, Math.min(84, n));
  if (n != null) return 0;
  const attack = normName(event.attack || event.impact || '');
  if (attack === 'splash' || attack === 'aoe') return 16;
  return 0;
}

function readCount(value, max) {
  if (value === true) return 1;
  const n = finite(value);
  if (n == null || n <= 0) return 0;
  return Math.max(0, Math.min(max, Math.round(n)));
}

function deliveryName(value) {
  const name = normName(value);
  if (name === 'pierce') return 'pierce';
  if (name === 'splash' || name === 'aoe') return 'splash';
  if (name === 'chain') return 'chain';
  return '';
}

function readDelivery(event, type) {
  const named = deliveryName(event.attack) || deliveryName(event.impact) || deliveryName(event.impactType);
  if (named) return named;
  let pierce = readCount(event.pierce, 8) > 0;
  const splashN = finite(event.splash);
  let splash = event.splash === true || (splashN != null && splashN > 0);
  let chain = readCount(event.chain, 8) > 0;
  const tags = readTags(event);
  for (let i = 0; i < tags.length; i++) {
    const flag = deliveryName(tags[i]);
    if (flag === 'pierce') pierce = true;
    else if (flag === 'splash') splash = true;
    else if (flag === 'chain') chain = true;
  }
  if (!pierce && !splash && Array.isArray(event.points) && event.points.length > 0) chain = true;
  const flags = (pierce ? 1 : 0) + (splash ? 1 : 0) + (chain ? 1 : 0);
  if (flags === 1) {
    if (pierce) return 'pierce';
    if (splash) return 'splash';
    return 'chain';
  }
  if (flags > 1) {
    if (type === 'shot' && pierce) return 'pierce';
    if (splash && type !== 'shot') return 'splash';
    if (chain) return 'chain';
    if (splash) return 'splash';
    return 'pierce';
  }
  if (type !== 'shot' && type !== 'hit') return '';
  const element = normName(event.towerType || event.unitType || event.sourceType || event.attackerType || '');
  if (element === 'bolt') return 'pierce';
  if (element === 'fire') return 'splash';
  if (element === 'lightning') return 'chain';
  return '';
}

function readElement(event, hint, feedbackType) {
  const statusName = normName(event.status) || normName(event.statusType);
  if (feedbackType === 'status' && statusName) return statusName;
  const keys = ['damageType', 'element', 'towerType', 'unitType', 'sourceType', 'attackerType', 'skillId'];
  for (let i = 0; i < keys.length; i++) {
    const name = normName(event[keys[i]]);
    if (name) return name;
  }
  if (statusName) return statusName;
  const tags = readTags(event);
  for (let i = 0; i < tags.length; i++) {
    const name = normName(tags[i]);
    if (!name || SKIP_TAG.has(name)) continue;
    return name;
  }
  return hint || '';
}

function behaviorFrom(element) {
  const key = normName(element);
  if (ELEMENT_BEHAVIOR[key]) return ELEMENT_BEHAVIOR[key];
  if (!key) return 'neutral';
  return 'hybrid';
}

function paletteFor(element, behavior) {
  if (behavior === 'hybrid') {
    const index = hashString(normName(element) || 'hybrid') % HYBRID_PALETTES.length;
    return HYBRID_PALETTES[index];
  }
  return PALETTES[behavior] || PALETTES.neutral;
}

function readLooseXY(event) {
  let x = finite(event.x);
  let y = finite(event.y);
  if (x == null) x = finite(event.fx);
  if (y == null) y = finite(event.fy);
  if ((x == null || y == null) && event.position && typeof event.position === 'object') {
    if (x == null) x = finite(event.position.x);
    if (y == null) y = finite(event.position.y);
  }
  return {
    x: x != null && saneX(x) ? x : null,
    y: y != null && saneY(y) ? y : null,
  };
}

function readTarget(event) {
  let x = finite(event.targetX);
  let y = finite(event.targetY);
  if (x == null) x = finite(event.tx);
  if (y == null) y = finite(event.ty);
  if (x == null) x = finite(event.toX);
  if (y == null) y = finite(event.toY);
  if (x == null || y == null || !saneX(x) || !saneY(y)) return null;
  return { x, y };
}

function readSlot(event, type) {
  const keys = type === 'shot'
    ? ['fromIndex', 'sourceSlot', 'slot', 'slotIndex']
    : type === 'merge'
      ? ['toIndex', 'targetSlot', 'slot', 'slotIndex', 'fromIndex', 'sourceSlot']
      : ['slot', 'slotIndex', 'toIndex', 'targetSlot'];
  for (let i = 0; i < keys.length; i++) {
    const value = event[keys[i]];
    if (Number.isInteger(value) && value >= 0 && value < 10) return value;
  }
  return null;
}

function readPoints(event) {
  const sources = [event.points, event.hops, event.chainPoints];
  const out = [];
  for (let s = 0; s < sources.length; s++) {
    const list = sources[s];
    if (!Array.isArray(list)) continue;
    const limit = Math.min(list.length, 12);
    for (let i = 0; i < limit && out.length < 6; i++) {
      const point = list[i];
      if (!point || typeof point !== 'object') continue;
      const x = finite(point.x);
      const y = finite(point.y);
      if (x == null || y == null || !saneX(x) || !saneY(y)) continue;
      out.push({ x, y });
    }
    if (out.length) break;
  }
  return out;
}

function resolveKind(event) {
  const raw = normName(event.type);
  if (raw === 'run_end') {
    return { type: event.outcome === 'victory' ? 'victory' : 'defeat', forceCrit: false, hint: '' };
  }
  const hinted = normName(event.eventType || event.event);
  const candidates = [];
  if (raw) candidates.push(raw);
  if (hinted && hinted !== raw) candidates.push(hinted);
  for (let i = 0; i < candidates.length; i++) {
    const name = candidates[i];
    if (CRIT_TYPES.has(name)) return { type: 'hit', forceCrit: true, hint: '' };
    const aliased = ALIAS[name] || name;
    if (FEEDBACK.has(aliased)) return { type: aliased, forceCrit: false, hint: '', rawName: name };
  }
  for (let i = 0; i < candidates.length; i++) {
    if (ELEMENT_BEHAVIOR[candidates[i]]) return { type: '', forceCrit: false, hint: candidates[i] };
  }
  return null;
}

function slotPoint(event, type) {
  const index = readSlot(event, type);
  if (index == null) return null;
  const slot = slotGeometry(index);
  return { x: slot.x, y: slot.y, fromSlot: true };
}

function tellFeedback(type, event) {
  const x = finite(event.x);
  const y = finite(event.y);
  if (x == null || y == null) return null;
  return {
    type,
    element: '',
    behavior: 'neutral',
    crit: false,
    damage: null,
    heal: null,
    position: { x, y, fromSlot: false },
    x,
    y,
    target: null,
    rank: null,
    splash: 0,
    chain: 0,
    pierce: 0,
    delivery: '',
    stacks: 0,
    points: [],
    time: finite(event.time) ?? 0,
    cue: '',
    approach: false,
    execute: false,
    ratio: null,
  };
}

/**
 * Pure description of one feedback event. Returns null when the event is not visual/audio feedback.
 */
export function describeFeedback(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return null;
  const resolved = resolveKind(event);
  if (!resolved) return null;
  if (TELLS.has(resolved.type)) return tellFeedback(resolved.type, event);
  const element = readElement(event, resolved.hint, resolved.type);
  const behavior = behaviorFrom(element);
  let type = resolved.type;
  const target = readTarget(event);
  const damage = readDamage(event);
  if (!type) {
    const hint = resolved.hint;
    if (hint === 'heal' || hint === 'buff' || hint === 'aura') type = 'status';
    else if ((damage != null && damage > 0) || isCrit(event)) type = 'hit';
    else if (target) type = 'shot';
    else type = 'status';
  }
  if (!FEEDBACK.has(type)) return null;
  const loose = readLooseXY(event);
  let position = loose.x != null && loose.y != null ? { x: loose.x, y: loose.y, fromSlot: false } : null;
  if (!position) position = slotPoint(event, type);
  const cueName = normName(event.cue || event.name || event.tone || event.id || '');
  const cue = type === 'ui' && (cueName === 'error' || cueName === 'invalid' || cueName === 'cancel' || event.ok === false)
    ? 'error'
    : (type === 'ui' ? 'ui' : '');
  const targetId = typeof event.targetId === 'string' && event.targetId
    ? event.targetId
    : Number.isFinite(event.targetId)
      ? String(event.targetId)
      : (typeof event.enemyId === 'string' && event.enemyId
        ? event.enemyId
        : Number.isFinite(event.enemyId)
          ? String(event.enemyId)
          : (typeof event.target === 'string' && event.target ? event.target : null));
  const isBossWarning = resolved.rawName === 'boss_warning' || (type === 'boss' && event.warning === true);
  return {
    ...(event.visualCluster ? {visualCluster:event.visualCluster} : {}),
    type,
    element,
    behavior,
    crit: resolved.forceCrit || isCrit(event),
    pointBlank: event.pointBlank === true,
    farFalloff: event.farFalloff === true,
    targetId,
    isWeak: event.isWeak === true,
    isResist: event.isResist === true,
    isPercentHp: event.isPercentHp === true,
    damageType: normName(event.damageType || event.element || ''),
    skillId: normName(event.skillId || ''),
    wallSkillId: normName(event.wallSkillId || ''),
    tag: normName(event.tag || ''),
    evolved: event.evolved === true,
    isElite: event.isElite === true,
    isBoss: event.isBoss === true,
    isEliteWave: event.isEliteWave === true,
    isBossWave: event.isBossWave === true,
    rolls: finite(event.rolls) ?? 1,
    angle: finite(event.angle),
    isVolley: event.isVolley === true,
    isSplit: event.isSplit === true,
    blockedByImmunity: event.blockedByImmunity === true,
    blockedByShield: event.blockedByShield === true,
    deflected: event.deflected === true,
    damage,
    heal: readHeal(event, resolved.hint || element),
    position,
    x: loose.x != null ? loose.x : (position ? position.x : null),
    y: loose.y != null ? loose.y : (position ? position.y : null),
    target,
    rank: readRank(event),
    splash: readSplash(event),
    chain: readCount(event.chain, 8),
    pierce: readCount(event.pierce, 8),
    delivery: readDelivery(event, type),
    stacks: readCount(event.stacks, 8),
    points: readPoints(event),
    time: finite(event.time) ?? 0,
    cue,
    approach: isBossWarning,
    execute: event.execute === true,
    ratio: readRatio(event),
    reaction: typeof event.reaction === 'string' ? normName(event.reaction) : '',
    radius: finite(event.radius),
    source: typeof event.source === 'string' ? normName(event.source) : '',
    amount: finite(event.amount),
    fieldKind: typeof event.kind === 'string' ? normName(event.kind) : '',
    kind: typeof event.kind === 'string' ? normName(event.kind) : '',
    xp: finite(event.xp),
    level: finite(event.level),
    queued: finite(event.queued),
    combo: finite(event.combo) ?? finite(event.count) ?? finite(event.milestone),
    count: finite(event.count) ?? finite(event.combo) ?? finite(event.milestone),
    duration: finite(event.duration),
    cardId: normName(event.cardId || ''),
    name: typeof event.name === 'string' ? event.name : '',
    rarity: normName(event.rarity || ''),
    mag: finite(event.mag),
    missionId: normName(event.missionId || event.id || ''),
    slot: typeof event.slot === 'string' ? normName(event.slot) : '',
  };
}

function asList(events) {
  if (Array.isArray(events)) return events;
  if (events && typeof events === 'object' && (typeof events.type === 'string' || typeof events.event === 'string' || typeof events.eventType === 'string')) {
    return [events];
  }
  return [];
}

/**
 * Cap and describe a shared event batch. Does not mutate the input array.
 */
export function collectFeedback(events, limits) {
  const list = asList(events);
  if (!list.length) return [];
  const start = Math.max(0, list.length - SCAN_LIMIT);
  const groups = new Map();
  for (let i = start; i < list.length; i++) {
    const desc = describeFeedback(list[i]);
    if (!desc) continue;
    let bucket = groups.get(desc.type);
    if (!bucket) {
      bucket = [];
      groups.set(desc.type, bucket);
    }
    bucket.push(desc);
  }
  const table = limits || LIMITS;
  const out = [];
  for (const [type, bucket] of groups) {
    if (!Object.prototype.hasOwnProperty.call(table, type)) continue;
    const cap = table[type];
    if (!Number.isFinite(cap) || cap <= 0) continue;
    if (type === 'hit' || type === 'kill') {
      bucket.sort((a, b) => Number(b.crit) - Number(a.crit) || Number(b.isPercentHp) - Number(a.isPercentHp) || (b.damage || 0) - (a.damage || 0));
    }
    const count = Math.min(bucket.length, Math.floor(cap));
    for (let i = 0; i < count; i++) out.push(bucket[i]);
  }
  return out;
}

/**
 * Clean compact damage formatter — ZERO 9999 cap!
 * Formats `45`, `1.2K`, `48.5K`, `3.2M`, `1.4B` (en) or `45`, `1.2万`, `3.5亿` (zh).
 */
export function formatDamageNumber(value, lang = 'en') {
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 10) {
    const r = Math.round(value * 10) / 10;
    if (!(r > 0)) return '';
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  }
  if (value < 1000) return String(Math.round(value));
  return formatCompactNumber(value, lang);
}

function damageColorFor(desc, palette) {
  if (desc.crit) return '#ffe44d';
  if (desc.isPercentHp) return '#ff3456';
  if (desc.isResist) return '#9aa6b2';
  if (desc.isWeak) return '#ffbf38';
  const dt = desc.damageType || desc.behavior;
  if (dt === 'fire') return '#ff6d32';
  if (dt === 'ice' || dt === 'frost') return '#78eeff';
  if (dt === 'electric' || dt === 'lightning') return '#ffe85c';
  if (dt === 'wind') return '#64f0b4';
  if (dt === 'energy') return '#e078ff';
  if (dt === 'poison') return '#a8f04a';
  if (dt === 'physical') return '#f8fafc';
  return palette.hot || '#f8fafc';
}

function fade(item) {
  const max = item.maxLife > 0 ? item.maxLife : 1;
  const t = item.life / max;
  if (!(t > 0)) return 0;
  return t > 0.8 ? 1 : t / 0.8;
}

function fallbackPoint(type) {
  if (type === 'fence_hit' || type === 'defeat' || type === 'wall_skill') return { x: ARENA.width / 2, y: ARENA.fenceY };
  if (type === 'merge') return { x: ARENA.width / 2, y: ARENA.frontY - 24 };
  if (type === 'draft') return { x: ARENA.width / 2, y: 76 };
  if (type === 'victory' || type === 'elite_drop') return { x: ARENA.width / 2, y: 220 };
  if (type === 'boss') return { x: ARENA.width / 2, y: 84 };
  return null;
}

function visualPoint(desc) {
  if (desc.position) {
    if (desc.position.fromSlot && (desc.type === 'shot' || desc.type === 'merge' || desc.type === 'status')) {
      return { x: desc.position.x, y: desc.position.y - 14 };
    }
    return { x: desc.position.x, y: desc.position.y };
  }
  return fallbackPoint(desc.type);
}

function shotOctant(desc, point) {
  let dx = 0;
  let dy = point.y >= ARENA.fenceY - 4 ? -1 : 1;
  if (desc.target) {
    const tdx = desc.target.x - point.x;
    const tdy = desc.target.y - point.y;
    if (Math.abs(tdx) + Math.abs(tdy) >= 4) {
      dx = tdx;
      dy = tdy;
    }
  } else if (Number.isFinite(desc.angle)) {
    dx = Math.cos(desc.angle);
    dy = Math.sin(desc.angle);
  }
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  let ux = 0;
  let uy = 0;
  if (adx >= ady * 0.45) ux = dx < 0 ? -1 : 1;
  if (ady >= adx * 0.45) uy = dy < 0 ? -1 : 1;
  if (ux === 0 && uy === 0) uy = dy < 0 ? -1 : 1;
  return { x: ux, y: uy };
}

// =========================================================================
// PART 1: 3D-PROJECTED GROUND HAZARDS & ARMORED VEHICLES (`drawHazardsGround`)
// =========================================================================

function hazardRatio(h) {
  const t = finite(h.timer) ?? finite(h.remaining) ?? 1;
  const m = finite(h.maxTimer) ?? finite(h.duration) ?? Math.max(t, 1);
  return m > 0 ? clamp(t / m, 0, 1) : 1;
}

/**
 * Slender, jagged, wind-whipped asymmetric flame wisp (ZERO dome/candy-corn blobs, ZERO hard base edge!).
 * Feathers cleanly from alpha 0 at its root through twisting S-curve mid-body to a razor-whipped tip.
 */
function drawOrganicFlameRibbon(ctx, sx, sy, w, h, time, reduced, evolved, alpha, seed) {
  const fw = safeR(w * 0.62, 1.4);
  const fh = safeR(h, 6);
  const t = reduced ? 0 : time;
  const phase = (seed % 997) * 0.17;
  const wind = Math.sin(t * 7.8 + phase) * fw * 1.4 + (rand01(seed + 11) - 0.5) * fw * 2.2;
  const curl = Math.cos(t * 11.4 + phase * 1.6) * fw * 1.8 - wind * 0.45;
  const tipX = sx + wind * 0.95 + curl * 0.65;
  const tipY = sy - fh;
  const midX = sx + wind * 0.52;
  const midY = sy - fh * 0.48;
  const waist = fw * (0.48 + 0.14 * Math.sin(t * 15 + phase));

  // Feathered translucent S-ribbon (starts at alpha 0 at base so NO hard flat base seam!)
  const fg = ctx.createLinearGradient(sx, sy + 2, tipX, tipY);
  if (evolved) {
    fg.addColorStop(0.00, 'rgba(255, 118, 42, 0)');
    fg.addColorStop(0.18, `rgba(255, 152, 64, ${(0.68 * alpha).toFixed(3)})`);
    fg.addColorStop(0.48, `rgba(232, 34, 128, ${(0.62 * alpha).toFixed(3)})`);
    fg.addColorStop(0.80, `rgba(148, 14, 88, ${(0.34 * alpha).toFixed(3)})`);
    fg.addColorStop(1.00, 'rgba(72, 6, 46, 0)');
  } else {
    fg.addColorStop(0.00, 'rgba(255, 134, 32, 0)');
    fg.addColorStop(0.18, `rgba(255, 168, 48, ${(0.70 * alpha).toFixed(3)})`);
    fg.addColorStop(0.50, `rgba(234, 62, 14, ${(0.64 * alpha).toFixed(3)})`);
    fg.addColorStop(0.82, `rgba(152, 16, 8, ${(0.32 * alpha).toFixed(3)})`);
    fg.addColorStop(1.00, 'rgba(64, 6, 6, 0)');
  }
  withAdditive(ctx, () => {
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(sx - fw * 0.85, sy + 1);
    ctx.bezierCurveTo(
      sx - fw * 1.15 + wind * 0.25, sy - fh * 0.24,
      midX - waist * 1.15, midY - fh * 0.12,
      tipX, tipY,
    );
    ctx.bezierCurveTo(
      midX + waist * 0.85 + curl * 0.25, midY + fh * 0.04,
      sx + fw * 0.92 + wind * 0.15, sy - fh * 0.20,
      sx + fw * 0.78, sy + 1,
    );
    ctx.closePath();
    ctx.fill();

    // Fine asymmetric white-amber filament spine inside the lower-mid lick
    const cg = ctx.createLinearGradient(sx, sy, midX + curl * 0.25, sy - fh * 0.62);
    cg.addColorStop(0.00, 'rgba(255, 224, 128, 0)');
    cg.addColorStop(0.28, `rgba(255, 236, 152, ${(0.46 * alpha).toFixed(3)})`);
    cg.addColorStop(0.68, evolved
      ? `rgba(255, 96, 132, ${(0.24 * alpha).toFixed(3)})`
      : `rgba(255, 128, 32, ${(0.26 * alpha).toFixed(3)})`);
    cg.addColorStop(1.00, 'rgba(255, 86, 18, 0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(sx - fw * 0.38, sy);
    ctx.quadraticCurveTo(midX - waist * 0.35, midY, midX + curl * 0.28, sy - fh * 0.62);
    ctx.quadraticCurveTo(midX + waist * 0.32, midY + fh * 0.06, sx + fw * 0.34, sy);
    ctx.closePath();
    ctx.fill();
  });
}

/**
 * Jagged, wind-whipped continuous turbulent flame sheet across `[x0 .. x1]`.
 * - Bottom fades cleanly to alpha 0 (ZERO solid opaque butter-yellow bar!)
 * - Sharp jagged wind-sheared crests plunging into deep dark valleys (ZERO smooth domes!)
 */
function drawTurbulentFlameCurtain(ctx, x0, x1, baseSy, baseDrop, maxH, sc, time, reduced, evolved, alpha, seed, layer) {
  const span = x1 - x0;
  if (!(span > 4) || !(alpha > 0.01)) return;
  const t = reduced ? 0 : time;
  const segs = clamp(Math.round(span / (3.4 * Math.max(0.65, sc))), 36, 78);
  const peaks = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const edgeEnv = Math.sin(clamp(u, 0, 1) * Math.PI);
    const env = Math.pow(edgeEnv, 0.42);

    // High-contrast ridged flame noise: deep valleys (0.04) -> fluid leaping crests (1.42)!
    const nx = u * (8.5 + layer * 3.0) + layer * 4.7;
    const ny = -t * (3.2 + layer * 0.9) + seed * 0.019;
    const rawFbm = fbm2D(nx, ny, 3, seed + layer * 131);
    const ridged = 1 - Math.abs(rawFbm * 2 - 1);
    const fbmPeak = Math.pow(clamp((ridged - 0.34) / 0.64, 0, 1), 1.45);
    const lick1 = Math.pow(Math.max(0, Math.sin(u * 27.0 + t * 8.6 + layer * 2.3 + (seed % 19))), 2.2);
    const lick2 = Math.pow(Math.max(0, Math.sin(u * 49.0 - t * 14.2 + layer * 3.9 + (seed % 31))), 2.6);
    const cluster = 0.44 + 0.56 * (0.5 + 0.5 * Math.sin(u * 10.5 - t * 3.8 + layer * 1.7));
    const energy = clamp((fbmPeak * 0.62 + lick1 * 0.46 + lick2 * 0.34) * cluster, 0.03, 1.38);

    const h = maxH * (0.04 + energy * 1.08) * env;
    const windShear = (
      (2.4 + energy * 6.8) * Math.sin(t * 5.4 + u * 9.5 + layer * 1.8)
      + (valueNoise2D(u * 12.0, -t * 4.2 + layer, seed + 59) - 0.42) * 11.0 * energy
    ) * sc;

    const bx = x0 + span * u;
    const by = baseSy + Math.sin(u * Math.PI) * baseDrop * 0.25 + (valueNoise2D(u * 9, layer, seed + 17) - 0.5) * 3.0 * sc;
    peaks.push({ bx, by, tx: bx + windShear, ty: by - h, h, energy, env });
  }

  const paintCurtain = () => {
    const grad = ctx.createLinearGradient(0, baseSy + baseDrop * 0.6, 0, baseSy - maxH * 1.38);
    if (layer === 0) {
      if (evolved) {
        grad.addColorStop(0.00, 'rgba(136, 14, 68, 0)');
        grad.addColorStop(0.14, `rgba(218, 36, 114, ${(0.72 * alpha).toFixed(3)})`);
        grad.addColorStop(0.44, `rgba(244, 62, 42, ${(0.64 * alpha).toFixed(3)})`);
        grad.addColorStop(0.76, `rgba(156, 16, 88, ${(0.34 * alpha).toFixed(3)})`);
        grad.addColorStop(1.00, 'rgba(64, 6, 38, 0)');
      } else {
        grad.addColorStop(0.00, 'rgba(128, 16, 8, 0)');
        grad.addColorStop(0.14, `rgba(222, 54, 14, ${(0.74 * alpha).toFixed(3)})`);
        grad.addColorStop(0.46, `rgba(248, 92, 18, ${(0.64 * alpha).toFixed(3)})`);
        grad.addColorStop(0.78, `rgba(148, 18, 8, ${(0.32 * alpha).toFixed(3)})`);
        grad.addColorStop(1.00, 'rgba(54, 6, 6, 0)');
      }
    } else if (layer === 1) {
      if (evolved) {
        grad.addColorStop(0.00, 'rgba(255, 86, 42, 0)');
        grad.addColorStop(0.18, `rgba(255, 144, 68, ${(0.56 * alpha).toFixed(3)})`);
        grad.addColorStop(0.48, `rgba(255, 68, 134, ${(0.44 * alpha).toFixed(3)})`);
        grad.addColorStop(0.80, `rgba(196, 22, 118, ${(0.18 * alpha).toFixed(3)})`);
        grad.addColorStop(1.00, 'rgba(130, 12, 76, 0)');
      } else {
        grad.addColorStop(0.00, 'rgba(255, 96, 18, 0)');
        grad.addColorStop(0.18, `rgba(255, 168, 44, ${(0.56 * alpha).toFixed(3)})`);
        grad.addColorStop(0.48, `rgba(255, 98, 20, ${(0.42 * alpha).toFixed(3)})`);
        grad.addColorStop(0.80, `rgba(198, 28, 10, ${(0.18 * alpha).toFixed(3)})`);
        grad.addColorStop(1.00, 'rgba(120, 12, 6, 0)');
      }
    } else {
      grad.addColorStop(0.00, 'rgba(255, 198, 72, 0)');
      grad.addColorStop(0.24, `rgba(255, 242, 164, ${(0.52 * alpha).toFixed(3)})`);
      grad.addColorStop(0.58, `rgba(255, 162, 46, ${(0.28 * alpha).toFixed(3)})`);
      grad.addColorStop(1.00, 'rgba(255, 86, 18, 0)');
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(peaks[0].bx, peaks[0].by + baseDrop * 0.35);
    ctx.lineTo(peaks[0].tx, peaks[0].ty);
    // Fine high-density midpoint spline preserves jagged flame tips while smoothing straight mountain facets!
    for (let i = 1; i < peaks.length - 1; i++) {
      const mx = (peaks[i].tx + peaks[i + 1].tx) * 0.5;
      const my = (peaks[i].ty + peaks[i + 1].ty) * 0.5;
      ctx.quadraticCurveTo(peaks[i].tx, peaks[i].ty, mx, my);
    }
    const last = peaks[peaks.length - 1];
    ctx.lineTo(last.tx, last.ty);
    ctx.lineTo(last.bx, last.by + baseDrop * 0.35);
    ctx.closePath();
    ctx.fill();
  };

  if (layer >= 1) {
    withAdditive(ctx, paintCurtain);
  } else {
    paintCurtain();
  }
  return peaks;
}

/**
 * Glowing fractured magma cracks embedded in charred asphalt.
 */
function drawMagmaCracks(ctx, cx, cy, rx, ry, count, sc, atten, evolved, seed, flicker) {
  withAdditive(ctx, () => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let c = 0; c < count; c++) {
      const h = mix(seed + c * 83);
      const a0 = ((h & 255) / 255) * Math.PI * 2;
      const startD = (((h >>> 8) & 127) / 127) * 0.25;
      const endD = 0.56 + (((h >>> 16) & 127) / 127) * 0.38;
      const steps = 6;
      const pts = [];
      for (let s = 0; s <= steps; s++) {
        const f = s / steps;
        const d = startD + (endD - startD) * f;
        const bend = (rand01(seed + c * 31 + s * 17) - 0.5) * 0.52 * f;
        pts.push({
          x: cx + Math.cos(a0 + bend) * rx * d,
          y: cy + Math.sin(a0 + bend) * ry * d,
        });
      }
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let s = 1; s < pts.length; s++) ctx.lineTo(pts[s].x, pts[s].y);
      ctx.strokeStyle = evolved
        ? `rgba(232, 42, 134, ${(0.46 * atten * flicker).toFixed(3)})`
        : `rgba(242, 72, 16, ${(0.52 * atten * flicker).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, 2.8 * sc);
      ctx.stroke();

      ctx.strokeStyle = evolved
        ? `rgba(255, 198, 224, ${(0.54 * atten * flicker).toFixed(3)})`
        : `rgba(255, 212, 114, ${(0.58 * atten * flicker).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.6, 0.9 * sc);
      ctx.stroke();
    }
  });
}

function drawFirePool3D(ctx, wx, wy, r, fadeAmt, evolved, time, reduced, seed) {
  const sp = projectSpan(wx, wy, r, r, 0);
  const rx = safeR(sp.rx, 4);
  const ry = safeR(sp.ry, 2.2);
  const sc = sp.scale;
  const atten = fadeAmt * (1 - sp.fog * 0.22);
  const t = reduced ? 0 : time;
  const flicker = reduced ? 0.92 : (0.84 + 0.16 * Math.sin(t * 15 + seed));

  // 1. Irregular noise-warped charred asphalt crater & dark soot bed (kept visible!)
  traceNoiseEllipse(ctx, sp.sx, sp.sy + 1.2 * sc, rx * 1.18, ry * 1.18, 18, 0.20, seed + 5);
  const soot = ctx.createRadialGradient(sp.sx, sp.sy, rx * 0.10, sp.sx, sp.sy, rx * 1.22);
  soot.addColorStop(0.00, `rgba(8, 4, 6, ${(0.86 * atten).toFixed(3)})`);
  soot.addColorStop(0.68, `rgba(12, 7, 10, ${(0.62 * atten).toFixed(3)})`);
  soot.addColorStop(1.00, 'rgba(8, 5, 10, 0)');
  ctx.fillStyle = soot;
  ctx.fill();

  // 2. Wet-asphalt vertical fire reflection streaks spilling down the wet street
  const streakCol = evolved ? '#ff46a6' : '#ff7c24';
  drawWetStreak(ctx, sp.sx, sp.sy - ry * 0.1, rx * 1.08, ry * 2.7, streakCol, 0.48 * atten * flicker, t, reduced);
  drawWetStreak(ctx, sp.sx - rx * 0.42, sp.sy + ry * 0.05, rx * 0.48, ry * 2.1, '#ffb642', 0.28 * atten * flicker, t + 0.7, reduced);
  drawWetStreak(ctx, sp.sx + rx * 0.44, sp.sy + ry * 0.05, rx * 0.48, ry * 2.1, streakCol, 0.28 * atten * flicker, t + 1.4, reduced);

  // 3. Controlled molten bed glow + crisp glowing magma fractures (charred asphalt breathes!)
  withAdditive(ctx, () => {
    const pool = ctx.createRadialGradient(sp.sx, sp.sy, rx * 0.04, sp.sx, sp.sy, rx * 0.96);
    if (evolved) {
      pool.addColorStop(0.00, `rgba(255, 224, 134, ${(0.44 * atten * flicker).toFixed(3)})`);
      pool.addColorStop(0.42, `rgba(255, 86, 36, ${(0.34 * atten * flicker).toFixed(3)})`);
      pool.addColorStop(0.78, `rgba(218, 34, 144, ${(0.22 * atten).toFixed(3)})`);
      pool.addColorStop(1.00, 'rgba(120, 12, 62, 0)');
    } else {
      pool.addColorStop(0.00, `rgba(255, 214, 108, ${(0.42 * atten * flicker).toFixed(3)})`);
      pool.addColorStop(0.45, `rgba(248, 86, 20, ${(0.32 * atten * flicker).toFixed(3)})`);
      pool.addColorStop(0.82, `rgba(186, 26, 10, ${(0.18 * atten).toFixed(3)})`);
      pool.addColorStop(1.00, 'rgba(120, 12, 8, 0)');
    }
    ctx.fillStyle = pool;
    traceNoiseEllipse(ctx, sp.sx, sp.sy, rx * 0.96, ry * 0.96, 16, 0.16, seed + 19);
    ctx.fill();
  });
  drawMagmaCracks(ctx, sp.sx, sp.sy, rx * 0.92, ry * 0.92, 7, sc, atten, evolved, seed + 37, flicker);

  // 4. Rich billowing backlit dark-charcoal smoke plumes rising behind & above the pool
  const smokeCount = Math.min(8, Math.max(5, Math.round(r / 10)));
  for (let k = 0; k < smokeCount; k++) {
    const h = mix(seed + k * 79);
    const phase = reduced ? (k / smokeCount) : ((t * (0.44 + (h % 4) * 0.11) + (h & 255) / 255) % 1);
    const ox = ((rand01(seed + k * 23) - 0.5) * 1.35 * rx) + Math.sin(t * 2.5 + k * 1.7) * 6 * sc;
    const oy = ((rand01(seed + k * 41) - 0.5) * 0.85 * ry) - (12 + phase * 38) * sc;
    const sr = (9 + (h % 5) * 2.8 + phase * 11) * sc;
    const sa = Math.sin(phase * Math.PI) * 0.68 * atten;
    drawBacklitSmokePuff(ctx, sp.sx + ox, sp.sy + oy, sr * 1.24, sr * 0.90, sa, evolved ? '#ff4a98' : '#ff7e24', sa * 0.54 * (1 - phase * 0.55), seed + k * 17);
  }

  // 5. Slender jagged wind-whipped turbulent flame sheets + asymmetric twisting S-wisps
  drawTurbulentFlameCurtain(
    ctx,
    sp.sx - rx * 0.82,
    sp.sx + rx * 0.82,
    sp.sy - ry * 0.08,
    ry * 0.24,
    (22 + r * 0.24) * sc,
    sc,
    t,
    reduced,
    evolved,
    atten * 0.92,
    seed + 101,
    0,
  );
  drawTurbulentFlameCurtain(
    ctx,
    sp.sx - rx * 0.70,
    sp.sx + rx * 0.70,
    sp.sy + ry * 0.12,
    ry * 0.20,
    (18 + r * 0.20) * sc,
    sc,
    t + 0.35,
    reduced,
    evolved,
    atten * 0.86,
    seed + 211,
    1,
  );

  // Slender twisting S-curve flame wisps whipping upward from burning fractures
  const ribCount = Math.min(9, Math.max(5, Math.round(r / 9)));
  for (let k = 0; k < ribCount; k++) {
    const h = mix(seed + k * 61);
    const fx = sp.sx + (rand01(seed + k * 31) - 0.5) * rx * 1.24;
    const fy = sp.sy + (rand01(seed + k * 47) - 0.5) * ry * 0.78;
    const fh = (14 + (h % 18)) * sc * (reduced ? 0.92 : 0.72 + 0.36 * Math.sin(t * 14 + k * 2.3 + seed));
    const fw = (3.6 + (h % 3) * 1.1) * sc;
    drawOrganicFlameRibbon(ctx, fx, fy, fw, fh, t, reduced, evolved, atten * 0.84, seed + k * 97);
  }

  // 6. Subtle optical bloom over hot core + drifting glowing embers
  drawGlowSprite(ctx, sp.sx, sp.sy - 6 * sc, rx * 0.82, evolved ? '#ff44a2' : '#ff721c', 0.26 * atten * flicker);

  if (!reduced) {
    const embers = Math.min(12, Math.max(6, Math.round(r / 6.5)));
    for (let k = 0; k < embers; k++) {
      const h = mix(seed + k * 103);
      const phase = ((t * (0.78 + (h % 5) * 0.2) + (h & 255) / 255) % 1);
      const ang = (((h >>> 8) & 255) / 255) * Math.PI * 2;
      const dist = (((h >>> 16) & 255) / 255) * 0.82;
      const swirl = Math.sin(t * 6.5 + k * 1.9 + phase * 6) * (4.5 + phase * 5) * sc;
      const ex = sp.sx + Math.cos(ang) * rx * dist + swirl;
      const ey = sp.sy + Math.sin(ang) * ry * dist - phase * 44 * sc;
      const ea = Math.sin(phase * Math.PI) * atten;
      if (ea <= 0.04) continue;
      const col = evolved && k % 3 === 0 ? '#ff64cc' : (k % 2 === 0 ? '#ffcf54' : '#ff7c28');
      drawGlowSprite(ctx, ex, ey, Math.max(2.4, 4.8 * sc * (1 - phase * 0.35)), col, ea * 0.85);
      withAdditive(ctx, () => {
        ctx.fillStyle = `rgba(255, 252, 224, ${ea.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(ex, ey, Math.max(0.7, 1.3 * sc * (1 - phase * 0.4)), 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }
}

function drawWallFireMoat3D(ctx, h, fadeAmt, time, reduced) {
  const my = finite(h.y) ?? (ARENA.fenceY - 22);
  const mh = clamp(finite(h.height) || 40, 20, 68);
  const wyTop = clamp(my - mh * 0.55, 10, ARENA.fenceY - 6);
  const wyBot = clamp(my + mh * 0.45, wyTop + 8, ARENA.fenceY);
  const topEdge = roadEdgesAtWorldY(wyTop);
  const botEdge = roadEdgesAtWorldY(wyBot);
  const sc = (topEdge.scale + botEdge.scale) * 0.5;
  const evolved = h.evolved === true;
  const seed = hashString(String(h.id || 'wall_fire_moat'));
  const t = reduced ? 0 : time;
  const flick = reduced ? 0.92 : (0.84 + 0.16 * Math.sin(t * 16.5));
  const padTop = topEdge.width * 0.032;
  const padBot = botEdge.width * 0.028;

  const topL = topEdge.left + padTop;
  const topR = topEdge.right - padTop;
  const botL = botEdge.left + padBot;
  const botR = botEdge.right - padBot;
  const midSy = (topEdge.sy + botEdge.sy) * 0.5;
  const trenchH = Math.max(8, botEdge.sy - topEdge.sy);

  // 1. Wet-road vertical fire reflection streaks illuminating the wet street AHEAD of the fire moat!
  const streakCount = 12;
  for (let k = 0; k < streakCount; k++) {
    const u = (k + 0.35 + (rand01(seed + k * 37) - 0.5) * 0.35) / streakCount;
    const sxAhead = topL + (topR - topL) * u;
    const sw = (14 + (k % 3) * 7) * sc;
    const sh = (34 + (k % 4) * 9) * sc;
    const col = evolved && k % 3 === 0 ? '#ff3c9c' : (k % 2 === 0 ? '#ff7c22' : '#ffad36');
    drawWetStreak(ctx, sxAhead, topEdge.sy - sh * 0.85, sw, sh, col, (0.34 + (k % 2) * 0.10) * fadeAmt * flick, t + k * 0.31, reduced);
    const sxBot = botL + (botR - botL) * u;
    drawWetStreak(ctx, sxBot, botEdge.sy - 4 * sc, sw * 0.85, 16 * sc, col, 0.30 * fadeAmt * flick, t + k * 0.23, reduced);
  }

  // 2. Deep dark charred asphalt & scorched soot trench bed (clearly visible under flames!)
  const edgePts = 24;
  ctx.beginPath();
  for (let i = 0; i <= edgePts; i++) {
    const u = i / edgePts;
    const x = topL + (topR - topL) * u;
    const j = (valueNoise2D(u * 10.5, 1.3, seed + 11) - 0.5) * 11.0 * sc;
    if (i === 0) ctx.moveTo(x - 4 * sc, topEdge.sy + j);
    else ctx.lineTo(x, topEdge.sy + j);
  }
  for (let i = edgePts; i >= 0; i--) {
    const u = i / edgePts;
    const x = botL + (botR - botL) * u;
    const j = (valueNoise2D(u * 10.5, 4.7, seed + 29) - 0.5) * 8.5 * sc;
    ctx.lineTo(x, botEdge.sy + 3 * sc + j);
  }
  ctx.closePath();
  const bedGrad = ctx.createLinearGradient(0, topEdge.sy - 6, 0, botEdge.sy + 8);
  bedGrad.addColorStop(0.00, `rgba(9, 4, 6, ${(0.24 * fadeAmt).toFixed(3)})`);
  bedGrad.addColorStop(0.22, `rgba(11, 5, 7, ${(0.90 * fadeAmt).toFixed(3)})`);
  bedGrad.addColorStop(0.78, `rgba(10, 4, 7, ${(0.92 * fadeAmt).toFixed(3)})`);
  bedGrad.addColorStop(1.00, `rgba(7, 4, 6, ${(0.38 * fadeAmt).toFixed(3)})`);
  ctx.fillStyle = bedGrad;
  ctx.fill();

  // 3. Breathing glowing magma veins & localized hot pockets inside the dark charred trench (ZERO solid butter-yellow bar!)
  withAdditive(ctx, () => {
    // Restrained ember-red underglow so dark charred asphalt crust stays legible!
    const magma = ctx.createLinearGradient(0, topEdge.sy - 4, 0, botEdge.sy + 4);
    magma.addColorStop(0.00, 'rgba(150, 18, 8, 0)');
    magma.addColorStop(0.28, evolved
      ? `rgba(186, 22, 108, ${(0.28 * fadeAmt * flick).toFixed(3)})`
      : `rgba(196, 42, 10, ${(0.30 * fadeAmt * flick).toFixed(3)})`);
    magma.addColorStop(0.58, evolved
      ? `rgba(232, 62, 118, ${(0.34 * fadeAmt * flick).toFixed(3)})`
      : `rgba(238, 96, 18, ${(0.36 * fadeAmt * flick).toFixed(3)})`);
    magma.addColorStop(0.86, `rgba(164, 28, 10, ${(0.20 * fadeAmt * flick).toFixed(3)})`);
    magma.addColorStop(1.00, 'rgba(120, 14, 6, 0)');
    ctx.fillStyle = magma;
    ctx.fill();

    // Irregular localized glowing magma vents & multi-segment organic basalt fissures across the charred floor!
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let c = 0; c < 11; c++) {
      const u0 = (c + 0.08 + rand01(seed + c * 31) * 0.20) / 11;
      const uEnd = Math.min(0.97, u0 + 0.07 + rand01(seed + c * 53) * 0.08);
      const xStart = botL + (botR - botL) * u0;
      const xEnd = botL + (botR - botL) * uEnd;
      const yBase = topEdge.sy + trenchH * (0.28 + rand01(seed + c * 71) * 0.46);
      const midX = (xStart + xEnd) * 0.5;

      // Soft localized vent ember glow pool via cached glow sprite
      const ventR = safeR((12 + (c % 3) * 5.5) * sc, 6);
      drawGlowSprite(ctx, midX, yBase, ventR * 1.1, evolved ? '#ff46a6' : '#ff8c24', 0.36 * fadeAmt * flick, 'lighter');

      // Organic 5-segment jagged volcanic basalt crack
      ctx.beginPath();
      const segN = 5;
      for (let s = 0; s <= segN; s++) {
        const f = s / segN;
        const jx = (s === 0 || s === segN) ? 0 : (rand01(seed + c * 41 + s * 19) - 0.5) * 6.5 * sc;
        const jy = (rand01(seed + c * 67 + s * 29) - 0.5) * trenchH * 0.36;
        const px = xStart + (xEnd - xStart) * f + jx;
        const py = clamp(yBase + jy, topEdge.sy + 3 * sc, botEdge.sy - 2 * sc);
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = evolved
        ? `rgba(232, 42, 132, ${(0.52 * fadeAmt * flick).toFixed(3)})`
        : `rgba(238, 72, 16, ${(0.56 * fadeAmt * flick).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.6, 3.0 * sc);
      ctx.stroke();

      ctx.strokeStyle = evolved
        ? `rgba(255, 188, 218, ${(0.54 * fadeAmt * flick).toFixed(3)})`
        : `rgba(255, 208, 104, ${(0.58 * fadeAmt * flick).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.6, 0.9 * sc);
      ctx.stroke();
    }
  });

  // 4. Heavy billowing dark backlit charcoal smoke plumes rising thickly above the flames!
  const smokePlumes = 16;
  for (let k = 0; k < smokePlumes; k++) {
    const hVal = mix(seed + k * 113);
    const phase = reduced ? ((k * 0.27) % 1) : ((t * (0.36 + (hVal % 4) * 0.09) + (hVal & 255) / 255) % 1);
    const u = ((k + 0.5) / smokePlumes) + (rand01(seed + k * 41) - 0.5) * 0.09;
    const baseX = topL + (topR - topL) * clamp(u, 0.04, 0.96);
    const driftX = Math.sin(t * 2.0 + k * 1.4) * (8 + phase * 10) * sc;
    const sy = topEdge.sy + trenchH * 0.14 - (12 + phase * 48) * sc;
    const sr = (16 + (hVal % 6) * 3.2 + phase * 14) * sc;
    const sa = Math.sin(phase * Math.PI) * 0.72 * fadeAmt;
    drawBacklitSmokePuff(
      ctx,
      baseX + driftX,
      sy,
      sr * 1.38,
      sr * 0.92,
      sa,
      evolved ? '#ff469c' : '#ff7e22',
      sa * 0.58 * (1 - phase * 0.56),
      seed + k * 23,
    );
  }

  // 5. Slender Jagged Wind-Whipped Flame Sheets (bottom-feathered so charred bed & fissures show through!)
  drawTurbulentFlameCurtain(
    ctx,
    topL - 3 * sc,
    topR + 3 * sc,
    topEdge.sy + trenchH * 0.36,
    trenchH * 0.30,
    38 * sc,
    sc,
    t,
    reduced,
    evolved,
    fadeAmt * 0.94,
    seed + 401,
    0,
  );
  drawTurbulentFlameCurtain(
    ctx,
    (topL + botL) * 0.5 - 2 * sc,
    (topR + botR) * 0.5 + 2 * sc,
    midSy + trenchH * 0.14,
    trenchH * 0.26,
    30 * sc,
    sc,
    t + 0.42,
    reduced,
    evolved,
    fadeAmt * 0.90,
    seed + 613,
    1,
  );
  drawTurbulentFlameCurtain(
    ctx,
    botL + 4 * sc,
    botR - 4 * sc,
    botEdge.sy - trenchH * 0.20,
    trenchH * 0.18,
    17 * sc,
    sc,
    t + 0.88,
    reduced,
    evolved,
    fadeAmt * 0.82,
    seed + 827,
    2,
  );

  // Slender asymmetric wind-whipped S-curve flame wisps breaking into the smoke!
  for (let k = 0; k < 16; k++) {
    const u = clamp((k + 0.2 + rand01(seed + k * 59) * 0.65) / 16, 0.04, 0.96);
    const fx = botL + (botR - botL) * u;
    const fy = topEdge.sy + trenchH * (0.24 + rand01(seed + k * 43) * 0.58);
    const hRoll = rand01(seed + k * 19);
    const tongueH = (16 + hRoll * 30) * sc * (reduced ? 0.92 : 0.70 + 0.38 * Math.sin(t * (11 + (k % 5)) + k * 2.7));
    const tongueW = (3.6 + (k % 3) * 1.4) * sc;
    drawOrganicFlameRibbon(ctx, fx, fy, tongueW, tongueH, t + k * 0.23, reduced, evolved, fadeAmt * 0.86, seed + k * 149);
  }

  // 6. Soft atmospheric glow bed + swirling optical-bloom drifting embers
  for (let b = 0; b < 5; b++) {
    const bu = (b + 0.5) / 5;
    const bx = botL + (botR - botL) * bu;
    drawGlowSprite(ctx, bx, midSy - 8 * sc, 42 * sc, evolved ? '#ff3c9c' : '#ff6c18', 0.22 * fadeAmt * flick);
  }

  const emberCount = reduced ? 12 : 28;
  for (let k = 0; k < emberCount; k++) {
    const hVal = mix(seed + k * 137);
    const phase = reduced
      ? ((k * 0.37) % 1)
      : ((t * (0.62 + (hVal % 6) * 0.16) + (hVal & 255) / 255) % 1);
    const u = ((hVal >>> 8) & 255) / 255;
    const baseX = botL + (botR - botL) * (0.04 + u * 0.92);
    const swirlX = Math.sin(t * (4.2 + (k % 4)) + k * 2.1 + phase * 7.0) * (7 + phase * 11) * sc;
    const ex = baseX + swirlX;
    const ey = botEdge.sy - trenchH * (0.2 + (((hVal >>> 16) & 63) / 63) * 0.6) - phase * 62 * sc;
    const ea = Math.sin(phase * Math.PI) * fadeAmt;
    if (ea <= 0.04) continue;
    const eCol = evolved && k % 3 === 0 ? '#ff64cc' : (k % 2 === 0 ? '#ffd862' : '#ff7420');
    drawGlowSprite(ctx, ex, ey, Math.max(2.6, (5.6 - phase * 2.2) * sc), eCol, ea * 0.92);
    withAdditive(ctx, () => {
      ctx.fillStyle = `rgba(255, 250, 214, ${(ea * 0.94).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(ex, ey, Math.max(0.7, 1.4 * sc * (1 - phase * 0.4)), 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

function drawIceStormZone3D(ctx, wx, wy, r, fadeAmt, evolved, time, reduced, seed) {
  const sp = projectSpan(wx, wy, r, r, 0);
  const rx = safeR(sp.rx, 4);
  const ry = safeR(sp.ry, 2.2);
  const sc = sp.scale;
  const atten = fadeAmt * (1 - sp.fog * 0.22);
  const t = reduced ? 0 : time;
  const spin = t * 2.2;

  // 1. Cold specular wet-asphalt sheen & rippled glacial reflections
  drawWetSheen(ctx, sp.sx, sp.sy, rx * 1.08, ry * 1.06, '#7cf4ff', '#228ce0', 0.46 * atten, t, reduced);

  // 2. Jagged translucent crystalline ground rime crust (organic serrated frost perimeter!)
  const rimPts = 20;
  ctx.beginPath();
  for (let i = 0; i <= rimPts; i++) {
    const a = (i / rimPts) * Math.PI * 2;
    const jag = (i % 2 === 0 ? 1.06 : 0.84) + (valueNoise2D(Math.cos(a) * 2.4, Math.sin(a) * 2.4, seed + 13) - 0.5) * 0.24;
    const px = sp.sx + Math.cos(a) * rx * jag;
    const py = sp.sy + Math.sin(a) * ry * jag;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const bg = ctx.createRadialGradient(sp.sx, sp.sy, rx * 0.06, sp.sx, sp.sy, rx * 1.12);
  bg.addColorStop(0.00, `rgba(226, 253, 255, ${(0.52 * atten).toFixed(3)})`);
  bg.addColorStop(0.45, `rgba(82, 214, 255, ${(0.34 * atten).toFixed(3)})`);
  bg.addColorStop(0.82, `rgba(24, 114, 206, ${(0.22 * atten).toFixed(3)})`);
  bg.addColorStop(1.00, 'rgba(18, 86, 172, 0)');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = `rgba(210, 250, 255, ${(0.62 * atten).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.8, 1.25 * sc);
  ctx.stroke();

  // 3. Bifurcating crystalline rime fracture web etched into the frozen asphalt
  withAdditive(ctx, () => {
    ctx.lineCap = 'round';
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + (rand01(seed + k * 19) - 0.5) * 0.3;
      const midD = 0.44 + rand01(seed + k * 29) * 0.16;
      const mx = sp.sx + Math.cos(a) * rx * midD;
      const my = sp.sy + Math.sin(a) * ry * midD;
      const ex = sp.sx + Math.cos(a + 0.12) * rx * 0.94;
      const ey = sp.sy + Math.sin(a + 0.12) * ry * 0.94;
      ctx.strokeStyle = `rgba(186, 248, 255, ${(0.56 * atten).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.75, 1.15 * sc);
      ctx.beginPath();
      ctx.moveTo(sp.sx, sp.sy);
      ctx.lineTo(mx, my);
      ctx.lineTo(ex, ey);
      // Secondary jagged frost spur
      const ba = a - 0.48;
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(ba) * rx * 0.34, my + Math.sin(ba) * ry * 0.34);
      ctx.stroke();
    }

    // Subtle swirling cryo-wind arcs
    ctx.strokeStyle = `rgba(148, 244, 255, ${(0.64 * atten).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.9, (evolved ? 2.0 : 1.4) * sc);
    for (let k = 0; k < 3; k++) {
      const a = spin * (k % 2 === 0 ? 1 : -1.25) + (k * Math.PI * 2) / 3;
      const frac = 0.44 + k * 0.24;
      ctx.beginPath();
      drawEllipse(ctx, sp.sx, sp.sy, rx * frac, ry * frac, 0, a, a + 1.15);
      ctx.stroke();
    }
  });

  // 4. Swirling sub-zero cold mist clouds hugging the street
  const mistCount = 6;
  for (let k = 0; k < mistCount; k++) {
    const a = (k / mistCount) * Math.PI * 2 + spin * 0.42;
    const dist = 0.34 + (k % 3) * 0.22;
    const mx = sp.sx + Math.cos(a) * rx * dist;
    const my = sp.sy + Math.sin(a) * ry * dist - (2.5 + (k % 2) * 3.5) * sc;
    const mr = safeR(rx * (0.30 + (k % 3) * 0.08), 6);
    const mg = ctx.createRadialGradient(mx, my, mr * 0.1, mx, my, mr);
    mg.addColorStop(0, `rgba(210, 248, 255, ${(0.26 * atten).toFixed(3)})`);
    mg.addColorStop(0.55, `rgba(116, 224, 255, ${(0.14 * atten).toFixed(3)})`);
    mg.addColorStop(1, 'rgba(72, 186, 255, 0)');
    ctx.fillStyle = mg;
    ctx.beginPath();
    drawEllipse(ctx, mx, my, mr, mr * 0.52);
    ctx.fill();
  }

  // 5. Sparkling 3D Multi-Faceted Ice Shards catching rim light (sorted back-to-front!)
  const spikeCount = evolved ? 9 : 7;
  const shards = [];
  for (let k = 0; k < spikeCount; k++) {
    const h = mix(seed + k * 53);
    const a = (k / spikeCount) * Math.PI * 2 + ((h & 31) / 31) * 0.45;
    const dist = 0.36 + (((h >>> 8) & 127) / 127) * 0.48;
    shards.push({
      bx: sp.sx + Math.cos(a) * rx * dist,
      by: sp.sy + Math.sin(a) * ry * dist,
      a,
      h,
      k,
    });
  }
  shards.sort((a, b) => a.by - b.by);

  for (let i = 0; i < shards.length; i++) {
    const { bx, by, a, h, k } = shards[i];
    const sh = (12 + (h % 10)) * sc;
    const sw = (3.0 + (h % 3) * 1.0) * sc;
    const tilt = Math.cos(a) * sw * 0.85;
    const tipX = bx + tilt;
    const tipY = by - sh;

    // Grounded cold shadow
    ctx.fillStyle = `rgba(6, 24, 48, ${(0.42 * atten).toFixed(3)})`;
    ctx.beginPath();
    drawEllipse(ctx, bx + 1.5 * sc, by + 1 * sc, sw * 1.15, sw * 0.48);
    ctx.fill();

    // Deep refractive sapphire shadow facet (right side)
    ctx.fillStyle = `rgba(22, 108, 186, ${(0.84 * atten).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(bx, by + sw * 0.32);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(bx + sw, by - sw * 0.12);
    ctx.closePath();
    ctx.fill();

    // Translucent glacier-cyan lit facet (left side)
    const cg = ctx.createLinearGradient(bx - sw, by, tipX, tipY);
    cg.addColorStop(0, `rgba(92, 224, 255, ${(0.82 * atten).toFixed(3)})`);
    cg.addColorStop(0.65, `rgba(218, 252, 255, ${(0.92 * atten).toFixed(3)})`);
    cg.addColorStop(1, `rgba(255, 255, 255, ${(0.98 * atten).toFixed(3)})`);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(bx - sw, by - sw * 0.1);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(bx, by + sw * 0.32);
    ctx.closePath();
    ctx.fill();

    // Crisp specular white rim glint along leading edge + optical sparkle at tip
    withAdditive(ctx, () => {
      ctx.strokeStyle = `rgba(244, 254, 255, ${(0.94 * atten).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.7, 1.1 * sc);
      ctx.beginPath();
      ctx.moveTo(bx - sw * 0.92, by - sw * 0.1);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
    });
    const twinkle = reduced ? 0.55 : Math.pow(0.5 + 0.5 * Math.sin(t * 7.5 + k * 2.4 + seed), 4);
    if (twinkle > 0.25) {
      drawGlowSprite(ctx, tipX, tipY, Math.max(3.2, 6.2 * sc), '#b8f8ff', twinkle * 0.85 * atten);
    }
  }

  // 5b. Central Armored Cryo Generator Core Pylon with glowing frost-cyan cooling coils
  {
    const pylonH = (evolved ? 23 : 18) * sc;
    const baseRx = (evolved ? 7.6 : 6.4) * sc;
    const baseRy = baseRx * 0.52;
    const pulse = reduced ? 0.85 : (0.72 + 0.28 * Math.sin(t * 7.2 + seed));

    // Grounded contact shadow beneath cryo pylon
    ctx.fillStyle = `rgba(4, 14, 28, ${(0.62 * atten).toFixed(3)})`;
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy + 1.2 * sc, baseRx * 1.18, baseRy * 1.12);
    ctx.fill();

    // Octagonal titanium tripod base flange
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const ox = sp.sx + Math.cos(a) * baseRx;
      const oy = sp.sy + Math.sin(a) * baseRy;
      if (i === 0) ctx.moveTo(ox, oy);
      else ctx.lineTo(ox, oy);
    }
    ctx.closePath();
    const baseG = ctx.createLinearGradient(sp.sx - baseRx, sp.sy - baseRy, sp.sx + baseRx, sp.sy + baseRy);
    baseG.addColorStop(0, '#7298b2');
    baseG.addColorStop(0.5, '#334c62');
    baseG.addColorStop(1, '#14202e');
    ctx.fillStyle = baseG;
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 16, 26, 0.86)';
    ctx.lineWidth = Math.max(0.7, 1.0 * sc);
    ctx.stroke();

    // Vertical armored containment cylinder + frosted cryo core column
    const colW = (evolved ? 4.4 : 3.6) * sc;
    const colG = ctx.createLinearGradient(sp.sx - colW, sp.sy, sp.sx + colW, sp.sy);
    colG.addColorStop(0.0, '#1a3044');
    colG.addColorStop(0.32, '#8cf4ff');
    colG.addColorStop(0.55, '#e8feff');
    colG.addColorStop(0.82, '#2d7ea8');
    colG.addColorStop(1.0, '#102032');
    ctx.fillStyle = colG;
    ctx.fillRect(sp.sx - colW, sp.sy - pylonH, colW * 2, pylonH);
    ctx.strokeStyle = 'rgba(10, 22, 36, 0.82)';
    ctx.lineWidth = Math.max(0.65, 0.9 * sc);
    ctx.strokeRect(sp.sx - colW, sp.sy - pylonH, colW * 2, pylonH);

    // 3 glowing pressurized cryo cooling coil rings wrapping the pylon
    withAdditive(ctx, () => {
      for (let c = 0; c < 3; c++) {
        const cy = sp.sy - pylonH * (0.26 + c * 0.25);
        ctx.strokeStyle = `rgba(148, 250, 255, ${(0.92 * atten * pulse).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.9, 1.45 * sc);
        ctx.beginPath();
        drawEllipse(ctx, sp.sx, cy, colW * 1.24, colW * 0.42);
        ctx.stroke();
      }
    });

    // Armored finned cap emitter & cryogenic top discharge crystal flare
    ctx.fillStyle = '#243a4e';
    ctx.strokeStyle = 'rgba(154, 242, 255, 0.72)';
    ctx.lineWidth = Math.max(0.65, 0.9 * sc);
    ctx.beginPath();
    ctx.moveTo(sp.sx - colW * 1.35, sp.sy - pylonH + 1.5 * sc);
    ctx.lineTo(sp.sx, sp.sy - pylonH - 4.2 * sc);
    ctx.lineTo(sp.sx + colW * 1.35, sp.sy - pylonH + 1.5 * sc);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    drawGlowSprite(ctx, sp.sx, sp.sy - pylonH - 1.5 * sc, Math.max(5, 11 * sc), '#6cf6ff', 0.68 * atten * pulse, 'lighter');
  }

  // 6. Elevated swirling crystal dust & rim-lit ice splinters
  const flakes = Math.min(18, Math.max(8, Math.round(r / 4.2)));
  withAdditive(ctx, () => {
    for (let k = 0; k < flakes; k++) {
      const h = mix(seed + k * 29);
      const a = ((h & 255) / 255) * Math.PI * 2 + spin * (k % 2 === 0 ? 1.2 : -0.8);
      const d = 0.16 + (((h >>> 8) & 255) / 255) * 0.82;
      const lift = (4 + ((h >>> 16) % 28)) * sc;
      const fx = sp.sx + Math.cos(a) * rx * d;
      const fy = sp.sy + Math.sin(a) * ry * d - lift;
      const sz = Math.max(0.9, (1.6 + (h % 3) * 0.65) * sc);
      ctx.fillStyle = k % 3 === 0
        ? `rgba(255, 255, 255, ${(0.95 * atten).toFixed(3)})`
        : `rgba(176, 248, 255, ${(0.84 * atten).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(fx, fy - sz);
      ctx.lineTo(fx + sz * 0.65, fy);
      ctx.lineTo(fx, fy + sz);
      ctx.lineTo(fx - sz * 0.65, fy);
      ctx.closePath();
      ctx.fill();
    }
  });
}

function drawElectroField3D(ctx, wx, wy, r, fadeAmt, time, reduced, seed) {
  const sp = projectSpan(wx, wy, r, r, 0);
  const rx = safeR(sp.rx, 4);
  const ry = safeR(sp.ry, 2.2);
  const sc = sp.scale;
  const atten = fadeAmt * (1 - sp.fog * 0.2);
  const t = reduced ? 0 : time;
  const pulse = reduced ? 0.88 : (0.68 + 0.32 * Math.sin(t * 24 + seed));

  // Wet-street electric neon reflection streaks
  drawWetSheen(ctx, sp.sx, sp.sy, rx * 1.12, ry * 1.05, '#4ef2ff', '#ffe85c', 0.52 * atten * pulse, t, reduced);
  drawGlowSprite(ctx, sp.sx, sp.sy, rx * 0.9, '#48e8ff', 0.28 * atten * pulse);

  // Ionized ground pool
  withAdditive(ctx, () => {
    const bg = ctx.createRadialGradient(sp.sx, sp.sy, rx * 0.08, sp.sx, sp.sy, rx);
    bg.addColorStop(0, `rgba(255, 248, 172, ${(0.46 * atten * pulse).toFixed(3)})`);
    bg.addColorStop(0.5, `rgba(56, 232, 255, ${(0.34 * atten).toFixed(3)})`);
    bg.addColorStop(1, 'rgba(42, 112, 255, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, rx, ry);
    ctx.fill();

    // High-voltage holographic perimeter ring + inner tech ring
    ctx.strokeStyle = `rgba(255, 236, 92, ${(0.88 * atten * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.0, 1.7 * sc);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, rx * 0.96, ry * 0.96);
    ctx.stroke();

    ctx.strokeStyle = `rgba(72, 242, 255, ${(0.64 * atten).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.8, 1.2 * sc);
    ctx.setLineDash?.([4 * sc, 4 * sc]);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, rx * 0.68, ry * 0.68);
    ctx.stroke();
    ctx.setLineDash?.([]);

    // 3D snapping Jacob's-ladder lightning arcs lifting above the asphalt!
    for (let k = 0; k < 4; k++) {
      const a1 = t * 4.5 + k * 1.6 + seed;
      const a2 = a1 + 2.25;
      const x1 = sp.sx + Math.cos(a1) * rx * 0.82;
      const y1 = sp.sy + Math.sin(a1) * ry * 0.82;
      const x2 = sp.sx + Math.cos(a2) * rx * 0.82;
      const y2 = sp.sy + Math.sin(a2) * ry * 0.82;
      const lift = (10 + (k % 2) * 8) * sc;
      const mx = (x1 + x2) * 0.5 + (reduced ? 0 : Math.sin(t * 36 + k * 3) * 8 * sc);
      const my = (y1 + y2) * 0.5 - lift + (reduced ? 0 : Math.cos(t * 28 + k) * 4 * sc);

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(mx, my);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = `rgba(64, 232, 255, ${(0.55 * atten).toFixed(3)})`;
      ctx.lineWidth = Math.max(2.2, 4.0 * sc);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255, 248, 168, ${(0.94 * atten).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.9, 1.4 * sc);
      ctx.stroke();
    }
  });
}

function drawFragMine3D(ctx, wx, wy, trigR, time, reduced, seed) {
  const sp = projectSpan(wx, wy, trigR, trigR, 0);
  const sc = sp.scale;
  const lit = reduced ? true : (Math.sin(time * 9.5 + seed) > 0);
  const blink = lit ? 1 : 0.22;
  const cx = sp.sx;
  const cy = sp.sy;

  // 1. Razor-thin tactical proximity laser trip-ring on road plane (NO opaque/blurry red blob!)
  const ringRx = safeR(sp.rx * 0.68, 8 * sc);
  const ringRy = safeR(sp.ry * 0.68, 4.5 * sc);
  ctx.strokeStyle = `rgba(255, 58, 68, ${(0.34 + 0.24 * blink).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.65, 0.9 * sc);
  ctx.setLineDash?.([3.8 * sc, 3.6 * sc]);
  ctx.beginPath();
  drawEllipse(ctx, cx, cy, ringRx, ringRy);
  ctx.stroke();
  ctx.setLineDash?.([]);

  // 4 micro laser emitter tick marks on cardinal points of trip-ring
  ctx.strokeStyle = `rgba(255, 118, 108, ${(0.48 + 0.30 * blink).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.7, 0.95 * sc);
  ctx.beginPath();
  ctx.moveTo(cx - ringRx - 2.0 * sc, cy); ctx.lineTo(cx - ringRx + 1.8 * sc, cy);
  ctx.moveTo(cx + ringRx - 1.8 * sc, cy); ctx.lineTo(cx + ringRx + 2.0 * sc, cy);
  ctx.moveTo(cx, cy - ringRy - 1.4 * sc); ctx.lineTo(cx, cy - ringRy + 1.4 * sc);
  ctx.moveTo(cx, cy + ringRy - 1.4 * sc); ctx.lineTo(cx, cy + ringRy + 1.4 * sc);
  ctx.stroke();

  // Subtle razor-thin rotating laser scanner arc
  if (!reduced) {
    const a = time * 3.1 + seed;
    ctx.strokeStyle = `rgba(255, 76, 68, ${(0.52 * blink).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.75, 1.0 * sc);
    ctx.beginPath();
    drawEllipse(ctx, cx, cy, ringRx * 0.72, ringRy * 0.72, 0, a, a + 0.92);
    ctx.stroke();
  }

  // Helper to trace perspective-foreshortened regular octagon
  const traceOctagon = (ox, oy, rx, ry) => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = ox + Math.cos(a) * rx;
      const py = oy + Math.sin(a) * ry;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  const outerRx = 10.2 * sc;
  const outerRy = 5.8 * sc;
  const liftY = 2.8 * sc;
  const topY = cy - liftY;

  // 2. Grounded ambient-occlusion contact shadow flush on wet asphalt
  ctx.fillStyle = 'rgba(3, 6, 11, 0.72)';
  traceOctagon(cx + 0.5 * sc, cy + 1.3 * sc, outerRx * 1.12, outerRy * 1.12);
  ctx.fill();

  // 3. Extruded 3D dark-steel octagonal armored side-walls (lower bevel skirt)
  const botPts = [];
  const topPts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    botPts.push([cx + ca * outerRx, cy + sa * outerRy]);
    topPts.push([cx + ca * outerRx * 0.94, topY + sa * outerRy * 0.94]);
  }
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    // Draw front-facing lower bevel facets cleanly
    if (botPts[i][1] >= cy - outerRy * 0.15 || botPts[j][1] >= cy - outerRy * 0.15) {
      ctx.fillStyle = (i === 1 || i === 2) ? '#202b34' : (i === 0 || i === 3) ? '#2b3843' : '#161e26';
      ctx.beginPath();
      ctx.moveTo(topPts[i][0], topPts[i][1]);
      ctx.lineTo(topPts[j][0], topPts[j][1]);
      ctx.lineTo(botPts[j][0], botPts[j][1]);
      ctx.lineTo(botPts[i][0], botPts[i][1]);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(6, 10, 16, 0.85)';
      ctx.lineWidth = Math.max(0.6, 0.85 * sc);
      ctx.stroke();
    }
  }

  // 4. Chamfered Octagonal Armored Gunmetal / Olive-Titanium Top Housing
  const capGrad = ctx.createLinearGradient(cx - outerRx, topY - outerRy, cx + outerRx, topY + outerRy);
  capGrad.addColorStop(0.00, '#80949e');
  capGrad.addColorStop(0.38, '#4c5c64');
  capGrad.addColorStop(0.75, '#2b363e');
  capGrad.addColorStop(1.00, '#182028');
  traceOctagon(cx, topY, outerRx * 0.94, outerRy * 0.94);
  ctx.fillStyle = capGrad;
  ctx.fill();
  ctx.strokeStyle = '#090e14';
  ctx.lineWidth = Math.max(0.75, 1.05 * sc);
  ctx.stroke();

  // Upper metallic specular rim along sun-facing octagon edges
  ctx.strokeStyle = 'rgba(206, 228, 240, 0.45)';
  ctx.lineWidth = Math.max(0.6, 0.85 * sc);
  ctx.beginPath();
  ctx.moveTo(topPts[4][0], topPts[4][1]);
  ctx.lineTo(topPts[5][0], topPts[5][1]);
  ctx.lineTo(topPts[6][0], topPts[6][1]);
  ctx.lineTo(topPts[7][0], topPts[7][1]);
  ctx.stroke();

  // Radial shrapnel fragmentation score grooves etched across outer armor flange
  ctx.strokeStyle = 'rgba(8, 13, 20, 0.65)';
  ctx.lineWidth = Math.max(0.55, 0.75 * sc);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    ctx.moveTo(cx + Math.cos(a) * outerRx * 0.66, topY + Math.sin(a) * outerRy * 0.66);
    ctx.lineTo(cx + Math.cos(a) * outerRx * 0.93, topY + Math.sin(a) * outerRy * 0.93);
  }
  ctx.stroke();

  // 5. Crisp Yellow-Black Diagonal Tactical Hazard Chevron Collar (clipped cleanly!)
  const hazRx = outerRx * 0.67;
  const hazRy = outerRy * 0.67;
  ctx.save();
  traceOctagon(cx, topY, hazRx, hazRy);
  ctx.fillStyle = '#f2be2e';
  ctx.fill();
  if (typeof ctx.clip === 'function') {
    ctx.clip();
    ctx.fillStyle = '#12171e';
    const stripeStep = Math.max(2.2, 3.2 * sc);
    for (let sx = cx - hazRx - hazRy; sx <= cx + hazRx + hazRy; sx += stripeStep) {
      ctx.beginPath();
      ctx.moveTo(sx, topY - hazRy - 1);
      ctx.lineTo(sx + stripeStep * 0.48, topY - hazRy - 1);
      ctx.lineTo(sx + stripeStep * 0.48 - hazRy * 0.95, topY + hazRy + 1);
      ctx.lineTo(sx - hazRy * 0.95, topY + hazRy + 1);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
  traceOctagon(cx, topY, hazRx, hazRy);
  ctx.strokeStyle = 'rgba(8, 12, 18, 0.85)';
  ctx.lineWidth = Math.max(0.65, 0.9 * sc);
  ctx.stroke();

  // 6. 6 Recessed Hex Anchor Bolts anchored around outer armor flange
  const boltR = Math.max(0.75, 1.1 * sc);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const bx = cx + Math.cos(a) * outerRx * 0.79;
    const by = topY + Math.sin(a) * outerRy * 0.79;
    ctx.fillStyle = '#0c1218';
    ctx.beginPath();
    ctx.arc(bx, by, boltR * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a8becb';
    ctx.beginPath();
    ctx.arc(bx - boltR * 0.18, by - boltR * 0.18, boltR * 0.62, 0, Math.PI * 2);
    ctx.fill();
  }

  // 7. Raised Concentric Central Pressure Plate
  const plateRx = outerRx * 0.46;
  const plateRy = outerRy * 0.46;
  const plateY = topY - 0.8 * sc;
  const plateG = ctx.createLinearGradient(cx - plateRx, plateY - plateRy, cx + plateRx, plateY + plateRy);
  plateG.addColorStop(0, '#5a6d7b');
  plateG.addColorStop(0.55, '#2b3742');
  plateG.addColorStop(1, '#141c24');
  ctx.fillStyle = plateG;
  ctx.strokeStyle = '#080d14';
  ctx.lineWidth = Math.max(0.7, 0.95 * sc);
  ctx.beginPath();
  drawEllipse(ctx, cx, plateY, plateRx, plateRy);
  ctx.fill();
  ctx.stroke();

  // Inner metallic pressure ring groove
  ctx.strokeStyle = 'rgba(182, 208, 224, 0.34)';
  ctx.lineWidth = Math.max(0.55, 0.7 * sc);
  ctx.beginPath();
  drawEllipse(ctx, cx, plateY - 0.15 * sc, plateRx * 0.72, plateRy * 0.72);
  ctx.stroke();

  // 8. Sharp Armored Crimson Armed LED Beacon Dome (crisp pinpoint, ZERO blurry wash!)
  const ledY = plateY - 0.55 * sc;
  const ledR = Math.max(1.15, 1.85 * sc);
  if (lit) {
    drawWetStreak(ctx, cx, cy + 1.2 * sc, 4.5 * sc, 7.5 * sc, '#ff2e38', 0.24, time, reduced);
    drawGlowSprite(ctx, cx, ledY, Math.max(4.5, 6.2 * sc), '#ff2a38', 0.64, 'lighter');
  }
  ctx.fillStyle = '#151b22';
  ctx.beginPath();
  ctx.arc(cx, ledY, ledR * 1.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = lit ? '#ff3444' : '#521016';
  ctx.beginPath();
  ctx.arc(cx, ledY, ledR, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = lit ? '#ffd8dc' : '#8a323a';
  ctx.beginPath();
  ctx.arc(cx - ledR * 0.32, ledY - ledR * 0.32, ledR * 0.36, 0, Math.PI * 2);
  ctx.fill();
}

function drawElectricFence3D(ctx, h, fadeAmt, time, reduced) {
  const ey = clamp(finite(h.y) ?? (ARENA.fenceY - 12), 16, ARENA.fenceY);
  const halfW = finite(h.width) ? clamp(h.width * 0.55, 42, ARENA.width * 0.5) : ARENA.width * 0.48;
  const cx = finite(h.x) ?? (ARENA.width * 0.5);
  const wxL = clamp(cx - halfW, 8, ARENA.width - 8);
  const wxR = clamp(cx + halfW, wxL + 24, ARENA.width - 8);
  const spark = reduced ? 0.9 : (0.68 + 0.32 * Math.sin(time * 28));

  const pL = projectPoint(wxL, ey, 0);
  const pR = projectPoint(wxR, ey, 0);
  const sc = (pL.scale + pR.scale) * 0.5;

  // Wet-asphalt blue-gold glare + rippled reflections along the shock band
  for (let s = 0; s < 5; s++) {
    const sx = pL.sx + ((pR.sx - pL.sx) * (s + 0.5)) / 5;
    drawWetStreak(ctx, sx, pL.sy, 22 * sc, 20 * sc, s % 2 ? '#ffe85c' : '#46f0ff', 0.36 * fadeAmt * spark, time + s * 0.4, reduced);
  }
  withAdditive(ctx, () => {
    const g = ctx.createLinearGradient(pL.sx, pL.sy - 4, pL.sx, pL.sy + 18 * sc);
    g.addColorStop(0, `rgba(68, 240, 255, ${(0.42 * fadeAmt * spark).toFixed(3)})`);
    g.addColorStop(1, 'rgba(56, 180, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(pL.sx, pL.sy - 3 * sc, Math.max(4, pR.sx - pL.sx), 20 * sc);
  });

  // Left & Right 3D Tesla insulator posts
  for (const wx of [wxL, wxR]) {
    const b = projectPoint(wx, ey, 0);
    const t = projectPoint(wx, ey, 28);
    ctx.strokeStyle = '#1b2733';
    ctx.lineWidth = Math.max(2.2, 4.2 * b.scale);
    ctx.beginPath();
    ctx.moveTo(b.sx, b.sy);
    ctx.lineTo(t.sx, t.sy);
    ctx.stroke();

    drawGlowSprite(ctx, t.sx, t.sy, 9 * b.scale, '#68f4ff', 0.72 * fadeAmt * spark);
    ctx.fillStyle = '#e8feff';
    ctx.beginPath();
    ctx.arc(t.sx, t.sy, Math.max(1.5, 2.5 * b.scale), 0, Math.PI * 2);
    ctx.fill();
  }

  // 3 stacked high-voltage crackling plasma wires (wz = 8, 17, 26)
  withAdditive(ctx, () => {
    const segs = 14;
    for (let strand = 0; strand < 3; strand++) {
      const wz = 8 + strand * 9;
      ctx.beginPath();
      for (let s = 0; s <= segs; s++) {
        const frac = s / segs;
        const wx = wxL + (wxR - wxL) * frac;
        const jitterZ = (s === 0 || s === segs || reduced)
          ? 0
          : Math.sin(time * 42 + s * 2.3 + strand * 4.1) * 4.2;
        const pt = projectPoint(wx, ey, wz + jitterZ);
        if (s === 0) ctx.moveTo(pt.sx, pt.sy);
        else ctx.lineTo(pt.sx, pt.sy);
      }
      ctx.strokeStyle = `rgba(64, 232, 255, ${(0.58 * fadeAmt * spark).toFixed(3)})`;
      ctx.lineWidth = Math.max(2.2, 4.4 * sc);
      ctx.stroke();
      ctx.strokeStyle = strand === 1
        ? `rgba(255, 242, 118, ${(0.95 * fadeAmt * spark).toFixed(3)})`
        : `rgba(235, 253, 255, ${(0.92 * fadeAmt * spark).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.85, 1.4 * sc);
      ctx.stroke();
    }
  });
}

function drawAirstrikeMarker3D(ctx, wx, wy, r, ratio, evolved, time, reduced) {
  const sp = projectSpan(wx, wy, r, r, 0);
  const rx = safeR(sp.rx, 6);
  const ry = safeR(sp.ry, 3);
  const sc = sp.scale;
  const urgency = 1 - ratio;
  const pulse = reduced ? 0.88 : (0.64 + 0.36 * Math.sin(time * (14 + urgency * 18)));
  const spin = reduced ? 0 : time * (1.8 + urgency * 3.0);
  const mainCol = evolved ? '#ff244e' : '#ff462c';
  const hiCol = evolved ? '#fff288' : '#ffe45c';

  // Wet-street danger beacon streak
  drawWetStreak(ctx, sp.sx, sp.sy, rx * 0.72, ry * 2.4, mainCol, (0.34 + urgency * 0.25) * pulse, time, reduced);

  // 1. Holographic crimson danger wash on wet asphalt
  withAdditive(ctx, () => {
    const wash = ctx.createRadialGradient(sp.sx, sp.sy, rx * 0.08, sp.sx, sp.sy, rx);
    wash.addColorStop(0, rgba(mainCol, (0.34 + urgency * 0.24) * pulse));
    wash.addColorStop(0.7, rgba(mainCol, 0.16 * pulse));
    wash.addColorStop(1, rgba(mainCol, 0));
    ctx.fillStyle = wash;
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, rx, ry);
    ctx.fill();

    // Outer dashed tactical perimeter ring
    ctx.strokeStyle = rgba(mainCol, 0.92 * pulse);
    ctx.lineWidth = Math.max(1.1, 2.0 * sc);
    ctx.setLineDash?.([7 * sc, 4 * sc]);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, rx, ry);
    ctx.stroke();
    ctx.setLineDash?.([]);

    // Rotating 4-quadrant Militech HUD lock brackets on street plane
    ctx.strokeStyle = rgba(hiCol, 0.92);
    ctx.lineWidth = Math.max(1.1, 1.9 * sc);
    for (let k = 0; k < 4; k++) {
      const a = spin + (k * Math.PI) / 2;
      ctx.beginPath();
      drawEllipse(ctx, sp.sx, sp.sy, rx * 0.88, ry * 0.88, 0, a, a + 0.52);
      ctx.stroke();
    }

    // Shrinking countdown detonation ring!
    const innerFrac = clamp(ratio, 0.08, 1);
    ctx.strokeStyle = urgency > 0.72 ? '#ffffff' : hiCol;
    ctx.lineWidth = Math.max(1.2, (2.0 + urgency * 1.4) * sc);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, rx * innerFrac, ry * innerFrac);
    ctx.stroke();

    // Crosshair ground ticks
    ctx.strokeStyle = rgba(mainCol, 0.85);
    ctx.lineWidth = Math.max(0.85, 1.2 * sc);
    ctx.beginPath();
    ctx.moveTo(sp.sx - rx * 0.32, sp.sy);
    ctx.lineTo(sp.sx + rx * 0.32, sp.sy);
    ctx.moveTo(sp.sx, sp.sy - ry * 0.38);
    ctx.lineTo(sp.sx, sp.sy + ry * 0.38);
    ctx.stroke();

    // Vertical holographic orbital laser-designator column descending from sky
    const colH = (128 + urgency * 84) * sc;
    const beamW = Math.max(1.4, (2.2 + urgency * 2.8) * sc);
    const beamGrad = ctx.createLinearGradient(sp.sx, sp.sy - colH, sp.sx, sp.sy);
    beamGrad.addColorStop(0, rgba(mainCol, 0));
    beamGrad.addColorStop(0.55, rgba(mainCol, 0.45 * pulse));
    beamGrad.addColorStop(1, rgba(hiCol, 0.94));
    ctx.fillStyle = beamGrad;
    ctx.fillRect(sp.sx - beamW * 0.5, sp.sy - colH, beamW, colH);
  });

  // Optical designator focal flare
  drawGlowSprite(ctx, sp.sx, sp.sy, (10 + urgency * 8) * sc, hiCol, 0.85 * pulse);
  drawAnamorphicFlare(ctx, sp.sx, sp.sy, (14 + urgency * 14) * sc, 1.6 * sc, mainCol, 0.62 * pulse, hiCol);
}

// -------------------------------------------------------------------------
// 3D PERSPECTIVE CYBERPUNK / MILITECH ARMORED VEHICLES
// (`armored_car`, `heavy_tank`, `scorched_train`)
// -------------------------------------------------------------------------

function draw3DBoxPart(ctx, cx, cy, hw, hl, zBot, zTop, colors, opts = {}) {
  const taperW = opts.topTaperW ?? 1.0;
  const taperL = opts.topTaperL ?? 1.0;
  const topHw = hw * taperW;
  const topHl = hl * taperL;
  const rbL = projectStreet(cx - hw, cy + hl, zBot);
  const rbR = projectStreet(cx + hw, cy + hl, zBot);
  const fbL = projectStreet(cx - hw, cy - hl, zBot);
  const fbR = projectStreet(cx + hw, cy - hl, zBot);
  const rtL = projectStreet(cx - topHw, cy + topHl, zTop);
  const rtR = projectStreet(cx + topHw, cy + topHl, zTop);
  const ftL = projectStreet(cx - topHw, cy - topHl, zTop);
  const ftR = projectStreet(cx + topHw, cy - topHl, zTop);
  const sc = (rbL.scale + rbR.scale) * 0.5;
  const seamInk = colors.ink || 'rgba(6, 10, 16, 0.72)';
  const strokeW = Math.max(0.65, (opts.strokeW ?? 0.95) * sc);

  // Exposed left flank (pinhole backface test + sloped bevel shading)
  const showLeft = fbL.sx < rbL.sx - 0.35 || taperW < 0.96;
  if (showLeft) {
    const flankG = ctx.createLinearGradient(ftL.sx, ftL.sy, rbL.sx, rbL.sy);
    flankG.addColorStop(0, colors.sideTop || colors.side);
    flankG.addColorStop(1, colors.sideBot || colors.side);
    polyPath(ctx, [fbL, rbL, rtL, ftL]);
    ctx.fillStyle = flankG;
    ctx.fill();
    ctx.strokeStyle = seamInk;
    ctx.lineWidth = strokeW;
    ctx.stroke();
    // Only decorate flank details when flank spans real visible screen width (prevents edge spillover!)
    if (opts.onLeftFlank && fbL.sx < rbL.sx - 1.4) opts.onLeftFlank(fbL, rbL, rtL, ftL, sc);
  }

  // Exposed right flank (pinhole backface test + sloped bevel shading)
  const showRight = fbR.sx > rbR.sx + 0.35 || taperW < 0.96;
  if (showRight) {
    const flankG = ctx.createLinearGradient(ftR.sx, ftR.sy, rbR.sx, rbR.sy);
    flankG.addColorStop(0, colors.sideTop || colors.side);
    flankG.addColorStop(1, colors.sideBot || colors.side);
    polyPath(ctx, [rbR, fbR, ftR, rtR]);
    ctx.fillStyle = flankG;
    ctx.fill();
    ctx.strokeStyle = seamInk;
    ctx.lineWidth = strokeW;
    ctx.stroke();
    if (opts.onRightFlank && fbR.sx > rbR.sx + 1.4) opts.onRightFlank(rbR, fbR, ftR, rtR, sc);
  }

  // Roof / Top deck face with metallic directional gradient
  const topGrad = ctx.createLinearGradient(ftL.sx, ftL.sy, rtR.sx, rtR.sy);
  topGrad.addColorStop(0, colors.topFront || colors.top);
  topGrad.addColorStop(0.52, colors.topMid || colors.topFront || colors.top);
  topGrad.addColorStop(1, colors.topRear || colors.top);
  polyPath(ctx, [ftL, ftR, rtR, rtL]);
  ctx.fillStyle = topGrad;
  ctx.fill();

  // Diagonal wet-gunmetal specular roof sheen band!
  if (colors.sheen !== false) {
    const shA = {
      sx: ftL.sx + (ftR.sx - ftL.sx) * 0.16,
      sy: ftL.sy + (ftR.sy - ftL.sy) * 0.16,
    };
    const shB = {
      sx: ftL.sx + (ftR.sx - ftL.sx) * 0.52,
      sy: ftL.sy + (ftR.sy - ftL.sy) * 0.52,
    };
    const shC = {
      sx: rtL.sx + (rtR.sx - rtL.sx) * 0.78,
      sy: rtL.sy + (rtR.sy - rtL.sy) * 0.78,
    };
    const shD = {
      sx: rtL.sx + (rtR.sx - rtL.sx) * 0.44,
      sy: rtL.sy + (rtR.sy - rtL.sy) * 0.44,
    };
    const sg = ctx.createLinearGradient(shA.sx, shA.sy, shC.sx, shC.sy);
    sg.addColorStop(0, 'rgba(218, 242, 255, 0.22)');
    sg.addColorStop(0.5, 'rgba(255, 255, 255, 0.10)');
    sg.addColorStop(1, 'rgba(180, 224, 255, 0)');
    polyPath(ctx, [shA, shB, shC, shD]);
    ctx.fillStyle = sg;
    ctx.fill();
  }

  polyPath(ctx, [ftL, ftR, rtR, rtL]);
  ctx.strokeStyle = seamInk;
  ctx.lineWidth = strokeW;
  ctx.stroke();

  // Rear vertical / sloped face (facing camera!)
  const rearGrad = ctx.createLinearGradient(rtL.sx, rtL.sy, rbL.sx, rbL.sy);
  rearGrad.addColorStop(0, colors.rearTop || colors.rear);
  rearGrad.addColorStop(1, colors.rearBot || colors.rear);
  polyPath(ctx, [rtL, rtR, rbR, rbL]);
  ctx.fillStyle = rearGrad;
  ctx.fill();
  ctx.strokeStyle = seamInk;
  ctx.lineWidth = strokeW;
  ctx.stroke();

  // Crisp metallic bevel catchlight along top-rear & side-roof ridges
  if (colors.edgeHi) {
    ctx.strokeStyle = colors.edgeHi;
    ctx.lineWidth = Math.max(0.7, 1.05 * sc);
    ctx.beginPath();
    ctx.moveTo(ftL.sx, ftL.sy);
    ctx.lineTo(rtL.sx, rtL.sy);
    ctx.lineTo(rtR.sx, rtR.sy);
    ctx.lineTo(ftR.sx, ftR.sy);
    ctx.stroke();
  }

  return { rbL, rbR, fbL, fbR, rtL, rtR, ftL, ftR, sc };
}

function drawVehicleHazard3D(ctx, h, time, reduced) {
  const cx = finite(h.x) ?? (ARENA.width * 0.5);
  const cy = clamp(finite(h.y) ?? (ARENA.fenceY - 24), CAMERA_3D.worldMinY + 6, ARENA.fenceY + 12);
  const kind = h.kind;
  const isTrain = kind === 'scorched_train';
  const isTank = kind === 'heavy_tank';
  const seed = hashString(String(h.id || kind));
  const t = reduced ? 0 : time;

  const hw = clamp((finite(h.width) || (isTank ? 58 : isTrain ? 54 : 46)) * 0.48, 19, 34);
  const hl = isTrain ? 34 : isTank ? 26 : 22;
  const baseP = projectStreet(cx, cy, 0);
  const sc = baseP.scale;
  const fogFade = 1 - baseP.fog * 0.24;
  const treadPhase = reduced ? 0 : ((t * 10.5) % 1);
  const strobe = reduced ? 0 : Math.floor(t * 11) % 2;

  // 1. Twin Wet Tire / Heat-Seared Tread Tracks & Wet Road Spray Mist behind vehicle!
  const trackBotY = Math.min(ARENA.fenceY + 46, cy + hl + (isTrain ? 102 : 76));
  if (trackBotY > cy + hl + 4) {
    const treadOff = hw * 0.74;
    const trackHalfW = isTank ? hw * 0.21 : isTrain ? hw * 0.19 : hw * 0.16;
    for (const side of [-1, 1]) {
      const tx = cx + side * treadOff;
      const nL = projectStreet(tx - trackHalfW, cy + hl - 2, 0);
      const nR = projectStreet(tx + trackHalfW, cy + hl - 2, 0);
      const fL = projectStreet(tx - trackHalfW * 0.85, trackBotY, 0);
      const fR = projectStreet(tx + trackHalfW * 0.85, trackBotY, 0);

      // Dark displaced wet-asphalt track channel
      const trkG = ctx.createLinearGradient(0, nL.sy, 0, fL.sy);
      trkG.addColorStop(0, 'rgba(4, 7, 12, 0.62)');
      trkG.addColorStop(0.55, 'rgba(6, 10, 16, 0.34)');
      trkG.addColorStop(1, 'rgba(6, 10, 16, 0)');
      ctx.fillStyle = trkG;
      polyPath(ctx, [nL, nR, fR, fL]);
      ctx.fill();

      // Glowing heat / wet specular track edges!
      withAdditive(ctx, () => {
        const glowCol = isTrain ? '#ff7c24' : h.evolved ? '#ff963c' : isTank ? '#78b896' : '#4ceeff';
        const eg = ctx.createLinearGradient(0, nL.sy, 0, fL.sy);
        eg.addColorStop(0, rgba(glowCol, (isTrain ? 0.66 : 0.34) * fogFade));
        eg.addColorStop(0.45, rgba(glowCol, (isTrain ? 0.36 : 0.14) * fogFade));
        eg.addColorStop(1, rgba(glowCol, 0));
        ctx.strokeStyle = eg;
        ctx.lineWidth = Math.max(0.8, (isTrain ? 2.1 : 1.2) * sc);
        ctx.beginPath();
        ctx.moveTo(nL.sx, nL.sy); ctx.lineTo(fL.sx, fL.sy);
        ctx.moveTo(nR.sx, nR.sy); ctx.lineTo(fR.sx, fR.sy);
        ctx.stroke();
      });

      // Kicked-up wet road spray mist plumes behind rear tires/tracks!
      if (!reduced) {
        for (let m = 0; m < 3; m++) {
          const ph = ((t * (2.2 + m * 0.35) + m * 0.33 + (side > 0 ? 0.5 : 0)) % 1);
          const my = cy + hl + 4 + ph * 26;
          if (my > ARENA.fenceY + 12) continue;
          const mp = projectStreet(tx + side * (ph * 6), my, 3 + ph * 11);
          const mr = safeR((4.5 + ph * 7.5) * mp.scale, 2);
          const ma = Math.sin(ph * Math.PI) * (isTrain ? 0.36 : 0.28) * fogFade;
          const mg = ctx.createRadialGradient(mp.sx, mp.sy, mr * 0.1, mp.sx, mp.sy, mr);
          if (isTrain) {
            mg.addColorStop(0, `rgba(255, 162, 66, ${(ma * 0.9).toFixed(3)})`);
            mg.addColorStop(0.55, `rgba(92, 42, 34, ${(ma * 0.6).toFixed(3)})`);
            mg.addColorStop(1, 'rgba(32, 18, 22, 0)');
          } else {
            mg.addColorStop(0, `rgba(176, 224, 248, ${ma.toFixed(3)})`);
            mg.addColorStop(0.55, `rgba(98, 152, 188, ${(ma * 0.45).toFixed(3)})`);
            mg.addColorStop(1, 'rgba(48, 92, 130, 0)');
          }
          ctx.fillStyle = mg;
          ctx.beginPath();
          drawEllipse(ctx, mp.sx, mp.sy, mr * 1.15, mr * 0.78);
          ctx.fill();
        }
      }
    }
  }

  // 2. Twin Volumetric Xenon / Amber Headlight Cones cutting through rain with dust scatter!
  const beamEndY = Math.max(CAMERA_3D.worldMinY + 2, cy - hl - (isTrain ? 138 : 118));
  if (beamEndY < cy - hl - 6) {
    const headCol = isTrain ? '#ff9632' : isTank ? '#ffe278' : '#7ef4ff';
    const coreCol = isTrain ? '#fff2bc' : '#ffffff';
    for (const side of [-1, 1]) {
      const lampX = cx + side * (hw * 0.56);
      const pOrigin = projectStreet(lampX, cy - hl + 1, 8.5);
      const pGroundNear = projectStreet(lampX, cy - hl - 2, 0);
      const pFarL = projectStreet(lampX - hw * 0.68, beamEndY, 0);
      const pFarR = projectStreet(lampX + hw * 0.68, beamEndY, 0);
      const pNearL = projectStreet(lampX - hw * 0.13, cy - hl - 1, 0);
      const pNearR = projectStreet(lampX + hw * 0.13, cy - hl - 1, 0);

      // Wet-road rippled specular reflection ahead of each headlamp
      const farMidX = (pFarL.sx + pFarR.sx) * 0.5;
      const farMidY = (pFarL.sy + pFarR.sy) * 0.5;
      drawWetStreak(ctx, (pGroundNear.sx + farMidX) * 0.5, farMidY, hw * 0.58 * sc, Math.max(12, pGroundNear.sy - farMidY), headCol, 0.30 * fogFade, t + side, reduced);

      withAdditive(ctx, () => {
        // Ground asphalt specular cone
        const gCone = ctx.createLinearGradient(pGroundNear.sx, pGroundNear.sy, farMidX, farMidY);
        gCone.addColorStop(0.00, rgba(coreCol, 0.62 * fogFade));
        gCone.addColorStop(0.24, rgba(headCol, 0.36 * fogFade));
        gCone.addColorStop(0.68, rgba(headCol, 0.12 * fogFade));
        gCone.addColorStop(1.00, rgba(headCol, 0));
        ctx.fillStyle = gCone;
        polyPath(ctx, [pNearL, pFarL, pFarR, pNearR]);
        ctx.fill();

        // Elevated atmospheric volumetric shaft cutting through rain
        const pFarMidAir = projectStreet(lampX, beamEndY, 8);
        const vCone = ctx.createLinearGradient(pOrigin.sx, pOrigin.sy, pFarMidAir.sx, pFarMidAir.sy);
        vCone.addColorStop(0.00, rgba(coreCol, 0.48 * fogFade));
        vCone.addColorStop(0.38, rgba(headCol, 0.22 * fogFade));
        vCone.addColorStop(1.00, rgba(headCol, 0));
        ctx.fillStyle = vCone;
        polyPath(ctx, [pOrigin, pFarL, pFarR]);
        ctx.fill();

        // Rain / atmospheric dust motes sparkling inside the volumetric light cone!
        if (!reduced) {
          for (let d = 0; d < 5; d++) {
            const frac = 0.15 + ((d * 0.19 + (t * 0.55)) % 0.78);
            const wy = (cy - hl - 2) + (beamEndY - (cy - hl - 2)) * frac;
            const spread = hw * (0.12 + frac * 0.48);
            const wx = lampX + Math.sin(t * 7 + d * 2.9 + side * 4) * spread;
            const dp = projectStreet(wx, wy, 2 + (d % 3) * 3.5);
            const da = (1 - frac) * 0.55 * fogFade;
            ctx.strokeStyle = rgba(coreCol, da);
            ctx.lineWidth = Math.max(0.65, 0.9 * dp.scale);
            ctx.beginPath();
            ctx.moveTo(dp.sx, dp.sy - 2.5 * dp.scale);
            ctx.lineTo(dp.sx - 1.2 * dp.scale, dp.sy + 2.5 * dp.scale);
            ctx.stroke();
          }
        }
      });

      // Crisp headlamp optical glare right at bumper lens
      drawGlowSprite(ctx, pOrigin.sx, pOrigin.sy, 7.5 * pOrigin.scale, headCol, 0.75 * fogFade);
    }
  }

  // 3. Flashing Volumetric Red/Blue NCPD Lightbar Reflections bouncing onto the wet street beside armored_car!
  if (!isTank && !isTrain) {
    const leftCol = strobe === 0 ? '#ff2452' : '#2eeeff';
    const rightCol = strobe === 0 ? '#2eeeff' : '#ff2452';
    const pStreetL = projectStreet(cx - hw * 1.56, cy + 1, 0);
    const pStreetR = projectStreet(cx + hw * 1.56, cy + 1, 0);
    drawWetStreak(ctx, pStreetL.sx, pStreetL.sy - 8 * sc, hw * 1.15 * sc, 36 * sc, leftCol, 0.72 * fogFade, t, reduced);
    drawWetStreak(ctx, pStreetR.sx, pStreetR.sy - 8 * sc, hw * 1.15 * sc, 36 * sc, rightCol, 0.72 * fogFade, t + 0.5, reduced);
    withAdditive(ctx, () => {
      for (const [pt, col] of [[pStreetL, leftCol], [pStreetR, rightCol]]) {
        const r = safeR(hw * 1.32 * sc, 8);
        const lg = ctx.createRadialGradient(pt.sx, pt.sy, 1, pt.sx, pt.sy, r);
        lg.addColorStop(0, rgba(col, 0.56 * fogFade));
        lg.addColorStop(0.48, rgba(col, 0.24 * fogFade));
        lg.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = lg;
        ctx.beginPath();
        drawEllipse(ctx, pt.sx, pt.sy, r, r * 0.50);
        ctx.fill();
      }
    });
  }

  // 4. Molten Fiery Wake & Backlit Smoke behind Scorched Train (or evolved afterburner scorch)
  if (isTrain || h.evolved) {
    const wakeBotY = Math.min(ARENA.fenceY + 42, cy + hl + (isTrain ? 96 : 54));
    const wNearL = projectStreet(cx - hw * 0.88, cy + hl, 0);
    const wNearR = projectStreet(cx + hw * 0.88, cy + hl, 0);
    const wFarL = projectStreet(cx - hw * 0.64, wakeBotY, 0);
    const wFarR = projectStreet(cx + hw * 0.64, wakeBotY, 0);
    withAdditive(ctx, () => {
      const wg = ctx.createLinearGradient(cx, wNearL.sy, cx, wFarL.sy);
      wg.addColorStop(0.00, isTrain ? 'rgba(255, 196, 78, 0.72)' : 'rgba(255, 134, 42, 0.44)');
      wg.addColorStop(0.45, 'rgba(255, 76, 22, 0.34)');
      wg.addColorStop(1.00, 'rgba(180, 22, 10, 0)');
      ctx.fillStyle = wg;
      polyPath(ctx, [wNearL, wNearR, wFarR, wFarL]);
      ctx.fill();
    });
    if (isTrain) {
      // Continuous molten wet-road glare + billowing backlit wake smoke + turbulent embers (ZERO floating orange cones!)
      drawWetStreak(ctx, baseP.sx, wNearL.sy, hw * 1.48 * sc, Math.max(18, wFarL.sy - wNearL.sy), '#ff7820', 0.56 * fogFade, t, reduced);
      const smokeN = reduced ? 3 : 6;
      for (let k = 0; k < smokeN; k++) {
        const ph = reduced ? (k / smokeN) : ((t * (1.1 + (k % 3) * 0.18) + k / smokeN) % 1);
        const wy = cy + hl + 6 + ph * 68;
        if (wy > ARENA.fenceY + 8) continue;
        const ox = Math.sin(t * 4.5 + k * 2.1) * hw * (0.28 + ph * 0.35);
        const sp = projectStreet(cx + ox, wy, 4 + ph * 16);
        const sr = (8 + ph * 13) * sp.scale;
        const sa = Math.sin(ph * Math.PI) * 0.58 * fogFade;
        drawBacklitSmokePuff(ctx, sp.sx, sp.sy, sr * 1.2, sr * 0.85, sa, '#ff7e24', sa * 0.65 * (1 - ph * 0.55), seed + k * 37);
      }
      const emberN = reduced ? 7 : 16;
      for (let k = 0; k < emberN; k++) {
        const hVal = mix(seed + k * 91);
        const ph = reduced ? ((k * 0.31) % 1) : ((t * (1.25 + (hVal % 5) * 0.22) + (hVal & 255) / 255) % 1);
        const wy = cy + hl + 4 + ph * 76;
        if (wy > ARENA.fenceY + 6) continue;
        const ox = ((rand01(seed + k * 29) - 0.5) * hw * (1.35 + ph * 0.7)) + Math.sin(t * 7 + k) * 4;
        const ep = projectStreet(cx + ox, wy, 2 + ph * 22);
        const ea = Math.sin(ph * Math.PI) * fogFade;
        if (ea <= 0.04) continue;
        drawGlowSprite(ctx, ep.sx, ep.sy, Math.max(2.2, (5.2 - ph * 2.0) * ep.scale), k % 2 === 0 ? '#ffd258' : '#ff6c1e', ea * 0.88);
        withAdditive(ctx, () => {
          ctx.fillStyle = `rgba(255, 248, 206, ${(ea * 0.92).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(ep.sx, ep.sy, Math.max(0.65, 1.3 * ep.scale), 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }
  }

  // 5. Soft Multi-Layer Ground Contact AO Shadow under vehicle chassis
  const shSpan = projectSpan(cx, Math.min(CAMERA_3D.worldFenceY, cy + 2), hw * 1.24, hl * 1.18, 0);
  const shGrad = ctx.createRadialGradient(shSpan.sx, shSpan.sy, shSpan.rx * 0.25, shSpan.sx, shSpan.sy, shSpan.rx * 1.05);
  shGrad.addColorStop(0, 'rgba(3, 5, 10, 0.84)');
  shGrad.addColorStop(0.68, 'rgba(4, 6, 12, 0.56)');
  shGrad.addColorStop(1, 'rgba(4, 6, 12, 0)');
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  drawEllipse(ctx, shSpan.sx, shSpan.sy, shSpan.rx * 1.05, shSpan.ry * 1.05);
  ctx.fill();

  // 6. Front Heavy Angled V-Ram Plow / Molten Cowcatcher
  const plowTip = projectStreet(cx, cy - hl - (isTrain ? 17 : 12), 2);
  const plowTipTop = projectStreet(cx, cy - hl - (isTrain ? 13 : 9), isTrain ? 15 : 10.5);
  const plowL = projectStreet(cx - hw * 1.12, cy - hl + 2, 1);
  const plowR = projectStreet(cx + hw * 1.12, cy - hl + 2, 1);
  const plowLT = projectStreet(cx - hw * 1.04, cy - hl + 4, isTrain ? 15 : 10.5);
  const plowRT = projectStreet(cx + hw * 1.04, cy - hl + 4, isTrain ? 15 : 10.5);

  const plowGrad = ctx.createLinearGradient(plowL.sx, plowTipTop.sy, plowR.sx, plowTip.sy);
  if (isTrain) {
    plowGrad.addColorStop(0, '#ff6a18');
    plowGrad.addColorStop(0.5, '#ffe47c');
    plowGrad.addColorStop(1, '#c83210');
  } else if (isTank) {
    plowGrad.addColorStop(0, '#4f5e48');
    plowGrad.addColorStop(0.5, '#96ab8e');
    plowGrad.addColorStop(1, '#2c3828');
  } else {
    plowGrad.addColorStop(0, '#3e5264');
    plowGrad.addColorStop(0.5, '#b6d8ec');
    plowGrad.addColorStop(1, '#202e3a');
  }
  polyPath(ctx, [plowL, plowTip, plowR, plowRT, plowTipTop, plowLT]);
  ctx.fillStyle = plowGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(8, 12, 18, 0.78)';
  ctx.lineWidth = Math.max(0.75, 1.1 * sc);
  ctx.stroke();

  // Glowing kinetic/molten edge along ram tip + reinforced steel ramming teeth & warning chevrons
  withAdditive(ctx, () => {
    ctx.strokeStyle = isTrain ? 'rgba(255, 240, 148, 0.96)' : 'rgba(104, 244, 255, 0.78)';
    ctx.lineWidth = Math.max(0.9, 1.5 * sc);
    ctx.beginPath();
    ctx.moveTo(plowLT.sx, plowLT.sy);
    ctx.lineTo(plowTipTop.sx, plowTipTop.sy);
    ctx.lineTo(plowRT.sx, plowRT.sy);
    ctx.stroke();
  });

  // Reinforced steel cowcatcher / ram teeth & yellow-black hazard trim along V-plow flanks
  for (let i = 0; i < 3; i++) {
    const f = 0.24 + i * 0.26;
    for (const [bA, bB, tA, tB] of [[plowL, plowTip, plowLT, plowTipTop], [plowR, plowTip, plowRT, plowTipTop]]) {
      const rx = bA.sx + (bB.sx - bA.sx) * f;
      const ry = bA.sy + (bB.sy - bA.sy) * f;
      const ux = tA.sx + (tB.sx - tA.sx) * f;
      const uy = tA.sy + (tB.sy - tA.sy) * f;
      ctx.strokeStyle = isTrain ? 'rgba(255, 212, 112, 0.72)' : (i === 1 ? 'rgba(244, 198, 52, 0.85)' : 'rgba(14, 20, 28, 0.78)');
      ctx.lineWidth = Math.max(0.75, 1.25 * sc);
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(ux, uy);
      ctx.stroke();
    }
  }
  // Kinetic road-scrape sparks spitting off front V-plow tip
  if (!reduced) {
    withAdditive(ctx, () => {
      for (let spk = 0; spk < 3; spk++) {
        const ph = (t * 8.5 + spk * 0.33 + (seed % 7) * 0.1) % 1;
        const side = spk === 1 ? 0 : (spk === 0 ? -1 : 1);
        const sx = plowTip.sx + side * (3 + ph * 11) * sc;
        const sy = plowTip.sy + ph * 6 * sc - Math.sin(ph * Math.PI) * 4 * sc;
        ctx.strokeStyle = isTrain ? `rgba(255, 196, 86, ${(1 - ph).toFixed(2)})` : `rgba(255, 224, 136, ${(0.85 * (1 - ph)).toFixed(2)})`;
        ctx.lineWidth = Math.max(0.7, 1.0 * sc);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - side * 2.6 * sc, sy - 1.8 * sc);
        ctx.stroke();
      }
    });
  }

  // 7. Left & Right 3D Armored Tread Sponsons / Flush Dark Wheel-Wells & ERA Skirts
  const treadW = hw * 0.24;
  const treadOff = hw - treadW;
  const treadOrder = cx < CAMERA_3D.vanishX ? [-1, 1] : [1, -1];
  const drawTreadSide = (side) => {
    const tx = cx + side * treadOff;
    const tColors = {
      topFront: isTrain ? '#5c241b' : isTank ? '#4d5d46' : '#3d5264',
      topMid: isTrain ? '#3d1614' : isTank ? '#374432' : '#2a3a48',
      topRear: isTrain ? '#220c0c' : isTank ? '#20291e' : '#16202a',
      rearTop: '#242e38',
      rearBot: '#0b1016',
      sideTop: isTrain ? '#2c1212' : isTank ? '#242e22' : '#1a2530',
      sideBot: '#0a0f16',
      ink: 'rgba(6, 10, 16, 0.78)',
      edgeHi: isTrain ? 'rgba(255, 148, 66, 0.75)' : isTank ? 'rgba(156, 186, 144, 0.55)' : 'rgba(112, 232, 255, 0.62)',
      sheen: true,
    };
    // Recessed dark rubber tires / armored bogies tucked strictly INSIDE the outer flank!
    const drawFlankWheels = (pA, pB, pC, pD, flSc) => {
      // pA..pB = bottom edge, pD..pC = top edge
      const spanX = Math.abs(pB.sx - pA.sx);
      const spanY = Math.abs(pB.sy - pA.sy);
      const flankLen = Math.hypot(spanX, spanY);
      const flankH = Math.max(2, (Math.abs(pA.sy - pD.sy) + Math.abs(pB.sy - pC.sy)) * 0.5);
      if (flankLen < 5 || flankH < 2.5) return;

      const wheels = isTrain ? 4 : isTank ? 4 : 2;
      for (let w = 0; w < wheels; w++) {
        const frac = 0.18 + (w / Math.max(1, wheels - 1)) * 0.64;
        const bx = pA.sx + (pB.sx - pA.sx) * frac;
        const by = pA.sy + (pB.sy - pA.sy) * frac;
        const txP = pD.sx + (pC.sx - pD.sx) * frac;
        const tyP = pD.sy + (pC.sy - pD.sy) * frac;
        const wx = bx * 0.66 + txP * 0.34;
        const wy = by * 0.66 + tyP * 0.34;
        // Strictly bounded inside flank dimensions (ZERO spillover outside or below bumpers!)
        const rh = clamp(flankH * 0.30, 1.0, 2.3 * flSc);
        const rw = clamp(spanX / (wheels * 2.6), 0.75, Math.min(rh * 0.85, 1.8 * flSc));
        ctx.fillStyle = '#06090e';
        ctx.beginPath();
        drawEllipse(ctx, wx, wy, rw, rh);
        ctx.fill();
        ctx.fillStyle = isTrain ? 'rgba(196, 108, 62, 0.65)' : isTank ? 'rgba(112, 132, 102, 0.62)' : 'rgba(116, 152, 174, 0.68)';
        ctx.beginPath();
        drawEllipse(ctx, wx, wy, rw * 0.44, rh * 0.44);
        ctx.fill();
      }
      // Tank ERA side-skirt armor blocks tucked cleanly along upper sponson lip
      if (isTank) {
        for (let b = 0; b < 4; b++) {
          const f0 = 0.14 + b * 0.22;
          const bx = pD.sx + (pC.sx - pD.sx) * f0;
          const by = pD.sy + (pC.sy - pD.sy) * f0;
          ctx.fillStyle = 'rgba(138, 162, 126, 0.38)';
          ctx.fillRect(bx - 1.2 * flSc, by + 0.4 * flSc, 2.4 * flSc, Math.min(2.0 * flSc, flankH * 0.34));
        }
      }
    };
    const box = draw3DBoxPart(ctx, tx, cy, treadW, hl * 0.96, 1, isTank ? 13 : 11, tColors, {
      strokeW: 0.9,
      topTaperW: 0.94,
      // Outer flank ONLY: never render wheels on the hidden chassis-facing inner flank!
      onLeftFlank: side < 0 ? drawFlankWheels : null,
      onRightFlank: side > 0 ? drawFlankWheels : null,
    });
    // Animated rolling dark-armored tread cleats strictly clipped inside the rear tread rectangle
    for (let c = 0; c < 4; c++) {
      const cf = 0.10 + (((c / 4) + treadPhase) % 1) * 0.80;
      const ly = box.rtL.sy + (box.rbL.sy - box.rtL.sy) * cf;
      const ry = box.rtR.sy + (box.rbR.sy - box.rtR.sy) * cf;
      ctx.beginPath();
      ctx.moveTo(box.rtL.sx + 0.8, ly);
      ctx.lineTo(box.rtR.sx - 0.8, ry);
      ctx.strokeStyle = isTrain ? 'rgba(218, 118, 52, 0.72)' : isTank ? 'rgba(104, 122, 96, 0.68)' : 'rgba(78, 102, 118, 0.68)';
      ctx.lineWidth = Math.max(0.75, 1.25 * sc);
      ctx.stroke();
    }
  };

  drawTreadSide(treadOrder[0]);

  // 8. Main Multi-Facet Beveled 3D Armored Chassis Hull
  const bodyHw = hw * 0.78;
  const bodyZTop = isTrain ? 24 : isTank ? 18 : 16;
  const hullColors = isTrain
    ? {
      topFront: '#5a221c',
      topMid: '#3a1615',
      topRear: '#1f0b0d',
      rearTop: '#4c1b18',
      rearBot: '#18080a',
      sideTop: '#361313',
      sideBot: '#140608',
      ink: 'rgba(6, 6, 10, 0.82)',
      edgeHi: 'rgba(255, 168, 72, 0.78)',
    }
    : isTank
      ? {
        topFront: '#7d9272',
        topMid: '#56694e',
        topRear: '#354330',
        rearTop: '#475940',
        rearBot: '#182115',
        sideTop: '#364630',
        sideBot: '#161f14',
        ink: 'rgba(8, 12, 10, 0.76)',
        edgeHi: 'rgba(184, 214, 168, 0.65)',
      }
      : {
        topFront: '#5e7c92',
        topMid: '#3c5264',
        topRear: '#233240',
        rearTop: '#354a5a',
        rearBot: '#111a22',
        sideTop: '#2a3c4a',
        sideBot: '#101820',
        ink: 'rgba(6, 10, 16, 0.76)',
        edgeHi: 'rgba(124, 238, 255, 0.72)',
      };

  const drawTrainFireboxFlank = (pA, pB, pC, pD, fSc) => {
    // Roaring glowing firebox furnace louvers along locomotive flank!
    withAdditive(ctx, () => {
      for (let v = 0; v < 4; v++) {
        const frac = 0.16 + v * 0.22;
        const vx = pA.sx + (pB.sx - pA.sx) * frac;
        const vy = (pA.sy + pD.sy) * 0.5 + ((pB.sy + pC.sy) * 0.5 - (pA.sy + pD.sy) * 0.5) * frac;
        ctx.fillStyle = '#ff6a18';
        ctx.fillRect(vx - 1.6 * fSc, vy - 3.2 * fSc, 3.2 * fSc, 6.4 * fSc);
        ctx.fillStyle = '#fff0a4';
        ctx.fillRect(vx - 0.8 * fSc, vy - 2.0 * fSc, 1.6 * fSc, 4.0 * fSc);
      }
    });
  };

  const hull = draw3DBoxPart(ctx, cx, cy, bodyHw, hl * 0.94, 3, bodyZTop, hullColors, {
    strokeW: 1.0,
    topTaperW: isTrain ? 0.94 : 0.89,
    topTaperL: 0.96,
    onLeftFlank: isTrain ? drawTrainFireboxFlank : null,
    onRightFlank: isTrain ? drawTrainFireboxFlank : null,
  });

  // Machined reactive composite armor panel seams & titanium bolts on top chassis deck
  if (hull && hull.ftL && hull.rtR) {
    ctx.strokeStyle = 'rgba(6, 10, 16, 0.52)';
    ctx.lineWidth = Math.max(0.6, 0.85 * sc);
    ctx.beginPath();
    for (const f of [0.32, 0.68]) {
      const lx = hull.ftL.sx + (hull.rtL.sx - hull.ftL.sx) * f;
      const ly = hull.ftL.sy + (hull.rtL.sy - hull.ftL.sy) * f;
      const rx = hull.ftR.sx + (hull.rtR.sx - hull.ftR.sx) * f;
      const ry = hull.ftR.sy + (hull.rtR.sy - hull.ftR.sy) * f;
      ctx.moveTo(lx + 1.2 * sc, ly);
      ctx.lineTo(rx - 1.2 * sc, ry);
    }
    ctx.stroke();

    // Titanium corner micro-rivets across top armor deck
    ctx.fillStyle = isTrain ? 'rgba(255, 198, 128, 0.55)' : 'rgba(188, 224, 242, 0.52)';
    const rSz = Math.max(0.85, 1.15 * sc);
    for (const [fx, fy] of [[0.14, 0.16], [0.86, 0.16], [0.14, 0.84], [0.86, 0.84]]) {
      const topX = hull.ftL.sx + (hull.ftR.sx - hull.ftL.sx) * fx;
      const botX = hull.rtL.sx + (hull.rtR.sx - hull.rtL.sx) * fx;
      const rx = topX + (botX - topX) * fy;
      const ry = hull.ftL.sy + (hull.rtL.sy - hull.ftL.sy) * fy;
      ctx.fillRect(rx - rSz * 0.5, ry - rSz * 0.5, rSz, rSz);
    }
  }

  // Draw closer tread sponson cleanly
  drawTreadSide(treadOrder[1]);

  // 9. Rear LED Taillights, Armored Exhaust Grilles & Afterburner Plumes
  for (const side of [-1, 1]) {
    const tx = cx + side * (bodyHw * 0.60);
    const tailP = projectStreet(tx, cy + hl * 0.94, bodyZTop - 3.2);
    drawGlowSprite(ctx, tailP.sx, tailP.sy, 8.5 * tailP.scale, '#ff2644', 0.64 * fogFade);
    withAdditive(ctx, () => {
      ctx.fillStyle = '#ff2846';
      ctx.fillRect(tailP.sx - 4.0 * tailP.scale, tailP.sy - 1.3 * tailP.scale, 8.0 * tailP.scale, 2.6 * tailP.scale);
      ctx.fillStyle = '#ffd2dc';
      ctx.fillRect(tailP.sx - 2.4 * tailP.scale, tailP.sy - 0.65 * tailP.scale, 4.8 * tailP.scale, 1.3 * tailP.scale);

      // Twin exhaust / turbine plasma vents
      const exOrigin = projectStreet(cx + side * (bodyHw * 0.30), cy + hl * 0.94, 6.5);
      const exLen = (isTrain ? 20 : isTank ? 12 : 13) * (reduced ? 0.9 : (0.76 + 0.34 * Math.sin(t * 36 + side * 2)));
      const exTip = projectStreet(cx + side * (bodyHw * 0.30), cy + hl * 0.94 + exLen, 5.2);
      const eg = ctx.createLinearGradient(exOrigin.sx, exOrigin.sy, exTip.sx, exTip.sy);
      eg.addColorStop(0, '#ffffff');
      eg.addColorStop(0.32, isTrain ? '#ff9632' : isTank ? '#ffaa44' : '#44efff');
      eg.addColorStop(1, isTrain || isTank ? 'rgba(255, 62, 16, 0)' : 'rgba(42, 152, 255, 0)');
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.moveTo(exOrigin.sx - 2.6 * sc, exOrigin.sy);
      ctx.lineTo(exTip.sx, exTip.sy);
      ctx.lineTo(exOrigin.sx + 2.6 * sc, exOrigin.sy);
      ctx.closePath();
      ctx.fill();
    });
  }

  // 10. Upper 3D Superstructure (Main Battle Tank Turret / Hellfire Boiler / Militech Riot Cabin)
  if (isTank) {
    // Multi-facet sloped armored turret with reactive armor blocks & specular sheen
    const turHw = bodyHw * 0.64;
    const turHl = hl * 0.48;
    draw3DBoxPart(ctx, cx, cy + 2, turHw, turHl, bodyZTop, bodyZTop + 14.5, {
      topFront: '#92ad86',
      topMid: '#687e5e',
      topRear: '#43543c',
      rearTop: '#566b4e',
      rearBot: '#212d1d',
      sideTop: '#41533a',
      sideBot: '#1d2719',
      ink: 'rgba(8, 12, 10, 0.78)',
      edgeHi: 'rgba(206, 232, 192, 0.72)',
    }, { strokeW: 0.95, topTaperW: 0.78, topTaperL: 0.84 });

    // Commander's circular cupola hatch + glowing cyan optic rangefinder
    const cupP = projectStreet(cx - turHw * 0.22, cy + 2, bodyZTop + 15.2);
    ctx.fillStyle = '#364532';
    ctx.strokeStyle = 'rgba(184, 214, 170, 0.55)';
    ctx.lineWidth = Math.max(0.7, 1.0 * sc);
    ctx.beginPath();
    drawEllipse(ctx, cupP.sx, cupP.sy, 4.4 * sc, 2.4 * sc);
    ctx.fill();
    ctx.stroke();

    const optP = projectStreet(cx + turHw * 0.28, cy - 1, bodyZTop + 15.4);
    drawGlowSprite(ctx, optP.sx, optP.sy, 6.5 * sc, '#38f2ff', 0.75 * fogFade);
    ctx.fillStyle = '#b4fbff';
    ctx.beginPath();
    drawEllipse(ctx, optP.sx, optP.sy, 2.8 * sc, 1.4 * sc);
    ctx.fill();

    // Heavy Tapered 3D Electromagnetic Rail-Cannon Barrel + Slotted Muzzle Brake!
    const blastCycle = reduced ? 0.15 : ((t * 1.45 + (seed % 7) * 0.13) % 1);
    const firingPulse = blastCycle < 0.22 ? Math.pow(1 - blastCycle / 0.22, 1.8) : 0;
    const recoil = firingPulse * 4.5;
    const muzzleY = Math.max(CAMERA_3D.worldMinY + 2, cy - hl * 1.78 + recoil);
    const bRearL = projectStreet(cx - 4.2, cy - turHl * 0.4 + recoil, bodyZTop + 8);
    const bRearR = projectStreet(cx + 4.2, cy - turHl * 0.4 + recoil, bodyZTop + 8);
    const bTipL = projectStreet(cx - 2.4, muzzleY, bodyZTop + 10.5);
    const bTipR = projectStreet(cx + 2.4, muzzleY, bodyZTop + 10.5);
    const barrelG = ctx.createLinearGradient(bRearL.sx, bRearL.sy, bRearR.sx, bRearR.sy);
    barrelG.addColorStop(0, '#364432');
    barrelG.addColorStop(0.45, '#9ab290');
    barrelG.addColorStop(1, '#2a3626');
    polyPath(ctx, [bRearL, bTipL, bTipR, bRearR]);
    ctx.fillStyle = barrelG;
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 12, 10, 0.78)';
    ctx.lineWidth = Math.max(0.7, 1.0 * sc);
    ctx.stroke();

    // Slotted heavy muzzle brake collar
    const mbP = projectStreet(cx, muzzleY, bodyZTop + 10.5);
    ctx.fillStyle = '#2d3a2a';
    ctx.fillRect(mbP.sx - 3.6 * mbP.scale, mbP.sy - 1.8 * mbP.scale, 7.2 * mbP.scale, 3.6 * mbP.scale);

    // Glowing railgun accelerator coils + dramatic Turret Blast Flash!
    withAdditive(ctx, () => {
      const bMidRear = projectStreet(cx, cy - turHl * 0.4 + recoil, bodyZTop + 9.2);
      const bMidTip = projectStreet(cx, muzzleY, bodyZTop + 11.2);
      ctx.strokeStyle = firingPulse > 0.2 ? '#fff4b4' : '#7ef4ff';
      ctx.lineWidth = Math.max(0.9, (1.4 + firingPulse * 1.4) * sc);
      ctx.beginPath();
      ctx.moveTo(bMidRear.sx, bMidRear.sy);
      ctx.lineTo(bMidTip.sx, bMidTip.sy);
      ctx.stroke();
    });

    if (firingPulse > 0.06) {
      // Incandescent turret muzzle blast flash + anamorphic flare + shockwave ring!
      const fSc = mbP.scale;
      drawGlowSprite(ctx, mbP.sx, mbP.sy, (24 + firingPulse * 16) * fSc, '#ffae38', firingPulse * 0.92 * fogFade);
      drawGlowSprite(ctx, mbP.sx, mbP.sy, (11 + firingPulse * 8) * fSc, '#ffffff', firingPulse * 0.95 * fogFade);
      drawAnamorphicFlare(ctx, mbP.sx, mbP.sy, (32 * firingPulse + 8) * fSc, 2.6 * fSc, '#ffba48', firingPulse * 0.85, '#7cf4ff');
      withAdditive(ctx, () => {
        ctx.strokeStyle = `rgba(255, 240, 176, ${(firingPulse * 0.82).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.0, 2.0 * fSc);
        ctx.beginPath();
        drawEllipse(ctx, mbP.sx, mbP.sy, (10 + (1 - firingPulse) * 14) * fSc, (5 + (1 - firingPulse) * 7) * fSc);
        ctx.stroke();
      });
    }
  } else if (isTrain) {
    // Roaring Hellfire Armored Locomotive Boiler + Glowing Firebox + Heavy Smoke Plumes!
    draw3DBoxPart(ctx, cx, cy - 2, bodyHw * 0.72, hl * 0.68, bodyZTop, bodyZTop + 14.5, {
      topFront: '#882e1e',
      topMid: '#4c1814',
      topRear: '#260b0c',
      rearTop: '#641e18',
      rearBot: '#1d080a',
      sideTop: '#461514',
      sideBot: '#1a0709',
      ink: 'rgba(8, 6, 8, 0.84)',
      edgeHi: 'rgba(255, 198, 92, 0.82)',
    }, { strokeW: 1.0, topTaperW: 0.82, topTaperL: 0.90 });

    // Glowing incandescent furnace reactor core vents across roof boiler
    for (let g = 0; g < 3; g++) {
      const gp = projectStreet(cx, cy - hl * 0.34 + g * 12.5, bodyZTop + 15);
      drawGlowSprite(ctx, gp.sx, gp.sy, 13 * gp.scale, '#ff7e22', 0.64 * fogFade);
      withAdditive(ctx, () => {
        ctx.fillStyle = 'rgba(255, 238, 132, 0.94)';
        ctx.beginPath();
        drawEllipse(ctx, gp.sx, gp.sy, 6.4 * gp.scale, 2.2 * gp.scale);
        ctx.fill();
      });
    }

    // Twin armored exhaust stacks belching roaring backlit pyroclastic smoke plumes + organic flames!
    for (const side of [-1, 1]) {
      const stackBase = projectStreet(cx + side * (bodyHw * 0.54), cy + hl * 0.08, bodyZTop + 13);
      const stackTop = projectStreet(cx + side * (bodyHw * 0.54), cy + hl * 0.08, bodyZTop + 19);
      ctx.strokeStyle = '#1e1214';
      ctx.lineWidth = Math.max(2.6, 5.2 * sc);
      ctx.beginPath();
      ctx.moveTo(stackBase.sx, stackBase.sy);
      ctx.lineTo(stackTop.sx, stackTop.sy);
      ctx.stroke();

      // Billowing fire-lit locomotive smoke trailing backward along travel path
      for (let s = 0; s < 4; s++) {
        const ph = reduced ? (s * 0.25) : ((t * (1.2 + s * 0.12) + s * 0.25 + (side > 0 ? 0.4 : 0)) % 1);
        const sp = projectStreet(cx + side * (bodyHw * 0.54 + ph * 8), cy + hl * 0.08 + ph * 34, bodyZTop + 21 + ph * 26);
        const sr = (6.5 + ph * 11) * sp.scale;
        const sa = Math.sin(ph * Math.PI) * 0.72 * fogFade;
        drawBacklitSmokePuff(ctx, sp.sx, sp.sy, sr * 1.15, sr * 0.85, sa, '#ff862c', sa * 0.75 * (1 - ph * 0.65), seed + s * 29 + side * 7);
      }

      // Roaring asymmetric flame jet erupting from chimney mouth
      drawOrganicFlameRibbon(ctx, stackTop.sx, stackTop.sy, 3.8 * stackTop.scale, 15 * stackTop.scale, t + side, reduced, false, 0.92 * fogFade, seed + (side > 0 ? 71 : 37));
      drawGlowSprite(ctx, stackTop.sx, stackTop.sy - 3 * sc, 11 * sc, '#ff7e20', 0.65 * fogFade);
    }
  } else {
    // Militech / NCPD Cyberpunk Armored Riot APC — Sloped Beveled Cabin + Reflective Armored Windshield + Strobing Lightbar!
    const cabHw = bodyHw * 0.78;
    const cabHl = hl * 0.54;
    const cab = draw3DBoxPart(ctx, cx, cy + 2, cabHw, cabHl, bodyZTop, bodyZTop + 11.5, {
      topFront: '#7d9fb6',
      topMid: '#4c677b',
      topRear: '#2b3e4c',
      rearTop: '#3e5668',
      rearBot: '#18242e',
      sideTop: '#304454',
      sideBot: '#141f28',
      ink: 'rgba(6, 10, 16, 0.76)',
      edgeHi: 'rgba(138, 240, 255, 0.78)',
    }, { strokeW: 0.9, topTaperW: 0.76, topTaperL: 0.82 });

    // Armored ballistic rear/top windshield glass with sky/neon reflection glint!
    const winTL = projectStreet(cx - cabHw * 0.62, cy + 2 + cabHl * 0.84, bodyZTop + 10.0);
    const winTR = projectStreet(cx + cabHw * 0.62, cy + 2 + cabHl * 0.84, bodyZTop + 10.0);
    const winBR = projectStreet(cx + cabHw * 0.74, cy + 2 + cabHl * 0.96, bodyZTop + 3.8);
    const winBL = projectStreet(cx - cabHw * 0.74, cy + 2 + cabHl * 0.96, bodyZTop + 3.8);
    const glassG = ctx.createLinearGradient(winTL.sx, winTL.sy, winBR.sx, winBR.sy);
    glassG.addColorStop(0.00, '#102436');
    glassG.addColorStop(0.42, '#2d6888');
    glassG.addColorStop(0.55, '#86ecff');
    glassG.addColorStop(0.68, '#1a3850');
    glassG.addColorStop(1.00, '#0a1420');
    polyPath(ctx, [winTL, winTR, winBR, winBL]);
    ctx.fillStyle = glassG;
    ctx.fill();
    ctx.strokeStyle = 'rgba(130, 238, 255, 0.55)';
    ctx.lineWidth = Math.max(0.7, 1.0 * sc);
    ctx.stroke();

    // Forward windshield specular reflection strip peeking across roof brow
    const fWinL = projectStreet(cx - cabHw * 0.56, cy + 2 - cabHl * 0.84, bodyZTop + 10.8);
    const fWinR = projectStreet(cx + cabHw * 0.56, cy + 2 - cabHl * 0.84, bodyZTop + 10.8);
    ctx.strokeStyle = 'rgba(182, 246, 255, 0.62)';
    ctx.lineWidth = Math.max(0.9, 1.6 * sc);
    ctx.beginPath();
    ctx.moveTo(fWinL.sx, fWinL.sy);
    ctx.lineTo(fWinR.sx, fWinR.sy);
    ctx.stroke();

    // Tactical roof lightbar housing + high-intensity volumetric NCPD red/blue strobes!
    const barL = projectStreet(cx - cabHw * 0.44, cy - 1, bodyZTop + 12.6);
    const barR = projectStreet(cx + cabHw * 0.44, cy - 1, bodyZTop + 12.6);
    ctx.strokeStyle = '#121a24';
    ctx.lineWidth = Math.max(2.0, 3.4 * sc);
    ctx.beginPath();
    ctx.moveTo(barL.sx, barL.sy);
    ctx.lineTo(barR.sx, barR.sy);
    ctx.stroke();

    const leftCol = strobe === 0 ? '#ff2452' : '#2eeeff';
    const rightCol = strobe === 0 ? '#2eeeff' : '#ff2452';
    drawGlowSprite(ctx, barL.sx, barL.sy, 14 * sc, leftCol, 0.92 * fogFade);
    drawGlowSprite(ctx, barR.sx, barR.sy, 14 * sc, rightCol, 0.92 * fogFade);
    drawAnamorphicFlare(ctx, barL.sx, barL.sy, 16 * sc, 1.6 * sc, leftCol, 0.72 * fogFade, leftCol);
    drawAnamorphicFlare(ctx, barR.sx, barR.sy, 16 * sc, 1.6 * sc, rightCol, 0.72 * fogFade, rightCol);
    void cab;
  }

  void hull;
}

const GROUND_HAZARD_KINDS = new Set([
  'fuel_fire', 'thermo_fire', 'ice_storm', 'electro_field',
  'wall_fire_moat', 'frag_mine', 'electric_fence', 'airstrike_marker',
  'armored_car', 'heavy_tank', 'scorched_train',
]);

const VEHICLE_HAZARD_KINDS = new Set([
  'armored_car', 'heavy_tank', 'scorched_train',
]);

const OVERHEAD_HAZARD_KINDS = new Set([
  'high_energy_ray', 'high_energy_wave', 'guided_laser',
  'cyclone', 'fire_cyclone', 'frost_cyclone',
  'airstrike_blast', 'nuke_blast', 'drone', 'repair_drone',
]);

/**
 * Renders 3D-projected ground-level hazards (`run.hazards`) underneath ground enemies.
 * Flat surface pools/moats/markers draw first, then 3D armored vehicles sorted back-to-front.
 */
export function drawHazardsGround(ctx, hazards, time = 0, reduced = false) {
  if (!ctx || !Array.isArray(hazards) || hazards.length === 0) return;
  const rich = isRich(ctx);
  ctx.save();
  try {
    // Non-mutating depth-sorted pass: surface pools first, then 3D vehicles back-to-front
    const flatIndices = [];
    const vehicleIndices = [];
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      if (!h || !GROUND_HAZARD_KINDS.has(h.kind)) continue;
      if (VEHICLE_HAZARD_KINDS.has(h.kind)) vehicleIndices.push(i);
      else flatIndices.push(i);
    }
    if (flatIndices.length > 1) {
      flatIndices.sort((a, b) => (finite(hazards[a].y) ?? 0) - (finite(hazards[b].y) ?? 0));
    }
    if (vehicleIndices.length > 1) {
      vehicleIndices.sort((a, b) => (finite(hazards[a].y) ?? 0) - (finite(hazards[b].y) ?? 0));
    }

    const ordered = flatIndices.concat(vehicleIndices);
    for (let idx = 0; idx < ordered.length; idx++) {
      const i = ordered[idx];
      const h = hazards[i];
      const x = finite(h.x) ?? ARENA.width / 2;
      const y = finite(h.y) ?? ARENA.fenceY - 24;
      const fadeAmt = clamp(hazardRatio(h) * 2.5, 0.25, 1);
      const seed = hashString(String(h.id || i));

      if (!rich) {
        const r = finite(h.radius) || 24;
        ctx.fillStyle = h.kind.includes('ice') ? '#78eeff' : h.kind.includes('elec') ? '#ffe85c' : '#ff6824';
        ctx.fillRect?.(Math.round(x - r), Math.round(y - r), Math.round(r * 2), Math.round(r * 2));
        continue;
      }

      ctx.save();
      if (h.kind === 'fuel_fire' || h.kind === 'thermo_fire') {
        const r = clamp(finite(h.radius) || 60, 14, 140);
        drawFirePool3D(ctx, x, y, r, fadeAmt*(h.vfxWeight??1), h.evolved === true, time, reduced, seed);
      } else if (h.kind === 'ice_storm') {
        const r = clamp(finite(h.radius) || 64, 16, 150);
        drawIceStormZone3D(ctx, x, y, r, fadeAmt, h.evolved === true, time, reduced, seed);
      } else if (h.kind === 'electro_field') {
        const r = clamp(finite(h.radius) || 44, 14, 120);
        drawElectroField3D(ctx, x, y, r, fadeAmt, time, reduced, seed);
      } else if (h.kind === 'wall_fire_moat') {
        drawWallFireMoat3D(ctx, h, fadeAmt, time, reduced);
      } else if (h.kind === 'frag_mine') {
        const trigR = clamp(finite(h.radius) || 34, 14, 80);
        drawFragMine3D(ctx, x, y, trigR, time, reduced, seed);
      } else if (h.kind === 'electric_fence') {
        drawElectricFence3D(ctx, h, fadeAmt, time, reduced);
      } else if (h.kind === 'airstrike_marker') {
        const r = clamp(finite(h.radius) || 64, 20, 120);
        drawAirstrikeMarker3D(ctx, x, y, r, hazardRatio(h), h.evolved === true || h.tacticalNuke === true, time, reduced);
      } else if (VEHICLE_HAZARD_KINDS.has(h.kind)) {
        drawVehicleHazard3D(ctx, h, time, reduced);
      }
      ctx.restore();
    }
  } finally {
    ctx.restore();
  }
}

// =========================================================================
// PART 2: 3D OVERHEAD HAZARDS & SUPER-WEAPONS (`drawHazardsOverhead`)
// =========================================================================

function drawHighEnergyRay3D(ctx, h, fadeAmt, time, reduced, idx) {
  const x = finite(h.x) ?? (ARENA.width * 0.5);
  const isWave = h.kind === 'high_energy_wave' || h.evolved === true;
  const rawW = clamp(finite(h.width) || (isWave ? 120 : 28), 16, ARENA.width);
  const t = reduced ? 0 : time;
  const pulse = reduced ? 1 : (0.88 + 0.12 * Math.sin(t * 44 + idx));
  const halfW = rawW * 0.5 * (0.62 + 0.38 * fadeAmt) * pulse;
  const seed = hashString(String(h.id || idx)) + 31;

  const yA = finite(h.y);
  const yB = finite(h.ty);
  let farY = yA != null && yB != null ? Math.min(yA, yB) : 0;
  let nearY = yA != null && yB != null ? Math.max(yA, yB) : (yB ?? yA ?? (ARENA.fenceY - 6));
  if (nearY - farY < 16) {
    farY = 0;
    nearY = ARENA.fenceY - 6;
  }
  farY = clamp(farY, CAMERA_3D.worldMinY + 4, ARENA.fenceY - 20);
  nearY = clamp(nearY, farY + 12, ARENA.fenceY);

  const wxL = rawW >= ARENA.width * 0.88 ? 4 : clamp(x - halfW, 4, ARENA.width - 12);
  const wxR = rawW >= ARENA.width * 0.88 ? ARENA.width - 4 : clamp(x + halfW, wxL + 8, ARENA.width - 4);
  const wxC = (wxL + wxR) * 0.5;
  const effHalf = (wxR - wxL) * 0.5;

  // Perspective corners on the street plane & elevated plasma corridor
  const gFarL = projectPoint(wxL, farY, 0);
  const gFarR = projectPoint(wxR, farY, 0);
  const gNearL = projectPoint(wxL, nearY, 0);
  const gNearR = projectPoint(wxR, nearY, 0);

  const bFarL = projectPoint(wxL, farY, 18);
  const bFarR = projectPoint(wxR, farY, 18);
  const bNearL = projectPoint(wxL, nearY, 24);
  const bNearR = projectPoint(wxR, nearY, 24);

  const coreFarL = projectPoint(wxC - effHalf * 0.22, farY, 14);
  const coreFarR = projectPoint(wxC + effHalf * 0.22, farY, 14);
  const coreNearL = projectPoint(wxC - effHalf * 0.22, nearY, 18);
  const coreNearR = projectPoint(wxC + effHalf * 0.22, nearY, 18);

  const outerHex = isWave ? '#8856ff' : '#28ecd8';
  const midHex = isWave ? '#5ceeff' : '#6effe2';

  // 1. Feathered Ground-Burn Asphalt Trail stopping cleanly ahead of emitter origin (ZERO protruding dark box!)
  const scorchNearY = Math.max(farY + 8, nearY - 24);
  const scorchFarL = projectPoint(wxC - effHalf * 0.62, farY, 0);
  const scorchFarR = projectPoint(wxC + effHalf * 0.62, farY, 0);
  const scorchNearL = projectPoint(wxC - effHalf * 0.62, scorchNearY, 0);
  const scorchNearR = projectPoint(wxC + effHalf * 0.62, scorchNearY, 0);
  const scorchG = ctx.createLinearGradient(0, scorchFarL.sy, 0, scorchNearL.sy);
  scorchG.addColorStop(0.00, 'rgba(6, 5, 10, 0)');
  scorchG.addColorStop(0.14, `rgba(6, 5, 10, ${(0.44 * fadeAmt).toFixed(3)})`);
  scorchG.addColorStop(0.76, `rgba(6, 5, 10, ${(0.42 * fadeAmt).toFixed(3)})`);
  scorchG.addColorStop(1.00, 'rgba(6, 5, 10, 0)');
  ctx.fillStyle = scorchG;
  polyPath(ctx, [scorchFarL, scorchFarR, scorchNearR, scorchNearL]);
  ctx.fill();

  // Wet-asphalt rippled reflections bleeding down the road beneath the plasma channel
  const midBurnP = projectPoint(wxC, (farY + scorchNearY) * 0.5, 0);
  drawWetStreak(ctx, midBurnP.sx, gFarL.sy, Math.max(14, (gNearR.sx - gNearL.sx) * 0.85), Math.max(24, scorchNearL.sy - gFarL.sy), midHex, 0.42 * fadeAmt, t, reduced);

  // 2. Rising Translucent Steam Boiling Off the Wet Asphalt along the scorched corridor!
  const steamCount = reduced ? 4 : 8;
  for (let s = 0; s < steamCount; s++) {
    const ph = reduced ? (s / steamCount) : ((t * (1.1 + (s % 3) * 0.25) + s * 0.17) % 1);
    const wy = farY + (scorchNearY - farY) * ((s + 0.5) / steamCount);
    const side = s % 2 === 0 ? -1 : 1;
    const sp = projectPoint(wxC + side * effHalf * (0.42 + ph * 0.32), wy, 2 + ph * 26);
    const sr = safeR((6 + ph * 11) * sp.scale, 3);
    const sa = Math.sin(ph * Math.PI) * 0.26 * fadeAmt;
    const sg = ctx.createRadialGradient(sp.sx, sp.sy, sr * 0.1, sp.sx, sp.sy, sr);
    sg.addColorStop(0, `rgba(218, 248, 255, ${sa.toFixed(3)})`);
    sg.addColorStop(0.55, rgba(midHex, sa * 0.48));
    sg.addColorStop(1, 'rgba(120, 224, 255, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, sr * 1.25, sr * 0.78);
    ctx.fill();
  }

  const nearFlare = projectPoint(wxC, nearY, 18);
  const farFlare = projectPoint(wxC, farY, 12);

  withAdditive(ctx, () => {
    // Feathered molten ground-burn seam fading smoothly before emitter origin
    const scarFar = projectPoint(wxC, farY, 0);
    const scarNear = projectPoint(wxC, scorchNearY, 0);
    const scarG = ctx.createLinearGradient(scarFar.sx, scarFar.sy, scarNear.sx, scarNear.sy);
    scarG.addColorStop(0.00, 'rgba(255, 168, 72, 0)');
    scarG.addColorStop(0.18, `rgba(255, 168, 72, ${(0.48 * fadeAmt).toFixed(3)})`);
    scarG.addColorStop(0.78, `rgba(255, 168, 72, ${(0.42 * fadeAmt).toFixed(3)})`);
    scarG.addColorStop(1.00, 'rgba(255, 168, 72, 0)');
    ctx.strokeStyle = scarG;
    ctx.lineWidth = Math.max(2.0, Math.min(8, effHalf * 0.24) * scarNear.scale);
    ctx.beginPath();
    ctx.moveTo(scarFar.sx, scarFar.sy);
    ctx.lineTo(scarNear.sx, scarNear.sy);
    ctx.stroke();

    // 3. Optical Chromatic Edge-Fringing (subtle cyan left-shift + magenta right-shift outer bloom!)
    const shift = Math.max(2.2, Math.min(8, effHalf * 0.14));
    const cFarL = projectPoint(wxL - shift, farY, 16);
    const cFarR = projectPoint(wxC + effHalf * 0.3, farY, 16);
    const cNearL = projectPoint(wxL - shift, nearY, 22);
    const cNearR = projectPoint(wxC + effHalf * 0.3, nearY, 22);
    const cyanFringe = ctx.createLinearGradient(cNearL.sx, cNearL.sy, cNearR.sx, cNearR.sy);
    cyanFringe.addColorStop(0, 'rgba(42, 242, 255, 0)');
    cyanFringe.addColorStop(0.35, `rgba(42, 242, 255, ${(0.44 * fadeAmt).toFixed(3)})`);
    cyanFringe.addColorStop(1, 'rgba(42, 242, 255, 0)');
    ctx.fillStyle = cyanFringe;
    polyPath(ctx, [cFarL, cFarR, cNearR, nearFlare, cNearL]);
    ctx.fill();

    const mFarL = projectPoint(wxC - effHalf * 0.3, farY, 16);
    const mFarR = projectPoint(wxR + shift, farY, 16);
    const mNearL = projectPoint(wxC - effHalf * 0.3, nearY, 22);
    const mNearR = projectPoint(wxR + shift, nearY, 22);
    const magFringe = ctx.createLinearGradient(mNearL.sx, mNearL.sy, mNearR.sx, mNearR.sy);
    magFringe.addColorStop(0, 'rgba(255, 58, 224, 0)');
    magFringe.addColorStop(0.65, `rgba(255, 58, 224, ${(0.40 * fadeAmt).toFixed(3)})`);
    magFringe.addColorStop(1, 'rgba(255, 58, 224, 0)');
    ctx.fillStyle = magFringe;
    polyPath(ctx, [mFarL, mFarR, mNearR, nearFlare, mNearL]);
    ctx.fill();

    // 4. Primary Volumetric Plasma Corridor + Searing White-Hot Core tapering smoothly into emitter apex!
    const bGrad = ctx.createLinearGradient(bNearL.sx, bNearL.sy, bNearR.sx, bNearR.sy);
    bGrad.addColorStop(0.00, rgba(outerHex, 0));
    bGrad.addColorStop(0.20, rgba(outerHex, 0.56 * fadeAmt));
    bGrad.addColorStop(0.42, rgba(midHex, 0.88 * fadeAmt));
    bGrad.addColorStop(0.50, `rgba(255, 255, 255, ${(0.98 * fadeAmt).toFixed(3)})`);
    bGrad.addColorStop(0.58, rgba(midHex, 0.88 * fadeAmt));
    bGrad.addColorStop(0.80, rgba(outerHex, 0.56 * fadeAmt));
    bGrad.addColorStop(1.00, rgba(outerHex, 0));
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.moveTo(bFarL.sx, bFarL.sy);
    ctx.lineTo(bFarR.sx, bFarR.sy);
    ctx.lineTo(bNearR.sx, bNearR.sy);
    ctx.quadraticCurveTo(nearFlare.sx, nearFlare.sy + 9 * nearFlare.scale, bNearL.sx, bNearL.sy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = `rgba(255, 255, 255, ${(0.95 * fadeAmt).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(coreFarL.sx, coreFarL.sy);
    ctx.lineTo(coreFarR.sx, coreFarR.sy);
    ctx.lineTo(coreNearR.sx, coreNearR.sy);
    ctx.quadraticCurveTo(nearFlare.sx, nearFlare.sy + 6 * nearFlare.scale, coreNearL.sx, coreNearL.sy);
    ctx.closePath();
    ctx.fill();

    // 5. Traveling Plasma Shock-Rings & Dancing Ionization Sparks along Beam Edges!
    if (!reduced) {
      const count = 5;
      for (let k = 0; k < count; k++) {
        const phase = ((t * 2.4 + k / count + idx * 0.17) % 1);
        const wy = nearY - phase * (nearY - farY);
        const sp = projectSpan(wxC, wy, effHalf * 0.88, effHalf * 0.34, 16);
        ctx.strokeStyle = `rgba(220, 255, 252, ${(Math.sin(phase * Math.PI) * 0.84 * fadeAmt).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.0, 2.0 * sp.scale);
        ctx.beginPath();
        drawEllipse(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
        ctx.stroke();
      }

      // Snapping ionization lightning tendrils hugging the plasma corridor
      ctx.lineCap = 'round';
      for (let k = 0; k < 6; k++) {
        const ph = ((t * 3.2 + k * 0.167) % 1);
        const wy = nearY - ph * (nearY - farY);
        const side = k % 2 === 0 ? -1 : 1;
        const p0 = projectPoint(wxC + side * effHalf * 0.45, wy, 14);
        const p1 = projectPoint(wxC + side * effHalf * (0.85 + rand01(seed + k * 19 + Math.floor(t * 20)) * 0.55), wy - 14, 18 + (k % 3) * 5);
        const p2 = projectPoint(wxC + side * effHalf * 0.95, wy - 28, 8);
        const ea = Math.sin(ph * Math.PI) * 0.88 * fadeAmt;
        ctx.strokeStyle = k % 2 === 0 ? `rgba(116, 250, 255, ${ea.toFixed(3)})` : `rgba(255, 134, 246, ${ea.toFixed(3)})`;
        ctx.lineWidth = Math.max(0.85, 1.45 * p0.scale);
        ctx.beginPath();
        ctx.moveTo(p0.sx, p0.sy);
        ctx.lineTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.stroke();
      }
    }

    // 6. Smooth Radial Plasma Discharge Bloom capping the emitter origin (ZERO hard square cutoff!)
    const capR = safeR(Math.max(18, effHalf * 1.45) * nearFlare.scale, 14);
    const capG = ctx.createRadialGradient(nearFlare.sx, nearFlare.sy, 1, nearFlare.sx, nearFlare.sy, capR);
    capG.addColorStop(0.00, `rgba(255, 255, 255, ${(0.98 * fadeAmt).toFixed(3)})`);
    capG.addColorStop(0.28, rgba(midHex, 0.84 * fadeAmt));
    capG.addColorStop(0.62, rgba(outerHex, 0.36 * fadeAmt));
    capG.addColorStop(1.00, rgba(outerHex, 0));
    ctx.fillStyle = capG;
    ctx.beginPath();
    drawEllipse(ctx, nearFlare.sx, nearFlare.sy, capR * 1.15, capR * 0.78);
    ctx.fill();
  });

  // Optical Emitter & Far Impact Flares with Anamorphic Streaks
  const nfR = safeR(Math.min(88, Math.max(20, effHalf * 1.35) * nearFlare.scale), 16);
  drawGlowSprite(ctx, nearFlare.sx, nearFlare.sy, nfR, midHex, 0.86 * fadeAmt);
  drawAnamorphicFlare(ctx, nearFlare.sx, nearFlare.sy, nfR * 1.55, Math.max(2.0, 3.0 * nearFlare.scale), midHex, 0.82 * fadeAmt, '#ff54e0');

  const ffR = safeR(Math.min(64, effHalf * 1.05 * farFlare.scale), 10);
  drawGlowSprite(ctx, farFlare.sx, farFlare.sy, ffR, midHex, 0.76 * fadeAmt);
  drawAnamorphicFlare(ctx, farFlare.sx, farFlare.sy, ffR * 1.35, Math.max(1.6, 2.2 * farFlare.scale), '#ffffff', 0.68 * fadeAmt, outerHex);
}

function drawGuidedLaser3D(ctx, h, fadeAmt, time, reduced, idx) {
  const tx = finite(h.tx) ?? finite(h.x) ?? (ARENA.width * 0.5);
  const ty = finite(h.ty) ?? finite(h.y) ?? 220;
  const r = clamp(finite(h.radius) || 24, 14, 52);
  const t = reduced ? 0 : time;
  const pulse = reduced ? 1 : (0.86 + 0.14 * Math.sin(t * 34 + idx));
  const evolved = h.evolved === true;

  const gp = projectPoint(tx, ty, 0);
  const sp = projectSpan(tx, ty, r, r, 0);
  const sc = gp.scale;
  const skyX = gp.sx + (gp.sx - CAMERA_3D.vanishX) * 0.12;
  const skyY = -20;
  const beamW = (evolved ? 16 : 11) * sc * pulse;

  // 1. Charred Asphalt Ground-Burn Crater + Wet-Asphalt Rippled Specular Reflection
  traceNoiseEllipse(ctx, gp.sx, gp.sy + 1 * sc, sp.rx * 0.92, sp.ry * 0.92, 14, 0.14, idx * 37 + 9);
  ctx.fillStyle = `rgba(8, 4, 12, ${(0.64 * fadeAmt).toFixed(3)})`;
  ctx.fill();
  drawWetSheen(ctx, gp.sx, gp.sy, sp.rx * 1.38, sp.ry * 1.34, '#ff68f8', '#58e8ff', 0.64 * fadeAmt, t, reduced);

  // 2. Rising Boiling Wet-Asphalt Steam Plumes around focal burn point!
  const steamN = reduced ? 3 : 6;
  for (let s = 0; s < steamN; s++) {
    const ph = reduced ? (s / steamN) : ((t * (1.25 + (s % 3) * 0.25) + s * 0.21 + idx * 0.1) % 1);
    const a = s * 1.08 + idx;
    const dist = (0.35 + ph * 0.85) * sp.rx;
    const sx = gp.sx + Math.cos(a) * dist;
    const sy = gp.sy + Math.sin(a) * dist * 0.45 - ph * 28 * sc;
    const sr = safeR((5.5 + ph * 9.5) * sc, 2.5);
    const sa = Math.sin(ph * Math.PI) * 0.28 * fadeAmt;
    const sg = ctx.createRadialGradient(sx, sy, sr * 0.1, sx, sy, sr);
    sg.addColorStop(0, `rgba(242, 232, 255, ${sa.toFixed(3)})`);
    sg.addColorStop(0.6, `rgba(148, 224, 255, ${(sa * 0.45).toFixed(3)})`);
    sg.addColorStop(1, 'rgba(148, 96, 255, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    drawEllipse(ctx, sx, sy, sr * 1.2, sr * 0.78);
    ctx.fill();
  }

  withAdditive(ctx, () => {
    // 3. Incandescent Ground Burn Pool + Molten Impact Ripples
    const burn = ctx.createRadialGradient(gp.sx, gp.sy, 1, gp.sx, gp.sy, safeR(sp.rx * 1.32, 6));
    burn.addColorStop(0.00, `rgba(255, 255, 255, ${(0.98 * fadeAmt).toFixed(3)})`);
    burn.addColorStop(0.28, `rgba(255, 168, 255, ${(0.80 * fadeAmt).toFixed(3)})`);
    burn.addColorStop(0.62, `rgba(176, 52, 255, ${(0.44 * fadeAmt).toFixed(3)})`);
    burn.addColorStop(1.00, 'rgba(96, 16, 220, 0)');
    ctx.fillStyle = burn;
    ctx.beginPath();
    drawEllipse(ctx, gp.sx, gp.sy, sp.rx * 1.32, sp.ry * 1.32);
    ctx.fill();

    // Expanding ground shock rings
    const ringPhase = reduced ? 0.5 : ((t * 2.8 + idx * 0.3) % 1);
    ctx.strokeStyle = `rgba(244, 172, 255, ${((1 - ringPhase) * 0.85 * fadeAmt).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.0, 1.9 * sc);
    ctx.beginPath();
    drawEllipse(ctx, gp.sx, gp.sy, sp.rx * (0.4 + ringPhase * 1.25), sp.ry * (0.4 + ringPhase * 1.25));
    ctx.stroke();

    // Counter-rotating Cyberpunk orbital lock-on reticle flat on street plane
    const spin = t * 4.2;
    ctx.strokeStyle = `rgba(255, 134, 248, ${(0.90 * fadeAmt).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.1, 1.8 * sc);
    for (let k = 0; k < 4; k++) {
      const a = spin + (k * Math.PI) / 2;
      ctx.beginPath();
      drawEllipse(ctx, gp.sx, gp.sy, sp.rx * 1.04, sp.ry * 1.04, 0, a, a + 0.85);
      ctx.stroke();
    }
    ctx.strokeStyle = `rgba(98, 246, 255, ${(0.72 * fadeAmt).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.85, 1.25 * sc);
    for (let k = 0; k < 3; k++) {
      const a = -spin * 1.4 + (k * Math.PI * 2) / 3;
      ctx.beginPath();
      drawEllipse(ctx, gp.sx, gp.sy, sp.rx * 0.72, sp.ry * 0.72, 0, a, a + 1.0);
      ctx.stroke();
    }

    // 4. Orbital Sky-to-Ground Beam with Optical Chromatic Edge-Fringing (Cyan/Magenta split!)
    const dx = gp.sx - skyX;
    const dy = gp.sy - skyY;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    const drawBeamLayer = (halfWidth, offset, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(skyX + nx * (offset + halfWidth * 0.72), skyY + ny * (offset + halfWidth * 0.72));
      ctx.lineTo(gp.sx + nx * (offset + halfWidth), gp.sy + ny * (offset + halfWidth));
      ctx.lineTo(gp.sx + nx * (offset - halfWidth), gp.sy + ny * (offset - halfWidth));
      ctx.lineTo(skyX + nx * (offset - halfWidth * 0.72), skyY + ny * (offset - halfWidth * 0.72));
      ctx.closePath();
      ctx.fill();
    };

    // Subtle left-cyan & right-magenta chromatic aberration optical fringes
    drawBeamLayer(beamW * 0.92, -beamW * 0.62, `rgba(48, 240, 255, ${(0.28 * fadeAmt).toFixed(3)})`);
    drawBeamLayer(beamW * 0.92, beamW * 0.62, `rgba(255, 48, 198, ${(0.28 * fadeAmt).toFixed(3)})`);
    drawBeamLayer(beamW * 1.45, 0, `rgba(176, 48, 255, ${(0.34 * fadeAmt).toFixed(3)})`);
    drawBeamLayer(beamW * 0.84, 0, `rgba(242, 124, 255, ${(0.72 * fadeAmt).toFixed(3)})`);
    drawBeamLayer(beamW * 0.30, 0, `rgba(255, 253, 255, ${(0.99 * fadeAmt).toFixed(3)})`);

    // Helical ionization ribbon + dancing sparks spraying & bouncing off the wet street!
    if (!reduced) {
      ctx.strokeStyle = `rgba(116, 246, 255, ${(0.80 * fadeAmt).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.95, 1.6 * sc);
      ctx.beginPath();
      const steps = 18;
      for (let s = 0; s <= steps; s++) {
        const frac = s / steps;
        const bx = skyX + dx * frac;
        const by = skyY + dy * frac;
        const wave = Math.sin(frac * 20 - t * 26 + idx) * beamW * 0.98;
        const px = bx + nx * wave;
        const py = by + ny * wave;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Dancing ionization sparks with velocity streaks + wet-road glints
      ctx.lineCap = 'round';
      for (let k = 0; k < 10; k++) {
        const ph = ((t * (2.4 + (k % 3) * 0.4) + k * 0.13 + idx * 0.2) % 1);
        const a = k * 0.72 + Math.sin(idx + k * 1.7) * 0.6;
        const dist = ph * (28 + (k % 4) * 11) * sc;
        const lift = Math.sin(ph * Math.PI) * (20 + (k % 3) * 10) * sc;
        const px = gp.sx + Math.cos(a) * dist;
        const py = gp.sy + Math.sin(a) * dist * 0.48 - lift;
        const prevDist = Math.max(0, dist - 5.5 * sc);
        const prevLift = Math.sin(Math.max(0, ph - 0.08) * Math.PI) * (20 + (k % 3) * 10) * sc;
        const ppx = gp.sx + Math.cos(a) * prevDist;
        const ppy = gp.sy + Math.sin(a) * prevDist * 0.48 - prevLift;
        const sa = (1 - ph) * fadeAmt;
        ctx.strokeStyle = k % 3 === 0 ? `rgba(110, 246, 255, ${sa.toFixed(3)})` : `rgba(255, 184, 255, ${sa.toFixed(3)})`;
        ctx.lineWidth = Math.max(0.8, 1.5 * sc * (1 - ph * 0.4));
        ctx.beginPath();
        ctx.moveTo(ppx, ppy);
        ctx.lineTo(px, py);
        ctx.stroke();
      }
    }
  });

  // 5. Blinding Anamorphic Focal Flare + Optical Bloom
  drawGlowSprite(ctx, gp.sx, gp.sy, sp.rx * 1.15, '#e86aff', 0.74 * fadeAmt);
  drawAnamorphicFlare(ctx, gp.sx, gp.sy, sp.rx * 1.85, Math.max(1.8, 2.8 * sc), '#ff7eff', 0.82 * fadeAmt, '#58f2ff');
}

function drawCyclone3D(ctx, h, fadeAmt, time, reduced, idx) {
  const x = finite(h.x) ?? (ARENA.width * 0.5);
  const y = finite(h.y) ?? 220;
  const r = clamp(finite(h.radius) || 52, 20, 118);
  const isFire = h.kind === 'fire_cyclone' || h.isFireTornado === true;
  const isFrost = h.kind === 'frost_cyclone' || h.frostCyclone === true;
  const isThunder = h.thunderCyclone === true;
  const t = reduced ? 0 : time;
  const spin = t * 8.4;
  const seed = hashString(String(h.id || idx)) + 71;

  const sp = projectSpan(x, y, r, r, 0);
  const sc = sp.scale;
  const atten = fadeAmt * (1 - sp.fog * 0.18);

  const mainHex = isFire ? '#ff7228' : isFrost ? '#64ecff' : '#44eeb4';
  const hiHex = isFire ? '#fff09c' : isFrost ? '#f0feff' : '#d6ffef';
  const dimHex = isFire ? '#9c200e' : isFrost ? '#165e9c' : '#105442';
  const darkCore = isFire ? '#240b0e' : isFrost ? '#0b1c2e' : '#0b181f';

  // 1. Ground Dust & Wet-Spray Vortex Swirling on the Street!
  ctx.fillStyle = `rgba(6, 10, 16, ${(0.56 * atten).toFixed(3)})`;
  ctx.beginPath();
  drawEllipse(ctx, sp.sx, sp.sy + 2 * sc, sp.rx * 0.92, sp.ry * 0.92);
  ctx.fill();
  drawWetSheen(ctx, sp.sx, sp.sy, sp.rx * 0.95, sp.ry * 0.95, mainHex, dimHex, 0.42 * atten, t, reduced);

  // Churning ground dust collar puffs
  for (let d = 0; d < 6; d++) {
    const a = (d / 6) * Math.PI * 2 + spin * 0.55;
    const dx = Math.cos(a) * sp.rx * 0.52;
    const dy = Math.sin(a) * sp.ry * 0.52;
    const dr = safeR(sp.rx * 0.28, 4);
    drawBacklitSmokePuff(ctx, sp.sx + dx, sp.sy + dy - 3 * sc, dr * 1.2, dr * 0.62, 0.54 * atten, mainHex, 0.32 * atten, seed + d * 19);
  }

  // 2. Back-half of 3D Orbiting Debris Chunks (drawn BEHIND the dark turbulent funnel!)
  const topZ = 108;
  const debris = [];
  const debrisCount = 16;
  for (let k = 0; k < debrisCount; k++) {
    const hFrac = reduced ? (k / debrisCount) : ((k / debrisCount + t * (0.38 + (k % 3) * 0.08)) % 1);
    const wz = 4 + hFrac * (topZ + 6);
    const tp = projectPoint(x, y, wz);
    const sway = reduced ? 0 : Math.sin(t * 4.8 + hFrac * 3.5 + idx) * (2.5 + hFrac * 8.5) * sc;
    const a = spin * (1.15 + (k % 3) * 0.22) + k * 1.37;
    const rad = sp.rx * (0.26 + Math.pow(hFrac, 0.85) * 0.94);
    const px = tp.sx + sway + Math.cos(a) * rad;
    const py = tp.sy + Math.sin(a) * rad * 0.34;
    const front = Math.sin(a) >= 0;
    debris.push({ px, py, front, k, hFrac, rot: a * 1.5, sz: (2.2 + (k % 3) * 1.0) * sc });
  }

  const paintDebrisChunk = (d) => {
    const da = (d.front ? 0.92 : 0.42) * atten;
    if (d.k % 3 === 0) {
      // Angular dark asphalt / concrete debris shard catching elemental rim light!
      ctx.save();
      ctx.translate(d.px, d.py);
      ctx.rotate(d.rot);
      ctx.fillStyle = d.front ? `rgba(26, 32, 42, ${da.toFixed(3)})` : `rgba(14, 18, 26, ${da.toFixed(3)})`;
      ctx.strokeStyle = rgba(mainHex, da * 0.88);
      ctx.lineWidth = Math.max(0.65, 0.95 * sc);
      ctx.beginPath();
      ctx.moveTo(-d.sz, -d.sz * 0.45);
      ctx.lineTo(d.sz * 0.85, -d.sz * 0.65);
      ctx.lineTo(d.sz * 1.05, d.sz * 0.4);
      ctx.lineTo(-d.sz * 0.55, d.sz * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else {
      withAdditive(ctx, () => {
        ctx.fillStyle = d.k % 2 === 0 ? rgba(hiHex, da) : rgba(mainHex, da * 0.88);
        ctx.beginPath();
        if (isFrost) {
          ctx.moveTo(d.px, d.py - d.sz);
          ctx.lineTo(d.px + d.sz * 0.62, d.py);
          ctx.lineTo(d.px, d.py + d.sz);
          ctx.lineTo(d.px - d.sz * 0.62, d.py);
          ctx.closePath();
        } else {
          ctx.arc(d.px, d.py, Math.max(0.9, d.sz * 0.65), 0, Math.PI * 2);
        }
        ctx.fill();
      });
    }
  };

  for (let i = 0; i < debris.length; i++) {
    if (!debris[i].front) paintDebrisChunk(debris[i]);
  }

  // 3. Realistic Dark Turbulent Storm-Cloud Funnel Wall with Backlit Elemental Rim Glow!
  const wallSteps = 14;
  const leftEdge = [];
  const rightEdge = [];
  for (let s = 0; s <= wallSteps; s++) {
    const frac = s / wallSteps;
    const wz = 2 + frac * topZ;
    const tp = projectPoint(x, y, wz);
    const sway = reduced ? 0 : Math.sin(t * 4.8 + frac * 3.5 + idx) * (2.5 + frac * 8.5) * sc;
    const turbL = (valueNoise2D(frac * 5.2, -t * 3.6 + idx, seed + 13) - 0.5) * 7.5 * sc * (0.4 + frac);
    const turbR = (valueNoise2D(frac * 5.2 + 4.1, -t * 3.6 + idx, seed + 47) - 0.5) * 7.5 * sc * (0.4 + frac);
    const half = Math.max(3.5, sp.rx * (0.20 + Math.pow(frac, 0.86) * 0.88));
    leftEdge.push({ sx: tp.sx + sway - half + turbL, sy: tp.sy, cx: tp.sx + sway, half });
    rightEdge.push({ sx: tp.sx + sway + half + turbR, sy: tp.sy, cx: tp.sx + sway, half });
  }

  // Soft volumetric backlit rim halo wrapping behind the dark funnel core
  ctx.beginPath();
  ctx.moveTo(leftEdge[0].sx, leftEdge[0].sy);
  for (let s = 1; s <= wallSteps; s++) ctx.lineTo(leftEdge[s].sx, leftEdge[s].sy);
  for (let s = wallSteps; s >= 0; s--) ctx.lineTo(rightEdge[s].sx, rightEdge[s].sy);
  ctx.closePath();
  const topLeft = leftEdge[wallSteps];
  const topRight = rightEdge[wallSteps];
  const wallGrad = ctx.createLinearGradient(topLeft.sx, topLeft.sy, topRight.sx, topRight.sy);
  wallGrad.addColorStop(0.00, rgba(mainHex, 0.04 * atten));
  wallGrad.addColorStop(0.10, rgba(mainHex, 0.42 * atten));
  wallGrad.addColorStop(0.24, rgba(darkCore, 0.84 * atten));
  wallGrad.addColorStop(0.50, rgba(darkCore, 0.92 * atten));
  wallGrad.addColorStop(0.76, rgba(darkCore, 0.82 * atten));
  wallGrad.addColorStop(0.90, rgba(mainHex, 0.44 * atten));
  wallGrad.addColorStop(1.00, rgba(mainHex, 0.04 * atten));
  ctx.fillStyle = wallGrad;
  ctx.fill();

  // 4. Churning Stacked Volumetric Storm-Cloud Bands + Backlit Elemental Wind-Shear Ribbons!
  const tiers = 10;
  for (let tier = 0; tier < tiers; tier++) {
    const frac = tier / (tiers - 1);
    const wz = 4 + frac * (topZ - 2);
    const tp = projectPoint(x, y, wz);
    const sway = reduced ? 0 : Math.sin(t * 4.8 + frac * 3.5 + idx) * (2.5 + frac * 8.5) * sc;
    const rxT = Math.max(4, sp.rx * (0.24 + Math.pow(frac, 0.84) * 0.90));
    const ryT = Math.max(1.8, rxT * (0.32 + frac * 0.08));
    const a = spin * (tier % 2 === 0 ? 1.0 : -0.78) + tier * 1.25;

    // Dense brooding backlit storm-cloud torus layers forming the turbulent funnel body
    drawBacklitSmokePuff(
      ctx,
      tp.sx + sway + Math.cos(a) * rxT * 0.16,
      tp.sy,
      rxT * 0.96,
      ryT * 1.45,
      (0.46 + (1 - frac) * 0.18) * atten,
      mainHex,
      (0.32 + frac * 0.12) * atten,
      seed + tier * 31,
    );

    // Sweeping backlit elemental wind-shear streaks hugging the outside of the dark vortex
    withAdditive(ctx, () => {
      ctx.lineCap = 'round';
      ctx.strokeStyle = tier % 2 === 0
        ? rgba(mainHex, (0.68 - frac * 0.16) * atten)
        : rgba(hiHex, (0.62 - frac * 0.18) * atten);
      ctx.lineWidth = Math.max(0.9, (2.2 - frac * 0.6) * sc);
      ctx.beginPath();
      drawEllipse(ctx, tp.sx + sway, tp.sy, rxT * 1.02, ryT, 0, a, a + Math.PI * 0.78);
      ctx.stroke();

      // Secondary counter-sweeping faint mist filament
      ctx.strokeStyle = rgba(hiHex, (0.34 - frac * 0.10) * atten);
      ctx.lineWidth = Math.max(0.7, 1.1 * sc);
      ctx.beginPath();
      drawEllipse(ctx, tp.sx + sway, tp.sy, rxT * 0.84, ryT * 0.85, 0, a + Math.PI * 1.05, a + Math.PI * 1.68);
      ctx.stroke();
    });
  }

  // 5. Internal Thunder-Cyclone Lightning Core
  if (isThunder && !reduced) {
    withAdditive(ctx, () => {
      ctx.strokeStyle = `rgba(255, 246, 138, ${(0.92 * atten).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.1, 1.9 * sc);
      ctx.beginPath();
      for (let s = 0; s <= 6; s++) {
        const f = s / 6;
        const tp = projectPoint(x, y, 8 + f * (topZ - 14));
        const jx = Math.sin(t * 38 + s * 4 + idx) * sp.rx * 0.35;
        if (s === 0) ctx.moveTo(tp.sx + jx, tp.sy);
        else ctx.lineTo(tp.sx + jx, tp.sy);
      }
      ctx.stroke();
    });
  }

  // 6. Front-half of 3D Orbiting Debris Chunks (in front of funnel wall!)
  for (let i = 0; i < debris.length; i++) {
    if (debris[i].front) paintDebrisChunk(debris[i]);
  }
  drawGlowSprite(ctx, sp.sx, sp.sy - 6 * sc, sp.rx * 0.65, mainHex, 0.28 * atten);
}

function drawCinematicBlast3D(ctx, wx, wy, maxR, ratio, isNuke, time, reduced, seed) {
  const expand = 1 - ratio;
  const curR = maxR * (0.34 + expand * 0.80);
  const sp = projectSpan(wx, wy, curR, curR, 0);
  const sc = sp.scale;
  const fadeAmt = clamp(ratio * 1.9, 0, 1);
  const t = reduced ? 0 : time;

  // 1. Irregular Scorched Blast Crater + Wet-Asphalt Specular Flash Reflection!
  traceNoiseEllipse(ctx, sp.sx, sp.sy, sp.rx * 0.88, sp.ry * 0.88, 16, 0.16, seed + 11);
  ctx.fillStyle = `rgba(8, 5, 8, ${(0.64 * fadeAmt).toFixed(3)})`;
  ctx.fill();
  drawWetStreak(ctx, sp.sx, sp.sy - sp.ry * 0.1, sp.rx * 1.15, sp.ry * 2.8, isNuke ? '#ffdc64' : '#ff8428', 0.58 * fadeAmt, t, reduced);

  // 2. Ground-Hugging Mach Shockwave Condensation Ring (thermal inner + vapor outer!)
  withAdditive(ctx, () => {
    const swR = sp.rx * (0.74 + expand * 0.72);
    const swRY = sp.ry * (0.74 + expand * 0.72);

    // Translucent atmospheric Mach condensation ring
    ctx.strokeStyle = `rgba(210, 238, 255, ${(0.52 * fadeAmt).toFixed(3)})`;
    ctx.lineWidth = Math.max(2.0, (isNuke ? 7.5 : 4.8) * sc * ratio + 1.2);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, swR * 1.08, swRY * 1.08);
    ctx.stroke();

    // Hot thermal leading pressure edge
    ctx.strokeStyle = isNuke
      ? `rgba(255, 246, 174, ${(0.96 * fadeAmt).toFixed(3)})`
      : `rgba(255, 204, 98, ${(0.90 * fadeAmt).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.4, (isNuke ? 4.2 : 2.8) * sc * ratio + 0.9);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, swR, swRY);
    ctx.stroke();

    // Inner secondary incendiary wave
    ctx.strokeStyle = `rgba(255, 114, 38, ${(0.62 * fadeAmt).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.0, 1.8 * sc);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, swR * 0.74, swRY * 0.74);
    ctx.stroke();
  });

  // 3. Multi-Phase Pyroclastic Column & Dark Rolling Smoke Backlit From Inside!
  const stemH = (isNuke ? 82 : 40) * (0.32 + expand * 0.88) * sc;
  const capY = sp.sy - stemH;
  const capRX = safeR((isNuke ? sp.rx * 0.90 : sp.rx * 0.66), 10);
  const capRY = safeR(capRX * (isNuke ? 0.56 : 0.72), 8);

  // Rising plasma stem & Wilson vapor condensation collar (nuke / big blasts)
  if (isNuke || maxR >= 60) {
    const stemW = Math.max(4, capRX * 0.34);
    const stemG = ctx.createLinearGradient(sp.sx - stemW, capY, sp.sx + stemW, sp.sy);
    stemG.addColorStop(0.00, `rgba(24, 12, 16, ${(0.82 * fadeAmt).toFixed(3)})`);
    stemG.addColorStop(0.32, `rgba(255, 108, 28, ${(0.86 * fadeAmt).toFixed(3)})`);
    stemG.addColorStop(0.54, `rgba(255, 238, 140, ${(0.94 * fadeAmt).toFixed(3)})`);
    stemG.addColorStop(1.00, `rgba(22, 10, 14, ${(0.80 * fadeAmt).toFixed(3)})`);
    ctx.fillStyle = stemG;
    ctx.beginPath();
    ctx.moveTo(sp.sx - stemW * 1.28, sp.sy);
    ctx.quadraticCurveTo(sp.sx - stemW * 0.62, (sp.sy + capY) * 0.5, sp.sx - stemW * 0.92, capY + capRY * 0.3);
    ctx.lineTo(sp.sx + stemW * 0.92, capY + capRY * 0.3);
    ctx.quadraticCurveTo(sp.sx + stemW * 0.62, (sp.sy + capY) * 0.5, sp.sx + stemW * 1.28, sp.sy);
    ctx.closePath();
    ctx.fill();

    if (isNuke) {
      const collarY = sp.sy - stemH * 0.48;
      ctx.strokeStyle = `rgba(232, 244, 255, ${(0.72 * fadeAmt).toFixed(3)})`;
      ctx.lineWidth = Math.max(2.0, 4.2 * sc);
      ctx.beginPath();
      drawEllipse(ctx, sp.sx, collarY, capRX * 0.84, capRX * 0.24);
      ctx.stroke();
    }
  }

  // Rolling dark pyroclastic smoke plumes (organic noise-sculpted clouds backlit by orange core!)
  const lobes = isNuke ? 9 : 7;
  const smokeHeat = clamp(ratio * 1.4, 0.22, 1);
  for (let k = 0; k < lobes; k++) {
    const h = mix(seed + k * 37);
    const a = (k / lobes) * Math.PI * 2 + (reduced ? 0 : expand * 0.45);
    const lx = sp.sx + Math.cos(a) * capRX * (0.46 + (h % 3) * 0.12);
    const ly = capY + Math.sin(a) * capRY * 0.48 - 3 * sc;
    const lr = safeR(capRX * (0.34 + (h % 4) * 0.08), 5);
    drawBacklitSmokePuff(
      ctx,
      lx,
      ly,
      lr * 1.12,
      lr * 0.94,
      0.86 * fadeAmt,
      '#ff8e28',
      0.84 * fadeAmt * smokeHeat,
      seed + k * 23,
    );
  }

  // Incandescent volumetric core shining through the crevices of the rolling smoke!
  drawGlowSprite(ctx, sp.sx, capY + capRY * 0.08, capRX * 1.18, isNuke ? '#ffce48' : '#ff8624', 0.86 * fadeAmt * smokeHeat);
  withAdditive(ctx, () => {
    const fg = ctx.createRadialGradient(sp.sx, capY + capRY * 0.14, 1.5, sp.sx, capY, safeR(capRX * 0.82, 6));
    fg.addColorStop(0.00, `rgba(255, 255, 236, ${(0.96 * fadeAmt * smokeHeat).toFixed(3)})`);
    fg.addColorStop(0.38, isNuke ? `rgba(255, 214, 86, ${(0.84 * fadeAmt).toFixed(3)})` : `rgba(255, 148, 38, ${(0.80 * fadeAmt).toFixed(3)})`);
    fg.addColorStop(0.78, `rgba(232, 54, 16, ${(0.44 * fadeAmt).toFixed(3)})`);
    fg.addColorStop(1.00, 'rgba(156, 16, 10, 0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, capY, capRX * 0.88, capRY * 0.80);
    ctx.fill();
  });

  // 4. Phase-1 Blinding Thermal Flash + Wide Cinematic Anamorphic Horizontal Lens Flare!
  if (ratio > 0.34) {
    const flashStr = Math.pow(clamp((ratio - 0.34) / 0.66, 0, 1), 1.3);
    const fy = sp.sy - Math.min(18 * sc, stemH * 0.45);
    drawGlowSprite(ctx, sp.sx, fy, safeR(sp.rx * (isNuke ? 1.95 : 1.45), 16), '#ffe494', 0.94 * flashStr);
    drawAnamorphicFlare(
      ctx,
      sp.sx,
      fy,
      safeR(sp.rx * (isNuke ? 2.8 : 2.1), 24),
      Math.max(2.2, (isNuke ? 5.2 : 3.6) * sc),
      '#ffbe54',
      0.95 * flashStr,
      '#68eaff',
    );
  }

  // 5. Cascading Ballistic Embers bouncing off the wet street with reflection dots!
  if (!reduced) {
    const count = isNuke ? 18 : 11;
    withAdditive(ctx, () => {
      ctx.lineCap = 'round';
      for (let k = 0; k < count; k++) {
        const h = mix(seed + k * 67);
        const a = ((h & 255) / 255) * Math.PI * 2;
        const speed = 0.55 + (((h >>> 8) & 255) / 255) * 0.98;
        const dist = sp.rx * (0.34 + expand * 1.24 * speed);
        // True two-bounce ballistic parabola on z >= 0!
        const peakH = (26 + (h % 30)) * sc;
        const lift = expand < 0.68
          ? Math.sin((expand / 0.68) * Math.PI) * peakH
          : Math.sin(((expand - 0.68) / 0.32) * Math.PI) * peakH * 0.36;
        const gx = sp.sx + Math.cos(a) * dist;
        const gy = sp.sy + Math.sin(a) * dist * 0.46;
        const ex = gx;
        const ey = gy - lift;
        const prevDist = Math.max(0, dist - 5.2 * sc);
        const px = sp.sx + Math.cos(a) * prevDist;
        const py = sp.sy + Math.sin(a) * prevDist * 0.46 - lift * 0.86;

        // Hot velocity streak
        ctx.strokeStyle = k % 2 === 0
          ? `rgba(255, 246, 174, ${(0.94 * fadeAmt).toFixed(3)})`
          : `rgba(255, 124, 34, ${(0.88 * fadeAmt).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.85, 1.9 * sc * ratio);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        // Wet-asphalt reflection dot directly underneath the bouncing ember!
        if (lift < 16 * sc) {
          const reflA = (1 - lift / (16 * sc)) * 0.55 * fadeAmt;
          ctx.fillStyle = `rgba(255, 168, 56, ${reflA.toFixed(3)})`;
          ctx.beginPath();
          drawEllipse(ctx, gx, gy + 1.5 * sc, Math.max(1.2, 2.2 * sc), Math.max(0.6, 0.9 * sc));
          ctx.fill();
        }
      }
    });
  }
}

function drawDrone3D(ctx, h, time, reduced, idx) {
  const x = finite(h.x) ?? (ARENA.width * 0.5);
  const y = finite(h.y) ?? 220;
  const isRepair = h.kind === 'repair_drone';
  const isFlame = !isRepair && (h.flameDrone === true || h.evolved === true);
  const isBlade = !isRepair && h.bladeDrone === true;
  const t = reduced ? 0 : time;
  const bob = reduced ? 0 : Math.sin(t * 7.8 + idx * 2.1) * 3.6;
  const hoverZ = (isRepair ? 38 : 48) + bob;

  const gnd = projectPoint(x, y, 0);
  const air = projectPoint(x, y, hoverZ);
  const sc = air.scale;
  const gSc = gnd.scale;

  const accent = isRepair ? '#58ffa2' : isFlame ? '#ff7828' : '#38f2ff';
  const accent2 = isRepair ? '#d2ffe4' : isFlame ? '#ffe468' : '#b2f4ff';

  // Sweeping optical spotlight / targeting aim point on wet street
  const sweepX = reduced ? 0 : Math.sin(t * 2.2 + idx * 1.9) * 14 * gSc;
  const sweepY = reduced ? 0 : Math.cos(t * 1.7 + idx * 1.3) * 5.5 * gSc;
  const spotX = gnd.sx + sweepX;
  const spotY = gnd.sy + sweepY;

  // 1. Sharp Grounded Elliptical Contact Shadow directly beneath quad-rotor drone on wet asphalt
  const shG = ctx.createRadialGradient(gnd.sx, gnd.sy, 1, gnd.sx, gnd.sy, 16.5 * gSc);
  shG.addColorStop(0.00, 'rgba(3, 6, 12, 0.72)');
  shG.addColorStop(0.58, 'rgba(4, 8, 14, 0.38)');
  shG.addColorStop(1.00, 'rgba(4, 8, 14, 0)');
  ctx.fillStyle = shG;
  ctx.beginPath();
  drawEllipse(ctx, gnd.sx, gnd.sy, 16.5 * gSc, 7.0 * gSc);
  ctx.fill();

  // 2. Crisp Downward Targeting Laser / Repair Nanite Beam + Spotlight Pool on wet road
  drawWetStreak(ctx, spotX, spotY - 2 * gSc, 18 * gSc, 18 * gSc, accent, 0.36, t, reduced);
  withAdditive(ctx, () => {
    const gimbalOriginX = air.sx;
    const gimbalOriginY = air.sy + 4.4 * sc;

    // Subtle volumetric searchlight cone
    const beamGrad = ctx.createLinearGradient(gimbalOriginX, gimbalOriginY, spotX, spotY);
    beamGrad.addColorStop(0.00, rgba('#ffffff', 0.48));
    beamGrad.addColorStop(0.28, rgba(accent, 0.28));
    beamGrad.addColorStop(0.76, rgba(accent2, 0.11));
    beamGrad.addColorStop(1.00, rgba(accent, 0.03));
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(gimbalOriginX - 1.8 * sc, gimbalOriginY);
    ctx.lineTo(gimbalOriginX + 1.8 * sc, gimbalOriginY);
    ctx.lineTo(spotX + 14 * gSc, spotY);
    ctx.lineTo(spotX - 14 * gSc, spotY);
    ctx.closePath();
    ctx.fill();

    // Razor-sharp collimated laser / repair beam core connecting gimbal lens to ground target
    ctx.strokeStyle = rgba(accent, 0.85);
    ctx.lineWidth = Math.max(0.9, 1.45 * sc);
    ctx.beginPath();
    ctx.moveTo(gimbalOriginX, gimbalOriginY);
    ctx.lineTo(spotX, spotY);
    ctx.stroke();
    ctx.strokeStyle = rgba('#ffffff', 0.82);
    ctx.lineWidth = Math.max(0.5, 0.65 * sc);
    ctx.stroke();

    // Tactical scanner lock ring on street
    ctx.strokeStyle = rgba(accent, 0.72);
    ctx.lineWidth = Math.max(0.75, 1.1 * gSc);
    ctx.beginPath();
    drawEllipse(ctx, spotX, spotY, 13.5 * gSc, 5.8 * gSc);
    ctx.stroke();
    ctx.fillStyle = rgba('#ffffff', 0.68);
    ctx.beginPath();
    ctx.arc(spotX, spotY, Math.max(1.0, 1.8 * gSc), 0, Math.PI * 2);
    ctx.fill();

    // Repair drone glowing nanite weld sparks rising along beam
    if (isRepair && !reduced) {
      for (let k = 0; k < 5; k++) {
        const ph = ((t * 2.2 + k * 0.2) % 1);
        const px = spotX + Math.sin(t * 9 + k * 2) * 8 * gSc;
        const py = spotY - ph * 28 * gSc;
        ctx.fillStyle = rgba('#a4ffc8', (1 - ph) * 0.92);
        ctx.fillRect(px - 1, py - 1, 2.0 * gSc, 2.0 * gSc);
      }
    }

    // Blade drone spinning plasma-saw ring
    if (isBlade) {
      const bSpin = t * 14;
      ctx.strokeStyle = 'rgba(116, 248, 255, 0.88)';
      ctx.lineWidth = Math.max(1.1, 1.9 * sc);
      ctx.beginPath();
      drawEllipse(ctx, air.sx, air.sy + 1 * sc, 21.5 * sc, 9.5 * sc, 0, bSpin, bSpin + Math.PI * 1.4);
      ctx.stroke();
    }
  });

  // 3. 4-Arm Cantilevered Carbon-Fiber Quad-Rotor X-Chassis
  const armOffsets = [
    [-14.2, -5.6, 1],   // Front-Left (CW)
    [14.2, -5.6, -1],   // Front-Right (CCW)
    [-15.2, 4.8, -1],   // Rear-Left (CCW)
    [15.2, 4.8, 1],     // Rear-Right (CW)
  ];

  // Outer armored dark-carbon structural boom casing
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#090e15';
  ctx.lineWidth = Math.max(2.0, 3.6 * sc);
  ctx.beginPath();
  for (let i = 0; i < armOffsets.length; i++) {
    ctx.moveTo(air.sx, air.sy + (i < 2 ? -1.4 : 1.4) * sc);
    ctx.lineTo(air.sx + armOffsets[i][0] * sc, air.sy + armOffsets[i][1] * sc);
  }
  ctx.stroke();

  // Machined metallic titanium specular spine along each carbon boom
  ctx.strokeStyle = '#6c8598';
  ctx.lineWidth = Math.max(0.8, 1.25 * sc);
  ctx.stroke();

  // Mid-arm truss reinforcement collars
  ctx.fillStyle = '#253340';
  for (let i = 0; i < armOffsets.length; i++) {
    const mx = air.sx + armOffsets[i][0] * 0.52 * sc;
    const my = air.sy + armOffsets[i][1] * 0.52 * sc;
    ctx.beginPath();
    ctx.arc(mx, my, Math.max(0.9, 1.5 * sc), 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Cylindrical Brushless Motor Pods + High-RPM Spinning Twin-Blade Rotors + Aviation Strobes
  const rotSpin = t * 32;
  const navBlink = reduced ? 1 : (Math.sin(t * 9.0 + idx) > 0.15 ? 1 : 0.25);
  for (let rIdx = 0; rIdx < armOffsets.length; rIdx++) {
    const [ox, oy, spinDir] = armOffsets[rIdx];
    const rx = air.sx + ox * sc;
    const ry = air.sy + oy * sc;

    // Subtle rotor downwash jet beneath motor pod
    withAdditive(ctx, () => {
      const jet = ctx.createLinearGradient(rx, ry, rx, ry + 9.5 * sc);
      jet.addColorStop(0, rgba(accent, 0.36));
      jet.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = jet;
      ctx.beginPath();
      ctx.moveTo(rx - 2.6 * sc, ry);
      ctx.lineTo(rx + 2.6 * sc, ry);
      ctx.lineTo(rx + 1.2 * sc, ry + 9.5 * sc);
      ctx.lineTo(rx - 1.2 * sc, ry + 9.5 * sc);
      ctx.closePath();
      ctx.fill();
    });

    // Cylindrical brushless motor housing pod (3D metallic cylinder + copper coil trim)
    ctx.fillStyle = '#18222c';
    ctx.strokeStyle = '#070b10';
    ctx.lineWidth = Math.max(0.65, 0.9 * sc);
    ctx.fillRect(rx - 2.3 * sc, ry - 0.6 * sc, 4.6 * sc, 2.8 * sc);
    ctx.strokeRect(rx - 2.3 * sc, ry - 0.6 * sc, 4.6 * sc, 2.8 * sc);
    ctx.fillStyle = '#b4743c';
    ctx.fillRect(rx - 1.9 * sc, ry + 0.5 * sc, 3.8 * sc, 0.75 * sc);

    // Matte-carbon protective rotor guard ring
    ctx.strokeStyle = 'rgba(116, 148, 174, 0.72)';
    ctx.lineWidth = Math.max(0.75, 1.15 * sc);
    ctx.beginPath();
    drawEllipse(ctx, rx, ry - 0.6 * sc, 6.8 * sc, 2.9 * sc);
    ctx.stroke();

    // Translucent swept motion-blur rotor disc
    const discG = ctx.createRadialGradient(rx, ry - 0.8 * sc, 0.5, rx, ry - 0.8 * sc, 6.2 * sc);
    discG.addColorStop(0.00, rgba(accent2, 0.44));
    discG.addColorStop(0.70, rgba(accent, 0.18));
    discG.addColorStop(1.00, rgba(accent, 0));
    ctx.fillStyle = discG;
    ctx.beginPath();
    drawEllipse(ctx, rx, ry - 0.8 * sc, 6.2 * sc, 2.5 * sc);
    ctx.fill();

    // Crisp spinning twin carbon-fiber rotor blades + bright tip-vortex arcs
    const a0 = rotSpin * spinDir + rIdx * 1.65;
    const bx1 = Math.cos(a0) * 5.8 * sc;
    const by1 = Math.sin(a0) * 2.2 * sc;
    ctx.strokeStyle = 'rgba(218, 240, 255, 0.86)';
    ctx.lineWidth = Math.max(0.9, 1.45 * sc);
    ctx.beginPath();
    ctx.moveTo(rx - bx1, ry - 0.8 * sc - by1);
    ctx.lineTo(rx + bx1, ry - 0.8 * sc + by1);
    ctx.stroke();

    withAdditive(ctx, () => {
      ctx.strokeStyle = rgba('#ffffff', 0.65);
      ctx.lineWidth = Math.max(0.6, 0.9 * sc);
      ctx.beginPath();
      drawEllipse(ctx, rx, ry - 0.8 * sc, 5.7 * sc, 2.2 * sc, 0, a0 - 0.4, a0 + 0.75);
      ctx.stroke();
      ctx.beginPath();
      drawEllipse(ctx, rx, ry - 0.8 * sc, 5.7 * sc, 2.2 * sc, 0, a0 + Math.PI - 0.4, a0 + Math.PI + 0.75);
      ctx.stroke();
    });

    // Titanium central rotor spinner nut
    ctx.fillStyle = '#dcecf6';
    ctx.beginPath();
    ctx.arc(rx, ry - 0.8 * sc, Math.max(0.75, 1.15 * sc), 0, Math.PI * 2);
    ctx.fill();

    // Port (red) & Starboard (green) aviation strobe LEDs on front booms
    if (rIdx < 2) {
      const ledCol = rIdx === 0 ? '#ff3448' : '#38ff7a';
      const lx = rx + (rIdx === 0 ? -4.2 : 4.2) * sc;
      const ly = ry + 1.2 * sc;
      if (navBlink > 0.5) drawGlowSprite(ctx, lx, ly, 4.2 * sc, ledCol, 0.65, 'lighter');
      ctx.fillStyle = ledCol;
      ctx.beginPath();
      ctx.arc(lx, ly, Math.max(0.7, 1.05 * sc), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 5. Underbelly Micro-Autocannon / Plasma Emitter & Articulated Optical Gimbal Sphere
  const gimY = air.sy + 3.6 * sc;
  // Dark armored gimbal cradle + underbelly micro-barrel
  ctx.fillStyle = '#121a24';
  ctx.strokeStyle = '#060a10';
  ctx.lineWidth = Math.max(0.65, 0.9 * sc);
  ctx.fillRect(air.sx - 4.4 * sc, air.sy + 2.2 * sc, 2.0 * sc, 3.6 * sc);
  ctx.fillRect(air.sx + 2.4 * sc, air.sy + 2.2 * sc, 2.0 * sc, 3.6 * sc);

  // Spherical articulated optical gimbal turret housing
  const gimG = ctx.createRadialGradient(air.sx - 1 * sc, gimY - 1 * sc, 0.5, air.sx, gimY, 3.6 * sc);
  gimG.addColorStop(0, '#5a7284');
  gimG.addColorStop(0.55, '#202d3a');
  gimG.addColorStop(1, '#0a1017');
  ctx.fillStyle = gimG;
  ctx.beginPath();
  ctx.arc(air.sx, gimY, Math.max(1.8, 3.2 * sc), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Multi-coated glowing targeting lens inside gimbal sphere
  drawGlowSprite(ctx, air.sx, gimY + 0.5 * sc, 7.5 * sc, accent, 0.85, 'lighter');
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(air.sx, gimY + 0.5 * sc, Math.max(1.0, 1.75 * sc), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(air.sx - 0.45 * sc, gimY + 0.1 * sc, Math.max(0.55, 0.78 * sc), 0, Math.PI * 2);
  ctx.fill();

  // 6. Sculpted Faceted Stealth Carbon-Fiber Central Fuselage + Panel Seams + Core Status Strip
  const hullGrad = ctx.createLinearGradient(air.sx - 9 * sc, air.sy - 6.8 * sc, air.sx + 9 * sc, air.sy + 3.8 * sc);
  if (isRepair) {
    hullGrad.addColorStop(0.0, '#82f6b6');
    hullGrad.addColorStop(0.45, '#247e54');
    hullGrad.addColorStop(1.0, '#0d3222');
  } else if (isFlame) {
    hullGrad.addColorStop(0.0, '#ffa04a');
    hullGrad.addColorStop(0.45, '#ad3616');
    hullGrad.addColorStop(1.0, '#3a1109');
  } else {
    hullGrad.addColorStop(0.0, '#7896ac');
    hullGrad.addColorStop(0.45, '#2c3f52');
    hullGrad.addColorStop(1.0, '#101822');
  }
  ctx.fillStyle = hullGrad;
  ctx.strokeStyle = 'rgba(6, 10, 16, 0.88)';
  ctx.lineWidth = Math.max(0.75, 1.1 * sc);
  ctx.beginPath();
  ctx.moveTo(air.sx, air.sy - 7.0 * sc);
  ctx.lineTo(air.sx + 9.8 * sc, air.sy - 1.4 * sc);
  ctx.lineTo(air.sx + 6.2 * sc, air.sy + 3.2 * sc);
  ctx.lineTo(air.sx - 6.2 * sc, air.sy + 3.2 * sc);
  ctx.lineTo(air.sx - 9.8 * sc, air.sy - 1.4 * sc);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Recessed stealth armor panel lines & dorsal spine ridge
  ctx.strokeStyle = 'rgba(8, 13, 20, 0.65)';
  ctx.lineWidth = Math.max(0.55, 0.75 * sc);
  ctx.beginPath();
  ctx.moveTo(air.sx, air.sy - 6.6 * sc);
  ctx.lineTo(air.sx, air.sy + 2.8 * sc);
  ctx.moveTo(air.sx - 6.4 * sc, air.sy - 1.2 * sc);
  ctx.lineTo(air.sx + 6.4 * sc, air.sy - 1.2 * sc);
  ctx.stroke();

  // Specular metallic stealth canopy chevron + glowing core status bar
  ctx.strokeStyle = rgba(accent2, 0.78);
  ctx.lineWidth = Math.max(0.65, 1.0 * sc);
  ctx.beginPath();
  ctx.moveTo(air.sx - 6.6 * sc, air.sy - 2.3 * sc);
  ctx.lineTo(air.sx, air.sy - 5.7 * sc);
  ctx.lineTo(air.sx + 6.6 * sc, air.sy - 2.3 * sc);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.fillRect(air.sx - 3.6 * sc, air.sy - 0.6 * sc, 7.2 * sc, Math.max(0.9, 1.25 * sc));
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(air.sx - 2.0 * sc, air.sy - 0.45 * sc, 4.0 * sc, Math.max(0.5, 0.65 * sc));

  // Brushed titanium micro-screws on fuselage corners
  ctx.fillStyle = '#b8d4e6';
  const screwR = Math.max(0.55, 0.75 * sc);
  for (const [sx, sy] of [[-4.8, 1.4], [4.8, 1.4], [-4.5, -2.2], [4.5, -2.2]]) {
    ctx.fillRect(air.sx + sx * sc - screwR * 0.5, air.sy + sy * sc - screwR * 0.5, screwR, screwR);
  }
}

/**
 * Renders 3D overhead hazards (`run.hazards`) above enemies & projectiles:
 * High-Energy Ray/Wave, Guided Laser, Cyclones, Drones, Repair Drones, Airstrike/Nuke Blasts.
 */
export function drawHazardsOverhead(ctx, hazards, time = 0, reduced = false, behind = false) {
  if (!ctx || !Array.isArray(hazards) || hazards.length === 0) return;
  const rich = isRich(ctx);
  ctx.save();
  try {
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      if (!h || !OVERHEAD_HAZARD_KINDS.has(h.kind) || Boolean(h.vfxBehind)!==behind) continue;
      const x = finite(h.x) ?? ARENA.width / 2;
      const y = finite(h.y) ?? 220;
      const ratio = hazardRatio(h);
      const fadeAmt = clamp(ratio * 2.2, 0.2, 1);
      const seed = hashString(String(h.id || i));

      if (!rich) {
        const r = finite(h.radius) || finite(h.width) || 24;
        ctx.fillStyle = h.kind.includes('laser') ? '#d26bff' : h.kind.includes('ray') ? '#52f0c8' : '#63e2a0';
        ctx.fillRect?.(Math.round(x - r / 2), Math.round(y - r / 2), Math.round(r), Math.round(r));
        continue;
      }

      ctx.save();
      if (h.kind === 'high_energy_ray' || h.kind === 'high_energy_wave') {
        drawHighEnergyRay3D(ctx, h, fadeAmt, time, reduced, i);
      } else if (h.kind === 'guided_laser') {
        drawGuidedLaser3D(ctx, h, fadeAmt, time, reduced, i);
      } else if (h.kind === 'cyclone' || h.kind === 'fire_cyclone' || h.kind === 'frost_cyclone') {
        drawCyclone3D(ctx,h,fadeAmt*Math.max(.31,h.vfxWeight??1),time,reduced,i);
      } else if (h.kind === 'airstrike_blast' || h.kind === 'nuke_blast') {
        const isNuke = h.kind === 'nuke_blast' || h.evolved === true;
        const r = clamp(finite(h.radius) || (isNuke ? 105 : 68), 28, 160);
        drawCinematicBlast3D(ctx, x, y, r, ratio, isNuke, time, reduced, seed);
      } else if (h.kind === 'drone' || h.kind === 'repair_drone') {
        drawDrone3D(ctx, h, time, reduced, i);
      }
      ctx.restore();
    }
  } finally {
    ctx.restore();
  }
}

// =========================================================================
// PART 3: 3D-PROJECTED TRANSIENT RUN EFFECTS (`run.effects`)
// =========================================================================

// Automatic weapons can fire dozens of explosive rounds into one group.
// Use an expanding ground shock and directional sparks under those actors;
// single isolated blasts keep the full smoke and debris column.
function drawImpactRing(ctx,x,y,r,age,weight,seed) {
  const projected=projectSpan(x,y,r*(.42+.68*age),r*(.42+.68*age),0);
  const {sx,sy,rx,ry,scale}=projected;
  const fade=(1-age)*(.35+.65*weight);
  drawGlowSprite(ctx,sx,sy,Math.max(8,rx*.91),'#ff813a',.52*fade);
  ctx.lineWidth=Math.max(1,2.25*scale);
  ctx.strokeStyle=rgba('#ffb469',.87*fade);
  ctx.beginPath();
  drawEllipse(ctx,sx,sy,rx,ry);ctx.stroke();
  ctx.lineWidth=Math.max(.74,scale);
  ctx.strokeStyle=rgba('#fff1a9',.94*fade);
  ctx.beginPath();
  for(let i=0;i<7;i++) {
    const a=(i*.8976+seed%31);
    const dx=Math.cos(a)*rx;
    const dy=Math.sin(a)*ry;
    ctx.moveTo(sx+dx*.74,sy+dy*.74);
    ctx.lineTo(sx+dx*1.12,sy+dy*1.12);
  }
  ctx.stroke();
}

export function drawRunEffects(ctx, runEffects, time = 0, reduced = false, behind = false) {
  if (!ctx || !Array.isArray(runEffects) || runEffects.length === 0) return;
  const rich = isRich(ctx);
  ctx.save();
  try {
    for (let i = 0; i < runEffects.length; i++) {
      const ef = runEffects[i];
      if (!ef || !ef.kind || Boolean(ef.vfxBehind)!==behind) continue;
      const x = finite(ef.x) ?? ARENA.width / 2;
      const y = finite(ef.y) ?? 220;
      const t = finite(ef.timer) ?? 0.3;
      const m = finite(ef.maxTimer) ?? Math.max(t, 0.3);
      const ratio = m > 0 ? clamp(t / m, 0, 1) : 1;
      const progress = 1 - ratio;
      const seed = hashString(String(ef.id || i));

      if (!rich) {
        const r = finite(ef.radius) || 20;
        ctx.fillStyle = '#ffe56a';
        ctx.fillRect?.(Math.round(x - r / 2), Math.round(y - r / 2), Math.round(r), Math.round(r));
        continue;
      }

      ctx.save();
      if (ef.kind === 'explosion' || ef.kind === 'mega_explosion' || ef.kind === 'nuke_explosion') {
        const isNuke = ef.kind === 'nuke_explosion';
        const isMega = ef.kind === 'mega_explosion' || isNuke;
        const r = clamp(finite(ef.radius) || (isNuke ? 98 : isMega ? 68 : 42), 16, 160);
        if (behind && !isMega) drawImpactRing(ctx,x,y,r,progress,ef.vfxWeight,seed);
        else {
          ctx.globalAlpha*=ef.vfxWeight??1;
          drawCinematicBlast3D(ctx,x,y,r,ratio,isNuke,time,reduced,seed);
        }
      } else if (ef.kind === 'electro_bolt') {
        ctx.globalAlpha*=Math.max(.42,ef.vfxWeight??1);
        // 3D Sky-to-Street Orbital Lightning Strike with Secondary Branches, Anamorphic Flash & Wet-Road Glare!
        const endX = finite(ef.tx) ?? x;
        const hasTargetY = finite(ef.ty) != null && ef.ty > 0;
        const endY = hasTargetY ? ef.ty : y;
        const gp = projectPoint(endX, endY, 0);
        const sc = gp.scale;
        const skyX = (hasTargetY && finite(ef.tx) != null && Math.abs(ef.tx - x) > 6)
          ? projectPoint(x, Math.max(0, y), 90).sx
          : gp.sx + ((seed % 19) - 9) * 2.4;
        const skyY = -14;

        const segs = 9;
        const nodes = [{ sx: skyX, sy: skyY }];
        for (let s = 1; s < segs; s++) {
          const frac = s / segs;
          const jx = (rand01(seed + s * 17) - 0.5) * 32 * (0.6 + sc * 0.5);
          nodes.push({
            sx: skyX + (gp.sx - skyX) * frac + jx,
            sy: skyY + (gp.sy - skyY) * frac,
          });
        }
        nodes.push({ sx: gp.sx, sy: gp.sy });

        drawWetStreak(ctx, gp.sx, gp.sy - 2 * sc, 28 * sc, 36 * sc, '#58e4ff', 0.62 * ratio, time, reduced);
        drawGlowSprite(ctx, gp.sx, gp.sy, 38 * sc, '#64e8ff', 0.85 * ratio);
        drawAnamorphicFlare(ctx, gp.sx, gp.sy, 44 * sc, 2.2 * sc, '#ffe868', 0.85 * ratio, '#58e8ff');

        withAdditive(ctx, () => {
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(nodes[0].sx, nodes[0].sy);
          for (let s = 1; s < nodes.length; s++) ctx.lineTo(nodes[s].sx, nodes[s].sy);

          ctx.strokeStyle = `rgba(64, 206, 255, ${(0.56 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(4.5, 9.2 * sc);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255, 238, 86, ${(0.96 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.9, 3.4 * sc);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255, 255, 255, ${ratio.toFixed(3)})`;
          ctx.lineWidth = Math.max(0.95, 1.5 * sc);
          ctx.stroke();

          // Secondary branching lightning forks
          for (let b = 2; b < segs - 1; b += 2) {
            const origin = nodes[b];
            const dir = (b % 4 === 0 ? 1 : -1);
            ctx.beginPath();
            ctx.moveTo(origin.sx, origin.sy);
            ctx.lineTo(origin.sx + dir * 14 * sc, origin.sy + 14 * sc);
            ctx.lineTo(origin.sx + dir * 24 * sc, origin.sy + 32 * sc);
            ctx.strokeStyle = `rgba(118, 234, 255, ${(0.68 * ratio).toFixed(3)})`;
            ctx.lineWidth = Math.max(0.95, 1.6 * sc);
            ctx.stroke();
          }

          // Perspective ground shock ring
          const sp = projectSpan(endX, endY, 12 + progress * 38, 12 + progress * 38, 0);
          ctx.strokeStyle = `rgba(255, 244, 138, ${(0.92 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.1, 2.0 * sc);
          ctx.beginPath();
          drawEllipse(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
          ctx.stroke();
        });
      } else if (ef.kind === 'arc_chain') {
        // 3D Multi-Hop Chain Lightning leaping across projected torso-height targets!
        const pts = Array.isArray(ef.points) && ef.points.length >= 2
          ? ef.points
          : (finite(ef.tx) != null && finite(ef.ty) != null ? [{ x, y }, { x: ef.tx, y: ef.ty }] : []);
        if (pts.length >= 2) {
          const projPts = pts.map((pt) => projectPoint(pt.x, pt.y, 14));
          withAdditive(ctx, () => {
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(projPts[0].sx, projPts[0].sy);
            for (let k = 1; k < projPts.length; k++) {
              const a = projPts[k - 1];
              const b = projPts[k];
              const sc = (a.scale + b.scale) * 0.5;
              const j1 = (rand01(seed + k * 19 + Math.floor(time * 24)) - 0.5) * 16 * sc;
              const j2 = (rand01(seed + k * 37 + Math.floor(time * 24)) - 0.5) * 12 * sc;
              ctx.lineTo((a.sx + b.sx) * 0.5 + j1, (a.sy + b.sy) * 0.5 + j2);
              ctx.lineTo(b.sx, b.sy);
            }
            ctx.strokeStyle = `rgba(116, 152, 255, ${(0.56 * ratio).toFixed(3)})`;
            ctx.lineWidth = 6.0;
            ctx.stroke();
            ctx.strokeStyle = `rgba(144, 242, 255, ${(0.95 * ratio).toFixed(3)})`;
            ctx.lineWidth = 2.5;
            ctx.stroke();
            ctx.strokeStyle = `rgba(255, 255, 255, ${ratio.toFixed(3)})`;
            ctx.lineWidth = 1.05;
            ctx.stroke();
          });
          // Optical contact bloom at each hop node
          for (let k = 0; k < projPts.length; k++) {
            const p = projPts[k];
            drawGlowSprite(ctx, p.sx, p.sy, Math.max(5, 9 * p.scale), '#7ef4ff', 0.84 * ratio);
          }
        }
      } else if (ef.kind === 'freeze_nova') {
        // 3D Jagged Translucent Crystalline Ground Rime + Swirling Cold Mist + Sparkling 3D Ice Shards!
        const rad = clamp(finite(ef.radius) || 54, 18, 124) * (0.28 + progress * 0.90);
        const sp = projectSpan(x, y, rad, rad, 0);
        const sc = sp.scale;

        drawWetSheen(ctx, sp.sx, sp.sy, sp.rx * 0.95, sp.ry * 0.95, '#7ef4ff', '#288ae0', 0.48 * ratio, time, reduced);

        // Jagged crystalline frost rime ground sheet
        const pts = 18;
        ctx.beginPath();
        for (let k = 0; k <= pts; k++) {
          const a = (k / pts) * Math.PI * 2;
          const jag = (k % 2 === 0 ? 1.08 : 0.80) + (valueNoise2D(Math.cos(a) * 2.1, Math.sin(a) * 2.1, seed + 5) - 0.5) * 0.22;
          const px = sp.sx + Math.cos(a) * sp.rx * jag;
          const py = sp.sy + Math.sin(a) * sp.ry * jag;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        const rimeG = ctx.createRadialGradient(sp.sx, sp.sy, sp.rx * 0.08, sp.sx, sp.sy, safeR(sp.rx * 1.1, 6));
        rimeG.addColorStop(0.00, `rgba(226, 253, 255, ${(0.44 * ratio).toFixed(3)})`);
        rimeG.addColorStop(0.55, `rgba(92, 224, 255, ${(0.28 * ratio).toFixed(3)})`);
        rimeG.addColorStop(1.00, 'rgba(32, 134, 224, 0)');
        ctx.fillStyle = rimeG;
        ctx.fill();

        // Swirling cold vapor mist ring expanding outward
        for (let m = 0; m < 6; m++) {
          const a = (m / 6) * Math.PI * 2 + progress * 1.1;
          const mx = sp.sx + Math.cos(a) * sp.rx * 0.68;
          const my = sp.sy + Math.sin(a) * sp.ry * 0.68 - 3 * sc;
          const mr = safeR(sp.rx * 0.34, 5);
          const mg = ctx.createRadialGradient(mx, my, 1, mx, my, mr);
          mg.addColorStop(0, `rgba(218, 250, 255, ${(0.32 * ratio).toFixed(3)})`);
          mg.addColorStop(1, 'rgba(92, 208, 255, 0)');
          ctx.fillStyle = mg;
          ctx.beginPath();
          drawEllipse(ctx, mx, my, mr, mr * 0.56);
          ctx.fill();
        }

        // Sharp expanding crystalline shock perimeter + 8 rim-lit 3D ice spears!
        withAdditive(ctx, () => {
          ctx.strokeStyle = `rgba(142, 246, 255, ${(0.92 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.2, 2.4 * sc);
          ctx.beginPath();
          drawEllipse(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
          ctx.stroke();

          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2 + 0.22;
            const bx = sp.sx + Math.cos(a) * sp.rx * 0.42;
            const by = sp.sy + Math.sin(a) * sp.ry * 0.42;
            const tx = sp.sx + Math.cos(a) * sp.rx * 1.18;
            const ty = sp.sy + Math.sin(a) * sp.ry * 1.18 - 7 * sc;
            const px = -Math.sin(a) * 2.8 * sc;
            const py = Math.cos(a) * 1.4 * sc;

            ctx.fillStyle = `rgba(56, 178, 240, ${(0.76 * ratio).toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(bx - px, by - py);
            ctx.lineTo(tx, ty);
            ctx.lineTo(bx + px, by + py);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = `rgba(246, 254, 255, ${(0.96 * ratio).toFixed(3)})`;
            ctx.lineWidth = Math.max(0.8, 1.3 * sc);
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(tx, ty);
            ctx.stroke();
          }
        });
        drawGlowSprite(ctx, sp.sx, sp.sy - 2 * sc, sp.rx * 0.72, '#88f4ff', 0.46 * ratio);
      } else if (ef.kind === 'shockwave') {
        // Massive 3D Perspective Kinetic Wave surging up the boulevard from the wall!
        const rad = clamp(finite(ef.radius) || 120, 32, 230) * (0.24 + progress * 0.92);
        const sp = projectSpan(x, y, rad, rad, 0);
        const sc = sp.scale;
        drawWetStreak(ctx, sp.sx, sp.sy - sp.ry * 0.65, sp.rx * 0.85, sp.ry * 1.2, '#48f2ff', 0.34 * ratio, time, reduced);
        withAdditive(ctx, () => {
          ctx.strokeStyle = `rgba(68, 242, 255, ${(0.92 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(2.0, (5.0 * ratio + 1.5) * sc);
          ctx.beginPath();
          drawEllipse(ctx, sp.sx, sp.sy, sp.rx, sp.ry, 0, Math.PI * 1.06, Math.PI * 1.94);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 248, 198, ${(0.96 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.0, 1.8 * sc);
          ctx.stroke();

          ctx.strokeStyle = `rgba(88, 224, 255, ${(0.52 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.0, 2.0 * sc);
          ctx.beginPath();
          drawEllipse(ctx, sp.sx, sp.sy, sp.rx * 0.78, sp.ry * 0.78, 0, Math.PI * 1.08, Math.PI * 1.92);
          ctx.stroke();
        });
      } else if (ef.kind === 'teleport_portal') {
        // Vertical 3D Dimensional Warp Rift hovering above wet street!
        const baseR = clamp(finite(ef.radius) || 26, 14, 52) * (0.65 + Math.sin(progress * Math.PI) * 0.45);
        const gp = projectPoint(x, y, 0);
        const ap = projectPoint(x, y, 18);
        const sc = ap.scale;
        const spin = reduced ? 0 : time * 8.5;

        drawWetSheen(ctx, gp.sx, gp.sy, baseR * 0.9 * sc, baseR * 0.42 * sc, '#e86aff', '#6818e0', 0.65 * ratio, time, reduced);
        drawGlowSprite(ctx, ap.sx, ap.sy, baseR * 1.15 * sc, '#d662ff', 0.65 * ratio);

        withAdditive(ctx, () => {
          const rx = safeR(baseR * 0.62 * sc, 4);
          const ry = safeR(baseR * 1.04 * sc, 6);
          const g = ctx.createRadialGradient(ap.sx, ap.sy, 1, ap.sx, ap.sy, ry);
          g.addColorStop(0, `rgba(255, 242, 255, ${(0.95 * ratio).toFixed(3)})`);
          g.addColorStop(0.42, `rgba(196, 78, 255, ${(0.76 * ratio).toFixed(3)})`);
          g.addColorStop(1, 'rgba(92, 16, 180, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          drawEllipse(ctx, ap.sx, ap.sy, rx, ry);
          ctx.fill();

          ctx.strokeStyle = `rgba(232, 160, 255, ${(0.96 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.2, 2.2 * sc);
          ctx.beginPath();
          drawEllipse(ctx, ap.sx, ap.sy, rx * 0.92, ry * 0.92, 0, spin, spin + Math.PI * 1.45);
          ctx.stroke();

          ctx.strokeStyle = `rgba(98, 244, 255, ${(0.82 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.9, 1.4 * sc);
          ctx.beginPath();
          drawEllipse(ctx, ap.sx, ap.sy, rx * 0.68, ry * 0.68, 0, -spin * 1.3, -spin * 1.3 + Math.PI * 1.3);
          ctx.stroke();
        });
      } else if (ef.kind === 'instakill_slash') {
        // Blazing Cyberpunk Neon-Crimson Katana X-Cleave with Anamorphic Flash!
        const ap = projectPoint(x, y, 18);
        const sc = ap.scale;
        const len = clamp(finite(ef.radius) || 30, 18, 56) * (0.85 + progress * 0.4) * sc;

        drawGlowSprite(ctx, ap.sx, ap.sy, len * 0.95, '#ff2858', 0.72 * ratio);
        drawAnamorphicFlare(ctx, ap.sx, ap.sy, len * 1.45, 2.2 * sc, '#ff3864', 0.85 * ratio, '#48f2ff');

        ctx.translate(ap.sx, ap.sy);
        ctx.globalAlpha = ratio;
        ctx.lineCap = 'round';
        withAdditive(ctx, () => {
          for (const [ax, ay, bx, by] of [[-len, -len * 0.85, len, len * 0.85], [len, -len * 0.85, -len, len * 0.85]]) {
            ctx.strokeStyle = 'rgba(56, 242, 255, 0.58)';
            ctx.lineWidth = Math.max(2.0, 3.8 * sc);
            ctx.beginPath();
            ctx.moveTo(ax + 2.4 * sc, ay);
            ctx.lineTo(bx + 2.4 * sc, by);
            ctx.stroke();

            ctx.strokeStyle = 'rgba(255, 24, 72, 0.76)';
            ctx.lineWidth = Math.max(4.0, 8.2 * sc);
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.stroke();

            ctx.strokeStyle = '#ff3860';
            ctx.lineWidth = Math.max(2.2, 4.0 * sc);
            ctx.stroke();

            ctx.strokeStyle = '#fff8d4';
            ctx.lineWidth = Math.max(0.95, 1.6 * sc);
            ctx.beginPath();
            ctx.moveTo(ax * 0.88, ay * 0.88);
            ctx.lineTo(bx * 0.88, by * 0.88);
            ctx.stroke();
          }
        });
      } else if (ef.kind === 'crate_drop') {
        // 3D Parachuting Golden Militech Supply Pod descending onto the perspective boulevard!
        const sway = reduced ? 0 : Math.sin(time * 7) * 5;
        const dropZ = ratio * 135;
        const gp = projectPoint(x, y, 0);
        const cp = projectPoint(x + sway, y, dropZ);
        const sc = cp.scale;

        drawWetStreak(ctx, gp.sx, gp.sy, 22 * gp.scale, 28 * gp.scale, '#ffd858', 0.44 * ratio, time, reduced);
        drawGlowSprite(ctx, gp.sx, gp.sy, 22 * gp.scale, '#ffe268', 0.48 * ratio);

        withAdditive(ctx, () => {
          const beacon = ctx.createLinearGradient(gp.sx, gp.sy - 130 * gp.scale, gp.sx, gp.sy);
          beacon.addColorStop(0, 'rgba(255, 224, 96, 0)');
          beacon.addColorStop(0.55, `rgba(255, 214, 78, ${(0.38 * ratio).toFixed(3)})`);
          beacon.addColorStop(1, `rgba(255, 244, 152, ${(0.64 * ratio).toFixed(3)})`);
          ctx.fillStyle = beacon;
          ctx.fillRect(gp.sx - 14 * gp.scale, gp.sy - 130 * gp.scale, 28 * gp.scale, 130 * gp.scale);

          ctx.strokeStyle = `rgba(255, 224, 96, ${(0.85 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.0, 1.7 * gp.scale);
          ctx.beginPath();
          drawEllipse(ctx, gp.sx, gp.sy, 18 * gp.scale, 8 * gp.scale);
          ctx.stroke();
        });

        ctx.fillStyle = `rgba(6, 10, 16, ${(0.45 * (1 - ratio * 0.6)).toFixed(3)})`;
        ctx.beginPath();
        drawEllipse(ctx, gp.sx, gp.sy, (12 - ratio * 5) * gp.scale, (5.5 - ratio * 2) * gp.scale);
        ctx.fill();

        ctx.translate(cp.sx, cp.sy);
        ctx.scale(sc, sc);
        ctx.strokeStyle = '#e8dec4';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(-13, -20); ctx.lineTo(-5, -5);
        ctx.moveTo(13, -20); ctx.lineTo(5, -5);
        ctx.moveTo(0, -23); ctx.lineTo(0, -5);
        ctx.stroke();

        const chGrad = ctx.createLinearGradient(-14, -30, 14, -18);
        chGrad.addColorStop(0, '#fff7dc');
        chGrad.addColorStop(1, '#e8a832');
        ctx.fillStyle = chGrad;
        ctx.strokeStyle = '#985c10';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, -19, 14, Math.PI, Math.PI * 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        rRect(ctx, -9.5, -5.5, 19, 14, 3);
        const cg = ctx.createLinearGradient(-9.5, -5.5, 9.5, 8.5);
        cg.addColorStop(0, '#ffef96');
        cg.addColorStop(0.5, '#e8a428');
        cg.addColorStop(1, '#844b0c');
        ctx.fillStyle = cg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(8, 12, 18, 0.85)';
        ctx.lineWidth = 1.3;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-2, -3, 4, 9.5);
        ctx.fillRect(-6.5, 0.2, 13, 3);
        ctx.fillStyle = '#5cf6ff';
        ctx.fillRect(-8, -4, 2, 2);
        ctx.fillRect(6, -4, 2, 2);
      } else if (ef.kind === 'shield_flash') {
        // 3D Curved Holographic Aegis Energy Dome Wave spanning the lower fortress wall!
        const wy = clamp(finite(ef.y) ?? (ARENA.fenceY - 6), 24, ARENA.fenceY);
        const edge = roadEdgesAtWorldY(wy);
        const sc = edge.scale;
        drawWetStreak(ctx, edge.center, edge.sy - 4 * sc, edge.width * 0.45, 26 * sc, '#58f2ff', 0.36 * ratio, time, reduced);
        withAdditive(ctx, () => {
          const g = ctx.createLinearGradient(0, edge.sy - 26 * sc, 0, edge.sy + 6 * sc);
          g.addColorStop(0, 'rgba(84, 242, 255, 0)');
          g.addColorStop(0.5, `rgba(116, 246, 255, ${(0.56 * ratio).toFixed(3)})`);
          g.addColorStop(1, `rgba(220, 254, 255, ${(0.88 * ratio).toFixed(3)})`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(edge.left, edge.sy + 2);
          ctx.quadraticCurveTo(edge.center, edge.sy - 26 * sc, edge.right, edge.sy + 2);
          ctx.lineTo(edge.right, edge.sy - 8 * sc);
          ctx.quadraticCurveTo(edge.center, edge.sy - 38 * sc, edge.left, edge.sy - 8 * sc);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = `rgba(218, 254, 255, ${(0.96 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.8, (4.2 * ratio + 1.3) * sc);
          ctx.beginPath();
          ctx.moveTo(edge.left, edge.sy);
          ctx.quadraticCurveTo(edge.center, edge.sy - 26 * sc, edge.right, edge.sy);
          ctx.stroke();
        });
      }
      ctx.restore();
    }
  } finally {
    ctx.restore();
  }
}

// =========================================================================
// PART 4: 3D PARTICLE, RING & CYBERPUNK COMBAT NUMBER ENGINE (`createEffects`)
// =========================================================================

export function createEffects() {
  const particles = [];
  const floaters = [];
  const recentFeedback = [];
  const reactions = [];
  const impactPoints=[];
  let feedbackTime = 0;
  const rings = [];
  const decals = [];
  const xpMotes = [];
  const xpFlashes = [];
  const telegraphs = [];
  let decalsDrawnThisFrame = false;
  let salt = 1;
  let currentLang = 'en';
  let overdriveTimer = 0;
  let overdriveFlag = false;

  function setLanguage(lang) {
    currentLang = lang === 'zh' ? 'zh' : 'en';
  }

  function setOverdrive(active) {
    overdriveFlag = Boolean(active);
  }

  function nextSeed(desc, index) {
    salt = (salt + 0x6d2b79f5) >>> 0;
    const x = Math.round((desc.x ?? desc.position?.x ?? 0) * 4);
    const y = Math.round((desc.y ?? desc.position?.y ?? 0) * 4);
    const t = Math.round((desc.time || 0) * 1000);
    return mix(salt ^ Math.imul(t, 0x9e3779b1) ^ Math.imul(x, 0x85ebca6b) ^ Math.imul(y, 0xc2b2ae35) ^ (index * 17));
  }

  function pushParticle(particle) {
    if (particle.x != null && !Number.isFinite(particle.x)) return;
    if (particle.y != null && !Number.isFinite(particle.y)) return;
    particles.push(particle);
  }

  // Persistent fading asphalt impact decals (strictly richOnly: skipped completely on stub ctx!)
  function spawnDecal(x, y, subKind, radius, life, seed) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || y > ARENA.fenceY + 4 || y < CAMERA_3D.worldMinY) return;
    const rad = clamp(Number.isFinite(radius) ? radius : 16, 6, 56);
    const dur = clamp(Number.isFinite(life) ? life : 2.2, 0.8, 3.6);
    // Merge nearby decals of the same kind so intense boss focus-fire stays crisp and bounded
    for (let i = decals.length - 1; i >= 0; i--) {
      const d = decals[i];
      if (d.subKind === subKind && Math.hypot(d.x - x, d.y - y) <= 13) {
        d.radius = Math.min(54, Math.max(d.radius, rad));
        d.life = Math.max(d.life, dur);
        d.maxLife = Math.max(d.maxLife, dur);
        return;
      }
    }
    decals.push({
      x,
      y,
      subKind,
      radius: rad,
      life: dur,
      maxLife: dur,
      seed: (seed >>> 0) || 1,
      richOnly: true,
    });
  }

  function pushRing(x, y, radius, grow, color, life, weight, veil, richOnly = false) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(radius > 0)) return;
    rings.push({
      x: Math.round(x),
      y: Math.round(y),
      r: radius,
      r0: radius,
      vr: grow,
      color,
      life,
      maxLife: life,
      weight: weight > 1 ? 2 : 1,
      veil: Number.isFinite(veil) ? veil : 0.95,
      richOnly: Boolean(richOnly),
    });
  }

  function pushStreak(x, y, ux, uy, length, palette, crit, life) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if ((ux | 0) === 0 && (uy | 0) === 0) return;
    pushParticle({
      kind: 'streak',
      x: Math.round(x),
      y: Math.round(y),
      z: 14,
      ux: ux | 0,
      uy: uy | 0,
      length: Math.max(6, Math.min(16, length | 0)),
      shaft: palette.hot,
      head: crit ? '#ffe56a' : palette.core,
      edge: palette.dim,
      life,
      maxLife: life,
      crit: !!crit,
      trail: true,
      markWhenReduced: true,
      motionOnly: false,
    });
  }

  function pushNeedle(x, y, ux, uy, length, palette, crit, life) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if ((ux | 0) === 0 && (uy | 0) === 0) return;
    pushParticle({
      kind: 'needle',
      x: Math.round(x),
      y: Math.round(y),
      z: 15,
      ux: ux | 0,
      uy: uy | 0,
      length: Math.max(10, Math.min(18, length | 0)),
      shaft: palette.hot,
      head: crit ? '#ffe56a' : palette.core,
      edge: palette.dim,
      life,
      maxLife: life,
      crit: !!crit,
      trail: true,
      markWhenReduced: true,
      motionOnly: false,
    });
  }

  function pushBurst(x, y, radius, palette, life, crit) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    pushParticle({
      kind: 'burst',
      x: Math.round(x),
      y: Math.round(y),
      z: 12,
      radius: Math.max(5, Math.min(9, radius | 0)),
      color: palette.hot,
      core: palette.core,
      edge: palette.mid,
      shaft: palette.hot,
      life,
      maxLife: life,
      crit: !!crit,
      trail: true,
      markWhenReduced: true,
      motionOnly: false,
    });
  }

  function pushJump(points, palette, life, mark) {
    if (!points || points.length < 2) return;
    const clean = [];
    for (let i = 0; i < points.length && clean.length < 4; i++) {
      const point = points[i];
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      clean.push({ x: point.x, y: point.y });
    }
    if (clean.length < 2) return;
    const placed = !!(mark && Number.isFinite(mark.x) && Number.isFinite(mark.y));
    pushParticle({
      kind: 'jump',
      x: clean[0].x,
      y: clean[0].y,
      points: clean,
      color: palette.core,
      edge: palette.hot,
      shaft: palette.hot,
      core: palette.core,
      crit: !!(mark && mark.crit),
      trail: true,
      markWhenReduced: placed,
      markX: placed ? mark.x : null,
      markY: placed ? mark.y : null,
      life,
      maxLife: life,
      motionOnly: false,
    });
  }

  function kinkedJump(x0, y0, x1, y1) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (!(dist >= 8)) {
      return [
        { x: x1 - 9, y: y1 + 3 },
        { x: x1 - 3, y: y1 - 4 },
        { x: x1 + 3, y: y1 + 2 },
        { x: x1 + 9, y: y1 - 7 },
      ];
    }
    const px = -dy / dist;
    const py = dx / dist;
    const amp = Math.min(9, Math.max(5, dist * 0.18));
    return [
      { x: x0, y: y0 },
      { x: x0 + dx * 0.33 + px * amp, y: y0 + dy * 0.33 + py * amp },
      { x: x0 + dx * 0.66 - px * amp, y: y0 + dy * 0.66 - py * amp },
      { x: x1, y: y1 },
    ];
  }

  function aimedJump(x, y, ux, uy) {
    const px = -uy;
    const py = ux;
    const len = 12;
    return [
      { x, y },
      { x: x + ux * 4 + px * 4, y: y + uy * 4 + py * 4 },
      { x: x + ux * 8 - px * 4, y: y + uy * 8 - py * 4 },
      { x: x + ux * len, y: y + uy * len },
    ];
  }

  function pushFlash(x, y, life) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    pushParticle({ kind: 'flash', x: Math.round(x), y: Math.round(y), z: 16, life, maxLife: life, motionOnly: false });
  }

  function pushImpact(x, y, arm, palette, crit, life) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    pushParticle({
      kind: 'impact',
      x: Math.round(x),
      y: Math.round(y),
      z: 15,
      arm: Math.max(3, Math.min(7, arm | 0)),
      color: palette.hot,
      core: palette.core,
      crit: !!crit,
      life,
      maxLife: life,
      motionOnly: false,
    });
  }

  function pushNotch(x, y, heavy, life) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    pushParticle({ kind: 'notch', x: Math.round(x), y: Math.round(y), z: 10, heavy: !!heavy, life, maxLife: life, motionOnly: false });
  }

  function pushSpark(x, y, angle, speed, color, life, size, gravity, extra = {}) {
    pushParticle({
      kind: 'spark',
      x,
      y,
      px: x,
      py: y,
      z: extra.z ?? 12,
      pz: extra.z ?? 12,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      vz: extra.vz ?? (45 + (size || 2) * 18),
      gz: extra.gz ?? 240,
      bounce: extra.bounce ?? 0.52,
      size,
      color,
      life,
      maxLife: life,
      gravity,
      motionOnly: true,
      richOnly: Boolean(extra.richOnly),
    });
  }

  function burst(x, y, count, speed, gravity, upward, color, life, seed, size) {
    for (let i = 0; i < count; i++) {
      const roll = rand01(seed + i * 19);
      const angle = upward ? -Math.PI / 2 + (roll - 0.5) * Math.PI : roll * Math.PI * 2;
      const varied = speed * (0.55 + rand01(seed + i * 31) * 0.7);
      const vz = upward ? (95 + rand01(seed + i * 43) * 80) : (42 + rand01(seed + i * 43) * 85);
      pushSpark(x, y, angle, varied, color, life, size, gravity, {
        z: 10 + rand01(seed + i * 53) * 10,
        vz,
        gz: upward && gravity < 0 ? 110 : 260,
        bounce: 0.54,
      });
    }
  }

  // Rich-only 3D cinematic atmosphere layers (smoke wisps, asphalt splatters, frost shards)
  function spawnSmokeWisp(x, y, count, seed, tint = '#1c2430', life = 0.58) {
    for (let i = 0; i < count; i++) {
      const r1 = rand01(seed + i * 71);
      const r2 = rand01(seed + i * 83);
      pushParticle({
        kind: 'smoke',
        x: x + (r1 - 0.5) * 14,
        y: y + (r2 - 0.5) * 10,
        z: 8 + i * 5,
        vx: (r1 - 0.5) * 18,
        vy: (r2 - 0.5) * 10,
        vz: 26 + r1 * 24,
        radius: 5 + r2 * 6,
        grow: 14 + r1 * 10,
        color: tint,
        life,
        maxLife: life,
        motionOnly: true,
        richOnly: true,
      });
    }
  }

  function spawnSplatter(x, y, count, color, seed) {
    for (let i = 0; i < count; i++) {
      const a = rand01(seed + i * 61) * Math.PI * 2;
      const dist = 4 + rand01(seed + i * 73) * 16;
      pushParticle({
        kind: 'splatter',
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist * 0.7,
        z: 0,
        radius: 2.2 + rand01(seed + i * 89) * 3.8,
        color,
        life: 0.72,
        maxLife: 0.72,
        motionOnly: true,
        richOnly: true,
      });
    }
  }

  function spawnFrostShards(x, y, count, seed, opts = {}) {
    const sizeScale = Number.isFinite(opts.sizeScale) ? opts.sizeScale : 1;
    const lifeBase = Number.isFinite(opts.life) ? opts.life : 0.44;
    const palette = Array.isArray(opts.colors) && opts.colors.length ? opts.colors : ['#b8f8ff', '#64e2ff'];
    const shadowColor = opts.shadowColor || '#1b6eb8';
    const vzBoost = Number.isFinite(opts.vzBoost) ? opts.vzBoost : 0;
    for (let i = 0; i < count; i++) {
      const a = rand01(seed + i * 47) * Math.PI * 2;
      const spd = (46 + rand01(seed + i * 59) * 62) * (opts.speedScale || 1);
      pushParticle({
        kind: 'shard',
        x,
        y,
        z: 14,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd * 0.72,
        vz: 58 + vzBoost + rand01(seed + i * 67) * 76,
        gz: opts.gz ?? 240,
        spin: (rand01(seed + i * 79) - 0.5) * 16,
        angle: a,
        size: (3.2 + rand01(seed + i * 83) * 2.6) * sizeScale,
        color: palette[i % palette.length],
        shadowColor,
        life: lifeBase + rand01(seed + i * 97) * 0.16,
        maxLife: lifeBase + 0.16,
        motionOnly: true,
        richOnly: true,
      });
    }
  }

  // Rich-only directional kinetic ichor/debris chunks with wet-asphalt bounce
  function spawnGibs(x, y, count, color, seed, opts = {}) {
    const dirY = Number.isFinite(opts.dirY) ? opts.dirY : -1;
    const highlight = opts.highlight || '#88182e';
    for (let i = 0; i < count; i++) {
      const spread = (rand01(seed + i * 41) - 0.5) * 2.1;
      const baseAngle = dirY < 0 ? (-Math.PI * 0.5 + spread) : (rand01(seed + i * 43) * Math.PI * 2);
      const spd = 48 + rand01(seed + i * 53) * 78;
      const life = 0.48 + rand01(seed + i * 61) * 0.24;
      pushParticle({
        kind: 'gib',
        x,
        y,
        z: 10 + rand01(seed + i * 29) * 10,
        vx: Math.cos(baseAngle) * spd,
        vy: Math.sin(baseAngle) * spd * 0.78,
        vz: 54 + rand01(seed + i * 71) * 72,
        gz: 280,
        bounce: 0.36,
        angle: baseAngle,
        spin: (rand01(seed + i * 83) - 0.5) * 14,
        size: 2.3 + rand01(seed + i * 97) * 2.2,
        color,
        highlight,
        life,
        maxLife: life,
        motionOnly: true,
        richOnly: true,
      });
    }
  }

  // Rich-only flying glowing XP motes that pop outward with mini bounce then magnetically curve into top XP bar (180, 52)
  function spawnXpMotes(wx, wy, count, isMajor, seed) {
    if (!(count > 0) || !Number.isFinite(wx) || !Number.isFinite(wy)) return;
    const cssPal = readCssPalette();
    const xpCyan = cssPal.xp || cssPal.cyan || '#38f2ff';
    const xpGold = cssPal.gold || '#ffe45c';
    const p = projectPoint(wx, wy, 14);
    for (let i = 0; i < count; i++) {
      const r1 = rand01(seed + i * 31);
      const r2 = rand01(seed + i * 47);
      const r3 = rand01(seed + i * 67);
      const ang = -Math.PI * 0.5 + (r1 - 0.5) * Math.PI * 1.45;
      const popSpd = (isMajor ? 62 : 42) + r2 * (isMajor ? 74 : 52);
      const gold = isMajor && (i % 3 === 0);
      const life = (isMajor ? 1.15 : 0.96) + r3 * 0.24;
      xpMotes.push({
        sx: p.sx,
        sy: p.sy,
        px: p.sx,
        py: p.sy,
        groundSy: p.sy + 5 + r2 * 7,
        vx: Math.cos(ang) * popSpd,
        vy: -36 - r2 * 56,
        popDur: 0.16 + r3 * 0.12,
        age: 0,
        bounced: false,
        curveSign: (i & 1) === 0 ? 1 : -1,
        targetX: XP_BAR_TARGET_X + (r1 - 0.5) * 44,
        targetY: XP_BAR_TARGET_Y + (r2 - 0.5) * 4,
        color: gold ? xpGold : xpCyan,
        core: gold ? '#fff9d6' : '#e6ffff',
        radius: isMajor ? (3.0 + r3 * 1.1) : (2.3 + r3 * 0.8),
        life,
        maxLife: life,
        richOnly: true,
      });
    }
  }

  function pushXpArrivalFlash(sx, sy, color) {
    // Coalesce closely timed XP arrivals so the bar pulses cleanly without stacking rings
    for (let i = xpFlashes.length - 1; i >= 0; i--) {
      const f = xpFlashes[i];
      if (f.life > f.maxLife * 0.55) {
        f.life = f.maxLife;
        f.radius = Math.min(18, f.radius + 2.2);
        return;
      }
    }
    xpFlashes.push({
      sx,
      sy,
      radius: 8,
      color,
      life: 0.22,
      maxLife: 0.22,
    });
  }

  function pushArc(x0, y0, x1, y1, color, life, jitter, seed, richOnly = false) {
    if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) return;
    if (Math.hypot(x1 - x0, y1 - y0) < 6) return;
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const segs = Math.max(2, Math.min(8, Math.round(dist / 18)));
    const points = [{ x: x0, y: y0 }];
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      const jx = (rand01(seed + i * 13) - 0.5) * jitter;
      const jy = (rand01(seed + i * 29) - 0.5) * jitter;
      points.push({ x: x0 + (x1 - x0) * t + jx, y: y0 + (y1 - y0) * t + jy });
    }
    points.push({ x: x1, y: y1 });
    particles.push({ kind: 'arc', points, color, life, maxLife: life, trail: true, motionOnly: false, richOnly: Boolean(richOnly) });
  }

  function pushPlus(x, y, arm, color, core, life) {
    pushParticle({ kind: 'plus', x, y, z: 14, arm, color, core, life, maxLife: life, motionOnly: false });
  }

  function pushBlock(x, y, w, h, color, life) {
    pushParticle({ kind: 'block', x, y, z: 14, w, h, color, life, maxLife: life, motionOnly: false });
  }

  function pushPips(x, y, count, color, life) {
    if (!(count > 0)) return;
    pushParticle({ kind: 'pips', x, y, z: 10, count: Math.max(1, Math.min(4, count)), color, life, maxLife: life, motionOnly: false });
  }

  // Merge the same type of damage on the same target within 160 ms.
  function findFloater(x, y, z, channel, crit, color, isPercentHp, execute, targetId, pointBlank) {
    if ((crit || pointBlank) && !targetId) return null;
    const pNew = projectPoint(x, y, z);
    const maxDistSq = 24 * 24;
    for (let i = floaters.length - 1; i >= 0; i--) {
      const floater = floaters[i];
      if (floater.isPopup || floater.richOnly || floater.crit !== crit || floater.pointBlank !== pointBlank) continue;
      if (floater.channel !== channel) continue;
      if (floater.isPercentHp !== isPercentHp || floater.execute !== execute) continue;
      if (color && floater.color !== color) continue;
      if ((floater.aggAge ?? (floater.maxLife - floater.life)) > NON_CRIT_AGG_WINDOW_SEC) continue;
      if (targetId && floater.targetId) {
        if (floater.targetId === targetId) return floater;
        continue;
      }
      const ax = floater.anchorX ?? floater.originX;
      const ay = floater.anchorY ?? floater.originY;
      const pOld = projectPoint(ax, ay, floater.z ?? z);
      const sdx = pOld.sx - pNew.sx;
      const sdy = pOld.sy - pNew.sy;
      if (sdx * sdx + sdy * sdy <= maxDistSq) return floater;
    }
    return null;
  }

  function pushFloater(x, y, rawAmount, color, scale, crit, channel, life, seed, extra = {}) {
    if (!extra.isPopup && !(rawAmount > 0)) return;
    const anchorX = x;
    const anchorY = y - (channel === 'fence' ? 20 : 12);
    const startZ = extra.isPopup ? 28 : (crit ? 26 : 18);
    const isPct = Boolean(extra.isPercentHp);
    const isExec = Boolean(extra.execute);
    const isPointBlank = Boolean(extra.pointBlank);
    const targetId = extra.targetId || null;
    if (!extra.isPopup && !extra.richOnly) {
      const recent = findFloater(anchorX, anchorY, startZ, channel, Boolean(crit), color, isPct, isExec, targetId, isPointBlank);
      if (recent) {
        recent.amount = (recent.amount || 0) + rawAmount;
        recent.life = Math.min(recent.maxLife, Math.max(recent.life, recent.maxLife * 0.88));
        recent.aggAge = 0;
        recent.x = recent.originX = anchorX;
        recent.y = recent.originY = recent.anchorY = anchorY;
        recent.z = Math.min(startZ+12, recent.z);
        recent.scale = Math.min(2.75, Math.max(recent.scale, scale) + 0.08);
        recent.mergePop = 0.14;
        recent.hits = (recent.hits || 1) + 1;
        return;
      }
    }
    const jitter = (rand01(seed) - 0.5) * (extra.isPopup ? 10 : 8);
    const originX = Math.round(anchorX + jitter);
    const originY = Math.round(anchorY);
    floaters.push({
      x: originX,
      y: originY,
      z: startZ,
      originX,
      originY,
      originZ: startZ,
      anchorX,
      anchorY,
      rxDrift: extra.isPopup ? 0 : (rand01(seed + 19) - 0.5) * (crit ? 22 : 16),
      amount: rawAmount || 0,
      popupTag: extra.popupTag || '',
      customTextEn: extra.customTextEn || '',
      customTextZh: extra.customTextZh || '',
      visualCluster: extra.visualCluster,
      badge: Boolean(extra.badge),
      richOnly: Boolean(extra.richOnly),
      isPopup: Boolean(extra.isPopup),
      isPercentHp: isPct,
      pointBlank: isPointBlank,
      targetId,
      aggAge: 0,
      color,
      scale,
      crit: Boolean(crit),
      execute: isExec,
      channel,
      vy: extra.isPopup ? -28 : (crit ? -26 : -22),
      vz: extra.isPopup ? 42 : (crit ? 46 : 34),
      mergePop: 0,
      hits: 1,
      life,
      maxLife: life,
    });
  }

  function showNumber(desc, x, y, seed, palette) {
    if (desc.damage != null && desc.damage > 0) {
      const color = damageColorFor(desc, palette);
      const lift = desc.crit ? 16 : desc.isPercentHp ? 12 : 4;
      const nx = desc.behavior === 'poison' ? x + 12 : desc.behavior === 'fire' ? x - 6 : x;
      const scale = desc.crit ? 3.0 : desc.isPercentHp ? 2.5 : desc.isWeak ? 2.3 : desc.isResist ? 1.65 : 2.0;
      const life = desc.crit ? 0.68 : desc.isPercentHp ? 0.62 : 0.52;
      pushFloater(nx, y - lift, desc.damage, color, scale, desc.crit, 'hit', life, seed, {
        execute: desc.execute === true,
        isPercentHp: desc.isPercentHp === true,
        pointBlank: desc.pointBlank === true,
        targetId: desc.targetId || null,
      });
      return;
    }
    if (desc.heal != null && desc.heal > 0) {
      pushFloater(x, y, desc.heal, PALETTES.heal.hot, 2.0, false, 'heal', 0.52, seed);
    }
  }

  function spawnPopup(desc, seed) {
    const style = POPUP_STYLES[desc.tag];
    if (!style) return;
    const point = visualPoint(desc) || { x: ARENA.width / 2, y: ARENA.fenceY - 24 };
    const pin = projectPoint(point.x, point.y, 18);
    if (!admitFeedback(recentFeedback,desc.tag,pin.sx,pin.sy,feedbackTime)) return;
    pushFloater(
      point.x,
      point.y - 14,
      0,
      style.color,
      style.scale,
      Boolean(style.crit),
      'popup',
      style.life,
      seed,
      { isPopup: true, popupTag: desc.tag }
    );
    if (desc.tag === 'instakill') {
      pushFlash(point.x, point.y, 0.36);
      pushRing(point.x, point.y, 16, 62, '#ff2e52', 0.38, 2);
      burst(point.x, point.y, 10, 92, 0, false, '#ff4868', 0.36, seed, 2);
      spawnSplatter(point.x, point.y, 4, '#5a0c1c', seed + 91);
    } else if (desc.tag === 'teleport') {
      pushRing(point.x, point.y, 14, 46, '#d678ff', 0.34, 2);
    } else if (desc.tag === 'shield_break') {
      pushRing(point.x, point.y, 12, 48, '#6eeaff', 0.32, 2);
      burst(point.x, point.y, 7, 72, 24, false, '#8cf4ff', 0.3, seed, 2);
      spawnFrostShards(point.x, point.y, 5, seed + 41);
    } else if (desc.tag === 'wall_immune' || desc.tag === 'deflect') {
      pushRing(point.x, point.y, 12, 42, style.color, 0.3, 2);
    }
  }

  function spawnSkillCast(desc, seed) {
    const point = visualPoint(desc) || { x: ARENA.width / 2, y: ARENA.fenceY - 20 };
    const palette = paletteFor(desc.skillId || desc.element, behaviorFrom(desc.skillId || desc.element));
    const sk = desc.skillId;
    if (sk === 'electro_pierce' || sk === 'arc_electron') {
      const target = desc.target || point;
      pushArc(target.x + ((seed & 7) - 3) * 4, 4, target.x, target.y, '#ffffff', 0.28, 16, seed);
      pushRing(target.x, target.y, 12, 48, '#ffe85c', 0.34, 2);
      pushFlash(target.x, target.y, 0.24);
      spawnDecal(target.x, target.y, 'plasma', 16, 2.0, seed + 19);
    } else if (sk === 'thermobaric' || sk === 'fuel_bomb') {
      pushRing(point.x, point.y, 14, 52, PALETTES.fire.hot, 0.34, 2);
      burst(point.x, point.y, 8, 72, -26, true, PALETTES.fire.hot, 0.34, seed, 2);
      spawnSmokeWisp(point.x, point.y, 3, seed + 29, '#24181c', 0.56);
      spawnDecal(point.x, point.y, 'scorch', 22, 2.6, seed + 31);
    } else if (sk === 'dry_ice' || sk === 'ice_storm') {
      pushRing(point.x, point.y, 14, 54, PALETTES.ice.hot, 0.34, 2);
      burst(point.x, point.y, 8, 68, -16, true, PALETTES.ice.hot, 0.32, seed, 2);
      spawnFrostShards(point.x, point.y, 5, seed + 37);
      spawnDecal(point.x, point.y, 'frost', 22, 2.4, seed + 41);
    } else if (sk === 'cyclone' || sk === 'air_blade') {
      pushRing(point.x, point.y, 16, 60, PALETTES.wind.hot, 0.36, 2);
      burst(point.x, point.y, 6, 64, 0, false, PALETTES.wind.hot, 0.3, seed, 2);
    } else if (sk === 'high_energy_ray' || sk === 'guided_laser') {
      const target = desc.target || point;
      pushRing(target.x, target.y, 14, 56, PALETTES.energy.hot, 0.36, 2);
      pushFlash(target.x, target.y, 0.26);
      spawnDecal(target.x, target.y, 'plasma', 20, 2.2, seed + 43);
    } else if (sk === 'airstrike') {
      const target = desc.target || point;
      pushRing(target.x, target.y, 18, 74, '#ff7834', 0.42, 2);
      burst(target.x, target.y, 10, 86, 16, false, '#ff9a3c', 0.38, seed, 2);
      spawnSmokeWisp(target.x, target.y, 4, seed + 47, '#22181c', 0.64);
      spawnDecal(target.x, target.y, 'scorch', 32, 3.0, seed + 53);
    } else {
      pushRing(point.x, point.y, 12, 46, palette.hot, 0.32, 2);
      burst(point.x, point.y, 6, 60, 0, false, palette.hot, 0.28, seed, 2);
    }
  }

  function spawnEliteDrop(desc, seed) {
    const point = visualPoint(desc) || { x: ARENA.width / 2, y: 220 };
    pushRing(point.x, point.y, 16, 76, '#ffe45c', 0.52, 2);
    pushRing(point.x, point.y, 8, 48, '#ffffff', 0.42, 2);
    pushFlash(point.x, point.y, 0.38);
    burst(point.x, point.y, 14, 96, -18, false, '#ffe45c', 0.48, seed, 2);
  }

  function spawnWallSkill(desc, seed) {
    const x = desc.x != null ? desc.x : ARENA.width / 2;
    const y = desc.y != null ? desc.y : (ARENA.fenceY - 8);
    const id = desc.wallSkillId;
    if (id === 'shockwave') {
      spawnFenceSurge(desc, seed);
    } else if (id === 'fire_moat') {
      pushParticle({ kind: 'glowline', y: ARENA.fenceY - 12, color: PALETTES.fire.hot, broken: false, life: 0.5, maxLife: 0.5, motionOnly: false });
      burst(x, y - 6, 10, 74, -30, true, PALETTES.fire.hot, 0.38, seed, 2);
    } else if (id === 'repair_drone') {
      pushRing(x, y, 12, 42, PALETTES.heal.hot, 0.38, 2);
      burst(x, y, 6, 46, -24, true, PALETTES.heal.hot, 0.36, seed, 2);
    } else if (id === 'electric_fence') {
      pushParticle({ kind: 'glowline', y: ARENA.fenceY - 14, color: '#ffe85c', broken: false, life: 0.36, maxLife: 0.36, motionOnly: false });
      burst(x, y - 4, 7, 68, 0, false, '#8cf4ff', 0.28, seed, 2);
    } else if (id === 'warp_counter') {
      pushRing(x, y - 10, 14, 52, '#d678ff', 0.38, 2);
    } else {
      pushRing(x, y, 12, 46, PALETTES.aegis.hot, 0.34, 2);
    }
  }

  function spawnShot(desc, seed = 1) {
    const point = visualPoint(desc);
    if (!point) return;
    const palette = paletteFor(desc.element, desc.behavior);
    const aim = shotOctant(desc, point);
    const life = desc.crit ? 0.2 : 0.16;
    if (desc.delivery === 'pierce') {
      pushNeedle(point.x, point.y, aim.x, aim.y, desc.crit ? 16 : 13, palette, desc.crit, life);
    } else if (desc.delivery === 'splash') {
      pushBurst(point.x, point.y, 6, palette, life, desc.crit);
    } else if (desc.delivery === 'chain') {
      pushJump(aimedJump(point.x, point.y, aim.x, aim.y), palette, life, { x: point.x, y: point.y, crit: desc.crit });
    } else {
      pushStreak(point.x, point.y, aim.x, aim.y, desc.crit ? 14 : 10, palette, desc.crit, life);
    }
    // Rich-only golden-cyan optical spark trail bursts during Overdrive (strictly skipped on stub ctx!)
    if (overdriveFlag || overdriveTimer > 0) {
      const baseAng = Number.isFinite(desc.angle) ? desc.angle : Math.atan2(aim.y || -1, aim.x || 0);
      const sparkCount = desc.isSplit ? 2 : 4;
      for (let i = 0; i < sparkCount; i++) {
        const spread = (rand01(seed + 311 + i * 23) - 0.5) * 0.44;
        const spd = 115 + rand01(seed + 331 + i * 29) * 85;
        const col = i === 0 ? '#ffffff' : (i % 2 === 1 ? '#4cf6ff' : '#ffe45c');
        pushSpark(point.x, point.y, baseAng + spread, spd, col, 0.18 + rand01(seed + 353 + i * 19) * 0.10, i === 0 ? 1.7 : 2.1, 0, {
          z: 22,
          vz: 26 + rand01(seed + 373 + i * 17) * 34,
          gz: 190,
          bounce: 0.35,
          richOnly: true,
        });
      }
    }
  }

  function spawnHit(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    const palette = paletteFor(desc.element, desc.behavior);
    if (!admitImpact(impactPoints,point.x,point.y,desc.crit,feedbackTime)) {
      showNumber(desc,point.x,point.y,seed,palette);
      return;
    }
    if (desc.delivery === 'pierce') {
      const aim = shotOctant(desc, point);
      pushNeedle(point.x, point.y, aim.x, aim.y, desc.crit ? 16 : 14, palette, desc.crit, 0.22);
    } else if (desc.delivery === 'splash') {
      const radius = desc.splash > 0 ? desc.splash : 12;
      pushRing(point.x, point.y, radius, desc.splash > 0 ? 10 : 16, palette.mid, 0.28, 2);
      pushBurst(point.x, point.y, 7, palette, 0.24, desc.crit);
    } else if (desc.delivery === 'chain') {
      const mark = { x: point.x, y: point.y, crit: desc.crit };
      if (desc.points.length) {
        const hops = Math.min(desc.points.length, desc.chain > 0 ? desc.chain : desc.points.length, 3);
        let prev = point;
        for (let i = 0; i < hops; i++) {
          const hop = desc.points[i];
          pushJump(kinkedJump(prev.x, prev.y, hop.x, hop.y), palette, 0.18, i === 0 ? mark : null);
          prev = hop;
        }
      } else if (desc.target) {
        pushJump(kinkedJump(point.x, point.y, desc.target.x, desc.target.y), palette, 0.18, mark);
      } else {
        pushJump(kinkedJump(point.x, point.y, point.x, point.y), palette, 0.18, mark);
      }
    } else {
      if (desc.splash > 0) pushRing(point.x, point.y, desc.splash, 10, palette.mid, 0.28, 2);
      pushImpact(point.x, point.y, desc.crit ? 6 : 4, palette, desc.crit, desc.crit ? 0.28 : 0.2);
      if (desc.points.length && (desc.behavior === 'lightning' || desc.behavior === 'electric' || desc.chain > 0)) {
        const hops = Math.min(desc.points.length, desc.chain > 0 ? desc.chain : 1, 3);
        for (let i = 0; i < hops; i++) {
          const hop = desc.points[i];
          pushArc(point.x, point.y, hop.x, hop.y, palette.core, 0.12, 10, seed + i * 9);
        }
      }
    }
    if (desc.crit) {
      pushFlash(point.x, point.y, 0.36);
      pushRing(point.x, point.y, 13, 34, '#ffe56a', 0.34, 2);
    }
    // Rich-only elemental impact micro-sparks & persistent fading asphalt decals (strictly skipped on stub ctx!)
    const hitSparkCol = desc.crit ? '#ffe44d' : palette.hot;
    for (let s = 0; s < (desc.crit ? 5 : 2); s++) {
      const ang = rand01(seed + 101 + s * 23) * Math.PI * 2;
      const spd = 48 + rand01(seed + 113 + s * 31) * 62;
      pushSpark(point.x, point.y, ang, spd, hitSparkCol, 0.34, desc.crit ? 2.2 : 1.6, 0, {
        z: 14,
        vz: 60 + rand01(seed + 127 + s * 17) * 75,
        gz: 280,
        bounce: 0.56,
        richOnly: true,
      });
    }
    if (overdriveFlag || overdriveTimer > 0) {
      for (let s = 0; s < 2; s++) {
        const ang = rand01(seed + 419 + s * 37) * Math.PI * 2;
        const spd = 72 + rand01(seed + 431 + s * 41) * 68;
        pushSpark(point.x, point.y, ang, spd, s === 0 ? '#4cf6ff' : '#ffe45c', 0.24, 1.9, 0, {
          z: 16,
          vz: 54 + rand01(seed + 443 + s * 19) * 56,
          gz: 240,
          bounce: 0.45,
          richOnly: true,
        });
      }
    }
    if (desc.behavior === 'ice' || desc.behavior === 'frost') {
      spawnFrostShards(point.x, point.y, desc.crit ? 4 : 2, seed + 151);
      if (desc.crit || desc.splash > 0) spawnDecal(point.x, point.y, 'frost', desc.splash > 0 ? Math.min(28, desc.splash * 0.7) : 14, 2.0, seed + 157);
    } else if (desc.behavior === 'fire') {
      spawnSmokeWisp(point.x, point.y, 1, seed + 163, '#26181c', 0.42);
      if (desc.crit || desc.splash > 0) spawnDecal(point.x, point.y, 'scorch', desc.splash > 0 ? Math.min(30, desc.splash * 0.72) : 14, 2.2, seed + 167);
    } else if (desc.behavior === 'poison') {
      if (desc.crit || desc.splash > 0) spawnDecal(point.x, point.y, 'acid', desc.splash > 0 ? Math.min(26, desc.splash * 0.65) : 13, 2.1, seed + 171);
    } else if (desc.behavior === 'electric' || desc.behavior === 'lightning' || desc.behavior === 'energy') {
      if (desc.crit) spawnDecal(point.x, point.y, 'plasma', 14, 1.8, seed + 175);
    } else if (desc.crit) {
      spawnSplatter(point.x, point.y, 2, '#3a101a', seed + 173);
    }

    if (desc.reaction === 'steam') {
      pushRing(point.x, point.y, 14, 42, PALETTES.steam.hot, 0.36, 2);
      burst(point.x, point.y, 7, 46, -42, true, PALETTES.steam.hot, 0.34, seed + 11, 2);
      spawnSmokeWisp(point.x, point.y, 3, seed + 181, '#c4e8f8', 0.48);
    } else if (desc.reaction === 'catalyst') {
      pushRing(point.x, point.y, 12, 46, PALETTES.catalyst.hot, 0.36, 2);
      burst(point.x, point.y, 7, 64, 0, false, PALETTES.catalyst.mid, 0.3, seed + 13, 2);
    }
    showNumber(desc, point.x, point.y, seed, palette);
    if (desc.stacks >= 2) pushPips(point.x + 8, point.y + 8, Math.min(4, desc.stacks), palette.mid, 0.36);
  }

  function spawnElementalDeath(point, behavior, tier, seed) {
    const isBoss = tier === 'boss';
    const isElite = tier === 'elite';
    if (behavior === 'fire') {
      // Fire kill: rising ember ash burst + charred scorch decal
      const emberCount = isBoss ? 14 : isElite ? 8 : 5;
      for (let i = 0; i < emberCount; i++) {
        const ang = -Math.PI * 0.5 + (rand01(seed + i * 29) - 0.5) * Math.PI * 1.1;
        const spd = 28 + rand01(seed + i * 43) * 58;
        pushSpark(point.x, point.y, ang, spd, i % 2 === 0 ? '#ff7c28' : '#ffd858', 0.52 + rand01(seed + i * 59) * 0.24, isBoss ? 2.8 : 2.1, -55, {
          z: 12,
          vz: 82 + rand01(seed + i * 67) * 78,
          gz: 90,
          bounce: 0.2,
          richOnly: true,
        });
      }
      spawnSmokeWisp(point.x, point.y, isBoss ? 4 : isElite ? 2 : 1, seed + 311, '#261414', 0.56);
      spawnDecal(point.x, point.y, 'scorch', isBoss ? 38 : isElite ? 24 : 16, isBoss ? 3.2 : 2.2, seed + 313);
    } else if (behavior === 'ice' || behavior === 'frost') {
      // Ice/Frost kill: faceted flying crystal shatter chunks + frost rime decal
      spawnFrostShards(point.x, point.y, isBoss ? 14 : isElite ? 9 : 6, seed + 317, {
        sizeScale: isBoss ? 1.38 : isElite ? 1.16 : 1.04,
        speedScale: isBoss ? 1.35 : 1.08,
        life: isBoss ? 0.62 : 0.48,
        vzBoost: isBoss ? 45 : 14,
      });
      spawnSmokeWisp(point.x, point.y, isBoss ? 3 : 1, seed + 331, '#c4e8f8', 0.44);
      spawnDecal(point.x, point.y, 'frost', isBoss ? 38 : isElite ? 24 : 17, isBoss ? 3.0 : 2.2, seed + 337);
    } else if (behavior === 'electric' || behavior === 'lightning' || behavior === 'energy') {
      // Electric/Energy kill: crackling cyan death arcs + plasma scorch
      const arcCol = behavior === 'energy' ? '#e47eff' : '#6cf4ff';
      const arcCount = isBoss ? 5 : isElite ? 4 : 2;
      for (let i = 0; i < arcCount; i++) {
        const a = ((i + rand01(seed + i * 37) * 0.6) / arcCount) * Math.PI * 2;
        const reach = (isBoss ? 36 : isElite ? 26 : 18) + rand01(seed + i * 53) * 14;
        pushArc(point.x, point.y, point.x + Math.cos(a) * reach, point.y + Math.sin(a) * reach * 0.72, arcCol, 0.24, 12, seed + 347 + i * 19, true);
      }
      const zapCount = isBoss ? 10 : isElite ? 6 : 4;
      for (let i = 0; i < zapCount; i++) {
        const a = rand01(seed + i * 71) * Math.PI * 2;
        pushSpark(point.x, point.y, a, 72 + rand01(seed + i * 83) * 74, i % 2 === 0 ? arcCol : '#ffe85c', 0.28, 1.9, 0, {
          z: 14,
          vz: 48 + rand01(seed + i * 89) * 64,
          gz: 220,
          bounce: 0.45,
          richOnly: true,
        });
      }
      spawnDecal(point.x, point.y, 'plasma', isBoss ? 36 : isElite ? 22 : 16, isBoss ? 3.0 : 2.1, seed + 353);
    } else if (behavior === 'poison') {
      spawnSplatter(point.x, point.y, isBoss ? 6 : 4, '#2d6816', seed + 359);
      const bub = isBoss ? 8 : 4;
      for (let i = 0; i < bub; i++) {
        const a = -Math.PI * 0.5 + (rand01(seed + i * 41) - 0.5) * 1.8;
        pushSpark(point.x, point.y, a, 24 + rand01(seed + i * 47) * 34, '#a8f04a', 0.42, 2.0, -32, {
          z: 10,
          vz: 54 + rand01(seed + i * 53) * 44,
          gz: 100,
          bounce: 0.2,
          richOnly: true,
        });
      }
      spawnDecal(point.x, point.y, 'acid', isBoss ? 34 : isElite ? 22 : 16, 2.3, seed + 367);
    } else if (behavior === 'wind') {
      const wisps = isBoss ? 10 : 5;
      for (let i = 0; i < wisps; i++) {
        const a = rand01(seed + i * 61) * Math.PI * 2;
        pushSpark(point.x, point.y, a, 58 + rand01(seed + i * 73) * 64, '#64f0b4', 0.36, 1.9, -20, {
          z: 14,
          vz: 72 + rand01(seed + i * 79) * 58,
          gz: 120,
          bounce: 0.3,
          richOnly: true,
        });
      }
      spawnGibs(point.x, point.y, isBoss ? 6 : 3, '#2c141c', seed + 373);
    } else {
      // Physical / Explosive / Bolt kill: directional dark ichor + kinetic spark knockback spray
      spawnGibs(point.x, point.y, isBoss ? 10 : isElite ? 6 : 4, '#3a0e1a', seed + 379, { highlight: '#8a182c', dirY: -1 });
      const spCount = isBoss ? 10 : isElite ? 6 : 4;
      for (let i = 0; i < spCount; i++) {
        const a = -Math.PI * 0.5 + (rand01(seed + i * 43) - 0.5) * 1.9;
        pushSpark(point.x, point.y, a, 62 + rand01(seed + i * 59) * 76, i % 2 === 0 ? '#ffe074' : '#ff8c38', 0.34, 1.9, 18, {
          z: 12,
          vz: 64 + rand01(seed + i * 67) * 68,
          gz: 280,
          bounce: 0.56,
          richOnly: true,
        });
      }
    }
  }

  function spawnKill(desc, seed, skipXpOrb = false) {
    const point = visualPoint(desc);
    if (!point) return;
    const palette = paletteFor(desc.element, desc.behavior);
    const killBehavior = desc.damageType ? behaviorFrom(desc.damageType) : desc.behavior;
    const allowXpOrb = !skipXpOrb && Boolean(getFeedback('kill', false)?.xpOrb);

    if (desc.isBoss) {
      pushRing(point.x, point.y, 18, 92, '#ffe45c', 0.56, 2);
      pushRing(point.x, point.y, 10, 62, '#ff5c44', 0.44, 2);
      pushFlash(point.x, point.y, 0.42);
      burst(point.x, point.y, 18, 110, 20, false, '#ffe45c', 0.52, seed, 2);
      spawnSmokeWisp(point.x, point.y, 5, seed + 211, '#261420', 0.72);
      spawnSplatter(point.x, point.y, 6, '#3c0e1c', seed + 223);
      spawnDecal(point.x, point.y, 'scorch', 34, 3.2, seed + 225);
      // Boss dramatic multi-ring radial shockwave + golden confetti/ember fountain (richOnly!)
      pushRing(point.x, point.y, 26, 138, '#5cf4ff', 0.72, 2, 0.92, true);
      pushRing(point.x, point.y, 12, 112, '#ffe45c', 0.66, 2, 0.95, true);
      pushRing(point.x, point.y, 6, 84, '#ff4c70', 0.56, 2, 0.88, true);
      spawnFrostShards(point.x, point.y, 18, seed + 401, {
        sizeScale: 1.25,
        speedScale: 1.4,
        life: 0.92,
        vzBoost: 85,
        gz: 210,
        colors: ['#ffe85c', '#5cf4ff', '#fff6c8', '#ff8c42'],
        shadowColor: '#a65c0c',
      });
      spawnElementalDeath(point, killBehavior, 'boss', seed + 419);
      if (allowXpOrb) spawnXpMotes(point.x, point.y, 7 + (seed & 1), true, seed + 431);
      return;
    }
    if (desc.isElite) {
      pushRing(point.x, point.y, 12, 64, '#ffe45c', 0.42, 2);
      pushFlash(point.x, point.y, 0.3);
      burst(point.x, point.y, 12, 82, 26, false, '#ffe45c', 0.4, seed, 2);
      spawnSmokeWisp(point.x, point.y, 3, seed + 227, '#1e1c28', 0.58);
      spawnSplatter(point.x, point.y, 4, '#36101c', seed + 229);
      if (killBehavior !== 'ice' && killBehavior !== 'frost' && killBehavior !== 'electric' && killBehavior !== 'lightning' && killBehavior !== 'energy' && killBehavior !== 'poison') {
        spawnDecal(point.x, point.y, 'scorch', 22, 2.5, seed + 231);
      }
      spawnElementalDeath(point, killBehavior, 'elite', seed + 433);
      if (allowXpOrb) spawnXpMotes(point.x, point.y, 5 + (seed & 1), true, seed + 439);
      return;
    }
    pushRing(point.x, point.y, 8, 40, PALETTES.kill.hot, 0.32);
    pushPlus(point.x, point.y, 3, PALETTES.kill.core, palette.hot, 0.2);
    burst(point.x, point.y, 8, 58, 40, false, PALETTES.kill.mid, 0.34, seed, 2);
    burst(point.x, point.y, 3, 70, 0, true, palette.hot, 0.24, seed + 5, 2);
    spawnSplatter(point.x, point.y, 3, killBehavior === 'poison' ? '#244e16' : '#2e1018', seed + 233);
    spawnSmokeWisp(point.x, point.y, 2, seed + 239, '#1b202a', 0.46);
    spawnElementalDeath(point, killBehavior, 'normal', seed + 443);
    if (allowXpOrb) spawnXpMotes(point.x, point.y, 1 + (seed % 3), false, seed + 449);
  }

  function spawnFence(desc, seed) {
    const x = desc.x != null ? desc.x : (desc.position ? desc.position.x : ARENA.width / 2);
    const y = ARENA.fenceY;
    if (desc.blockedByImmunity || desc.blockedByShield) {
      spawnWallImmune(desc, seed);
      return;
    }
    if (desc.deflected) {
      pushRing(x, y - 6, 10, 44, '#ffd45c', 0.28, 2);
      pushStreak(x, y - 6, 0, -1, 14, PALETTES.draft, true, 0.22);
      return;
    }
    const damage = desc.damage != null && desc.damage > 0 ? desc.damage : 0;
    pushNotch(x, y, damage >= 12, 0.46);
    if (damage > 0) pushFloater(x, y, damage, '#ffb4a8', 2, false, 'fence', 0.52, seed);
  }

  function spawnMerge(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    const palette = paletteFor(desc.element, desc.behavior);
    pushRing(point.x, point.y, 6, 26, palette.core, 0.42);
    pushRing(point.x, point.y, 12, 18, palette.mid, 0.5);
    pushPlus(point.x, point.y, 4, palette.hot, palette.core, 0.3);
    pushBlock(point.x, point.y, 4, 4, palette.core, 0.12);
    for (let i = 0; i < 8; i++) {
      const angle = rand01(seed + i * 11) * Math.PI * 2;
      pushParticle({
        kind: 'orbit',
        cx: point.x, cy: point.y, angle,
        radius: 12 + rand01(seed + i * 7) * 10,
        spin: (rand01(seed + i) < 0.5 ? -1 : 1) * (5 + rand01(seed + i * 3) * 3),
        radial: -26, x: point.x, y: point.y, z: 16, size: 2,
        color: i % 2 ? palette.hot : palette.core,
        life: 0.48, maxLife: 0.48, motionOnly: true,
      });
    }
    if (desc.rank != null) pushPips(point.x, point.y - 16, desc.rank, palette.hot, 0.62);
  }

  function spawnDraft(desc) {
    const point = visualPoint(desc);
    if (!point) return;
    pushRing(point.x, point.y, 10, 8, PALETTES.draft.mid, 0.4);
    for (let i = 0; i < 3; i++) {
      pushBlock(point.x + (i - 1) * 8, point.y, 3, 3, i === 1 ? PALETTES.draft.hot : PALETTES.draft.core, 0.46);
    }
  }

  function spawnVictory(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    pushRing(point.x, point.y, 12, 22, PALETTES.victory.hot, 0.6);
    pushParticle({ kind: 'glowline', y: ARENA.fenceY, color: PALETTES.victory.hot, broken: false, life: 0.7, maxLife: 0.7, motionOnly: false });
    for (let i = 0; i < 8; i++) {
      const x = 28 + rand01(seed + i * 17) * (ARENA.width - 56);
      pushParticle({
        kind: 'mote', x, y: ARENA.fenceY - rand01(seed + i) * 16, z: 8,
        vx: (rand01(seed + i * 5) - 0.5) * 14,
        vy: -(18 + rand01(seed + i * 9) * 28),
        vz: 38 + rand01(seed + i * 13) * 36,
        size: 2, color: i % 2 ? PALETTES.victory.core : PALETTES.victory.hot,
        life: 0.62, maxLife: 0.62, motionOnly: true,
      });
    }
  }

  function spawnDefeat(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    pushParticle({ kind: 'glowline', y: ARENA.fenceY, color: PALETTES.defeat.hot, broken: true, life: 0.7, maxLife: 0.7, motionOnly: false });
    pushParticle({ kind: 'crack', x: ARENA.width / 2, y: ARENA.fenceY, length: 48, color: PALETTES.defeat.core, life: 0.6, maxLife: 0.6, motionOnly: false });
    pushRing(point.x, ARENA.fenceY, 10, 16, PALETTES.defeat.mid, 0.45);
    burst(ARENA.width / 2, ARENA.fenceY, 7, 36, 90, true, PALETTES.defeat.hot, 0.4, seed, 2);
  }

  function spawnUi(desc) {
    const point = visualPoint(desc);
    if (!point) return;
    const palette = desc.cue === 'error' ? PALETTES.defeat : PALETTES.ui;
    pushPlus(point.x, point.y, 2, palette.hot, palette.core, 0.16);
  }

  function spawnStatus(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    const palette = desc.element === 'heal' || desc.heal ? PALETTES.heal : paletteFor(desc.element, desc.behavior);
    const style = STYLE[desc.behavior] || STYLE.neutral;
    pushPlus(point.x, point.y, 2, palette.hot, palette.core, 0.16);
    if (style.ring || desc.behavior === 'support') pushRing(point.x, point.y, 7, 14, palette.mid, 0.24);
    burst(point.x, point.y, 3, 28, style.gravity, desc.behavior === 'fire', palette.mid, 0.2, seed, 2);
    if (!(desc.damage > 0)) showNumber(desc, point.x, point.y, seed, palette);
    if (desc.stacks >= 2) pushPips(point.x + 8, point.y + 6, Math.min(4, desc.stacks), palette.mid, 0.32);
  }

  function tellPoint(desc) {
    const x = finite(desc.x);
    const y = finite(desc.y);
    if (x == null || y == null) return null;
    return { x, y };
  }

  function spawnLeap(desc) {
    const point = tellPoint(desc);
    if (!point) return;
    pushStreak(point.x, point.y, 0, 1, 6, LEAP_INK, false, 0.16);
  }

  function spawnSplit(desc, seed) {
    const point = tellPoint(desc);
    if (!point) return;
    pushBlock(point.x, point.y, 2, 2, SPLIT_CHIPS[1], 0.2);
    for (let i = 0; i < 2; i++) {
      const angle = -2.4 + rand01(seed + i * 23) * 1.6;
      pushSpark(point.x + (i === 0 ? -2 : 2), point.y, angle, 24, SPLIT_CHIPS[i === 0 ? 0 : 2], 0.16, 2, 36);
    }
  }

  function spawnMend(desc) {
    const point = tellPoint(desc);
    if (!point) return;
    pushParticle({
      kind: 'mote', x: point.x, y: point.y, z: 12, vx: 0, vy: -18, vz: 28, size: 2,
      color: PALETTES.heal.hot, life: 0.26, maxLife: 0.26,
      motionOnly: true, markWhenReduced: true, markX: point.x, markY: point.y,
      shaft: PALETTES.heal.hot, core: PALETTES.heal.core,
    });
  }

  function spawnPhase(desc) {
    const point = tellPoint(desc);
    if (!point) return;
    pushRing(point.x, point.y, 6, 4, '#c5d0c8', 0.28, 1, 0.34);
  }

  function spawnBoss(desc, seed) {
    if (desc.approach) return;
    const point = visualPoint(desc);
    if (!point) return;
    pushRing(point.x, point.y, 12, 18, PALETTES.boss.hot, 0.46);
    pushPlus(point.x, point.y, 4, PALETTES.boss.core, PALETTES.boss.hot, 0.28);
    burst(point.x, point.y, 6, 40, 0, false, PALETTES.boss.mid, 0.3, seed, 2);
  }

  function spawnFenceSurge(desc, seed) {
    const y = desc.y != null ? desc.y : ARENA.fenceY;
    pushParticle({ kind: 'glowline', y: y - 4, color: PALETTES.surge.hot, broken: false, life: 0.65, maxLife: 0.65, motionOnly: false });
    pushParticle({ kind: 'glowline', y: y - 8, color: PALETTES.draft.hot, broken: false, life: 0.48, maxLife: 0.48, motionOnly: false });
    for (let i = 0; i < 4; i++) {
      pushRing(54 + i * 84, y - 6, 12, 85, i % 2 ? PALETTES.surge.hot : PALETTES.draft.hot, 0.48, 2);
    }
    for (let i = 0; i < 14; i++) {
      const sx = 24 + rand01(seed + i * 17) * (ARENA.width - 48);
      pushParticle({
        kind: 'mote', x: sx, y: y - 4, z: 8,
        vx: (rand01(seed + i * 7) - 0.5) * 28,
        vy: -(85 + rand01(seed + i * 11) * 95),
        vz: 48 + rand01(seed + i * 13) * 52,
        size: 2, color: i % 2 ? PALETTES.surge.core : PALETTES.draft.hot,
        life: 0.46, maxLife: 0.46, motionOnly: true,
      });
    }
  }

  function spawnCorpseExplode(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    const r = Math.max(18, Math.min(68, desc.radius || 46));
    pushRing(point.x, point.y, Math.round(r * 0.45), r * 1.4, PALETTES.fire.hot, 0.38, 2);
    pushRing(point.x, point.y, Math.round(r * 0.25), r * 1.1, PALETTES.poison.hot, 0.32, 1);
    pushFlash(point.x, point.y, 0.26);
    burst(point.x, point.y, 10, 82, 30, false, PALETTES.fire.mid, 0.36, seed, 2);
    spawnSmokeWisp(point.x, point.y, 3, seed + 251, '#261818', 0.56);
    spawnSplatter(point.x, point.y, 5, '#345218', seed + 257);
    spawnDecal(point.x, point.y, 'acid', r * 0.62, 2.5, seed + 259);
  }

  function spawnCloudSpawn(desc, seed = 1) {
    const point = visualPoint(desc);
    if (!point) return;
    const r = Math.max(12, Math.min(54, desc.radius || 32));
    pushRing(point.x, point.y, Math.round(r * 0.55), r * 0.7, PALETTES.poison.hot, 0.34, 1, 0.5);
    spawnDecal(point.x, point.y, 'acid', r * 0.65, 2.2, seed + 13);
  }

  function spawnKnockback(desc) {
    const point = visualPoint(desc);
    if (!point) return;
    pushStreak(point.x, point.y + 4, 0, -1, 9, PALETTES.ui, false, 0.18);
  }

  function spawnNapalmBlast(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    const r = Math.max(24, Math.min(72, desc.radius || 58));
    pushRing(point.x, point.y, Math.round(r * 0.45), r * 1.6, PALETTES.napalm.hot, 0.42, 2);
    pushRing(point.x, point.y, Math.round(r * 0.25), r * 1.15, PALETTES.napalm.mid, 0.36, 2);
    pushFlash(point.x, point.y, 0.32);
    burst(point.x, point.y, 12, 92, -32, true, PALETTES.napalm.hot, 0.42, seed, 2);
    spawnSmokeWisp(point.x, point.y, 4, seed + 263, '#261414', 0.65);
    spawnDecal(point.x, point.y, 'scorch', r * 0.74, 3.0, seed + 265);
  }

  function spawnArmoredCar(desc, seed) {
    const point = visualPoint(desc) || { x: ARENA.width / 2, y: ARENA.fenceY - 12 };
    pushRing(point.x, point.y, 12, 54, PALETTES.draft.hot, 0.36, 2);
    pushPlus(point.x, point.y, 5, PALETTES.bolt.hot, '#ffffff', 0.24);
    burst(point.x, point.y, 8, 66, 20, true, PALETTES.draft.hot, 0.34, seed, 2);
  }

  function spawnCryoBarrage(desc, seed) {
    const point = visualPoint(desc) || { x: ARENA.width / 2, y: ARENA.fenceY - 12 };
    pushRing(point.x, point.y, 14, 62, PALETTES.frost.hot, 0.34, 2);
    pushPlus(point.x, point.y, 5, PALETTES.frost.core, '#ffffff', 0.22);
    burst(point.x, point.y, 8, 74, -20, true, PALETTES.frost.hot, 0.34, seed, 2);
    spawnFrostShards(point.x, point.y, 6, seed + 269);
    spawnDecal(point.x, point.y, 'frost', 24, 2.4, seed + 271);
  }

  function spawnOrbitalBeam(desc, seed) {
    const x = desc.x != null ? desc.x : (desc.position ? desc.position.x : ARENA.width / 2);
    const y = desc.y != null ? desc.y : 220;
    pushRing(x, y, 16, 72, PALETTES.orbital.hot, 0.42, 2);
    pushRing(x, ARENA.fenceY - 10, 14, 58, PALETTES.orbital.core, 0.38, 2);
    pushFlash(x, y, 0.3);
    burst(x, y, 10, 88, 0, false, PALETTES.orbital.hot, 0.38, seed, 2);
    spawnDecal(x, y, 'plasma', 24, 2.5, seed + 273);
  }

  function spawnEmStrike(desc, seed) {
    const points = desc.points && desc.points.length ? desc.points : (desc.position ? [desc.position] : []);
    if (!points.length) return;
    const first = points[0];
    pushArc(first.x + ((seed & 7) - 3) * 4, 4, first.x, first.y, '#ffffff', 0.28, 16, seed);
    pushArc(first.x + ((seed & 7) - 3) * 4 + 2, 4, first.x, first.y, PALETTES.orbital.hot, 0.24, 14, seed + 5);
    pushRing(first.x, first.y, 12, 48, PALETTES.orbital.hot, 0.34, 2);
    pushFlash(first.x, first.y, 0.26);
    spawnDecal(first.x, first.y, 'plasma', 18, 2.1, seed + 17);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      pushJump(kinkedJump(a.x, a.y, b.x, b.y), PALETTES.orbital, 0.26, { x: b.x, y: b.y, crit: i === 1 });
      pushRing(b.x, b.y, 8, 34, PALETTES.lightning.hot, 0.28, 1);
    }
    burst(first.x, first.y, 7, 76, 0, false, PALETTES.orbital.hot, 0.3, seed + 13, 2);
  }

  function spawnWallImmune(desc, seed) {
    const x = desc.x != null ? desc.x : (desc.position ? desc.position.x : ARENA.width / 2);
    const y = ARENA.fenceY - 4;
    pushParticle({ kind: 'glowline', y, color: PALETTES.aegis.hot, broken: false, life: 0.42, maxLife: 0.42, motionOnly: false });
    pushRing(x, y, 12, 46, PALETTES.aegis.hot, 0.34, 2);
    pushPlus(x, y - 4, 5, PALETTES.aegis.core, '#ffffff', 0.24);
    burst(x, y - 2, 6, 56, -24, true, PALETTES.aegis.hot, 0.3, seed, 2);
  }

  function spawnBulletSplit(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    const palette = desc.element ? paletteFor(desc.element, desc.behavior) : PALETTES.bolt;
    pushPlus(point.x, point.y, 3, palette.hot, '#ffffff', 0.16);
    burst(point.x, point.y, 4, 54, 0, false, palette.hot, 0.18, seed, 1);
    pushRing(point.x, point.y, 5, 36, palette.hot, 0.20, 1, 0.85, true);
    for (let i = 0; i < 2; i++) {
      const a = -Math.PI * 0.5 + (i === 0 ? -0.58 : 0.58);
      pushSpark(point.x, point.y, a, 78, palette.hot, 0.20, 1.8, 0, { z: 14, vz: 26, gz: 160, bounce: 0.3, richOnly: true });
    }
  }

  function spawnCryoShatter(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    const r = Math.max(16, Math.min(54, desc.radius || 40));
    pushRing(point.x, point.y, Math.round(r * 0.45), r * 1.25, PALETTES.frost.hot, 0.34, 2);
    pushRing(point.x, point.y, Math.round(r * 0.22), r * 1.55, '#ffffff', 0.28, 1, 0.9, true);
    pushPlus(point.x, point.y, 4, PALETTES.frost.core, '#ffffff', 0.22);
    burst(point.x, point.y, 8, 72, 16, false, PALETTES.frost.hot, 0.32, seed, 2);
    spawnFrostShards(point.x, point.y, 9, seed + 277, { sizeScale: 1.2, speedScale: 1.18, life: 0.52 });
    spawnDecal(point.x, point.y, 'frost', r * 0.72, 2.5, seed + 281);
  }

  // Wave-1 Rich-Only Dramatic Events (`reaction`, `overdrive_start`, `overdrive_ready`, `telegraph`, `combo_milestone`, `fire_tornado`, `evolution`, `reload_start`, `reload_done`)
  function spawnReaction(desc, seed) {
    const point = visualPoint(desc) || { x: ARENA.width / 2, y: 240 };
    const rKind = desc.reaction || desc.fieldKind || 'steam';
    const tag = rKind === 'catalyst' ? 'reaction_catalyst' : rKind === 'shatter' ? 'reaction_shatter' : 'reaction_steam';
    const style = POPUP_STYLES[tag] || POPUP_STYLES.reaction_steam;
    pushFloater(point.x, point.y - 18, 0, style.color, style.scale, true, 'popup', style.life, seed, {
      visualCluster: desc.visualCluster,
      isPopup: true,
      popupTag: tag,
      badge: true,
      richOnly: true,
    });
    if (rKind === 'catalyst') {
      pushRing(point.x, point.y, 16, 108, '#ffe84d', 0.46, 2, 0.95, true);
      pushRing(point.x, point.y, 8, 78, '#70f4ff', 0.36, 2, 0.88, true);
      for (let i = 0; i < 4; i++) {
        const a = ((i + rand01(seed + i * 29) * 0.5) / 4) * Math.PI * 2;
        const reach = 28 + rand01(seed + i * 47) * 20;
        pushArc(point.x, point.y, point.x + Math.cos(a) * reach, point.y + Math.sin(a) * reach * 0.74, i % 2 ? '#ffe84d' : '#74f4ff', 0.28, 14, seed + 501 + i * 17, true);
      }
      for (let i = 0; i < 10; i++) {
        const a = rand01(seed + i * 61) * Math.PI * 2;
        pushSpark(point.x, point.y, a, 76 + rand01(seed + i * 71) * 72, i % 2 ? '#ffe84d' : '#b4ff4a', 0.38, 2.2, 0, { z: 16, vz: 66, gz: 240, bounce: 0.5, richOnly: true });
      }
      spawnDecal(point.x, point.y, 'plasma', 26, 2.4, seed + 521);
    } else if (rKind === 'shatter') {
      pushRing(point.x, point.y, 14, 102, '#8ef6ff', 0.44, 2, 0.96, true);
      pushRing(point.x, point.y, 7, 72, '#ffffff', 0.34, 2, 0.9, true);
      spawnFrostShards(point.x, point.y, 10, seed + 531, { sizeScale: 1.28, speedScale: 1.28, life: 0.56, vzBoost: 24 });
      spawnDecal(point.x, point.y, 'frost', 26, 2.5, seed + 541);
    } else {
      // Thermal Shock (`steam`)
      pushRing(point.x, point.y, 16, 104, '#7cf4ff', 0.46, 2, 0.95, true);
      pushRing(point.x, point.y, 10, 82, '#ff8e38', 0.38, 2, 0.90, true);
      spawnSmokeWisp(point.x, point.y, 4, seed + 551, '#c4e8f8', 0.58);
      for (let i = 0; i < 9; i++) {
        const a = -Math.PI * 0.5 + (rand01(seed + i * 37) - 0.5) * Math.PI * 1.4;
        pushSpark(point.x, point.y, a, 58 + rand01(seed + i * 53) * 64, i % 2 ? '#7cf4ff' : '#ff9838', 0.44, 2.2, -38, { z: 14, vz: 80, gz: 140, bounce: 0.35, richOnly: true });
      }
    }
  }

  function spawnOverdriveStart(desc, seed) {
    const dur = Number.isFinite(desc.duration) && desc.duration > 0 ? desc.duration : 5;
    overdriveTimer = Math.max(overdriveTimer, dur);
    const cx = desc.x != null ? desc.x : ARENA.width * 0.5;
    const fy = desc.y != null ? clamp(desc.y, 120, ARENA.fenceY) : ARENA.fenceY;
    // Huge cyan/gold shockwave sweeping up from ARENA.fenceY across the full boulevard!
    pushParticle({
      kind: 'sweepwave',
      x: cx,
      y: fy,
      vy: -760,
      color: '#5cf4ff',
      accent: '#ffe45c',
      life: 0.62,
      maxLife: 0.62,
      motionOnly: true,
      richOnly: true,
    });
    pushParticle({ kind: 'glowline', y: fy - 4, color: '#5cf4ff', broken: false, life: 0.72, maxLife: 0.72, motionOnly: false, richOnly: true });
    pushParticle({ kind: 'glowline', y: fy - 12, color: '#ffe45c', broken: false, life: 0.58, maxLife: 0.58, motionOnly: false, richOnly: true });
    for (let i = 0; i < 3; i++) {
      pushRing(70 + i * 110, fy - 10, 18, 126, i === 1 ? '#ffe45c' : '#5cf4ff', 0.56, 2, 0.94, true);
    }
    for (let i = 0; i < 20; i++) {
      const sx = 24 + rand01(seed + i * 29) * (ARENA.width - 48);
      pushSpark(sx, fy - 6, -Math.PI * 0.5 + (rand01(seed + i * 41) - 0.5) * 0.65, 110 + rand01(seed + i * 53) * 140, i % 2 === 0 ? '#5cf4ff' : '#ffe45c', 0.56, 2.6, -40, {
        z: 10,
        vz: 78 + rand01(seed + i * 67) * 90,
        gz: 140,
        bounce: 0.35,
        richOnly: true,
      });
    }
    const style = POPUP_STYLES.overdrive_start;
    pushFloater(ARENA.width * 0.5, fy - 72, 0, style.color, style.scale, true, 'popup', style.life, seed, {
      isPopup: true,
      popupTag: 'overdrive_start',
      badge: true,
      richOnly: true,
    });
  }

  function spawnOverdriveReady(desc, seed) {
    const cx = desc.x != null ? desc.x : ARENA.width * 0.5;
    const cy = desc.y != null ? desc.y : (ARENA.fenceY - 12);
    pushRing(cx, cy, 14, 72, '#ffe45c', 0.48, 2, 0.9, true);
    pushRing(cx, cy, 8, 52, '#5cf4ff', 0.40, 2, 0.85, true);
    const style = POPUP_STYLES.overdrive_ready;
    pushFloater(cx, cy - 36, 0, style.color, style.scale, false, 'popup', style.life, seed, {
      isPopup: true,
      popupTag: 'overdrive_ready',
      badge: true,
      richOnly: true,
    });
  }

  function spawnTelegraph(desc, seed) {
    const x = desc.x != null ? desc.x : ARENA.width * 0.5;
    const y = desc.y != null ? desc.y : 140;
    const kind = desc.kind || desc.fieldKind || 'barrage';
    const tx = desc.target ? desc.target.x : x;
    const ty = desc.target ? desc.target.y : (kind === 'charge' ? ARENA.fenceY - 12 : y);
    const radius = clamp(Number.isFinite(desc.radius) ? desc.radius : (kind === 'charge' ? 28 : 34), 14, 88);
    const dur = clamp(Number.isFinite(desc.duration) ? desc.duration : 0.72, 0.25, 2.2);
    telegraphs.push({
      kind,
      x,
      y,
      targetX: tx,
      targetY: ty,
      radius,
      life: dur,
      maxLife: dur,
      seed,
      richOnly: true,
    });
  }

  function spawnComboMilestone(desc, seed) {
    const count = Math.max(10, Math.round(desc.count || desc.combo || 10));
    const cx = clamp(desc.x != null ? desc.x : ARENA.width * 0.5, 68, ARENA.width - 68);
    const cy = clamp(desc.y != null ? desc.y : 164, 96, 350);
    let color = '#5cf4ff';
    let en = `${count}× COMBO!`;
    let zh = `${count}连杀!`;
    let scale = 2.65;
    if (count >= 100) {
      color = '#ff3878';
      en = `${count}× GODLIKE!`;
      zh = `${count}连杀 · 超神!`;
      scale = 3.25;
    } else if (count >= 50) {
      color = '#ff7434';
      en = `${count}× UNSTOPPABLE!`;
      zh = `${count}连杀 · 势不可挡!`;
      scale = 3.05;
    } else if (count >= 25) {
      color = '#ffe44d';
      en = `${count}× RAMPAGE!`;
      zh = `${count}连杀 · 狂潮!`;
      scale = 2.85;
    }
    pushFloater(cx, cy, 0, color, scale, true, 'popup', 1.05, seed, {
      isPopup: true,
      customTextEn: en,
      customTextZh: zh,
      badge: true,
      richOnly: true,
    });
    pushRing(cx, cy + 14, 14, 78, color, 0.46, 2, 0.9, true);
    for (let i = 0; i < 8; i++) {
      const a = rand01(seed + i * 37) * Math.PI * 2;
      pushSpark(cx, cy + 14, a, 58 + rand01(seed + i * 47) * 58, i % 2 ? '#ffffff' : color, 0.42, 2.0, -25, { z: 22, vz: 60, gz: 160, bounce: 0.3, richOnly: true });
    }
  }

  function spawnFireTornado(desc, seed) {
    const point = visualPoint(desc) || { x: ARENA.width * 0.5, y: 240 };
    pushRing(point.x, point.y, 18, 96, '#ff6a1c', 0.54, 2, 0.94, true);
    pushRing(point.x, point.y, 10, 68, '#ffe058', 0.44, 2, 0.90, true);
    spawnSmokeWisp(point.x, point.y, 4, seed + 601, '#261414', 0.68);
    spawnDecal(point.x, point.y, 'scorch', 30, 3.0, seed + 607);
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2;
      pushParticle({
        kind: 'orbit',
        cx: point.x,
        cy: point.y,
        angle,
        radius: 10 + (i % 4) * 7,
        spin: 9.5 + (i % 3) * 2.5,
        radial: 26,
        x: point.x,
        y: point.y,
        z: 6 + i * 3,
        vz: 68,
        size: 2.5,
        color: i % 3 === 0 ? '#ffe45c' : '#ff6820',
        life: 0.62,
        maxLife: 0.62,
        motionOnly: true,
        richOnly: true,
      });
    }
    const style = POPUP_STYLES.fire_tornado;
    pushFloater(point.x, point.y - 24, 0, style.color, style.scale, true, 'popup', style.life, seed, {
      isPopup: true,
      popupTag: 'fire_tornado',
      badge: true,
      richOnly: true,
    });
  }

  function spawnEvolution(desc, seed) {
    const cx = desc.x != null ? desc.x : ARENA.width * 0.5;
    const cy = desc.y != null ? desc.y : (ARENA.fenceY - 52);
    // Golden radial awakening burst!
    pushRing(cx, cy, 18, 134, '#ffe44d', 0.68, 2, 0.96, true);
    pushRing(cx, cy, 10, 98, '#ffffff', 0.54, 2, 0.94, true);
    pushRing(cx, cy, 6, 72, '#5cf4ff', 0.46, 2, 0.88, true);
    spawnFrostShards(cx, cy, 14, seed + 631, {
      sizeScale: 1.15,
      speedScale: 1.32,
      life: 0.78,
      vzBoost: 68,
      gz: 190,
      colors: ['#ffe85c', '#fff7cc', '#5cf4ff'],
      shadowColor: '#a86410',
    });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      pushSpark(cx, cy, a, 78 + rand01(seed + i * 53) * 86, i % 2 === 0 ? '#ffe44d' : '#fff8d4', 0.56, 2.4, -22, { z: 18, vz: 84, gz: 160, bounce: 0.4, richOnly: true });
    }
    const style = POPUP_STYLES.evolution;
    pushFloater(cx, cy - 26, 0, style.color, style.scale, true, 'popup', style.life, seed, {
      isPopup: true,
      popupTag: 'evolution',
      badge: true,
      richOnly: true,
    });
  }

  function spawnReloadStart(desc, seed) {
    const cx = desc.x != null ? desc.x : ARENA.width * 0.5;
    const cy = desc.y != null ? desc.y : (ARENA.fenceY + 14);
    for (let i = 0; i < 3; i++) {
      pushSpark(cx + 8, cy, -0.35 + (rand01(seed + i * 23) - 0.5) * 0.6, 36 + rand01(seed + i * 31) * 28, '#ffd466', 0.30, 1.6, 80, {
        z: 18,
        vz: 48,
        gz: 280,
        bounce: 0.5,
        richOnly: true,
      });
    }
  }

  function spawnReloadDone(desc, seed) {
    const cx = desc.x != null ? desc.x : ARENA.width * 0.5;
    const cy = desc.y != null ? desc.y : (ARENA.fenceY + 12);
    pushRing(cx, cy, 8, 42, '#6cf4ff', 0.28, 1, 0.85, true);
    for (let i = 0; i < 4; i++) {
      const a = -Math.PI * 0.5 + (rand01(seed + i * 19) - 0.5) * 1.4;
      pushSpark(cx, cy, a, 46 + rand01(seed + i * 29) * 32, i % 2 ? '#ffffff' : '#6cf4ff', 0.24, 1.6, 0, { z: 20, vz: 34, gz: 180, bounce: 0.3, richOnly: true });
    }
  }

  function spawnXpOrb(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    const isMajor = Boolean(desc.isBoss || desc.isElite);
    const amt = finite(desc.amount) ?? finite(desc.xp) ?? 8;
    const count = desc.isBoss
      ? 8
      : desc.isElite
        ? 5
        : clamp(Math.ceil(amt / 14), 1, 3);
    spawnXpMotes(point.x, point.y, count, isMajor, seed + 511);
  }

  function spawnLevelUp(desc, seed) {
    const cssPal = readCssPalette();
    const xpCyan = cssPal.xp || cssPal.cyan || '#38f2ff';
    const gold = cssPal.gold || '#ffe45c';
    const fb = getFeedback('level_up', false);
    const cx = ARENA.width * 0.5;
    const cy = ARENA.fenceY - 36;
    if (fb?.flash === 'xp') {
      pushXpArrivalFlash(XP_BAR_TARGET_X, XP_BAR_TARGET_Y, xpCyan);
    }
    pushRing(cx, cy, 16, 118, xpCyan, 0.54, 2, 0.94, true);
    pushRing(cx, cy, 10, 86, gold, 0.44, 2, 0.90, true);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      pushSpark(cx, cy, a, 66 + rand01(seed + i * 37) * 68, i % 2 === 0 ? xpCyan : gold, 0.48, 2.2, -32, {
        z: 18,
        vz: 74,
        gz: 150,
        bounce: 0.35,
        richOnly: true,
      });
    }
    const style = POPUP_STYLES.level_up;
    pushFloater(cx, cy - 28, 0, style.color, style.scale, true, 'popup', style.life, seed, {
      isPopup: true,
      popupTag: 'level_up',
      badge: true,
      richOnly: true,
    });
  }

  function spawn(desc, index, batchHasXpOrb = false) {
    const seed = nextSeed(desc, index);
    switch (desc.type) {
      case 'shot': spawnShot(desc, seed); break;
      case 'hit': spawnHit(desc, seed); break;
      case 'popup': spawnPopup(desc, seed); break;
      case 'skill_cast': spawnSkillCast(desc, seed); break;
      case 'kill': spawnKill(desc, seed, batchHasXpOrb); break;
      case 'xp_orb': spawnXpOrb(desc, seed); break;
      case 'level_up': spawnLevelUp(desc, seed); break;
      case 'elite_drop': spawnEliteDrop(desc, seed); break;
      case 'fence_hit': spawnFence(desc, seed); break;
      case 'wall_skill': spawnWallSkill(desc, seed); break;
      case 'upgrade_tower': spawnMerge(desc, seed); break;
      case 'draft': spawnDraft(desc); break;
      case 'victory': spawnVictory(desc, seed); break;
      case 'defeat': spawnDefeat(desc, seed); break;
      case 'ui': spawnUi(desc); break;
      case 'status': spawnStatus(desc, seed); break;
      case 'boss': spawnBoss(desc, seed); break;
      case 'leap': spawnLeap(desc); break;
      case 'split': spawnSplit(desc, seed); break;
      case 'mend': spawnMend(desc); break;
      case 'phase': spawnPhase(desc); break;
      case 'fence_surge': spawnFenceSurge(desc, seed); break;
      case 'corpse_explode': spawnCorpseExplode(desc, seed); break;
      case 'cloud_spawn': spawnCloudSpawn(desc, seed); break;
      case 'knockback': spawnKnockback(desc); break;
      case 'napalm_blast': spawnNapalmBlast(desc, seed); break;
      case 'armored_car': spawnArmoredCar(desc, seed); break;
      case 'cryo_barrage': spawnCryoBarrage(desc, seed); break;
      case 'orbital_beam': spawnOrbitalBeam(desc, seed); break;
      case 'em_strike': spawnEmStrike(desc, seed); break;
      case 'wall_immune': spawnWallImmune(desc, seed); break;
      case 'bullet_split': spawnBulletSplit(desc, seed); break;
      case 'cryo_shatter': spawnCryoShatter(desc, seed); break;
      case 'reaction': spawnReaction(desc, seed); break;
      case 'overdrive_start': spawnOverdriveStart(desc, seed); break;
      case 'overdrive_ready': spawnOverdriveReady(desc, seed); break;
      case 'telegraph': spawnTelegraph(desc, seed); break;
      case 'combo_milestone': spawnComboMilestone(desc, seed); break;
      case 'fire_tornado': spawnFireTornado(desc, seed); break;
      case 'evolution': spawnEvolution(desc, seed); break;
      case 'reload_start': spawnReloadStart(desc, seed); break;
      case 'reload_done': spawnReloadDone(desc, seed); break;
      default: break;
    }
  }

  function trimAll() {
    if (particles.length > MAX_PARTICLES) particles.splice(0, particles.length - MAX_PARTICLES);
    if (floaters.length > MAX_FLOATERS) floaters.splice(0, floaters.length - MAX_FLOATERS);
    if (rings.length > MAX_RINGS) rings.splice(0, rings.length - MAX_RINGS);
    if (decals.length > MAX_DECALS) decals.splice(0, decals.length - MAX_DECALS);
    if (xpMotes.length > MAX_XP_MOTES) xpMotes.splice(0, xpMotes.length - MAX_XP_MOTES);
    if (xpFlashes.length > MAX_XP_FLASHES) xpFlashes.splice(0, xpFlashes.length - MAX_XP_FLASHES);
    if (telegraphs.length > MAX_TELEGRAPHS) telegraphs.splice(0, telegraphs.length - MAX_TELEGRAPHS);
  }

  function ingest(events) {
    const batch = collectFeedback(clusterReactions(events,reactions,feedbackTime));
    let batchHasXpOrb = false;
    for (let i = 0; i < batch.length; i++) {
      if (batch[i].type === 'xp_orb') {
        batchHasXpOrb = true;
        break;
      }
    }
    for (let i = 0; i < batch.length; i++) spawn(batch[i], i, batchHasXpOrb);
    trimAll();
  }

  function stepParticle(particle, dt) {
    if (particle.kind === 'spark') {
      particle.px = particle.x;
      particle.py = particle.y;
      particle.pz = particle.z ?? 10;
      particle.vy += (particle.gravity || 0) * dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      // 3D gravity-driven wet-asphalt spark bounce physics!
      if (particle.vz != null) {
        particle.vz -= (particle.gz ?? 240) * dt;
        particle.z = (particle.z ?? 10) + particle.vz * dt;
        if (particle.z <= 0) {
          particle.z = 0;
          if (Math.abs(particle.vz) > 18 && particle.bounce > 0) {
            particle.vz = -particle.vz * particle.bounce;
            particle.vx *= 0.72;
            particle.vy *= 0.72;
          } else {
            particle.vz = 0;
            particle.vx *= 0.85;
            particle.vy *= 0.85;
          }
        }
      }
    } else if (particle.kind === 'mote') {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      if (particle.vz != null) particle.z = (particle.z ?? 8) + particle.vz * dt;
    } else if (particle.kind === 'smoke') {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.z += particle.vz * dt;
      particle.radius += particle.grow * dt;
    } else if (particle.kind === 'shard') {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vz -= particle.gz * dt;
      particle.z = Math.max(0, particle.z + particle.vz * dt);
      particle.angle += particle.spin * dt;
      if (particle.z === 0) {
        particle.vx *= 0.65;
        particle.vy *= 0.65;
      }
    } else if (particle.kind === 'gib') {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vz -= (particle.gz ?? 280) * dt;
      particle.z = (particle.z ?? 10) + particle.vz * dt;
      particle.angle += (particle.spin || 0) * dt;
      if (particle.z <= 0) {
        particle.z = 0;
        if (Math.abs(particle.vz) > 20 && particle.bounce > 0) {
          particle.vz = -particle.vz * particle.bounce;
          particle.vx *= 0.62;
          particle.vy *= 0.62;
        } else {
          particle.vz = 0;
          particle.vx *= 0.75;
          particle.vy *= 0.75;
          particle.spin = 0;
        }
      }
    } else if (particle.kind === 'sweepwave') {
      particle.y = Math.max(12, particle.y + particle.vy * dt);
    } else if (particle.kind === 'orbit') {
      particle.angle += particle.spin * dt;
      particle.radius = Math.max(0, particle.radius + particle.radial * dt);
      particle.x = particle.cx + Math.cos(particle.angle) * particle.radius;
      particle.y = particle.cy + Math.sin(particle.angle) * particle.radius * 0.72;
      if (particle.vz) particle.z = (particle.z ?? 12) + particle.vz * dt;
    }
  }

  function driftedOut(particle) {
    if (particle.kind !== 'spark' && particle.kind !== 'mote' && particle.kind !== 'orbit' && particle.kind !== 'smoke' && particle.kind !== 'shard' && particle.kind !== 'gib') return false;
    return particle.x < -48 || particle.x > ARENA.width + 48 || particle.y < -96 || particle.y > ARENA.height + 48;
  }

  function step(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const particle = particles[i];
      particle.life -= dt;
      if (particle.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      stepParticle(particle, dt);
      if (driftedOut(particle) || (particle.x != null && !Number.isFinite(particle.x)) || (particle.y != null && !Number.isFinite(particle.y))) {
        particles.splice(i, 1);
      }
    }
    for (let i = floaters.length - 1; i >= 0; i--) {
      const floater = floaters[i];
      floater.life -= dt;
      if (floater.life <= 0 || !Number.isFinite(floater.life)) {
        floaters.splice(i, 1);
        continue;
      }
      floater.aggAge = (floater.aggAge || 0) + dt;
      floater.y += floater.vy * dt;
      floater.z = (floater.z ?? 18) + (floater.vz ?? 34) * dt;
      if (floater.mergePop > 0) floater.mergePop = Math.max(0, floater.mergePop - dt);
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const ring = rings[i];
      ring.life -= dt;
      if (ring.life <= 0) {
        rings.splice(i, 1);
        continue;
      }
      ring.r = Math.min(ring.r0 + 52, ring.r + ring.vr * dt);
    }
    for (let i = decals.length - 1; i >= 0; i--) {
      decals[i].life -= dt;
      if (decals[i].life <= 0) decals.splice(i, 1);
    }
    for (let i = telegraphs.length - 1; i >= 0; i--) {
      telegraphs[i].life -= dt;
      if (telegraphs[i].life <= 0) telegraphs.splice(i, 1);
    }
    for (let i = xpMotes.length - 1; i >= 0; i--) {
      const m = xpMotes[i];
      m.life -= dt;
      m.age += dt;
      m.px = m.sx;
      m.py = m.sy;
      if (m.life <= 0) {
        pushXpArrivalFlash(m.targetX, m.targetY, m.color);
        xpMotes.splice(i, 1);
        continue;
      }
      if (m.age < m.popDur) {
        // Phase 1: Outward pop with snappy ground micro-bounce
        m.vy += 380 * dt;
        m.sx += m.vx * dt;
        m.sy += m.vy * dt;
        if (!m.bounced && m.sy >= m.groundSy && m.vy > 0) {
          m.sy = m.groundSy;
          m.vy = -m.vy * 0.45;
          m.vx *= 0.78;
          m.bounced = true;
        }
      } else {
        // Phase 2: Magnetic curved acceleration right into top XP bar (44, 46)
        const dx = m.targetX - m.sx;
        const dy = m.targetY - m.sy;
        const dist = Math.hypot(dx, dy);
        if (dist <= 13) {
          pushXpArrivalFlash(m.targetX, m.targetY, m.color);
          xpMotes.splice(i, 1);
          continue;
        }
        const flyT = m.age - m.popDur;
        const desiredSpd = Math.min(960, 210 + flyT * 1350);
        const nx = dx / dist;
        const ny = dy / dist;
        // Graceful lateral curve early in homing flight that straightens as it locks on
        const curveFade = clamp(1 - flyT * 2.4, 0, 1) * 0.42 * m.curveSign;
        const tx = nx - ny * curveFade;
        const ty = ny + nx * curveFade;
        const steer = Math.min(1, dt * (9.5 + flyT * 18));
        m.vx += (tx * desiredSpd - m.vx) * steer;
        m.vy += (ty * desiredSpd - m.vy) * steer;
        m.sx += m.vx * dt;
        m.sy += m.vy * dt;
      }
    }
    for (let i = xpFlashes.length - 1; i >= 0; i--) {
      xpFlashes[i].life -= dt;
      if (xpFlashes[i].life <= 0) xpFlashes.splice(i, 1);
    }
  }

  function update(dt) {
    decalsDrawnThisFrame = false;
    if (!Number.isFinite(dt) || dt <= 0) return;
    feedbackTime += dt;
    if (overdriveTimer > 0) overdriveTimer = Math.max(0, overdriveTimer - dt);
    if (particles.length + floaters.length + rings.length + decals.length + xpMotes.length + xpFlashes.length + telegraphs.length === 0) return;
    if (dt >= 1.25) {
      clear();
      return;
    }
    let left = dt;
    const slice = 1 / 30;
    let guard = 0;
    while (left > 1e-8 && guard++ < 45) {
      const h = left > slice ? slice : left;
      step(h);
      left -= h;
    }
  }

  function drawPixelRing(ctx, x, y, radius, color, alpha, weight) {
    if (!(radius > 0) || alpha < 0.02) return;
    if (isRich(ctx)) {
      const sp = projectSpan(x, y, radius, radius, 0);
      const sc = sp.scale;
      ctx.save();
      withAdditive(ctx, () => {
        ctx.globalAlpha = alpha * 0.42;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.8, (weight > 1 ? 4.8 : 3.0) * sc);
        ctx.beginPath();
        drawEllipse(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
        ctx.stroke();

        ctx.globalAlpha = alpha;
        ctx.lineWidth = Math.max(0.9, (weight > 1 ? 2.1 : 1.3) * sc);
        ctx.beginPath();
        drawEllipse(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
        ctx.stroke();
      });
      ctx.restore();
      return;
    }
    const size = weight > 1 ? 2 : 1;
    const steps = Math.max(8, Math.min(48, Math.round(radius * 1.15)));
    const cx = Math.round(x);
    const cy = Math.round(y);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      ctx.fillRect(Math.round(cx + Math.cos(angle) * radius), Math.round(cy + Math.sin(angle) * radius), size, size);
    }
  }

  function drawStreak(ctx, particle, alpha) {
    if (alpha < 0.02) return;
    const ux = particle.ux | 0;
    const uy = particle.uy | 0;
    if (ux === 0 && uy === 0) return;
    const len = particle.length | 0;
    if (isRich(ctx)) {
      // Hero Gatling renders continuous-angle 3D optical muzzle flash & sparks at the elevated barrel tip;
      // skip the legacy low-altitude deck-floor octant streak that otherwise overlaps the turret's rear hull.
      if (particle.y > CAMERA_3D.worldFenceY + 10 && Math.abs(particle.x - ARENA.width * 0.5) < 28) return;
      const mag = Math.hypot(ux, uy) || 1;
      const nx = ux / mag;
      const ny = uy / mag;
      const p0 = projectPoint(particle.x, particle.y, particle.z ?? 14);
      const sc = p0.scale;
      const onOrNearDeck = particle.y > CAMERA_3D.worldFenceY - 18;
      const p1 = onOrNearDeck
        ? { sx: p0.sx + nx * len * 1.25 * sc, sy: p0.sy + ny * len * 1.25 * sc }
        : projectPoint(particle.x + nx * len * 1.4, particle.y + ny * len * 1.4, particle.z ?? 14);
      ctx.save();
      withAdditive(ctx, () => {
        ctx.lineCap = 'round';
        ctx.globalAlpha = alpha * 0.65;
        ctx.strokeStyle = particle.shaft;
        ctx.lineWidth = Math.max(1.6, (particle.crit ? 4.4 : 3.0) * sc);
        ctx.beginPath();
        ctx.moveTo(p0.sx, p0.sy);
        ctx.lineTo(p1.sx, p1.sy);
        ctx.stroke();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = particle.head;
        ctx.lineWidth = Math.max(0.9, (particle.crit ? 2.1 : 1.4) * sc);
        ctx.beginPath();
        ctx.moveTo(p0.sx + (p1.sx - p0.sx) * 0.35, p0.sy + (p1.sy - p0.sy) * 0.35);
        ctx.lineTo(p1.sx, p1.sy);
        ctx.stroke();
      });
      ctx.restore();
      return;
    }
    const ox = Math.round(particle.x);
    const oy = Math.round(particle.y);
    const px = -uy;
    const py = ux;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.edge;
    for (let i = 0; i <= len - 3; i++) {
      const x = ox + ux * i;
      const y = oy + uy * i;
      ctx.fillRect(x + px, y + py, 1, 1);
      ctx.fillRect(x - px, y - py, 1, 1);
    }
    ctx.fillStyle = particle.shaft;
    for (let i = 0; i <= len - 3; i++) ctx.fillRect(ox + ux * i, oy + uy * i, 1, 1);
    ctx.fillStyle = particle.head;
    for (let i = Math.max(0, len - 2); i <= len; i++) ctx.fillRect(ox + ux * i, oy + uy * i, 1, 1);
  }

  function drawNeedle(ctx, particle, alpha) {
    if (alpha < 0.02) return;
    const ux = particle.ux | 0;
    const uy = particle.uy | 0;
    if (ux === 0 && uy === 0) return;
    const len = particle.length | 0;
    if (isRich(ctx)) {
      if (particle.y > CAMERA_3D.worldFenceY + 10 && Math.abs(particle.x - ARENA.width * 0.5) < 28) return;
      const mag = Math.hypot(ux, uy) || 1;
      const nx = ux / mag;
      const ny = uy / mag;
      const onOrNearDeck = particle.y > CAMERA_3D.worldFenceY - 18;
      const pc = projectPoint(particle.x, particle.y, particle.z ?? 15);
      const sc = pc.scale;
      const p0 = onOrNearDeck
        ? { sx: pc.sx - nx * 5.5 * sc, sy: pc.sy - ny * 5.5 * sc }
        : projectPoint(particle.x - nx * 6, particle.y - ny * 6, particle.z ?? 15);
      const p1 = onOrNearDeck
        ? { sx: pc.sx + nx * len * 1.2 * sc, sy: pc.sy + ny * len * 1.2 * sc }
        : projectPoint(particle.x + nx * len * 1.35, particle.y + ny * len * 1.35, particle.z ?? 15);
      ctx.save();
      withAdditive(ctx, () => {
        ctx.lineCap = 'round';
        ctx.globalAlpha = alpha * 0.72;
        ctx.strokeStyle = particle.shaft;
        ctx.lineWidth = Math.max(1.8, 3.6 * sc);
        ctx.beginPath();
        ctx.moveTo(p0.sx, p0.sy);
        ctx.lineTo(p1.sx, p1.sy);
        ctx.stroke();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.8, 1.4 * sc);
        ctx.stroke();
      });
      ctx.restore();
      return;
    }
    const ox = Math.round(particle.x);
    const oy = Math.round(particle.y);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.shaft;
    for (let i = -5; i <= len - 2; i++) ctx.fillRect(ox + ux * i, oy + uy * i, 1, 1);
    ctx.fillStyle = particle.head;
    ctx.fillRect(ox + ux * len, oy + uy * len, 1, 1);
  }

  function drawBurst(ctx, particle, alpha) {
    if (alpha < 0.02) return;
    const radius = Math.max(5, particle.radius | 0);
    if (isRich(ctx)) {
      const p = projectPoint(particle.x, particle.y, particle.z ?? 12);
      const r = safeR(radius * p.scale * 1.35, 3);
      drawGlowSprite(ctx, p.sx, p.sy, r * 1.48, particle.color, alpha * 0.86, 'lighter');
      const prevComp = ctx.globalCompositeOperation;
      const prevAlpha = ctx.globalAlpha;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = particle.color;
      ctx.lineWidth = Math.max(1.1, 2.0 * p.scale);
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = prevAlpha;
      ctx.globalCompositeOperation = prevComp || 'source-over';
      return;
    }
    const cx = Math.round(particle.x);
    const cy = Math.round(particle.y);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.color;
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      ctx.fillRect(Math.round(cx + Math.cos(angle) * radius), Math.round(cy + Math.sin(angle) * radius), 1, 1);
    }
  }

  function drawSegment(ctx, x0, y0, x1, y1) {
    if (![x0, y0, x1, y1].every(Number.isFinite)) return;
    let x = Math.round(x0);
    let y = Math.round(y0);
    const xe = Math.round(x1);
    const ye = Math.round(y1);
    const dx = Math.abs(xe - x);
    const dy = Math.abs(ye - y);
    const sx = x < xe ? 1 : -1;
    const sy = y < ye ? 1 : -1;
    let err = dx - dy;
    const maxSteps = Math.min(720, dx + dy + 1);
    for (let n = 0; n < maxSteps; n++) {
      ctx.fillRect(x, y, 1, 1);
      if (x === xe && y === ye) break;
      const e2 = err * 2;
      if (e2 > -dy) { err -= dy; x += sx; }
      if (e2 < dx) { err += dx; y += sy; }
    }
  }

  function drawJump(ctx, particle, alpha) {
    if (alpha < 0.02 || !particle.points || particle.points.length < 2) return;
    if (isRich(ctx)) {
      ctx.save();
      withAdditive(ctx, () => {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        const p0 = projectPoint(particle.points[0].x, particle.points[0].y, 14);
        ctx.moveTo(p0.sx, p0.sy);
        for (let i = 1; i < particle.points.length; i++) {
          const pi = projectPoint(particle.points[i].x, particle.points[i].y, 14);
          ctx.lineTo(pi.sx, pi.sy);
        }
        ctx.globalAlpha = alpha * 0.52;
        ctx.strokeStyle = particle.edge || '#58b8ff';
        ctx.lineWidth = Math.max(2.6, 5.6 * p0.scale);
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.94;
        ctx.strokeStyle = particle.color || '#a6e4ff';
        ctx.lineWidth = Math.max(1.3, 2.6 * p0.scale);
        ctx.stroke();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.8, 1.1 * p0.scale);
        ctx.stroke();
      });
      ctx.restore();
      return;
    }
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.color;
    for (let i = 1; i < particle.points.length; i++) {
      drawSegment(ctx, particle.points[i - 1].x, particle.points[i - 1].y, particle.points[i].x, particle.points[i].y);
    }
  }

  function drawDiamond(ctx, cx, cy, radius) {
    const reach = radius | 0;
    for (let dx = -reach; dx <= reach; dx++) {
      const dy = reach - Math.abs(dx);
      ctx.fillRect(cx + dx, cy - dy, 1, 1);
      if (dy) ctx.fillRect(cx + dx, cy + dy, 1, 1);
    }
  }

  function drawFlash(ctx, particle, alpha) {
    if (alpha < 0.02) return;
    if (isRich(ctx)) {
      const p = projectPoint(particle.x, particle.y, particle.z ?? 16);
      const sc = p.scale;
      ctx.save();
      drawGlowSprite(ctx, p.sx, p.sy, 19 * sc, '#ffe066', 0.86 * alpha);
      drawAnamorphicFlare(ctx, p.sx, p.sy, 24 * sc, 1.8 * sc, '#ffe56a', 0.78 * alpha, '#6ef2ff');
      ctx.translate(p.sx, p.sy);
      withAdditive(ctx, () => {
        ctx.globalAlpha = alpha * 0.92;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = (i % 2 === 0 ? (i % 4 === 0 ? 12.5 : 8.5) : 2.6) * sc;
          const a = (i * Math.PI) / 4;
          if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = '#ffef96';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1.2, 3.0 * sc), 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
      return;
    }
    const cx = Math.round(particle.x);
    const cy = Math.round(particle.y);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#3a2410';
    drawDiamond(ctx, cx, cy, 8);
    ctx.fillStyle = '#ffe56a';
    drawDiamond(ctx, cx, cy, 6);
  }

  function drawImpact(ctx, particle, alpha, short) {
    if (alpha < 0.02) return;
    let arm = Math.max(3, particle.arm | 0);
    if (short) arm = particle.crit ? 4 : 3;
    if (isRich(ctx)) {
      const p = projectPoint(particle.x, particle.y, particle.z ?? 15);
      const sc = p.scale;
      const spikes = short ? 4 : 6;
      const outer = (arm + 3.2) * sc;
      const inner = Math.max(1.8, outer * 0.36);
      ctx.save();
      drawGlowSprite(ctx, p.sx, p.sy, outer * 1.45, short && particle.crit ? '#ffe56a' : particle.color, 0.56 * alpha);
      ctx.translate(p.sx, p.sy);
      withAdditive(ctx, () => {
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        for (let i = 0; i < spikes * 2; i++) {
          const r = i % 2 === 0 ? outer : inner;
          const a = (i * Math.PI) / spikes;
          if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = short && particle.crit ? '#ffe56a' : particle.color;
        ctx.fill();
        ctx.fillStyle = particle.core || '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1.0, inner * 0.65), 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
      return;
    }
    const cx = Math.round(particle.x);
    const cy = Math.round(particle.y);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(cx - arm, cy - 1, arm * 2 + 1, 3);
    ctx.fillRect(cx - 1, cy - arm, 3, arm * 2 + 1);
    ctx.fillStyle = short && particle.crit ? '#ffe56a' : particle.color;
    ctx.fillRect(cx - arm, cy, arm * 2 + 1, 1);
    ctx.fillRect(cx, cy - arm, 1, arm * 2 + 1);
    ctx.fillStyle = particle.core || particle.color;
    ctx.fillRect(cx - 1, cy - 1, 3, 3);
  }

  function drawNotch(ctx, particle, alpha) {
    if (alpha < 0.02) return;
    if (isRich(ctx)) {
      const p = projectPoint(particle.x, particle.y, particle.z ?? 10);
      const sc = p.scale;
      ctx.save();
      const r = (particle.heavy ? 9.5 : 6.5) * sc;
      drawGlowSprite(ctx, p.sx, p.sy, r * 1.75, '#ff4834', 0.88 * alpha);
      ctx.restore();
      return;
    }
    const cx = Math.round(particle.x);
    const y = Math.round(particle.y);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#ff5a3c';
    ctx.fillRect(cx - 2, y - 4, 4, 6);
  }

  function drawPlus(ctx, x, y, arm, color, core, alpha, z = 14) {
    if (alpha < 0.02) return;
    if (isRich(ctx)) {
      const p = projectPoint(x, y, z);
      const a = Math.max(2, arm * p.scale * 1.2);
      ctx.save();
      withAdditive(ctx, () => {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.1, 2.0 * p.scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.sx - a, p.sy); ctx.lineTo(p.sx + a, p.sy);
        ctx.moveTo(p.sx, p.sy - a); ctx.lineTo(p.sx, p.sy + a);
        ctx.stroke();
        ctx.fillStyle = core || '#ffffff';
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, Math.max(0.9, 1.5 * p.scale), 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
      return;
    }
    const cx = Math.round(x);
    const cy = Math.round(y);
    const reach = Math.max(1, arm | 0);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(cx - reach, cy, reach * 2 + 1, 1);
    ctx.fillRect(cx, cy - reach, 1, reach * 2 + 1);
  }

  function drawDot(ctx, particle, alpha) {
    if (alpha < 0.02 || !Number.isFinite(particle.x) || !Number.isFinite(particle.y)) return;
    const size = particle.life < particle.maxLife * 0.35 ? 1.2 : (particle.size || 2.2);
    if (isRich(ctx)) {
      const z = particle.z ?? 10;
      const p = projectPoint(particle.x, particle.y, z);
      const sc = p.scale;
      const crowded = particles.length > 140;

      // Optical glow halo on larger/hot sparks & motes (trimmed gracefully under heavy particle saturation)
      if (size >= (crowded ? 2.0 : 1.7) && alpha > 0.24) {
        drawGlowSprite(ctx, p.sx, p.sy, Math.max(2.6, size * 2.2 * sc), particle.color, alpha * 0.48, 'lighter');
      }

      const prevComp = ctx.globalCompositeOperation;
      ctx.globalCompositeOperation = 'lighter';
      if (particle.kind === 'spark') {
        // Wet-asphalt reflection dot directly underneath foreground bouncing sparks
        if (z < 24 && particle.y <= ARENA.fenceY + 4 && (!crowded || sc >= 0.62)) {
          const gnd = projectPoint(particle.x, particle.y, 0);
          const prox = 1 - z / 24;
          ctx.globalAlpha = alpha * prox * prox * 0.54;
          ctx.fillStyle = particle.color;
          ctx.beginPath();
          drawEllipse(ctx, gnd.sx, gnd.sy + 1.4 * sc, Math.max(1.1, size * (0.9 + prox * 0.65) * sc), Math.max(0.55, size * 0.4 * sc));
          ctx.fill();
        }

        // Velocity-stretched hot spark streak
        if (Number.isFinite(particle.px) && Number.isFinite(particle.py)) {
          const prev = projectPoint(particle.px, particle.py, particle.pz ?? z);
          const dx = p.sx - prev.sx;
          const dy = p.sy - prev.sy;
          if (dx * dx + dy * dy > 0.7) {
            ctx.lineCap = 'round';
            ctx.globalAlpha = alpha * 0.72;
            ctx.strokeStyle = particle.color;
            ctx.lineWidth = Math.max(1.0, size * 0.92 * sc);
            ctx.beginPath();
            ctx.moveTo(prev.sx - dx * 1.05, prev.sy - dy * 1.05);
            ctx.lineTo(p.sx, p.sy);
            ctx.stroke();

            if (!crowded || size >= 1.8) {
              ctx.globalAlpha = alpha * 0.94;
              ctx.strokeStyle = '#fff9de';
              ctx.lineWidth = Math.max(0.6, size * 0.4 * sc);
              ctx.beginPath();
              ctx.moveTo(prev.sx, prev.sy);
              ctx.lineTo(p.sx, p.sy);
              ctx.stroke();
            }
          }
        }
      }
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, Math.max(0.85, size * 0.66 * sc), 0, Math.PI * 2);
      ctx.fill();
      if (size >= 1.5) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, Math.max(0.45, size * 0.32 * sc), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = prevComp || 'source-over';
      ctx.globalAlpha = 1;
      return;
    }
    const s = Math.max(1, Math.round(size));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.color;
    ctx.fillRect(Math.round(particle.x - s / 2), Math.round(particle.y - s / 2), s, s);
  }

  function drawSmoke(ctx, particle, alpha) {
    if (alpha < 0.02 || !isRich(ctx)) return;
    const p = projectPoint(particle.x, particle.y, particle.z ?? 12);
    const r = safeR(particle.radius * p.scale, 2);
    const isSteam = particle.color === '#c4e8f8';
    if (isSteam) {
      drawGlowSprite(ctx, p.sx, p.sy, r * 1.15, '#c4e8f8', alpha * 0.42, 'source-over');
    } else {
      const warmLit = particle.color === '#261414' || particle.color === '#26181c' || particle.color === '#24181c';
      drawBacklitSmokePuff(
        ctx,
        p.sx,
        p.sy,
        r * 1.12,
        r * 0.9,
        alpha * 0.62,
        warmLit ? '#ff7c2c' : null,
        warmLit ? alpha * 0.36 : 0,
        Math.round(particle.x * 7 + particle.y * 13),
      );
    }
  }

  function drawSplatter(ctx, particle, alpha) {
    if (alpha < 0.02 || !isRich(ctx)) return;
    const sp = projectSpan(particle.x, particle.y, particle.radius, particle.radius, 0);
    ctx.globalAlpha = alpha * 0.62;
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawShard(ctx, particle, alpha) {
    if (alpha < 0.02 || !isRich(ctx)) return;
    const p = projectPoint(particle.x, particle.y, particle.z ?? 12);
    const sz = Math.max(1.5, particle.size * p.scale);
    ctx.save();
    ctx.translate(p.sx, p.sy);
    ctx.rotate(particle.angle);
    // Deep refractive shadow facet half
    ctx.globalAlpha = alpha * 0.86;
    ctx.fillStyle = particle.shadowColor || '#1b6eb8';
    ctx.beginPath();
    ctx.moveTo(0, -sz);
    ctx.lineTo(sz * 0.56, 0);
    ctx.lineTo(0, sz);
    ctx.closePath();
    ctx.fill();
    // Bright lit crystal facet + additive specular glint
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * 0.94;
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.moveTo(0, -sz);
    ctx.lineTo(0, sz);
    ctx.lineTo(-sz * 0.56, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -sz * 0.82);
    ctx.lineTo(sz * 0.22, -sz * 0.1);
    ctx.lineTo(-sz * 0.24, sz * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawGib(ctx, particle, alpha) {
    if (alpha < 0.02 || !isRich(ctx)) return;
    const p = projectPoint(particle.x, particle.y, particle.z ?? 10);
    const sz = Math.max(1.4, particle.size * p.scale);
    // Contact shadow on street when airborne
    if ((particle.z ?? 0) > 1.5 && particle.y <= ARENA.fenceY + 4) {
      const gnd = projectPoint(particle.x, particle.y, 0);
      ctx.globalAlpha = alpha * 0.38;
      ctx.fillStyle = '#08050a';
      ctx.beginPath();
      drawEllipse(ctx, gnd.sx, gnd.sy + 1, sz * 0.9, sz * 0.45);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(p.sx, p.sy);
    ctx.rotate(particle.angle || 0);
    ctx.globalAlpha = alpha * 0.92;
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.moveTo(-sz, -sz * 0.55);
    ctx.lineTo(sz * 0.9, -sz * 0.35);
    ctx.lineTo(sz * 0.65, sz * 0.72);
    ctx.lineTo(-sz * 0.72, sz * 0.58);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = particle.highlight || '#9a2038';
    ctx.fillRect(-sz * 0.55, -sz * 0.42, sz * 0.78, sz * 0.35);
    ctx.restore();
  }

  function drawSweepWave(ctx, particle, alpha) {
    if (alpha < 0.02 || !isRich(ctx)) return;
    const wy = clamp(particle.y, 12, ARENA.fenceY);
    const edge = roadEdgesAtWorldY(wy);
    const trailEdge = roadEdgesAtWorldY(Math.min(ARENA.fenceY, wy + 46));
    const sc = edge.scale;
    const prevComp = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';

    // Trailing energy ribbon filling perspective boulevard behind the wave crest
    ctx.globalAlpha = alpha * 0.34;
    ctx.fillStyle = particle.color || '#5cf4ff';
    ctx.beginPath();
    ctx.moveTo(edge.left, edge.sy);
    ctx.quadraticCurveTo(edge.center, edge.sy - 14 * sc, edge.right, edge.sy);
    ctx.lineTo(trailEdge.right, trailEdge.sy);
    ctx.quadraticCurveTo(trailEdge.center, trailEdge.sy - 8 * trailEdge.scale, trailEdge.left, trailEdge.sy);
    ctx.closePath();
    ctx.fill();

    // Bold electric cyan & golden leading crest arc
    ctx.lineCap = 'round';
    ctx.globalAlpha = alpha * 0.68;
    ctx.strokeStyle = particle.color || '#5cf4ff';
    ctx.lineWidth = Math.max(4, 9.5 * sc);
    ctx.beginPath();
    ctx.moveTo(edge.left, edge.sy);
    ctx.quadraticCurveTo(edge.center, edge.sy - 16 * sc, edge.right, edge.sy);
    ctx.stroke();

    ctx.globalAlpha = alpha * 0.95;
    ctx.strokeStyle = particle.accent || '#ffe45c';
    ctx.lineWidth = Math.max(2, 4.2 * sc);
    ctx.stroke();

    ctx.globalAlpha = alpha;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, 1.8 * sc);
    ctx.stroke();

    ctx.globalCompositeOperation = prevComp || 'source-over';
    ctx.globalAlpha = 1;
    drawGlowSprite(ctx, edge.center, edge.sy - 12 * sc, Math.max(22, edge.width * 0.28), particle.color || '#5cf4ff', alpha * 0.45, 'lighter');
  }

  function drawDecal(ctx, decal) {
    const ratio = decal.maxLife > 0 ? clamp(decal.life / decal.maxLife, 0, 1) : 0;
    if (ratio < 0.02) return;
    const sp = projectSpan(decal.x, decal.y, decal.radius, decal.radius, 0);
    const rx = safeR(sp.rx, 3);
    const ry = safeR(sp.ry, 1.8);
    const sc = sp.scale;
    const atten = Math.min(1, ratio * 1.65) * (1 - sp.fog * 0.35);
    if (atten < 0.02) return;

    const sprite = typeof ctx.drawImage === 'function' ? getDecalSprite(decal.subKind, decal.seed) : null;
    if (sprite) {
      ctx.globalAlpha = atten;
      ctx.drawImage(sprite, sp.sx - rx * 1.16, sp.sy - ry * 1.16, rx * 2.32, ry * 2.32);
      ctx.globalAlpha = 1;
    } else {
      // Lightweight gradient-free fallback for mock contexts lacking drawImage
      ctx.globalAlpha = atten * 0.62;
      ctx.fillStyle = decal.subKind === 'frost' ? '#70d8ff'
        : decal.subKind === 'acid' ? '#2c6816'
          : decal.subKind === 'plasma' ? '#10182a'
            : '#0c070a';
      ctx.beginPath();
      drawEllipse(ctx, sp.sx, sp.sy, rx, ry);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Fresh cooling glow accent (batched single path — zero gradients!)
    if (decal.subKind === 'scorch') {
      const heat = ratio * ratio;
      if (heat > 0.12) {
        const prevComp = ctx.globalCompositeOperation;
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.strokeStyle = `rgba(255, 114, 32, ${(0.58 * heat).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.8, 1.5 * sc);
        ctx.beginPath();
        for (let c = 0; c < 3; c++) {
          const a = ((mix(decal.seed + c * 31) & 255) / 255) * Math.PI * 2;
          const len = 0.45 + rand01(decal.seed + c * 47) * 0.4;
          ctx.moveTo(sp.sx, sp.sy);
          ctx.lineTo(sp.sx + Math.cos(a) * rx * len * 0.5, sp.sy + Math.sin(a) * ry * len * 0.5);
          ctx.lineTo(sp.sx + Math.cos(a + 0.24) * rx * len, sp.sy + Math.sin(a + 0.24) * ry * len);
        }
        ctx.stroke();
        ctx.globalCompositeOperation = prevComp || 'source-over';
      }
    } else if (decal.subKind === 'plasma') {
      const glow = ratio * ratio;
      if (glow > 0.18) {
        drawGlowSprite(ctx, sp.sx, sp.sy, Math.max(6, rx * 0.72), '#68e8ff', glow * 0.34, 'lighter');
      }
    }
  }

  function drawTelegraph(ctx, tel, reduced) {
    const progress = tel.maxLife > 0 ? clamp(1 - tel.life / tel.maxLife, 0, 1) : 1;
    const pulse = reduced ? 0.82 : (0.58 + 0.42 * Math.sin(progress * Math.PI * 10));
    const fadeOut = tel.life < 0.12 ? clamp(tel.life / 0.12, 0, 1) : 1;
    const alpha = clamp((0.46 + 0.36 * progress) * pulse * fadeOut, 0, 0.95);
    if (alpha < 0.02) return;

    const prevComp = ctx.globalCompositeOperation;
    if (tel.kind === 'charge') {
      // Pulsing perspective crimson/amber danger lane on the street
      const y0 = clamp(Math.min(tel.y, tel.targetY), 10, ARENA.fenceY - 8);
      const y1 = clamp(Math.max(tel.y, tel.targetY), y0 + 24, ARENA.fenceY - 4);
      const hw = Math.max(14, tel.radius * 0.72);
      const pFL = projectPoint(tel.x - hw, y0, 0);
      const pFR = projectPoint(tel.x + hw, y0, 0);
      const pNL = projectPoint(tel.targetX - hw, y1, 0);
      const pNR = projectPoint(tel.targetX + hw, y1, 0);

      ctx.globalAlpha = alpha * 0.34;
      ctx.fillStyle = '#ff2838';
      ctx.beginPath();
      ctx.moveTo(pFL.sx, pFL.sy);
      ctx.lineTo(pFR.sx, pFR.sy);
      ctx.lineTo(pNR.sx, pNR.sy);
      ctx.lineTo(pNL.sx, pNL.sy);
      ctx.closePath();
      ctx.fill();

      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * 0.9;
      ctx.strokeStyle = '#ff5442';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(pFL.sx, pFL.sy); ctx.lineTo(pNL.sx, pNL.sy);
      ctx.moveTo(pFR.sx, pFR.sy); ctx.lineTo(pNR.sx, pNR.sy);
      ctx.stroke();

      // Animated sweeping hazard chevrons along the danger lane
      ctx.strokeStyle = '#ffbf44';
      ctx.lineWidth = 1.8;
      for (let c = 0; c < 3; c++) {
        const f = reduced ? ((c + 0.5) / 3) : ((progress * 2.2 + c / 3) % 1);
        const cy = y0 + (y1 - y0) * f;
        const cx = tel.x + (tel.targetX - tel.x) * f;
        const pL = projectPoint(cx - hw * 0.62, cy - 6, 0);
        const pM = projectPoint(cx, cy + 8, 0);
        const pR = projectPoint(cx + hw * 0.62, cy - 6, 0);
        ctx.globalAlpha = alpha * Math.sin(f * Math.PI);
        ctx.beginPath();
        ctx.moveTo(pL.sx, pL.sy);
        ctx.lineTo(pM.sx, pM.sy);
        ctx.lineTo(pR.sx, pR.sy);
        ctx.stroke();
      }
    } else {
      // Pulsing perspective target warning circle (barrage / burrower surface)
      const tx = tel.targetX ?? tel.x;
      const ty = clamp(tel.targetY ?? tel.y, 16, ARENA.fenceY - 12);
      const sp = projectSpan(tx, ty, tel.radius, Math.min(tel.radius, 24), 0);
      const rx = safeR(sp.rx, 5);
      const ry = safeR(sp.ry, 2.8);
      const col = tel.kind === 'surface' ? '#ff942c' : '#ff3248';

      // If barrage originates upstream from a Boss, draw pulsing threat lock-on line to wall impact zone
      if (tel.kind === 'barrage' && Math.abs(ty - tel.y) > 22) {
        const orig = projectPoint(tel.x, clamp(tel.y, 10, ARENA.fenceY - 12), 16);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha * 0.55;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.0, 1.5 * sp.scale);
        ctx.beginPath();
        ctx.moveTo(orig.sx, orig.sy);
        ctx.lineTo(sp.sx, sp.sy);
        ctx.stroke();
        ctx.globalCompositeOperation = prevComp || 'source-over';
      }

      // Outer tinted warning zone + growing inner detonation lock-on fill
      ctx.globalAlpha = alpha * 0.24;
      ctx.fillStyle = col;
      ctx.beginPath();
      drawEllipse(ctx, sp.sx, sp.sy, rx, ry);
      ctx.fill();

      ctx.globalAlpha = alpha * 0.42;
      ctx.beginPath();
      drawEllipse(ctx, sp.sx, sp.sy, Math.max(1.5, rx * progress), Math.max(1, ry * progress));
      ctx.fill();

      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * 0.95;
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.2, 2.0 * sp.scale);
      ctx.beginPath();
      drawEllipse(ctx, sp.sx, sp.sy, rx, ry);
      ctx.stroke();

      // Tactical crosshair ticks
      ctx.strokeStyle = '#ffd666';
      ctx.lineWidth = Math.max(0.9, 1.3 * sp.scale);
      ctx.beginPath();
      ctx.moveTo(sp.sx - rx * 1.15, sp.sy); ctx.lineTo(sp.sx - rx * 0.72, sp.sy);
      ctx.moveTo(sp.sx + rx * 0.72, sp.sy); ctx.lineTo(sp.sx + rx * 1.15, sp.sy);
      ctx.moveTo(sp.sx, sp.sy - ry * 1.2); ctx.lineTo(sp.sx, sp.sy - ry * 0.7);
      ctx.moveTo(sp.sx, sp.sy + ry * 0.7); ctx.lineTo(sp.sx, sp.sy + ry * 1.2);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = prevComp || 'source-over';
    ctx.globalAlpha = 1;
  }

  function drawXpMotes(ctx, reduced) {
    if (reduced || (xpMotes.length === 0 && xpFlashes.length === 0)) return;
    const prevComp = ctx.globalCompositeOperation;
    for (let i = 0; i < xpMotes.length; i++) {
      const m = xpMotes[i];
      const a = Math.min(1, m.life * 4);
      if (a <= 0.02) continue;
      drawGlowSprite(ctx, m.sx, m.sy, m.radius * 3.1, m.color, a * 0.68, 'lighter');
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = 0; i < xpMotes.length; i++) {
      const m = xpMotes[i];
      const a = Math.min(1, m.life * 4);
      if (a <= 0.02) continue;
      const dx = m.sx - m.px;
      const dy = m.sy - m.py;
      if (dx * dx + dy * dy > 0.5) {
        ctx.globalAlpha = a * 0.74;
        ctx.strokeStyle = m.color;
        ctx.lineWidth = m.radius * 1.15;
        ctx.beginPath();
        ctx.moveTo(m.px - dx * 0.9, m.py - dy * 0.9);
        ctx.lineTo(m.sx, m.sy);
        ctx.stroke();
      }
      ctx.globalAlpha = a;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(m.sx, m.sy, m.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = m.core;
      ctx.beginPath();
      ctx.arc(m.sx, m.sy, m.radius * 0.52, 0, Math.PI * 2);
      ctx.fill();
    }
    // Tiny XP bar arrival flash bursts at (44, 46)
    for (let i = 0; i < xpFlashes.length; i++) {
      const f = xpFlashes[i];
      const t = f.maxLife > 0 ? clamp(f.life / f.maxLife, 0, 1) : 0;
      if (t <= 0.02) continue;
      const rad = f.radius * (1.45 - t * 0.65);
      ctx.globalCompositeOperation = prevComp || 'source-over';
      drawGlowSprite(ctx, f.sx, f.sy, rad * 1.7, f.color, t * 0.85, 'lighter');
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = t * 0.92;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(f.sx, f.sy, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = prevComp || 'source-over';
    ctx.globalAlpha = 1;
  }

  function drawArc(ctx, particle, alpha) {
    if (alpha < 0.02 || !particle.points || particle.points.length < 2) return;
    if (isRich(ctx)) {
      ctx.save();
      withAdditive(ctx, () => {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        const p0 = projectPoint(particle.points[0].x, particle.points[0].y, particle.points[0].y <= 12 ? 96 : 16);
        ctx.moveTo(p0.sx, p0.sy);
        for (let i = 1; i < particle.points.length; i++) {
          const pt = particle.points[i];
          const wz = pt.y <= 12 ? 96 : 16;
          const pi = projectPoint(pt.x, pt.y, wz);
          ctx.lineTo(pi.sx, pi.sy);
        }
        ctx.globalAlpha = alpha * 0.52;
        ctx.strokeStyle = particle.color;
        ctx.lineWidth = 5.2;
        ctx.stroke();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      });
      ctx.restore();
      return;
    }
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.color;
    for (let i = 1; i < particle.points.length; i++) {
      drawSegment(ctx, particle.points[i - 1].x, particle.points[i - 1].y, particle.points[i].x, particle.points[i].y);
    }
  }

  function drawPips(ctx, particle, alpha) {
    if (alpha < 0.02) return;
    const count = particle.count | 0;
    if (isRich(ctx)) {
      const p = projectPoint(particle.x, particle.y, particle.z ?? 10);
      const sc = p.scale;
      const w = Math.max(1.5, 2.6 * sc);
      const gap = Math.max(1, 1.4 * sc);
      const total = count * w + Math.max(0, count - 1) * gap;
      let cursor = p.sx - total * 0.5;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      for (let i = 0; i < count; i++) {
        ctx.fillRect(cursor, p.sy, w, w);
        cursor += w + gap;
      }
      ctx.globalAlpha = 1;
      return;
    }
    const total = count * 2 + Math.max(0, count - 1);
    let cursor = Math.round(particle.x - total / 2);
    const y = Math.round(particle.y);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.color;
    for (let i = 0; i < count; i++) {
      ctx.fillRect(cursor, y, 2, 2);
      cursor += 3;
    }
  }

  function drawCrack(ctx, particle, alpha) {
    if (alpha < 0.02) return;
    if (isRich(ctx)) {
      const pL = projectPoint(particle.x - particle.length * 0.5, particle.y, 0);
      const pR = projectPoint(particle.x + particle.length * 0.5, particle.y, 0);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = particle.color;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(pL.sx, pL.sy);
      for (let s = 1; s < 6; s++) {
        const f = s / 6;
        ctx.lineTo(pL.sx + (pR.sx - pL.sx) * f, pL.sy + (s % 2 ? 2.5 : -2));
      }
      ctx.lineTo(pR.sx, pR.sy);
      ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }
    const y = Math.round(particle.y);
    const start = Math.round(particle.x - particle.length / 2);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.color;
    for (let i = 0; i < particle.length; i += 2) {
      ctx.fillRect(start + i, y + (i % 4 === 0 ? 1 : 0), 2, 1);
    }
  }

  function drawGlowline(ctx, particle, alpha) {
    if (alpha < 0.02) return;
    if (isRich(ctx)) {
      const edge = roadEdgesAtWorldY(clamp(particle.y, 0, ARENA.fenceY));
      const prevComp = ctx.globalCompositeOperation;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * 0.48;
      ctx.strokeStyle = particle.color;
      ctx.lineWidth = 6.5 * edge.scale;
      ctx.beginPath();
      ctx.moveTo(edge.left + 4, edge.sy);
      ctx.lineTo(edge.right - 4, edge.sy);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.95;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8 * edge.scale;
      ctx.stroke();
      ctx.globalCompositeOperation = prevComp || 'source-over';
      ctx.globalAlpha = 1;
      return;
    }
    ctx.globalAlpha = alpha * 0.9;
    ctx.fillStyle = particle.color;
    const y = Math.round(particle.y);
    for (let x = 8; x < ARENA.width - 8; x += 3) {
      if (particle.broken && x % 9 === 0) continue;
      ctx.fillRect(x, y, 2, 1);
    }
  }

  function floaterDisplayText(floater, lang) {
    if (floater.isPopup) {
      if (floater.customTextEn || floater.customTextZh) {
        return lang === 'zh' ? (floater.customTextZh || floater.customTextEn) : (floater.customTextEn || floater.customTextZh);
      }
      const style = POPUP_STYLES[floater.popupTag];
      if (!style) return floater.popupTag.toUpperCase();
      return reactionText(floater.visualCluster,lang==='zh' ? style.zh : style.en,lang);
    }
    const base = formatDamageNumber(floater.amount, lang);
    if (!base) return '';
    if (floater.channel === 'fence') return '−'+base;
    if (floater.channel === 'heal' || floater.channel === 'energy') return `+${base}`;
    if (floater.crit) return `${base}!`;
    return base;
  }

  // Ultra-fast single-stroke + single-fill tactical typography with cached font strings
  function drawCyberText(ctx, text, sx, sy, color, scale, alpha, pop, floater, depthScale, fontState) {
    if (!text || alpha < 0.02) return;
    const isPopup = Boolean(floater.isPopup);
    const isCritNum = Boolean(floater.crit);
    const popupStyle = isPopup ? POPUP_STYLES[floater.popupTag] : null;
    const hasBadge = Boolean(floater.badge || (popupStyle && popupStyle.badge));

    // Crisp legible sizing: 11-12px normal hits, 15-17px bold crit pop, bold dramatic callouts
    const depthMul = clamp(0.92 + 0.14 * depthScale, 0.92, 1.08);
    let basePx;
    if (isPopup) {
      basePx = scale >= 3.0 ? 15.2 : scale >= 2.5 ? 13.4 : 11.4;
    } else if (isCritNum) {
      basePx = 15.2;
    } else if (floater.isPercentHp) {
      basePx = 13.4;
    } else if (scale >= 2.25) {
      basePx = 12.6;
    } else if (scale <= 1.7) {
      basePx = 10.2;
    } else {
      basePx = 11.6;
    }
    const maxPx = sy<165 ? 12 : floater.visualCluster ? 13 : isPopup ? 19 : (isCritNum ? 18 : 15);
    const minPx = Math.min(maxPx,floater.visualCluster ? 11 : isCritNum ? 14 : (isPopup ? 11 : 10));
    const fontSize = clamp(Math.round(basePx * pop * depthMul), minPx, maxPx);

    const weight = (isCritNum || isPopup || floater.isPercentHp) ? 800 : 700;
    const slant = isCritNum || isPopup;
    const fontStr = getCachedFont(slant, weight, fontSize);
    if (!fontState || fontState.lastFont !== fontStr) {
      ctx.font = fontStr;
      if (fontState) fontState.lastFont = fontStr;
    }
    if (!fontState) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
    }

    ctx.globalAlpha = alpha;
    const estTw = text.length * fontSize * 0.58;

    // Only call ctx.measureText when drawing a chamfered badge box!
    if (hasBadge) {
      const tw = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : estTw;
      const padX = 7;
      const bw = tw + padX * 2;
      const bh = fontSize + 6;
      const bx = sx - bw * 0.5;
      const by = sy - bh * 0.5;
      chamferRect(ctx, bx, by, bw, bh, 3.2);
      ctx.fillStyle = 'rgba(5, 9, 16, 0.84)';
      ctx.fill();
      ctx.strokeStyle = rgba(color, 0.78);
      ctx.lineWidth = 1.0;
      ctx.stroke();

      // Razor-thin glowing left accent bar (Cyberpunk 2077 HUD signature)
      ctx.fillStyle = color;
      ctx.fillRect(bx + 1.6, by + 2.2, 2.2, bh - 4.4);
      drawGlowSprite(ctx, sx, sy, Math.max(14, tw * 0.52), color, alpha * 0.28, 'lighter');
    } else if (isCritNum) {
      drawGlowSprite(ctx, sx, sy, Math.max(13, estTw * 0.48), color, alpha * 0.24, 'lighter');
    }

    // 1 crisp dark stroke + 1 crisp luminous fill (replaces 4-pass text rendering!)
    ctx.globalAlpha = alpha;
    ctx.lineWidth = isCritNum || hasBadge ? 2.6 : 2.1;
    ctx.strokeStyle = 'rgba(4, 7, 13, 0.94)';
    ctx.strokeText(text, sx, sy);

    ctx.fillStyle = isCritNum && !isPopup ? '#fff176' : color;
    ctx.fillText(text, sx, sy);

    // Crisp subtle 4-point spark glint on CRIT numbers (replaces bulky [ ] brackets!)
    if (isCritNum && !isPopup) {
      const gx = sx + estTw * 0.46 + 2.2;
      const gy = sy - fontSize * 0.34;
      const gs = 3.6;
      const prevComp = ctx.globalCompositeOperation;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * 0.92;
      ctx.fillStyle = '#fffce0';
      ctx.beginPath();
      ctx.moveTo(gx, gy - gs);
      ctx.lineTo(gx + gs * 0.28, gy - gs * 0.28);
      ctx.lineTo(gx + gs, gy);
      ctx.lineTo(gx + gs * 0.28, gy + gs * 0.28);
      ctx.lineTo(gx, gy + gs);
      ctx.lineTo(gx - gs * 0.28, gy + gs * 0.28);
      ctx.lineTo(gx - gs, gy);
      ctx.lineTo(gx - gs * 0.28, gy - gs * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = prevComp || 'source-over';
    }
    ctx.globalAlpha = 1;
  }

  function drawPixelText(ctx, text, x, y, color, scale, alpha) {
    if (!text || alpha < 0.02) return;
    const size = Math.max(1, Math.round(scale) | 0);
    const advance = 3 * size + size;
    const origin = Math.round(x - (text.length * advance - size) / 2);
    const top = Math.round(y);
    const blit = (offsetX, offsetY) => {
      let cursor = origin + offsetX;
      const rowTop = top + offsetY;
      for (let c = 0; c < text.length; c++) {
        const glyph = GLYPHS[text[c]];
        if (glyph) {
          for (let row = 0; row < glyph.length; row++) {
            const line = glyph[row];
            for (let col = 0; col < line.length; col++) {
              if (line[col] === '1') ctx.fillRect(cursor + col * size, rowTop + row * size, size, size);
            }
          }
        }
        cursor += advance;
      }
    };
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillStyle = '#140e0c';
    blit(1, 1);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    blit(0, 0);
  }

  function drawFloater(ctx, floater, reduced, lang, richText, fontState, placed) {
    const rich = richText != null ? richText : (isRich(ctx) && typeof ctx.fillText === 'function' && typeof ctx.strokeText === 'function');
    if (floater.richOnly && !rich) return;
    // The integrated HUD already owns these cues. Keep particles and
    // audio, but do not draw a second message over the aiming lane.
    if (placed && (floater.popupTag==='overdrive_start' || floater.popupTag==='overdrive_ready'
      || floater.popupTag==='level_up' || floater.popupTag==='evolution'
      || floater.popupTag==='fire_tornado')) return;
    const alpha = fade(floater);
    const text = floaterDisplayText(floater, lang);
    if (!text || alpha < 0.02) return;

    if (rich) {
      const age = floater.maxLife > 0 ? 1 - floater.life / floater.maxLife : 1;
      const wx = reduced ? floater.originX : floater.x;
      const wy = reduced ? floater.originY : floater.anchorY;
      const wz = reduced ? (floater.originZ ?? 20) : (floater.z ?? 20);
      const p = projectPoint(wx, wy, wz);
      const arcX = reduced ? 0 : (floater.rxDrift || 0) * Math.min(1, age * 1.45);
      let sx = clamp(p.sx + arcX, 24, ARENA.width - 24);
      let sy = clamp(p.sy, 22, ARENA.height - 18);

      if (placed) {
        const px = sy<150 ? 12 : floater.crit || floater.isPopup ? 17 : 12;
        const slot = placeNumber(placed,sx,sy,labelWidth(text,px),px,true);
        if (!slot) return;
        sx = slot.sx;
        sy = slot.sy;
      }

      const basePop = reduced ? 1 : (age < 0.15 ? 1 + (1 - age / 0.15) * (floater.crit || floater.isPopup ? 0.24 : 0.18) : 1);
      const mergeBoost = (!reduced && floater.mergePop > 0) ? (1 + (floater.mergePop / 0.14) * 0.18) : 1;
      const pop = basePop * mergeBoost;

      drawCyberText(ctx, text, sx, sy, floater.color, floater.scale, alpha, pop, floater, p.scale, fontState);

      if (floater.execute === true) {
        // Sleek glowing crimson holographic execute diamond marker above number!
        const prevComp = ctx.globalCompositeOperation;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;
        const exY = sy - 12;
        ctx.fillStyle = '#ff3a32';
        ctx.beginPath();
        ctx.moveTo(sx, exY - 3.6);
        ctx.lineTo(sx + 4.0, exY);
        ctx.lineTo(sx, exY + 3.2);
        ctx.lineTo(sx - 4.0, exY);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fff0d4';
        ctx.beginPath();
        ctx.arc(sx, exY, 1.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = prevComp || 'source-over';
        ctx.globalAlpha = 1;
      }
      return;
    }

    // Minimal stub-ctx fallback (100% preserves poison-beside-burn & boss-approach-sound tests!)
    const x = reduced ? floater.originX : floater.x;
    const y = reduced ? floater.originY : floater.y;
    drawPixelText(ctx, text, x, y, floater.color, floater.scale, alpha);
    if (floater.execute === true) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#ff3a32';
      ctx.fillRect(Math.round(x) - 1, Math.round(y) - 3, 2, 2);
      ctx.restore();
    }
  }

  function drawReducedMark(ctx, particle, alpha) {
    const x = Number.isFinite(particle.markX) ? particle.markX : particle.x;
    const y = Number.isFinite(particle.markY) ? particle.markY : particle.y;
    drawImpact(ctx, {
      x, y, z: particle.z ?? 14,
      arm: particle.crit ? 4 : 3,
      color: particle.crit ? '#ffe56a' : (particle.shaft || particle.color || particle.head || '#d5ddd8'),
      core: particle.crit ? '#fff6d2' : (particle.core || particle.head || '#f2f5f4'),
      crit: !!particle.crit,
    }, alpha, true);
  }

  function drawParticle(ctx, particle, reduced, rich, target) {
    if (particle.richOnly && !rich) return;
    if (reduced && (particle.motionOnly || REDUCED_TRAILS.has(particle.kind))) {
      if (particle.markWhenReduced) drawReducedMark(ctx, particle, fade(particle));
      return;
    }
    const alpha = fade(particle)*visibilityGain(target,particle.x,particle.y);
    if (alpha<.018) return;
    switch (particle.kind) {
      case 'spark':
      case 'mote':
      case 'orbit':
        drawDot(ctx, particle, alpha);
        break;
      case 'smoke':
        drawSmoke(ctx, particle, alpha);
        break;
      case 'splatter':
        drawSplatter(ctx, particle, alpha);
        break;
      case 'shard':
        drawShard(ctx, particle, alpha);
        break;
      case 'gib':
        drawGib(ctx, particle, alpha);
        break;
      case 'sweepwave':
        drawSweepWave(ctx, particle, alpha);
        break;
      case 'plus':
        drawPlus(ctx, particle.x, particle.y, particle.arm, particle.color, particle.core, alpha, particle.z ?? 14);
        break;
      case 'block':
        if (alpha < 0.02) break;
        if (rich) {
          const p = projectPoint(particle.x, particle.y, particle.z ?? 14);
          const w = particle.w * p.scale;
          const h = particle.h * p.scale;
          ctx.globalAlpha = alpha;
          ctx.fillStyle = particle.color;
          ctx.fillRect(p.sx - w * 0.5, p.sy - h * 0.5, w, h);
        } else {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = particle.color;
          ctx.fillRect(Math.round(particle.x - particle.w / 2), Math.round(particle.y - particle.h / 2), particle.w, particle.h);
        }
        break;
      case 'arc': drawArc(ctx, particle, alpha); break;
      case 'pips': drawPips(ctx, particle, alpha); break;
      case 'crack': drawCrack(ctx, particle, alpha); break;
      case 'streak': drawStreak(ctx, particle, alpha); break;
      case 'needle': drawNeedle(ctx, particle, alpha); break;
      case 'burst': drawBurst(ctx, particle, alpha); break;
      case 'jump': drawJump(ctx, particle, alpha); break;
      case 'impact': drawImpact(ctx, particle, alpha, reduced); break;
      case 'flash': drawFlash(ctx, particle, alpha); break;
      case 'notch': drawNotch(ctx, particle, alpha); break;
      case 'glowline': drawGlowline(ctx, particle, alpha); break;
      default: break;
    }
  }

  /**
   * Street-plane decals & attack telegraphs painted strictly BENEATH ground enemies.
   * Sets `decalsDrawnThisFrame = true` so `draw()` skips re-drawing decals on top of zombies.
   */
  function drawGroundDecals(ctx, options) {
    if (!ctx || typeof ctx.save !== 'function' || typeof ctx.fillRect !== 'function') return;
    decalsDrawnThisFrame = true;
    if (!isRich(ctx) || (decals.length === 0 && telegraphs.length === 0)) return;
    const reduced = Boolean(options && options.reducedMotion);
    ctx.save();
    try {
      try { ctx.imageSmoothingEnabled = true; } catch { /* partial mock contexts */ }
      for (let i = 0; i < decals.length; i++) drawDecal(ctx, decals[i]);
      for (let i = 0; i < telegraphs.length; i++) drawTelegraph(ctx, telegraphs[i], reduced);
    } finally {
      ctx.restore();
    }
  }

  function draw(ctx, options) {
    if (!ctx || typeof ctx.save !== 'function' || typeof ctx.fillRect !== 'function') return;
    const rich = isRich(ctx);
    const reduced = Boolean(options && options.reducedMotion);
    const lang = options?.lang === 'zh' || options?.language === 'zh' ? 'zh'
      : (options?.lang === 'en' || options?.language === 'en' ? 'en' : currentLang);
    const shouldDrawGround = !decalsDrawnThisFrame;
    ctx.save();
    try {
      try { ctx.imageSmoothingEnabled = true; } catch { /* partial mock contexts */ }
      // Standalone callers that skip drawGroundDecals() still render street decals & telegraphs cleanly!
      if (rich && shouldDrawGround) {
        for (let i = 0; i < decals.length; i++) drawDecal(ctx, decals[i]);
        for (let i = 0; i < telegraphs.length; i++) drawTelegraph(ctx, telegraphs[i], reduced);
      }
      for (let i = 0; i < rings.length; i++) {
        const ring = rings[i];
        if (ring.richOnly && !rich) continue;
        const veil = Number.isFinite(ring.veil) ? ring.veil : 0.95;
        const gain=visibilityGain(options?.effectFocus,ring.x,ring.y);
        drawPixelRing(ctx,ring.x,ring.y,reduced?ring.r0:ring.r,ring.color,fade(ring)*veil*gain,ring.weight);
      }
      for (let i = 0; i < particles.length; i++) drawParticle(ctx, particles[i], reduced, rich,options?.effectFocus);
      if (rich && !reduced && (xpMotes.length > 0 || xpFlashes.length > 0)) {
        drawXpMotes(ctx, reduced);
      }
      if (floaters.length > 0) {
        const richText = rich && typeof ctx.fillText === 'function' && typeof ctx.strokeText === 'function';
        if (richText) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          const fontState = { lastFont: '' };
          const placed = options?.placed || [];
          const priority = f => f.isPopup || f.channel === 'fence' ? 2 : f.crit ? 1 : 0;
          const ordered = floaters.slice().sort((a,b)=>priority(b)-priority(a) || b.life-a.life);
          for (let i = 0; i < ordered.length && placed.length < 12; i++) {
            drawFloater(ctx, ordered[i], reduced, lang, true, fontState, placed);
          }
        } else {
          for (let i = 0; i < floaters.length; i++) {
            drawFloater(ctx, floaters[i], reduced, lang, false, null, null);
          }
        }
      }
    } finally {
      decalsDrawnThisFrame = false;
      ctx.restore();
    }
  }

  function clear() {
    particles.length = 0;
    floaters.length = 0;
    recentFeedback.length = 0;
    reactions.length = 0;
    impactPoints.length=0;
    feedbackTime = 0;
    rings.length = 0;
    decals.length = 0;
    xpMotes.length = 0;
    xpFlashes.length = 0;
    telegraphs.length = 0;
    decalsDrawnThisFrame = false;
    overdriveTimer = 0;
    overdriveFlag = false;
  }

  return { ingest, update, draw, drawGroundDecals, clear, setLanguage, setOverdrive };
}
