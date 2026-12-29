/**
 * Fencefall — v2 Gritty AAA Bio-Horror 2.5D Zombies & Colossus Bosses
 * (Cyberpunk 2077 × GTA 6 Vice-Noir Visual Overhaul).
 *
 * Complete anatomical, material, optical-bloom, and atmospheric overhaul of all
 * 30 canonical archetypes (18 regular zombies, `mini_rusher`, 11 towering bosses)
 * plus 13 legacy compatibility aliases:
 * - Naturalistic menacing undead proportions (~1:4.5 head-to-body ratio for
 *   humanoids, ~1:6 colossus proportions for bosses — ZERO chibi rounded pills).
 * - Elevated 3/4 forward-facing perspective (seen from the hero's high rampart
 *   looking down the rain-slicked neon boulevard toward approaching hordes).
 * - Gritty material storytelling: wet torn cyber-streetwear with specular cloth
 *   folds, exposed chrome prosthetics & frayed sparking cables, cracked tactical
 *   visors, dried blood/ichor grime, recessed dark eye sockets with piercing
 *   optical-bloom eyes (`drawGlowSprite`), and top-key + Cyberpunk neon rim light.
 * - Multi-layer elliptical contact AO + physically streaked vertical wet-asphalt
 *   reflections (`drawWetStreak`) under every ground unit and boss.
 * - Physical aerial perspective fog (`opts.fog`, `opts.fogColor`) so distant
 *   silhouettes loom eerily out of neon mist while near-fence zombies display
 *   razor-sharp weathered textures and glowing rim highlights.
 * - Visceral 3D diegetic status overlays (`drawEnemyStatusOverlays`), exact
 *   bounds-safe `!isRichCtx` fallback (`drawMinimalFallback`), and full safety
 *   under partial mock contexts lacking `drawImage`/`clip`/`roundRect`.
 */

import { lerpColor, rgba } from './camera3d.js';
import { footCycle, strideLength, TURN } from './actor-motion.js';
import {
  paintGateCore, paintGateHalf, paintPilotFins, paintCompass, paintInverter,
  paintBattery, paintFurnace, paintSunCorona, paintSunCore, paintSunMask, paintSunWrist,
} from './frontier-paint.js';
import { paintMist, paintDawnBadge } from './dawn-field.js';
import { paintQueen } from './queen-paint.js';
import { paintBroodship } from './broodship-paint.js';
import { paintSpillway } from './salamander-paint.js';
import { paintRailbreaker } from './rail-paint.js';
import { paintRiverCrab } from './crab-paint.js';
import { paintMorningStar, paintAnchorWarden } from './dawn-paint.js';
import { drawGlowSprite, drawWetStreak } from './textures.js';

export const AIR_ALTITUDE = 24;

const SIZES = Object.freeze({
  // 18 Regular Zombies + mini_rusher
  walker: Object.freeze({ width: 24, height: 30 }),
  hyena: Object.freeze({ width: 24, height: 22 }),
  heavy: Object.freeze({ width: 36, height: 42 }),
  twohead: Object.freeze({ width: 28, height: 34 }),
  crow: Object.freeze({ width: 26, height: 22 }),
  wasp: Object.freeze({ width: 26, height: 24 }),
  basketball: Object.freeze({ width: 26, height: 32 }),
  tennis: Object.freeze({ width: 26, height: 32 }),
  antenna: Object.freeze({ width: 26, height: 36 }),
  shield: Object.freeze({ width: 30, height: 34 }),
  armored: Object.freeze({ width: 28, height: 34 }),
  bandage: Object.freeze({ width: 26, height: 32 }),
  flame: Object.freeze({ width: 28, height: 34 }),
  lizard: Object.freeze({ width: 26, height: 26 }),
  frostbeast: Object.freeze({ width: 38, height: 34 }),
  berserker: Object.freeze({ width: 30, height: 36 }),
  splitter: Object.freeze({ width: 28, height: 28 }),
  burrower: Object.freeze({ width: 24, height: 24 }),
  mini_rusher: Object.freeze({ width: 16, height: 16 }),

  // 11 Iconic Bosses
  boss_corpse_ball: Object.freeze({ width: 58, height: 58 }),
  boss_glutton: Object.freeze({ width: 60, height: 62 }),
  boss_abyssal: Object.freeze({ width: 62, height: 64 }),
  boss_troll: Object.freeze({ width: 58, height: 62 }),
  boss_harvester: Object.freeze({ width: 62, height: 64 }),
  boss_elem_breaker: Object.freeze({ width: 60, height: 62 }),
  boss_flame_overlord: Object.freeze({ width: 64, height: 66 }),
  boss_storm_vanguard: Object.freeze({ width: 58, height: 60 }),
  boss_warden: Object.freeze({ width: 62, height: 64 }),
  boss_chaos_maker: Object.freeze({ width: 64, height: 66 }),
  boss_wasp_queen: Object.freeze({ width: 60, height: 56 }),

  // Legacy Species (backwards compatibility)
  shambler: Object.freeze({ width: 24, height: 30 }),
  runner: Object.freeze({ width: 18, height: 24 }),
  brute: Object.freeze({ width: 38, height: 44 }),
  spitter: Object.freeze({ width: 26, height: 30 }),
  swarm: Object.freeze({ width: 16, height: 18 }),
  boss: Object.freeze({ width: 56, height: 62 }),
  leaper: Object.freeze({ width: 24, height: 30 }),
  mender: Object.freeze({ width: 26, height: 32 }),
  shade: Object.freeze({ width: 22, height: 32 }),
  banner: Object.freeze({ width: 30, height: 38 }),
  warden: Object.freeze({ width: 28, height: 34 }),
  charge: Object.freeze({ width: 24, height: 30 }),
  hush: Object.freeze({ width: 24, height: 32 }),
});

const AIR_KINDS = new Set(['crow', 'wasp', 'boss_wasp_queen']);

export function isAirEnemy(enemy) {
  if (!enemy || typeof enemy !== 'object') return false;
  if (enemy.layer === 'air') return true;
  return AIR_KINDS.has(enemy.kind);
}

export function enemyAltitude(enemy) {
  if (!isAirEnemy(enemy)) return 0;
  return enemy.kind === 'boss_wasp_queen' ? 28 : AIR_ALTITUDE;
}

export function enemySize(enemy) {
  const kind = enemy && typeof enemy.kind === 'string' ? enemy.kind : 'walker';
  return SIZES[kind] || SIZES.walker;
}

function isRichCtx(ctx) {
  return Boolean(
    ctx
    && typeof ctx.beginPath === 'function'
    && typeof ctx.arc === 'function'
    && typeof ctx.ellipse === 'function'
    && typeof ctx.createLinearGradient === 'function'
    && typeof ctx.createRadialGradient === 'function'
  );
}

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function seedFrom(enemy) {
  if (Number.isFinite(enemy?.driftPhase)) return enemy.driftPhase * 3.1;
  const id = String(enemy?.id || '0');
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return (Math.abs(h) % 628) / 100;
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

/** Unified reader supporting BOTH #13 object-map `enemy.statuses` and legacy array `enemy.statuses`. */
export function getEnemyStatusValue(enemy, key) {
  const st = enemy?.statuses;
  if (!st) return 0;
  if (Array.isArray(st)) {
    for (let i = 0; i < st.length; i++) {
      const s = st[i];
      if (!s || s.type !== key) continue;
      if (Number.isFinite(s.remaining)) return s.remaining > 0 ? s.remaining : 0;
      return 1;
    }
    return 0;
  }
  const entry = st[key];
  if (typeof entry === 'number') return entry > 0 ? entry : 0;
  if (entry && typeof entry === 'object') {
    const rem = entry.remaining ?? entry.timer ?? entry.duration ?? entry.stacks ?? 0;
    if (!(Number.isFinite(rem) && rem > 0)) return 0;
    if (key === 'burn') {
      // Non-fire True %HP DoTs (Wind/Electric/Energy) share statuses.burn.pctSources
      // and must NOT render orange fire flames unless a real fire burn source is active.
      if (entry.pctSources && typeof entry.pctSources === 'object') {
        const hasDpsFire = (entry.dps || 0) > 0 && (entry.fireRemaining === undefined || entry.fireRemaining > 0);
        if (hasDpsFire || (entry.fireRemaining !== undefined && entry.fireRemaining > 0)) return rem;
        for (const src of Object.values(entry.pctSources)) {
          if (src && src.remaining > 0 && (src.damageType || 'fire') === 'fire') return rem;
        }
        return 0;
      }
    }
    return rem;
  }
  return entry === true ? 1 : 0;
}

export function getEnemyStatusStacks(enemy, key) {
  const st = enemy?.statuses;
  if (!st) return 0;
  if (Array.isArray(st)) {
    for (let i = 0; i < st.length; i++) {
      if (st[i]?.type === key) return Math.max(1, Number(st[i].stacks) || 1);
    }
    return 0;
  }
  const entry = st[key];
  if (entry && typeof entry === 'object' && Number.isFinite(entry.stacks)) return entry.stacks;
  return getEnemyStatusValue(enemy, key) > 0 ? 1 : 0;
}

// =========================================================================
// v2 PAINTERLY 3D LIGHTING, OPTICAL BLOOM & ATMOSPHERIC PERSPECTIVE ENGINE
// =========================================================================

function createLightRig(opts = {}, time = 0) {
  const fog = clamp01(opts.fog ?? 0);
  const depth = Number.isFinite(opts.depth) ? clamp01(opts.depth) : 1 - fog;
  const fogColor = typeof opts.fogColor === 'string' && opts.fogColor ? opts.fogColor : '#161c34';
  const rimColor = typeof opts.rimColor === 'string' && opts.rimColor ? opts.rimColor : '#38e8ff';
  const keyLight = typeof opts.keyLight === 'string' && opts.keyLight ? opts.keyLight : '#ffe0ba';
  const scale = Number.isFinite(opts.scale) && opts.scale > 0 ? opts.scale : 1;
  const reduced = Boolean(opts.reducedMotion);
  const wetDetail = Number.isFinite(opts.wetDetail) ? opts.wetDetail : 2;
  return {
    fog,
    depth,
    fogColor,
    rimColor,
    keyLight,
    scale,
    reduced,
    time,
    wetDetail,
    skipGroundBase: Boolean(opts.skipGroundBase),
    groundMeta: null,
    groundOffsetY: Number.isFinite(opts.groundOffsetY) ? opts.groundOffsetY : 0,
  };
}

/** True when `ctx` supports hardware-blitted `drawImage` AND an offscreen canvas can be allocated. */
function canBlitCache(ctx) {
  return Boolean(
    ctx
    && typeof ctx.drawImage === 'function'
    && (
      (typeof globalThis.document !== 'undefined' && typeof globalThis.document.createElement === 'function')
      || typeof globalThis.OffscreenCanvas === 'function'
    )
  );
}

/** Headless-safe offscreen 2D canvas allocator (returns `null` under minimal/Node mocks). */
function createOffscreenSurface(w, h) {
  const cw = Math.max(1, Math.ceil(w));
  const ch = Math.max(1, Math.ceil(h));
  let canvas = null;
  if (typeof globalThis.document !== 'undefined' && typeof globalThis.document.createElement === 'function') {
    try {
      const el = globalThis.document.createElement('canvas');
      if (el && typeof el.getContext === 'function') {
        el.width = cw;
        el.height = ch;
        canvas = el;
      }
    } catch {
      canvas = null;
    }
  }
  if (!canvas && typeof globalThis.OffscreenCanvas === 'function') {
    try {
      canvas = new globalThis.OffscreenCanvas(cw, ch);
    } catch {
      canvas = null;
    }
  }
  if (!canvas) return null;
  let octx = null;
  try {
    octx = canvas.getContext('2d', { willReadFrequently: true });
  } catch {
    return null;
  }
  if (!octx || !isRichCtx(octx)) return null;
  return { canvas, ctx: octx, width: cw, height: ch };
}

let CONTACT_SHADOW_SPRITE = null;
let CONTACT_SHADOW_TRIED = false;

/** Pre-baked 64×32 soft multi-layer elliptical contact AO sprite (zero per-frame gradients). */
function getContactShadowSprite() {
  if (CONTACT_SHADOW_TRIED) return CONTACT_SHADOW_SPRITE;
  CONTACT_SHADOW_TRIED = true;
  const surf = createOffscreenSurface(64, 32);
  if (!surf) return null;
  const { ctx, canvas } = surf;
  ctx.save();
  ctx.scale(1, 0.5);
  const g = ctx.createRadialGradient(32, 32, 3.8, 32, 32, 30);
  g.addColorStop(0.00, 'rgba(1, 3, 8, 0.88)');
  g.addColorStop(0.32, 'rgba(2, 4, 10, 0.72)');
  g.addColorStop(0.58, 'rgba(4, 8, 18, 0.40)');
  g.addColorStop(0.84, 'rgba(5, 9, 20, 0.14)');
  g.addColorStop(1.00, 'rgba(3, 6, 12, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(32, 32, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  CONTACT_SHADOW_SPRITE = canvas;
  return CONTACT_SHADOW_SPRITE;
}

/** Atmospheric aerial perspective blend — stronger near horizon so far zombies silhouette eerily. */
function atmo(hex, L, strength = 0.56) {
  if (!L || L.fog <= 0.01) return hex;
  const f = clamp01(L.fog * strength);
  return lerpColor(hex, L.fogColor, f);
}

/** Overhead streetlight key-light tint fading gently into mist with distance. */
function keyTint(hex, L, amount = 0.18) {
  const k = amount * (1 - (L?.fog ?? 0) * 0.45);
  return atmo(lerpColor(hex, L.keyLight, k), L, 0.48);
}

/** Emissive bio-optics & reactor cores pierce distant mist cleanly. */
function emissive(hex, L) {
  if (!L || L.fog <= 0.01) return hex;
  return lerpColor(hex, L.fogColor, L.fog * 0.12);
}

/** Cached optical bloom spot via `drawGlowSprite` (graceful fallback on mock contexts). */
function drawGlow(ctx, x, y, r, color, alpha = 0.55, additive = true) {
  if (!(r > 0.3) || !(alpha > 0.008)) return;
  if (additive) {
    drawGlowSprite(ctx, x, y, r, color, clamp01(alpha), 'lighter');
    return;
  }
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(color, alpha));
  g.addColorStop(0.45, rgba(color, alpha * 0.38));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Grounded 3D Multi-Layer Contact AO + Physically Streaked Wet-Asphalt Reflections!
 * Draws directly under the unit's feet anchor (0, 0) on the rain-slicked street plane.
 * Respects `L.skipGroundBase` (captures metadata during sprite baking) and `L.wetDetail`
 * (0 = contact AO only for far/crowded LOD, 1 = primary streak, 2 = full dual reflections).
 */
function drawGroundBase(ctx, rx, ry, L, opts = {}) {
  const {
    lift = 0,
    reflectColor = null,
    eyeReflectColor = null,
    reflectH = ry * 2.8,
    footOffsetL = 0,
    footOffsetR = 0,
    footCrossL = 0, footCrossR = 0,
    feetSpan = 0,
  } = opts;

  if (L.skipGroundBase) {
    L.groundMeta = { rx, ry, lift, reflectColor, eyeReflectColor, reflectH, feetSpan };
    return;
  }

  const offsetY = L.groundOffsetY || 0;
  if (offsetY !== 0) {
    ctx.save();
    ctx.translate(0, offsetY);
  }

  const fogFade = 1 - L.fog * 0.48;
  const effRx = Math.max(3.2, rx - lift * 0.16);
  const effRy = Math.max(1.6, ry - lift * 0.06);
  const liftAtten = lift > 0 ? Math.max(0.28, 1 - lift * 0.055) : 1;
  const wetDetail = Number.isFinite(L.wetDetail) ? L.wetDetail : 2;

  // 1. Dark Silhouette Reflection + Physically Streaked Wet-Asphalt Neon Reflections (+Y downward on street)
  if (wetDetail >= 1 && L.fog < 0.88) {
    const reflAlpha = (0.46 - L.fog * 0.28) * liftAtten;
    if (reflAlpha > 0.025) {
      if (wetDetail >= 2) {
        const darkRefl = ctx.createLinearGradient(0, 0, 0, reflectH * 1.05);
        darkRefl.addColorStop(0, rgba('#03060d', reflAlpha * 1.3));
        darkRefl.addColorStop(0.55, rgba('#050914', reflAlpha * 0.52));
        darkRefl.addColorStop(1, 'rgba(3, 6, 13, 0)');
        ctx.fillStyle = darkRefl;
      } else {
        ctx.fillStyle = rgba('#03060d', reflAlpha * 0.78);
      }
      ctx.beginPath();
      ctx.ellipse(0, reflectH * 0.44, effRx * 0.88, Math.max(2.4, reflectH * 0.50), 0, 0, Math.PI * 2);
      ctx.fill();

      // Primary rim/core vertically-streaked rippled wet-asphalt specular reflection
      const primaryRefl = emissive(reflectColor || L.rimColor, L);
      drawWetStreak(
        ctx,
        0,
        0.4,
        Math.max(5.2, effRx * 1.24),
        Math.max(6.5, reflectH * 1.12),
        primaryRefl,
        reflAlpha * 0.82,
        L.time,
        L.reduced
      );

      // Secondary intense core/optic reflection ribbon shimmering farther down the puddle
      if (wetDetail >= 2 && eyeReflectColor) {
        drawWetStreak(
          ctx,
          0,
          1.2,
          Math.max(2.8, effRx * 0.56),
          Math.max(7.5, reflectH * 1.32),
          emissive(eyeReflectColor, L),
          reflAlpha * 0.90,
          L.time + 1.3,
          L.reduced
        );
      }
    }
  }

  // 2. Multi-Layer Perspective Contact Ambient Occlusion (fast pre-baked blit or radial fallback)
  const shadowSprite = canBlitCache(ctx) ? getContactShadowSprite() : null;
  if (shadowSprite) {
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * clamp01(fogFade * liftAtten);
    const sw = effRx * 2.62;
    const sh = effRy * 2.48;
    ctx.drawImage(shadowSprite, -sw * 0.5, -0.8 - sh * 0.5, sw, sh);
    ctx.globalAlpha = prevAlpha;
  } else {
    const penGrad = ctx.createRadialGradient(0, -0.8, effRx * 0.14, 0, -0.8, effRx * 1.28);
    penGrad.addColorStop(0, rgba('#02040a', 0.74 * fogFade * liftAtten));
    penGrad.addColorStop(0.48, rgba('#040812', 0.46 * fogFade * liftAtten));
    penGrad.addColorStop(0.82, rgba('#050914', 0.16 * fogFade * liftAtten));
    penGrad.addColorStop(1, 'rgba(3, 6, 12, 0)');
    ctx.fillStyle = penGrad;
    ctx.beginPath();
    ctx.ellipse(0, -0.8, effRx * 1.28, effRy * 1.22, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = rgba('#010308', 0.58 * fogFade * liftAtten);
    ctx.beginPath();
    ctx.ellipse(0, -1.0, effRx * 0.68, effRy * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Sharp Grounded Foot-Contact Occlusion Anchors (foreground / uncrowded only)
  if (feetSpan > 0 && lift < 2.2 && (wetDetail >= 1 || L.scale >= 0.72)) {
    ctx.fillStyle = rgba('#010206', 0.68 * fogFade);
    ctx.beginPath();
    ctx.ellipse(-feetSpan + footCrossL, -0.8 + footOffsetL * 0.36, Math.max(2.0, effRx * 0.25), Math.max(1.0, effRy * 0.32), 0, 0, Math.PI * 2);
    ctx.ellipse(feetSpan + footCrossR, -0.8 + footOffsetR * 0.36, Math.max(2.0, effRx * 0.25), Math.max(1.0, effRy * 0.32), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (offsetY !== 0) {
    ctx.restore();
  }
}

/**
 * Painterly 3D shaded volume with offset overhead key-light, deep core shadow,
 * subtle wet specular sheen, and crisp Cyberpunk neon rim light.
 */
function shadeOrb(ctx, x, y, rx, ry, rot, hi, mid, dark, L, rimCol = null, rimStrength = 0.58) {
  const arx = Math.max(0.4, rx);
  const ary = Math.max(0.4, ry);
  const g = ctx.createRadialGradient(
    x - arx * 0.34, y - ary * 0.40, Math.max(0.4, Math.min(arx, ary) * 0.08),
    x + arx * 0.14, y + ary * 0.18, Math.max(arx, ary) * 1.22
  );
  g.addColorStop(0, keyTint(hi, L, 0.22));
  g.addColorStop(0.46, atmo(mid, L, 0.50));
  g.addColorStop(1, atmo(dark, L, 0.56));

  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(x, y, arx, ary, rot, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = rgba(atmo('#04070e', L, 0.45), 0.48);
  ctx.lineWidth = 0.65;
  ctx.stroke();

  if (rimStrength > 0.02) {
    const rc = emissive(rimCol || L.rimColor, L);
    ctx.strokeStyle = rgba(rc, rimStrength * (1 - L.fog * 0.26));
    ctx.lineWidth = Math.max(0.7, Math.min(1.45, arx * 0.085));
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.3, arx - 0.3), Math.max(0.3, ary - 0.3), rot, -Math.PI * 0.80, Math.PI * 0.10);
    ctx.stroke();
  }
}

/**
 * Gritty Weathered Metallic / Ceramic / Obsidian Armor Plate with directional
 * specular bevel, recessed panel edge, subtle surface battle-scratches, and directional rim.
 */
function shadePlate(ctx, pathFn, x0, y0, x1, y1, hi, mid, dark, L, rimCol = null, opts = {}) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, keyTint(hi, L, 0.24));
  g.addColorStop(0.38, atmo(mid, L, 0.46));
  g.addColorStop(0.84, atmo(dark, L, 0.54));
  g.addColorStop(1, atmo(lerpColor(dark, '#03050a', 0.45), L, 0.56));

  pathFn();
  ctx.fillStyle = g;
  ctx.fill();

  ctx.strokeStyle = rgba(atmo('#04070d', L, 0.45), 0.66);
  ctx.lineWidth = opts.lineWidth || 0.78;
  ctx.stroke();

  if (rimCol) {
    const rimGrad = ctx.createLinearGradient(x0, y0, x1, y1);
    const rc = emissive(rimCol, L);
    const ra = (opts.rimAlpha ?? 0.58) * (1 - L.fog * 0.24);
    rimGrad.addColorStop(0, rgba(rc, ra * 0.18));
    rimGrad.addColorStop(0.45, rgba(rc, ra * 0.92));
    rimGrad.addColorStop(1, rgba(rc, ra * 0.26));
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = opts.rimWidth || 0.85;
    ctx.stroke();
  }
}

/**
 * Articulated tapered 3D limb / muscle / chrome strut with directional cross-lighting,
 * solid core shading, and crisp subtle neon rim edge (zero hollow wireframe artifact).
 */
function shadeLimb(ctx, x1, y1, x2, y2, r1, r2, hi, dark, L, rimCol = null) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const ar1 = Math.max(0.4, r1);
  const ar2 = Math.max(0.35, r2);

  // Gradient across limb thickness so front-lit cylinder pops solidly off dark tarmac
  const grad = ctx.createLinearGradient(
    x1 - nx * ar1, y1 - ny * ar1,
    x1 + nx * ar1, y1 + ny * ar1
  );
  grad.addColorStop(0, keyTint(hi, L, 0.26));
  grad.addColorStop(0.48, atmo(lerpColor(hi, dark, 0.38), L, 0.46));
  grad.addColorStop(1, atmo(dark, L, 0.54));

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x1 - nx * ar1, y1 - ny * ar1);
  ctx.lineTo(x2 - nx * ar2, y2 - ny * ar2);
  ctx.arc(x2, y2, ar2, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
  ctx.lineTo(x1 + nx * ar1, y1 + ny * ar1);
  ctx.arc(x1, y1, ar1, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
  ctx.closePath();
  ctx.fill();

  // Subtle dark contact seam on shadow edge
  ctx.strokeStyle = rgba(atmo('#04070d', L, 0.45), 0.40);
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  ctx.moveTo(x1 + nx * ar1 * 0.9, y1 + ny * ar1 * 0.9);
  ctx.lineTo(x2 + nx * ar2 * 0.9, y2 + ny * ar2 * 0.9);
  ctx.stroke();

  if (rimCol) {
    ctx.strokeStyle = rgba(emissive(rimCol, L), 0.34 * (1 - L.fog * 0.25));
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(x1 - nx * ar1 * 0.88, y1 - ny * ar1 * 0.88);
    ctx.lineTo(x2 - nx * ar2 * 0.88, y2 - ny * ar2 * 0.88);
    ctx.stroke();
  }
}

/**
 * Gritty Anatomical Gaunt Undead Skull (REALISTIC proportions — narrow temples,
 * sharp zygomatic cheekbones, hollowed cheeks, hinged skeletal mandible — ZERO cute balls!).
 */
function shadeSkull3D(ctx, x, y, rx, ry, tilt, hi, mid, dark, L, rimCol = null) {
  const arx = Math.max(1.5, rx);
  const ary = Math.max(1.8, ry);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);

  const g = ctx.createRadialGradient(-arx * 0.32, -ary * 0.42, arx * 0.10, arx * 0.14, ary * 0.18, Math.max(arx, ary) * 1.32);
  g.addColorStop(0, keyTint(hi, L, 0.24));
  g.addColorStop(0.46, atmo(mid, L, 0.48));
  g.addColorStop(0.86, atmo(dark, L, 0.55));
  g.addColorStop(1, atmo(lerpColor(dark, '#05060c', 0.5), L, 0.58));

  // Sculpted gaunt cranium -> angular brow ridge -> sharp cheekbones -> narrow hinged jaw!
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, -ary * 1.04);
  ctx.bezierCurveTo(arx * 0.90, -ary * 1.00, arx * 1.05, -ary * 0.42, arx * 0.96, -ary * 0.04);
  ctx.lineTo(arx * 1.02, ary * 0.16);  // Prominent right cheekbone
  ctx.lineTo(arx * 0.68, ary * 0.58);  // Hollow sunken cheek taper
  ctx.lineTo(arx * 0.46, ary * 0.96);  // Angular jawline corner
  ctx.quadraticCurveTo(0, ary * 1.12, -arx * 0.46, ary * 0.96);
  ctx.lineTo(-arx * 0.68, ary * 0.58);
  ctx.lineTo(-arx * 1.02, ary * 0.16); // Prominent left cheekbone
  ctx.lineTo(-arx * 0.96, -ary * 0.04);
  ctx.bezierCurveTo(-arx * 1.05, -ary * 0.42, -arx * 0.90, -ary * 1.00, 0, -ary * 1.04);
  ctx.closePath();
  ctx.fill();

  // Heavy furrowed supraorbital brow ridge shadow
  ctx.fillStyle = rgba(atmo('#05040a', L, 0.42), 0.52);
  ctx.beginPath();
  ctx.moveTo(-arx * 0.88, -ary * 0.12);
  ctx.quadraticCurveTo(0, ary * 0.08, arx * 0.88, -ary * 0.12);
  ctx.quadraticCurveTo(0, -ary * 0.26, -arx * 0.88, -ary * 0.12);
  ctx.closePath();
  ctx.fill();

  // Sunken malnourished cheek hollows + temple indentation
  ctx.fillStyle = rgba(atmo('#06040b', L, 0.44), 0.48);
  ctx.beginPath();
  ctx.ellipse(-arx * 0.58, ary * 0.46, arx * 0.24, ary * 0.28, 0.30, 0, Math.PI * 2);
  ctx.ellipse(arx * 0.58, ary * 0.46, arx * 0.24, ary * 0.28, -0.30, 0, Math.PI * 2);
  ctx.fill();

  // Specular wet-skin / bone highlight along brow & left crown
  ctx.fillStyle = rgba(keyTint('#ffffff', L, 0.35), 0.24 * (1 - L.fog * 0.4));
  ctx.beginPath();
  ctx.ellipse(-arx * 0.26, -ary * 0.60, arx * 0.38, ary * 0.18, -0.32, 0, Math.PI * 2);
  ctx.fill();

  // Crisp neon rim catching right cranium temple & cheekbone edge
  const rc = emissive(rimCol || L.rimColor, L);
  ctx.strokeStyle = rgba(rc, 0.78 * (1 - L.fog * 0.24));
  ctx.lineWidth = Math.max(0.75, arx * 0.16);
  ctx.beginPath();
  ctx.moveTo(-arx * 0.08, -ary * 1.00);
  ctx.bezierCurveTo(arx * 0.86, -ary * 0.94, arx * 1.00, -ary * 0.36, arx * 0.96, ary * 0.14);
  ctx.lineTo(arx * 0.62, ary * 0.62);
  ctx.stroke();

  ctx.restore();
}

/**
 * Gritty Bio-Horror Undead Visage:
 * - Deep shadowed orbital cavities (NO cartoon white eyeballs!)
 * - Piercing pinpoint optical-bloom infected eyes (`drawGlowSprite`)
 * - Shadowed skeletal nasal slit & subtle gritted/snarling dark jaw (NO big cartoon pumpkin mouths!)
 */
function drawBioFaceV2(ctx, hx, hy, rx, ry, opts, L) {
  const eyeColor = emissive(opts.eyeColor || '#ffe258', L);
  const eyeAlt = opts.cyberEye ? emissive(opts.cyberEye, L) : eyeColor;
  const angry = opts.angry !== false;
  const biting = opts.biting === true;
  const eyeSpread = rx * 0.42;
  const ey = hy + ry * 0.04;

  // Deep recessed skeletal eye sockets
  ctx.fillStyle = rgba(atmo('#040308', L, 0.38), 0.88);
  ctx.beginPath();
  ctx.ellipse(hx - eyeSpread, ey, rx * 0.32, ry * 0.18, angry ? 0.26 : 0.06, 0, Math.PI * 2);
  ctx.ellipse(hx + eyeSpread, ey, rx * 0.32, ry * 0.18, angry ? -0.26 : -0.06, 0, Math.PI * 2);
  ctx.fill();

  // Piercing optical-bloom infected bio-optics
  for (const [side, col] of [[-1, eyeColor], [1, eyeAlt]]) {
    const ex = hx + side * eyeSpread;
    drawGlow(ctx, ex, ey, Math.max(2.2, rx * 0.62), col, 0.72);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.ellipse(ex, ey, Math.max(0.65, rx * 0.16), Math.max(0.45, ry * 0.095), side * (angry ? -0.24 : 0), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex, ey - 0.12, Math.max(0.38, rx * 0.075), 0, Math.PI * 2);
    ctx.fill();
  }

  // Sharp shadowed skeletal nasal bridge / cavity
  ctx.fillStyle = rgba(atmo('#09050c', L, 0.38), 0.70);
  ctx.beginPath();
  ctx.moveTo(hx - rx * 0.11, ey + ry * 0.24);
  ctx.lineTo(hx + rx * 0.11, ey + ry * 0.24);
  ctx.lineTo(hx, ey + ry * 0.44);
  ctx.closePath();
  ctx.fill();

  // Gritty shadowed snarling mandible (recessed blood-stained slit & tiny jagged bone-teeth, NOT toy triangles!)
  if (opts.noMouth !== true) {
    const my = hy + ry * 0.64;
    const mw = rx * (biting ? 0.56 : 0.40);
    const mh = ry * (biting ? 0.26 : 0.12);
    ctx.fillStyle = '#140308';
    ctx.beginPath();
    ctx.moveTo(hx - mw, my - mh * 0.25);
    ctx.quadraticCurveTo(hx, my - mh * 1.05, hx + mw, my - mh * 0.25);
    ctx.quadraticCurveTo(hx, my + mh * 1.15, hx - mw, my - mh * 0.25);
    ctx.closePath();
    ctx.fill();

    // Subtle dried blood / dark ichor stain under lower lip
    if (L.fog < 0.65) {
      ctx.fillStyle = rgba('#3e0812', 0.64 * (1 - L.fog * 0.5));
      ctx.beginPath();
      ctx.ellipse(hx, my + mh * 0.75, mw * 0.55, Math.max(0.5, mh * 0.55), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine serrated bone-ivory teeth glints
    ctx.fillStyle = atmo('#d8ceb2', L, 0.35);
    const count = biting ? 4 : 3;
    for (let i = 0; i < count; i++) {
      const u = count === 1 ? 0 : -0.64 + (1.28 * i) / (count - 1);
      const tx = hx + u * mw;
      ctx.fillRect(tx - 0.38, my - mh * 0.62, 0.72, Math.max(0.75, mh * 0.92));
    }
  }

  // Sub-dermal glowing bio-veins or cyber-scar lines
  if (opts.veinColor) {
    ctx.strokeStyle = rgba(emissive(opts.veinColor, L), 0.70);
    ctx.lineWidth = 0.62;
    ctx.beginPath();
    ctx.moveTo(hx - rx * 0.76, hy - ry * 0.24);
    ctx.lineTo(hx - rx * 0.52, hy + ry * 0.08);
    ctx.moveTo(hx + rx * 0.76, hy - ry * 0.18);
    ctx.lineTo(hx + rx * 0.54, hy + ry * 0.14);
    ctx.stroke();
  }
}

/** Draws splayed gaunt skeletal / cyber-clawed fingers at the end of a forearm (NO round ball hands!). */
function drawClawHand(ctx, hx, hy, side, len, col, isCyber, L, rimCol) {
  ctx.strokeStyle = isCyber ? keyTint('#c4d8e8', L, 0.25) : atmo(col, L, 0.45);
  ctx.lineWidth = 0.92;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let f = -1; f <= 1; f++) {
    const spread = (f * 0.46 + side * 0.14) * len;
    const tipY = hy + len * (f === 0 ? 1.15 : 0.92);
    ctx.moveTo(hx + f * 0.55, hy);
    ctx.quadraticCurveTo(hx + spread * 0.55, hy + len * 0.55, hx + spread, tipY);
  }
  ctx.stroke();

  if (isCyber && rimCol) {
    ctx.fillStyle = emissive(rimCol, L);
    ctx.beginPath();
    ctx.arc(hx, hy, 0.85, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draws realistic tattered cloth fold highlights, dried blood/ichor grime streaks,
 * or exposed ribcage shadows across a humanoid torso.
 */
function drawTorsoDetailV2(ctx, topW, botW, ty, torsoH, opts, L) {
  if (L.fog > 0.72) return;
  const detAlpha = 1 - L.fog * 0.75;

  // Exposed skeletal sternum / collarbone V-shadow
  if (opts.exposedRibs) {
    ctx.fillStyle = rgba(atmo('#180a10', L, 0.4), 0.75 * detAlpha);
    ctx.beginPath();
    ctx.moveTo(-topW * 0.34, ty + 1.2);
    ctx.lineTo(topW * 0.34, ty + 1.2);
    ctx.lineTo(botW * 0.22, ty + torsoH * 0.68);
    ctx.lineTo(-botW * 0.22, ty + torsoH * 0.68);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = rgba(atmo('#c8bda0', L, 0.42), 0.68 * detAlpha);
    ctx.lineWidth = 0.85;
    for (let k = 0; k < 3; k++) {
      const ry = ty + 3.0 + k * 2.1;
      const rw = topW * (0.28 - k * 0.04);
      ctx.beginPath();
      ctx.moveTo(-rw, ry);
      ctx.quadraticCurveTo(0, ry + 0.85, rw, ry);
      ctx.stroke();
    }
  }

  // Wet jacket specular cloth fold ridges catching overhead streetlamp
  ctx.strokeStyle = rgba(keyTint('#ffffff', L, 0.4), 0.16 * detAlpha);
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(-topW * 0.62, ty + 2.2);
  ctx.quadraticCurveTo(-topW * 0.42, ty + torsoH * 0.48, -botW * 0.58, ty + torsoH * 0.86);
  ctx.moveTo(topW * 0.52, ty + 2.0);
  ctx.quadraticCurveTo(topW * 0.34, ty + torsoH * 0.45, botW * 0.46, ty + torsoH * 0.84);
  ctx.stroke();

  // Dried dark blood / bio-ichor chest grime
  if (opts.bloodStain !== false) {
    ctx.fillStyle = rgba('#3a0810', 0.56 * detAlpha);
    ctx.beginPath();
    ctx.moveTo(-botW * 0.35, ty + torsoH * 0.34);
    ctx.lineTo(botW * 0.18, ty + torsoH * 0.44);
    ctx.lineTo(botW * 0.06, ty + torsoH * 0.88);
    ctx.lineTo(-botW * 0.48, ty + torsoH * 0.72);
    ctx.closePath();
    ctx.fill();
  }
}

/**
 * Gritty v2 Articulated 3/4-Elevated Bio-Horror Humanoid Rig.
 * Realistic ~1:4.5 adult undead proportions:
 * - Long striding articulated legs with knees, tattered trousers & heavy boots
 * - Broad hunched V-tapered shoulders & prominent traps behind neck
 * - Asymmetrical reaching/clawing articulated arms with exposed chrome cyberware
 * - Small gaunt anatomical skull (`shadeSkull3D`) + optical-bloom eye sockets
 * - Wet-asphalt vertical neon reflection streaks (`drawWetStreak`)
 */
function drawHumanoidV2(ctx, cfg, L) {
  const {
    stride, bob, lean, attacking,
    skinHi, skinMid, skinDark,
    coatHi, coatMid, coatDark,
    pantsHi, pantsDark,
    bootColor = '#141822',
    tieColor = null,
    vestAccent = null,
    rimColor = null,
    reflectColor = null,
    cyberArmSide = 0,
    cyberLegSide = 0,
    cyberEye = null,
    veinColor = null,
    exposedRibs = false,
    bloodStain = true,
    // Realistic adult undead proportions (~1:4.5 head-to-body ratio!)
    headRx = 3.5, headRy = 4.2,
    shoulderW = 13.6, waistW = 7.4, torsoH = 12.2,
    armLen = 12.4, legH = 12.4,
    hunchY = 1.6,
    eyeColor = '#ffe258', angry = true,
    hatFn = null, propBackFn = null, propFrontFn = null,
    headOffsetY = 0, skipShadow = false, noMouth = false,
    hideHead = false,
  } = cfg;

  const rim = rimColor || L.rimColor;
  const strideSin = Math.sin(stride);
  const strideCos = Math.cos(stride);
  const pose = L.pose;
  const left = pose && footCycle(pose.cycle, 0, 1, 3.05);
  const right = pose && footCycle(pose.cycle, .5, 1, 3.05);
  const footL = pose ? left.forward * L.stepSpan * pose.gait : strideSin * 3.8;
  const footR = pose ? right.forward * L.stepSpan * pose.gait : -strideSin * 3.8;
  const footCrossL = pose ? left.forward * L.stepCross * pose.gait : 0;
  const footCrossR = pose ? right.forward * L.stepCross * pose.gait : 0;
  const turn = pose?.travelX || 0;
  const lunge = pose ? pose.attack : attacking ? Math.abs(Math.sin(stride * 2.2)) : 0;
  const slashSwing = pose ? pose.attack * 4.2 : attacking ? Math.sin(stride * 2.2) * 4.2 : 0;

  if (!skipShadow) {
    drawGroundBase(ctx, shoulderW * 0.68, 4.0, L, {
      reflectColor: reflectColor || rim,
      eyeReflectColor: eyeColor,
      reflectH: 13.0,
      feetSpan: waistW * 0.44,
      footOffsetL: footL,
      footOffsetR: footR,
      footCrossL, footCrossR,
    });
  }

  if (propBackFn) propBackFn();

  // 1. Long Articulated Striding Legs (trailing leg occluded behind advancing leg!)
  const legOrder = footL < footR
    ? [[-1, footL], [1, footR]]
    : [[1, footR], [-1, footL]];

  for (const [side, fy] of legOrder) {
    const isBack = fy < 0;
    const isCyberLeg = cyberLegSide === side;
    const hipX = side * (waistW * 0.36);
    const hipY = -legH - 0.8;
    // Pronounced zombie shambling knee bend!
    const lift = pose ? (side < 0 ? left : right).lift * pose.motion : 0;
    const kneeLift = Math.max(0, -fy * 0.25) + lift * .62;
    const across = side < 0 ? footCrossL : footCrossR;
    const kneeX = hipX + side * 1.15 + across * .54 + lean * 0.20 + (isBack ? -side * 0.3 : side * 0.4);
    const kneeY = -legH * 0.54 + fy * 0.18 - kneeLift;
    const ankleX = hipX + side * 1.25 + lean * 0.26 + across;
    const ankleY = -2.2 + fy * 0.46 - lift;

    // Guarantee legible 3D volume contrast even on dark urban tactical pants
    const litPantsHi = lerpColor(pantsHi, '#5e6f88', 0.22);
    const litPantsDark = lerpColor(pantsDark, '#1a2232', 0.26);
    const lHi = isCyberLeg
      ? (isBack ? '#72869a' : '#c4d8e8')
      : (isBack ? lerpColor(litPantsHi, '#0d121e', 0.28) : litPantsHi);
    const lDark = isCyberLeg
      ? '#202a38'
      : (isBack ? lerpColor(litPantsDark, '#080c14', 0.30) : litPantsDark);

    // Sculpted Thigh -> Knee -> Shin
    shadeLimb(ctx, hipX, hipY, kneeX, kneeY, 2.55, 2.0, lHi, lDark, L, isBack ? null : rim);
    shadeLimb(ctx, kneeX, kneeY, ankleX, ankleY, 1.9, 1.48, lHi, lDark, L, isBack ? null : rim);

    // Knee pad / torn pant specular highlight or chrome piston knee
    if (!isBack) {
      if (isCyberLeg) {
        ctx.fillStyle = emissive(rim, L);
        ctx.beginPath(); ctx.arc(kneeX, kneeY, 1.05, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = rgba(keyTint(lHi, L, 0.42), 0.78);
        ctx.beginPath(); ctx.ellipse(kneeX, kneeY, 1.55, 1.0, side * 0.18, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Solid beveled combat boot with distinct toe cap highlight (NO full-box neon wireframe!)
    const bx = ankleX + side * 0.45;
    const by = ankleY + 1.05;
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(bx - 1.8, by - 1.3);
      ctx.lineTo(bx + 1.8, by - 1.3);
      ctx.lineTo(bx + 2.4 + side * 0.5, by + 0.9);
      ctx.lineTo(bx - 2.2 + side * 0.2, by + 1.15);
      ctx.closePath();
    }, bx - 2, by - 1.3, bx + 2.5, by + 1.2,
      lerpColor(bootColor, '#6e829c', isBack ? 0.28 : 0.56),
      lerpColor(bootColor, '#2e3848', isBack ? 0.24 : 0.42),
      '#0b0f18', L, null);

    // Subtle top toe-cap wet streetlamp glint on advancing boot
    if (!isBack) {
      ctx.strokeStyle = rgba(keyTint('#c8dcf0', L, 0.3), 0.42 * (1 - L.fog * 0.35));
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(bx - 1.2, by - 0.6); ctx.lineTo(bx + 1.5 + side * 0.3, by - 0.3);
      ctx.stroke();
    }
  }

  // 2. Forward-Leaning Predatory Torso, Hunched Traps, Asymmetrical Claw Arms & Gaunt Skull
  ctx.save();
  ctx.translate(lean + turn * 1.25, bob + lunge * 1.8 - (L.recoil || 0) * 2);

  const ty = -legH - torsoH + 0.6;
  const topW = shoulderW * 0.50;
  const botW = waistW * 0.50;

  // Pelvis / tattered belt ambient occlusion
  ctx.fillStyle = rgba(atmo('#04060c', L, 0.42), 0.78);
  ctx.beginPath();
  ctx.ellipse(0, ty + torsoH - 0.3, botW * 1.18, 2.0, 0, 0, Math.PI * 2);
  ctx.fill();

  // Trailing arm drawn behind torso for 3D depth separation when striding asymmetrically
  const drawArticulatedArm = (side) => {
    const isCyber = cyberArmSide === side;
    const shX = side * (topW + 0.2);
    const shY = ty + 2.0;
    const asym = side < 0 ? 0.88 : 1.08;
    const reachY = attacking
      ? armLen * 0.95 + slashSwing * side * 0.55
      : armLen * 0.76 * asym + Math.sin(stride + side * 1.45) * 2.4;
    // Predatory inward-reaching clawing elbows & forearms
    const elbowX = shX + side * (attacking ? 2.4 : 2.1) + strideCos * side * 0.4;
    const elbowY = shY + reachY * 0.46;
    const wristX = shX + side * (attacking ? 0.5 : 1.5) + turn * 2.4;
    const wristY = shY + reachY;

    // Armpit ambient occlusion
    ctx.fillStyle = rgba('#03050a', 0.56);
    ctx.beginPath(); ctx.arc(shX - side * 0.7, shY + 1.1, 2.0, 0, Math.PI * 2); ctx.fill();

    // Deltoid shoulder + Upper Arm
    shadeLimb(ctx, shX, shY, elbowX, elbowY, 2.05, 1.45,
      isCyber ? '#9bb2c4' : coatHi, isCyber ? '#1d2634' : coatDark, L, side > 0 ? rim : null);

    // Forearm (exposed bare necrotic arm or gleaming chrome cyber-strut!)
    shadeLimb(ctx, elbowX, elbowY, wristX, wristY, 1.40, 1.02,
      isCyber ? '#d0e2f0' : skinHi, isCyber ? '#253244' : skinDark, L, isCyber || side > 0 ? rim : null);

    if (isCyber) {
      // Glowing cyberware actuator joint + frayed sparking wire loop
      drawGlow(ctx, elbowX, elbowY, 2.8, rim, 0.55);
      ctx.fillStyle = emissive(rim, L);
      ctx.beginPath(); ctx.arc(elbowX, elbowY, 0.92, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = rgba(emissive('#ff6448', L), 0.72);
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.moveTo(elbowX, elbowY);
      ctx.quadraticCurveTo(elbowX + side * 2.2, elbowY + 2.4, wristX + side * 0.6, wristY - 1.2);
      ctx.stroke();
    }

    // Splayed skeletal / cyber claw fingers reaching forward
    drawClawHand(ctx, wristX, wristY, side, attacking ? 3.4 : 2.5,
      isCyber ? '#d8eefc' : skinHi, isCyber, L, rim);
  };

  // Draw left arm slightly behind shoulder, torso in middle, right reaching arm forward
  drawArticulatedArm(-1);

  // Broad hunched upper-back/traps mound curving ominously behind the neck
  shadeOrb(ctx, 0, ty + 0.6 - hunchY * 0.35, topW * 0.94, 3.6 + hunchY * 0.3, 0,
    coatHi, coatMid, coatDark, L, rim, 0.56);

  // Tapered V-shaped ragged cyber-streetwear torso jacket with jagged asymmetric torn hem!
  const torsoGrad = ctx.createLinearGradient(-topW, ty - 2, topW, ty + torsoH);
  torsoGrad.addColorStop(0, keyTint(coatHi, L, 0.24));
  torsoGrad.addColorStop(0.46, atmo(coatMid, L, 0.48));
  torsoGrad.addColorStop(1, atmo(coatDark, L, 0.56));

  ctx.fillStyle = torsoGrad;
  ctx.beginPath();
  ctx.moveTo(-topW, ty + 1.6);
  ctx.lineTo(-topW * 0.52, ty - 1.4);
  ctx.lineTo(topW * 0.52, ty - 1.4);
  ctx.lineTo(topW, ty + 1.6);
  ctx.lineTo(botW + 1.2, ty + torsoH - 0.6);
  // Ragged shredded coat hem points
  ctx.lineTo(botW * 0.45, ty + torsoH + 2.0);
  ctx.lineTo(0.4, ty + torsoH - 0.4);
  ctx.lineTo(-botW * 0.42, ty + torsoH + 1.6);
  ctx.lineTo(-botW - 1.1, ty + torsoH - 0.2);
  ctx.closePath();
  ctx.fill();

  // Coat lapels, cloth fold shading, dried blood grime & optional exposed ribcage
  ctx.strokeStyle = rgba(atmo('#04060c', L, 0.42), 0.60);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-topW * 0.48, ty + 0.4); ctx.lineTo(-botW * 0.28, ty + torsoH - 0.8);
  ctx.moveTo(topW * 0.48, ty + 0.4); ctx.lineTo(botW * 0.28, ty + torsoH - 0.8);
  ctx.stroke();

  drawTorsoDetailV2(ctx, topW, botW, ty, torsoH, { exposedRibs, bloodStain }, L);

  // Razor Cyberpunk neon rim tracing right collar, shoulder & coat edge
  ctx.strokeStyle = rgba(emissive(rim, L), 0.74 * (1 - L.fog * 0.24));
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(-topW * 0.15, ty - 1.3);
  ctx.lineTo(topW * 0.52, ty - 1.3);
  ctx.lineTo(topW, ty + 1.7);
  ctx.lineTo(botW + 1.1, ty + torsoH * 0.78);
  ctx.stroke();

  if (vestAccent) {
    ctx.strokeStyle = rgba(emissive(vestAccent, L), 0.88);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-topW * 0.54, ty + 3.2); ctx.lineTo(topW * 0.54, ty + 3.2);
    ctx.stroke();
  }
  if (tieColor) {
    ctx.fillStyle = atmo('#bab6a6', L, 0.45);
    ctx.beginPath();
    ctx.moveTo(-2.1, ty + 1.2); ctx.lineTo(2.1, ty + 1.2); ctx.lineTo(0, ty + 5.0); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = atmo(tieColor, L, 0.42);
    ctx.beginPath();
    ctx.moveTo(-0.85, ty + 1.8); ctx.lineTo(0.85, ty + 1.8);
    ctx.lineTo(1.25, ty + 8.6); ctx.lineTo(0, ty + 10.6); ctx.lineTo(-1.1, ty + 8.4);
    ctx.closePath();
    ctx.fill();
  }

  drawArticulatedArm(1);

  // 3. Sinewy Neck Tendons + Chin Ambient Occlusion Cast onto Upper Chest
  const hy = ty - headRy * 0.72 + headOffsetY + lunge * 1.3;
  ctx.fillStyle = rgba(atmo('#03050a', L, 0.42), 0.72);
  ctx.beginPath();
  ctx.ellipse(0, hy + headRy * 0.94, headRx * 0.92, headRy * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  // Exposed dark neck/collarbone tendons connecting hunched traps to jaw
  shadeLimb(ctx, -1.2, ty + 1.6, -0.7, hy + headRy * 0.62, 1.0, 0.75, skinMid, skinDark, L);
  shadeLimb(ctx, 1.2, ty + 1.6, 0.7, hy + headRy * 0.62, 1.0, 0.75, skinMid, skinDark, L);

  // 4. Gaunt Sculpted Realistic Bio-Horror Skull (small ~1:4.5 head ratio!)
  if (!hideHead) {
    shadeSkull3D(ctx, turn * 1.4, hy, headRx, headRy, lean * 0.06, skinHi, skinMid, skinDark, L, rim);
    drawBioFaceV2(ctx, turn * 1.9, hy, headRx, headRy, {
      eyeColor, cyberEye, angry, biting: attacking, veinColor, noMouth,
    }, L);
  }

  if (hatFn) hatFn(turn * 1.4, hy, headRx, headRy);
  if (propFrontFn) propFrontFn(ty, hy, headRx, headRy);

  ctx.restore();
}

// =========================================================================
// 18 ICONIC REGULAR ZOMBIES + mini_rusher (v2 GRITTY BIO-HORROR REALISM)
// =========================================================================

// 1. Walker (Night-City Corporate Drifter Corpse — gaunt skull, exposed ribs, shredded suit, chrome forearm)
function drawWalker(ctx, t, attacking, _enemy, L) {
  const stride = t * 5.0;
  drawHumanoidV2(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.4, lean: Math.sin(stride) * 1.15, attacking,
    skinHi: '#8fb478', skinMid: '#55744a', skinDark: '#202e20',
    coatHi: '#564c50', coatMid: '#302a32', coatDark: '#121018',
    pantsHi: '#344056', pantsDark: '#111622',
    tieColor: '#b82230', cyberArmSide: 1, exposedRibs: true,
    eyeColor: '#ffe052', cyberEye: '#46f2ff', veinColor: '#52c474',
    reflectColor: L.rimColor,
    headRx: 3.5, headRy: 4.1, shoulderW: 13.8, waistW: 7.2, torsoH: 12.2, armLen: 12.4, legH: 12.6,
    hatFn: (hx, hy, rx, ry) => {
      // Matted ragged hair tufts & exposed temple neural socket with cyan glint
      ctx.strokeStyle = atmo('#141218', L, 0.45);
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(hx - rx * 0.65, hy - ry * 0.82); ctx.lineTo(hx - rx * 1.05, hy - ry * 1.18);
      ctx.moveTo(hx + rx * 0.15, hy - ry * 0.94); ctx.lineTo(hx + rx * 0.72, hy - ry * 1.24);
      ctx.stroke();
      ctx.fillStyle = atmo('#8ea2b4', L, 0.42);
      ctx.fillRect(hx + rx * 0.65, hy - ry * 0.32, 1.3, 1.8);
      ctx.fillStyle = emissive('#46f2ff', L);
      ctx.fillRect(hx + rx * 0.72, hy - ry * 0.24, 0.85, 0.85);
    },
  }, L);
}

// Canvas counter-motion in the screen projection. Keep the world contact
// mark planted while the shoulders and tail follow independent trajectories.
function paintedStep(L, offset, lift, support) {
  const p = L.pose;
  if (!p) return null;
  const phase = footCycle(p.cycle, offset, 2*support, lift, support);
  return {
    x: phase.forward * L.stepCross * p.gait,
    y: phase.forward * L.stepSpan * .46 * p.gait,
    lift: phase.lift * p.motion,
  };
}

// 2. Swift Hyena (Gaunt Cyber-Feral Razor Hound — muscular predator spine, digitigrade legs, elongated snarling muzzle!)
function drawHyena(ctx, t, attacking, _enemy, L) {
  const gallop = L.pose ? L.pose.cycle*TURN : t * 12.6;
  const bounce = Math.abs(Math.sin(gallop)) * -2.6 * (L.pose?.motion ?? 1);
  const rim = lerpColor(L.rimColor, '#ff9836', 0.52);

  drawGroundBase(ctx, 11.4, 3.8, L, {
    lift: -bounce, reflectColor: '#ff8e2c', eyeReflectColor: '#ffea48', reflectH: 10.5,
  });

  ctx.save();
  ctx.translate(0, bounce);

  // Articulated gaunt digitigrade predator legs (back haunches + lunging forelimbs with cyber-struts!)
  const legs = [
    [-6.6, -11.6, -8.2, -6.2, -7.2, -1.2, 0.0, true],
    [6.6, -11.6, 8.2, -6.2, 7.2, -1.2, 3.1, true],
    [-4.6, -9.2, -6.2, -4.6, -4.8, -0.8, 1.5, false],
    [4.6, -9.2, 6.2, -4.6, 4.8, -0.8, 4.6, false],
  ];
  for (const [hx, hy0, knee, ky, toe, fy0, ph, back] of legs) {
    const paw = paintedStep(L, ((hx > 0) === !back ? 0 : .5) + (back ? 0 : .073), 2.6, .39);
    const dx = paw?.x || 0;
    const fx = toe + dx;
    const kx = knee + dx * .42;
    const sw = paw ? (paw.y - bounce - paw.lift) / .45
      : Math.sin(gallop + ph) * 3.2;
    const lHi = back ? '#523b2e' : '#a87b54';
    const lDk = back ? '#1b110d' : '#2e1b13';
    shadeLimb(ctx, hx, hy0, kx, ky + sw * 0.28, 1.7, 1.2, lHi, lDk, L, back ? null : rim);
    shadeLimb(ctx, kx, ky + sw * 0.28, fx, fy0 + sw * 0.45, 1.15, 0.8, back ? '#768694' : '#b8cad8', '#1c242e', L, back ? null : rim);
    // Razor claws digging into wet asphalt
    ctx.strokeStyle = atmo('#dfd5bc', L, 0.4);
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(fx - 0.8, fy0 + sw * 0.45); ctx.lineTo(fx - 1.2, fy0 + 1.4 + sw * 0.45);
    ctx.moveTo(fx + 0.8, fy0 + sw * 0.45); ctx.lineTo(fx + 1.2, fy0 + 1.4 + sw * 0.45);
    ctx.stroke();
  }

  // Hunched gaunt muscular predator ribcage & sloped hyena back (angular silhouette, NOT a fuzzy ball!)
  const bodyGrad = ctx.createLinearGradient(-9, -18, 9, -7);
  bodyGrad.addColorStop(0, keyTint('#b88458', L, 0.20));
  bodyGrad.addColorStop(0.5, atmo('#6e462f', L, 0.48));
  bodyGrad.addColorStop(1, atmo('#24140e', L, 0.56));
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(0, -18.2);
  ctx.lineTo(6.8, -15.4);
  ctx.lineTo(9.4, -10.8);
  ctx.lineTo(5.6, -6.8);
  ctx.lineTo(-5.6, -6.8);
  ctx.lineTo(-9.4, -10.8);
  ctx.lineTo(-6.8, -15.4);
  ctx.closePath();
  ctx.fill();

  // Exposed rib contours & dark mottled hyena pelt stripes
  ctx.strokeStyle = rgba(atmo('#1e0e08', L, 0.42), 0.72);
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-7.2, -12.6); ctx.lineTo(-3.4, -10.2);
  ctx.moveTo(7.2, -12.6); ctx.lineTo(3.4, -10.2);
  ctx.moveTo(-6.4, -9.8); ctx.lineTo(-3.0, -8.0);
  ctx.moveTo(6.4, -9.8); ctx.lineTo(3.0, -8.0);
  ctx.stroke();

  // Jagged chrome spinal dorsal blades & pulsing adrenaline nodes!
  for (const [sy, h] of [[-17.5, 3.6], [-14.8, 3.2], [-12.2, 2.6]]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(-1.6, sy + 1.0); ctx.lineTo(0, sy - h); ctx.lineTo(1.6, sy + 1.0); ctx.closePath();
    }, -1.6, sy - h, 1.6, sy + 1, '#dceaf4', '#687a8c', '#1c2430', L, rim);
  }
  drawGlow(ctx, 0, -15.6, 3.2, '#ff9c32', 0.58);

  // Low forward-thrust elongated canine predator skull + jagged torn ears!
  const hy = -9.6 + (attacking ? 2.6 : 0);
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 2.4, hy - 3.0);
      ctx.lineTo(s * 6.4, hy - 8.6);
      ctx.lineTo(s * 4.6, hy - 3.8);
      ctx.lineTo(s * 0.8, hy - 4.2);
      ctx.closePath();
    }, s * 1, hy - 8.6, s * 6.4, hy - 3.0, '#b88456', '#6c442c', '#22130e', L, s > 0 ? rim : null);
  }

  // Elongated wolf-hyena cranium & tapered steel-jawed snout
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(0, hy - 5.2);
    ctx.lineTo(4.6, hy - 2.4);
    ctx.lineTo(3.4, hy + 2.4);
    ctx.lineTo(1.8, hy + 5.6);
    ctx.lineTo(-1.8, hy + 5.6);
    ctx.lineTo(-3.4, hy + 2.4);
    ctx.lineTo(-4.6, hy - 2.4);
    ctx.closePath();
  }, -4.6, hy - 5.2, 4.6, hy + 5.6, '#c49266', '#7a4e34', '#26160e', L, rim);

  // Steel cyber-jaw muzzle clamp & glistening fangs
  ctx.strokeStyle = atmo('#9ab0c2', L, 0.42);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(-2.8, hy + 2.2); ctx.lineTo(2.8, hy + 2.2);
  ctx.stroke();

  drawBioFaceV2(ctx, 0, hy - 0.6, 4.2, 4.6, {
    eyeColor: '#ffea4c', cyberEye: '#ff2e38', angry: true, biting: attacking,
  }, L);
  ctx.restore();
}

// 3. Heavy Zombie (Hulking Hydraulic Exo-Harness Juggernaut — muscular hunched titan, bolted steel pauldron & pistons!)
function drawHeavy(ctx, t, attacking, _enemy, L) {
  const stride = t * 3.4;
  const stomp = Math.abs(Math.sin(stride)) * -2.2;
  const slam = attacking ? Math.sin(t * 7.6) * 6.8 : 0;
  const rim = lerpColor(L.rimColor, '#ffa23c', 0.42);

  drawGroundBase(ctx, 16.4, 5.8, L, {
    reflectColor: '#ff902e', eyeReflectColor: '#ffdf5c', reflectH: 15.5, feetSpan: 6.8,
    footOffsetL: Math.sin(stride) * 2.8, footOffsetR: -Math.sin(stride) * 2.8,
  });

  // Articulated heavy hydraulic armored legs with sculpted knee-guards & heavy combat stompers
  for (const s of [-1, 1]) {
    const fy = s * Math.sin(stride) * 2.8;
    const isBack = fy < 0;
    const hipX = s * 5.8;
    const kneeX = s * 6.8;
    const kneeY = -9.4 + fy * 0.25;
    const ankleX = s * 7.2;
    const ankleY = -2.4 + fy * 0.42;

    shadeLimb(ctx, hipX, -16.2, kneeX, kneeY, 3.6, 2.9, isBack ? '#485464' : '#6c7e92', '#171e28', L, isBack ? null : rim);
    shadeLimb(ctx, kneeX, kneeY, ankleX, ankleY, 2.8, 2.3, isBack ? '#3e4a58' : '#647688', '#141a22', L, isBack ? null : rim);

    // Beveled hexagonal bolted steel knee-guard plate
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(kneeX - 2.8, kneeY - 2.2); ctx.lineTo(kneeX + 2.8, kneeY - 2.2);
      ctx.lineTo(kneeX + 3.4, kneeY + 1.2); ctx.lineTo(kneeX, kneeY + 2.6); ctx.lineTo(kneeX - 3.4, kneeY + 1.2);
      ctx.closePath();
    }, kneeX - 3.4, kneeY - 2.2, kneeX + 3.4, kneeY + 2.6,
      isBack ? '#5c6c7c' : '#a8bccd', isBack ? '#2c3642' : '#4a5a68', '#121820', L, isBack ? null : rim);

    // Hydraulic piston strut running along outer calf
    ctx.strokeStyle = atmo('#d2e4f0', L, 0.38);
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(kneeX + s * 2.6, kneeY + 0.5); ctx.lineTo(ankleX + s * 2.8, ankleY - 0.5); ctx.stroke();

    // Grounded steel-toed demolition combat boot
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(ankleX - 2.8, ankleY - 0.8); ctx.lineTo(ankleX + 2.8, ankleY - 0.8);
      ctx.lineTo(ankleX + 3.8 + s * 0.8, ankleY + 2.2); ctx.lineTo(ankleX - 3.4 + s * 0.4, ankleY + 2.4);
      ctx.closePath();
    }, ankleX - 3.8, ankleY - 0.8, ankleX + 4.4, ankleY + 2.4,
      isBack ? '#4c5866' : '#7e90a2', '#26303c', '#0b0f16', L, null);
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.1, stomp);

  // Tattered industrial waist belt & pelvic armor flap
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-9.6, -15.2); ctx.lineTo(9.6, -15.2);
    ctx.lineTo(8.2, -11.6); ctx.lineTo(0, -10.2); ctx.lineTo(-8.2, -11.6);
    ctx.closePath();
  }, -9.6, -15.2, 9.6, -10.2, '#4c5866', '#262e3a', '#0c1018', L);

  // Massive hunched angular mutated upper back & chest (organic muscular contour, NOT a smooth trapezoid!)
  const torsoGrad = ctx.createRadialGradient(-5, -31, 3, 2, -23, 22);
  torsoGrad.addColorStop(0, keyTint('#94b27c', L, 0.22));
  torsoGrad.addColorStop(0.46, atmo('#4a6242', L, 0.46));
  torsoGrad.addColorStop(1, atmo('#162218', L, 0.56));
  ctx.fillStyle = torsoGrad;
  ctx.beginPath();
  ctx.moveTo(-14.6, -34.8);
  ctx.quadraticCurveTo(-9.0, -40.2, 0, -40.0);
  ctx.quadraticCurveTo(9.0, -40.2, 14.6, -34.8);
  ctx.lineTo(13.6, -23.5);
  ctx.lineTo(9.4, -14.2);
  ctx.lineTo(-9.4, -14.2);
  ctx.lineTo(-13.6, -23.5);
  ctx.closePath();
  ctx.fill();

  // Sculpted pectoral muscle volume highlights + deep scarred chest striations & dried blood grime
  ctx.fillStyle = rgba(keyTint('#b6d496', L, 0.2), 0.24);
  ctx.beginPath();
  ctx.ellipse(-5.4, -29.2, 4.6, 2.8, 0.16, 0, Math.PI * 2);
  ctx.ellipse(5.4, -29.2, 4.6, 2.8, -0.16, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = rgba(atmo('#111a14', L, 0.44), 0.78);
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.moveTo(-10.2, -26.5); ctx.quadraticCurveTo(-4.8, -23.4, 0, -26.0);
  ctx.quadraticCurveTo(4.8, -23.4, 10.2, -26.5);
  ctx.moveTo(0, -26.0); ctx.lineTo(0, -15.2);
  ctx.moveTo(-6.5, -20.5); ctx.lineTo(6.5, -20.5);
  ctx.stroke();

  // Dried blood grime across left ribs + glowing orange bio-overload veins
  ctx.fillStyle = rgba('#3a0810', 0.48);
  ctx.beginPath(); ctx.ellipse(-4.5, -19.5, 4.4, 3.2, 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = rgba(emissive('#ff7c32', L), 0.72);
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(4.5, -31.5); ctx.lineTo(8.5, -26.5); ctx.lineTo(6.2, -19.5);
  ctx.stroke();

  // Heavy industrial demolition chain + rusted steel gorget harness
  ctx.strokeStyle = atmo('#92a4b4', L, 0.42);
  ctx.lineWidth = 2.4;
  ctx.setLineDash?.([3.0, 1.8]);
  ctx.beginPath(); ctx.moveTo(-12.5, -34.2); ctx.lineTo(10.2, -14.8); ctx.stroke();
  ctx.setLineDash?.([]);

  // Colossal bolted steel left demolition pauldron + hazard chevron + strobing amber beacon!
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-17.8, -36.2); ctx.lineTo(-5.8, -39.5); ctx.lineTo(-4.8, -28.0);
    ctx.lineTo(-16.2, -26.2); ctx.closePath();
  }, -18, -39.5, -5, -26, '#a4b8c6', '#4a5a68', '#171f28', L, rim);
  ctx.fillStyle = atmo('#eeb434', L, 0.40);
  ctx.fillRect(-16.0, -30.5, 9.6, 2.2);
  ctx.fillStyle = '#141820';
  for (let k = 0; k < 3; k++) ctx.fillRect(-14.8 + k * 3.1, -30.5, 1.3, 2.2);
  drawGlow(ctx, -12.6, -37.8, 6.2, '#ffae38', 0.78);
  ctx.fillStyle = '#fff0a4';
  ctx.beginPath(); ctx.arc(-12.6, -37.8, 1.5, 0, Math.PI * 2); ctx.fill();

  // Articulated massive mutant arms + angular hydraulic knuckle-gauntlets!
  for (const s of [-1, 1]) {
    const fy = -16.8 + (s < 0 ? slam : -slam * 0.45);
    const elX = s * 15.2;
    const elY = -26.2 + (s < 0 ? slam * 0.35 : 0);
    shadeLimb(ctx, s * 12.2, -32.8, elX, elY, 4.0, 3.4, '#7a9468', '#202e1e', L, s > 0 ? rim : null);
    shadeLimb(ctx, elX, elY, s * 16.4, fy, 3.4, 3.0, '#6a825a', '#1b281a', L, s > 0 ? rim : null);

    // Angular steel pneumatic demolition fist (NOT a smooth oval!)
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 16.4 - 3.6, fy - 2.6);
      ctx.lineTo(s * 16.4 + 3.6, fy - 2.6);
      ctx.lineTo(s * 16.4 + 4.4, fy + 4.4);
      ctx.lineTo(s * 16.4, fy + 5.8);
      ctx.lineTo(s * 16.4 - 4.4, fy + 4.4);
      ctx.closePath();
    }, s * 16.4 - 4.4, fy - 2.6, s * 16.4 + 4.4, fy + 5.8, '#b4c6d4', '#50606e', '#161e26', L, rim);
    ctx.strokeStyle = rgba(emissive('#ff9632', L), 0.72);
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(s * 16.4 - 2.6, fy + 1.4); ctx.lineTo(s * 16.4 + 2.6, fy + 1.4); ctx.stroke();
  }

  // Small furious scarred skull recessed deep between massive hunched traps (~1:4.6 ratio!)
  const hy = -37.2;
  ctx.fillStyle = rgba('#03050a', 0.72);
  ctx.beginPath(); ctx.ellipse(0, hy + 5.2, 6.2, 2.6, 0, 0, Math.PI * 2); ctx.fill();
  shadeSkull3D(ctx, 0, hy, 4.4, 5.0, 0, '#96b87e', '#527044', '#1d2d1b', L, rim);
  drawBioFaceV2(ctx, 0, hy, 4.2, 4.8, {
    eyeColor: '#ffe052', angry: true, biting: attacking, veinColor: '#ff7832',
  }, L);
  ctx.restore();
}

// 4. Twin-Head Zombie (Grotesque Ripperdoc Bio-Chimera — twin gaunt skulls on sinewy necks + neural arc!)
function drawTwoHead(ctx, t, attacking, _enemy, L) {
  const stride = t * 5.6;
  const bob = Math.abs(Math.sin(stride)) * -1.6;
  const rim = lerpColor(L.rimColor, '#ff467e', 0.48);

  drawGroundBase(ctx, 12.6, 4.4, L, {
    reflectColor: '#ff3e74', eyeReflectColor: '#46f2ff', reflectH: 13.0, feetSpan: 4.2,
    footOffsetL: Math.sin(stride) * 3.4, footOffsetR: -Math.sin(stride) * 3.4,
  });

  // Long articulated striding legs
  for (const [s, fy] of [[-1, Math.sin(stride) * 3.4], [1, -Math.sin(stride) * 3.4]]) {
    const isBack = fy < 0;
    const kx = s * 4.6;
    const ky = -6.8 + fy * 0.22;
    shadeLimb(ctx, s * 3.8, -12.6, kx, ky, 2.3, 1.8, isBack ? '#342c44' : '#524468', '#14101e', L, isBack ? null : rim);
    shadeLimb(ctx, kx, ky, s * 4.8, -1.8 + fy * 0.44, 1.75, 1.35, isBack ? '#2e283c' : '#4a3e5e', '#100c18', L, isBack ? null : rim);
    shadePlate(ctx, () => {
      rRect(ctx, s * 4.8 - 2.2, -2.0 + fy * 0.44, 4.4, 2.2, 0.8);
    }, s * 4.8 - 2, -2, s * 4.8 + 2, 0.5, '#3c4050', '#1a1e28', '#07090e', L);
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.1, bob);

  // Broad stitched burgundy surgical butcher coat split down the center sternum
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-10.2, -25.2); ctx.lineTo(10.2, -25.2);
    ctx.lineTo(7.4, -11.4); ctx.lineTo(2.4, -13.2); ctx.lineTo(-1.2, -10.8); ctx.lineTo(-7.6, -12.0);
    ctx.closePath();
  }, -10.2, -25.2, 10.2, -11, '#844256', '#4a1e30', '#1a0914', L, rim);

  // Glowing crimson surgical chest suture with steel staples
  ctx.strokeStyle = rgba(emissive('#ff547c', L), 0.85);
  ctx.lineWidth = 1.25;
  ctx.beginPath(); ctx.moveTo(0, -24.5); ctx.lineTo(0, -12.4); ctx.stroke();
  ctx.strokeStyle = atmo('#c2d0dc', L, 0.4);
  ctx.lineWidth = 0.75;
  for (let sy = -22.5; sy <= -14.5; sy += 2.6) {
    ctx.beginPath(); ctx.moveTo(-1.6, sy); ctx.lineTo(1.6, sy); ctx.stroke();
  }

  // Asymmetrical thrashing clawed arms
  for (const s of [-1, 1]) {
    const sw = Math.sin(t * 9.8 + s * 1.6) * 3.4;
    const ex = s * 11.4;
    const ey = -18.5 + sw * 0.45;
    const wx = s * 12.6;
    const wy = -10.6 + sw;
    shadeLimb(ctx, s * 9.4, -23.6, ex, ey, 2.2, 1.6, '#7a3c4e', '#260e18', L, s > 0 ? rim : null);
    shadeLimb(ctx, ex, ey, wx, wy, 1.55, 1.1, '#92c46c', '#2c4a22', L, s > 0 ? rim : null);
    drawClawHand(ctx, wx, wy, s, attacking ? 3.5 : 2.6, '#98cc72', false, L, rim);
  }

  // Sinewy twin crooked necks + crackling neural-bridge power arc
  const hyL = -30.2 + Math.sin(t * 7.4) * 1.1;
  const hyR = -29.6 + Math.sin(t * 7.4 + 2.0) * 1.1;
  shadeLimb(ctx, -3.4, -24.5, -5.0, hyL + 3.0, 1.8, 1.3, '#6e9c4e', '#243a1a', L);
  shadeLimb(ctx, 3.4, -24.5, 5.2, hyR + 3.0, 1.8, 1.3, '#608c44', '#203216', L);

  drawGlow(ctx, 0, Math.min(hyL, hyR) - 4.2, 4.8, '#46f2ff', 0.48);
  ctx.strokeStyle = emissive('#4ef4ff', L);
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(-4.0, hyL - 1.8);
  ctx.quadraticCurveTo(0, Math.min(hyL, hyR) - 6.2, 4.0, hyR - 1.8);
  ctx.stroke();

  // Twin distinct gaunt anatomical skulls (smaller, fierce, asymmetrical tilts!)
  for (const [side, hy, phase] of [[-1, hyL, 0], [1, hyR, 2.0]]) {
    const hx = side * 5.2;
    shadeSkull3D(ctx, hx, hy, 3.1, 3.8, side * 0.14,
      side < 0 ? '#9ed076' : '#8ab86a',
      side < 0 ? '#5c8a40' : '#4d7636',
      '#1e3216', L, rim);
    drawBioFaceV2(ctx, hx, hy, 3.0, 3.6, {
      eyeColor: side < 0 ? '#ffea58' : '#ff5a44',
      cyberEye: side < 0 ? '#46f2ff' : '#ffea58',
      angry: true,
      biting: attacking || Math.sin(t * 8.2 + phase) > 0.2,
    }, L);
  }
  ctx.restore();
}

// 5. Carrion Crow (Sleek Serrated Carbon-Feather Cyber-Raven — AIRBORNE!)
function drawCrow(ctx, t, attacking, _enemy, L) {
  const flap = Math.sin(t * 16.0);
  const wingLift = flap * 9.4;
  const rim = lerpColor(L.rimColor, '#b868ff', 0.48);

  ctx.save();
  ctx.translate(0, -10);

  // Swept multi-segmented serrated carbon-fiber/organic predator wings!
  for (const s of [-1, 1]) {
    const elbowX = s * 9.8;
    const elbowY = -5.6 + wingLift * 0.48;
    const tipX = s * 21.4;
    const tipY = -3.4 + wingLift;

    const wg = ctx.createLinearGradient(0, -6, tipX, tipY);
    wg.addColorStop(0, keyTint('#5c507e', L, 0.22));
    wg.addColorStop(0.45, atmo('#28203c', L, 0.48));
    wg.addColorStop(1, atmo('#0d0a18', L, 0.54));

    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.moveTo(s * 2.4, -3.2);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(tipX, tipY);
    // Razor serrated primary flight feathers
    ctx.lineTo(s * 17.4, 1.4 + wingLift * 0.78);
    ctx.lineTo(s * 15.2, -0.4 + wingLift * 0.60);
    ctx.lineTo(s * 13.0, 3.0 + wingLift * 0.54);
    ctx.lineTo(s * 10.6, 1.0 + wingLift * 0.38);
    ctx.lineTo(s * 8.2, 4.2 + wingLift * 0.25);
    ctx.lineTo(s * 3.0, 3.8);
    ctx.closePath();
    ctx.fill();

    // Glowing neon airfoil leading-edge & carbon wing spars
    ctx.strokeStyle = rgba(emissive(rim, L), 0.86 * (1 - L.fog * 0.25));
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(s * 2.6, -3.2); ctx.lineTo(elbowX, elbowY); ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Wing-root micro-thruster optical bloom
    drawGlow(ctx, s * 6.2, -2.4 + wingLift * 0.2, 4.4, '#46ecff', 0.58);
  }

  // Forked razor tail stabilizer blades
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-4.0, -4.6); ctx.lineTo(4.0, -4.6);
    ctx.lineTo(5.2, -13.2); ctx.lineTo(0, -9.8); ctx.lineTo(-5.2, -13.2);
    ctx.closePath();
  }, -5.2, -13.2, 5.2, -4.6, '#50446e', '#221b34', '#0b0816', L, rim);

  // Sleek angular obsidian-carbon avian torso (pointed sternum, NOT a plump teardrop!)
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(0, -8.8);
    ctx.lineTo(5.0, -2.6);
    ctx.lineTo(3.8, 5.0);
    ctx.lineTo(0, 7.2);
    ctx.lineTo(-3.8, 5.0);
    ctx.lineTo(-5.0, -2.6);
    ctx.closePath();
  }, -5, -8.8, 5, 7.2, '#6c5d8e', '#2c2242', '#0f0c1c', L, rim);

  // Tucked razor steel talons flanking chest
  ctx.strokeStyle = atmo('#b6c8d8', L, 0.42);
  ctx.lineWidth = 0.9;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 3.0, 3.6); ctx.lineTo(s * 4.4, 6.8);
    ctx.moveTo(s * 2.2, 4.2); ctx.lineTo(s * 3.0, 7.4);
    ctx.stroke();
  }

  // Sleek hooked titanium-obsidian raven beak slicing downward
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-1.9, 5.0); ctx.lineTo(1.9, 5.0);
    ctx.lineTo(0, 12.6 + (attacking ? 2.4 : 0));
    ctx.closePath();
  }, -2, 5.0, 2, 13.0, '#d8e4ee', '#748292', '#1d242e', L, '#88f4ff');

  // Piercing optical-bloom crimson hunter scanner slits
  for (const s of [-1, 1]) {
    drawGlow(ctx, s * 2.2, 2.2, 4.6, '#ff2c3c', 0.85);
    ctx.fillStyle = emissive('#ff3846', L);
    ctx.beginPath();
    ctx.moveTo(s * 0.8, 2.8); ctx.lineTo(s * 3.6, 1.4); ctx.lineTo(s * 2.8, 3.2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(s * 2.1, 2.2, 0.55, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// 6. Mutant Wasp (Razor Segmented Cyber-Hornet Bio-Drone — AIRBORNE + RANGED)
function drawWasp(ctx, t, attacking, _enemy, L) {
  const buzz = Math.sin(t * 36);
  const venomCol = attacking ? '#d4ff38' : '#8ef034';
  const rim = '#ffe052';

  ctx.save();
  ctx.translate(0, -11);

  // Dual pairs of sleek angular serrated translucent wings with high-speed motion blur!
  for (const s of [-1, 1]) {
    for (const [wy, scaleW, angOff] of [[-4.2, 1.0, 0.18], [-1.2, 0.72, 0.52]]) {
      ctx.save();
      ctx.rotate(s * (angOff + buzz * 0.24));
      const wg = ctx.createLinearGradient(0, wy, s * 19 * scaleW, wy - 3);
      wg.addColorStop(0, rgba('#d6fbff', 0.68));
      wg.addColorStop(0.5, rgba('#4cd8f4', 0.28));
      wg.addColorStop(1, rgba('#a46cff', 0.12));
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.moveTo(s * 2.0, wy);
      ctx.lineTo(s * 14.5 * scaleW, wy - 4.6 * scaleW);
      ctx.lineTo(s * 19.6 * scaleW, wy - 1.2 * scaleW);
      ctx.lineTo(s * 13.5 * scaleW, wy + 2.8 * scaleW);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba(emissive('#9ef8ff', L), 0.80);
      ctx.lineWidth = 0.85;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Segmented tapered hornet abdomen (narrow petiole waist -> armored hazard plates -> glowing stinger!)
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(0, -11.5);
    ctx.lineTo(4.2, -8.2);
    ctx.lineTo(4.8, -3.2);
    ctx.lineTo(2.4, -0.4);
    ctx.lineTo(-2.4, -0.4);
    ctx.lineTo(-4.8, -3.2);
    ctx.lineTo(-4.2, -8.2);
    ctx.closePath();
  }, -5, -11.5, 5, 0, '#ffe44c', '#c88014', '#2e1804', L, rim);

  // Sharp matte-black carbon carapace chevrons across abdomen
  ctx.fillStyle = atmo('#111218', L, 0.45);
  ctx.beginPath();
  ctx.moveTo(-4.4, -7.8); ctx.lineTo(0, -6.2); ctx.lineTo(4.4, -7.8);
  ctx.lineTo(4.6, -5.8); ctx.lineTo(0, -4.2); ctx.lineTo(-4.6, -5.8);
  ctx.closePath();
  ctx.fill();

  // Narrow armored cyber-thorax & spiked insect legs
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-3.4, -0.8); ctx.lineTo(3.4, -0.8);
    ctx.lineTo(4.4, 4.2); ctx.lineTo(0, 6.4); ctx.lineTo(-4.4, 4.2);
    ctx.closePath();
  }, -4.4, -0.8, 4.4, 6.4, '#545e6c', '#222832', '#0b0d14', L, rim);

  // Glowing biomechanical acid syringe stinger projecting beneath thorax
  drawGlow(ctx, 0, 10.6, attacking ? 9.0 : 5.2, venomCol, attacking ? 0.90 : 0.54);
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-1.8, 5.2); ctx.lineTo(1.8, 5.2);
    ctx.lineTo(0, 13.6 + (attacking ? 2.0 : 0));
    ctx.closePath();
  }, -2, 5.2, 2, 14, '#ecff88', venomCol, '#1c4a0c', L, venomCol);

  // Angular predatory compound crimson visor-eyes + sharp mandibles
  for (const s of [-1, 1]) {
    drawGlow(ctx, s * 2.8, 3.0, 4.5, '#ff2c3c', 0.72);
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 1.1, 1.8); ctx.lineTo(s * 4.5, 1.0);
      ctx.lineTo(s * 4.2, 4.4); ctx.lineTo(s * 1.5, 4.6);
      ctx.closePath();
    }, s * 1, 1, s * 4.5, 4.6, '#ff8080', '#e01c2c', '#4a060e', L, '#ff9c9c');
  }
  ctx.restore();
}

// 7. Basketball Zombie (Lanky Cyber-Streetball Undead — tall lean build, #23 mesh jersey, burning ball)
function drawBasketball(ctx, t, attacking, _enemy, L) {
  const stride = t * 5.4;
  drawHumanoidV2(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.6, lean: Math.sin(stride) * 1.15, attacking,
    skinHi: '#90bc74', skinMid: '#568044', skinDark: '#20361e',
    coatHi: '#da3434', coatMid: '#8e161c', coatDark: '#36080e',
    pantsHi: '#242a38', pantsDark: '#0e111a',
    rimColor: '#ff8e3c', reflectColor: '#ff6420', cyberArmSide: -1, cyberLegSide: 1,
    headRx: 3.4, headRy: 4.1, shoulderW: 13.6, waistW: 7.0, torsoH: 12.6, armLen: 13.0, legH: 13.4,
    eyeColor: '#ffea58', angry: true,
    hatFn: (hx, hy, rx, ry) => {
      // Gritty sweat-stained neon-trim cyber headband
      shadePlate(ctx, () => {
        rRect(ctx, hx - rx * 1.04, hy - ry * 0.56, rx * 2.08, 1.9, 0.7);
      }, hx - rx, hy - ry * 0.6, hx + rx, hy - ry * 0.2, '#e8eef6', '#9aa6b6', '#4a5464', L, '#ff5040');
      ctx.fillStyle = emissive('#ff4232', L);
      ctx.fillRect(hx - rx * 0.72, hy - ry * 0.46, rx * 1.44, 0.65);
    },
    propFrontFn: (ty, hy) => {
      // Torn jersey chest numeral stencil
      ctx.fillStyle = rgba(atmo('#f2ece0', L, 0.4), 0.85);
      ctx.fillRect(-2.1, ty + 3.6, 1.5, 4.0);
      ctx.fillRect(0.6, ty + 3.6, 1.5, 4.0);
      ctx.fillRect(-2.1, ty + 5.2, 4.2, 1.0);

      // Scuffed kinetic-heated street basketball lobbed aggressively!
      const bx = attacking ? 0.8 : 9.4;
      const by = attacking ? hy - 8.6 : ty + 5.4 + Math.abs(Math.sin(t * 7.2)) * 3.6;
      if (attacking) drawGlow(ctx, bx, by, 10.2, '#ff7820', 0.78);
      shadeOrb(ctx, bx, by, 4.6, 4.6, 0, '#ffbe54', '#e05814', '#581806', L, '#ffd070', 0.78);
      ctx.strokeStyle = rgba('#1c0804', 0.84);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(bx - 4.4, by); ctx.quadraticCurveTo(bx, by + 1.5, bx + 4.4, by);
      ctx.moveTo(bx, by - 4.4); ctx.quadraticCurveTo(bx - 1.5, by, bx, by + 4.4);
      ctx.stroke();
    },
  }, L);
}

// 8. Tennis Zombie (Wiry Holo-Court Cyber-Ace — ANTI-GUN -50% BALLISTIC)
function drawTennis(ctx, t, attacking, _enemy, L) {
  const stride = t * 6.2;
  drawHumanoidV2(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.6, lean: Math.sin(stride) * 1.05, attacking,
    skinHi: '#94c67c', skinMid: '#568648', skinDark: '#20381e',
    coatHi: '#dce6ee', coatMid: '#8fa4b4', coatDark: '#364858',
    pantsHi: '#1c5642', pantsDark: '#0b261c',
    vestAccent: '#42f28e', rimColor: '#56ff9a', reflectColor: '#40f082',
    headRx: 3.4, headRy: 4.0, shoulderW: 13.0, waistW: 6.8, torsoH: 12.0, armLen: 12.2, legH: 12.8,
    eyeColor: '#d8ff4c', angry: true,
    hatFn: (hx, hy, rx, ry) => {
      // Sleek cracked translucent emerald holo-visor wrapping brow
      drawGlow(ctx, hx, hy - ry * 0.20, 6.8, '#38f488', 0.52);
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(hx - rx * 1.12, hy - ry * 0.36);
        ctx.lineTo(hx + rx * 1.12, hy - ry * 0.36);
        ctx.lineTo(hx + rx * 0.92, hy + ry * 0.04);
        ctx.lineTo(hx - rx * 0.92, hy + ry * 0.04);
        ctx.closePath();
      }, hx - rx, hy - ry * 0.4, hx + rx, hy + 1, '#98ffc6', '#24ba64', '#0a4826', L, '#a4ffd0');
    },
    propFrontFn: (ty) => {
      const swing = attacking ? Math.sin(t * 16.5) * 0.78 : 0.28;
      ctx.save();
      ctx.translate(9.4, ty + 4.8);
      ctx.rotate(swing);
      shadeLimb(ctx, 0, 4.2, 0, -5.2, 1.15, 0.95, '#9cb2c2', '#202b34', L);
      // Angular carbon-fiber plasma racket head
      drawGlow(ctx, 0, -10.8, 8.2, '#86ff48', attacking ? 0.66 : 0.36);
      ctx.fillStyle = rgba('#a4ff54', 0.24);
      ctx.strokeStyle = emissive('#32eb7e', L);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -17.4); ctx.lineTo(4.6, -13.2); ctx.lineTo(4.2, -7.8);
      ctx.lineTo(0, -5.0); ctx.lineTo(-4.2, -7.8); ctx.lineTo(-4.6, -13.2);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.strokeStyle = rgba('#dcff98', 0.52);
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(-3.8, -11.2); ctx.lineTo(3.8, -11.2);
      ctx.moveTo(0, -16.8); ctx.lineTo(0, -5.6);
      ctx.stroke();
      // Charged electric serve orb
      drawGlow(ctx, -5.2, -10.2, 5.2, '#eaff3c', 0.74);
      shadeOrb(ctx, -5.2, -10.2, 2.1, 2.1, 0, '#ffff9e', '#dcf024', '#64760c', L, '#ffffff', 0.64);
      ctx.restore();
    },
  }, L);
}

// 9. Antenna Zombie (High-Voltage Cyber-Conduit Corpse — bolted cranial Tesla spire + plasma arcs!)
function drawAntenna(ctx, t, attacking, _enemy, L) {
  const stride = t * 4.8;
  const elecPulse = 0.65 + 0.35 * Math.sin(t * 21);
  drawHumanoidV2(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.3, lean: Math.sin(stride) * 0.85, attacking,
    skinHi: '#80ba9c', skinMid: '#447862', skinDark: '#16302a',
    coatHi: '#4e607c', coatMid: '#263246', coatDark: '#0f1522',
    pantsHi: '#222c40', pantsDark: '#0d121e',
    vestAccent: '#58f2ff', rimColor: '#54f2ff', reflectColor: '#42e8ff',
    cyberArmSide: 1, exposedRibs: true,
    headRx: 3.5, headRy: 4.1, shoulderW: 13.6, waistW: 7.2, torsoH: 12.2, armLen: 12.2, legH: 12.4,
    eyeColor: '#76f8ff', angry: true,
    hatFn: (hx, hy, rx, ry) => {
      // Bolted cranial steel clamp + tall industrial Tesla coil mast
      shadePlate(ctx, () => {
        rRect(ctx, hx - rx * 0.92, hy - ry * 1.12, rx * 1.84, 2.2, 0.7);
      }, hx - rx, hy - ry * 1.15, hx + rx, hy - ry * 0.7, '#9eb2c6', '#465668', '#18202c', L, '#6ef2ff');
      shadeLimb(ctx, hx, hy - ry * 1.0, hx, hy - ry - 12.6, 1.3, 0.8, '#d4e6f4', '#303e4c', L, '#78f4ff');
      for (const [ryOff, hw] of [[4.4, 4.8], [8.0, 3.2]]) {
        ctx.strokeStyle = emissive('#ffd848', L);
        ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.ellipse(hx, hy - ry - ryOff, hw, 1.25, 0, 0, Math.PI * 2); ctx.stroke();
      }
      const orbY = hy - ry - 13.0;
      const orbR = 2.4 + (attacking ? 1.5 : 0.55) * elecPulse;
      drawGlow(ctx, hx, orbY, orbR * 3.8, '#46f2ff', attacking ? 0.92 : 0.62);
      shadeOrb(ctx, hx, orbY, orbR, orbR, 0, '#ffffff', '#6ef6ff', '#127ea8', L, '#fff274', 0.88);
      if (attacking || Math.floor(t * 15) % 2 === 0) {
        ctx.strokeStyle = emissive('#fff278', L);
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(hx - orbR, orbY); ctx.lineTo(hx - orbR - 3.8, orbY - 2.4 + Math.sin(t * 36) * 2.4);
        ctx.moveTo(hx + orbR, orbY); ctx.lineTo(hx + orbR + 3.8, orbY + 1.8 - Math.sin(t * 32) * 2.4);
        ctx.stroke();
      }
    },
  }, L);
}

// 10. Riot Shield Zombie (NCPD Cyber-Riot Enforcer — battle-scarred curved titanium shield + strobe!)
function drawShieldZombie(ctx, t, attacking, _enemy, L) {
  const stride = t * 4.2;
  const strobeRed = Math.floor(t * 7.8) % 2 === 0;
  const strobeCol = strobeRed ? '#ff2c52' : '#2ec8ff';
  drawHumanoidV2(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.2, lean: Math.sin(stride) * 0.55, attacking,
    skinHi: '#86ae76', skinMid: '#4e7246', skinDark: '#1e301e',
    coatHi: '#384c66', coatMid: '#1e2c3e', coatDark: '#0c131d',
    pantsHi: '#202c3c', pantsDark: '#0b111b',
    rimColor: strobeCol, reflectColor: strobeCol,
    headRx: 3.7, headRy: 4.2, shoulderW: 14.6, waistW: 7.8, torsoH: 12.6, armLen: 12.0, legH: 12.4,
    eyeColor: '#70f2ff', angry: true, noMouth: true,
    hatFn: (hx, hy, rx, ry) => {
      // Angular NCPD tactical riot helmet with cracked dark visor + flashing police strobe!
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(hx - rx * 1.15, hy - ry * 0.15);
        ctx.lineTo(hx - rx * 0.96, hy - ry * 1.12);
        ctx.lineTo(hx + rx * 0.96, hy - ry * 1.12);
        ctx.lineTo(hx + rx * 1.15, hy - ry * 0.15);
        ctx.lineTo(hx + rx * 0.84, hy + ry * 0.72);
        ctx.lineTo(hx - rx * 0.84, hy + ry * 0.72);
        ctx.closePath();
      }, hx - rx, hy - ry * 1.15, hx + rx, hy + ry, '#566b82', '#243244', '#0d1520', L, strobeCol);
      // Cracked polycarbonate riot faceplate
      ctx.fillStyle = '#08121c';
      ctx.fillRect(hx - rx * 0.78, hy - ry * 0.25, rx * 1.56, ry * 0.56);
      ctx.fillStyle = emissive('#68f0ff', L);
      ctx.fillRect(hx - rx * 0.55, hy - ry * 0.05, rx * 1.10, 0.95);
      // Strobe beacon on crown
      drawGlow(ctx, hx, hy - ry * 1.12, 7.2, strobeCol, 0.82);
      ctx.fillStyle = emissive(strobeCol, L);
      ctx.fillRect(hx - 2.6, hy - ry * 1.24, 5.2, 1.6);
    },
    propFrontFn: (ty) => {
      // Battle-scarred beveled ballistic titanium riot shield (angled hexagonal combat profile, NOT a toaster!)
      const sx = -12.6;
      const sy = ty - 1.2;
      const sw = 25.2;
      const sh = 21.4;
      const shieldGrad = ctx.createLinearGradient(sx, sy, sx + sw, sy + sh);
      shieldGrad.addColorStop(0, keyTint('#cfdce8', L, 0.24));
      shieldGrad.addColorStop(0.28, atmo('#748a9e', L, 0.44));
      shieldGrad.addColorStop(0.68, atmo('#3a4c5e', L, 0.50));
      shieldGrad.addColorStop(1, atmo('#16202a', L, 0.56));

      ctx.beginPath();
      ctx.moveTo(sx + 3.2, sy);
      ctx.lineTo(sx + sw - 3.2, sy);
      ctx.lineTo(sx + sw, sy + 3.5);
      ctx.lineTo(sx + sw - 1.4, sy + sh - 3.2);
      ctx.lineTo(sx + sw * 0.5, sy + sh + 1.4);
      ctx.lineTo(sx + 1.4, sy + sh - 3.2);
      ctx.lineTo(sx, sy + 3.5);
      ctx.closePath();
      ctx.fillStyle = shieldGrad;
      ctx.fill();

      // Diagonal wet metallic specular reflection & bullet scar marks
      ctx.fillStyle = rgba('#ffffff', 0.14);
      ctx.beginPath();
      ctx.moveTo(sx + 1.5, sy + 8.5); ctx.lineTo(sx + 9.5, sy + 0.5);
      ctx.lineTo(sx + 14.0, sy + 0.5); ctx.lineTo(sx + 1.5, sy + 13.0);
      ctx.closePath();
      ctx.fill();

      // Recessed armored polycarbonate viewport slit with spiderweb crack
      ctx.fillStyle = '#07121c';
      ctx.fillRect(sx + 4.4, sy + 3.4, sw - 8.8, 4.0);
      const vpGrad = ctx.createLinearGradient(sx + 5, sy + 3.4, sx + sw - 5, sy + 7.4);
      vpGrad.addColorStop(0, rgba('#68f2ff', 0.88));
      vpGrad.addColorStop(0.5, rgba('#146484', 0.72));
      vpGrad.addColorStop(1, rgba('#a2fbff', 0.94));
      ctx.fillStyle = vpGrad;
      ctx.fillRect(sx + 5.4, sy + 4.3, sw - 10.8, 2.2);
      // Viewport bullet-crack lines
      ctx.strokeStyle = rgba('#ffffff', 0.78);
      ctx.lineWidth = 0.55;
      ctx.beginPath();
      ctx.moveTo(sx + 15.2, sy + 4.4); ctx.lineTo(sx + 17.0, sy + 6.4);
      ctx.moveTo(sx + 15.2, sy + 5.2); ctx.lineTo(sx + 13.6, sy + 6.4);
      ctx.stroke();

      // Bullet pockmarks & heavy vertical center armor rib
      ctx.strokeStyle = rgba('#0c141d', 0.55);
      ctx.lineWidth = 1.0;
      ctx.beginPath(); ctx.moveTo(0, sy + 8.2); ctx.lineTo(0, sy + sh); ctx.stroke();

      // Weathered riot hazard stripes at bottom
      ctx.fillStyle = atmo('#e6b234', L, 0.40);
      ctx.fillRect(sx + 3.6, sy + sh - 5.4, sw - 7.2, 2.2);
      ctx.fillStyle = rgba('#10151c', 0.72);
      for (let k = 0; k < 4; k++) ctx.fillRect(sx + 4.8 + k * 4.5, sy + sh - 5.4, 1.8, 2.2);

      // Strobe-tinted metallic edge rim
      ctx.strokeStyle = rgba(emissive(strobeCol, L), 0.76 * (1 - L.fog * 0.24));
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(sx + 3.2, sy); ctx.lineTo(sx + sw - 3.2, sy);
      ctx.lineTo(sx + sw, sy + 3.5); ctx.lineTo(sx + sw - 1.4, sy + sh - 3.2);
      ctx.stroke();
    },
  }, L);
}

// 11. Armored Zombie (Militech Exo-Trooper Vanguard — angular faceted composite exosuit, ZERO bubble dome!)
function drawArmored(ctx, t, attacking, _enemy, L) {
  const stride = t * 4.4;
  const eyeC = attacking ? '#ffe858' : '#5ef4ff';
  drawHumanoidV2(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.3, lean: Math.sin(stride) * 0.7, attacking,
    skinHi: '#88b074', skinMid: '#507244', skinDark: '#1e301c',
    coatHi: '#8fa4b8', coatMid: '#46586a', coatDark: '#18212c',
    pantsHi: '#3a4a5c', pantsDark: '#131a24',
    vestAccent: '#52ecff', rimColor: '#5cf0ff', reflectColor: '#44dcff',
    cyberArmSide: 1, cyberLegSide: -1, bloodStain: false,
    headRx: 4.1, headRy: 4.6, shoulderW: 15.8, waistW: 8.2, torsoH: 13.0, armLen: 12.2, legH: 12.6,
    eyeColor: eyeC, angry: true, noMouth: true, hideHead: true,
    hatFn: (hx, hy, rx, ry) => {
      // Angular faceted Militech tactical juggernaut combat helmet (sharp stealth bevels!)
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(hx, hy - ry * 1.16);
        ctx.lineTo(hx + rx * 0.94, hy - ry * 0.72);
        ctx.lineTo(hx + rx * 1.08, hy + ry * 0.28);
        ctx.lineTo(hx + rx * 0.56, hy + ry * 0.94);
        ctx.lineTo(hx - rx * 0.56, hy + ry * 0.94);
        ctx.lineTo(hx - rx * 1.08, hy + ry * 0.28);
        ctx.lineTo(hx - rx * 0.94, hy - ry * 0.72);
        ctx.closePath();
      }, hx - rx, hy - ry * 1.15, hx + rx, hy + ry, '#d8e6f4', '#748a9e', '#202c38', L, '#6cf2ff');

      // Central armored helmet ridge crest
      ctx.fillStyle = rgba('#ffffff', 0.28);
      ctx.beginPath();
      ctx.moveTo(hx - 1.1, hy - ry * 1.10); ctx.lineTo(hx + 1.1, hy - ry * 1.10);
      ctx.lineTo(hx + 0.7, hy - ry * 0.16); ctx.lineTo(hx - 0.7, hy - ry * 0.16);
      ctx.closePath();
      ctx.fill();

      // Predatory angular V-slit optical visor
      ctx.fillStyle = '#070f18';
      ctx.beginPath();
      ctx.moveTo(hx - rx * 0.84, hy - ry * 0.24);
      ctx.lineTo(hx, hy + ry * 0.04);
      ctx.lineTo(hx + rx * 0.84, hy - ry * 0.24);
      ctx.lineTo(hx + rx * 0.68, hy + ry * 0.34);
      ctx.lineTo(hx, hy + ry * 0.46);
      ctx.lineTo(hx - rx * 0.68, hy + ry * 0.34);
      ctx.closePath();
      ctx.fill();

      drawGlow(ctx, hx, hy + ry * 0.12, 6.4, eyeC, 0.72);
      ctx.strokeStyle = emissive(eyeC, L);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(hx - rx * 0.68, hy - ry * 0.06);
      ctx.lineTo(hx, hy + ry * 0.18);
      ctx.lineTo(hx + rx * 0.68, hy - ry * 0.06);
      ctx.stroke();
    },
    propFrontFn: (ty) => {
      // Sharp layered tactical shoulder pauldrons & armored chest cuirass reactor
      for (const s of [-1, 1]) {
        shadePlate(ctx, () => {
          ctx.beginPath();
          ctx.moveTo(s * 5.2, ty - 1.0);
          ctx.lineTo(s * 10.2, ty + 0.8);
          ctx.lineTo(s * 9.6, ty + 6.4);
          ctx.lineTo(s * 5.6, ty + 4.8);
          ctx.closePath();
        }, s * 5, ty - 1, s * 10.2, ty + 6.4, '#d8e8f6', '#6e8498', '#202c38', L, '#6ef2ff');
      }
      drawGlow(ctx, 0, ty + 5.8, 5.8, '#54ecff', 0.68);
      ctx.fillStyle = emissive('#a6faff', L);
      ctx.beginPath();
      ctx.moveTo(0, ty + 3.4); ctx.lineTo(2.4, ty + 5.8); ctx.lineTo(0, ty + 8.2); ctx.lineTo(-2.4, ty + 5.8);
      ctx.closePath();
      ctx.fill();
    },
  }, L);
}

// 12. Bandage Medic (Trauma-Tech Bio-Medic — blood-stained fluttering gauze + emerald nanite halo!)
function drawBandage(ctx, t, attacking, _enemy, L) {
  const stride = t * 4.6;
  const pulse = 0.55 + 0.45 * Math.sin(t * 5.2);

  // Pulsing holographic emerald street heal aura
  ctx.save();
  drawGlow(ctx, 0, -2, 16 + pulse * 4, '#32f088', 0.24 * pulse * (1 - L.fog * 0.35));
  ctx.strokeStyle = rgba(emissive('#52ff9c', L), 0.64 * pulse * (1 - L.fog * 0.3));
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.ellipse(0, -1.6, 13.5 + pulse * 3.4, 4.8 + pulse * 1.2, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  drawHumanoidV2(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.4, lean: Math.sin(stride) * 0.85, attacking,
    skinHi: '#d2dcc4', skinMid: '#90a288', skinDark: '#3c4c3c',
    coatHi: '#e4e2d6', coatMid: '#aba799', coatDark: '#525049',
    pantsHi: '#7e7c74', pantsDark: '#383834',
    rimColor: '#52ff9a', reflectColor: '#3af084',
    headRx: 3.5, headRy: 4.1, shoulderW: 13.4, waistW: 7.2, torsoH: 12.2, armLen: 12.0, legH: 12.4,
    eyeColor: '#76ffa8',
    hatFn: (hx, hy, rx, ry) => {
      // Cross-wrapped blood-flecked surgical gauze strips + trailing windblown bandage tail!
      ctx.strokeStyle = rgba(atmo('#4e4d46', L, 0.45), 0.72);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(hx - rx * 0.92, hy - ry * 0.55); ctx.lineTo(hx + rx * 0.92, hy - ry * 0.28);
      ctx.moveTo(hx - rx * 0.84, hy - ry * 0.85); ctx.lineTo(hx + rx * 0.84, hy - ry * 0.68);
      ctx.stroke();

      const wave = Math.sin(t * 7.8) * 2.8;
      ctx.strokeStyle = atmo('#e4dfd2', L, 0.42);
      ctx.lineWidth = 1.75;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx + rx * 0.85, hy - ry * 0.35);
      ctx.quadraticCurveTo(hx + rx + 4.8, hy - 1.2 + wave, hx + rx + 8.4, hy + 3.4 + wave);
      ctx.stroke();
    },
    propFrontFn: (ty, hy) => {
      // Glowing nanite chest cross + shoulder bio-vial + crisp hovering medical cross
      drawGlow(ctx, 0, ty + 5.6, 6.2, '#34f288', 0.62);
      ctx.fillStyle = emissive('#52ff98', L);
      ctx.fillRect(-1.1, ty + 2.6, 2.2, 5.8);
      ctx.fillRect(-2.9, ty + 4.4, 5.8, 2.2);

      const fy = hy - 9.8 - pulse * 2.2;
      drawGlow(ctx, 0, fy, 6.8, '#54ff9e', 0.52 * pulse);
      ctx.fillStyle = rgba(emissive('#98ffc2', L), 0.78 + 0.22 * pulse);
      ctx.fillRect(-1.1, fy - 3.2, 2.2, 6.4);
      ctx.fillRect(-3.2, fy - 1.1, 6.4, 2.2);
    },
  }, L);
}

// 13. Flame Zombie (Charred Pyro-Incinerator — magma-cracked ribs + turbulent volumetric flame crown!)
function drawFlameZombie(ctx, t, attacking, _enemy, L) {
  const stride = t * 5.6;
  drawHumanoidV2(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.6, lean: Math.sin(stride) * 1.15, attacking,
    skinHi: '#e87c3c', skinMid: '#8e2812', skinDark: '#260808',
    coatHi: '#4a201c', coatMid: '#240f10', coatDark: '#0e0507',
    pantsHi: '#241618', pantsDark: '#0c070a',
    rimColor: '#ff7020', reflectColor: '#ff4e14', exposedRibs: true, bloodStain: false,
    headRx: 3.6, headRy: 4.2, shoulderW: 14.0, waistW: 7.4, torsoH: 12.2, armLen: 12.4, legH: 12.4,
    eyeColor: '#fff884', veinColor: '#ff8220', angry: true,
    hatFn: (hx, hy, rx, ry) => {
      // Organic multi-ribbon turbulent flame crown (NOT a smooth triangle flame hat!)
      drawGlow(ctx, hx, hy - ry - 3.6, 14.5, '#ff5414', 0.68);
      for (let k = -2; k <= 2; k++) {
        const bx = hx + k * rx * 0.42;
        const wave1 = Math.sin(t * 19 + k * 2.3) * 1.8;
        const wave2 = Math.cos(t * 14 + k * 1.7) * 1.4;
        const fh = (k === 0 ? 11.8 : Math.abs(k) === 1 ? 8.6 : 5.8) + Math.sin(t * 23 + k) * 1.6;

        const fg = ctx.createLinearGradient(bx, hy - ry - fh, bx, hy - ry * 0.2);
        fg.addColorStop(0, rgba('#ff2e0c', 0.15));
        fg.addColorStop(0.35, '#ff5210');
        fg.addColorStop(0.76, '#ffae2c');
        fg.addColorStop(1, '#fff6a4');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(bx - 1.9, hy - ry * 0.35);
        ctx.bezierCurveTo(bx - 2.4 + wave1, hy - ry - fh * 0.45, bx + wave2, hy - ry - fh * 0.78, bx + wave1 * 0.7, hy - ry - fh);
        ctx.bezierCurveTo(bx + 1.6 + wave2, hy - ry - fh * 0.62, bx + 2.2 - wave1 * 0.4, hy - ry - fh * 0.25, bx + 1.9, hy - ry * 0.35);
        ctx.closePath();
        ctx.fill();
      }
      // Rising luminous sparks
      ctx.fillStyle = '#ffef86';
      for (let e = 0; e < 3; e++) {
        const ey = hy - ry - 6 - ((t * 22 + e * 4.5) % 10);
        const ex = hx + (e - 1) * 3.6 + Math.sin(t * 12 + e * 2) * 2.0;
        ctx.beginPath(); ctx.arc(ex, ey, 0.85, 0, Math.PI * 2); ctx.fill();
      }
    },
    propFrontFn: (ty) => {
      // Cracked incandescent furnace vent burning inside ribcage
      drawGlow(ctx, 0, ty + 5.8, 9.2, '#ff6014', 0.80);
      const cg = ctx.createRadialGradient(0, ty + 5.8, 0.4, 0, ty + 5.8, 3.8);
      cg.addColorStop(0, '#ffffff');
      cg.addColorStop(0.42, '#ffe854');
      cg.addColorStop(1, '#ff400c');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(0, ty + 2.2); ctx.lineTo(2.8, ty + 5.8); ctx.lineTo(0, ty + 9.4); ctx.lineTo(-2.8, ty + 5.8);
      ctx.closePath();
      ctx.fill();
    },
  }, L);
}

// 14. Thunder Lizard (Articulated Crouched Biomechanical Cyber-Raptor — snout/jaws, dorsal armor & scythe talons!)
function drawLizard(ctx, t, attacking, _enemy, L) {
  const dash = L.pose ? L.pose.cycle*TURN : t * 11.8;
  const motion = L.pose?.motion ?? 1;
  const bob = Math.abs(Math.sin(dash)) * -2.0 * motion;
  const lean = Math.sin(dash) * 1.1 * motion + (L.pose?.travelX || 0) * 1.64;
  const bite = L.pose ? Math.max(0,L.pose.attack) : (attacking ? 1 : 0);
  const left = paintedStep(L,0,3.17,.47);
  const right = paintedStep(L,.5,3.17,.47);
  const rim = '#5cf4ff';

  drawGroundBase(ctx, 12.6, 4.2, L, {
    lift: -bob, reflectColor: '#42e8ff', eyeReflectColor: '#fff048', reflectH: 12.0,
    feetSpan: 7.6,
    footOffsetL: left ? left.y/.36 : Math.sin(dash) * 2.8,
    footOffsetR: right ? right.y/.36 : -Math.sin(dash) * 2.8,
    footCrossL: left?.x || 0, footCrossR: right?.x || 0,
  });

  ctx.save();
  ctx.translate(lean * 0.6, bob);

  // Segmented coiled whip-tail arching behind haunches with glowing capacitor rings
  const tailSway = Math.sin(t * 13.5) * 4.8;
  const t1x = tailSway * 0.45, t1y = -21.2;
  const t2x = -tailSway * 0.35, t2y = -26.4;
  const t3x = -tailSway * 0.95, t3y = -29.2;
  shadeLimb(ctx, 0, -16.0, t1x, t1y, 2.2, 1.5, '#327ca0', '#0b2034', L, rim);
  shadeLimb(ctx, t1x, t1y, t2x, t2y, 1.45, 0.95, '#4298be', '#0d263c', L, rim);
  shadeLimb(ctx, t2x, t2y, t3x, t3y, 0.9, 0.45, '#78e8ff', '#164666', L, '#fff272');
  drawGlow(ctx, t3x, t3y, 3.6, '#ffe848', 0.62);

  // Muscular crouched digitigrade raptor hind-legs (thick thigh -> bent hock -> 3-toed sickle-claw feet!)
  for (const s of [-1, 1]) {
    const foot = s < 0 ? left : right;
    const dx = foot ? foot.x - lean * .6 : 0;
    const sy = foot ? (foot.y - bob - foot.lift) / .44 : Math.sin(dash + s * 1.6) * 3.0;
    const isBack = sy < 0;
    const hipX = s * 5.2, hipY = -14.0;
    const kneeX = s * 8.6 + dx*.34, kneeY = -9.6 + sy * 0.22;
    const hockX = s * 6.8 + dx*.74, hockY = -5.2 + sy * 0.34;
    const footX = s * 7.6 + dx, footY = -1.2 + sy * 0.44;
    const lHi = isBack ? '#245878' : '#429ec4';
    const lDk = isBack ? '#091a2c' : '#0f2a44';
    shadeLimb(ctx, hipX, hipY, kneeX, kneeY, 2.9, 2.1, lHi, lDk, L, isBack ? null : rim);
    shadeLimb(ctx, kneeX, kneeY, hockX, hockY, 1.9, 1.35, lHi, lDk, L, isBack ? null : rim);
    shadeLimb(ctx, hockX, hockY, footX, footY, 1.3, 0.95, '#768c9e', '#182430', L, isBack ? null : rim);
    // Razor sickle raptor talons gripping asphalt
    ctx.strokeStyle = atmo('#d8ecfa', L, 0.38);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(footX - 1.2, footY); ctx.lineTo(footX - 2.0, footY + 1.8);
    ctx.moveTo(footX + 0.2, footY); ctx.lineTo(footX + 0.4, footY + 2.2);
    ctx.moveTo(footX + 1.4, footY); ctx.lineTo(footX + 2.2, footY + 1.7);
    ctx.stroke();
  }

  // Arched crouched muscular raptor torso & ribcage (organic beast volume, NOT a flat blue triangle!)
  const torsoG = ctx.createRadialGradient(-2.5, -16.5, 1.8, 0.5, -12.5, 10.5);
  torsoG.addColorStop(0, keyTint('#52b4dc', L, 0.22));
  torsoG.addColorStop(0.50, atmo('#1c567a', L, 0.46));
  torsoG.addColorStop(1, atmo('#081a2e', L, 0.56));
  ctx.fillStyle = torsoG;
  ctx.beginPath();
  ctx.moveTo(-4.8, -19.2);
  ctx.quadraticCurveTo(0, -21.2, 4.8, -19.2);
  ctx.bezierCurveTo(7.8, -16.2, 7.6, -9.8, 4.4, -6.6);
  ctx.quadraticCurveTo(0, -5.2, -4.4, -6.6);
  ctx.bezierCurveTo(-7.6, -9.8, -7.8, -16.2, -4.8, -19.2);
  ctx.closePath();
  ctx.fill();

  // Overlapping armored steel-cobalt dorsal scale plates & glowing golden capacitor spine vents!
  for (const [sy, sw, fh] of [[-19.8, 4.6, 4.0], [-16.6, 5.2, 3.6], [-13.6, 4.4, 3.0]]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(-sw, sy + 1.4); ctx.lineTo(0, sy - 1.4); ctx.lineTo(sw, sy + 1.4);
      ctx.lineTo(sw * 0.72, sy + 3.0); ctx.lineTo(0, sy + 0.8); ctx.lineTo(-sw * 0.72, sy + 3.0);
      ctx.closePath();
    }, -sw, sy - 1.4, sw, sy + 3.0, '#78c8e6', '#266488', '#0a2034', L, rim);
    drawGlow(ctx, 0, sy - fh * 0.35, 3.4, '#ffe844', 0.44);
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(-1.2, sy + 0.2); ctx.lineTo(0, sy - fh); ctx.lineTo(1.2, sy + 0.2); ctx.closePath();
    }, -1.2, sy - fh, 1.2, sy + 0.2, '#fff8a8', '#f2cc26', '#78500a', L, '#ffffff');
  }

  // Articulated slashing forelimbs (muscular shoulder -> bent elbow -> curved monomolecular scythe talons!)
  for (const s of [-1, 1]) {
    const slash = L.pose ? bite * (3.6 + s*.73) + Math.sin(dash+s)*1.4*motion
      : attacking ? Math.sin(t * 26 + s * 2.1) * 4.4 : Math.sin(dash + s) * 1.4;
    const elX = s * 9.8, elY = -10.8 + slash * 0.35;
    const wrX = s * 11.4, wrY = -6.2 + slash;
    shadeLimb(ctx, s * 5.6, -13.2, elX, elY, 2.0, 1.45, '#52bae0', '#102e48', L, s > 0 ? rim : null);
    shadeLimb(ctx, elX, elY, wrX, wrY, 1.4, 1.05, '#72d8f6', '#163c5a', L, rim);
    // Curved glowing energy-edged scythe talons (3 curved blades, NOT thin sticks!)
    for (let c = -1; c <= 1; c++) {
      const cx = wrX + c * 1.2;
      const tipX = cx + s * (1.8 + Math.abs(c) * 0.4);
      const tipY = wrY + 4.4 - Math.abs(c) * 0.7;
      ctx.strokeStyle = c === 0 ? emissive('#e2feff', L) : atmo('#94dcf4', L, 0.38);
      ctx.lineWidth = c === 0 ? 1.35 : 0.95;
      ctx.beginPath();
      ctx.moveTo(cx, wrY);
      ctx.quadraticCurveTo(cx + s * 2.2, wrY + 1.8, tipX, tipY);
      ctx.stroke();
    }
  }

  // Elongated Sculpted Reptilian Predator Skull thrust forward with armored brow & snarling open jaw!
  const hy = -12.6 + (2.2 * bite);
  // Shadowed lower hinged reptilian jaw
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-3.4, hy + 1.8); ctx.lineTo(3.4, hy + 1.8);
    ctx.lineTo(2.0, hy + 6.4 + (1.4 * bite)); ctx.lineTo(-2.0, hy + 6.4 + (1.4 * bite));
    ctx.closePath();
  }, -3.5, hy + 1.8, 3.5, hy + 7.5, '#2b6a8e', '#102d46', '#05101c', L);
  // Dark blood-red open snarling gullet & razor fangs
  ctx.fillStyle = '#18050b';
  ctx.beginPath();
  ctx.ellipse(0, hy + 3.6 + (0.6 * bite), 2.5, 1.3+.9*bite, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = atmo('#eee6cc', L, 0.32);
  for (const fx of [-1.7, -0.6, 0.6, 1.7]) {
    ctx.beginPath();
    ctx.moveTo(fx - 0.45, hy + 2.2); ctx.lineTo(fx + 0.45, hy + 2.2); ctx.lineTo(fx, hy + 3.9);
    ctx.closePath(); ctx.fill();
  }
  // Upper armored cyber-raptor snout & swept cranial crests
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(0, hy - 5.2);
    ctx.lineTo(4.6, hy - 2.8);
    ctx.lineTo(4.0, hy + 1.2);
    ctx.lineTo(2.2, hy + 3.8);
    ctx.lineTo(-2.2, hy + 3.8);
    ctx.lineTo(-4.0, hy + 1.2);
    ctx.lineTo(-4.6, hy - 2.8);
    ctx.closePath();
  }, -4.6, hy - 5.2, 4.6, hy + 3.8, '#66cef2', '#206892', '#09223a', L, rim);
  // Fierce slit amber-gold predator optics tucked under brow ridges
  for (const s of [-1, 1]) {
    const ex = s * 2.4, ey = hy - 0.8;
    drawGlow(ctx, ex, ey, 3.6, '#ffe844', 0.80);
    ctx.fillStyle = '#fff468';
    ctx.beginPath(); ctx.ellipse(ex, ey, 1.25, 0.65, s * -0.32, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#080a0e';
    ctx.fillRect(ex - 0.2, ey - 0.55, 0.4, 1.1);
  }

  // Crackling high-voltage arcs jumping across shoulder capacitors & claws
  if (attacking || Math.floor(t * 16) % 2 === 0) {
    ctx.strokeStyle = emissive('#fff26e', L);
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(-8.8, -13.5); ctx.lineTo(-5.2, -17.6); ctx.lineTo(-2.0, -15.4);
    ctx.moveTo(8.8, -12.6); ctx.lineTo(5.4, -16.8); ctx.lineTo(2.2, -14.6);
    ctx.stroke();
  }
  ctx.restore();
}

// 15. Frost Beast (Jagged Crystalline Glacier Behemoth — internal ice refraction & armored draconic head!)
function drawFrostBeast(ctx, t, attacking, _enemy, L) {
  const stride = L.pose ? L.pose.cycle*TURN : t * 2.9;
  const stomp = Math.abs(Math.sin(stride)) * -1.4 * (L.pose?.motion ?? 1);
  const left = paintedStep(L,.58,1.68,.59);
  const right = paintedStep(L,.08,1.68,.59);
  const rim = '#aaf8ff';

  drawGroundBase(ctx, 19.2, 7.0, L, {
    reflectColor: '#58e4ff', eyeReflectColor: '#d8feff', reflectH: 14.5, feetSpan: 11.4,
    footOffsetL: left ? left.y/.36 : Math.sin(stride) * 2.2,
    footOffsetR: right ? right.y/.36 : -Math.sin(stride) * 2.2,
    footCrossL: left?.x || 0, footCrossR: right?.x || 0,
  });

  // Heavy frosted obsidian-and-ice armored pillar legs with jagged ice knee spurs
  for (const s of [-1, 1]) {
    const foot = s < 0 ? left : right;
    const dx = foot?.x || 0;
    const sy = foot ? foot.y - foot.lift : Math.min(0,s * Math.sin(stride) * 2.2);
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 11.4 - 4.4, -10.8 + sy*.37);
      ctx.lineTo(s * 11.4 + 4.4, -10.8 + sy*.37);
      ctx.lineTo(s * 11.4 + 5.2 + dx, -1.0 + sy);
      ctx.lineTo(s * 11.4 - 5.2 + dx, -1.0 + sy);
      ctx.closePath();
    }, s * 11.4 - 5, -11, s * 11.4 + 5, -1, '#7ccce8', '#2f6a90', '#0e243c', L, rim);
  }

  ctx.save();
  ctx.translate(0, stomp);

  // Multi-faceted jagged crystalline glacier carapace (angular overlapping prisms, ZERO smooth oval turtle!)
  const sg = ctx.createLinearGradient(-16, -32, 16, -8);
  sg.addColorStop(0, '#f2ffff');
  sg.addColorStop(0.32, atmo('#74dcfc', L, 0.30));
  sg.addColorStop(0.72, atmo('#226ea0', L, 0.42));
  sg.addColorStop(1, atmo('#0c2442', L, 0.50));
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.moveTo(0, -33.2);
  ctx.lineTo(11.5, -28.8);
  ctx.lineTo(19.2, -20.2);
  ctx.lineTo(17.0, -10.8);
  ctx.lineTo(8.5, -7.2);
  ctx.lineTo(-8.5, -7.2);
  ctx.lineTo(-17.0, -10.8);
  ctx.lineTo(-19.2, -20.2);
  ctx.lineTo(-11.5, -28.8);
  ctx.closePath();
  ctx.fill();

  // Internal crystal refraction planes catching overhead light
  ctx.fillStyle = rgba('#ffffff', 0.34);
  ctx.beginPath();
  ctx.moveTo(-9.5, -26.5); ctx.lineTo(0, -32.2); ctx.lineTo(7.2, -23.4); ctx.lineTo(-2.4, -18.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = rgba('#0a2848', 0.44);
  ctx.beginPath();
  ctx.moveTo(7.2, -23.4); ctx.lineTo(18.2, -19.8); ctx.lineTo(16.2, -11.4); ctx.lineTo(6.5, -13.5);
  ctx.closePath();
  ctx.fill();

  // Crisp glowing crystalline refraction facet seams
  ctx.strokeStyle = rgba('#e4feff', 0.84);
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(-9.5, -26.5); ctx.lineTo(0, -32.2); ctx.lineTo(9.5, -26.5);
  ctx.lineTo(7.2, -14.2); ctx.lineTo(0, -10.2); ctx.lineTo(-7.2, -14.2); ctx.closePath();
  ctx.moveTo(-9.5, -26.5); ctx.lineTo(-18.6, -20.0);
  ctx.moveTo(9.5, -26.5); ctx.lineTo(18.6, -20.0);
  ctx.moveTo(0, -32.2); ctx.lineTo(0, -18.5);
  ctx.stroke();

  // Jagged asymmetrical glacier crystal stalagmite cluster crowning carapace!
  for (const [sx, sy, ang, h, w] of [
    [-13.5, -24.0, -0.62, 8.6, 3.2],
    [-5.8, -29.8, -0.22, 9.8, 3.4],
    [1.6, -31.6, 0.10, 11.4, 3.8],
    [11.8, -24.8, 0.56, 8.8, 3.2],
  ]) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(ang);
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(-w, 2.5); ctx.lineTo(-w * 0.35, -h * 0.65); ctx.lineTo(0, -h);
      ctx.lineTo(w * 0.45, -h * 0.55); ctx.lineTo(w, 2.5);
      ctx.closePath();
    }, -w, -h, w, 2.5, '#ffffff', '#88ebff', '#1c5e8a', L, '#ffffff');
    ctx.restore();
  }

  // Deep shadowed armored cowl & fierce angular frost-drake skull thrusting forward!
  ctx.fillStyle = rgba('#041220', 0.78);
  ctx.beginPath(); ctx.ellipse(0, -8.8, 10.6, 3.6, 0, 0, Math.PI * 2); ctx.fill();

  const hy = -6.8 + (L.pose ? L.pose.attack * 2.6 : attacking ? 2.6 : 0);
  shadeSkull3D(ctx, 0, hy, 5.4, 5.2, 0, '#88d2ec', '#3a7ea4', '#12304c', L, rim);
  drawBioFaceV2(ctx, 0, hy, 5.0, 4.8, {
    eyeColor: '#dcfeff', angry: true, biting: attacking, veinColor: '#8cf4ff',
  }, L);
  ctx.restore();
}

// 16. Chainsaw Berserker (Cyber-Psycho Ripper — cracked ballistic mask, toothed thermal chainsaw & crimson overclock!)
function drawBerserker(ctx, t, attacking, enemy, L) {
  const raging = Boolean(enemy?.enraged || (enemy?.invulnTimer > 0));
  const stride = t * (raging ? 11.8 : 6.2);

  // Blistering Sandevistan crimson-orange overclock aura + motion afterimage lines when raging
  if (raging) {
    const pulse = 0.72 + 0.28 * Math.sin(t * 20);
    ctx.save();
    drawGlow(ctx, 0, -19, 26, '#ff261c', 0.64 * pulse);
    ctx.strokeStyle = rgba('#ff864c', 0.88 * pulse);
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    ctx.ellipse(0, -19, 16.5, 20.0, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = rgba('#ffd268', 0.82);
    ctx.lineWidth = 1.25;
    for (const lx of [-13.5, 0, 13.5]) {
      ctx.beginPath(); ctx.moveTo(lx, -34); ctx.lineTo(lx, -45); ctx.stroke();
    }
    ctx.restore();
  }

  drawHumanoidV2(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -2.0, lean: Math.sin(stride) * 1.5,
    attacking: attacking || raging,
    skinHi: raging ? '#f2785e' : '#9cbe76', skinMid: raging ? '#b83224' : '#58783c', skinDark: raging ? '#440c0e' : '#203018',
    coatHi: '#c82e2e', coatMid: '#721418', coatDark: '#26060a',
    pantsHi: '#2c3240', pantsDark: '#0f121a',
    cyberArmSide: -1, rimColor: raging ? '#ff5428' : '#ff4654', reflectColor: raging ? '#ff2418' : '#d22a32',
    headRx: 3.6, headRy: 4.3, shoulderW: 15.0, waistW: 7.8, torsoH: 12.8, armLen: 12.8, legH: 12.8,
    eyeColor: raging ? '#ffffff' : '#ffea4c', cyberEye: '#ff2832', angry: true,
    hatFn: (hx, hy, rx, ry) => {
      // Fractured bone-white ballistic cyber-psycho mask plate strapped over upper skull
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(hx - rx * 0.96, hy - ry * 0.96);
        ctx.lineTo(hx + rx * 0.96, hy - ry * 0.96);
        ctx.lineTo(hx + rx * 0.84, hy + ry * 0.24);
        ctx.lineTo(hx, hy + ry * 0.42);
        ctx.lineTo(hx - rx * 0.84, hy + ry * 0.24);
        ctx.closePath();
      }, hx - rx, hy - ry, hx + rx, hy + ry * 0.4, '#eae0d4', '#a89c8e', '#4c4440', L, raging ? '#ff7238' : '#ff4854');
      // Dark eye slits + red cyber-psycho streak
      ctx.fillStyle = '#070408';
      ctx.fillRect(hx - rx * 0.68, hy - ry * 0.14, rx * 0.52, ry * 0.22);
      ctx.fillRect(hx + rx * 0.16, hy - ry * 0.14, rx * 0.52, ry * 0.22);
      drawGlow(ctx, hx - rx * 0.42, hy - ry * 0.04, 3.0, '#ffea4c', 0.82);
      drawGlow(ctx, hx + rx * 0.42, hy - ry * 0.04, 3.2, '#ff2832', 0.88);
    },
    propFrontFn: (ty) => {
      // Industrial revving thermal chainsaw with angled motor casing & heated saw-teeth!
      const vib = Math.sin(t * 46) * 1.1;
      ctx.save();
      ctx.translate(8.4 + vib * 0.5, ty + 5.2 + vib);
      ctx.rotate(attacking || raging ? 0.14 : -0.06);
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(-4.2, -4.6); ctx.lineTo(4.6, -4.6); ctx.lineTo(5.2, 2.8); ctx.lineTo(-4.6, 2.8);
        ctx.closePath();
      }, -4.6, -4.6, 5.2, 2.8, '#ff563c', '#be1e18', '#44080a', L, '#ffa25c');
      ctx.fillStyle = '#12161e';
      ctx.fillRect(-3.0, -2.8, 3.2, 2.2);
      // Long serrated steel chainsaw bar
      shadePlate(ctx, () => {
        rRect(ctx, -1.4, 2.2, 4.8, 15.2, 1.8);
      }, -1.4, 2.2, 3.4, 17.4, '#eaf4fc', '#8498aa', '#2a3642', L, raging ? '#ffaa34' : '#b2d0e6');
      const shift = (t * 34) % 2.8;
      ctx.fillStyle = raging ? '#fff264' : '#1e262e';
      for (let cy = 2.8 + shift; cy < 15.6; cy += 2.8) {
        ctx.fillRect(-2.5, cy, 1.2, 1.4);
        ctx.fillRect(3.3, cy, 1.2, 1.4);
      }
      if (raging || attacking) drawGlow(ctx, 1.0, 16.0, 6.8, '#ff9432', 0.78);
      ctx.restore();
    },
  }, L);
}

// 17. Parasite Splitter (Gritty Ruptured Brood-Carapace — torn chitin ribs, sunken glowing pustules & splayed legs!)
function drawSplitter(ctx, t, attacking, _enemy, L) {
  const stride = t * 6.4;
  const wobble = Math.sin(stride) * 1.1;
  const pulse = 1 + Math.sin(t * 7.8) * 0.045;
  const rim = '#98f842';

  drawGroundBase(ctx, 14.0, 4.8, L, {
    reflectColor: '#76ec30', eyeReflectColor: '#c4ff58', reflectH: 12.5,
  });

  ctx.save();
  ctx.translate(wobble, -Math.abs(Math.sin(stride)) * 1.2);
  ctx.scale(pulse, 2 - pulse);

  // 4 Articulated 2-segment splayed insectoid-flesh legs gripping wet asphalt
  const legs = [
    [-1, -13.0, -13.8, -11.6, -15.4, -2.0, 0.0],
    [1, -13.0, 13.8, -11.6, 15.4, -2.0, 3.1],
    [-1, -8.5, -10.4, -6.5, -9.2, -0.8, 1.6],
    [1, -8.5, 10.4, -6.5, 9.2, -0.8, 4.7],
  ];
  for (const [s, hy0, kx, ky, fx, fy, ph] of legs) {
    const sw = Math.sin(stride + ph) * 1.8;
    shadeLimb(ctx, s * 6.5, hy0, kx, ky + sw * 0.4, 2.2, 1.4, '#62486c', '#180c20', L, s > 0 ? rim : null);
    shadeLimb(ctx, kx, ky + sw * 0.4, fx, fy + sw * 0.5, 1.35, 0.8, '#543c5e', '#100716', L, s > 0 ? rim : null);
  }

  // Ruptured dark necrotic brood-carapace (irregular hunched biological silhouette, ZERO round purple blob!)
  const bg = ctx.createRadialGradient(-4, -19, 2, 1, -13, 16);
  bg.addColorStop(0, keyTint('#7c5c88', L, 0.16));
  bg.addColorStop(0.45, atmo('#3a2448', L, 0.48));
  bg.addColorStop(1, atmo('#110818', L, 0.58));
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(-2.5, -24.8);
  ctx.lineTo(5.5, -23.5);
  ctx.lineTo(12.2, -18.2);
  ctx.lineTo(13.8, -11.5);
  ctx.lineTo(9.4, -6.2);
  ctx.lineTo(2.4, -4.4);
  ctx.lineTo(-4.0, -5.0);
  ctx.lineTo(-10.8, -7.2);
  ctx.lineTo(-13.6, -13.2);
  ctx.lineTo(-10.2, -20.6);
  ctx.closePath();
  ctx.fill();

  // Jagged torn dorsal chitin carapace plates & bone-spines parting around a raw ruptured spine!
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 2.5, -23.6); ctx.lineTo(s * 11.4, -19.2);
      ctx.lineTo(s * 13.2, -12.4); ctx.lineTo(s * 7.6, -9.2);
      ctx.lineTo(s * 6.4, -14.8); ctx.lineTo(s * 2.8, -17.5);
      ctx.closePath();
    }, s * 2.5, -23.6, s * 13.2, -9.2, '#786284', '#342240', '#100816', L, s > 0 ? rim : null);
  }

  // Raw bruised flesh crater splitting open down the spine + rusted iron containment clamps
  ctx.fillStyle = '#240914';
  ctx.beginPath();
  ctx.ellipse(0, -16.2, 7.8, 6.4, 0.1, 0, Math.PI * 2);
  ctx.fill();

  // 5 Uneven sunken translucent glowing acid pustules nested INSIDE torn fleshy craters (NO cute polka balls!)
  const podPulse = 0.88 + 0.12 * Math.sin(t * 10.5);
  const pustules = [
    [-5.2, -18.2, 2.9, 2.3, 0.25],
    [4.8, -17.5, 3.1, 2.4, -0.20],
    [0.2, -21.2, 3.4, 2.6, 0.08],
    [-2.4, -13.6, 2.2, 1.8, -0.3],
    [3.0, -12.8, 2.0, 1.7, 0.3],
  ];
  for (const [px, py, rx, ry, rot] of pustules) {
    drawGlow(ctx, px, py, rx * 2.4, '#88f432', 0.46);
    shadeOrb(ctx, px, py, rx * podPulse, ry * podPulse, rot, '#dcff78', '#68d420', '#163808', L, '#c8ff6e', 0.65);
    ctx.fillStyle = rgba('#122808', 0.62);
    ctx.beginPath(); ctx.ellipse(px + 0.4, py + 0.3, rx * 0.36, ry * 0.28, rot, 0, Math.PI * 1.5); ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.beginPath(); ctx.ellipse(px - rx * 0.28, py - ry * 0.28, rx * 0.20, ry * 0.12, -0.4, 0, Math.PI * 2); ctx.fill();
  }

  // Rusted bolted surgical steel harness bands clamping the split carapace
  ctx.strokeStyle = atmo('#586472', L, 0.44);
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.moveTo(-11.8, -14.8); ctx.quadraticCurveTo(0, -11.8, 11.8, -14.8);
  ctx.moveTo(-9.6, -8.2); ctx.quadraticCurveTo(0, -6.2, 9.6, -8.2);
  ctx.stroke();

  // Splitting glowing toxic acid fissure + low dark split-mandible parasite maw (NO googly eyes!)
  drawGlow(ctx, 0, -10.5, 6.2, '#9cf838', 0.44);
  ctx.strokeStyle = emissive(attacking ? '#fff068' : '#b4ff4c', L);
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0.2, -19.0); ctx.lineTo(-1.8, -14.2); ctx.lineTo(1.6, -9.8); ctx.lineTo(-0.4, -5.2);
  ctx.stroke();

  // Low predatory split mandible jaws + tiny recessed bio-sensor slits
  ctx.fillStyle = '#120308';
  ctx.beginPath();
  ctx.moveTo(-4.4, -7.8); ctx.lineTo(4.4, -7.8); ctx.lineTo(2.4, -3.6); ctx.lineTo(-2.4, -3.6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = atmo('#d4cbb0', L, 0.4);
  ctx.lineWidth = 0.8;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 4.4, -7.5); ctx.quadraticCurveTo(s * 5.8, -5.0, s * 2.2, -3.8);
    ctx.stroke();
    drawGlow(ctx, s * 4.8, -10.4, 2.6, '#d8ff58', 0.72);
    ctx.fillStyle = '#eeff88';
    ctx.beginPath(); ctx.ellipse(s * 4.8, -10.4, 1.0, 0.55, s * -0.3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// 18. Tunnel Burrower (Asphalt-Heaving Subterranean Excavator Horror — tungsten auger claws & halogen lamp!)
function drawBurrower(ctx, t, attacking, enemy, L) {
  const burrowed = enemy?.burrowed === true;
  if (burrowed) {
    const rumble = Math.sin(t * 25) * 1.4;
    ctx.save();
    ctx.translate(rumble, 0);

    const ringExp = (t * 14) % 5.8;
    ctx.strokeStyle = rgba(emissive('#ff9a42', L), Math.max(0.1, 0.68 - ringExp * 0.095));
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.ellipse(0, -2.4, 12.6 + ringExp, 4.6 + ringExp * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();

    drawGroundBase(ctx, 13.6, 4.6, L, { reflectColor: '#ff8832', reflectH: 7.5 });

    // Jagged upheaved wet asphalt rubble ridge & broken concrete slabs
    const dg = ctx.createRadialGradient(-3, -10, 1.2, 0, -5, 14);
    dg.addColorStop(0, keyTint('#8e6c4c', L, 0.18));
    dg.addColorStop(0.55, atmo('#4a3526', L, 0.48));
    dg.addColorStop(1, atmo('#181416', L, 0.56));
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.moveTo(-13.4, -1.0);
    ctx.lineTo(-9.2, -9.8);
    ctx.lineTo(-4.4, -13.2);
    ctx.lineTo(0, -14.6 + Math.sin(t * 17) * 1.2);
    ctx.lineTo(5.4, -12.4);
    ctx.lineTo(9.8, -8.8);
    ctx.lineTo(13.4, -1.0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = atmo('#282e3a', L, 0.46);
    ctx.beginPath();
    ctx.moveTo(-9.2, -3.5); ctx.lineTo(-4.5, -10.5); ctx.lineTo(-0.8, -4.8); ctx.closePath();
    ctx.moveTo(9.4, -3.0); ctx.lineTo(5.2, -11.2); ctx.lineTo(1.2, -4.6); ctx.closePath();
    ctx.fill();

    // Glowing underground excavation heat fissure
    drawGlow(ctx, 0, -6.2, 7.5, '#ff8628', 0.48);
    ctx.strokeStyle = rgba(emissive('#ff9c38', L), 0.85);
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-5.2, -4.6); ctx.lineTo(0, -9.2); ctx.lineTo(4.4, -3.8); ctx.stroke();

    // Ejected asphalt debris chunks
    ctx.fillStyle = atmo('#9c7a56', L, 0.42);
    for (let k = 0; k < 3; k++) {
      const cyc = (t * 3.8 + k * 0.33) % 1;
      const px = (k - 1) * 7.4 + Math.sin(t * 8 + k) * 2.0;
      const py = -8.5 - Math.sin(cyc * Math.PI) * 9.8;
      ctx.fillRect(px - 1.4, py - 1.2, 2.8, 2.2);
    }
    ctx.restore();
    return;
  }

  // Surfaced Burrower: Hunched subterranean cyber-excavator mutant rising from torn asphalt crater!
  const stride = t * 7.6;
  const rim = lerpColor(L.rimColor, '#ffba46', 0.52);
  drawGroundBase(ctx, 13.6, 4.6, L, { reflectColor: '#ffa23c', eyeReflectColor: '#fff078', reflectH: 12.0 });

  ctx.save();
  ctx.translate(Math.sin(stride) * 0.9, Math.abs(Math.sin(stride)) * -1.4);

  // Jagged fractured wet-asphalt emergence crater slabs + dirt mound
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-13.5, -1.2); ctx.lineTo(-10.0, -6.8); ctx.lineTo(-4.2, -4.2);
    ctx.lineTo(0, -6.4); ctx.lineTo(5.2, -4.0); ctx.lineTo(10.5, -6.6);
    ctx.lineTo(13.5, -1.2); ctx.lineTo(8.2, 1.0); ctx.lineTo(-8.2, 1.0);
    ctx.closePath();
  }, -13.5, -6.8, 13.5, 1.0, '#5a483a', '#2c231e', '#100c0e', L);

  // Articulated knee-bent subterranean miner legs bracing in crater
  for (const s of [-1, 1]) {
    const sy = s * Math.sin(stride) * 2.0;
    shadeLimb(ctx, s * 4.2, -10.5, s * 5.6, -2.5 + sy * 0.35, 2.5, 1.9, '#625244', '#1c1512', L, s > 0 ? rim : null);
  }

  // Broad hunched mud-caked industrial exo-vest & rugged mining shoulder harness!
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-10.6, -22.2); ctx.lineTo(-5.0, -25.2); ctx.lineTo(5.0, -25.2); ctx.lineTo(10.6, -22.2);
    ctx.lineTo(8.0, -10.0); ctx.lineTo(-8.0, -10.0);
    ctx.closePath();
  }, -10.6, -25.2, 10.6, -10.0, '#8e6e50', '#4c3626', '#1a110c', L, rim);

  // Bolted steel chest stabilizer & dual respirator hoses curving to neck
  shadePlate(ctx, () => {
    rRect(ctx, -8.2, -20.5, 16.4, 5.2, 1.4);
  }, -8.2, -20.5, 8.2, -15.3, '#98acbe', '#445464', '#161e28', L, rim);
  ctx.strokeStyle = atmo('#282e36', L, 0.45);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-5.5, -18.5); ctx.quadraticCurveTo(-7.5, -24.0, -2.4, -24.5);
  ctx.moveTo(5.5, -18.5); ctx.quadraticCurveTo(7.5, -24.0, 2.4, -24.5);
  ctx.stroke();

  // Articulated hydraulic bore-arms + colossal 3-pronged serrated tungsten digging claws!
  for (const s of [-1, 1]) {
    const dig = attacking ? Math.sin(t * 17) * 3.8 : Math.sin(stride + s * 1.4) * 1.6;
    const ex = s * 12.2;
    const ey = -16.2 + dig * 0.45;
    shadeLimb(ctx, s * 8.6, -21.0, ex, ey, 2.6, 2.1, '#8498aa', '#202a36', L, s > 0 ? rim : null);
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(ex - s * 1.6, ey - 1.8);
      ctx.lineTo(ex + s * 5.2, ey + 2.8);
      ctx.lineTo(ex + s * 4.2, ey + 11.4 + dig * 0.4);
      ctx.lineTo(ex + s * 1.6, ey + 7.6 + dig * 0.3);
      ctx.lineTo(ex + s * 0.6, ey + 12.2 + dig * 0.4);
      ctx.lineTo(ex - s * 1.8, ey + 6.8);
      ctx.closePath();
    }, ex - 5, ey - 2, ex + 5, ey + 12, '#eef6fc', '#8aa0b4', '#263240', L, rim);
  }

  // Gaunt scarred miner skull + angular battered steel hard-hat + blazing volumetric halogen headlamp!
  const hy = -26.4;
  shadeSkull3D(ctx, 0, hy, 3.6, 4.2, 0, '#a6825e', '#5c402a', '#20140e', L, rim);
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-5.0, hy - 1.2); ctx.lineTo(-4.0, hy - 5.2); ctx.lineTo(4.0, hy - 5.2); ctx.lineTo(5.0, hy - 1.2);
    ctx.closePath();
  }, -5.0, hy - 5.2, 5.0, hy - 1.2, '#ffd652', '#c27c14', '#462604', L, '#fff08c');
  drawGlow(ctx, 0, hy - 3.4, 7.6, '#fff27a', 0.90);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(0, hy - 3.4, 1.35, 0, Math.PI * 2); ctx.fill();

  drawBioFaceV2(ctx, 0, hy + 0.3, 3.4, 3.8, { eyeColor: '#ffda48', angry: true, biting: attacking }, L);
  ctx.restore();
}

// 19. Mini Rusher (Ferocious 4-Legged Bio-Parasite Spider-Hound — serrated chitin & needle legs!)
function drawMiniRusher(ctx, t, attacking, _enemy, L) {
  const hop = L.pose ? Math.abs(Math.sin(L.pose.cycle * TURN)) * 2.13 * L.pose.motion
    : Math.abs(Math.sin(t * 12.6)) * 3.0;
  const rim = '#9eff40';
  drawGroundBase(ctx, 7.4, 2.6, L, { lift: hop, reflectColor: '#80f030', reflectH: 7.0 });

  ctx.save();
  ctx.translate(0, -hop);

  // 4 Articulated bent spider-skitterer legs digging sharply downward
  const skitterLegs = [
    [-1, -9.8, -8.8, -11.6, -10.8, -3.2, 0],
    [1, -9.8, 8.8, -11.6, 10.8, -3.2, 2.8],
    [-1, -6.8, -7.8, -7.2, -9.0, -0.8, 1.6],
    [1, -6.8, 7.8, -7.2, 9.0, -0.8, 4.4],
  ];
  for (const [s, hy0, kx, ky, fx, fy, ph] of skitterLegs) {
    const front = hy0 > -8;
    const foot = paintedStep(L,((s>0)===front ? 0 : .5) + (front ? .17 : 0), 1.64, .37);
    const dx = foot?.x || 0;
    const sw = foot ? (foot.y + hop - foot.lift) * 2 : Math.sin(t * 19 + ph) * 2.0;
    shadeLimb(ctx, s * 3.2, hy0, kx + dx*.43, ky + sw * 0.4, 1.15, 0.75, '#78c43a', '#162c0b', L, s > 0 ? rim : null);
    shadeLimb(ctx, kx + dx*.43, ky + sw * 0.4, fx + dx, fy + sw * 0.5, 0.75, 0.45, '#9ce84c', '#122408', L, rim);
  }

  if (L.pose) ctx.translate(0, L.pose.attack * 1.4);

  // Hunched jagged dark-chitin parasite thorax with ribbed dorsal spine
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(0, -14.2);
    ctx.lineTo(5.2, -10.2);
    ctx.lineTo(4.0, -4.4);
    ctx.lineTo(0, -2.6);
    ctx.lineTo(-4.0, -4.4);
    ctx.lineTo(-5.2, -10.2);
    ctx.closePath();
  }, -5.2, -14.2, 5.2, -2.6, '#b4ee58', '#488222', '#13280a', L, rim);

  // Twin curved razor mandible pincers + piercing optical-bloom eyes
  ctx.strokeStyle = atmo('#d8f4a2', L, 0.4);
  ctx.lineWidth = 0.9;
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(s * 2.2, -4.2); ctx.quadraticCurveTo(s * 3.8, -1.6, s * 1.4, -0.6); ctx.stroke();
  }
  drawBioFaceV2(ctx, 0, -8.2, 3.8, 4.0, { eyeColor: '#fff664', angry: true, biting: attacking, noMouth: true }, L);
  ctx.restore();
}

// =========================================================================
// 11 TOWERING AAA RAID BOSS COLOSSI (CYBERPUNK 2077 × GTA 6 BIO-HORROR)
// =========================================================================

function drawBossDominanceBase(ctx, t, color, enraged, radius, L) {
  const threatCol = enraged ? '#ff341e' : color;
  drawGroundBase(ctx, radius * 1.06, radius * 0.36, L, {
    reflectColor: threatCol,
    eyeReflectColor: enraged ? '#ffae38' : threatCol,
    reflectH: radius * 0.92,
  });

  ctx.save();
  const pulse = 0.62 + 0.38 * Math.sin(t * (enraged ? 11.5 : 4.6));
  const fade = 1 - L.fog * 0.32;
  const em = emissive(threatCol, L);

  drawGlow(ctx, 0, -2, radius * 1.15, em, (enraged ? 0.36 : 0.18) * pulse * fade);

  // Segmented holographic boss threat ring projected on wet tarmac
  ctx.strokeStyle = rgba(em, (enraged ? 0.90 : 0.66) * pulse * fade);
  ctx.lineWidth = enraged ? 2.4 : 1.7;
  const rot = t * (enraged ? 2.5 : 0.95);
  for (let i = 0; i < 4; i++) {
    const a0 = rot + (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.ellipse(0, -2, radius * 1.04, radius * 0.38, 0, a0, a0 + Math.PI * 0.34);
    ctx.stroke();
  }

  // Enraged thermal overload backlight & rising cinder streaks
  if (enraged) {
    drawGlow(ctx, 0, -radius * 1.15, radius * 1.48, '#ff2e14', 0.34 * pulse * fade);
    if (!L.reduced) {
      ctx.fillStyle = rgba('#ffdf68', 0.85 * fade);
      for (let k = 0; k < 5; k++) {
        const ey = -10 - ((t * 26 + k * 14) % (radius * 1.9));
        const ex = Math.sin(t * 5 + k * 1.9) * radius * 0.72;
        ctx.beginPath(); ctx.arc(ex, ey, 1.1, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  ctx.restore();
}

// Boss 1: Corpse Ball Overlord (Amalgamated Bio-Mass Colossus — twisted I-beams, gaunt skulls & clawing arms!)
function drawBossCorpseBall(ctx, t, attacking, enemy, L) {
  if (L.pose?.finale?.id==='rail') {
    drawBossDominanceBase(ctx,t,'#ff8949',false,29,L);
    paintRailbreaker(ctx,enemy,L);
    return;
  }
  const enraged = enemy?.enraged === true;
  const roll = t * (enraged ? 4.4 : 2.5);
  const rim = enraged ? '#ff4e22' : '#e0724c';
  drawBossDominanceBase(ctx, t, '#d46044', enraged, 28, L);

  ctx.save();
  ctx.translate(0, -29 + Math.abs(Math.sin(roll * 2)) * -2.6 + (attacking ? Math.sin(t * 10) * 4.2 : 0));

  ctx.save();
  ctx.rotate(roll);

  // Jagged asymmetrical fused necrotic bio-mass core (layered sinew & bone, NOT a smooth sea-urchin sphere!)
  const coreG = ctx.createRadialGradient(-8, -10, 3, 2, 4, 29);
  coreG.addColorStop(0, keyTint(enraged ? '#d8543c' : '#8ea670', L, 0.20));
  coreG.addColorStop(0.5, atmo(enraged ? '#6c1e1a' : '#4a5a3a', L, 0.48));
  coreG.addColorStop(1, atmo('#141418', L, 0.56));
  ctx.fillStyle = coreG;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI * 2) / 16;
    const rad = 24.5 + (i % 3 === 0 ? 3.2 : i % 2 === 0 ? -1.4 : 1.4);
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Twisted rusted steel I-beam girders, protruding skeletal rib-arcs, clutching corpse-arms & gaunt fused skulls!
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const ra = a + 0.48;
    // Protruding bent steel rebar / I-beam shard
    shadeLimb(ctx, Math.cos(ra) * 16, Math.sin(ra) * 16, Math.cos(ra) * 31.8, Math.sin(ra) * 31.8,
      2.2, 1.1, '#9aa8b4', '#2c343e', L, rim);

    // Reaching articulated skeletal corpse-arm claw bursting from flesh mass
    const ca = a + 0.22;
    const ex = Math.cos(ca) * 23.5;
    const ey = Math.sin(ca) * 23.5;
    const wx = Math.cos(ca + 0.14) * 30.8;
    const wy = Math.sin(ca + 0.14) * 30.8;
    shadeLimb(ctx, Math.cos(ca) * 17, Math.sin(ca) * 17, ex, ey, 2.3, 1.6,
      enraged ? '#c84c38' : '#8aa868', '#202a1a', L);
    shadeLimb(ctx, ex, ey, wx, wy, 1.5, 1.0,
      enraged ? '#d8664c' : '#a0be7c', '#1a2216', L, rim);

    // Sculpted gaunt fused skull embedded in perimeter!
    const sx = Math.cos(a) * 18.8;
    const sy = Math.sin(a) * 18.8;
    shadeSkull3D(ctx, sx, sy, 4.4, 5.2, a + Math.PI * 0.5,
      i % 2 === 0 ? '#9cc074' : '#d6ceb8',
      i % 2 === 0 ? '#56743c' : '#7e7666',
      '#1c2218', L, rim);
    ctx.fillStyle = enraged ? '#ff4420' : '#100c14';
    ctx.beginPath();
    ctx.arc(sx - 1.4, sy - 0.4, 1.0, 0, Math.PI * 2);
    ctx.arc(sx + 1.4, sy - 0.4, 1.0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Persistent overhead directional key-light & lower core shadow sphere shading
  const ov = ctx.createRadialGradient(-10, -12, 3, 0, 5, 29);
  ov.addColorStop(0, rgba(L.keyLight, 0.24));
  ov.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  ov.addColorStop(1, 'rgba(3, 5, 12, 0.62)');
  ctx.fillStyle = ov;
  ctx.beginPath(); ctx.arc(0, 0, 27.5, 0, Math.PI * 2); ctx.fill();

  // Deep blood-crusted flesh seams — erupt into blazing magma fissures when enraged!
  ctx.strokeStyle = enraged ? rgba(emissive('#ff6420', L), 0.92) : rgba('#2c080c', 0.78);
  ctx.lineWidth = enraged ? 1.85 : 1.35;
  ctx.beginPath();
  ctx.moveTo(-16, -12); ctx.lineTo(-5, -3); ctx.lineTo(12, -13);
  ctx.moveTo(-13, 11); ctx.lineTo(2, 6); ctx.lineTo(15, 13);
  ctx.stroke();

  // Dominant central fractured Alpha-Skull glaring outward from the rolling horror
  shadeSkull3D(ctx, 0, 0.5, 8.2, 9.6, 0, enraged ? '#b64638' : '#96b472', enraged ? '#5e1a18' : '#4a6036', '#161a14', L, rim);
  drawBioFaceV2(ctx, 0, 0.5, 7.6, 8.8, {
    eyeColor: enraged ? '#fff042' : '#ffe668',
    cyberEye: enraged ? '#ff341c' : '#ff9432',
    angry: true, biting: true, veinColor: enraged ? '#ff6420' : '#c84438',
  }, L);
  ctx.restore();
}

// Boss 2: The Glutton (Grotesque Surgical Bio-Horror Titan — torn necrotic rib-maw, chained shoulders & meat-hook!)
function drawBossGlutton(ctx, t, attacking, enemy, L) {
  if (L.pose?.finale?.id==='rescue') {
    drawBossDominanceBase(ctx,t,'#ff6e35',false,31,L);
    paintRiverCrab(ctx,enemy,L);
    return;
  }
  const enraged = enemy?.enraged === true;
  const stride = t * 2.9;
  const stomp = Math.abs(Math.sin(stride)) * -2.6;
  const rim = enraged ? '#ff467e' : '#b264e8';
  drawBossDominanceBase(ctx, t, '#9c54cc', enraged, 30, L);

  // Heavy chained articulated legs with bolted iron shin-shackles & scarred iron-toed boots
  for (const s of [-1, 1]) {
    const sy = s * Math.sin(stride) * 3.2;
    const isBack = sy < 0;
    const kx = s * 11.4, ky = -10.8 + sy * 0.25;
    const ax = s * 12.4, ay = -2.2 + sy * 0.42;
    shadeLimb(ctx, s * 10.2, -18.0, kx, ky, 5.6, 4.5,
      isBack ? '#402c3e' : '#6c4d5e', '#140a14', L, isBack ? null : rim);
    shadeLimb(ctx, kx, ky, ax, ay, 4.5, 3.6,
      isBack ? '#362436' : '#5e4252', '#100710', L, isBack ? null : rim);
    // Bolted rusted iron shackle ring
    shadePlate(ctx, () => {
      rRect(ctx, ax - 4.8, ay - 5.4, 9.6, 3.2, 0.8);
    }, ax - 5, ay - 5.4, ax + 5, ay - 2.2, '#8ea0ae', '#3e4a56', '#121820', L);
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(ax - 4.2, ay - 1.0); ctx.lineTo(ax + 4.2, ay - 1.0);
      ctx.lineTo(ax + 5.2 + s * 0.8, ay + 2.2); ctx.lineTo(ax - 4.8, ay + 2.4);
      ctx.closePath();
    }, ax - 4.8, ay - 1, ax + 5.6, ay + 2.4, '#4c4450', '#1e1822', '#09070e', L, null);
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.3, stomp);

  // Torn blood-stained leather butcher apron hanging beneath sagging belly
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-16.5, -16.5); ctx.lineTo(16.5, -16.5);
    ctx.lineTo(14.0, -7.2); ctx.lineTo(6.5, -10.5); ctx.lineTo(-1.0, -6.4);
    ctx.lineTo(-8.5, -11.0); ctx.lineTo(-15.5, -7.8);
    ctx.closePath();
  }, -16.5, -16.5, 16.5, -6.4, '#4a2626', '#281116', '#0e0508', L);

  // Asymmetrical hunched necrotic torso (sickly pale corpse-putty / bruised plum — ZERO smooth pink barrel!)
  const bg = ctx.createRadialGradient(-9, -40, 4, 2, -26, 32);
  bg.addColorStop(0, keyTint(enraged ? '#be6c68' : '#a48a82', L, 0.18));
  bg.addColorStop(0.42, atmo(enraged ? '#682032' : '#563648', L, 0.48));
  bg.addColorStop(0.84, atmo('#281422', L, 0.54));
  bg.addColorStop(1, atmo('#120710', L, 0.58));
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(-24.5, -41.5);
  ctx.bezierCurveTo(-22.0, -52.5, -9.5, -54.5, -1.5, -50.8); // Higher hunched left mutant hump!
  ctx.bezierCurveTo(7.5, -52.5, 18.0, -49.0, 23.0, -41.0);
  ctx.bezierCurveTo(27.5, -31.0, 25.5, -18.5, 19.5, -11.8);
  ctx.bezierCurveTo(8.5, -7.5, -9.5, -7.2, -19.8, -12.2);
  ctx.bezierCurveTo(-26.5, -20.0, -27.2, -32.0, -24.5, -41.5);
  ctx.closePath();
  ctx.fill();

  // Layered sagging necrotic flesh rolls, bruised mottling & surgical chest sutures
  ctx.fillStyle = rgba('#2a0812', 0.58);
  ctx.beginPath();
  ctx.ellipse(-12.5, -38.5, 7.2, 4.4, 0.32, 0, Math.PI * 2);
  ctx.ellipse(13.5, -34.0, 6.0, 3.8, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba('#18060e', 0.78);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-21.5, -34.5); ctx.quadraticCurveTo(-8.0, -39.5, 2.0, -36.5);
  ctx.moveTo(-18.0, -13.0); ctx.quadraticCurveTo(0, -9.0, 18.0, -13.0);
  ctx.moveTo(-1.0, -49.0); ctx.lineTo(-0.5, -35.5);
  ctx.stroke();

  // Heavy bolted rusted-iron restraint yokes & linked iron chains biting into hunched shoulders
  for (const [s, yOff] of [[-1, -2.5], [1, 0]]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 8.5, -49.5 + yOff); ctx.lineTo(s * 24.5, -45.0 + yOff);
      ctx.lineTo(s * 23.2, -35.8 + yOff); ctx.lineTo(s * 8.2, -39.8 + yOff);
      ctx.closePath();
    }, s * 8, -50, s * 24.5, -35, '#8ea0ae', '#3e4a56', '#121820', L, rim);
    // Individual thick rusted iron chain links draped over chest flanks
    for (let k = 0; k < 5; k++) {
      const cx = s * (19.5 - Math.sin(k * 0.7) * 2.5);
      const cy = -36.5 + yOff + k * 4.8;
      ctx.strokeStyle = k % 2 === 0 ? atmo('#9aaab8', L, 0.42) : atmo('#505c68', L, 0.45);
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 2.2, 3.1, s * 0.18, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // HORRIFIC RUPTURED SPLIT-RIBCAGE BELLY MAW (NO cartoon jack-o-lantern teeth!)
  const mawOpen = 7.2 + (attacking ? Math.abs(Math.sin(t * 10.5)) * 4.6 : Math.sin(t * 4.2) * 1.2);
  // Torn bruised necrotic flesh flaps peeled open around ruptured gut
  ctx.fillStyle = '#360a16';
  ctx.beginPath();
  ctx.moveTo(-17.8, -23.5);
  ctx.lineTo(-12.5, -23.5 - mawOpen * 1.28);
  ctx.lineTo(-4.0, -23.5 - mawOpen * 1.05);
  ctx.lineTo(5.2, -23.5 - mawOpen * 1.32);
  ctx.lineTo(15.2, -23.5 - mawOpen * 0.92);
  ctx.lineTo(18.0, -23.5 + 1.2);
  ctx.lineTo(12.2, -23.5 + mawOpen * 1.22);
  ctx.lineTo(1.5, -23.5 + mawOpen * 1.08);
  ctx.lineTo(-9.4, -23.5 + mawOpen * 1.32);
  ctx.closePath();
  ctx.fill();

  // Deep cavernous dark visceral throat with eerie recessed radioactive bile glow
  const mg = ctx.createRadialGradient(0.5, -23.0, 1.2, 0, -23.5, 15.2);
  mg.addColorStop(0.00, '#c8ff42');
  mg.addColorStop(0.28, '#365812');
  mg.addColorStop(0.62, '#22060e');
  mg.addColorStop(1.00, '#090206');
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.ellipse(0, -23.5, 14.8, mawOpen * 0.96, 0.04, 0, Math.PI * 2);
  ctx.fill();
  drawGlow(ctx, 0, -23.0, 14.0, '#96f832', enraged ? 0.44 : 0.24);

  // Curved exposed yellowed bone-ribs jutting inward asynchronously from left & right ribcage!
  for (const s of [-1, 1]) {
    for (let r = 0; r < 3; r++) {
      const ry = -23.5 - mawOpen * 0.62 + r * (mawOpen * 0.58);
      const rx0 = s * 16.5;
      const rx1 = s * (8.5 - r * 1.1);
      ctx.strokeStyle = atmo('#d8ceb0', L, 0.36);
      ctx.lineWidth = 2.2 - r * 0.25;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rx0, ry - 1.2);
      ctx.quadraticCurveTo(s * 12.5, ry + (r - 1) * 1.6, rx1, ry + 1.4);
      ctx.stroke();
      // Blood-stained fractured bone tip
      ctx.fillStyle = '#5c0c16';
      ctx.beginPath(); ctx.arc(rx1, ry + 1.4, 0.95, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Irregular crooked broken bone-fangs along torn upper & lower gut lip (varied angle/width/length!)
  const upperFangs = [[-9.2, 3.6, 0.2], [-4.4, 5.2, -0.1], [-0.5, 3.0, 0.15], [3.8, 5.6, -0.2], [8.6, 3.8, 0.25]];
  ctx.fillStyle = atmo('#ddd2b4', L, 0.36);
  for (const [fx, flen, tilt] of upperFangs) {
    ctx.beginPath();
    ctx.moveTo(fx - 1.1, -23.5 - mawOpen * 0.92);
    ctx.lineTo(fx + 1.2, -23.5 - mawOpen * 0.92);
    ctx.lineTo(fx + tilt * 3.5, -23.5 - mawOpen * 0.92 + flen);
    ctx.closePath(); ctx.fill();
  }
  const lowerFangs = [[-7.0, 4.2, -0.2], [-1.8, 4.8, 0.15], [4.2, 3.6, -0.1], [8.2, 4.5, 0.2]];
  for (const [fx, flen, tilt] of lowerFangs) {
    ctx.beginPath();
    ctx.moveTo(fx - 1.0, -23.5 + mawOpen * 0.90);
    ctx.lineTo(fx + 1.1, -23.5 + mawOpen * 0.90);
    ctx.lineTo(fx + tilt * 3.0, -23.5 + mawOpen * 0.90 - flen);
    ctx.closePath(); ctx.fill();
  }

  // Dripping glowing caustic bile strands stretching across open maw
  ctx.strokeStyle = rgba('#b4ff44', 0.68);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-3.2, -23.5 - mawOpen * 0.7); ctx.lineTo(-2.8, -23.5 + mawOpen * 0.65);
  ctx.moveTo(4.6, -23.5 - mawOpen * 0.6); ctx.lineTo(4.2, -23.5 + mawOpen * 0.72);
  ctx.stroke();

  // Massive hunched muscular clawed arms (bulging deltoids -> scarred forearms -> iron cuffs -> meat hook!)
  for (const s of [-1, 1]) {
    const sw = attacking ? Math.sin(t * 9.2 + s) * 6.8 : Math.sin(stride + s * 1.4) * 2.2;
    const shX = s * 20.5, shY = -39.5 + (s < 0 ? -2.0 : 0);
    const ex = s * 26.8, ey = -28.5 + sw * 0.42;
    const hx = s * 26.2, hy0 = -16.5 + sw;
    // Bulging scarred deltoid orb
    shadeOrb(ctx, shX, shY, 6.2, 5.6, s * 0.2, '#9a7e78', '#523444', '#1a0c16', L, s > 0 ? rim : null, 0.45);
    shadeLimb(ctx, shX, shY + 1.5, ex, ey, 5.2, 4.2, '#8c6d6c', '#28121c', L, s > 0 ? rim : null);
    shadeLimb(ctx, ex, ey, hx, hy0, 4.4, 3.6, '#7e5e60', '#200d16', L, s > 0 ? rim : null);
    // Heavy spiked iron manacle cuff
    shadePlate(ctx, () => {
      rRect(ctx, hx - 4.4, hy0 - 3.2, 8.8, 3.8, 1.0);
    }, hx - 4.5, hy0 - 3.2, hx + 4.5, hy0 + 0.8, '#9eb0be', '#404e5c', '#121820', L);
    // Huge gnarled splayed bloodied bone-claws
    drawClawHand(ctx, hx, hy0 + 1.4, s, 6.4, '#b89c94', false, L, rim);
    // Rusted butcher meat-hook chained to right wrist!
    if (s > 0) {
      ctx.strokeStyle = atmo('#b0c0cc', L, 0.4);
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(hx + 2.5, hy0 + 1.0);
      ctx.lineTo(hx + 4.2, hy0 + 9.5);
      ctx.quadraticCurveTo(hx + 4.5, hy0 + 14.5, hx - 1.5, hy0 + 12.2);
      ctx.stroke();
    }
  }

  // Small furious scarred skull clamped inside heavy bolted iron surgical collar!
  const hy = -51.8;
  shadePlate(ctx, () => {
    rRect(ctx, -8.5, hy + 2.2, 17.0, 4.4, 1.4);
  }, -8.5, hy + 2.2, 8.5, hy + 6.6, '#8ea0ae', '#3c4854', '#121820', L, rim);
  shadeSkull3D(ctx, 0, hy - 0.5, 5.4, 6.2, -0.06, '#a88c82', '#64444a', '#220e16', L, rim);
  drawBioFaceV2(ctx, 0, hy - 0.5, 5.0, 5.8, {
    eyeColor: '#d0ff54', cyberEye: '#ff44a8', angry: true, biting: attacking, veinColor: '#ff487c',
  }, L);
  ctx.restore();
}

// Boss 3: Abyssal Leviathan (Lovecraftian Deep-Sea Bio-Mech Kraken — organic cranium, rayed fins & 6 tapered tentacles!)
function drawBossAbyssal(ctx, t, attacking, enemy, L) {
  if (L.pose?.finale?.id==='sluice') {
    drawBossDominanceBase(ctx,t,'#52ffcc',false,30,L);
    paintSpillway(ctx,enemy,L);
    return;
  }
  const enraged = enemy?.enraged === true;
  const rim = enraged ? '#ff447a' : '#2cf0ff';
  drawBossDominanceBase(ctx, t, '#26cce8', enraged, 31, L);

  ctx.save();
  ctx.translate(0, Math.sin(t * 3.4) * 2.2);

  const pilot = L.pose?.finale?.id==='tide';
  if (pilot) paintPilotFins(ctx,L.pose);

  // 6 Organic Multi-Segment Tapered Kraken Tentacles (thick muscular bases -> writhing curled whip tips + suction pods!)
  const tentacleSpecs = [
    [-1, 0, -28, 1.04, 1.0], [-1, 1, -18, 0.96, 1.2], [-1, 2, -38, 0.80, 0.7],
    [1, 3, -28, 1.04, 1.0], [1, 4, -18, 0.96, 1.2], [1, 5, -38, 0.80, 0.7],
  ];
  for (const [side, idx, baseY, scW, drop] of tentacleSpecs) {
    const w1 = Math.sin(t * 4.8 + idx * 1.45) * 5.2;
    const w2 = Math.cos(t * 5.4 + idx * 1.15) * 6.4;
    const x0 = side * 12.0, y0 = baseY;
    const x1 = side * (21.5 * scW), y1 = baseY + 3.0 * drop + w1 * 0.55;
    const x2 = side * (29.5 * scW), y2 = baseY + 10.5 * drop - w1 * 0.35;
    const x3 = side * (34.0 * scW) + side * (w2 * 0.28), y3 = baseY + 17.5 * drop + w2 * 0.45;

    shadeLimb(ctx, x0, y0, x1, y1, 4.4 * scW, 3.2 * scW, '#1e6e8a', '#061a2c', L, side > 0 ? rim : null);
    shadeLimb(ctx, x1, y1, x2, y2, 3.1 * scW, 2.0 * scW, '#24829e', '#051626', L, rim);
    shadeLimb(ctx, x2, y2, x3, y3, 1.9 * scW, 0.75 * scW, '#44b8cc', '#061a2c', L, rim);

    // Rusted deep-sea restraint steel cuff around mid-tentacle + bioluminescent suction bulbs
    ctx.strokeStyle = atmo('#546878', L, 0.45);
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.moveTo(x1 - side * 1.2, y1 - 2.2); ctx.lineTo(x1 + side * 1.2, y1 + 2.2); ctx.stroke();

    drawGlow(ctx, (x1 + x2) * 0.5, (y1 + y2) * 0.5 + 1.5, 3.8, rim, 0.56);
    ctx.fillStyle = emissive('#9efff8', L);
    ctx.beginPath();
    ctx.arc((x1 + x2) * 0.5, (y1 + y2) * 0.5 + 1.5, 1.25, 0, Math.PI * 2);
    ctx.arc((x2 + x3) * 0.5, (y2 + y3) * 0.5 + 1.0, 0.95, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sweeping translucent deep-sea angler/kraken fin membranes with curved bony fin-rays (ZERO cat-ear triangles!)
  for (const s of [-1, 1]) {
    const finFlutter = Math.sin(t * 4.2 + s) * 2.2;
    const fg = ctx.createLinearGradient(s * 10, -54, s * 32, -32);
    fg.addColorStop(0, rgba('#124a62', 0.86));
    fg.addColorStop(0.6, rgba('#1a7c96', 0.52));
    fg.addColorStop(1, rgba('#52f4ff', 0.22));
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(s * 11.5, -53.5);
    ctx.bezierCurveTo(s * 22.0, -61.5 + finFlutter, s * 31.5, -52.5 + finFlutter, s * 31.0, -40.0 + finFlutter);
    ctx.quadraticCurveTo(s * 25.0, -34.5, s * 28.5, -28.5);
    ctx.quadraticCurveTo(s * 20.5, -31.0, s * 15.0, -28.0);
    ctx.closePath();
    ctx.fill();
    // Curved bony abyssal fin rays supporting membrane
    ctx.strokeStyle = rgba(emissive('#78f4f8', L), 0.72);
    ctx.lineWidth = 1.05;
    for (const [tx, ty] of [[29.5, -50.5], [30.5, -40.5], [27.5, -29.5]]) {
      ctx.beginPath();
      ctx.moveTo(s * 12.5, -46.5);
      ctx.quadraticCurveTo(s * 21.5, ty - 2.0 + finFlutter * 0.5, s * tx, ty + finFlutter * 0.8);
      ctx.stroke();
    }
  }

  // Organic bulbous deep-sea cephalopod mantle & dark wet ribbed trench-chitin carapace!
  const bg = ctx.createRadialGradient(-7, -46, 4, 2, -30, 34);
  bg.addColorStop(0, keyTint('#3aa4b8', L, 0.18));
  bg.addColorStop(0.38, atmo('#124a64', L, 0.44));
  bg.addColorStop(0.78, atmo('#072034', L, 0.52));
  bg.addColorStop(1, atmo('#030c18', L, 0.58));
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(0, -65.0);
  ctx.bezierCurveTo(13.0, -64.0, 21.5, -53.0, 22.5, -39.5);
  ctx.bezierCurveTo(23.5, -25.0, 17.5, -13.5, 9.5, -7.5);
  ctx.quadraticCurveTo(0, -4.0, -9.5, -7.5);
  ctx.bezierCurveTo(-17.5, -13.5, -23.5, -25.0, -22.5, -39.5);
  ctx.bezierCurveTo(-21.5, -53.0, -13.0, -64.0, 0, -65.0);
  ctx.closePath();
  ctx.fill();

  // Layered curved overlapping dark-chitin carapace segments & slimy specular highlights
  for (const [ry, rw] of [[-52.0, 14.5], [-43.0, 19.5], [-34.0, 21.2]]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(-rw, ry);
      ctx.quadraticCurveTo(0, ry - 7.5, rw, ry);
      ctx.quadraticCurveTo(0, ry - 1.5, -rw, ry);
      ctx.closePath();
    }, -rw, ry - 7.5, rw, ry, '#4ac0d4', '#10445e', '#041220', L, rim, { rimAlpha: 0.42 });
  }

  // Bioluminescent breathing gill slits & wet dorsal vein filaments
  for (const s of [-1, 1]) {
    ctx.strokeStyle = emissive('#58fff4', L);
    ctx.lineWidth = 1.35;
    for (let k = 0; k < 3; k++) {
      const gy = -34.5 + k * 4.8;
      ctx.beginPath();
      ctx.moveTo(s * (13.5 + k * 0.5), gy);
      ctx.quadraticCurveTo(s * 17.5, gy - 1.8, s * 19.8, gy - 0.8);
      ctx.stroke();
    }
  }

  // Bioluminescent abyssal angler-lure node nestled inside armored cranial ridge
  drawGlow(ctx, 0, -54.5, 9.2, '#4ef8ff', 0.68);
  ctx.fillStyle = '#dcfffc';
  ctx.beginPath(); ctx.ellipse(0, -54.5, 2.6, 3.8, 0, 0, Math.PI * 2); ctx.fill();

  if (pilot) paintCompass(ctx,L.pose);

  // Triple plasma-hydro orbs swirling during attack
  if (attacking) {
    for (const sx of [-14, 0, 14]) {
      const rr = 4.0 + Math.sin(t * 14 + sx) * 0.9;
      drawGlow(ctx, sx, -10.5, rr * 3.0, '#4efff0', 0.85);
      shadeOrb(ctx, sx, -10.5, rr, rr, 0, '#ffffff', '#68fff2', '#085668', L, '#ffffff', 0.80);
    }
  }

  // Heavy overhanging organic-chitin cranial brow shadowing 6 eerie deep-sea hunter eyes!
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-15.5, -35.5);
    ctx.quadraticCurveTo(-7.5, -39.5, 0, -34.5);
    ctx.quadraticCurveTo(7.5, -39.5, 15.5, -35.5);
    ctx.quadraticCurveTo(7.0, -29.5, 0, -30.5);
    ctx.quadraticCurveTo(-7.0, -29.5, -15.5, -35.5);
    ctx.closePath();
  }, -15.5, -39.5, 15.5, -29.5, '#46b2c6', '#0e3c54', '#041220', L, rim);

  // Recessed shadowed orbital cavity & 6 asymmetric bioluminescent deep-sea predator eyes
  ctx.fillStyle = rgba('#020810', 0.86);
  ctx.beginPath(); ctx.ellipse(0, -27.5, 13.5, 5.2, 0, 0, Math.PI * 2); ctx.fill();
  const ec = enraged ? '#ff404e' : '#ffe84c';
  const abyssalEyes = [
    [-5.2, -28.0, 2.0], [5.2, -28.0, 2.0],
    [-9.2, -29.6, 1.3], [9.2, -29.6, 1.3],
    [-2.4, -25.4, 1.0], [2.4, -25.4, 1.0],
  ];
  for (const [ex, ey, er] of abyssalEyes) {
    drawGlow(ctx, ex, ey, er * 3.2, ec, 0.80);
    ctx.fillStyle = ec;
    ctx.beginPath(); ctx.ellipse(ex, ey, er * 1.15, er * 0.65, ex < 0 ? 0.25 : -0.25, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(ex, ey, er * 0.36, 0, Math.PI * 2); ctx.fill();
  }

  // Curved serrated ivory-chitin Kraken beak mandibles parting around glowing hydro-gullet!
  drawGlow(ctx, 0, -18.2, 7.2, '#42f6ff', 0.42);
  ctx.fillStyle = '#071420';
  ctx.beginPath(); ctx.ellipse(0, -18.5, 7.2, 4.8, 0, 0, Math.PI * 2); ctx.fill();
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 9.5, -23.5);
      ctx.quadraticCurveTo(s * 12.8, -16.5, s * 4.0, -12.5);
      ctx.quadraticCurveTo(s * 6.4, -18.2, s * 4.6, -22.2);
      ctx.closePath();
    }, s * 4, -23.5, s * 13, -12.5, '#d2e8ec', '#4a7a88', '#0c2432', L, rim);
  }
  ctx.restore();
}

// Boss 4: Regenerating Troll (Asymmetrical Hunched Olive-Moss Bio-Behemoth — sculpted muscle, bone spurs & maul!)
function drawBossTroll(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const stride = t * 3.4;
  const rim = enraged ? '#ff542c' : '#58f288';
  drawBossDominanceBase(ctx, t, '#42d870', enraged, 29, L);

  // Heavy articulated olive-moss legs with strapped scrap-steel shin guards & clawed war-boots
  for (const s of [-1, 1]) {
    const sy = s * Math.sin(stride) * 3.4;
    const isBack = sy < 0;
    const kx = s * 10.2, ky = -11.0 + sy * 0.25;
    const ax = s * 10.8, ay = -2.4 + sy * 0.42;
    shadeLimb(ctx, s * 8.8, -18.8, kx, ky, 4.8, 3.9, isBack ? '#2d4628' : '#567444', '#0d190e', L, isBack ? null : rim);
    shadeLimb(ctx, kx, ky, ax, ay, 3.8, 2.9, isBack ? '#323c46' : '#647482', '#10161e', L, isBack ? null : rim);
    // Bolted jagged knee plate
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(kx - 3.6, ky - 2.6); ctx.lineTo(kx + 3.6, ky - 2.6);
      ctx.lineTo(kx + 4.2, ky + 1.8); ctx.lineTo(kx, ky + 3.6); ctx.lineTo(kx - 4.2, ky + 1.8);
      ctx.closePath();
    }, kx - 4.2, ky - 2.6, kx + 4.2, ky + 3.6, isBack ? '#5c6c78' : '#96a8b6', '#323e4a', '#0e141c', L, isBack ? null : rim);
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(ax - 3.6, ay - 1.0); ctx.lineTo(ax + 3.6, ay - 1.0);
      ctx.lineTo(ax + 4.8 + s * 1.0, ay + 2.4); ctx.lineTo(ax - 4.2, ay + 2.6);
      ctx.closePath();
    }, ax - 4.2, ay - 1, ax + 5.6, ay + 2.6, '#505e6c', '#202832', '#090d14', L, null);
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.4, Math.abs(Math.sin(stride)) * -2.6);

  // Ragged layered hide & chain war-loincloth over pelvic harness
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-13.8, -18.5); ctx.lineTo(13.8, -18.5);
    ctx.lineTo(12.2, -10.8); ctx.lineTo(5.0, -13.8); ctx.lineTo(0.8, -7.2);
    ctx.lineTo(-4.8, -13.2); ctx.lineTo(-12.5, -10.4);
    ctx.closePath();
  }, -13.8, -18.5, 13.8, -7.2, '#624634', '#322018', '#120a08', L);

  // Towering hunched dorsal trapezius ridge rising ominously BEHIND head (asymmetrical gorilla-kaiju silhouette!)
  shadeOrb(ctx, -2.5, -45.5, 18.5, 10.5, -0.08, '#668452', '#304c2c', '#0c180e', L, rim, 0.42);
  // Calcified bone spurs erupting through mossy dorsal hump!
  for (const [bx, by, ang, bh] of [[8.5, -51.0, 0.35, 7.5], [14.5, -46.8, 0.68, 6.2], [2.5, -53.5, 0.08, 6.0]]) {
    ctx.save(); ctx.translate(bx, by); ctx.rotate(ang);
    shadePlate(ctx, () => {
      ctx.beginPath(); ctx.moveTo(-2.0, 2.0); ctx.lineTo(0, -bh); ctx.lineTo(2.2, 2.0); ctx.closePath();
    }, -2, -bh, 2.2, 2, '#e8dfc4', '#9e9278', '#383024', L);
    ctx.restore();
  }

  // Sculpted organic olive-moss torso base (desaturated gritty bio-flesh, ZERO bright green flat rectangle!)
  const bg = ctx.createRadialGradient(-7, -37, 3, 2, -26, 26);
  bg.addColorStop(0, keyTint('#6e9058', L, 0.20));
  bg.addColorStop(0.46, atmo('#345230', L, 0.46));
  bg.addColorStop(1, atmo('#0d1a0f', L, 0.56));
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(-21.5, -41.0);
  ctx.bezierCurveTo(-18.0, -49.5, 16.5, -48.5, 22.0, -39.5);
  ctx.bezierCurveTo(23.0, -30.5, 18.5, -21.0, 12.2, -16.0);
  ctx.lineTo(-12.2, -16.0);
  ctx.bezierCurveTo(-18.5, -21.0, -23.0, -30.5, -21.5, -41.0);
  ctx.closePath();
  ctx.fill();

  // Individually shaded bulging anatomical muscle slabs (pectorals, obliques, sunken scarred ribs — NO black marker abs!)
  shadeOrb(ctx, -7.8, -35.8, 7.6, 5.4, 0.16, '#769a60', '#385834', '#102012', L, null, 0);
  shadeOrb(ctx, 8.2, -35.0, 7.4, 5.2, -0.18, '#6e9058', '#32502e', '#0e1c10', L, rim, 0.34);
  shadeOrb(ctx, -5.5, -24.5, 5.2, 4.4, 0.12, '#62824c', '#2c4628', '#0c180e', L, null, 0);
  shadeOrb(ctx, 5.8, -24.2, 5.2, 4.4, -0.12, '#5c7c48', '#284024', '#0b160d', L, null, 0);

  // Rusted iron rebar & torn leather diagonal bandolier + bloodied chest scars
  ctx.strokeStyle = atmo('#443026', L, 0.45);
  ctx.lineWidth = 3.2;
  ctx.beginPath(); ctx.moveTo(-16.5, -43.0); ctx.lineTo(12.5, -17.0); ctx.stroke();
  ctx.fillStyle = rgba('#36080e', 0.56);
  ctx.beginPath(); ctx.ellipse(7.5, -28.5, 5.2, 3.2, -0.25, 0, Math.PI * 2); ctx.fill();

  // Bolted spiked scrap-steel & rebar left shoulder pauldron biting into flesh!
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-25.8, -44.8); ctx.lineTo(-9.5, -49.5); ctx.lineTo(-8.2, -34.0); ctx.lineTo(-23.5, -31.8);
    ctx.closePath();
  }, -26, -49.5, -8, -31.8, '#96a8b4', '#404e5a', '#121820', L, rim);
  for (const [sx, sy, ang] of [[-23.5, -44.5, -0.60], [-16.5, -47.5, -0.20]]) {
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(ang);
    shadePlate(ctx, () => {
      ctx.beginPath(); ctx.moveTo(-2.3, 1.4); ctx.lineTo(0, -9.2); ctx.lineTo(2.3, 1.4); ctx.closePath();
    }, -2.3, -9.2, 2.3, 1.4, '#e8f2f8', '#788a98', '#202832', L, '#ffffff');
    ctx.restore();
  }

  // Vivid pulsing emerald nanite regeneration capillary web glowing ONLY through deep chest wounds!
  const glow = 0.58 + 0.42 * Math.sin(t * 7.2);
  drawGlow(ctx, 1.0, -31.0, 18, '#3aff80', 0.30 * glow);
  ctx.strokeStyle = rgba(emissive('#9effb4', L), 0.90 * glow);
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.moveTo(-11.0, -37.5); ctx.lineTo(-3.8, -29.2); ctx.lineTo(6.2, -36.5); ctx.lineTo(13.8, -26.8);
  ctx.moveTo(-3.8, -29.2); ctx.lineTo(-1.0, -18.5);
  ctx.moveTo(6.2, -36.5); ctx.lineTo(8.5, -24.5);
  ctx.stroke();

  // Articulated massive left mutant arm with bulging deltoid, bone elbow spur & gnarled claws
  const lSw = Math.sin(stride) * 3.5;
  shadeOrb(ctx, -20.5, -36.5, 5.4, 5.0, 0.2, '#6c8c54', '#304c2c', '#0e1b0f', L, null, 0);
  shadeLimb(ctx, -20.5, -35.0, -25.8, -25.5 + lSw * 0.4, 5.2, 4.2, '#5e8048', '#142c18', L);
  shadeLimb(ctx, -25.8, -25.5 + lSw * 0.4, -26.2, -14.0 + lSw, 4.2, 3.4, '#547440', '#102414', L);
  drawClawHand(ctx, -26.2, -13.0 + lSw, -1, 5.8, '#72945a', false, L, rim);

  // Right arm swinging colossal fractured rebar-reinforced concrete demolition maul!
  ctx.save();
  ctx.translate(22.5, -27.5);
  ctx.rotate(attacking ? Math.sin(t * 11.2) * 0.72 : 0.26);
  shadeOrb(ctx, -3.5, -10.5, 5.4, 5.0, -0.2, '#6e9058', '#304c2c', '#0e1b0f', L, rim, 0.42);
  shadeLimb(ctx, -4.0, -10.5, 0, 0, 4.8, 4.0, '#5e8048', '#142c18', L, rim);
  // Twisted steel girder handle
  shadeLimb(ctx, 0, -5, 0, 12, 2.0, 2.0, '#8ca0ae', '#202a34', L);
  // Irregular fractured jagged concrete pillar chunk with chipped corners & dried blood!
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-5.8, 10.5); ctx.lineTo(6.8, 9.2); ctx.lineTo(8.4, 20.5);
    ctx.lineTo(6.4, 29.8); ctx.lineTo(-1.0, 32.8); ctx.lineTo(-7.8, 28.2); ctx.lineTo(-6.8, 17.5);
    ctx.closePath();
  }, -8, 9, 8.5, 33, '#989086', '#544e48', '#1c1918', L, '#d2cac0');
  // Fracture cracks + dried crimson splatter + bolted iron strap & bent rebar spikes!
  ctx.strokeStyle = rgba('#181414', 0.75);
  ctx.lineWidth = 1.0;
  ctx.beginPath(); ctx.moveTo(-4.5, 14); ctx.lineTo(1.5, 20); ctx.lineTo(-2.5, 27); ctx.stroke();
  ctx.fillStyle = rgba('#540a10', 0.65);
  ctx.beginPath(); ctx.ellipse(2.0, 26.0, 4.2, 3.0, 0.3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = atmo('#7c8e9c', L, 0.44);
  ctx.fillRect(-6.8, 15.2, 14.0, 2.2);
  ctx.fillStyle = atmo('#dce6ee', L, 0.38);
  ctx.beginPath(); ctx.moveTo(-6.8, 18.5); ctx.lineTo(-13.8, 21.4); ctx.lineTo(-6.8, 23.0); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(7.4, 12.2); ctx.lineTo(14.0, 14.8); ctx.lineTo(7.2, 16.8); ctx.closePath(); ctx.fill();
  ctx.restore();

  // Fierce low-slung scarred gaunt troll cranium with upturned yellowed tusks!
  const hy = -47.8;
  ctx.fillStyle = rgba('#040c08', 0.76);
  ctx.beginPath(); ctx.ellipse(0, hy + 6.2, 8.8, 3.2, 0, 0, Math.PI * 2); ctx.fill();
  shadeSkull3D(ctx, 0, hy, 5.8, 6.6, 0.04, '#6e9058', '#325230', '#0e1d10', L, rim);
  drawBioFaceV2(ctx, 0, hy, 5.4, 6.2, { eyeColor: '#fff66e', angry: true, biting: attacking, veinColor: '#88ffa4' }, L);
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 3.6, hy + 5.0); ctx.lineTo(s * 8.4, hy - 2.4); ctx.lineTo(s * 1.8, hy + 3.4); ctx.closePath();
    }, s * 1.8, hy - 2.4, s * 8.4, hy + 5.0, '#fffbf0', '#d0c4a8', '#665c48', L);
  }
  ctx.restore();
}

// Boss 5: Harvester Drill (100% PHYSICAL IMMUNE — Sloped Militech Siege Excavation War-Mech + Spinning Auger!)
function drawBossHarvester(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const rim = enraged ? '#ff4c1e' : '#ffd84c';
  drawBossDominanceBase(ctx, t, '#f4be3a', enraged, 31, L);

  ctx.save();
  ctx.translate(0, Math.sin(t * 16) * 0.75);

  // Heavy angled armored caterpillar tracks with drive sprockets & mud-guards
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 18.5, -42.5); ctx.lineTo(s * 28.8, -38.5);
      ctx.lineTo(s * 28.8, -5.0); ctx.lineTo(s * 18.5, -2.5);
      ctx.closePath();
    }, s * 18.5, -42.5, s * 29, -2.5, '#586674', '#242c36', '#0a0e14', L, s > 0 ? rim : null);
    ctx.fillStyle = atmo('#8294a4', L, 0.42);
    const shift = (t * 38) % 5.8;
    for (let ty = -38 + shift; ty < -5; ty += 5.8) ctx.fillRect(s * 23.6 - 4.0, ty, 8.0, 2.0);
  }

  // Twin soot-blackened industrial diesel exhaust stacks venting glowing embers & heat haze!
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 14.5 - 3.2, -66.5); ctx.lineTo(s * 14.5 + 3.2, -66.5);
      ctx.lineTo(s * 14.5 + 4.0, -50.0); ctx.lineTo(s * 14.5 - 4.0, -50.0);
      ctx.closePath();
    }, s * 14.5 - 4, -66.5, s * 14.5 + 4, -50, '#8ea2b2', '#404e5c', '#141c24', L, rim);
    drawGlow(ctx, s * 14.5, -67.0, 7.2, enraged ? '#ff3a18' : '#ff7420', enraged ? 0.85 : 0.58);
  }

  if (L.pose?.finale?.id==='siege') {
    paintBattery(ctx,L.pose);
    ctx.restore();
    return;
  }

  // Multi-faceted sloped Militech hazard-yellow & dark-gunmetal siege hull (angular armor, NOT a flat box!)
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-17.5, -56.5); ctx.lineTo(17.5, -56.5);
    ctx.lineTo(22.2, -45.5); ctx.lineTo(20.5, -20.5);
    ctx.lineTo(15.5, -16.5); ctx.lineTo(-15.5, -16.5);
    ctx.lineTo(-20.5, -20.5); ctx.lineTo(-22.2, -45.5);
    ctx.closePath();
  }, -22, -57, 22, -16, '#ffe670', '#ce8618', '#422608', L, rim);

  // Dark gunmetal upper glacis turret plate + armored rivets
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-14.5, -54.5); ctx.lineTo(14.5, -54.5);
    ctx.lineTo(17.5, -45.0); ctx.lineTo(-17.5, -45.0);
    ctx.closePath();
  }, -17.5, -54.5, 17.5, -45.0, '#728292', '#323e4a', '#10161e', L);

  // Side hydraulic excavation ram pistons flanking hull
  for (const s of [-1, 1]) {
    shadeLimb(ctx, s * 20.5, -40, s * 16.5, -20, 2.4, 2.0, '#d2e2ee', '#364452', L, rim);
  }

  // Scarred black-and-yellow hazard chevron dozer bumper
  ctx.fillStyle = '#14161c';
  ctx.fillRect(-18.2, -24.5, 36.4, 4.4);
  ctx.fillStyle = atmo('#ffd848', L, 0.38);
  for (let kx = -16.5; kx <= 13; kx += 7) {
    ctx.beginPath();
    ctx.moveTo(kx, -24.5); ctx.lineTo(kx + 3.4, -24.5); ctx.lineTo(kx + 1.4, -20.1); ctx.lineTo(kx - 2.0, -20.1);
    ctx.closePath();
    ctx.fill();
  }

  // Deeply recessed armored LIDAR cockpit slit with sweeping crimson Cylon scanner!
  ctx.fillStyle = '#080e14';
  ctx.beginPath();
  ctx.moveTo(-13.8, -42.2); ctx.lineTo(13.8, -42.2);
  ctx.lineTo(11.4, -33.2); ctx.lineTo(-11.4, -33.2);
  ctx.closePath();
  ctx.fill();
  const scanX = Math.sin(t * 5.6) * 5.6;
  drawGlow(ctx, scanX, -37.6, 10.5, '#ff2e22', 0.90);
  ctx.fillStyle = '#ff3828';
  ctx.fillRect(-10.2, -39.0, 20.4, 2.8);
  ctx.fillStyle = '#fff6cc';
  ctx.fillRect(scanX - 2.6, -39.0, 5.2, 2.8);

  // COLOSSAL SPINNING MULTI-FLUTED TITANIUM TUNNEL-BORING AUGER DRILL with tungsten teeth & sparks!
  const drillY = -18.0 + (attacking ? Math.sin(t * 26) * 3.2 : 0);
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-17.8, drillY); ctx.lineTo(17.8, drillY);
    ctx.lineTo(12.2, drillY + 10.0); ctx.lineTo(0, drillY + 27.5); ctx.lineTo(-12.2, drillY + 10.0);
    ctx.closePath();
  }, -17.8, drillY, 17.8, drillY + 27.5, '#f6fbff', '#8ea4b8', '#26323e', L, '#d6f4ff');

  const fluteShift = (t * 36) % 5.6;
  ctx.strokeStyle = rgba('#121a22', 0.84);
  ctx.lineWidth = 2.0;
  for (let fy = 2.5 + fluteShift; fy < 23; fy += 5.6) {
    const hw = 16.8 * (1 - fy / 27.5);
    ctx.beginPath(); ctx.moveTo(-hw, drillY + fy); ctx.lineTo(hw, drillY + fy - 3.0); ctx.stroke();
  }
  if (attacking || enraged) {
    drawGlow(ctx, 0, drillY + 26.8, 10.8, '#ffba42', 0.88);
    ctx.strokeStyle = '#fff29c';
    ctx.lineWidth = 1.0;
    for (let k = -1; k <= 1; k += 2) {
      ctx.beginPath();
      ctx.moveTo(0, drillY + 26.0);
      ctx.lineTo(k * (5.5 + Math.sin(t * 30 + k) * 3), drillY + 22.0 + Math.cos(t * 25) * 2.5);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Boss 6: Element Breaker (100% ELEMENTAL IMMUNE — Multi-Layered Obsidian-Chrome Nullifier Sentinel + Gyro Rings!)
function drawBossElemBreaker(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const rim = enraged ? '#ff80d8' : '#dff0ff';
  drawBossDominanceBase(ctx, t, '#cfe2ff', enraged, 30, L);

  ctx.save();
  ctx.translate(0, Math.sin(t * 4.2) * 2.6);

  if (L.pose?.finale?.id==='relay') {
    paintInverter(ctx,L.pose);
    ctx.restore();
    return;
  }

  // BACK half of dual counter-rotating 3D perspective nullifier gyro rings
  for (const [tilt, col, rx, ry] of [
    [0.34, 'rgba(214, 236, 255, 0.72)', 32, 9.5],
    [-0.44, 'rgba(184, 138, 255, 0.72)', 29.5, 8.8],
  ]) {
    ctx.save();
    ctx.translate(0, -33);
    ctx.rotate(tilt);
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.1;
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // Floating articulated obsidian-chrome wing-pylons flanking sentinel torso (dramatic layered silhouette!)
  const pylonFloat = Math.sin(t * 5.2) * 2.2;
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 17.5, -49.0 + pylonFloat);
      ctx.lineTo(s * 27.5, -55.0 + pylonFloat);
      ctx.lineTo(s * 24.5, -26.0 + pylonFloat);
      ctx.lineTo(s * 16.5, -32.0 + pylonFloat);
      ctx.closePath();
    }, s * 16.5, -55, s * 27.5, -26, '#e6f2ff', '#48546e', '#0c0e1a', L, rim);
  }

  // Sculpted angular obsidian-and-liquid-chrome monolith torso
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(0, -64.5);
    ctx.lineTo(14.5, -53.0);
    ctx.lineTo(19.5, -38.5);
    ctx.lineTo(14.0, -14.5);
    ctx.lineTo(0, -4.5);
    ctx.lineTo(-14.0, -14.5);
    ctx.lineTo(-19.5, -38.5);
    ctx.lineTo(-14.5, -53.0);
    ctx.closePath();
  }, -20, -64.5, 20, -4.5, '#f0f7ff', '#46526c', '#0b0e1a', L, rim);

  // Liquid-chrome specular facet reflections
  ctx.fillStyle = rgba('#ffffff', 0.22);
  ctx.beginPath(); ctx.moveTo(0, -63.0); ctx.lineTo(-13.5, -52.5); ctx.lineTo(-17.8, -38.5); ctx.lineTo(0, -34.0); ctx.closePath(); ctx.fill();

  // Recessed armored aperture housing shifting prismatic anti-elemental singularity core!
  const coreCols = ['#ff4e32', '#52f2ff', '#ffe844', '#52f29c', '#d866ff'];
  const coreCol = coreCols[Math.floor(t * 5.5) % coreCols.length];
  ctx.fillStyle = '#060812';
  ctx.beginPath();
  ctx.moveTo(0, -42.5); ctx.lineTo(10.5, -30.5); ctx.lineTo(0, -18.5); ctx.lineTo(-10.5, -30.5); ctx.closePath();
  ctx.fill();
  drawGlow(ctx, 0, -30.5, 16.5, coreCol, 0.82);
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(0, -39.5); ctx.lineTo(7.4, -30.5); ctx.lineTo(0, -21.5); ctx.lineTo(-7.4, -30.5); ctx.closePath();
  }, -7.5, -40, 7.5, -21, '#ffffff', coreCol, '#18142e', L, '#ffffff');

  // Predatory faceted cyber-mask headcrest with razor optical slits
  const eyeC = attacking ? '#ffffff' : '#aef6ff';
  for (const s of [-1, 1]) {
    drawGlow(ctx, s * 5.2, -48.2, 6.2, eyeC, 0.72);
    ctx.fillStyle = eyeC;
    ctx.beginPath();
    ctx.moveTo(s * 10.2, -51.5); ctx.lineTo(s * 1.8, -47.6); ctx.lineTo(s * 7.8, -45.6);
    ctx.closePath();
    ctx.fill();
  }

  // FRONT half of dual counter-rotating 3D gyro rings + orbiting glowing plasma nodes!
  for (const [tilt, speed, col, rx, ry] of [
    [0.34, 1.9, 'rgba(232, 248, 255, 0.92)', 32, 9.5],
    [-0.44, -2.6, 'rgba(204, 166, 255, 0.90)', 29.5, 8.8],
  ]) {
    ctx.save();
    ctx.translate(0, -33);
    ctx.rotate(tilt);
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI); ctx.stroke();
    const a = t * speed;
    if (Math.sin(a) >= -0.15) {
      const nx = Math.cos(a) * rx;
      const ny = Math.sin(a) * ry;
      drawGlow(ctx, nx, ny, 6.8, '#ffffff', 0.84);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(nx, ny, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}

// Boss 7: Flame Overlord ("火爹" — Cracked Obsidian Basalt Armor, Grated Solar Furnace Core & Ridged Demon Horns!)
function drawBossFlameOverlord(ctx, t, attacking, _enemy, L) {
  const stride = t * 3.8;
  const stomp = Math.abs(Math.sin(stride)) * -3.0;
  const slam = attacking ? Math.sin(t * 9.2) * 8.5 : 0;
  const pulse = 0.72 + 0.28 * Math.sin(t * 9.5);
  drawBossDominanceBase(ctx, t, '#ff4414', true, 33, L);

  // Subtle ambient heat glow behind charred volcanic silhouette
  drawGlow(ctx, 0, -36, 40, '#ff420c', 0.36 * pulse);

  // Tattered scorched cinder-edged war-cape billowing behind warlord!
  const capeSway = Math.sin(t * 5.2) * 3.6;
  const capeG = ctx.createLinearGradient(0, -52, 0, -4);
  capeG.addColorStop(0.0, '#140508');
  capeG.addColorStop(0.65, '#2c0a0c');
  capeG.addColorStop(0.92, '#7c1a10');
  capeG.addColorStop(1.0, '#ff681c');
  ctx.fillStyle = capeG;
  ctx.beginPath();
  ctx.moveTo(-21, -48); ctx.lineTo(21, -48);
  ctx.lineTo(26 + capeSway, -8); ctx.lineTo(14 + capeSway * 0.6, -15);
  ctx.lineTo(5 + capeSway * 0.3, -5); ctx.lineTo(-4 + capeSway * 0.3, -13);
  ctx.lineTo(-14 + capeSway * 0.6, -6); ctx.lineTo(-26 + capeSway, -9);
  ctx.closePath();
  ctx.fill();

  // Articulated volcanic-obsidian armored leg greaves with jagged knee guards & magma joints
  for (const s of [-1, 1]) {
    const sy = s * Math.sin(stride) * 3.6;
    const isBack = sy < 0;
    const kx = s * 10.6, ky = -11.8 + sy * 0.25;
    const ax = s * 11.2, ay = -2.4 + sy * 0.42;
    shadeLimb(ctx, s * 9.2, -19.0, kx, ky, 4.6, 3.8, isBack ? '#2c1418' : '#4a2426', '#0b0406', L, isBack ? null : '#ff7020');
    shadeLimb(ctx, kx, ky, ax, ay, 3.8, 3.0, isBack ? '#241014' : '#3e1c20', '#090305', L, isBack ? null : '#ff7020');
    // Jagged volcanic basalt knee-guard plate
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(kx - 4.0, ky - 3.2); ctx.lineTo(kx + 4.0, ky - 3.2);
      ctx.lineTo(kx + 4.6, ky + 1.4); ctx.lineTo(kx, ky + 4.2); ctx.lineTo(kx - 4.6, ky + 1.4);
      ctx.closePath();
    }, kx - 4.6, ky - 3.2, kx + 4.6, ky + 4.2, '#5a2e2c', '#200d10', '#080305', L, '#ff7c24');
    ctx.fillStyle = '#ff9c30';
    ctx.fillRect(kx - 2.4, ky - 0.8, 4.8, 1.5);
    // Heavy spiked basalt sabaton boot
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(ax - 3.8, ay - 1.0); ctx.lineTo(ax + 3.8, ay - 1.0);
      ctx.lineTo(ax + 5.2 + s * 1.2, ay + 2.4); ctx.lineTo(ax - 4.4, ay + 2.6);
      ctx.closePath();
    }, ax - 4.5, ay - 1, ax + 5.6, ay + 2.6, '#482424', '#1a0a0c', '#070204', L, null);
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.3, stomp);

  // Underlying incandescent magma core body visible ONLY through cracks between dark obsidian armor plates!
  const magmaUnder = ctx.createRadialGradient(0, -32, 3, 0, -32, 24);
  magmaUnder.addColorStop(0.0, '#fff498');
  magmaUnder.addColorStop(0.42, '#ff6814');
  magmaUnder.addColorStop(0.82, '#8a140a');
  magmaUnder.addColorStop(1.0, '#1c0406');
  ctx.fillStyle = magmaUnder;
  ctx.beginPath();
  ctx.moveTo(-22.5, -45.0); ctx.lineTo(-13.5, -52.0); ctx.lineTo(13.5, -52.0); ctx.lineTo(22.5, -45.0);
  ctx.lineTo(17.5, -18.5); ctx.lineTo(10.5, -12.5); ctx.lineTo(-10.5, -12.5); ctx.lineTo(-17.5, -18.5);
  ctx.closePath();
  ctx.fill();

  // 6 SEPARATE INTERLOCKING CRACKED CHARRED-OBSIDIAN ARMOR PLATES (revealing glowing magma rivers in seams!)
  for (const s of [-1, 1]) {
    // Upper jagged pectoral basalt plate
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 2.5, -50.8); ctx.lineTo(s * 14.5, -52.2);
      ctx.lineTo(s * 22.8, -44.2); ctx.lineTo(s * 18.8, -32.2);
      ctx.lineTo(s * 8.6, -34.2); ctx.lineTo(s * 5.8, -41.5);
      ctx.closePath();
    }, s * 2, -52.5, s * 23, -32, '#4a3234', '#221216', '#0a0406', L, '#ff7a24');

    // Lower lateral jagged rib basalt plate
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 9.5, -31.0); ctx.lineTo(s * 20.0, -30.2);
      ctx.lineTo(s * 17.5, -18.0); ctx.lineTo(s * 10.5, -13.5);
      ctx.lineTo(s * 6.5, -22.0);
      ctx.closePath();
    }, s * 6, -31, s * 20, -13.5, '#422a2c', '#1c0e12', '#090305', L, '#ff6c1e');

    // Towering multi-tiered jagged volcanic basalt shoulder stacks venting flames!
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 12.5, -52.8); ctx.lineTo(s * 26.5, -56.5);
      ctx.lineTo(s * 30.2, -46.0); ctx.lineTo(s * 24.5, -35.8); ctx.lineTo(s * 13.8, -40.5);
      ctx.closePath();
    }, s * 12, -56.5, s * 30.5, -35.8, '#583838', '#261316', '#0a0406', L, '#ff8a28');
    // Second spiked lower basalt shoulder lip
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 16.5, -43.5); ctx.lineTo(s * 29.0, -42.5);
      ctx.lineTo(s * 25.5, -33.5); ctx.lineTo(s * 16.0, -35.8);
      ctx.closePath();
    }, s * 16, -43.5, s * 29, -33.5, '#4c2e30', '#1e0e12', '#080305', L, '#ff7420');
    // Small flickering flame plume venting from shoulder chimney
    const fl = Math.sin(t * 17 + s * 2) * 1.8;
    drawGlow(ctx, s * 22.5, -55.5, 8.5, '#ff5c14', 0.60);
    ctx.fillStyle = '#ff9228';
    ctx.beginPath();
    ctx.moveTo(s * 19.5, -52.5);
    ctx.quadraticCurveTo(s * 22.0 + fl, -63.0, s * 24.0 + fl * 0.6, -65.5);
    ctx.quadraticCurveTo(s * 26.0, -57.0, s * 25.2, -52.5);
    ctx.closePath(); ctx.fill();
  }

  // Dark segmented obsidian abdominal girdle below furnace cavity
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-7.8, -21.5); ctx.lineTo(7.8, -21.5);
    ctx.lineTo(9.8, -12.5); ctx.lineTo(0, -10.2); ctx.lineTo(-9.8, -12.5);
    ctx.closePath();
  }, -10, -21.5, 10, -10.2, '#482e30', '#1f1014', '#090305', L, '#ff701e');

  // RECESSED IRON-GRATED SOLAR FURNACE CORE (incandescent chamber burning BEHIND dark charred rib-bars!)
  drawGlow(ctx, 0, -32.2, 17.5, '#ff5c10', 0.85 * pulse);
  ctx.fillStyle = '#180506';
  ctx.beginPath();
  ctx.moveTo(-7.8, -39.5); ctx.lineTo(7.8, -39.5);
  ctx.lineTo(9.0, -31.5); ctx.lineTo(5.8, -23.0);
  ctx.lineTo(-5.8, -23.0); ctx.lineTo(-9.0, -31.5);
  ctx.closePath();
  ctx.fill();
  const fg = ctx.createRadialGradient(0, -31.8, 0.8, 0, -31.8, 8.6);
  fg.addColorStop(0.0, '#ffffff');
  fg.addColorStop(0.38, '#fff274');
  fg.addColorStop(0.76, '#ff4c10');
  fg.addColorStop(1.0, '#620a08');
  ctx.fillStyle = fg;
  ctx.beginPath(); ctx.ellipse(0, -31.8, 7.2, 7.6, 0, 0, Math.PI * 2); ctx.fill();
  // Dark forged-iron furnace cage ribs bolted across the incandescent chamber!
  ctx.strokeStyle = atmo('#1a0c10', L, 0.45);
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(-7.5, -35.8); ctx.quadraticCurveTo(0, -33.2, 7.5, -35.8);
  ctx.moveTo(-8.2, -31.2); ctx.quadraticCurveTo(0, -28.8, 8.2, -31.2);
  ctx.moveTo(-6.2, -26.6); ctx.quadraticCurveTo(0, -24.8, 6.2, -26.6);
  ctx.moveTo(0, -39.5); ctx.lineTo(0, -23.2);
  ctx.stroke();

  // Articulated volcanic-steel armored arms + sculpted magma-clawed gauntlets!
  for (const s of [-1, 1]) {
    const fy = -20.5 + (s < 0 ? slam : -slam * 0.5);
    const elX = s * 25.5, elY = -33.0 + (s < 0 ? slam * 0.35 : 0);
    shadeLimb(ctx, s * 21.0, -40.5, elX, elY, 4.6, 3.8, '#4e2826', '#110407', L, '#ff7420');
    shadeLimb(ctx, elX, elY, s * 26.8, fy, 4.0, 3.5, '#5e2c22', '#140508', L, '#ff8e2c');
    drawGlow(ctx, s * 26.8, fy + 2.5, 11.5, '#ff4e10', 0.65);
    // Layered dark obsidian forearm vambrace with glowing magma knuckles
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 26.8 - 4.4, fy - 4.5); ctx.lineTo(s * 26.8 + 4.4, fy - 4.5);
      ctx.lineTo(s * 26.8 + 4.8, fy + 3.2); ctx.lineTo(s * 26.8 - 4.8, fy + 3.2);
      ctx.closePath();
    }, s * 26.8 - 4.8, fy - 4.5, s * 26.8 + 4.8, fy + 3.2, '#5a302c', '#220c10', '#0a0305', L, '#ff9830');
    // 3 Sculpted incandescent magma-edged razor claws!
    for (let c = -1; c <= 1; c++) {
      const cx = s * 26.8 + c * 2.8;
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(cx - 1.1, fy + 2.5); ctx.lineTo(cx + 1.1, fy + 2.5);
        ctx.lineTo(cx + c * 1.2, fy + 9.2 - Math.abs(c) * 1.4);
        ctx.closePath();
      }, cx - 1.2, fy + 2.5, cx + 1.2, fy + 9.2, '#fff080', '#ff5410', '#2a0608', L, '#ffea70');
    }
  }

  if (L.pose?.finale?.id==='molten') paintFurnace(ctx,L.pose);

  // Sculpted Segmented Ridged Obsidian Demon Horns (charred dark basalt + glowing ember cracks!)
  const hy = -54.5;
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 5.2, hy - 2.0);
      ctx.bezierCurveTo(s * 16.5, hy - 3.5, s * 24.5, hy - 13.0, s * 22.0, hy - 28.5);
      ctx.lineTo(s * 18.8, hy - 24.5);
      ctx.bezierCurveTo(s * 17.5, hy - 14.5, s * 12.2, hy - 11.5, s * 4.2, hy - 8.5);
      ctx.closePath();
    }, s * 4, hy - 28.5, s * 24.5, hy - 2, '#5e3c3c', '#241114', '#090305', L, '#ff8024');
    // Ridged bone/basalt horn rings + molten underside fissure glow
    ctx.strokeStyle = rgba('#ff9a2e', 0.82);
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(s * 7.5, hy - 3.2);
    ctx.quadraticCurveTo(s * 16.8, hy - 7.5, s * 20.6, hy - 21.5);
    ctx.stroke();
    ctx.strokeStyle = rgba('#0b0406', 0.85);
    ctx.lineWidth = 1.1;
    for (const [rx, ry] of [[10.5, -5.8], [14.8, -9.8], [18.5, -15.5]]) {
      ctx.beginPath(); ctx.moveTo(s * (rx - 1.8), hy + ry - 1.8); ctx.lineTo(s * (rx + 1.8), hy + ry + 1.4); ctx.stroke();
    }
  }

  // Terrifying gaunt charred-obsidian Demon-Warlord Skull & blazing furnace eyes
  shadeSkull3D(ctx, 0, hy, 6.8, 8.0, 0, '#5a2826', '#240c10', '#0a0305', L, '#ff8828');
  drawBioFaceV2(ctx, 0, hy, 6.4, 7.4, {
    eyeColor: '#fffc96', angry: true, biting: true, veinColor: '#ff701c',
  }, L);
  ctx.restore();
}

// Boss 8: Storm Vanguard (Layered Cyber-Valkyrie Tempest Exo-Knight — curved plasma wings & twin-rail storm lance!)
function drawBossStormVanguard(ctx, t, attacking, enemy, L) {
  if (L.pose?.finale?.id==='tether') {
    drawBossDominanceBase(ctx,t,'#ef9d5b',false,31,L);
    paintAnchorWarden(ctx,enemy,L);
    return;
  }
  const enraged = enemy?.enraged === true;
  const rim = enraged ? '#ffe84c' : '#64ffc6';
  drawBossDominanceBase(ctx, t, '#52dc98', enraged, 29, L);

  // Back swirling dark-emerald tempest funnel ribbons + tumbling debris specks
  ctx.save();
  ctx.strokeStyle = rgba(emissive('#58f8c4', L), 0.48);
  ctx.lineWidth = 1.8;
  for (let k = 0; k < 3; k++) {
    const rot = t * (5.2 + k) + k * Math.PI * 0.7;
    ctx.beginPath(); ctx.ellipse(0, -10 - k * 13, 25 - k * 3.5, 5.8, 0, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, -10 - k * 13, 25 - k * 3.5, 5.8, 0, rot, rot + Math.PI * 0.8); ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(0, Math.sin(t * 5.8) * 2.4);

  // Curved Multi-Blade Mechanical Jet-Turbine Cyber-Wings (dark carbon spar + 4 curved plasma vanes per side!)
  for (const s of [-1, 1]) {
    const wingFlex = Math.sin(t * 7.5 + s) * 1.6;
    // Heavy swept articulated gunmetal wing-spar frame
    shadeLimb(ctx, s * 9.5, -43.5, s * 22.0, -53.5 + wingFlex, 2.8, 1.8, '#8ea4b4', '#182430', L, rim);
    shadeLimb(ctx, s * 22.0, -53.5 + wingFlex, s * 33.5, -56.0 + wingFlex, 1.8, 1.0, '#b4ccd8', '#1c2a38', L, rim);
    // 4 Overlapping curved translucent plasma-feather airfoil blades fanning downward!
    const blades = [
      [28.5, -53.5, 35.5, -46.5, 22.5, -43.0],
      [24.0, -49.0, 32.0, -39.5, 19.5, -38.0],
      [19.5, -44.0, 27.5, -33.5, 16.5, -33.5],
      [15.0, -39.5, 22.5, -28.0, 12.5, -29.0],
    ];
    for (const [x1, y1, tx, ty, x2, y2] of blades) {
      const bg = ctx.createLinearGradient(s * 10, y1, s * tx, ty);
      bg.addColorStop(0.0, rgba('#123a4a', 0.88));
      bg.addColorStop(0.5, rgba('#30b4aa', 0.72));
      bg.addColorStop(1.0, rgba('#9effe2', 0.35));
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(s * x1, y1 + wingFlex * 0.7);
      ctx.quadraticCurveTo(s * (tx + 2.0), ty - 3.5 + wingFlex, s * tx, ty + wingFlex);
      ctx.quadraticCurveTo(s * ((tx + x2) * 0.5), ty + 2.5 + wingFlex * 0.5, s * x2, y2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba(emissive(rim, L), 0.72);
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }
    drawGlow(ctx, s * 20.0, -48.5 + wingFlex, 6.5, '#64ffc6', 0.52);
  }

  // Wind-whipped tattered dark storm-cloak trailing asymmetrically behind floating legs
  const sway = Math.sin(t * 8.4) * 3.8;
  ctx.fillStyle = atmo('#0f2a38', L, 0.46);
  ctx.beginPath();
  ctx.moveTo(-12.0, -35.0); ctx.lineTo(12.0, -35.0);
  ctx.lineTo(16.5 + sway, -5.0); ctx.lineTo(6.5 + sway * 0.6, -12.5);
  ctx.lineTo(-1.0 + sway * 0.3, -4.0); ctx.lineTo(-15.5 + sway, -7.0);
  ctx.closePath();
  ctx.fill();

  // Articulated floating dark-titanium armored Valkyrie legs tucked in combat hover stance
  for (const s of [-1, 1]) {
    const legLift = s < 0 ? -3.0 : 0;
    shadeLimb(ctx, s * 5.2, -22.0, s * 6.8, -13.5 + legLift, 3.0, 2.3, '#4c7686', '#0d1c2a', L, s > 0 ? rim : null);
    shadeLimb(ctx, s * 6.8, -13.5 + legLift, s * 5.4, -5.0 + legLift, 2.3, 1.6, '#7098a8', '#0e1e2e', L, rim);
  }

  // Multi-Segmented Contoured Dark-Titanium & Teal Valkyrie Exo-Armor Torso (ZERO flat trapezoid!)
  // Segmented articulated dark waist/abdominal plates
  for (let r = 0; r < 3; r++) {
    const wy = -29.0 + r * 3.8;
    const hw = 9.5 - r * 1.1;
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(-hw, wy); ctx.lineTo(hw, wy);
      ctx.lineTo(hw - 1.2, wy + 3.2); ctx.lineTo(0, wy + 4.4); ctx.lineTo(-hw + 1.2, wy + 3.2);
      ctx.closePath();
    }, -hw, wy, hw, wy + 4.4, '#608c9a', '#1d4a5c', '#091826', L, rim, { rimAlpha: 0.42 });
  }

  // Sculpted beveled Valkyrie chest cuirass & layered vented shoulder pauldrons
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-14.5, -45.5); ctx.lineTo(-6.5, -48.2); ctx.lineTo(6.5, -48.2); ctx.lineTo(14.5, -45.5);
    ctx.lineTo(12.2, -31.5); ctx.lineTo(0, -27.5); ctx.lineTo(-12.2, -31.5);
    ctx.closePath();
  }, -14.5, -48.2, 14.5, -27.5, '#8ce8d8', '#226474', '#0a1e30', L, rim);

  // Recessed armored chest turbine intake ring + glowing plasma core
  ctx.fillStyle = '#071420';
  ctx.beginPath(); ctx.arc(0, -37.2, 5.2, 0, Math.PI * 2); ctx.fill();
  drawGlow(ctx, 0, -37.2, 10.5, '#64ffc6', 0.78);
  ctx.fillStyle = '#e6fff8';
  ctx.beginPath(); ctx.arc(0, -37.2, 2.8, 0, Math.PI * 2); ctx.fill();

  for (const s of [-1, 1]) {
    // Layered angled exo-shoulder pauldrons with intake louvers
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 9.5, -47.5); ctx.lineTo(s * 20.5, -44.0);
      ctx.lineTo(s * 18.2, -34.5); ctx.lineTo(s * 10.2, -37.0);
      ctx.closePath();
    }, s * 9.5, -47.5, s * 20.5, -34.5, '#b6f6e8', '#2a7886', '#0c2436', L, rim);
    // Articulated armored Valkyrie arms
    const armY = s > 0 ? (-26.5 + (attacking ? 6.8 : 0)) : -25.5;
    shadeLimb(ctx, s * 14.5, -39.0, s * 18.2, -32.0, 2.8, 2.1, '#7ab0be', '#12283a', L, s > 0 ? rim : null);
    shadeLimb(ctx, s * 18.2, -32.0, s * 18.5, armY, 2.1, 1.7, '#9ad4dc', '#143044', L, rim);
  }

  // HIGH-TECH TWIN-RAIL IONIZED STORM HALBERD / LANCE (parallel magnetic rails framing plasma arc blade!)
  ctx.save();
  ctx.translate(18.5, -26.5 + (attacking ? 6.8 : 0));
  // Carbon-titanium lance haft + emitter crossguard
  shadeLimb(ctx, 0, -29.0, 0, 12.5, 1.55, 1.35, '#d6eaf4', '#263e50', L, '#ffffff');
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-6.2, 9.5); ctx.lineTo(6.2, 9.5); ctx.lineTo(4.2, 14.5); ctx.lineTo(-4.2, 14.5);
    ctx.closePath();
  }, -6.2, 9.5, 6.2, 14.5, '#9ef6e4', '#266c7a', '#0c2030', L, rim);
  // Twin parallel dark magnetic accelerator rails
  for (const rs of [-1, 1]) {
    shadeLimb(ctx, rs * 3.0, 13.5, rs * 2.2, 26.5, 1.0, 0.65, '#c4dce8', '#1e2c3a', L, '#88fff0');
  }
  // Crackling golden-cyan ionized plasma energy blade suspended between the rails!
  drawGlow(ctx, 0, 24.0, 12.5, '#ffe848', attacking ? 0.96 : 0.68);
  const blG = ctx.createLinearGradient(0, 13.5, 0, 34.0);
  blG.addColorStop(0.0, '#ffffff');
  blG.addColorStop(0.45, '#fff068');
  blG.addColorStop(1.0, '#58ffc8');
  ctx.fillStyle = blG;
  ctx.beginPath();
  ctx.moveTo(0, 13.0); ctx.lineTo(2.4, 21.5); ctx.lineTo(0, 34.2); ctx.lineTo(-2.4, 21.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Sleek Dark-Titanium Valkyrie Flight Helm with low-profile swept brushed-gold temple fins (NO bunny ears!)
  const hy = -54.0;
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 6.0, hy - 1.5);
      ctx.lineTo(s * 13.8, hy - 10.2);
      ctx.lineTo(s * 11.4, hy - 3.0);
      ctx.lineTo(s * 14.2, hy - 5.2);
      ctx.lineTo(s * 8.2, hy + 2.4);
      ctx.closePath();
    }, s * 6, hy - 10.2, s * 14.2, hy + 2.4, '#f8e690', '#c49222', '#4a3008', L, '#fff8c0');
  }
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(0, hy - 8.8); ctx.lineTo(6.6, hy - 4.2); ctx.lineTo(5.6, hy + 4.4);
    ctx.lineTo(0, hy + 7.6); ctx.lineTo(-5.6, hy + 4.4); ctx.lineTo(-6.6, hy - 4.2);
    ctx.closePath();
  }, -6.8, hy - 8.8, 6.8, hy + 7.6, '#76b4c4', '#22586c', '#0a1c2c', L, rim);
  // Recessed dark tactical visor bay with razor golden-white optical V-slit
  drawGlow(ctx, 0, hy - 0.2, 7.2, '#fff470', 0.80);
  ctx.fillStyle = '#071018';
  ctx.beginPath();
  ctx.moveTo(-5.4, hy - 2.4); ctx.lineTo(0, hy - 0.4); ctx.lineTo(5.4, hy - 2.4);
  ctx.lineTo(4.2, hy + 2.0); ctx.lineTo(0, hy + 3.2); ctx.lineTo(-4.2, hy + 2.0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#fff884';
  ctx.lineWidth = 1.55;
  ctx.beginPath(); ctx.moveTo(-4.4, hy - 0.8); ctx.lineTo(0, hy + 1.0); ctx.lineTo(4.4, hy - 0.8); ctx.stroke();
  ctx.restore();

  // Front sweeping turbulent cyclone wind ribbons across lower body
  ctx.strokeStyle = rgba(emissive('#9effde', L), 0.78);
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.ellipse(0, -12, 24.5, 5.8, 0, 0.14, Math.PI - 0.14); ctx.stroke();
}

// Boss 9: Iron Warden (-90% BALLISTIC DMG — Walking Siege Fortress + Twin Angled Composite Tower Shields!)
function drawBossWarden(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const stride = t * 2.6;
  const rim = enraged ? '#ff7a42' : '#6cdcff';
  drawBossDominanceBase(ctx, t, '#84b0d6', enraged, 31, L);

  // Heavy dreadnought hydraulic legs stomping beneath fortress shields
  for (const s of [-1, 1]) {
    const sy = s * Math.sin(stride) * 2.2;
    shadePlate(ctx, () => {
      rRect(ctx, s * 11.5 - 5.5, -11.5 + Math.min(0, sy), 11.0, 10.5, 2.0);
    }, s * 11.5 - 5.5, -11.5, s * 11.5 + 5.5, -1, '#7c90a4', '#384654', '#121822', L);
  }

  ctx.save();
  ctx.translate(0, Math.abs(Math.sin(stride)) * -1.8);

  // Heavy weathered gunmetal fortress citadel torso
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-21.5, -56.0); ctx.lineTo(21.5, -56.0);
    ctx.lineTo(25.5, -45.0); ctx.lineTo(22.5, -12.0);
    ctx.lineTo(-22.5, -12.0); ctx.lineTo(-25.5, -45.0);
    ctx.closePath();
  }, -25.5, -56, 25.5, -12, '#c8d8e6', '#50687e', '#18222e', L, rim);

  // Twin automated shoulder autocannon / missile pods with twin dark barrels & laser emitters!
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 14.0, -62.5); ctx.lineTo(s * 24.5, -62.5);
      ctx.lineTo(s * 25.2, -51.5); ctx.lineTo(s * 13.5, -51.5);
      ctx.closePath();
    }, s * 13.5, -62.5, s * 25.2, -51.5, '#a2b6c6', '#46586a', '#16202a', L, rim);
    ctx.fillStyle = '#0c121a';
    ctx.fillRect(s * 17.5 - 2.6, -59.5, 2.0, 4.2);
    ctx.fillRect(s * 17.5 + 0.8, -59.5, 2.0, 4.2);
    const lCol = enraged ? '#ff3828' : '#ffb834';
    drawGlow(ctx, s * 19.2, -54.0, 5.8, lCol, 0.78);
    ctx.fillStyle = emissive(lCol, L);
    ctx.beginPath(); ctx.arc(s * 19.2, -54.0, 1.5, 0, Math.PI * 2); ctx.fill();
  }

  // TWIN GIGANTIC ANGLED COMPOSITE-TITANIUM SIEGE TOWER SHIELDS with battle scars & reactive hex grid!
  const gate = L.pose?.finale?.id==='convoy' ? L.pose.finale : null;
  const spread = gate ? (1-gate.charge)**2*9.32 + L.pose.attack*2.4 : attacking ? 4.8 : 0;
  if (gate) paintGateCore(ctx,gate);
  for (const s of [-1, 1]) {
    const innerX = s < 0 ? -1.8 - spread : 1.8 + spread;
    const outerX = s < 0 ? -29.2 - spread : 29.2 + spread;
    const minX = Math.min(innerX, outerX);
    const maxX = Math.max(innerX, outerX);
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(innerX, -46.5);
      ctx.lineTo(outerX + (s < 0 ? 3.5 : -3.5), -44.0);
      ctx.lineTo(outerX, -37.5);
      ctx.lineTo(outerX + (s < 0 ? 1.8 : -1.8), -8.5);
      ctx.lineTo(innerX + (s < 0 ? -5.0 : 5.0), -3.2);
      ctx.lineTo(innerX, -5.5);
      ctx.closePath();
    }, minX, -46.5, maxX, -3.2, '#e2eef8', '#688096', '#182432', L, rim);

    // Recessed armored blast rib bevels + reactive-armor cyan energy vents + bullet impact craters
    const cx = (innerX + outerX) * 0.5;
    ctx.strokeStyle = rgba('#0a121c', 0.68);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx, -43.0); ctx.lineTo(cx, -6.5);
    ctx.moveTo(minX + 3.5, -35.0); ctx.lineTo(maxX - 3.5, -35.0);
    ctx.moveTo(minX + 3.5, -15.5); ctx.lineTo(maxX - 3.5, -15.5);
    ctx.stroke();

    // Subtle bullet scar craters catching specular rim
    ctx.fillStyle = rgba('#091018', 0.72);
    ctx.beginPath();
    ctx.arc(cx + s * 4.0, -31.0, 1.5, 0, Math.PI * 2);
    ctx.arc(cx - s * 3.2, -19.5, 1.2, 0, Math.PI * 2);
    ctx.fill();

    // Weathered hazard chevron blast strip
    ctx.fillStyle = atmo('#ebb838', L, 0.38);
    ctx.fillRect(minX + 4.0, -27.5, maxX - minX - 8.0, 4.0);
    ctx.fillStyle = '#141c24';
    for (let k = 0; k < 3; k++) ctx.fillRect(minX + 5.6 + k * 5.2, -27.5, 2.0, 4.0);

    // Reactive-armor glowing cyan energy lock seam down inner shield edges!
    drawGlow(ctx, innerX, -25.0, 6.2, rim, 0.44);
    ctx.strokeStyle = emissive(rim, L);
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(innerX, -43.5); ctx.lineTo(innerX, -7.5); ctx.stroke();
    if (gate) paintGateHalf(ctx,gate,s,spread);
  }

  // Deeply recessed angular fortress bunker-helmet glaring over shield battlements
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-8.5, -63.0); ctx.lineTo(8.5, -63.0);
    ctx.lineTo(11.2, -55.0); ctx.lineTo(9.2, -46.0);
    ctx.lineTo(-9.2, -46.0); ctx.lineTo(-11.2, -55.0);
    ctx.closePath();
  }, -11.2, -63, 11.2, -46, '#c2d6e4', '#586e82', '#1a2632', L, rim);
  ctx.fillStyle = '#081018';
  ctx.fillRect(-7.8, -55.8, 15.6, 4.2);
  const opticC = enraged ? '#ff442c' : '#6ef4ff';
  drawGlow(ctx, 0, -53.8, 10.5, opticC, 0.78);
  ctx.fillStyle = emissive(opticC, L);
  ctx.fillRect(-6.0, -54.8, 4.5, 2.0);
  ctx.fillRect(1.5, -54.8, 4.5, 2.0);
  ctx.restore();
}

// Boss 10: Chaos Maker (Apex S+ Eldritch Cyberpunk Sovereign — dark cosmic battle-shroud, relic halo & void-claws!)
function drawBossChaosMaker(ctx, t, attacking, _enemy, L) {
  if (L.pose?.finale?.id==='citadel') {
    drawBossDominanceBase(ctx,t,'#ffc874',false,34,L);
    paintMorningStar(ctx,_enemy,L);
    return;
  }
  const pulse = 0.72 + 0.28 * Math.sin(t * 6.5);
  const solar = L.pose?.finale?.id==='eclipse' ? L.pose.finale : null;
  const rim = solar ? (solar.last ? '#ff7a42' : '#a5eaff') : '#d668ff';
  drawBossDominanceBase(ctx, t, '#b84cf2', true, 34, L);

  drawGlow(ctx, 0, -39, 44, solar ? rim : '#8c24eb', 0.42 * pulse);
  drawGlow(ctx, 0, -49, 22, '#e6b842', 0.28 * pulse);

  ctx.save();
  ctx.translate(0, Math.sin(t * 3.4) * 2.8);

  // Back orbiting 3D Chaos Obelisk Runes
  for (let i = 0; i < 4; i++) {
    const a = t * 2.3 + (i * Math.PI) / 2;
    if (Math.sin(a) < 0) {
      const rx = Math.cos(a) * 32.0;
      const ry = -33.0 + Math.sin(a) * 11.0;
      const col = i % 2 === 0 ? '#f0c444' : '#d262ff';
      drawGlow(ctx, rx, ry, 7.8, col, 0.48);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(rx, ry - 5.2); ctx.lineTo(rx + 2.8, ry); ctx.lineTo(rx, ry + 5.2); ctx.lineTo(rx - 2.8, ry);
      ctx.closePath(); ctx.fill();
    }
  }

  if (solar) paintSunCorona(ctx,L.pose);
  else {
    // LEVITATING FRACTURED OBSIDIAN & ANTIQUE-GOLD RELIC HALO BEHIND HEAD (NO cartoon paper-crown zigzag!)
    const haloLift = Math.sin(t * 4.5) * 1.2;
    ctx.save();
    ctx.translate(0, -52.5 + haloLift);
    // Broken outer dark-steel & gold sacred eclipse ring
    ctx.strokeStyle = rgba('#221034', 0.92);
    ctx.lineWidth = 4.2;
    ctx.beginPath(); ctx.arc(0, 0, 17.5, Math.PI * 0.96, Math.PI * 2.04); ctx.stroke();
    ctx.strokeStyle = emissive('#dfb038', L);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 17.5, Math.PI * 1.00, Math.PI * 1.40);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 17.5, Math.PI * 1.60, Math.PI * 2.00);
    ctx.stroke();
    // Asymmetric gothic blackened-obsidian & tarnished-gold relic thorns radiating off halo ring
    const thorns = [
      [-1.48, 12.0, 2.2], [-0.95, 10.5, 1.9], [-0.46, 13.5, 2.1],
      [0.0, 17.0, 2.6],
      [0.46, 13.5, 2.1], [0.95, 10.5, 1.9], [1.48, 12.0, 2.2],
    ];
    for (const [ang, len, hw] of thorns) {
      ctx.save();
      ctx.rotate(ang);
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(-hw, -15.2); ctx.lineTo(0, -15.2 - len); ctx.lineTo(hw, -15.2);
        ctx.lineTo(0, -12.6);
        ctx.closePath();
      }, -hw, -15.2 - len, hw, -12.6, '#f6e088', '#8a621c', '#180c24', L, '#f2ca58', { rimAlpha: 0.45 });
      ctx.restore();
    }
    ctx.restore();
  }

  // Layered Tattered Dark Cosmic Battle-Shroud (deep midnight obsidian-indigo rags, NOT bright purple dress!)
  const sway = Math.sin(t * 4.4) * 3.0;
  // Back trailing shredded shadow-cloth hem
  const backShroud = ctx.createLinearGradient(0, -54, 0, -4);
  backShroud.addColorStop(0.0, '#140822');
  backShroud.addColorStop(0.65, '#1e0c36');
  backShroud.addColorStop(1.0, rgba('#4e187c', 0.25));
  ctx.fillStyle = backShroud;
  ctx.beginPath();
  ctx.moveTo(-21.0, -46.0); ctx.lineTo(21.0, -46.0);
  ctx.lineTo(24.0 + sway * 0.8, -8.5); ctx.lineTo(15.5 + sway * 0.5, -17.5);
  ctx.lineTo(9.5 + sway * 0.4, -4.5); ctx.lineTo(1.5, -15.0);
  ctx.lineTo(-7.5 + sway * 0.4, -3.8); ctx.lineTo(-15.0 + sway * 0.5, -16.5);
  ctx.lineTo(-23.5 + sway * 0.8, -9.5);
  ctx.closePath();
  ctx.fill();

  // Sculpted Dark Obsidian-Ribbed Sovereign Battle Cuirass visible inside parted shroud!
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-14.5, -47.0); ctx.lineTo(14.5, -47.0);
    ctx.lineTo(11.2, -22.5); ctx.lineTo(0, -14.5); ctx.lineTo(-11.2, -22.5);
    ctx.closePath();
  }, -14.5, -47, 14.5, -14.5, '#462866', '#180b28', '#06020d', L, rim, { rimAlpha: 0.48 });

  // Tarnished antique-gold skeletal ribcage filigree curving across obsidian breastplate
  ctx.strokeStyle = atmo('#c69630', L, 0.36);
  ctx.lineWidth = 1.25;
  for (const ry of [-40.5, -34.5, -28.5]) {
    ctx.beginPath();
    ctx.moveTo(-10.5, ry); ctx.quadraticCurveTo(-5.5, ry + 2.6, -2.5, ry + 1.0);
    ctx.moveTo(10.5, ry); ctx.quadraticCurveTo(5.5, ry + 2.6, 2.5, ry + 1.0);
    ctx.stroke();
  }

  // Parted draped outer midnight-velvet shroud lapels with frayed violet-gold trim
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 7.5, -49.5); ctx.lineTo(s * 18.5, -46.5);
      ctx.lineTo(s * 20.5 + sway * 0.4, -12.5);
      ctx.lineTo(s * 13.0 + sway * 0.3, -18.5);
      ctx.lineTo(s * 9.5 + sway * 0.2, -9.5);
      ctx.lineTo(s * 7.5, -28.0);
      ctx.closePath();
    }, s * 7, -49.5, s * 21, -9.5, '#341654', '#160828', '#06020e', L, rim, { rimAlpha: 0.42 });
  }

  if (solar) paintSunCore(ctx,L.pose);
  else {
    // Blazing golden-violet sternum void-singularity aperture
    drawGlow(ctx, 0, -33.5, 13.5, '#f4c842', 0.68);
    ctx.fillStyle = '#080212';
    ctx.beginPath();
    ctx.moveTo(0, -40.5); ctx.lineTo(6.0, -33.5); ctx.lineTo(0, -26.5); ctx.lineTo(-6.0, -33.5); ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffdf64';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, -33.5, 2.0, 0, Math.PI * 2); ctx.fill();
  }

  // Curved Layered Obsidian & Tarnished-Gold Cathedral Shoulder Mantle + Gauntleted Void-Claw Arms!
  for (const s of [-1, 1]) {
    // Articulated gauntleted arms extending from beneath curved mantle
    const solarLift = solar?.last ? 6.4 + solar.charge*4.31 : 0;
    const castY = -20.0 - solarLift + (attacking ? Math.sin(t * 10 + s) * 5.0 : Math.sin(t * 3.8 + s) * 2.2);
    const elX = s * 23.0, elY = -33.5 + (attacking ? Math.sin(t * 10 + s) * 2.0 : 0);
    const wrX = s * (25.5+solarLift*.42), wrY = castY;
    shadeLimb(ctx, s * 15.5, -42.0, elX, elY, 3.6, 2.6, '#3c1e58', '#0c0416', L, rim);
    shadeLimb(ctx, elX, elY, wrX, wrY, 2.6, 2.0, '#c69838', '#2a1608', L, '#f6d468');
    // Armored gauntleted wrist plate + elongated obsidian/gold conjuring void-claws!
    if (solar) paintSunWrist(ctx,L.pose,wrX,wrY);
    else drawGlow(ctx, wrX, wrY + 2.5, 9.0, '#d258ff', 0.64);
    for (let c = -1; c <= 1; c++) {
      ctx.strokeStyle = c === 0 ? '#fff098' : '#d6a43c';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(wrX + c * 1.4, wrY);
      ctx.quadraticCurveTo(wrX + s * 1.8 + c * 2.0, wrY + 4.2, wrX + c * 2.6, wrY + 7.4 - Math.abs(c) * 1.2);
      ctx.stroke();
    }

    // Curved multi-layered dark-obsidian pauldron with antique gold filigree rim (NO flat yellow triangles!)
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 8.5, -49.5);
      ctx.quadraticCurveTo(s * 19.5, -54.5, s * 26.8, -46.5);
      ctx.lineTo(s * 24.5, -36.0);
      ctx.quadraticCurveTo(s * 17.5, -38.5, s * 10.5, -40.5);
      ctx.closePath();
    }, s * 8.5, -54.5, s * 27, -36, '#522878', '#1c0b30', '#070210', L, '#e8ba44', { rimAlpha: 0.72 });
    // Second lower overlapping antique-gold trim lamellar scale
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 13.5, -42.5); ctx.quadraticCurveTo(s * 21.5, -44.5, s * 25.8, -39.0);
      ctx.lineTo(s * 23.2, -33.5); ctx.quadraticCurveTo(s * 17.8, -36.5, s * 12.8, -37.2);
      ctx.closePath();
    }, s * 12.8, -44.5, s * 26, -33.5, '#f2d068', '#986a1c', '#2a1806', L, '#fff29c', { rimAlpha: 0.55 });
  }

  // Deep Shadowed Tattered Cosmic Hood housing a gaunt blackened Void-Skull + 5 pinpoint occult eyes!
  const hy = -51.0;
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(0, hy - 13.0);
    ctx.bezierCurveTo(10.5, hy - 11.5, 13.5, hy - 1.5, 10.5, hy + 8.5);
    ctx.lineTo(0, hy + 10.2);
    ctx.lineTo(-10.5, hy + 8.5);
    ctx.bezierCurveTo(-13.5, hy - 1.5, -10.5, hy - 11.5, 0, hy - 13.0);
    ctx.closePath();
  }, -13.5, hy - 13, 13.5, hy + 10.2, '#3a1a5c', '#140624', '#05010c', L, rim, { rimAlpha: 0.62 });
  ctx.fillStyle = '#04010a';
  ctx.beginPath(); ctx.ellipse(0, hy, 7.6, 8.8, 0, 0, Math.PI * 2); ctx.fill();
  shadeSkull3D(ctx, 0, hy + 0.5, 6.0, 7.2, 0, '#441a66', '#160726', '#05010c', L, rim);
  if (solar) paintSunMask(ctx,L.pose,hy);
  else {
    for (const [ex, ey, er] of [
      [-3.0, hy - 0.4, 1.55], [3.0, hy - 0.4, 1.55],
      [0, hy - 3.6, 1.3],
      [-2.0, hy + 2.8, 1.05], [2.0, hy + 2.8, 1.05],
    ]) {
      const ec = attacking ? '#ffffff' : '#ffea58';
      drawGlow(ctx, ex, ey, er * 3.4, ec, 0.85);
      ctx.fillStyle = ec;
      ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Front orbiting 3D Chaos Obelisk Runes sweeping IN FRONT of battle-shroud!
  for (let i = 0; i < 4; i++) {
    const a = t * 2.3 + (i * Math.PI) / 2;
    if (Math.sin(a) >= 0) {
      const rx = Math.cos(a) * 32.0;
      const ry = -33.0 + Math.sin(a) * 11.0;
      const col = i % 2 === 0 ? '#f6cc44' : '#de6eff';
      drawGlow(ctx, rx, ry, 10.2, col, 0.78);
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(rx, ry - 6.4); ctx.lineTo(rx + 3.6, ry); ctx.lineTo(rx, ry + 6.4); ctx.lineTo(rx - 3.6, ry);
        ctx.closePath();
      }, rx - 3.6, ry - 6.4, rx + 3.6, ry + 6.4, '#ffffff', col, '#280a44', L, '#ffffff');
    }
  }
  ctx.restore();
}

// Boss 11: Mutant Wasp Queen (AIRBORNE Biomechanical Cyber-Hornet Empress — curved veined wings & organic segmented carapace!)
function drawBossWaspQueen(ctx, t, attacking, enemy, L) {
  if (L.pose?.finale?.id==='airlift') {
    paintBroodship(ctx,enemy,L);
    return;
  }
  if (paintQueen(ctx,enemy,L)) return;
  const enraged = enemy?.enraged === true;
  const rim = enraged ? '#ff443c' : '#f2c842';
  const venomCol = attacking ? '#d8ff38' : '#8cf032';

  ctx.save();
  ctx.translate(0, -24);

  // 4 GRACEFUL CURVED ORGANIC VEINED IRIDESCENT HORNET WINGS (curved bezier contour + wing cells — ZERO triangles!)
  for (const s of [-1, 1]) {
    for (const [wy, scaleW, phase, angBase] of [[-12.0, 1.06, 0, 0.14], [-1.0, 0.78, 0.65, 0.42]]) {
      ctx.save();
      ctx.rotate(s * (angBase + Math.sin(t * 28 + phase) * 0.22));
      const wg = ctx.createLinearGradient(0, wy, s * 44 * scaleW, wy - 5);
      wg.addColorStop(0.0, rgba('#d8fbff', 0.62));
      wg.addColorStop(0.35, rgba('#4ad4f4', 0.28));
      wg.addColorStop(0.72, rgba('#b86eff', 0.22));
      wg.addColorStop(1.0, rgba('#6ef8e4', 0.12));
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.moveTo(s * 5.0, wy);
      ctx.bezierCurveTo(s * 18.0 * scaleW, wy - 12.5 * scaleW, s * 36.0 * scaleW, wy - 11.5 * scaleW, s * 43.0 * scaleW, wy - 2.5 * scaleW);
      ctx.bezierCurveTo(s * 41.0 * scaleW, wy + 5.8 * scaleW, s * 25.0 * scaleW, wy + 8.5 * scaleW, s * 14.0 * scaleW, wy + 4.8 * scaleW);
      ctx.quadraticCurveTo(s * 8.5 * scaleW, wy + 3.2 * scaleW, s * 5.0, wy);
      ctx.closePath();
      ctx.fill();
      // Leading costal chitin spar + glowing iridescent membrane edge
      ctx.strokeStyle = rgba(emissive('#9ef6ff', L), 0.78);
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.strokeStyle = rgba('#222e3c', 0.65);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(s * 5.2, wy);
      ctx.quadraticCurveTo(s * 22.0 * scaleW, wy - 10.2 * scaleW, s * 38.0 * scaleW, wy - 6.2 * scaleW);
      ctx.stroke();
      // Delicate organic branching insect wing-vein cells!
      ctx.strokeStyle = rgba('#ccf8ff', 0.44);
      ctx.lineWidth = 0.68;
      ctx.beginPath();
      ctx.moveTo(s * 8.0 * scaleW, wy + 0.5);
      ctx.quadraticCurveTo(s * 22.0 * scaleW, wy - 2.5 * scaleW, s * 38.0 * scaleW, wy - 1.5 * scaleW);
      ctx.moveTo(s * 17.5 * scaleW, wy - 1.5 * scaleW); ctx.lineTo(s * 26.5 * scaleW, wy - 7.8 * scaleW);
      ctx.moveTo(s * 22.0 * scaleW, wy - 1.5 * scaleW); ctx.lineTo(s * 32.5 * scaleW, wy + 4.5 * scaleW);
      ctx.moveTo(s * 13.5 * scaleW, wy + 1.0 * scaleW); ctx.lineTo(s * 23.0 * scaleW, wy + 5.8 * scaleW);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 4 Tucked Barbed Biomechanical Hornet Legs flanking thorax
  for (const s of [-1, 1]) {
    shadeLimb(ctx, s * 9.0, 2.0, s * 17.5, 7.0, 1.7, 1.1, '#586270', '#0e1118', L, rim);
    shadeLimb(ctx, s * 17.5, 7.0, s * 14.5, 16.5, 1.05, 0.55, '#8694a4', '#0e1118', L, rim);
  }

  // ORGANIC CURVED SEGMENTED HORNET GASTER / ABDOMEN (overlapping curved 3D tergite bands, ZERO flat hexagon!)
  const abdG = ctx.createRadialGradient(-4.5, -16.0, 2.5, 1.5, -10.5, 20);
  abdG.addColorStop(0.0, keyTint('#f2c844', L, 0.22));
  abdG.addColorStop(0.45, atmo('#9c5c10', L, 0.45));
  abdG.addColorStop(0.86, atmo('#281406', L, 0.54));
  abdG.addColorStop(1.0, atmo('#0c0708', L, 0.58));
  ctx.fillStyle = abdG;
  ctx.beginPath();
  ctx.moveTo(0, -28.0);
  ctx.bezierCurveTo(10.5, -26.5, 16.5, -17.0, 15.2, -5.5);
  ctx.bezierCurveTo(14.0, 1.0, 8.5, 4.2, 0, 4.5);
  ctx.bezierCurveTo(-8.5, 4.2, -14.0, 1.0, -15.2, -5.5);
  ctx.bezierCurveTo(-16.5, -17.0, -10.5, -26.5, 0, -28.0);
  ctx.closePath();
  ctx.fill();

  // Overlapping glossy blackened carbon-chitin tergite armor bands wrapping organically in 3D!
  for (const [cy, rw, h] of [[-21.2, 10.6, 3.6], [-13.5, 14.4, 4.2], [-5.2, 13.8, 3.8]]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(-rw, cy);
      ctx.quadraticCurveTo(0, cy + 4.8, rw, cy);
      ctx.lineTo(rw * 0.96, cy + h);
      ctx.quadraticCurveTo(0, cy + h + 4.8, -rw * 0.96, cy + h);
      ctx.closePath();
    }, -rw, cy, rw, cy + h + 4, '#3a4250', '#141820', '#06080d', L, rim, { rimAlpha: 0.36 });
  }

  // Pulsing glowing acid-venom sacs nested between segmented abdominal tergites!
  for (const s of [-1, 1]) {
    drawGlow(ctx, s * 10.2, -8.5, 5.4, venomCol, 0.66);
    ctx.fillStyle = emissive(venomCol, L);
    ctx.beginPath(); ctx.ellipse(s * 10.2, -8.5, 2.0, 1.4, s * 0.35, 0, Math.PI * 2); ctx.fill();
  }

  // Organic Jagged Crimson Empress Carapace Crest + Swept Curved Segmented Antennae (NO 3 flat paper-crown triangles!)
  for (const s of [-1, 1]) {
    // Sweeping segmented cyber-antennae arching outward
    ctx.strokeStyle = atmo('#485464', L, 0.44);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(s * 4.2, -23.0);
    ctx.quadraticCurveTo(s * 12.5, -35.5, s * 18.5, -31.5);
    ctx.stroke();
    ctx.fillStyle = emissive('#ff464e', L);
    ctx.beginPath(); ctx.arc(s * 18.5, -31.5, 1.2, 0, Math.PI * 2); ctx.fill();

    // Swept curved organic bio-chitin crimson crest horn integrated into rear dorsal carapace
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 3.0, -24.5);
      ctx.quadraticCurveTo(s * 9.5, -28.0, s * 13.5, -35.5);
      ctx.quadraticCurveTo(s * 12.5, -24.5, s * 7.8, -20.5);
      ctx.closePath();
    }, s * 3, -35.5, s * 13.5, -20.5, '#ff7272', enraged ? '#ea1c24' : '#a81426', '#30050c', L, '#ff9898');
  }
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-3.2, -24.5);
    ctx.quadraticCurveTo(0, -37.0, 0, -37.5);
    ctx.quadraticCurveTo(0, -37.0, 3.2, -24.5);
    ctx.quadraticCurveTo(0, -21.5, -3.2, -24.5);
    ctx.closePath();
  }, -3.2, -37.5, 3.2, -21.5, '#ff8e8e', enraged ? '#f02028' : '#b8182c', '#38050e', L, '#ffb0b0');

  // Muscular hunched dark-carbon thorax + Twin articulated under-slung venom-injector stinger lances!
  shadeOrb(ctx, 0, 7.2, 11.2, 8.2, 0, '#5a6474', '#222834', '#090c14', L, rim, 0.56);

  for (const s of [-1, 1]) {
    const recoil = attacking ? 3.5 : 0;
    drawGlow(ctx, s * 9.8, 22.0 + recoil, attacking ? 10.5 : 5.8, venomCol, attacking ? 0.90 : 0.52);
    // Dark armored syringe housing + razor translucent glowing venom needle
    shadePlate(ctx, () => {
      rRect(ctx, s * 9.8 - 2.6, 8.5, 5.2, 7.5, 1.4);
    }, s * 9.8 - 2.6, 8.5, s * 9.8 + 2.6, 16, '#8494a4', '#343e4c', '#10141c', L, rim);
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 9.8 - 2.0, 15.5); ctx.lineTo(s * 9.8 + 2.0, 15.5);
      ctx.lineTo(s * 9.8, 27.2 + recoil);
      ctx.closePath();
    }, s * 9.8 - 2, 15.5, s * 9.8 + 2, 27.5 + recoil, '#eeff8c', venomCol, '#143c0a', L, venomCol);
  }

  // Glossy curved multifaceted crimson compound predator eyes + curved serrated chitin mandibles!
  for (const s of [-1, 1]) {
    drawGlow(ctx, s * 6.4, 5.8, 8.2, '#ff2432', 0.76);
    shadeOrb(ctx, s * 6.4, 5.8, 4.4, 5.4, s * 0.28, '#ff7e80', '#c81626', '#38040b', L, '#ffa4a4', 0.62);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath(); ctx.ellipse(s * 6.4 - 1.2, 3.6, 1.4, 2.2, s * 0.3, 0, Math.PI * 2); ctx.fill();
    // Curved serrated chitin fang-mandibles snapping below head
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 5.0, 11.5);
      ctx.quadraticCurveTo(s * 7.8, 16.5, s * 2.2, 19.2);
      ctx.quadraticCurveTo(s * 3.8, 15.0, s * 2.0, 12.2);
      ctx.closePath();
    }, s * 2, 11.5, s * 8, 19.2, '#dde6f0', '#5a6a7a', '#141a24', L);
  }
  ctx.restore();
}

// =========================================================================
// LEGACY SPECIES PAINTERS (v2 GRITTY BIO-HORROR REALISM)
// =========================================================================

function drawRunner(ctx, t, attacking, _enemy, L) {
  const stride = t * 12.2;
  if (!L.reduced) {
    ctx.strokeStyle = rgba(emissive('#ff882c', L), 0.38 * (1 - L.fog * 0.3));
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-5.5, -22); ctx.lineTo(-5.5, -30);
    ctx.moveTo(5.5, -20); ctx.lineTo(5.5, -28);
    ctx.stroke();
  }
  drawHumanoidV2(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -2.2, lean: Math.sin(stride) * 1.9, attacking,
    skinHi: '#a4cc74', skinMid: '#628e3c', skinDark: '#243a18',
    coatHi: '#ec7c2c', coatMid: '#a63812', coatDark: '#3e1408',
    pantsHi: '#424c60', pantsDark: '#1a202e',
    vestAccent: '#ffda5c', rimColor: '#ff9032', reflectColor: '#ff6c20',
    cyberArmSide: 1, cyberLegSide: -1,
    headRx: 3.0, headRy: 3.5, shoulderW: 11.4, waistW: 6.0, torsoH: 10.2, armLen: 10.8, legH: 10.8,
    eyeColor: '#fff478', angry: true,
  }, L);
}

function drawSpitter(ctx, t, attacking, _enemy, L) {
  const stride = t * 5.0;
  drawHumanoidV2(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.4, lean: Math.sin(stride) * 1.0, attacking,
    skinHi: '#7ec660', skinMid: '#3d7c36', skinDark: '#163218',
    coatHi: '#3c6046', coatMid: '#1e3626', coatDark: '#0b1812',
    pantsHi: '#3a4a42', pantsDark: '#16201c',
    rimColor: '#98f844', reflectColor: '#7cf032', veinColor: '#b4ff4e',
    headRx: 3.5, headRy: 4.1, shoulderW: 14.2, waistW: 7.6, torsoH: 12.2, armLen: 12.2, legH: 12.2,
    eyeColor: '#dcff54', angry: true,
    propFrontFn: (ty) => {
      // Ruptured translucent corrosive acid pustule sac dripping toxic droplets!
      const glow = 0.84 + 0.16 * Math.sin(t * 9.5);
      drawGlow(ctx, 0, ty + 5.8, 9.0, '#96f832', 0.62 * glow);
      shadeOrb(ctx, 0, ty + 5.8, 4.4 * glow, 3.8 * glow, 0.12, '#e8ff86', '#82e628', '#1c440c', L, '#d8ff70', 0.78);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
      ctx.beginPath(); ctx.ellipse(-1.4, ty + 4.4, 1.1, 0.6, -0.4, 0, Math.PI * 2); ctx.fill();
    },
  }, L);
}

function drawShade(ctx, t, attacking, _enemy, L) {
  const floatY = Math.sin(t * 4.8) * 2.8;
  const glitchX = L.reduced ? 0 : Math.sin(t * 24) * 0.9;
  drawGroundBase(ctx, 9.2, 3.4, L, {
    lift: 3 + floatY, reflectColor: '#48f0ff', eyeReflectColor: '#ff52d8', reflectH: 13.0,
  });

  ctx.save();
  ctx.translate(Math.cos(t * 3.6) * 1.8, -3 + floatY);
  drawGlow(ctx, 0, -18, 17, '#42e8ff', 0.36);

  // Chromatic magenta glitch ghost offset behind tattered Netrunner wraith shroud!
  if (!L.reduced) {
    ctx.fillStyle = rgba('#ff40c8', 0.24);
    ctx.beginPath();
    ctx.moveTo(glitchX * 2.2, -33.5);
    ctx.lineTo(8.5 + glitchX * 2.2, -24.0);
    ctx.lineTo(10.2 + glitchX * 2.2, -6.0);
    ctx.lineTo(0 + glitchX * 2.2, -11.0);
    ctx.lineTo(-10.2 + glitchX * 2.2, -6.0);
    ctx.lineTo(-8.5 + glitchX * 2.2, -24.0);
    ctx.closePath();
    ctx.fill();
  }

  // Tall tattered hooded holographic cyber-wraith cloak shredding into vertical data-ribbons!
  const g = ctx.createLinearGradient(0, -34, 0, 2);
  g.addColorStop(0, rgba('#c8fcff', 0.92));
  g.addColorStop(0.42, rgba('#2a72a8', 0.78));
  g.addColorStop(0.82, rgba('#122446', 0.38));
  g.addColorStop(1, rgba('#0c1834', 0.04));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, -34.0);
  ctx.lineTo(5.8, -29.2);
  ctx.lineTo(9.4, -22.0);
  ctx.lineTo(10.6, -9.0);
  ctx.lineTo(7.4, 0.5);
  ctx.lineTo(4.2, -7.8);
  ctx.lineTo(1.2, 1.5);
  ctx.lineTo(-1.8, -8.5);
  ctx.lineTo(-5.8, 0.8);
  ctx.lineTo(-10.2, -9.5);
  ctx.lineTo(-9.4, -22.0);
  ctx.lineTo(-5.8, -29.2);
  ctx.closePath();
  ctx.fill();

  // Outstretched glitching skeletal hologram claw-arms reaching menacingly forward
  for (const s of [-1, 1]) {
    const sw = Math.sin(t * 7.2 + s * 1.5) * 2.4;
    shadeLimb(ctx, s * 7.8, -22.0, s * 11.8, -13.5 + sw, 1.6, 0.9, '#88f4ff', '#163658', L, '#9cf8ff');
    drawClawHand(ctx, s * 11.8, -13.0 + sw, s, attacking ? 4.2 : 3.0, '#c8fcff', true, L, '#58f2ff');
  }

  // Horizontal holographic glitch scanlines & data sparks
  ctx.strokeStyle = rgba('#a4faff', 0.56);
  ctx.lineWidth = 0.8;
  for (const gy of [-24, -17, -10]) {
    const gx = Math.sin(t * 17 + gy) * 2.4;
    ctx.beginPath(); ctx.moveTo(-8.0 + gx, gy); ctx.lineTo(8.0 + gx, gy); ctx.stroke();
  }

  // Deep shadowed pointed cyber-cowl housing a gaunt flickering holographic skull!
  ctx.fillStyle = rgba('#040814', 0.86);
  ctx.beginPath();
  ctx.moveTo(0, -32.2); ctx.lineTo(4.8, -26.4); ctx.lineTo(3.6, -19.2);
  ctx.lineTo(0, -17.4); ctx.lineTo(-3.6, -19.2); ctx.lineTo(-4.8, -26.4);
  ctx.closePath();
  ctx.fill();
  shadeSkull3D(ctx, 0, -24.5, 3.2, 3.9, 0, '#72e4ff', '#286c98', '#0a182c', L, '#a6fbff');
  drawBioFaceV2(ctx, 0, -24.5, 3.0, 3.6, {
    eyeColor: attacking ? '#ffffff' : '#9efaff', cyberEye: '#ff52d8', angry: true, biting: attacking,
  }, L);
  ctx.restore();
}

const PAINTERS = {
  // 18 Regular Zombies + mini_rusher
  walker: drawWalker,
  hyena: drawHyena,
  heavy: drawHeavy,
  twohead: drawTwoHead,
  crow: drawCrow,
  wasp: drawWasp,
  basketball: drawBasketball,
  tennis: drawTennis,
  antenna: drawAntenna,
  shield: drawShieldZombie,
  armored: drawArmored,
  bandage: drawBandage,
  flame: drawFlameZombie,
  lizard: drawLizard,
  frostbeast: drawFrostBeast,
  berserker: drawBerserker,
  splitter: drawSplitter,
  burrower: drawBurrower,
  mini_rusher: drawMiniRusher,

  // 11 Iconic Bosses
  boss_corpse_ball: drawBossCorpseBall,
  boss_glutton: drawBossGlutton,
  boss_abyssal: drawBossAbyssal,
  boss_troll: drawBossTroll,
  boss_harvester: drawBossHarvester,
  boss_elem_breaker: drawBossElemBreaker,
  boss_flame_overlord: drawBossFlameOverlord,
  boss_storm_vanguard: drawBossStormVanguard,
  boss_warden: drawBossWarden,
  boss_chaos_maker: drawBossChaosMaker,
  boss_wasp_queen: drawBossWaspQueen,

  // Legacy Species Aliases
  shambler: drawWalker,
  runner: drawRunner,
  brute: drawHeavy,
  spitter: drawSpitter,
  swarm: drawMiniRusher,
  boss: drawBossFlameOverlord,
  leaper: drawRunner,
  mender: drawBandage,
  shade: drawShade,
  banner: drawWalker,
  warden: drawShieldZombie,
  charge: drawFlameZombie,
  hush: drawShade,
};

// =========================================================================
// 2-TIER OFFSCREEN SPRITE CACHE, DISTANCE LOD & PRE-BAKED STATUS SPRITES
// =========================================================================

const BOSS_KINDS = new Set([
  'boss',
  'boss_corpse_ball',
  'boss_glutton',
  'boss_abyssal',
  'boss_troll',
  'boss_harvester',
  'boss_elem_breaker',
  'boss_flame_overlord',
  'boss_storm_vanguard',
  'boss_warden',
  'boss_chaos_maker',
  'boss_wasp_queen',
]);

const CANONICAL_KIND = Object.freeze({
  shambler: 'walker',
  banner: 'walker',
  brute: 'heavy',
  swarm: 'mini_rusher',
  leaper: 'runner',
  mender: 'bandage',
  warden: 'shield',
  charge: 'flame',
  hush: 'shade',
});

// Generous per-archetype logical padding around anchor (0, 0) + exact stride cycle frequency
const SPRITE_SPECS = Object.freeze({
  walker:      { padX: 24, padTop: 42, padBot: 10, freq: 5.0 },
  hyena:       { padX: 20, padTop: 30, padBot: 10, freq: 12.6 },
  heavy:       { padX: 28, padTop: 52, padBot: 10, freq: 3.4 },
  twohead:     { padX: 24, padTop: 48, padBot: 10, freq: 5.6 },
  crow:        { padX: 28, padTop: 32, padBot: 14, freq: 16.0 },
  wasp:        { padX: 26, padTop: 30, padBot: 18, freq: 36.0 },
  basketball:  { padX: 26, padTop: 52, padBot: 10, freq: 5.4 },
  tennis:      { padX: 32, padTop: 50, padBot: 10, freq: 6.2 },
  antenna:     { padX: 24, padTop: 60, padBot: 10, freq: 4.8 },
  shield:      { padX: 24, padTop: 44, padBot: 10, freq: 4.2 },
  armored:     { padX: 26, padTop: 46, padBot: 10, freq: 4.4 },
  bandage:     { padX: 26, padTop: 52, padBot: 22, freq: 4.6 },
  flame:       { padX: 26, padTop: 56, padBot: 10, freq: 5.6 },
  lizard:      { padX: 24, padTop: 40, padBot: 10, freq: 11.8 },
  frostbeast:  { padX: 28, padTop: 50, padBot: 10, freq: 2.9 },
  berserker:   { padX: 32, padTop: 52, padBot: 12, freq: 6.2 },
  splitter:    { padX: 24, padTop: 36, padBot: 10, freq: 6.4 },
  burrower:    { padX: 26, padTop: 46, padBot: 12, freq: 7.6 },
  mini_rusher: { padX: 16, padTop: 26, padBot: 8,  freq: 12.6 },
  runner:      { padX: 22, padTop: 38, padBot: 10, freq: 12.2 },
  spitter:     { padX: 24, padTop: 42, padBot: 10, freq: 5.0 },
  shade:       { padX: 24, padTop: 46, padBot: 12, freq: 4.8 },
});

const BOSS_FREQUENCIES = Object.freeze({
  boss_corpse_ball: 2.5, boss_glutton: 2.9, boss_abyssal: 3.4, boss_troll: 3.4,
  boss_harvester: 16, boss_elem_breaker: 4.2, boss_flame_overlord: 3.8,
  boss_storm_vanguard: 5.2, boss_warden: 2.6, boss_chaos_maker: 3.4, boss_wasp_queen: 28,
});
const DISTANT_POSES = 12;
const ENEMY_SPRITE_CACHE = new Map();
const MAX_SPRITE_CACHE = 360;
const FOG_BUCKET_VALS = [0.0, 0.36, 0.70];

let _lastFrameTime = -1;
let _frameEnemyCount = 0;
let _prevFrameEnemyCount = 0;

function trackFrameCrowd(time, opts) {
  if (time !== _lastFrameTime) {
    _prevFrameEnemyCount = _frameEnemyCount;
    _frameEnemyCount = 0;
    _lastFrameTime = time;
  }
  _frameEnemyCount += 1;
  if (typeof opts.crowded === 'boolean') return opts.crowded;
  const est = Number.isFinite(opts.enemyCount)
    ? opts.enemyCount
    : Math.max(_frameEnemyCount, _prevFrameEnemyCount);
  return est >= 18;
}

function getSpriteSpec(canonKind, sz) {
  return SPRITE_SPECS[canonKind] || {
    padX: Math.max(24, Math.ceil(sz.width * 0.95)),
    padTop: Math.max(44, Math.ceil(sz.height * 1.45)),
    padBot: 12,
    freq: 5.2,
  };
}

function setBoundedSprite(key, entry) {
  if (ENEMY_SPRITE_CACHE.size >= MAX_SPRITE_CACHE) {
    const oldest = ENEMY_SPRITE_CACHE.keys().next().value;
    if (oldest !== undefined) ENEMY_SPRITE_CACHE.delete(oldest);
  }
  ENEMY_SPRITE_CACHE.set(key, entry);
  return entry;
}

/**
 * Retrieves or lazily bakes a quantized stride-pose offscreen sprite for regular zombies.
 * Tier 2 (near foreground / elites): crisp 2.5× res, fogBucket 0.
 * Tier 1 (mid / far boulevard): 2.0× / 1.5× res with aerial fog baked directly in!
 */
function getCachedEnemySprite(kind, phase, attacking, variant, L, fogBucket, res, sz, air) {
  const canon = CANONICAL_KIND[kind] || kind;
  const key = `${canon}|${phase}|${attacking ? 1 : 0}|${variant}|f${fogBucket}|r${res}|m${L.reduced ? 1 : 0}|${L.rimColor}|${L.fogColor}|${L.keyLight}`;
  const hit = ENEMY_SPRITE_CACHE.get(key);
  if (hit !== undefined) return hit;

  const spec = getSpriteSpec(canon, sz);
  const logicalW = spec.padX * 2;
  const logicalH = spec.padTop + spec.padBot;
  const surf = createOffscreenSurface(logicalW * res, logicalH * res);
  if (!surf) return null;

  const { canvas, ctx: octx } = surf;
  let freq = spec.freq;
  if (canon === 'berserker' && variant === 'rage') freq = 11.8;
  else if (canon === 'burrower' && variant === 'burrow') freq = 3.8 * Math.PI * 2;
  const sampleT = (phase / DISTANT_POSES) * ((Math.PI * 2) / freq);

  const fogVal = FOG_BUCKET_VALS[fogBucket] ?? 0;
  const bakeRig = {
    fog: fogVal,
    depth: 1 - fogVal,
    fogColor: L.fogColor,
    rimColor: L.rimColor,
    keyLight: L.keyLight,
    scale: 1,
    reduced: L.reduced,
    time: sampleT,
    wetDetail: 0,
    skipGroundBase: true,
    groundMeta: null,
    groundOffsetY: 0,
  };
  const sampleEnemy = {
    kind: canon,
    attacking,
    enraged: variant === 'rage',
    invulnTimer: variant === 'rage' ? 1 : 0,
    burrowed: variant === 'burrow',
  };

  octx.save();
  octx.imageSmoothingEnabled = true;
  octx.translate(spec.padX * res, spec.padTop * res);
  octx.scale(res, res);
  PAINTERS[canon](octx, sampleT, attacking, sampleEnemy, bakeRig);

  // Bake subtle aerial-perspective haze veil directly into mid/far LOD frames (zero runtime gradients!)
  if (fogVal > 0.12 && !air) {
    const mistR = Math.max(sz.width * 0.72, 15);
    const mist = octx.createRadialGradient(0, -sz.height * 0.24, 2, 0, -sz.height * 0.24, mistR);
    mist.addColorStop(0, rgba(L.fogColor, fogVal * 0.28));
    mist.addColorStop(0.6, rgba(L.fogColor, fogVal * 0.13));
    mist.addColorStop(1, rgba(L.fogColor, 0));
    octx.fillStyle = mist;
    octx.beginPath();
    octx.ellipse(0, -sz.height * 0.20, mistR, sz.height * 0.50, 0, 0, Math.PI * 2);
    octx.fill();
  }
  octx.restore();

  return setBoundedSprite(key, {
    canvas,
    padX: spec.padX,
    padTop: spec.padTop,
    logicalW,
    logicalH,
    groundMeta: bakeRig.groundMeta,
  });
}

/** Fast grounded contact shadow + selective Distance-LOD wet reflection for cached sprites. */
function drawCachedGroundShadow(ctx, meta, L) {
  if (!meta) return;
  const { rx, ry, lift = 0, reflectColor, eyeReflectColor, reflectH = ry * 2.8 } = meta;
  const fogFade = 1 - L.fog * 0.48;
  const effRx = Math.max(3.2, rx - lift * 0.16);
  const effRy = Math.max(1.6, ry - lift * 0.06);
  const liftAtten = lift > 0 ? Math.max(0.28, 1 - lift * 0.055) : 1;

  // Selective wet-asphalt reflection ONLY on foreground uncrowded units (wetDetail >= 1)
  if (L.wetDetail >= 1 && L.fog < 0.85) {
    const reflAlpha = (0.44 - L.fog * 0.28) * liftAtten;
    if (reflAlpha > 0.028) {
      ctx.fillStyle = rgba('#03060d', reflAlpha * 0.76);
      ctx.beginPath();
      ctx.ellipse(0, reflectH * 0.44, effRx * 0.86, Math.max(2.2, reflectH * 0.48), 0, 0, Math.PI * 2);
      ctx.fill();

      drawWetStreak(
        ctx,
        0,
        0.4,
        Math.max(5.0, effRx * 1.20),
        Math.max(6.2, reflectH * 1.08),
        emissive(reflectColor || L.rimColor, L),
        reflAlpha * 0.78,
        L.time,
        L.reduced
      );

      if (L.wetDetail >= 2 && eyeReflectColor) {
        drawWetStreak(
          ctx,
          0,
          1.2,
          Math.max(2.6, effRx * 0.54),
          Math.max(7.0, reflectH * 1.24),
          emissive(eyeReflectColor, L),
          reflAlpha * 0.84,
          L.time + 1.3,
          L.reduced
        );
      }
    }
  }

  // Hardware-blitted soft elliptical contact AO (zero gradients!)
  const shadowSprite = getContactShadowSprite();
  if (shadowSprite) {
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * clamp01(fogFade * liftAtten);
    const sw = effRx * 2.62;
    const sh = effRy * 2.48;
    ctx.drawImage(shadowSprite, -sw * 0.5, -0.8 - sh * 0.5, sw, sh);
    ctx.globalAlpha = prevAlpha;
  } else {
    ctx.fillStyle = rgba('#02040a', 0.62 * fogFade * liftAtten);
    ctx.beginPath();
    ctx.ellipse(0, -0.8, effRx * 1.05, effRy * 0.95, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

let AIR_BADGE_SPRITE = null;
let AIR_BADGE_TRIED = false;

function getAirBadgeSprite() {
  if (AIR_BADGE_TRIED) return AIR_BADGE_SPRITE;
  AIR_BADGE_TRIED = true;
  const surf = createOffscreenSurface(36, 36);
  if (!surf) return null;
  const { ctx, canvas } = surf;
  ctx.save();
  ctx.translate(18, 18);
  ctx.scale(2, 2);
  drawGlow(ctx, 0, 0, 7.6, '#38e8ff', 0.42);
  ctx.fillStyle = 'rgba(6, 16, 28, 0.88)';
  ctx.beginPath();
  ctx.arc(0, 0, 4.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(92, 242, 255, 0.88)';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.fillStyle = '#dcfbff';
  ctx.beginPath();
  ctx.moveTo(-2.8, 1.4);
  ctx.quadraticCurveTo(-0.8, -2.6, 2.9, -1.7);
  ctx.quadraticCurveTo(0.8, 0.2, 1.8, 1.5);
  ctx.quadraticCurveTo(-0.5, 0.7, -2.8, 1.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  AIR_BADGE_SPRITE = canvas;
  return AIR_BADGE_SPRITE;
}

const BURN_OVERLAY_SPRITES = [null, null, null, null];
let BURN_OVERLAY_TRIED = false;

/** Pre-bakes 4 animated organic turbulent flame-ribbon overlay frames (replaces 5 linear gradients/enemy/frame). */
function getBurnOverlaySprite(phase) {
  if (!BURN_OVERLAY_TRIED) {
    BURN_OVERLAY_TRIED = true;
    const tongues = [
      [-0.62, 0.28, 0.72],
      [-0.28, -0.05, 0.94],
      [0.04, 0.14, 1.06],
      [0.34, -0.10, 0.88],
      [0.64, 0.24, 0.70],
    ];
    const rx = 14;
    const ry = 16;
    for (let p = 0; p < 4; p++) {
      const surf = createOffscreenSurface(88, 116);
      if (!surf) break;
      const { ctx, canvas } = surf;
      const t = (p / 4) * ((Math.PI * 2) / 16);
      ctx.save();
      ctx.translate(44, 76); // logical anchor (22, 38) at 2× res
      ctx.scale(2, 2);

      // Baked warm magma heat-bloom halo (avoids extra per-frame 'lighter' composite switch!)
      drawGlow(ctx, 0, 1, 20.5, '#ff5410', 0.44);

      // Subtle dark backlit smoke wisps rising above flames
      ctx.fillStyle = 'rgba(18, 12, 18, 0.34)';
      for (let s = 0; s < 3; s++) {
        const sy = -ry * 0.65 - ((p * 4.2 + s * 5.2) % 15);
        const sx = (s - 1) * rx * 0.45 + Math.sin(t * 16 + s * 2.1) * 2.4;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5 Staggered turbulent asymmetrical flame ribbons with multi-stop magma gradient
      for (let k = 0; k < tongues.length; k++) {
        const [uX, uY, hMul] = tongues[k];
        const fx = uX * rx;
        const ang = (p / 4) * Math.PI * 2 + k * 1.9;
        const sway1 = Math.sin(ang) * 2.5;
        const sway2 = Math.cos(ang * 1.0 + k * 0.8) * 1.9;
        const fh = Math.max(10.5, ry * 0.76 * hMul) * (0.88 + 0.18 * Math.sin(ang + 0.7));
        const fw = Math.max(2.6, rx * 0.24 * hMul);
        const baseFy = uY * ry + 4.0;

        const fg = ctx.createLinearGradient(fx, baseFy - fh, fx, baseFy + 1.5);
        fg.addColorStop(0.00, 'rgba(200, 20, 8, 0.18)');
        fg.addColorStop(0.32, 'rgba(255, 66, 12, 0.92)');
        fg.addColorStop(0.72, 'rgba(255, 170, 36, 0.96)');
        fg.addColorStop(1.00, 'rgba(255, 248, 168, 0.98)');

        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(fx - fw, baseFy);
        ctx.bezierCurveTo(fx - fw * 1.15 + sway1, baseFy - fh * 0.44, fx + sway2, baseFy - fh * 0.80, fx + sway1 * 0.85, baseFy - fh);
        ctx.bezierCurveTo(fx + fw * 0.9 + sway2, baseFy - fh * 0.56, fx + fw * 1.05 - sway1 * 0.35, baseFy - fh * 0.20, fx + fw, baseFy);
        ctx.closePath();
        ctx.fill();

        // White-hot inner flame core tongue
        ctx.fillStyle = 'rgba(255, 247, 180, 0.84)';
        ctx.beginPath();
        ctx.moveTo(fx - fw * 0.45, baseFy - 0.5);
        ctx.quadraticCurveTo(fx + sway1 * 0.4, baseFy - fh * 0.58, fx + sway1 * 0.35, baseFy - fh * 0.52);
        ctx.quadraticCurveTo(fx + fw * 0.45, baseFy - fh * 0.2, fx + fw * 0.45, baseFy - 0.5);
        ctx.closePath();
        ctx.fill();

        // Hot rising ember spark
        const emberY = -ry * 0.35 - (((p * 6.5 + k * 4.9) % 24));
        const emberX = fx + sway1 * 1.25;
        drawGlow(ctx, emberX, emberY, 3.0, '#ffbe34', 0.76);
        ctx.fillStyle = 'rgba(255, 248, 184, 0.95)';
        ctx.beginPath();
        ctx.arc(emberX, emberY, 0.95, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      BURN_OVERLAY_SPRITES[p] = canvas;
    }
  }
  return BURN_OVERLAY_SPRITES[phase & 3];
}

let FREEZE_OVERLAY_SPRITE = null;
let FREEZE_OVERLAY_TRIED = false;

/** Pre-bakes the jagged translucent 3D glacier crystal encasement prism (zero per-frame gradients). */
function getFreezeOverlaySprite() {
  if (FREEZE_OVERLAY_TRIED) return FREEZE_OVERLAY_SPRITE;
  FREEZE_OVERLAY_TRIED = true;
  const surf = createOffscreenSurface(88, 96);
  if (!surf) return null;
  const { ctx, canvas } = surf;
  const cw = 32;
  const ch = 36;
  const left = -cw / 2;
  const top = -ch;

  ctx.save();
  ctx.translate(44, 84); // logical anchor (22, 42) at 2× res
  ctx.scale(2, 2);

  // Baked sub-zero cryo glow halo behind crystal prism
  drawGlow(ctx, 0, -ch * 0.50, 21.0, '#58e4ff', 0.34);

  const iceGrad = ctx.createLinearGradient(left, top, left + cw, 0);
  iceGrad.addColorStop(0.00, 'rgba(236, 255, 255, 0.68)');
  iceGrad.addColorStop(0.38, 'rgba(116, 224, 255, 0.46)');
  iceGrad.addColorStop(0.78, 'rgba(36, 136, 200, 0.52)');
  iceGrad.addColorStop(1.00, 'rgba(16, 64, 118, 0.62)');

  ctx.beginPath();
  ctx.moveTo(-cw * 0.22, top - 2.5);
  ctx.lineTo(cw * 0.16, top + 1.5);
  ctx.lineTo(cw * 0.48, top + ch * 0.16);
  ctx.lineTo(cw * 0.52, -ch * 0.24);
  ctx.lineTo(cw * 0.42, 0.5);
  ctx.lineTo(-cw * 0.44, 0.5);
  ctx.lineTo(-cw * 0.52, -ch * 0.32);
  ctx.lineTo(-cw * 0.46, top + ch * 0.18);
  ctx.closePath();
  ctx.fillStyle = iceGrad;
  ctx.fill();

  // Diagonal specular refraction facet
  ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.beginPath();
  ctx.moveTo(-cw * 0.42, top + ch * 0.20);
  ctx.lineTo(-cw * 0.20, top - 1.5);
  ctx.lineTo(cw * 0.14, top + ch * 0.38);
  ctx.lineTo(-cw * 0.36, top + ch * 0.52);
  ctx.closePath();
  ctx.fill();

  // Sharp glistening glacier prism outline & internal fracture network
  ctx.strokeStyle = 'rgba(228, 254, 255, 0.90)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(cw * 0.32, top + ch * 0.22);
  ctx.lineTo(cw * 0.04, top + ch * 0.48);
  ctx.lineTo(cw * 0.24, top + ch * 0.72);
  ctx.moveTo(cw * 0.04, top + ch * 0.48);
  ctx.lineTo(-cw * 0.26, top + ch * 0.64);
  ctx.stroke();
  ctx.restore();

  FREEZE_OVERLAY_SPRITE = canvas;
  return FREEZE_OVERLAY_SPRITE;
}

let FROSTBITE_OVERLAY_SPRITE = null;
let FROSTBITE_OVERLAY_TRIED = false;

/** Pre-bakes the 4 protruding razor frostbite crystal shards + cryo halo (zero per-frame rotate loops). */
function getFrostbiteOverlaySprite() {
  if (FROSTBITE_OVERLAY_TRIED) return FROSTBITE_OVERLAY_SPRITE;
  FROSTBITE_OVERLAY_TRIED = true;
  const surf = createOffscreenSurface(80, 72);
  if (!surf) return null;
  const { ctx, canvas } = surf;
  const rx = 14;
  const ry = 16;

  ctx.save();
  ctx.translate(40, 36); // logical anchor (20, 18) at 2× res
  ctx.scale(2, 2);
  drawGlow(ctx, 0, 0, 15.0, '#72f0ff', 0.26);
  for (const [sx, sy, ang, h] of [
    [-rx * 0.78, -ry * 0.25, -0.7, 6.2],
    [rx * 0.78, -ry * 0.25, 0.7, 6.2],
    [-rx * 0.55, ry * 0.22, -1.1, 4.8],
    [rx * 0.55, ry * 0.22, 1.1, 4.8],
  ]) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(206, 250, 255, 0.88)';
    ctx.beginPath();
    ctx.moveTo(-1.8, 1.5);
    ctx.lineTo(0, -h);
    ctx.lineTo(1.8, 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 0.7;
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  FROSTBITE_OVERLAY_SPRITE = canvas;
  return FROSTBITE_OVERLAY_SPRITE;
}

// =========================================================================
// AIR SHADOWS, AIRBORNE BADGE, TELEGRAPH AURA, ELITE CROWN, HIT-SHIELD & STATUS OVERLAYS
// =========================================================================

/**
 * Ground-projected elliptical shadow + wet reflection drawn far beneath flying enemies.
 * Drawn on the ground plane before flying bodies so ground skills visibly pass underneath!
 */
export function drawAirShadow(ctx, enemy, x, y, options = {}) {
  if (!ctx || !enemy || !isAirEnemy(enemy)) return;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const sc = Number.isFinite(options.scale) && options.scale > 0 ? options.scale : 1;
  const sz = enemySize(enemy);
  const rx = Math.max(7, sz.width * 0.36) * sc;
  const ry = Math.max(3.0, sz.width * 0.13) * sc;
  const time = Number.isFinite(options.time) ? options.time : 0;
  const pulse = options.reducedMotion ? 1 : (0.91 + 0.09 * Math.sin(time * 4.5 + seedFrom(enemy)));
  const fog = clamp01(options.fog ?? 0);

  if (!isRichCtx(ctx)) {
    ctx.fillStyle = 'rgba(8, 12, 16, 0.45)';
    ctx.fillRect?.(Math.round(x - rx), Math.round(y - ry), Math.round(rx * 2), Math.round(ry * 2));
    return;
  }

  const fade = 1 - fog * 0.45;
  const rimCol = options.rimColor || '#58e8ff';
  const isBoss = Boolean(enemy.isBoss || BOSS_KINDS.has(enemy.kind));
  const crowded = Boolean(options.crowded) || _prevFrameEnemyCount >= 18 || _frameEnemyCount >= 18;
  ctx.save();

  // Faint wet-asphalt reflection glint ONLY on foreground / boss hovering units
  if (!options.reducedMotion && fog < 0.78 && (isBoss || (sc >= 0.68 && !crowded))) {
    drawWetStreak(ctx, x, y, rx * 0.95, ry * 2.6, rimCol, 0.20 * fade, time, false);
  }

  const shadowSprite = canBlitCache(ctx) ? getContactShadowSprite() : null;
  if (shadowSprite) {
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * clamp01(0.76 * fade);
    const sw = rx * 2.55 * pulse;
    const sh = ry * 2.55 * pulse;
    ctx.drawImage(shadowSprite, x - sw * 0.5, y - 1 - sh * 0.5, sw, sh);
    ctx.globalAlpha = prevAlpha;
  } else {
    const sg = ctx.createRadialGradient(x, y - 1, rx * 0.15, x, y - 1, rx * 1.25 * pulse);
    sg.addColorStop(0, rgba('#03060f', 0.62 * fade));
    sg.addColorStop(0.62, rgba('#040914', 0.30 * fade));
    sg.addColorStop(1, 'rgba(3, 6, 15, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.ellipse(x, y - 1, rx * 1.25 * pulse, ry * 1.25 * pulse, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = rgba(rimCol, 0.40 * fade);
  ctx.lineWidth = Math.max(0.75, 1.0 * sc);
  ctx.setLineDash?.([3 * sc, 2.6 * sc]);
  ctx.beginPath();
  ctx.ellipse(x, y - 1, rx * pulse, ry * pulse, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash?.([]);
  ctx.restore();
}

/** Sleek cyberpunk holo-telemetry airborne wing badge positioned cleanly off the wingtip. */
function drawAirWingBadge(ctx, cx, cy, L) {
  const sprite = canBlitCache(ctx) ? getAirBadgeSprite() : null;
  if (sprite) {
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * clamp01(1 - L.fog * 0.3);
    ctx.drawImage(sprite, cx - 9, cy - 9, 18, 18);
    ctx.globalAlpha = prevAlpha;
    return;
  }
  ctx.save();
  ctx.translate(cx, cy);
  drawGlow(ctx, 0, 0, 7.6, '#38e8ff', 0.40 * (1 - L.fog * 0.3));
  ctx.fillStyle = 'rgba(6, 16, 28, 0.88)';
  ctx.beginPath();
  ctx.arc(0, 0, 4.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba('#5cf2ff', 0.88);
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.fillStyle = '#dcfbff';
  ctx.beginPath();
  ctx.moveTo(-2.8, 1.4);
  ctx.quadraticCurveTo(-0.8, -2.6, 2.9, -1.7);
  ctx.quadraticCurveTo(0.8, 0.2, 1.8, 1.5);
  ctx.quadraticCurveTo(-0.5, 0.7, -2.8, 1.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Unmistakable pulsing crimson/amber threat aura & converging countdown danger ring
 * rendered on the street plane around winding-up enemies / bosses (`enemy.telegraphTimer > 0`).
 */
function drawTelegraphGroundRing(ctx, enemy, sz, t, L) {
  const rem = Number.isFinite(enemy?.telegraphTimer) ? enemy.telegraphTimer : 0;
  if (!(rem > 0)) return;
  const dur = Math.max(
    rem,
    Number.isFinite(enemy.telegraphDuration) && enemy.telegraphDuration > 0
      ? enemy.telegraphDuration
      : (Number.isFinite(enemy.telegraphMax) && enemy.telegraphMax > 0 ? enemy.telegraphMax : 0.75)
  );
  const progress = clamp01(1 - rem / dur);
  const pulse = L.reduced ? 0.86 : (0.64 + 0.36 * Math.sin(t * 28));
  const fade = 1 - L.fog * 0.22;
  const isBoss = Boolean(enemy.isBoss || BOSS_KINDS.has(enemy.kind));
  const rx = Math.max(16, sz.width * (isBoss ? 0.84 : 0.90));
  const ry = Math.max(6.2, rx * 0.34);

  ctx.save();
  // Pulsing crimson-amber threat ground glow
  drawGlow(ctx, 0, -2, rx * 1.28, '#ff2a1c', (0.34 + 0.34 * progress) * pulse * fade);

  // Outer danger zone wash + segmented hazard border
  ctx.fillStyle = rgba('#ff2018', (0.14 + 0.16 * progress) * fade);
  ctx.beginPath();
  ctx.ellipse(0, -2, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = rgba('#ff4228', (0.76 + 0.24 * pulse) * fade);
  ctx.lineWidth = isBoss ? 2.1 : 1.55;
  ctx.setLineDash?.([5, 3]);
  ctx.stroke();
  ctx.setLineDash?.([]);

  // Converging bright amber-gold countdown ring tightening inward as telegraph nears strike!
  const converge = 0.28 + (1 - progress) * 0.94;
  ctx.strokeStyle = rgba('#ffcc38', (0.84 + 0.16 * pulse) * fade);
  ctx.lineWidth = isBoss ? 2.4 : 1.75;
  ctx.beginPath();
  ctx.ellipse(0, -2, rx * converge, ry * converge, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Four cardinal target-lock inward chevron ticks
  const tickIn = Math.max(3.5, rx * 0.22);
  ctx.strokeStyle = rgba('#ffe470', (0.72 + 0.28 * pulse) * fade);
  ctx.lineWidth = isBoss ? 1.6 : 1.15;
  ctx.beginPath();
  ctx.moveTo(-rx - 2.5, -2); ctx.lineTo(-rx + tickIn, -2);
  ctx.moveTo(rx + 2.5, -2); ctx.lineTo(rx - tickIn, -2);
  ctx.moveTo(0, -2 - ry - 2.0); ctx.lineTo(0, -2 - ry + tickIn * 0.42);
  ctx.moveTo(0, -2 + ry + 2.0); ctx.lineTo(0, -2 + ry - tickIn * 0.42);
  ctx.stroke();
  ctx.restore();
}

/** High-contrast pulsing overhead threat beacon floating above a winding-up enemy/boss. */
function drawTelegraphBeacon(ctx, enemy, sz, t, L) {
  const rem = Number.isFinite(enemy?.telegraphTimer) ? enemy.telegraphTimer : 0;
  if (!(rem > 0)) return;
  const isBoss = Boolean(enemy.isBoss || BOSS_KINDS.has(enemy.kind));
  const pulse = L.reduced ? 0.92 : (0.68 + 0.32 * Math.sin(t * 30));
  const fade = 1 - L.fog * 0.20;
  const by = (enemy.burrowed ? -22 : -sz.height - (enemy.isElite && !isBoss ? 18 : 10))
    - (L.reduced ? 0 : Math.abs(Math.sin(t * 14)) * 2.2);
  const r = isBoss ? 7.6 : 5.4;

  ctx.save();
  drawGlow(ctx, 0, by, r * 2.6, '#ff3a1c', 0.70 * pulse * fade);
  ctx.fillStyle = rgba('#260408', 0.90 * fade);
  ctx.strokeStyle = rgba('#ffbe38', (0.86 + 0.14 * pulse) * fade);
  ctx.lineWidth = isBoss ? 1.7 : 1.3;
  ctx.beginPath();
  ctx.moveTo(0, by - r);
  ctx.lineTo(r * 0.92, by);
  ctx.lineTo(0, by + r);
  ctx.lineTo(-r * 0.92, by);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Sharp exclamation glyph inside warning diamond
  ctx.fillStyle = rgba('#fff4a8', 0.96 * fade);
  const bw = isBoss ? 1.9 : 1.35;
  ctx.fillRect(-bw * 0.5, by - r * 0.50, bw, r * 0.58);
  ctx.fillRect(-bw * 0.5, by + r * 0.24, bw, bw);
  ctx.restore();
}

function drawEliteCrownAndAura(ctx, enemy, sz, t, L) {
  if (!enemy?.isElite || enemy?.isBoss) return;
  const pulse = 0.72 + 0.28 * Math.sin(t * 5.2);
  const fade = 1 - L.fog * 0.3;

  ctx.save();
  drawGlow(ctx, 0, -2, sz.width * 0.72, '#ffce40', 0.24 * pulse * fade);
  ctx.strokeStyle = rgba('#ffd848', 0.86 * pulse * fade);
  ctx.lineWidth = 1.75;
  const rot = t * 1.65;
  for (let i = 0; i < 3; i++) {
    const a0 = rot + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.ellipse(0, -2, sz.width * 0.62, 6.0, 0, a0, a0 + Math.PI * 0.48);
    ctx.stroke();
  }

  // Sharp floating metallic gold cyber-crown chevron above elite cranium
  const cy = -sz.height - 6.5 + Math.sin(t * 4.5) * 1.4;
  drawGlow(ctx, 0, cy - 2, 9.0, '#ffd848', 0.50 * fade);
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-6.0, cy + 2.0);
    ctx.lineTo(-7.0, cy - 4.6);
    ctx.lineTo(-2.5, cy - 1.2);
    ctx.lineTo(0, cy - 6.6);
    ctx.lineTo(2.5, cy - 1.2);
    ctx.lineTo(7.0, cy - 4.6);
    ctx.lineTo(6.0, cy + 2.0);
    ctx.closePath();
  }, -7.0, cy - 6.6, 7.0, cy + 2.0, '#fff8a4', '#f4be2e', '#6e480a', L, '#ffffff');
  ctx.restore();
}

function drawHitShieldPips(ctx, enemy, sz, t, L) {
  const hits = Number.isFinite(enemy?.hitShield) ? Math.floor(enemy.hitShield) : 0;
  if (!(hits > 0)) return;
  const maxHits = Math.max(hits, Number.isFinite(enemy?.maxHitShield) ? Math.floor(enemy.maxHitShield) : 6);
  const cx = 0;
  const cy = -sz.height * 0.54;
  const rx = sz.width * 0.64;
  const ry = sz.height * 0.54;
  const fade = 1 - L.fog * 0.3;

  ctx.save();
  // Faceted hexagonal holographic energy barrier (gradient-free crisp layered fill + glow)
  if (L.scale >= 0.68) {
    drawGlow(ctx, cx, cy, Math.max(rx, ry) * 1.15, '#4ee8ff', 0.24 * fade);
  }
  ctx.fillStyle = rgba('#3ec8ff', 0.18 * fade);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 6;
    const vx = cx + Math.cos(a) * rx;
    const vy = cy + Math.sin(a) * ry;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba('#7ef6ff', 0.82 * fade);
  ctx.lineWidth = 1.35;
  ctx.stroke();

  // Batched orbiting crystalline shield pips (2 batched paths instead of N individual paths/glows)
  const shown = Math.min(10, hits);
  const denom = Math.max(shown, maxHits > 6 ? shown : 6);
  const frontPts = [];
  const backPts = [];
  for (let i = 0; i < shown; i++) {
    const a = t * 2.6 + (i * Math.PI * 2) / denom;
    const px = cx + Math.cos(a) * (rx + 2.4);
    const py = cy + Math.sin(a) * (ry * 0.60);
    if (Math.sin(a) >= 0) frontPts.push([px, py]);
    else backPts.push([px, py]);
  }

  if (backPts.length > 0) {
    ctx.fillStyle = rgba('#2e94c0', 0.9 * fade);
    ctx.beginPath();
    for (let i = 0; i < backPts.length; i++) {
      const [px, py] = backPts[i];
      ctx.moveTo(px, py - 2.1); ctx.lineTo(px + 1.8, py); ctx.lineTo(px, py + 2.1); ctx.lineTo(px - 1.8, py);
      ctx.closePath();
    }
    ctx.fill();
  }

  if (frontPts.length > 0) {
    ctx.fillStyle = rgba('#88f6ff', 0.96 * fade);
    ctx.beginPath();
    for (let i = 0; i < frontPts.length; i++) {
      const [px, py] = frontPts[i];
      ctx.moveTo(px, py - 3.0); ctx.lineTo(px + 2.55, py); ctx.lineTo(px, py + 3.0); ctx.lineTo(px - 2.55, py);
      ctx.closePath();
    }
    ctx.fill();

    ctx.fillStyle = rgba('#ffffff', 0.94 * fade);
    ctx.beginPath();
    for (let i = 0; i < frontPts.length; i++) {
      const [px, py] = frontPts[i];
      ctx.moveTo(px + 0.9, py - 0.4);
      ctx.arc(px, py - 0.4, 0.9, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Visceral v2 3D Diegetic Status Overlays rendered on top of enemies at anchor (x, y).
 * Uses pre-baked animated flame, glacier freeze, and frostbite crystal sprites (with baked
 * optical halos) + batched electric/poison/stun accents to cut 51-enemy overlay cost from ~15ms down to <3ms!
 */
export function drawEnemyStatusOverlays(ctx, enemy, x, y, options = {}) {
  if (!ctx || !enemy || enemy.dead || !isRichCtx(ctx)) return;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;

  const isFreeze = getEnemyStatusValue(enemy, 'freeze') > 0;
  const isParalyze = getEnemyStatusValue(enemy, 'paralyze') > 0;
  const isBurn = getEnemyStatusValue(enemy, 'burn') > 0;
  const isVuln = getEnemyStatusValue(enemy, 'vulnerable') > 0 || getEnemyStatusValue(enemy, 'brittle') > 0;
  const isFrostbite = getEnemyStatusValue(enemy, 'frostbite') > 0;
  const isSlow = getEnemyStatusValue(enemy, 'slow') > 0;
  const isStun = getEnemyStatusValue(enemy, 'stun') > 0;
  const isPoison = getEnemyStatusValue(enemy, 'poison') > 0;

  if (!isFreeze && !isParalyze && !isBurn && !isVuln && !isFrostbite && !isSlow && !isStun && !isPoison) return;

  const time = Number.isFinite(options.time) ? options.time : 0;
  const reduced = Boolean(options.reducedMotion);
  const sc = Number.isFinite(options.scale) && options.scale > 0 ? options.scale : 1;
  const fog = clamp01(options.fog ?? 0);
  const important=!!(enemy.isBoss || enemy.frontierPriority);
  const fade=(1-fog*.34)*(important ? .69 : 1);
  const sz = enemySize(enemy);
  const altApplied = Boolean(options.altitudeApplied || options.skipAltitude);
  const lift = altApplied ? 0 : enemyAltitude(enemy) * sc;
  const baseY = y - lift;
  const canBlit = canBlitCache(ctx);
  const seed = seedFrom(enemy);
  const isBoss = Boolean(enemy.isBoss || BOSS_KINDS.has(enemy.kind));
  const allowExtraGlow = !important && sc>=.72;
  let usedExtraGlow = false;

  const cy = -sz.height * 0.50;
  const rx = sz.width * 0.56;
  const ry = sz.height * 0.52;

  ctx.save();
  ctx.translate(x, baseY);
  ctx.scale(sc, sc);

  // 1. Slow — perspective-foreshortened cryo rime ring at feet
  if (isSlow && !isFreeze) {
    if (allowExtraGlow && !usedExtraGlow) {
      drawGlow(ctx, 0, -2, rx * 1.04, '#5ce8ff', 0.24 * fade);
      usedExtraGlow = true;
    }
    ctx.fillStyle = rgba('#70eeff', 0.20 * fade);
    ctx.beginPath();
    ctx.ellipse(0, -2, rx * 0.98, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba('#d4fbff', 0.84 * fade);
    ctx.lineWidth = 1.15;
    ctx.stroke();
  }

  // 2. Frostbite — pre-baked protruding razor translucent crystal shards + baked rime glow
  if (isFrostbite) {
    const frostSprite = canBlit ? getFrostbiteOverlaySprite() : null;
    if (frostSprite) {
      const fsx = rx / 14;
      const fsy = ry / 16;
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = prevAlpha * fade;
      ctx.drawImage(frostSprite, -20 * fsx, cy - 18 * fsy, 40 * fsx, 36 * fsy);
      ctx.globalAlpha = prevAlpha;
    } else {
      drawGlow(ctx, 0, cy, rx * 1.04, '#72f0ff', 0.24 * fade);
      ctx.fillStyle = rgba('#cefaff', 0.86 * fade);
      ctx.strokeStyle = rgba('#ffffff', 0.90 * fade);
      ctx.lineWidth = 0.7;
      for (const [sx, sy, ang, h] of [
        [-rx * 0.78, cy - ry * 0.25, -0.7, 6.2],
        [rx * 0.78, cy - ry * 0.25, 0.7, 6.2],
      ]) {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(-1.8, 1.5); ctx.lineTo(0, -h); ctx.lineTo(1.8, 1.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 3. Freeze — pre-baked Jagged Specular Translucent 3D Glacier Crystal Encasement (with baked glow)!
  // A full crystal sprite and a full fire sprite can coexist on the same
  // boss. Push these status shapes out to the contour so the weapon and
  // face remain visible, even in an uninterrupted stream of hits.
  if (isFreeze && important) {
    ctx.fillStyle=rgba('#79dffc',.64*fade);
    ctx.strokeStyle=rgba('#cbffff',.96*fade);
    ctx.lineWidth=1.12;
    for (const d of [-1,1]) {
      ctx.beginPath();
      ctx.moveTo(d*rx*.62,cy+ry*.87);
      ctx.lineTo(d*rx*1.12,cy+ry*.36);
      ctx.lineTo(d*rx*.98,cy-ry*.36);
      ctx.lineTo(d*rx*.86,cy+ry*.12);
      ctx.lineTo(d*rx*.78,cy+ry*.48);
      ctx.closePath();
      ctx.fill();ctx.stroke();
    }
  } else if (isFreeze) {
    const cw = sz.width * 1.06;
    const ch = sz.height * 1.08;
    const freezeSprite = canBlit ? getFreezeOverlaySprite() : null;
    if (freezeSprite) {
      const fsx = cw / 32;
      const fsy = ch / 36;
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = prevAlpha * fade;
      ctx.drawImage(freezeSprite, -22 * fsx, -42 * fsy, 44 * fsx, 48 * fsy);
      ctx.globalAlpha = prevAlpha;
    } else {
      drawGlow(ctx, 0, cy, Math.max(cw, ch) * 0.76, '#58e4ff', 0.34 * fade);
      const top = -ch;
      ctx.fillStyle = rgba('#62d8ff', 0.52 * fade);
      ctx.beginPath();
      ctx.moveTo(-cw * 0.22, top - 2.5);
      ctx.lineTo(cw * 0.48, top + ch * 0.16);
      ctx.lineTo(cw * 0.42, 0.5);
      ctx.lineTo(-cw * 0.44, 0.5);
      ctx.lineTo(-cw * 0.46, top + ch * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba('#e4feff', 0.90 * fade);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  // 4. Burn — single blit of pre-baked 4-frame turbulent volumetric flame + baked magma heat bloom!
  if (isBurn && important) {
    for (const d of [-1,1]) {
      const fx=d*rx*.45;
      const hot=reduced ? 0 : Math.sin(time*9.8+seed+d*1.24)*.08;
      drawGlow(ctx,fx,-4,rx*.44,'#ff691f',.45*fade);
      ctx.fillStyle=rgba('#ff7026',.87*fade);
      ctx.beginPath();ctx.moveTo(fx-d*rx*.21,-1);
      ctx.lineTo(fx+d*rx*.16,-ry*(.61+hot));
      ctx.lineTo(fx+d*rx*.17,-ry*.26);
      ctx.lineTo(fx+d*rx*.28,-ry*(.57-hot));
      ctx.lineTo(fx+d*rx*.27,-2);
      ctx.closePath();ctx.fill();
      ctx.fillStyle=rgba('#ffe07e',fade);
      ctx.fillRect(fx-1,-5,2,4);
    }
  } else if (isBurn) {
    const burnPhase = reduced ? 0 : (Math.floor(time * 12 + seed * 3) & 3);
    const burnSprite = canBlit ? getBurnOverlaySprite(burnPhase) : null;
    if (burnSprite) {
      const bsx = rx / 14;
      const bsy = ry / 16;
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = prevAlpha * fade;
      ctx.drawImage(burnSprite, -22 * bsx, cy - 38 * bsy, 44 * bsx, 58 * bsy);
      ctx.globalAlpha = prevAlpha;
    } else {
      drawGlow(ctx, 0, cy + 1, Math.max(rx, ry) * 1.26, '#ff5410', 0.44 * fade);
      ctx.fillStyle = rgba('#ff5814', 0.90 * fade);
      ctx.beginPath();
      for (let k = -1; k <= 1; k++) {
        const fx = k * rx * 0.36;
        const fh = ry * (k === 0 ? 0.85 : 0.65);
        const baseFy = cy + 3.5;
        ctx.moveTo(fx - 3.2, baseFy);
        ctx.quadraticCurveTo(fx, baseFy - fh, fx + 3.2, baseFy);
      }
      ctx.fill();
      ctx.fillStyle = rgba('#fff6a4', 0.86 * fade);
      ctx.beginPath();
      ctx.arc(0, cy + 1, Math.max(2.2, rx * 0.24), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 5. Paralyze — Batched High-Voltage Dual-Tone Electric Arcs (2 strokes total!)
  if (isParalyze && important) {
    ctx.beginPath();
    for (const d of [-1,1]) {
      const j=reduced ? 0 : Math.sin(time*21+seed+d)*2.14;
      ctx.moveTo(d*rx*.66,cy-ry*.78);
      ctx.lineTo(d*rx*.93,cy-ry*.32+j);
      ctx.lineTo(d*rx*.76,cy-ry*.27);
      ctx.lineTo(d*rx*1.04,cy+ry*.12-j);
    }
    ctx.strokeStyle=rgba('#ffd331',.92*fade);
    ctx.lineWidth=2.34;ctx.stroke();
    ctx.strokeStyle=rgba('#fffbe2',fade);
    ctx.lineWidth=.89;ctx.stroke();
  } else if (isParalyze) {
    const jag = reduced ? 0 : Math.sin(time * 44 + x) * 4.0;
    const jag2 = reduced ? 0 : Math.cos(time * 38 + y) * 3.2;
    if (allowExtraGlow && !usedExtraGlow) {
      drawGlow(ctx, 0, cy, rx * 1.15, '#4eeaff', 0.32 * fade);
      usedExtraGlow = true;
    }

    ctx.beginPath();
    ctx.moveTo(-rx * 0.88, cy - ry * 0.52);
    ctx.lineTo(-rx * 0.22, cy - ry * 0.08 + jag);
    ctx.lineTo(rx * 0.24, cy - ry * 0.44 - jag);
    ctx.lineTo(rx * 0.88, cy + ry * 0.16);
    ctx.moveTo(-rx * 0.22, cy - ry * 0.08 + jag);
    ctx.lineTo(rx * 0.05, cy + ry * 0.36);
    ctx.moveTo(-rx * 0.74, cy + ry * 0.36);
    ctx.lineTo(-rx * 0.12, cy + jag2);
    ctx.lineTo(rx * 0.30, cy + ry * 0.28 - jag2);
    ctx.lineTo(rx * 0.74, cy + ry * 0.04);

    ctx.strokeStyle = rgba('#ffe040', 0.52 * fade);
    ctx.lineWidth = 2.8;
    ctx.stroke();
    ctx.strokeStyle = rgba('#f4ffff', 0.96 * fade);
    ctx.lineWidth = 1.15;
    ctx.stroke();
  }

  // 6. Vulnerable / Brittle — Sleek Holographic Cyberpunk Weakpoint Lock-On Reticle!
  if (isVuln) {
    const vr = Math.max(8.2, sz.width * 0.36);
    const pulse = reduced ? 1 : (0.92 + 0.08 * Math.sin(time * 9.5));
    const rot = reduced ? 0 : time * 1.45;
    if (allowExtraGlow && !usedExtraGlow) {
      drawGlow(ctx, 0, cy, vr * 1.32, '#df54ff', 0.28 * fade);
      usedExtraGlow = true;
    }

    ctx.strokeStyle = rgba('#ea7cff', 0.92 * fade);
    ctx.lineWidth = 1.35;
    const b = vr + 2.4;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a0 = rot + (i * Math.PI) / 2 + 0.22;
      ctx.moveTo(Math.cos(a0) * vr * pulse, cy + Math.sin(a0) * vr * pulse);
      ctx.arc(0, cy, vr * pulse, a0, a0 + Math.PI * 0.28);
    }
    ctx.moveTo(-b, cy); ctx.lineTo(-vr + 3.0, cy);
    ctx.moveTo(vr - 3.0, cy); ctx.lineTo(b, cy);
    ctx.moveTo(0, cy - b); ctx.lineTo(0, cy - vr + 3.0);
    ctx.moveTo(0, cy + vr - 3.0); ctx.lineTo(0, cy + b);
    ctx.stroke();

    ctx.strokeStyle = rgba('#ffe0ff', 0.96 * fade);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-4.2, cy - 4.2); ctx.lineTo(1.2, cy - 0.5); ctx.lineTo(-1.8, cy + 2.0); ctx.lineTo(4.2, cy + 4.8);
    ctx.stroke();
  }

  // 7. Poison — Batched Corrosive Toxic Vapor Bubbles & Dripping Acid Streaks!
  if (isPoison) {
    if (allowExtraGlow && !usedExtraGlow) {
      drawGlow(ctx, 0, cy + 2, rx * 1.12, '#72f032', 0.28 * fade);
      usedExtraGlow = true;
    }
    const b0 = reduced ? 3 : ((time * 18 + y * 0.2) % 12);
    const b1 = reduced ? 3 : ((time * 18 + 4.5 + y * 0.2) % 12);
    const b2 = reduced ? 3 : ((time * 18 + 9.0 + y * 0.2) % 12);
    const rises = [b0, b1, b2];

    ctx.fillStyle = rgba('#8cf642', 0.78 * fade);
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const px = (k - 1) * rx * 0.44;
      const py = cy + 4 - rises[k];
      const br = k === 1 ? 2.3 : 1.8;
      ctx.moveTo(px + br, py);
      ctx.arc(px, py, br, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.fillStyle = rgba('#f2ffc8', 0.88 * fade);
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const px = (k - 1) * rx * 0.44 - 0.6;
      const py = cy + 3.5 - rises[k];
      ctx.moveTo(px + 0.65, py);
      ctx.arc(px, py, 0.65, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.strokeStyle = rgba('#9eff48', 0.65 * fade);
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const px = (k - 1) * rx * 0.44 + 2.0;
      const drip = reduced ? 2 : ((time * 14 + k * 3.1) % 9);
      ctx.moveTo(px, cy + drip * 0.5);
      ctx.lineTo(px, cy + drip * 0.5 + 3.2);
    }
    ctx.stroke();
  }

  // 8. Stun — Batched Tilted 3D Holographic Disorientation Chevrons Orbiting Cranium!
  if (isStun) {
    const headY = -sz.height - 3.0;
    const orbitRx = Math.max(8.2, sz.width * 0.38);
    const orbitRy = 3.0;
    if (allowExtraGlow && !usedExtraGlow) {
      drawGlow(ctx, 0, headY, orbitRx * 1.12, '#ffe84c', 0.30 * fade);
    }
    ctx.strokeStyle = rgba('#ffe460', 0.58 * fade);
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.ellipse(0, headY, orbitRx, orbitRy, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = rgba('#fff698', 0.94 * fade);
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const ang = (reduced ? 0 : time * 5.4) + (k * Math.PI * 2) / 3;
      const sx = Math.cos(ang) * orbitRx;
      const sy = headY + Math.sin(ang) * orbitRy;
      const rr = Math.sin(ang) >= 0 ? 2.9 : 2.1;
      ctx.moveTo(sx, sy - rr);
      ctx.lineTo(sx + rr * 0.72, sy);
      ctx.lineTo(sx, sy + rr);
      ctx.lineTo(sx - rr * 0.72, sy);
      ctx.closePath();
    }
    ctx.fill();
  }

  ctx.restore();
}

/** Bounded fallback for minimal Node mock contexts that only expose fillRect. */
function drawMinimalFallback(ctx, enemy, x, y, time, scale) {
  const sz = enemySize(enemy);
  const w = Math.max(4, Math.round(sz.width * scale));
  const h = Math.max(4, Math.round(sz.height * scale));
  const left = Math.round(x - w / 2);
  const top = Math.round(y - h);
  const step = Math.floor((Number.isFinite(time) ? time : 0) * 6) % 2;
  const atk = enemy?.attacking === true;
  ctx.save?.();
  ctx.fillStyle = enemy?.enraged ? '#ff4422' : (isAirEnemy(enemy) ? '#68c8ff' : '#86b86a');
  ctx.fillRect(left + 1, top + 1, Math.max(2, w - 2), Math.max(2, h - 5));
  const legOff = atk ? 2 : (step ? 1 : 3);
  ctx.fillRect(left + legOff, top + h - 4, 3, 4);
  ctx.fillRect(left + Math.max(legOff, w - legOff - 3), top + h - 4, 3, 4);
  if (atk) ctx.fillRect(left + Math.floor(w / 2) - 1, top, 2, 2);
  ctx.restore?.();
}

export function drawEnemy(ctx, enemy, x, y, options = {}) {
  if (!ctx || !enemy || typeof enemy !== 'object') return;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const opts = options || {};
  const time = Number.isFinite(opts.time) ? opts.time : 0;
  const sc = Number.isFinite(opts.scale) && opts.scale > 0 ? opts.scale : 1;
  const fl = Number.isFinite(opts.flash) && opts.flash > 0
    ? Math.min(1, opts.flash)
    : (Number.isFinite(enemy.flashTimer) && enemy.flashTimer > 0 ? Math.min(1, enemy.flashTimer * 6) : 0);

  if (!isRichCtx(ctx)) {
    drawMinimalFallback(ctx, enemy, x, y, time, sc);
    return;
  }

  const kind = typeof enemy.kind === 'string' && PAINTERS[enemy.kind] ? enemy.kind : 'walker';
  const canonKind = CANONICAL_KIND[kind] || kind;
  const isBoss = Boolean(enemy.isBoss || BOSS_KINDS.has(kind));
  const isElite = Boolean(enemy.isElite && !isBoss);
  const isCrowded = trackFrameCrowd(time, opts);

  const pose = enemy.pose;
  const seed = pose?.seed ?? seedFrom(enemy);
  const frozen = getEnemyStatusValue(enemy, 'freeze') > 0;
  const sz = enemySize(enemy);
  const freq = canonKind === 'berserker' && (enemy.enraged || enemy.invulnTimer > 0) ? 11.8
    : canonKind === 'burrower' && enemy.burrowed ? 3.8 * TURN
    : canonKind === 'boss_corpse_ball' && enemy.enraged ? 4.4
    : (BOSS_FREQUENCIES[canonKind] || getSpriteSpec(canonKind, sz).freq);
  // Use the same distance clock and full identifier seed as the 3D rig.
  // Keeping the unwrapped phase avoids a discontinuity on secondary joints.
  const t = pose ? pose.cycles * TURN / freq : (frozen ? 0 : time) + seed;
  const attacking = enemy.attacking === true;
  const air = isAirEnemy(enemy);
  const altApplied = Boolean(opts.altitudeApplied || opts.skipAltitude);
  const altitude = altApplied ? 0 : enemyAltitude(enemy);
  const hoverBob = air && !opts.reducedMotion && (pose || !frozen) ? Math.sin(t * 4.5) * 1.8 : 0;

  // Distance & crowd-aware wet-asphalt reflection LOD:
  // Bosses always keep crisp live wet reflections; foreground elites keep crisp streaks; far (<0.68) or crowded regulars drop streaks.
  let wetDetail;
  if (isBoss) {
    wetDetail = isCrowded ? 1 : 2;
  } else if (isElite && sc >= 0.72) {
    wetDetail = isCrowded ? 1 : 2;
  } else if (sc < 0.68 || isCrowded) {
    wetDetail = 0;
  } else {
    wetDetail = sc >= 0.88 ? 2 : 1;
  }

  // Visceral impact recoil squash & knock-back kick when struck (`fl > 0`)
  const reduced = Boolean(opts.reducedMotion);
  const sx = pose || reduced ? sc : sc * (1 + 0.14 * fl);
  const sy = pose || reduced ? sc : sc * (1 - 0.10 * fl);
  const recoilY = (!pose && !reduced && fl > 0.01) ? (3.0 * fl * sc) : 0;
  const recoilX = (!pose && !reduced && fl > 0.01) ? (Math.sin(seed * 7.3) * 1.4 * fl * sc) : 0;

  const L = createLightRig({
    ...opts,
    wetDetail,
    groundOffsetY: sy > 0 ? recoilY / sy : 0,
  }, time);

  if (pose) {
    L.pose = pose;
    L.stepCross = .5 * strideLength(canonKind) * pose.travelX;
    L.stepSpan = Math.min(23, strideLength(canonKind) * (opts.stepScale || 1) * pose.travelY / .92);
    L.recoil = reduced ? 0 : Math.max(fl, opts.recoil || 0);
  }

  if (air && opts.skipShadow !== true) {
    drawAirShadow(ctx, enemy, x, y, opts);
  }

  // Live joints on foreground actors, elites, bosses and attacking units.
  // Distant crowds share a bounded set of twelve gait poses per material.
  const distant = !pose || (!isElite && !attacking && (sc < .51 || (isCrowded && sc < .83)));
  const useSpriteCache = !isBoss && distant && canBlitCache(ctx);

  let cachedEntry = null;
  if (useSpriteCache) {
    const spec = getSpriteSpec(canonKind, sz);
    const variant = canonKind === 'burrower'
      ? (enemy.burrowed === true ? 'burrow' : 'surf')
      : ((enemy.enraged || (canonKind === 'berserker' && enemy.invulnTimer > 0)) ? 'rage' : 'norm');
    let freq = spec.freq;
    if (canonKind === 'berserker' && variant === 'rage') freq = 11.8;
    else if (canonKind === 'burrower' && variant === 'burrow') freq = 3.8 * Math.PI * 2;
    const rawCycles = (t * freq) / (Math.PI * 2);
    const frac = ((rawCycles % 1) + 1) % 1;
    const phase = Math.round(frac * DISTANT_POSES) % DISTANT_POSES;
    const fogBucket = L.fog < 0.22 ? 0 : (L.fog < 0.56 ? 1 : 2);
    // Tier 2 (foreground near-wall / elites): 2.5× crisp Retina; Tier 1 (mid / far): 2.0× / 1.5×
    const tierRes = (fogBucket === 0 || isElite) ? 2.5 : (fogBucket === 1 ? 2.0 : 1.5);
    cachedEntry = getCachedEnemySprite(kind, phase, attacking, variant, L, fogBucket, tierRes, sz, air);
  }

  const hasTelegraph = Number.isFinite(enemy.telegraphTimer) && enemy.telegraphTimer > 0;
  const baseAnchorY = y - altitude * sc + hoverBob * sc;

  ctx.save();
  try {
    // Ground-anchored contact shadow & telegraph warning ring stay locked to street beneath impact recoil!
    if ((cachedEntry && cachedEntry.groundMeta && !air) || (hasTelegraph && !air)) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(sc, sc);
      if (cachedEntry && cachedEntry.groundMeta && !air) {
        drawCachedGroundShadow(ctx, cachedEntry.groundMeta, L);
      }
      if (hasTelegraph && !air) {
        drawTelegraphGroundRing(ctx, enemy, sz, t, L);
      }
      ctx.restore();
    }

    ctx.translate(x + recoilX, baseAnchorY - recoilY);
    ctx.scale(sx, sy);

    if (hasTelegraph && air) {
      drawTelegraphGroundRing(ctx, enemy, sz, t, L);
    }

    if (!enemy.burrowed) drawEliteCrownAndAura(ctx, enemy, sz, t, L);

    // Airframes bank into a crossing lane around their own centre. Ground
    // shadows, target badges and telegraph rings keep the simulation anchor.
    const bank = air && !reduced && pose ? pose.travelX * -.23 : 0;
    if (bank) {
      ctx.save();
      ctx.translate(0, -sz.height * .5);
      ctx.rotate(bank);
      ctx.translate(0, sz.height * .5);
    }
    if (pose?.dawn?.concealed) {
      ctx.save();
      ctx.globalAlpha*=.66;
    }
    if (cachedEntry) {
      ctx.drawImage(
        cachedEntry.canvas,
        -cachedEntry.padX,
        -cachedEntry.padTop,
        cachedEntry.logicalW,
        cachedEntry.logicalH
      );
    } else {
      PAINTERS[kind](ctx, t, attacking, enemy, L);
    }
    if (pose?.dawn?.concealed) {
      ctx.restore();
      paintMist(ctx,sz);
    }
    if (pose?.dawn && !pose.finale && !enemy.burrowed) paintDawnBadge(ctx,sz,enemy);
    if (bank) ctx.restore();

    if (!enemy.burrowed && enemy.hitShield > 0) {
      drawHitShieldPips(ctx, enemy, sz, t, L);
    }

    if (air && !enemy.dead) {
      drawAirWingBadge(ctx, sz.width * 0.56, -sz.height * 0.92, L);
    }

    if (hasTelegraph) {
      drawTelegraphBeacon(ctx, enemy, sz, t, L);
    }

    // Physical atmospheric aerial-perspective haze veil for live-drawn units (already baked into cached sprites!)
    if (!cachedEntry && L.fog > 0.12 && !air) {
      const mistR = Math.max(sz.width * 0.72, 15);
      const mist = ctx.createRadialGradient(0, -sz.height * 0.24, 2, 0, -sz.height * 0.24, mistR);
      mist.addColorStop(0, rgba(L.fogColor, L.fog * 0.30));
      mist.addColorStop(0.6, rgba(L.fogColor, L.fog * 0.14));
      mist.addColorStop(1, rgba(L.fogColor, 0));
      ctx.fillStyle = mist;
      ctx.beginPath();
      ctx.ellipse(0, -sz.height * 0.20, mistR, sz.height * 0.50, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp kinetic hit-impact flash bloom
    if (fl > 0.05) {
      const rad = Math.max(sz.width, sz.height) * 0.62;
      const hot=enemy.isBoss || enemy.frontierPriority;
      drawGlow(ctx, 0, -sz.height * 0.50, rad, '#dcf8ff', fl * (hot?.22:.68));
    }
  } finally {
    ctx.restore();
  }
}
