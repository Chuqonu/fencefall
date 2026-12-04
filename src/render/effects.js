/**
 * Fencefall — Combat Feedback VFX, Damage Numbers, Text Popups, Hazards & Transient Effects.
 *
 * Exports:
 *   - describeFeedback(event)
 *   - collectFeedback(events, limits)
 *   - createEffects() -> { ingest(events), update(dt), draw(ctx, options), clear(), setLanguage(lang) }
 *   - drawHazardsGround(ctx, hazards, time, reduced)
 *   - drawHazardsOverhead(ctx, hazards, time, reduced)
 *   - drawRunEffects(ctx, runEffects, time, reduced)
 *
 * Simulation state and gameplay RNG are never mutated.
 */
import { ARENA, clamp, formatCompactNumber, slotGeometry } from '../shared.js';

const MAX_PARTICLES = 320;
const MAX_FLOATERS = 64;
const MAX_RINGS = 36;
const SCAN_LIMIT = 400;
const INK = '#12181e';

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
  instakill: { en: 'INSTAKILL!', zh: '秒杀!', color: '#ff2e52', scale: 3.1, life: 0.92, crit: true },
  teleport: { en: 'WARP', zh: '传送', color: '#d678ff', scale: 2.3, life: 0.78 },
  frozen: { en: 'FROZEN', zh: '冻结', color: '#82f2ff', scale: 2.1, life: 0.70 },
  paralyze: { en: 'SHOCK', zh: '麻痹', color: '#ffe854', scale: 2.1, life: 0.70 },
  shield_break: { en: 'BREAK!', zh: '破盾!', color: '#6eeaff', scale: 2.5, life: 0.80, crit: true },
  resist: { en: 'RESIST', zh: '抵抗', color: '#9ca8b4', scale: 1.75, life: 0.62 },
  weak: { en: 'WEAK!', zh: '弱点!', color: '#ffbf38', scale: 2.25, life: 0.68 },
  heal: { en: 'HEAL', zh: '治疗', color: '#6ef29e', scale: 1.9, life: 0.66 },
  wall_immune: { en: 'BLOCK', zh: '防线免疫', color: '#84f4ff', scale: 2.4, life: 0.78 },
  deflect: { en: 'DEFLECT!', zh: '偏折!', color: '#ffd45c', scale: 2.4, life: 0.76 },
  enrage: { en: 'ENRAGE!', zh: '狂暴!', color: '#ff4232', scale: 2.7, life: 0.86, crit: true },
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
const REDUCED_TRAILS = new Set(['spark', 'mote', 'orbit', 'arc', 'streak', 'needle', 'jump', 'burst']);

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
  return Boolean(ctx && typeof ctx.beginPath === 'function' && typeof ctx.arc === 'function' && typeof ctx.stroke === 'function');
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
// #13 GROUND & OVERHEAD HAZARDS RENDERING (`run.hazards`)
// =========================================================================

function hazardRatio(h) {
  const t = finite(h.timer) ?? finite(h.remaining) ?? 1;
  const m = finite(h.maxTimer) ?? finite(h.duration) ?? Math.max(t, 1);
  return m > 0 ? clamp(t / m, 0, 1) : 1;
}

function drawFirePool(ctx, x, y, r, fadeAmt, evolved, time, reduced, seed) {
  const flicker = reduced ? 0.9 : (0.82 + 0.18 * Math.sin(time * 13 + seed));
  const pool = ctx.createRadialGradient(x, y, r * 0.08, x, y, r);
  if (evolved) {
    // Sulfur Flame / evolved super-burn
    pool.addColorStop(0, `rgba(255, 240, 148, ${(0.52 * fadeAmt * flicker).toFixed(3)})`);
    pool.addColorStop(0.42, `rgba(255, 112, 34, ${(0.40 * fadeAmt * flicker).toFixed(3)})`);
    pool.addColorStop(0.76, `rgba(196, 44, 128, ${(0.26 * fadeAmt).toFixed(3)})`);
    pool.addColorStop(1, 'rgba(150, 20, 40, 0)');
  } else {
    pool.addColorStop(0, `rgba(255, 224, 96, ${(0.46 * fadeAmt * flicker).toFixed(3)})`);
    pool.addColorStop(0.5, `rgba(255, 98, 24, ${(0.36 * fadeAmt * flicker).toFixed(3)})`);
    pool.addColorStop(0.86, `rgba(196, 36, 14, ${(0.22 * fadeAmt).toFixed(3)})`);
    pool.addColorStop(1, 'rgba(180, 24, 10, 0)');
  }
  ctx.fillStyle = pool;
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.84, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = evolved ? `rgba(255, 194, 92, ${(0.72 * fadeAmt).toFixed(3)})` : `rgba(255, 166, 62, ${(0.62 * fadeAmt).toFixed(3)})`;
  ctx.lineWidth = 1.6;
  ctx.setLineDash?.([6, 4]);
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.96, r * 0.8, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash?.([]);

  const flames = Math.min(12, Math.max(5, Math.round(r / 6)));
  for (let k = 0; k < flames; k++) {
    const h = mix(seed + k * 37);
    const ang = ((h & 255) / 255) * Math.PI * 2;
    const dist = (((h >>> 8) & 255) / 255) * (r * 0.72);
    const fx = x + Math.cos(ang) * dist;
    const fy = y + Math.sin(ang) * dist * 0.78;
    const sway = reduced ? 0 : Math.sin(time * 12 + k * 1.7) * 2.2;
    const fh = (8 + (h % 6)) * (reduced ? 0.9 : 0.8 + 0.28 * Math.sin(time * 15 + k * 2.3));
    const fw = 4.2 + (h % 3);

    ctx.globalAlpha = 0.84 * fadeAmt;
    ctx.fillStyle = evolved && k % 3 === 0 ? '#e642a8' : '#ff5418';
    ctx.beginPath();
    ctx.moveTo(fx - fw, fy);
    ctx.quadraticCurveTo(fx - fw * 0.8, fy - fh * 0.65, fx + sway, fy - fh);
    ctx.quadraticCurveTo(fx + fw * 0.8, fy - fh * 0.65, fx + fw, fy);
    ctx.quadraticCurveTo(fx, fy + 2.5, fx - fw, fy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffe568';
    ctx.beginPath();
    ctx.moveTo(fx - fw * 0.45, fy - 0.5);
    ctx.quadraticCurveTo(fx - fw * 0.3, fy - fh * 0.42, fx + sway * 0.6, fy - fh * 0.62);
    ctx.quadraticCurveTo(fx + fw * 0.3, fy - fh * 0.42, fx + fw * 0.45, fy - 0.5);
    ctx.closePath();
    ctx.fill();
  }
}

function drawIceStormZone(ctx, x, y, r, fadeAmt, evolved, time, reduced, seed) {
  // Translucent blizzard ground sheet
  const bg = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
  bg.addColorStop(0, `rgba(202, 248, 255, ${(0.42 * fadeAmt).toFixed(3)})`);
  bg.addColorStop(0.55, `rgba(78, 184, 255, ${(0.28 * fadeAmt).toFixed(3)})`);
  bg.addColorStop(1, 'rgba(34, 124, 200, 0)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.86, 0, 0, Math.PI * 2);
  ctx.fill();

  // Spinning frosted snow perimeter
  const spin = reduced ? 0 : time * 2.8;
  ctx.strokeStyle = `rgba(170, 242, 255, ${(0.76 * fadeAmt).toFixed(3)})`;
  ctx.lineWidth = evolved ? 2.4 : 1.6;
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.94, r * 0.80, 0, spin, spin + Math.PI * 1.45);
  ctx.stroke();

  // Swirling blizzard wind arcs & falling snowflakes inside zone
  ctx.strokeStyle = `rgba(232, 252, 255, ${(0.62 * fadeAmt).toFixed(3)})`;
  ctx.lineWidth = 1.4;
  for (let k = 0; k < 3; k++) {
    const a = spin * 1.5 + (k * Math.PI * 2) / 3;
    const sr = r * (0.35 + k * 0.22);
    ctx.beginPath();
    ctx.ellipse(x, y, sr, sr * 0.75, 0, a, a + 1.4);
    ctx.stroke();
  }

  ctx.fillStyle = `rgba(240, 252, 255, ${(0.88 * fadeAmt).toFixed(3)})`;
  const flakes = Math.min(14, Math.max(6, Math.round(r / 5)));
  for (let k = 0; k < flakes; k++) {
    const h = mix(seed + k * 29);
    const a = ((h & 255) / 255) * Math.PI * 2 + spin * (k % 2 === 0 ? 1 : 0.6);
    const d = (((h >>> 8) & 255) / 255) * r * 0.82;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, 1.8 + (h % 2) * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawElectroField(ctx, x, y, r, fadeAmt, time, reduced, seed) {
  const pulse = reduced ? 0.85 : 0.68 + 0.32 * Math.sin(time * 22 + seed);
  const bg = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
  bg.addColorStop(0, `rgba(255, 240, 120, ${(0.32 * fadeAmt * pulse).toFixed(3)})`);
  bg.addColorStop(0.55, `rgba(88, 186, 255, ${(0.24 * fadeAmt).toFixed(3)})`);
  bg.addColorStop(1, 'rgba(60, 130, 255, 0)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.84, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = `rgba(255, 232, 86, ${(0.82 * fadeAmt * pulse).toFixed(3)})`;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.94, r * 0.78, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Snapping interior lightning arcs
  ctx.strokeStyle = `rgba(176, 244, 255, ${(0.85 * fadeAmt).toFixed(3)})`;
  ctx.lineWidth = 1.4;
  for (let k = 0; k < 3; k++) {
    const a1 = time * 4 + k * 2.1 + seed;
    const a2 = a1 + 2.4;
    const x1 = x + Math.cos(a1) * r * 0.72;
    const y1 = y + Math.sin(a1) * r * 0.60;
    const x2 = x + Math.cos(a2) * r * 0.72;
    const y2 = y + Math.sin(a2) * r * 0.60;
    const mx = (x1 + x2) / 2 + Math.sin(time * 32 + k) * 7;
    const my = (y1 + y2) / 2 + Math.cos(time * 28 + k) * 5;
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(mx, my); ctx.lineTo(x2, y2);
    ctx.stroke();
  }
}

function drawVehicleHazard(ctx, h, time, reduced) {
  const cx = h.x;
  const cy = h.y;
  const kind = h.kind;
  const isTrain = kind === 'scorched_train';
  const isTank = kind === 'heavy_tank';
  const hw = clamp((finite(h.width) || (isTank ? 56 : isTrain ? 52 : 46)) * 0.5, 18, 34);
  const len = isTrain ? 58 : isTank ? 44 : 36;
  const treadShift = reduced ? 0 : (time * 52) % 6;

  // Fiery Scorched Train wake trail behind vehicle!
  if (isTrain || h.evolved) {
    const wake = ctx.createLinearGradient(cx, cy + len * 0.4, cx, cy + len + 42);
    wake.addColorStop(0, 'rgba(255, 118, 34, 0.58)');
    wake.addColorStop(0.5, 'rgba(255, 62, 18, 0.28)');
    wake.addColorStop(1, 'rgba(200, 32, 12, 0)');
    ctx.fillStyle = wake;
    ctx.fillRect(cx - hw * 0.85, cy + len * 0.4, hw * 1.7, 54);
  }

  // Twin headlight cones
  for (const side of [-1, 1]) {
    const lx = cx + side * (hw - 7);
    const cone = ctx.createLinearGradient(lx, cy - len * 0.5, lx, cy - len * 0.5 - 46);
    cone.addColorStop(0, isTrain ? 'rgba(255, 182, 92, 0.44)' : 'rgba(255, 242, 162, 0.36)');
    cone.addColorStop(1, 'rgba(255, 242, 162, 0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(lx - 3, cy - len * 0.5);
    ctx.lineTo(lx - 12, cy - len * 0.5 - 46);
    ctx.lineTo(lx + 12, cy - len * 0.5 - 46);
    ctx.lineTo(lx + 3, cy - len * 0.5);
    ctx.closePath();
    ctx.fill();
  }

  // Contact shadow
  ctx.fillStyle = 'rgba(6, 10, 14, 0.48)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 4, hw + 4, len * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();

  // Armored tracks / treads
  for (const side of [-1, 1]) {
    const tx = side < 0 ? cx - hw : cx + hw - 7;
    rRect(ctx, tx, cy - len * 0.42, 7, len * 0.88, 2.6);
    ctx.fillStyle = '#182026';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.7;
    ctx.stroke();
    ctx.fillStyle = isTrain ? '#ff7c32' : '#5a6b75';
    for (let ty = -len * 0.36 + treadShift; ty < len * 0.42; ty += 6) {
      ctx.fillRect(tx + 1.2, cy + ty, 4.5, 2.2);
    }
  }

  // Main chassis
  const bw = (hw - 5) * 2;
  const bx = cx - bw / 2;
  const bodyGrad = ctx.createLinearGradient(bx, cy - len * 0.45, bx + bw, cy + len * 0.45);
  if (isTrain) {
    bodyGrad.addColorStop(0, '#c84228');
    bodyGrad.addColorStop(0.5, '#6e201a');
    bodyGrad.addColorStop(1, '#2c1012');
  } else if (isTank) {
    bodyGrad.addColorStop(0, '#7c8e6e');
    bodyGrad.addColorStop(0.5, '#4b5c42');
    bodyGrad.addColorStop(1, '#243020');
  } else {
    bodyGrad.addColorStop(0, '#627c8e');
    bodyGrad.addColorStop(0.5, '#3b505e');
    bodyGrad.addColorStop(1, '#22313b');
  }
  rRect(ctx, bx, cy - len * 0.46, bw, len * 0.94, 5.5);
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.1;
  ctx.stroke();

  if (isTank) {
    // Heavy Battle Tank rotating turret + long main cannon barrel!
    ctx.fillStyle = '#3a4a34';
    ctx.beginPath();
    ctx.arc(cx, cy + 2, bw * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    rRect(ctx, cx - 3.2, cy - len * 0.85, 6.4, len * 0.82, 2);
    ctx.fillStyle = '#5c6e54';
    ctx.fill();
    ctx.stroke();
  } else {
    // Armored Windshield
    const winGrad = ctx.createLinearGradient(bx + 4, cy - 6, bx + bw - 4, cy + 2);
    winGrad.addColorStop(0, isTrain ? '#ffdc68' : '#a6f8ff');
    winGrad.addColorStop(1, isTrain ? '#c84414' : '#186684');
    rRect(ctx, bx + 3.5, cy - 6, bw - 7, 7, 2.4);
    ctx.fillStyle = winGrad;
    ctx.fill();
    ctx.stroke();
  }

  // Front V-shaped steel ram-plow / blazing cowcatcher
  ctx.beginPath();
  ctx.moveTo(cx, cy - len * 0.68);
  ctx.lineTo(cx + hw + 4, cy - len * 0.46);
  ctx.lineTo(cx + hw + 2, cy - len * 0.32);
  ctx.lineTo(cx, cy - len * 0.44);
  ctx.lineTo(cx - hw - 2, cy - len * 0.32);
  ctx.lineTo(cx - hw - 4, cy - len * 0.46);
  ctx.closePath();
  ctx.fillStyle = isTrain ? '#ff9634' : '#b8ccd8';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.0;
  ctx.stroke();
}

const GROUND_HAZARD_KINDS = new Set([
  'fuel_fire', 'thermo_fire', 'ice_storm', 'electro_field',
  'wall_fire_moat', 'frag_mine', 'electric_fence', 'airstrike_marker',
  'armored_car', 'heavy_tank', 'scorched_train',
]);

const OVERHEAD_HAZARD_KINDS = new Set([
  'high_energy_ray', 'high_energy_wave', 'guided_laser',
  'cyclone', 'fire_cyclone', 'frost_cyclone',
  'airstrike_blast', 'nuke_blast', 'drone', 'repair_drone',
]);

/**
 * Renders ground-level hazards (`run.hazards`) underneath ground enemies.
 */
export function drawHazardsGround(ctx, hazards, time = 0, reduced = false) {
  if (!ctx || !Array.isArray(hazards) || hazards.length === 0) return;
  const rich = isRich(ctx);
  ctx.save();
  try {
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      if (!h || !GROUND_HAZARD_KINDS.has(h.kind)) continue;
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
        drawFirePool(ctx, x, y, r, fadeAmt, h.evolved === true, time, reduced, seed);
      } else if (h.kind === 'ice_storm') {
        const r = clamp(finite(h.radius) || 64, 16, 150);
        drawIceStormZone(ctx, x, y, r, fadeAmt, h.evolved === true, time, reduced, seed);
      } else if (h.kind === 'electro_field') {
        const r = clamp(finite(h.radius) || 44, 14, 120);
        drawElectroField(ctx, x, y, r, fadeAmt, time, reduced, seed);
      } else if (h.kind === 'wall_fire_moat') {
        // Blazing wall-wide fire moat trench just ahead of FENCE_Y!
        const my = finite(h.y) ?? (ARENA.fenceY - 26);
        const mh = finite(h.height) || 26;
        const flick = reduced ? 0.9 : 0.8 + 0.2 * Math.sin(time * 16);
        const grad = ctx.createLinearGradient(0, my - mh, 0, my + 8);
        grad.addColorStop(0, 'rgba(255, 100, 24, 0)');
        grad.addColorStop(0.55, `rgba(255, 96, 20, ${(0.52 * fadeAmt * flick).toFixed(3)})`);
        grad.addColorStop(1, `rgba(255, 224, 92, ${(0.64 * fadeAmt * flick).toFixed(3)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(16, my - mh, ARENA.width - 32, mh + 8);
        for (let fx = 28; fx < ARENA.width - 28; fx += 18) {
          const fh = 10 + Math.sin(time * 15 + fx) * 4;
          ctx.fillStyle = '#ff5818';
          ctx.beginPath();
          ctx.moveTo(fx - 7, my + 4);
          ctx.quadraticCurveTo(fx, my - fh, fx + 7, my + 4);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#ffe868';
          ctx.beginPath();
          ctx.moveTo(fx - 3.5, my + 4);
          ctx.quadraticCurveTo(fx, my - fh * 0.55, fx + 3.5, my + 4);
          ctx.closePath();
          ctx.fill();
        }
      } else if (h.kind === 'frag_mine') {
        // Metallic proximity mine with blinking red sensor LED & trigger ring
        const trigR = clamp(finite(h.radius) || 34, 14, 80);
        const blink = reduced ? 1 : (Math.sin(time * 10 + seed) > 0 ? 1 : 0.25);
        ctx.strokeStyle = `rgba(255, 92, 64, ${(0.32 * blink).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.setLineDash?.([4, 4]);
        ctx.beginPath();
        ctx.ellipse(x, y, trigR * 0.55, trigR * 0.42, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash?.([]);

        ctx.fillStyle = '#485862';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(x, y, 7.5, 5.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = blink > 0.5 ? '#ff3a28' : '#781814';
        ctx.beginPath();
        ctx.arc(x, y - 1, 2.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (h.kind === 'electric_fence') {
        const ey = finite(h.y) ?? (ARENA.fenceY - 18);
        const spark = reduced ? 0.85 : 0.65 + 0.35 * Math.sin(time * 26);
        ctx.strokeStyle = `rgba(116, 236, 255, ${(0.88 * spark).toFixed(3)})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(12, ey);
        for (let ex = 24; ex <= ARENA.width - 12; ex += 14) {
          ctx.lineTo(ex, ey + (reduced ? 0 : Math.sin(time * 38 + ex) * 3.2));
        }
        ctx.stroke();
        ctx.strokeStyle = '#fff27a';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      } else if (h.kind === 'airstrike_marker') {
        // Pulsing tactical target reticle countdown zone
        const r = clamp(finite(h.radius) || 64, 20, 120);
        const ratio = hazardRatio(h);
        const pulse = reduced ? 0.85 : 0.68 + 0.32 * Math.sin(time * 16);
        ctx.fillStyle = `rgba(255, 62, 34, ${(0.18 * pulse).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(255, 92, 48, ${(0.85 * pulse).toFixed(3)})`;
        ctx.lineWidth = 2.0;
        ctx.setLineDash?.([7, 4]);
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.85, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash?.([]);

        // Shrinking inner impact ring
        const innerR = Math.max(4, r * ratio);
        ctx.strokeStyle = '#ffe862';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(x, y, innerR, innerR * 0.85, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (h.kind === 'armored_car' || h.kind === 'heavy_tank' || h.kind === 'scorched_train') {
        drawVehicleHazard(ctx, h, time, reduced);
      }
      ctx.restore();
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Renders overhead hazards (`run.hazards`) above enemies & projectiles:
 * High-Energy Ray/Wave, Guided Laser, Cyclones (Wind/Fire/Frost), Drones, Repair Drones, Airstrike/Nuke Blasts.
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

      if (!rich) {
        const r = finite(h.radius) || finite(h.width) || 24;
        ctx.fillStyle = h.kind.includes('laser') ? '#d26bff' : h.kind.includes('ray') ? '#52f0c8' : '#63e2a0';
        ctx.fillRect?.(Math.round(x - r / 2), Math.round(y - r / 2), Math.round(r), Math.round(r));
        continue;
      }

      ctx.save();
      if (h.kind === 'high_energy_ray' || h.kind === 'high_energy_wave') {
        // Sweeping Vertical / Wide Prism Laser Beam!
        const isWave = h.kind === 'high_energy_wave' || h.evolved === true;
        const w = clamp(finite(h.width) || (isWave ? 56 : 26), 14, ARENA.width) * (0.55 + 0.45 * fadeAmt);
        const pulse = reduced ? 1 : (0.86 + 0.14 * Math.sin(time * 42 + i));
        const half = Math.min(ARENA.width * 0.56, w * (isWave ? 0.54 : 0.72) * pulse);
        const yA = finite(h.y);
        const yB = finite(h.ty);
        let topY = yA != null && yB != null ? Math.min(yA, yB) : 0;
        let botY = yA != null && yB != null ? Math.max(yA, yB) : (yB ?? yA ?? (ARENA.fenceY - 6));
        if (botY - topY < 8) {
          topY = 0;
          botY = ARENA.fenceY - 6;
        }

        const colGrad = ctx.createLinearGradient(x - half, 0, x + half, 0);
        colGrad.addColorStop(0, 'rgba(60, 238, 200, 0)');
        colGrad.addColorStop(0.22, isWave ? `rgba(116, 232, 255, ${(0.52 * fadeAmt).toFixed(3)})` : `rgba(82, 240, 200, ${(0.45 * fadeAmt).toFixed(3)})`);
        colGrad.addColorStop(0.42, `rgba(196, 255, 242, ${(0.86 * fadeAmt).toFixed(3)})`);
        colGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(0.98 * fadeAmt).toFixed(3)})`);
        colGrad.addColorStop(0.58, `rgba(196, 255, 242, ${(0.86 * fadeAmt).toFixed(3)})`);
        colGrad.addColorStop(0.78, isWave ? `rgba(116, 232, 255, ${(0.52 * fadeAmt).toFixed(3)})` : `rgba(82, 240, 200, ${(0.45 * fadeAmt).toFixed(3)})`);
        colGrad.addColorStop(1, 'rgba(60, 238, 200, 0)');
        ctx.fillStyle = colGrad;
        ctx.fillRect(x - half, topY, half * 2, botY - topY);

        if (!reduced) {
          const scan = (time * 460 + i * 71) % 68;
          ctx.strokeStyle = `rgba(232, 255, 250, ${(0.76 * fadeAmt).toFixed(3)})`;
          ctx.lineWidth = 2.0;
          for (let sy = topY + scan; sy < botY; sy += 68) {
            ctx.beginPath();
            ctx.ellipse(x, sy, half * 0.65, 4.5, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        // Impact plasma flare
        const flare = ctx.createRadialGradient(x, botY - 2, 2, x, botY - 2, Math.min(ARENA.width * 0.55, half * 1.15));
        flare.addColorStop(0, `rgba(255, 255, 255, ${(0.95 * fadeAmt).toFixed(3)})`);
        flare.addColorStop(0.45, `rgba(92, 244, 212, ${(0.65 * fadeAmt).toFixed(3)})`);
        flare.addColorStop(1, 'rgba(56, 216, 200, 0)');
        ctx.fillStyle = flare;
        ctx.beginPath();
        ctx.ellipse(x, botY - 2, Math.min(ARENA.width * 0.55, half * 1.15), 11, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (h.kind === 'guided_laser') {
        // Orbital lock-on reticle + continuous piercing violet-magenta beam!
        const tx = finite(h.tx) ?? x;
        const ty = finite(h.ty) ?? y;
        const r = clamp(finite(h.radius) || 20, 12, 46);
        const pulse = reduced ? 1 : 0.85 + 0.15 * Math.sin(time * 32);

        // Orbital beam shaft from sky down to locked target
        const bw = (h.evolved ? 16 : 11) * pulse;
        const bGrad = ctx.createLinearGradient(tx - bw, 0, tx + bw, 0);
        bGrad.addColorStop(0, 'rgba(210, 107, 255, 0)');
        bGrad.addColorStop(0.32, `rgba(210, 107, 255, ${(0.65 * fadeAmt).toFixed(3)})`);
        bGrad.addColorStop(0.5, `rgba(255, 240, 255, ${(0.98 * fadeAmt).toFixed(3)})`);
        bGrad.addColorStop(0.68, `rgba(210, 107, 255, ${(0.65 * fadeAmt).toFixed(3)})`);
        bGrad.addColorStop(1, 'rgba(210, 107, 255, 0)');
        ctx.fillStyle = bGrad;
        ctx.fillRect(tx - bw, 0, bw * 2, ty + 4);

        // Orbital Lock-On Rotating Reticle around target
        const spin = reduced ? 0 : time * 3.8;
        ctx.strokeStyle = `rgba(232, 134, 255, ${(0.92 * fadeAmt).toFixed(3)})`;
        ctx.lineWidth = 2.0;
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(spin);
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2 + 0.25;
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.85, a, a + 1.0);
          ctx.stroke();
        }
        ctx.restore();

        // Blinding focal point burn
        const burn = ctx.createRadialGradient(tx, ty, 1, tx, ty, r);
        burn.addColorStop(0, `rgba(255, 255, 255, ${(0.95 * fadeAmt).toFixed(3)})`);
        burn.addColorStop(0.45, `rgba(224, 118, 255, ${(0.62 * fadeAmt).toFixed(3)})`);
        burn.addColorStop(1, 'rgba(180, 62, 255, 0)');
        ctx.fillStyle = burn;
        ctx.beginPath();
        ctx.arc(tx, ty, r, 0, Math.PI * 2);
        ctx.fill();
      } else if (h.kind === 'cyclone' || h.kind === 'fire_cyclone' || h.kind === 'frost_cyclone') {
        // Spinning swirling funnel vortex (Wind / Fire Tornado / Frost Cyclone)!
        const r = clamp(finite(h.radius) || 50, 20, 110);
        const isFire = h.kind === 'fire_cyclone';
        const isFrost = h.kind === 'frost_cyclone';
        const spin = reduced ? 0 : time * 7.8;

        const baseCol = isFire ? 'rgba(255, 106, 36, ' : isFrost ? 'rgba(110, 224, 255, ' : 'rgba(99, 226, 160, ';
        const ringCol = isFire ? '#ff8e38' : isFrost ? '#98f2ff' : '#8ef4c4';
        const hiCol = isFire ? '#fff08a' : '#ffffff';

        // Ground suction shadow + glow
        const base = ctx.createRadialGradient(x, y, 4, x, y, r);
        base.addColorStop(0, `${baseCol}${(0.34 * fadeAmt).toFixed(3)})`);
        base.addColorStop(0.7, `${baseCol}${(0.16 * fadeAmt).toFixed(3)})`);
        base.addColorStop(1, `${baseCol}0)`);
        ctx.fillStyle = base;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();

        // Stacked swirling funnel rings rising upward!
        for (let tier = 0; tier < 5; tier++) {
          const frac = tier / 4;
          const ry = y + 4 - tier * 8.5;
          const rx = r * (0.28 + frac * 0.62);
          const a = spin * (tier % 2 === 0 ? 1 : -0.8) + tier * 1.1;
          ctx.strokeStyle = tier % 2 === 0 ? ringCol : hiCol;
          ctx.globalAlpha = (0.85 - frac * 0.25) * fadeAmt;
          ctx.lineWidth = 2.6 - frac * 0.7;
          ctx.beginPath();
          ctx.ellipse(x + Math.sin(spin + tier) * 2.5, ry, rx, rx * 0.34, 0, a, a + Math.PI * 1.35);
          ctx.stroke();
        }

        // Orbiting debris / fire embers / ice shards
        ctx.globalAlpha = 0.9 * fadeAmt;
        for (let k = 0; k < 6; k++) {
          const a = spin * 1.3 + (k * Math.PI * 2) / 6;
          const d = r * (0.45 + (k % 3) * 0.18);
          const px = x + Math.cos(a) * d;
          const py = y - 6 - (k % 3) * 10 + Math.sin(a) * d * 0.32;
          ctx.fillStyle = k % 2 === 0 ? hiCol : ringCol;
          ctx.beginPath();
          ctx.arc(px, py, isFire ? 2.6 : 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (h.kind === 'airstrike_blast' || h.kind === 'nuke_blast') {
        // Massive Airstrike Blast / Tactical Nuke Mushroom Flash!
        const isNuke = h.kind === 'nuke_blast' || h.evolved === true;
        const r = clamp(finite(h.radius) || (isNuke ? 105 : 68), 28, 160);
        const expand = 1 - ratio;
        const curR = r * (0.45 + expand * 0.72);

        // Blinding core + thermal mushroom ring
        const fg = ctx.createRadialGradient(x, y, 2, x, y, curR);
        fg.addColorStop(0, `rgba(255, 255, 240, ${(0.96 * fadeAmt).toFixed(3)})`);
        fg.addColorStop(0.32, isNuke ? `rgba(255, 224, 96, ${(0.88 * fadeAmt).toFixed(3)})` : `rgba(255, 168, 56, ${(0.82 * fadeAmt).toFixed(3)})`);
        fg.addColorStop(0.7, isNuke ? `rgba(255, 72, 24, ${(0.55 * fadeAmt).toFixed(3)})` : `rgba(224, 56, 20, ${(0.45 * fadeAmt).toFixed(3)})`);
        fg.addColorStop(1, 'rgba(180, 20, 12, 0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(x, y, curR, 0, Math.PI * 2);
        ctx.fill();

        // Mushroom cloud cap + radiation shockwave ring on Nuke!
        if (isNuke) {
          ctx.strokeStyle = `rgba(255, 236, 134, ${(0.92 * fadeAmt).toFixed(3)})`;
          ctx.lineWidth = 3.6;
          ctx.beginPath();
          ctx.arc(x, y, curR * 1.12, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = `rgba(255, 118, 38, ${(0.62 * fadeAmt).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(x, y - curR * 0.42, curR * 0.65, curR * 0.34, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (h.kind === 'drone' || h.kind === 'repair_drone') {
        const isRepair = h.kind === 'repair_drone';
        const isFlame = !isRepair && h.evolved === true;
        const bob = reduced ? 0 : Math.sin(time * 9 + i * 2) * 2.5;
        const dy = y - 14 + bob;

        // Ground shadow
        ctx.fillStyle = 'rgba(6, 10, 16, 0.36)';
        ctx.beginPath();
        ctx.ellipse(x, y + 4, 10, 4, 0, 0, Math.PI * 2);
        ctx.fill();

        // Laser Scan Cone / Repair Welding Beam
        const beamGrad = ctx.createLinearGradient(x, dy + 4, x, y + 6);
        if (isRepair) {
          beamGrad.addColorStop(0, 'rgba(110, 255, 162, 0.72)');
          beamGrad.addColorStop(1, 'rgba(110, 255, 162, 0)');
        } else if (isFlame) {
          beamGrad.addColorStop(0, 'rgba(255, 118, 34, 0.62)');
          beamGrad.addColorStop(1, 'rgba(255, 86, 20, 0)');
        } else {
          beamGrad.addColorStop(0, 'rgba(182, 118, 255, 0.52)');
          beamGrad.addColorStop(1, 'rgba(110, 204, 255, 0)');
        }
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(x - 3, dy + 4);
        ctx.lineTo(x + 3, dy + 4);
        ctx.lineTo(x + 15, y + 6);
        ctx.lineTo(x - 15, y + 6);
        ctx.closePath();
        ctx.fill();

        // Quad-rotor drone frame & spinning rotor blurs
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(x - 10, dy - 5); ctx.lineTo(x + 10, dy + 5);
        ctx.moveTo(x + 10, dy - 5); ctx.lineTo(x - 10, dy + 5);
        ctx.stroke();

        for (const [rx, ry] of [[-10, -5], [10, -5], [-10, 5], [10, 5]]) {
          ctx.fillStyle = 'rgba(216, 246, 255, 0.45)';
          ctx.beginPath();
          ctx.ellipse(x + rx, dy + ry, 5.2, 2.2, reduced ? 0 : time * 24, 0, Math.PI * 2);
          ctx.fill();
        }

        // Central fuselage hull
        rRect(ctx, x - 6.5, dy - 4.5, 13, 9, 3.5);
        ctx.fillStyle = isRepair ? '#38c878' : isFlame ? '#e85a22' : '#4a8ec8';
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Scanner lens eye
        ctx.fillStyle = isRepair ? '#d6ffe6' : isFlame ? '#ffe868' : '#d898ff';
        ctx.beginPath();
        ctx.arc(x, dy, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  } finally {
    ctx.restore();
  }
}

// =========================================================================
// #13 TRANSIENT RUN EFFECTS (`run.effects`)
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
        const r = clamp(finite(ef.radius) || (isNuke ? 96 : isMega ? 68 : 42), 14, 160);
        const curR = r * (0.35 + progress * 0.8);
        const g = ctx.createRadialGradient(x, y, 2, x, y, curR);
        g.addColorStop(0, `rgba(255, 255, 232, ${(0.95 * ratio).toFixed(3)})`);
        g.addColorStop(0.4, `rgba(255, 148, 40, ${(0.78 * ratio).toFixed(3)})`);
        g.addColorStop(0.78, `rgba(224, 46, 18, ${(0.42 * ratio).toFixed(3)})`);
        g.addColorStop(1, 'rgba(160, 20, 10, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, curR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isNuke ? `rgba(255, 236, 122, ${(0.95 * ratio).toFixed(3)})` : `rgba(255, 198, 92, ${(0.82 * ratio).toFixed(3)})`;
        ctx.lineWidth = isMega ? 3.2 : 2.0;
        ctx.beginPath();
        ctx.arc(x, y, curR * 1.08, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ef.kind === 'electro_bolt') {
        // Jagged sky-to-target lightning bolt (supports both {x,y:0,tx,ty} and {x,y})
        const seed = hashString(String(ef.id || i));
        const endX = finite(ef.tx) ?? x;
        const hasTargetY = finite(ef.ty) != null && ef.ty > 0;
        const endY = hasTargetY ? ef.ty : y;
        const startY = (hasTargetY && y < ef.ty) ? y : 0;
        const startX = (hasTargetY && finite(ef.tx) != null && Math.abs(ef.tx - x) > 4)
          ? x
          : (endX + ((seed % 19) - 9) * 2);
        const segs = 7;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        for (let s = 1; s < segs; s++) {
          const frac = s / segs;
          const jx = (rand01(seed + s * 17) - 0.5) * 26;
          ctx.lineTo(startX + (endX - startX) * frac + jx, startY + (endY - startY) * frac);
        }
        ctx.lineTo(endX, endY);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = `rgba(92, 196, 255, ${(0.58 * ratio).toFixed(3)})`;
        ctx.lineWidth = 7.5;
        ctx.stroke();
        ctx.strokeStyle = `rgba(255, 234, 78, ${(0.95 * ratio).toFixed(3)})`;
        ctx.lineWidth = 3.2;
        ctx.stroke();
        ctx.strokeStyle = `rgba(255, 255, 255, ${ratio.toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 238, 108, ${(0.85 * ratio).toFixed(3)})`;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(endX, endY, 10 + progress * 22, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ef.kind === 'arc_chain') {
        // Multi-hop jagged chain lightning across `points` or `(x,y)->(tx,ty)`
        const pts = Array.isArray(ef.points) && ef.points.length >= 2
          ? ef.points
          : (finite(ef.tx) != null && finite(ef.ty) != null ? [{ x, y }, { x: ef.tx, y: ef.ty }] : []);
        if (pts.length >= 2) {
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let k = 1; k < pts.length; k++) {
            const a = pts[k - 1];
            const b = pts[k];
            const mx = (a.x + b.x) / 2 + ((k % 2 ? 1 : -1) * 7);
            const my = (a.y + b.y) / 2 + ((k % 2 ? -1 : 1) * 5);
            ctx.lineTo(mx, my);
            ctx.lineTo(b.x, b.y);
          }
          ctx.strokeStyle = `rgba(148, 134, 255, ${(0.55 * ratio).toFixed(3)})`;
          ctx.lineWidth = 5.5;
          ctx.stroke();
          ctx.strokeStyle = `rgba(216, 240, 255, ${(0.95 * ratio).toFixed(3)})`;
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.strokeStyle = `rgba(255, 255, 255, ${ratio.toFixed(3)})`;
          ctx.lineWidth = 1.0;
          ctx.stroke();
        }
      } else if (ef.kind === 'freeze_nova') {
        // Expanding crystalline frost nova + 6 radiating frost spears!
        const r = clamp(finite(ef.radius) || 54, 18, 120) * (0.3 + progress * 0.85);
        ctx.strokeStyle = `rgba(130, 242, 255, ${(0.92 * ratio).toFixed(3)})`;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(178, 248, 255, ${(0.24 * ratio).toFixed(3)})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.9 * ratio).toFixed(3)})`;
        ctx.lineWidth = 1.8;
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(a) * r * 0.35, y + Math.sin(a) * r * 0.35);
          ctx.lineTo(x + Math.cos(a) * r * 1.15, y + Math.sin(a) * r * 1.15);
          ctx.stroke();
        }
      } else if (ef.kind === 'shockwave') {
        const r = clamp(finite(ef.radius) || 110, 30, 220) * (0.25 + progress * 0.9);
        ctx.strokeStyle = `rgba(136, 238, 255, ${(0.88 * ratio).toFixed(3)})`;
        ctx.lineWidth = 4.2 * ratio + 1.2;
        ctx.beginPath();
        ctx.arc(x, y, r, Math.PI * 1.08, Math.PI * 1.92);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255, 244, 182, ${(0.92 * ratio).toFixed(3)})`;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      } else if (ef.kind === 'teleport_portal') {
        // Swirling purple dimensional warp ring!
        const r = clamp(finite(ef.radius) || 26, 14, 52) * (0.65 + Math.sin(progress * Math.PI) * 0.45);
        const spin = reduced ? 0 : time * 8;
        const g = ctx.createRadialGradient(x, y, 2, x, y, r);
        g.addColorStop(0, `rgba(255, 232, 255, ${(0.92 * ratio).toFixed(3)})`);
        g.addColorStop(0.45, `rgba(186, 78, 255, ${(0.68 * ratio).toFixed(3)})`);
        g.addColorStop(1, 'rgba(92, 20, 160, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(226, 146, 255, ${(0.94 * ratio).toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.85, spin, spin + Math.PI * 1.5);
        ctx.stroke();
      } else if (ef.kind === 'instakill_slash') {
        // Dramatic blazing crimson X slash!
        const len = clamp(finite(ef.radius) || 28, 18, 52) * (0.85 + progress * 0.35);
        ctx.translate(x, y);
        ctx.globalAlpha = ratio;
        ctx.lineCap = 'round';
        for (const [ax, ay, bx, by] of [[-len, -len, len, len], [len, -len, -len, len]]) {
          ctx.strokeStyle = '#3a0610';
          ctx.lineWidth = 7.5;
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
          ctx.strokeStyle = '#ff2848';
          ctx.lineWidth = 4.6;
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
          ctx.strokeStyle = '#fff5b8';
          ctx.lineWidth = 1.8;
          ctx.beginPath(); ctx.moveTo(ax * 0.85, ay * 0.85); ctx.lineTo(bx * 0.85, by * 0.85); ctx.stroke();
        }
      } else if (ef.kind === 'crate_drop') {
        // Iconic golden parachuting Supply Crate descending onto the battlefield!
        const dropY = y - ratio * 52;
        const sway = reduced ? 0 : Math.sin(time * 7) * 4;
        ctx.translate(x + sway, dropY);

        // Shimmering vertical golden beacon
        const beacon = ctx.createLinearGradient(0, -64, 0, 16);
        beacon.addColorStop(0, 'rgba(255, 224, 96, 0)');
        beacon.addColorStop(0.5, `rgba(255, 218, 86, ${(0.32 * ratio).toFixed(3)})`);
        beacon.addColorStop(1, 'rgba(255, 218, 86, 0)');
        ctx.fillStyle = beacon;
        ctx.fillRect(-14, -64, 28, 80);

        // Parachute canopy & cords
        ctx.strokeStyle = '#e8dec4';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-12, -18); ctx.lineTo(-5, -4);
        ctx.moveTo(12, -18); ctx.lineTo(5, -4);
        ctx.moveTo(0, -21); ctx.lineTo(0, -4);
        ctx.stroke();

        ctx.fillStyle = '#fff4d4';
        ctx.strokeStyle = '#c88418';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, -18, 13, Math.PI, Math.PI * 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Golden armored supply crate box
        rRect(ctx, -9, -5, 18, 14, 3);
        const cg = ctx.createLinearGradient(-9, -5, 9, 9);
        cg.addColorStop(0, '#ffe878');
        cg.addColorStop(0.5, '#e8a428');
        cg.addColorStop(1, '#985c10');
        ctx.fillStyle = cg;
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-2, -3, 4, 10);
        ctx.fillRect(-7, 0, 14, 3);
      } else if (ef.kind === 'shield_flash') {
        const sy = finite(ef.y) ?? (ARENA.fenceY - 12);
        ctx.strokeStyle = `rgba(146, 246, 255, ${(0.95 * ratio).toFixed(3)})`;
        ctx.lineWidth = 4.5 * ratio + 1.5;
        ctx.beginPath();
        ctx.moveTo(8, sy + 4);
        ctx.quadraticCurveTo(ARENA.width / 2, sy - 14, ARENA.width - 8, sy + 4);
        ctx.stroke();
      }
      ctx.restore();
    }
  } finally {
    ctx.restore();
  }
}

// =========================================================================
// PARTICLE, RING, DAMAGE NUMBER & TEXT POPUP ENGINE (`createEffects`)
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
    pushParticle({ kind: 'flash', x: Math.round(x), y: Math.round(y), life, maxLife: life, motionOnly: false });
  }

  function pushImpact(x, y, arm, palette, crit, life) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    pushParticle({
      kind: 'impact',
      x: Math.round(x),
      y: Math.round(y),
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
    pushParticle({ kind: 'notch', x: Math.round(x), y: Math.round(y), heavy: !!heavy, life, maxLife: life, motionOnly: false });
  }

  function pushSpark(x, y, angle, speed, color, life, size, gravity) {
    pushParticle({
      kind: 'spark',
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size,
      color,
      life,
      maxLife: life,
      gravity,
      motionOnly: true,
    });
  }

  function burst(x, y, count, speed, gravity, upward, color, life, seed, size) {
    for (let i = 0; i < count; i++) {
      const roll = rand01(seed + i * 19);
      const angle = upward ? -Math.PI / 2 + (roll - 0.5) * Math.PI : roll * Math.PI * 2;
      const varied = speed * (0.55 + rand01(seed + i * 31) * 0.7);
      pushSpark(x, y, angle, varied, color, life, size, gravity);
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
    pushParticle({ kind: 'plus', x, y, arm, color, core, life, maxLife: life, motionOnly: false });
  }

  function pushBlock(x, y, w, h, color, life) {
    pushParticle({ kind: 'block', x, y, w, h, color, life, maxLife: life, motionOnly: false });
  }

  function pushPips(x, y, count, color, life) {
    if (!(count > 0)) return;
    pushParticle({ kind: 'pips', x, y, count: Math.max(1, Math.min(4, count)), color, life, maxLife: life, motionOnly: false });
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
      originX,
      originY,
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
    } else if (desc.tag === 'teleport') {
      pushRing(point.x, point.y, 14, 46, '#d678ff', 0.34, 2);
    } else if (desc.tag === 'shield_break') {
      pushRing(point.x, point.y, 12, 48, '#6eeaff', 0.32, 2);
      burst(point.x, point.y, 7, 72, 24, false, '#8cf4ff', 0.3, seed, 2);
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
    } else if (sk === 'dry_ice' || sk === 'ice_storm') {
      pushRing(point.x, point.y, 14, 54, PALETTES.ice.hot, 0.34, 2);
      burst(point.x, point.y, 8, 68, -16, true, PALETTES.ice.hot, 0.32, seed, 2);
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
    if (desc.reaction === 'steam') {
      pushRing(point.x, point.y, 14, 42, PALETTES.steam.hot, 0.36, 2);
      burst(point.x, point.y, 7, 46, -42, true, PALETTES.steam.hot, 0.34, seed + 11, 2);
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
      return;
    }
    if (desc.isElite) {
      pushRing(point.x, point.y, 12, 64, '#ffe45c', 0.42, 2);
      pushFlash(point.x, point.y, 0.3);
      burst(point.x, point.y, 12, 82, 26, false, '#ffe45c', 0.4, seed, 2);
      return;
    }
    pushRing(point.x, point.y, 8, 40, PALETTES.kill.hot, 0.32);
    pushPlus(point.x, point.y, 3, PALETTES.kill.core, palette.hot, 0.2);
    burst(point.x, point.y, 8, 58, 40, false, PALETTES.kill.mid, 0.34, seed, 2);
    burst(point.x, point.y, 3, 70, 0, true, palette.hot, 0.24, seed + 5, 2);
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
        radial: -26, x: point.x, y: point.y, size: 2,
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
        kind: 'mote', x, y: ARENA.fenceY - rand01(seed + i) * 16,
        vx: (rand01(seed + i * 5) - 0.5) * 14,
        vy: -(18 + rand01(seed + i * 9) * 28),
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
      kind: 'mote', x: point.x, y: point.y, vx: 0, vy: -18, size: 2,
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
        kind: 'mote', x: sx, y: y - 4,
        vx: (rand01(seed + i * 7) - 0.5) * 28,
        vy: -(85 + rand01(seed + i * 11) * 95),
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
      particle.vy += (particle.gravity || 0) * dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
    } else if (particle.kind === 'mote') {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
    } else if (particle.kind === 'orbit') {
      particle.angle += particle.spin * dt;
      particle.radius = Math.max(0, particle.radius + particle.radial * dt);
      particle.x = particle.cx + Math.cos(particle.angle) * particle.radius;
      particle.y = particle.cy + Math.sin(particle.angle) * particle.radius * 0.72;
    }
  }

  function driftedOut(particle) {
    if (particle.kind !== 'spark' && particle.kind !== 'mote' && particle.kind !== 'orbit') return false;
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
      ctx.save();
      ctx.globalAlpha = alpha * 0.35;
      ctx.strokeStyle = color;
      ctx.lineWidth = weight > 1 ? 4.2 : 2.6;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = alpha;
      ctx.lineWidth = weight > 1 ? 2.2 : 1.4;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();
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
      const dx = (ux / mag) * len;
      const dy = (uy / mag) * len;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.globalAlpha = alpha * 0.55;
      ctx.strokeStyle = particle.shaft;
      ctx.lineWidth = particle.crit ? 4.0 : 2.8;
      ctx.beginPath();
      ctx.moveTo(particle.x, particle.y);
      ctx.lineTo(particle.x + dx, particle.y + dy);
      ctx.stroke();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = particle.head;
      ctx.lineWidth = particle.crit ? 2.0 : 1.4;
      ctx.beginPath();
      ctx.moveTo(particle.x + dx * 0.35, particle.y + dy * 0.35);
      ctx.lineTo(particle.x + dx, particle.y + dy);
      ctx.stroke();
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
      ctx.save();
      ctx.lineCap = 'round';
      ctx.globalAlpha = alpha * 0.65;
      ctx.strokeStyle = particle.shaft;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(particle.x - nx * 5, particle.y - ny * 5);
      ctx.lineTo(particle.x + nx * len, particle.y + ny * len);
      ctx.stroke();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();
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
      ctx.save();
      ctx.globalAlpha = alpha * 0.45;
      ctx.fillStyle = particle.edge || particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, radius * 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = particle.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = particle.core || '#ffffff';
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, radius * 0.4, 0, Math.PI * 2);
      ctx.fill();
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
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(particle.points[0].x, particle.points[0].y);
      for (let i = 1; i < particle.points.length; i++) ctx.lineTo(particle.points[i].x, particle.points[i].y);
      ctx.globalAlpha = alpha * 0.45;
      ctx.strokeStyle = particle.edge || '#58b8ff';
      ctx.lineWidth = 5.0;
      ctx.stroke();
      ctx.globalAlpha = alpha * 0.92;
      ctx.strokeStyle = particle.color || '#a6e4ff';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.1;
      ctx.stroke();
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
      ctx.save();
      ctx.translate(particle.x, particle.y);
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const r = i % 2 === 0 ? 12 : 4.2;
        const a = (i * Math.PI) / 4;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fillStyle = '#ffe56a';
      ctx.fill();
      ctx.strokeStyle = '#5c340e';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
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
      const spikes = short ? 4 : 6;
      const outer = arm + 2.5;
      const inner = Math.max(2.2, outer * 0.42);
      ctx.save();
      ctx.translate(particle.x, particle.y);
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
      ctx.strokeStyle = '#140e0c';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = particle.core || '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(1.5, inner * 0.6), 0, Math.PI * 2);
      ctx.fill();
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
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#ff5a3c';
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.heavy ? 8 : 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff2dd';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      return;
    }
    const cx = Math.round(particle.x);
    const y = Math.round(particle.y);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#ff5a3c';
    ctx.fillRect(cx - 2, y - 4, 4, 6);
  }

  function drawPlus(ctx, x, y, arm, color, core, alpha) {
    if (alpha < 0.02) return;
    if (isRich(ctx)) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - arm, y); ctx.lineTo(x + arm, y);
      ctx.moveTo(x, y - arm); ctx.lineTo(x, y + arm);
      ctx.stroke();
      ctx.fillStyle = core || '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, 1.4, 0, Math.PI * 2);
      ctx.fill();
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
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, Math.max(1, size * 0.68), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    const s = Math.max(1, Math.round(size));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.color;
    ctx.fillRect(Math.round(particle.x - s / 2), Math.round(particle.y - s / 2), s, s);
  }

  function drawArc(ctx, particle, alpha) {
    if (alpha < 0.02 || !particle.points || particle.points.length < 2) return;
    if (isRich(ctx)) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(particle.points[0].x, particle.points[0].y);
      for (let i = 1; i < particle.points.length; i++) ctx.lineTo(particle.points[i].x, particle.points[i].y);
      ctx.globalAlpha = alpha * 0.45;
      ctx.strokeStyle = particle.color;
      ctx.lineWidth = 4.6;
      ctx.stroke();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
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
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = particle.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(8, particle.y);
      ctx.lineTo(ARENA.width - 8, particle.y);
      ctx.stroke();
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

  function drawText(ctx, text, x, y, color, scale, alpha, pop = 1, isPopup = false) {
    if (!text || alpha < 0.02) return;
    if (typeof ctx.fillText === 'function' && typeof ctx.strokeText === 'function') {
      const basePx = isPopup ? (scale >= 2.8 ? 14 : scale >= 2.3 ? 12 : 10.5) : (scale >= 2.8 ? 14 : scale >= 2.3 ? 12 : scale <= 1.7 ? 9 : 10.5);
      const fontSize = Math.round(basePx * pop);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = scale >= 2.5 ? 3.5 : 2.6;
      ctx.strokeStyle = '#11161b';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      ctx.restore();
      return;
    }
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
    const x = reduced ? floater.originX : floater.x;
    const y = reduced ? floater.originY : floater.y;
    const age = floater.maxLife > 0 ? 1 - floater.life / floater.maxLife : 1;
    const pop = reduced ? 1 : (age < 0.16 ? 1 + (1 - age / 0.16) * (floater.crit || floater.isPopup ? 0.38 : 0.28) : 1);
    const text = floaterDisplayText(floater, lang);
    drawText(ctx, text, x, y, floater.color, floater.scale, alpha, pop, floater.isPopup);
    if (floater.execute === true && alpha >= 0.02) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#ff3a32';
      if (isRich(ctx)) {
        ctx.beginPath();
        ctx.arc(x, y - 9, 2.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(Math.round(x) - 1, Math.round(y) - 3, 2, 2);
      }
      ctx.restore();
    }
  }

  function drawReducedMark(ctx, particle, alpha) {
    const x = Number.isFinite(particle.markX) ? particle.markX : particle.x;
    const y = Number.isFinite(particle.markY) ? particle.markY : particle.y;
    drawImpact(ctx, {
      x, y,
      arm: particle.crit ? 4 : 3,
      color: particle.crit ? '#ffe56a' : (particle.shaft || particle.color || particle.head || '#d5ddd8'),
      core: particle.crit ? '#fff6d2' : (particle.core || particle.head || '#f2f5f4'),
      crit: !!particle.crit,
    }, alpha, true);
  }

  function drawParticle(ctx, particle, reduced) {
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
      case 'plus':
        drawPlus(ctx, particle.x, particle.y, particle.arm, particle.color, particle.core, alpha);
        break;
      case 'block':
        if (alpha < 0.02) break;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = particle.color;
        ctx.fillRect(Math.round(particle.x - particle.w / 2), Math.round(particle.y - particle.h / 2), particle.w, particle.h);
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
      for (let i = 0; i < particles.length; i++) drawParticle(ctx, particles[i], reduced);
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
