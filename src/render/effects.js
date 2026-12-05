/**
 * Fencefall — Next-Gen Cyberpunk 2077 × GTA 6 3D Combat VFX, Hazards, Vehicles & Holographic Combat Numbers.
 *
 * Integrated with the canonical Pseudo-3D Elevated-Rampart perspective (`./camera3d.js`).
 *
 * Exports:
 *   - describeFeedback(event)
 *   - collectFeedback(events, limits)
 *   - formatDamageNumber(value, lang)
 *   - createEffects() -> { ingest(events), update(dt), draw(ctx, options), clear(), setLanguage(lang) }
 *   - drawHazardsGround(ctx, hazards, time, reduced)
 *   - drawHazardsOverhead(ctx, hazards, time, reduced)
 *   - drawRunEffects(ctx, runEffects, time, reduced)
 *
 * Simulation state and gameplay RNG are never mutated.
 * Minimal stub-ctx (`!isRich(ctx)`) fallback is strictly preserved for unit tests.
 */
import { ARENA, clamp, formatCompactNumber, slotGeometry } from '../shared.js';
import {
  CAMERA_3D,
  projectPoint,
  projectSpan,
  roadEdgesAtWorldY,
  rgba,
} from './camera3d.js';

const MAX_PARTICLES = 360;
const MAX_FLOATERS = 64;
const MAX_RINGS = 40;
const SCAN_LIMIT = 400;
const INK = '#0a0f16';

const LIMITS = Object.freeze({
  shot: 10,
  hit: 24,
  popup: 16,
  skill_cast: 8,
  kill: 12,
  elite_drop: 4,
  fence_hit: 6,
  wall_skill: 4,
  wave_start: 2,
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

// Bilingual Text Popup table for `event.type === 'popup'`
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
});

const FEEDBACK = new Set([
  'shot', 'hit', 'popup', 'skill_cast', 'kill', 'elite_drop', 'fence_hit', 'wall_skill',
  'wave_start', 'upgrade_tower', 'draft', 'victory', 'defeat', 'ui', 'status', 'boss',
  'leap', 'split', 'mend', 'phase',
  'fence_surge', 'corpse_explode', 'cloud_spawn', 'knockback',
  'wave_horde', 'draft_reroll', 'targeting_change',
  'napalm_blast', 'armored_car', 'cryo_barrage', 'orbital_beam',
  'em_strike', 'wall_immune', 'bullet_split', 'cryo_shatter',
]);

const TELLS = new Set(['leap', 'split', 'mend', 'phase']);

const LEAP_INK = Object.freeze({ core: '#fff1d0', hot: '#e2a23a', mid: '#e2a23a', dim: '#6e5424' });
const SPLIT_CHIPS = Object.freeze(['#efe6d2', '#d7c4a4', '#8c8374']);
const REDUCED_TRAILS = new Set(['spark', 'mote', 'orbit', 'arc', 'streak', 'needle', 'jump', 'burst', 'smoke', 'ember', 'shard', 'splatter']);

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

function drawWetSheen(ctx, sx, sy, rx, ry, colorA, colorB, alpha) {
  if (!(alpha > 0.01)) return;
  const rX = safeR(rx, 2);
  const rY = safeR(ry, 1.5);
  withAdditive(ctx, () => {
    // Stretched vertical specular reflection shimmer along the wet asphalt road
    const reflH = rY * 2.15;
    const g = ctx.createLinearGradient(sx, sy - rY * 0.4, sx, sy + reflH);
    g.addColorStop(0, rgba(colorA, alpha * 0.55));
    g.addColorStop(0.45, rgba(colorB, alpha * 0.34));
    g.addColorStop(1, rgba(colorB, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    drawEllipse(ctx, sx, sy + reflH * 0.32, rX * 0.86, reflH * 0.72);
    ctx.fill();
  });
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
  const isBossWarning = resolved.rawName === 'boss_warning' || (type === 'boss' && event.warning === true);
  return {
    type,
    element,
    behavior,
    crit: resolved.forceCrit || isCrit(event),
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

function drawVolumetricFlame(ctx, sx, sy, w, h, sway, alpha, evolved) {
  const fw = safeR(w, 1.2);
  const fh = safeR(h, 3);
  // Subtle dark smoke tip above flame
  ctx.fillStyle = `rgba(18, 12, 20, ${(0.28 * alpha).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(sx + sway * 1.15, sy - fh * 1.08, fw * 0.65, 0, Math.PI * 2);
  ctx.fill();

  // Outer volumetric flame plume
  const fg = ctx.createLinearGradient(sx, sy + 2, sx + sway, sy - fh);
  if (evolved) {
    fg.addColorStop(0, `rgba(255, 220, 110, ${(0.92 * alpha).toFixed(3)})`);
    fg.addColorStop(0.42, `rgba(255, 84, 34, ${(0.88 * alpha).toFixed(3)})`);
    fg.addColorStop(0.8, `rgba(224, 36, 152, ${(0.72 * alpha).toFixed(3)})`);
    fg.addColorStop(1, 'rgba(138, 18, 92, 0)');
  } else {
    fg.addColorStop(0, `rgba(255, 240, 140, ${(0.94 * alpha).toFixed(3)})`);
    fg.addColorStop(0.42, `rgba(255, 108, 28, ${(0.88 * alpha).toFixed(3)})`);
    fg.addColorStop(0.82, `rgba(218, 34, 16, ${(0.68 * alpha).toFixed(3)})`);
    fg.addColorStop(1, 'rgba(140, 16, 10, 0)');
  }
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(sx - fw, sy);
  ctx.quadraticCurveTo(sx - fw * 1.05, sy - fh * 0.56, sx + sway, sy - fh);
  ctx.quadraticCurveTo(sx + fw * 1.05, sy - fh * 0.56, sx + fw, sy);
  ctx.quadraticCurveTo(sx, sy + fw * 0.4, sx - fw, sy);
  ctx.closePath();
  ctx.fill();

  // Incandescent white-gold core
  ctx.fillStyle = `rgba(255, 250, 210, ${(0.88 * alpha).toFixed(3)})`;
  ctx.beginPath();
  ctx.moveTo(sx - fw * 0.42, sy - 0.5);
  ctx.quadraticCurveTo(sx - fw * 0.35, sy - fh * 0.38, sx + sway * 0.55, sy - fh * 0.58);
  ctx.quadraticCurveTo(sx + fw * 0.35, sy - fh * 0.38, sx + fw * 0.42, sy - 0.5);
  ctx.closePath();
  ctx.fill();
}

function drawFirePool3D(ctx, wx, wy, r, fadeAmt, evolved, time, reduced, seed) {
  const sp = projectSpan(wx, wy, r, r, 0);
  const rx = safeR(sp.rx, 4);
  const ry = safeR(sp.ry, 2.2);
  const sc = sp.scale;
  const atten = fadeAmt * (1 - sp.fog * 0.25);
  const flicker = reduced ? 0.92 : (0.84 + 0.16 * Math.sin(time * 14 + seed));

  // 1. Charred asphalt soot footprint
  ctx.fillStyle = `rgba(8, 5, 10, ${(0.56 * atten).toFixed(3)})`;
  ctx.beginPath();
  drawEllipse(ctx, sp.sx, sp.sy + 1.5 * sc, rx * 1.12, ry * 1.12);
  ctx.fill();

  // 2. Wet-asphalt specular heat reflection streaking down the boulevard
  drawWetSheen(
    ctx,
    sp.sx,
    sp.sy,
    rx * 1.08,
    ry * 1.05,
    evolved ? '#ff52b8' : '#ff8a2b',
    evolved ? '#b82078' : '#d63210',
    0.52 * atten * flicker,
  );

  // 3. Perspective-projected glowing magma/fuel pool
  withAdditive(ctx, () => {
    const pool = ctx.createRadialGradient(sp.sx, sp.sy, rx * 0.06, sp.sx, sp.sy, rx);
    if (evolved) {
      pool.addColorStop(0, `rgba(255, 248, 175, ${(0.68 * atten * flicker).toFixed(3)})`);
      pool.addColorStop(0.38, `rgba(255, 108, 38, ${(0.52 * atten * flicker).toFixed(3)})`);
      pool.addColorStop(0.74, `rgba(218, 42, 148, ${(0.36 * atten).toFixed(3)})`);
      pool.addColorStop(1, 'rgba(140, 14, 62, 0)');
    } else {
      pool.addColorStop(0, `rgba(255, 236, 128, ${(0.62 * atten * flicker).toFixed(3)})`);
      pool.addColorStop(0.45, `rgba(255, 98, 24, ${(0.48 * atten * flicker).toFixed(3)})`);
      pool.addColorStop(0.82, `rgba(204, 34, 14, ${(0.28 * atten).toFixed(3)})`);
      pool.addColorStop(1, 'rgba(160, 18, 8, 0)');
    }
    ctx.fillStyle = pool;
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, rx, ry);
    ctx.fill();
  });

  // Glowing tactical ember perimeter + molten cracks
  ctx.strokeStyle = evolved
    ? `rgba(255, 168, 224, ${(0.76 * atten).toFixed(3)})`
    : `rgba(255, 178, 72, ${(0.70 * atten).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.9, 1.5 * sc);
  ctx.setLineDash?.([5 * sc, 3.5 * sc]);
  ctx.beginPath();
  drawEllipse(ctx, sp.sx, sp.sy, rx * 0.96, ry * 0.96);
  ctx.stroke();
  ctx.setLineDash?.([]);

  // 4. Volumetric 3D vertical flames anchored across the projected ellipse
  const flameCount = Math.min(14, Math.max(6, Math.round(r / 5.5)));
  const tongues = [];
  for (let k = 0; k < flameCount; k++) {
    const h = mix(seed + k * 41);
    const ang = ((h & 255) / 255) * Math.PI * 2;
    const dist = Math.sqrt((((h >>> 8) & 255) / 255)) * 0.78;
    const fx = sp.sx + Math.cos(ang) * rx * dist;
    const fy = sp.sy + Math.sin(ang) * ry * dist;
    tongues.push({ fx, fy, h, k });
  }
  // Sort back-to-front in screen Y so closer flames overlap farther ones
  tongues.sort((a, b) => a.fy - b.fy);

  for (let i = 0; i < tongues.length; i++) {
    const { fx, fy, h, k } = tongues[i];
    const sway = reduced ? 0 : Math.sin(time * 13 + k * 1.9 + seed) * 3.0 * sc;
    const fh = (12 + (h % 9)) * sc * (reduced ? 0.9 : 0.78 + 0.30 * Math.sin(time * 16 + k * 2.5));
    const fw = (4.2 + (h % 3) * 1.2) * sc;
    drawVolumetricFlame(ctx, fx, fy, fw, fh, sway, atten, evolved);
  }

  // 5. Buoyant rising molten embers
  if (!reduced) {
    withAdditive(ctx, () => {
      for (let k = 0; k < 6; k++) {
        const h = mix(seed + k * 97);
        const phase = ((time * (0.9 + (h % 5) * 0.22) + (h & 255) / 255) % 1);
        const ang = (((h >>> 8) & 255) / 255) * Math.PI * 2;
        const dist = (((h >>> 16) & 255) / 255) * 0.75;
        const ex = sp.sx + Math.cos(ang) * rx * dist + Math.sin(time * 7 + k) * 3 * sc;
        const ey = sp.sy + Math.sin(ang) * ry * dist - phase * 34 * sc;
        const ea = Math.sin(phase * Math.PI) * atten;
        ctx.fillStyle = evolved && k % 2 === 0
          ? `rgba(255, 130, 232, ${ea.toFixed(3)})`
          : `rgba(255, 224, 118, ${ea.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(ex, ey, Math.max(0.8, 1.8 * sc * (1 - phase * 0.45)), 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
}

function drawWallFireMoat3D(ctx, h, fadeAmt, time, reduced) {
  const my = finite(h.y) ?? (ARENA.fenceY - 22);
  const mh = clamp(finite(h.height) || 40, 20, 68);
  const wyTop = clamp(my - mh * 0.55, 10, ARENA.fenceY - 6);
  const wyBot = clamp(my + mh * 0.45, wyTop + 8, ARENA.fenceY);
  const topEdge = roadEdgesAtWorldY(wyTop);
  const botEdge = roadEdgesAtWorldY(wyBot);
  const flick = reduced ? 0.92 : (0.82 + 0.18 * Math.sin(time * 16));
  const padTop = topEdge.width * 0.04;
  const padBot = botEdge.width * 0.04;

  const trap = [
    { sx: topEdge.left + padTop, sy: topEdge.sy },
    { sx: topEdge.right - padTop, sy: topEdge.sy },
    { sx: botEdge.right - padBot, sy: botEdge.sy },
    { sx: botEdge.left + padBot, sy: botEdge.sy },
  ];

  // Scorched trench base in perspective
  ctx.fillStyle = `rgba(14, 6, 8, ${(0.62 * fadeAmt).toFixed(3)})`;
  polyPath(ctx, trap);
  ctx.fill();

  // Additive blazing magma channel across road width
  withAdditive(ctx, () => {
    const grad = ctx.createLinearGradient(0, topEdge.sy - 8, 0, botEdge.sy + 6);
    grad.addColorStop(0, 'rgba(255, 78, 22, 0)');
    grad.addColorStop(0.28, `rgba(255, 92, 24, ${(0.62 * fadeAmt * flick).toFixed(3)})`);
    grad.addColorStop(0.68, `rgba(255, 198, 66, ${(0.82 * fadeAmt * flick).toFixed(3)})`);
    grad.addColorStop(1, `rgba(255, 106, 26, ${(0.45 * fadeAmt * flick).toFixed(3)})`);
    ctx.fillStyle = grad;
    polyPath(ctx, trap);
    ctx.fill();

    // Glowing heat rim along both edges of the trench
    ctx.strokeStyle = `rgba(255, 224, 118, ${(0.86 * fadeAmt * flick).toFixed(3)})`;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(trap[0].sx, trap[0].sy);
    ctx.lineTo(trap[1].sx, trap[1].sy);
    ctx.moveTo(trap[3].sx, trap[3].sy);
    ctx.lineTo(trap[2].sx, trap[2].sy);
    ctx.stroke();
  });

  // Twin staggered rows of 3D volumetric flames across the full rampart moat
  const midY = (wyTop + wyBot) * 0.5;
  for (let row = 0; row < 2; row++) {
    const wy = row === 0 ? wyTop + (wyBot - wyTop) * 0.3 : midY + (wyBot - wyTop) * 0.25;
    const count = row === 0 ? 14 : 16;
    for (let i = 0; i < count; i++) {
      const frac = (i + 0.5) / count;
      const wx = 18 + frac * (ARENA.width - 36);
      const p = projectPoint(wx, wy, 0);
      const sway = reduced ? 0 : Math.sin(time * 14 + i * 1.4 + row * 3) * 3.2 * p.scale;
      const fh = (14 + ((i * 7 + row * 5) % 8)) * p.scale * (reduced ? 0.9 : 0.8 + 0.26 * Math.sin(time * 18 + i * 2.1));
      const fw = (5.2 + (i % 3) * 0.9) * p.scale;
      drawVolumetricFlame(ctx, p.sx, p.sy, fw, fh, sway, fadeAmt * 0.95, h.evolved === true);
    }
  }
}

function drawIceStormZone3D(ctx, wx, wy, r, fadeAmt, evolved, time, reduced, seed) {
  const sp = projectSpan(wx, wy, r, r, 0);
  const rx = safeR(sp.rx, 4);
  const ry = safeR(sp.ry, 2.2);
  const sc = sp.scale;
  const atten = fadeAmt * (1 - sp.fog * 0.22);
  const spin = reduced ? 0 : time * 2.6;

  // 1. Frozen wet-asphalt reflection & glacial sheen
  drawWetSheen(ctx, sp.sx, sp.sy, rx * 1.05, ry * 1.05, '#8af4ff', '#2694e0', 0.44 * atten);

  const bg = ctx.createRadialGradient(sp.sx, sp.sy, rx * 0.08, sp.sx, sp.sy, rx);
  bg.addColorStop(0, `rgba(218, 252, 255, ${(0.52 * atten).toFixed(3)})`);
  bg.addColorStop(0.52, `rgba(68, 198, 255, ${(0.34 * atten).toFixed(3)})`);
  bg.addColorStop(0.85, `rgba(28, 118, 212, ${(0.18 * atten).toFixed(3)})`);
  bg.addColorStop(1, 'rgba(20, 92, 180, 0)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  drawEllipse(ctx, sp.sx, sp.sy, rx, ry);
  ctx.fill();

  // 2. Geometric frost hex fracture lines projected onto ground plane
  ctx.strokeStyle = `rgba(202, 248, 255, ${(0.54 * atten).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.8, 1.2 * sc);
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3 + spin * 0.15;
    const tx = sp.sx + Math.cos(a) * rx * 0.92;
    const ty = sp.sy + Math.sin(a) * ry * 0.92;
    ctx.beginPath();
    ctx.moveTo(sp.sx, sp.sy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
  }

  // Spinning frosted cryo rings
  withAdditive(ctx, () => {
    ctx.strokeStyle = `rgba(148, 244, 255, ${(0.86 * atten).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.1, (evolved ? 2.4 : 1.7) * sc);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, rx * 0.96, ry * 0.96, 0, spin, spin + Math.PI * 1.45);
    ctx.stroke();

    ctx.strokeStyle = `rgba(232, 253, 255, ${(0.72 * atten).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.8, 1.3 * sc);
    for (let k = 0; k < 3; k++) {
      const a = -spin * 1.3 + (k * Math.PI * 2) / 3;
      const frac = 0.38 + k * 0.22;
      ctx.beginPath();
      drawEllipse(ctx, sp.sx, sp.sy, rx * frac, ry * frac, 0, a, a + 1.3);
      ctx.stroke();
    }
  });

  // 3. 3D Faceted Ice Crystal Spikes jutting vertically from the frozen asphalt!
  const spikeCount = evolved ? 7 : 5;
  for (let k = 0; k < spikeCount; k++) {
    const h = mix(seed + k * 53);
    const a = (k / spikeCount) * Math.PI * 2 + ((h & 31) / 31) * 0.4;
    const dist = 0.42 + (((h >>> 8) & 127) / 127) * 0.42;
    const bx = sp.sx + Math.cos(a) * rx * dist;
    const by = sp.sy + Math.sin(a) * ry * dist;
    const sh = (11 + (h % 8)) * sc;
    const sw = (3.4 + (h % 3) * 0.9) * sc;
    const tilt = Math.cos(a) * sw * 0.65;

    // Dark ice base facet
    ctx.fillStyle = `rgba(38, 152, 218, ${(0.78 * atten).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(bx - sw, by);
    ctx.lineTo(bx + tilt, by - sh);
    ctx.lineTo(bx + sw, by);
    ctx.closePath();
    ctx.fill();

    // Bright specular lit left facet
    ctx.fillStyle = `rgba(222, 252, 255, ${(0.88 * atten).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(bx - sw, by);
    ctx.lineTo(bx + tilt, by - sh);
    ctx.lineTo(bx, by + sw * 0.28);
    ctx.closePath();
    ctx.fill();
  }

  // 4. Elevated swirling diamond-dust snowflakes
  withAdditive(ctx, () => {
    const flakes = Math.min(16, Math.max(7, Math.round(r / 4.5)));
    for (let k = 0; k < flakes; k++) {
      const h = mix(seed + k * 29);
      const a = ((h & 255) / 255) * Math.PI * 2 + spin * (k % 2 === 0 ? 1.15 : -0.75);
      const d = 0.18 + (((h >>> 8) & 255) / 255) * 0.78;
      const lift = (4 + ((h >>> 16) % 24)) * sc;
      const fx = sp.sx + Math.cos(a) * rx * d;
      const fy = sp.sy + Math.sin(a) * ry * d - lift;
      ctx.fillStyle = `rgba(235, 253, 255, ${(0.92 * atten).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(fx, fy, Math.max(0.8, (1.5 + (h % 2) * 0.7) * sc), 0, Math.PI * 2);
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
  const pulse = reduced ? 0.88 : (0.68 + 0.32 * Math.sin(time * 24 + seed));

  // Wet-street electric neon reflection
  drawWetSheen(ctx, sp.sx, sp.sy, rx * 1.1, ry * 1.05, '#4ef2ff', '#ffe85c', 0.48 * atten * pulse);

  // Ionized ground pool
  withAdditive(ctx, () => {
    const bg = ctx.createRadialGradient(sp.sx, sp.sy, rx * 0.08, sp.sx, sp.sy, rx);
    bg.addColorStop(0, `rgba(255, 246, 152, ${(0.44 * atten * pulse).toFixed(3)})`);
    bg.addColorStop(0.5, `rgba(56, 232, 255, ${(0.34 * atten).toFixed(3)})`);
    bg.addColorStop(1, 'rgba(42, 112, 255, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, rx, ry);
    ctx.fill();

    // High-voltage holographic perimeter ring + inner tech ring
    ctx.strokeStyle = `rgba(255, 236, 92, ${(0.88 * atten * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.0, 1.8 * sc);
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
      const a1 = (reduced ? 0 : time * 4.5) + k * 1.6 + seed;
      const a2 = a1 + 2.25;
      const x1 = sp.sx + Math.cos(a1) * rx * 0.82;
      const y1 = sp.sy + Math.sin(a1) * ry * 0.82;
      const x2 = sp.sx + Math.cos(a2) * rx * 0.82;
      const y2 = sp.sy + Math.sin(a2) * ry * 0.82;
      const lift = (10 + (k % 2) * 8) * sc;
      const mx = (x1 + x2) * 0.5 + (reduced ? 0 : Math.sin(time * 36 + k * 3) * 8 * sc);
      const my = (y1 + y2) * 0.5 - lift + (reduced ? 0 : Math.cos(time * 28 + k) * 4 * sc);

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
  const blink = reduced ? 1 : (Math.sin(time * 11 + seed) > 0 ? 1 : 0.25);

  // Holographic proximity trigger ring on road plane
  ctx.strokeStyle = `rgba(255, 72, 62, ${(0.42 * blink).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.8, 1.2 * sc);
  ctx.setLineDash?.([4 * sc, 3.5 * sc]);
  ctx.beginPath();
  drawEllipse(ctx, sp.sx, sp.sy, sp.rx * 0.65, sp.ry * 0.65);
  ctx.stroke();
  ctx.setLineDash?.([]);

  // Rotating micro-radar sweep arc
  if (!reduced) {
    const a = time * 3.4 + seed;
    ctx.strokeStyle = `rgba(255, 92, 68, ${(0.62 * blink).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.9, 1.4 * sc);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, sp.rx * 0.42, sp.ry * 0.42, 0, a, a + 1.1);
    ctx.stroke();
  }

  // Contact shadow
  ctx.fillStyle = 'rgba(4, 6, 10, 0.56)';
  ctx.beginPath();
  drawEllipse(ctx, sp.sx, sp.sy + 1.5 * sc, 9.5 * sc, 5.2 * sc);
  ctx.fill();

  // 3D beveled metallic mine lower housing
  ctx.fillStyle = '#25313c';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1, 1.4 * sc);
  ctx.beginPath();
  drawEllipse(ctx, sp.sx, sp.sy, 8.2 * sc, 4.8 * sc);
  ctx.fill();
  ctx.stroke();

  // Raised upper armored cap
  const capGrad = ctx.createLinearGradient(sp.sx - 6 * sc, sp.sy - 4 * sc, sp.sx + 6 * sc, sp.sy + 2 * sc);
  capGrad.addColorStop(0, '#6a7f8e');
  capGrad.addColorStop(0.5, '#3b4c58');
  capGrad.addColorStop(1, '#1d2730');
  ctx.fillStyle = capGrad;
  ctx.beginPath();
  drawEllipse(ctx, sp.sx, sp.sy - 2.2 * sc, 6.6 * sc, 3.6 * sc);
  ctx.fill();
  ctx.stroke();

  // Blinking crimson proximity LED + vertical hologram spire
  if (blink > 0.5) {
    withAdditive(ctx, () => {
      const glow = ctx.createRadialGradient(sp.sx, sp.sy - 2.6 * sc, 0.5, sp.sx, sp.sy - 2.6 * sc, 9 * sc);
      glow.addColorStop(0, 'rgba(255, 86, 68, 0.88)');
      glow.addColorStop(1, 'rgba(255, 42, 32, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sp.sx, sp.sy - 2.6 * sc, 9 * sc, 0, Math.PI * 2);
      ctx.fill();

      // Subtle vertical laser warning pin
      const pin = ctx.createLinearGradient(sp.sx, sp.sy - 2.6 * sc, sp.sx, sp.sy - 22 * sc);
      pin.addColorStop(0, 'rgba(255, 68, 52, 0.65)');
      pin.addColorStop(1, 'rgba(255, 68, 52, 0)');
      ctx.strokeStyle = pin;
      ctx.lineWidth = Math.max(0.8, 1.2 * sc);
      ctx.beginPath();
      ctx.moveTo(sp.sx, sp.sy - 2.6 * sc);
      ctx.lineTo(sp.sx, sp.sy - 22 * sc);
      ctx.stroke();
    });
  }
  ctx.fillStyle = blink > 0.5 ? '#ff3a28' : '#5c1412';
  ctx.beginPath();
  ctx.arc(sp.sx, sp.sy - 2.4 * sc, Math.max(1.2, 2.3 * sc), 0, Math.PI * 2);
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

  // Wet-asphalt blue-gold glare along the shock band
  withAdditive(ctx, () => {
    const g = ctx.createLinearGradient(pL.sx, pL.sy - 4, pL.sx, pL.sy + 18 * sc);
    g.addColorStop(0, `rgba(68, 240, 255, ${(0.52 * fadeAmt * spark).toFixed(3)})`);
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

    ctx.fillStyle = '#78f4ff';
    ctx.beginPath();
    ctx.arc(t.sx, t.sy, Math.max(1.6, 2.8 * b.scale), 0, Math.PI * 2);
    ctx.fill();
  }

  // 3 stacked high-voltage crackling plasma wires (wz = 8, 17, 26)
  withAdditive(ctx, () => {
    const segs = 12;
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
      ctx.strokeStyle = `rgba(64, 232, 255, ${(0.62 * fadeAmt * spark).toFixed(3)})`;
      ctx.lineWidth = Math.max(2.4, 4.8 * sc);
      ctx.stroke();
      ctx.strokeStyle = strand === 1
        ? `rgba(255, 242, 118, ${(0.95 * fadeAmt * spark).toFixed(3)})`
        : `rgba(235, 253, 255, ${(0.92 * fadeAmt * spark).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.9, 1.5 * sc);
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
    ctx.lineWidth = Math.max(1.2, 2.2 * sc);
    ctx.setLineDash?.([7 * sc, 4 * sc]);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, rx, ry);
    ctx.stroke();
    ctx.setLineDash?.([]);

    // Rotating 4-quadrant Militech HUD lock brackets on street plane
    ctx.strokeStyle = rgba(hiCol, 0.92);
    ctx.lineWidth = Math.max(1.2, 2.0 * sc);
    for (let k = 0; k < 4; k++) {
      const a = spin + (k * Math.PI) / 2;
      ctx.beginPath();
      drawEllipse(ctx, sp.sx, sp.sy, rx * 0.88, ry * 0.88, 0, a, a + 0.52);
      ctx.stroke();
    }

    // Shrinking countdown detonation ring!
    const innerFrac = clamp(ratio, 0.08, 1);
    ctx.strokeStyle = urgency > 0.72 ? '#ffffff' : hiCol;
    ctx.lineWidth = Math.max(1.3, (2.2 + urgency * 1.4) * sc);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, rx * innerFrac, ry * innerFrac);
    ctx.stroke();

    // Crosshair ground ticks
    ctx.strokeStyle = rgba(mainCol, 0.85);
    ctx.lineWidth = Math.max(0.9, 1.3 * sc);
    ctx.beginPath();
    ctx.moveTo(sp.sx - rx * 0.32, sp.sy);
    ctx.lineTo(sp.sx + rx * 0.32, sp.sy);
    ctx.moveTo(sp.sx, sp.sy - ry * 0.38);
    ctx.lineTo(sp.sx, sp.sy + ry * 0.38);
    ctx.stroke();

    // Vertical holographic orbital laser-designator column descending from sky
    const colH = (120 + urgency * 80) * sc;
    const beamW = Math.max(1.4, (2.4 + urgency * 2.8) * sc);
    const beamGrad = ctx.createLinearGradient(sp.sx, sp.sy - colH, sp.sx, sp.sy);
    beamGrad.addColorStop(0, rgba(mainCol, 0));
    beamGrad.addColorStop(0.55, rgba(mainCol, 0.45 * pulse));
    beamGrad.addColorStop(1, rgba(hiCol, 0.92));
    ctx.fillStyle = beamGrad;
    ctx.fillRect(sp.sx - beamW * 0.5, sp.sy - colH, beamW, colH);

    // Center designator flare
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, 4.2 * sc, 2.2 * sc);
    ctx.fill();
  });
}

// -------------------------------------------------------------------------
// 3D PERSPECTIVE CYBERPUNK / MILITECH ARMORED VEHICLES
// (`armored_car`, `heavy_tank`, `scorched_train`)
// -------------------------------------------------------------------------

function draw3DBoxPart(ctx, cx, cy, hw, hl, zBot, zTop, colors, opts = {}) {
  const rbL = projectStreet(cx - hw, cy + hl, zBot);
  const rbR = projectStreet(cx + hw, cy + hl, zBot);
  const fbL = projectStreet(cx - hw, cy - hl, zBot);
  const fbR = projectStreet(cx + hw, cy - hl, zBot);
  const rtL = projectStreet(cx - hw, cy + hl, zTop);
  const rtR = projectStreet(cx + hw, cy + hl, zTop);
  const ftL = projectStreet(cx - hw, cy - hl, zTop);
  const ftR = projectStreet(cx + hw, cy - hl, zTop);
  const sc = (rbL.scale + rbR.scale) * 0.5;
  const strokeW = Math.max(0.9, (opts.strokeW ?? 1.5) * sc);

  // Exposed left flank (pinhole backface test: front-left shifts left of rear-left)
  if (fbL.sx < rbL.sx - 0.35) {
    polyPath(ctx, [fbL, rbL, rtL, ftL]);
    ctx.fillStyle = colors.side;
    ctx.fill();
    if (colors.ink) {
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = strokeW;
      ctx.stroke();
    }
    if (opts.onLeftFlank) opts.onLeftFlank(fbL, rbL, rtL, ftL, sc);
  }

  // Exposed right flank (pinhole backface test: front-right shifts right of rear-right)
  if (fbR.sx > rbR.sx + 0.35) {
    polyPath(ctx, [rbR, fbR, ftR, rtR]);
    ctx.fillStyle = colors.side;
    ctx.fill();
    if (colors.ink) {
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = strokeW;
      ctx.stroke();
    }
    if (opts.onRightFlank) opts.onRightFlank(rbR, fbR, ftR, rtR, sc);
  }

  // Roof / Top deck face
  const topGrad = ctx.createLinearGradient(ftL.sx, ftL.sy, rtR.sx, rtR.sy);
  topGrad.addColorStop(0, colors.topFront || colors.top);
  topGrad.addColorStop(1, colors.topRear || colors.top);
  polyPath(ctx, [ftL, ftR, rtR, rtL]);
  ctx.fillStyle = topGrad;
  ctx.fill();
  if (colors.ink) {
    ctx.strokeStyle = colors.ink;
    ctx.lineWidth = strokeW;
    ctx.stroke();
  }

  // Rear vertical face (facing camera!)
  const rearGrad = ctx.createLinearGradient(rtL.sx, rtL.sy, rbL.sx, rbL.sy);
  rearGrad.addColorStop(0, colors.rearTop || colors.rear);
  rearGrad.addColorStop(1, colors.rearBot || colors.rear);
  polyPath(ctx, [rtL, rtR, rbR, rbL]);
  ctx.fillStyle = rearGrad;
  ctx.fill();
  if (colors.ink) {
    ctx.strokeStyle = colors.ink;
    ctx.lineWidth = strokeW;
    ctx.stroke();
  }

  // Specular neon/metallic top lip highlight along rear-roof ridge
  if (colors.edgeHi) {
    ctx.strokeStyle = colors.edgeHi;
    ctx.lineWidth = Math.max(0.8, 1.2 * sc);
    ctx.beginPath();
    ctx.moveTo(rtL.sx, rtL.sy);
    ctx.lineTo(rtR.sx, rtR.sy);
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

  const hw = clamp((finite(h.width) || (isTank ? 58 : isTrain ? 54 : 46)) * 0.48, 19, 34);
  const hl = isTrain ? 34 : isTank ? 26 : 22;
  const baseP = projectStreet(cx, cy, 0);
  const sc = baseP.scale;
  const fogFade = 1 - baseP.fog * 0.25;
  const treadPhase = reduced ? 0 : ((time * 9) % 1);

  // 1. Twin Volumetric Xenon / Amber Headlight Cones cutting ahead onto the wet asphalt!
  const beamEndY = Math.max(CAMERA_3D.worldMinY + 2, cy - hl - (isTrain ? 128 : 108));
  if (beamEndY < cy - hl - 6) {
    withAdditive(ctx, () => {
      for (const side of [-1, 1]) {
        const lampX = cx + side * (hw * 0.58);
        const pOrigin = projectStreet(lampX, cy - hl, 10);
        const pGroundNear = projectStreet(lampX, cy - hl - 2, 0);
        const pFarL = projectStreet(lampX - hw * 0.62, beamEndY, 0);
        const pFarR = projectStreet(lampX + hw * 0.62, beamEndY, 0);
        const pNearL = projectStreet(lampX - hw * 0.14, cy - hl - 1, 0);
        const pNearR = projectStreet(lampX + hw * 0.14, cy - hl - 1, 0);

        const headCol = isTrain ? '#ff9c3c' : isTank ? '#ffe278' : '#7ef4ff';
        const coreCol = isTrain ? '#fff0b2' : '#ffffff';

        // Ground wet-asphalt light wash cone
        const gCone = ctx.createLinearGradient(pGroundNear.sx, pGroundNear.sy, (pFarL.sx + pFarR.sx) * 0.5, (pFarL.sy + pFarR.sy) * 0.5);
        gCone.addColorStop(0, rgba(coreCol, 0.58 * fogFade));
        gCone.addColorStop(0.28, rgba(headCol, 0.36 * fogFade));
        gCone.addColorStop(1, rgba(headCol, 0));
        ctx.fillStyle = gCone;
        polyPath(ctx, [pNearL, pFarL, pFarR, pNearR]);
        ctx.fill();

        // Elevated volumetric atmospheric haze beam
        const pFarMid = projectStreet(lampX, beamEndY, 4);
        const vCone = ctx.createLinearGradient(pOrigin.sx, pOrigin.sy, pFarMid.sx, pFarMid.sy);
        vCone.addColorStop(0, rgba(coreCol, 0.44 * fogFade));
        vCone.addColorStop(0.45, rgba(headCol, 0.22 * fogFade));
        vCone.addColorStop(1, rgba(headCol, 0));
        ctx.fillStyle = vCone;
        polyPath(ctx, [pOrigin, pFarL, pFarR]);
        ctx.fill();
      }
    });
  }

  // 2. Molten Fiery Wake behind Scorched Train (or evolved afterburner scorch)
  if (isTrain || h.evolved) {
    const wakeBotY = Math.min(ARENA.fenceY + 42, cy + hl + (isTrain ? 92 : 52));
    const wNearL = projectStreet(cx - hw * 0.85, cy + hl, 0);
    const wNearR = projectStreet(cx + hw * 0.85, cy + hl, 0);
    const wFarL = projectStreet(cx - hw * 0.65, wakeBotY, 0);
    const wFarR = projectStreet(cx + hw * 0.65, wakeBotY, 0);
    withAdditive(ctx, () => {
      const wg = ctx.createLinearGradient(cx, wNearL.sy, cx, wFarL.sy);
      wg.addColorStop(0, isTrain ? 'rgba(255, 192, 72, 0.72)' : 'rgba(255, 134, 42, 0.48)');
      wg.addColorStop(0.45, 'rgba(255, 76, 22, 0.36)');
      wg.addColorStop(1, 'rgba(180, 22, 10, 0)');
      ctx.fillStyle = wg;
      polyPath(ctx, [wNearL, wNearR, wFarR, wFarL]);
      ctx.fill();
    });
    if (isTrain) {
      for (let k = 0; k < 4; k++) {
        const wy = cy + hl + 10 + k * 16;
        if (wy > ARENA.fenceY) break;
        const fp = projectStreet(cx + Math.sin(time * 12 + k * 2) * hw * 0.45, wy, 0);
        drawVolumetricFlame(ctx, fp.sx, fp.sy, 5.5 * fp.scale, (12 - k * 1.6) * fp.scale, 0, 0.85 - k * 0.16, false);
      }
    }
  }

  // 3. Ground Contact Shadow under vehicle chassis
  const shSpan = projectSpan(cx, Math.min(CAMERA_3D.worldFenceY, cy + 2), hw * 1.18, hl * 1.16, 0);
  ctx.fillStyle = 'rgba(4, 6, 12, 0.66)';
  ctx.beginPath();
  drawEllipse(ctx, shSpan.sx, shSpan.sy, shSpan.rx, shSpan.ry);
  ctx.fill();

  // 4. Front Heavy Angled V-Ram Plow / Molten Cowcatcher (ahead of hull, drawn before body so hull overlaps base)
  const plowTip = projectStreet(cx, cy - hl - (isTrain ? 16 : 12), 2);
  const plowTipTop = projectStreet(cx, cy - hl - (isTrain ? 12 : 9), isTrain ? 14 : 11);
  const plowL = projectStreet(cx - hw * 1.12, cy - hl + 2, 1);
  const plowR = projectStreet(cx + hw * 1.12, cy - hl + 2, 1);
  const plowLT = projectStreet(cx - hw * 1.06, cy - hl + 4, isTrain ? 14 : 11);
  const plowRT = projectStreet(cx + hw * 1.06, cy - hl + 4, isTrain ? 14 : 11);

  const plowGrad = ctx.createLinearGradient(plowL.sx, plowTipTop.sy, plowR.sx, plowTip.sy);
  if (isTrain) {
    plowGrad.addColorStop(0, '#ff6818');
    plowGrad.addColorStop(0.5, '#ffdc70');
    plowGrad.addColorStop(1, '#d83814');
  } else if (isTank) {
    plowGrad.addColorStop(0, '#5a6b54');
    plowGrad.addColorStop(0.5, '#9cb094');
    plowGrad.addColorStop(1, '#364432');
  } else {
    plowGrad.addColorStop(0, '#4c6274');
    plowGrad.addColorStop(0.5, '#bce0f4');
    plowGrad.addColorStop(1, '#2a3c4a');
  }
  polyPath(ctx, [plowL, plowTip, plowR, plowRT, plowTipTop, plowLT]);
  ctx.fillStyle = plowGrad;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.0, 1.6 * sc);
  ctx.stroke();

  // Glowing kinetic edge along ram tip
  withAdditive(ctx, () => {
    ctx.strokeStyle = isTrain ? 'rgba(255, 232, 118, 0.92)' : 'rgba(98, 244, 255, 0.78)';
    ctx.lineWidth = Math.max(1.0, 1.8 * sc);
    ctx.beginPath();
    ctx.moveTo(plowLT.sx, plowLT.sy);
    ctx.lineTo(plowTipTop.sx, plowTipTop.sy);
    ctx.lineTo(plowRT.sx, plowRT.sy);
    ctx.stroke();
  });

  // 5. Left & Right 3D Armored Tread Sponsons / Glowing Wheel Arches
  const treadW = hw * 0.24;
  const treadOff = hw - treadW;
  const treadOrder = cx < CAMERA_3D.vanishX ? [-1, 1] : [1, -1];
  const drawTreadSide = (side) => {
    const tx = cx + side * treadOff;
    const tColors = {
      top: isTrain ? '#481b18' : isTank ? '#344030' : '#263440',
      topFront: isTrain ? '#6a281e' : isTank ? '#485842' : '#3a4e5e',
      topRear: isTrain ? '#2b1010' : isTank ? '#20281e' : '#18222a',
      rear: '#141a20',
      rearTop: '#242e38',
      rearBot: '#0c1016',
      side: '#12181f',
      ink: INK,
      edgeHi: isTrain ? '#ff8234' : '#4ad8ff',
    };
    const drawFlankWheels = (pFrontB, pRearB, pRearT, pFrontT, flSc) => {
      // Animated glowing wheel rims or tank bogie cleats along the visible flank
      const wheels = isTrain ? 4 : isTank ? 4 : 2;
      for (let w = 0; w < wheels; w++) {
        const frac = (w + 0.5) / wheels;
        const wx = pFrontB.sx + (pRearB.sx - pFrontB.sx) * frac;
        const wy = (pFrontB.sy + pFrontT.sy) * 0.5 + ((pRearB.sy + pRearT.sy) * 0.5 - (pFrontB.sy + pFrontT.sy) * 0.5) * frac;
        ctx.fillStyle = '#080c12';
        ctx.beginPath();
        drawEllipse(ctx, wx, wy + 1 * flSc, 3.2 * flSc, 4.2 * flSc);
        ctx.fill();
        ctx.strokeStyle = isTrain ? '#ff7c2c' : isTank ? '#78926a' : '#38f2ff';
        ctx.lineWidth = Math.max(0.8, 1.3 * flSc);
        ctx.stroke();
      }
    };
    const box = draw3DBoxPart(ctx, tx, cy, treadW, hl * 0.96, 1, isTank ? 13 : 11, tColors, {
      strokeW: 1.3,
      onLeftFlank: drawFlankWheels,
      onRightFlank: drawFlankWheels,
    });
    // Animated rolling tread cleats across the rear face
    ctx.fillStyle = isTrain ? '#ff8636' : isTank ? '#687a62' : '#4a6272';
    for (let c = 0; c < 3; c++) {
      const cf = ((c / 3) + treadPhase) % 1;
      const ly = box.rtL.sy + (box.rbL.sy - box.rtL.sy) * cf;
      const ry = box.rtR.sy + (box.rbR.sy - box.rtR.sy) * cf;
      ctx.beginPath();
      ctx.moveTo(box.rtL.sx + 1, ly);
      ctx.lineTo(box.rtR.sx - 1, ry);
      ctx.strokeStyle = isTrain ? '#ff8a38' : '#586c78';
      ctx.lineWidth = Math.max(0.9, 1.6 * sc);
      ctx.stroke();
    }
  };

  // Draw the far tread first, then main hull, then near tread if needed (hull sits between treads)
  drawTreadSide(treadOrder[0]);

  // 6. Main 3D Armored Chassis Hull
  const bodyHw = hw * 0.78;
  const bodyZTop = isTrain ? 24 : isTank ? 18 : 16;
  const hullColors = isTrain
    ? {
      topFront: '#d84e26',
      topRear: '#6a1e18',
      rearTop: '#7a241c',
      rearBot: '#240b0d',
      side: '#461514',
      ink: INK,
      edgeHi: '#ffa84a',
    }
    : isTank
      ? {
        topFront: '#7d9270',
        topRear: '#43543c',
        rearTop: '#4c5e44',
        rearBot: '#1c2618',
        side: '#2d3a28',
        ink: INK,
        edgeHi: '#a6c496',
      }
      : {
        topFront: '#587488',
        topRear: '#2d404e',
        rearTop: '#364b5a',
        rearBot: '#141e26',
        side: '#22313c',
        ink: INK,
        edgeHi: '#62e8ff',
      };

  const hull = draw3DBoxPart(ctx, cx, cy, bodyHw, hl * 0.94, 3, bodyZTop, hullColors, {
    strokeW: 1.7,
    onLeftFlank: isTrain ? (fbL, rbL, rtL, ftL, fSc) => {
      // Glowing molten radiator vents along train side
      for (let v = 0; v < 3; v++) {
        const t = 0.22 + v * 0.26;
        const vx = fbL.sx + (rbL.sx - fbL.sx) * t;
        const vy = (fbL.sy + ftL.sy) * 0.5 + ((rbL.sy + rtL.sy) * 0.5 - (fbL.sy + ftL.sy) * 0.5) * t;
        ctx.fillStyle = '#ff9832';
        ctx.fillRect(vx - 1.2 * fSc, vy - 2.6 * fSc, 2.4 * fSc, 5.2 * fSc);
      }
    } : null,
    onRightFlank: isTrain ? (rbR, fbR, ftR, rtR, fSc) => {
      for (let v = 0; v < 3; v++) {
        const t = 0.22 + v * 0.26;
        const vx = rbR.sx + (fbR.sx - rbR.sx) * t;
        const vy = (rbR.sy + rtR.sy) * 0.5 + ((fbR.sy + ftR.sy) * 0.5 - (rbR.sy + rtR.sy) * 0.5) * t;
        ctx.fillStyle = '#ff9832';
        ctx.fillRect(vx - 1.2 * fSc, vy - 2.6 * fSc, 2.4 * fSc, 5.2 * fSc);
      }
    } : null,
  });

  // Draw closer tread sponson cleanly
  drawTreadSide(treadOrder[1]);

  // 7. Rear Cyberpunk LED Taillights + Twin Nitro Exhaust Thruster Flames!
  withAdditive(ctx, () => {
    for (const side of [-1, 1]) {
      const tx = cx + side * (bodyHw * 0.62);
      const tailP = projectStreet(tx, cy + hl * 0.96, bodyZTop - 3.5);
      ctx.fillStyle = '#ff2846';
      ctx.fillRect(tailP.sx - 4.2 * tailP.scale, tailP.sy - 1.6 * tailP.scale, 8.4 * tailP.scale, 3.2 * tailP.scale);
      ctx.fillStyle = '#ffb8c4';
      ctx.fillRect(tailP.sx - 2.5 * tailP.scale, tailP.sy - 0.8 * tailP.scale, 5.0 * tailP.scale, 1.6 * tailP.scale);

      // Exhaust booster plume
      const exOrigin = projectStreet(cx + side * (bodyHw * 0.34), cy + hl * 0.96, 6);
      const exLen = (isTrain ? 18 : 11) * (reduced ? 0.9 : (0.75 + 0.35 * Math.sin(time * 38 + side)));
      const exTip = projectStreet(cx + side * (bodyHw * 0.34), cy + hl * 0.96 + exLen, 5);
      const eg = ctx.createLinearGradient(exOrigin.sx, exOrigin.sy, exTip.sx, exTip.sy);
      eg.addColorStop(0, '#ffffff');
      eg.addColorStop(0.35, isTrain ? '#ff9632' : '#44efff');
      eg.addColorStop(1, isTrain ? 'rgba(255, 62, 16, 0)' : 'rgba(42, 152, 255, 0)');
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.moveTo(exOrigin.sx - 2.8 * sc, exOrigin.sy);
      ctx.lineTo(exTip.sx, exTip.sy);
      ctx.lineTo(exOrigin.sx + 2.8 * sc, exOrigin.sy);
      ctx.closePath();
      ctx.fill();
    }
  });

  // 8. Upper 3D Superstructure (Turret / Cabin / Furnace Boiler)
  if (isTank) {
    // Heavy Main Battle Tank — Raised 3D Armored Turret + Long Electromagnetic Rail-Cannon!
    const turHw = bodyHw * 0.62;
    const turHl = hl * 0.44;
    const turret = draw3DBoxPart(ctx, cx, cy + 2, turHw, turHl, bodyZTop, bodyZTop + 14, {
      topFront: '#8ba47e',
      topRear: '#4e6146',
      rearTop: '#566b4e',
      rearBot: '#253220',
      side: '#34442e',
      ink: INK,
      edgeHi: '#c4e0b4',
    }, { strokeW: 1.5 });

    // Glowing cyan optic rangefinder strip on rear/top turret
    const optP = projectStreet(cx, cy + 2, bodyZTop + 15);
    ctx.fillStyle = '#38f2ff';
    ctx.beginPath();
    drawEllipse(ctx, optP.sx, optP.sy, 4.5 * sc, 2.2 * sc);
    ctx.fill();

    // Long forward-pointing 3D Rail-Cannon Barrel
    const bRearL = projectStreet(cx - 3.6, cy - turHl * 0.5, bodyZTop + 8);
    const bRearR = projectStreet(cx + 3.6, cy - turHl * 0.5, bodyZTop + 8);
    const bTipL = projectStreet(cx - 2.6, Math.max(CAMERA_3D.worldMinY + 2, cy - hl * 1.72), bodyZTop + 10);
    const bTipR = projectStreet(cx + 2.6, Math.max(CAMERA_3D.worldMinY + 2, cy - hl * 1.72), bodyZTop + 10);
    polyPath(ctx, [bRearL, bTipL, bTipR, bRearR]);
    ctx.fillStyle = '#687a62';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(0.9, 1.4 * sc);
    ctx.stroke();

    // Glowing railgun accelerator stripe along barrel center
    withAdditive(ctx, () => {
      const bMidRear = projectStreet(cx, cy - turHl * 0.5, bodyZTop + 9);
      const bMidTip = projectStreet(cx, Math.max(CAMERA_3D.worldMinY + 2, cy - hl * 1.72), bodyZTop + 11);
      ctx.strokeStyle = '#7ef4ff';
      ctx.lineWidth = Math.max(0.9, 1.5 * sc);
      ctx.beginPath();
      ctx.moveTo(bMidRear.sx, bMidRear.sy);
      ctx.lineTo(bMidTip.sx, bMidTip.sy);
      ctx.stroke();
    });
    void turret;
  } else if (isTrain) {
    // Scorched Hellfire Train — Armored Reactor Boiler + Twin Flame Exhaust Stacks!
    draw3DBoxPart(ctx, cx, cy - 2, bodyHw * 0.68, hl * 0.64, bodyZTop, bodyZTop + 13, {
      topFront: '#ff7c32',
      topRear: '#7e2218',
      rearTop: '#96281c',
      rearBot: '#340d10',
      side: '#581916',
      ink: INK,
      edgeHi: '#ffe278',
    }, { strokeW: 1.5 });

    // Glowing furnace core grating on roof
    withAdditive(ctx, () => {
      for (let g = 0; g < 3; g++) {
        const gp = projectStreet(cx, cy - hl * 0.35 + g * 12, bodyZTop + 13.5);
        ctx.fillStyle = 'rgba(255, 224, 96, 0.88)';
        ctx.beginPath();
        drawEllipse(ctx, gp.sx, gp.sy, 6.8 * gp.scale, 2.4 * gp.scale);
        ctx.fill();
      }
    });

    // Twin flaming side exhaust chimneys
    for (const side of [-1, 1]) {
      const sp = projectStreet(cx + side * (bodyHw * 0.56), cy + hl * 0.1, bodyZTop + 15);
      drawVolumetricFlame(ctx, sp.sx, sp.sy, 3.6 * sp.scale, 13 * sp.scale, side * 3 * sp.scale, 0.92, false);
    }
  } else {
    // Militech / NCPD Cyberpunk Armored Riot APC — Sloped Cabin + Strobing Police Lightbar!
    const cabHw = bodyHw * 0.76;
    const cabHl = hl * 0.52;
    draw3DBoxPart(ctx, cx, cy + 2, cabHw, cabHl, bodyZTop, bodyZTop + 11, {
      topFront: '#7394aa',
      topRear: '#384e5e',
      rearTop: '#425b6c',
      rearBot: '#1d2b36',
      side: '#2a3c4a',
      ink: INK,
      edgeHi: '#88f2ff',
    }, { strokeW: 1.4 });

    // Glowing cyber-cyan armored rear/front visor strip
    const visL = projectStreet(cx - cabHw * 0.78, cy + 2 + cabHl, bodyZTop + 7.5);
    const visR = projectStreet(cx + cabHw * 0.78, cy + 2 + cabHl, bodyZTop + 7.5);
    ctx.strokeStyle = '#6cf4ff';
    ctx.lineWidth = Math.max(1.4, 2.4 * sc);
    ctx.beginPath();
    ctx.moveTo(visL.sx, visL.sy);
    ctx.lineTo(visR.sx, visR.sy);
    ctx.stroke();

    // Strobing NCPD red/cyan tactical roof lightbar!
    const strobe = reduced ? 0 : Math.floor(time * 12) % 2;
    const barL = projectStreet(cx - cabHw * 0.45, cy - 2, bodyZTop + 13);
    const barR = projectStreet(cx + cabHw * 0.45, cy - 2, bodyZTop + 13);
    withAdditive(ctx, () => {
      const leftCol = strobe === 0 ? '#ff2a58' : '#38f2ff';
      const rightCol = strobe === 0 ? '#38f2ff' : '#ff2a58';
      for (const [pt, col] of [[barL, leftCol], [barR, rightCol]]) {
        const lg = ctx.createRadialGradient(pt.sx, pt.sy, 0.5, pt.sx, pt.sy, 11 * sc);
        lg.addColorStop(0, '#ffffff');
        lg.addColorStop(0.35, rgba(col, 0.85));
        lg.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, 11 * sc, 0, Math.PI * 2);
        ctx.fill();
      }
    });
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
        drawFirePool3D(ctx, x, y, r, fadeAmt, h.evolved === true, time, reduced, seed);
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
  const pulse = reduced ? 1 : (0.86 + 0.14 * Math.sin(time * 44 + idx));
  const halfW = rawW * 0.5 * (0.62 + 0.38 * fadeAmt) * pulse;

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

  // Perspective corners on the street plane & elevated plasma beam ceiling
  const gFarL = projectPoint(wxL, farY, 0);
  const gFarR = projectPoint(wxR, farY, 0);
  const gNearL = projectPoint(wxL, nearY, 0);
  const gNearR = projectPoint(wxR, nearY, 0);

  const bFarL = projectPoint(wxL, farY, 18);
  const bFarR = projectPoint(wxR, farY, 18);
  const bNearL = projectPoint(wxL, nearY, 24);
  const bNearR = projectPoint(wxR, nearY, 24);

  const coreFarL = projectPoint(wxC - effHalf * 0.24, farY, 14);
  const coreFarR = projectPoint(wxC + effHalf * 0.24, farY, 14);
  const coreNearL = projectPoint(wxC - effHalf * 0.24, nearY, 18);
  const coreNearR = projectPoint(wxC + effHalf * 0.24, nearY, 18);

  const outerTint = isWave ? 'rgba(134, 86, 255,' : 'rgba(42, 236, 214,';
  const midTint = isWave ? 'rgba(92, 236, 255,' : 'rgba(104, 255, 224,';

  withAdditive(ctx, () => {
    // 1. Chromatic street plasma bloom projected onto the wet boulevard
    const gGrad = ctx.createLinearGradient(gNearL.sx, gNearL.sy, gNearR.sx, gNearR.sy);
    gGrad.addColorStop(0, `${outerTint} 0)`);
    gGrad.addColorStop(0.18, `${outerTint} ${(0.42 * fadeAmt).toFixed(3)})`);
    gGrad.addColorStop(0.5, `${midTint} ${(0.68 * fadeAmt).toFixed(3)})`);
    gGrad.addColorStop(0.82, `${outerTint} ${(0.42 * fadeAmt).toFixed(3)})`);
    gGrad.addColorStop(1, `${outerTint} 0)`);
    ctx.fillStyle = gGrad;
    polyPath(ctx, [gFarL, gFarR, gNearR, gNearL]);
    ctx.fill();

    // 2. Elevated volumetric plasma corridor with chromatic edges
    const bGrad = ctx.createLinearGradient(bNearL.sx, bNearL.sy, bNearR.sx, bNearR.sy);
    bGrad.addColorStop(0, `${outerTint} 0)`);
    bGrad.addColorStop(0.22, `${outerTint} ${(0.56 * fadeAmt).toFixed(3)})`);
    bGrad.addColorStop(0.42, `${midTint} ${(0.86 * fadeAmt).toFixed(3)})`);
    bGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(0.96 * fadeAmt).toFixed(3)})`);
    bGrad.addColorStop(0.58, `${midTint} ${(0.86 * fadeAmt).toFixed(3)})`);
    bGrad.addColorStop(0.78, `${outerTint} ${(0.56 * fadeAmt).toFixed(3)})`);
    bGrad.addColorStop(1, `${outerTint} 0)`);
    ctx.fillStyle = bGrad;
    polyPath(ctx, [bFarL, bFarR, bNearR, bNearL]);
    ctx.fill();

    // 3. Searing white-hot inner plasma core converging to horizon
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.92 * fadeAmt).toFixed(3)})`;
    polyPath(ctx, [coreFarL, coreFarR, coreNearR, coreNearL]);
    ctx.fill();

    // 4. Traveling perspective shock-rings surging down the plasma corridor
    if (!reduced) {
      const count = 5;
      for (let k = 0; k < count; k++) {
        const phase = ((time * 2.2 + k / count + idx * 0.17) % 1);
        const wy = nearY - phase * (nearY - farY);
        const sp = projectSpan(wxC, wy, effHalf * 0.88, effHalf * 0.34, 16);
        ctx.strokeStyle = `rgba(220, 255, 252, ${(Math.sin(phase * Math.PI) * 0.85 * fadeAmt).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.0, 2.2 * sp.scale);
        ctx.beginPath();
        drawEllipse(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
        ctx.stroke();
      }
    }

    // 5. Emitter muzzle flare at near end + molten impact flare at far end
    const nearFlare = projectPoint(wxC, nearY, 16);
    const nfR = safeR(Math.min(120, effHalf * 1.15 * nearFlare.scale), 10);
    const nfg = ctx.createRadialGradient(nearFlare.sx, nearFlare.sy, 2, nearFlare.sx, nearFlare.sy, nfR);
    nfg.addColorStop(0, `rgba(255, 255, 255, ${(0.95 * fadeAmt).toFixed(3)})`);
    nfg.addColorStop(0.45, `${midTint} ${(0.68 * fadeAmt).toFixed(3)})`);
    nfg.addColorStop(1, `${outerTint} 0)`);
    ctx.fillStyle = nfg;
    ctx.beginPath();
    drawEllipse(ctx, nearFlare.sx, nearFlare.sy, nfR, nfR * 0.42);
    ctx.fill();

    const farFlare = projectPoint(wxC, farY, 10);
    const ffR = safeR(Math.min(72, effHalf * 1.1 * farFlare.scale), 6);
    const ffg = ctx.createRadialGradient(farFlare.sx, farFlare.sy, 1, farFlare.sx, farFlare.sy, ffR);
    ffg.addColorStop(0, `rgba(255, 255, 255, ${(0.92 * fadeAmt).toFixed(3)})`);
    ffg.addColorStop(0.5, `${midTint} ${(0.55 * fadeAmt).toFixed(3)})`);
    ffg.addColorStop(1, `${outerTint} 0)`);
    ctx.fillStyle = ffg;
    ctx.beginPath();
    drawEllipse(ctx, farFlare.sx, farFlare.sy, ffR, ffR * 0.45);
    ctx.fill();
  });
}

function drawGuidedLaser3D(ctx, h, fadeAmt, time, reduced, idx) {
  const tx = finite(h.tx) ?? finite(h.x) ?? (ARENA.width * 0.5);
  const ty = finite(h.ty) ?? finite(h.y) ?? 220;
  const r = clamp(finite(h.radius) || 24, 14, 52);
  const pulse = reduced ? 1 : (0.85 + 0.15 * Math.sin(time * 34 + idx));
  const evolved = h.evolved === true;

  const gp = projectPoint(tx, ty, 0);
  const sp = projectSpan(tx, ty, r, r, 0);
  const sc = gp.scale;
  const skyX = gp.sx + (gp.sx - CAMERA_3D.vanishX) * 0.12;
  const skyY = -20;
  const beamW = (evolved ? 17 : 11.5) * sc * pulse;

  // 1. Wet-asphalt violet-magenta burn glow & reflection
  drawWetSheen(ctx, gp.sx, gp.sy, sp.rx * 1.35, sp.ry * 1.3, '#ff68f8', '#9030ff', 0.62 * fadeAmt);

  withAdditive(ctx, () => {
    // 2. Ground scorch pool + concentric impact ripples flattened on street plane
    const burn = ctx.createRadialGradient(gp.sx, gp.sy, 1, gp.sx, gp.sy, safeR(sp.rx * 1.3, 6));
    burn.addColorStop(0, `rgba(255, 255, 255, ${(0.96 * fadeAmt).toFixed(3)})`);
    burn.addColorStop(0.35, `rgba(246, 122, 255, ${(0.76 * fadeAmt).toFixed(3)})`);
    burn.addColorStop(0.75, `rgba(148, 42, 255, ${(0.42 * fadeAmt).toFixed(3)})`);
    burn.addColorStop(1, 'rgba(104, 16, 220, 0)');
    ctx.fillStyle = burn;
    ctx.beginPath();
    drawEllipse(ctx, gp.sx, gp.sy, sp.rx * 1.3, sp.ry * 1.3);
    ctx.fill();

    // Expanding ground shock rings
    const ringPhase = reduced ? 0.5 : ((time * 2.8 + idx * 0.3) % 1);
    ctx.strokeStyle = `rgba(244, 172, 255, ${((1 - ringPhase) * 0.85 * fadeAmt).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.0, 2.0 * sc);
    ctx.beginPath();
    drawEllipse(ctx, gp.sx, gp.sy, sp.rx * (0.4 + ringPhase * 1.25), sp.ry * (0.4 + ringPhase * 1.25));
    ctx.stroke();

    // Counter-rotating Cyberpunk orbital lock-on reticle flat on street plane
    const spin = reduced ? 0 : time * 4.2;
    ctx.strokeStyle = `rgba(255, 134, 248, ${(0.92 * fadeAmt).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.2, 2.0 * sc);
    for (let k = 0; k < 4; k++) {
      const a = spin + (k * Math.PI) / 2;
      ctx.beginPath();
      drawEllipse(ctx, gp.sx, gp.sy, sp.rx * 1.04, sp.ry * 1.04, 0, a, a + 0.85);
      ctx.stroke();
    }
    ctx.strokeStyle = `rgba(98, 246, 255, ${(0.72 * fadeAmt).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.9, 1.3 * sc);
    for (let k = 0; k < 3; k++) {
      const a = -spin * 1.4 + (k * Math.PI * 2) / 3;
      ctx.beginPath();
      drawEllipse(ctx, gp.sx, gp.sy, sp.rx * 0.72, sp.ry * 0.72, 0, a, a + 1.0);
      ctx.stroke();
    }

    // 3. Orbital sky-to-ground volumetric plasma beam (3-pass chromatic bloom)
    const dx = gp.sx - skyX;
    const dy = gp.sy - skyY;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    const drawBeamLayer = (halfWidth, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(skyX + nx * halfWidth * 0.75, skyY + ny * halfWidth * 0.75);
      ctx.lineTo(gp.sx + nx * halfWidth, gp.sy + ny * halfWidth);
      ctx.lineTo(gp.sx - nx * halfWidth, gp.sy - ny * halfWidth);
      ctx.lineTo(skyX - nx * halfWidth * 0.75, skyY - ny * halfWidth * 0.75);
      ctx.closePath();
      ctx.fill();
    };

    drawBeamLayer(beamW * 1.45, `rgba(176, 48, 255, ${(0.32 * fadeAmt).toFixed(3)})`);
    drawBeamLayer(beamW * 0.88, `rgba(240, 118, 255, ${(0.68 * fadeAmt).toFixed(3)})`);
    drawBeamLayer(beamW * 0.34, `rgba(255, 252, 255, ${(0.98 * fadeAmt).toFixed(3)})`);

    // Helical plasma ribbon spiraling down the orbital beam
    if (!reduced) {
      ctx.strokeStyle = `rgba(128, 244, 255, ${(0.78 * fadeAmt).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.0, 1.8 * sc);
      ctx.beginPath();
      const steps = 16;
      for (let s = 0; s <= steps; s++) {
        const frac = s / steps;
        const bx = skyX + dx * frac;
        const by = skyY + dy * frac;
        const wave = Math.sin(frac * 18 - time * 24 + idx) * beamW * 0.95;
        const px = bx + nx * wave;
        const py = by + ny * wave;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Flying molten sparks spraying from focal point!
      for (let k = 0; k < 7; k++) {
        const ph = ((time * 2.6 + k * 0.143 + idx * 0.2) % 1);
        const a = k * 0.94 + Math.sin(idx + k) * 0.5;
        const dist = ph * (24 + (k % 3) * 10) * sc;
        const lift = Math.sin(ph * Math.PI) * 24 * sc;
        const px = gp.sx + Math.cos(a) * dist;
        const py = gp.sy + Math.sin(a) * dist * 0.48 - lift;
        ctx.fillStyle = k % 2 === 0
          ? `rgba(255, 255, 255, ${((1 - ph) * fadeAmt).toFixed(3)})`
          : `rgba(255, 132, 255, ${((1 - ph) * fadeAmt).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(0.8, 1.9 * sc * (1 - ph * 0.5)), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

function drawCyclone3D(ctx, h, fadeAmt, time, reduced, idx) {
  const x = finite(h.x) ?? (ARENA.width * 0.5);
  const y = finite(h.y) ?? 220;
  const r = clamp(finite(h.radius) || 52, 20, 118);
  const isFire = h.kind === 'fire_cyclone' || h.isFireTornado === true;
  const isFrost = h.kind === 'frost_cyclone' || h.frostCyclone === true;
  const isThunder = h.thunderCyclone === true;
  const spin = reduced ? 0 : time * 8.4;

  const sp = projectSpan(x, y, r, r, 0);
  const sc = sp.scale;
  const atten = fadeAmt * (1 - sp.fog * 0.18);

  const mainHex = isFire ? '#ff7228' : isFrost ? '#6eeeff' : '#4ef2b8';
  const hiHex = isFire ? '#fff098' : isFrost ? '#f0feff' : '#d8ffef';
  const dimHex = isFire ? '#a8220e' : isFrost ? '#1a6ea8' : '#125c46';

  // 1. Dark swirling suction shadow + glowing street wash
  ctx.fillStyle = `rgba(6, 10, 16, ${(0.42 * atten).toFixed(3)})`;
  ctx.beginPath();
  drawEllipse(ctx, sp.sx, sp.sy + 2 * sc, sp.rx * 0.85, sp.ry * 0.85);
  ctx.fill();

  drawWetSheen(ctx, sp.sx, sp.sy, sp.rx * 0.9, sp.ry * 0.9, mainHex, dimHex, 0.36 * atten);

  // 2. Volumetric translucent tornado core column (narrow at street base, wide high in air!)
  const topZ = 104;
  const pTop = projectPoint(x, y, topZ);
  const swayTop = reduced ? 0 : Math.sin(time * 5.2 + idx) * 9 * sc;
  const baseHalf = Math.max(4, sp.rx * 0.24);
  const topHalf = Math.max(12, sp.rx * 1.12);

  const colGrad = ctx.createLinearGradient(sp.sx, sp.sy, pTop.sx + swayTop, pTop.sy);
  colGrad.addColorStop(0, rgba(mainHex, 0.42 * atten));
  colGrad.addColorStop(0.55, rgba(mainHex, 0.24 * atten));
  colGrad.addColorStop(1, rgba(dimHex, 0.06 * atten));
  ctx.fillStyle = colGrad;
  ctx.beginPath();
  ctx.moveTo(sp.sx - baseHalf, sp.sy);
  ctx.quadraticCurveTo(sp.sx - topHalf * 0.42, (sp.sy + pTop.sy) * 0.5, pTop.sx + swayTop - topHalf, pTop.sy);
  ctx.lineTo(pTop.sx + swayTop + topHalf, pTop.sy);
  ctx.quadraticCurveTo(sp.sx + topHalf * 0.42, (sp.sy + pTop.sy) * 0.5, sp.sx + baseHalf, sp.sy);
  ctx.closePath();
  ctx.fill();

  // 3. 9 Stacked 3D Swirling Funnel Vortex Rings rising from street to sky!
  const tiers = 9;
  for (let tier = 0; tier < tiers; tier++) {
    const frac = tier / (tiers - 1);
    const wz = 2 + frac * topZ;
    const tp = projectPoint(x, y, wz);
    const wobble = reduced ? 0 : Math.sin(spin * 0.7 + tier * 0.85 + idx) * (2.5 + frac * 6.5) * sc;
    const rxT = Math.max(3, sp.rx * (0.24 + Math.pow(frac, 0.82) * 0.92));
    const ryT = Math.max(1.5, rxT * (0.30 + frac * 0.08));
    const a = spin * (tier % 2 === 0 ? 1.0 : -0.82) + tier * 1.15;

    // Back translucent half-ring
    ctx.strokeStyle = rgba(dimHex, (0.46 - frac * 0.14) * atten);
    ctx.lineWidth = Math.max(1.0, (2.4 - frac * 0.8) * sc);
    ctx.beginPath();
    drawEllipse(ctx, tp.sx + wobble, tp.sy, rxT, ryT, 0, Math.PI, Math.PI * 2);
    ctx.stroke();

    // Bright additive front sweeping wind/plasma ribbon
    withAdditive(ctx, () => {
      ctx.strokeStyle = tier % 2 === 0
        ? rgba(mainHex, (0.86 - frac * 0.24) * atten)
        : rgba(hiHex, (0.78 - frac * 0.22) * atten);
      ctx.lineWidth = Math.max(1.1, (3.0 - frac * 0.9) * sc);
      ctx.beginPath();
      drawEllipse(ctx, tp.sx + wobble, tp.sy, rxT, ryT, 0, a, a + Math.PI * 1.25);
      ctx.stroke();
    });
  }

  // 4. Optional Thunder-Cyclone internal lightning arcs!
  if (isThunder && !reduced) {
    withAdditive(ctx, () => {
      ctx.strokeStyle = `rgba(255, 244, 128, ${(0.88 * atten).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.1, 1.8 * sc);
      ctx.beginPath();
      for (let s = 0; s <= 5; s++) {
        const f = s / 5;
        const tp = projectPoint(x, y, 8 + f * (topZ - 14));
        const jx = Math.sin(time * 38 + s * 4 + idx) * sp.rx * 0.35;
        if (s === 0) ctx.moveTo(tp.sx + jx, tp.sy);
        else ctx.lineTo(tp.sx + jx, tp.sy);
      }
      ctx.stroke();
    });
  }

  // 5. 3D Orbiting Glowing Debris, Embers & Wind Ribbons spiraling upward
  withAdditive(ctx, () => {
    const debrisCount = 10;
    for (let k = 0; k < debrisCount; k++) {
      const hFrac = reduced ? (k / debrisCount) : ((k / debrisCount + time * 0.42) % 1);
      const wz = 4 + hFrac * (topZ + 6);
      const tp = projectPoint(x, y, wz);
      const a = spin * (1.2 + (k % 3) * 0.22) + k * 1.3;
      const rad = sp.rx * (0.28 + hFrac * 0.85);
      const px = tp.sx + Math.cos(a) * rad;
      const py = tp.sy + Math.sin(a) * rad * 0.34;
      const front = Math.sin(a) >= 0;
      ctx.fillStyle = k % 2 === 0
        ? rgba(hiHex, (front ? 0.94 : 0.42) * atten)
        : rgba(mainHex, (front ? 0.86 : 0.36) * atten);
      ctx.beginPath();
      if (isFrost) {
        // Sharp ice shard diamond
        const sz = (2.6 + (k % 2) * 1.1) * sc;
        ctx.moveTo(px, py - sz);
        ctx.lineTo(px + sz * 0.7, py);
        ctx.lineTo(px, py + sz);
        ctx.lineTo(px - sz * 0.7, py);
        ctx.closePath();
      } else {
        ctx.arc(px, py, Math.max(0.9, (isFire ? 2.6 : 2.0) * sc), 0, Math.PI * 2);
      }
      ctx.fill();
    }
  });
}

function drawCinematicBlast3D(ctx, wx, wy, maxR, ratio, isNuke, time, reduced, seed) {
  const expand = 1 - ratio;
  const curR = maxR * (0.36 + expand * 0.78);
  const sp = projectSpan(wx, wy, curR, curR, 0);
  const sc = sp.scale;
  const fadeAmt = clamp(ratio * 1.9, 0, 1);

  // 1. Ground scorch crater on the street plane
  ctx.fillStyle = `rgba(10, 6, 8, ${(0.52 * fadeAmt).toFixed(3)})`;
  ctx.beginPath();
  drawEllipse(ctx, sp.sx, sp.sy, sp.rx * 0.82, sp.ry * 0.82);
  ctx.fill();

  // 2. Expanding Perspective Mach Ground Shockwave Rings
  withAdditive(ctx, () => {
    const swR = sp.rx * (0.72 + expand * 0.65);
    const swRY = sp.ry * (0.72 + expand * 0.65);
    ctx.strokeStyle = isNuke
      ? `rgba(255, 240, 148, ${(0.95 * fadeAmt).toFixed(3)})`
      : `rgba(255, 198, 92, ${(0.88 * fadeAmt).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.6, (isNuke ? 4.8 : 3.2) * sc * ratio + 1.0);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, swR, swRY);
    ctx.stroke();

    // Inner secondary pressure ring
    ctx.strokeStyle = `rgba(255, 128, 48, ${(0.62 * fadeAmt).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.0, 2.0 * sc);
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, swR * 0.76, swRY * 0.76);
    ctx.stroke();
  });

  // 3. Blinding Stage-1 Thermal Flash Bloom (strongest at detonation)
  if (ratio > 0.42) {
    const flashStr = clamp((ratio - 0.42) / 0.58, 0, 1);
    withAdditive(ctx, () => {
      const fr = safeR(sp.rx * (isNuke ? 1.85 : 1.35), 14);
      const fl = ctx.createRadialGradient(sp.sx, sp.sy - 12 * sc, 2, sp.sx, sp.sy - 12 * sc, fr);
      fl.addColorStop(0, `rgba(255, 255, 244, ${(0.95 * flashStr).toFixed(3)})`);
      fl.addColorStop(0.32, `rgba(255, 212, 102, ${(0.68 * flashStr).toFixed(3)})`);
      fl.addColorStop(0.7, `rgba(255, 92, 28, ${(0.32 * flashStr).toFixed(3)})`);
      fl.addColorStop(1, 'rgba(200, 28, 12, 0)');
      ctx.fillStyle = fl;
      ctx.beginPath();
      ctx.arc(sp.sx, sp.sy - 12 * sc, fr, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // 4. 3D Rising Backlit Volumetric Fireball / Mushroom Cloud!
  const stemH = (isNuke ? 78 : 38) * (0.35 + expand * 0.85) * sc;
  const capY = sp.sy - stemH;
  const capRX = safeR((isNuke ? sp.rx * 0.86 : sp.rx * 0.62), 10);
  const capRY = safeR(capRX * (isNuke ? 0.56 : 0.72), 8);

  // Rising glowing plasma stem (nuke / big blasts)
  if (isNuke || maxR >= 60) {
    const stemW = Math.max(4, capRX * 0.34);
    const stemG = ctx.createLinearGradient(sp.sx - stemW, capY, sp.sx + stemW, sp.sy);
    stemG.addColorStop(0, `rgba(42, 18, 20, ${(0.72 * fadeAmt).toFixed(3)})`);
    stemG.addColorStop(0.35, `rgba(255, 118, 36, ${(0.84 * fadeAmt).toFixed(3)})`);
    stemG.addColorStop(0.55, `rgba(255, 232, 126, ${(0.92 * fadeAmt).toFixed(3)})`);
    stemG.addColorStop(1, `rgba(38, 14, 16, ${(0.68 * fadeAmt).toFixed(3)})`);
    ctx.fillStyle = stemG;
    ctx.beginPath();
    ctx.moveTo(sp.sx - stemW * 1.25, sp.sy);
    ctx.quadraticCurveTo(sp.sx - stemW * 0.65, (sp.sy + capY) * 0.5, sp.sx - stemW * 0.9, capY + capRY * 0.3);
    ctx.lineTo(sp.sx + stemW * 0.9, capY + capRY * 0.3);
    ctx.quadraticCurveTo(sp.sx + stemW * 0.65, (sp.sy + capY) * 0.5, sp.sx + stemW * 1.25, sp.sy);
    ctx.closePath();
    ctx.fill();

    // Wilson condensation vapor collar ring halfway up the nuke stem
    if (isNuke) {
      const collarY = sp.sy - stemH * 0.48;
      ctx.strokeStyle = `rgba(255, 240, 218, ${(0.72 * fadeAmt).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.8, 3.8 * sc);
      ctx.beginPath();
      drawEllipse(ctx, sp.sx, collarY, capRX * 0.78, capRX * 0.22);
      ctx.stroke();
    }
  }

  // Dark billowing outer smoke lobes (backlit silhouette!)
  const lobes = isNuke ? 7 : 5;
  for (let k = 0; k < lobes; k++) {
    const h = mix(seed + k * 37);
    const a = (k / lobes) * Math.PI * 2 + (reduced ? 0 : expand * 0.4);
    const lx = sp.sx + Math.cos(a) * capRX * 0.52;
    const ly = capY + Math.sin(a) * capRY * 0.44;
    const lr = safeR(capRX * (0.34 + (h % 3) * 0.08), 5);
    ctx.fillStyle = `rgba(28, 16, 22, ${(0.72 * fadeAmt).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(lx, ly - 3 * sc, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Incandescent backlit volumetric fireball cap interior
  withAdditive(ctx, () => {
    const fg = ctx.createRadialGradient(sp.sx, capY + capRY * 0.15, 2, sp.sx, capY, safeR(capRX * 1.05, 8));
    fg.addColorStop(0, `rgba(255, 255, 232, ${(0.96 * fadeAmt).toFixed(3)})`);
    fg.addColorStop(0.36, isNuke ? `rgba(255, 218, 86, ${(0.88 * fadeAmt).toFixed(3)})` : `rgba(255, 160, 48, ${(0.84 * fadeAmt).toFixed(3)})`);
    fg.addColorStop(0.72, `rgba(248, 66, 22, ${(0.56 * fadeAmt).toFixed(3)})`);
    fg.addColorStop(1, 'rgba(180, 18, 10, 0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, capY, capRX * 1.05, capRY * 0.96);
    ctx.fill();
  });

  // 5. Cascading Ballistic Embers flying outward!
  if (!reduced) {
    withAdditive(ctx, () => {
      const count = isNuke ? 14 : 8;
      for (let k = 0; k < count; k++) {
        const h = mix(seed + k * 67);
        const a = ((h & 255) / 255) * Math.PI * 2;
        const speed = 0.55 + (((h >>> 8) & 255) / 255) * 0.95;
        const dist = sp.rx * (0.4 + expand * 1.15 * speed);
        const arcLift = Math.sin(expand * Math.PI) * (32 + (h % 28)) * sc;
        const ex = sp.sx + Math.cos(a) * dist;
        const ey = sp.sy + Math.sin(a) * dist * 0.45 - arcLift;
        ctx.fillStyle = k % 2 === 0
          ? `rgba(255, 242, 152, ${(0.92 * fadeAmt).toFixed(3)})`
          : `rgba(255, 118, 38, ${(0.84 * fadeAmt).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(ex, ey, Math.max(0.9, 2.2 * sc * ratio), 0, Math.PI * 2);
        ctx.fill();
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
  const bob = reduced ? 0 : Math.sin(time * 8.5 + idx * 2.1) * 4.2;
  const hoverZ = (isRepair ? 42 : 54) + bob;

  const gnd = projectPoint(x, y, 0);
  const air = projectPoint(x, y, hoverZ);
  const sc = air.scale;
  const gSc = gnd.scale;

  const accent = isRepair ? '#58ffa2' : isFlame ? '#ff7828' : '#38f2ff';
  const accent2 = isRepair ? '#c8ffe0' : isFlame ? '#ffe468' : '#c678ff';

  // 1. Projected Ground Shadow on wet street
  ctx.fillStyle = 'rgba(4, 8, 14, 0.44)';
  ctx.beginPath();
  drawEllipse(ctx, gnd.sx, gnd.sy, 14 * gSc, 6.2 * gSc);
  ctx.fill();

  // 2. Holographic Scanning / Incinerator / Repair Welding Laser Cone!
  withAdditive(ctx, () => {
    const beamGrad = ctx.createLinearGradient(air.sx, air.sy + 3 * sc, gnd.sx, gnd.sy);
    beamGrad.addColorStop(0, rgba(accent, 0.72));
    beamGrad.addColorStop(0.65, rgba(accent2, 0.28));
    beamGrad.addColorStop(1, rgba(accent, 0.06));
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(air.sx - 2.6 * sc, air.sy + 3 * sc);
    ctx.lineTo(air.sx + 2.6 * sc, air.sy + 3 * sc);
    ctx.lineTo(gnd.sx + 18 * gSc, gnd.sy);
    ctx.lineTo(gnd.sx - 18 * gSc, gnd.sy);
    ctx.closePath();
    ctx.fill();

    // Illuminated holographic target ring projected on street below drone
    ctx.strokeStyle = rgba(accent, 0.78);
    ctx.lineWidth = Math.max(0.9, 1.4 * gSc);
    ctx.beginPath();
    drawEllipse(ctx, gnd.sx, gnd.sy, 17 * gSc, 7.6 * gSc);
    ctx.stroke();

    // Repair drone glowing nanite weld sparks
    if (isRepair && !reduced) {
      for (let k = 0; k < 4; k++) {
        const ph = ((time * 2.2 + k * 0.25) % 1);
        const px = gnd.sx + Math.sin(time * 9 + k * 2) * 9 * gSc;
        const py = gnd.sy - ph * 26 * gSc;
        ctx.fillStyle = rgba('#9effc4', (1 - ph) * 0.9);
        ctx.fillRect(px - 1, py - 1, 2.2 * gSc, 2.2 * gSc);
      }
    }

    // Blade drone spinning plasma-saw ring!
    if (isBlade) {
      const bSpin = reduced ? 0 : time * 14;
      ctx.strokeStyle = 'rgba(116, 248, 255, 0.85)';
      ctx.lineWidth = Math.max(1.2, 2.0 * sc);
      ctx.beginPath();
      drawEllipse(ctx, air.sx, air.sy + 1 * sc, 21 * sc, 9.5 * sc, 0, bSpin, bSpin + Math.PI * 1.4);
      ctx.stroke();
    }
  });

  // 3. 3D Cyberpunk Stealth Quad-Rotor Frame & Ducted Thrusters
  const armOffsets = [
    [-12.5, -5.2],
    [12.5, -5.2],
    [-13.5, 4.8],
    [13.5, 4.8],
  ];

  // Carbon X-frame booms
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.6, 3.2 * sc);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(air.sx - 12.5 * sc, air.sy - 5.2 * sc);
  ctx.lineTo(air.sx + 13.5 * sc, air.sy + 4.8 * sc);
  ctx.moveTo(air.sx + 12.5 * sc, air.sy - 5.2 * sc);
  ctx.lineTo(air.sx - 13.5 * sc, air.sy + 4.8 * sc);
  ctx.stroke();

  ctx.strokeStyle = '#62788a';
  ctx.lineWidth = Math.max(0.8, 1.3 * sc);
  ctx.stroke();

  // 4 Ducted VTOL Rotors with glowing thruster downwash jets
  for (let rIdx = 0; rIdx < armOffsets.length; rIdx++) {
    const rx = air.sx + armOffsets[rIdx][0] * sc;
    const ry = air.sy + armOffsets[rIdx][1] * sc;

    // Thruster downwash glow beneath rotor
    withAdditive(ctx, () => {
      const jet = ctx.createLinearGradient(rx, ry, rx, ry + 10 * sc);
      jet.addColorStop(0, rgba(accent, 0.56));
      jet.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = jet;
      ctx.beginPath();
      ctx.moveTo(rx - 3.2 * sc, ry);
      ctx.lineTo(rx + 3.2 * sc, ry);
      ctx.lineTo(rx + 1.5 * sc, ry + 10 * sc);
      ctx.lineTo(rx - 1.5 * sc, ry + 10 * sc);
      ctx.closePath();
      ctx.fill();
    });

    // Ducted shroud ring
    ctx.fillStyle = 'rgba(20, 32, 42, 0.85)';
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(0.9, 1.4 * sc);
    ctx.beginPath();
    drawEllipse(ctx, rx, ry, 6.2 * sc, 2.8 * sc);
    ctx.fill();
    ctx.stroke();

    // High-speed spinning rotor blur disc
    ctx.fillStyle = rgba(accent2, 0.45);
    ctx.beginPath();
    drawEllipse(ctx, rx, ry - 0.5 * sc, 5.2 * sc, 2.0 * sc);
    ctx.fill();
  }

  // 4. 3D-Shaded Angular Stealth Fuselage Hull
  // Dark underside belly
  ctx.fillStyle = '#121a24';
  ctx.beginPath();
  ctx.moveTo(air.sx - 9 * sc, air.sy);
  ctx.lineTo(air.sx, air.sy + 5.8 * sc);
  ctx.lineTo(air.sx + 9 * sc, air.sy);
  ctx.lineTo(air.sx, air.sy - 2 * sc);
  ctx.closePath();
  ctx.fill();

  // Upper beveled metallic armor shell
  const hullGrad = ctx.createLinearGradient(air.sx - 8 * sc, air.sy - 6 * sc, air.sx + 8 * sc, air.sy + 4 * sc);
  if (isRepair) {
    hullGrad.addColorStop(0, '#62e89c');
    hullGrad.addColorStop(0.5, '#268e5a');
    hullGrad.addColorStop(1, '#123e2a');
  } else if (isFlame) {
    hullGrad.addColorStop(0, '#ff8e3c');
    hullGrad.addColorStop(0.5, '#c43e18');
    hullGrad.addColorStop(1, '#4e160c');
  } else {
    hullGrad.addColorStop(0, '#7292aa');
    hullGrad.addColorStop(0.5, '#32485c');
    hullGrad.addColorStop(1, '#16222e');
  }
  ctx.fillStyle = hullGrad;
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.0, 1.6 * sc);
  ctx.beginPath();
  ctx.moveTo(air.sx, air.sy - 6.2 * sc);
  ctx.lineTo(air.sx + 9.2 * sc, air.sy - 0.6 * sc);
  ctx.lineTo(air.sx + 6.2 * sc, air.sy + 3.8 * sc);
  ctx.lineTo(air.sx - 6.2 * sc, air.sy + 3.8 * sc);
  ctx.lineTo(air.sx - 9.2 * sc, air.sy - 0.6 * sc);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing neon trim & cyber-optic scanner eye
  withAdditive(ctx, () => {
    const eyeGlow = ctx.createRadialGradient(air.sx, air.sy + 0.5 * sc, 0.5, air.sx, air.sy + 0.5 * sc, 6.5 * sc);
    eyeGlow.addColorStop(0, '#ffffff');
    eyeGlow.addColorStop(0.45, rgba(accent, 0.85));
    eyeGlow.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = eyeGlow;
    ctx.beginPath();
    ctx.arc(air.sx, air.sy + 0.5 * sc, 6.5 * sc, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(air.sx, air.sy + 0.5 * sc, Math.max(1.2, 2.2 * sc), 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Renders 3D overhead hazards (`run.hazards`) above enemies & projectiles:
 * High-Energy Ray/Wave, Guided Laser, Cyclones, Drones, Repair Drones, Airstrike/Nuke Blasts.
 */
export function drawHazardsOverhead(ctx, hazards, time = 0, reduced = false) {
  if (!ctx || !Array.isArray(hazards) || hazards.length === 0) return;
  const rich = isRich(ctx);
  ctx.save();
  try {
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      if (!h || !OVERHEAD_HAZARD_KINDS.has(h.kind)) continue;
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
        drawCyclone3D(ctx, h, fadeAmt, time, reduced, i);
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

export function drawRunEffects(ctx, runEffects, time = 0, reduced = false) {
  if (!ctx || !Array.isArray(runEffects) || runEffects.length === 0) return;
  const rich = isRich(ctx);
  ctx.save();
  try {
    for (let i = 0; i < runEffects.length; i++) {
      const ef = runEffects[i];
      if (!ef || !ef.kind) continue;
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
        drawCinematicBlast3D(ctx, x, y, r, ratio, isNuke, time, reduced, seed);
      } else if (ef.kind === 'electro_bolt') {
        // 3D Sky-to-Street Orbital Lightning Strike with Secondary Branches!
        const endX = finite(ef.tx) ?? x;
        const hasTargetY = finite(ef.ty) != null && ef.ty > 0;
        const endY = hasTargetY ? ef.ty : y;
        const gp = projectPoint(endX, endY, 0);
        const sc = gp.scale;
        const skyX = (hasTargetY && finite(ef.tx) != null && Math.abs(ef.tx - x) > 6)
          ? projectPoint(x, Math.max(0, y), 90).sx
          : gp.sx + ((seed % 19) - 9) * 2.4;
        const skyY = -14;

        const segs = 8;
        const nodes = [{ sx: skyX, sy: skyY }];
        for (let s = 1; s < segs; s++) {
          const frac = s / segs;
          const jx = (rand01(seed + s * 17) - 0.5) * 30 * (0.6 + sc * 0.5);
          nodes.push({
            sx: skyX + (gp.sx - skyX) * frac + jx,
            sy: skyY + (gp.sy - skyY) * frac,
          });
        }
        nodes.push({ sx: gp.sx, sy: gp.sy });

        withAdditive(ctx, () => {
          // Wet-asphalt impact flash
          const fl = ctx.createRadialGradient(gp.sx, gp.sy, 1, gp.sx, gp.sy, 32 * sc);
          fl.addColorStop(0, `rgba(255, 255, 255, ${(0.95 * ratio).toFixed(3)})`);
          fl.addColorStop(0.45, `rgba(88, 224, 255, ${(0.62 * ratio).toFixed(3)})`);
          fl.addColorStop(1, 'rgba(42, 120, 255, 0)');
          ctx.fillStyle = fl;
          ctx.beginPath();
          drawEllipse(ctx, gp.sx, gp.sy, 32 * sc, 15 * sc);
          ctx.fill();

          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(nodes[0].sx, nodes[0].sy);
          for (let s = 1; s < nodes.length; s++) ctx.lineTo(nodes[s].sx, nodes[s].sy);

          ctx.strokeStyle = `rgba(64, 206, 255, ${(0.58 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(4.5, 9.0 * sc);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255, 238, 86, ${(0.96 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(2.0, 3.6 * sc);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255, 255, 255, ${ratio.toFixed(3)})`;
          ctx.lineWidth = Math.max(1.0, 1.6 * sc);
          ctx.stroke();

          // Secondary branching lightning forks
          for (let b = 2; b < segs - 1; b += 2) {
            const origin = nodes[b];
            const dir = (b % 4 === 0 ? 1 : -1);
            ctx.beginPath();
            ctx.moveTo(origin.sx, origin.sy);
            ctx.lineTo(origin.sx + dir * 14 * sc, origin.sy + 14 * sc);
            ctx.lineTo(origin.sx + dir * 24 * sc, origin.sy + 32 * sc);
            ctx.strokeStyle = `rgba(118, 234, 255, ${(0.65 * ratio).toFixed(3)})`;
            ctx.lineWidth = Math.max(1.0, 1.8 * sc);
            ctx.stroke();
          }

          // Perspective ground shock ring
          const sp = projectSpan(endX, endY, 12 + progress * 34, 12 + progress * 34, 0);
          ctx.strokeStyle = `rgba(255, 242, 124, ${(0.9 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.2, 2.2 * sc);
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
            ctx.lineWidth = 6.2;
            ctx.stroke();
            ctx.strokeStyle = `rgba(144, 242, 255, ${(0.95 * ratio).toFixed(3)})`;
            ctx.lineWidth = 2.6;
            ctx.stroke();
            ctx.strokeStyle = `rgba(255, 255, 255, ${ratio.toFixed(3)})`;
            ctx.lineWidth = 1.1;
            ctx.stroke();

            // Contact sparks at each hop node
            for (let k = 0; k < projPts.length; k++) {
              const p = projPts[k];
              ctx.fillStyle = `rgba(255, 255, 255, ${(0.92 * ratio).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(p.sx, p.sy, Math.max(1.6, 3.2 * p.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          });
        }
      } else if (ef.kind === 'freeze_nova') {
        // 3D Perspective Crystalline Frost Nova + Radial Ice Spears!
        const rad = clamp(finite(ef.radius) || 54, 18, 124) * (0.28 + progress * 0.88);
        const sp = projectSpan(x, y, rad, rad, 0);
        const sc = sp.scale;
        withAdditive(ctx, () => {
          ctx.fillStyle = `rgba(136, 244, 255, ${(0.28 * ratio).toFixed(3)})`;
          ctx.beginPath();
          drawEllipse(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
          ctx.fill();

          ctx.strokeStyle = `rgba(128, 244, 255, ${(0.95 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.4, 2.8 * sc);
          ctx.stroke();

          // 6 Faceted frost spears shooting outward across the road plane
          ctx.strokeStyle = `rgba(255, 255, 255, ${(0.92 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.0, 2.0 * sc);
          for (let k = 0; k < 6; k++) {
            const a = (k * Math.PI) / 3 + 0.2;
            ctx.beginPath();
            ctx.moveTo(sp.sx + Math.cos(a) * sp.rx * 0.3, sp.sy + Math.sin(a) * sp.ry * 0.3);
            ctx.lineTo(sp.sx + Math.cos(a) * sp.rx * 1.18, sp.sy + Math.sin(a) * sp.ry * 1.18 - 4 * sc);
            ctx.stroke();
          }
        });
      } else if (ef.kind === 'shockwave') {
        // Massive 3D Perspective Kinetic Wave surging up the boulevard from the wall!
        const rad = clamp(finite(ef.radius) || 120, 32, 230) * (0.24 + progress * 0.92);
        const sp = projectSpan(x, y, rad, rad, 0);
        const sc = sp.scale;
        withAdditive(ctx, () => {
          ctx.strokeStyle = `rgba(68, 242, 255, ${(0.92 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(2.0, (5.2 * ratio + 1.6) * sc);
          ctx.beginPath();
          drawEllipse(ctx, sp.sx, sp.sy, sp.rx, sp.ry, 0, Math.PI * 1.06, Math.PI * 1.94);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 244, 178, ${(0.95 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.0, 2.0 * sc);
          ctx.stroke();

          // Trailing echo wave
          ctx.strokeStyle = `rgba(88, 224, 255, ${(0.52 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.0, 2.2 * sc);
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

        // Wet-street magenta reflection below the standing rift
        drawWetSheen(ctx, gp.sx, gp.sy, baseR * 0.9 * sc, baseR * 0.42 * sc, '#e86aff', '#6818e0', 0.65 * ratio);

        withAdditive(ctx, () => {
          const rx = safeR(baseR * 0.62 * sc, 4);
          const ry = safeR(baseR * 1.04 * sc, 6);
          const g = ctx.createRadialGradient(ap.sx, ap.sy, 1, ap.sx, ap.sy, ry);
          g.addColorStop(0, `rgba(255, 240, 255, ${(0.95 * ratio).toFixed(3)})`);
          g.addColorStop(0.42, `rgba(196, 78, 255, ${(0.76 * ratio).toFixed(3)})`);
          g.addColorStop(1, 'rgba(92, 16, 180, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          drawEllipse(ctx, ap.sx, ap.sy, rx, ry);
          ctx.fill();

          ctx.strokeStyle = `rgba(232, 160, 255, ${(0.96 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.2, 2.4 * sc);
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
        // Blazing Cyberpunk Neon-Crimson Katana X-Cleave!
        const ap = projectPoint(x, y, 18);
        const sc = ap.scale;
        const len = clamp(finite(ef.radius) || 30, 18, 56) * (0.85 + progress * 0.4) * sc;

        ctx.translate(ap.sx, ap.sy);
        ctx.globalAlpha = ratio;
        ctx.lineCap = 'round';
        withAdditive(ctx, () => {
          for (const [ax, ay, bx, by] of [[-len, -len * 0.85, len, len * 0.85], [len, -len * 0.85, -len, len * 0.85]]) {
            // Subtle cyan chromatic glitch echo
            ctx.strokeStyle = 'rgba(56, 242, 255, 0.55)';
            ctx.lineWidth = Math.max(2.2, 4.2 * sc);
            ctx.beginPath();
            ctx.moveTo(ax + 2.5 * sc, ay);
            ctx.lineTo(bx + 2.5 * sc, by);
            ctx.stroke();

            // Outer crimson neon bloom
            ctx.strokeStyle = 'rgba(255, 24, 72, 0.72)';
            ctx.lineWidth = Math.max(4.5, 9.0 * sc);
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.stroke();

            // Hot razor core
            ctx.strokeStyle = '#ff3860';
            ctx.lineWidth = Math.max(2.4, 4.4 * sc);
            ctx.stroke();

            // White-hot plasma edge
            ctx.strokeStyle = '#fff8d4';
            ctx.lineWidth = Math.max(1.0, 1.8 * sc);
            ctx.beginPath();
            ctx.moveTo(ax * 0.86, ay * 0.86);
            ctx.lineTo(bx * 0.86, by * 0.86);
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

        // Ground holographic landing pad & golden sky beacon
        withAdditive(ctx, () => {
          const beacon = ctx.createLinearGradient(gp.sx, gp.sy - 130 * gp.scale, gp.sx, gp.sy);
          beacon.addColorStop(0, 'rgba(255, 224, 96, 0)');
          beacon.addColorStop(0.55, `rgba(255, 214, 78, ${(0.38 * ratio).toFixed(3)})`);
          beacon.addColorStop(1, `rgba(255, 244, 152, ${(0.64 * ratio).toFixed(3)})`);
          ctx.fillStyle = beacon;
          ctx.fillRect(gp.sx - 14 * gp.scale, gp.sy - 130 * gp.scale, 28 * gp.scale, 130 * gp.scale);

          ctx.strokeStyle = `rgba(255, 224, 96, ${(0.85 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.0, 1.8 * gp.scale);
          ctx.beginPath();
          drawEllipse(ctx, gp.sx, gp.sy, 18 * gp.scale, 8 * gp.scale);
          ctx.stroke();
        });

        // Contact shadow scaling up as crate descends
        ctx.fillStyle = `rgba(6, 10, 16, ${(0.45 * (1 - ratio * 0.6)).toFixed(3)})`;
        ctx.beginPath();
        drawEllipse(ctx, gp.sx, gp.sy, (12 - ratio * 5) * gp.scale, (5.5 - ratio * 2) * gp.scale);
        ctx.fill();

        // Parachute cords & illuminated canopy
        ctx.translate(cp.sx, cp.sy);
        ctx.scale(sc, sc);
        ctx.strokeStyle = '#e8dec4';
        ctx.lineWidth = 1.2;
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
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, -19, 14, Math.PI, Math.PI * 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // 3D-beveled golden Militech supply crate
        rRect(ctx, -9.5, -5.5, 19, 14, 3);
        const cg = ctx.createLinearGradient(-9.5, -5.5, 9.5, 8.5);
        cg.addColorStop(0, '#ffef96');
        cg.addColorStop(0.5, '#e8a428');
        cg.addColorStop(1, '#844b0c');
        ctx.fillStyle = cg;
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Glowing cyan-white supply cross & corner latch lights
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
        withAdditive(ctx, () => {
          // Volumetric holographic barrier ribbon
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

          // Sharp energy crest arc
          ctx.strokeStyle = `rgba(218, 254, 255, ${(0.96 * ratio).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.8, (4.4 * ratio + 1.4) * sc);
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
  const rings = [];
  let salt = 1;
  let currentLang = 'en';

  function setLanguage(lang) {
    currentLang = lang === 'zh' ? 'zh' : 'en';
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

  function pushRing(x, y, radius, grow, color, life, weight, veil) {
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

  function spawnFrostShards(x, y, count, seed) {
    for (let i = 0; i < count; i++) {
      const a = rand01(seed + i * 47) * Math.PI * 2;
      const spd = 46 + rand01(seed + i * 59) * 58;
      pushParticle({
        kind: 'shard',
        x,
        y,
        z: 14,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd * 0.7,
        vz: 55 + rand01(seed + i * 67) * 70,
        gz: 240,
        spin: (rand01(seed + i * 79) - 0.5) * 14,
        angle: a,
        size: 3.2 + rand01(seed + i * 83) * 2.4,
        color: i % 2 === 0 ? '#b8f8ff' : '#64e2ff',
        life: 0.42,
        maxLife: 0.42,
        motionOnly: true,
        richOnly: true,
      });
    }
  }

  function pushArc(x0, y0, x1, y1, color, life, jitter, seed) {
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
    particles.push({ kind: 'arc', points, color, life, maxLife: life, trail: true, motionOnly: false });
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

  function findFloater(x, y, channel, crit, color) {
    for (let i = floaters.length - 1; i >= 0; i--) {
      const floater = floaters[i];
      if (floater.isPopup) continue;
      if (floater.channel !== channel || floater.crit !== crit) continue;
      if (color && floater.color !== color) continue;
      if (floater.maxLife - floater.life > 0.12) continue;
      const ax = floater.anchorX ?? floater.originX;
      const ay = floater.anchorY ?? floater.originY;
      if (Math.abs(ax - x) <= 14 && Math.abs(ay - y) <= 14) return floater;
    }
    return null;
  }

  function pushFloater(x, y, rawAmount, color, scale, crit, channel, life, seed, extra = {}) {
    if (!extra.isPopup && !(rawAmount > 0)) return;
    const anchorX = x;
    const anchorY = y - (channel === 'fence' ? 20 : 12);
    if (!extra.isPopup) {
      const recent = findFloater(anchorX, anchorY, channel, crit, color);
      if (recent) {
        recent.amount = (recent.amount || 0) + rawAmount;
        recent.life = recent.maxLife;
        recent.scale = Math.max(recent.scale, scale);
        return;
      }
    }
    const jitter = (rand01(seed) - 0.5) * (extra.isPopup ? 10 : 8);
    const originX = Math.round(anchorX + jitter);
    const originY = Math.round(anchorY);
    floaters.push({
      x: originX,
      y: originY,
      z: extra.isPopup ? 28 : (crit ? 26 : 18),
      originX,
      originY,
      originZ: extra.isPopup ? 28 : (crit ? 26 : 18),
      anchorX,
      anchorY,
      amount: rawAmount || 0,
      popupTag: extra.popupTag || '',
      isPopup: Boolean(extra.isPopup),
      isPercentHp: Boolean(extra.isPercentHp),
      color,
      scale,
      crit: Boolean(crit),
      execute: Boolean(extra.execute),
      channel,
      vy: extra.isPopup ? -28 : (crit ? -26 : -22),
      vz: extra.isPopup ? 42 : (crit ? 46 : 34),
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
    } else if (sk === 'thermobaric' || sk === 'fuel_bomb') {
      pushRing(point.x, point.y, 14, 52, PALETTES.fire.hot, 0.34, 2);
      burst(point.x, point.y, 8, 72, -26, true, PALETTES.fire.hot, 0.34, seed, 2);
      spawnSmokeWisp(point.x, point.y, 3, seed + 29, '#24181c', 0.56);
    } else if (sk === 'dry_ice' || sk === 'ice_storm') {
      pushRing(point.x, point.y, 14, 54, PALETTES.ice.hot, 0.34, 2);
      burst(point.x, point.y, 8, 68, -16, true, PALETTES.ice.hot, 0.32, seed, 2);
      spawnFrostShards(point.x, point.y, 5, seed + 37);
    } else if (sk === 'cyclone' || sk === 'air_blade') {
      pushRing(point.x, point.y, 16, 60, PALETTES.wind.hot, 0.36, 2);
      burst(point.x, point.y, 6, 64, 0, false, PALETTES.wind.hot, 0.3, seed, 2);
    } else if (sk === 'high_energy_ray' || sk === 'guided_laser') {
      const target = desc.target || point;
      pushRing(target.x, target.y, 14, 56, PALETTES.energy.hot, 0.36, 2);
      pushFlash(target.x, target.y, 0.26);
    } else if (sk === 'airstrike') {
      const target = desc.target || point;
      pushRing(target.x, target.y, 18, 74, '#ff7834', 0.42, 2);
      burst(target.x, target.y, 10, 86, 16, false, '#ff9a3c', 0.38, seed, 2);
      spawnSmokeWisp(target.x, target.y, 4, seed + 47, '#22181c', 0.64);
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

  function spawnShot(desc) {
    const point = visualPoint(desc);
    if (!point) return;
    const palette = paletteFor(desc.element, desc.behavior);
    const aim = shotOctant(desc, point);
    const life = desc.crit ? 0.2 : 0.16;
    if (desc.delivery === 'pierce') {
      pushNeedle(point.x, point.y, aim.x, aim.y, desc.crit ? 16 : 13, palette, desc.crit, life);
      return;
    }
    if (desc.delivery === 'splash') {
      pushBurst(point.x, point.y, 6, palette, life, desc.crit);
      return;
    }
    if (desc.delivery === 'chain') {
      pushJump(aimedJump(point.x, point.y, aim.x, aim.y), palette, life, { x: point.x, y: point.y, crit: desc.crit });
      return;
    }
    pushStreak(point.x, point.y, aim.x, aim.y, desc.crit ? 14 : 10, palette, desc.crit, life);
  }

  function spawnHit(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    const palette = paletteFor(desc.element, desc.behavior);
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
    // Rich-only elemental impact micro-sparks (strictly skipped on stub ctx so unit tests remain exact!)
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
    if (desc.behavior === 'ice' || desc.behavior === 'frost') {
      spawnFrostShards(point.x, point.y, desc.crit ? 4 : 2, seed + 151);
    } else if (desc.behavior === 'fire') {
      spawnSmokeWisp(point.x, point.y, 1, seed + 163, '#26181c', 0.42);
    } else if (desc.crit) {
      spawnSplatter(point.x, point.y, 2, desc.behavior === 'poison' ? '#2c5a18' : '#3a101a', seed + 173);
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

  function spawnKill(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    const palette = paletteFor(desc.element, desc.behavior);
    if (desc.isBoss) {
      pushRing(point.x, point.y, 18, 92, '#ffe45c', 0.56, 2);
      pushRing(point.x, point.y, 10, 62, '#ff5c44', 0.44, 2);
      pushFlash(point.x, point.y, 0.42);
      burst(point.x, point.y, 18, 110, 20, false, '#ffe45c', 0.52, seed, 2);
      spawnSmokeWisp(point.x, point.y, 5, seed + 211, '#261420', 0.72);
      spawnSplatter(point.x, point.y, 6, '#3c0e1c', seed + 223);
      return;
    }
    if (desc.isElite) {
      pushRing(point.x, point.y, 12, 64, '#ffe45c', 0.42, 2);
      pushFlash(point.x, point.y, 0.3);
      burst(point.x, point.y, 12, 82, 26, false, '#ffe45c', 0.4, seed, 2);
      spawnSmokeWisp(point.x, point.y, 3, seed + 227, '#1e1c28', 0.58);
      spawnSplatter(point.x, point.y, 4, '#36101c', seed + 229);
      return;
    }
    pushRing(point.x, point.y, 8, 40, PALETTES.kill.hot, 0.32);
    pushPlus(point.x, point.y, 3, PALETTES.kill.core, palette.hot, 0.2);
    burst(point.x, point.y, 8, 58, 40, false, PALETTES.kill.mid, 0.34, seed, 2);
    burst(point.x, point.y, 3, 70, 0, true, palette.hot, 0.24, seed + 5, 2);
    spawnSplatter(point.x, point.y, 3, desc.behavior === 'poison' ? '#244e16' : '#2e1018', seed + 233);
    spawnSmokeWisp(point.x, point.y, 2, seed + 239, '#1b202a', 0.46);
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
  }

  function spawnCloudSpawn(desc) {
    const point = visualPoint(desc);
    if (!point) return;
    const r = Math.max(12, Math.min(54, desc.radius || 32));
    pushRing(point.x, point.y, Math.round(r * 0.55), r * 0.7, PALETTES.poison.hot, 0.34, 1, 0.5);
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
  }

  function spawnOrbitalBeam(desc, seed) {
    const x = desc.x != null ? desc.x : (desc.position ? desc.position.x : ARENA.width / 2);
    const y = desc.y != null ? desc.y : 220;
    pushRing(x, y, 16, 72, PALETTES.orbital.hot, 0.42, 2);
    pushRing(x, ARENA.fenceY - 10, 14, 58, PALETTES.orbital.core, 0.38, 2);
    pushFlash(x, y, 0.3);
    burst(x, y, 10, 88, 0, false, PALETTES.orbital.hot, 0.38, seed, 2);
  }

  function spawnEmStrike(desc, seed) {
    const points = desc.points && desc.points.length ? desc.points : (desc.position ? [desc.position] : []);
    if (!points.length) return;
    const first = points[0];
    pushArc(first.x + ((seed & 7) - 3) * 4, 4, first.x, first.y, '#ffffff', 0.28, 16, seed);
    pushArc(first.x + ((seed & 7) - 3) * 4 + 2, 4, first.x, first.y, PALETTES.orbital.hot, 0.24, 14, seed + 5);
    pushRing(first.x, first.y, 12, 48, PALETTES.orbital.hot, 0.34, 2);
    pushFlash(first.x, first.y, 0.26);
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
    pushPlus(point.x, point.y, 3, PALETTES.bolt.hot, '#ffffff', 0.16);
    burst(point.x, point.y, 4, 54, 0, false, PALETTES.bolt.hot, 0.18, seed, 1);
  }

  function spawnCryoShatter(desc, seed) {
    const point = visualPoint(desc);
    if (!point) return;
    const r = Math.max(16, Math.min(54, desc.radius || 40));
    pushRing(point.x, point.y, Math.round(r * 0.45), r * 1.25, PALETTES.frost.hot, 0.34, 2);
    pushPlus(point.x, point.y, 4, PALETTES.frost.core, '#ffffff', 0.22);
    burst(point.x, point.y, 8, 72, 16, false, PALETTES.frost.hot, 0.32, seed, 2);
    spawnFrostShards(point.x, point.y, 6, seed + 277);
  }

  function spawn(desc, index) {
    const seed = nextSeed(desc, index);
    switch (desc.type) {
      case 'shot': spawnShot(desc, seed); break;
      case 'hit': spawnHit(desc, seed); break;
      case 'popup': spawnPopup(desc, seed); break;
      case 'skill_cast': spawnSkillCast(desc, seed); break;
      case 'kill': spawnKill(desc, seed); break;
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
      case 'cloud_spawn': spawnCloudSpawn(desc); break;
      case 'knockback': spawnKnockback(desc); break;
      case 'napalm_blast': spawnNapalmBlast(desc, seed); break;
      case 'armored_car': spawnArmoredCar(desc, seed); break;
      case 'cryo_barrage': spawnCryoBarrage(desc, seed); break;
      case 'orbital_beam': spawnOrbitalBeam(desc, seed); break;
      case 'em_strike': spawnEmStrike(desc, seed); break;
      case 'wall_immune': spawnWallImmune(desc, seed); break;
      case 'bullet_split': spawnBulletSplit(desc, seed); break;
      case 'cryo_shatter': spawnCryoShatter(desc, seed); break;
      default: break;
    }
  }

  function trimAll() {
    if (particles.length > MAX_PARTICLES) particles.splice(0, particles.length - MAX_PARTICLES);
    if (floaters.length > MAX_FLOATERS) floaters.splice(0, floaters.length - MAX_FLOATERS);
    if (rings.length > MAX_RINGS) rings.splice(0, rings.length - MAX_RINGS);
  }

  function ingest(events) {
    const batch = collectFeedback(events);
    for (let i = 0; i < batch.length; i++) spawn(batch[i], i);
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
    } else if (particle.kind === 'orbit') {
      particle.angle += particle.spin * dt;
      particle.radius = Math.max(0, particle.radius + particle.radial * dt);
      particle.x = particle.cx + Math.cos(particle.angle) * particle.radius;
      particle.y = particle.cy + Math.sin(particle.angle) * particle.radius * 0.72;
    }
  }

  function driftedOut(particle) {
    if (particle.kind !== 'spark' && particle.kind !== 'mote' && particle.kind !== 'orbit' && particle.kind !== 'smoke' && particle.kind !== 'shard') return false;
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
      floater.y += floater.vy * dt;
      floater.z = (floater.z ?? 18) + (floater.vz ?? 34) * dt;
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
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (particles.length + floaters.length + rings.length === 0) return;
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
      ctx.save();
      withAdditive(ctx, () => {
        const g = ctx.createRadialGradient(p.sx, p.sy, 0.5, p.sx, p.sy, r * 1.45);
        g.addColorStop(0, rgba(particle.core || '#ffffff', alpha));
        g.addColorStop(0.48, rgba(particle.color, alpha * 0.75));
        g.addColorStop(1, rgba(particle.edge || particle.color, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r * 1.45, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = particle.color;
        ctx.lineWidth = Math.max(1.1, 2.0 * p.scale);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.restore();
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
      ctx.translate(p.sx, p.sy);
      withAdditive(ctx, () => {
        // Additive lens flare bloom
        const fl = ctx.createRadialGradient(0, 0, 1, 0, 0, 18 * sc);
        fl.addColorStop(0, `rgba(255, 255, 232, ${(0.95 * alpha).toFixed(3)})`);
        fl.addColorStop(0.4, `rgba(255, 224, 96, ${(0.62 * alpha).toFixed(3)})`);
        fl.addColorStop(1, 'rgba(255, 168, 42, 0)');
        ctx.fillStyle = fl;
        ctx.beginPath();
        ctx.arc(0, 0, 18 * sc, 0, Math.PI * 2);
        ctx.fill();

        // Sharp 8-point cyber-starburst
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = (i % 2 === 0 ? (i % 4 === 0 ? 15 : 11) : 3.6) * sc;
          const a = (i * Math.PI) / 4;
          if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = '#ffe56a';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1.5, 3.6 * sc), 0, Math.PI * 2);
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
        ctx.arc(0, 0, Math.max(1.2, inner * 0.68), 0, Math.PI * 2);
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
      withAdditive(ctx, () => {
        ctx.globalAlpha = alpha;
        const r = (particle.heavy ? 9.5 : 6.5) * sc;
        const g = ctx.createRadialGradient(p.sx, p.sy, 1, p.sx, p.sy, r * 1.6);
        g.addColorStop(0, '#fff2dd');
        g.addColorStop(0.45, '#ff4834');
        g.addColorStop(1, 'rgba(255, 48, 32, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r * 1.6, 0, Math.PI * 2);
        ctx.fill();
      });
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
        ctx.lineWidth = Math.max(1.2, 2.2 * p.scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.sx - a, p.sy); ctx.lineTo(p.sx + a, p.sy);
        ctx.moveTo(p.sx, p.sy - a); ctx.lineTo(p.sx, p.sy + a);
        ctx.stroke();
        ctx.fillStyle = core || '#ffffff';
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, Math.max(1.0, 1.6 * p.scale), 0, Math.PI * 2);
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
      ctx.save();
      withAdditive(ctx, () => {
        // Velocity-stretched glowing spark trail for 3D bouncing sparks!
        if (particle.kind === 'spark' && Number.isFinite(particle.px) && Number.isFinite(particle.py)) {
          const prev = projectPoint(particle.px, particle.py, particle.pz ?? z);
          const dx = p.sx - prev.sx;
          const dy = p.sy - prev.sy;
          if (dx * dx + dy * dy > 1.2) {
            ctx.globalAlpha = alpha * 0.78;
            ctx.strokeStyle = particle.color;
            ctx.lineCap = 'round';
            ctx.lineWidth = Math.max(1.0, size * 0.78 * sc);
            ctx.beginPath();
            ctx.moveTo(prev.sx - dx * 0.85, prev.sy - dy * 0.85);
            ctx.lineTo(p.sx, p.sy);
            ctx.stroke();
          }
          // Subtle wet-asphalt reflection glint when bouncing close to the street!
          if (z < 12) {
            const gnd = projectPoint(particle.x, particle.y, 0);
            ctx.globalAlpha = alpha * (1 - z / 12) * 0.42;
            ctx.fillStyle = particle.color;
            ctx.beginPath();
            drawEllipse(ctx, gnd.sx, gnd.sy + 1.5 * sc, Math.max(1.2, size * 1.1 * sc), Math.max(0.6, size * 0.45 * sc));
            ctx.fill();
          }
        }
        ctx.globalAlpha = alpha;
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, Math.max(0.9, size * 0.72 * sc), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, Math.max(0.5, size * 0.34 * sc), 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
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
    ctx.save();
    const g = ctx.createRadialGradient(p.sx, p.sy, r * 0.15, p.sx, p.sy, r);
    g.addColorStop(0, rgba(particle.color, alpha * 0.36));
    g.addColorStop(1, rgba(particle.color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawSplatter(ctx, particle, alpha) {
    if (alpha < 0.02 || !isRich(ctx)) return;
    const sp = projectSpan(particle.x, particle.y, particle.radius, particle.radius, 0);
    ctx.save();
    ctx.globalAlpha = alpha * 0.62;
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    drawEllipse(ctx, sp.sx, sp.sy, sp.rx, sp.ry);
    ctx.fill();
    ctx.restore();
  }

  function drawShard(ctx, particle, alpha) {
    if (alpha < 0.02 || !isRich(ctx)) return;
    const p = projectPoint(particle.x, particle.y, particle.z ?? 12);
    const sz = Math.max(1.5, particle.size * p.scale);
    ctx.save();
    ctx.translate(p.sx, p.sy);
    ctx.rotate(particle.angle);
    withAdditive(ctx, () => {
      ctx.globalAlpha = alpha * 0.92;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.moveTo(0, -sz);
      ctx.lineTo(sz * 0.55, 0);
      ctx.lineTo(0, sz);
      ctx.lineTo(-sz * 0.55, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -sz * 0.65);
      ctx.lineTo(sz * 0.25, 0);
      ctx.lineTo(0, sz * 0.35);
      ctx.closePath();
      ctx.fill();
    });
    ctx.restore();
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
        ctx.lineWidth = 5.4;
        ctx.stroke();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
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
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      for (let i = 0; i < count; i++) {
        ctx.fillRect(cursor, p.sy, w, w);
        cursor += w + gap;
      }
      ctx.restore();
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
      ctx.save();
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
      ctx.restore();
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
      ctx.save();
      withAdditive(ctx, () => {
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
      });
      ctx.restore();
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
      const style = POPUP_STYLES[floater.popupTag];
      if (!style) return floater.popupTag.toUpperCase();
      return lang === 'zh' ? style.zh : style.en;
    }
    const base = formatDamageNumber(floater.amount, lang);
    if (!base) return '';
    if (floater.channel === 'heal' || floater.channel === 'energy') return `+${base}`;
    if (floater.crit) return `${base}!`;
    return base;
  }

  function drawCyberText(ctx, text, sx, sy, color, scale, alpha, pop, floater, depthScale) {
    if (!text || alpha < 0.02) return;
    const isPopup = Boolean(floater.isPopup);
    const isCritNum = Boolean(floater.crit);
    const popupStyle = isPopup ? POPUP_STYLES[floater.popupTag] : null;
    const hasBadge = Boolean(popupStyle && popupStyle.badge);

    const basePx = isPopup
      ? (scale >= 2.8 ? 14 : scale >= 2.3 ? 12 : 10.5)
      : (scale >= 2.8 ? 14.5 : scale >= 2.3 ? 12 : scale <= 1.7 ? 9 : 10.5);
    const fontSize = Math.max(8, Math.round(basePx * pop * clamp(0.78 + 0.30 * depthScale, 0.78, 1.16)));

    ctx.save();
    ctx.globalAlpha = alpha;
    const slant = (isCritNum || isPopup) ? 'italic ' : '';
    ctx.font = `${slant}900 ${fontSize}px "Orbitron", "Rajdhani", -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    // High-priority Cyberpunk HUD chamfered pill badge behind major callouts (INSTAKILL!, BREAK!, ENRAGE!, BLOCK!)
    if (hasBadge) {
      const tw = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : text.length * fontSize * 0.65;
      const padX = 8;
      const bw = tw + padX * 2;
      const bh = fontSize + 7;
      chamferRect(ctx, sx - bw * 0.5, sy - bh * 0.5, bw, bh, 4);
      ctx.fillStyle = 'rgba(7, 11, 18, 0.82)';
      ctx.fill();
      ctx.strokeStyle = rgba(color, 0.9);
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    // Subtle additive neon bloom underlay (fast — zero shadowBlur cost!)
    if (isCritNum || isPopup || floater.isPercentHp) {
      withAdditive(ctx, () => {
        ctx.globalAlpha = alpha * 0.42;
        ctx.lineWidth = scale >= 2.5 ? 6.0 : 4.2;
        ctx.strokeStyle = color;
        ctx.strokeText(text, sx, sy);
      });
      ctx.globalAlpha = alpha;
    }

    // Sharp beveled dark drop-offset for 3D legibility over explosions
    ctx.lineWidth = scale >= 2.5 ? 3.8 : 2.8;
    ctx.strokeStyle = '#070b12';
    ctx.strokeText(text, sx + 0.7, sy + 1.2);

    // Crisp outer ink outline
    ctx.strokeStyle = '#0d131c';
    ctx.strokeText(text, sx, sy);

    // Primary neon-beveled fill
    ctx.fillStyle = color;
    ctx.fillText(text, sx, sy);

    // Subtle white specular top glint on CRIT / %HP / big popups
    if (isCritNum || floater.isPercentHp || hasBadge) {
      ctx.globalAlpha = alpha * 0.38;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, sx, sy - 0.6);
    }

    // CRIT angled cyber-brackets flanking the number
    if (isCritNum && !isPopup) {
      const tw = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : text.length * fontSize * 0.62;
      const bx = tw * 0.5 + 4;
      const bh = fontSize * 0.42;
      ctx.globalAlpha = alpha * 0.88;
      ctx.strokeStyle = '#fff4a8';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sx - bx + 2, sy - bh); ctx.lineTo(sx - bx - 1.5, sy); ctx.lineTo(sx - bx + 2, sy + bh);
      ctx.moveTo(sx + bx - 2, sy - bh); ctx.lineTo(sx + bx + 1.5, sy); ctx.lineTo(sx + bx - 2, sy + bh);
      ctx.stroke();
    }

    ctx.restore();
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

  function drawFloater(ctx, floater, reduced, lang) {
    const alpha = fade(floater);
    const text = floaterDisplayText(floater, lang);
    if (!text || alpha < 0.02) return;

    const rich = isRich(ctx) && typeof ctx.fillText === 'function' && typeof ctx.strokeText === 'function';
    if (rich) {
      const wx = reduced ? floater.originX : floater.x;
      const wy = reduced ? floater.originY : floater.anchorY;
      const wz = reduced ? (floater.originZ ?? 20) : (floater.z ?? 20);
      const p = projectPoint(wx, wy, wz);
      const sx = clamp(p.sx, 20, ARENA.width - 20);
      const sy = clamp(p.sy, 18, ARENA.height - 16);
      const age = floater.maxLife > 0 ? 1 - floater.life / floater.maxLife : 1;
      const pop = reduced ? 1 : (age < 0.16 ? 1 + (1 - age / 0.16) * (floater.crit || floater.isPopup ? 0.42 : 0.30) : 1);

      drawCyberText(ctx, text, sx, sy, floater.color, floater.scale, alpha, pop, floater, p.scale);

      if (floater.execute === true) {
        // Sleek glowing crimson holographic execute diamond/chevron marker above number!
        ctx.save();
        ctx.globalAlpha = alpha;
        withAdditive(ctx, () => {
          const exY = sy - 11;
          ctx.fillStyle = '#ff3a32';
          ctx.beginPath();
          ctx.moveTo(sx, exY - 4);
          ctx.lineTo(sx + 4.5, exY);
          ctx.lineTo(sx, exY + 3.5);
          ctx.lineTo(sx - 4.5, exY);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#fff0d4';
          ctx.beginPath();
          ctx.arc(sx, exY, 1.3, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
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

  function drawParticle(ctx, particle, reduced, rich) {
    if (particle.richOnly && !rich) return;
    if (reduced && (particle.motionOnly || REDUCED_TRAILS.has(particle.kind))) {
      if (particle.markWhenReduced) drawReducedMark(ctx, particle, fade(particle));
      return;
    }
    const alpha = fade(particle);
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

  function draw(ctx, options) {
    if (!ctx || typeof ctx.save !== 'function' || typeof ctx.fillRect !== 'function') return;
    const rich = isRich(ctx);
    const reduced = Boolean(options && options.reducedMotion);
    const lang = options?.lang === 'zh' || options?.language === 'zh' ? 'zh'
      : (options?.lang === 'en' || options?.language === 'en' ? 'en' : currentLang);
    ctx.save();
    try {
      try { ctx.imageSmoothingEnabled = true; } catch { /* partial mock contexts */ }
      for (let i = 0; i < rings.length; i++) {
        const ring = rings[i];
        const veil = Number.isFinite(ring.veil) ? ring.veil : 0.95;
        drawPixelRing(ctx, ring.x, ring.y, reduced ? ring.r0 : ring.r, ring.color, fade(ring) * veil, ring.weight);
      }
      for (let i = 0; i < particles.length; i++) drawParticle(ctx, particles[i], reduced, rich);
      for (let i = 0; i < floaters.length; i++) drawFloater(ctx, floaters[i], reduced, lang);
    } finally {
      ctx.restore();
    }
  }

  function clear() {
    particles.length = 0;
    floaters.length = 0;
    rings.length = 0;
  }

  return { ingest, update, draw, clear, setLanguage };
}
