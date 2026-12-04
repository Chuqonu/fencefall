/**
 * Fencefall — Native Retina HD Vector Battlefield Renderer (360×640 logical space).
 *
 * Orchestrates strict depth layering:
 *   1. World & 20-Biome Backdrop + Bastion Wall + Wall Immunity + Commander Deck
 *   2. Ground Hazards (fire moat, fuel fire, thermo fire, frag mines, electric fence,
 *      ice storm, electro field, airstrike marker, armored car / heavy tank / scorched train)
 *   3. Ground Enemies (`layer !== 'air'`) + diegetic status overlays & synergy tethers
 *   4. Air Enemy Ground Shadows (`layer === 'air'`)
 *   5. Air Enemies (`layer === 'air'`, elevated altitude + flapping wings + wing badge)
 *   6. Projectiles (Gun bullets scaled by `visualScale`, elemental/split/ricochet trails,
 *      Thermobaric missiles, Dry Ice spears/shards/glacier, Air Blade crescents,
 *      Interceptor Missiles, and distinct enemy/boss projectiles)
 *   7. Overhead Hazards & Beams (High-Energy Ray/Wave, Guided Laser, Cyclones, Drones,
 *      Repair Drones, Airstrike/Nuke Blasts)
 *   8. Manual Aim Laser Sight & Reticle (`run.manualAim.active`)
 *   9. Articulated Center Gunner (elemental muzzle flash + magazine/reload ring arc)
 *  10. Enemy HP Bars, Target Locks, Status Badges, Wall HP Bar & Surge Flash
 *  11. Transient Run Effects (`run.effects`) + Particles, Damage Numbers & Text Popups
 *
 * Simulation state and gameplay RNG are strictly read-only.
 */

import { drawWorld } from './world.js';
import { drawDefender, defenderSize, drawManualAim } from './defenders.js';
import {
  drawEnemy,
  drawAirShadow,
  drawEnemyStatusOverlays,
  enemySize,
  enemyAltitude,
  isAirEnemy,
  getEnemyStatusValue,
} from './enemies.js';
import {
  createEffects,
  drawHazardsGround,
  drawHazardsOverhead,
  drawRunEffects,
} from './effects.js';
import { getUnitStats } from '../data/towers.js';
import { ARENA, HERO_POS, clamp, hitSlot as hitSlotAt, slotGeometry } from '../shared.js';

const LETTERBOX = '#0b1218';
const FIELD = '#101d24';
const INK = '#10161c';
const MAX_CUES = 64;
const MAX_BATCH = 200;
const MAX_PROJECTILES = 360;
const MAX_ENEMIES = 420;
const MAX_CLOUDS = 32;
const CUE_MS = 240;
const FLASH_MS = 150;
const RANGE_LIMIT = 900;
const HP_FILL = 4;
const SPRITE_GAP = 4;
const STATUS_CELL = 10;
const STATUS_GAP = 3;

const PALETTE = {
  bolt: { main: '#f2d56a', core: '#fff6cf', edge: '#6e5424' },
  fire: { main: '#e25a2a', core: '#ffd36a', edge: '#5c220f' },
  frost: { main: '#9ed8ea', core: '#f4fdff', edge: '#24566c' },
  lightning: { main: '#ffe14a', core: '#fffceb', edge: '#7a6220' },
  poison: { main: '#6aaa3a', core: '#d8f0a0', edge: '#243814' },
  support: { main: '#f0d78a', core: '#fff8de', edge: '#6a5830' },
  hero: { main: '#c44a56', core: '#fff0c0', edge: '#3c1018' },
  wind: { main: '#63e2a0', core: '#ebfff5', edge: '#1b6446' },
  energy: { main: '#d26bff', core: '#fcf0ff', edge: '#4c1870' },
};

const ELEMENT_ALIAS = {
  bolt: 'bolt', physical: 'bolt', arrow: 'bolt', kinetic: 'bolt',
  fire: 'fire', burn: 'fire', flame: 'fire', thermobaric: 'fire',
  frost: 'frost', ice: 'frost', cold: 'frost', slow: 'frost', dry_ice: 'frost', glacier: 'frost',
  lightning: 'lightning', electric: 'lightning', shock: 'lightning', spark: 'lightning', chain: 'lightning',
  wind: 'wind', air_blade: 'wind', cyclone: 'wind',
  energy: 'energy', laser: 'energy', ray: 'energy',
  poison: 'poison', toxin: 'poison',
  support: 'support', heal: 'support', aura: 'support',
  hero: 'hero',
};

const STATUS_RANK = { freeze: 0, paralyze: 1, stun: 2, burn: 3, vulnerable: 4, frostbite: 5, poison: 6, slow: 7, brittle: 8 };
const ALL_STATUS_KEYS = ['freeze', 'paralyze', 'stun', 'burn', 'vulnerable', 'frostbite', 'poison', 'slow', 'brittle'];

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function nowMs() {
  const perf = globalThis.performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

function currentDpr() {
  const dpr = globalThis.devicePixelRatio || 1;
  return Math.max(1, Math.min(dpr, 4));
}

function hashInt(n) {
  let x = (n | 0) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

function isRichCtx(ctx) {
  return Boolean(
    ctx
    && typeof ctx.beginPath === 'function'
    && typeof ctx.arc === 'function'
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

function enableSmooth(ctx) {
  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
  if ('lineJoin' in ctx) ctx.lineJoin = 'round';
  if ('lineCap' in ctx) ctx.lineCap = 'round';
}

function isolate(ctx, fn) {
  ctx.save();
  try {
    fn();
  } finally {
    ctx.restore();
  }
}

function context2d(target, opaque) {
  if (opaque) {
    try {
      const ctx = target.getContext('2d', { alpha: false });
      if (ctx) return ctx;
    } catch { /* options bag is optional */ }
  }
  return target.getContext('2d');
}

function normalizeSlot(value) {
  return Number.isInteger(value) && value >= 0 && value < 10 ? value : -1;
}

function normalizeBatch(events) {
  if (!Array.isArray(events) || events.length === 0) return [];
  const slice = events.length > MAX_BATCH ? events.slice(events.length - MAX_BATCH) : events.slice();
  return slice.filter((event) => event && typeof event === 'object');
}

function pushCapped(list, item) {
  list.push(item);
  if (list.length > MAX_CUES) list.splice(0, list.length - MAX_CUES);
}

function cueStrength(at, now, duration) {
  if (!Number.isFinite(at)) return 0;
  const age = now - at;
  if (age < 0 || age > duration) return 0;
  return 1 - age / duration;
}

function pruneList(list, now) {
  let write = 0;
  for (let i = 0; i < list.length; i++) {
    const duration = list[i].duration || CUE_MS;
    if (now - list[i].at <= duration) list[write++] = list[i];
  }
  list.length = write;
}

function idOf(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value) return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

function rememberElement(out, value) {
  if (value == null) return;
  const kind = ELEMENT_ALIAS[String(value).toLowerCase()];
  if (kind && !out.includes(kind)) out.push(kind);
}

function elementsOf(projectile) {
  const out = [];
  const tags = Array.isArray(projectile.tags) ? projectile.tags : [];
  for (const tag of tags) rememberElement(out, tag);
  rememberElement(out, projectile.towerType);
  rememberElement(out, projectile.element);
  rememberElement(out, projectile.damageType);
  rememberElement(out, projectile.kind);
  if (Array.isArray(projectile.effects)) {
    for (const effect of projectile.effects) rememberElement(out, effect?.type);
  }
  if (!out.length) out.push('bolt');
  return out;
}

function projectileInk(projectile) {
  const elements = elementsOf(projectile);
  const kind = elements[0];
  const color = PALETTE[kind] || PALETTE.bolt;
  const accent = PALETTE[elements[1]] || color;
  return { kind, color, accent };
}

export function projectileColors(projectile) {
  const ink = projectileInk(projectile || {});
  return { kind: ink.kind, main: ink.color.main, core: ink.color.core, edge: ink.color.edge };
}

function measureEnemy(enemy) {
  let width = Math.max(18, Math.round((finite(enemy.radius) ?? 12) * 2));
  let height = width;
  const sized = enemySize(enemy);
  if (sized && Number.isFinite(sized.width) && sized.width > 0) width = sized.width;
  if (sized && Number.isFinite(sized.height) && sized.height > 0) height = sized.height;
  return { width, height };
}

function measureDefender(unit) {
  let width = 50;
  let height = 54;
  const sized = defenderSize(unit);
  if (sized && Number.isFinite(sized.width) && sized.width > 0) width = sized.width;
  if (sized && Number.isFinite(sized.height) && sized.height > 0) height = sized.height;
  return { width, height };
}

function slotCenter(slot, index) {
  if (slot && Number.isFinite(slot.x) && Number.isFinite(slot.y)) return { x: slot.x, y: slot.y };
  const geo = slotGeometry(index);
  return { x: geo.x, y: geo.y };
}

function readStats(unit, state, warned) {
  try {
    const stats = getUnitStats(unit, state);
    return stats && typeof stats === 'object' ? stats : null;
  } catch (error) {
    if (!warned.stats) {
      warned.stats = true;
      console.warn('fencefall renderer: getUnitStats failed', error);
    }
    return null;
  }
}

function orderedEnemies(state) {
  const source = Array.isArray(state.enemies) ? state.enemies : [];
  const list = [];
  for (let i = 0; i < source.length; i++) {
    const enemy = source[i];
    if (!enemy || !Number.isFinite(enemy.x) || !Number.isFinite(enemy.y)) continue;
    list.push(enemy);
  }
  list.sort((a, b) => (a.y - b.y) || ((a.dead ? 0 : 1) - (b.dead ? 0 : 1)));
  if (list.length > MAX_ENEMIES) list.splice(0, list.length - MAX_ENEMIES);
  return list;
}

// =========================================================================
// HD VECTOR HP BARS, TARGET LOCK & STATUS BADGES
// =========================================================================
function drawHpBar(ctx, x, y, width, hp, maxHp, emphasize, isBoss = false, isElite = false) {
  if (!Number.isFinite(hp)) return;
  const max = Number.isFinite(maxHp) && maxHp > 0 ? maxHp : Math.max(hp, 1);
  const ratio = clamp(hp / max, 0, 1);
  const barH = isBoss ? 6.5 : isElite ? 5.2 : HP_FILL;
  const fillW = Math.max(0, Math.min(width, width * ratio));

  if (!isRichCtx(ctx)) {
    ctx.fillStyle = '#101418';
    ctx.fillRect(Math.round(x - 1), Math.round(y - 1), Math.round(width + 2), Math.round(barH + 2));
    ctx.fillStyle = ratio > 0.55 ? '#6cd458' : ratio > 0.28 ? '#f4c046' : '#ef5244';
    if (fillW > 0) ctx.fillRect(Math.round(x), Math.round(y), Math.round(fillW), Math.round(barH));
    return;
  }

  ctx.save();
  rRect(ctx, x - 1.2, y - 1.2, width + 2.4, barH + 2.4, (barH + 2.4) / 2);
  ctx.fillStyle = 'rgba(10, 15, 20, 0.88)';
  ctx.fill();
  ctx.strokeStyle = isBoss ? '#ff8b78' : isElite ? '#ffd85c' : 'rgba(235, 242, 246, 0.65)';
  ctx.lineWidth = isBoss ? 1.4 : isElite ? 1.2 : 0.9;
  ctx.stroke();

  if (fillW > 0.5) {
    const grad = ctx.createLinearGradient(x, y, x, y + barH);
    if (isBoss) {
      grad.addColorStop(0, emphasize ? '#ffd0c6' : '#ff6b5a');
      grad.addColorStop(1, emphasize ? '#ff7c68' : '#b41e28');
    } else if (isElite) {
      grad.addColorStop(0, emphasize ? '#fff2b0' : '#ffda56');
      grad.addColorStop(1, emphasize ? '#f6b832' : '#c67814');
    } else if (ratio > 0.55) {
      grad.addColorStop(0, emphasize ? '#d6ff9e' : '#8ef068');
      grad.addColorStop(1, emphasize ? '#8ed856' : '#409c32');
    } else if (ratio > 0.28) {
      grad.addColorStop(0, emphasize ? '#ffef9c' : '#ffd258');
      grad.addColorStop(1, emphasize ? '#f2b838' : '#c87e1c');
    } else {
      grad.addColorStop(0, emphasize ? '#ffd0c4' : '#ff6852');
      grad.addColorStop(1, emphasize ? '#f0624c' : '#b82420');
    }
    rRect(ctx, x, y, fillW, barH, barH / 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
    rRect(ctx, x + 0.6, y + 0.5, Math.max(0, fillW - 1.2), barH * 0.42, barH / 4);
    ctx.fill();
  }
  ctx.restore();
}

function drawTargetMark(ctx, x, y, width, isBoss = false) {
  const h = isBoss ? 6.5 : HP_FILL;
  if (!isRichCtx(ctx)) {
    ctx.fillStyle = '#fff6c8';
    ctx.fillRect(Math.round(x - 4), Math.round(y - 1), 2, 2);
    ctx.fillRect(Math.round(x + width + 2), Math.round(y - 1), 2, 2);
    return;
  }
  ctx.save();
  ctx.strokeStyle = '#fff2a6';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x - 2, y - 2.2); ctx.lineTo(x - 4.5, y - 2.2); ctx.lineTo(x - 4.5, y + h + 2.2); ctx.lineTo(x - 2, y + h + 2.2);
  ctx.moveTo(x + width + 2, y - 2.2); ctx.lineTo(x + width + 4.5, y - 2.2); ctx.lineTo(x + width + 4.5, y + h + 2.2); ctx.lineTo(x + width + 2, y + h + 2.2);
  ctx.stroke();
  ctx.restore();
}

function drawStatusIcon(ctx, type, cx, cy, r) {
  if (!isRichCtx(ctx)) {
    ctx.fillStyle = type === 'burn' ? '#ff6a28' : type === 'poison' ? '#70d448' : (type === 'freeze' || type === 'slow' || type === 'frostbite') ? '#78e6ff' : type === 'vulnerable' ? '#d86eff' : '#ffe25a';
    ctx.fillRect(Math.round(cx - 2), Math.round(cy - 2), 4, 4);
    return;
  }
  ctx.save();
  ctx.fillStyle = 'rgba(10, 16, 22, 0.88)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(225, 236, 240, 0.72)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  if (type === 'burn') {
    ctx.fillStyle = '#ff6824';
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.65);
    ctx.quadraticCurveTo(cx + r * 0.6, cy, cx, cy + r * 0.62);
    ctx.quadraticCurveTo(cx - r * 0.6, cy, cx, cy - r * 0.65);
    ctx.fill();
  } else if (type === 'freeze' || type === 'slow' || type === 'frostbite') {
    ctx.strokeStyle = type === 'freeze' ? '#ffffff' : '#90f0ff';
    ctx.lineWidth = 1.25;
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI) / 3;
      const dx = Math.cos(a) * r * 0.6;
      const dy = Math.sin(a) * r * 0.6;
      ctx.beginPath(); ctx.moveTo(cx - dx, cy - dy); ctx.lineTo(cx + dx, cy + dy); ctx.stroke();
    }
  } else if (type === 'paralyze') {
    ctx.strokeStyle = '#ffe84c';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx + 1, cy - r * 0.6); ctx.lineTo(cx - 1.8, cy + 0.5); ctx.lineTo(cx + 1.5, cy + 0.5); ctx.lineTo(cx - 1, cy + r * 0.65);
    ctx.stroke();
  } else if (type === 'vulnerable') {
    ctx.strokeStyle = '#dc72ff';
    ctx.lineWidth = 1.25;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.48, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - r * 0.65, cy); ctx.lineTo(cx + r * 0.65, cy); ctx.stroke();
  } else if (type === 'poison') {
    ctx.fillStyle = '#74d644';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.48, 0, Math.PI * 2); ctx.fill();
  } else if (type === 'stun') {
    ctx.fillStyle = '#ffe252';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.48, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = '#e0a8ff';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.38, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function collectActiveStatuses(enemy) {
  const out = [];
  for (let i = 0; i < ALL_STATUS_KEYS.length; i++) {
    const key = ALL_STATUS_KEYS[i];
    if (getEnemyStatusValue(enemy, key) > 0) out.push(key);
  }
  out.sort((a, b) => (STATUS_RANK[a] ?? 9) - (STATUS_RANK[b] ?? 9));
  if (out.length > 5) out.length = 5;
  return out;
}

function drawStatuses(ctx, enemy, anchorX, y) {
  const shown = collectActiveStatuses(enemy);
  if (!shown.length) return;
  const r = STATUS_CELL * 0.5;
  const stride = STATUS_CELL + 2;
  const totalW = shown.length * stride - 2;
  let cx = anchorX - totalW / 2 + r;
  const cy = y + r;
  for (let i = 0; i < shown.length; i++) {
    drawStatusIcon(ctx, shown[i], cx, cy, r);
    cx += stride;
  }
}

// =========================================================================
// HD VECTOR PROJECTILES (#13 ALL KINDS + VISUAL SCALE + LEGACY COMPAT)
// =========================================================================
function drawEnemyProjectile(ctx, p, rich) {
  const x = p.x;
  const y = p.y;
  const subKind = String(p.projectileKind || p.subKind || p.kind || '');
  if (!rich) {
    ctx.fillStyle = '#ff6848';
    ctx.fillRect(Math.round(x - 3), Math.round(y - 3), 6, 6);
    return;
  }
  ctx.save();
  if (subKind === 'basketball') {
    ctx.fillStyle = '#ff7e28';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(x, y, 5.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 4.5, y); ctx.lineTo(x + 4.5, y); ctx.stroke();
  } else if (subKind === 'tennis') {
    ctx.fillStyle = '#e8ff44';
    ctx.strokeStyle = '#387828';
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(x, y, 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (subKind === 'zap') {
    ctx.fillStyle = '#84f4ff';
    ctx.strokeStyle = '#ffe84c';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x, y, 4.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (subKind === 'stinger' || subKind === 'queen_stinger') {
    const r = subKind === 'queen_stinger' ? 1.35 : 1;
    ctx.fillStyle = '#a4ff38';
    ctx.strokeStyle = '#204810';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y + 6.5 * r); ctx.lineTo(x + 3.2 * r, y - 4 * r); ctx.lineTo(x - 3.2 * r, y - 4 * r);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  } else if (subKind === 'tentacle') {
    ctx.fillStyle = '#48e8e0';
    ctx.strokeStyle = '#0c4c5c';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x, y, 6.0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d8fffc';
    ctx.beginPath(); ctx.arc(x - 1.5, y - 1.5, 2.0, 0, Math.PI * 2); ctx.fill();
  } else if (subKind === 'chaos_bolt' || p.kind === 'boss_bolt') {
    const glow = ctx.createRadialGradient(x, y, 1, x, y, 11);
    glow.addColorStop(0, 'rgba(255, 224, 96, 0.78)');
    glow.addColorStop(0.5, 'rgba(200, 72, 255, 0.55)');
    glow.addColorStop(1, 'rgba(140, 20, 220, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#df6cff';
    ctx.strokeStyle = '#ffe468';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x, y, 5.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else {
    // Classic glowing venom/acid droplet
    const glow = ctx.createRadialGradient(x, y, 1, x, y, 9);
    glow.addColorStop(0, 'rgba(170, 255, 86, 0.55)');
    glow.addColorStop(1, 'rgba(130, 224, 52, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9cf04e';
    ctx.strokeStyle = '#244a12';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y - 6.5); ctx.quadraticCurveTo(x + 5, y, x, y + 5.2); ctx.quadraticCurveTo(x - 5, y, x, y - 6.5);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

function drawProjectile(ctx, projectile, target, reduced) {
  const x = projectile.x;
  const y = projectile.y;
  const rich = isRichCtx(ctx);

  if (projectile.team === 'enemy' || projectile.owner === 'enemy' || projectile.kind === 'enemy_shot' || projectile.kind === 'boss_bolt') {
    drawEnemyProjectile(ctx, projectile, rich);
    return;
  }

  const pKind = String(projectile.kind || '');
  const ink = projectileInk(projectile);
  const elem = String(projectile.element || projectile.damageType || ink.kind || 'physical').toLowerCase();
  const color = ink.color;
  const tags = Array.isArray(projectile.tags) ? projectile.tags : [];
  const isSplit = pKind === 'split_bullet' || tags.includes('split');
  const isCryo = pKind === 'dry_ice' || pKind === 'dry_ice_shard' || pKind === 'glacier' || tags.includes('cryo_barrage');
  const isThermo = pKind === 'thermobaric';
  const isAirBlade = pKind === 'air_blade';
  const isMissile = pKind === 'interceptor_missile';
  const crit = !!projectile.crit || tags.includes('crit');
  const vScale = clamp(finite(projectile.visualScale) ?? 1, 0.65, 2.4);

  let dx = finite(projectile.vx) ?? 0;
  let dy = finite(projectile.vy) ?? 0;
  if (dx === 0 && dy === 0 && finite(projectile.dirx) != null && finite(projectile.diry) != null) {
    dx = projectile.dirx;
    dy = projectile.diry;
  }
  if (dx === 0 && dy === 0 && target && Number.isFinite(target.x) && Number.isFinite(target.y)) {
    dx = target.x - x;
    dy = target.y - y;
  }
  if (dx === 0 && dy === 0) dy = -1;
  const angle = finite(projectile.angle) ?? Math.atan2(dy, dx);
  const life = finite(projectile.life);
  const alpha = life != null && life < 0.35 ? Math.max(0.3, life / 0.35) : 1;

  if (!rich) {
    ctx.fillStyle = color.main;
    ctx.fillRect(Math.round(x - 2 * vScale), Math.round(y - 2 * vScale), Math.round(4 * vScale), Math.round(4 * vScale));
    return;
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(angle);

  // 1. Compressed Air Blade — sweeping mint-cyan wind crescent!
  if (isAirBlade) {
    const halfW = clamp((finite(projectile.radius) || 34), 18, 64);
    const bladeGrad = ctx.createLinearGradient(-10, 0, 12, 0);
    bladeGrad.addColorStop(0, 'rgba(99, 226, 160, 0)');
    bladeGrad.addColorStop(0.5, projectile.evolved ? 'rgba(130, 240, 255, 0.78)' : 'rgba(116, 242, 198, 0.72)');
    bladeGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = bladeGrad;
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.quadraticCurveTo(2, -halfW * 0.72, -12, -halfW);
    ctx.quadraticCurveTo(-2, -halfW * 0.4, -4, 0);
    ctx.quadraticCurveTo(-2, halfW * 0.4, -12, halfW);
    ctx.quadraticCurveTo(2, halfW * 0.72, 10, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = projectile.evolved ? '#9cf6ff' : '#d6fff0';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
    return;
  }

  // 2. Thermobaric Bomb / Super Blast — roaring fiery missile with smoke wake!
  if (isThermo) {
    const sc = projectile.evolved ? 1.4 : 1.05;
    ctx.scale(sc, sc);
    // Fiery jet tail
    const tail = ctx.createLinearGradient(-22, 0, 0, 0);
    tail.addColorStop(0, 'rgba(255, 92, 24, 0)');
    tail.addColorStop(0.55, 'rgba(255, 132, 34, 0.85)');
    tail.addColorStop(1, '#fff29c');
    ctx.fillStyle = tail;
    ctx.beginPath();
    ctx.moveTo(-22, 0); ctx.lineTo(-4, -4.5); ctx.lineTo(-4, 4.5); ctx.closePath();
    ctx.fill();

    // Red-steel warhead shell
    rRect(ctx, -6, -4.2, 14, 8.4, 3);
    ctx.fillStyle = '#e8481c';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffdc58';
    ctx.beginPath(); ctx.moveTo(8, -4); ctx.lineTo(13.5, 0); ctx.lineTo(8, 4); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    return;
  }

  // 3. Dry Ice / Glacier / Dry Ice Shard — faceted crystalline ice spears!
  if (isCryo) {
    const isGlacier = pKind === 'glacier' || projectile.evolved === true;
    const isShard = pKind === 'dry_ice_shard';
    const sc = isGlacier ? 1.85 : isShard ? 0.68 : 1.05;
    ctx.scale(sc, sc);

    const tailLen = reduced ? 9 : 19;
    const tailGrad = ctx.createLinearGradient(-tailLen, 0, 6, 0);
    tailGrad.addColorStop(0, 'rgba(72, 206, 245, 0)');
    tailGrad.addColorStop(0.5, 'rgba(130, 236, 255, 0.72)');
    tailGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = tailGrad;
    ctx.beginPath();
    ctx.moveTo(-tailLen, 0); ctx.lineTo(-2, -3.6); ctx.lineTo(9, 0); ctx.lineTo(-2, 3.6); ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isGlacier ? '#b6f6ff' : '#92eeff';
    ctx.strokeStyle = '#185470';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(10, 0); ctx.lineTo(0, -4.4); ctx.lineTo(-5.8, 0); ctx.lineTo(0, 4.4); ctx.closePath();
    ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(7.5, 0); ctx.lineTo(0, -1.8); ctx.lineTo(-2.5, 0); ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }

  // 4. Bastion Interceptor Missile — agile homing rocket
  if (isMissile) {
    const tail = ctx.createLinearGradient(-16, 0, 0, 0);
    tail.addColorStop(0, 'rgba(126, 224, 255, 0)');
    tail.addColorStop(1, '#c8f8ff');
    ctx.fillStyle = tail;
    ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(-3, -3); ctx.lineTo(-3, 3); ctx.closePath(); ctx.fill();
    rRect(ctx, -4, -3, 10, 6, 2);
    ctx.fillStyle = '#d4e6f4'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.fillStyle = '#ff5432';
    ctx.beginPath(); ctx.moveTo(6, -3); ctx.lineTo(10.5, 0); ctx.lineTo(6, 3); ctx.closePath(); ctx.fill();
    ctx.restore();
    return;
  }

  // 5. Split Secondary Bullet
  if (isSplit) {
    ctx.scale(vScale * 0.85, vScale * 0.85);
    const tailLen = reduced ? 7 : 13;
    const tailGrad = ctx.createLinearGradient(-tailLen, 0, 4, 0);
    tailGrad.addColorStop(0, 'rgba(255, 118, 38, 0)');
    tailGrad.addColorStop(1, '#ffe478');
    ctx.fillStyle = tailGrad;
    ctx.beginPath(); ctx.moveTo(-tailLen, 0); ctx.lineTo(0, -2.5); ctx.lineTo(5, 0); ctx.lineTo(0, 2.5); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffb838';
    ctx.strokeStyle = '#681c0e';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-1, -2.8); ctx.lineTo(-3.5, 0); ctx.lineTo(-1, 2.8); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    return;
  }

  // 6. Primary Gun Bullet (scaled by `visualScale` = +15% per Damage Amp!) & Elemental Bullets
  ctx.scale(vScale, vScale);
  const isFireBullet = elem === 'fire';
  const isIceBullet = elem === 'ice' || elem === 'frost';
  const isElecBullet = elem === 'electric' || elem === 'lightning';
  const hasRicochet = (finite(projectile.bouncesLeft) ?? 0) > 0;

  const mainCol = isFireBullet ? '#ff6420' : isIceBullet ? '#7ceeff' : isElecBullet ? '#ffe852' : (ink.kind === 'hero' ? '#ff9c38' : color.main);
  const coreCol = isFireBullet ? '#fff2b0' : isIceBullet ? '#ffffff' : isElecBullet ? '#c8f8ff' : color.core;
  const edgeCol = isFireBullet ? '#6a180a' : isIceBullet ? '#185470' : isElecBullet ? '#26508a' : color.edge;

  const haloR = crit ? 10 : hasRicochet ? 8.5 : 7;
  const halo = ctx.createRadialGradient(0, 0, 1, 0, 0, haloR);
  halo.addColorStop(0, isIceBullet ? 'rgba(126, 238, 255, 0.52)' : isElecBullet ? 'rgba(120, 224, 255, 0.56)' : isFireBullet ? 'rgba(255, 114, 38, 0.55)' : 'rgba(255, 222, 118, 0.45)');
  halo.addColorStop(1, 'rgba(255, 212, 118, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(0, 0, haloR, 0, Math.PI * 2); ctx.fill();

  const tailLen = reduced ? 7 : hasRicochet ? 19 : 15;
  const tailGrad = ctx.createLinearGradient(-tailLen, 0, 3, 0);
  tailGrad.addColorStop(0, 'rgba(255, 240, 190, 0)');
  tailGrad.addColorStop(0.55, mainCol);
  tailGrad.addColorStop(1, coreCol);
  ctx.fillStyle = tailGrad;
  ctx.beginPath();
  ctx.moveTo(-tailLen, 0);
  ctx.lineTo(-1, crit ? -3.4 : -2.6);
  ctx.lineTo(4, 0);
  ctx.lineTo(-1, crit ? 3.4 : 2.6);
  ctx.closePath();
  ctx.fill();

  // Sharp projectile head
  ctx.fillStyle = mainCol;
  ctx.strokeStyle = edgeCol;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.quadraticCurveTo(3, -3.8, -3.6, -2.3);
  ctx.lineTo(-2.0, 0);
  ctx.lineTo(-3.6, 2.3);
  ctx.quadraticCurveTo(3, 3.8, 8, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(2.2, 0, 3.0, 1.25, 0, 0, Math.PI * 2); ctx.fill();

  if (crit) {
    ctx.fillStyle = '#fff5a6';
    ctx.strokeStyle = '#d98a14';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? 6.0 : 1.7;
      const a = (i * Math.PI) / 4;
      if (i === 0) ctx.moveTo(1 + Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(1 + Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

// =========================================================================
// LEGACY CLOUDS / SWEEPERS / BEAMS (BACKWARD COMPATIBILITY)
// =========================================================================
function drawCloud(ctx, cloud, index, time = 0, reduced = false) {
  const x = finite(cloud.x);
  const y = finite(cloud.y);
  const radius = finite(cloud.radius) ?? finite(cloud.range);
  if (x == null || y == null || radius == null || radius <= 0) return;
  const r = clamp(radius, 4, 120);
  const kind = String(cloud.type || cloud.kind || cloud.element || '').toLowerCase();
  const isFire = kind.includes('napalm') || kind.includes('shrapnel') || kind.includes('fire');
  const color = isFire ? '#ff5a20' : kind.includes('frost') || kind.includes('ice') ? '#7ee4ff' : '#6aaa3a';
  let fade = 1;
  const remaining = finite(cloud.remaining);
  const duration = finite(cloud.duration);
  if (remaining != null && duration != null && duration > 0) fade = clamp(remaining / duration, 0, 1);

  if (!isRichCtx(ctx)) {
    ctx.save();
    ctx.globalAlpha = 0.25 * fade;
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x - r), Math.round(y - r), Math.round(r * 2), Math.round(r * 2));
    ctx.restore();
    return;
  }
  ctx.save();
  const pool = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
  pool.addColorStop(0, color);
  pool.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.globalAlpha = (isFire ? 0.36 : 0.24) * fade;
  ctx.fillStyle = pool;
  ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.84, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.45 * fade;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.setLineDash?.([5, 4]);
  ctx.stroke();
  ctx.setLineDash?.([]);
  ctx.restore();
}

function drawSweepers(ctx, state, time, reduced) {
  const list = state.arsenal?.sweepers;
  if (!Array.isArray(list) || !list.length) return;
  const adapted = list.map((sw, i) => ({
    id: sw.id || `sw${i}`,
    kind: 'armored_car',
    x: sw.x,
    y: sw.y,
    width: (sw.halfWidth || 34) * 1.4,
    timer: 1,
    maxTimer: 1,
  }));
  drawHazardsGround(ctx, adapted, time, reduced);
}

function drawBeams(ctx, state, time, reduced) {
  const list = state.arsenal?.beams;
  if (!Array.isArray(list) || !list.length) return;
  const adapted = list.filter((b) => b && Number.isFinite(b.x) && b.life > 0).map((b, i) => ({
    id: b.id || `bm${i}`,
    kind: 'high_energy_ray',
    x: b.x,
    y: ARENA.fenceY - 6,
    ty: ARENA.fenceY - 6,
    width: b.width || 36,
    timer: b.life,
    maxTimer: b.maxLife || 0.65,
  }));
  drawHazardsOverhead(ctx, adapted, time, reduced);
}

function ringRadius(value) {
  return Number.isFinite(value) && value > 0 ? clamp(value, 1, RANGE_LIMIT) : 0;
}

// Keep drawRange immediately before drawFence (tested by tests/range-ring.test.mjs).
function drawRange(ctx, state, slotIndex, strokeOnly, warned, cache) {
  if (slotIndex < 0) return;
  const slots = Array.isArray(state.slots) ? state.slots : [];
  const slot = slots[slotIndex];
  const unit = slot?.unit;
  if (!unit) return;
  let stats;
  if (cache.valid && cache.state === state && cache.slot === slotIndex) stats = cache.stats;
  else {
    stats = readStats(unit, state, warned);
    cache.valid = true;
    cache.state = state;
    cache.slot = slotIndex;
    cache.stats = stats;
  }
  if (!stats) return;
  const attack = ringRadius(stats.range);
  const aura = ringRadius(stats.aura?.range);
  const origin = slotCenter(slot, slotIndex);
  const cx = origin.x;
  const cy = origin.y;
  const primary = attack || aura;
  if (!primary) return;

  if (!isRichCtx(ctx)) {
    if (!strokeOnly) {
      ctx.fillStyle = 'rgba(240, 203, 114, 0.12)';
      ctx.fillRect(Math.round(cx - 8), Math.round(cy - 8), 16, 16);
    }
    return;
  }

  ctx.save();
  if (!strokeOnly) {
    const wash = ctx.createRadialGradient(cx, cy, 18, cx, cy, primary);
    wash.addColorStop(0, attack ? 'rgba(248, 206, 98, 0.14)' : 'rgba(125, 206, 192, 0.14)');
    wash.addColorStop(0.85, attack ? 'rgba(248, 206, 98, 0.05)' : 'rgba(125, 206, 192, 0.05)');
    wash.addColorStop(1, 'rgba(248, 206, 98, 0.16)');
    ctx.fillStyle = wash;
    ctx.beginPath(); ctx.arc(cx, cy, primary, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = 'rgba(255, 232, 134, 0.9)';
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(cx, cy + 4, 48, 24, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    return;
  }

  if (attack) {
    ctx.strokeStyle = 'rgba(248, 208, 102, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash?.([8, 5]);
    ctx.beginPath(); ctx.arc(cx, cy, attack, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash?.([]);
  }
  if (aura && Math.abs(aura - attack) > 6) {
    ctx.strokeStyle = 'rgba(125, 206, 192, 0.82)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash?.([5, 4]);
    ctx.beginPath(); ctx.arc(cx, cy, aura, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash?.([]);
  }
  ctx.restore();
}

function drawFence(ctx, state, time, flash, reduced) {
  const fence = state.fence;
  if (!fence || !Number.isFinite(fence.maxHp) || fence.maxHp <= 0 || !Number.isFinite(fence.hp)) return;
  const ratio = clamp(fence.hp / fence.maxHp, 0, 1);
  const x = 24;
  const y = ARENA.fenceY - 8;
  const width = ARENA.width - 48;
  const barH = 5.5;
  const emphasize = !reduced && ratio <= 0.28 && Math.floor(time * 6) % 2 === 0;
  const totalFlash = Math.max(flash, Number.isFinite(fence.flashTimer) ? clamp(fence.flashTimer * 4, 0, 1) : 0);

  if (totalFlash > 0) {
    ctx.save();
    ctx.globalAlpha = 0.44 * totalFlash;
    ctx.fillStyle = '#ff4c36';
    ctx.fillRect(0, ARENA.fenceY - 12, ARENA.width, 20);
    ctx.restore();
  }

  if (!isRichCtx(ctx)) {
    ctx.fillStyle = '#141a20';
    ctx.fillRect(x - 1, y - 1, width + 2, 7);
    ctx.fillStyle = ratio > 0.6 ? '#74d658' : ratio > 0.3 ? '#f4c046' : '#e04c3c';
    ctx.fillRect(x, y, Math.round(width * ratio), 5);
    return;
  }

  ctx.save();
  rRect(ctx, x - 1.5, y - 1.5, width + 3, barH + 3, 4);
  ctx.fillStyle = 'rgba(12, 18, 24, 0.9)';
  ctx.fill();
  ctx.strokeStyle = emphasize ? '#ff9688' : 'rgba(196, 216, 228, 0.5)';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  const fillW = width * ratio;
  if (fillW > 1) {
    const grad = ctx.createLinearGradient(x, y, x, y + barH);
    if (ratio > 0.6) { grad.addColorStop(0, '#96f26e'); grad.addColorStop(1, '#3ea636'); }
    else if (ratio > 0.3) { grad.addColorStop(0, '#ffdc64'); grad.addColorStop(1, '#cf8418'); }
    else if (emphasize) { grad.addColorStop(0, '#ffd4c8'); grad.addColorStop(1, '#ff6a56'); }
    else { grad.addColorStop(0, '#ff6d54'); grad.addColorStop(1, '#b8221e'); }
    rRect(ctx, x, y, fillW, barH, 3);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    rRect(ctx, x + 1, y + 0.6, Math.max(0, fillW - 2), barH * 0.4, 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(10, 16, 20, 0.45)';
  for (let i = 1; i < 4; i++) ctx.fillRect(x + (width * i) / 4 - 0.5, y, 1, barH);
  ctx.restore();
}

// =========================================================================
// ENEMY ANCHORS, CUES & LEGACY SYNERGY LINKS
// =========================================================================
function enemyAnchor(enemy) {
  const size = measureEnemy(enemy);
  return { size, x: enemy.x, y: enemy.y + size.height / 2 };
}

function enemyCueLayout(enemy, anchor) {
  const isBoss = Boolean(enemy?.isBoss || enemy?.kind === 'boss' || String(enemy?.kind || '').startsWith('boss_'));
  const isElite = Boolean(enemy?.isElite && !isBoss);
  const lift = enemyAltitude(enemy);
  const spriteTop = anchor.y - lift - anchor.size.height;
  const barW = isBoss ? Math.min(76, Math.max(56, Math.round(anchor.size.width * 1.15)))
    : isElite ? clamp(Math.round(anchor.size.width * 1.0), 26, 52)
    : clamp(Math.round(anchor.size.width * 0.85), 16, 46);
  const barH = isBoss ? 6.5 : isElite ? 5.2 : HP_FILL;
  const plateBottom = spriteTop - (isElite ? 11 : 2) - SPRITE_GAP;
  const barY = plateBottom - barH;
  return {
    isBoss,
    isElite,
    barX: anchor.x - barW / 2,
    barY,
    barW,
    statusY: (barY - 2) - STATUS_GAP - STATUS_CELL,
  };
}

function drawWardBubble(ctx, enemy, anchor) {
  if (enemy.dead || !isRichCtx(ctx)) return;
  const cx = anchor.x;
  const cy = anchor.y - anchor.size.height * 0.48;
  ctx.save();
  ctx.strokeStyle = 'rgba(182, 236, 255, 0.85)';
  ctx.fillStyle = 'rgba(150, 224, 255, 0.14)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.ellipse(cx, cy, anchor.size.width * 0.58, anchor.size.height * 0.56, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawLeapMark(ctx, enemy, anchor) {
  const topY = anchor.y - anchor.size.height - 5;
  ctx.save();
  ctx.fillStyle = '#f8b83a';
  if (isRichCtx(ctx)) {
    rRect(ctx, anchor.x - 6, topY, 12, 3.5, 1.8); ctx.fill();
  } else {
    ctx.fillRect(Math.round(anchor.x - 5), Math.round(topY), 10, 3);
  }
  ctx.restore();
}

function drawChargeMark(ctx, enemy, anchor) {
  if (!enemy || enemy.dead) return;
  const fusing = enemy.chargeTimer > 0 && enemy.chargeWindup > 0;
  const radius = Number.isFinite(enemy.radius) && enemy.radius > 0 ? enemy.radius : 12;
  const stopY = ARENA.fenceY - radius;
  const approaching = !fusing && enemy.chargeLit !== true && enemy.chargeGap > 0
    && enemy.y >= stopY - enemy.chargeGap && enemy.y < stopY - 0.75;
  if (!fusing && !approaching) return;
  const markY = anchor.y - anchor.size.height - 13;
  ctx.save();
  const ratio = fusing ? clamp(enemy.chargeTimer / enemy.chargeWindup, 0, 1) : 1;
  const w = approaching ? 12 : Math.max(3, 18 * ratio);
  ctx.fillStyle = approaching ? '#ffbe32' : '#ff3e30';
  if (isRichCtx(ctx)) { rRect(ctx, anchor.x - w / 2, markY, w, 3.6, 1.8); ctx.fill(); }
  else ctx.fillRect(Math.round(anchor.x - w / 2), Math.round(markY), Math.round(w), 3);
  ctx.restore();
}

function enemyFlash(enemy, hits, now, duration) {
  let best = Number.isFinite(enemy.flashTimer) && enemy.flashTimer > 0 ? clamp(enemy.flashTimer * 6, 0, 1) : 0;
  const radius = (finite(enemy.radius) ?? 14) + 8;
  const limit = radius * radius;
  for (let i = hits.length - 1; i >= 0; i--) {
    const cue = hits[i];
    const span = cue.crit || cue.kill ? duration * 1.3 : duration;
    const power = cueStrength(cue.at, now, span);
    if (power <= best) continue;
    if (cue.targetId && cue.targetId === enemy.id) { best = power; continue; }
    if (cue.targetId || cue.x == null || cue.y == null) continue;
    const dx = cue.x - enemy.x;
    const dy = cue.y - enemy.y;
    if (dx * dx + dy * dy <= limit) best = power;
  }
  return best;
}

function unitFlash(unitId, shots, now, duration) {
  if (!unitId) return 0;
  let best = 0;
  for (let i = shots.length - 1; i >= 0; i--) {
    const cue = shots[i];
    if (cue.sourceId !== unitId) continue;
    best = Math.max(best, cueStrength(cue.at, now, duration));
  }
  return best;
}

function lerpAngle(current, target, factor) {
  const diff = ((target - current + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (Math.abs(diff) < 0.004) return target;
  return current + diff * factor;
}

// =========================================================================
// MAIN RENDERER INSTANCE
// =========================================================================
export function createRenderer(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new TypeError('createRenderer requires a canvas');
  }
  const display = context2d(canvas, false);
  if (!display) throw new TypeError('createRenderer could not get a 2d context');

  const effects = createEffects();
  const warned = { stats: false };
  const rangeCache = { valid: false, state: null, slot: -1, stats: null };
  const hits = [];
  const shots = [];
  let fenceAt = null;
  let wallImmuneAt = null;
  let heroShotAt = null;
  let heroAimAngle = -Math.PI / 2;
  let heroAimTarget = -Math.PI / 2;
  let shakeAt = null;
  let shakeAmp = 0;
  let hordeAt = null;
  let pending = [];
  let runId;
  let seenRun = false;
  let lastSim = null;
  let lastFrameMs = null;
  let destroyed = false;
  let view = {
    dpr: 1,
    offsetX: 0,
    offsetY: 0,
    destW: ARENA.width,
    destH: ARENA.height,
  };

  function resetCues() {
    hits.length = 0;
    shots.length = 0;
    fenceAt = null;
    wallImmuneAt = null;
    heroShotAt = null;
    heroAimAngle = -Math.PI / 2;
    heroAimTarget = -Math.PI / 2;
    shakeAt = null;
    shakeAmp = 0;
    hordeAt = null;
  }

  function triggerShake(at, amp) {
    const active = shakeAt != null ? cueStrength(shakeAt, at, 300) * shakeAmp : 0;
    if (amp >= active) {
      shakeAt = at;
      shakeAmp = amp;
    }
  }

  function remember(batch) {
    const at = nowMs();
    for (let i = 0; i < batch.length; i++) {
      const event = batch[i];
      const type = event.type;
      if (type === 'hit' || type === 'kill' || type === 'enemy_kill') {
        pushCapped(hits, {
          at,
          crit: !!(event.crit || event.isCrit),
          kill: type === 'kill' || type === 'enemy_kill',
          x: finite(event.x),
          y: finite(event.y),
          targetId: idOf(event.targetId, event.enemyId, typeof event.target === 'string' ? event.target : null),
        });
        if (event.isBoss && (type === 'kill' || type === 'enemy_kill')) {
          triggerShake(at, 5.2);
        }
      } else if (type === 'popup') {
        if (event.tag === 'instakill') triggerShake(at, 4.6);
        else if (event.tag === 'enrage') triggerShake(at, 3.2);
        else if (event.tag === 'wall_immune') {
          wallImmuneAt = at;
          triggerShake(at, 1.8);
        }
      } else if (type === 'shot') {
        const sx = finite(event.x);
        const sy = finite(event.y);
        pushCapped(shots, {
          at,
          x: sx,
          y: sy,
          sourceId: idOf(event.sourceId, event.unitId, typeof event.source === 'string' ? event.source : null),
        });
        const isHeroShot = event.towerType === 'hero'
          || (Array.isArray(event.tags) && event.tags.includes('hero'))
          || finite(event.angle) != null
          || event.element != null;
        if (isHeroShot) {
          heroShotAt = at;
          if (finite(event.angle) != null) {
            heroAimTarget = clamp(event.angle, -Math.PI * 0.94, -Math.PI * 0.06);
          } else {
            const tx = finite(event.targetX) ?? finite(event.tx);
            const ty = finite(event.targetY) ?? finite(event.ty);
            if (tx != null && ty != null) {
              const ox = sx ?? HERO_POS.x;
              const oy = sy ?? HERO_POS.y;
              heroAimTarget = clamp(Math.atan2(ty - oy, tx - ox), -Math.PI * 0.94, -Math.PI * 0.06);
            }
          }
        }
      } else if (type === 'skill_cast') {
        const sk = String(event.skillId || '');
        if (sk === 'airstrike') triggerShake(at, event.evolved ? 6.2 : 4.2);
        else if (sk === 'thermobaric' || sk === 'fuel_bomb') triggerShake(at, event.evolved ? 3.8 : 2.6);
        else if (sk === 'armored_car') triggerShake(at, 2.8);
        else if (sk === 'high_energy_ray' || sk === 'guided_laser') triggerShake(at, 2.4);
      } else if (type === 'wall_hit' || type === 'fence_hit') {
        if (event.blockedByImmunity || event.blockedByShield) {
          wallImmuneAt = at;
          triggerShake(at, 1.8);
        } else if (!event.deflected) {
          fenceAt = at;
          const dmg = finite(event.amount) ?? finite(event.damage) ?? 0;
          triggerShake(at, dmg > 120 ? 3.8 : 2.0);
        }
      } else if (type === 'wall_skill') {
        if (event.wallSkillId === 'shockwave') triggerShake(at, 4.4);
        else if (event.wallSkillId === 'fire_moat') triggerShake(at, 2.4);
      } else if (type === 'wall_immune') {
        wallImmuneAt = at;
        triggerShake(at, 1.8);
      } else if (type === 'fence_surge') {
        triggerShake(at, 4.2);
      } else if (type === 'napalm_blast') {
        triggerShake(at, 3.4);
      } else if (type === 'orbital_beam') {
        triggerShake(at, 3.2);
      } else if (type === 'armored_car') {
        triggerShake(at, 2.4);
      } else if (type === 'em_strike') {
        triggerShake(at, 1.8);
      } else if (type === 'boss_enrage') {
        triggerShake(at, 3.6);
      } else if (type === 'boss_warning' || type === 'wave_horde' || (type === 'wave_start' && (event.isBossWave || event.isEliteWave))) {
        hordeAt = at;
        if (type === 'boss_warning' || event.isBossWave) triggerShake(at, 2.4);
      } else if (type === 'corpse_explode') {
        triggerShake(at, 1.6);
      }
    }
  }

  function measureElement() {
    const rect = typeof canvas.getBoundingClientRect === 'function'
      ? canvas.getBoundingClientRect()
      : { left: 0, top: 0, width: canvas.clientWidth || canvas.width || ARENA.width, height: canvas.clientHeight || canvas.height || ARENA.height };
    let borderLeft = 0, borderRight = 0, borderTop = 0, borderBottom = 0;
    let padLeft = 0, padRight = 0, padTop = 0, padBottom = 0;
    if (typeof globalThis.getComputedStyle === 'function') {
      const style = globalThis.getComputedStyle(canvas);
      borderLeft = parseFloat(style.borderLeftWidth) || 0;
      borderRight = parseFloat(style.borderRightWidth) || 0;
      borderTop = parseFloat(style.borderTopWidth) || 0;
      borderBottom = parseFloat(style.borderBottomWidth) || 0;
      padLeft = parseFloat(style.paddingLeft) || 0;
      padRight = parseFloat(style.paddingRight) || 0;
      padTop = parseFloat(style.paddingTop) || 0;
      padBottom = parseFloat(style.paddingBottom) || 0;
    }
    return {
      width: Math.max(0, rect.width - borderLeft - borderRight - padLeft - padRight),
      height: Math.max(0, rect.height - borderTop - borderBottom - padTop - padBottom),
      left: rect.left + borderLeft + padLeft,
      top: rect.top + borderTop + padTop,
    };
  }

  function layout(contentW, contentH, dpr) {
    const deviceW = canvas.width;
    const deviceH = canvas.height;
    const fit = Math.min(deviceW / ARENA.width, deviceH / ARENA.height);
    const scale = fit > 0 ? fit : 1;
    const destW = Math.max(1, Math.round(ARENA.width * scale));
    const destH = Math.max(1, Math.round(ARENA.height * scale));
    view = {
      dpr,
      offsetX: Math.round((deviceW - destW) / 2),
      offsetY: Math.round((deviceH - destH) / 2),
      destW,
      destH,
      cssW: contentW,
      cssH: contentH,
    };
  }

  function resize() {
    if (destroyed) return;
    const box = measureElement();
    const dpr = currentDpr();
    if (!(box.width > 2) || !(box.height > 2)) {
      if (!(canvas.width > 0) || !(canvas.height > 0)) {
        canvas.width = ARENA.width;
        canvas.height = ARENA.height;
      }
      layout(canvas.width, canvas.height, dpr);
      return;
    }
    const targetW = Math.max(1, Math.round(box.width * dpr));
    const targetH = Math.max(1, Math.round(box.height * dpr));
    if (Math.abs(canvas.width - targetW) > 2 || Math.abs(canvas.height - targetH) > 2) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    layout(box.width, box.height, dpr);
  }

  function pointFromClient(clientX, clientY) {
    if (destroyed || !Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      return { x: Number.NaN, y: Number.NaN };
    }
    resize();
    const box = measureElement();
    if (!(box.width > 0) || !(box.height > 0) || !(view.destW > 0) || !(view.destH > 0) || !(canvas.width > 0) || !(canvas.height > 0)) {
      return { x: Number.NaN, y: Number.NaN };
    }
    const deviceX = (clientX - box.left) * (canvas.width / box.width);
    const deviceY = (clientY - box.top) * (canvas.height / box.height);
    return {
      x: (deviceX - view.offsetX) / view.destW * ARENA.width,
      y: (deviceY - view.offsetY) / view.destH * ARENA.height,
    };
  }

  function hitSlot(clientX, clientY) {
    const point = pointFromClient(clientX, clientY);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return -1;
    if (point.x < 0 || point.y < 0 || point.x >= ARENA.width || point.y >= ARENA.height) return -1;
    return hitSlotAt(point.x, point.y);
  }

  function presentationDt(state) {
    const time = finite(state?.time);
    if (time == null) return 0;
    if (lastSim == null) {
      lastSim = time;
      return 0;
    }
    const dt = time - lastSim;
    lastSim = time;
    if (!(dt > 0)) return 0;
    return dt > 0.1 ? 0.1 : dt;
  }

  function drawSurgeOverlay(ctx, state, time, reduced) {
    const timer = Math.max(state.surge?.shieldTimer || 0, state.fence?.shieldTimer || 0);
    if (!(timer > 0)) return;
    const ratio = clamp(timer / 3, 0, 1);
    const elapsed = Math.max(0, 3 - timer);
    const shimmer = reduced ? 0.85 : (0.76 + 0.24 * Math.sin(time * 16));

    if (!isRichCtx(ctx)) {
      ctx.fillStyle = '#78e4ff';
      ctx.fillRect(0, ARENA.fenceY - 10, ARENA.width, 6);
      return;
    }

    ctx.save();
    const domeGrad = ctx.createLinearGradient(0, ARENA.fenceY - 22, 0, ARENA.fenceY);
    domeGrad.addColorStop(0, 'rgba(104, 232, 255, 0)');
    domeGrad.addColorStop(1, `rgba(104, 232, 255, ${(0.34 * shimmer).toFixed(3)})`);
    ctx.fillStyle = domeGrad;
    ctx.beginPath();
    ctx.moveTo(0, ARENA.fenceY);
    ctx.quadraticCurveTo(ARENA.width / 2, ARENA.fenceY - 24, ARENA.width, ARENA.fenceY);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = `rgba(176, 248, 255, ${(0.92 * shimmer).toFixed(3)})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(8, ARENA.fenceY - 6);
    ctx.quadraticCurveTo(ARENA.width / 2, ARENA.fenceY - 19, ARENA.width - 8, ARENA.fenceY - 6);
    ctx.stroke();

    const bw = (ARENA.width - 52) * ratio;
    if (bw > 1) {
      rRect(ctx, 26, ARENA.fenceY - 15, bw, 3, 1.5);
      ctx.fillStyle = '#ffd862';
      ctx.fill();
    }

    if (elapsed < 0.58) {
      const progress = elapsed / 0.58;
      const waveY = ARENA.fenceY - progress * 265;
      const fade = 1 - progress;
      ctx.strokeStyle = `rgba(120, 236, 255, ${(0.45 * fade).toFixed(3)})`;
      ctx.lineWidth = 14 * fade + 4;
      ctx.beginPath();
      ctx.moveTo(0, waveY + 18);
      ctx.quadraticCurveTo(ARENA.width / 2, waveY - 22, ARENA.width, waveY + 18);
      ctx.stroke();
    }
    ctx.restore();
  }

  function paint(ctx, state, ui, now, frameDt) {
    const reduced = !!(ui.settings && ui.settings.reducedMotion) || !!ui.reducedMotion;
    const selected = normalizeSlot(ui.selectedSlot);
    const showRange = ui.range !== false;
    const time = finite(state?.time) ?? 0;
    const visualTime = reduced ? Math.round(time * 8) / 8 : time;
    const flashSpan = reduced ? 80 : FLASH_MS;
    const lang = ui.lang || ui.language || ui.settings?.language
      || state?.profileSnapshot?.language || state?.profileSnapshot?.settings?.language || 'en';
    effects.setLanguage(lang);
    rangeCache.valid = false;

    enableSmooth(ctx);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.fillStyle = FIELD;
    ctx.fillRect(0, 0, ARENA.width, ARENA.height);
    if (!state) {
      isolate(ctx, () => effects.draw(ctx, { reducedMotion: reduced, lang }));
      return;
    }

    // Smooth camera shake on Boss slams, Nukes, Instakills & Shockwaves
    const shakeStr = !reduced && shakeAt != null ? cueStrength(shakeAt, now, 300) : 0;
    const shakeX = shakeStr > 0 ? Math.sin(now * 0.085) * shakeAmp * shakeStr : 0;
    const shakeY = shakeStr > 0 ? Math.cos(now * 0.11) * shakeAmp * 0.7 * shakeStr : 0;
    if (shakeX || shakeY) {
      ctx.save();
      ctx.translate(shakeX, shakeY);
    }

    try {
      // 1. Ground / World Layer (20 Chapter Biomes, Bastion Wall, Wall Immunity, Commander Deck)
      isolate(ctx, () => drawWorld(ctx, state, { time: visualTime, reducedMotion: reduced }));

      // 2. Ground Hazards Layer (Fire Moat, Fuel Fire, Mines, Electric Fence, Ice Storm, Armored Car)
      const clouds = Array.isArray(state.clouds) ? state.clouds : [];
      const cloudStart = Math.max(0, clouds.length - MAX_CLOUDS);
      for (let i = cloudStart; i < clouds.length; i++) {
        if (clouds[i]) drawCloud(ctx, clouds[i], i, visualTime, reduced);
      }
      if (Array.isArray(state.hazards) && state.hazards.length) {
        isolate(ctx, () => drawHazardsGround(ctx, state.hazards, visualTime, reduced));
      }
      drawSweepers(ctx, state, visualTime, reduced);

      // 3. Soft Range Wash (if slot selected)
      if (showRange) drawRange(ctx, state, selected, false, warned, rangeCache);

      // Partition enemies into Ground vs Air layers!
      const enemies = orderedEnemies(state);
      const groundEntries = [];
      const airEntries = [];
      const enemiesById = Object.create(null);
      let leadEnemy = null;

      for (let i = 0; i < enemies.length; i++) {
        const enemy = enemies[i];
        if (enemy.id != null) enemiesById[enemy.id] = enemy;
        if (!enemy.dead && enemy.hp > 0 && !enemy.burrowed && (!leadEnemy || enemy.y > leadEnemy.y)) {
          leadEnemy = enemy;
        }
        const entry = { enemy, anchor: enemyAnchor(enemy) };
        if (isAirEnemy(enemy)) airEntries.push(entry);
        else groundEntries.push(entry);
      }

      // 4. Ground Enemies Layer
      for (let i = 0; i < groundEntries.length; i++) {
        const { enemy, anchor } = groundEntries[i];
        const flash = enemyFlash(enemy, hits, now, flashSpan);
        isolate(ctx, () => {
          if (enemy.phased === true) ctx.globalAlpha = 0.42;
          drawEnemy(ctx, enemy, anchor.x, anchor.y, { time: visualTime, scale: 1, flash, reducedMotion: reduced });
          if (enemy.phased === true) ctx.globalAlpha = 1;
        });
        if (!enemy.dead && !enemy.burrowed) {
          drawEnemyStatusOverlays(ctx, enemy, anchor.x, anchor.y, { time: visualTime, reducedMotion: reduced });
          if (enemy.wardShield > 0) drawWardBubble(ctx, enemy, anchor);
          if (enemy.leapTimer > 0) drawLeapMark(ctx, enemy, anchor);
          if (enemy.chargeGap > 0 || enemy.chargeTimer > 0) drawChargeMark(ctx, enemy, anchor);
        }
      }

      // 5. Air Enemy Shadows Layer (projected cleanly onto ground ABOVE ground hazards & ground mobs)
      for (let i = 0; i < airEntries.length; i++) {
        const { enemy, anchor } = airEntries[i];
        if (!enemy.dead) drawAirShadow(ctx, enemy, anchor.x, anchor.y, { time: visualTime, reducedMotion: reduced });
      }

      // 6. Air Enemies Layer (floating elevated above ground layer!)
      for (let i = 0; i < airEntries.length; i++) {
        const { enemy, anchor } = airEntries[i];
        const flash = enemyFlash(enemy, hits, now, flashSpan);
        isolate(ctx, () => {
          drawEnemy(ctx, enemy, anchor.x, anchor.y, {
            time: visualTime, scale: 1, flash, reducedMotion: reduced, skipShadow: true,
          });
        });
        if (!enemy.dead) {
          drawEnemyStatusOverlays(ctx, enemy, anchor.x, anchor.y, { time: visualTime, reducedMotion: reduced });
        }
      }

      // 7. Projectiles Layer
      const projectiles = Array.isArray(state.projectiles) ? state.projectiles : [];
      const visibleShots = [];
      const shotStart = Math.max(0, projectiles.length - MAX_PROJECTILES);
      for (let i = shotStart; i < projectiles.length; i++) {
        const projectile = projectiles[i];
        if (!projectile || !Number.isFinite(projectile.x) || !Number.isFinite(projectile.y)) continue;
        if (finite(projectile.life) != null && projectile.life <= 0) continue;
        if (projectile.x < -56 || projectile.y < -56 || projectile.x > ARENA.width + 56 || projectile.y > ARENA.height + 56) continue;
        visibleShots.push(projectile);
      }
      const targeted = Object.create(null);
      for (let i = 0; i < visibleShots.length; i++) {
        const projectile = visibleShots[i];
        if (projectile.targetId != null) targeted[projectile.targetId] = true;
        drawProjectile(ctx, projectile, projectile.targetId != null ? enemiesById[projectile.targetId] : null, reduced);
      }

      // 8. Overhead Hazards & Beams Layer (Ray, Wave, Guided Laser, Cyclones, Drones, Airstrike/Nuke)
      if (Array.isArray(state.hazards) && state.hazards.length) {
        isolate(ctx, () => drawHazardsOverhead(ctx, state.hazards, visualTime, reduced));
      }
      drawBeams(ctx, state, visualTime, reduced);

      // 9. Smooth Hero Aim Tracking + Manual Aim Laser Sight & Reticle
      const heroX = finite(state.hero?.x) ?? HERO_POS.x;
      const heroY = finite(state.hero?.y) ?? HERO_POS.y;
      const manualAim = state.manualAim;
      const recentlyShot = heroShotAt != null && (now - heroShotAt) < 420;
      if (manualAim && manualAim.active === true && finite(manualAim.x) != null && finite(manualAim.y) != null) {
        heroAimTarget = clamp(Math.atan2(manualAim.y - heroY, manualAim.x - heroX), -Math.PI * 0.94, -Math.PI * 0.06);
      } else if (finite(state.hero?.angle) != null && !recentlyShot) {
        heroAimTarget = clamp(state.hero.angle, -Math.PI * 0.94, -Math.PI * 0.06);
      } else if (!recentlyShot && leadEnemy) {
        heroAimTarget = clamp(Math.atan2(leadEnemy.y - heroY, leadEnemy.x - heroX), -Math.PI * 0.94, -Math.PI * 0.06);
      } else if (!recentlyShot && !leadEnemy) {
        heroAimTarget = -Math.PI / 2;
      }
      const aimFactor = reduced ? 1 : clamp(frameDt * 18, 0.22, 0.62);
      heroAimAngle = lerpAngle(heroAimAngle, heroAimTarget, aimFactor);
      const heroRecoil = heroShotAt != null ? cueStrength(heroShotAt, now, reduced ? 65 : 125) : 0;

      if (manualAim && manualAim.active === true) {
        isolate(ctx, () => drawManualAim(ctx, heroX + 6, heroY - 6, manualAim, state.gun?.element || 'physical', visualTime, reduced));
      }

      // 10. Center Wall Gunner (Hero)
      const slots = Array.isArray(state.slots) ? state.slots : [];
      let drewHero = false;
      for (let index = 0; index < slots.length; index++) {
        const slot = slots[index];
        const unit = slot?.unit;
        if (!unit) continue;
        const isHero = unit.kind === 'hero' || unit.type === 'hero';
        if (isHero) drewHero = true;
        const size = measureDefender(unit);
        const origin = slotCenter(slot, index);
        const anchorX = origin.x;
        const anchorY = isHero ? origin.y + 18 : origin.y + size.height / 2;
        const flash = unitFlash(unit.id, shots, now, flashSpan);
        isolate(ctx, () => drawDefender(ctx, unit, anchorX, anchorY, {
          time: visualTime,
          scale: 1,
          flash,
          reducedMotion: reduced,
          aimAngle: isHero ? heroAimAngle : -Math.PI / 2,
          recoil: isHero ? heroRecoil : 0,
          gun: isHero ? state.gun : null,
          learnedSkills: isHero ? state.learnedSkills : null,
          upgrades: state.upgrades || unit.upgrades,
        }));
      }
      if (!drewHero && state.hero) {
        isolate(ctx, () => drawDefender(ctx, { kind: 'hero', type: 'hero' }, heroX, heroY + 18, {
          time: visualTime,
          scale: 1,
          flash: 0,
          reducedMotion: reduced,
          aimAngle: heroAimAngle,
          recoil: heroRecoil,
          gun: state.gun,
          learnedSkills: state.learnedSkills,
          upgrades: state.upgrades,
        }));
      }

      // 11. Range Ring Stroke Overlay (if selected)
      if (showRange) drawRange(ctx, state, selected, true, warned, rangeCache);

      // 12. Enemy HP Bars, Target Reticles & Status Badges
      const allEntries = [...groundEntries, ...airEntries];
      for (let i = 0; i < allEntries.length; i++) {
        const { enemy, anchor } = allEntries[i];
        if (enemy.dead || enemy.burrowed) continue;
        const cue = enemyCueLayout(enemy, anchor);
        const fresh = enemyFlash(enemy, hits, now, flashSpan) > 0.4;
        const maxHp = Number.isFinite(enemy.maxHp) && enemy.maxHp > 0 ? enemy.maxHp : null;
        const low = maxHp != null && Number.isFinite(enemy.hp) && enemy.hp / maxHp <= 0.28;
        const emphasize = fresh || (!reduced && low && Math.floor(visualTime * 6) % 2 === 0);
        drawHpBar(ctx, cue.barX, cue.barY, cue.barW, enemy.hp, enemy.maxHp, emphasize, cue.isBoss, cue.isElite);
        if (Number.isFinite(enemy.hp) && (fresh || targeted[enemy.id] === true)) {
          drawTargetMark(ctx, cue.barX, cue.barY, cue.barW, cue.isBoss);
        }
        drawStatuses(ctx, enemy, anchor.x, cue.statusY);
      }

      // 13. Wall Surge / Shield Flash & Wall HP Bar
      drawSurgeOverlay(ctx, state, visualTime, reduced);
      const aegisFlash = wallImmuneAt != null ? cueStrength(wallImmuneAt, now, reduced ? 120 : 240) : 0;
      if (aegisFlash > 0 && isRichCtx(ctx)) {
        ctx.save();
        ctx.strokeStyle = `rgba(140, 244, 255, ${(0.9 * aegisFlash).toFixed(3)})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(8, ARENA.fenceY - 6);
        ctx.quadraticCurveTo(ARENA.width / 2, ARENA.fenceY - 18, ARENA.width - 8, ARENA.fenceY - 6);
        ctx.stroke();
        ctx.restore();
      }
      drawFence(ctx, state, visualTime, cueStrength(fenceAt, now, reduced ? 100 : 200), reduced);

      // 14. Crimson Horizon Pulse on Boss / Elite Wave Warning
      const hordeStr = hordeAt != null ? cueStrength(hordeAt, now, reduced ? 500 : 1500) : 0;
      if (hordeStr > 0 && isRichCtx(ctx)) {
        const beat = reduced ? 0.65 : (0.55 + 0.45 * Math.sin(now * 0.018));
        ctx.save();
        const grad = ctx.createLinearGradient(0, 0, 0, 68);
        grad.addColorStop(0, `rgba(236, 56, 48, ${(0.42 * hordeStr * beat).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(236, 56, 48, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, ARENA.width, 68);
        ctx.restore();
      }

      // 15. Transient Run Effects (`run.effects`) + Particles, Damage Numbers & Text Popups
      if (Array.isArray(state.effects) && state.effects.length) {
        isolate(ctx, () => drawRunEffects(ctx, state.effects, visualTime, reduced));
      }
      isolate(ctx, () => effects.draw(ctx, { reducedMotion: reduced, lang }));
    } finally {
      if (shakeX || shakeY) ctx.restore();
    }
  }

  function draw(state, ui) {
    if (destroyed) return;
    const viewUi = ui && typeof ui === 'object' ? ui : {};
    resize();
    const now = nowMs();
    const frameDt = lastFrameMs == null ? 1 / 60 : clamp((now - lastFrameMs) / 1000, 0.001, 0.1);
    lastFrameMs = now;

    pruneList(hits, now);
    pruneList(shots, now);
    if (fenceAt != null && now - fenceAt > CUE_MS) fenceAt = null;
    if (wallImmuneAt != null && now - wallImmuneAt > 260) wallImmuneAt = null;
    if (heroShotAt != null && now - heroShotAt > 460) heroShotAt = null;
    if (shakeAt != null && now - shakeAt > 300) { shakeAt = null; shakeAmp = 0; }
    if (hordeAt != null && now - hordeAt > 1500) hordeAt = null;

    if (state && seenRun && state.runId !== runId) {
      effects.clear();
      resetCues();
      lastSim = finite(state.time);
      if (pending.length) {
        const batch = pending.slice();
        effects.ingest(batch);
        remember(batch);
      }
    }
    if (state) {
      seenRun = true;
      runId = state.runId;
    }
    pending = [];
    effects.update(presentationDt(state));

    enableSmooth(display);
    display.setTransform(1, 0, 0, 1, 0, 0);
    display.globalAlpha = 1;
    display.fillStyle = LETTERBOX;
    display.fillRect(0, 0, canvas.width, canvas.height);

    display.setTransform(view.destW / ARENA.width, 0, 0, view.destH / ARENA.height, view.offsetX, view.offsetY);
    enableSmooth(display);
    display.save();
    if (typeof display.beginPath === 'function' && typeof display.rect === 'function' && typeof display.clip === 'function') {
      display.beginPath();
      display.rect(0, 0, ARENA.width, ARENA.height);
      display.clip();
    }
    paint(display, state, viewUi, now, frameDt);
    display.restore();
  }

  function ingestEvents(events) {
    if (destroyed) return;
    const batch = normalizeBatch(events);
    if (!batch.length) return;
    for (let i = 0; i < batch.length; i++) pending.push(batch[i]);
    if (pending.length > MAX_BATCH) pending.splice(0, pending.length - MAX_BATCH);
    effects.ingest(batch);
    remember(batch);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    effects.clear();
    resetCues();
    pending = [];
  }

  return { draw, render: draw, ingestEvents, resize, destroy, pointFromClient, hitSlot };
}
