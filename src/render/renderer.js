/**
 * Fencefall — Pseudo-3D (2.5D) Elevated-Rampart Battlefield Renderer (360×640 logical space).
 * GTA 6 Vice-Noir × Cyberpunk 2077 Night City Cinematography & Lighting Pipeline.
 *
 * Orchestrates strict 3D elevation depth layering:
 *   1. World Sky, Neon Skyline, Perspective Wet-Asphalt Boulevard & Lower Perimeter Fence (`drawWorld`)
 *   2. Ground Hazards, Projected Legacy Clouds & Armored Vehicles (`drawHazardsGround`, `drawSweepers`)
 *   3. Perspective Ground Range Wash (`drawRange`)
 *   4. Ground Enemies sorted back-to-front by `wy` (projected with nonlinear scale, aerial fog & rim light)
 *   5. Air Enemy Ground Shadows (projected flat on perspective street)
 *   6. Elevated Air Enemies (projected at altitude `wz`)
 *   7. Elevated Rampart Parapet & Command Deck Foreground (`drawRampartForeground` — occludes lower-fence trench!)
 *   8. 3D Downward Manual Aim Laser Sight + Hero & Rampart Defenders standing HIGH on the rampart deck
 *   9. 3D Ballistic Projectiles (descending from elevated rampart muzzle to target `wz`, wet-road glints & true 3D angles)
 *  10. Overhead Hazards, Beams, Drones & Airstrikes (`drawHazardsOverhead`, `drawBeams`)
 *  11. Perspective Range Ring Stroke Overlay (`drawRange`)
 *  12. Perspective-Scaled Cyberpunk Enemy HP Bars, Target Lock Brackets & Status Badges
 *  13. 3D Holographic Wall Shield Dome, Aegis Deflection Arc & Rampart Wall Integrity Bar (`drawFence`)
 *  14. Boss/Horde Horizon Warning Pulse + Transient Run Effects & Floating Combat Numbers (`drawRunEffects`, `effects.draw`)
 *  15. Cinematic Neo-Noir Post-Processing Pass (gunfire/explosion light bounce, foreground weather, lens vignette)
 *
 * Simulation state and gameplay RNG are strictly read-only.
 */

import * as worldRender from './world.js';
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
import {
  CAMERA_3D,
  projectPoint,
  unprojectScreen,
  roadEdgesAtWorldY,
  projectSpan,
  projectVelocityAngle,
  getBiomeLighting,
  rgba,
  lerpColor,
} from './camera3d.js';
import { getUnitStats } from '../data/towers.js';
import { ARENA, HERO_POS, clamp, hitSlot as hitSlotAt, slotGeometry } from '../shared.js';

const LETTERBOX = '#060910';
const FIELD = '#090e18';
const INK = '#0c1118';
const MAX_CUES = 64;
const MAX_BATCH = 200;
const MAX_PROJECTILES = 360;
const MAX_ENEMIES = 420;
const MAX_CLOUDS = 32;
const MAX_FLASHES = 18;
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

const ELEMENT_BLOOM = Object.freeze({
  physical: '#ffb84a',
  fire: '#ff5e22',
  ice: '#56ecff',
  frost: '#56ecff',
  electric: '#5ce4ff',
  lightning: '#ffe84c',
  wind: '#5effb8',
  energy: '#d86eff',
});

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

function chamferRect(ctx, x, y, w, h, cut = 3) {
  const c = Math.max(0, Math.min(cut, w * 0.4, h * 0.4));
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

function pushCapped(list, item, max = MAX_CUES) {
  list.push(item);
  if (list.length > max) list.splice(0, list.length - max);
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

function hasLiveBoss(state) {
  if (!state) return false;
  if (state.director?.hasBoss === true) return true;
  if (Array.isArray(state.enemies)) {
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (e && !e.dead && (e.isBoss || e.kind === 'boss' || String(e.kind || '').startsWith('boss_'))) {
        return true;
      }
    }
  }
  return false;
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
// FALLBACK ELEVATED RAMPART FOREGROUND (used only if world.js lacks export)
// =========================================================================
function drawFallbackRampartForeground(ctx, state, opts) {
  const lighting = opts?.lighting || getBiomeLighting(state);
  const topY = CAMERA_3D.parapetTopY;
  const botY = CAMERA_3D.parapetBottomY;
  const w = CAMERA_3D.width;
  const h = CAMERA_3D.height;
  const muzzle = clamp(opts?.muzzleFlash || 0, 0, 1);

  if (!isRichCtx(ctx)) {
    ctx.fillStyle = '#1b2430';
    ctx.fillRect(0, topY, w, h - topY);
    return;
  }

  ctx.save();
  // Drop shadow falling downward onto the lower fence trench (proves high elevation!)
  const drop = ctx.createLinearGradient(0, topY - 14, 0, topY);
  drop.addColorStop(0, 'rgba(3, 5, 10, 0)');
  drop.addColorStop(1, 'rgba(3, 5, 10, 0.72)');
  ctx.fillStyle = drop;
  ctx.fillRect(0, topY - 14, w, 14);

  // Elevated concrete & gunmetal parapet battlement cap
  const capGrad = ctx.createLinearGradient(0, topY, 0, botY);
  capGrad.addColorStop(0, '#3a4658');
  capGrad.addColorStop(0.22, '#222b38');
  capGrad.addColorStop(0.75, '#151c27');
  capGrad.addColorStop(1, '#0c111a');
  ctx.fillStyle = capGrad;
  ctx.fillRect(0, topY, w, botY - topY);

  // Crisp glowing neon tactical bevel strip along parapet rim
  ctx.fillStyle = rgba(lighting.neonPrimary, 0.62 + muzzle * 0.28);
  ctx.fillRect(0, topY, w, 2);
  ctx.fillStyle = rgba(lighting.neonSecondary, 0.35);
  ctx.fillRect(0, botY - 2, w, 1.5);

  // Battlement embrasures / steel plates
  for (let bx = 12; bx < w - 12; bx += 44) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fillRect(bx, topY + 4, 28, botY - topY - 8);
    ctx.fillStyle = 'rgba(4, 8, 14, 0.6)';
    ctx.fillRect(bx + 28, topY + 2, 3, botY - topY - 4);
  }

  // Elevated Command Deck floor plating
  const deckGrad = ctx.createLinearGradient(0, botY, 0, h);
  deckGrad.addColorStop(0, '#131a26');
  deckGrad.addColorStop(0.45, '#192230');
  deckGrad.addColorStop(1, '#0e141e');
  ctx.fillStyle = deckGrad;
  ctx.fillRect(0, botY, w, h - botY);

  // Subtle perspective deck panel seams
  ctx.strokeStyle = rgba(lighting.neonPrimary, 0.14);
  ctx.lineWidth = 1;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(w * 0.5 + i * 44, botY);
    ctx.lineTo(w * 0.5 + i * 58, h);
    ctx.stroke();
  }

  // Central Hero firing pad ring
  const padGrad = ctx.createRadialGradient(180, CAMERA_3D.deckHeroY + 12, 8, 180, CAMERA_3D.deckHeroY + 12, 56);
  padGrad.addColorStop(0, rgba(lighting.neonPrimary, 0.18 + muzzle * 0.14));
  padGrad.addColorStop(1, rgba(lighting.neonPrimary, 0));
  ctx.fillStyle = padGrad;
  ctx.beginPath();
  ctx.ellipse(180, CAMERA_3D.deckHeroY + 12, 56, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// =========================================================================
// PERSPECTIVE-SCALED CYBERPUNK HP BARS, TARGET LOCK & STATUS BADGES
// =========================================================================
function drawHpBar(ctx, x, y, width, hp, maxHp, emphasize, isBoss = false, isElite = false, uiScale = 1) {
  if (!Number.isFinite(hp)) return;
  const max = Number.isFinite(maxHp) && maxHp > 0 ? maxHp : Math.max(hp, 1);
  const ratio = clamp(hp / max, 0, 1);
  const sc = clamp(uiScale, 0.62, 1.18);
  const barH = (isBoss ? 6.4 : isElite ? 5.0 : HP_FILL) * Math.max(0.72, sc);
  const fillW = Math.max(0, Math.min(width, width * ratio));

  if (!isRichCtx(ctx)) {
    ctx.fillStyle = '#101418';
    ctx.fillRect(Math.round(x - 1), Math.round(y - 1), Math.round(width + 2), Math.round(barH + 2));
    ctx.fillStyle = ratio > 0.55 ? '#6cd458' : ratio > 0.28 ? '#f4c046' : '#ef5244';
    if (fillW > 0) ctx.fillRect(Math.round(x), Math.round(y), Math.round(fillW), Math.round(barH));
    return;
  }

  ctx.save();
  // Chamfered obsidian Cyberpunk tactical plate
  chamferRect(ctx, x - 1.4, y - 1.3, width + 2.8, barH + 2.6, isBoss ? 2.5 : 1.6);
  ctx.fillStyle = 'rgba(6, 10, 18, 0.88)';
  ctx.fill();
  ctx.strokeStyle = isBoss
    ? 'rgba(255, 76, 104, 0.92)'
    : isElite
      ? 'rgba(255, 206, 86, 0.88)'
      : 'rgba(120, 232, 255, 0.45)';
  ctx.lineWidth = isBoss ? 1.35 : isElite ? 1.15 : 0.85;
  ctx.stroke();

  if (fillW > 0.5) {
    const grad = ctx.createLinearGradient(x, y, x, y + barH);
    if (isBoss) {
      grad.addColorStop(0, emphasize ? '#ffd8d2' : '#ff4c6a');
      grad.addColorStop(1, emphasize ? '#ff6478' : '#a8122d');
    } else if (isElite) {
      grad.addColorStop(0, emphasize ? '#fff5be' : '#ffd85a');
      grad.addColorStop(1, emphasize ? '#f6b432' : '#c06d10');
    } else if (ratio > 0.55) {
      grad.addColorStop(0, emphasize ? '#d6fff4' : '#58f2a8');
      grad.addColorStop(1, emphasize ? '#6ae49c' : '#1fa064');
    } else if (ratio > 0.28) {
      grad.addColorStop(0, emphasize ? '#fff0a4' : '#ffcf54');
      grad.addColorStop(1, emphasize ? '#f2a832' : '#c67014');
    } else {
      grad.addColorStop(0, emphasize ? '#ffd4ca' : '#ff5652');
      grad.addColorStop(1, emphasize ? '#f04e48' : '#b21a24');
    }
    chamferRect(ctx, x, y, fillW, barH, isBoss ? 1.6 : 1.0);
    ctx.fillStyle = grad;
    ctx.fill();

    // Crisp top specular highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.fillRect(x + 0.6, y + 0.4, Math.max(0, fillW - 1.2), Math.max(0.8, barH * 0.36));

    // Boss armor notches
    if (isBoss && width >= 44) {
      ctx.fillStyle = 'rgba(6, 10, 18, 0.55)';
      for (let k = 1; k < 4; k++) {
        ctx.fillRect(x + (width * k) / 4 - 0.5, y, 1, barH);
      }
    }
  }
  ctx.restore();
}

function drawTargetMark(ctx, x, y, width, isBoss = false, uiScale = 1) {
  const sc = clamp(uiScale, 0.62, 1.18);
  const h = (isBoss ? 6.4 : HP_FILL) * Math.max(0.72, sc);
  if (!isRichCtx(ctx)) {
    ctx.fillStyle = '#fff6c8';
    ctx.fillRect(Math.round(x - 4), Math.round(y - 1), 2, 2);
    ctx.fillRect(Math.round(x + width + 2), Math.round(y - 1), 2, 2);
    return;
  }
  const pad = 2.4 * sc;
  const arm = 2.6 * sc;
  ctx.save();
  ctx.strokeStyle = isBoss ? '#ff587a' : '#4cf4ff';
  ctx.lineWidth = 1.35 * Math.max(0.8, sc);
  ctx.beginPath();
  ctx.moveTo(x - pad, y - 2.0); ctx.lineTo(x - pad - arm, y - 2.0); ctx.lineTo(x - pad - arm, y + h + 2.0); ctx.lineTo(x - pad, y + h + 2.0);
  ctx.moveTo(x + width + pad, y - 2.0); ctx.lineTo(x + width + pad + arm, y - 2.0); ctx.lineTo(x + width + pad + arm, y + h + 2.0); ctx.lineTo(x + width + pad, y + h + 2.0);
  ctx.stroke();
  ctx.restore();
}

function drawStatusIcon(ctx, type, cx, cy, r) {
  if (!isRichCtx(ctx)) {
    ctx.fillStyle = type === 'burn' ? '#ff6a28' : type === 'poison' ? '#70d448' : (type === 'freeze' || type === 'slow' || type === 'frostbite') ? '#78e6ff' : type === 'vulnerable' ? '#d86eff' : '#ffe25a';
    ctx.fillRect(Math.round(cx - 2), Math.round(cy - 2), 4, 4);
    return;
  }
  const rimCol = type === 'burn' ? '#ff7432'
    : type === 'poison' ? '#7eff54'
    : (type === 'freeze' || type === 'slow' || type === 'frostbite') ? '#64f0ff'
    : type === 'paralyze' ? '#ffe84c'
    : type === 'vulnerable' ? '#e26eff'
    : '#ffd862';

  ctx.save();
  ctx.fillStyle = 'rgba(7, 12, 22, 0.90)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rimCol;
  ctx.lineWidth = 0.95;
  ctx.stroke();

  if (type === 'burn') {
    ctx.fillStyle = '#ff6824';
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.65);
    ctx.quadraticCurveTo(cx + r * 0.6, cy, cx, cy + r * 0.62);
    ctx.quadraticCurveTo(cx - r * 0.6, cy, cx, cy - r * 0.65);
    ctx.fill();
  } else if (type === 'freeze' || type === 'slow' || type === 'frostbite') {
    ctx.strokeStyle = type === 'freeze' ? '#ffffff' : '#8ef4ff';
    ctx.lineWidth = Math.max(0.9, r * 0.24);
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI) / 3;
      const dx = Math.cos(a) * r * 0.58;
      const dy = Math.sin(a) * r * 0.58;
      ctx.beginPath(); ctx.moveTo(cx - dx, cy - dy); ctx.lineTo(cx + dx, cy + dy); ctx.stroke();
    }
  } else if (type === 'paralyze') {
    ctx.strokeStyle = '#ffe84c';
    ctx.lineWidth = Math.max(1.0, r * 0.28);
    ctx.beginPath();
    ctx.moveTo(cx + r * 0.2, cy - r * 0.58);
    ctx.lineTo(cx - r * 0.34, cy + r * 0.08);
    ctx.lineTo(cx + r * 0.28, cy + r * 0.08);
    ctx.lineTo(cx - r * 0.2, cy + r * 0.62);
    ctx.stroke();
  } else if (type === 'vulnerable') {
    ctx.strokeStyle = '#e072ff';
    ctx.lineWidth = Math.max(0.9, r * 0.24);
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.46, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - r * 0.64, cy); ctx.lineTo(cx + r * 0.64, cy); ctx.stroke();
  } else if (type === 'poison') {
    ctx.fillStyle = '#7eff54';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.46, 0, Math.PI * 2); ctx.fill();
  } else if (type === 'stun') {
    ctx.fillStyle = '#ffe252';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.46, 0, Math.PI * 2); ctx.fill();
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

function drawStatuses(ctx, enemy, anchorX, y, uiScale = 1) {
  const shown = collectActiveStatuses(enemy);
  if (!shown.length) return;
  const cell = STATUS_CELL * clamp(uiScale, 0.68, 1.12);
  const r = cell * 0.5;
  const stride = cell + 2;
  const totalW = shown.length * stride - 2;
  let cx = anchorX - totalW / 2 + r;
  const cy = y + r;
  for (let i = 0; i < shown.length; i++) {
    drawStatusIcon(ctx, shown[i], cx, cy, r);
    cx += stride;
  }
}

// =========================================================================
// 3D BALLISTIC PROJECTILE PROJECTION & NEON-NOIR RENDERING
// =========================================================================
function isEnemyProjectile(p) {
  return p.team === 'enemy' || p.owner === 'enemy' || p.kind === 'enemy_shot' || p.kind === 'boss_bolt';
}

function projectProjectilePos(p, target, muzzle) {
  const wx = p.x;
  const wy = p.y;
  const pKind = String(p.kind || '');
  const enemyShot = isEnemyProjectile(p);

  if (enemyShot) {
    const clampedY = clamp(wy, CAMERA_3D.worldMinY, ARENA.fenceY);
    const subKind = String(p.projectileKind || p.subKind || pKind);
    const u = clamp(clampedY / ARENA.fenceY, 0, 1);
    let wz = 14;
    if (subKind === 'stinger' || subKind === 'queen_stinger') {
      wz = 28 - 14 * u;
    } else if (subKind === 'basketball' || subKind === 'tennis') {
      wz = 14 + 26 * Math.sin(u * Math.PI);
    } else if (subKind === 'chaos_bolt' || pKind === 'boss_bolt') {
      wz = 20 + 6 * Math.sin(u * Math.PI * 2);
    } else {
      wz = 13 + 12 * Math.sin(u * Math.PI);
    }
    const ground = projectPoint(wx, clampedY, 0);
    const pos = projectPoint(wx, clampedY, wz);
    return { sx: pos.sx, sy: pos.sy, scale: pos.scale, depth: pos.depth, fog: pos.fog, wz, groundSx: ground.sx, groundSy: ground.sy, onDeck: false };
  }

  // Player / Hero / Skill projectile: smooth 3D descent from elevated rampart muzzle down to target wz!
  const isAirBlade = pKind === 'air_blade';
  const isMissile = pKind === 'thermobaric' || pKind === 'interceptor_missile';
  const isSplit = pKind === 'split_bullet' || (Array.isArray(p.tags) && p.tags.includes('split'));
  const targetIsAir = target && isAirEnemy(target);
  const targetWz = targetIsAir
    ? enemyAltitude(target) * 1.15 + 10
    : isAirBlade ? 18 : 14;

  // Elevation clearance over the lower perimeter fence (descending smoothly from heroElevationZ = 74 on rampart!)
  const wzAtFence = isSplit ? targetWz : isMissile ? 34 : targetIsAir ? 32 : 26;

  if (wy > ARENA.fenceY) {
    // Smooth bridge across the rampart parapet from elevated gun barrel muzzle to street entry plane
    const muzzleWorldY = HERO_POS.y - 10;
    const frac = clamp((wy - ARENA.fenceY) / Math.max(1, muzzleWorldY - ARENA.fenceY), 0, 1);
    const pFence = projectPoint(wx, ARENA.fenceY, wzAtFence);
    const isHeroSide = Math.abs(wx - HERO_POS.x) < 42;
    const deckP = projectPoint(wx, wy, 0);
    const startSx = isHeroSide ? (muzzle.sx + (wx - HERO_POS.x) * 0.45) : deckP.sx;
    const startSy = isHeroSide ? muzzle.sy : (deckP.sy - 28 * deckP.scale);
    const sx = pFence.sx + (startSx - pFence.sx) * frac;
    const sy = pFence.sy + (startSy - pFence.sy) * frac;
    const scale = pFence.scale + (CAMERA_3D.deckScale - pFence.scale) * frac;
    return {
      sx,
      sy,
      scale,
      depth: 1,
      fog: 0,
      wz: wzAtFence + (CAMERA_3D.heroElevationZ - wzAtFence) * frac,
      groundSx: pFence.sx,
      groundSy: CAMERA_3D.fenceBaseY,
      onDeck: frac > 0.25,
    };
  }

  const clampedY = clamp(wy, CAMERA_3D.worldMinY, ARENA.fenceY);
  const u = clamp(clampedY / ARENA.fenceY, 0, 1);
  const arcBoost = isMissile ? Math.sin(u * Math.PI) * 30 : 0;
  const wz = targetWz + (wzAtFence - targetWz) * Math.pow(u, 1.35) + arcBoost;
  const ground = projectPoint(wx, clampedY, 0);
  const pos = projectPoint(wx, clampedY, wz);
  return {
    sx: pos.sx,
    sy: pos.sy,
    scale: pos.scale,
    depth: pos.depth,
    fog: pos.fog,
    wz,
    groundSx: ground.sx,
    groundSy: ground.sy,
    onDeck: false,
  };
}

function drawEnemyProjectile(ctx, p, proj, rich) {
  const x = proj.sx;
  const y = proj.sy;
  const sc = proj.scale;
  const subKind = String(p.projectileKind || p.subKind || p.kind || '');
  if (!rich) {
    ctx.fillStyle = '#ff6848';
    ctx.fillRect(Math.round(p.x - 3), Math.round(p.y - 3), 6, 6);
    return;
  }

  ctx.save();
  // Grounded contact shadow on wet asphalt directly underneath arcing enemy shots
  if (proj.wz > 4 && proj.groundSy <= CAMERA_3D.fenceBaseY + 2) {
    ctx.fillStyle = 'rgba(4, 8, 14, 0.38)';
    ctx.beginPath();
    ctx.ellipse(proj.groundSx, proj.groundSy, Math.max(2.2, 5.2 * sc), Math.max(1.2, 2.4 * sc), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.translate(x, y);
  ctx.scale(sc, sc);

  if (subKind === 'basketball') {
    const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 9);
    glow.addColorStop(0, 'rgba(255, 126, 40, 0.45)');
    glow.addColorStop(1, 'rgba(255, 126, 40, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
    const ballGrad = ctx.createRadialGradient(-1.6, -1.8, 0.8, 0, 0, 5.5);
    ballGrad.addColorStop(0, '#ffb868');
    ballGrad.addColorStop(0.55, '#f0681c');
    ballGrad.addColorStop(1, '#6a2208');
    ctx.fillStyle = ballGrad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, 0, 5.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-4.4, 0); ctx.lineTo(4.4, 0); ctx.stroke();
  } else if (subKind === 'tennis') {
    const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 8);
    glow.addColorStop(0, 'rgba(220, 255, 68, 0.52)');
    glow.addColorStop(1, 'rgba(220, 255, 68, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8ff44';
    ctx.strokeStyle = '#387828';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, 0, 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (subKind === 'zap') {
    const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 10);
    glow.addColorStop(0, 'rgba(132, 244, 255, 0.72)');
    glow.addColorStop(1, 'rgba(84, 200, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffe84c';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (subKind === 'stinger' || subKind === 'queen_stinger') {
    const r = subKind === 'queen_stinger' ? 1.35 : 1;
    ctx.fillStyle = '#a4ff38';
    ctx.strokeStyle = '#204810';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0, 6.5 * r); ctx.lineTo(3.2 * r, -4 * r); ctx.lineTo(-3.2 * r, -4 * r);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  } else if (subKind === 'tentacle') {
    ctx.fillStyle = '#48e8e0';
    ctx.strokeStyle = '#0c4c5c';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, 6.0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d8fffc';
    ctx.beginPath(); ctx.arc(-1.5, -1.5, 2.0, 0, Math.PI * 2); ctx.fill();
  } else if (subKind === 'chaos_bolt' || p.kind === 'boss_bolt') {
    const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 13);
    glow.addColorStop(0, 'rgba(255, 224, 96, 0.85)');
    glow.addColorStop(0.5, 'rgba(210, 52, 255, 0.62)');
    glow.addColorStop(1, 'rgba(140, 20, 220, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e876ff';
    ctx.strokeStyle = '#ffe468';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, 5.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else {
    const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 10);
    glow.addColorStop(0, 'rgba(170, 255, 86, 0.62)');
    glow.addColorStop(1, 'rgba(130, 224, 52, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9cf04e';
    ctx.strokeStyle = '#244a12';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -6.5); ctx.quadraticCurveTo(5, 0, 0, 5.2); ctx.quadraticCurveTo(-5, 0, 0, -6.5);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

function drawProjectile(ctx, projectile, target, muzzle, reduced) {
  const rich = isRichCtx(ctx);
  const proj = projectProjectilePos(projectile, target, muzzle);

  if (isEnemyProjectile(projectile)) {
    drawEnemyProjectile(ctx, projectile, proj, rich);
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

  if (!rich) {
    ctx.fillStyle = color.main;
    ctx.fillRect(
      Math.round(projectile.x - 2 * vScale),
      Math.round(projectile.y - 2 * vScale),
      Math.round(4 * vScale),
      Math.round(4 * vScale)
    );
    return;
  }

  // Compute true projected 3D screen-space flight direction!
  let dx = finite(projectile.vx) ?? 0;
  let dy = finite(projectile.vy) ?? 0;
  if (dx === 0 && dy === 0 && finite(projectile.dirx) != null && finite(projectile.diry) != null) {
    dx = projectile.dirx;
    dy = projectile.diry;
  }
  if (dx === 0 && dy === 0 && target && Number.isFinite(target.x) && Number.isFinite(target.y)) {
    dx = target.x - projectile.x;
    dy = target.y - projectile.y;
  }
  if (dx === 0 && dy === 0) dy = -1;

  let angle;
  if (projectile.y > ARENA.fenceY) {
    const spd = Math.hypot(dx, dy) || 1;
    const step = 10 / spd;
    const nextProj = projectProjectilePos({ ...projectile, x: projectile.x + dx * step, y: projectile.y + dy * step }, target, muzzle);
    angle = Math.atan2(nextProj.sy - proj.sy, nextProj.sx - proj.sx);
  } else {
    angle = projectVelocityAngle(projectile.x, projectile.y, dx, dy, proj.wz, 0);
  }

  const life = finite(projectile.life);
  const alpha = life != null && life < 0.35 ? Math.max(0.3, life / 0.35) : 1;
  const pScale = proj.scale;

  // Wet-asphalt reflection gleam underneath bright projectiles on the boulevard!
  if (!reduced && !proj.onDeck && proj.groundSy <= CAMERA_3D.fenceBaseY + 2 && proj.depth > 0.14) {
    const reflCol = isThermo || elem === 'fire' ? '#ff6a28'
      : isCryo || elem === 'ice' || elem === 'frost' ? '#5ef0ff'
      : isAirBlade ? '#5effb8'
      : elem === 'electric' || elem === 'lightning' ? '#ffe852'
      : '#ffc668';
    ctx.save();
    ctx.globalAlpha = 0.20 * alpha * clamp(proj.depth, 0.2, 1);
    ctx.fillStyle = reflCol;
    ctx.beginPath();
    ctx.ellipse(proj.groundSx, proj.groundSy, Math.max(2.5, 7 * pScale * vScale), Math.max(1.2, 2.4 * pScale), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(proj.sx, proj.sy);
  ctx.rotate(angle);
  ctx.scale(pScale, pScale);

  // 1. Compressed Air Blade — luminous neon-mint wind crescent
  if (isAirBlade) {
    const halfW = clamp((finite(projectile.radius) || 34), 18, 64);
    const bladeGrad = ctx.createLinearGradient(-12, 0, 12, 0);
    bladeGrad.addColorStop(0, 'rgba(99, 226, 160, 0)');
    bladeGrad.addColorStop(0.5, projectile.evolved ? 'rgba(92, 240, 255, 0.84)' : 'rgba(96, 250, 198, 0.78)');
    bladeGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = bladeGrad;
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.quadraticCurveTo(2, -halfW * 0.72, -13, -halfW);
    ctx.quadraticCurveTo(-2, -halfW * 0.4, -4, 0);
    ctx.quadraticCurveTo(-2, halfW * 0.4, -13, halfW);
    ctx.quadraticCurveTo(2, halfW * 0.72, 11, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = projectile.evolved ? '#a6f8ff' : '#dcfff4';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
    return;
  }

  // 2. Thermobaric Missile — high-contrast fiery rocket with volumetric plasma plume
  if (isThermo) {
    const sc = projectile.evolved ? 1.4 : 1.08;
    ctx.scale(sc, sc);
    const glow = ctx.createRadialGradient(-4, 0, 1, -4, 0, 16);
    glow.addColorStop(0, 'rgba(255, 196, 76, 0.65)');
    glow.addColorStop(0.5, 'rgba(255, 92, 24, 0.35)');
    glow.addColorStop(1, 'rgba(255, 64, 16, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(-4, 0, 16, 0, Math.PI * 2); ctx.fill();

    const tail = ctx.createLinearGradient(-26, 0, 0, 0);
    tail.addColorStop(0, 'rgba(255, 86, 22, 0)');
    tail.addColorStop(0.52, 'rgba(255, 134, 32, 0.9)');
    tail.addColorStop(1, '#fff6b0');
    ctx.fillStyle = tail;
    ctx.beginPath();
    ctx.moveTo(-26, 0); ctx.lineTo(-4, -4.6); ctx.lineTo(-4, 4.6); ctx.closePath();
    ctx.fill();

    rRect(ctx, -6, -4.2, 14, 8.4, 3);
    ctx.fillStyle = '#e8441a';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#ffe05c';
    ctx.beginPath(); ctx.moveTo(8, -4); ctx.lineTo(14, 0); ctx.lineTo(8, 4); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    return;
  }

  // 3. Dry Ice / Glacier / Dry Ice Shard — faceted cryo-neon spears
  if (isCryo) {
    const isGlacier = pKind === 'glacier' || projectile.evolved === true;
    const isShard = pKind === 'dry_ice_shard';
    const sc = isGlacier ? 1.85 : isShard ? 0.68 : 1.06;
    ctx.scale(sc, sc);

    const tailLen = reduced ? 10 : 22;
    const tailGrad = ctx.createLinearGradient(-tailLen, 0, 6, 0);
    tailGrad.addColorStop(0, 'rgba(64, 212, 255, 0)');
    tailGrad.addColorStop(0.5, 'rgba(116, 240, 255, 0.78)');
    tailGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = tailGrad;
    ctx.beginPath();
    ctx.moveTo(-tailLen, 0); ctx.lineTo(-2, -3.6); ctx.lineTo(9, 0); ctx.lineTo(-2, 3.6); ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isGlacier ? '#c4f8ff' : '#8ef0ff';
    ctx.strokeStyle = '#124e6c';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(10.5, 0); ctx.lineTo(0, -4.4); ctx.lineTo(-6, 0); ctx.lineTo(0, 4.4); ctx.closePath();
    ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(0, -1.8); ctx.lineTo(-2.5, 0); ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }

  // 4. Bastion Interceptor Missile — homing cyber-rocket
  if (isMissile) {
    const tail = ctx.createLinearGradient(-19, 0, 0, 0);
    tail.addColorStop(0, 'rgba(92, 232, 255, 0)');
    tail.addColorStop(1, '#d8fbff');
    ctx.fillStyle = tail;
    ctx.beginPath(); ctx.moveTo(-19, 0); ctx.lineTo(-3, -3.2); ctx.lineTo(-3, 3.2); ctx.closePath(); ctx.fill();
    rRect(ctx, -4, -3, 10, 6, 2);
    ctx.fillStyle = '#dcecf8'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.25; ctx.stroke();
    ctx.fillStyle = '#ff4a36';
    ctx.beginPath(); ctx.moveTo(6, -3); ctx.lineTo(11, 0); ctx.lineTo(6, 3); ctx.closePath(); ctx.fill();
    ctx.restore();
    return;
  }

  // 5. Split Secondary Bullet
  if (isSplit) {
    ctx.scale(vScale * 0.86, vScale * 0.86);
    const tailLen = reduced ? 8 : 16;
    const tailGrad = ctx.createLinearGradient(-tailLen, 0, 4, 0);
    tailGrad.addColorStop(0, 'rgba(255, 118, 38, 0)');
    tailGrad.addColorStop(1, '#ffea82');
    ctx.fillStyle = tailGrad;
    ctx.beginPath(); ctx.moveTo(-tailLen, 0); ctx.lineTo(0, -2.5); ctx.lineTo(5.5, 0); ctx.lineTo(0, 2.5); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffbc38';
    ctx.strokeStyle = '#681c0e';
    ctx.lineWidth = 1.15;
    ctx.beginPath(); ctx.moveTo(6.5, 0); ctx.lineTo(-1, -2.7); ctx.lineTo(-3.5, 0); ctx.lineTo(-1, 2.7); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    return;
  }

  // 6. Primary Rampart Railgun / Elemental Tracer (scaled by visualScale & 3D perspective!)
  ctx.scale(vScale, vScale);
  const isFireBullet = elem === 'fire';
  const isIceBullet = elem === 'ice' || elem === 'frost';
  const isElecBullet = elem === 'electric' || elem === 'lightning';
  const hasRicochet = (finite(projectile.bouncesLeft) ?? 0) > 0;

  const mainCol = isFireBullet ? '#ff5e1e' : isIceBullet ? '#64f0ff' : isElecBullet ? '#ffe84c' : (ink.kind === 'hero' ? '#ff9e3c' : color.main);
  const coreCol = isFireBullet ? '#fff4be' : isIceBullet ? '#ffffff' : isElecBullet ? '#d8fbff' : color.core;
  const edgeCol = isFireBullet ? '#6a180a' : isIceBullet ? '#124e6c' : isElecBullet ? '#204e8a' : color.edge;

  const haloR = crit ? 11.5 : hasRicochet ? 9.5 : 8;
  const halo = ctx.createRadialGradient(0, 0, 1, 0, 0, haloR);
  halo.addColorStop(0, isIceBullet ? 'rgba(104, 242, 255, 0.62)' : isElecBullet ? 'rgba(116, 232, 255, 0.64)' : isFireBullet ? 'rgba(255, 114, 38, 0.64)' : 'rgba(255, 214, 110, 0.54)');
  halo.addColorStop(1, 'rgba(255, 212, 118, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(0, 0, haloR, 0, Math.PI * 2); ctx.fill();

  const tailLen = reduced ? 9 : hasRicochet ? 24 : 20;
  const tailGrad = ctx.createLinearGradient(-tailLen, 0, 4, 0);
  tailGrad.addColorStop(0, 'rgba(255, 240, 190, 0)');
  tailGrad.addColorStop(0.5, mainCol);
  tailGrad.addColorStop(1, coreCol);
  ctx.fillStyle = tailGrad;
  ctx.beginPath();
  ctx.moveTo(-tailLen, 0);
  ctx.lineTo(-1, crit ? -3.4 : -2.6);
  ctx.lineTo(5, 0);
  ctx.lineTo(-1, crit ? 3.4 : 2.6);
  ctx.closePath();
  ctx.fill();

  // Sharp incandescent railgun bolt head
  ctx.fillStyle = mainCol;
  ctx.strokeStyle = edgeCol;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(9, 0);
  ctx.quadraticCurveTo(3, -3.6, -3.8, -2.2);
  ctx.lineTo(-2.0, 0);
  ctx.lineTo(-3.8, 2.2);
  ctx.quadraticCurveTo(3, 3.6, 9, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(2.6, 0, 3.4, 1.25, 0, 0, Math.PI * 2); ctx.fill();

  if (crit) {
    ctx.fillStyle = '#fff5a6';
    ctx.strokeStyle = '#ff9820';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? 6.4 : 1.8;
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
// PROJECTED LEGACY CLOUDS / SWEEPERS / BEAMS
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

  const span = projectSpan(x, y, r, r, 0);
  const rx = Math.max(4, span.rx);
  const ry = Math.max(2, span.ry);
  ctx.save();
  const pool = ctx.createRadialGradient(span.sx, span.sy, rx * 0.1, span.sx, span.sy, rx);
  pool.addColorStop(0, color);
  pool.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.globalAlpha = (isFire ? 0.40 : 0.28) * fade;
  ctx.fillStyle = pool;
  ctx.beginPath(); ctx.ellipse(span.sx, span.sy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.50 * fade;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, 1.4 * span.scale);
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

function traceProjectedCircle(ctx, cx, cy, radius, steps = 40) {
  let started = false;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const wx = cx + Math.cos(a) * radius;
    const wy = clamp(cy + Math.sin(a) * radius, 0, ARENA.fenceY);
    const p = projectPoint(wx, wy, 0);
    if (!started) {
      ctx.moveTo(p.sx, p.sy);
      started = true;
    } else {
      ctx.lineTo(p.sx, p.sy);
    }
  }
  ctx.closePath();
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

  const originP = projectPoint(cx, cy, 0);
  const footY = unit.kind === 'hero' || unit.type === 'hero' ? originP.sy + 14 : originP.sy + 8;

  ctx.save();
  if (!strokeOnly) {
    // Perspective ground-projected tactical coverage wash on the lower boulevard
    const farP = projectPoint(cx, clamp(cy - primary, 0, ARENA.fenceY), 0);
    const wash = ctx.createLinearGradient(0, farP.sy, 0, CAMERA_3D.fenceBaseY);
    wash.addColorStop(0, attack ? 'rgba(56, 242, 255, 0.16)' : 'rgba(125, 236, 206, 0.16)');
    wash.addColorStop(0.65, attack ? 'rgba(255, 204, 92, 0.06)' : 'rgba(125, 236, 206, 0.06)');
    wash.addColorStop(1, attack ? 'rgba(56, 242, 255, 0.14)' : 'rgba(125, 236, 206, 0.14)');
    ctx.fillStyle = wash;
    ctx.beginPath();
    traceProjectedCircle(ctx, cx, cy, primary, 40);
    ctx.fill();

    // Glowing holographic rampart deck selection ellipse around defender
    ctx.strokeStyle = 'rgba(72, 242, 255, 0.88)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(originP.sx, footY, 44 * originP.scale, 18 * originP.scale, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (attack) {
    ctx.strokeStyle = 'rgba(72, 242, 255, 0.82)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash?.([8, 5]);
    ctx.beginPath();
    traceProjectedCircle(ctx, cx, cy, attack, 40);
    ctx.stroke();
    ctx.setLineDash?.([]);
  }
  if (aura && Math.abs(aura - attack) > 6) {
    ctx.strokeStyle = 'rgba(125, 236, 206, 0.82)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash?.([5, 4]);
    ctx.beginPath();
    traceProjectedCircle(ctx, cx, cy, aura, 36);
    ctx.stroke();
    ctx.setLineDash?.([]);
  }
  ctx.restore();
}

function drawFence(ctx, state, time, flash, reduced) {
  const fence = state.fence;
  if (!fence || !Number.isFinite(fence.maxHp) || fence.maxHp <= 0 || !Number.isFinite(fence.hp)) return;
  const ratio = clamp(fence.hp / fence.maxHp, 0, 1);
  const x = 22;
  const width = ARENA.width - 44;
  const emphasize = !reduced && ratio <= 0.28 && Math.floor(time * 6) % 2 === 0;
  const totalFlash = Math.max(flash, Number.isFinite(fence.flashTimer) ? clamp(fence.flashTimer * 4, 0, 1) : 0);

  if (!isRichCtx(ctx)) {
    const y = ARENA.fenceY - 8;
    if (totalFlash > 0) {
      ctx.save();
      ctx.globalAlpha = 0.44 * totalFlash;
      ctx.fillStyle = '#ff4c36';
      ctx.fillRect(0, ARENA.fenceY - 12, ARENA.width, 20);
      ctx.restore();
    }
    ctx.fillStyle = '#141a20';
    ctx.fillRect(x - 1, y - 1, width + 2, 7);
    ctx.fillStyle = ratio > 0.6 ? '#74d658' : ratio > 0.3 ? '#f4c046' : '#e04c3c';
    ctx.fillRect(x, y, Math.round(width * ratio), 5);
    return;
  }

  // Hit-impact crimson shock flash across the lower perimeter fence trench
  if (totalFlash > 0) {
    ctx.save();
    const trenchGrad = ctx.createLinearGradient(0, CAMERA_3D.fenceBaseY - 18, 0, CAMERA_3D.parapetTopY + 4);
    trenchGrad.addColorStop(0, 'rgba(255, 52, 64, 0)');
    trenchGrad.addColorStop(0.55, `rgba(255, 52, 64, ${(0.48 * totalFlash).toFixed(3)})`);
    trenchGrad.addColorStop(1, 'rgba(255, 52, 64, 0)');
    ctx.fillStyle = trenchGrad;
    ctx.fillRect(0, CAMERA_3D.fenceBaseY - 18, ARENA.width, CAMERA_3D.parapetTopY - CAMERA_3D.fenceBaseY + 22);
    ctx.restore();
  }

  // Holographic Cyberpunk Wall Integrity Bar mounted cleanly on upper rampart parapet bevel!
  const y = CAMERA_3D.parapetTopY + 5;
  const barH = 6.0;
  ctx.save();
  chamferRect(ctx, x - 2, y - 2, width + 4, barH + 4, 3.5);
  ctx.fillStyle = 'rgba(6, 10, 18, 0.90)';
  ctx.fill();
  ctx.strokeStyle = emphasize
    ? '#ff586e'
    : totalFlash > 0.1
      ? '#ff6e54'
      : 'rgba(72, 236, 255, 0.62)';
  ctx.lineWidth = emphasize ? 1.5 : 1.1;
  ctx.stroke();

  const fillW = width * ratio;
  if (fillW > 1) {
    const grad = ctx.createLinearGradient(x, y, x + width, y);
    if (ratio > 0.6) {
      grad.addColorStop(0, '#38f2ff');
      grad.addColorStop(0.55, '#58f2a8');
      grad.addColorStop(1, '#32c886');
    } else if (ratio > 0.3) {
      grad.addColorStop(0, '#ffe268');
      grad.addColorStop(1, '#e08618');
    } else if (emphasize) {
      grad.addColorStop(0, '#ffd8d2');
      grad.addColorStop(1, '#ff485c');
    } else {
      grad.addColorStop(0, '#ff624c');
      grad.addColorStop(1, '#b81828');
    }
    chamferRect(ctx, x, y, fillW, barH, 2.2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Specular neon sheen along top edge
    ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.fillRect(x + 1.5, y + 0.6, Math.max(0, fillW - 3), barH * 0.38);
  }

  // Tactical armor segment ticks
  ctx.fillStyle = 'rgba(6, 10, 18, 0.62)';
  for (let i = 1; i < 8; i++) {
    ctx.fillRect(x + (width * i) / 8 - 0.5, y, 1, barH);
  }
  ctx.restore();
}

// =========================================================================
// 3D ENEMY ANCHORS, CUES & MARKERS
// =========================================================================
function enemyAnchor(enemy) {
  const size = measureEnemy(enemy);
  const air = isAirEnemy(enemy);
  const footOffset = finite(enemy.radius) ?? Math.min(size.height * 0.38, 16);
  const footWy = clamp(enemy.y + footOffset, CAMERA_3D.worldMinY, ARENA.fenceY);
  const ground = projectPoint(enemy.x, footWy, 0);

  let wz = 0;
  if (air) {
    wz = enemyAltitude(enemy) * 1.15;
  } else if (enemy.leapTimer > 0) {
    wz = Math.sin(clamp(enemy.leapTimer, 0, 1) * Math.PI) * 18;
  }
  const body = wz > 0 ? projectPoint(enemy.x, footWy, wz) : ground;

  return {
    size,
    air,
    wz,
    x: body.sx,
    y: body.sy,
    groundX: ground.sx,
    groundY: ground.sy,
    scale: body.scale,
    groundScale: ground.scale,
    depth: body.depth,
    fog: body.fog,
  };
}

function enemyCueLayout(enemy, anchor) {
  const isBoss = Boolean(enemy?.isBoss || enemy?.kind === 'boss' || String(enemy?.kind || '').startsWith('boss_'));
  const isElite = Boolean(enemy?.isElite && !isBoss);
  const sc = anchor.scale;
  const uiScale = clamp(sc, 0.62, 1.15);
  const spriteTop = anchor.y - anchor.size.height * sc;
  const rawW = isBoss
    ? Math.min(78, Math.max(54, anchor.size.width * 1.15))
    : isElite
      ? clamp(anchor.size.width * 1.0, 26, 52)
      : clamp(anchor.size.width * 0.85, 18, 44);
  const barW = Math.round(rawW * uiScale);
  const barH = (isBoss ? 6.4 : isElite ? 5.0 : HP_FILL) * Math.max(0.72, uiScale);
  const plateBottom = spriteTop - (isElite ? 10 * sc : 2 * sc) - SPRITE_GAP * uiScale;
  const barY = plateBottom - barH;
  const statusCell = STATUS_CELL * clamp(uiScale, 0.68, 1.12);
  return {
    isBoss,
    isElite,
    uiScale,
    barX: anchor.x - barW / 2,
    barY,
    barW,
    statusY: (barY - 2) - STATUS_GAP * uiScale - statusCell,
  };
}

function drawWardBubble(ctx, enemy, anchor) {
  if (enemy.dead || !isRichCtx(ctx)) return;
  const sc = anchor.scale;
  const cx = anchor.x;
  const cy = anchor.y - anchor.size.height * 0.48 * sc;
  ctx.save();
  ctx.strokeStyle = 'rgba(116, 240, 255, 0.88)';
  ctx.fillStyle = 'rgba(72, 224, 255, 0.14)';
  ctx.lineWidth = Math.max(1.0, 1.6 * sc);
  ctx.beginPath();
  ctx.ellipse(cx, cy, anchor.size.width * 0.58 * sc, anchor.size.height * 0.56 * sc, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawLeapMark(ctx, enemy, anchor) {
  const sc = anchor.scale;
  const topY = anchor.y - anchor.size.height * sc - 5 * sc;
  ctx.save();
  ctx.fillStyle = '#f8b83a';
  if (isRichCtx(ctx)) {
    rRect(ctx, anchor.x - 6 * sc, topY, 12 * sc, 3.5 * sc, 1.8 * sc); ctx.fill();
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
  const sc = anchor.scale;
  const markY = anchor.y - anchor.size.height * sc - 12 * sc;
  ctx.save();
  const ratio = fusing ? clamp(enemy.chargeTimer / enemy.chargeWindup, 0, 1) : 1;
  const w = (approaching ? 12 : Math.max(3, 18 * ratio)) * sc;
  ctx.fillStyle = approaching ? '#ffbe32' : '#ff3e30';
  if (isRichCtx(ctx)) { rRect(ctx, anchor.x - w / 2, markY, w, 3.6 * sc, 1.8 * sc); ctx.fill(); }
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
// CINEMATIC GTA 6 VICE-NOIR × CYBERPUNK 2077 POST-PROCESSING PASS
// =========================================================================
function drawCinematicPostProcess(ctx, lighting, opts) {
  if (!isRichCtx(ctx)) return;
  const { time, reduced, muzzleStr, muzzleSx, muzzleSy, muzzleColor, aimAngle, blastFlashes, now } = opts;
  const W = CAMERA_3D.width;
  const H = CAMERA_3D.height;

  ctx.save();

  // 1. Dynamic Gunfire Muzzle Lighting Bloom (illuminating rampart parapet + wet-road bounce!)
  if (muzzleStr > 0.02) {
    const bloomR = 68 + muzzleStr * 28;
    const mGrad = ctx.createRadialGradient(muzzleSx, muzzleSy, 2, muzzleSx, muzzleSy, bloomR);
    mGrad.addColorStop(0, rgba(muzzleColor, 0.28 * muzzleStr));
    mGrad.addColorStop(0.45, rgba(muzzleColor, 0.10 * muzzleStr));
    mGrad.addColorStop(1, rgba(muzzleColor, 0));
    ctx.fillStyle = mGrad;
    ctx.beginPath();
    ctx.arc(muzzleSx, muzzleSy, bloomR, 0, Math.PI * 2);
    ctx.fill();

    // Specular gunfire light reflection bouncing off wet foreground asphalt near lower fence!
    const bounceX = clamp(muzzleSx + Math.cos(aimAngle) * 42, 42, W - 42);
    const bounceY = CAMERA_3D.fenceBaseY - 34;
    const bGrad = ctx.createRadialGradient(bounceX, bounceY, 4, bounceX, bounceY, 82);
    bGrad.addColorStop(0, rgba(muzzleColor, 0.16 * muzzleStr));
    bGrad.addColorStop(1, rgba(muzzleColor, 0));
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.ellipse(bounceX, bounceY, 82, 30, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Dynamic Explosion / Skill Light Blooms across wet street & fog
  for (let i = 0; i < blastFlashes.length; i++) {
    const fl = blastFlashes[i];
    const str = cueStrength(fl.at, now, fl.duration);
    if (str <= 0.02) continue;
    const p = projectPoint(fl.wx, fl.wy, 16);
    const rad = fl.radius * p.scale * (0.75 + 0.45 * (1 - str));
    const bGrad = ctx.createRadialGradient(p.sx, p.sy, 2, p.sx, p.sy, rad);
    bGrad.addColorStop(0, rgba(fl.color, 0.28 * fl.power * str));
    bGrad.addColorStop(0.55, rgba(fl.color, 0.10 * fl.power * str));
    bGrad.addColorStop(1, rgba(fl.color, 0));
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Foreground High-Altitude Atmospheric Particles (rain streaks / embers / snow / neon dust)
  if (!reduced) {
    const weather = lighting.weather;
    if (weather === 'rain' || weather === 'storm') {
      ctx.strokeStyle = rgba(lerpColor('#d4f2ff', lighting.neonPrimary, 0.35), weather === 'storm' ? 0.24 : 0.16);
      ctx.lineWidth = 0.9;
      for (let i = 0; i < 16; i++) {
        const rx = ((i * 73.7 + time * (52 + (i % 4) * 14)) % (W + 40)) - 20;
        const ry = ((i * 97.3 + time * (320 + (i % 3) * 70)) % (H + 40)) - 20;
        const len = 12 + (i % 3) * 5;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 2.4, ry + len);
        ctx.stroke();
      }
      // Occasional distant storm sheet-lightning shimmer in upper sky
      if (weather === 'storm') {
        const bolt = Math.sin(time * 2.3) * Math.sin(time * 7.9);
        if (bolt > 0.94) {
          ctx.fillStyle = rgba(lighting.neonPrimary, (bolt - 0.94) * 2.2);
          ctx.fillRect(0, 0, W, CAMERA_3D.horizonY + 24);
        }
      }
    } else if (weather === 'embers') {
      for (let i = 0; i < 12; i++) {
        const ex = ((i * 67 + Math.sin(time * 2.1 + i * 1.7) * 24 + W) % W);
        const ey = H - ((i * 59 + time * (38 + (i % 4) * 14)) % H);
        const er = 1.0 + (i % 3) * 0.55;
        ctx.fillStyle = rgba(i % 2 === 0 ? lighting.neonPrimary : lighting.neonSecondary, 0.55);
        ctx.beginPath();
        ctx.arc(ex, ey, er, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (weather === 'snow') {
      ctx.fillStyle = 'rgba(226, 248, 255, 0.38)';
      for (let i = 0; i < 14; i++) {
        const sx = ((i * 59 + Math.sin(time * 1.4 + i) * 18 + time * 14) % W);
        const sy = ((i * 83 + time * (42 + (i % 3) * 16)) % H);
        ctx.beginPath();
        ctx.arc(sx, sy, 1.1 + (i % 2) * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Subtle floating neon bokeh dust motes catching rampart light
      for (let i = 0; i < 10; i++) {
        const mx = ((i * 71 + Math.sin(time * 0.9 + i * 2.1) * 22 + W) % W);
        const my = ((i * 89 + time * (12 + (i % 3) * 5)) % H);
        const alpha = 0.14 + 0.12 * Math.sin(time * 2.2 + i);
        ctx.fillStyle = rgba(i % 2 === 0 ? lighting.neonPrimary : lighting.neonSecondary, alpha);
        ctx.beginPath();
        ctx.arc(mx, my, 1.4 + (i % 2) * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 4. Subtle Neo-Noir Camera Lens Vignette & Top/Bottom Framing Depth
  const vig = ctx.createRadialGradient(W * 0.5, H * 0.48, W * 0.34, W * 0.5, H * 0.5, H * 0.66);
  vig.addColorStop(0, rgba(lighting.vignetteColor, 0));
  vig.addColorStop(0.72, rgba(lighting.vignetteColor, 0.08));
  vig.addColorStop(1, rgba(lighting.vignetteColor, 0.32));
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  ctx.restore();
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
  const blastFlashes = [];
  let fenceAt = null;
  let wallImmuneAt = null;
  let heroShotAt = null;
  let heroShotElem = 'physical';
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
    blastFlashes.length = 0;
    fenceAt = null;
    wallImmuneAt = null;
    heroShotAt = null;
    heroShotElem = 'physical';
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

  function addBlastFlash(at, wx, wy, color, radius = 90, duration = 260, power = 1) {
    pushCapped(blastFlashes, {
      at,
      duration,
      wx: finite(wx) ?? CAMERA_3D.vanishX,
      wy: finite(wy) ?? 300,
      color: color || '#ff9838',
      radius,
      power,
    }, MAX_FLASHES);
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
          addBlastFlash(at, event.x, event.y, '#ff4868', 150, 420, 1.3);
        }
      } else if (type === 'popup') {
        if (event.tag === 'instakill') {
          triggerShake(at, 4.6);
          addBlastFlash(at, event.x, event.y, '#ff3a52', 110, 280, 1.1);
        } else if (event.tag === 'enrage') {
          triggerShake(at, 3.2);
          addBlastFlash(at, event.x, event.y, '#ff3458', 120, 340, 1.0);
        } else if (event.tag === 'wall_immune') {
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
          if (event.element) heroShotElem = String(event.element).toLowerCase();
          const tx = finite(event.targetX) ?? finite(event.tx);
          const ty = finite(event.targetY) ?? finite(event.ty);
          const heroP = projectPoint(HERO_POS.x, HERO_POS.y, 0);
          const pivotX = heroP.sx;
          const pivotY = (heroP.sy + 18) - 34 * heroP.scale;
          if (tx != null && ty != null) {
            const tp = projectPoint(tx, clamp(ty, CAMERA_3D.worldMinY, ARENA.fenceY), 14);
            heroAimTarget = clamp(Math.atan2(tp.sy - pivotY, tp.sx - pivotX), -Math.PI * 0.94, -Math.PI * 0.06);
          } else if (finite(event.angle) != null) {
            const projTx = HERO_POS.x + Math.cos(event.angle) * 260;
            const projTy = clamp(HERO_POS.y + Math.sin(event.angle) * 260, 0, ARENA.fenceY);
            const tp = projectPoint(projTx, projTy, 14);
            heroAimTarget = clamp(Math.atan2(tp.sy - pivotY, tp.sx - pivotX), -Math.PI * 0.94, -Math.PI * 0.06);
          }
        }
      } else if (type === 'skill_cast') {
        const sk = String(event.skillId || '');
        if (sk === 'airstrike') {
          triggerShake(at, event.evolved ? 6.2 : 4.2);
          addBlastFlash(at, event.x, event.y, '#ff6828', event.evolved ? 170 : 130, 380, 1.3);
        } else if (sk === 'thermobaric' || sk === 'fuel_bomb') {
          triggerShake(at, event.evolved ? 3.8 : 2.6);
          addBlastFlash(at, event.x, event.y, '#ff7828', 115, 280, 1.0);
        } else if (sk === 'armored_car') {
          triggerShake(at, 2.8);
        } else if (sk === 'high_energy_ray' || sk === 'guided_laser') {
          triggerShake(at, 2.4);
          addBlastFlash(at, event.x, event.y, '#d86eff', 120, 260, 0.95);
        } else if (sk === 'electro_pierce' || sk === 'arc_electron') {
          addBlastFlash(at, event.x, event.y, '#5ce4ff', 95, 220, 0.9);
        } else if (sk === 'dry_ice' || sk === 'ice_storm') {
          addBlastFlash(at, event.x, event.y, '#64f0ff', 100, 240, 0.85);
        }
      } else if (type === 'wall_hit' || type === 'fence_hit') {
        if (event.blockedByImmunity || event.blockedByShield) {
          wallImmuneAt = at;
          triggerShake(at, 1.8);
          addBlastFlash(at, event.x ?? HERO_POS.x, ARENA.fenceY, '#5cf0ff', 90, 220, 0.85);
        } else if (!event.deflected) {
          fenceAt = at;
          const dmg = finite(event.amount) ?? finite(event.damage) ?? 0;
          triggerShake(at, dmg > 120 ? 3.8 : 2.0);
        }
      } else if (type === 'wall_skill') {
        if (event.wallSkillId === 'shockwave') {
          triggerShake(at, 4.4);
          addBlastFlash(at, HERO_POS.x, ARENA.fenceY - 30, '#4cf2ff', 160, 320, 1.2);
        } else if (event.wallSkillId === 'fire_moat') {
          triggerShake(at, 2.4);
          addBlastFlash(at, HERO_POS.x, ARENA.fenceY - 12, '#ff5e22', 120, 280, 0.95);
        }
      } else if (type === 'wall_immune') {
        wallImmuneAt = at;
        triggerShake(at, 1.8);
      } else if (type === 'fence_surge') {
        triggerShake(at, 4.2);
        addBlastFlash(at, HERO_POS.x, ARENA.fenceY - 20, '#5ef4ff', 165, 340, 1.2);
      } else if (type === 'napalm_blast') {
        triggerShake(at, 3.4);
        addBlastFlash(at, event.x, event.y, '#ff6824', 125, 300, 1.1);
      } else if (type === 'orbital_beam') {
        triggerShake(at, 3.2);
        addBlastFlash(at, event.x, event.y, '#68f2ff', 135, 320, 1.15);
      } else if (type === 'armored_car') {
        triggerShake(at, 2.4);
      } else if (type === 'em_strike') {
        triggerShake(at, 1.8);
        addBlastFlash(at, event.x, event.y, '#ffe84c', 90, 220, 0.9);
      } else if (type === 'boss_enrage') {
        triggerShake(at, 3.6);
        addBlastFlash(at, event.x, event.y, '#ff3458', 135, 360, 1.15);
      } else if (type === 'boss_warning' || type === 'wave_horde' || (type === 'wave_start' && (event.isBossWave || event.isEliteWave))) {
        hordeAt = at;
        if (type === 'boss_warning' || event.isBossWave) triggerShake(at, 2.4);
      } else if (type === 'corpse_explode') {
        triggerShake(at, 1.6);
        addBlastFlash(at, event.x, event.y, '#ff7a28', 80, 210, 0.85);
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

  function screenFromClient(clientX, clientY) {
    if (destroyed || !Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      return { sx: Number.NaN, sy: Number.NaN };
    }
    resize();
    const box = measureElement();
    if (!(box.width > 0) || !(box.height > 0) || !(view.destW > 0) || !(view.destH > 0) || !(canvas.width > 0) || !(canvas.height > 0)) {
      return { sx: Number.NaN, sy: Number.NaN };
    }
    const deviceX = (clientX - box.left) * (canvas.width / box.width);
    const deviceY = (clientY - box.top) * (canvas.height / box.height);
    return {
      sx: (deviceX - view.offsetX) / view.destW * ARENA.width,
      sy: (deviceY - view.offsetY) / view.destH * ARENA.height,
    };
  }

  function pointFromClient(clientX, clientY) {
    const screen = screenFromClient(clientX, clientY);
    if (!Number.isFinite(screen.sx) || !Number.isFinite(screen.sy)) {
      return { x: Number.NaN, y: Number.NaN };
    }
    const world = unprojectScreen(screen.sx, screen.sy);
    return { x: world.wx, y: world.wy, sx: screen.sx, sy: screen.sy };
  }

  function hitSlot(clientX, clientY) {
    const screen = screenFromClient(clientX, clientY);
    if (!Number.isFinite(screen.sx) || !Number.isFinite(screen.sy)) return -1;
    if (screen.sx < 0 || screen.sy < 0 || screen.sx >= ARENA.width || screen.sy >= ARENA.height) return -1;
    const world = unprojectScreen(screen.sx, screen.sy);
    if (!Number.isFinite(world.wx) || !Number.isFinite(world.wy)) return -1;
    return hitSlotAt(world.wx, world.wy);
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

    const baseY = CAMERA_3D.fenceBaseY;
    ctx.save();
    // 3D curved holographic shield dome guarding the lower perimeter fence
    const domeGrad = ctx.createLinearGradient(0, baseY - 28, 0, baseY + 4);
    domeGrad.addColorStop(0, 'rgba(72, 238, 255, 0)');
    domeGrad.addColorStop(1, `rgba(72, 238, 255, ${(0.38 * shimmer).toFixed(3)})`);
    ctx.fillStyle = domeGrad;
    ctx.beginPath();
    ctx.moveTo(0, baseY + 2);
    ctx.quadraticCurveTo(ARENA.width / 2, baseY - 30, ARENA.width, baseY + 2);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = `rgba(176, 252, 255, ${(0.94 * shimmer).toFixed(3)})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(4, baseY - 4);
    ctx.quadraticCurveTo(ARENA.width / 2, baseY - 22, ARENA.width - 4, baseY - 4);
    ctx.stroke();

    // Shield charge gauge integrated neatly above the rampart Wall HP bar
    const bw = (ARENA.width - 52) * ratio;
    if (bw > 1) {
      rRect(ctx, 26, CAMERA_3D.parapetTopY - 2, bw, 3, 1.5);
      ctx.fillStyle = '#5ef4ff';
      ctx.fill();
    }

    // Perspective-foreshortened shockwave pulse expanding up the boulevard!
    if (elapsed < 0.58) {
      const progress = elapsed / 0.58;
      const waveWy = clamp(ARENA.fenceY - progress * 340, 0, ARENA.fenceY);
      const edge = roadEdgesAtWorldY(waveWy);
      const fade = 1 - progress;
      ctx.strokeStyle = `rgba(104, 242, 255, ${(0.52 * fade).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, (12 * fade + 3) * edge.scale);
      ctx.beginPath();
      ctx.moveTo(edge.left, edge.sy + 10 * edge.scale);
      ctx.quadraticCurveTo(edge.center, edge.sy - 16 * edge.scale, edge.right, edge.sy + 10 * edge.scale);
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

    const bossActive = hasLiveBoss(state);
    const lighting = getBiomeLighting(state, bossActive);
    const heroRecoil = heroShotAt != null ? cueStrength(heroShotAt, now, reduced ? 65 : 125) : 0;
    const heroMuzzleStr = heroShotAt != null ? cueStrength(heroShotAt, now, reduced ? 70 : 140) : 0;
    const gunElement = String(state.gun?.element || heroShotElem || 'physical').toLowerCase();
    const muzzleColor = ELEMENT_BLOOM[gunElement] || ELEMENT_BLOOM.physical;

    // Smooth camera shake on Boss slams, Nukes, Instakills & Shockwaves
    const shakeStr = !reduced && shakeAt != null ? cueStrength(shakeAt, now, 300) : 0;
    const shakeX = shakeStr > 0 ? Math.sin(now * 0.085) * shakeAmp * shakeStr : 0;
    const shakeY = shakeStr > 0 ? Math.cos(now * 0.11) * shakeAmp * 0.7 * shakeStr : 0;
    if (shakeX || shakeY) {
      ctx.save();
      ctx.translate(shakeX, shakeY);
    }

    try {
      const worldOpts = {
        time: visualTime,
        reducedMotion: reduced,
        lighting,
        hasBoss: bossActive,
        muzzleFlash: heroMuzzleStr,
      };

      // 1. World Sky, Neon Mega-City Horizon, Perspective Boulevard & Lower Perimeter Fence
      isolate(ctx, () => worldRender.drawWorld(ctx, state, worldOpts));

      // 2. Ground Hazards, Projected Legacy Clouds & Armored Vehicles
      const clouds = Array.isArray(state.clouds) ? state.clouds : [];
      const cloudStart = Math.max(0, clouds.length - MAX_CLOUDS);
      for (let i = cloudStart; i < clouds.length; i++) {
        if (clouds[i]) drawCloud(ctx, clouds[i], i, visualTime, reduced);
      }
      if (Array.isArray(state.hazards) && state.hazards.length) {
        isolate(ctx, () => drawHazardsGround(ctx, state.hazards, visualTime, reduced));
      }
      drawSweepers(ctx, state, visualTime, reduced);

      // 3. Perspective Ground Range Wash (if slot selected)
      if (showRange) drawRange(ctx, state, selected, false, warned, rangeCache);

      // Partition enemies into Ground vs Air layers, sorted back-to-front by `wy`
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
        if (entry.anchor.air) airEntries.push(entry);
        else groundEntries.push(entry);
      }

      // 4. Ground Enemies Layer (back-to-front, with nonlinear scale, aerial fog & cyberpunk rim light)
      for (let i = 0; i < groundEntries.length; i++) {
        const { enemy, anchor } = groundEntries[i];
        const flash = enemyFlash(enemy, hits, now, flashSpan);
        const enemyOpts = {
          time: visualTime,
          scale: anchor.scale,
          depth: anchor.depth,
          fog: anchor.fog,
          fogColor: lighting.fogColor,
          rimColor: lighting.rimColor,
          keyLight: lighting.keyLight,
          flash,
          reducedMotion: reduced,
        };
        isolate(ctx, () => {
          if (enemy.phased === true) ctx.globalAlpha = 0.42;
          drawEnemy(ctx, enemy, anchor.x, anchor.y, enemyOpts);
          if (enemy.phased === true) ctx.globalAlpha = 1;
        });
        if (!enemy.dead && !enemy.burrowed) {
          drawEnemyStatusOverlays(ctx, enemy, anchor.x, anchor.y, enemyOpts);
          if (enemy.wardShield > 0) drawWardBubble(ctx, enemy, anchor);
          if (enemy.leapTimer > 0) drawLeapMark(ctx, enemy, anchor);
          if (enemy.chargeGap > 0 || enemy.chargeTimer > 0) drawChargeMark(ctx, enemy, anchor);
        }
      }

      // 5. Air Enemy Ground Shadows (projected flat onto wet boulevard below airborne threats)
      for (let i = 0; i < airEntries.length; i++) {
        const { enemy, anchor } = airEntries[i];
        if (!enemy.dead) {
          drawAirShadow(ctx, enemy, anchor.groundX, anchor.groundY, {
            time: visualTime,
            scale: anchor.groundScale,
            depth: anchor.depth,
            fog: anchor.fog,
            reducedMotion: reduced,
          });
        }
      }

      // 6. Elevated Air Enemies Layer (altitude `wz` already applied via projectPoint!)
      for (let i = 0; i < airEntries.length; i++) {
        const { enemy, anchor } = airEntries[i];
        const flash = enemyFlash(enemy, hits, now, flashSpan);
        const airOpts = {
          time: visualTime,
          scale: anchor.scale,
          depth: anchor.depth,
          fog: anchor.fog,
          fogColor: lighting.fogColor,
          rimColor: lighting.rimColor,
          keyLight: lighting.keyLight,
          flash,
          reducedMotion: reduced,
          skipShadow: true,
          altitudeApplied: true,
          skipAltitude: true,
        };
        isolate(ctx, () => {
          drawEnemy(ctx, enemy, anchor.x, anchor.y, airOpts);
        });
        if (!enemy.dead) {
          drawEnemyStatusOverlays(ctx, enemy, anchor.x, anchor.y, airOpts);
        }
      }

      // 7. ELEVATED RAMPART PARAPET & COMMAND DECK FOREGROUND
      // Drawn AFTER street/fence zombies so the towering battlement lip visibly occludes the lower trench!
      isolate(ctx, () => {
        if (typeof worldRender.drawRampartForeground === 'function') {
          worldRender.drawRampartForeground(ctx, state, worldOpts);
        } else {
          drawFallbackRampartForeground(ctx, state, worldOpts);
        }
      });

      // 8. Hero Screen-Space Aim Tracking, 3D Downward Manual Aim Laser & Elevated Defenders
      const heroX = finite(state.hero?.x) ?? HERO_POS.x;
      const heroY = finite(state.hero?.y) ?? HERO_POS.y;
      const heroProj = projectPoint(heroX, heroY, 0);
      const heroAnchorX = heroProj.sx;
      const heroAnchorY = heroProj.sy + 18;
      const heroScale = heroProj.scale;
      const heroPivotX = heroAnchorX;
      const heroPivotY = heroAnchorY - 34 * heroScale;

      const manualAim = state.manualAim;
      const recentlyShot = heroShotAt != null && (now - heroShotAt) < 420;
      if (manualAim && manualAim.active === true && finite(manualAim.x) != null && finite(manualAim.y) != null) {
        const aimTargetP = projectPoint(manualAim.x, clamp(manualAim.y, CAMERA_3D.worldMinY, ARENA.fenceY), 10);
        heroAimTarget = clamp(Math.atan2(aimTargetP.sy - heroPivotY, aimTargetP.sx - heroPivotX), -Math.PI * 0.94, -Math.PI * 0.06);
      } else if (!recentlyShot && leadEnemy) {
        const leadAnchor = enemyAnchor(leadEnemy);
        const leadChestY = leadAnchor.y - leadAnchor.size.height * 0.45 * leadAnchor.scale;
        heroAimTarget = clamp(Math.atan2(leadChestY - heroPivotY, leadAnchor.x - heroPivotX), -Math.PI * 0.94, -Math.PI * 0.06);
      } else if (finite(state.hero?.angle) != null && !recentlyShot) {
        const tx = heroX + Math.cos(state.hero.angle) * 260;
        const ty = clamp(heroY + Math.sin(state.hero.angle) * 260, 0, ARENA.fenceY);
        const tp = projectPoint(tx, ty, 14);
        heroAimTarget = clamp(Math.atan2(tp.sy - heroPivotY, tp.sx - heroPivotX), -Math.PI * 0.94, -Math.PI * 0.06);
      } else if (!recentlyShot && !leadEnemy) {
        heroAimTarget = -Math.PI / 2;
      }

      const aimFactor = reduced ? 1 : clamp(frameDt * 18, 0.22, 0.62);
      heroAimAngle = lerpAngle(heroAimAngle, heroAimTarget, aimFactor);

      const barrelReach = (28 - heroRecoil * 4.5) * heroScale;
      const muzzleSx = heroPivotX + Math.cos(heroAimAngle) * barrelReach;
      const muzzleSy = heroPivotY + Math.sin(heroAimAngle) * barrelReach;
      const muzzle = { sx: muzzleSx, sy: muzzleSy };

      // 3D Downward Manual Aim Laser Sight from elevated Hero barrel down onto street reticle
      if (manualAim && manualAim.active === true) {
        const aimP = projectPoint(manualAim.x, clamp(manualAim.y, CAMERA_3D.worldMinY, ARENA.fenceY), 0);
        const projectedAim = {
          ...manualAim,
          sx: aimP.sx,
          sy: aimP.sy,
          scale: aimP.scale,
          depth: aimP.depth,
          worldX: manualAim.x,
          worldY: manualAim.y,
        };
        isolate(ctx, () => drawManualAim(ctx, muzzleSx, muzzleSy, projectedAim, state.gun?.element || 'physical', visualTime, reduced));
      }

      // Elevated Rampart Hero & Auxiliary Turrets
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
        const proj = projectPoint(origin.x, origin.y, 0);
        const anchorX = proj.sx;
        const anchorY = isHero ? proj.sy + 18 : proj.sy + Math.round(size.height * 0.40 * proj.scale);
        const flash = unitFlash(unit.id, shots, now, flashSpan);
        isolate(ctx, () => drawDefender(ctx, unit, anchorX, anchorY, {
          time: visualTime,
          scale: proj.scale,
          flash,
          reducedMotion: reduced,
          aimAngle: isHero ? heroAimAngle : -Math.PI / 2,
          recoil: isHero ? heroRecoil : 0,
          gun: isHero ? state.gun : null,
          learnedSkills: isHero ? state.learnedSkills : null,
          upgrades: state.upgrades || unit.upgrades,
          lighting,
          rimColor: lighting.rimColor,
          keyLight: lighting.keyLight,
        }));
      }
      if (!drewHero && state.hero) {
        isolate(ctx, () => drawDefender(ctx, { kind: 'hero', type: 'hero' }, heroAnchorX, heroAnchorY, {
          time: visualTime,
          scale: heroScale,
          flash: heroMuzzleStr,
          reducedMotion: reduced,
          aimAngle: heroAimAngle,
          recoil: heroRecoil,
          gun: state.gun,
          learnedSkills: state.learnedSkills,
          upgrades: state.upgrades,
          lighting,
          rimColor: lighting.rimColor,
          keyLight: lighting.keyLight,
        }));
      }

      // 9. 3D Ballistic Projectiles (descending smoothly from elevated rampart muzzle down to targets!)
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
        drawProjectile(
          ctx,
          projectile,
          projectile.targetId != null ? enemiesById[projectile.targetId] : null,
          muzzle,
          reduced
        );
      }

      // 10. Overhead Hazards & Super-Weapon Beams (Ray, Wave, Guided Laser, Cyclones, Drones, Airstrikes)
      if (Array.isArray(state.hazards) && state.hazards.length) {
        isolate(ctx, () => drawHazardsOverhead(ctx, state.hazards, visualTime, reduced));
      }
      drawBeams(ctx, state, visualTime, reduced);

      // 11. Perspective Range Ring Stroke Overlay (if selected)
      if (showRange) drawRange(ctx, state, selected, true, warned, rangeCache);

      // 12. Perspective-Scaled Enemy HP Bars, Cyberpunk Target Locks & Status Badges
      const allEntries = [...groundEntries, ...airEntries];
      for (let i = 0; i < allEntries.length; i++) {
        const { enemy, anchor } = allEntries[i];
        if (enemy.dead || enemy.burrowed) continue;
        const cue = enemyCueLayout(enemy, anchor);
        const fresh = enemyFlash(enemy, hits, now, flashSpan) > 0.4;
        const maxHp = Number.isFinite(enemy.maxHp) && enemy.maxHp > 0 ? enemy.maxHp : null;
        const low = maxHp != null && Number.isFinite(enemy.hp) && enemy.hp / maxHp <= 0.28;
        const emphasize = fresh || (!reduced && low && Math.floor(visualTime * 6) % 2 === 0);
        drawHpBar(ctx, cue.barX, cue.barY, cue.barW, enemy.hp, enemy.maxHp, emphasize, cue.isBoss, cue.isElite, cue.uiScale);
        if (Number.isFinite(enemy.hp) && (fresh || targeted[enemy.id] === true)) {
          drawTargetMark(ctx, cue.barX, cue.barY, cue.barW, cue.isBoss, cue.uiScale);
        }
        drawStatuses(ctx, enemy, anchor.x, cue.statusY, cue.uiScale);
      }

      // 13. Holographic Wall Shield Dome, Aegis Deflection Flash & Rampart Wall HP Bar
      drawSurgeOverlay(ctx, state, visualTime, reduced);
      const aegisFlash = wallImmuneAt != null ? cueStrength(wallImmuneAt, now, reduced ? 120 : 240) : 0;
      if (aegisFlash > 0 && isRichCtx(ctx)) {
        const fY = CAMERA_3D.fenceBaseY;
        ctx.save();
        ctx.strokeStyle = `rgba(116, 248, 255, ${(0.92 * aegisFlash).toFixed(3)})`;
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(6, fY - 4);
        ctx.quadraticCurveTo(ARENA.width / 2, fY - 20, ARENA.width - 6, fY - 4);
        ctx.stroke();
        ctx.restore();
      }
      drawFence(ctx, state, visualTime, cueStrength(fenceAt, now, reduced ? 100 : 200), reduced);

      // 14. Crimson Horizon Pulse on Boss / Elite Wave Warning
      const hordeStr = hordeAt != null ? cueStrength(hordeAt, now, reduced ? 500 : 1500) : 0;
      if (hordeStr > 0 && isRichCtx(ctx)) {
        const beat = reduced ? 0.65 : (0.55 + 0.45 * Math.sin(now * 0.018));
        const alertH = CAMERA_3D.horizonY + 18;
        ctx.save();
        const grad = ctx.createLinearGradient(0, 0, 0, alertH);
        grad.addColorStop(0, `rgba(255, 42, 68, ${(0.44 * hordeStr * beat).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(255, 42, 68, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, ARENA.width, alertH);
        ctx.restore();
      }

      // 15. Transient Run Effects (`run.effects`) + Particles, Damage Numbers & Text Popups
      if (Array.isArray(state.effects) && state.effects.length) {
        isolate(ctx, () => drawRunEffects(ctx, state.effects, visualTime, reduced));
      }
      isolate(ctx, () => effects.draw(ctx, { reducedMotion: reduced, lang }));

      // 16. Cinematic GTA 6 × Cyberpunk 2077 Post-Processing Pass
      drawCinematicPostProcess(ctx, lighting, {
        time: visualTime,
        reduced,
        muzzleStr: heroMuzzleStr,
        muzzleSx,
        muzzleSy,
        muzzleColor,
        aimAngle: heroAimAngle,
        blastFlashes,
        now,
      });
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
    pruneList(blastFlashes, now);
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
