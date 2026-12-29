/**
 * Fencefall — Unified AAA WebGL 2 Battle Renderer (`WebGL2BattleRenderer`)
 * & Aligned Retina 2D Tactical HUD Overlay (Zero-Dependency Pure ESM).
 *
 * Orchestrates the complete Cyberpunk 2077 × GTA 6 real-time 3D WebGL 2 PBR pipeline:
 *   1. `context.js`      — Hardware WebGL 2 context, RGBA16F/RGBA8 HDR probe, adaptive Retina DPR
 *   2. `math3d.js`       — Pixel-exact 3D pinhole camera synced to `CAMERA_3D` (<0.0001px)
 *   3. `textures-pbr.js` — 512x512 procedural biome PBR surfaces + HD-2.5D Actor PBR Atlas Cache
 *   4. `vfx3d.js`        — 48-Dynamic-Point-Light collector, 3,200+ GPU particles, instanced 3D
 *                          bullets/tracers, orbital beams, lightning, cyclones, vehicles, laser
 *   5. `world3d.js`      — Sky dome, 48-light wet asphalt PBR road + planar puddle reflections,
 *                          3D extruded flanking megacity + overpass viaduct, elevated rampart + fire moat
 *   6. `actors3d.js`     — GPU-instanced 250+ PBR zombies/bosses, contact shadows & foreground Hero
 *   7. `postprocess.js`  — 4-Level Dual-Kawase optical bloom, ACES Filmic tone map, dynamic CA, grade
 *   8. Retina 2D Overlay — Crisp combat damage popups (`pointBlank` / `farFalloff`), diegetic HP bars,
 *                          status chips, kill-streak combo counter, Horde Surge / Wave / Boss banners,
 *                          and the v8 Bottom Wall HP Bar BELOW the Hero (`y = 626`).
 *
 * Clean Fallback Guarantee:
 *   Returns `null` cleanly if WebGL 2 is unavailable (Node.js headless tests, legacy browsers,
 *   broken drivers, or shader/FBO failure) so `boot.js` seamlessly falls back to Canvas2D.
 */

import {
  ARENA,
  HERO_POS,
  clamp,
  formatCompactNumber,
  hitSlot as hitSlotAt,
  slotGeometry,
} from '../../shared.js';
import {
  CAMERA_3D,
  projectPoint,
  unprojectScreen,
  getBiomeLighting,
  rgba,
} from '../camera3d.js';
import {
  enemySize,
  enemyAltitude,
  isAirEnemy,
  getEnemyStatusValue,
} from '../enemies.js';
import { HERO_ANCHOR_Y_OFFSET, heroMuzzleOffset, computeGatlingVisualParams } from '../defenders.js';
import { getGunStats } from '../../systems/hero.js';
import { getUnitStats } from '../../data/towers.js';

import {
  createGLContext,
  resizeCanvasAdaptive,
  recordFrameTime,
  getDynamicQuality,
} from './context.js';
import {
  buildBattleCamera3D,
  worldTo3DInto,
  mat4Multiply,
  mat4Invert,
} from './math3d.js';
import {
  createBiomePBRCache,
  createActorAtlasCache,
} from './textures-pbr.js';
import { createPostProcessor, TONE_MAP_MODES } from './postprocess.js';
import {
  MENU_CAMERA_MODES,
  MENU_CAMERA_PRESETS,
  isValidMenuCameraMode,
  createMenuCameraController,
  applyCameraRigToCamera3D,
} from './camera.js';
import {
  OKABE_ITO_ELEMENT_PALETTE,
  OKABE_ITO_RARITY_PALETTE,
  setColorblindMode,
  isColorblindMode,
  getElementHudMap,
  getRarityColor,
  getActivePalette,
} from './palette-cvd.js';
import {
  createWorld3D,
  computeWetAsphaltParams,
  BASTION_ATMOSPHERE_NORTH_STAR,
} from './world3d.js';
import { createActors3D, computeHero3DAnchors } from './actors3d.js';
import { createActorSampler } from '../actor-motion.js';
import { admitFeedback, drawLeaderGauge, overlaySize, placeNumber, reserveThreat } from '../combat-labels.js';
import { createEnvironmentCache } from './environment.js';
import { createLightCollector, collectDynamicLights, createVfx3D } from './vfx3d.js';
import { getFeedback } from '../../feedback-table.js';
import { MOTION, readCssPalette, triggerHaptic } from '../../motion.js';
import { t as translate } from '../../i18n.js';

const MAX_FLASHES = 20;
const MAX_HITS = 72;
const MAX_SHOTS = 40;
const MAX_POPUPS = 76;
const MAX_XP_ORBS = 48;
const XP_TARGET_SX = 180;
const XP_TARGET_SY = 56;
const DMG_AGG_WINDOW_MS = 160;
const CUE_MS = 240;
const FLASH_MS = 150;
const STATUS_KEYS = ['freeze', 'paralyze', 'stun', 'burn', 'vulnerable', 'frostbite', 'poison', 'slow', 'brittle'];
const STATUS_RANK = { freeze: 0, paralyze: 1, stun: 2, burn: 3, vulnerable: 4, frostbite: 5, poison: 6, slow: 7, brittle: 8 };

const POPUP_STYLES = Object.freeze({
  immune: { en: 'IMMUNE', zh: '免疫', color: '#d0dce6', scale: 1.0, life: 0.72 },
  instakill: { en: 'INSTAKILL!', zh: '秒杀!', color: '#ff2e52', scale: 1.48, life: 0.92, crit: true },
  teleport: { en: 'WARP', zh: '传送', color: '#d678ff', scale: 1.12, life: 0.78 },
  frozen: { en: 'FROZEN', zh: '冻结', color: '#82f2ff', scale: 1.05, life: 0.70 },
  paralyze: { en: 'SHOCK', zh: '麻痹', color: '#ffe854', scale: 1.05, life: 0.70 },
  shield_break: { en: 'BREAK!', zh: '破盾!', color: '#6eeaff', scale: 1.24, life: 0.80, crit: true },
  resist: { en: 'RESIST', zh: '抵抗', color: '#9ca8b4', scale: 0.88, life: 0.62 },
  weak: { en: 'WEAK!', zh: '弱点!', color: '#ffbf38', scale: 1.12, life: 0.68 },
  heal: { en: 'HEAL', zh: '治疗', color: '#6ef29e', scale: 0.96, life: 0.66 },
  wall_immune: { en: 'BLOCK', zh: '防线免疫', color: '#84f4ff', scale: 1.18, life: 0.78 },
  deflect: { en: 'DEFLECT!', zh: '偏折!', color: '#ffd45c', scale: 1.16, life: 0.76 },
  enrage: { en: 'ENRAGE!', zh: '狂暴!', color: '#ff4232', scale: 1.32, life: 0.86, crit: true },
  reaction_steam: { en: 'THERMAL SHOCK!', zh: '热冲击!', color: '#7cf4ff', scale: 1.32, life: 0.92, crit: true },
  reaction_catalyst: { en: 'OVERLOAD!', zh: '超载!', color: '#ffe84d', scale: 1.34, life: 0.92, crit: true },
  reaction_shatter: { en: 'SHATTER!', zh: '碎冰!', color: '#98f6ff', scale: 1.34, life: 0.92, crit: true },
  overdrive_start: { en: 'OVERDRIVE!', zh: '超载狂热!', color: '#5cf4ff', scale: 1.48, life: 1.10, crit: true },
  overdrive_ready: { en: 'OVERDRIVE READY', zh: '超载就绪', color: '#ffe45c', scale: 1.14, life: 0.85 },
  fire_tornado: { en: 'FIRE TORNADO!', zh: '火焰龙卷!', color: '#ff8028', scale: 1.40, life: 1.05, crit: true },
  evolution: { en: 'AWAKENED!', zh: '觉醒!', color: '#ffe44d', scale: 1.52, life: 1.20, crit: true },
});

const ELEM_TEXT_COL = Object.freeze({
  physical: '#f8fafc',
  bolt: '#ffe88a',
  fire: '#ff7e36',
  burn: '#ff7e36',
  ice: '#7ef2ff',
  frost: '#7ef2ff',
  electric: '#ffe85c',
  lightning: '#ffe85c',
  wind: '#6effbe',
  energy: '#e27cff',
  poison: '#8eff58',
});

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function nowMs() {
  const perf = globalThis.performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

function idOf(...vals) {
  for (let i = 0; i < vals.length; i += 1) {
    const v = vals[i];
    if (typeof v === 'string' && v) return v;
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return null;
}

function pushCapped(arr, item, max) {
  arr.push(item);
  if (arr.length > max) arr.splice(0, arr.length - max);
}

function cueStrength(at, now, dur) {
  if (!Number.isFinite(at)) return 0;
  const age = now - at;
  if (age < 0 || age > dur) return 0;
  return 1 - age / dur;
}

function pruneList(list, now) {
  let w = 0;
  for (let i = 0; i < list.length; i += 1) {
    const dur = list[i].duration || CUE_MS;
    if (now - list[i].at <= dur) list[w++] = list[i];
  }
  list.length = w;
}

function lerpAngle(current, target, factor) {
  const diff = ((target - current + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (Math.abs(diff) < 0.004) return target;
  return current + diff * factor;
}

function hasLiveBoss(state) {
  if (!state) return false;
  if (state.director?.hasBoss === true) return true;
  const list = state.enemies;
  if (Array.isArray(list)) {
    for (let i = 0; i < list.length; i += 1) {
      const e = list[i];
      if (e && !e.dead && (e.isBoss || e.kind === 'boss' || String(e.kind || '').startsWith('boss_'))) return true;
    }
  }
  return false;
}

function wallImmunityCount(state) {
  const f = state?.fence?.immunityHits;
  if (Number.isFinite(f) && f > 0) return Math.floor(f);
  const leg = state?.wallImmunity;
  if (Number.isFinite(leg) && leg > 0) return Math.floor(leg);
  return 0;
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

// =========================================================================
// RETINA 2D TACTICAL HUD OVERLAY DRAWING HELPERS
// =========================================================================

function drawEnemyHpBar(ctx, x, y, width, hp, maxHp, emphasize, isBoss, isElite, uiScale) {
  if (!Number.isFinite(hp)) return;
  const max = Number.isFinite(maxHp) && maxHp > 0 ? maxHp : Math.max(hp, 1);
  const ratio = clamp(hp / max, 0, 1);
  const sc = clamp(uiScale, 0.62, 1.18);
  const barH = (isBoss ? 5.6 : isElite ? 4.3 : 3.2) * Math.max(0.74, sc);
  const fillW = Math.max(0, Math.min(width, width * ratio));
  const padX = isBoss ? 1.8 : 1.1;
  const padY = isBoss ? 1.5 : 1.0;

  ctx.save();
  chamferRect(ctx, x - padX, y - padY, width + padX * 2, barH + padY * 2, isBoss ? 2.4 : 1.4);
  ctx.fillStyle = 'rgba(4, 8, 16, 0.86)';
  ctx.fill();
  ctx.strokeStyle = isBoss
    ? (emphasize ? 'rgba(255, 164, 180, 0.96)' : 'rgba(255, 68, 102, 0.86)')
    : isElite
      ? 'rgba(255, 208, 92, 0.80)'
      : 'rgba(92, 232, 255, 0.38)';
  ctx.lineWidth = isBoss ? 1.15 : isElite ? 0.95 : 0.7;
  ctx.stroke();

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

    ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.fillRect(x + 0.5, y + 0.35, Math.max(0, fillW - 1), Math.max(0.6, barH * 0.30));
    if (ratio < 0.992 && fillW > 2) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + fillW - 1.2, y - 0.3, 1.3, barH + 0.6);
    }
    if (isBoss && width >= 40) {
      const segs = width >= 58 ? 5 : 4;
      ctx.fillStyle = 'rgba(4, 8, 16, 0.62)';
      for (let k = 1; k < segs; k += 1) {
        ctx.fillRect(x + (width * k) / segs - 0.45, y, 0.9, barH);
      }
    }
  }
  ctx.restore();
}

function drawTargetBrackets(ctx, x, y, width, isBoss, uiScale, time, reduced) {
  const sc = clamp(uiScale, 0.62, 1.18);
  const h = (isBoss ? 5.6 : 3.2) * Math.max(0.74, sc);
  const pulse = reduced ? 0 : Math.sin(time * 9) * 0.7;
  const pad = (isBoss ? 4.4 : 2.8) * sc + pulse * 0.6;
  const arm = (isBoss ? 3.2 : 2.3) * sc;
  ctx.save();
  ctx.strokeStyle = isBoss ? '#ff4872' : '#46f6ff';
  ctx.lineWidth = (isBoss ? 1.3 : 1.05) * Math.max(0.8, sc);
  ctx.beginPath();
  ctx.moveTo(x - pad, y - 1.8); ctx.lineTo(x - pad - arm, y - 1.8);
  ctx.lineTo(x - pad - arm, y + h + 1.8); ctx.lineTo(x - pad, y + h + 1.8);
  ctx.moveTo(x + width + pad, y - 1.8); ctx.lineTo(x + width + pad + arm, y - 1.8);
  ctx.lineTo(x + width + pad + arm, y + h + 1.8); ctx.lineTo(x + width + pad, y + h + 1.8);
  ctx.stroke();
  ctx.restore();
}

function drawStatusChips(ctx, enemy, anchorX, y, uiScale, maxIcons) {
  const active = [];
  for (let i = 0; i < STATUS_KEYS.length; i += 1) {
    if (getEnemyStatusValue(enemy, STATUS_KEYS[i]) > 0) active.push(STATUS_KEYS[i]);
  }
  if (!active.length) return;
  active.sort((a, b) => (STATUS_RANK[a] ?? 9) - (STATUS_RANK[b] ?? 9));
  const count = Math.min(active.length, maxIcons);
  const cell = 9.2 * clamp(uiScale, 0.68, 1.12);
  const r = cell * 0.48;
  const stride = cell + 1.8;
  let cx = anchorX - (count * stride - 1.8) * 0.5 + r;
  const cy = y + r;

  ctx.save();
  for (let i = 0; i < count; i += 1) {
    const type = active[i];
    const col = type === 'burn' ? '#ff6c2c'
      : type === 'poison' ? '#7eff54'
      : (type === 'freeze' || type === 'slow' || type === 'frostbite') ? '#58f2ff'
      : type === 'paralyze' ? '#ffe848'
      : type === 'vulnerable' ? '#e46cff'
      : '#ffd862';
    ctx.fillStyle = 'rgba(5, 10, 20, 0.90)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.44, 0, Math.PI * 2);
    ctx.fill();
    cx += stride;
  }
  ctx.restore();
}

/**
 * Draws the v9 Bottom Wall HP Bar BELOW the Hero (`y = 626`, `barH = 5.5`, `x = 18`, `w = 324`),
 * with 300ms delayed white trailing damage ghost bar, chamfered dark armor bezel, glowing fill,
 * specular filament, 8 ticks, Aegis Wall Immunity badge, Wall Shield timer strip & `hp / maxHp`.
 */
function drawBottomWallHpBar(ctx, state, time, fenceFlash, aegisFlash, wallGhostRatio, reduced, lang, palette) {
  const fence = state?.fence;
  if (!fence || !Number.isFinite(fence.maxHp) || fence.maxHp <= 0 || !Number.isFinite(fence.hp)) return;
  const ratio = clamp(fence.hp / fence.maxHp, 0, 1);
  const ghostRatio = clamp(Number.isFinite(wallGhostRatio) ? wallGhostRatio : ratio, ratio, 1);
  const x = 18;
  const width = ARENA.width - 36; // 324
  const y = 626;
  const barH = 5.5;
  const emphasize = !reduced && ratio <= 0.28 && Math.floor(time * 6) % 2 === 0;
  const totalFlash = Math.max(fenceFlash, Number.isFinite(fence.flashTimer) ? clamp(fence.flashTimer * 4, 0, 1) : 0);
  const immunity = wallImmunityCount(state);
  const shieldTimer = Math.max(state?.surge?.shieldTimer || 0, fence.shieldTimer || 0);
  const isZh = lang === 'zh';
  const cyanCol = palette?.cyan || '#38f2ff';
  const goldCol = palette?.gold || '#ffd858';
  const dangerCol = palette?.danger || '#ff3a5c';

  ctx.save();

  // Sleek Wall Shield timer strip right above bottom Wall HP bar (`y = 622.8`)
  if (shieldTimer > 0) {
    const shRatio = clamp(shieldTimer / 3, 0, 1);
    const shW = (width - 16) * shRatio;
    if (shW > 1) {
      ctx.fillStyle = 'rgba(4, 12, 22, 0.72)';
      ctx.fillRect(x + 8, 622.3, width - 16, 2.2);
      ctx.fillStyle = cyanCol;
      ctx.fillRect(x + 8, 622.5, shW, 1.8);
    }
  }

  // Aegis Wall Immunity hex badge tucked cleanly on lower-left (`y = 614.5..624.5`)
  if (immunity > 0) {
    const bx = x + 1;
    const by = 613.5;
    const bw = 46;
    const bh = 10.5;
    chamferRect(ctx, bx, by, bw, bh, 2.5);
    ctx.fillStyle = aegisFlash > 0.05 ? 'rgba(62, 232, 255, 0.34)' : 'rgba(5, 14, 28, 0.88)';
    ctx.fill();
    ctx.strokeStyle = aegisFlash > 0.05 ? '#ffffff' : rgba(cyanCol, 0.88);
    ctx.lineWidth = 1.0;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#a8fbff';
    ctx.font = '800 8.5px system-ui, -apple-system, sans-serif';
    ctx.fillText(isZh ? `免疫 ×${immunity}` : `AEGIS ×${immunity}`, bx + bw * 0.5, by + bh * 0.52);
  }

  // Dark chamfered tactical armor bezel
  const padX = 2.4;
  const padY = 1.8;
  chamferRect(ctx, x - padX, y - padY, width + padX * 2, barH + padY * 2, 2.6);
  ctx.fillStyle = totalFlash > 0.08 ? 'rgba(44, 8, 16, 0.92)' : 'rgba(4, 9, 18, 0.90)';
  ctx.fill();
  ctx.strokeStyle = totalFlash > 0.08
    ? rgba(dangerCol, 0.96)
    : immunity > 0
      ? rgba(cyanCol, 0.86)
      : ratio > 0.6
        ? rgba(cyanCol, 0.62)
        : ratio > 0.3
          ? rgba(goldCol, 0.74)
          : rgba(dangerCol, 0.90);
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Recessed track groove
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.fillRect(x, y, width, barH);

  // 300ms Delayed White Trailing Damage Ghost Bar!
  const fillW = width * ratio;
  const ghostW = width * ghostRatio;
  if (ghostW > fillW + 0.6) {
    ctx.fillStyle = totalFlash > 0.12 ? 'rgba(255, 255, 255, 0.96)' : 'rgba(255, 248, 248, 0.84)';
    ctx.fillRect(x + fillW, y, ghostW - fillW, barH);
  }

  // Glowing cyan/gold/crimson fill gradient
  if (fillW > 0.8) {
    const grad = ctx.createLinearGradient(x, y, x + width, y);
    if (ratio > 0.6) {
      grad.addColorStop(0, '#32f2e4');
      grad.addColorStop(0.55, '#34d8c4');
      grad.addColorStop(1, cyanCol);
    } else if (ratio > 0.3) {
      grad.addColorStop(0, goldCol);
      grad.addColorStop(1, '#f49a28');
    } else {
      grad.addColorStop(0, emphasize ? '#ffd8d0' : dangerCol);
      grad.addColorStop(1, emphasize ? '#ff7486' : '#c81c38');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, fillW, barH);

    // Specular top filament
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fillRect(x, y + 0.3, fillW, 1.1);

    // Incandescent frontier spark
    if (ratio < 0.994 && fillW > 3) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + fillW - 1.4, y - 0.6, 1.6, barH + 1.2);
    }
  }

  // 8 subtle armor segment ticks
  ctx.fillStyle = 'rgba(4, 8, 16, 0.62)';
  for (let i = 1; i < 8; i += 1) {
    ctx.fillRect(x + (width * i) / 8 - 0.45, y, 0.9, barH);
  }

  // Compact centered `hp / maxHp` pill cleanly on bar (zero overlap with Hero boots!)
  const hpText = `${formatCompactNumber(Math.ceil(fence.hp), lang)} / ${formatCompactNumber(Math.ceil(fence.maxHp), lang)}`;
  ctx.font = '800 10.5px system-ui, -apple-system, sans-serif';
  const tw = Math.max(64, ctx.measureText(hpText).width + 12);
  const px = x + (width - tw) * 0.5;
  const py = y - 4.6;
  const ph = barH + 9.2;
  chamferRect(ctx, px, py, tw, ph, 2.0);
  ctx.fillStyle = 'rgba(4, 8, 16, 0.88)';
  ctx.fill();
  ctx.strokeStyle = ratio <= 0.30 ? rgba(dangerCol, 0.55) : rgba(cyanCol, 0.34);
  ctx.lineWidth = 0.75;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ratio <= 0.28 ? '#ffc6cc' : '#eefcff';
  ctx.fillText(hpText, x + width * 0.5, y + barH * 0.52);

  ctx.restore();
}

/**
 * Draws crimson pulsing screen-edge danger vignette when Wall HP < 30% or on wave_surge pulse.
 */
function drawEdgeDangerVignette(ctx, wallHpRatio, surgePulse, time, reduced, palette) {
  const lowWall = wallHpRatio < 0.30 && wallHpRatio > 0;
  const surgeStr = clamp(surgePulse || 0, 0, 1);
  if (!lowWall && surgeStr <= 0.02) return;

  const W = ARENA.width;
  const H = ARENA.height;
  const dangerCol = palette?.danger || '#ff2244';

  let wallAlpha = 0;
  if (lowWall) {
    const severity = clamp((0.30 - wallHpRatio) / 0.24, 0.25, 1.0);
    const heartbeat = reduced
      ? 0.55
      : (0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(time * 5.6), 2.0));
    wallAlpha = severity * heartbeat * 0.36;
  }
  const alpha = clamp(Math.max(wallAlpha, surgeStr * 0.34), 0, 0.48);
  if (alpha <= 0.01) return;

  ctx.save();
  const grad = ctx.createRadialGradient(W * 0.5, H * 0.52, W * 0.30, W * 0.5, H * 0.52, H * 0.64);
  grad.addColorStop(0, 'rgba(255, 24, 56, 0)');
  grad.addColorStop(0.68, rgba(dangerCol, alpha * 0.35));
  grad.addColorStop(1, rgba(dangerCol, alpha));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/**
 * Renders luminous cyan XP orbs bursting from slain zombies and curving magnetically
 * up into the top XP bar `(sx = 180, sy = 56)`, plus a glowing arrival pulse on landing!
 */
function drawXpOrbs(ctx, orbs, xpArriveStr, reduced, palette) {
  const cyanCol = palette?.cyan || '#38f2ff';
  const xpCol = palette?.xp || '#48f6ff';

  if (orbs.length > 0 && !reduced) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < orbs.length; i += 1) {
      const o = orbs[i];
      if (!o || o.progress >= 1) continue;
      const p = clamp(o.progress, 0, 1);
      const ease = MOTION.ease.inOutQuad(p);
      const inv = 1 - ease;
      const x = inv * inv * o.sx + 2 * inv * ease * o.cx + ease * ease * XP_TARGET_SX;
      const y = inv * inv * o.sy + 2 * inv * ease * o.cy + ease * ease * XP_TARGET_SY;

      // Trailing glowing cyan comet tail (3 prior samples)
      for (let t = 3; t >= 1; t -= 1) {
        const tp = clamp(p - t * 0.055, 0, 1);
        const te = MOTION.ease.inOutQuad(tp);
        const ti = 1 - te;
        const tx = ti * ti * o.sx + 2 * ti * te * o.cx + te * te * XP_TARGET_SX;
        const ty = ti * ti * o.sy + 2 * ti * te * o.cy + te * te * XP_TARGET_SY;
        const tr = o.radius * (0.78 - t * 0.16);
        ctx.fillStyle = rgba(cyanCol, (0.34 - t * 0.08) * (1 - p * 0.25));
        ctx.beginPath();
        ctx.arc(tx, ty, Math.max(0.8, tr), 0, Math.PI * 2);
        ctx.fill();
      }

      // Outer luminous cyan aura + crisp hot white-cyan core
      const r = o.radius * (1.0 - p * 0.22);
      const g = ctx.createRadialGradient(x, y, 0.2, x, y, r * 2.4);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.35, rgba(xpCol, 0.92));
      g.addColorStop(1, rgba(cyanCol, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Arrival glow pulse right on top XP bar (`sx = 180, sy = 56`)!
  if (xpArriveStr > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const spread = 26 + (1 - xpArriveStr) * 64;
    const g = ctx.createRadialGradient(XP_TARGET_SX, XP_TARGET_SY, 1, XP_TARGET_SX, XP_TARGET_SY, spread);
    g.addColorStop(0, rgba('#ffffff', xpArriveStr * 0.85));
    g.addColorStop(0.35, rgba(xpCol, xpArriveStr * 0.55));
    g.addColorStop(1, rgba(cyanCol, 0));
    ctx.fillStyle = g;
    ctx.fillRect(XP_TARGET_SX - spread, XP_TARGET_SY - 12, spread * 2, 24);
    ctx.restore();
  }
}

const ELEM_LABEL_ZH = Object.freeze({
  physical: '物理', fire: '火焰', ice: '冰霜', electric: '雷电', wind: '旋风', energy: '能量', poison: '毒素',
});
const ELEM_LABEL_EN = Object.freeze({
  physical: 'PHYS', fire: 'FIRE', ice: 'ICE', electric: 'ELEC', wind: 'WIND', energy: 'ENERGY', poison: 'POISON',
});

/**
 * Crisp Skippable 1.5s Boss Intro Overlay (`boss_warning`):
 * Animated diagonal warning chevron strips + Cyberpunk Boss Name + Element Weakness badges!
 */
function drawBossIntroOverlay(ctx, intro, now, reduced, lang, palette) {
  if (!intro || intro.skipped) return;
  const age = now - intro.at;
  const dur = intro.duration || 1500;
  if (age < 0 || age >= dur) return;

  const t = age / dur;
  const inA = clamp(0.78 + (t / 0.12) * 0.22, 0, 1);
  const outA = clamp((1 - t) / 0.20, 0, 1);
  const alpha = inA * outA;
  if (alpha <= 0.01) return;

  const isZh = lang === 'zh';
  const dangerCol = palette?.danger || '#ff3258';
  const goldCol = palette?.gold || '#ffd858';
  const cyanCol = palette?.cyan || '#38f2ff';
  const elCols = isColorblindMode() ? getElementHudMap(true) : (palette?.elements || ELEM_TEXT_COL);

  // Positioned strictly right of the upper-left 5-slot skill rail (x=5..47) with >=9px gutter
  const cardX = 56;
  const cardW = 290;
  const cardCx = cardX + cardW * 0.5; // 201
  const cardY = 178;
  const weaks = Array.isArray(intro.weaknesses) ? intro.weaknesses.slice(0, 3) : [];
  const cardH = weaks.length > 0 ? 84 : 60;
  const slideY = reduced ? 0 : (1 - MOTION.ease.outExpo(inA)) * -18;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Top & bottom animated diagonal warning chevron hazard strips clipped strictly to [cardX, cardX + cardW]
  const stripScroll = reduced ? 0 : ((now * 0.08) % 24);
  for (const sy of [cardY - 11 + slideY, cardY + cardH + 3 + slideY]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(cardX, sy, cardW, 8);
    ctx.clip();
    ctx.fillStyle = 'rgba(18, 4, 10, 0.90)';
    ctx.fillRect(cardX, sy, cardW, 8);
    ctx.fillStyle = dangerCol;
    for (let sx = cardX - 24 + stripScroll; sx < cardX + cardW + 24; sx += 24) {
      ctx.beginPath();
      ctx.moveTo(sx, sy + 8);
      ctx.lineTo(sx + 10, sy);
      ctx.lineTo(sx + 20, sy);
      ctx.lineTo(sx + 10, sy + 8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Main Cyberpunk Boss Apex Threat Card
  ctx.save();
  ctx.translate(0, slideY);
  chamferRect(ctx, cardX, cardY, cardW, cardH, 8);
  ctx.fillStyle = 'rgba(8, 10, 22, 0.92)';
  ctx.fill();
  ctx.strokeStyle = rgba(dangerCol, 0.94);
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Left & right crimson accent brackets
  ctx.fillStyle = dangerCol;
  ctx.fillRect(cardX + 3, cardY + 8, 3, cardH - 16);
  ctx.fillRect(cardX + cardW - 6, cardY + 8, 3, cardH - 16);

  ctx.textBaseline = 'middle';

  // Eyebrow with crisp canvas-drawn vector warning triangle (ZERO emoji!)
  const incomingLabel = translate(lang, 'bossIncoming') || (isZh ? '首领逼近！' : 'BOSS INCOMING');
  ctx.font = '900 10.5px system-ui, -apple-system, sans-serif';
  const labelW = ctx.measureText(incomingLabel).width;
  const triW = 11;
  const triGap = 5;
  const eyebrowW = triW + triGap + labelW;
  const triCx = cardCx - eyebrowW * 0.5 + triW * 0.5;
  const eyeY = cardY + 16;

  // Vector gold warning triangle + dark exclamation glyph
  ctx.beginPath();
  ctx.moveTo(triCx, eyeY - 5.2);
  ctx.lineTo(triCx + 5.6, eyeY + 4.4);
  ctx.lineTo(triCx - 5.6, eyeY + 4.4);
  ctx.closePath();
  ctx.fillStyle = goldCol;
  ctx.fill();
  ctx.fillStyle = '#120810';
  ctx.fillRect(triCx - 0.85, eyeY - 2.2, 1.7, 3.8);
  ctx.fillRect(triCx - 0.85, eyeY + 2.3, 1.7, 1.4);

  ctx.textAlign = 'left';
  ctx.fillStyle = goldCol;
  ctx.fillText(incomingLabel, triCx + triW * 0.5 + triGap, eyeY + 0.4);

  // Boss Name centered strictly on cardCx
  const bossTitle = (intro.bossName && typeof intro.bossName === 'object')
    ? (isZh ? (intro.bossName.zh || intro.bossName.en) : (intro.bossName.en || intro.bossName.zh))
    : (typeof intro.bossName === 'string' && intro.bossName ? intro.bossName : (isZh ? '高危首领目标' : 'APEX BOSS TARGET'));
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 16px system-ui, -apple-system, sans-serif';
  ctx.fillText(bossTitle, cardCx, cardY + 38);

  // Element Weakness Badges centered strictly on cardCx
  if (weaks.length > 0) {
    const prefix = isZh ? '弱点:' : 'WEAK:';
    ctx.font = '800 10px system-ui, -apple-system, sans-serif';
    const prefixW = Math.ceil(ctx.measureText(prefix).width) + 6;
    const pillW = 54;
    const pillH = 18;
    const gap = 6;
    const totalW = prefixW + weaks.length * pillW + Math.max(0, weaks.length - 1) * gap;
    let px = cardCx - totalW * 0.5;
    const py = cardY + 62;

    ctx.textAlign = 'left';
    ctx.fillStyle = rgba(cyanCol, 0.94);
    ctx.fillText(prefix, px, py + 0.5);
    px += prefixW;

    for (let i = 0; i < weaks.length; i += 1) {
      const el = String(weaks[i]).toLowerCase();
      const col = elCols[el] || ELEM_TEXT_COL[el] || goldCol;
      const txt = isZh ? (ELEM_LABEL_ZH[el] || el.toUpperCase()) : (ELEM_LABEL_EN[el] || el.toUpperCase());
      chamferRect(ctx, px, py - pillH * 0.5, pillW, pillH, 3.5);
      ctx.fillStyle = rgba(col, 0.24);
      ctx.fill();
      ctx.strokeStyle = rgba(col, 0.90);
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = col;
      ctx.font = '800 10px system-ui, -apple-system, sans-serif';
      ctx.fillText(txt, px + pillW * 0.5, py + 0.6);
      px += pillW + gap;
    }
  }

  ctx.restore();
  ctx.restore();
}

/**
 * Draws the compact `+15% 暴击` / `CRIT +15%` holographic tag beside the manual-aim reticle while dragging.
 */
function drawManualAimCritTag(ctx, state, manualAimLocked, lang, palette) {
  const ma = state?.manualAim;
  if (!ma || ma.active !== true || finite(ma.x) == null || finite(ma.y) == null) return;
  const ay = clamp(ma.y, CAMERA_3D.worldMinY, ARENA.fenceY);
  const p = projectPoint(ma.x, ay, 8);
  const label = translate(lang, 'manualAimBonus') || (lang === 'zh' ? '暴击 +15%' : 'CRIT +15%');
  const accent = manualAimLocked ? (palette?.danger || '#ff4868') : (palette?.gold || '#ffd858');

  ctx.save();
  ctx.font = '900 8.5px system-ui, -apple-system, sans-serif';
  const tw = Math.max(46, ctx.measureText(label).width + 14);
  const th = 15;
  const placeLeft = p.sx + 20 + tw > ARENA.width - 8;
  const bx = clamp(placeLeft ? (p.sx - 20 - tw) : (p.sx + 20), 8, ARENA.width - tw - 8);
  const by = clamp(p.sy - 18, 66, ARENA.height - 96);

  chamferRect(ctx, bx, by, tw, th, 3);
  ctx.fillStyle = 'rgba(6, 12, 24, 0.86)';
  ctx.fill();
  ctx.strokeStyle = rgba(accent, 0.90);
  ctx.lineWidth = 1.0;
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, bx + tw * 0.5, by + th * 0.54);
  ctx.restore();
}

/**
 * Stage 1 Wave 1 First-Time Drag-Hand Tutorial Cue:
 * Clean translucent animated dragging-hand hint right on the wet road; vanishes immediately once user drags!
 */
function drawFirstDragTutorialCue(ctx, state, hasDraggedAim, visualTime, reduced, lang, palette) {
  if (hasDraggedAim || !state) return;
  if (state.phase !== 'playing' && state.phase != null) return;
  const stage = Number.isFinite(state.stage) ? state.stage : 1;
  const wave = Number.isFinite(state.wave?.current) ? state.wave.current : 1;
  const tSim = Number.isFinite(state.time) ? state.time : 0;
  if (stage !== 1 || wave > 1 || tSim < 0.35 || tSim > 20) return;

  const fadeIn = clamp((tSim - 0.35) / 0.5, 0, 1);
  const fadeOut = tSim > 17 ? clamp((20 - tSim) / 3, 0, 1) : 1;
  const alpha = fadeIn * fadeOut * 0.86;
  if (alpha <= 0.02) return;

  const cyanCol = palette?.cyan || '#38f2ff';
  const goldCol = palette?.gold || '#ffd858';
  const cx = ARENA.width * 0.5;
  const cy = 372;
  const spanX = 52;
  const sway = reduced ? 0 : Math.sin(visualTime * 2.5) * spanX;
  const hx = cx + sway;
  const hy = cy + (reduced ? 0 : Math.cos(visualTime * 5.0) * 4);

  ctx.save();
  ctx.globalAlpha = alpha;

  // Translucent horizontal drag track arc + directional chevrons
  ctx.strokeStyle = rgba(cyanCol, 0.45);
  ctx.lineWidth = 2.0;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(cx - spanX - 8, cy);
  ctx.quadraticCurveTo(cx, cy - 12, cx + spanX + 8, cy);
  ctx.stroke();
  ctx.setLineDash([]);

  // Target lock-on pulse ring under moving finger
  const pulse = reduced ? 1 : (0.85 + 0.15 * Math.sin(visualTime * 7));
  ctx.strokeStyle = rgba(goldCol, 0.85);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(hx, hy - 10, 9 * pulse, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp minimalist vector pointer/drag hand silhouette
  ctx.save();
  ctx.translate(hx, hy);
  ctx.fillStyle = 'rgba(235, 250, 255, 0.92)';
  ctx.strokeStyle = 'rgba(6, 14, 28, 0.88)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(4.5, -2);
  ctx.lineTo(4.5, 4);
  ctx.lineTo(10.5, 4);
  ctx.lineTo(12, 13);
  ctx.lineTo(6, 19);
  ctx.lineTo(-4.5, 19);
  ctx.lineTo(-9, 10);
  ctx.lineTo(-6, 6);
  ctx.lineTo(-3, 9);
  ctx.lineTo(-3, -10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Compact translucent pill label underneath
  const label = translate(lang, 'dragAimTutorial') || (lang === 'zh' ? '拖动瞄准 · 暴击 +15%' : 'Drag to Aim · +15% Crit');
  ctx.font = '800 9.5px system-ui, -apple-system, sans-serif';
  const tw = Math.max(122, ctx.measureText(label).width + 20);
  const bx = cx - tw * 0.5;
  const by = cy + 28;
  chamferRect(ctx, bx, by, tw, 20, 4);
  ctx.fillStyle = 'rgba(6, 12, 24, 0.78)';
  ctx.fill();
  ctx.strokeStyle = rgba(cyanCol, 0.65);
  ctx.lineWidth = 1.0;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#eefcff';
  ctx.fillText(label, cx, by + 10.5);

  ctx.restore();
}

function drawKillStreakHud(ctx, state, comboPop, reduced, lang) {
  const combo = state?.combo;
  const count = Number.isFinite(combo?.count) ? Math.floor(combo.count) : 0;
  if (count < 5) return;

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

  const rx = ARENA.width - 10;
  const topY = 120;
  const boxW = tier >= 2 ? 75 : 68;
  const boxH = 30;

  ctx.save();
  ctx.translate(rx, topY + boxH * 0.5);
  ctx.scale(popScale, popScale);
  ctx.translate(-boxW, -boxH * 0.5);

  chamferRect(ctx, 0, 0, boxW, boxH, 4.5);
  ctx.fillStyle = 'rgba(5, 10, 20, 0.80)';
  ctx.fill();
  ctx.strokeStyle = rgba(accent, 0.78);
  ctx.lineWidth = 1.05;
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.fillRect(1.5, 3, 2.6, boxH - 8);

  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = hiCol;
  ctx.font = '900 12.5px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${count}×`, boxW - 7, 10.5);

  ctx.fillStyle = accent;
  ctx.font = '800 8.5px system-ui, -apple-system, sans-serif';
  ctx.fillText(label, boxW - 7, 21.5);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.fillRect(5, boxH - 3.6, boxW - 10, 2.0);
  ctx.fillStyle = accent;
  ctx.fillRect(5, boxH - 3.6, Math.max(0, (boxW - 10) * timerRatio), 2.0);

  ctx.restore();
}

function drawBannerHud(ctx, banner, now, reduced, lang) {
  if (!banner) return;
  const age = now - banner.at;
  if (age < 0 || age > banner.duration) return;

  const t = age / banner.duration;
  const inA = clamp(0.35 + (t / 0.12) * 0.65, 0, 1);
  const outA = clamp((1 - t) / 0.22, 0, 1);
  const alpha = inA * outA;
  if (alpha <= 0.02) return;

  const isZh = lang === 'zh';
  const title = isZh ? (banner.titleZh || banner.titleEn) : (banner.titleEn || banner.titleZh);
  const sub = isZh ? (banner.subZh || banner.subEn || '') : (banner.subEn || banner.subZh || '');
  const col = banner.color || '#ffd858';
  const secCol = banner.accent || '#38f6ff';

  const slideX = reduced ? 0 : (1 - inA) * (banner.isWaveClear ? 18 : 28);
  // The gate and its approach lane occupy logical y=68..144. Keep notices
  // on the skyline, clear of the first visible enemy silhouettes.
  const cy = banner.isWaveClear ? 42 : banner.compact ? 43 : 45;
  const bh = sub ? 32 : 22;
  const bw = banner.isWaveClear ? 168 : banner.compact ? 182 : 228;
  const bx = (ARENA.width - bw) * 0.5 + slideX;
  const by = cy - bh * 0.5;

  ctx.save();
  ctx.globalAlpha = alpha;
  chamferRect(ctx, bx, by, bw, bh, 5);
  ctx.fillStyle = 'rgba(5, 12, 24, 0.86)';
  ctx.fill();
  ctx.strokeStyle = rgba(col, 0.92);
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.fillStyle = rgba(col, 0.72);
  ctx.fillRect(bx - 16, cy - 0.8, 12, 1.6);
  ctx.fillRect(bx + bw + 4, cy - 0.8, 12, 1.6);
  ctx.fillStyle = rgba(secCol, 0.78);
  ctx.fillRect(bx + 10, by + 1, bw - 20, 1.3);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = banner.compact
    ? '900 10.5px system-ui, -apple-system, sans-serif'
    : '900 11.5px system-ui, -apple-system, sans-serif';
  ctx.fillText(title, bx + bw * 0.5, sub ? by + 11.5 : cy + 0.5, bw - 12);

  if (sub) {
    ctx.fillStyle = col;
    ctx.font = '800 8px system-ui, -apple-system, sans-serif';
    ctx.fillText(sub, bx + bw * 0.5, by + 23.5);
  }
  ctx.restore();
}

function drawBossCornerBrackets(ctx, bossThreatAt, now, reduced) {
  if (reduced || bossThreatAt == null) return;
  const dur = 1600;
  const age = now - bossThreatAt;
  if (age < 0 || age > dur) return;
  const inA = clamp(0.42 + (age / 140) * 0.58, 0, 1);
  const outA = clamp((dur - age) / 360, 0, 1);
  const beat = 0.66 + 0.34 * Math.sin(age * 0.024);
  const alpha = inA * outA * beat;
  if (alpha <= 0.02) return;

  const W = ARENA.width;
  const H = ARENA.height;
  const ins = 7;
  const arm = 26;
  ctx.save();
  ctx.strokeStyle = `rgba(255, 46, 84, ${(0.94 * alpha).toFixed(3)})`;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(ins, ins + arm); ctx.lineTo(ins, ins); ctx.lineTo(ins + arm, ins);
  ctx.moveTo(W - ins - arm, ins); ctx.lineTo(W - ins, ins); ctx.lineTo(W - ins, ins + arm);
  ctx.moveTo(ins, H - ins - arm); ctx.lineTo(ins, H - ins); ctx.lineTo(ins + arm, H - ins);
  ctx.moveTo(W - ins - arm, H - ins); ctx.lineTo(W - ins, H - ins); ctx.lineTo(W - ins, H - ins - arm);
  ctx.stroke();
  ctx.restore();
}

function drawDamagePopups(ctx, popups, now, reduced, lang, combo, placed) {
  if (!popups.length) return;
  const isZh = lang === 'zh';
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const priority = p => p.isTag ? 3 : p.pointBlank ? 2 : p.crit ? 1 : 0;
  const ordered = popups.slice().sort((a,b) => priority(b) - priority(a) || b.lastHitAt - a.lastHitAt);
  for (let i = 0; i < ordered.length && placed.length < 12; i += 1) {
    const p = ordered[i];
    const age = (now - p.at) / 1000;
    if (age < 0 || age >= p.life) continue;
    const t = age / p.life;
    const easeOut = 1 - Math.pow(1 - Math.min(1, t * 2.2), 3);
    const fade = t > 0.64 ? clamp(1 - (t - 0.64) / 0.36, 0, 1) : 1;

    const proj = projectPoint(p.wx, clamp(p.wy, CAMERA_3D.worldMinY, ARENA.fenceY), 18);
    const rise = (p.pointBlank ? 30 : p.farFalloff ? 17 : 23) * (reduced ? 1 : .4 + .6 * easeOut);
    const sx = proj.sx + (reduced ? 0 : p.jitterX * .62);
    const sy = proj.sy - rise;

    // Punchy pop-in curve + growing cumulative scale when non-crit rapid hits aggregate!
    const aggGrow = p.hitCount > 1 ? Math.min(0.12, (p.hitCount - 1) * 0.026) : 0;
    const kickBoost = (!reduced && p.popKickAt != null) ? cueStrength(p.popKickAt, now, 110) * 0.16 : 0;
    let scale = 1.0 + aggGrow + kickBoost;
    if (!reduced) {
      if (t < 0.14) {
        const k = t / 0.14;
        const peak = (p.pointBlank ? 1.30 : p.crit ? 1.21 : p.farFalloff ? 1.06 : 1.13) + aggGrow;
        scale = 0.65 + (peak - 0.65) * k;
      } else if (t < 0.30) {
        const k = (t - 0.14) / 0.16;
        const peak = (p.pointBlank ? 1.30 : p.crit ? 1.21 : p.farFalloff ? 1.06 : 1.13) + aggGrow;
        scale = peak + (1.0 + aggGrow - peak) * k;
      }
    }

    const basePx = p.isTag
      ? 10.5 * (p.scaleMul || 1)
      : p.pointBlank
        ? (p.crit ? 16.4 : 14.4)
        : p.farFalloff
          ? (p.crit ? 10.8 : 9.4)
          : p.crit
            ? 14.2
            : 11.4;

    const text = p.isTag
      ? (isZh ? (p.textZh || p.textEn) : (p.textEn || p.textZh))
      : `${formatCompactNumber(p.amount, lang)}${p.crit || p.pointBlank ? '!' : ''}`;

    const height = basePx * scale;
    let width = 0;
    for (const c of text) width += (c.charCodeAt(0) > 255 ? 1 : c === '.' ? .36 : .7) * height;
    const slot = placeNumber(placed, sx, sy, width, height, combo);
    if (!slot) continue;
    ctx.save();
    ctx.translate(slot.sx, slot.sy);
    ctx.scale(scale, scale);
    ctx.globalAlpha = fade * (p.farFalloff ? 0.88 : 1.0);

    // 4-point crit spark flare behind point-blank & crit blasts!
    if ((p.pointBlank || p.crit) && t < 0.36 && !reduced) {
      const fA = (1 - t / 0.36) * (p.pointBlank ? 0.85 : 0.55);
      ctx.fillStyle = p.pointBlank
        ? `rgba(255, 72, 92, ${fA.toFixed(3)})`
        : `rgba(255, 224, 88, ${fA.toFixed(3)})`;
      const arm = p.pointBlank ? 13 : 9.5;
      ctx.beginPath();
      ctx.moveTo(0, -arm * 0.85); ctx.lineTo(2.2, -2.2); ctx.lineTo(arm, 0); ctx.lineTo(2.2, 2.2);
      ctx.lineTo(0, arm * 0.85); ctx.lineTo(-2.2, 2.2); ctx.lineTo(-arm, 0); ctx.lineTo(-2.2, -2.2);
      ctx.closePath();
      ctx.fill();
    }

    const italic = (p.pointBlank || p.crit) ? 'italic ' : '';
    ctx.font = `${italic}900 ${basePx.toFixed(1)}px system-ui, -apple-system, sans-serif`;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = p.pointBlank ? 'rgba(42, 4, 12, 0.94)' : 'rgba(6, 10, 18, 0.90)';
    ctx.lineWidth = p.pointBlank ? 3.2 : p.farFalloff ? 2.0 : 2.5;
    ctx.strokeText(text, 0, 0);

    if (p.pointBlank) {
      const g = ctx.createLinearGradient(0, -basePx * 0.55, 0, basePx * 0.55);
      g.addColorStop(0, '#fff7be');
      g.addColorStop(0.45, '#ffbe38');
      g.addColorStop(1, '#ff3a58');
      ctx.fillStyle = g;
    } else if (p.crit) {
      const g = ctx.createLinearGradient(0, -basePx * 0.55, 0, basePx * 0.55);
      g.addColorStop(0, '#fff8c8');
      g.addColorStop(0.55, '#ffd84d');
      g.addColorStop(1, '#ff6838');
      ctx.fillStyle = g;
    } else if (p.farFalloff) {
      ctx.fillStyle = '#b4c2d0';
    } else {
      ctx.fillStyle = p.color || '#ffffff';
    }
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

// =========================================================================
// UNIFIED WEBGL 2 BATTLE RENDERER FACTORY
// =========================================================================

/**
 * Creates the hardware-accelerated WebGL 2 3D PBR Battle Renderer with aligned
 * Retina 2D tactical HUD overlay.
 *
 * Returns `null` cleanly if WebGL 2 is unavailable or initialization fails so
 * `boot.js` seamlessly falls back to Canvas2D.
 */
export function createWebGL2BattleRenderer(canvas, hudOverlayCanvas = null) {
  if (!canvas || typeof canvas.getContext !== 'function') return null;

  const glBundle = createGLContext(canvas);
  if (!glBundle || !glBundle.gl) return null;
  const gl = glBundle.gl;

  const palette = readCssPalette(globalThis.document);
  const initQuality = getDynamicQuality(canvas, glBundle.caps);
  let lastTexSize = initQuality.texSize;

  let biomePbrCache = createBiomePBRCache(gl, 4, { texSize: initQuality.texSize });
  let actorAtlasCache = createActorAtlasCache(gl, { maxEntries: 240 });
  let world3d = createWorld3D(gl, biomePbrCache, CAMERA_3D);
  let actors3d = createActors3D(gl, actorAtlasCache, CAMERA_3D);
  let vfx3d = createVfx3D(gl);
  let postprocess = createPostProcessor(gl, Math.max(2, canvas.width || 360), Math.max(2, canvas.height || 640), glBundle.useHalfFloat);
  const menuCamera = createMenuCameraController('battle');
  let environment = null;
  const sampleActors = createActorSampler();
  let activeToneMapMode = 'agx';
  let activeAgxPunch = 1.0;

  if (!world3d || !actors3d || !vfx3d || !postprocess) {
    world3d?.dispose();
    actors3d?.dispose();
    vfx3d?.dispose();
    postprocess?.dispose();
    environment?.dispose();
    environment = null;
    biomePbrCache?.dispose();
    actorAtlasCache?.dispose();
    glBundle.dispose();
    return null;
  }

  // --- Aligned Transparent Retina 2D HUD Overlay Canvas ---
  let overlayCanvas = hudOverlayCanvas || null;
  let ownsOverlay = false;
  let overlayCtx = null;

  function ensureOverlayCanvas() {
    if (!overlayCanvas && typeof globalThis.document !== 'undefined' && canvas.parentElement) {
      try {
        const parent = canvas.parentElement;
        if (typeof globalThis.getComputedStyle === 'function') {
          const pos = globalThis.getComputedStyle(parent).position;
          if (!pos || pos === 'static') parent.style.position = 'relative';
        }
        const ov = globalThis.document.createElement('canvas');
        ov.className = 'ff-gl-hud-overlay';
        ov.setAttribute('aria-hidden', 'true');
        ov.style.position = 'absolute';
        ov.style.inset = '0';
        ov.style.width = '100%';
        ov.style.height = '100%';
        ov.style.pointerEvents = 'none';
        ov.style.zIndex = '2';
        parent.appendChild(ov);
        overlayCanvas = ov;
        ownsOverlay = true;
      } catch {
        overlayCanvas = null;
      }
    }
    if (overlayCanvas && !overlayCtx && typeof overlayCanvas.getContext === 'function') {
      try {
        overlayCtx = overlayCanvas.getContext('2d', { willReadFrequently: initQuality.isSoftware });
      } catch {
        overlayCtx = null;
      }
    }
  }
  ensureOverlayCanvas();

  // --- Renderer Runtime & Feedback State ---
  const lightCollector = createLightCollector();
  const heroAnchor3D = new Float32Array(3);
  const heroMuzzle3D = new Float32Array(3);
  const rangePos3D = new Float32Array(3);

  const hits = [];
  const shots = [];
  const blastFlashes = [];
  const popups = [];
  const recentFeedback = [];
  const recentKills = [];
  const xpOrbs = [];
  const enemyRecoilMap = new Map();

  let fenceAt = null;
  let wallImmuneAt = null;
  let heroShotAt = null;
  let heroShotElem = 'physical';
  let heroAimAngle = -Math.PI / 2;
  let heroAimTarget = -Math.PI / 2;
  let gatlingSpinVel = 1.4;
  let gatlingBarrelAngle = 0;
  let camX = 0, camY = 0, camVx = 0, camVy = 0;
  let pitchRecoil = 0;
  let caSpike = 0;
  let hitStopUntil = 0;
  let lastHitStopAt = -1000;
  let slowmoUntil = 0;
  let slowmoScale = 1.0;
  let visualClock = 0;
  let bossThreatAt = null;
  let bossIntro = null;
  let surgePulseAt = null;
  let xpArriveAt = null;
  let overdriveZoom = 0;
  let overdriveReadyNotified = false;
  let wallPrevRatio = 1.0;
  let wallGhostRatio = 1.0;
  let wallGhostHoldUntil = 0;
  let wallWasLow = false;
  let hasDraggedAim = false;
  let prevManualAimActive = false;
  let lastPhase = null;
  let lastHapticAt = -1000;
  let lastReducedMotion = false;
  let lastParticleScale = initQuality.particleScale;
  let lastWaveNum = 0;
  let activeBanner = null;
  let lastComboCount = 0;
  let comboPopAt = null;
  let runId = null;
  let seenRun = false;
  let lastFrameMs = null;
  let lastStateRef = null;
  let lastCam = null;

  // Stats telemetry
  let frameInterval = 0;
  let previousMenu = false;
  let statDrawCalls = 0;
  let statLights = 0;
  let statParticles = 0;
  let statActors = 0;
  let statDpr = 1;
  let statFrameMs = 16.6;
  let statQuality = initQuality;
  let disposed = false;

  let view = {
    cssW: ARENA.width,
    cssH: ARENA.height,
    width: canvas.width || ARENA.width,
    height: canvas.height || ARENA.height,
    dpr: 1,
    offsetX: 0,
    offsetY: 0,
    destW: ARENA.width,
    destH: ARENA.height,
  };

  function skipBossIntro() {
    if (bossIntro && !bossIntro.skipped) {
      bossIntro.skipped = true;
    }
  }

  const handleCanvasPointerDown = () => {
    skipBossIntro();
  };
  if (typeof canvas.addEventListener === 'function') {
    canvas.addEventListener('pointerdown', handleCanvasPointerDown, { passive: true });
  }

  function resetCues() {
    hits.length = 0;
    shots.length = 0;
    blastFlashes.length = 0;
    popups.length = 0;
    recentFeedback.length = 0;
    recentKills.length = 0;
    xpOrbs.length = 0;
    enemyRecoilMap.clear();
    fenceAt = null;
    wallImmuneAt = null;
    heroShotAt = null;
    heroShotElem = 'physical';
    heroAimAngle = -Math.PI / 2;
    heroAimTarget = -Math.PI / 2;
    camX = 0; camY = 0; camVx = 0; camVy = 0;
    pitchRecoil = 0;
    caSpike = 0;
    hitStopUntil = 0;
    lastHitStopAt = -1000;
    slowmoUntil = 0;
    slowmoScale = 1.0;
    bossThreatAt = null;
    bossIntro = null;
    surgePulseAt = null;
    xpArriveAt = null;
    overdriveZoom = 0;
    overdriveReadyNotified = false;
    wallPrevRatio = 1.0;
    wallGhostRatio = 1.0;
    wallGhostHoldUntil = 0;
    wallWasLow = false;
    prevManualAimActive = false;
    lastPhase = null;
    lastWaveNum = 0;
    activeBanner = null;
    lastComboCount = 0;
    comboPopAt = null;
    vfx3d?.clear();
  }

  function safeHaptic(pattern, at, reduced, minGapMs = 70) {
    if (reduced || !pattern) return;
    if (at - lastHapticAt < minGapMs) return;
    lastHapticAt = at;
    triggerHaptic(pattern, false);
  }

  function kickCamera(dx, dy, maxDisp = 8.5) {
    if (lastReducedMotion) return;
    camVx = clamp(camVx + dx * 22, -260, 260);
    camVy = clamp(camVy + dy * 22, -260, 260);
    camX = clamp(camX + dx * 0.42, -maxDisp, maxDisp);
    camY = clamp(camY + dy * 0.42, -maxDisp, maxDisp);
  }

  function kickFromWorld(wx, wy, strength = 3.0) {
    if (lastReducedMotion) return;
    const p = projectPoint(finite(wx) ?? CAMERA_3D.vanishX, clamp(finite(wy) ?? 300, CAMERA_3D.worldMinY, ARENA.fenceY), 0);
    let dx = CAMERA_3D.vanishX - p.sx;
    let dy = 360 - p.sy;
    const len = Math.hypot(dx, dy);
    if (len > 4) { dx /= len; dy /= len; } else { dx = 0; dy = 1; }
    kickCamera(dx * strength * 0.72, (dy * 0.55 + 0.55) * strength);
    pitchRecoil = clamp(pitchRecoil + strength * 0.0045, -0.05, 0.05);
    caSpike = Math.max(caSpike, clamp(strength * 0.0018, 0, 0.014));
  }

  function triggerHitStop(at, durationMs, force = false) {
    if (lastReducedMotion) return;
    const dur = force ? clamp(durationMs, 24, 340) : clamp(durationMs, 24, 60);
    if (!force && (at - lastHitStopAt) < 320) return;
    hitStopUntil = Math.max(hitStopUntil, at + dur);
    lastHitStopAt = at;
  }

  function triggerSlowMo(at, slowmoTuple, delayMs = 0) {
    if (lastReducedMotion || !Array.isArray(slowmoTuple) || slowmoTuple.length < 2) return;
    const sc = clamp(Number(slowmoTuple[0]) || 1, 0.08, 1);
    const dur = Math.max(0, Number(slowmoTuple[1]) || 0);
    if (dur <= 0) return;
    const endAt = at + delayMs + dur;
    if (endAt >= slowmoUntil) {
      slowmoUntil = endAt;
      slowmoScale = sc;
    }
  }

  function showBanner(at, cfg) {
    const prio = cfg.priority ?? 1;
    if (activeBanner && (at - activeBanner.at) < activeBanner.duration && (activeBanner.priority ?? 1) > prio) return;
    activeBanner = {
      at,
      duration: cfg.duration || 1800,
      priority: prio,
      compact: Boolean(cfg.compact),
      isWaveClear: Boolean(cfg.isWaveClear),
      color: cfg.color || '#ffd858',
      accent: cfg.accent || '#38f6ff',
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

  function pushPopup(at, data) {
    pushCapped(popups, {
      at,
      lastHitAt: at,
      popKickAt: at,
      hitCount: 1,
      targetId: data.targetId || null,
      life: data.life || 0.72,
      wx: finite(data.wx) ?? HERO_POS.x,
      wy: finite(data.wy) ?? 260,
      jitterX: (Math.random() - 0.5) * 14,
      amount: data.amount || 0,
      crit: Boolean(data.crit),
      pointBlank: Boolean(data.pointBlank),
      farFalloff: Boolean(data.farFalloff),
      color: data.color || '#ffffff',
      isTag: Boolean(data.isTag),
      textEn: data.textEn || '',
      textZh: data.textZh || '',
      scaleMul: data.scaleMul || 1,
    }, MAX_POPUPS);
  }

  function spawnXpOrbsFromEvent(ev, at, reduced) {
    if (reduced) {
      xpArriveAt = at;
      return;
    }
    const wx = finite(ev.x) ?? HERO_POS.x;
    const wy = clamp(finite(ev.y) ?? 280, CAMERA_3D.worldMinY, ARENA.fenceY);
    const p = projectPoint(wx, wy, 16);
    const count = ev.isBoss ? 6 : ev.isElite ? 3 : 1;
    for (let k = 0; k < count; k += 1) {
      const spreadAngle = (Math.random() - 0.5) * Math.PI * 1.4;
      const spreadDist = 26 + Math.random() * 44;
      const midX = (p.sx + XP_TARGET_SX) * 0.5 + Math.cos(spreadAngle) * spreadDist;
      const midY = (p.sy + XP_TARGET_SY) * 0.5 + Math.sin(spreadAngle) * spreadDist * 0.65;
      pushCapped(xpOrbs, {
        sx: p.sx + (Math.random() - 0.5) * 10,
        sy: p.sy + (Math.random() - 0.5) * 10,
        cx: clamp(midX, 16, ARENA.width - 16),
        cy: clamp(midY, 44, ARENA.height - 60),
        progress: 0,
        duration: 0.46 + Math.random() * 0.16 + k * 0.04,
        radius: ev.isBoss ? 3.8 : ev.isElite ? 3.1 : 2.4,
      }, MAX_XP_ORBS);
    }
  }

  function triggerTerminalCinematic(phase, at, reduced) {
    const fb = getFeedback(phase, reduced);
    if (!fb) return;
    if (fb.hitstop && !reduced) {
      triggerHitStop(at, fb.hitstop, true);
    }
    if (fb.slowmo && !reduced) {
      triggerSlowMo(at, fb.slowmo, fb.hitstop || 0);
    }
    safeHaptic(fb.haptic, at, reduced, 0);
    const isWin = phase === 'victory';
    showBanner(at, {
      priority: 4,
      duration: 1800,
      color: isWin ? (palette.gold || '#ffd858') : (palette.danger || '#ff3a5c'),
      accent: isWin ? (palette.cyan || '#38f2ff') : '#ff9638',
      titleEn: translate('en', isWin ? 'victoryBanner' : 'defeatBanner'),
      titleZh: translate('zh', isWin ? 'victoryBanner' : 'defeatBanner'),
    });
  }

  // Handle WebGL context restore cleanly!
  glBundle.onContextRestored(() => {
    if (disposed) return;
    biomePbrCache?.clear();
    actorAtlasCache?.clear();
    world3d?.dispose();
    actors3d?.dispose();
    vfx3d?.dispose();
    postprocess?.dispose();
    environment?.dispose();
    environment = null;

    const q = getDynamicQuality(canvas, glBundle.caps);
    lastTexSize = q.texSize;
    biomePbrCache = createBiomePBRCache(gl, 4, { texSize: q.texSize });
    actorAtlasCache = createActorAtlasCache(gl, { maxEntries: 240 });
    world3d = createWorld3D(gl, biomePbrCache, CAMERA_3D);
    actors3d = createActors3D(gl, actorAtlasCache, CAMERA_3D);
    vfx3d = createVfx3D(gl);
    postprocess = createPostProcessor(gl, Math.max(2, canvas.width || 360), Math.max(2, canvas.height || 640), glBundle.useHalfFloat);
    if (postprocess) {
      postprocess.setToneMapMode?.(activeToneMapMode);
      postprocess.setAgxPunch?.(activeAgxPunch);
    }
  });

  function measureCanvasBox() {
    if (typeof canvas.getBoundingClientRect === 'function') {
      const r = canvas.getBoundingClientRect();
      if (r && r.width > 2 && r.height > 2) {
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      }
    }
    return {
      left: 0,
      top: 0,
      width: canvas.clientWidth || canvas.width || ARENA.width,
      height: canvas.clientHeight || canvas.height || ARENA.height,
    };
  }

  function updateViewMetrics(cssW, cssH, devW, devH, dpr) {
    const fit = Math.min(devW / ARENA.width, devH / ARENA.height);
    const scale = fit > 0 ? fit : 1;
    const destW = Math.max(1, Math.round(ARENA.width * scale));
    const destH = Math.max(1, Math.round(ARENA.height * scale));
    view = {
      cssW,
      cssH,
      width: devW,
      height: devH,
      dpr,
      offsetX: Math.round((devW - destW) / 2),
      offsetY: Math.round((devH - destH) / 2),
      destW,
      destH,
    };
  }

  function resize(cssW, cssH, dpr) {
    if (disposed || glBundle.isLost()) return view;
    const box = measureCanvasBox();
    const wCss = finite(cssW) != null && cssW > 1 ? cssW : box.width;
    const hCss = finite(cssH) != null && cssH > 1 ? cssH : box.height;
    const dprCap = finite(dpr) != null && dpr > 0 ? dpr : 2.5;

    const info = resizeCanvasAdaptive(gl, canvas, wCss, hCss, dprCap, {
      adaptive: finite(dpr) == null,
    });
    statDpr = info.dpr;
    if (info.quality) statQuality = info.quality;

    if (postprocess && (postprocess.width !== info.width || postprocess.height !== info.height)) {
      postprocess.resize(info.width, info.height);
    }

    ensureOverlayCanvas();
    const hud = overlaySize(info);
    if (overlayCanvas && (overlayCanvas.width !== hud.width || overlayCanvas.height !== hud.height)) {
      overlayCanvas.width = hud.width;
      overlayCanvas.height = hud.height;
    }

    updateViewMetrics(info.cssWidth, info.cssHeight, info.width, info.height, info.dpr);
    return view;
  }

  function ingestEvents(events, opts = null) {
    if (disposed || !Array.isArray(events) || events.length === 0) return;
    const at = nowMs();
    const reduced = opts && typeof opts === 'object' && opts.reducedMotion != null
      ? Boolean(opts.reducedMotion)
      : lastReducedMotion;
    if (opts && typeof opts === 'object' && opts.reducedMotion != null) {
      lastReducedMotion = reduced;
    }
    let killsInBatch = 0;

    // FIX: honor actual reducedMotion & dynamic particleScale (never hardcoded false!)
    vfx3d?.ingestEvents(events, lastStateRef, {
      cameraCfg: CAMERA_3D,
      muzzle3D: heroMuzzle3D,
      aimAngle: heroAimAngle,
      reduced,
      particleScale: lastParticleScale,
    });

    const maxEv = Math.min(events.length, 160);
    for (let i = events.length - maxEv; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev || !ev.type) continue;
      const type = ev.type;

      if (type === 'xp_orb') {
        spawnXpOrbsFromEvent(ev, at, reduced);
      } else if (type === 'hit' || type === 'kill' || type === 'enemy_kill') {
        const isKill = type === 'kill' || type === 'enemy_kill';
        const isCrit = Boolean(ev.crit || ev.isCrit);
        const isPB = ev.pointBlank === true;
        const targetId = idOf(ev.targetId, ev.enemyId, typeof ev.target === 'string' ? ev.target : null);

        pushCapped(hits, {
          at,
          crit: isCrit,
          kill: isKill,
          x: finite(ev.x),
          y: finite(ev.y),
          targetId,
        }, MAX_HITS);

        // Enemy hit recoil fallback tracking (in sync with combat.js enemy.hitRecoil)
        if (type === 'hit' && targetId && !ev.isDot) {
          const fbKey = isPB ? 'point_blank' : isCrit ? 'crit' : 'hit';
          const fb = getFeedback(fbKey, reduced);
          const prevR = enemyRecoilMap.get(targetId);
          const boost = isPB ? 1.0 : isCrit ? 0.9 : 0.55;
          enemyRecoilMap.set(targetId, {
            recoil: Math.min(1, (prevR ? prevR.recoil : 0) + boost),
            at,
          });
          if (enemyRecoilMap.size > 160) {
            const oldestKey = enemyRecoilMap.keys().next().value;
            enemyRecoilMap.delete(oldestKey);
          }
          if (fb?.shake > 0 && !reduced) {
            kickFromWorld(ev.x, ev.y, fb.shake * 8.5);
          }
          if (fb?.haptic) safeHaptic(fb.haptic, at, reduced, 110);
        }

        // Aggregate rapid hits only within the same target and feedback class.
        const dmg = finite(ev.amount) ?? finite(ev.damage) ?? 0;
        if (type === 'hit' && dmg >= 1 && finite(ev.x) != null && finite(ev.y) != null) {
          let aggregated = false;
          if (targetId) {
            for (let pIdx = popups.length - 1; pIdx >= 0; pIdx -= 1) {
              const existing = popups[pIdx];
              if (
                existing
                && !existing.isTag
                && existing.crit === isCrit
                && existing.pointBlank === isPB
                && existing.farFalloff === (ev.farFalloff === true)
                && existing.targetId === targetId
                && (at - existing.lastHitAt) <= DMG_AGG_WINDOW_MS
              ) {
                existing.amount += dmg;
                existing.hitCount = (existing.hitCount || 1) + 1;
                existing.lastHitAt = at;
                existing.at = Math.max(existing.at, at - 220);
                existing.popKickAt = at;
                existing.wx = ev.x;
                existing.wy = ev.y;
                existing.life = Math.max(existing.life, 0.68);
                aggregated = true;
                break;
              }
            }
          }
          if (!aggregated) {
            const elem = String(ev.element || ev.damageType || 'physical').toLowerCase();
            pushPopup(at, {
              targetId,
              wx: ev.x,
              wy: ev.y,
              amount: dmg,
              crit: isCrit,
              pointBlank: isPB,
              farFalloff: ev.farFalloff === true,
              color: isCrit ? (palette.gold || '#ffe458') : ((isColorblindMode() ? getElementHudMap(true)[elem] : palette.elements?.[elem]) || ELEM_TEXT_COL[elem] || '#f8fafc'),
              life: isPB ? 0.78 : ev.farFalloff ? 0.56 : isCrit ? 0.74 : 0.62,
            });
          }
        }

        if (isKill) {
          killsInBatch += 1;
          recentKills.push(at);
          if (recentKills.length > 24) recentKills.shift();
          if (ev.isBoss) {
            const bfb = getFeedback('boss_kill', reduced);
            kickFromWorld(ev.x, ev.y, (bfb?.shake || 0.65) * 9.5);
            triggerHitStop(at, bfb?.hitstop || 300, true);
            triggerSlowMo(at, bfb?.slowmo, bfb?.hitstop || 300);
            safeHaptic(bfb?.haptic, at, reduced, 0);
            addBlastFlash(at, ev.x, ev.y, '#ff4868', 165, 460, 1.4);
            showBanner(at, {
              priority: 3,
              duration: 1850,
              color: palette.gold || '#ffd858',
              accent: palette.cyan || '#38f2ff',
              titleEn: translate('en', 'bossDown'),
              titleZh: translate('zh', 'bossDown'),
            });
          }
        }
      } else if (type === 'boss_warning') {
        const fb = getFeedback('boss_warning', reduced);
        bossThreatAt = at;
        bossIntro = {
          at,
          duration: fb?.introMs || 1500,
          zoomPeak: reduced ? 0 : (fb?.zoom || 0.07),
          bossKind: ev.bossKind || ev.bossId || null,
          bossName: ev.bossName || null,
          tier: ev.tier || null,
          weaknesses: Array.isArray(ev.weaknesses) ? ev.weaknesses : [],
          resists: Array.isArray(ev.resists) ? ev.resists : [],
          wave: ev.wave || null,
          skipped: false,
        };
        if (fb?.shake && !reduced) kickCamera(0, fb.shake * 14);
        caSpike = Math.max(caSpike, reduced ? 0 : 0.009);
        safeHaptic(fb?.haptic, at, reduced, 0);
      } else if (type === 'level_up') {
        const fb = getFeedback('level_up', reduced);
        xpArriveAt = at;
        triggerSlowMo(at, fb?.slowmo, 0);
        safeHaptic(fb?.haptic, at, reduced, 80);
        showBanner(at, {
          priority: 2,
          compact: true,
          duration: 1150,
          color: palette.cyan || '#38f2ff',
          accent: palette.gold || '#ffd858',
          titleEn: `${translate('en', 'levelUpCue')} Lv.${ev.level || ''}`.trim(),
          titleZh: `${translate('zh', 'levelUpCue')} Lv.${ev.level || ''}`.trim(),
        });
      } else if (type === 'victory' || type === 'defeat') {
        triggerTerminalCinematic(type, at, reduced);
      } else if (type === 'popup') {
        const st = POPUP_STYLES[ev.tag];
        const pin = projectPoint(finite(ev.x) ?? HERO_POS.x, finite(ev.y) ?? 260, 18);
        if (st && admitFeedback(recentFeedback,ev.tag,pin.sx,pin.sy,at*.001)) {
          pushPopup(at, {
            wx: finite(ev.x) ?? HERO_POS.x,
            wy: finite(ev.y) ?? 260,
            isTag: true,
            textEn: st.en,
            textZh: st.zh,
            color: st.color,
            crit: Boolean(st.crit),
            scaleMul: st.scale,
            life: st.life,
          });
        }
        if (ev.tag === 'instakill') {
          kickFromWorld(ev.x, ev.y, 4.8);
          triggerHitStop(at, 34, false);
          addBlastFlash(at, ev.x, ev.y, '#ff3a52', 110, 280, 1.15);
        } else if (ev.tag === 'enrage') {
          kickCamera(0, 3.8);
          addBlastFlash(at, ev.x, ev.y, '#ff3458', 120, 340, 1.0);
        } else if (ev.tag === 'wall_immune') {
          wallImmuneAt = at;
          kickCamera(0, -2.2);
          triggerHitStop(at, 28, false);
        }
      } else if (type === 'shot') {
        pushCapped(shots, {
          at,
          sourceId: idOf(ev.sourceId, ev.unitId, typeof ev.source === 'string' ? ev.source : null),
        }, MAX_SHOTS);
        const isHero = ev.towerType === 'hero' || (Array.isArray(ev.tags) && ev.tags.includes('hero')) || finite(ev.angle) != null || ev.element != null;
        if (isHero) {
          heroShotAt = at;
          if (ev.element) heroShotElem = String(ev.element).toLowerCase();
          const tx = finite(ev.targetX) ?? finite(ev.tx);
          const ty = finite(ev.targetY) ?? finite(ev.ty);
          const heroP = projectPoint(HERO_POS.x, HERO_POS.y, 0);
          const pivotY = (heroP.sy + HERO_ANCHOR_Y_OFFSET) - 46 * heroP.scale;
          if (tx != null && ty != null) {
            const tp = projectPoint(tx, clamp(ty, CAMERA_3D.worldMinY, ARENA.fenceY), 14);
            heroAimTarget = clamp(Math.atan2(tp.sy - pivotY, tp.sx - heroP.sx), -Math.PI * 0.94, -Math.PI * 0.06);
          } else if (finite(ev.angle) != null) {
            const projTx = HERO_POS.x + Math.cos(ev.angle) * 260;
            const projTy = clamp(HERO_POS.y + Math.sin(ev.angle) * 260, 0, ARENA.fenceY);
            const tp = projectPoint(projTx, projTy, 14);
            heroAimTarget = clamp(Math.atan2(tp.sy - pivotY, tp.sx - heroP.sx), -Math.PI * 0.94, -Math.PI * 0.06);
          }
          const mag = ev.element && ev.element !== 'physical' ? 0.78 : 0.52;
          kickCamera(-Math.cos(heroAimTarget) * mag * 0.5, -Math.sin(heroAimTarget) * mag, 3.0);
          if (!reduced) pitchRecoil = clamp(pitchRecoil + 0.0022, -0.04, 0.04);
        }
      } else if (type === 'skill_cast') {
        const sk = String(ev.skillId || '');
        if (sk === 'airstrike') {
          kickFromWorld(ev.x, ev.y, ev.evolved ? 7.2 : 4.6);
          if (ev.evolved) triggerHitStop(at, 44, false);
          addBlastFlash(at, ev.x, ev.y, '#ff6828', ev.evolved ? 175 : 130, 380, 1.3);
        } else if (sk === 'thermobaric' || sk === 'fuel_bomb') {
          kickFromWorld(ev.x, ev.y, ev.evolved ? 4.2 : 2.8);
          addBlastFlash(at, ev.x, ev.y, '#ff7828', 115, 280, 1.0);
        } else if (sk === 'high_energy_ray' || sk === 'guided_laser') {
          kickCamera(0, 2.4);
          addBlastFlash(at, ev.x, ev.y, '#d86eff', 120, 260, 0.95);
        } else if (sk === 'electro_pierce' || sk === 'arc_electron') {
          addBlastFlash(at, ev.x, ev.y, '#5ce4ff', 95, 220, 0.9);
        } else if (sk === 'dry_ice' || sk === 'ice_storm') {
          addBlastFlash(at, ev.x, ev.y, '#64f0ff', 100, 240, 0.85);
        }
      } else if (type === 'wall_hit' || type === 'fence_hit') {
        if (ev.blockedByImmunity || ev.blockedByShield) {
          wallImmuneAt = at;
          kickCamera(0, -2.4);
          triggerHitStop(at, 28, false);
          addBlastFlash(at, ev.x ?? HERO_POS.x, ARENA.fenceY, '#5cf0ff', 90, 220, 0.85);
        } else if (!ev.deflected) {
          const fb = getFeedback('fence_hit', reduced);
          fenceAt = at;
          wallGhostHoldUntil = Math.max(wallGhostHoldUntil, at + (fb?.ghostDelayMs || 300));
          const dmg = finite(ev.amount) ?? finite(ev.damage) ?? 0;
          kickCamera(Math.sin(at * 0.05) * 0.9, dmg > 120 ? 5.6 : (fb?.shake || 0.24) * 14);
          if (!reduced) caSpike = Math.max(caSpike, 0.0085);
          safeHaptic(fb?.haptic, at, reduced, 140);
        }
      } else if (type === 'wall_immune') {
        wallImmuneAt = at;
        kickCamera(0, -2.2);
      } else if (type === 'wall_skill' || type === 'fence_surge') {
        kickCamera(0, -4.4);
        addBlastFlash(at, HERO_POS.x, ARENA.fenceY - 24, ev.wallSkillId === 'fire_moat' ? '#ff5e22' : '#4cf2ff', 150, 320, 1.15);
      } else if (type === 'overdrive_start') {
        const fb = getFeedback('overdrive_activate', reduced);
        kickCamera(0, -Math.max(4.5, (fb?.shake || 0.28) * 20));
        triggerSlowMo(at, fb?.slowmo, 0);
        safeHaptic(fb?.haptic, at, reduced, 0);
        if (!reduced) caSpike = Math.max(caSpike, 0.011);
        addBlastFlash(at, HERO_POS.x, ARENA.fenceY - 24, '#38f6ff', 175, 380, 1.3);
        showBanner(at, {
          priority: 2,
          duration: 1650,
          color: palette.gold || '#ffd858',
          accent: palette.cyan || '#38f6ff',
          titleEn: 'OVERDRIVE ENGAGED',
          titleZh: '超载狂热启动',
          subEn: '+45% FIRE RATE · +25% SKILL HASTE',
          subZh: '射速 +45% · 技能冷却加速 +25%',
        });
      } else if (type === 'evolution') {
        kickCamera(0, -4.4);
        addBlastFlash(at, HERO_POS.x, 300, '#ffd858', 150, 360, 1.2);
        const evoName = typeof ev.name === 'object' ? ev.name : null;
        showBanner(at, {
          priority: 3,
          duration: 2200,
          color: palette.gold || '#ffd858',
          accent: '#ff56e4',
          titleEn: 'AWAKENED!',
          titleZh: '终极觉醒!',
          subEn: evoName?.en || (typeof ev.name === 'string' ? ev.name : String(ev.cardId || '')),
          subZh: evoName?.zh || (typeof ev.name === 'string' ? ev.name : String(ev.cardId || '')),
        });
      } else if (type === 'fire_tornado') {
        kickFromWorld(ev.x, ev.y, 4.2);
        addBlastFlash(at, ev.x, ev.y, '#ff6a22', 145, 340, 1.2);
        showBanner(at, {
          priority: 2,
          duration: 1800,
          color: '#ff7a28',
          accent: '#ffe064',
          titleEn: 'FIRE TORNADO!',
          titleZh: '烈焰龙卷觉醒!',
        });
      } else if (type === 'boss_spawn' || (type === 'boss_enter' && ev.warning !== true)) {
        bossThreatAt = at;
        kickCamera(0, 4.8);
        if (!reduced) caSpike = Math.max(caSpike, 0.012);
        addBlastFlash(at, ev.x ?? HERO_POS.x, ev.y ?? 80, '#ff3458', 150, 400, 1.2);
        if (!bossIntro || bossIntro.skipped || (at - bossIntro.at) >= bossIntro.duration) {
          showBanner(at, {
            priority: 3,
            duration: 2000,
            color: palette.danger || '#ff3a62',
            accent: palette.gold || '#ffd858',
            titleEn: translate('en', 'bossIncoming'),
            titleZh: translate('zh', 'bossIncoming'),
            subEn: 'HIGH-THREAT APEX TARGET',
            subZh: '高危首领侵入防线',
          });
        }
      } else if (type === 'boss_enrage') {
        const fb = getFeedback('boss_enrage', reduced);
        bossThreatAt = at;
        kickCamera(0, (fb?.shake || 0.32) * 14);
        safeHaptic(fb?.haptic, at, reduced, 0);
        addBlastFlash(at, ev.x, ev.y, '#ff3458', 135, 360, 1.15);
        showBanner(at, {
          priority: 3,
          duration: 1900,
          color: palette.danger || '#ff364c',
          accent: '#ff9638',
          titleEn: translate('en', 'bossEnraged'),
          titleZh: translate('zh', 'bossEnraged'),
          subEn: 'PHASE 2 OVERCLOCK',
          subZh: '二阶段狂暴加速',
        });
      } else if (type === 'wave_surge' || type === 'wave_horde') {
        const fb = getFeedback('wave_surge', reduced);
        surgePulseAt = at;
        kickCamera(0, (fb?.shake || 0.20) * 16);
        safeHaptic(fb?.haptic, at, reduced, 100);
        showBanner(at, {
          priority: 2,
          compact: true,
          duration: 1900,
          color: '#ff5248',
          accent: palette.gold || '#ffd858',
          titleEn: 'HORDE SURGE!',
          titleZh: '尸潮暴走！AOE清场！',
        });
      } else if (type === 'reaction' || type === 'napalm_blast' || type === 'orbital_beam' || type === 'em_strike' || type === 'corpse_explode') {
        const col = type === 'orbital_beam' ? '#68f2ff' : type === 'em_strike' ? '#ffe84c' : '#ff6c24';
        kickFromWorld(ev.x, ev.y, 2.8);
        addBlastFlash(at, ev.x, ev.y, col, 115, 260, 1.0);
      }
    }

    if (killsInBatch > 0) {
      let burst = 0;
      for (let i = recentKills.length - 1; i >= 0; i -= 1) {
        if (at - recentKills[i] <= 140) burst += 1;
        else break;
      }
      if (burst >= 5 && !reduced) {
        triggerHitStop(at, 30, false);
        kickCamera(0, -2.5);
        caSpike = Math.max(caSpike, 0.007);
      }
    }
  }

  function enemyFlashOf(enemy, now, span) {
    let best = Number.isFinite(enemy.flashTimer) && enemy.flashTimer > 0 ? clamp(enemy.flashTimer * 6, 0, 1) : 0;
    const rad = (finite(enemy.radius) ?? 14) + 8;
    const lim = rad * rad;
    for (let i = hits.length - 1; i >= 0; i -= 1) {
      const cue = hits[i];
      const power = cueStrength(cue.at, now, cue.crit || cue.kill ? span * 1.3 : span);
      if (power <= best) continue;
      if (cue.targetId && cue.targetId === enemy.id) { best = power; continue; }
      if (cue.targetId || cue.x == null || cue.y == null) continue;
      const dx = cue.x - enemy.x;
      const dy = cue.y - enemy.y;
      if (dx * dx + dy * dy <= lim) best = power;
    }
    return best;
  }

  function enemyRecoilOf(enemy) {
    if (!enemy || enemy.id == null) return 0;
    const rec = enemyRecoilMap.get(enemy.id);
    return rec ? rec.recoil : 0;
  }

  function unitFlashOf(unitId, now, span) {
    if (!unitId) return 0;
    let best = 0;
    for (let i = shots.length - 1; i >= 0; i -= 1) {
      if (shots[i].sourceId === unitId) {
        best = Math.max(best, cueStrength(shots[i].at, now, span));
      }
    }
    return best;
  }

  function renderHudOverlay(
    state, ui, now, visualTime, shakeX, shakeY, cameraZoom,
    reduced, lang, fenceFlash, aegisFlash, comboPop,
    wallHpRatio, manualAimLocked
  ) {
    if (!overlayCtx || !overlayCanvas) return;
    const ctx = overlayCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    if (!state || ui?.isMenuBackdrop) return;

    // Map logical 360x640 directly onto the exact 3D arenaViewport!
    const rx = overlayCanvas.width / view.width;
    const ry = overlayCanvas.height / view.height;
    ctx.setTransform(rx * view.destW / ARENA.width, 0, 0, ry * view.destH / ARENA.height, rx * view.offsetX, ry * view.offsetY);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, ARENA.width, ARENA.height);
    ctx.clip();

    // --- World-Space Shaken & Zoomed Overlay Layer (Diegetic HP Bars + Damage Popups + Aim Tag) ---
    ctx.save();
    if (!reduced && cameraZoom > 0.0005) {
      ctx.translate(ARENA.width * 0.5, ARENA.height * 0.5);
      ctx.scale(1 + cameraZoom, 1 + cameraZoom);
      ctx.translate(-ARENA.width * 0.5, -ARENA.height * 0.5);
    }
    if (!reduced && (Math.abs(shakeX) > 0.04 || Math.abs(shakeY) > 0.04)) {
      ctx.translate(shakeX, shakeY);
    }

    const enemies = Array.isArray(state.enemies) ? state.enemies : [];
    const targeted = Object.create(null);
    const projectiles = Array.isArray(state.projectiles) ? state.projectiles : [];
    for (let i = 0; i < projectiles.length; i += 1) {
      if (projectiles[i]?.targetId != null) targeted[projectiles[i].targetId] = true;
    }

    const massiveHorde = enemies.length > 55;
    const crowdedHorde = enemies.length > 24;
    let nonPriorityBars = 0;
    const placed = [];

    // Sort nearest first for massive-horde HP bar budget prioritization
    const living = [];
    for (let i = 0; i < enemies.length; i += 1) {
      const e = enemies[i];
      if (!e || e.dead || e.burrowed || !Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;
      living.push(e);
    }
    living.sort((a, b) => b.y - a.y);

    for (let i = 0; i < living.length; i += 1) {
      const enemy = living[i];
      const sz = enemySize(enemy);
      const air = isAirEnemy(enemy);
      const footOffset = finite(enemy.radius) ?? Math.min(sz.height * 0.38, 16);
      const footWy = clamp(enemy.y + footOffset, CAMERA_3D.worldMinY, ARENA.fenceY);
      const wz = air ? enemyAltitude(enemy) * 1.15 : (enemy.leapTimer > 0 ? Math.sin(clamp(enemy.leapTimer, 0, 1) * Math.PI) * 18 : 0);
      const proj = projectPoint(enemy.x, footWy, wz);

      const isBoss = Boolean(enemy.isBoss || enemy.kind === 'boss' || String(enemy.kind || '').startsWith('boss_'));
      const isElite = Boolean(!isBoss && enemy.isElite);
      const maxHp = Number.isFinite(enemy.maxHp) && enemy.maxHp > 0 ? enemy.maxHp : null;
      const undamaged = maxHp != null && Number.isFinite(enemy.hp) && enemy.hp >= maxHp;
      const hasWard = Number.isFinite(enemy.wardShield) && enemy.wardShield > 0;
      const fresh = enemyFlashOf(enemy, now, reduced ? 80 : FLASH_MS) > 0.35;
      const priority = isBoss || isElite || hasWard || enemy.frontierPriority;
      const marked = fresh || targeted[enemy.id] === true;

      const showBar = (!undamaged || isBoss || isElite || hasWard || enemy.frontierPriority)
        && (priority || !crowdedHorde || nonPriorityBars < (massiveHorde ? 6 : 10) || (marked && nonPriorityBars < 14));
      if (showBar && !priority) nonPriorityBars += 1;

      const sc = proj.scale;
      const uiScale = clamp(sc, 0.62, 1.15);
      const spriteTop = proj.sy - sz.height * sc * (isBoss ? 1.25 : isElite ? 1.25 : 1.04);
      const rawW = isBoss
        ? Math.min(78, Math.max(54, sz.width * 1.15))
        : isElite
          ? clamp(sz.width * 1.0, 26, 52)
          : clamp(sz.width * 0.85, 18, 44);
      const barW = Math.round(rawW * uiScale);
      const barH = (isBoss ? 5.6 : isElite ? 4.3 : 3.2) * Math.max(0.74, uiScale);
      const barY = spriteTop - (isElite ? 10 * sc : 2 * sc) - 4 * uiScale - barH;
      const barX = proj.sx - barW * 0.5;

      if (isBoss || enemy.frontierPriority) {
        reserveThreat(placed,proj.sx,barY-6,proj.sy+3,barW,isBoss);
      }
      if (showBar) {
        const low = maxHp != null && Number.isFinite(enemy.hp) && enemy.hp / maxHp <= 0.28;
        const emphasize = fresh || (!reduced && low && Math.floor(visualTime * 6) % 2 === 0);
        drawEnemyHpBar(ctx, barX, barY, barW, enemy.hp, enemy.maxHp, emphasize, isBoss, isElite, uiScale);
        if (fresh || targeted[enemy.id] === true) {
          drawTargetBrackets(ctx, barX, barY, barW, isBoss, uiScale, visualTime, reduced);
        }
      }
      if (enemy.frontier || enemy.frontierPriority) {
        drawLeaderGauge(ctx, enemy, proj.sx, barY + barH + 1, barW, state.time, reduced);
      }
      const maxIcons = crowdedHorde && !isBoss && !isElite ? 2 : 4;
      if (!crowdedHorde || priority || (showBar && marked)) {
        drawStatusChips(ctx, enemy, proj.sx, barY - 12 * uiScale, uiScale, maxIcons);
      }
    }

    const combo = state.combo?.count >= 5;
    drawDamagePopups(ctx, popups, now, reduced, lang, combo, placed);
    if (Array.isArray(state.popups) && state.popups.length) {
      const extra = [];
      for (let i = 0; i < state.popups.length; i += 1) {
        const sp = state.popups[i];
        if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
        extra.push({
          at: now - (sp.age || 0) * 1000,
          life: sp.life || 0.72,
          wx: sp.x,
          wy: sp.y,
          jitterX: 0,
          amount: sp.amount || sp.value || 0,
          crit: Boolean(sp.crit),
          pointBlank: sp.pointBlank === true,
          farFalloff: sp.farFalloff === true,
          color: sp.color || '#ffffff',
          isTag: typeof sp.text === 'string' && !Number.isFinite(sp.amount),
          textEn: sp.text || '',
          textZh: sp.text || '',
          scaleMul: 1,
        });
      }
      drawDamagePopups(ctx, extra, now, reduced, lang, combo, placed);
    }

    // Compact `+15% 暴击` / `CRIT +15%` reticle pill tag while dragging!
    drawManualAimCritTag(ctx, state, manualAimLocked, lang, palette);

    // Stage 1 Wave 1 first-time dragging-hand cue (vanishes immediately once player drags!)
    drawFirstDragTutorialCue(ctx, state, hasDraggedAim, visualTime, reduced, lang, palette);

    ctx.restore();

    // --- Stabilized Screen-Space Tactical HUD (Zero Camera Shake Jitter!) ---
    const surgePulse = surgePulseAt != null ? cueStrength(surgePulseAt, now, 950) : 0;
    drawEdgeDangerVignette(ctx, wallHpRatio, surgePulse, visualTime, reduced, palette);

    const xpArriveStr = xpArriveAt != null ? cueStrength(xpArriveAt, now, 320) : 0;
    drawXpOrbs(ctx, xpOrbs, xpArriveStr, reduced, palette);

    drawBossCornerBrackets(ctx, bossThreatAt, now, reduced);
    drawBossIntroOverlay(ctx, bossIntro, now, reduced, lang, palette);
    drawKillStreakHud(ctx, state, comboPop, reduced, lang);
    if (state.phase !== 'draft') {
      drawBannerHud(ctx, activeBanner, now, reduced, lang);
    }
    drawBottomWallHpBar(ctx, state, visualTime, fenceFlash, aegisFlash, wallGhostRatio, reduced, lang, palette);

    ctx.restore();
  }

  function render(state, opts = {}) {
    if (disposed || glBundle.isLost()) return;
    const frameStart = nowMs();
    const ui = opts && typeof opts === 'object' ? opts : {};
    const reduced = Boolean(ui.settings?.reducedMotion || ui.reducedMotion);
    state = sampleActors(state, reduced);
    lastReducedMotion = reduced;
    const lang = ui.lang || ui.language || ui.settings?.language
      || state?.profileSnapshot?.language || state?.profileSnapshot?.settings?.language || 'en';

    resize();
    const now = frameStart;
    // Physics and camera integration clamp large deltas. Display cadence must
    // use the actual interval (including GPU back-pressure), not that clamp.
    const elapsedMs = lastFrameMs == null ? 0 : now - lastFrameMs;
    const frameDt = elapsedMs > 0 ? clamp(elapsedMs / 1000, 0.001, 0.1) : 1 / 60;
    lastFrameMs = now;
    const menu = !!ui.isMenuBackdrop;
    const consecutive = previousMenu === menu && elapsedMs > 0 && elapsedMs <= 1200;
    if (!consecutive || !frameInterval) frameInterval = consecutive ? elapsedMs : 0;
    else frameInterval += .12 * (elapsedMs - frameInterval);
    previousMenu = menu;

    // 4-Tier Dynamic Quality Controller (`ultra` | `high` | `balanced` | `lite`)
    const dynQ = getDynamicQuality(canvas, glBundle.caps);
    statQuality = dynQ;
    lastParticleScale = dynQ.particleScale;
    if (dynQ.texSize !== lastTexSize && biomePbrCache?.setTexSize) {
      biomePbrCache.setTexSize(dynQ.texSize);
      lastTexSize = dynQ.texSize;
    }

    // Prune transient cues
    pruneList(hits, now);
    pruneList(shots, now);
    pruneList(blastFlashes, now);
    if (fenceAt != null && now - fenceAt > CUE_MS) fenceAt = null;
    if (wallImmuneAt != null && now - wallImmuneAt > 260) wallImmuneAt = null;
    if (heroShotAt != null && now - heroShotAt > 460) heroShotAt = null;
    if (bossThreatAt != null && now - bossThreatAt > 1600) bossThreatAt = null;
    if (surgePulseAt != null && now - surgePulseAt > 1000) surgePulseAt = null;
    if (xpArriveAt != null && now - xpArriveAt > 360) xpArriveAt = null;
    if (comboPopAt != null && now - comboPopAt > 240) comboPopAt = null;
    if (activeBanner && now - activeBanner.at > activeBanner.duration) activeBanner = null;
    if (bossIntro && (bossIntro.skipped || (now - bossIntro.at) >= bossIntro.duration)) bossIntro = null;
    while (recentKills.length > 0 && now - recentKills[0] > 300) recentKills.shift();
    let pw = 0;
    for (let i = 0; i < popups.length; i += 1) {
      if ((now - popups[i].at) / 1000 < popups[i].life) popups[pw++] = popups[i];
    }
    popups.length = pw;

    // Decay renderer-side enemy recoil fallback map smoothly
    if (enemyRecoilMap.size > 0) {
      for (const [eid, rec] of enemyRecoilMap.entries()) {
        rec.recoil = Math.max(0, rec.recoil - frameDt * 6.5);
        if (rec.recoil <= 0.005 || (now - rec.at) > 400) enemyRecoilMap.delete(eid);
      }
    }

    // Reset cues cleanly on run transition, detect terminal phase transitions & wave clears
    if (state && seenRun && state.runId !== runId) {
      resetCues();
      visualClock = finite(state.time) ?? 0;
    }
    if (state) {
      seenRun = true;
      runId = state.runId;
      lastStateRef = state;

      // Detect victory / defeat phase transition for guaranteed 0.3s hitstop + 0.25x slow-mo!
      if (lastPhase === 'playing' && (state.phase === 'victory' || state.phase === 'defeat')) {
        triggerTerminalCinematic(state.phase, now, reduced);
      }
      lastPhase = state.phase || lastPhase;

      // Overdrive-ready haptic notification on reaching 100%
      const odCharge = finite(state.overdrive?.charge) ?? 0;
      const odMax = finite(state.overdrive?.maxCharge) ?? 100;
      const odReady = odMax > 0 && odCharge >= odMax && !((state.overdrive?.activeTimer || 0) > 0);
      if (odReady && !overdriveReadyNotified) {
        overdriveReadyNotified = true;
        const odFb = getFeedback('overdrive_ready', reduced);
        safeHaptic(odFb?.haptic, now, reduced, 150);
      } else if (!odReady) {
        overdriveReadyNotified = false;
      }

      const curWave = Number.isFinite(state.wave?.current) ? Math.floor(state.wave.current) : 0;
      if ((state.phase === 'playing' || state.phase == null) && curWave >= 1) {
        if (lastWaveNum >= 1 && curWave > lastWaveNum && !state.preview && !state.wave?.bossSpawned) {
          const prev = lastWaveNum;
          const wfb = getFeedback('wave_clear', reduced);
          if (wfb?.shake && !reduced) kickCamera(0, -wfb.shake * 10);
          showBanner(now, {
            priority: 1,
            compact: true,
            isWaveClear: true,
            duration: 1200,
            color: palette.cyan || '#42f6ff',
            accent: palette.gold || '#ffe066',
            titleEn: `WAVE ${prev} CLEARED!`,
            titleZh: `第 ${prev} 波肃清!`,
          });
        }
        lastWaveNum = curWave;
      }
    }

    // Track Bottom Wall HP 300ms delayed white trailing ghost bar & <30% low-wall heartbeat haptic
    const fence = state?.fence;
    const wallHpRatio = (fence && Number.isFinite(fence.hp) && Number.isFinite(fence.maxHp) && fence.maxHp > 0)
      ? clamp(fence.hp / fence.maxHp, 0, 1)
      : 1.0;
    if (wallHpRatio < wallPrevRatio - 0.001) {
      const fb = getFeedback('fence_hit', reduced);
      wallGhostRatio = Math.max(wallGhostRatio, wallPrevRatio);
      wallGhostHoldUntil = Math.max(wallGhostHoldUntil, now + (fb?.ghostDelayMs || 300));
    } else if (wallHpRatio > wallGhostRatio) {
      wallGhostRatio = wallHpRatio;
    } else if (now >= wallGhostHoldUntil && wallGhostRatio > wallHpRatio) {
      wallGhostRatio = Math.max(wallHpRatio, wallGhostRatio - Math.max(0.18, (wallGhostRatio - wallHpRatio) * 5.5) * frameDt);
    }
    wallPrevRatio = wallHpRatio;
    const wallIsLow = wallHpRatio < 0.30 && wallHpRatio > 0;
    if (wallIsLow && !wallWasLow) {
      const lowFb = getFeedback('fence_low', reduced);
      safeHaptic(lowFb?.haptic, now, reduced, 200);
    }
    wallWasLow = wallIsLow;

    // Render-Time Visual Slow-Mo & Hitstop (purely visual — ZERO simulation physics change!)
    const hitStopActive = !reduced && now < hitStopUntil;
    let timeScale = 1.0;
    if (hitStopActive) {
      timeScale = 0.0;
    } else if (!reduced) {
      if (state?.phase === 'draft') {
        timeScale = 0.1; // 0.1x dreamy tactical slow-mo while bottom 3-pick drawer is open!
      } else if (now < slowmoUntil) {
        timeScale = slowmoScale;
      }
    }
    const visualDt = frameDt * timeScale;
    visualClock += visualDt;
    const visualTime = visualClock;

    // Step flying magnetic cyan XP orbs (always smooth in real frame time!)
    if (xpOrbs.length > 0) {
      let ow = 0;
      for (let i = 0; i < xpOrbs.length; i += 1) {
        const o = xpOrbs[i];
        o.progress += frameDt / Math.max(0.12, o.duration);
        if (o.progress >= 1.0) {
          xpArriveAt = now;
        } else {
          xpOrbs[ow++] = o;
        }
      }
      xpOrbs.length = ow;
    }

    // Damped-spring directional camera shake + recoil decay
    if (reduced) {
      camX = 0; camY = 0; camVx = 0; camVy = 0;
      pitchRecoil = 0;
      caSpike = 0;
    } else {
      if (camX !== 0 || camY !== 0 || camVx !== 0 || camVy !== 0) {
        const subDt = Math.min(frameDt, 0.05) * 0.5;
        for (let s = 0; s < 2; s += 1) {
          camVx += (-340 * camX - 26 * camVx) * subDt;
          camVy += (-340 * camY - 26 * camVy) * subDt;
          camX = clamp(camX + camVx * subDt, -9, 9);
          camY = clamp(camY + camVy * subDt, -9, 9);
        }
        if (Math.abs(camX) < 0.04 && Math.abs(camVx) < 0.25) { camX = 0; camVx = 0; }
        if (Math.abs(camY) < 0.04 && Math.abs(camVy) < 0.25) { camY = 0; camVy = 0; }
      }
      pitchRecoil *= Math.exp(-16 * frameDt);
      if (Math.abs(pitchRecoil) < 0.0002) pitchRecoil = 0;
      caSpike *= Math.exp(-10 * frameDt);
      if (caSpike < 0.0001) caSpike = 0;
    }

    // Smooth camera zoom: Overdrive (+5%) + Skippable 1.5s Boss Intro (+6..7% push & pull-back!)
    const overdriveActive = Boolean((state?.overdrive?.activeTimer || 0) > 0);
    const odZoomTarget = (!reduced && overdriveActive) ? (getFeedback('overdrive_activate', false)?.zoom || 0.05) : 0;
    overdriveZoom += (odZoomTarget - overdriveZoom) * Math.min(1, frameDt * 7.5);
    if (Math.abs(overdriveZoom) < 0.0003) overdriveZoom = 0;

    let bossIntroZoom = 0;
    if (!reduced && bossIntro && !bossIntro.skipped) {
      const bAge = now - bossIntro.at;
      const bDur = bossIntro.duration || 1500;
      if (bAge >= 0 && bAge < bDur) {
        const pIntro = bAge / bDur;
        const env = pIntro < 0.30
          ? MOTION.ease.inOutQuad(pIntro / 0.30)
          : pIntro < 0.72
            ? 1.0
            : MOTION.ease.inOutQuad(1 - (pIntro - 0.72) / 0.28);
        bossIntroZoom = env * (bossIntro.zoomPeak || 0.07);
      }
    }
    const cameraZoom = reduced ? 0 : Math.min(0.11, overdriveZoom + bossIntroZoom);

    // Combo pop tracking
    const curCombo = Number.isFinite(state?.combo?.count) ? Math.floor(state.combo.count) : 0;
    if (curCombo > lastComboCount && curCombo >= 5) comboPopAt = now;
    lastComboCount = curCombo;
    const comboPop = comboPopAt != null ? cueStrength(comboPopAt, now, 220) : 0;

    // Hero aim smoothing + manual aim lock detection + first-drag dismissal
    const enemies = Array.isArray(state?.enemies) ? state.enemies : [];
    let leadEnemy = null;
    const manualAim = state?.manualAim;
    const manualAimActive = Boolean(manualAim && manualAim.active === true && finite(manualAim.x) != null && finite(manualAim.y) != null);
    if (manualAimActive) {
      hasDraggedAim = true;
      if (!prevManualAimActive) skipBossIntro();
    }
    prevManualAimActive = manualAimActive;

    let lockedEnemy = null;
    let bestLockD2 = 34 * 34;
    for (let i = 0; i < enemies.length; i += 1) {
      const e = enemies[i];
      if (!e || e.dead || e.burrowed || (Number.isFinite(e.hp) && e.hp <= 0)) continue;
      if (!leadEnemy || e.y > leadEnemy.y) leadEnemy = e;
      if (manualAimActive) {
        const dx = e.x - manualAim.x;
        const dy = e.y - manualAim.y;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestLockD2) { bestLockD2 = d2; lockedEnemy = e; }
      }
    }
    const manualAimLocked = Boolean(lockedEnemy);

    const heroP = projectPoint(finite(state?.hero?.x) ?? HERO_POS.x, finite(state?.hero?.y) ?? HERO_POS.y, 0);
    const heroAnchorY = heroP.sy + HERO_ANCHOR_Y_OFFSET;
    const basePivot = heroMuzzleOffset(heroAimAngle, 0);
    const pivotX = heroP.sx + basePivot.pivotX * heroP.scale;
    const pivotY = heroAnchorY + basePivot.pivotY * heroP.scale;
    const recentlyShot = heroShotAt != null && (now - heroShotAt) < 420;

    if (manualAimActive) {
      const ap = projectPoint(manualAim.x, clamp(manualAim.y, CAMERA_3D.worldMinY, ARENA.fenceY), 10);
      heroAimTarget = clamp(Math.atan2(ap.sy - pivotY, ap.sx - pivotX), -Math.PI * 0.94, -Math.PI * 0.06);
    } else if (!recentlyShot && leadEnemy) {
      const lp = projectPoint(leadEnemy.x, clamp(leadEnemy.y, CAMERA_3D.worldMinY, ARENA.fenceY), 14);
      heroAimTarget = clamp(Math.atan2(lp.sy - pivotY, lp.sx - pivotX), -Math.PI * 0.94, -Math.PI * 0.06);
    } else if (!recentlyShot) {
      heroAimTarget = -Math.PI / 2;
    }
    heroAimAngle = lerpAngle(heroAimAngle, heroAimTarget, reduced ? 1 : clamp(frameDt * 18, 0.22, 0.62));

    const heroRecoil = heroShotAt != null ? cueStrength(heroShotAt, now, reduced ? 65 : 125) : 0;
    const heroMuzzleStr = heroShotAt != null ? cueStrength(heroShotAt, now, reduced ? 70 : 140) : 0;
    const reloadProg = (state?.gun?.reloadTimer > 0 && state?.gun?.reloadTime > 0)
      ? clamp(1 - state.gun.reloadTimer / state.gun.reloadTime, 0, 1)
      : 0;
    const fenceFlash = Math.max(
      cueStrength(fenceAt, now, reduced ? 100 : 200),
      Number.isFinite(state?.fence?.flashTimer) ? clamp(state.fence.flashTimer * 4, 0, 1) : 0
    );
    const aegisFlash = wallImmuneAt != null ? cueStrength(wallImmuneAt, now, reduced ? 120 : 240) : 0;

    const bossActive = hasLiveBoss(state);
    const lighting = getBiomeLighting(state || 1, bossActive);
    const aspect = view.width / Math.max(1, view.height);
    // Sync optional UI-driven camera staging mode (non-battle brutalist bastion angles)
    if (ui && typeof ui.cameraMode === 'string' && isValidMenuCameraMode(ui.cameraMode) && ui.cameraMode !== menuCamera.getMenuCameraMode()) {
      menuCamera.setMenuCameraMode(ui.cameraMode, { reducedMotion: reduced });
    }
    const cachedView = dynQ.isSoftware && typeof gl.blitFramebuffer === 'function';
    if (cachedView && !environment) environment = createEnvironmentCache(gl);
    const rigPose = menuCamera.update(frameDt, { reducedMotion: reduced || cachedView, time: visualTime });

    const fixedLens = reduced || cachedView;
    const cam = buildBattleCamera3D(CAMERA_3D, aspect, fixedLens ? 0 : camX, fixedLens ? 0 : camY, fixedLens ? 0 : pitchRecoil);
    applyCameraRigToCamera3D(cam, rigPose);

    // Apply mathematically exact optical focal-length zoom for Overdrive (+5%) & Boss Intro (+6..7%)
    const activeZoomScale = (!reduced && cameraZoom > 0.0005) ? (1 + cameraZoom) : 1;
    if (!cachedView && activeZoomScale > 1.0005 && cam?.proj && cam?.view && cam?.viewProj) {
      cam.proj[0] *= activeZoomScale;
      cam.proj[5] *= activeZoomScale;
      mat4Multiply(cam.viewProj, cam.proj, cam.view);
      if (cam.invViewProj) mat4Invert(cam.invViewProj, cam.viewProj);
    }
    const camTf = {
      zoomScale: activeZoomScale,
      shakeX: reduced ? 0 : camX,
      shakeY: reduced ? 0 : camY,
    };
    if (canvas) canvas.__ffCameraTransform = camTf;
    if (overlayCanvas) overlayCanvas.__ffCameraTransform = camTf;
    lastCam = cam;

    // Precompute exact Hero 3D anchor & barrel muzzle so dynamic lights, bullets & laser sync 100%
    computeHero3DAnchors(heroAnchor3D, heroMuzzle3D, state, cam, heroAimAngle, heroRecoil, reloadProg, CAMERA_3D);

    // Optional selected slot range ring coordinates in 3D road space
    let rangePosRad = null;
    const selectedSlot = Number.isInteger(ui.selectedSlot) && ui.selectedSlot >= 0 && ui.selectedSlot < 10 ? ui.selectedSlot : -1;
    if (selectedSlot >= 0 && ui.range !== false && Array.isArray(state?.slots)) {
      const sl = state.slots[selectedSlot];
      if (sl?.unit) {
        try {
          const stats = getUnitStats(sl.unit, state);
          const rad = finite(stats?.range) ?? finite(stats?.aura?.range) ?? 0;
          if (rad > 10) {
            const orig = (Number.isFinite(sl.x) && Number.isFinite(sl.y)) ? sl : slotGeometry(selectedSlot);
            worldTo3DInto(rangePos3D, orig.x, Math.min(orig.y, ARENA.fenceY), 0, CAMERA_3D);
            rangePosRad = [rangePos3D[0], rangePos3D[2], rad * 2.1, 1.0];
          }
        } catch { /* ignore */ }
      }
    }

    // 1. Collect live 3D dynamic point lights bounded by Dynamic Quality Tier (`36/32/18/10`)!
    const lights = collectDynamicLights(state, visualTime, {
      collector: lightCollector,
      cameraCfg: CAMERA_3D,
      lighting,
      hasBoss: bossActive,
      maxLights: dynQ.maxLights,
      muzzleStr: heroMuzzleStr,
      muzzle3D: heroMuzzle3D,
      gunElement: state?.gun?.element || heroShotElem,
      fenceFlash,
      aegisFlash,
      blastFlashes,
      now,
      manualAimLocked,
    });
    statLights = lights.count;

    // 2. Step Dynamic-Quality GPU Particle Engine (respects hitstop & visual slow-mo!)
    if (!hitStopActive && visualDt > 0) {
      vfx3d.update(visualDt, state, cam, {
        lighting,
        hasBoss: bossActive,
        reduced,
        particleScale: dynQ.particleScale,
      });
    }

    // 3. BEGIN LINEAR HDR 3D SCENE PASS
    postprocess.beginScene([0.008, 0.012, 0.026, 1.0]);

    let draws = 0;
    const flashSpan = reduced ? 80 : FLASH_MS;

    // 3a. Sky Dome + Wet Asphalt PBR Road + GTA 6 3D Urban City Canyon (Jersey barriers, awnings, NCPD cruisers, SECTOR 09 gantry)
    const drawBackdrop = (lamps) => world3d.renderBackdrop(cam, state, visualTime, lamps, {
      lighting, hasBoss: bossActive, reduced, rangePosRad,
      texSize: dynQ.texSize, qualityTier: dynQ.tier, menuMode: rigPose.mode,
    });
    if (cachedView && environment) {
      const key = [rigPose.mode, state.biome, lighting.neonPrimary, bossActive, !!rangePosRad, rangePosRad?.join(),
        state.metaStats?.wallSkills?.includes('fire_moat'), reduced].join('|');
      draws += environment.render(postprocess.sceneTarget, key, () =>
        drawBackdrop(collectDynamicLights(null, 0, {lighting, maxLights:10})));
      draws += environment.lightPools(cam, lights);
    } else {
      draws += drawBackdrop(lights);
    }

    // 3b. Ground Hazards (Fire Pools, Cryo Perimeter, Razor-Thin frag_mine Laser Ring, Vehicle Headlight Beams & Manual Aim Reticle)
    draws += vfx3d.renderGroundVfx(cam, state, visualTime, {
      cameraCfg: CAMERA_3D,
      manualAimLocked,
    });

    // 3b2. Ground Tactical Hardware via 256×256 3-Channel PBR (Armored Landmines, War-Rig/Tank/Train, Cryo Pylons, Fuel Canisters!)
    draws += actors3d.renderGroundHardware(cam, state, visualTime, lights, {
      lighting,
      hasBoss: bossActive,
      reduced,
    });

    // 3c. Contact Shadows (1 instanced draw) + 250+ GPU-Instanced PBR Zombies & Bosses (with 1-frame white flash + hit recoil!)
    draws += actors3d.renderEnemies(cam, state, visualTime, lights, {
      lighting,
      hasBoss: bossActive,
      reduced,
      getEnemyFlash: (e) => enemyFlashOf(e, now, flashSpan),
      getEnemyRecoil: (e) => enemyRecoilOf(e),
    });

    // 3d. Elevated Armored Fortress Rampart (with progressive crackTex fractures <70/40/20% HP, sandbags, ammo crates) & Fire Moat Curtain
    draws += world3d.renderRampart(cam, state, visualTime, lights, {
      lighting,
      hasBoss: bossActive,
      fenceFlash,
      texSize: dynQ.texSize,
    });

    // 3e. Elevated Rampart Turrets & Foreground Rotary Gatling Turret overlapping parapet with true 3D depth!
    const liveGunStats = state?.gun ? (() => { try { return getGunStats(state); } catch { return null; } })() : null;
    const gatlingVis = computeGatlingVisualParams({
      volleyCount: liveGunStats?.volleyCount,
      burstCount: liveGunStats?.burstCount,
      fireInterval: liveGunStats?.fireInterval,
      overdriveActive,
      gun: state?.gun,
      upgrades: state?.upgrades,
      metaStats: state?.metaStats,
    });
    const isReloading = Boolean(state?.gun?.reloadTimer > 0);
    const isFiringGatling = !ui.isMenuBackdrop && (
      heroMuzzleStr > 0.05
      || (state?.gun?.burstQueue || 0) > 0
      || (recentlyShot && !isReloading)
    );
    if (reduced) {
      gatlingSpinVel = 0;
    } else {
      const idleSpin = ui.isMenuBackdrop ? 1.2 : (isReloading ? 0.45 : 1.0);
      const goalSpin = isFiringGatling ? gatlingVis.targetSpinRate : idleSpin;
      const rate = isFiringGatling ? 12.0 : 2.8;
      gatlingSpinVel += (goalSpin - gatlingSpinVel) * clamp(frameDt * rate, 0, 1);
      gatlingBarrelAngle = (gatlingBarrelAngle + gatlingSpinVel * (visualDt > 0 ? visualDt : frameDt)) % (Math.PI * 2);
    }
    const defRes = actors3d.renderDefenders(cam, state, visualTime, lights, {
      lighting,
      hasBoss: bossActive,
      aimAngle: heroAimAngle,
      recoil: heroRecoil,
      muzzleStr: heroMuzzleStr,
      volleyCount: gatlingVis.volleyCount,
      barrelAngle: gatlingBarrelAngle,
      spinSpeed: gatlingSpinVel,
      getUnitFlash: (uid) => unitFlashOf(uid, now, flashSpan),
    });
    draws += defRes.draws;

    // 3e2. Aerial Tactical Hardware via 256×256 3-Channel PBR (Hovering Quad-Rotor Drones wz≈34-44 + Velocity-Rotated Warheads!)
    draws += actors3d.renderAerialHardware(cam, state, visualTime, lights, {
      lighting,
      hasBoss: bossActive,
      reduced,
      muzzle3D: defRes.muzzle3D,
    });

    // 3f. Instanced 3D Bullets & Slim Warhead Wakes, Orbital Beams, Lightning, Cyclones, Drone Lasers, Shield Dome, Laser & Particles
    draws += vfx3d.renderVolumetricVfx(cam, state, visualTime, {
      cameraCfg: CAMERA_3D,
      muzzle3D: defRes.muzzle3D,
      manualAimLocked,
      aegisFlash,
      reduced,
    });

    // 4. HDR POST-PROCESSING: Dynamic-Quality Dual-Kawase Bloom (1..4 passes) + CAS Sharpening + ACES Tone Map + Overdrive Grade
    const lowWallPulse = (wallHpRatio < 0.30 && wallHpRatio > 0)
      ? (reduced ? 0.16 : (0.12 + 0.14 * Math.pow(0.5 + 0.5 * Math.sin(visualTime * 5.6), 2.0)))
      : 0;
    const postOpts = {
      exposure: (lighting.exposure || 1.04) + (overdriveActive && !reduced ? 0.10 : 0),
      bloomPasses: dynQ.bloomPasses,
      bloomThreshold: postprocess.isHalfFloat ? 1.02 : 0.78,
      bloomIntensity: postprocess.isHalfFloat ? 0.36 : 0.48,
      bloomTint: lighting.bloomTint || lighting.neonPrimary,
      // With a fixed projection, apply lens shift and zoom to the entire
      // scene in the final pass, matching the HUD transform exactly.
      lens: cachedView ? {x: -camTf.shakeX / ARENA.width, y: camTf.shakeY / ARENA.height, scale: 1 / activeZoomScale} : null,
      sharpness: cachedView ? 0 : 0.28,
      chromaticAberration: reduced || cachedView ? 0 : (0.0005 + caSpike),
      vignetteStrength: bossActive ? 0.40 : 0.30,
      vignetteColor: lighting.vignetteColor || '#03040a',
      damageFlash: clamp(fenceFlash * 0.70 + lowWallPulse + (bossThreatAt != null ? cueStrength(bossThreatAt, now, 1200) * 0.30 : 0), 0, 1),
      time: visualTime,
      toneMapMode: ui?.toneMapMode ?? activeToneMapMode,
      agxPunch: Number.isFinite(ui?.agxPunch) ? ui.agxPunch : activeAgxPunch,
      viewportWidth: view.width,
      viewportHeight: view.height,
    };
    // Keep gradeTint components <= 1.0 (parseColorVec3 treats > 1.001 as 0..255); omit when inactive to use default!
    if (!reduced && overdriveActive) {
      postOpts.gradeTint = [0.84, 0.96, 1.0];
    }
    const postDraws = postprocess.endScene(postOpts);
    draws += Number.isFinite(postDraws) ? postDraws : 8;

    // 5. Crisp Retina 2D Tactical HUD Overlay
    renderHudOverlay(
      state, ui, now, visualTime, camX, camY, cameraZoom,
      reduced, lang, fenceFlash, aegisFlash, comboPop,
      wallHpRatio, manualAimLocked
    );

    const frameDurMs = nowMs() - frameStart;
    statFrameMs = statFrameMs * 0.90 + frameDurMs * 0.10;
    if (consecutive && !menu) recordFrameTime(canvas, Math.max(elapsedMs, frameDurMs), glBundle.caps);

    statDrawCalls = draws;
    statParticles = vfx3d.getParticleCount();
    statActors = actors3d.getActorCount();
  }

  function screenFromClient(clientX, clientY) {
    if (disposed || !Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      return { sx: Number.NaN, sy: Number.NaN };
    }
    const box = measureCanvasBox();
    if (!(box.width > 0) || !(box.height > 0) || !(view.destW > 0) || !(view.destH > 0) || !(canvas.width > 0) || !(canvas.height > 0)) {
      return { sx: Number.NaN, sy: Number.NaN };
    }
    const devX = (clientX - box.left) * (canvas.width / box.width);
    const devY = (clientY - box.top) * (canvas.height / box.height);
    return {
      sx: ((devX - view.offsetX) / view.destW) * ARENA.width,
      sy: ((devY - view.offsetY) / view.destH) * ARENA.height,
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

  function isReady() {
    return !disposed && !glBundle.isLost() && Boolean(world3d && actors3d && vfx3d && postprocess);
  }

  function getStats() {
    return {
      isSoftware: Boolean(glBundle.caps?.isSoftwareRenderer),
      backend: 'webgl2',
      fps: frameInterval ? Math.round(1000 / frameInterval) : 0,
      frameIntervalMs: Number(frameInterval.toFixed(2)),
      environment: environment?.stats() || null,
      drawCalls: statDrawCalls,
      lights: statLights,
      particles: statParticles,
      actors: statActors,
      skeletons: actors3d?.getRigStats?.() || null,
      hardwareActors: actors3d ? actors3d.getHardwareCounts() : null,
      qualityTier: statQuality?.tier || 'high',
      maxLights: statQuality?.maxLights || 32,
      bloomPasses: statQuality?.bloomPasses || 3,
      particleScale: statQuality?.particleScale || 1.0,
      texSize: statQuality?.texSize || 1024,
      dpr: Number(statDpr.toFixed(2)),
      hudDpr: overlayCanvas ? Number((overlayCanvas.width / view.cssW).toFixed(2)) : 0,
      hdr: Boolean(postprocess?.isHalfFloat),
      toneMapMode: activeToneMapMode,
      menuCameraMode: menuCamera.getMenuCameraMode(),
      colorblindMode: isColorblindMode(),
      frameMs: Number(statFrameMs.toFixed(2)),
      cameraReady: Boolean(lastCam),
    };
  }

  function setMenuCameraMode(mode, opts = {}) {
    return menuCamera.setMenuCameraMode(mode, opts);
  }

  function getMenuCameraMode() {
    return menuCamera.getMenuCameraMode();
  }

  function setMenuPointerParallax(nx, ny) {
    menuCamera.setPointerParallax(nx, ny);
  }

  function setToneMapMode(mode) {
    const resolved = (mode === 1 || mode === 'aces' || mode === 'ACES') ? 'aces' : 'agx';
    activeToneMapMode = resolved;
    postprocess?.setToneMapMode?.(resolved);
    return activeToneMapMode;
  }

  function setAgxPunch(punch) {
    if (Number.isFinite(punch)) {
      activeAgxPunch = clamp(punch, 0.0, 1.5);
      postprocess?.setAgxPunch?.(activeAgxPunch);
    }
    return activeAgxPunch;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    try {
      if (globalThis.__fencefallGL?.renderer === rendererApi) {
        delete globalThis.__fencefallGL;
      }
      if (globalThis.__ffSetMenuCameraMode === setMenuCameraMode) {
        delete globalThis.__ffSetMenuCameraMode;
      }
    } catch { /* ignore read-only globalThis */ }
    if (typeof canvas.removeEventListener === 'function') {
      canvas.removeEventListener('pointerdown', handleCanvasPointerDown);
    }
    resetCues();
    world3d?.dispose();
    actors3d?.dispose();
    vfx3d?.dispose();
    postprocess?.dispose();
    environment?.dispose();
    environment = null;
    biomePbrCache?.dispose();
    actorAtlasCache?.dispose();
    glBundle.dispose();
    if (ownsOverlay && overlayCanvas && overlayCanvas.parentElement) {
      try { overlayCanvas.parentElement.removeChild(overlayCanvas); } catch { /* ignore */ }
    }
    overlayCanvas = null;
    overlayCtx = null;
  }

  // Initial viewport layout
  resize();

  const rendererApi = {
    render,
    draw: render,
    ingestEvents,
    skipBossIntro,
    resize,
    isReady,
    getStats,
    dispose,
    destroy: dispose,
    pointFromClient,
    hitSlot,
    // v11 Live 3D Bastion Camera Staging, AgX tone map & Okabe-Ito CVD hooks
    setMenuCameraMode,
    getMenuCameraMode,
    setMenuPointerParallax,
    getMenuCameraRig: () => menuCamera,
    onCameraModeChange: (fn) => menuCamera.onModeChange(fn),
    setToneMapMode,
    getToneMapMode: () => activeToneMapMode,
    setAgxPunch,
    setColorblindMode,
    isColorblindMode,
  };

  // Safe optional browser/UI shell bridge (no-op if host freezes globalThis)
  try {
    if (typeof globalThis === 'object' && globalThis !== null) {
      globalThis.__ffSetMenuCameraMode = setMenuCameraMode;
      globalThis.__fencefallGL = {
        renderer: rendererApi,
        setMenuCameraMode,
        getMenuCameraMode,
        setMenuPointerParallax,
        setToneMapMode,
        setAgxPunch,
        setColorblindMode,
        isColorblindMode,
        modes: MENU_CAMERA_MODES,
      };
    }
  } catch { /* ignore */ }

  return rendererApi;
}

export const WebGL2BattleRenderer = createWebGL2BattleRenderer;

export {
  MENU_CAMERA_MODES,
  MENU_CAMERA_PRESETS,
  isValidMenuCameraMode,
  createMenuCameraController,
  applyCameraRigToCamera3D,
  OKABE_ITO_ELEMENT_PALETTE,
  OKABE_ITO_RARITY_PALETTE,
  setColorblindMode,
  isColorblindMode,
  getRarityColor,
  getActivePalette,
  TONE_MAP_MODES,
  computeWetAsphaltParams,
  BASTION_ATMOSPHERE_NORTH_STAR,
};
