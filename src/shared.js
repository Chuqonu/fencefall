export const CONTRACT_VERSION = 4;
export const STEP = 1 / 60;

export const ARENA = Object.freeze({
  width: 360,
  height: 640,
  spawnY: -16,
  enemyMinX: 14,
  enemyMaxX: 346,
  fenceY: 512,
  heroX: 180,
  heroY: 560,
  rows: 2,
  cols: 5,
  slotWidth: 48,
  slotHeight: 48,
  pitch: 48,
  sideMargin: 60,
  frontY: 560,
  backY: 612,
});

export const WORLD = ARENA;
export const FENCE_Y = ARENA.fenceY;
export const HERO_POS = Object.freeze({ x: ARENA.heroX, y: ARENA.heroY });

export const DAMAGE_TYPES = Object.freeze([
  'physical',
  'fire',
  'ice',
  'electric',
  'wind',
  'energy',
]);

export const GEAR_SLOTS = Object.freeze([
  'helmet',
  'armor',
  'bracer',
  'gloves',
  'pants',
  'boots',
]);

export const RARITIES = Object.freeze([
  'common',
  'fine',
  'rare',
  'epic',
  'legendary',
  'mythic',
  'supreme',
]);

export const CURRENCIES = Object.freeze([
  'coins',
  'blueprints',
  'manuals',
  'forgingStones',
  'washSolvent',
  'wallMats',
  'keys',
  'diamonds',
]);

export const ACTIVE_SKILL_IDS = Object.freeze([
  'thermobaric',
  'dry_ice',
  'electro_pierce',
  'armored_car',
  'high_energy_ray',
  'guided_laser',
  'cyclone',
  'fuel_bomb',
  'ice_storm',
  'arc_electron',
  'air_blade',
  'airstrike',
  'drone',
]);

export const SKILL_IDS = Object.freeze(['gun', ...ACTIVE_SKILL_IDS]);

export const MAX_ACTIVE_SKILLS = 4;
export const TOTAL_STAGES = 360;
export const STAGES_PER_CHAPTER = 10;
export const WAVES_PER_STAGE = 20;

export const STATUS_TYPES = Object.freeze([
  'burn',
  'freeze',
  'slow',
  'paralyze',
  'stun',
  'vulnerable',
  'frostbite',
  'poison',
  'brittle',
]);

function freezeDifficulty(row) {
  Object.freeze(row.name);
  return Object.freeze(row);
}

export const DIFFICULTIES = Object.freeze({
  easy: freezeDifficulty({ name: { en: 'Easy', zh: '轻松' }, health: 0.8, speed: 0.9, damage: 0.75, count: 0.9, reward: 1, fence: 650 }),
  normal: freezeDifficulty({ name: { en: 'Normal', zh: '标准' }, health: 1, speed: 1, damage: 1, count: 1, reward: 1.4, fence: 600 }),
  hard: freezeDifficulty({ name: { en: 'Hard', zh: '困难' }, health: 1.3, speed: 1.08, damage: 1.25, count: 1.1, reward: 1.9, fence: 570 }),
  nightmare: freezeDifficulty({ name: { en: 'Nightmare', zh: '噩梦' }, health: 1.65, speed: 1.15, damage: 1.5, count: 1.2, reward: 2.5, fence: 540 }),
});

export const BASE_TYPES = Object.freeze(['bolt', 'fire', 'frost', 'lightning', 'poison', 'support']);
export const AUTO_DEPLOY_ORDER = Object.freeze([1, 3, 0, 4, 7, 6, 8, 5, 9, 2]);
export const TARGET_MODES = Object.freeze(['foremost', 'priority', 'strongest', 'weakest']);

export const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const clone = (value) => JSON.parse(JSON.stringify(value));

export function freezeDeep(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const key of Object.keys(value)) {
    freezeDeep(value[key]);
  }
  return Object.freeze(value);
}

export function hashSeed(input) {
  if (typeof input === 'number' && Number.isFinite(input)) {
    let x = (Math.floor(input) ^ 0x9E3779B9) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x85EBCA6B) >>> 0;
    x = Math.imul(x ^ (x >>> 13), 0xC2B2AE35) >>> 0;
    return ((x ^ (x >>> 16)) >>> 0) || 1;
  }
  const str = String(input ?? 'fencefall');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

export function createSeededRng(seed = 1) {
  let s = (typeof seed === 'number' ? (seed >>> 0) : hashSeed(seed)) || 1;
  return function next() {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function random(state) {
  state.rng = (state.rng + 0x6D2B79F5) >>> 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function uid(state, prefix = 'e') {
  return `${prefix}${state.nextId++}`;
}

export function emit(state, type, data = {}) {
  if (!Array.isArray(state.events)) state.events = [];
  const event = { ...data, type, time: state.time };
  state.events.push(event);
  if (state.events.length > 400) {
    // Keep the last 399 entries plus the earliest pending phase change.
    // A protected event already in the tail survives without extra work.
    // Only inspect the discarded prefix (normally two events).
    const events = state.events;
    const drop = events.length - 399;
    let keep;
    for (let i = 0; i < drop; i++) {
      const item = events[i];
      if (item && (item.type === 'victory' || item.type === 'defeat' || item.type === 'draft')) {
        keep = item;
        break;
      }
    }
    if (keep && !events.includes(keep, drop)) {
      events[0] = keep;
      events.splice(1, drop - 1);
    } else {
      events.splice(0, drop);
    }
  }
}

export function formatCompactNumber(value, lang = 'en') {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (lang === 'zh') {
    if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(abs >= 1e10 ? 1 : 2).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1')}亿`;
    if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(abs >= 1e6 ? 1 : 2).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1')}万`;
    return `${sign}${Math.round(abs)}`;
  }
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1')}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1')}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1')}M`;
  if (abs >= 1e4) return `${sign}${(abs / 1e3).toFixed(1).replace(/\.0+$/, '')}K`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(2).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1')}K`;
  return `${sign}${Math.round(abs)}`;
}

export function slotGeometry(index) {
  const col = index % ARENA.cols;
  const row = Math.floor(index / ARENA.cols);
  const x = ARENA.sideMargin + ARENA.slotWidth / 2 + ARENA.pitch * col;
  const y = row ? ARENA.backY : ARENA.frontY;
  return {
    index,
    row,
    col,
    x,
    y,
    left: x - ARENA.slotWidth / 2,
    top: y - ARENA.slotHeight / 2,
    width: ARENA.slotWidth,
    height: ARENA.slotHeight,
  };
}

export function hitSlot(x, y) {
  const count = ARENA.rows * ARENA.cols;
  for (let i = 0; i < count; i++) {
    const s = slotGeometry(i);
    if (x >= s.left && x < s.left + s.width && y >= s.top && y < s.top + s.height) return i;
  }
  return -1;
}

export function unitPosition(state, id) {
  if (!Array.isArray(state?.slots)) return { x: HERO_POS.x, y: HERO_POS.y };
  const slot = state.slots.find((s) => s.unit?.id === id);
  return slot ? { x: slot.x, y: slot.y } : { x: HERO_POS.x, y: HERO_POS.y };
}

export function canPlan(state) {
  if (!state || state.phase === 'victory' || state.phase === 'defeat') return false;
  if (state.phase === 'draft' || state.paused === true) return true;
  return state.phase === 'playing' && state.hiddenPaused !== true;
}

const defaultModes = { lightning: 'priority', support: 'priority', poison: 'strongest' };

export function createUnit(state, type = 'bolt', rank = 1, kind = type === 'hero' ? 'hero' : 'tower') {
  return {
    id: uid(state, 'u'),
    kind,
    type,
    rank,
    upgrades: {},
    cooldown: 0,
    kills: 0,
    targeting: defaultModes[type] || 'foremost',
  };
}
