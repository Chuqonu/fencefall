/**
 * Fencefall — Pseudo-3D (2.5D) Elevated-Rampart Battlefield Renderer (360×640 logical space).
 * v2 AAA GTA 6 Vice-Noir × Cyberpunk 2077 Optical Realism & Emissive Bloom Pipeline.
 *
 * Orchestrates strict 3D elevation depth layering:
 *   1. World Sky, Painterly Clouds, Mega-Skyline & Wet-Asphalt Boulevard (`drawWorld`)
 *   2. Ground Hazards, Projected Legacy Clouds & Armored Vehicles (`drawHazardsGround`, `drawSweepers`)
 *   3. Dynamic Wet-Street Gunfire & Explosion Specular Reflection Bounce (`drawStreetDynamicBounce`)
 *   4. Perspective Ground Range Wash (`drawRange`)
 *   5. Ground Enemies sorted back-to-front by `wy` (nonlinear scale, aerial fog & rim light)
 *   6. Air Enemy Ground Shadows (projected flat on perspective street)
 *   7. Elevated Air Enemies (projected at altitude `wz`)
 *   8. Elevated Rampart Parapet & Command Deck Foreground (`drawRampartForeground` — occludes lower trench!)
 *   9. Concrete Parapet Lip & Command Deck Dynamic Light Bounce (`drawParapetLipBounce`)
 *  10. 3D Downward Manual Aim Laser Sight + Hero & Rampart Defenders + Hero Silhouette Rim Bounce
 *  11. 3D Ballistic Projectiles (optical tracer tails, wet-road glints & true 3D elevation arcs)
 *  12. Overhead Hazards, Beams, Drones & Airstrikes (`drawHazardsOverhead`, `drawBeams`)
 *  13. Perspective Range Ring Stroke Overlay (`drawRange`)
 *  14. Transient Run Effects (`drawRunEffects`) + Quarter-Res Real-Time Emissive Optical Bloom Pass
 *  15. Sleek Filmic Diegetic Enemy HP Bars, Target Lock Brackets & Status Badges
 *  16. 3D Holographic Wall Shield Dome, Aegis Deflection Arc & Rampart Wall Integrity Holo-Bar (`drawFence`)
 *  17. Boss/Horde Horizon Warning Pulse + Crisp Combat Particles & Damage Numbers (`effects.draw`)
 *  18. Cinematic Post-Processing Pass (3-plane depth weather, lens mist glints, anamorphic glint, vignette)
 *
 * Simulation state and gameplay RNG are strictly read-only.
 */

import { createActorSampler, footWorldY } from './actor-motion.js';
import { drawLeaderGauge, placeNumber, reserveThreat } from './combat-labels.js';
import * as worldRender from './world.js';
import {
  drawDefender,
  defenderSize,
  drawManualAim,
  heroMuzzleOffset,
  HERO_ANCHOR_Y_OFFSET,
  computeGatlingVisualParams,
} from './defenders.js';
import { getGunStats } from '../systems/hero.js';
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
  formatDamageNumber,
} from './effects.js';
import {
  CAMERA_3D,
  projectPoint,
  unprojectScreen,
  roadEdgesAtWorldY,
  projectSpan,
  projectVelocityAngle,
  cameraParallaxOffset,
  getBiomeLighting,
  rgba,
  lerpColor,
} from './camera3d.js';
import {
  createBloomPass,
  drawGlowSprite,
  drawWetStreak,
  getConcreteTexture,
  getMetalDeckTexture,
} from './textures.js';
import { getUnitStats } from '../data/towers.js';
import { ENEMIES } from '../data/enemies.js';
import { getFeedback } from '../feedback-table.js';
import { MOTION, readCssPalette, triggerHaptic } from '../motion.js';
import { ARENA, HERO_POS, clamp, hitSlot as hitSlotAt, slotGeometry } from '../shared.js';

const LETTERBOX = '#04060c';
const FIELD = '#070b14';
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
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'low';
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
  // Keep the fallback and its procedural drawing caches on the same CPU
  // raster path. SwiftShader otherwise serializes thousands of tiny gradient
  // draws as GPU work even when the game explicitly falls back to Canvas.
  return target.getContext('2d', { willReadFrequently: true });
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
  const drop = ctx.createLinearGradient(0, topY - 16, 0, topY);
  drop.addColorStop(0, 'rgba(2, 4, 9, 0)');
  drop.addColorStop(1, 'rgba(2, 4, 9, 0.82)');
  ctx.fillStyle = drop;
  ctx.fillRect(0, topY - 16, w, 16);

  // Elevated concrete & gunmetal parapet battlement cap
  const capGrad = ctx.createLinearGradient(0, topY, 0, botY);
  capGrad.addColorStop(0, '#3a4658');
  capGrad.addColorStop(0.22, '#222b38');
  capGrad.addColorStop(0.75, '#151c27');
  capGrad.addColorStop(1, '#0b1018');
  ctx.fillStyle = capGrad;
  ctx.fillRect(0, topY, w, botY - topY);

  const concreteTex = typeof ctx.createPattern === 'function' ? getConcreteTexture(1) : null;
  if (concreteTex) {
    const pat = ctx.createPattern(concreteTex, 'repeat');
    if (pat) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = pat;
      ctx.fillRect(0, topY, w, botY - topY);
      ctx.restore();
    }
  }

  // Crisp glowing neon tactical bevel strip along parapet rim
  ctx.fillStyle = rgba(lighting.neonPrimary, 0.65 + muzzle * 0.30);
  ctx.fillRect(0, topY, w, 2);
  ctx.fillStyle = rgba(lighting.neonSecondary, 0.36);
  ctx.fillRect(0, botY - 2, w, 1.5);

  // Battlement embrasures / steel plates
  for (let bx = 12; bx < w - 12; bx += 44) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fillRect(bx, topY + 4, 28, botY - topY - 8);
    ctx.fillStyle = 'rgba(4, 8, 14, 0.65)';
    ctx.fillRect(bx + 28, topY + 2, 3, botY - topY - 4);
  }

  // Elevated Command Deck floor plating
  const deckGrad = ctx.createLinearGradient(0, botY, 0, h);
  deckGrad.addColorStop(0, '#101622');
  deckGrad.addColorStop(0.45, '#17202e');
  deckGrad.addColorStop(1, '#0b1019');
  ctx.fillStyle = deckGrad;
  ctx.fillRect(0, botY, w, h - botY);

  const metalTex = typeof ctx.createPattern === 'function' ? getMetalDeckTexture(1) : null;
  if (metalTex) {
    const pat = ctx.createPattern(metalTex, 'repeat');
    if (pat) {
      ctx.save();
      ctx.globalAlpha = 0.48;
      ctx.fillStyle = pat;
      ctx.fillRect(0, botY, w, h - botY);
      ctx.restore();
    }
  }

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
  const padY = CAMERA_3D.deckHeroY - 4;
  const padGrad = ctx.createRadialGradient(180, padY, 7, 180, padY, 52);
  padGrad.addColorStop(0, rgba(lighting.neonPrimary, 0.20 + muzzle * 0.16));
  padGrad.addColorStop(1, rgba(lighting.neonPrimary, 0));
  ctx.fillStyle = padGrad;
  ctx.beginPath();
  ctx.ellipse(180, padY, 52, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// =========================================================================
// SLEEK FILMIC DIEGETIC CYBERPUNK HP BARS, TARGET LOCK & STATUS BADGES
// =========================================================================
function drawHpBar(ctx, x, y, width, hp, maxHp, emphasize, isBoss = false, isElite = false, uiScale = 1) {
  if (!Number.isFinite(hp)) return;
  const max = Number.isFinite(maxHp) && maxHp > 0 ? maxHp : Math.max(hp, 1);
  const ratio = clamp(hp / max, 0, 1);
  const sc = clamp(uiScale, 0.62, 1.18);
  const barH = (isBoss ? 5.6 : isElite ? 4.3 : 3.3) * Math.max(0.74, sc);
  const fillW = Math.max(0, Math.min(width, width * ratio));

  if (!isRichCtx(ctx)) {
    ctx.fillStyle = '#101418';
    ctx.fillRect(Math.round(x - 1), Math.round(y - 1), Math.round(width + 2), Math.round(barH + 2));
    ctx.fillStyle = ratio > 0.55 ? '#6cd458' : ratio > 0.28 ? '#f4c046' : '#ef5244';
    if (fillW > 0) ctx.fillRect(Math.round(x), Math.round(y), Math.round(fillW), Math.round(barH));
    return;
  }

  ctx.save();
  // Ultra-sleek translucent obsidian micro-plate (Cyberpunk 2077 / Helldivers diegetic style)
  const padX = isBoss ? 1.8 : 1.1;
  const padY = isBoss ? 1.5 : 1.0;
  chamferRect(ctx, x - padX, y - padY, width + padX * 2, barH + padY * 2, isBoss ? 2.4 : 1.4);
  ctx.fillStyle = 'rgba(4, 8, 16, 0.84)';
  ctx.fill();

  ctx.strokeStyle = isBoss
    ? (emphasize ? 'rgba(255, 164, 180, 0.96)' : 'rgba(255, 68, 102, 0.82)')
    : isElite
      ? 'rgba(255, 208, 92, 0.78)'
      : 'rgba(92, 232, 255, 0.36)';
  ctx.lineWidth = isBoss ? 1.15 : isElite ? 0.95 : 0.7;
  ctx.stroke();

  // Subtle recessed track groove
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fillRect(x, y, width, barH);

  if (fillW > 0.5) {
    if (isBoss || isElite) {
      const grad = ctx.createLinearGradient(x, y, x + width, y);
      if (isBoss) {
        grad.addColorStop(0, emphasize ? '#ffe0da' : '#ff325c');
        grad.addColorStop(0.65, emphasize ? '#ff6a82' : '#d61c46');
        grad.addColorStop(1, emphasize ? '#ff4c68' : '#8c102e');
      } else {
        grad.addColorStop(0, emphasize ? '#fff6c6' : '#ffdf64');
        grad.addColorStop(1, emphasize ? '#f6b234' : '#c86e14');
      }
      chamferRect(ctx, x, y, fillW, barH, isBoss ? 1.5 : 0.8);
      ctx.fillStyle = grad;
      ctx.fill();
    } else {
      ctx.fillStyle = ratio > 0.55
        ? (emphasize ? '#a6ffea' : '#32d8a8')
        : ratio > 0.28
          ? (emphasize ? '#ffea98' : '#f4b43e')
          : (emphasize ? '#ffc8c0' : '#ea3e44');
      ctx.fillRect(x, y, fillW, barH);
    }

    // Crisp upper glass specular hairline
    ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.fillRect(x + 0.5, y + 0.35, Math.max(0, fillW - 1), Math.max(0.6, barH * 0.30));

    // Signature Cyberpunk incandescent frontier spark at active fill edge
    if (ratio < 0.992 && fillW > 2) {
      ctx.fillStyle = isBoss ? '#fff2f6' : '#ffffff';
      ctx.fillRect(x + fillW - 1.2, y - 0.3, 1.3, barH + 0.6);
    }

    // Precision boss armor segment dividers
    if (isBoss && width >= 40) {
      const segs = width >= 58 ? 5 : 4;
      ctx.fillStyle = 'rgba(4, 8, 16, 0.62)';
      for (let k = 1; k < segs; k++) {
        ctx.fillRect(x + (width * k) / segs - 0.45, y, 0.9, barH);
      }
    }
  }

  // Boss / Elite subtle micro wing-ticks for instant tactical hierarchy
  if (isBoss || isElite) {
    ctx.fillStyle = isBoss ? 'rgba(255, 72, 108, 0.88)' : 'rgba(255, 212, 92, 0.82)';
    const tickH = barH + 1.6;
    ctx.fillRect(x - padX - 2.0, y - 0.8, 1.2, tickH);
    ctx.fillRect(x + width + padX + 0.8, y - 0.8, 1.2, tickH);
  }
  ctx.restore();
}

function drawTargetMark(ctx, x, y, width, isBoss = false, uiScale = 1, time = 0, reduced = false) {
  const sc = clamp(uiScale, 0.62, 1.18);
  const h = (isBoss ? 5.6 : 3.3) * Math.max(0.74, sc);
  if (!isRichCtx(ctx)) {
    ctx.fillStyle = '#fff6c8';
    ctx.fillRect(Math.round(x - 4), Math.round(y - 1), 2, 2);
    ctx.fillRect(Math.round(x + width + 2), Math.round(y - 1), 2, 2);
    return;
  }
  const pulse = reduced ? 0 : Math.sin(time * 9) * 0.7;
  const pad = (isBoss ? 4.4 : 2.8) * sc + pulse * 0.6;
  const arm = (isBoss ? 3.2 : 2.3) * sc;
  const col = isBoss ? '#ff4872' : '#46f6ff';

  ctx.save();
  ctx.strokeStyle = col;
  ctx.lineWidth = (isBoss ? 1.3 : 1.05) * Math.max(0.8, sc);
  ctx.beginPath();
  // Left holographic bracket
  ctx.moveTo(x - pad, y - 1.8);
  ctx.lineTo(x - pad - arm, y - 1.8);
  ctx.lineTo(x - pad - arm, y + h + 1.8);
  ctx.lineTo(x - pad, y + h + 1.8);
  // Right holographic bracket
  ctx.moveTo(x + width + pad, y - 1.8);
  ctx.lineTo(x + width + pad + arm, y - 1.8);
  ctx.lineTo(x + width + pad + arm, y + h + 1.8);
  ctx.lineTo(x + width + pad, y + h + 1.8);
  ctx.stroke();

  // Micro lock-on pips
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x - pad - arm - 1.2, y + h * 0.5 - 0.6, 1.2, 1.2);
  ctx.fillRect(x + width + pad + arm, y + h * 0.5 - 0.6, 1.2, 1.2);
  ctx.restore();
}

function drawStatusIcon(ctx, type, cx, cy, r) {
  if (!isRichCtx(ctx)) {
    ctx.fillStyle = type === 'burn' ? '#ff6a28' : type === 'poison' ? '#70d448' : (type === 'freeze' || type === 'slow' || type === 'frostbite') ? '#78e6ff' : type === 'vulnerable' ? '#d86eff' : '#ffe25a';
    ctx.fillRect(Math.round(cx - 2), Math.round(cy - 2), 4, 4);
    return;
  }
  const rimCol = type === 'burn' ? '#ff6c2c'
    : type === 'poison' ? '#7eff54'
    : (type === 'freeze' || type === 'slow' || type === 'frostbite') ? '#58f2ff'
    : type === 'paralyze' ? '#ffe848'
    : type === 'vulnerable' ? '#e46cff'
    : '#ffd862';

  ctx.save();
  // Sleek chamfered hexagonal cyber-chip
  ctx.fillStyle = 'rgba(5, 10, 20, 0.90)';
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 6;
    const vx = cx + Math.cos(a) * r;
    const vy = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rimCol;
  ctx.lineWidth = 0.9;
  ctx.stroke();

  if (type === 'burn') {
    ctx.fillStyle = '#ff6824';
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.64);
    ctx.quadraticCurveTo(cx + r * 0.56, cy, cx, cy + r * 0.58);
    ctx.quadraticCurveTo(cx - r * 0.56, cy, cx, cy - r * 0.64);
    ctx.fill();
    ctx.fillStyle = '#fff2b0';
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.14, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'freeze' || type === 'slow' || type === 'frostbite') {
    ctx.strokeStyle = type === 'freeze' ? '#ffffff' : '#8ef4ff';
    ctx.lineWidth = Math.max(0.85, r * 0.22);
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI) / 3;
      const dx = Math.cos(a) * r * 0.56;
      const dy = Math.sin(a) * r * 0.56;
      ctx.beginPath(); ctx.moveTo(cx - dx, cy - dy); ctx.lineTo(cx + dx, cy + dy); ctx.stroke();
    }
  } else if (type === 'paralyze') {
    ctx.strokeStyle = '#ffe84c';
    ctx.lineWidth = Math.max(0.95, r * 0.25);
    ctx.beginPath();
    ctx.moveTo(cx + r * 0.18, cy - r * 0.56);
    ctx.lineTo(cx - r * 0.30, cy + r * 0.06);
    ctx.lineTo(cx + r * 0.24, cy + r * 0.06);
    ctx.lineTo(cx - r * 0.18, cy + r * 0.58);
    ctx.stroke();
  } else if (type === 'vulnerable') {
    ctx.strokeStyle = '#e072ff';
    ctx.lineWidth = Math.max(0.85, r * 0.22);
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx + r * 0.62, cy);
    ctx.moveTo(cx, cy - r * 0.62); ctx.lineTo(cx, cy + r * 0.62);
    ctx.stroke();
  } else if (type === 'poison') {
    ctx.fillStyle = '#7eff54';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2); ctx.fill();
  } else if (type === 'stun') {
    ctx.fillStyle = '#ffe252';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = '#e0a8ff';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.36, 0, Math.PI * 2); ctx.fill();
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

function drawStatuses(ctx, enemy, anchorX, y, uiScale = 1, maxIcons = 5) {
  const shown = collectActiveStatuses(enemy);
  if (!shown.length) return;
  const count = Math.min(shown.length, maxIcons);
  const cell = STATUS_CELL * clamp(uiScale, 0.68, 1.12);
  const r = cell * 0.48;
  const stride = cell + 1.8;
  const totalW = count * stride - 1.8;
  let cx = anchorX - totalW / 2 + r;
  const cy = y + r;
  for (let i = 0; i < count; i++) {
    drawStatusIcon(ctx, shown[i], cx, cy, r);
    cx += stride;
  }
}

// =========================================================================
// 3D BALLISTIC PROJECTILE PROJECTION & OPTICAL TRACER RENDERING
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
      wz = 30 - 15 * u;
    } else if (subKind === 'basketball' || subKind === 'tennis') {
      wz = 13 + 30 * Math.sin(u * Math.PI);
    } else if (subKind === 'chaos_bolt' || pKind === 'boss_bolt') {
      wz = 22 + 7 * Math.sin(u * Math.PI * 2);
    } else {
      wz = 13 + 14 * Math.sin(u * Math.PI);
    }
    const ground = projectPoint(wx, clampedY, 0);
    const pos = projectPoint(wx, clampedY, wz);
    return { sx: pos.sx, sy: pos.sy, scale: pos.scale, depth: pos.depth, fog: pos.fog, wz, groundSx: ground.sx, groundSy: ground.sy, onDeck: false };
  }

  // Player / Hero / Skill projectile: crisp 3D ballistic arc descending from elevated rampart barrel!
  const isAirBlade = pKind === 'air_blade';
  const isMissile = pKind === 'thermobaric' || pKind === 'interceptor_missile';
  const isCryo = pKind === 'dry_ice' || pKind === 'dry_ice_shard' || pKind === 'glacier';
  const isSplit = pKind === 'split_bullet' || (Array.isArray(p.tags) && p.tags.includes('split'));
  const targetIsAir = target && isAirEnemy(target);
  const targetWz = targetIsAir
    ? enemyAltitude(target) * 1.15 + 11
    : isAirBlade ? 19 : 13;

  // High rampart barrel clearance smoothly descending over the lower street barricade
  const wzAtFence = isSplit ? targetWz : isMissile ? 38 : targetIsAir ? 36 : isCryo ? 31 : 28;

  if (wy > ARENA.fenceY) {
    // Smooth elevation bridge across parapet from high Hero gun barrel down onto street lane
    const muzzleWorldY = HERO_POS.y - 10;
    const frac = clamp((wy - ARENA.fenceY) / Math.max(1, muzzleWorldY - ARENA.fenceY), 0, 1);
    const pFence = projectPoint(wx, ARENA.fenceY, wzAtFence);
    const isHeroSide = Math.abs(wx - HERO_POS.x) < 44;
    const deckP = projectPoint(wx, wy, 0);
    const startSx = isHeroSide ? (muzzle.sx + (wx - HERO_POS.x) * 0.42) : deckP.sx;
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
  // Subtle true ballistic loft for missiles & smooth downward trajectory from elevated wall for bullets
  const arcBoost = isMissile ? Math.sin(u * Math.PI) * 34 : isCryo ? Math.sin(u * Math.PI) * 6 : 0;
  const wz = targetWz + (wzAtFence - targetWz) * Math.pow(u, 1.32) + arcBoost;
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

function drawEnemyProjectile(ctx, p, proj, rich, time, reduced, bloom, bloomBudget) {
  const x = proj.sx;
  const y = proj.sy;
  const sc = proj.scale;
  const subKind = String(p.projectileKind || p.subKind || p.kind || '');
  if (!rich) {
    ctx.fillStyle = '#ff6848';
    ctx.fillRect(Math.round(p.x - 3), Math.round(p.y - 3), 6, 6);
    return;
  }

  const glowCol = subKind === 'zap' ? '#70eeff'
    : (subKind === 'chaos_bolt' || p.kind === 'boss_bolt') ? '#e85cff'
    : subKind === 'basketball' ? '#ff822e'
    : subKind === 'tennis' ? '#dcff44'
    : subKind === 'tentacle' ? '#48f0e6'
    : '#9cf44e';

  ctx.save();
  // Grounded contact shadow + wet-asphalt reflection glint underneath arcing enemy ordnance
  if (proj.wz > 3 && proj.groundSy <= CAMERA_3D.fenceBaseY + 2) {
    const prox = 1 / (1 + proj.wz * 0.028);
    ctx.fillStyle = `rgba(3, 6, 12, ${(0.40 * prox).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(proj.groundSx, proj.groundSy, Math.max(2.2, 5.4 * sc), Math.max(1.1, 2.3 * sc), 0, 0, Math.PI * 2);
    ctx.fill();
    if (!reduced && proj.depth > 0.16) {
      drawGlowSprite(ctx, proj.groundSx, proj.groundSy, Math.max(4, 9 * sc), glowCol, 0.24 * prox * proj.depth, 'lighter');
    }
  }

  ctx.translate(x, y);
  ctx.scale(sc, sc);

  if (subKind === 'basketball') {
    drawGlowSprite(ctx, 0, 0, 10, '#ff7e28', 0.45, 'lighter');
    const ballGrad = ctx.createRadialGradient(-1.6, -1.8, 0.8, 0, 0, 5.5);
    ballGrad.addColorStop(0, '#ffc072');
    ballGrad.addColorStop(0.55, '#f0681c');
    ballGrad.addColorStop(1, '#6a2208');
    ctx.fillStyle = ballGrad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.15;
    ctx.beginPath(); ctx.arc(0, 0, 5.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-4.4, 0); ctx.lineTo(4.4, 0); ctx.stroke();
  } else if (subKind === 'tennis') {
    drawGlowSprite(ctx, 0, 0, 9.5, '#dcff44', 0.55, 'lighter');
    ctx.fillStyle = '#ebff4c';
    ctx.strokeStyle = '#387828';
    ctx.lineWidth = 1.15;
    ctx.beginPath(); ctx.arc(0, 0, 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (subKind === 'zap') {
    drawGlowSprite(ctx, 0, 0, 13, '#68ecff', 0.72, 'lighter');
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffe84c';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, 4.1, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (subKind === 'stinger' || subKind === 'queen_stinger') {
    const r = subKind === 'queen_stinger' ? 1.35 : 1;
    drawGlowSprite(ctx, 0, 0, 9 * r, '#a4ff38', 0.46, 'lighter');
    ctx.fillStyle = '#b4ff44';
    ctx.strokeStyle = '#1b420c';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, 6.8 * r); ctx.lineTo(3.2 * r, -4.2 * r); ctx.lineTo(-3.2 * r, -4.2 * r);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  } else if (subKind === 'tentacle') {
    drawGlowSprite(ctx, 0, 0, 11, '#48f0e6', 0.50, 'lighter');
    ctx.fillStyle = '#48e8e0';
    ctx.strokeStyle = '#0c4c5c';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 0, 5.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e4fffc';
    ctx.beginPath(); ctx.arc(-1.5, -1.5, 2.0, 0, Math.PI * 2); ctx.fill();
  } else if (subKind === 'chaos_bolt' || p.kind === 'boss_bolt') {
    drawGlowSprite(ctx, 0, 0, 17, '#e24cff', 0.85, 'lighter');
    ctx.fillStyle = '#f08cff';
    ctx.strokeStyle = '#ffe668';
    ctx.lineWidth = 1.45;
    ctx.beginPath(); ctx.arc(0, 0, 5.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 0, 2.2, 0, Math.PI * 2); ctx.fill();
  } else {
    drawGlowSprite(ctx, 0, 0, 11, '#9cf44e', 0.56, 'lighter');
    ctx.fillStyle = '#a4f654';
    ctx.strokeStyle = '#244a12';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0, -6.5); ctx.quadraticCurveTo(5, 0, 0, 5.2); ctx.quadraticCurveTo(-5, 0, 0, -6.5);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();

  if (bloom && bloom.supported && bloomBudget && bloomBudget.left > 0) {
    const isMajor = subKind === 'chaos_bolt' || p.kind === 'boss_bolt' || subKind === 'zap' || subKind === 'queen_stinger';
    if (isMajor || bloomBudget.left > 16) {
      bloom.addGlow(x, y, (isMajor ? 22 : 13) * sc, glowCol, isMajor ? 0.80 : 0.42);
      bloomBudget.left--;
    }
  }
}

function drawProjectile(ctx, projectile, target, muzzle, time, reduced, bloom, bloomBudget, overdriveActive = false) {
  const rich = isRichCtx(ctx);
  const proj = projectProjectilePos(projectile, target, muzzle);

  if (isEnemyProjectile(projectile)) {
    drawEnemyProjectile(ctx, projectile, proj, rich, time, reduced, bloom, bloomBudget);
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
  const isHeroBullet = pKind === 'gun_bullet' || pKind === 'split_bullet' || ink.kind === 'hero' || projectile.skillId === 'gun';
  const isOverdriveShot = Boolean(overdriveActive && isHeroBullet);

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
  const isFireBullet = elem === 'fire';
  const isIceBullet = elem === 'ice' || elem === 'frost';
  const isElecBullet = elem === 'electric' || elem === 'lightning';
  const reflCol = isOverdriveShot ? '#4ef6ff'
    : isThermo || isFireBullet ? '#ff6424'
    : isCryo || isIceBullet ? '#54f0ff'
    : isAirBlade ? '#58ffc0'
    : isElecBullet ? '#ffe84c'
    : isMissile ? '#7cecff'
    : '#ffbe58';

  // Dynamic wet-street ground reflection glint moving underneath every luminous projectile!
  if (!reduced && !proj.onDeck && proj.groundSy <= CAMERA_3D.fenceBaseY + 2 && proj.depth > 0.12) {
    const prox = 1 / (1 + proj.wz * 0.026);
    const glintAlpha = alpha * clamp(proj.depth, 0.22, 1) * prox;
    const majorOrdnance = isThermo || isAirBlade || isMissile || crit || (isCryo && pKind !== 'dry_ice_shard');
    if (majorOrdnance) {
      drawWetStreak(
        ctx,
        proj.groundSx,
        proj.groundSy - 2 * pScale,
        Math.max(4, 11 * pScale * vScale),
        Math.max(8, 22 * pScale),
        reflCol,
        0.34 * glintAlpha,
        time,
        reduced
      );
    } else {
      ctx.save();
      if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (isOverdriveShot ? 0.34 : 0.24) * glintAlpha;
      ctx.fillStyle = reflCol;
      ctx.beginPath();
      ctx.ellipse(proj.groundSx, proj.groundSy, Math.max(2.6, (isOverdriveShot ? 10.2 : 8.2) * pScale * vScale), Math.max(1.2, 2.6 * pScale), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(proj.sx, proj.sy);
  ctx.rotate(angle);
  ctx.scale(pScale, pScale);

  // 1. Compressed Air Blade — supersonic plasma-mint pressure crescent + slipstream ribbons
  if (isAirBlade) {
    const halfW = clamp((finite(projectile.radius) || 34), 18, 64);
    const mainCol = projectile.evolved ? '#54f0ff' : '#58ffc4';
    drawGlowSprite(ctx, 2, 0, halfW * 0.65, mainCol, 0.34, 'lighter');

    // Trailing slipstream vortex wake
    const wakeGrad = ctx.createLinearGradient(-22, 0, 12, 0);
    wakeGrad.addColorStop(0, 'rgba(92, 250, 210, 0)');
    wakeGrad.addColorStop(0.55, projectile.evolved ? 'rgba(84, 240, 255, 0.78)' : 'rgba(88, 255, 198, 0.74)');
    wakeGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = wakeGrad;
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.quadraticCurveTo(2, -halfW * 0.74, -16, -halfW);
    ctx.quadraticCurveTo(-3, -halfW * 0.38, -6, 0);
    ctx.quadraticCurveTo(-3, halfW * 0.38, -16, halfW);
    ctx.quadraticCurveTo(2, halfW * 0.74, 12, 0);
    ctx.closePath();
    ctx.fill();

    // Razor-bright supersonic leading ridge
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(-12, -halfW * 0.92);
    ctx.quadraticCurveTo(4, -halfW * 0.52, 11.5, 0);
    ctx.quadraticCurveTo(4, halfW * 0.52, -12, halfW * 0.92);
    ctx.stroke();

    ctx.restore();
    if (bloom && bloom.supported && bloomBudget && bloomBudget.left > 0) {
      bloom.addGlow(proj.sx, proj.sy, Math.max(18, halfW * 0.75 * pScale), mainCol, 0.68 * alpha);
      bloomBudget.left--;
    }
    return;
  }

  // 2. Thermobaric Missile — armored rocket with Mach-diamond plasma plume & optical thrust halo
  if (isThermo) {
    const sc = projectile.evolved ? 1.4 : 1.08;
    ctx.scale(sc, sc);
    drawGlowSprite(ctx, -6, 0, 22, '#ff6a22', 0.72, 'lighter');

    // Dark backlit exhaust trail smoke
    if (!reduced) {
      ctx.fillStyle = 'rgba(22, 18, 24, 0.38)';
      ctx.beginPath();
      ctx.ellipse(-26, 0, 12, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Incandescent Mach-diamond jet plume
    const plumeLen = reduced ? 18 : 30 + Math.sin(time * 48 + proj.sx) * 4;
    const tail = ctx.createLinearGradient(-plumeLen, 0, -3, 0);
    tail.addColorStop(0, 'rgba(255, 76, 18, 0)');
    tail.addColorStop(0.45, 'rgba(255, 118, 28, 0.88)');
    tail.addColorStop(0.82, '#ffe878');
    tail.addColorStop(1, '#ffffff');
    ctx.fillStyle = tail;
    ctx.beginPath();
    ctx.moveTo(-plumeLen, 0); ctx.lineTo(-4, -4.8); ctx.lineTo(-4, 4.8); ctx.closePath();
    ctx.fill();

    // Inner white-hot exhaust spear
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-plumeLen * 0.52, 0); ctx.lineTo(-4, -1.9); ctx.lineTo(-4, 1.9); ctx.closePath();
    ctx.fill();

    // Stabilizer fins
    ctx.fillStyle = '#382226';
    ctx.beginPath();
    ctx.moveTo(-6, -4); ctx.lineTo(-9.5, -7.2); ctx.lineTo(-2, -4);
    ctx.moveTo(-6, 4); ctx.lineTo(-9.5, 7.2); ctx.lineTo(-2, 4);
    ctx.closePath();
    ctx.fill();

    // Brushed warhead body + specular ridge
    rRect(ctx, -6, -4.1, 14, 8.2, 2.8);
    const bodyGrad = ctx.createLinearGradient(0, -4, 0, 4);
    bodyGrad.addColorStop(0, '#ff7848');
    bodyGrad.addColorStop(0.42, '#d83618');
    bodyGrad.addColorStop(1, '#58120c');
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = '#ffe468';
    ctx.beginPath(); ctx.moveTo(8, -3.9); ctx.lineTo(14.8, 0); ctx.lineTo(8, 3.9); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillRect(-3, -2.8, 10, 1.2);
    ctx.restore();

    if (bloom && bloom.supported && bloomBudget && bloomBudget.left > 0) {
      const tx = proj.sx - Math.cos(angle) * 20 * pScale * sc;
      const ty = proj.sy - Math.sin(angle) * 20 * pScale * sc;
      bloom.addBeam(tx, ty, proj.sx, proj.sy, 7 * pScale * sc, '#ff7828', 0.85 * alpha);
      bloom.addGlow(proj.sx, proj.sy, 26 * pScale * sc, '#ff6e24', 0.85 * alpha);
      bloomBudget.left--;
    }
    return;
  }

  // 3. Dry Ice / Glacier / Dry Ice Shard — faceted cryo-neon spears with frost-mist wake
  if (isCryo) {
    const isGlacier = pKind === 'glacier' || projectile.evolved === true;
    const isShard = pKind === 'dry_ice_shard';
    const sc = isGlacier ? 1.85 : isShard ? 0.68 : 1.08;
    ctx.scale(sc, sc);
    drawGlowSprite(ctx, 2, 0, isGlacier ? 18 : 12, '#54f0ff', 0.62, 'lighter');

    const tailLen = reduced ? 12 : 28;
    const tailGrad = ctx.createLinearGradient(-tailLen, 0, 8, 0);
    tailGrad.addColorStop(0, 'rgba(64, 212, 255, 0)');
    tailGrad.addColorStop(0.55, 'rgba(116, 244, 255, 0.80)');
    tailGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = tailGrad;
    ctx.beginPath();
    ctx.moveTo(-tailLen, 0); ctx.lineTo(-2, -3.5); ctx.lineTo(10, 0); ctx.lineTo(-2, 3.5); ctx.closePath();
    ctx.fill();

    // Outer crystalline body
    const iceGrad = ctx.createLinearGradient(0, -4.4, 0, 4.4);
    iceGrad.addColorStop(0, '#e8fdff');
    iceGrad.addColorStop(0.45, isGlacier ? '#8cf2ff' : '#64e6ff');
    iceGrad.addColorStop(1, '#1a7ca4');
    ctx.fillStyle = iceGrad;
    ctx.strokeStyle = '#0e4464';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(11.5, 0); ctx.lineTo(0.5, -4.3); ctx.lineTo(-6.5, 0); ctx.lineTo(0.5, 4.3); ctx.closePath();
    ctx.fill(); ctx.stroke();

    // Inner specular refraction facet
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(9.2, 0); ctx.lineTo(0.5, -2.0); ctx.lineTo(-3, 0); ctx.closePath();
    ctx.fill();
    ctx.restore();

    if (bloom && bloom.supported && bloomBudget && bloomBudget.left > 0 && !isShard) {
      const tx = proj.sx - Math.cos(angle) * 18 * pScale * sc;
      const ty = proj.sy - Math.sin(angle) * 18 * pScale * sc;
      bloom.addBeam(tx, ty, proj.sx, proj.sy, 4.5 * pScale * sc, '#54f0ff', 0.72 * alpha);
      bloomBudget.left--;
    }
    return;
  }

  // 4. Bastion Interceptor Missile — sleek cyber-seeker rocket
  if (isMissile) {
    drawGlowSprite(ctx, -4, 0, 14, '#5ceeff', 0.65, 'lighter');
    const tail = ctx.createLinearGradient(-24, 0, 0, 0);
    tail.addColorStop(0, 'rgba(92, 232, 255, 0)');
    tail.addColorStop(0.65, 'rgba(130, 244, 255, 0.85)');
    tail.addColorStop(1, '#ffffff');
    ctx.fillStyle = tail;
    ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(-3, -3.0); ctx.lineTo(-3, 3.0); ctx.closePath(); ctx.fill();
    rRect(ctx, -4, -2.9, 10, 5.8, 2);
    ctx.fillStyle = '#dcecf8'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.15; ctx.stroke();
    ctx.fillStyle = '#ff4436';
    ctx.beginPath(); ctx.moveTo(6, -2.9); ctx.lineTo(11.6, 0); ctx.lineTo(6, 2.9); ctx.closePath(); ctx.fill();
    ctx.restore();

    if (bloom && bloom.supported && bloomBudget && bloomBudget.left > 0) {
      bloom.addGlow(proj.sx, proj.sy, 17 * pScale, '#68f0ff', 0.68 * alpha);
      bloomBudget.left--;
    }
    return;
  }

  // 5. Split Secondary Bullet
  if (isSplit) {
    ctx.scale(vScale * 0.88, vScale * 0.88);
    const tailLen = reduced ? 9 : (isOverdriveShot ? 27 : 20);
    if (isOverdriveShot) {
      drawGlowSprite(ctx, 1, 0, 9.5, '#4ef6ff', proj.onDeck ? 0.24 : 0.46, 'lighter');
      ctx.fillStyle = 'rgba(72, 246, 255, 0.62)';
      ctx.beginPath(); ctx.moveTo(-tailLen, 0); ctx.lineTo(0, -3.0); ctx.lineTo(7, 0); ctx.lineTo(0, 3.0); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 224, 96, 0.90)';
      ctx.beginPath(); ctx.moveTo(-tailLen * 0.72, 0); ctx.lineTo(0, -1.6); ctx.lineTo(6, 0); ctx.lineTo(0, 1.6); ctx.closePath();
      ctx.fill();
    } else {
      const tailGrad = ctx.createLinearGradient(-tailLen, 0, 5, 0);
      tailGrad.addColorStop(0, 'rgba(255, 118, 38, 0)');
      tailGrad.addColorStop(0.6, 'rgba(255, 180, 66, 0.85)');
      tailGrad.addColorStop(1, '#ffffff');
      ctx.fillStyle = tailGrad;
      ctx.beginPath(); ctx.moveTo(-tailLen, 0); ctx.lineTo(0, -2.3); ctx.lineTo(6, 0); ctx.lineTo(0, 2.3); ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = isOverdriveShot ? '#ffe464' : '#ffbc38';
    ctx.strokeStyle = isOverdriveShot ? '#126482' : '#681c0e';
    ctx.lineWidth = 1.05;
    ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-1, -2.5); ctx.lineTo(-3.6, 0); ctx.lineTo(-1, 2.5); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0.5, -0.7, 4.2, 1.4);
    ctx.restore();
    return;
  }

  // 6. Primary Rampart Railgun / Elemental Optical Tracer (scaled by visualScale & 3D perspective!)
  ctx.scale(vScale, vScale);
  const hasRicochet = (finite(projectile.bouncesLeft) ?? 0) > 0;

  const mainCol = isFireBullet ? '#ff5c1e' : isIceBullet ? '#5ef2ff' : isElecBullet ? '#ffe84c' : (ink.kind === 'hero' ? '#ff9e3c' : color.main);
  const coreCol = isFireBullet ? '#fff4be' : isIceBullet ? '#ffffff' : isElecBullet ? '#dcfcff' : color.core;
  const edgeCol = isFireBullet ? '#6a180a' : isIceBullet ? '#104b68' : isElecBullet ? '#1c4c88' : color.edge;
  const glowCol = isOverdriveShot ? '#4ef6ff' : isIceBullet ? '#5ef2ff' : isElecBullet ? '#6ee8ff' : isFireBullet ? '#ff6a22' : '#ffc85c';

  // Optical bloom halo (cached sprite — restrained on deck so rapid volleys never wash out Hero/Wall HP!)
  const haloR = (crit ? 12.5 : hasRicochet ? 10.5 : 8.5) + (isOverdriveShot ? 3.2 : 0);
  const haloAlpha = proj.onDeck ? (isOverdriveShot ? 0.28 : 0.22) : (crit ? (isOverdriveShot ? 0.68 : 0.58) : (isOverdriveShot ? 0.54 : 0.42));
  drawGlowSprite(ctx, 1, 0, haloR, glowCol, haloAlpha, 'lighter');
  if (isOverdriveShot && !proj.onDeck) {
    drawGlowSprite(ctx, -3, 0, haloR * 0.72, '#ffd852', 0.36, 'lighter');
  }

  // High-intensity dual-core optical tracer wake (gradient-free layered golden-cyan optical sheath during Overdrive!)
  const tailLen = (reduced ? 11 : crit ? 32 : hasRicochet ? 28 : 25) + (isOverdriveShot ? (reduced ? 4 : 11) : 0);
  if (isOverdriveShot) {
    // Sleek outer electric-cyan plasma sheath
    ctx.fillStyle = 'rgba(64, 246, 255, 0.56)';
    ctx.beginPath();
    ctx.moveTo(-tailLen, 0);
    ctx.lineTo(-2, crit ? -4.2 : -3.2);
    ctx.lineTo(7.5, 0);
    ctx.lineTo(-2, crit ? 4.2 : 3.2);
    ctx.closePath();
    ctx.fill();

    // Inner molten golden optical ribbon
    ctx.fillStyle = 'rgba(255, 224, 92, 0.88)';
    ctx.beginPath();
    ctx.moveTo(-tailLen * 0.76, 0);
    ctx.lineTo(-0.5, crit ? -2.4 : -1.85);
    ctx.lineTo(7.0, 0);
    ctx.lineTo(-0.5, crit ? 2.4 : 1.85);
    ctx.closePath();
    ctx.fill();
  } else {
    const tailGrad = ctx.createLinearGradient(-tailLen, 0, 6, 0);
    tailGrad.addColorStop(0, 'rgba(255, 240, 190, 0)');
    tailGrad.addColorStop(0.42, rgba(mainCol, 0.72));
    tailGrad.addColorStop(0.84, coreCol);
    tailGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = tailGrad;
    ctx.beginPath();
    ctx.moveTo(-tailLen, 0);
    ctx.lineTo(-1, crit ? -3.4 : -2.5);
    ctx.lineTo(6.5, 0);
    ctx.lineTo(-1, crit ? 3.4 : 2.5);
    ctx.closePath();
    ctx.fill();
  }

  // Razor-thin incandescent inner tracer filament
  ctx.strokeStyle = isOverdriveShot ? 'rgba(255, 255, 255, 0.96)' : 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = isOverdriveShot ? (crit ? 1.75 : 1.35) : (crit ? 1.5 : 1.05);
  ctx.beginPath();
  ctx.moveTo(-tailLen * (isOverdriveShot ? 0.82 : 0.72), 0);
  ctx.lineTo(isOverdriveShot ? 7.2 : 6, 0);
  ctx.stroke();

  // Sharp incandescent railgun bolt head
  ctx.fillStyle = isOverdriveShot ? '#ffe468' : mainCol;
  ctx.strokeStyle = isOverdriveShot ? '#146480' : edgeCol;
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(isOverdriveShot ? 10.6 : 9.5, 0);
  ctx.quadraticCurveTo(3, -3.5, -3.8, -2.1);
  ctx.lineTo(-2.0, 0);
  ctx.lineTo(-3.8, 2.1);
  ctx.quadraticCurveTo(3, 3.5, isOverdriveShot ? 10.6 : 9.5, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(2.8, 0, isOverdriveShot ? 4.4 : 3.8, isOverdriveShot ? 1.35 : 1.2, 0, 0, Math.PI * 2); ctx.fill();

  // Supersonic shock chevron on crits, ricochets, or hyper-charged Overdrive rounds
  if (crit || hasRicochet || isOverdriveShot) {
    ctx.strokeStyle = isOverdriveShot
      ? 'rgba(92, 248, 255, 0.92)'
      : crit ? 'rgba(255, 244, 170, 0.88)' : rgba(glowCol, 0.72);
    ctx.lineWidth = isOverdriveShot ? 1.15 : 1.0;
    ctx.beginPath();
    ctx.moveTo(-1.5, crit ? -6.2 : -4.8);
    ctx.lineTo(5.8, 0);
    ctx.lineTo(-1.5, crit ? 6.2 : 4.8);
    ctx.stroke();
  }
  ctx.restore();

  // Feed brightest hero/crit/overdrive tracers into the real-time quarter-res optical bloom buffer once clear of rampart
  if (!proj.onDeck && projectile.y <= ARENA.fenceY - 10 && bloom && bloom.supported && bloomBudget && bloomBudget.left > 0) {
    const isPriority = crit || hasRicochet || isOverdriveShot || vScale >= 1.15 || ink.kind === 'hero';
    if (isPriority || bloomBudget.left > 14) {
      const tx = proj.sx - Math.cos(angle) * Math.min(28, tailLen * 0.68) * pScale * vScale;
      const ty = proj.sy - Math.sin(angle) * Math.min(28, tailLen * 0.68) * pScale * vScale;
      const beamW = (crit ? (isOverdriveShot ? 4.6 : 4.0) : (isOverdriveShot ? 3.4 : 2.8)) * pScale * vScale;
      const beamAlpha = (crit ? 0.68 : isOverdriveShot ? 0.56 : 0.42) * alpha;
      bloom.addBeam(tx, ty, proj.sx, proj.sy, beamW, glowCol, beamAlpha);
      bloomBudget.left--;
    }
  }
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

function clipRoadPolygon(ctx) {
  if (typeof ctx.clip !== 'function') return false;
  const topE = roadEdgesAtWorldY(0);
  const botE = roadEdgesAtWorldY(ARENA.fenceY);
  ctx.beginPath();
  ctx.moveTo(topE.left + 1, topE.sy);
  ctx.lineTo(topE.right - 1, topE.sy);
  ctx.lineTo(botE.right - 1, botE.sy);
  ctx.lineTo(botE.left + 1, botE.sy);
  ctx.closePath();
  ctx.clip();
  return true;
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
  const footY = unit.kind === 'hero' || unit.type === 'hero' ? originP.sy + HERO_ANCHOR_Y_OFFSET : originP.sy + 8;

  ctx.save();
  if (!strokeOnly) {
    // Perspective ground-projected tactical coverage wash clipped cleanly to the boulevard road
    ctx.save();
    clipRoadPolygon(ctx);
    const farP = projectPoint(cx, clamp(cy - primary, 0, ARENA.fenceY), 0);
    const wash = ctx.createLinearGradient(0, farP.sy, 0, CAMERA_3D.fenceBaseY);
    wash.addColorStop(0, attack ? 'rgba(56, 242, 255, 0.16)' : 'rgba(125, 236, 206, 0.16)');
    wash.addColorStop(0.65, attack ? 'rgba(255, 204, 92, 0.06)' : 'rgba(125, 236, 206, 0.06)');
    wash.addColorStop(1, attack ? 'rgba(56, 242, 255, 0.14)' : 'rgba(125, 236, 206, 0.14)');
    ctx.fillStyle = wash;
    ctx.beginPath();
    traceProjectedCircle(ctx, cx, cy, primary, 40);
    ctx.fill();
    ctx.restore();

    // Glowing holographic rampart deck selection ellipse around defender
    ctx.strokeStyle = 'rgba(72, 242, 255, 0.88)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(originP.sx, footY, 44 * originP.scale, 18 * originP.scale, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Clip range boundary strokes strictly to the boulevard road polygon (no slashes across skyline/buildings!)
  clipRoadPolygon(ctx);
  if (attack) {
    ctx.strokeStyle = 'rgba(72, 242, 255, 0.78)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash?.([8, 5]);
    ctx.beginPath();
    traceProjectedCircle(ctx, cx, cy, attack, 40);
    ctx.stroke();
    ctx.setLineDash?.([]);
  }
  if (aura && Math.abs(aura - attack) > 6) {
    ctx.strokeStyle = 'rgba(125, 236, 206, 0.78)';
    ctx.lineWidth = 1.35;
    ctx.setLineDash?.([5, 4]);
    ctx.beginPath();
    traceProjectedCircle(ctx, cx, cy, aura, 36);
    ctx.stroke();
    ctx.setLineDash?.([]);
  }
  ctx.restore();
}

function drawFence(ctx, state, time, flash, reduced, ghostRatio = null, palette = null) {
  const fence = state.fence;
  if (!fence || !Number.isFinite(fence.maxHp) || fence.maxHp <= 0 || !Number.isFinite(fence.hp)) return;
  const ratio = clamp(fence.hp / fence.maxHp, 0, 1);
  const emphasize = !reduced && ratio <= 0.28 && Math.floor(time * 6) % 2 === 0;
  const totalFlash = Math.max(flash, Number.isFinite(fence.flashTimer) ? clamp(fence.flashTimer * 4, 0, 1) : 0);

  if (!isRichCtx(ctx)) {
    const x = 24;
    const width = ARENA.width - 48;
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

  // Hit-impact crimson shock flash across the lower perimeter fence trench + wet tarmac bleed
  if (totalFlash > 0) {
    ctx.save();
    const trenchGrad = ctx.createLinearGradient(0, CAMERA_3D.fenceBaseY - 22, 0, CAMERA_3D.parapetTopY + 6);
    trenchGrad.addColorStop(0, 'rgba(255, 44, 62, 0)');
    trenchGrad.addColorStop(0.55, `rgba(255, 44, 62, ${(0.50 * totalFlash).toFixed(3)})`);
    trenchGrad.addColorStop(1, 'rgba(255, 44, 62, 0)');
    ctx.fillStyle = trenchGrad;
    ctx.fillRect(0, CAMERA_3D.fenceBaseY - 22, ARENA.width, CAMERA_3D.parapetTopY - CAMERA_3D.fenceBaseY + 28);
    ctx.restore();
  }

  // Tactical Armored Bottom Wall Integrity Gauge — anchored cleanly BELOW Hero's boots!
  const x = 18;
  const width = ARENA.width - 36; // 324
  const y = 626;
  const barH = 5.5;
  const immunityHits = Number.isFinite(fence.immunityHits) && fence.immunityHits > 0
    ? Math.floor(fence.immunityHits)
    : (Number.isFinite(state.wallImmunity) && state.wallImmunity > 0 ? Math.floor(state.wallImmunity) : 0);
  const shieldTimer = Math.max(state.surge?.shieldTimer || 0, fence.shieldTimer || 0);
  const hasAegis = immunityHits > 0 || shieldTimer > 0;
  const critical = ratio < 0.3;
  const palCyan = palette?.cyan || '#38f4ff';
  const palGold = palette?.gold || '#ffd24c';
  const palDanger = palette?.danger || '#ff4458';
  const stateCol = ratio > 0.6 ? palCyan : ratio > 0.3 ? palGold : palDanger;
  const fillW = width * ratio;
  const ghostVal = Number.isFinite(ghostRatio) ? clamp(ghostRatio, ratio, 1) : ratio;

  ctx.save();

  // 1. Soft dark elevation drop shadow beneath chamfered armor bezel
  chamferRect(ctx, x - 3.5, y - 2.0, width + 7, barH + 6.5, 3.0);
  ctx.fillStyle = 'rgba(2, 5, 10, 0.72)';
  ctx.fill();

  // 2. Dark brushed-gunmetal chamfered armor bezel housing
  const bezelGrad = ctx.createLinearGradient(0, y - 3.0, 0, y + barH + 3.0);
  bezelGrad.addColorStop(0, '#182433');
  bezelGrad.addColorStop(0.45, '#0c131d');
  bezelGrad.addColorStop(1, '#060a11');
  chamferRect(ctx, x - 3.5, y - 3.0, width + 7, barH + 6.0, 3.0);
  ctx.fillStyle = bezelGrad;
  ctx.fill();
  ctx.strokeStyle = hasAegis
    ? 'rgba(98, 246, 255, 0.84)'
    : totalFlash > 0.08 || emphasize
      ? 'rgba(255, 86, 104, 0.92)'
      : critical
        ? 'rgba(255, 72, 92, 0.72)'
        : 'rgba(104, 194, 228, 0.44)';
  ctx.lineWidth = hasAegis || totalFlash > 0.08 ? 1.25 : 0.95;
  ctx.stroke();

  // Corner mounting micro-rivets on bezel shoulders
  ctx.fillStyle = hasAegis ? '#7cf6ff' : 'rgba(136, 186, 214, 0.55)';
  ctx.fillRect(x - 2.2, y + barH * 0.5 - 0.8, 1.4, 1.6);
  ctx.fillRect(x + width + 0.8, y + barH * 0.5 - 0.8, 1.4, 1.6);

  // 3. Recessed obsidian track channel
  ctx.fillStyle = 'rgba(3, 6, 12, 0.94)';
  ctx.fillRect(x - 0.6, y - 0.6, width + 1.2, barH + 1.2);

  // 3b. 300ms delayed white trailing damage ghost bar (`ghostRatio` -> `ratio`)
  if (ghostVal > ratio + 0.002) {
    const ghostX = x + fillW;
    const ghostW = Math.max(1.2, (ghostVal - ratio) * width);
    ctx.fillStyle = 'rgba(255, 248, 250, 0.94)';
    ctx.fillRect(ghostX, y, ghostW, barH);
    ctx.fillStyle = rgba(palDanger, 0.42);
    ctx.fillRect(ghostX, y + barH - 1.2, ghostW, 1.2);
  }

  // 4. Glowing cyan / gold / crimson energy bar fill + top specular filament
  if (fillW > 0.8) {
    const barGrad = ctx.createLinearGradient(x, y, x, y + barH);
    if (ratio > 0.6) {
      barGrad.addColorStop(0.0, '#9cfcff');
      barGrad.addColorStop(0.32, '#36f0ff');
      barGrad.addColorStop(1.0, '#1298b8');
    } else if (ratio > 0.3) {
      barGrad.addColorStop(0.0, '#fff2a4');
      barGrad.addColorStop(0.34, '#ffc940');
      barGrad.addColorStop(1.0, '#ba7214');
    } else if (emphasize) {
      barGrad.addColorStop(0.0, '#ffffff');
      barGrad.addColorStop(0.38, '#ff9aa4');
      barGrad.addColorStop(1.0, '#e63248');
    } else {
      barGrad.addColorStop(0.0, '#ff9ca6');
      barGrad.addColorStop(0.34, '#ff4056');
      barGrad.addColorStop(1.0, '#9e162c');
    }
    ctx.fillStyle = barGrad;
    ctx.fillRect(x, y, fillW, barH);

    // Subtle energy shimmer along active fill
    ctx.fillStyle = rgba(stateCol, 0.22);
    ctx.fillRect(x, y - 1.2, fillW, barH + 2.4);

    // Crisp specular top filament along upper rim of energy bar
    ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
    ctx.fillRect(x, y + 0.2, fillW, 1.05);

    // Incandescent frontier spark at active integrity edge
    if (ratio < 0.995 && fillW > 3) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + fillW - 1.2, y - 0.6, 1.5, barH + 1.2);
      drawGlowSprite(ctx, x + fillW, y + barH * 0.5, 8.5, stateCol, 0.62, 'lighter');
    }
  }

  // 5. 8 subtle tactical armor ticks dividing the energy bar cleanly
  ctx.fillStyle = 'rgba(4, 8, 15, 0.62)';
  for (let i = 1; i <= 8; i++) {
    const tx = x + (width * i) / 9;
    ctx.fillRect(tx - 0.4, y, 0.85, barH);
    ctx.fillStyle = 'rgba(180, 224, 248, 0.14)';
    ctx.fillRect(tx + 0.45, y + 0.4, 0.55, barH - 0.8);
    ctx.fillStyle = 'rgba(4, 8, 15, 0.62)';
  }

  // 6. Active Aegis Shield Indicator (glowing top filament + compact hex shield pill at far lower-left)
  if (hasAegis) {
    const pulse = reduced ? 0.88 : 0.72 + 0.28 * Math.sin(time * 5.2);
    const shieldSpan = shieldTimer > 0 && immunityHits <= 0
      ? width * clamp(shieldTimer / 3, 0, 1)
      : width;
    ctx.fillStyle = rgba('#7ef6ff', 0.92 * pulse);
    ctx.fillRect(x, y - 2.6, shieldSpan, 1.35);

    // Miniature hexagonal Aegis badge tucked cleanly on lower-left flank (clear of Hero boots & right Overdrive)
    const badgeX = x;
    const badgeY = y - 11.5;
    const label = immunityHits > 0 ? `×${immunityHits}` : 'AEGIS';
    const badgeW = immunityHits > 0 ? 31 : 40;
    const badgeH = 10;
    chamferRect(ctx, badgeX, badgeY, badgeW, badgeH, 2.4);
    ctx.fillStyle = 'rgba(6, 22, 36, 0.90)';
    ctx.fill();
    ctx.strokeStyle = rgba('#6cf4ff', 0.88 * pulse);
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Vector mini hex shield glyph
    const hx = badgeX + 6.2;
    const hy = badgeY + badgeH * 0.5;
    ctx.fillStyle = '#5ef4ff';
    ctx.beginPath();
    ctx.moveTo(hx, hy - 3.2);
    ctx.lineTo(hx + 2.8, hy - 1.4);
    ctx.lineTo(hx + 2.2, hy + 2.0);
    ctx.lineTo(hx, hy + 3.4);
    ctx.lineTo(hx - 2.2, hy + 2.0);
    ctx.lineTo(hx - 2.8, hy - 1.4);
    ctx.closePath();
    ctx.fill();

    if (typeof ctx.fillText === 'function') {
      ctx.font = '800 7.5px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#e0feff';
      ctx.fillText(label, badgeX + 11.5, hy + 0.35);
    }
  }

  // 7. Crisp compact HP numeral (`hp / maxHp`) tucked cleanly in centered micro-bezel right on bar
  //    (zero overlap with Hero's boots at y=596..604, hologram at y=610..613, or lower-right Overdrive!)
  if (typeof ctx.fillText === 'function') {
    const hpText = `${Math.max(0, Math.ceil(fence.hp))} / ${Math.round(fence.maxHp)}`;
    ctx.font = '800 10.5px system-ui, -apple-system, sans-serif';
    const tw = typeof ctx.measureText === 'function' ? ctx.measureText(hpText).width : hpText.length * 4.7;
    const pillW = Math.max(48, tw + 11);
    const pillH = 14.7;
    const cx = ARENA.width * 0.5;
    const cy = y + barH * 0.5;
    const px = cx - pillW * 0.5;
    const py = cy - pillH * 0.5;

    chamferRect(ctx, px, py, pillW, pillH, 2.6);
    ctx.fillStyle = 'rgba(5, 10, 18, 0.88)';
    ctx.fill();
    ctx.strokeStyle = hasAegis
      ? 'rgba(104, 246, 255, 0.78)'
      : critical
        ? 'rgba(255, 78, 96, 0.82)'
        : 'rgba(102, 212, 240, 0.52)';
    ctx.lineWidth = 0.85;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = critical ? '#ffd0d6' : '#ecf9ff';
    ctx.fillText(hpText, cx, cy + 0.3);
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
  const footWy = footWorldY(enemy, footOffset);
  const ground = projectPoint(enemy.x, footWy, 0, enemy.approaching);

  let wz = 0;
  if (air) {
    wz = enemyAltitude(enemy) * 1.15;
  } else if (enemy.leapTimer > 0) {
    wz = Math.sin(clamp(enemy.leapTimer, 0, 1) * Math.PI) * 18;
  }
  const body = wz > 0 ? projectPoint(enemy.x, footWy, wz, enemy.approaching) : ground;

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
    stepScale: (ground.sy - projectPoint(enemy.x, footWy - 1, 0, enemy.approaching).sy) / ground.scale,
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
  const barH = (isBoss ? 5.6 : isElite ? 4.3 : 3.3) * Math.max(0.74, uiScale);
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
// REAL-TIME EMISSIVE OPTICAL BLOOM & DYNAMIC LIGHT BOUNCE SYSTEM
// =========================================================================
function enemyOpticBloomColor(enemy) {
  const kind = String(enemy?.kind || '');
  if (kind === 'boss_flame_overlord' || kind === 'flame') return '#ff6424';
  if (kind === 'boss_storm_vanguard' || kind === 'antenna') return '#5ceeff';
  if (kind === 'boss_chaos_maker' || kind === 'shade' || kind === 'boss_elem_breaker') return '#dc5cff';
  if (kind === 'frostbeast' || kind === 'boss_abyssal') return '#62f2ff';
  if (kind === 'spitter' || kind === 'boss_wasp_queen' || kind === 'wasp') return '#9cff44';
  if (enemy?.isBoss || kind === 'boss' || kind.startsWith('boss_') || kind === 'berserker') return '#ff385c';
  if (enemy?.isElite) return '#ffce48';
  return null;
}

function emitSceneBloom(bloom, state, lighting, opts) {
  if (!bloom || !bloom.supported) return;
  const {
    time,
    reduced,
    parallax,
    muzzleStr,
    muzzleSx,
    muzzleSy,
    muzzleColor,
    heroAnchorX,
    heroAnchorY,
    manualAim,
    manualAimLocked,
    overdriveActive,
    allEntries,
    blastFlashes,
    now,
    fenceFlash,
    aegisFlash,
  } = opts;

  const W = CAMERA_3D.width;
  const horY = CAMERA_3D.horizonY;
  const skyShiftX = reduced ? 0 : (parallax?.skyX || 0);

  // 1. Atmospheric Horizon & Flanking Neon Skyline Ambient Optical Halo
  bloom.addStreak(W * 0.5 + skyShiftX, horY + 4, 240, 38, lighting.skyHorizon, 0.36);
  bloom.addGlow(54 + skyShiftX * 0.8, horY - 12, 42, lighting.neonPrimary, 0.24);
  bloom.addGlow(W - 54 + skyShiftX * 0.8, horY - 10, 44, lighting.neonSecondary, 0.24);

  // Flanking boulevard streetlamp optical glints
  const lampYs = [110, 265, 415];
  for (let i = 0; i < lampYs.length; i++) {
    const edge = roadEdgesAtWorldY(lampYs[i]);
    const r = 24 * edge.scale;
    const a = 0.20 * (0.45 + 0.55 * edge.depth);
    bloom.addGlow(edge.left - 8 * edge.scale, edge.sy - 20 * edge.scale, r, lighting.neonPrimary, a);
    bloom.addGlow(edge.right + 8 * edge.scale, edge.sy - 20 * edge.scale, r, lighting.neonSecondary, a);
  }

  // 2. Ground & Overhead Hazards (Fire Moats, Orbital Lasers, Vehicles, Storms, Blasts)
  const hazards = Array.isArray(state.hazards) ? state.hazards : [];
  for (let i = 0; i < hazards.length; i++) {
    const h = hazards[i];
    if (!h) continue;
    const k = h.kind;
    if (k === 'wall_fire_moat') {
      const flick = reduced ? 0.85 : (0.78 + 0.22 * Math.sin(time * 17 + i));
      bloom.addStreak(W * 0.5, CAMERA_3D.fenceBaseY - 10, W * 0.94, 42, '#ff621c', 0.62 * flick);
      bloom.addStreak(W * 0.5, CAMERA_3D.fenceBaseY - 14, W * 0.72, 24, '#ffd454', 0.36 * flick);
    } else if (k === 'fuel_fire' || k === 'thermo_fire') {
      const p = projectPoint(h.x ?? 180, clamp(h.y ?? 320, 0, ARENA.fenceY), 6);
      const r = clamp((finite(h.radius) ?? 42) * p.scale * 1.15, 22, 92);
      bloom.addStreak(p.sx, p.sy, r * 2.1, r * 1.1, '#ff6420', 0.58);
      bloom.addGlow(p.sx, p.sy - 4 * p.scale, r * 0.7, '#ffe064', 0.34);
    } else if (k === 'ice_storm') {
      const p = projectPoint(h.x ?? 180, clamp(h.y ?? 260, 0, ARENA.fenceY), 10);
      const r = clamp((finite(h.radius) ?? 56) * p.scale * 1.15, 24, 96);
      bloom.addGlow(p.sx, p.sy, r, '#5cf2ff', 0.44);
    } else if (k === 'electro_field' || k === 'electric_fence') {
      const p = projectPoint(h.x ?? 180, clamp(h.y ?? ARENA.fenceY - 12, 0, ARENA.fenceY), 8);
      bloom.addStreak(p.sx, p.sy, k === 'electric_fence' ? W * 0.9 : 90 * p.scale, 28 * p.scale, '#62ecff', 0.52);
    } else if (k === 'high_energy_ray' || k === 'high_energy_wave') {
      const x = finite(h.x) ?? 180;
      const ty = clamp(finite(h.ty) ?? finite(h.y) ?? 300, 0, ARENA.fenceY);
      const pTop = projectPoint(x, 0, 0);
      const pBot = projectPoint(x, ty, 8);
      const bw = Math.max(14, (finite(h.width) ?? 34) * pBot.scale);
      const col = h.evolved || k === 'high_energy_wave' ? '#ff64e8' : '#4ef8ff';
      bloom.addBeam(pTop.sx, 0, pBot.sx, pBot.sy, bw * 0.8, col, 0.88);
      bloom.addGlow(pBot.sx, pBot.sy, bw * 1.5, col, 0.82);
    } else if (k === 'guided_laser') {
      const p = projectPoint(h.x ?? 180, clamp(h.y ?? 260, 0, ARENA.fenceY), 8);
      bloom.addBeam(p.sx, 0, p.sx, p.sy, 14 * p.scale, '#dc68ff', 0.86);
      bloom.addGlow(p.sx, p.sy, 44 * p.scale, '#e472ff', 0.82);
    } else if (k === 'airstrike_blast' || k === 'nuke_blast') {
      const p = projectPoint(h.x ?? 180, clamp(h.y ?? 260, 0, ARENA.fenceY), 18);
      const isNuke = k === 'nuke_blast' || h.evolved === true;
      const r = clamp((finite(h.radius) ?? 90) * p.scale * (isNuke ? 1.5 : 1.25), 36, 150);
      bloom.addGlow(p.sx, p.sy, r, isNuke ? '#ff7c2c' : '#ff6824', 0.92);
      bloom.addGlow(p.sx, p.sy, r * 0.52, '#fff4b8', 0.78);
    } else if (k === 'cyclone' || k === 'fire_cyclone' || k === 'frost_cyclone') {
      const p = projectPoint(h.x ?? 180, clamp(h.y ?? 260, 0, ARENA.fenceY), 22);
      const col = (k === 'fire_cyclone' || h.isFireTornado) ? '#ff6a22' : (k === 'frost_cyclone' || h.frostCyclone) ? '#62f2ff' : '#58ffc0';
      bloom.addGlow(p.sx, p.sy, 46 * p.scale, col, 0.50);
    } else if (k === 'armored_car' || k === 'heavy_tank' || k === 'scorched_train') {
      const p = projectPoint(h.x ?? 180, clamp(h.y ?? 320, 0, ARENA.fenceY), 12);
      bloom.addGlow(p.sx, p.sy - 16 * p.scale, 36 * p.scale, k === 'scorched_train' ? '#ff6824' : '#94f0ff', 0.54);
    } else if (k === 'drone' || k === 'repair_drone') {
      const p = projectPoint(h.x ?? 180, clamp(h.y ?? 240, 0, ARENA.fenceY), 44);
      bloom.addGlow(p.sx, p.sy, 22 * p.scale, k === 'repair_drone' ? '#58ffa8' : '#5cf0ff', 0.48);
    }
  }

  // Legacy arsenal beams
  const beams = Array.isArray(state.arsenal?.beams) ? state.arsenal.beams : [];
  for (let i = 0; i < beams.length; i++) {
    const b = beams[i];
    if (!b || !Number.isFinite(b.x) || !(b.life > 0)) continue;
    const pTop = projectPoint(b.x, 0, 0);
    const pBot = projectPoint(b.x, ARENA.fenceY - 6, 8);
    bloom.addBeam(pTop.sx, 0, pBot.sx, pBot.sy, (b.width || 32) * 0.65, '#4cf6ff', 0.85);
  }

  // 3. Transient Run Effects (`state.effects`) & Dynamic Blast Flashes
  const runEffects = Array.isArray(state.effects) ? state.effects : [];
  for (let i = 0; i < runEffects.length; i++) {
    const ef = runEffects[i];
    if (!ef || !Number.isFinite(ef.x) || !Number.isFinite(ef.y)) continue;
    const k = ef.kind;
    const lifeFrac = (finite(ef.maxTimer) || finite(ef.duration)) > 0
      ? clamp((finite(ef.timer) ?? finite(ef.life) ?? 0.5) / (finite(ef.maxTimer) || finite(ef.duration)), 0, 1)
      : 0.7;
    if (lifeFrac <= 0.02) continue;
    const p = projectPoint(ef.x, clamp(ef.y, CAMERA_3D.worldMinY, ARENA.fenceY), 14);
    if (k === 'explosion' || k === 'mega_explosion' || k === 'nuke_explosion') {
      const r = clamp((finite(ef.radius) ?? 54) * p.scale * (k === 'nuke_explosion' ? 1.7 : k === 'mega_explosion' ? 1.45 : 1.15), 24, 155);
      bloom.addGlow(p.sx, p.sy, r, '#ff6c24', 0.88 * lifeFrac);
      bloom.addGlow(p.sx, p.sy, r * 0.45, '#fff4b8', 0.65 * lifeFrac);
    } else if (k === 'electro_bolt' || k === 'arc_chain') {
      bloom.addGlow(p.sx, p.sy, 32 * p.scale, '#68eeff', 0.75 * lifeFrac);
    } else if (k === 'freeze_nova') {
      bloom.addGlow(p.sx, p.sy, clamp((finite(ef.radius) ?? 64) * p.scale * 1.2, 26, 110), '#5ef2ff', 0.72 * lifeFrac);
    } else if (k === 'shockwave') {
      bloom.addStreak(p.sx, p.sy, 220 * p.scale, 34 * p.scale, '#54f4ff', 0.68 * lifeFrac);
    } else if (k === 'instakill_slash') {
      bloom.addGlow(p.sx, p.sy, 46 * p.scale, '#ff345a', 0.85 * lifeFrac);
    } else if (k === 'teleport_portal') {
      bloom.addGlow(p.sx, p.sy, 38 * p.scale, '#d45cff', 0.70 * lifeFrac);
    }
  }

  for (let i = 0; i < blastFlashes.length; i++) {
    const fl = blastFlashes[i];
    const str = cueStrength(fl.at, now, fl.duration);
    if (str <= 0.02) continue;
    const p = projectPoint(fl.wx, clamp(fl.wy, CAMERA_3D.worldMinY, ARENA.fenceY), 16);
    const rad = fl.radius * p.scale * (0.8 + 0.4 * (1 - str));
    bloom.addGlow(p.sx, p.sy, rad, fl.color, clamp(0.74 * fl.power * str, 0, 1));
  }

  // 4. Glowing Enemy Optics & Boss Reactor Cores (prioritized cap for locked 60 FPS)
  let opticBudget = 24;
  for (let i = allEntries.length - 1; i >= 0 && opticBudget > 0; i--) {
    const { enemy, anchor } = allEntries[i];
    if (enemy.dead || enemy.burrowed) continue;
    const col = enemyOpticBloomColor(enemy);
    if (!col) continue;
    const isBoss = Boolean(enemy.isBoss || enemy.kind === 'boss' || String(enemy.kind || '').startsWith('boss_'));
    const vis = clamp(1 - anchor.fog * 0.58, 0.25, 1);
    const opticY = anchor.y - anchor.size.height * (isBoss ? 0.58 : 0.74) * anchor.scale;
    const r = (isBoss ? 34 : enemy.isElite ? 19 : 13) * anchor.scale;
    bloom.addGlow(anchor.x, opticY, r, col, (isBoss ? 0.62 : 0.36) * vis);
    opticBudget--;
  }

  // 5. Hero Gunfire Muzzle Flash, Commander Pad & Manual Aim Laser (tight optical budget — preserves Hero & Wall HP crispness!)
  if (muzzleStr > 0.02) {
    bloom.addGlow(muzzleSx, muzzleSy, 14 + muzzleStr * 6, overdriveActive ? '#4ef6ff' : muzzleColor, (overdriveActive ? 0.28 : 0.22) * muzzleStr);
  }
  // Commander Firing Pad perimeter glow (amplified cyan/gold shimmer during Overdrive!)
  if (overdriveActive) {
    bloom.addStreak(heroAnchorX, heroAnchorY - 2, 92, 22, '#42f6ff', 0.26 + muzzleStr * 0.08);
    bloom.addStreak(heroAnchorX, heroAnchorY - 2, 64, 15, '#ffd84d', 0.20 + muzzleStr * 0.06);
  } else {
    bloom.addStreak(heroAnchorX, heroAnchorY - 2, 74, 18, lighting.neonPrimary, 0.14 + muzzleStr * 0.06);
  }

  if (manualAim && manualAim.active === true && finite(manualAim.x) != null && finite(manualAim.y) != null) {
    const aimP = projectPoint(manualAim.x, clamp(manualAim.y, CAMERA_3D.worldMinY, ARENA.fenceY), 0);
    const aimCol = manualAimLocked ? '#ff3a5c' : muzzleColor;
    bloom.addBeam(muzzleSx, muzzleSy, aimP.sx, aimP.sy, manualAimLocked ? 4.8 : 4.2, aimCol, manualAimLocked ? 0.54 : 0.44);
    bloom.addGlow(aimP.sx, aimP.sy, (manualAimLocked ? 27 : 24) * aimP.scale, aimCol, manualAimLocked ? 0.68 : 0.58);
  }

  // 6. Holographic Wall Shield Dome / Aegis Deflection / Wall Breach Alarm
  const shieldTimer = Math.max(state.surge?.shieldTimer || 0, state.fence?.shieldTimer || 0);
  if (shieldTimer > 0 || aegisFlash > 0.02) {
    const str = Math.max(shieldTimer > 0 ? 0.55 : 0, aegisFlash * 0.85);
    bloom.addStreak(W * 0.5, CAMERA_3D.fenceBaseY - 10, W * 0.92, 30, '#5ef4ff', str);
  }
  if (fenceFlash > 0.04) {
    bloom.addStreak(W * 0.5, CAMERA_3D.fenceBaseY - 4, W * 0.95, 34, '#ff3448', 0.72 * fenceFlash);
  }
}

function drawStreetDynamicBounce(ctx, lighting, opts) {
  if (!isRichCtx(ctx)) return;
  const { time, reduced, muzzleStr, muzzleSx, muzzleColor, aimAngle, blastFlashes, now } = opts;
  const W = CAMERA_3D.width;

  // 1. Gunfire additive reflection pulse streaking across wet foreground boulevard (fast glow sprites!)
  if (muzzleStr > 0.03) {
    const bounceX = clamp(muzzleSx + Math.cos(aimAngle) * 58, 38, W - 38);
    const bounceY = CAMERA_3D.fenceBaseY - 40;
    drawGlowSprite(ctx, bounceX, bounceY, 44 + muzzleStr * 18, muzzleColor, 0.22 * muzzleStr, 'lighter');
  }

  // 2. Dynamic Explosion / Skill Wet-Asphalt Specular Reflection Streaks (capped at 4 brightest)
  let drawn = 0;
  for (let i = blastFlashes.length - 1; i >= 0 && drawn < 4; i--) {
    const fl = blastFlashes[i];
    const str = cueStrength(fl.at, now, fl.duration);
    if (str <= 0.04) continue;
    drawn++;
    const wy = clamp(fl.wy, CAMERA_3D.worldMinY, ARENA.fenceY);
    const ground = projectPoint(fl.wx, wy, 0);
    const streakW = clamp(fl.radius * 0.42 * ground.scale, 14, 72);
    const streakH = clamp(fl.radius * 0.65 * ground.scale, 18, 92);
    const clampedH = Math.min(streakH, Math.max(8, CAMERA_3D.fenceBaseY - ground.sy + 4));
    drawWetStreak(
      ctx,
      ground.sx,
      ground.sy - 2,
      streakW,
      clampedH,
      fl.color,
      clamp(0.42 * fl.power * str, 0, 0.78),
      time,
      reduced
    );
  }
}

function drawParapetLipBounce(ctx, lighting, opts) {
  if (!isRichCtx(ctx)) return;
  const { muzzleStr, muzzleSx, muzzleColor, blastFlashes, now } = opts;
  const W = CAMERA_3D.width;
  const topY = CAMERA_3D.parapetTopY; // 504 — strictly clear of Wall energy strip!

  const sources = [];
  if (muzzleStr > 0.03) {
    sources.push({ x: clamp(muzzleSx, 44, W - 44), color: muzzleColor, power: muzzleStr * 0.30, span: 72 });
  }
  for (let i = 0; i < blastFlashes.length; i++) {
    const fl = blastFlashes[i];
    if (fl.wy < 180) continue;
    const str = cueStrength(fl.at, now, fl.duration);
    if (str <= 0.04) continue;
    const prox = clamp((fl.wy - 180) / (ARENA.fenceY - 180), 0.15, 1);
    const p = projectPoint(fl.wx, clamp(fl.wy, 0, ARENA.fenceY), 0);
    sources.push({ x: clamp(p.sx, 32, W - 32), color: fl.color, power: str * fl.power * prox * 0.36, span: 110 });
  }
  if (!sources.length) return;

  ctx.save();
  if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i];
    const x0 = Math.max(0, s.x - s.span);
    const rw = Math.min(W - x0, s.span * 2);
    const rimGrad = ctx.createLinearGradient(s.x - s.span, topY, s.x + s.span, topY);
    rimGrad.addColorStop(0, rgba(s.color, 0));
    rimGrad.addColorStop(0.32, rgba(s.color, 0.24 * s.power));
    rimGrad.addColorStop(0.5, rgba(lerpColor(s.color, '#ffffff', 0.28), 0.50 * s.power));
    rimGrad.addColorStop(0.68, rgba(s.color, 0.24 * s.power));
    rimGrad.addColorStop(1, rgba(s.color, 0));
    ctx.fillStyle = rimGrad;
    ctx.fillRect(x0, topY - 1.2, rw, 2.2);
  }
  ctx.restore();
}

function drawHeroMuzzleBounce(ctx, opts) {
  if (!isRichCtx(ctx)) return;
  const { muzzleStr, muzzleSx, muzzleSy, muzzleColor } = opts;
  if (!(muzzleStr > 0.03)) return;

  drawGlowSprite(ctx, muzzleSx, muzzleSy, 10 + muzzleStr * 5, muzzleColor, 0.18 * muzzleStr, 'lighter');
}

// =========================================================================
// MULTI-PLANE DEPTH WEATHER (3 ATMOSPHERIC PLANES + LENS MIST GLINTS)
// =========================================================================
function drawMultiPlaneWeather(ctx, lighting, opts) {
  if (!isRichCtx(ctx) || opts.reduced) return;
  const { time, parallax, muzzleStr, muzzleSx, muzzleSy, muzzleColor } = opts;
  const W = CAMERA_3D.width;
  const H = CAMERA_3D.height;
  const weather = lighting.weather;
  const skyPx = parallax?.skyX || 0;
  const midPx = (parallax?.rampartX || 0) * 0.55;
  const nearPx = (parallax?.rampartX || 0) * 1.65;

  const beam1X = W * 0.28 + Math.sin(time * 0.55) * 95;
  const beam2X = W * 0.72 + Math.cos(time * 0.48 + 1.1) * 95;

  ctx.save();
  if (weather === 'rain' || weather === 'storm') {
    const isStorm = weather === 'storm';
    const rainBase = lerpColor('#d6f2ff', lighting.neonPrimary, 0.28);
    const rainLit = lerpColor('#ffffff', lighting.searchlight, 0.45);
    const windDx = isStorm ? -4.8 : -2.6;

    // PLANE 1: Distant misty drizzle in far canyon (single batched stroke!)
    ctx.strokeStyle = rgba(rainBase, isStorm ? 0.14 : 0.095);
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    const farCount = isStorm ? 22 : 14;
    for (let i = 0; i < farCount; i++) {
      const fx = ((i * 53.3 + time * (22 + (i % 3) * 6) + skyPx + W * 2) % (W + 24)) - 12;
      const fy = CAMERA_3D.horizonY - 12 + ((i * 41.7 + time * (155 + (i % 4) * 28)) % 195);
      const len = 6 + (i % 3) * 2.2;
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + windDx * 0.35, fy + len);
    }
    ctx.stroke();

    // PLANE 2: Mid-field angled rain (batch unlit drops in 1 stroke; highlight only beam/muzzle drops!)
    const midCount = isStorm ? 22 : 16;
    const litDrops = [];
    ctx.strokeStyle = rgba(rainBase, isStorm ? 0.21 : 0.14);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let i = 0; i < midCount; i++) {
      const mx = ((i * 71.9 + time * (46 + (i % 4) * 13) + midPx + W * 2) % (W + 40)) - 20;
      const my = 48 + ((i * 89.3 + time * (290 + (i % 3) * 62)) % 480);
      const len = 11 + (i % 3) * 4.2;

      const dBeam = Math.min(Math.abs(mx - beam1X), Math.abs(mx - beam2X));
      const inBeam = my > 110 && my < 470 && dBeam < 34 ? (1 - dBeam / 34) : 0;
      const dMuzzle = muzzleStr > 0.06 ? Math.hypot(mx - muzzleSx, my - muzzleSy) : 999;
      const inMuzzle = dMuzzle < 88 ? (1 - dMuzzle / 88) * muzzleStr : 0;

      if (inBeam > 0.22 || inMuzzle > 0.22) {
        litDrops.push({ mx, my, len, inBeam, inMuzzle });
      } else {
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + windDx * 0.85, my + len);
      }
    }
    ctx.stroke();

    for (let i = 0; i < litDrops.length; i++) {
      const d = litDrops[i];
      const col = d.inMuzzle > 0.25 ? muzzleColor : rainLit;
      const alpha = (isStorm ? 0.21 : 0.14) + d.inBeam * 0.26 + d.inMuzzle * 0.36;
      ctx.strokeStyle = rgba(col, clamp(alpha, 0, 0.72));
      ctx.lineWidth = 0.95 + d.inBeam * 0.3 + d.inMuzzle * 0.35;
      ctx.beginPath();
      ctx.moveTo(d.mx, d.my);
      ctx.lineTo(d.mx + windDx * 0.85, d.my + d.len);
      ctx.stroke();
    }

    // PLANE 3: Fast close foreground rain streaks rushing past elevated camera lens
    ctx.strokeStyle = rgba(lerpColor('#e4f8ff', lighting.neonPrimary, 0.20), isStorm ? 0.26 : 0.18);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    const nearCount = isStorm ? 12 : 8;
    for (let i = 0; i < nearCount; i++) {
      const nx = ((i * 97.1 + time * (88 + (i % 3) * 26) + nearPx + W * 2) % (W + 50)) - 25;
      const ny = ((i * 131.7 + time * (520 + (i % 3) * 110)) % (H + 60)) - 30;
      const len = 22 + (i % 3) * 8;
      ctx.moveTo(nx, ny);
      ctx.lineTo(nx + windDx * 1.45, ny + len);
    }
    ctx.stroke();

    // Distant sheet-lightning sky flash in storm biomes
    if (isStorm) {
      const bolt = Math.sin(time * 2.3) * Math.sin(time * 7.9);
      if (bolt > 0.94) {
        ctx.fillStyle = rgba(lighting.neonPrimary, (bolt - 0.94) * 2.4);
        ctx.fillRect(0, 0, W, CAMERA_3D.horizonY + 26);
      }
    }
  } else if (weather === 'embers') {
    ctx.fillStyle = rgba(lighting.keyLight, 0.24);
    for (let i = 0; i < 12; i++) {
      const ax = ((i * 53 + Math.sin(time * 1.1 + i) * 14 + skyPx + W * 2) % W);
      const ay = 340 - ((i * 39 + time * (18 + (i % 3) * 6)) % 250);
      ctx.fillRect(ax, ay, 1.1, 1.1);
    }
    ctx.fillStyle = rgba(lighting.neonPrimary, 0.62);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ex = ((i * 67 + Math.sin(time * 2.1 + i * 1.7) * 26 + midPx + W * 2) % W);
      const ey = H - ((i * 59 + time * (42 + (i % 4) * 14)) % H);
      const r = 1.0 + (i % 3) * 0.45;
      ctx.moveTo(ex + r, ey);
      ctx.arc(ex, ey, r, 0, Math.PI * 2);
    }
    ctx.fill();
    for (let i = 0; i < 5; i++) {
      const nx = ((i * 91 + Math.sin(time * 2.9 + i * 2.3) * 34 + nearPx + W * 2) % W);
      const ny = H - ((i * 113 + time * (78 + (i % 3) * 22)) % (H + 20));
      const col = i % 2 === 0 ? '#ff822c' : '#ffe062';
      drawGlowSprite(ctx, nx, ny, 5.5, col, 0.48, 'lighter');
    }
  } else if (weather === 'snow') {
    ctx.fillStyle = 'rgba(216, 244, 255, 0.22)';
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const fx = ((i * 47 + Math.sin(time * 0.8 + i) * 10 + time * 8 + skyPx + W * 2) % W);
      const fy = 80 + ((i * 53 + time * (22 + (i % 3) * 6)) % 240);
      ctx.moveTo(fx + 0.85, fy);
      ctx.arc(fx, fy, 0.85, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.fillStyle = 'rgba(226, 248, 255, 0.42)';
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const mx = ((i * 59 + Math.sin(time * 1.4 + i) * 18 + time * 16 + midPx + W * 2) % W);
      const my = ((i * 83 + time * (46 + (i % 3) * 16)) % H);
      const r = 1.15 + (i % 2) * 0.55;
      ctx.moveTo(mx + r, my);
      ctx.arc(mx, my, r, 0, Math.PI * 2);
    }
    ctx.fill();
    for (let i = 0; i < 6; i++) {
      const nx = ((i * 89 + Math.sin(time * 2.0 + i * 1.5) * 26 + time * 26 + nearPx + W * 2) % W);
      const ny = ((i * 127 + time * (84 + (i % 3) * 24)) % H);
      drawGlowSprite(ctx, nx, ny, 5.2, '#d8f6ff', 0.32, 'lighter');
    }
  } else {
    ctx.fillStyle = rgba(lighting.neonPrimary, 0.20);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const mx = ((i * 63 + Math.sin(time * 0.9 + i * 2.1) * 22 + midPx + W * 2) % W);
      const my = ((i * 89 + time * (12 + (i % 3) * 5)) % H);
      const r = 1.2 + (i % 2) * 0.55;
      ctx.moveTo(mx + r, my);
      ctx.arc(mx, my, r, 0, Math.PI * 2);
    }
    ctx.fill();
    for (let i = 0; i < 4; i++) {
      const nx = ((i * 97 + Math.sin(time * 1.3 + i * 1.7) * 30 + nearPx + W * 2) % W);
      const ny = ((i * 139 + time * (22 + (i % 3) * 7)) % H);
      const alpha = 0.16 + 0.10 * Math.sin(time * 1.8 + i);
      drawGlowSprite(ctx, nx, ny, 6.5, i % 2 === 0 ? lighting.neonPrimary : lighting.neonSecondary, alpha, 'lighter');
    }
  }
  ctx.restore();
}

// =========================================================================
// FILMIC CONTRAST, ANAMORPHIC FLASH & 4-STRIP EDGE VIGNETTE FINISHING PASS
// =========================================================================
function drawFilmicFinishingPass(ctx, lighting, opts) {
  if (!isRichCtx(ctx)) return;
  const { blastFlashes, now, reduced, hitStopFlash } = opts;
  const W = CAMERA_3D.width;
  const H = CAMERA_3D.height;

  ctx.save();

  // 1. Subtle Anamorphic Horizontal Optical Streak on Mega-Explosions / Nukes
  if (!reduced) {
    for (let i = 0; i < blastFlashes.length; i++) {
      const fl = blastFlashes[i];
      if (fl.power < 1.08) continue;
      const str = cueStrength(fl.at, now, fl.duration);
      if (str <= 0.12) continue;
      const p = projectPoint(fl.wx, clamp(fl.wy, CAMERA_3D.worldMinY, ARENA.fenceY), 18);
      const streakW = Math.min(W * 0.85, fl.radius * 1.6 * p.scale);
      if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'lighter';
      const aGrad = ctx.createLinearGradient(p.sx - streakW, p.sy, p.sx + streakW, p.sy);
      aGrad.addColorStop(0, rgba(fl.color, 0));
      aGrad.addColorStop(0.45, rgba(fl.color, 0.24 * str));
      aGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(0.42 * str).toFixed(3)})`);
      aGrad.addColorStop(0.55, rgba(fl.color, 0.24 * str));
      aGrad.addColorStop(1, rgba(fl.color, 0));
      ctx.fillStyle = aGrad;
      ctx.fillRect(p.sx - streakW, p.sy - 1.5, streakW * 2, 3.0);
    }
  }

  // 2. Crisp micro impact frame rim pulse during presentation-only hit-stop
  if (!reduced && hitStopFlash > 0) {
    if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'screen';
    ctx.strokeStyle = `rgba(255, 244, 200, ${(0.24 * hitStopFlash).toFixed(3)})`;
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, W - 4, H - 4);
  }

  // 3. Lightweight 4-strip Neo-Noir Edge Vignette (zero full-screen overdraw / zero texture blit!)
  if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'source-over';
  const vc = lighting.vignetteColor || '#03040a';
  const vZero = rgba(vc, 0);

  const topG = ctx.createLinearGradient(0, 0, 0, 64);
  topG.addColorStop(0, rgba(vc, 0.40));
  topG.addColorStop(1, vZero);
  ctx.fillStyle = topG;
  ctx.fillRect(0, 0, W, 64);

  const botG = ctx.createLinearGradient(0, H, 0, H - 46);
  botG.addColorStop(0, rgba(vc, 0.34));
  botG.addColorStop(1, vZero);
  ctx.fillStyle = botG;
  ctx.fillRect(0, H - 46, W, 46);

  const leftG = ctx.createLinearGradient(0, 0, 32, 0);
  leftG.addColorStop(0, rgba(vc, 0.28));
  leftG.addColorStop(1, vZero);
  ctx.fillStyle = leftG;
  ctx.fillRect(0, 0, 32, H);

  const rightG = ctx.createLinearGradient(W, 0, W - 32, 0);
  rightG.addColorStop(0, rgba(vc, 0.28));
  rightG.addColorStop(1, vZero);
  ctx.fillStyle = rightG;
  ctx.fillRect(W - 32, 0, 32, H);

  ctx.restore();
}

// =========================================================================
// OVERDRIVE FEVER AURA, HOLOGRAPHIC KILL-STREAK HUD & AWAKENING BANNERS
// =========================================================================
function drawOverdriveAura(ctx, state, lighting, time, reduced) {
  const od = state?.overdrive;
  if (!od || !(od.activeTimer > 0) || !isRichCtx(ctx) || reduced) return;
  const duration = Number.isFinite(od.duration) && od.duration > 0 ? od.duration : 5;
  const frac = clamp(od.activeTimer / duration, 0, 1);
  const pulse = 0.72 + 0.28 * Math.sin(time * 16);
  const fade = clamp(frac * 4, 0.25, 1);
  const W = CAMERA_3D.width;
  const H = CAMERA_3D.height;

  ctx.save();
  if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'lighter';

  // 1. Subtle Cyberpunk Cyan/Gold Perimeter Power-Surge Frame Glow (center 100% clear!)
  const leftG = ctx.createLinearGradient(0, 0, 26, 0);
  leftG.addColorStop(0, `rgba(56, 244, 255, ${(0.24 * pulse * fade).toFixed(3)})`);
  leftG.addColorStop(1, 'rgba(56, 244, 255, 0)');
  ctx.fillStyle = leftG;
  ctx.fillRect(0, 0, 26, H);

  const rightG = ctx.createLinearGradient(W, 0, W - 26, 0);
  rightG.addColorStop(0, `rgba(255, 212, 82, ${(0.24 * pulse * fade).toFixed(3)})`);
  rightG.addColorStop(1, 'rgba(255, 212, 82, 0)');
  ctx.fillStyle = rightG;
  ctx.fillRect(W - 26, 0, 26, H);

  // 2. Rushing Perimeter Cyber Speed-Lines along far left & right edges
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = `rgba(116, 250, 255, ${(0.52 * fade).toFixed(3)})`;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const side = i % 2 === 0 ? 0 : 1;
    const xBase = side === 0 ? 4 + (i % 4) * 4.5 : W - 4 - (i % 4) * 4.5;
    const yHead = H - (((time * (480 + (i % 3) * 130) + i * 97) % (H + 80)) - 40);
    const len = 28 + (i % 3) * 16;
    ctx.moveTo(xBase, yHead);
    ctx.lineTo(xBase, yHead + len);
  }
  ctx.stroke();

  ctx.strokeStyle = `rgba(255, 220, 96, ${(0.44 * fade).toFixed(3)})`;
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? 0 : 1;
    const xBase = side === 0 ? 11 + (i % 3) * 4 : W - 11 - (i % 3) * 4;
    const yHead = H - (((time * (620 + (i % 2) * 150) + i * 123) % (H + 90)) - 45);
    ctx.moveTo(xBase, yHead);
    ctx.lineTo(xBase, yHead + 22 + (i % 2) * 14);
  }
  ctx.stroke();

  // 3. Rampart Power-Surge Energy Halo encircling Hero firing deck
  const padY = CAMERA_3D.deckHeroY + HERO_ANCHOR_Y_OFFSET;
  ctx.strokeStyle = `rgba(255, 218, 92, ${(0.64 * pulse * fade).toFixed(3)})`;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.ellipse(CAMERA_3D.vanishX, padY, 54 + Math.sin(time * 12) * 2.5, 19, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = `rgba(56, 244, 255, ${(0.56 * fade).toFixed(3)})`;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(22, CAMERA_3D.parapetTopY + 1);
  ctx.lineTo(W - 22, CAMERA_3D.parapetTopY + 1);
  ctx.stroke();

  ctx.restore();
}

function drawKillStreakHud(ctx, state, comboPop, time, reduced, lang) {
  const combo = state?.combo;
  const count = Number.isFinite(combo?.count) ? Math.floor(combo.count) : 0;
  if (count < 5 || !isRichCtx(ctx) || typeof ctx.fillText !== 'function') return;

  const isZh = lang === 'zh';
  const tier = count >= 50 ? 3 : count >= 25 ? 2 : count >= 12 ? 1 : 0;
  const accent = tier === 3 ? '#ff48c8' : tier === 2 ? '#ff7434' : tier === 1 ? '#ffd254' : '#42f4ff';
  const hiCol = tier === 3 ? '#fff0a8' : tier === 2 ? '#ffe6b8' : tier === 1 ? '#fff6cc' : '#dcfdff';
  const label = tier === 3
    ? (isZh ? '超神连杀!' : 'GODLIKE!')
    : tier === 2
      ? (isZh ? '狂暴连杀!' : 'RAMPAGE!')
      : tier === 1
        ? (isZh ? '势不可挡!' : 'SPREE!')
        : (isZh ? '连击' : 'COMBO');

  const timerRatio = Number.isFinite(combo?.timer) ? clamp(combo.timer / 3.8, 0, 1) : 1;
  const popScale = reduced ? 1 : 1 + clamp(comboPop, 0, 1) * 0.16;

  // Positioned cleanly on upper-right boulevard edge below top HUD (zero HUD overlap!)
  const rx = ARENA.width - 10;
  const topY = 82;
  const boxW = tier >= 2 ? 96 : 84;
  const boxH = 30;

  ctx.save();
  ctx.translate(rx, topY + boxH * 0.5);
  ctx.scale(popScale, popScale);
  ctx.translate(-boxW, -boxH * 0.5);

  chamferRect(ctx, 0, 0, boxW, boxH, 4.5);
  ctx.fillStyle = 'rgba(5, 10, 20, 0.78)';
  ctx.fill();
  ctx.strokeStyle = rgba(accent, 0.72);
  ctx.lineWidth = 1.05;
  ctx.stroke();

  // Glowing vertical accent bar on left edge
  ctx.fillStyle = accent;
  ctx.fillRect(1.5, 3, 2.6, boxH - 8);

  // Count headline
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = hiCol;
  ctx.font = '900 12.5px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${count}×`, boxW - 7, 10.5);

  // Tier subtitle
  ctx.fillStyle = accent;
  ctx.font = '800 7.2px system-ui, -apple-system, sans-serif';
  ctx.fillText(label, boxW - 7, 21.5);

  // Razor-thin decay timer bar along bottom of pill
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.fillRect(5, boxH - 3.6, boxW - 10, 2.0);
  ctx.fillStyle = accent;
  ctx.fillRect(5, boxH - 3.6, Math.max(0, (boxW - 10) * timerRatio), 2.0);

  ctx.restore();
}

function drawWaveClearPulse(ctx, waveClearAt, now, reduced) {
  if (waveClearAt == null || !isRichCtx(ctx)) return;
  const dur = reduced ? 480 : 1200;
  const age = now - waveClearAt;
  if (age < 0 || age > dur) return;

  const t = age / dur;
  const inA = clamp(0.45 + (age / 90) * 0.55, 0, 1);
  const outA = Math.pow(clamp(1 - t, 0, 1), 1.35);
  const str = inA * outA;
  if (str <= 0.015) return;

  const W = CAMERA_3D.width;
  ctx.save();
  if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'lighter';

  // Stepped gradient-free translucent cyan horizon pulse along top edge
  ctx.fillStyle = `rgba(56, 246, 255, ${(0.22 * str).toFixed(3)})`;
  ctx.fillRect(0, 0, W, 12);
  ctx.fillStyle = `rgba(56, 246, 255, ${(0.12 * str).toFixed(3)})`;
  ctx.fillRect(0, 12, W, 16);
  ctx.fillStyle = `rgba(56, 246, 255, ${(0.05 * str).toFixed(3)})`;
  ctx.fillRect(0, 28, W, 16);

  // Razor cyan-gold top scanner hairline + outward celebratory shimmer ticks
  ctx.fillStyle = `rgba(176, 252, 255, ${(0.78 * str).toFixed(3)})`;
  ctx.fillRect(0, 0, W, 2);
  if (!reduced) {
    const sweep = clamp(t * 1.45, 0, 1) * (W * 0.48);
    ctx.fillStyle = `rgba(255, 226, 108, ${(0.82 * str).toFixed(3)})`;
    ctx.fillRect(W * 0.5 - sweep - 18, 1.5, 18, 2);
    ctx.fillRect(W * 0.5 + sweep, 1.5, 18, 2);
  }
  ctx.restore();
}

function drawBossThreatFrame(ctx, bossThreatAt, now, reduced) {
  if (reduced || bossThreatAt == null || !isRichCtx(ctx)) return;
  const dur = 1600;
  const age = now - bossThreatAt;
  if (age < 0 || age > dur) return;

  const inA = clamp(0.42 + (age / 140) * 0.58, 0, 1);
  const outA = clamp((dur - age) / 360, 0, 1);
  const beat = 0.66 + 0.34 * Math.sin(age * 0.024);
  const alpha = inA * outA * beat;
  if (alpha <= 0.02) return;

  const W = CAMERA_3D.width;
  const H = CAMERA_3D.height;

  ctx.save();

  // 1. Subtle gradient-free crimson perimeter edge vignette wash (center 100% clear!)
  ctx.fillStyle = `rgba(218, 18, 52, ${(0.22 * alpha).toFixed(3)})`;
  ctx.fillRect(0, 0, W, 16);
  ctx.fillRect(0, H - 16, W, 16);
  ctx.fillStyle = `rgba(218, 18, 52, ${(0.11 * alpha).toFixed(3)})`;
  ctx.fillRect(0, 16, W, 24);
  ctx.fillRect(0, H - 40, W, 24);
  ctx.fillRect(0, 40, 12, H - 80);
  ctx.fillRect(W - 12, 40, 12, H - 80);

  // 2. Subtle horizontal Cyberpunk scanline vignette bands across top & bottom edges
  ctx.fillStyle = `rgba(255, 42, 74, ${(0.16 * alpha).toFixed(3)})`;
  for (let sy = 2; sy < 56; sy += 4) {
    ctx.fillRect(0, sy, W, 1);
    ctx.fillRect(0, H - sy - 1, W, 1);
  }
  ctx.fillStyle = `rgba(255, 42, 74, ${(0.08 * alpha).toFixed(3)})`;
  for (let sy = 58; sy < 94; sy += 6) {
    ctx.fillRect(0, sy, W, 1);
    ctx.fillRect(0, H - sy - 1, W, 1);
  }

  // 3. Pulsing Mil-Spec Crimson Tactical Corner Brackets (all 4 corners)
  if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'lighter';
  const ins = 7;
  const arm = 26;
  const innerIns = 11.5;
  const innerArm = 11;

  ctx.strokeStyle = `rgba(255, 46, 84, ${(0.94 * alpha).toFixed(3)})`;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'square';
  ctx.beginPath();
  // Top-left
  ctx.moveTo(ins, ins + arm); ctx.lineTo(ins, ins); ctx.lineTo(ins + arm, ins);
  // Top-right
  ctx.moveTo(W - ins - arm, ins); ctx.lineTo(W - ins, ins); ctx.lineTo(W - ins, ins + arm);
  // Bottom-left
  ctx.moveTo(ins, H - ins - arm); ctx.lineTo(ins, H - ins); ctx.lineTo(ins + arm, H - ins);
  // Bottom-right
  ctx.moveTo(W - ins - arm, H - ins); ctx.lineTo(W - ins, H - ins); ctx.lineTo(W - ins, H - ins - arm);
  ctx.stroke();

  // Secondary golden-amber inner target-lock ticks inside each crimson bracket
  ctx.strokeStyle = `rgba(255, 212, 92, ${(0.76 * alpha).toFixed(3)})`;
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(innerIns, innerIns + innerArm); ctx.lineTo(innerIns, innerIns); ctx.lineTo(innerIns + innerArm, innerIns);
  ctx.moveTo(W - innerIns - innerArm, innerIns); ctx.lineTo(W - innerIns, innerIns); ctx.lineTo(W - innerIns, innerIns + innerArm);
  ctx.moveTo(innerIns, H - innerIns - innerArm); ctx.lineTo(innerIns, H - innerIns); ctx.lineTo(innerIns + innerArm, H - innerIns);
  ctx.moveTo(W - innerIns - innerArm, H - innerIns); ctx.lineTo(W - innerIns, H - innerIns); ctx.lineTo(W - innerIns, H - innerIns - innerArm);
  ctx.stroke();

  // Micro crimson corner pips
  ctx.fillStyle = `rgba(255, 198, 210, ${(0.92 * alpha).toFixed(3)})`;
  ctx.fillRect(ins + arm + 3, ins - 0.5, 4, 2);
  ctx.fillRect(W - ins - arm - 7, ins - 0.5, 4, 2);
  ctx.fillRect(ins + arm + 3, H - ins - 1.5, 4, 2);
  ctx.fillRect(W - ins - arm - 7, H - ins - 1.5, 4, 2);

  ctx.restore();
}

function drawAwakeningBanner(ctx, banner, now, reduced, lang) {
  if (!banner || !isRichCtx(ctx) || typeof ctx.fillText !== 'function') return;
  const age = now - banner.at;
  if (age < 0 || age > banner.duration) return;

  const t = age / banner.duration;
  const inAlpha = clamp(0.35 + (t / 0.12) * 0.65, 0, 1);
  const outAlpha = clamp((1 - t) / 0.22, 0, 1);
  const alpha = inAlpha * outAlpha;
  if (alpha <= 0.02) return;

  const isZh = lang === 'zh';
  const title = isZh ? (banner.titleZh || banner.titleEn) : (banner.titleEn || banner.titleZh);
  const sub = isZh ? (banner.subZh || banner.subEn || '') : (banner.subEn || banner.subZh || '');
  const col = banner.color || '#ffd858';
  const secCol = banner.accent || '#38f6ff';

  const slideX = reduced ? 0 : (1 - inAlpha) * (banner.isWaveClear ? 18 : 28);
  const W = CAMERA_3D.width;
  const cy = banner.isWaveClear ? 42 : banner.compact ? 43 : 45;
  const bh = sub ? 32 : (banner.isWaveClear ? 21 : 22);
  const bw = banner.isWaveClear ? 168 : banner.compact ? 176 : 224;
  const bx = (W - bw) * 0.5 + slideX;
  const by = cy - bh * 0.5;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Sleek non-blocking holographic dark-glass ribbon across horizon mist
  chamferRect(ctx, bx, by, bw, bh, banner.isWaveClear ? 4.5 : 5.5);
  ctx.fillStyle = banner.isWaveClear ? 'rgba(5, 14, 26, 0.86)' : 'rgba(6, 10, 22, 0.84)';
  ctx.fill();
  ctx.strokeStyle = rgba(col, 0.90);
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Horizontal scanning neon wing-lines flanking the banner
  ctx.fillStyle = rgba(col, 0.72);
  ctx.fillRect(bx - 16, cy - 0.8, 12, 1.6);
  ctx.fillRect(bx + bw + 4, cy - 0.8, 12, 1.6);

  // Subtle top neon highlight edge
  ctx.fillStyle = rgba(secCol, 0.76);
  ctx.fillRect(bx + 10, by + 1, bw - 20, 1.3);

  // Crisp left/right accent pips on wave-clear celebration micro-banner
  if (banner.isWaveClear) {
    ctx.fillStyle = col;
    ctx.fillRect(bx + 6, cy - 3.2, 2.2, 6.4);
    ctx.fillRect(bx + bw - 8.2, cy - 3.2, 2.2, 6.4);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = banner.isWaveClear ? '#e8feff' : '#ffffff';
  ctx.font = banner.compact
    ? '900 9.5px system-ui, -apple-system, sans-serif'
    : '900 11px system-ui, -apple-system, sans-serif';
  ctx.fillText(title, bx + bw * 0.5, sub ? by + 11.5 : cy + 0.5);

  if (sub) {
    ctx.fillStyle = col;
    ctx.font = '800 8px system-ui, -apple-system, sans-serif';
    ctx.fillText(sub, bx + bw * 0.5, by + 23.5);
  }

  ctx.restore();
}

// =========================================================================
// V9 CHOREOGRAPHY OVERLAYS: BOSS INTRO, LOW-WALL VIGNETTE, SURGE & RETICLE
// =========================================================================
const ELEM_BADGE_LABELS = Object.freeze({
  physical: { en: 'PHYS', zh: '物理', color: '#f5cd78' },
  fire: { en: 'FIRE', zh: '火', color: '#ff6b35' },
  ice: { en: 'ICE', zh: '冰', color: '#38f2ff' },
  electric: { en: 'ELEC', zh: '电', color: '#ffe84d' },
  wind: { en: 'WIND', zh: '风', color: '#2ef296' },
  energy: { en: 'ENER', zh: '能', color: '#cf6eff' },
});

function normalizeElemList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    const key = typeof item === 'string'
      ? item.toLowerCase()
      : (item && typeof item === 'object' ? String(item.element || item.id || item.type || '').toLowerCase() : '');
    if (key && ELEM_BADGE_LABELS[key] && !out.includes(key)) out.push(key);
  }
  return out;
}

function resolveBossIntroInfo(event) {
  const kind = String(event?.bossKind || event?.bossId || '');
  const spec = kind && ENEMIES[kind] ? ENEMIES[kind] : null;
  const rawName = event?.bossName;
  const nameEn = (rawName && typeof rawName === 'object' ? rawName.en : (typeof rawName === 'string' && rawName ? rawName : null))
    || spec?.name?.en
    || 'APEX BOSS';
  const nameZh = (rawName && typeof rawName === 'object' ? rawName.zh : (typeof rawName === 'string' && rawName ? rawName : null))
    || spec?.name?.zh
    || nameEn;
  const tier = String(event?.tier || spec?.bossTier || '');
  let weaknesses = normalizeElemList(event?.weaknesses);
  let resists = normalizeElemList(event?.resists);
  if (!weaknesses.length && !resists.length && spec?.resists && typeof spec.resists === 'object') {
    for (const [el, mult] of Object.entries(spec.resists)) {
      const k = String(el).toLowerCase();
      if (!ELEM_BADGE_LABELS[k] || !Number.isFinite(mult)) continue;
      if (mult > 1.05) weaknesses.push(k);
      else if (mult < 0.95) resists.push(k);
    }
  }
  return { kind, nameEn, nameZh, tier, weaknesses, resists };
}

function drawLowWallVignette(ctx, ratio, time, reduced, palette) {
  if (!isRichCtx(ctx) || !(ratio < 0.30)) return;
  const fb = getFeedback('fence_low', reduced);
  const col = fb?.edgeVignette || palette?.danger || '#ff2244';
  const severity = clamp((0.30 - ratio) / 0.28, 0.25, 1);
  const pulse = reduced ? 0.65 : (0.52 + 0.48 * Math.sin(time * 5.2));
  const peak = (0.16 + 0.22 * severity) * pulse;
  const W = CAMERA_3D.width;
  const H = CAMERA_3D.height;
  const zero = rgba(col, 0);

  ctx.save();
  const topG = ctx.createLinearGradient(0, 0, 0, 56);
  topG.addColorStop(0, rgba(col, peak * 0.92));
  topG.addColorStop(1, zero);
  ctx.fillStyle = topG;
  ctx.fillRect(0, 0, W, 56);

  const botG = ctx.createLinearGradient(0, H, 0, H - 58);
  botG.addColorStop(0, rgba(col, peak));
  botG.addColorStop(1, zero);
  ctx.fillStyle = botG;
  ctx.fillRect(0, H - 58, W, 58);

  const leftG = ctx.createLinearGradient(0, 0, 34, 0);
  leftG.addColorStop(0, rgba(col, peak * 0.95));
  leftG.addColorStop(1, zero);
  ctx.fillStyle = leftG;
  ctx.fillRect(0, 0, 34, H);

  const rightG = ctx.createLinearGradient(W, 0, W - 34, 0);
  rightG.addColorStop(0, rgba(col, peak * 0.95));
  rightG.addColorStop(1, zero);
  ctx.fillStyle = rightG;
  ctx.fillRect(W - 34, 0, 34, H);
  ctx.restore();
}

function drawWaveSurgeEdgePulse(ctx, surgeAt, now, reduced, palette) {
  if (surgeAt == null || !isRichCtx(ctx)) return;
  const dur = reduced ? 420 : 950;
  const age = now - surgeAt;
  if (age < 0 || age > dur) return;
  const t = age / dur;
  const beat = reduced ? 0.72 : (0.60 + 0.40 * Math.sin(age * 0.028));
  const str = Math.sin(clamp(t, 0, 1) * Math.PI) * beat;
  if (str <= 0.02) return;
  const fb = getFeedback('wave_surge', reduced);
  const col = fb?.edgePulse || palette?.danger || '#ff3366';
  const W = CAMERA_3D.width;
  const H = CAMERA_3D.height;
  const zero = rgba(col, 0);

  ctx.save();
  if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'lighter';
  const leftG = ctx.createLinearGradient(0, 0, 28, 0);
  leftG.addColorStop(0, rgba(col, 0.34 * str));
  leftG.addColorStop(1, zero);
  ctx.fillStyle = leftG;
  ctx.fillRect(0, 0, 28, H);

  const rightG = ctx.createLinearGradient(W, 0, W - 28, 0);
  rightG.addColorStop(0, rgba(col, 0.34 * str));
  rightG.addColorStop(1, zero);
  ctx.fillStyle = rightG;
  ctx.fillRect(W - 28, 0, 28, H);
  ctx.restore();
}

function drawLevelUpXpFlash(ctx, flashAt, now, reduced, palette) {
  if (flashAt == null || !isRichCtx(ctx)) return;
  const dur = reduced ? 280 : 620;
  const age = now - flashAt;
  if (age < 0 || age > dur) return;
  const t = age / dur;
  const str = Math.pow(clamp(1 - t, 0, 1), 1.4);
  if (str <= 0.02) return;
  const col = palette?.xp || palette?.cyan || '#38f2ff';
  const gold = palette?.gold || '#ffe45c';
  const W = CAMERA_3D.width;

  ctx.save();
  if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createLinearGradient(0, 44, 0, 66);
  g.addColorStop(0, rgba(col, 0.42 * str));
  g.addColorStop(0.5, rgba(gold, 0.22 * str));
  g.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 44, W, 22);
  ctx.fillStyle = `rgba(255, 255, 255, ${(0.82 * str).toFixed(3)})`;
  ctx.fillRect(0, 50, W, 2.0);
  ctx.restore();
}

function drawOverdriveGradeShift(ctx, overdriveActive, time, reduced, palette) {
  if (!overdriveActive || !isRichCtx(ctx)) return;
  const W = CAMERA_3D.width;
  const H = CAMERA_3D.height;
  const cyan = palette?.cyan || '#38f2ff';
  const gold = palette?.gold || '#ffb347';
  const shimmer = reduced ? 0.65 : (0.78 + 0.22 * Math.sin(time * 9));
  ctx.save();
  if ('globalCompositeOperation' in ctx) ctx.globalCompositeOperation = 'screen';
  const grade = ctx.createLinearGradient(0, 0, W, H);
  grade.addColorStop(0.0, rgba(cyan, 0.065 * shimmer));
  grade.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  grade.addColorStop(1.0, rgba(gold, 0.070 * shimmer));
  ctx.fillStyle = grade;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

function drawBossIntroOverlay(ctx, intro, now, reduced, lang, palette) {
  if (!intro || !isRichCtx(ctx)) return;
  const dur = intro.duration || 1500;
  const age = now - intro.at;
  if (age < 0 || age > dur) return;

  const t = age / dur;
  const inA = 0.35 + 0.65 * MOTION.ease.outExpo(clamp(t / 0.14, 0, 1));
  const outA = clamp((1 - t) / 0.20, 0, 1);
  const alpha = inA * outA;
  if (alpha <= 0.02) return;

  const W = CAMERA_3D.width;
  const isZh = lang === 'zh';
  const danger = palette?.danger || '#ff3366';
  const gold = palette?.gold || '#ffb347';
  const scroll = reduced ? 0 : ((age * 0.065) % 22);

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1. Top & Bottom Diagonal Hazard Warning Chevron Strips (clear of top HUD & bottom Wall HP bar!)
  const drawChevronBand = (y, h, dir) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, W, h);
    if (typeof ctx.clip === 'function') ctx.clip();
    ctx.fillStyle = 'rgba(18, 4, 10, 0.86)';
    ctx.fillRect(0, y, W, h);
    ctx.fillStyle = rgba(danger, 0.90);
    const shift = dir > 0 ? scroll : -scroll;
    for (let sx = -44 + shift; sx < W + 44; sx += 22) {
      ctx.beginPath();
      ctx.moveTo(sx, y + h);
      ctx.lineTo(sx + 10, y + h);
      ctx.lineTo(sx + 17, y);
      ctx.lineTo(sx + 7, y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = rgba(gold, 0.72);
    ctx.fillRect(0, y, W, 1.1);
    ctx.fillRect(0, y + h - 1.1, W, 1.1);
    ctx.restore();
  };
  drawChevronBand(60, 10, 1);
  drawChevronBand(594, 10, -1);

  // 2. Centered Boss Intro Card (Boss Name + Tier + Element Weakness / Resist Badges)
  if (typeof ctx.fillText === 'function') {
    const info = intro.info || { nameEn: 'APEX BOSS', nameZh: '高危首领', tier: '', weaknesses: [], resists: [] };
    const bossTitle = isZh ? info.nameZh : info.nameEn;
    const eyebrow = isZh ? '首领逼近 · 高危警报' : 'BOSS INCOMING · HIGH THREAT';
    const hasBadges = (info.weaknesses.length + info.resists.length) > 0;
    const cardW = 246;
    const cardH = hasBadges ? 66 : 46;
    const slideY = reduced ? 0 : (1 - inA) * -14;
    const bx = (W - cardW) * 0.5;
    const by = 104 + slideY;

    chamferRect(ctx, bx, by, cardW, cardH, 6.5);
    ctx.fillStyle = 'rgba(8, 7, 16, 0.90)';
    ctx.fill();
    ctx.strokeStyle = rgba(danger, 0.95);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Inner gold top hairline + side brackets
    ctx.fillStyle = rgba(gold, 0.85);
    ctx.fillRect(bx + 14, by + 1.2, cardW - 28, 1.4);
    ctx.fillStyle = danger;
    ctx.fillRect(bx + 2, by + 8, 3.0, cardH - 16);
    ctx.fillRect(bx + cardW - 5, by + 8, 3.0, cardH - 16);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = danger;
    ctx.font = '800 8px system-ui, -apple-system, sans-serif';
    ctx.fillText(eyebrow, W * 0.5, by + 13);

    const headline = info.tier ? `[${info.tier}] ${bossTitle}` : bossTitle;
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 13.5px system-ui, -apple-system, sans-serif';
    ctx.fillText(headline, W * 0.5, by + 30);

    if (hasBadges) {
      const pills = [];
      for (let i = 0; i < info.weaknesses.length && pills.length < 3; i++) {
        const el = info.weaknesses[i];
        const meta = ELEM_BADGE_LABELS[el];
        const col = palette?.elements?.[el] || meta.color;
        pills.push({ text: isZh ? `弱点:${meta.zh}` : `WEAK:${meta.en}`, color: col, bg: 'rgba(22, 34, 48, 0.94)' });
      }
      for (let i = 0; i < info.resists.length && pills.length < 4; i++) {
        const el = info.resists[i];
        const meta = ELEM_BADGE_LABELS[el];
        pills.push({ text: isZh ? `抗性:${meta.zh}` : `RES:${meta.en}`, color: '#9ab0c4', bg: 'rgba(20, 14, 24, 0.90)' });
      }
      ctx.font = '800 8px system-ui, -apple-system, sans-serif';
      const pillGap = 5;
      const widths = pills.map((p) => {
        const tw = typeof ctx.measureText === 'function' ? ctx.measureText(p.text).width : p.text.length * 5.2;
        return Math.max(44, tw + 10);
      });
      const totalW = widths.reduce((a, b) => a + b, 0) + Math.max(0, pills.length - 1) * pillGap;
      let px = W * 0.5 - totalW * 0.5;
      const py = by + 44;
      const ph = 14.5;
      for (let i = 0; i < pills.length; i++) {
        const pw = widths[i];
        const pill = pills[i];
        chamferRect(ctx, px, py, pw, ph, 2.5);
        ctx.fillStyle = pill.bg;
        ctx.fill();
        ctx.strokeStyle = rgba(pill.color, 0.85);
        ctx.lineWidth = 0.9;
        ctx.stroke();
        ctx.fillStyle = pill.color;
        ctx.fillText(pill.text, px + pw * 0.5, py + ph * 0.54);
        px += pw + pillGap;
      }
    }
  }
  ctx.restore();
}

function drawManualAimCritTag(ctx, aimP, locked, lang, palette) {
  if (!isRichCtx(ctx) || locked || typeof ctx.fillText !== 'function') return;
  const isZh = lang === 'zh';
  const tagText = isZh ? '+15% 暴击' : 'CRIT +15%';
  const cyan = palette?.cyan || '#38f2ff';
  const gold = palette?.gold || '#ffb347';
  const tx = aimP.sx;
  const ty = aimP.sy;
  const sc = clamp(aimP.scale || 1, 0.55, 1.25);

  ctx.save();
  ctx.font = '900 8.2px system-ui, -apple-system, sans-serif';
  const tw = typeof ctx.measureText === 'function' ? ctx.measureText(tagText).width : (isZh ? 42 : 46);
  const pillW = Math.max(48, tw + 11);
  const pillH = 13.5;
  // Sit cleanly to the upper-right of the holographic reticle (keeping center sightline clear)
  const pillX = clamp(tx + 16 * sc, 8, CAMERA_3D.width - pillW - 8);
  const pillY = clamp(ty - 20 * sc - pillH * 0.5, 58, CAMERA_3D.fenceBaseY - 4);

  chamferRect(ctx, pillX, pillY, pillW, pillH, 2.8);
  ctx.fillStyle = 'rgba(6, 14, 24, 0.88)';
  ctx.fill();
  ctx.strokeStyle = rgba(cyan, 0.90);
  ctx.lineWidth = 1.0;
  ctx.stroke();

  ctx.fillStyle = gold;
  ctx.fillRect(pillX + 2.0, pillY + 2.4, 2.0, pillH - 4.8);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffe985';
  ctx.fillText(tagText, pillX + pillW * 0.5 + 1.0, pillY + pillH * 0.54);
  ctx.restore();
}

function drawFirstDragTutorialCue(ctx, state, time, reduced, lang, palette) {
  if (!isRichCtx(ctx) || typeof ctx.fillText !== 'function') return;
  if (!state || state.phase !== 'playing') return;
  const stageNum = Number.isFinite(state.stage) ? state.stage : (state.stageId === 'stage_1' ? 1 : 0);
  const waveNum = Number.isFinite(state.wave?.current) ? state.wave.current : 1;
  if (stageNum !== 1 || waveNum > 1) return;

  const isZh = lang === 'zh';
  const label = isZh ? '拖动瞄准 · 暴击 +15%' : 'Drag to Aim · +15% Crit';
  const cyan = palette?.cyan || '#38f2ff';
  const gold = palette?.gold || '#ffb347';
  const cx = CAMERA_3D.vanishX;
  const cy = 382;
  const swing = reduced ? 0 : Math.sin(time * 2.5);
  const hx = cx + swing * 42;
  const hy = cy - Math.cos(swing * 1.1) * 9;
  const pulse = reduced ? 0.72 : (0.62 + 0.30 * Math.sin(time * 4.2));

  ctx.save();
  ctx.globalAlpha = pulse;

  // Curved dashed swipe guide arc
  ctx.strokeStyle = rgba(cyan, 0.72);
  ctx.lineWidth = 1.4;
  ctx.setLineDash?.([5, 4]);
  ctx.beginPath();
  ctx.moveTo(cx - 46, cy + 4);
  ctx.quadraticCurveTo(cx, cy - 16, cx + 46, cy + 4);
  ctx.stroke();
  ctx.setLineDash?.([]);

  // Target endpoint micro-chevrons
  ctx.fillStyle = rgba(gold, 0.85);
  ctx.beginPath();
  ctx.arc(cx - 46, cy + 4, 2.2, 0, Math.PI * 2);
  ctx.arc(cx + 46, cy + 4, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Translucent vector pointer-hand ring gliding along arc
  drawGlowSprite(ctx, hx, hy, 14, cyan, 0.44, 'lighter');
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = 'rgba(10, 22, 36, 0.82)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(hx, hy, 6.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Pointer finger silhouette below contact ring
  ctx.fillStyle = 'rgba(226, 248, 255, 0.92)';
  ctx.beginPath();
  ctx.moveTo(hx - 1.5, hy + 1);
  ctx.lineTo(hx + 1.5, hy + 1);
  ctx.lineTo(hx + 2.8, hy + 12);
  ctx.lineTo(hx - 2.8, hy + 12);
  ctx.closePath();
  ctx.fill();

  // Compact translucent instruction pill directly beneath swipe arc
  ctx.font = '800 8.5px system-ui, -apple-system, sans-serif';
  const tw = typeof ctx.measureText === 'function' ? ctx.measureText(label).width : label.length * 5.6;
  const pillW = Math.max(96, tw + 16);
  const pillH = 17;
  const px = cx - pillW * 0.5;
  const py = cy + 19;
  chamferRect(ctx, px, py, pillW, pillH, 3.5);
  ctx.fillStyle = 'rgba(5, 11, 22, 0.80)';
  ctx.fill();
  ctx.strokeStyle = rgba(cyan, 0.72);
  ctx.lineWidth = 0.95;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e8fbff';
  ctx.fillText(label, cx, py + pillH * 0.54);
  ctx.restore();
}

function drawEnemyHitWhiteFlash(ctx, anchor, whiteFlash) {
  if (!isRichCtx(ctx) || !(whiteFlash > 0.20)) return;
  const sc = anchor.scale;
  const rx = Math.max(4, anchor.size.width * 0.42 * sc);
  const ry = Math.max(5, anchor.size.height * 0.42 * sc);
  const cy = anchor.y - anchor.size.height * 0.48 * sc;
  const prevComp = ctx.globalCompositeOperation;
  const prevAlpha = ctx.globalAlpha;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = clamp(whiteFlash * 0.68, 0, 0.78);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(anchor.x, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = prevComp || 'source-over';
  ctx.globalAlpha = prevAlpha;
}

// =========================================================================
// POINT-BLANK & FAR-FALLOFF DAMAGE POPUP STYLING
// =========================================================================
const MAX_RANGE_POPUPS = 48;
const POPUP_FONT_CACHE = new Map();

function cachedPopupFont(italic, weight, px) {
  const key = `${italic ? 1 : 0}|${weight}|${px}`;
  let font = POPUP_FONT_CACHE.get(key);
  if (!font) {
    font = `${italic ? 'italic ' : ''}${weight} ${px}px system-ui, -apple-system, sans-serif`;
    POPUP_FONT_CACHE.set(key, font);
  }
  return font;
}

function drawSingleRangePopup(ctx, popup, reduced, lang, richText, placed) {
  const isPointBlank = Boolean(popup.pointBlank);
  const isFarFalloff = Boolean(popup.farFalloff) && !isPointBlank;
  if (!isPointBlank && !isFarFalloff) return;

  const maxLife = Number.isFinite(popup.maxLife) && popup.maxLife > 0 ? popup.maxLife : (isPointBlank ? 0.70 : 0.46);
  const life = Number.isFinite(popup.life) ? popup.life : maxLife;
  const t = clamp(life / maxLife, 0, 1);
  if (t <= 0.01) return;
  const fade = t > 0.78 ? 1 : t / 0.78;
  const age = 1 - t;

  const rawText = typeof popup.text === 'string' && popup.text
    ? popup.text
    : formatDamageNumber(popup.amount ?? popup.damage ?? 0, lang);
  if (!rawText) return;
  const text = isPointBlank ? (popup.crit ? `${rawText}!` : `${rawText}!`) : rawText;

  if (!richText) {
    ctx.save();
    ctx.globalAlpha = fade * (isFarFalloff ? 0.75 : 1);
    ctx.fillStyle = isPointBlank ? '#ffbe3c' : '#b8c6d4';
    ctx.fillRect(Math.round((popup.x ?? 180) - 2), Math.round((popup.y ?? 260) - 2), isPointBlank ? 5 : 3, isPointBlank ? 4 : 2);
    ctx.restore();
    return;
  }

  const wx = reduced ? (popup.originX ?? popup.x) : popup.x;
  const wy = reduced ? (popup.originY ?? popup.y) : (popup.anchorY ?? popup.y);
  const wz = reduced ? (popup.originZ ?? (isPointBlank ? 26 : 16)) : (popup.z ?? (isPointBlank ? 26 : 16));
  const p = projectPoint(wx, clamp(wy, CAMERA_3D.worldMinY, ARENA.fenceY), wz);
  const drift = reduced ? 0 : (popup.rxDrift || 0) * Math.min(1, age * 1.45);
  let sx = clamp(p.sx + drift, 24, ARENA.width - 24);
  let sy = clamp(p.sy, 22, ARENA.height - 26);

  if (placed) {
    const px = isPointBlank ? 19 : 11;
    const pos = placeNumber(placed, sx, sy, text.length * px * .68, px, true);
    if (!pos) return;
    sx = pos.sx;
    sy = pos.sy;
  }

  const depthMul = clamp(0.92 + 0.14 * p.scale, 0.92, 1.08);
  const mergeBoost = (!reduced && (popup.mergePop || 0) > 0) ? (1 + (popup.mergePop / 0.14) * 0.22) : 1;

  if (isFarFalloff) {
    // Sleek smaller silver-muted numeral for long-range attenuated chip damage
    const basePop = reduced ? 1 : (age < 0.10 ? 1 + (1 - age / 0.10) * 0.10 : 1);
    const basePx = popup.crit ? 10.8 : 9.4;
    const px = clamp(Math.round(basePx * basePop * mergeBoost * depthMul), 8, 12);
    ctx.font = cachedPopupFont(false, 700, px);
    ctx.globalAlpha = fade * 0.80;
    ctx.lineWidth = 1.65;
    ctx.strokeStyle = 'rgba(6, 10, 16, 0.86)';
    ctx.strokeText(text, sx, sy);
    ctx.fillStyle = popup.crit ? '#dce6f0' : '#b4c2d0';
    ctx.fillText(text, sx, sy);
    return;
  }

  // Punchier larger gold-crimson numeral with strong initial scale pop for point-blank executions!
  const basePop = reduced
    ? 1
    : (age < 0.17 ? 1 + Math.pow(1 - age / 0.17, 0.82) * (popup.crit ? 0.52 : 0.40) : 1);
  const basePx = popup.crit ? 16.8 : 14.2;
  const px = clamp(Math.round(basePx * basePop * mergeBoost * depthMul), 13, 24);
  const estTw = text.length * px * 0.56;

  // Warm crimson-gold optical halo beneath point-blank hit
  drawGlowSprite(ctx, sx, sy, Math.max(15, estTw * 0.55), popup.crit ? '#ff2e52' : '#ff5638', fade * (popup.crit ? 0.34 : 0.26), 'lighter');

  ctx.font = cachedPopupFont(true, 900, px);
  ctx.globalAlpha = fade;
  ctx.lineWidth = popup.crit ? 3.1 : 2.7;
  ctx.strokeStyle = 'rgba(34, 4, 12, 0.96)';
  ctx.strokeText(text, sx, sy);

  // Molten gold -> hot amber -> vivid crimson vertical fill gradient
  const fillGrad = ctx.createLinearGradient(sx, sy - px * 0.55, sx, sy + px * 0.55);
  if (popup.crit) {
    fillGrad.addColorStop(0.0, '#fffce0');
    fillGrad.addColorStop(0.42, '#ffd84d');
    fillGrad.addColorStop(1.0, '#ff3456');
  } else {
    fillGrad.addColorStop(0.0, '#fff0a4');
    fillGrad.addColorStop(0.48, '#ffae34');
    fillGrad.addColorStop(1.0, '#ff3c4e');
  }
  ctx.fillStyle = fillGrad;
  ctx.fillText(text, sx, sy);

  // Razor 4-point gold-crimson spark star on point-blank crits
  if (popup.crit) {
    const gx = sx + estTw * 0.45 + 2.4;
    const gy = sy - px * 0.34;
    const gs = 4.2;
    const prevComp = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = fade * 0.94;
    ctx.fillStyle = '#fff8c8';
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
}

function drawRangeDamagePopups(ctx, rangePopups, statePopups, reduced, lang, slots) {
  const hasInternal = rangePopups.length > 0;
  const hasState = Array.isArray(statePopups) && statePopups.length > 0;
  if (!hasInternal && !hasState) return;
  const richText = isRichCtx(ctx) && typeof ctx.fillText === 'function' && typeof ctx.strokeText === 'function';
  const placed = richText ? slots : null;
  ctx.save();
  if (richText) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
  }
  for (let i = 0; i < rangePopups.length; i++) {
    drawSingleRangePopup(ctx, rangePopups[i], reduced, lang, richText, placed);
  }
  if (hasState) {
    for (let i = 0; i < statePopups.length; i++) {
      const p = statePopups[i];
      if (p && (p.pointBlank || p.farFalloff)) {
        drawSingleRangePopup(ctx, p, reduced, lang, richText, placed);
      }
    }
  }
  ctx.restore();
}

// =========================================================================
// MAIN RENDERER INSTANCE
// =========================================================================
export function createRenderer(canvas) {
  const sampleActors = createActorSampler();
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new TypeError('createRenderer requires a canvas');
  }
  const display = context2d(canvas, false);
  if (!display) throw new TypeError('createRenderer could not get a 2d context');

  const effects = createEffects();
  const bloom = createBloomPass(ARENA.width, ARENA.height);
  const cssPalette = readCssPalette(canvas?.ownerDocument);
  const warned = { stats: false };
  const rangeCache = { valid: false, state: null, slot: -1, stats: null };
  const hits = [];
  const shots = [];
  const blastFlashes = [];
  const recentKills = [];
  const rangePopups = [];
  const enemyHitVisuals = new Map();
  let rangePopupSeq = 0;
  let lastReducedMotion = false;
  let fenceAt = null;
  let wallImmuneAt = null;
  let wallGhostRatio = null;
  let wallGhostHoldUntil = 0;
  let lastWallRatio = null;
  let lowWallHapticFired = false;
  let heroShotAt = null;
  let heroShotElem = 'physical';
  let heroAimAngle = -Math.PI / 2;
  let heroAimTarget = -Math.PI / 2;
  let gatlingSpinVel = 1.4;
  let gatlingBarrelAngle = 0;
  // Directional spring-mass camera kick & smooth zoom (strictly zeroed under reducedMotion!)
  let camX = 0;
  let camY = 0;
  let camVx = 0;
  let camVy = 0;
  let camZoom = 1;
  let camZoomPivotY = 320;
  let punchZoomUntil = 0;
  let punchZoomAmt = 0;
  // Presentation-only hit-stop & visual slow-mo state (zero simulation determinism change!)
  let hitStopUntil = 0;
  let lastHitStopAt = -1000;
  let hitStopFrozenTime = null;
  let slowMoUntil = 0;
  let slowMoScale = 1;
  let visualClock = 0;
  let hordeAt = null;
  let waveClearAt = null;
  let waveSurgePulseAt = null;
  let levelUpFlashAt = null;
  let bossThreatAt = null;
  let bossIntro = null;
  let hasEverDragged = false;
  let lastWaveNum = 0;
  let activeBanner = null;
  let lastComboCount = 0;
  let comboPopAt = null;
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
    recentKills.length = 0;
    rangePopups.length = 0;
    enemyHitVisuals.clear();
    fenceAt = null;
    wallImmuneAt = null;
    wallGhostRatio = null;
    wallGhostHoldUntil = 0;
    lastWallRatio = null;
    lowWallHapticFired = false;
    heroShotAt = null;
    heroShotElem = 'physical';
    heroAimAngle = -Math.PI / 2;
    heroAimTarget = -Math.PI / 2;
    camX = 0;
    camY = 0;
    camVx = 0;
    camVy = 0;
    camZoom = 1;
    camZoomPivotY = 320;
    punchZoomUntil = 0;
    punchZoomAmt = 0;
    hitStopUntil = 0;
    lastHitStopAt = -1000;
    hitStopFrozenTime = null;
    slowMoUntil = 0;
    slowMoScale = 1;
    visualClock = 0;
    hordeAt = null;
    waveClearAt = null;
    waveSurgePulseAt = null;
    levelUpFlashAt = null;
    bossThreatAt = null;
    bossIntro = null;
    hasEverDragged = false;
    lastWaveNum = 0;
    activeBanner = null;
    lastComboCount = 0;
    comboPopAt = null;
  }

  function triggerSlowMo(at, slowmoPair) {
    if (lastReducedMotion || !Array.isArray(slowmoPair) || slowmoPair.length < 2) return;
    const scale = clamp(Number(slowmoPair[0]) || 1, 0.08, 1);
    const dur = Math.max(0, Number(slowmoPair[1]) || 0);
    if (dur <= 0 || scale >= 0.99) return;
    slowMoScale = Math.min(slowMoUntil > at ? slowMoScale : 1, scale);
    slowMoUntil = Math.max(slowMoUntil, at + dur);
  }

  function recordEnemyHitVisual(targetId, isCrit, isPointBlank) {
    if (!targetId) return;
    const fb = getFeedback(isPointBlank ? 'point_blank' : isCrit ? 'crit' : 'hit', lastReducedMotion)
      || { flash: 1, knockbackPx: 2.5, squash: 0.14 };
    let vis = enemyHitVisuals.get(targetId);
    if (!vis) {
      vis = { flash: 0, recoil: 0, peakKb: 2.5, peakSquash: 0.14, lastSimFlash: 0, lastSimRecoil: 0 };
      enemyHitVisuals.set(targetId, vis);
    }
    vis.flash = Math.max(vis.flash, fb.flash ? 1.0 : 0.7);
    const addRecoil = isPointBlank ? 1.0 : isCrit ? 0.9 : 0.6;
    vis.recoil = clamp(vis.recoil + addRecoil, 0, 1);
    vis.peakKb = Math.max(vis.peakKb, fb.knockbackPx || 2.5);
    vis.peakSquash = Math.max(vis.peakSquash, fb.squash || 0.14);
    if (enemyHitVisuals.size > 260) {
      const firstKey = enemyHitVisuals.keys().next().value;
      if (firstKey != null) enemyHitVisuals.delete(firstKey);
    }
  }

  function pushRangePopup(event) {
    const amount = finite(event.amount) ?? finite(event.damage) ?? 0;
    if (!(amount > 0)) return;
    const isPointBlank = event.pointBlank === true;
    const isFarFalloff = event.farFalloff === true && !isPointBlank;
    if (!isPointBlank && !isFarFalloff) return;
    const crit = Boolean(event.isCrit || event.crit);
    const targetId = idOf(event.targetId, event.enemyId, typeof event.target === 'string' ? event.target : null);
    const wx = finite(event.x) ?? CAMERA_3D.vanishX;
    const wy = clamp(finite(event.y) ?? 260, CAMERA_3D.worldMinY, ARENA.fenceY);
    const startZ = isPointBlank ? (crit ? 28 : 24) : 16;
    const pNew = projectPoint(wx, wy, startZ);

    // Keep the three feedback classes distinct, including rapid-fire crits.
    if (targetId || (!isPointBlank && !crit)) {
      const mergeDistSq = 24 * 24;
      for (let i = rangePopups.length - 1; i >= 0; i--) {
        const rp = rangePopups[i];
        if (rp.pointBlank !== isPointBlank || rp.crit !== crit || rp.farFalloff !== isFarFalloff) continue;
        if ((rp.aggAge ?? (rp.maxLife - rp.life)) > 0.16) continue;
        if (targetId && rp.targetId) {
          if (rp.targetId === targetId) {
            rp.amount += amount;
            rp.life = Math.min(rp.maxLife, Math.max(rp.life, rp.maxLife * 0.88));
            rp.aggAge = 0;
            rp.mergePop = 0.14;
            return;
          }
          continue;
        }
        const pOld = projectPoint(rp.anchorX, rp.anchorY, rp.z);
        const dx = pOld.sx - pNew.sx;
        const dy = pOld.sy - pNew.sy;
        if (dx * dx + dy * dy <= mergeDistSq) {
          rp.amount += amount;
          rp.life = Math.min(rp.maxLife, Math.max(rp.life, rp.maxLife * 0.88));
          rp.aggAge = 0;
          rp.mergePop = 0.14;
          return;
        }
      }
    }

    rangePopupSeq = (rangePopupSeq + 1) & 0xffff;
    const jitter = (((rangePopupSeq * 37) % 15) - 7) * (isPointBlank ? 1.05 : 0.7);
    const maxLife = isPointBlank ? (crit ? 0.76 : 0.68) : 0.46;
    pushCapped(rangePopups, {
      x: wx + jitter,
      y: wy - (isPointBlank ? 14 : 8),
      z: startZ,
      originX: wx + jitter,
      originY: wy - (isPointBlank ? 14 : 8),
      originZ: startZ,
      anchorX: wx,
      anchorY: wy - (isPointBlank ? 14 : 8),
      rxDrift: (((rangePopupSeq * 53) % 19) - 9) * (isPointBlank ? 2.1 : 1.1),
      amount,
      crit,
      pointBlank: isPointBlank,
      farFalloff: isFarFalloff,
      targetId,
      aggAge: 0,
      vy: isPointBlank ? -26 : -18,
      vz: isPointBlank ? (crit ? 52 : 44) : 26,
      mergePop: 0,
      life: maxLife,
      maxLife,
    }, MAX_RANGE_POPUPS);
  }

  function updateRangePopups(dt) {
    if (!(dt > 0) || !rangePopups.length) return;
    for (let i = rangePopups.length - 1; i >= 0; i--) {
      const rp = rangePopups[i];
      rp.life -= dt;
      if (rp.life <= 0) {
        rangePopups.splice(i, 1);
        continue;
      }
      rp.aggAge = (rp.aggAge || 0) + dt;
      rp.y += rp.vy * dt;
      rp.z = Math.max(4, rp.z + rp.vz * dt);
      rp.vz -= (rp.pointBlank ? 88 : 54) * dt;
      if (rp.mergePop > 0) rp.mergePop = Math.max(0, rp.mergePop - dt);
    }
  }

  function ingestForEffects(batch) {
    let hasRangeStyled = false;
    for (let i = 0; i < batch.length; i++) {
      const ev = batch[i];
      if ((ev.type === 'hit' || ev.type === 'damage') && (ev.pointBlank === true || ev.farFalloff === true)) {
        hasRangeStyled = true;
        break;
      }
    }
    if (!hasRangeStyled) {
      effects.ingest(batch);
      return;
    }
    const forwarded = new Array(batch.length);
    for (let i = 0; i < batch.length; i++) {
      const ev = batch[i];
      if ((ev.type === 'hit' || ev.type === 'damage') && (ev.pointBlank === true || ev.farFalloff === true)) {
        pushRangePopup(ev);
        // Keep impact particles/sparks/rings/decals in effects.js without spawning a duplicate damage numeral
        forwarded[i] = { ...ev, amount: 0, damage: 0 };
      } else {
        forwarded[i] = ev;
      }
    }
    effects.ingest(forwarded);
  }

  function kickCamera(dx, dy, maxDisp = 8.5) {
    if (lastReducedMotion) return;
    camVx = clamp(camVx + dx * 22, -260, 260);
    camVy = clamp(camVy + dy * 22, -260, 260);
    camX = clamp(camX + dx * 0.42, -maxDisp, maxDisp);
    camY = clamp(camY + dy * 0.42, -maxDisp, maxDisp);
  }

  function kickFromWorld(wx, wy, strength = 3.0) {
    if (lastReducedMotion || !(strength > 0)) return;
    const x = finite(wx) ?? CAMERA_3D.vanishX;
    const y = clamp(finite(wy) ?? 300, CAMERA_3D.worldMinY, ARENA.fenceY);
    const p = projectPoint(x, y, 0);
    let dx = CAMERA_3D.vanishX - p.sx;
    let dy = 360 - p.sy;
    const len = Math.hypot(dx, dy);
    if (len > 4) {
      dx /= len;
      dy /= len;
    } else {
      dx = 0;
      dy = 1;
    }
    kickCamera(dx * strength * 0.72, (dy * 0.55 + 0.55) * strength);
  }

  function triggerHitStop(at, durationMs, force = false) {
    if (lastReducedMotion) return;
    const dur = clamp(durationMs, 25, force ? 320 : 48);
    if (!force && (at - lastHitStopAt) < 320) return;
    hitStopUntil = Math.max(hitStopUntil, at + dur);
    lastHitStopAt = at;
  }

  function showBanner(at, cfg) {
    const prio = cfg.priority ?? 1;
    if (activeBanner && (at - activeBanner.at) < activeBanner.duration && (activeBanner.priority ?? 1) > prio) {
      return;
    }
    activeBanner = {
      at,
      duration: cfg.duration || 1800,
      priority: prio,
      compact: !!cfg.compact,
      isWaveClear: !!cfg.isWaveClear,
      color: cfg.color || cssPalette.gold || '#ffd858',
      accent: cfg.accent || cssPalette.cyan || '#38f6ff',
      titleEn: cfg.titleEn || '',
      titleZh: cfg.titleZh || cfg.titleEn || '',
      subEn: cfg.subEn || '',
      subZh: cfg.subZh || cfg.subEn || '',
    };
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
    let killsInBatch = 0;
    let hitHapticFired = false;
    for (let i = 0; i < batch.length; i++) {
      const event = batch[i];
      const type = event.type;
      if (type === 'hit' || type === 'kill' || type === 'enemy_kill') {
        const isKill = type === 'kill' || type === 'enemy_kill';
        const isCrit = !!(event.crit || event.isCrit);
        const isPointBlank = event.pointBlank === true;
        const targetId = idOf(event.targetId, event.enemyId, typeof event.target === 'string' ? event.target : null);
        pushCapped(hits, {
          at,
          crit: isCrit,
          kill: isKill,
          x: finite(event.x),
          y: finite(event.y),
          targetId,
        });
        if (!isKill && event.isDot !== true) {
          recordEnemyHitVisual(targetId, isCrit, isPointBlank);
          const fbKey = isPointBlank ? 'point_blank' : isCrit ? 'crit' : 'hit';
          const fb = getFeedback(fbKey, lastReducedMotion);
          if (fb?.shake > 0) kickFromWorld(event.x, event.y, fb.shake * 14);
          if (!hitHapticFired && fb?.haptic) {
            triggerHaptic(fb.haptic, lastReducedMotion);
            hitHapticFired = true;
          }
        }
        if (isKill) {
          killsInBatch++;
          recentKills.push(at);
          if (recentKills.length > 24) recentKills.shift();
          if (event.isBoss) {
            const fb = getFeedback('boss_kill', lastReducedMotion);
            kickFromWorld(event.x, event.y, (fb?.shake || 0.65) * 10);
            triggerHitStop(at, fb?.hitstop || 300, true);
            triggerSlowMo(at, fb?.slowmo);
            if (fb?.zoom > 0) {
              punchZoomAmt = Math.max(punchZoomAmt, fb.zoom);
              punchZoomUntil = Math.max(punchZoomUntil, at + 720);
            }
            triggerHaptic(fb?.haptic, lastReducedMotion);
            addBlastFlash(at, event.x, event.y, cssPalette.danger || '#ff4868', 155, 440, 1.35);
            showBanner(at, {
              priority: 4,
              duration: 2100,
              color: cssPalette.gold || '#ffd858',
              accent: cssPalette.cyan || '#38f2ff',
              titleEn: 'BOSS ELIMINATED!',
              titleZh: '首领击破！',
              subEn: 'APEX THREAT NEUTRALIZED',
              subZh: '高危首领已清除',
            });
          } else {
            const fb = getFeedback('kill', lastReducedMotion);
            if (fb?.shake > 0) kickFromWorld(event.x, event.y, fb.shake * 14);
          }
        }
      } else if (type === 'popup') {
        if (event.tag === 'instakill') {
          kickFromWorld(event.x, event.y, 4.8);
          triggerHitStop(at, 34, false);
          addBlastFlash(at, event.x, event.y, '#ff3a52', 110, 280, 1.15);
        } else if (event.tag === 'enrage') {
          kickCamera(0, 3.8);
          addBlastFlash(at, event.x, event.y, '#ff3458', 120, 340, 1.0);
        } else if (event.tag === 'wall_immune') {
          wallImmuneAt = at;
          kickCamera(0, -2.2);
          triggerHitStop(at, 28, false);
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
          const basePivot = heroMuzzleOffset(heroAimAngle, 0);
          const pivotX = heroP.sx + basePivot.pivotX * heroP.scale;
          const pivotY = (heroP.sy + HERO_ANCHOR_Y_OFFSET) + basePivot.pivotY * heroP.scale;
          if (tx != null && ty != null) {
            const tp = projectPoint(tx, clamp(ty, CAMERA_3D.worldMinY, ARENA.fenceY), 14);
            heroAimTarget = clamp(Math.atan2(tp.sy - pivotY, tp.sx - pivotX), -Math.PI * 0.94, -Math.PI * 0.06);
          } else if (finite(event.angle) != null) {
            const projTx = HERO_POS.x + Math.cos(event.angle) * 260;
            const projTy = clamp(HERO_POS.y + Math.sin(event.angle) * 260, 0, ARENA.fenceY);
            const tp = projectPoint(projTx, projTy, 14);
            heroAimTarget = clamp(Math.atan2(tp.sy - pivotY, tp.sx - pivotX), -Math.PI * 0.94, -Math.PI * 0.06);
          }
          // Subtle directional recoil micro-kick opposite barrel direction
          const heavyFire = event.element && event.element !== 'physical';
          const kickMag = heavyFire ? 0.82 : 0.56;
          kickCamera(-Math.cos(heroAimTarget) * kickMag * 0.55, -Math.sin(heroAimTarget) * kickMag, 3.0);
        }
      } else if (type === 'skill_cast') {
        const sk = String(event.skillId || '');
        if (sk === 'airstrike') {
          kickFromWorld(event.x, event.y, event.evolved ? 7.2 : 4.6);
          if (event.evolved) triggerHitStop(at, 44, true);
          addBlastFlash(at, event.x, event.y, '#ff6828', event.evolved ? 175 : 130, 380, 1.3);
        } else if (sk === 'thermobaric' || sk === 'fuel_bomb') {
          kickFromWorld(event.x, event.y, event.evolved ? 4.2 : 2.8);
          addBlastFlash(at, event.x, event.y, '#ff7828', 115, 280, 1.0);
        } else if (sk === 'armored_car') {
          kickCamera(0, -2.8);
        } else if (sk === 'high_energy_ray' || sk === 'guided_laser') {
          kickCamera(0, 2.4);
          addBlastFlash(at, event.x, event.y, '#d86eff', 120, 260, 0.95);
        } else if (sk === 'electro_pierce' || sk === 'arc_electron') {
          addBlastFlash(at, event.x, event.y, '#5ce4ff', 95, 220, 0.9);
        } else if (sk === 'dry_ice' || sk === 'ice_storm') {
          addBlastFlash(at, event.x, event.y, '#64f0ff', 100, 240, 0.85);
        }
      } else if (type === 'wall_hit' || type === 'fence_hit') {
        if (event.blockedByImmunity || event.blockedByShield) {
          wallImmuneAt = at;
          kickCamera(0, -2.4);
          triggerHitStop(at, 28, false);
          addBlastFlash(at, event.x ?? HERO_POS.x, ARENA.fenceY, '#5cf0ff', 90, 220, 0.85);
        } else if (!event.deflected) {
          fenceAt = at;
          const fb = getFeedback('fence_hit', lastReducedMotion);
          const ghostDelay = fb?.ghostDelayMs || 300;
          wallGhostHoldUntil = Math.max(wallGhostHoldUntil, at + ghostDelay);
          const dmg = finite(event.amount) ?? finite(event.damage) ?? 0;
          const slam = dmg > 120 ? 5.6 : Math.max(3.2, (fb?.shake || 0.24) * 14);
          const lat = Math.sin(at * 0.05) * 0.9;
          kickCamera(lat, slam);
          triggerHaptic(fb?.haptic, lastReducedMotion);
        }
      } else if (type === 'wall_skill') {
        if (event.wallSkillId === 'shockwave') {
          kickCamera(0, -5.2);
          addBlastFlash(at, HERO_POS.x, ARENA.fenceY - 30, '#4cf2ff', 160, 320, 1.2);
        } else if (event.wallSkillId === 'fire_moat') {
          kickCamera(0, -2.6);
          addBlastFlash(at, HERO_POS.x, ARENA.fenceY - 12, '#ff5e22', 120, 280, 0.95);
        }
      } else if (type === 'wall_immune') {
        wallImmuneAt = at;
        kickCamera(0, -2.2);
        triggerHitStop(at, 28, false);
      } else if (type === 'fence_surge') {
        kickCamera(0, -5.0);
        addBlastFlash(at, HERO_POS.x, ARENA.fenceY - 20, '#5ef4ff', 165, 340, 1.2);
      } else if (type === 'level_up') {
        const fb = getFeedback('level_up', lastReducedMotion);
        levelUpFlashAt = at;
        triggerSlowMo(at, fb?.slowmo);
        triggerHaptic(fb?.haptic, lastReducedMotion);
        showBanner(at, {
          priority: 2,
          compact: true,
          duration: 1200,
          color: cssPalette.xp || cssPalette.cyan || '#38f2ff',
          accent: cssPalette.gold || '#ffb347',
          titleEn: Number.isFinite(event.level) ? `LEVEL ${event.level}!` : 'LEVEL UP!',
          titleZh: Number.isFinite(event.level) ? `升至 ${event.level} 级！` : '升级！',
        });
      } else if (type === 'overdrive_ready') {
        const fb = getFeedback('overdrive_ready', lastReducedMotion);
        triggerHaptic(fb?.haptic, lastReducedMotion);
      } else if (type === 'overdrive_start') {
        const fb = getFeedback('overdrive_activate', lastReducedMotion);
        // Triumphant upward shock pulse + cyan/gold surge flash + brief awakening ribbon + 5% zoom!
        kickCamera(0, -(fb?.shake ? fb.shake * 22 : 6.2));
        triggerSlowMo(at, fb?.slowmo);
        triggerHaptic(fb?.haptic, lastReducedMotion);
        addBlastFlash(at, HERO_POS.x, ARENA.fenceY - 24, cssPalette.cyan || '#38f6ff', 175, 380, 1.3);
        showBanner(at, {
          priority: 2,
          duration: 1650,
          color: cssPalette.gold || '#ffd858',
          accent: cssPalette.cyan || '#38f6ff',
          titleEn: 'OVERDRIVE ENGAGED',
          titleZh: '超载狂热启动',
          subEn: '+45% FIRE RATE · +25% SKILL HASTE',
          subZh: '射速 +45% · 技能冷却加速 +25%',
        });
      } else if (type === 'victory' || type === 'defeat' || (type === 'run_end' && (event.outcome === 'victory' || event.outcome === 'defeat'))) {
        const outcome = type === 'run_end' ? event.outcome : type;
        const fb = getFeedback(outcome, lastReducedMotion);
        triggerHitStop(at, fb?.hitstop || 300, true);
        triggerSlowMo(at, fb?.slowmo);
        triggerHaptic(fb?.haptic, lastReducedMotion);
        const isWin = outcome === 'victory';
        showBanner(at, {
          priority: 5,
          duration: 2400,
          color: isWin ? (cssPalette.gold || '#ffb347') : (cssPalette.danger || '#ff3366'),
          accent: isWin ? (cssPalette.emerald || '#2ef296') : '#ff6844',
          titleEn: isWin ? 'SECTOR SECURED!' : 'PERIMETER BREACHED',
          titleZh: isWin ? '防线胜利！' : '城墙失守',
        });
      } else if (type === 'evolution') {
        kickCamera(0, -4.4);
        addBlastFlash(at, HERO_POS.x, 300, '#ffd858', 150, 360, 1.2);
        const evoName = typeof event.name === 'object' ? event.name : null;
        showBanner(at, {
          priority: 3,
          duration: 2200,
          color: '#ffd858',
          accent: '#ff56e4',
          titleEn: 'AWAKENED!',
          titleZh: '终极觉醒!',
          subEn: evoName?.en || (typeof event.name === 'string' ? event.name : String(event.cardId || '')),
          subZh: evoName?.zh || (typeof event.name === 'string' ? event.name : String(event.cardId || '')),
        });
      } else if (type === 'fire_tornado') {
        kickFromWorld(event.x, event.y, 4.2);
        addBlastFlash(at, event.x, event.y, '#ff6a22', 145, 340, 1.2);
        showBanner(at, {
          priority: 2,
          duration: 1800,
          color: '#ff7a28',
          accent: '#ffe064',
          titleEn: 'FIRE TORNADO!',
          titleZh: '烈焰龙卷觉醒!',
        });
      } else if (type === 'reaction') {
        const col = event.reaction === 'catalyst' ? '#ffe84c' : event.reaction === 'shatter' ? '#70f4ff' : '#ff9848';
        kickFromWorld(event.x, event.y, 2.8);
        addBlastFlash(at, event.x, event.y, col, 95, 240, 1.0);
      } else if (type === 'napalm_blast') {
        kickFromWorld(event.x, event.y, 3.6);
        addBlastFlash(at, event.x, event.y, '#ff6824', 125, 300, 1.1);
      } else if (type === 'orbital_beam') {
        kickFromWorld(event.x, event.y, 3.4);
        addBlastFlash(at, event.x, event.y, '#68f2ff', 135, 320, 1.15);
      } else if (type === 'armored_car') {
        kickCamera(0, -2.6);
      } else if (type === 'em_strike') {
        kickFromWorld(event.x, event.y, 2.0);
        addBlastFlash(at, event.x, event.y, '#ffe84c', 90, 220, 0.9);
      } else if (type === 'boss_spawn' || (type === 'boss_enter' && event.warning !== true)) {
        hordeAt = at;
        bossThreatAt = at;
        kickCamera(0, 4.8);
        addBlastFlash(at, event.x ?? HERO_POS.x, event.y ?? 80, '#ff3458', 150, 400, 1.2);
        const info = resolveBossIntroInfo(event);
        if (!bossIntro || (at - bossIntro.at) > (bossIntro.duration || 1500)) {
          showBanner(at, {
            priority: 3,
            duration: 2000,
            color: cssPalette.danger || '#ff3a62',
            accent: cssPalette.gold || '#ffd858',
            titleEn: info.nameEn || 'BOSS AWAKENED',
            titleZh: info.nameZh || '首领降临',
            subEn: 'HIGH-THREAT APEX TARGET',
            subZh: '高危首领侵入防线',
          });
        }
      } else if (type === 'boss_enrage') {
        const fb = getFeedback('boss_enrage', lastReducedMotion);
        kickCamera(0, (fb?.shake || 0.32) * 14);
        triggerHaptic(fb?.haptic, lastReducedMotion);
        addBlastFlash(at, event.x, event.y, '#ff3458', 135, 360, 1.15);
        showBanner(at, {
          priority: 3,
          duration: 1900,
          color: '#ff364c',
          accent: '#ff9638',
          titleEn: 'BOSS ENRAGED!',
          titleZh: '首领狂暴!',
          subEn: 'PHASE 2 OVERCLOCK',
          subZh: '二阶段狂暴加速',
        });
      } else if (type === 'telegraph') {
        const isCharge = event.kind === 'charge';
        const isSurface = event.kind === 'surface';
        showBanner(at, {
          priority: 1,
          compact: true,
          duration: 1100,
          color: '#ff5248',
          accent: '#ffd254',
          titleEn: isCharge ? 'CHARGE INCOMING' : isSurface ? 'SUBTERRANEAN BREACH' : 'BARRAGE LOCK',
          titleZh: isCharge ? '冲锋预警' : isSurface ? '地底突袭预警' : '弹幕齐射预警',
        });
      } else if (type === 'wave_surge') {
        const fb = getFeedback('wave_surge', lastReducedMotion);
        hordeAt = at;
        waveSurgePulseAt = at;
        kickCamera(0, (fb?.shake || 0.20) * 12);
        triggerHaptic(fb?.haptic, lastReducedMotion);
        showBanner(at, {
          priority: 2,
          compact: true,
          duration: 1550,
          color: fb?.edgePulse || cssPalette.danger || '#ff5436',
          accent: cssPalette.gold || '#ffd858',
          titleEn: 'HORDE SURGE!',
          titleZh: '尸潮暴走！AOE清场！',
        });
      } else if (type === 'boss_warning') {
        const fb = getFeedback('boss_warning', lastReducedMotion);
        const introMs = fb?.introMs || 1500;
        hordeAt = at;
        bossThreatAt = at;
        bossIntro = {
          at,
          duration: introMs,
          zoom: fb?.zoom || 0,
          info: resolveBossIntroInfo(event),
        };
        if (fb?.shake > 0) kickCamera(0, fb.shake * 14);
        triggerHaptic(fb?.haptic, lastReducedMotion);
      } else if (type === 'wave_horde' || (type === 'wave_start' && (event.isBossWave || event.isEliteWave))) {
        hordeAt = at;
        if (event.isBossWave) kickCamera(0, 2.8);
      } else if (type === 'corpse_explode') {
        kickFromWorld(event.x, event.y, 2.0);
        addBlastFlash(at, event.x, event.y, '#ff7a28', 80, 210, 0.85);
      }
    }

    // 5+ multi-kill burst inside 140ms window -> tactile presentation hit-stop & punch!
    if (killsInBatch > 0) {
      let burst = 0;
      for (let i = recentKills.length - 1; i >= 0; i--) {
        if (at - recentKills[i] <= 140) burst++;
        else break;
      }
      if (burst >= 5) {
        triggerHitStop(at, 32, false);
        kickCamera(0, -2.6);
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

    // Sleek shield timer strip nested cleanly atop the bottom Wall HP bezel below Hero
    const bw = (ARENA.width - 36) * ratio;
    if (bw > 1) {
      ctx.fillStyle = '#5ef4ff';
      ctx.fillRect(18, 622.8, bw, 1.6);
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

  function paint(ctx, state, ui, now, frameDt, hitStopActive) {
    const reduced = !!(ui.settings && ui.settings.reducedMotion) || !!ui.reducedMotion;
    const selected = normalizeSlot(ui.selectedSlot);
    const showRange = ui.range !== false;
    const rawTime = finite(state?.time) ?? 0;
    if (hitStopActive) {
      if (hitStopFrozenTime == null) hitStopFrozenTime = rawTime;
    } else {
      hitStopFrozenTime = null;
    }
    const time = hitStopActive && hitStopFrozenTime != null
      ? hitStopFrozenTime
      : (!reduced && (state?.phase === 'draft' || now < slowMoUntil) && visualClock > 0 ? visualClock : rawTime);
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

    const rich = isRichCtx(ctx);
    const canBloom = rich && bloom.supported && typeof ctx.drawImage === 'function';
    if (canBloom) bloom.begin();

    const bossActive = hasLiveBoss(state);
    const overdriveActive = Boolean((state.overdrive?.activeTimer || 0) > 0);
    const lighting = getBiomeLighting(state, bossActive);
    const heroRecoil = heroShotAt != null ? cueStrength(heroShotAt, now, reduced ? 65 : 125) : 0;
    const heroMuzzleStr = heroShotAt != null ? cueStrength(heroShotAt, now, reduced ? 70 : 140) : 0;
    const gunElement = String(state.gun?.element || heroShotElem || 'physical').toLowerCase();
    const muzzleColor = ELEMENT_BLOOM[gunElement] || ELEMENT_BLOOM.physical;

    // Track kill-streak count increments for punchy pop-scale bounce
    const curCombo = Number.isFinite(state.combo?.count) ? Math.floor(state.combo.count) : 0;
    if (curCombo > lastComboCount && curCombo >= 5) comboPopAt = now;
    lastComboCount = curCombo;
    const comboPop = comboPopAt != null ? cueStrength(comboPopAt, now, 220) : 0;

    // Partition enemies up front (read-only) so Hero aim, parallax & dynamic light bounce sync to exact frame!
    const enemies = orderedEnemies(state);
    if (state.preview) enemies.unshift(state.preview);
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

    const heroX = finite(state.hero?.x) ?? HERO_POS.x;
    const heroY = finite(state.hero?.y) ?? HERO_POS.y;
    const heroProj = projectPoint(heroX, heroY, 0);
    const heroAnchorX = heroProj.sx;
    // Anchored at sy = 598 (deckHeroY + HERO_ANCHOR_Y_OFFSET): boots plant on deckHeroY (604) cleanly above
    // bottom Wall HP bar (626), while upper torso, helmet (~530) & rifle rise ABOVE parapet (546) & overlap road edge (530)!
    const heroAnchorY = heroProj.sy + HERO_ANCHOR_Y_OFFSET;
    const heroScale = heroProj.scale;
    const basePivot = heroMuzzleOffset(heroAimAngle, 0);
    const heroPivotX = heroAnchorX + basePivot.pivotX * heroScale;
    const heroPivotY = heroAnchorY + basePivot.pivotY * heroScale;

    const manualAim = state.manualAim;
    if (manualAim && manualAim.active === true) {
      hasEverDragged = true;
      if (bossIntro && (now - bossIntro.at) >= 300) {
        bossIntro = null;
      }
    }
    let lockedEnemy = null;
    if (manualAim && manualAim.active === true && finite(manualAim.x) != null && finite(manualAim.y) != null) {
      const mx = manualAim.x;
      const my = manualAim.y;
      let bestDistSq = 34 * 34;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!e || e.dead || e.approaching || e.burrowed || (Number.isFinite(e.hp) && e.hp <= 0)) continue;
        const dx = e.x - mx;
        const dy = e.y - my;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestDistSq) {
          bestDistSq = d2;
          lockedEnemy = e;
        }
      }
    }
    const manualAimLocked = Boolean(lockedEnemy);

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

    const parallax = reduced
      ? { x: 0, y: 0, rampartX: 0, rampartY: 0, skyX: 0, skyY: 0 }
      : cameraParallaxOffset(heroAimAngle, 1);

    // Pixel-exact elevated muzzle synced 1:1 with `defenders.js` `heroMuzzleOffset` at every aim angle, recoil & reload!
    const gunReloadTime = state.gun && Number.isFinite(state.gun.reloadTime) && state.gun.reloadTime > 0 ? state.gun.reloadTime : 1.5;
    const gunReloadTimer = state.gun && Number.isFinite(state.gun.reloadTimer) && state.gun.reloadTimer > 0 ? state.gun.reloadTimer : 0;
    const heroReloadProg = (!reduced && gunReloadTimer > 0) ? clamp(1 - gunReloadTimer / gunReloadTime, 0, 1) : 0;
    const muz = heroMuzzleOffset(heroAimAngle, heroRecoil, heroReloadProg);
    const muzzleSx = heroAnchorX + muz.x * heroScale;
    const muzzleSy = heroAnchorY + muz.y * heroScale;
    const muzzle = { sx: muzzleSx, sy: muzzleSy };

    // Resolve per-enemy hit recoil (2-4.5px knockback + squash-stretch) & crisp 1-frame white flash (strictly read-only!)
    const resolveEnemyHitTransform = (enemy, baseFlash) => {
      const vis = enemy.id != null ? enemyHitVisuals.get(String(enemy.id)) : null;
      const simFlash = Number.isFinite(enemy.hitFlashTimer) && enemy.hitFlashTimer > 0
        ? clamp(enemy.hitFlashTimer / 0.06, 0, 1)
        : 0;
      const simRecoil = Number.isFinite(enemy.hitRecoil) && enemy.hitRecoil > 0
        ? clamp(enemy.hitRecoil, 0, 1)
        : 0;
      const whiteFlash = Math.max(simFlash, vis ? vis.flash : 0);
      const recoilAmt = reduced ? 0 : Math.max(simRecoil, vis ? vis.recoil : 0);
      const peakKb = vis ? vis.peakKb : 2.5;
      const peakSquash = vis ? vis.peakSquash : 0.14;
      return {
        flash: Math.max(baseFlash, whiteFlash),
        whiteFlash,
        recoilAmt,
        peakKb,
        peakSquash,
      };
    };

    // Directional damped-spring camera impulse + smooth zoom (skipped cleanly under reducedMotion or !rich!)
    const shakeX = reduced ? 0 : camX;
    const shakeY = reduced ? 0 : camY;
    const activeZoom = (rich && !reduced && camZoom > 1.0005 && typeof ctx.scale === 'function') ? camZoom : 1;
    const didCamTransform = Boolean(
      (Math.abs(shakeX) > 0.04 || Math.abs(shakeY) > 0.04 || activeZoom > 1.0005)
      && typeof ctx.translate === 'function'
    );
    if (didCamTransform) {
      ctx.save();
      if (activeZoom > 1.0005) {
        const pivX = CAMERA_3D.vanishX;
        const pivY = camZoomPivotY;
        ctx.translate(pivX, pivY);
        ctx.scale(activeZoom, activeZoom);
        ctx.translate(-pivX, -pivY);
      }
      if (Math.abs(shakeX) > 0.04 || Math.abs(shakeY) > 0.04) {
        ctx.translate(shakeX, shakeY);
      }
    }

    const fenceFlash = cueStrength(fenceAt, now, reduced ? 100 : 200);
    const aegisFlash = wallImmuneAt != null ? cueStrength(wallImmuneAt, now, reduced ? 120 : 240) : 0;

    try {
      const worldOpts = {
        time: visualTime,
        reducedMotion: reduced,
        lighting,
        hasBoss: bossActive,
        muzzleFlash: heroMuzzleStr,
        parallax,
      };

      // 1. World Sky, Painterly fBm Clouds, Mega-City Horizon & Textured Wet Boulevard
      isolate(ctx, () => worldRender.drawWorld(ctx, state, worldOpts));

      // 2. Ground Hazards, Projected Legacy Clouds, Armored Vehicles & Street Decals (BENEATH zombies!)
      const clouds = Array.isArray(state.clouds) ? state.clouds : [];
      const cloudStart = Math.max(0, clouds.length - MAX_CLOUDS);
      for (let i = cloudStart; i < clouds.length; i++) {
        if (clouds[i]) drawCloud(ctx, clouds[i], i, visualTime, reduced);
      }
      if (Array.isArray(state.hazards) && state.hazards.length) {
        isolate(ctx, () => drawHazardsGround(ctx, state.hazards, visualTime, reduced));
      }
      if (typeof effects.drawGroundDecals === 'function') {
        isolate(ctx, () => effects.drawGroundDecals(ctx, { reducedMotion: reduced, lang }));
      }
      drawSweepers(ctx, state, visualTime, reduced);

      // 3. Dynamic Gunfire & Explosion Wet-Road Specular Reflection Bounce
      drawStreetDynamicBounce(ctx, lighting, {
        time: visualTime,
        reduced,
        muzzleStr: heroMuzzleStr,
        muzzleSx,
        muzzleColor,
        aimAngle: heroAimAngle,
        blastFlashes,
        now,
      });

      // 4. Perspective Ground Range Wash (clipped cleanly to boulevard road polygon!)
      if (showRange) drawRange(ctx, state, selected, false, warned, rangeCache);

      // 5. Ground Enemies Layer (back-to-front, with nonlinear scale, aerial fog, hit recoil & 1-frame white flash)
      for (let i = 0; i < groundEntries.length; i++) {
        const { enemy, anchor } = groundEntries[i];
        const hitFx = resolveEnemyHitTransform(enemy, enemyFlash(enemy, hits, now, flashSpan));
        const enemyOpts = {
          time: visualTime,
          scale: anchor.scale,
          depth: anchor.depth,
          fog: anchor.fog,
          fogColor: lighting.fogColor,
          rimColor: lighting.rimColor,
          keyLight: lighting.keyLight,
          flash: hitFx.flash,
          stepScale: anchor.stepScale,
          recoil: hitFx.recoilAmt,
          enemyCount: enemies.length,
          reducedMotion: reduced,
        };
        isolate(ctx, () => {
          if (enemy.phased === true) ctx.globalAlpha = 0.42;
          if (enemy.approaching) ctx.globalAlpha = enemy.pose.visible;
          if (!enemy.pose && rich && !reduced && hitFx.recoilAmt > 0.01 && typeof ctx.translate === 'function' && typeof ctx.scale === 'function') {
            const kbPx = hitFx.recoilAmt * hitFx.peakKb * anchor.scale;
            const sq = hitFx.recoilAmt * hitFx.peakSquash;
            ctx.translate(anchor.x, anchor.y - kbPx);
            ctx.scale(1 + sq * 0.52, 1 - sq * 0.40);
            ctx.translate(-anchor.x, -anchor.y);
          }
          drawEnemy(ctx, enemy, anchor.x, anchor.y, enemyOpts);
          if (hitFx.whiteFlash > 0.20) drawEnemyHitWhiteFlash(ctx, anchor, hitFx.whiteFlash);
          if (enemy.phased === true) ctx.globalAlpha = 1;
        });
        if (!enemy.dead && !enemy.burrowed) {
          drawEnemyStatusOverlays(ctx, enemy, anchor.x, anchor.y, enemyOpts);
          if (enemy.wardShield > 0) drawWardBubble(ctx, enemy, anchor);
          if (enemy.leapTimer > 0) drawLeapMark(ctx, enemy, anchor);
          if (enemy.chargeGap > 0 || enemy.chargeTimer > 0) drawChargeMark(ctx, enemy, anchor);
        }
      }

      // 6. Air Enemy Ground Shadows (projected flat onto wet boulevard below airborne threats)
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

      // 7. Elevated Air Enemies Layer (altitude `wz` already applied via projectPoint!)
      for (let i = 0; i < airEntries.length; i++) {
        const { enemy, anchor } = airEntries[i];
        const hitFx = resolveEnemyHitTransform(enemy, enemyFlash(enemy, hits, now, flashSpan));
        const airOpts = {
          time: visualTime,
          scale: anchor.scale,
          depth: anchor.depth,
          fog: anchor.fog,
          fogColor: lighting.fogColor,
          rimColor: lighting.rimColor,
          keyLight: lighting.keyLight,
          flash: hitFx.flash,
          stepScale: anchor.stepScale,
          recoil: hitFx.recoilAmt,
          enemyCount: enemies.length,
          reducedMotion: reduced,
          skipShadow: true,
          altitudeApplied: true,
          skipAltitude: true,
        };
        isolate(ctx, () => {
          if (!enemy.pose && rich && !reduced && hitFx.recoilAmt > 0.01 && typeof ctx.translate === 'function' && typeof ctx.scale === 'function') {
            const kbPx = hitFx.recoilAmt * hitFx.peakKb * anchor.scale;
            const sq = hitFx.recoilAmt * hitFx.peakSquash;
            ctx.translate(anchor.x, anchor.y - kbPx);
            ctx.scale(1 + sq * 0.52, 1 - sq * 0.40);
            ctx.translate(-anchor.x, -anchor.y);
          }
          if (enemy.approaching) ctx.globalAlpha = enemy.pose.visible;
          drawEnemy(ctx, enemy, anchor.x, anchor.y, airOpts);
          if (hitFx.whiteFlash > 0.20) drawEnemyHitWhiteFlash(ctx, anchor, hitFx.whiteFlash);
        });
        if (!enemy.dead) {
          drawEnemyStatusOverlays(ctx, enemy, anchor.x, anchor.y, airOpts);
        }
      }

      // 8. ELEVATED RAMPART PARAPET & COMMAND DECK FOREGROUND
      isolate(ctx, () => {
        if (typeof worldRender.drawRampartForeground === 'function') {
          worldRender.drawRampartForeground(ctx, state, worldOpts);
        } else {
          drawFallbackRampartForeground(ctx, state, worldOpts);
        }
      });

      // 9. Concrete Rampart Lip & Command Deck Dynamic Gunfire/Explosion Light Bounce
      drawParapetLipBounce(ctx, lighting, {
        muzzleStr: heroMuzzleStr,
        muzzleSx,
        muzzleColor,
        blastFlashes,
        now,
      });

      // 10. 3D Downward Manual Aim Laser Sight (+15% CRIT Reticle Tag) & Elevated Rampart Defenders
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
          locked: manualAimLocked,
          lang,
        };
        isolate(ctx, () => {
          drawManualAim(ctx, muzzleSx, muzzleSy, projectedAim, state.gun?.element || 'physical', visualTime, reduced, {
            locked: manualAimLocked,
            lang,
          });
          drawManualAimCritTag(ctx, aimP, manualAimLocked, lang, cssPalette);
        });
      }

      const liveGunStats = state?.gun ? (() => { try { return getGunStats(state); } catch { return null; } })() : null;
      const gatlingVis = computeGatlingVisualParams({
        volleyCount: liveGunStats?.volleyCount,
        burstCount: liveGunStats?.burstCount,
        fireInterval: liveGunStats?.fireInterval,
        overdriveActive,
        gun: state.gun,
        upgrades: state.upgrades,
        metaStats: state.metaStats,
      });
      const isFiringGatling = !ui.isMenuBackdrop && (
        heroMuzzleStr > 0.05
        || (state?.gun?.burstQueue || 0) > 0
        || (recentlyShot && !(gunReloadTimer > 0))
      );
      if (reduced) {
        gatlingSpinVel = 0;
      } else {
        const idleSpin = ui.isMenuBackdrop ? 1.15 : (gunReloadTimer > 0 ? 0.45 : 1.0);
        const goalSpin = isFiringGatling ? gatlingVis.targetSpinRate : idleSpin;
        const rate = isFiringGatling ? 12.0 : 2.8;
        gatlingSpinVel += (goalSpin - gatlingSpinVel) * clamp(frameDt * rate, 0, 1);
        gatlingBarrelAngle = (gatlingBarrelAngle + gatlingSpinVel * frameDt) % (Math.PI * 2);
      }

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
        const anchorY = isHero ? proj.sy + HERO_ANCHOR_Y_OFFSET : proj.sy + Math.round(size.height * 0.40 * proj.scale);
        const flash = unitFlash(unit.id, shots, now, flashSpan);
        isolate(ctx, () => drawDefender(ctx, unit, anchorX, anchorY, {
          time: visualTime,
          scale: proj.scale,
          flash,
          reducedMotion: reduced,
          lang,
          overdriveActive: isHero && overdriveActive,
          aimAngle: isHero ? heroAimAngle : -Math.PI / 2,
          recoil: isHero ? heroRecoil : 0,
          gun: isHero ? state.gun : null,
          metaStats: isHero ? state.metaStats : null,
          volleyCount: isHero ? gatlingVis.volleyCount : 1,
          burstCount: isHero ? gatlingVis.burstCount : 1,
          fireInterval: isHero ? gatlingVis.fireInterval : 0.36,
          barrelAngle: isHero ? gatlingBarrelAngle : 0,
          spinSpeed: isHero ? gatlingSpinVel : 0,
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
          lang,
          overdriveActive,
          aimAngle: heroAimAngle,
          recoil: heroRecoil,
          gun: state.gun,
          metaStats: state.metaStats,
          volleyCount: gatlingVis.volleyCount,
          burstCount: gatlingVis.burstCount,
          fireInterval: gatlingVis.fireInterval,
          barrelAngle: gatlingBarrelAngle,
          spinSpeed: gatlingSpinVel,
          learnedSkills: state.learnedSkills,
          upgrades: state.upgrades,
          lighting,
          rimColor: lighting.rimColor,
          keyLight: lighting.keyLight,
        }));
      }

      // Hero silhouette dynamic muzzle air-scatter spark
      drawHeroMuzzleBounce(ctx, {
        muzzleStr: heroMuzzleStr,
        muzzleSx,
        muzzleSy,
        muzzleColor,
        heroPivotX,
        heroPivotY,
        heroScale,
      });

      // 11. 3D Ballistic Projectiles (descending smoothly from elevated rampart muzzle down to targets!)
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
      const bloomBudget = { left: 32 };
      for (let i = 0; i < visibleShots.length; i++) {
        const projectile = visibleShots[i];
        if (projectile.targetId != null) targeted[projectile.targetId] = true;
        drawProjectile(
          ctx,
          projectile,
          projectile.targetId != null ? enemiesById[projectile.targetId] : null,
          muzzle,
          visualTime,
          reduced,
          canBloom ? bloom : null,
          bloomBudget,
          overdriveActive
        );
      }

      // 12. Overhead Hazards & Super-Weapon Beams (Ray, Wave, Guided Laser, Cyclones, Drones, Airstrikes)
      if (Array.isArray(state.hazards) && state.hazards.length) {
        isolate(ctx, () => drawHazardsOverhead(ctx, state.hazards, visualTime, reduced));
      }
      drawBeams(ctx, state, visualTime, reduced);

      // 13. Perspective Range Ring Stroke Overlay (clipped to boulevard road polygon!)
      if (showRange) drawRange(ctx, state, selected, true, warned, rangeCache);

      // 14. Transient Run Effects (`run.effects`) + Quarter-Res Real-Time Emissive Optical Bloom Composite
      if (Array.isArray(state.effects) && state.effects.length) {
        isolate(ctx, () => drawRunEffects(ctx, state.effects, visualTime, reduced));
      }

      const allEntries = [...groundEntries, ...airEntries];

      if (canBloom) {
        emitSceneBloom(bloom, state, lighting, {
          time: visualTime,
          reduced,
          parallax,
          muzzleStr: heroMuzzleStr,
          muzzleSx,
          muzzleSy,
          muzzleColor,
          heroAnchorX,
          heroAnchorY,
          manualAim,
          manualAimLocked,
          overdriveActive,
          allEntries,
          blastFlashes,
          now,
          fenceFlash,
          aegisFlash,
        });
        const bloomPower = clamp(0.56 + (lighting.exposure - 1) * 0.8 + heroMuzzleStr * 0.04, 0.52, 0.70);
        bloom.composite(ctx, reduced ? bloomPower * 0.70 : bloomPower);
        if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'low';
      }

      // 15. Sleek Filmic Diegetic Enemy HP Bars (hidden on undamaged fodder; decluttered in 80-120 massive hordes!)
      const crowdedHorde = allEntries.length > 24;
      const massiveHorde = allEntries.length > 55;
      let fodderHpBudget = massiveHorde ? 6 : crowdedHorde ? 10 : 999;
      const placed = [];
      for (let i = allEntries.length - 1; i >= 0; i--) {
        const { enemy, anchor } = allEntries[i];
        if (enemy.dead || enemy.burrowed || enemy.approaching) continue;
        const cue = enemyCueLayout(enemy, anchor);
        const fresh = enemyFlash(enemy, hits, now, flashSpan) > 0.4;
        const maxHp = Number.isFinite(enemy.maxHp) && enemy.maxHp > 0 ? enemy.maxHp : null;
        const undamaged = maxHp != null && Number.isFinite(enemy.hp) && enemy.hp >= maxHp;
        const hasWard = Number.isFinite(enemy.wardShield) && enemy.wardShield > 0;
        const isPriority = cue.isBoss || cue.isElite || hasWard || enemy.frontierPriority;
        const wantsHpBar = !undamaged || isPriority;
        const showHpBar = wantsHpBar && (isPriority || fodderHpBudget > 0);
        if (cue.isBoss || enemy.frontierPriority) {
          reserveThreat(placed,anchor.x,cue.barY-6,anchor.y+3,cue.barW,cue.isBoss);
        }
        if (showHpBar) {
          if (!isPriority) fodderHpBudget--;
          const low = maxHp != null && Number.isFinite(enemy.hp) && enemy.hp / maxHp <= 0.28;
          const emphasize = fresh || (!reduced && low && Math.floor(visualTime * 6) % 2 === 0);
          drawHpBar(ctx, cue.barX, cue.barY, cue.barW, enemy.hp, enemy.maxHp, emphasize, cue.isBoss, cue.isElite, cue.uiScale);
        }
        if (showHpBar && Number.isFinite(enemy.hp) && (fresh || targeted[enemy.id] === true)) {
          drawTargetMark(ctx, cue.barX, cue.barY, cue.barW, cue.isBoss, cue.uiScale, visualTime, reduced);
        }
        if (enemy.frontier || enemy.frontierPriority) {
          drawLeaderGauge(ctx, enemy, anchor.x, cue.barY + (cue.isBoss ? 7 : 5), cue.barW, state.time, reduced);
        }
        if (crowdedHorde && !isPriority && !showHpBar) continue;
        const maxStatuses = (cue.isBoss || cue.isElite) ? 5 : massiveHorde ? 1 : crowdedHorde ? 2 : 5;
        drawStatuses(ctx, enemy, anchor.x, cue.statusY, cue.uiScale, maxStatuses);
      }

      // 16. Holographic Wall Shield Dome & Aegis Deflection Flash (3D world space)
      drawSurgeOverlay(ctx, state, visualTime, reduced);
      if (aegisFlash > 0 && rich) {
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

      // 17. Crimson Horizon Pulse on Boss / Elite Wave Warning
      const hordeStr = hordeAt != null ? cueStrength(hordeAt, now, reduced ? 500 : 1500) : 0;
      if (hordeStr > 0 && rich) {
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

      // 18. Crisp Combat Particles, Floating Damage Numbers, Point-Blank/Far-Falloff & Text Popups
      isolate(ctx, () => effects.draw(ctx, { reducedMotion: reduced, lang, placed }));
      isolate(ctx, () => drawRangeDamagePopups(ctx, rangePopups, state.popups, reduced, lang, placed));

      // 19. 3-Plane Depth Atmospheric Weather + Filmic Contrast & Overdrive Grade Shift
      drawMultiPlaneWeather(ctx, lighting, {
        time: visualTime,
        reduced,
        parallax,
        muzzleStr: heroMuzzleStr,
        muzzleSx,
        muzzleSy,
        muzzleColor,
      });
      drawFilmicFinishingPass(ctx, lighting, {
        blastFlashes,
        now,
        reduced,
        hitStopFlash: hitStopActive ? 1 : 0,
      });
      drawOverdriveGradeShift(ctx, overdriveActive, visualTime, reduced, cssPalette);

      // 20. Overdrive Fever Perimeter Speed-Lines & Rampart Power-Surge Aura
      drawOverdriveAura(ctx, state, lighting, visualTime, reduced);
    } finally {
      if (didCamTransform) ctx.restore();
    }

    // 21. Stabilized Screen-Space Bottom Wall HP Bar (with 300ms white ghost bar), Vignettes & Choreographed Banners!
    if (ui.isMenuBackdrop) return;
    const wallRatio = (state.fence && Number.isFinite(state.fence.maxHp) && state.fence.maxHp > 0 && Number.isFinite(state.fence.hp))
      ? clamp(state.fence.hp / state.fence.maxHp, 0, 1)
      : 1;
    drawLowWallVignette(ctx, wallRatio, visualTime, reduced, cssPalette);
    drawWaveSurgeEdgePulse(ctx, waveSurgePulseAt, now, reduced, cssPalette);
    drawLevelUpXpFlash(ctx, levelUpFlashAt, now, reduced, cssPalette);
    drawFence(ctx, state, visualTime, fenceFlash, reduced, wallGhostRatio, cssPalette);
    drawWaveClearPulse(ctx, waveClearAt, now, reduced);
    drawBossThreatFrame(ctx, bossThreatAt, now, reduced);
    drawBossIntroOverlay(ctx, bossIntro, now, reduced, lang, cssPalette);
    drawKillStreakHud(ctx, state, comboPop, visualTime, reduced, lang);
    if (state.phase !== 'draft') {
      drawAwakeningBanner(ctx, activeBanner, now, reduced, lang);
    }
    if (!hasEverDragged && !(manualAim && manualAim.active === true)) {
      drawFirstDragTutorialCue(ctx, state, visualTime, reduced, lang, cssPalette);
    }
  }

  function draw(state, ui) {
    if (destroyed) return;
    const viewUi = ui && typeof ui === 'object' ? ui : {};
    const reduced = !!(viewUi.settings && viewUi.settings.reducedMotion) || !!viewUi.reducedMotion;
    state = sampleActors(state, reduced);
    lastReducedMotion = reduced;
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
    if (hordeAt != null && now - hordeAt > 1500) hordeAt = null;
    if (waveClearAt != null && now - waveClearAt > 1200) waveClearAt = null;
    if (waveSurgePulseAt != null && now - waveSurgePulseAt > 950) waveSurgePulseAt = null;
    if (levelUpFlashAt != null && now - levelUpFlashAt > 620) levelUpFlashAt = null;
    if (bossThreatAt != null && now - bossThreatAt > 1600) bossThreatAt = null;
    if (bossIntro && now - bossIntro.at > (bossIntro.duration || 1500)) bossIntro = null;
    if (comboPopAt != null && now - comboPopAt > 240) comboPopAt = null;
    if (activeBanner && now - activeBanner.at > activeBanner.duration) activeBanner = null;
    if (slowMoUntil > 0 && now >= slowMoUntil) {
      slowMoUntil = 0;
      slowMoScale = 1;
    }
    if (punchZoomUntil > 0 && now >= punchZoomUntil) {
      punchZoomUntil = 0;
      punchZoomAmt = 0;
    }
    while (recentKills.length > 0 && now - recentKills[0] > 300) recentKills.shift();

    // Decay per-enemy 1-frame white hit flash & visual knockback/squash recoil smoothly
    if (enemyHitVisuals.size > 0) {
      const flashDecay = frameDt / 0.06;
      const recoilDecay = Math.exp(-13 * frameDt);
      for (const [eid, vis] of enemyHitVisuals) {
        vis.flash = Math.max(0, vis.flash - flashDecay);
        vis.recoil *= recoilDecay;
        if (vis.flash <= 0.01 && vis.recoil <= 0.01) enemyHitVisuals.delete(eid);
      }
    }

    // Advance 2D damped-spring camera recoil (strictly zeroed under reducedMotion!)
    if (reduced) {
      camX = 0;
      camY = 0;
      camVx = 0;
      camVy = 0;
    } else if (camX !== 0 || camY !== 0 || camVx !== 0 || camVy !== 0) {
      const subDt = Math.min(frameDt, 0.05) * 0.5;
      for (let s = 0; s < 2; s++) {
        const ax = -340 * camX - 26 * camVx;
        const ay = -340 * camY - 26 * camVy;
        camVx += ax * subDt;
        camVy += ay * subDt;
        camX = clamp(camX + camVx * subDt, -9, 9);
        camY = clamp(camY + camVy * subDt, -9, 9);
      }
      if (Math.abs(camX) < 0.04 && Math.abs(camVx) < 0.25) { camX = 0; camVx = 0; }
      if (Math.abs(camY) < 0.04 && Math.abs(camVy) < 0.25) { camY = 0; camVy = 0; }
    }

    const stateOverdrive = Boolean((state?.overdrive?.activeTimer || 0) > 0);
    if (state && seenRun && state.runId !== runId) {
      effects.clear();
      resetCues();
      lastSim = finite(state.time);
      effects.setOverdrive?.(stateOverdrive);
      if (pending.length) {
        const batch = pending.slice();
        ingestForEffects(batch);
        remember(batch);
      }
    } else {
      effects.setOverdrive?.(stateOverdrive);
    }
    if (state) {
      seenRun = true;
      runId = state.runId;
      // Update 300ms delayed white trailing damage ghost bar & <30% low-wall one-shot haptic
      if (state.fence && Number.isFinite(state.fence.maxHp) && state.fence.maxHp > 0 && Number.isFinite(state.fence.hp)) {
        const curRatio = clamp(state.fence.hp / state.fence.maxHp, 0, 1);
        if (wallGhostRatio == null || curRatio >= wallGhostRatio) {
          wallGhostRatio = curRatio;
        } else if (lastWallRatio != null && curRatio < lastWallRatio - 1e-4) {
          const delayMs = getFeedback('fence_hit', false)?.ghostDelayMs || 300;
          wallGhostHoldUntil = Math.max(wallGhostHoldUntil, now + delayMs);
        }
        if (wallGhostRatio > curRatio && now >= wallGhostHoldUntil) {
          const drainRate = reduced ? 2.4 : 0.92;
          wallGhostRatio = Math.max(curRatio, wallGhostRatio - frameDt * drainRate);
        }
        if (curRatio < 0.30) {
          if (!lowWallHapticFired && lastWallRatio != null && lastWallRatio >= 0.30) {
            triggerHaptic(getFeedback('fence_low', reduced)?.haptic, reduced);
            lowWallHapticFired = true;
          }
        } else if (curRatio >= 0.36) {
          lowWallHapticFired = false;
        }
        lastWallRatio = curRatio;
      }

      // Track per-run wave transitions during active play for 1.2s holographic wave-clear celebration
      const curWave = Number.isFinite(state.wave?.current) ? Math.floor(state.wave.current) : 0;
      const isActivePlay = state.phase === 'playing' || state.phase == null;
      if (isActivePlay && curWave >= 1) {
        if (lastWaveNum >= 1 && curWave > lastWaveNum && !state.preview && !state.wave?.bossSpawned) {
          const prev = lastWaveNum;
          waveClearAt = now;
          const wcFb = getFeedback('wave_clear', reduced);
          if (wcFb?.shake > 0) kickCamera(0, -wcFb.shake * 14);
          showBanner(now, {
            priority: 1,
            compact: true,
            isWaveClear: true,
            duration: 1200,
            color: cssPalette.cyan || '#42f6ff',
            accent: cssPalette.gold || '#ffe066',
            titleEn: `WAVE ${prev} CLEARED!`,
            titleZh: `第 ${prev} 波肃清!`,
          });
        }
        lastWaveNum = curWave;
      }
    }
    pending = [];

    // Smooth visual camera zoom: 7% Boss Intro push, 5% Overdrive zoom, 6% Boss Kill punch (zeroed on reducedMotion!)
    if (reduced) {
      camZoom = 1;
      camZoomPivotY = 320;
    } else {
      let targetZoom = 1;
      let targetPivotY = 320;
      if (bossIntro) {
        const dur = bossIntro.duration || 1500;
        const frac = clamp((now - bossIntro.at) / dur, 0, 1);
        const env = frac < 0.22
          ? MOTION.ease.outExpo(frac / 0.22)
          : frac > 0.78
            ? clamp((1 - frac) / 0.22, 0, 1)
            : 1;
        const z = bossIntro.zoom || 0.07;
        if (1 + z * env > targetZoom) {
          targetZoom = 1 + z * env;
          targetPivotY = 195;
        }
      }
      if (stateOverdrive) {
        const odZoom = getFeedback('overdrive_activate', false)?.zoom || 0.05;
        if (1 + odZoom > targetZoom) {
          targetZoom = 1 + odZoom;
          targetPivotY = 360;
        }
      }
      if (punchZoomUntil > now && punchZoomAmt > 0) {
        const frac = clamp((punchZoomUntil - now) / 720, 0, 1);
        const z = punchZoomAmt * frac;
        if (1 + z > targetZoom) {
          targetZoom = 1 + z;
          targetPivotY = 270;
        }
      }
      const zoomLerp = clamp(frameDt * 7.5, 0.08, 0.42);
      camZoom += (targetZoom - camZoom) * zoomLerp;
      camZoomPivotY += (targetPivotY - camZoomPivotY) * zoomLerp;
      if (Math.abs(camZoom - 1) < 0.0004 && targetZoom === 1) camZoom = 1;
    }

    const hitStopActive = !reduced && now < hitStopUntil;
    const isDraftPhase = state?.phase === 'draft';
    const visualScale = reduced
      ? 1
      : isDraftPhase
        ? 0.1
        : (now < slowMoUntil ? slowMoScale : 1);
    const simDt = presentationDt(state);
    if (!hitStopActive) {
      const fxDt = simDt > 0 ? simDt * visualScale : (isDraftPhase && !reduced ? frameDt * 0.1 : 0);
      if (fxDt > 0) {
        effects.update(fxDt);
        updateRangePopups(fxDt);
      }
      if (isDraftPhase || now < slowMoUntil) {
        if (visualClock <= 0 && Number.isFinite(state?.time)) visualClock = state.time;
        visualClock += frameDt * visualScale;
      } else if (Number.isFinite(state?.time)) {
        visualClock = state.time;
      }
    }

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
    paint(display, state, viewUi, now, frameDt, hitStopActive);
    display.restore();
  }

  function ingestEvents(events, opts) {
    if (destroyed) return;
    if (opts && typeof opts.reducedMotion === 'boolean') {
      lastReducedMotion = opts.reducedMotion;
    }
    const batch = normalizeBatch(events);
    if (!batch.length) return;
    for (let i = 0; i < batch.length; i++) pending.push(batch[i]);
    if (pending.length > MAX_BATCH) pending.splice(0, pending.length - MAX_BATCH);
    ingestForEffects(batch);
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
