/**
 * Fencefall — 2.5D Painterly Cyberpunk 2077 × GTA 6 Bio-Horror Zombies & Bosses.
 *
 * Complete 3D-shaded overhaul of all 30 canonical archetypes (18 regular zombies,
 * `mini_rusher`, 11 towering bosses) plus legacy compatibility aliases:
 * - Elevated 3/4 forward-facing perspective (seen from the hero's high rampart
 *   looking down the wet neon boulevard as hordes surge toward the lower fence).
 * - Sculpted gritty bio-horror anatomy (gaunt angular skulls, broad hunched
 *   traps/shoulders, tattered cyber-techwear coats, exposed prosthetics, glowing
 *   sub-dermal bio-veins & pinpoint infected optics — zero cartoon outlines).
 * - Multi-layered 3D material lighting: overhead streetlight key-light crown
 *   highlights, deep ambient occlusion recesses, directional core shadows, and
 *   crisp Cyberpunk neon rim light (`opts.rimColor` / archetype emissive).
 * - Grounded 3D contact shadows + subtle wet-asphalt neon reflections on street.
 * - Physical atmospheric aerial perspective (`opts.fog`, `opts.fogColor`) so
 *   distant silhouettes emerge through the neon horizon haze while glowing
 *   bio-optics & armor strobes cut cleanly through the mist.
 * - Upgraded 3D diegetic status overlays (`drawEnemyStatusOverlays`) scaling
 *   cleanly with `opts.scale`, plus strict pixel-bounds-safe minimal fallback
 *   when `!isRichCtx(ctx)`.
 */

import { lerpColor, rgba } from './camera3d.js';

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
    return Number.isFinite(rem) && rem > 0 ? rem : 0;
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
// 3D PAINTERLY LIGHTING, MATERIAL SHADING & ATMOSPHERIC PERSPECTIVE ENGINE
// =========================================================================

function createLightRig(opts = {}) {
  const fog = clamp01(opts.fog ?? 0);
  const depth = Number.isFinite(opts.depth) ? clamp01(opts.depth) : 1 - fog;
  const fogColor = typeof opts.fogColor === 'string' && opts.fogColor ? opts.fogColor : '#182038';
  const rimColor = typeof opts.rimColor === 'string' && opts.rimColor ? opts.rimColor : '#38e8ff';
  const keyLight = typeof opts.keyLight === 'string' && opts.keyLight ? opts.keyLight : '#ffe2be';
  const scale = Number.isFinite(opts.scale) && opts.scale > 0 ? opts.scale : 1;
  const reduced = Boolean(opts.reducedMotion);
  return { fog, depth, fogColor, rimColor, keyLight, scale, reduced };
}

/** Applies atmospheric aerial perspective blend toward horizon neon mist. */
function atmo(hex, L, strength = 0.46) {
  if (!L || L.fog <= 0.01) return hex;
  return lerpColor(hex, L.fogColor, L.fog * strength);
}

/** Mixes a surface highlight subtly toward the overhead streetlamp key light. */
function keyTint(hex, L, amount = 0.16) {
  return atmo(lerpColor(hex, L.keyLight, amount), L, 0.40);
}

/** Emissive colors punch through distant neon mist much better than diffuse materials. */
function emissive(hex, L) {
  if (!L || L.fog <= 0.01) return hex;
  return lerpColor(hex, L.fogColor, L.fog * 0.14);
}

/** Draws a soft glowing bloom spot (radial gradient — zero shadowBlur cost). */
function drawGlow(ctx, x, y, r, color, alpha = 0.55) {
  if (!(r > 0.4) || !(alpha > 0.01)) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(color, alpha));
  g.addColorStop(0.45, rgba(color, alpha * 0.42));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Grounded 3D Contact Shadow + Wet-Asphalt Neon Reflection!
 * Renders directly under the enemy's feet anchor (0, 0) on the wet street plane.
 */
function drawGroundBase(ctx, rx, ry, L, opts = {}) {
  const {
    lift = 0,
    reflectColor = null,
    reflectH = ry * 2.1,
    footOffsetL = 0,
    footOffsetR = 0,
    feetSpan = 0,
  } = opts;
  const fogFade = 1 - L.fog * 0.42;
  const effRx = Math.max(3.5, rx - lift * 0.18);
  const effRy = Math.max(1.8, ry - lift * 0.07);

  // 1. Subtle wet-asphalt reflection directly below feet (+Y direction on road)
  if (!L.reduced && L.fog < 0.85) {
    const reflAlpha = (0.21 - L.fog * 0.13) * (lift > 0 ? Math.max(0.3, 1 - lift * 0.06) : 1);
    if (reflAlpha > 0.02) {
      const reflGrad = ctx.createLinearGradient(0, 0, 0, reflectH);
      reflGrad.addColorStop(0, rgba('#090d18', reflAlpha * 1.15));
      reflGrad.addColorStop(0.55, rgba(reflectColor || L.rimColor, reflAlpha * 0.55));
      reflGrad.addColorStop(1, rgba(reflectColor || L.rimColor, 0));
      ctx.fillStyle = reflGrad;
      ctx.beginPath();
      ctx.ellipse(0, reflectH * 0.42, effRx * 0.82, Math.max(2.2, reflectH * 0.55), 0, 0, Math.PI * 2);
      ctx.fill();

      if (reflectColor) {
        const em = emissive(reflectColor, L);
        ctx.fillStyle = rgba(em, reflAlpha * 0.85);
        ctx.beginPath();
        ctx.ellipse(0, reflectH * 0.28, effRx * 0.48, Math.max(1.0, effRy * 0.28), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgba(em, reflAlpha * 0.42);
        ctx.beginPath();
        ctx.ellipse(0, reflectH * 0.58, effRx * 0.32, Math.max(0.8, effRy * 0.18), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 2. Soft perspective-flattened ambient occlusion contact shadow
  const shGrad = ctx.createRadialGradient(0, -1, effRx * 0.12, 0, -1, effRx * 1.18);
  shGrad.addColorStop(0, rgba('#04070e', 0.66 * fogFade));
  shGrad.addColorStop(0.58, rgba('#060b16', 0.36 * fogFade));
  shGrad.addColorStop(1, 'rgba(4, 7, 14, 0)');
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.ellipse(0, -1, effRx * 1.16, effRy * 1.15, 0, 0, Math.PI * 2);
  ctx.fill();

  // 3. Tight dark foot-contact occlusion pools (anchors striding boots firmly to asphalt!)
  if (feetSpan > 0 && lift < 2) {
    ctx.fillStyle = rgba('#02040a', 0.56 * fogFade);
    ctx.beginPath();
    ctx.ellipse(-feetSpan, -1.2 + footOffsetL * 0.35, Math.max(2.2, effRx * 0.28), Math.max(1.1, effRy * 0.34), 0, 0, Math.PI * 2);
    ctx.ellipse(feetSpan, -1.2 + footOffsetR * 0.35, Math.max(2.2, effRx * 0.28), Math.max(1.1, effRy * 0.34), 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draws a 3D-shaded ellipsoid volume with offset overhead key-light specular,
 * core shadow terminator, warm/cool ambient depth, and crisp Cyberpunk neon rim light.
 */
function shadeOrb(ctx, x, y, rx, ry, rot, hi, mid, dark, L, rimCol = null, rimStrength = 0.62) {
  const g = ctx.createRadialGradient(
    x - rx * 0.32, y - ry * 0.38, Math.max(0.6, Math.min(rx, ry) * 0.1),
    x + rx * 0.12, y + ry * 0.14, Math.max(rx, ry) * 1.18
  );
  g.addColorStop(0, keyTint(hi, L, 0.18));
  g.addColorStop(0.52, atmo(mid, L, 0.45));
  g.addColorStop(1, atmo(dark, L, 0.50));

  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ctx.fill();

  // Painterly subtle depth edge (not cartoon black outline)
  ctx.strokeStyle = rgba(atmo('#060912', L, 0.45), 0.44);
  ctx.lineWidth = 0.7;
  ctx.stroke();

  if (rimStrength > 0.02) {
    const rc = emissive(rimCol || L.rimColor, L);
    ctx.strokeStyle = rgba(rc, rimStrength * (1 - L.fog * 0.3));
    ctx.lineWidth = Math.max(0.8, Math.min(1.6, rx * 0.09));
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.5, rx - 0.35), Math.max(0.5, ry - 0.35), rot, -Math.PI * 0.78, Math.PI * 0.08);
    ctx.stroke();
  }
}

/**
 * Draws an angular, gaunt 3D bio-horror cranium (broad upper brow/temples tapering into a
 * sunken jawline instead of a cute spherical ball head!) with overhead crown sheen & neon rim.
 */
function shadeSkull(ctx, x, y, r, lean, hi, mid, dark, L, rimCol = null) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(lean * 0.045);

  const g = ctx.createRadialGradient(-r * 0.32, -r * 0.44, r * 0.12, r * 0.1, r * 0.15, r * 1.25);
  g.addColorStop(0, keyTint(hi, L, 0.22));
  g.addColorStop(0.52, atmo(mid, L, 0.45));
  g.addColorStop(1, atmo(dark, L, 0.52));

  // Gaunt anatomical skull silhouette: rounded cranium top -> prominent cheekbones -> tapered jaw!
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.04);
  ctx.bezierCurveTo(r * 0.88, -r * 1.0, r * 1.02, -r * 0.28, r * 0.90, r * 0.24);
  ctx.lineTo(r * 0.58, r * 0.84);
  ctx.quadraticCurveTo(0, r * 1.12, -r * 0.58, r * 0.84);
  ctx.lineTo(-r * 0.90, r * 0.24);
  ctx.bezierCurveTo(-r * 1.02, -r * 0.28, -r * 0.88, -r * 1.0, 0, -r * 1.04);
  ctx.closePath();
  ctx.fill();

  // Sunken hollow cheek shadows for gritty undead gauntness
  ctx.fillStyle = rgba(atmo('#08060e', L, 0.42), 0.38);
  ctx.beginPath();
  ctx.ellipse(-r * 0.52, r * 0.44, r * 0.24, r * 0.28, 0.25, 0, Math.PI * 2);
  ctx.ellipse(r * 0.52, r * 0.44, r * 0.24, r * 0.28, -0.25, 0, Math.PI * 2);
  ctx.fill();

  // Overhead streetlight sheen across upper cranium crown
  ctx.fillStyle = rgba(keyTint('#ffffff', L, 0.35), 0.22 * (1 - L.fog * 0.4));
  ctx.beginPath();
  ctx.ellipse(-r * 0.22, -r * 0.56, r * 0.44, r * 0.22, -0.28, 0, Math.PI * 2);
  ctx.fill();

  // Crisp neon rim catching right temple & cheekbone
  const rc = emissive(rimCol || L.rimColor, L);
  ctx.strokeStyle = rgba(rc, 0.72 * (1 - L.fog * 0.28));
  ctx.lineWidth = Math.max(0.85, r * 0.13);
  ctx.beginPath();
  ctx.moveTo(-r * 0.15, -r * 1.0);
  ctx.bezierCurveTo(r * 0.82, -r * 0.94, r * 0.96, -r * 0.24, r * 0.85, r * 0.25);
  ctx.lineTo(r * 0.58, r * 0.72);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws a tapered 3D cylindrical limb segment with top specular highlight and lower AO edge.
 */
function shadeLimb(ctx, x1, y1, x2, y2, r1, r2, hi, dark, L, rimCol = null) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  const grad = ctx.createLinearGradient(
    x1 - nx * r1, y1 - ny * r1,
    x1 + nx * r1, y1 + ny * r1
  );
  grad.addColorStop(0, keyTint(hi, L, 0.16));
  grad.addColorStop(0.55, atmo(lerpColor(hi, dark, 0.48), L, 0.46));
  grad.addColorStop(1, atmo(dark, L, 0.52));

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x1 - nx * r1, y1 - ny * r1);
  ctx.lineTo(x2 - nx * r2, y2 - ny * r2);
  ctx.arc(x2, y2, r2, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
  ctx.lineTo(x1 + nx * r1, y1 + ny * r1);
  ctx.arc(x1, y1, r1, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
  ctx.closePath();
  ctx.fill();

  if (rimCol) {
    ctx.strokeStyle = rgba(emissive(rimCol, L), 0.44 * (1 - L.fog * 0.3));
    ctx.lineWidth = 0.78;
    ctx.beginPath();
    ctx.moveTo(x1 - nx * r1 * 0.85, y1 - ny * r1 * 0.85);
    ctx.lineTo(x2 - nx * r2 * 0.85, y2 - ny * r2 * 0.85);
    ctx.stroke();
  }
}

/**
 * Draws a beveled 3D metallic/ceramic armor plate with linear sheen, recessed crease & neon rim.
 */
function shadePlate(ctx, pathFn, x0, y0, x1, y1, hi, mid, dark, L, rimCol = null) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, keyTint(hi, L, 0.22));
  g.addColorStop(0.46, atmo(mid, L, 0.44));
  g.addColorStop(1, atmo(dark, L, 0.50));
  pathFn();
  ctx.fillStyle = g;
  ctx.fill();

  ctx.strokeStyle = rgba(atmo('#060a14', L, 0.45), 0.54);
  ctx.lineWidth = 0.8;
  ctx.stroke();

  if (rimCol) {
    ctx.strokeStyle = rgba(emissive(rimCol, L), 0.54 * (1 - L.fog * 0.28));
    ctx.lineWidth = 0.92;
    ctx.stroke();
  }
}

/**
 * Ground-projected elliptical shadow drawn far beneath flying enemies (`layer === 'air'`).
 * Drawn on the ground layer before flying bodies so ground skills visibly pass under them!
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
  const rimCol = options.rimColor || '#5ae8ff';
  ctx.save();
  const sg = ctx.createRadialGradient(x, y - 1, rx * 0.15, x, y - 1, rx * 1.25 * pulse);
  sg.addColorStop(0, rgba('#040812', 0.58 * fade));
  sg.addColorStop(0.65, rgba('#050a16', 0.28 * fade));
  sg.addColorStop(1, 'rgba(4, 8, 18, 0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.ellipse(x, y - 1, rx * 1.25 * pulse, ry * 1.25 * pulse, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = rgba(rimCol, 0.36 * fade);
  ctx.lineWidth = Math.max(0.75, 1.0 * sc);
  ctx.setLineDash?.([3 * sc, 2.6 * sc]);
  ctx.beginPath();
  ctx.ellipse(x, y - 1, rx * pulse, ry * pulse, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash?.([]);
  ctx.restore();
}

/** Crisp cyberpunk holo-telemetry airborne badge positioned cleanly off the wingtip. */
function drawAirWingBadge(ctx, cx, cy, L) {
  ctx.save();
  ctx.translate(cx, cy);
  drawGlow(ctx, 0, 0, 7.2, '#3ce8ff', 0.35 * (1 - L.fog * 0.3));
  ctx.fillStyle = 'rgba(7, 18, 32, 0.86)';
  ctx.beginPath();
  ctx.arc(0, 0, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba('#5cf0ff', 0.85);
  ctx.lineWidth = 0.9;
  ctx.stroke();

  ctx.fillStyle = '#d6fbff';
  ctx.beginPath();
  ctx.moveTo(-2.9, 1.4);
  ctx.quadraticCurveTo(-0.9, -2.8, 3.0, -1.8);
  ctx.quadraticCurveTo(0.9, 0.2, 1.9, 1.6);
  ctx.quadraticCurveTo(-0.5, 0.7, -2.9, 1.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Gritty 3D Bio-Horror Face viewed from the elevated 3/4 rampart angle:
 * - Heavy furrowed brow shadow + sunken eye sockets (NO cartoon white circles!)
 * - Piercing glowing infected pinpoint bio-optics / damaged cyber-eye implant
 * - Recessed snarling shadowed jaw with sharp specular fangs
 */
function drawBioFace3D(ctx, hx, hy, r, opts, L) {
  const eyeColor = emissive(opts.eyeColor || '#ffdf6b', L);
  const eyeAlt = opts.cyberEye ? emissive(opts.cyberEye, L) : eyeColor;
  const angry = opts.angry !== false;
  const biting = opts.biting === true;
  const eyeSpread = r * 0.42;
  const ey = hy + r * 0.10;

  // Heavy furrowed brow & deep sunken orbital cavities
  ctx.fillStyle = rgba(atmo('#07050c', L, 0.4), 0.78);
  ctx.beginPath();
  ctx.ellipse(hx - eyeSpread, ey, r * 0.30, r * 0.19, angry ? 0.30 : 0, 0, Math.PI * 2);
  ctx.ellipse(hx + eyeSpread, ey, r * 0.30, r * 0.19, angry ? -0.30 : 0, 0, Math.PI * 2);
  ctx.fill();

  // Piercing glowing infected bio-optics
  for (const [side, col] of [[-1, eyeColor], [1, eyeAlt]]) {
    const ex = hx + side * eyeSpread;
    drawGlow(ctx, ex, ey, r * 0.38, col, 0.68);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.ellipse(ex, ey, r * 0.19, r * 0.11, side * (angry ? -0.26 : 0), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex - side * 0.2, ey - 0.18, Math.max(0.55, r * 0.07), 0, Math.PI * 2);
    ctx.fill();
  }

  // Hollow nasal cavity shadow
  ctx.fillStyle = rgba(atmo('#0d0810', L, 0.4), 0.52);
  ctx.beginPath();
  ctx.moveTo(hx - r * 0.12, ey + r * 0.22);
  ctx.lineTo(hx + r * 0.12, ey + r * 0.22);
  ctx.lineTo(hx, ey + r * 0.40);
  ctx.closePath();
  ctx.fill();

  // Recessed snarling jaw & sharp jagged teeth
  if (opts.noMouth !== true) {
    const my = hy + r * 0.58;
    const mw = r * (biting ? 0.66 : 0.48);
    const mh = r * (biting ? 0.34 : 0.18);
    const mg = ctx.createRadialGradient(hx, my, 0.4, hx, my, mw);
    mg.addColorStop(0, '#120308');
    mg.addColorStop(0.7, '#340b14');
    mg.addColorStop(1, '#1a050b');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.ellipse(hx, my, mw, mh, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = atmo('#ece2c6', L, 0.35);
    const teeth = biting ? 4 : 3;
    for (let i = 0; i < teeth; i++) {
      const tx = hx - mw * 0.62 + (mw * 1.24 * i) / Math.max(1, teeth - 1);
      ctx.beginPath();
      ctx.moveTo(tx - 0.8, my - mh * 0.8);
      ctx.lineTo(tx + 0.8, my - mh * 0.8);
      ctx.lineTo(tx, my - mh * 0.8 + Math.max(1.4, mh * 1.1));
      ctx.closePath();
      ctx.fill();
    }
  }

  if (opts.veinColor) {
    ctx.strokeStyle = rgba(emissive(opts.veinColor, L), 0.68);
    ctx.lineWidth = 0.78;
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.72, hy - r * 0.22); ctx.lineTo(hx - r * 0.50, hy + r * 0.08);
    ctx.moveTo(hx + r * 0.72, hy - r * 0.18); ctx.lineTo(hx + r * 0.52, hy + r * 0.12);
    ctx.stroke();
  }
}

/**
 * Gritty Articulated 3/4-Elevated 3D Humanoid Rig.
 * Proportioned for menacing Cyberpunk bio-horror silhouettes: broad hunched traps &
 * shoulders, tattered angular jackets/vests, striding armored legs, reaching skeletal/cyber
 * claw arms, gaunt angular skull (`shadeSkull`), neon rim light, and wet-asphalt reflection.
 */
function drawHumanoid3D(ctx, cfg, L) {
  const {
    stride, bob, lean, attacking,
    skinHi, skinMid, skinDark,
    coatHi, coatMid, coatDark,
    pantsHi, pantsDark,
    bootColor = '#161b26',
    tieColor = null,
    vestAccent = null,
    rimColor = null,
    reflectColor = null,
    cyberArmSide = 0,
    cyberEye = null,
    veinColor = null,
    headR = 6.0, torsoW = 14.2, torsoH = 12.2, armLen = 11.0, legH = 9.2,
    eyeColor = '#ffe46c', angry = true,
    hatFn = null, propBackFn = null, propFrontFn = null,
    headOffsetY = 0, skipShadow = false, noMouth = false,
  } = cfg;

  const rim = rimColor || L.rimColor;
  const strideSin = Math.sin(stride);
  const footL = strideSin * 3.2;
  const footR = -strideSin * 3.2;
  const lunge = attacking ? Math.abs(Math.sin(stride * 2.1)) : 0;
  const biteSwing = attacking ? Math.sin(stride * 2.1) * 4.0 : 0;

  if (!skipShadow) {
    drawGroundBase(ctx, torsoW * 0.76, 4.4, L, {
      reflectColor: reflectColor || rim,
      reflectH: 10.5,
      feetSpan: torsoW * 0.27,
      footOffsetL: footL,
      footOffsetR: footR,
    });
  }

  if (propBackFn) propBackFn();

  // 1. Foreshortened 3D Striding Legs (draw trailing leg behind advancing leg!)
  const legOrder = footL < footR
    ? [[-1, footL], [1, footR]]
    : [[1, footR], [-1, footL]];

  for (const [side, fy] of legOrder) {
    const hipX = side * (torsoW * 0.24);
    const hipY = -legH - 1.5;
    const kneeX = hipX + side * 0.7 + lean * 0.14;
    const kneeY = -legH * 0.52 + fy * 0.22;
    const footX = hipX + side * 1.0 + lean * 0.24;
    const footY = -1.6 + fy * 0.45;
    const isBack = fy < 0;
    const lHi = isBack ? lerpColor(pantsHi, '#070a12', 0.34) : pantsHi;
    const lDark = isBack ? lerpColor(pantsDark, '#04060c', 0.36) : pantsDark;

    shadeLimb(ctx, hipX, hipY, kneeX, kneeY, 2.7, 2.25, lHi, lDark, L, isBack ? null : rim);
    shadeLimb(ctx, kneeX, kneeY, footX, footY - 1.4, 2.2, 1.85, lHi, lDark, L, isBack ? null : rim);

    // Tactical knee-pad gleam on advancing leg
    if (!isBack) {
      ctx.fillStyle = rgba(keyTint(lHi, L, 0.35), 0.72);
      ctx.beginPath(); ctx.ellipse(kneeX, kneeY, 1.8, 1.2, 0, 0, Math.PI * 2); ctx.fill();
    }

    // Heavy street/combat boot with top toe highlight
    shadeOrb(ctx, footX + side * 0.5, footY, 3.1, 1.85, side * 0.16,
      lerpColor(bootColor, '#5e6f88', 0.4), bootColor, '#080b12', L, isBack ? null : rim, isBack ? 0 : 0.38);
  }

  // 2. Forward-Leaning Hunched Torso, Broad Traps, Reaching Arms & Sculpted Skull
  ctx.save();
  ctx.translate(lean, bob + lunge * 1.5);

  const ty = -legH - torsoH + 1.4;
  const topW = torsoW * 0.58;
  const botW = torsoW * 0.39;

  // Waist / belt ambient occlusion
  ctx.fillStyle = rgba(atmo('#050810', L, 0.4), 0.68);
  ctx.beginPath();
  ctx.ellipse(0, ty + torsoH - 0.5, botW * 1.1, 2.4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Broad hunched upper-back/traps mound visible behind skull (sells elevated 3/4 view!)
  shadeOrb(ctx, 0, ty + 1.4, topW * 0.96, 4.4, 0, coatHi, coatMid, coatDark, L, rim, 0.52);

  // Tapered angular street/tactical torso coat with ragged asymmetric hem
  const torsoGrad = ctx.createLinearGradient(-topW, ty - 2, topW, ty + torsoH);
  torsoGrad.addColorStop(0, keyTint(coatHi, L, 0.22));
  torsoGrad.addColorStop(0.48, atmo(coatMid, L, 0.45));
  torsoGrad.addColorStop(1, atmo(coatDark, L, 0.52));

  ctx.fillStyle = torsoGrad;
  ctx.beginPath();
  ctx.moveTo(-topW, ty + 1.8);
  ctx.lineTo(-topW * 0.5, ty - 1.6);
  ctx.lineTo(topW * 0.5, ty - 1.6);
  ctx.lineTo(topW, ty + 1.8);
  ctx.lineTo(botW + 0.6, ty + torsoH - 0.8);
  ctx.lineTo(botW * 0.35, ty + torsoH + 1.2);
  ctx.lineTo(-botW * 0.25, ty + torsoH - 0.5);
  ctx.lineTo(-botW - 0.5, ty + torsoH + 0.8);
  ctx.closePath();
  ctx.fill();

  // High collar lapels & jacket fold shading
  ctx.strokeStyle = rgba(atmo('#050810', L, 0.4), 0.48);
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-topW * 0.55, ty + 1.2); ctx.lineTo(-botW * 0.32, ty + torsoH - 0.8);
  ctx.moveTo(topW * 0.55, ty + 1.2); ctx.lineTo(botW * 0.32, ty + torsoH - 0.8);
  ctx.stroke();

  // Crisp Cyberpunk neon rim along upper right shoulder & coat flank
  ctx.strokeStyle = rgba(emissive(rim, L), 0.68 * (1 - L.fog * 0.28));
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-topW * 0.2, ty - 1.4);
  ctx.lineTo(topW * 0.5, ty - 1.4);
  ctx.lineTo(topW, ty + 2.0);
  ctx.lineTo(botW + 0.5, ty + torsoH * 0.74);
  ctx.stroke();

  if (vestAccent) {
    ctx.strokeStyle = rgba(emissive(vestAccent, L), 0.82);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-topW * 0.54, ty + 3.2); ctx.lineTo(topW * 0.54, ty + 3.2);
    ctx.stroke();
  }
  if (tieColor) {
    ctx.fillStyle = atmo('#d0cdc0', L, 0.45);
    ctx.beginPath();
    ctx.moveTo(-2.4, ty + 1.6); ctx.lineTo(2.4, ty + 1.6); ctx.lineTo(0, ty + 5.8); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = atmo(tieColor, L, 0.4);
    ctx.beginPath();
    ctx.moveTo(-1.0, ty + 2.2); ctx.lineTo(1.0, ty + 2.2);
    ctx.lineTo(1.4, ty + 8.8); ctx.lineTo(0, ty + 10.6); ctx.lineTo(-1.4, ty + 8.8);
    ctx.closePath();
    ctx.fill();
  }

  // 3. Articulated Reaching / Clawing Arms
  for (const side of [-1, 1]) {
    const shX = side * (topW + 0.5);
    const shY = ty + 2.4;
    const reachY = attacking
      ? armLen * 0.94 + biteSwing * side * 0.65
      : armLen * 0.78 + Math.sin(stride + side * 1.3) * 2.3;
    const elbowX = shX + side * (attacking ? 2.5 : 1.8);
    const elbowY = shY + reachY * 0.46;
    const handX = shX + side * (attacking ? 0.4 : 2.1);
    const handY = shY + reachY;
    const isCyber = cyberArmSide === side;

    ctx.fillStyle = rgba('#04060c', 0.48);
    ctx.beginPath(); ctx.arc(shX - side * 0.8, shY + 1.2, 2.4, 0, Math.PI * 2); ctx.fill();

    shadeLimb(ctx, shX, shY, elbowX, elbowY, 2.35, 1.85,
      isCyber ? '#9bb2c2' : coatHi, isCyber ? '#283342' : coatDark, L, side > 0 ? rim : null);

    shadeLimb(ctx, elbowX, elbowY, handX, handY, 1.8, 1.4,
      isCyber ? '#c8dae8' : skinHi, isCyber ? '#2e3c4e' : skinDark, L, isCyber ? rim : null);

    if (isCyber) {
      ctx.fillStyle = emissive(rim, L);
      ctx.beginPath(); ctx.arc(elbowX, elbowY, 1.15, 0, Math.PI * 2); ctx.fill();
    }

    shadeOrb(ctx, handX, handY + 0.8, 2.1, 1.9, side * 0.2,
      isCyber ? '#e2eef6' : skinHi, isCyber ? '#768c9e' : skinMid, isCyber ? '#222d3a' : skinDark, L, rim, 0.38);

    if (attacking) {
      ctx.strokeStyle = rgba(isCyber ? '#d8f8ff' : '#e8e0c8', 0.82);
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(handX - 1.2, handY + 1.9); ctx.lineTo(handX - 1.7, handY + 4.6);
      ctx.moveTo(handX + 0.2, handY + 2.1); ctx.lineTo(handX + 0.2, handY + 5.0);
      ctx.moveTo(handX + 1.4, handY + 1.9); ctx.lineTo(handX + 1.9, handY + 4.4);
      ctx.stroke();
    }
  }

  // 4. Deep Ambient Occlusion Cast by Chin onto Upper Chest
  const hy = ty - headR * 0.50 + headOffsetY + lunge * 1.4;
  ctx.fillStyle = rgba(atmo('#04070e', L, 0.4), 0.62);
  ctx.beginPath();
  ctx.ellipse(0, hy + headR * 0.92, headR * 0.82, headR * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();

  // 5. Elevated 3/4 Gaunt Sculpted Bio-Horror Skull
  shadeSkull(ctx, 0, hy, headR, lean, skinHi, skinMid, skinDark, L, rim);

  drawBioFace3D(ctx, 0, hy, headR, {
    eyeColor, cyberEye, angry, biting: attacking, veinColor, noMouth,
  }, L);

  if (hatFn) hatFn(0, hy, headR);
  if (propFrontFn) propFrontFn(ty, hy, headR);

  ctx.restore();
}

// =========================================================================
// 18 ICONIC REGULAR ZOMBIES + mini_rusher (CYBERPUNK 2077 × GTA 6 3D ART)
// =========================================================================

// 1. Walker (Night-City Street Drifter — torn corporate jacket, red tie, chrome forearm)
function drawWalker(ctx, t, attacking, _enemy, L) {
  const stride = t * 5.2;
  drawHumanoid3D(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.7, lean: Math.sin(stride) * 1.2, attacking,
    skinHi: '#9ac07e', skinMid: '#648b52', skinDark: '#2a3e28',
    coatHi: '#625654', coatMid: '#3a3338', coatDark: '#19161e',
    pantsHi: '#3d4c64', pantsDark: '#161e2c',
    tieColor: '#d8303b', cyberArmSide: 1, eyeColor: '#ffe36e', cyberEye: '#46f0ff',
    veinColor: '#58c47a', reflectColor: L.rimColor,
    headR: 6.1, torsoW: 13.8, torsoH: 11.8, armLen: 10.6, legH: 8.8,
    hatFn: (hx, hy, r) => {
      ctx.strokeStyle = atmo('#1a1720', L, 0.45);
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx - 2.8, hy - r * 0.82); ctx.quadraticCurveTo(hx - 4.2, hy - r - 2.4, hx - 1.4, hy - r - 1.6);
      ctx.moveTo(hx + 0.6, hy - r * 0.88); ctx.quadraticCurveTo(hx + 3.0, hy - r - 3.0, hx + 4.2, hy - r - 1.0);
      ctx.stroke();
      ctx.strokeStyle = rgba(emissive('#48e8ff', L), 0.62);
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.32, hy - r * 0.60); ctx.lineTo(hx + r * 0.68, hy - r * 0.14);
      ctx.stroke();
    },
  }, L);
}

// 2. Swift Hyena (Cyber-Feral Razor Hound — chrome spine ribs, snarling elongated muzzle!)
function drawHyena(ctx, t, attacking, _enemy, L) {
  const gallop = t * 12.2;
  const bounce = Math.abs(Math.sin(gallop)) * -2.8;
  const rim = lerpColor(L.rimColor, '#ff9c38', 0.5);

  drawGroundBase(ctx, 12.0, 4.0, L, { lift: -bounce, reflectColor: '#ff9632', reflectH: 9 });
  ctx.save();
  ctx.translate(0, bounce);

  // Scrawny cyber-augmented sprinting legs
  for (const [lx, hy0, ph, back] of [[-7.2, -9.8, 0, true], [7.2, -9.8, 3.1, true], [-4.5, -8.0, 1.5, false], [4.5, -8.0, 4.6, false]]) {
    const sy = Math.sin(gallop + ph) * 3.4;
    shadeLimb(ctx, lx, hy0, lx * 1.1, -1.5 + sy * 0.48, 1.9, 1.15,
      back ? '#584034' : '#a87d56', back ? '#201612' : '#362218', L, back ? null : rim);
  }

  // Hunched gaunt predator body
  shadeOrb(ctx, 0, -10.8, 11.0, 6.4, 0.06, '#c29062', '#744c34', '#261612', L, rim, 0.70);

  // Dark hyena spots + armored chrome dorsal spine vertebrae & amber nodes
  ctx.fillStyle = rgba(atmo('#22120c', L, 0.4), 0.74);
  for (const [sx, sy, sr] of [[-5.2, -11.5, 1.6], [4.2, -12.2, 1.5], [6.2, -9.0, 1.4], [-2.2, -8.5, 1.3]]) {
    ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
  }
  for (const sy of [-15.8, -13.4, -11.0]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(-2.4, sy + 1.2); ctx.lineTo(0, sy - 2.4); ctx.lineTo(2.4, sy + 1.2); ctx.closePath();
    }, -2.4, sy - 2.4, 2.4, sy + 1.2, '#c8dae6', '#607080', '#1e2632', L);
  }
  ctx.fillStyle = emissive('#ffaa38', L);
  ctx.beginPath(); ctx.arc(0, -14.6, 1.15, 0, Math.PI * 2); ctx.arc(0, -11.8, 1.0, 0, Math.PI * 2); ctx.fill();

  // Snarling angular feral wolf-hyena head thrust forward
  const hy = -10.4 + (attacking ? 2.8 : 0);
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 3.2, hy - 3.4);
      ctx.lineTo(s * 7.6, hy - 10.6);
      ctx.lineTo(s * 0.8, hy - 5.2);
      ctx.closePath();
    }, s * 1, hy - 10.6, s * 7.6, hy - 3.4, '#c08e60', '#744c32', '#261812', L, s > 0 ? rim : null);
  }

  // Tapered predatory snout skull
  shadeSkull(ctx, 0, hy, 6.2, 0, '#c6986a', '#82563a', '#301d14', L, rim);
  ctx.strokeStyle = atmo('#728496', L, 0.45);
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(0, hy + 2.6, 4.8, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();

  drawBioFace3D(ctx, 0, hy - 0.3, 5.6, { eyeColor: '#ffea4c', cyberEye: '#ff3438', angry: true, biting: attacking }, L);
  ctx.restore();
}

// 3. Heavy Zombie (Hydraulic Exo-Harness Wrecking Bruiser — knockback immune!)
function drawHeavy(ctx, t, attacking, _enemy, L) {
  const stride = t * 3.5;
  const stomp = Math.abs(Math.sin(stride)) * -2.2;
  const slam = attacking ? Math.sin(t * 7.5) * 6.5 : 0;
  const rim = lerpColor(L.rimColor, '#ffaa44', 0.38);

  drawGroundBase(ctx, 16.5, 6.2, L, {
    reflectColor: '#ff9632', reflectH: 13, feetSpan: 7.0,
    footOffsetL: Math.sin(stride) * 2.5, footOffsetR: -Math.sin(stride) * 2.5,
  });

  // Heavy hydraulic armored legs
  for (const s of [-1, 1]) {
    const sy = s * Math.sin(stride) * 2.4;
    shadePlate(ctx, () => {
      rRect(ctx, s * 6.8 - 4.4, -12.8 + Math.min(0, sy), 8.8, 11.4, 2.8);
    }, s * 6.8 - 4.4, -12.8, s * 6.8 + 4.4, -1, '#6c7e90', '#36424e', '#141a24', L, s > 0 ? rim : null);
    ctx.fillStyle = atmo('#c2d4e0', L, 0.4);
    ctx.fillRect(s * 6.8 - 2.0, -7.8 + Math.min(0, sy), 4.0, 2.0);
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.1, stomp);

  // Colossal hunched mutated chest & armored shoulder rig
  shadeOrb(ctx, 0, -22.0, 15.6, 13.6, 0, '#96b482', '#506948', '#1b281e', L, rim, 0.65);

  ctx.strokeStyle = rgba(atmo('#202e20', L, 0.45), 0.58);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-7.5, -23); ctx.quadraticCurveTo(0, -18.5, 7.5, -23);
  ctx.moveTo(-6, -18); ctx.quadraticCurveTo(0, -14.5, 6, -18);
  ctx.stroke();

  // Heavy industrial demolition chain across torso
  ctx.strokeStyle = atmo('#8ea0b0', L, 0.45);
  ctx.lineWidth = 2.6;
  ctx.setLineDash?.([3.2, 2.0]);
  ctx.beginPath(); ctx.moveTo(-11, -30.5); ctx.lineTo(11, -12); ctx.stroke();
  ctx.setLineDash?.([]);

  // Massive bolted steel shoulder pauldron + caution stripe + amber beacon
  shadePlate(ctx, () => {
    rRect(ctx, -16.8, -33.0, 12.2, 9.4, 3.0);
  }, -16.8, -33, -4.6, -23.5, '#9eb2be', '#4c5c6a', '#1b232c', L, rim);
  ctx.fillStyle = atmo('#f2b638', L, 0.4);
  ctx.fillRect(-15.2, -26.8, 9.2, 2.2);
  drawGlow(ctx, -12.6, -33.0, 5.2, '#ffae38', 0.70);
  ctx.fillStyle = emissive('#ffd86b', L);
  ctx.beginPath(); ctx.arc(-12.6, -33.0, 1.7, 0, Math.PI * 2); ctx.fill();

  // Hydraulic piston wrecking gauntlets
  for (const s of [-1, 1]) {
    const fy = -16.5 + (s < 0 ? slam : -slam * 0.45);
    shadeLimb(ctx, s * 12.8, -25.5, s * 15.8, fy, 4.4, 4.8, '#829c72', '#263624', L, s > 0 ? rim : null);
    shadeOrb(ctx, s * 16.2, fy + 1.5, 5.0, 5.6, s * 0.14, '#a6b8c6', '#526270', '#1a222a', L, rim, 0.52);
  }

  // Deep-set scarred heavy jaw & angular skull recessed in massive traps
  const hy = -32.2;
  ctx.fillStyle = rgba('#04070c', 0.56);
  ctx.beginPath(); ctx.ellipse(0, hy + 6.4, 7.6, 3.2, 0, 0, Math.PI * 2); ctx.fill();
  shadeSkull(ctx, 0, hy, 6.8, 0, '#9ec286', '#5a7a4c', '#223420', L, rim);
  drawBioFace3D(ctx, 0, hy, 6.6, { eyeColor: '#ffdf5c', angry: true, biting: attacking, veinColor: '#ff7838' }, L);
  ctx.restore();
}

// 4. Twin-Head Zombie (Ripperdoc Bio-Chimera Mauler — twin angular snapping skulls + neural link)
function drawTwoHead(ctx, t, attacking, _enemy, L) {
  const stride = t * 5.6;
  const bob = Math.abs(Math.sin(stride)) * -1.8;
  const rim = lerpColor(L.rimColor, '#ff4c82', 0.45);

  drawGroundBase(ctx, 13.0, 4.6, L, {
    reflectColor: '#ff4478', reflectH: 10, feetSpan: 4.5,
    footOffsetL: Math.sin(stride) * 2.8, footOffsetR: -Math.sin(stride) * 2.8,
  });

  for (const [s, fy] of [[-1, Math.sin(stride) * 2.8], [1, -Math.sin(stride) * 2.8]]) {
    shadeLimb(ctx, s * 4.5, -9.5, s * 4.8, -1.6 + fy * 0.42, 2.7, 2.1, '#4a4262', '#1a1628', L, s > 0 ? rim : null);
    shadeOrb(ctx, s * 5.0, -1.4 + fy * 0.4, 3.0, 1.8, 0, '#363a48', '#1a1e28', '#080a10', L);
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.0, bob);

  // Broad stitched crimson-burgundy bio-coat with ragged hem
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-10.4, -20.5); ctx.lineTo(10.4, -20.5);
    ctx.lineTo(8.2, -7.8); ctx.lineTo(2.0, -9.4); ctx.lineTo(-2.5, -7.5); ctx.lineTo(-8.4, -8.5);
    ctx.closePath();
  }, -10.5, -21, 10.5, -8, '#904c62', '#522436', '#200c18', L, rim);

  // Glowing surgical suture seam splitting chest
  ctx.strokeStyle = rgba(emissive('#ff6488', L), 0.78);
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(0, -19.5); ctx.lineTo(0, -9.5); ctx.stroke();

  // Rapid slashing outstretched arms
  for (const s of [-1, 1]) {
    const sw = Math.sin(t * 9.5 + s * 1.6) * 3.0;
    shadeLimb(ctx, s * 9.6, -18.5, s * 12.2, -10.2 + sw, 2.5, 1.9, '#96cc72', '#36582a', L, s > 0 ? rim : null);
    shadeOrb(ctx, s * 12.4, -9.5 + sw, 2.4, 2.2, s * 0.25, '#a6da7e', '#609046', '#263e1c', L, rim, 0.42);
  }

  // Neural bridge power conduit linking the twin skulls!
  const hyL = -25.8 + Math.sin(t * 7.2) * 1.3;
  const hyR = -25.8 + Math.sin(t * 7.2 + 1.9) * 1.3;
  ctx.strokeStyle = emissive('#46f0ff', L);
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  ctx.moveTo(-4.4, hyL - 2.2);
  ctx.quadraticCurveTo(0, Math.min(hyL, hyR) - 6.8, 4.4, hyR - 2.2);
  ctx.stroke();

  // Twin distinct sculpted gaunt mutant skulls!
  for (const [side, hy, phase] of [[-1, hyL, 0], [1, hyR, 1.9]]) {
    const hx = side * 6.2;
    ctx.fillStyle = rgba('#06080f', 0.52);
    ctx.beginPath(); ctx.ellipse(hx, hy + 5.0, 5.0, 2.2, 0, 0, Math.PI * 2); ctx.fill();
    shadeSkull(ctx, hx, hy, 5.4, side * 1.8,
      side < 0 ? '#a8d87e' : '#94c474',
      side < 0 ? '#669446' : '#56803c',
      '#263e1a', L, rim);
    drawBioFace3D(ctx, hx, hy, 5.1, {
      eyeColor: side < 0 ? '#ffea68' : '#ff6c54',
      cyberEye: side < 0 ? '#46f0ff' : '#ffea68',
      angry: true,
      biting: attacking || Math.sin(t * 8 + phase) > 0.25,
    }, L);
  }
  ctx.restore();
}

// 5. Carrion Crow (Bio-Mechanical Night-City Raven — AIRBORNE!)
function drawCrow(ctx, t, attacking, _enemy, L) {
  const flap = Math.sin(t * 15.5);
  const wingLift = flap * 8.8;
  const rim = lerpColor(L.rimColor, '#b064ff', 0.42);

  ctx.save();
  ctx.translate(0, -10);

  // Swept razor-edged cyber-feathered wings with mechanical flight vanes
  for (const s of [-1, 1]) {
    const tipX = s * 18.8;
    const tipY = -3.0 + wingLift;
    const wg = ctx.createLinearGradient(0, -5, tipX, tipY);
    wg.addColorStop(0, keyTint('#625684', L, 0.2));
    wg.addColorStop(0.55, atmo('#2c2442', L, 0.45));
    wg.addColorStop(1, atmo('#110d1e', L, 0.5));
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.moveTo(s * 2.8, -2.5);
    ctx.quadraticCurveTo(s * 12.0, -8.6 + wingLift * 0.55, tipX, tipY);
    ctx.lineTo(s * 14.6, 2.4 + wingLift * 0.72);
    ctx.lineTo(s * 11.2, 0.8 + wingLift * 0.45);
    ctx.lineTo(s * 8.4, 3.6 + wingLift * 0.3);
    ctx.lineTo(s * 3.8, 4.4);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = rgba(emissive(rim, L), 0.76 * (1 - L.fog * 0.25));
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(s * 3.0, -2.5);
    ctx.quadraticCurveTo(s * 11.8, -8.2 + wingLift * 0.55, tipX, tipY);
    ctx.stroke();

    // Micro wing-root thruster glow
    drawGlow(ctx, s * 5.8, -1.8 + wingLift * 0.16, 3.8, '#48e8ff', 0.54);
  }

  // Tail stabilizer fins
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-4.4, -5.0); ctx.lineTo(4.4, -5.0); ctx.lineTo(2.4, -12.4); ctx.lineTo(-2.4, -12.4); ctx.closePath();
  }, -4.4, -12.4, 4.4, -5.0, '#4a4066', '#241e38', '#100c1a', L, rim);

  // Sleek iridescent raven chassis
  shadeOrb(ctx, 0, -0.5, 6.2, 7.8, 0, '#6c5e8e', '#322848', '#141022', L, rim, 0.74);

  // Razor-sharp hooked titanium-ivory beak pointing downward toward fence
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-2.8, 4.8); ctx.lineTo(2.8, 4.8); ctx.lineTo(0, 12.0 + (attacking ? 2.2 : 0)); ctx.closePath();
  }, -2.8, 4.8, 2.8, 12.2, '#f6e8ba', '#b49c68', '#4c3e26', L, '#fff2c8');

  // Piercing crimson scanner eyes
  for (const s of [-1, 1]) {
    drawGlow(ctx, s * 2.5, 1.8, 4.0, '#ff3442', 0.80);
    ctx.fillStyle = emissive('#ff4248', L);
    ctx.beginPath(); ctx.ellipse(s * 2.5, 1.8, 1.8, 1.15, s * -0.25, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(s * 2.5, 1.6, 0.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// 6. Mutant Wasp (Bio-Drone Venom Hornet — AIRBORNE + RANGED)
function drawWasp(ctx, t, attacking, _enemy, L) {
  const buzz = Math.sin(t * 34);
  const venomCol = attacking ? '#ccff38' : '#8ef036';

  ctx.save();
  ctx.translate(0, -11);

  for (const s of [-1, 1]) {
    ctx.save();
    ctx.rotate(s * (0.26 + buzz * 0.24));
    const wg = ctx.createLinearGradient(0, -4, s * 17, -2);
    wg.addColorStop(0, rgba('#c8fbff', 0.74));
    wg.addColorStop(0.55, rgba('#52dcf4', 0.34));
    wg.addColorStop(1, rgba('#a872ff', 0.18));
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.ellipse(s * 11.0, -3.5, 8.4, 3.7, s * -0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(emissive('#98f6ff', L), 0.78);
    ctx.lineWidth = 0.95;
    ctx.stroke();
    ctx.restore();
  }

  shadeOrb(ctx, 0, -2.2, 6.5, 8.6, 0, '#ffe858', '#d48d18', '#482806', L, '#ffe878', 0.74);

  ctx.strokeStyle = atmo('#141216', L, 0.45);
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-5.8, -6.2); ctx.quadraticCurveTo(0, -4.4, 5.8, -6.2);
  ctx.moveTo(-6.2, -1.6); ctx.quadraticCurveTo(0, 0.4, 6.2, -1.6);
  ctx.stroke();

  drawGlow(ctx, 0, 9.6, attacking ? 7.8 : 4.8, venomCol, attacking ? 0.85 : 0.48);
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-2.6, 5.2); ctx.lineTo(2.6, 5.2); ctx.lineTo(0, 12.4 + (attacking ? 1.5 : 0)); ctx.closePath();
  }, -2.6, 5.2, 2.6, 12.4, '#e2ff7c', venomCol, '#265c14', L, venomCol);

  for (const s of [-1, 1]) {
    drawGlow(ctx, s * 3.2, 2.2, 4.2, '#ff3444', 0.65);
    shadeOrb(ctx, s * 3.2, 2.2, 2.3, 2.7, s * 0.2, '#ff7878', '#e62432', '#520810', L, '#ff9898', 0.55);
  }
  ctx.restore();
}

// 7. Basketball Zombie (Neon Streetball Cyber-Hoopster — RANGED)
function drawBasketball(ctx, t, attacking, _enemy, L) {
  const stride = t * 5.4;
  drawHumanoid3D(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.8, lean: Math.sin(stride) * 1.1, attacking,
    skinHi: '#9ac87a', skinMid: '#62904a', skinDark: '#2a4224',
    coatHi: '#ec443c', coatMid: '#ab1d20', coatDark: '#480b12',
    pantsHi: '#2a3040', pantsDark: '#12151e',
    rimColor: '#ff9642', reflectColor: '#ff7028', cyberArmSide: -1,
    headR: 6.0, torsoW: 13.8, torsoH: 12.0, armLen: 10.6, legH: 8.8, eyeColor: '#ffea68', angry: true,
    hatFn: (hx, hy, r) => {
      shadePlate(ctx, () => {
        rRect(ctx, hx - r * 0.96, hy - r * 0.58, r * 1.92, 2.6, 1.1);
      }, hx - r, hy - r * 0.6, hx + r, hy - r * 0.2, '#ffffff', '#d8dee8', '#788496', L, '#ff5c48');
      ctx.fillStyle = emissive('#ff4838', L);
      ctx.fillRect(hx - r * 0.72, hy - r * 0.48, r * 1.44, 0.9);
    },
    propFrontFn: (ty, hy) => {
      ctx.fillStyle = atmo('#f8f2e0', L, 0.4);
      ctx.fillRect(-2.6, ty + 3.4, 5.2, 4.4);
      ctx.fillStyle = atmo('#b01c22', L, 0.4);
      ctx.fillRect(-1.2, ty + 4.4, 2.4, 2.4);

      const bx = attacking ? 0 : 10.0;
      const by = attacking ? hy - 10.8 : ty + 4.6 + Math.abs(Math.sin(t * 7.0)) * 3.8;
      if (attacking) drawGlow(ctx, bx, by, 9.2, '#ff8828', 0.68);
      shadeOrb(ctx, bx, by, 5.3, 5.3, 0, '#ffc258', '#eb6218', '#681e06', L, '#ffd278', 0.76);
      ctx.strokeStyle = rgba('#240d06', 0.78);
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(bx - 5.0, by); ctx.quadraticCurveTo(bx, by + 1.6, bx + 5.0, by);
      ctx.moveTo(bx, by - 5.0); ctx.quadraticCurveTo(bx - 1.6, by, bx, by + 5.0);
      ctx.stroke();
    },
  }, L);
}

// 8. Tennis Zombie (Holo-Court Cyber-Ace — ANTI-GUN -50% BALLISTIC)
function drawTennis(ctx, t, attacking, _enemy, L) {
  const stride = t * 6.0;
  drawHumanoid3D(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.8, lean: Math.sin(stride) * 1.0, attacking,
    skinHi: '#9cd082', skinMid: '#629650', skinDark: '#2a4626',
    coatHi: '#f4f8fc', coatMid: '#b6c8d6', coatDark: '#4c6072',
    pantsHi: '#24664e', pantsDark: '#0f3024',
    vestAccent: '#44f08e', rimColor: '#58ff9c', reflectColor: '#48f088',
    headR: 5.9, torsoW: 13.4, torsoH: 11.6, armLen: 10.4, legH: 8.8, eyeColor: '#d8ff58', angry: true,
    hatFn: (hx, hy, r) => {
      drawGlow(ctx, hx, hy - r * 0.24, 7.5, '#38f288', 0.44);
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.ellipse(hx, hy - r * 0.34, r * 1.22, 3.0, 0, Math.PI * 0.92, Math.PI * 2.08);
        ctx.closePath();
      }, hx - r, hy - r, hx + r, hy, '#86ffba', '#28c46a', '#0c522c', L, '#9effc8');
    },
    propFrontFn: (ty) => {
      const swing = attacking ? Math.sin(t * 16) * 0.72 : 0.24;
      ctx.save();
      ctx.translate(9.6, ty + 4.4);
      ctx.rotate(swing);
      shadeLimb(ctx, 0, 4.5, 0, -5.8, 1.3, 1.1, '#9ab0c0', '#24303a', L);
      drawGlow(ctx, 0, -11.2, 7.8, '#8eff4c', attacking ? 0.58 : 0.30);
      ctx.fillStyle = rgba('#b2ff58', 0.28);
      ctx.strokeStyle = emissive('#34e880', L);
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.ellipse(0, -11.2, 5.0, 6.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = rgba('#d8ff98', 0.46);
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.moveTo(-4, -11.2); ctx.lineTo(4, -11.2);
      ctx.moveTo(0, -16.8); ctx.lineTo(0, -5.6);
      ctx.stroke();
      drawGlow(ctx, -5.4, -10.4, 4.8, '#eaff44', 0.68);
      shadeOrb(ctx, -5.4, -10.4, 2.4, 2.4, 0, '#ffff96', '#dff02c', '#6e8010', L, '#ffffff', 0.62);
      ctx.restore();
    },
  }, L);
}

// 9. Antenna Zombie (High-Voltage Relay Conduit — LONG-RANGE ELECTRIC)
function drawAntenna(ctx, t, attacking, _enemy, L) {
  const stride = t * 4.8;
  const elecPulse = 0.65 + 0.35 * Math.sin(t * 20);
  drawHumanoid3D(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.4, lean: Math.sin(stride) * 0.8, attacking,
    skinHi: '#8ac4a4', skinMid: '#4c846c', skinDark: '#1c3a32',
    coatHi: '#566884', coatMid: '#2e3a50', coatDark: '#131926',
    pantsHi: '#263044', pantsDark: '#101622',
    vestAccent: '#5cf2ff', rimColor: '#58f2ff', reflectColor: '#48e8ff',
    cyberArmSide: 1, headR: 6.1, torsoW: 13.8, torsoH: 12.0, armLen: 10.6, legH: 8.8, eyeColor: '#76f8ff', angry: true,
    hatFn: (hx, hy, r) => {
      shadeOrb(ctx, hx, hy - r * 0.84, 4.2, 1.9, 0, '#9cb0c4', '#4a5a6c', '#1c2430', L);
      shadeLimb(ctx, hx, hy - r * 0.9, hx, hy - r - 13.0, 1.45, 0.95, '#d0e2f0', '#384654', L, '#78f4ff');
      for (const [ryOff, hw] of [[5.0, 5.5], [8.8, 3.8]]) {
        ctx.strokeStyle = emissive('#ffd84c', L);
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(hx, hy - r - ryOff, hw, 1.5, 0, 0, Math.PI * 2); ctx.stroke();
      }
      const orbY = hy - r - 13.4;
      const orbR = 2.8 + (attacking ? 1.8 : 0.7) * elecPulse;
      drawGlow(ctx, hx, orbY, orbR * 3.0, '#4ef2ff', attacking ? 0.86 : 0.56);
      shadeOrb(ctx, hx, orbY, orbR, orbR, 0, '#ffffff', '#72f6ff', '#1688b8', L, '#fff278', 0.86);
      if (attacking || Math.floor(t * 14) % 2 === 0) {
        ctx.strokeStyle = emissive('#fff078', L);
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.moveTo(hx - orbR, orbY); ctx.lineTo(hx - orbR - 3.6, orbY - 2.2 + Math.sin(t * 36) * 2.5);
        ctx.moveTo(hx + orbR, orbY); ctx.lineTo(hx + orbR + 3.6, orbY + 1.8 - Math.sin(t * 32) * 2.5);
        ctx.stroke();
      }
    },
  }, L);
}

// 10. Riot Shield Zombie (NCPD Cyber-Riot Enforcer — curved titanium shield + police strobe!)
function drawShieldZombie(ctx, t, attacking, _enemy, L) {
  const stride = t * 4.2;
  const strobeRed = Math.floor(t * 7.5) % 2 === 0;
  const strobeCol = strobeRed ? '#ff3458' : '#32c8ff';
  drawHumanoid3D(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.3, lean: Math.sin(stride) * 0.6, attacking,
    skinHi: '#8eb67e', skinMid: '#567c4e', skinDark: '#243824',
    coatHi: '#3d526c', coatMid: '#223042', coatDark: '#0e1620',
    pantsHi: '#243040', pantsDark: '#0e141e',
    rimColor: strobeCol, reflectColor: strobeCol,
    headR: 6.4, torsoW: 14.4, torsoH: 12.2, eyeColor: '#72f0ff', angry: true,
    hatFn: (hx, hy, r) => {
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.arc(hx, hy - 1.0, r * 1.15, Math.PI * 0.96, Math.PI * 2.04);
        ctx.quadraticCurveTo(hx, hy + 0.5, hx - r * 1.15, hy - 1.0);
        ctx.closePath();
      }, hx - r, hy - r * 1.2, hx + r, hy + 1, '#586c82', '#283646', '#101822', L, strobeCol);
      drawGlow(ctx, hx, hy - r * 1.04, 6.5, strobeCol, 0.74);
      ctx.fillStyle = emissive(strobeCol, L);
      rRect(ctx, hx - 3.2, hy - r * 1.16, 6.4, 2.0, 0.8);
      ctx.fill();
    },
    propFrontFn: (ty) => {
      const sx = -13.4;
      const sy = ty - 2.4;
      const sw = 26.8;
      const sh = 19.0;
      const shieldGrad = ctx.createLinearGradient(sx, sy, sx + sw, sy + sh);
      shieldGrad.addColorStop(0, keyTint('#dce8f4', L, 0.22));
      shieldGrad.addColorStop(0.32, atmo('#8ea4b8', L, 0.42));
      shieldGrad.addColorStop(0.68, atmo('#4c6074', L, 0.48));
      shieldGrad.addColorStop(1, atmo('#1e2a36', L, 0.52));

      rRect(ctx, sx, sy, sw, sh, 4.0);
      ctx.fillStyle = shieldGrad;
      ctx.fill();

      rRect(ctx, sx + 1.8, sy + 1.8, sw - 3.6, sh - 3.6, 2.6);
      ctx.strokeStyle = rgba('#eaf6ff', 0.34);
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.fillStyle = rgba('#ffffff', 0.14);
      ctx.beginPath();
      ctx.moveTo(sx + 2, sy + 9); ctx.lineTo(sx + 10, sy + 1);
      ctx.lineTo(sx + 15, sy + 1); ctx.lineTo(sx + 2, sy + 14);
      ctx.closePath();
      ctx.fill();

      rRect(ctx, sx + 4.8, sy + 3.4, sw - 9.6, 4.4, 1.4);
      ctx.fillStyle = '#0c1824';
      ctx.fill();
      const vpGrad = ctx.createLinearGradient(sx + 5, sy + 3.4, sx + sw - 5, sy + 7.8);
      vpGrad.addColorStop(0, rgba('#6ef0ff', 0.85));
      vpGrad.addColorStop(0.5, rgba('#1c7496', 0.65));
      vpGrad.addColorStop(1, rgba('#a2fbff', 0.92));
      ctx.fillStyle = vpGrad;
      ctx.fillRect(sx + 6.0, sy + 4.4, sw - 12.0, 2.4);

      ctx.fillStyle = atmo('#f2bc3c', L, 0.38);
      ctx.fillRect(sx + 3.6, sy + sh - 5.2, sw - 7.2, 2.3);
      ctx.fillStyle = rgba('#121820', 0.65);
      for (let k = 0; k < 4; k++) ctx.fillRect(sx + 5.2 + k * 4.6, sy + sh - 5.2, 1.8, 2.3);

      ctx.strokeStyle = rgba(emissive('#5cf0ff', L), 0.72 * (1 - L.fog * 0.25));
      ctx.lineWidth = 1.15;
      rRect(ctx, sx, sy, sw, sh, 4.0);
      ctx.stroke();
    },
  }, L);
}

// 11. Armored Zombie (Militech Exo-Trooper Vanguard — angular juggernaut helm + cyan core)
function drawArmored(ctx, t, attacking, _enemy, L) {
  const stride = t * 4.4;
  drawHumanoid3D(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.4, lean: Math.sin(stride) * 0.8, attacking,
    skinHi: '#8eb678', skinMid: '#567a48', skinDark: '#243820',
    coatHi: '#96aabe', coatMid: '#526476', coatDark: '#1e2834',
    pantsHi: '#425262', pantsDark: '#18202a',
    vestAccent: '#56e8ff', rimColor: '#5cf0ff', reflectColor: '#48dcff',
    headR: 7.4, torsoW: 15.6, torsoH: 12.6, armLen: 10.6, legH: 8.6,
    eyeColor: '#7cf4ff', angry: true, noMouth: true,
    hatFn: (hx, hy, r) => {
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(hx - r * 0.88, hy - r * 1.12);
        ctx.lineTo(hx + r * 0.88, hy - r * 1.12);
        ctx.lineTo(hx + r * 1.12, hy + r * 0.34);
        ctx.lineTo(hx + r * 0.62, hy + r * 0.82);
        ctx.lineTo(hx - r * 0.62, hy + r * 0.82);
        ctx.lineTo(hx - r * 1.12, hy + r * 0.34);
        ctx.closePath();
      }, hx - r, hy - r * 1.15, hx + r, hy + r * 0.8, '#e2eef8', '#8ea4b6', '#2e3c4c', L, '#6cf2ff');

      shadeOrb(ctx, hx, hy - r * 1.05, r * 0.86, 2.4, 0, '#f2f9ff', '#b4c8d8', '#5c7082', L, '#8cf4ff', 0.45);

      rRect(ctx, hx - 5.4, hy - 2.0, 10.8, 3.6, 1.3);
      ctx.fillStyle = '#09111a';
      ctx.fill();
      const eyeC = attacking ? '#ffe868' : '#6cf4ff';
      drawGlow(ctx, hx, hy - 0.2, 6.2, eyeC, 0.58);
      ctx.fillStyle = emissive(eyeC, L);
      ctx.fillRect(hx - 3.8, hy - 0.9, 2.9, 1.5);
      ctx.fillRect(hx + 0.9, hy - 0.9, 2.9, 1.5);
    },
    propFrontFn: (ty) => {
      for (const s of [-1, 1]) {
        shadeOrb(ctx, s * 9.0, ty + 2.6, 4.4, 5.0, s * 0.2, '#dcebf6', '#7e94a8', '#2a3846', L, '#6ef2ff', 0.62);
      }
      drawGlow(ctx, 0, ty + 5.8, 5.4, '#58ecff', 0.54);
      ctx.fillStyle = emissive('#98f8ff', L);
      ctx.beginPath();
      ctx.moveTo(0, ty + 3.4); ctx.lineTo(2.4, ty + 5.8); ctx.lineTo(0, ty + 8.2); ctx.lineTo(-2.4, ty + 5.8);
      ctx.closePath();
      ctx.fill();
    },
  }, L);
}

// 12. Bandage Medic (Trauma-Tech Bio-Medic — sterile gauze + glowing emerald nanite cross!)
function drawBandage(ctx, t, attacking, _enemy, L) {
  const stride = t * 4.6;
  const pulse = 0.55 + 0.45 * Math.sin(t * 5.2);

  ctx.save();
  drawGlow(ctx, 0, -2, 16 + pulse * 4, '#36f08c', 0.22 * pulse * (1 - L.fog * 0.35));
  ctx.strokeStyle = rgba(emissive('#58ff9e', L), 0.58 * pulse * (1 - L.fog * 0.3));
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(0, -1.8, 14 + pulse * 3.8, 5.2 + pulse * 1.4, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  drawHumanoid3D(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.4, lean: Math.sin(stride) * 0.8, attacking,
    skinHi: '#dce6cf', skinMid: '#9eb094', skinDark: '#4a5a48',
    coatHi: '#f0eee4', coatMid: '#bdb9ab', coatDark: '#64625a',
    pantsHi: '#908e84', pantsDark: '#464642',
    rimColor: '#56ff9c', reflectColor: '#3ef086',
    headR: 6.1, torsoW: 13.8, torsoH: 12.0, armLen: 10.6, legH: 8.8, eyeColor: '#76ffaa',
    hatFn: (hx, hy, r) => {
      ctx.strokeStyle = rgba(atmo('#5c5b52', L, 0.45), 0.68);
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.88, hy - 3.2); ctx.quadraticCurveTo(hx, hy - 1.8, hx + r * 0.88, hy - 1.4);
      ctx.moveTo(hx - r * 0.72, hy - 5.4); ctx.quadraticCurveTo(hx, hy - 4.2, hx + r * 0.72, hy - 4.0);
      ctx.stroke();
      const wave = Math.sin(t * 7.8) * 3.0;
      ctx.strokeStyle = atmo('#eeeae0', L, 0.42);
      ctx.lineWidth = 2.1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.78, hy - 1.6);
      ctx.quadraticCurveTo(hx + r + 5.2, hy - 1.0 + wave, hx + r + 8.6, hy + 4.0 + wave);
      ctx.stroke();
    },
    propFrontFn: (ty, hy) => {
      drawGlow(ctx, 0, ty + 5.8, 6.2, '#34f288', 0.56);
      ctx.fillStyle = emissive('#4cff96', L);
      ctx.fillRect(-1.4, ty + 2.6, 2.8, 6.6);
      ctx.fillRect(-3.3, ty + 4.5, 6.6, 2.8);

      const fy = hy - 12.8 - pulse * 2.4;
      drawGlow(ctx, 0, fy, 7.2, '#56ff9e', 0.48 * pulse);
      ctx.fillStyle = rgba(emissive('#90ffbe', L), 0.74 + 0.26 * pulse);
      ctx.fillRect(-1.4, fy - 4.0, 2.8, 8.0);
      ctx.fillRect(-4.0, fy - 1.4, 8.0, 2.8);
    },
  }, L);
}

// 13. Flame Zombie (Pyro-Furnace Incinerator — molten slag ribs + roaring 3D flame crown!)
function drawFlameZombie(ctx, t, attacking, _enemy, L) {
  const stride = t * 5.6;
  const flick = Math.sin(t * 18) * 1.9;
  drawHumanoid3D(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.7, lean: Math.sin(stride) * 1.1, attacking,
    skinHi: '#ff9648', skinMid: '#b83c18', skinDark: '#3c100a',
    coatHi: '#5a2b24', coatMid: '#2e1414', coatDark: '#12080a',
    pantsHi: '#2a1a1c', pantsDark: '#100a0c',
    rimColor: '#ff7828', reflectColor: '#ff5618',
    headR: 6.2, torsoW: 14.0, torsoH: 12.0, armLen: 10.6, legH: 8.8,
    eyeColor: '#fff886', veinColor: '#ff8a28', angry: true,
    hatFn: (hx, hy, r) => {
      drawGlow(ctx, hx, hy - r - 3.5, 14.0, '#ff5c18', 0.60);
      const outer = ctx.createLinearGradient(hx, hy - r - 13.5, hx, hy - r * 0.2);
      outer.addColorStop(0, '#ff3410');
      outer.addColorStop(0.55, '#ff7a1c');
      outer.addColorStop(1, '#ffe458');
      ctx.fillStyle = outer;
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.94, hy - r * 0.25);
      ctx.quadraticCurveTo(hx - 6.8, hy - r - 7.5, hx - 3.2 + flick * 0.45, hy - r - 10.0);
      ctx.quadraticCurveTo(hx - 0.5, hy - r - 3.5, hx + flick * 0.65, hy - r - 13.6);
      ctx.quadraticCurveTo(hx + 3.2, hy - r - 4.5, hx + 5.2 - flick * 0.45, hy - r - 8.8);
      ctx.quadraticCurveTo(hx + r, hy - r * 0.5, hx + r * 0.94, hy - r * 0.25);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fff6a6';
      ctx.beginPath();
      ctx.moveTo(hx - 3.6, hy - r * 0.42);
      ctx.quadraticCurveTo(hx, hy - r - 8.8, hx + flick * 0.35, hy - r - 8.0);
      ctx.quadraticCurveTo(hx + 2.4, hy - r - 2.5, hx + 3.6, hy - r * 0.42);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#ffec84';
      for (let k = 0; k < 2; k++) {
        const ey = hy - r - 9 - ((t * 18 + k * 5) % 8);
        const ex = hx + (k === 0 ? -4 : 4) + Math.sin(t * 10 + k) * 2.2;
        ctx.beginPath(); ctx.arc(ex, ey, 1.0, 0, Math.PI * 2); ctx.fill();
      }
    },
    propFrontFn: (ty) => {
      drawGlow(ctx, 0, ty + 5.8, 8.5, '#ff6818', 0.74);
      const cg = ctx.createRadialGradient(0, ty + 5.8, 0.5, 0, ty + 5.8, 4.4);
      cg.addColorStop(0, '#ffffff');
      cg.addColorStop(0.45, '#ffe858');
      cg.addColorStop(1, '#ff4810');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.ellipse(0, ty + 5.8, 3.3, 4.4, 0, 0, Math.PI * 2); ctx.fill();
    },
  }, L);
}

// 14. Thunder Lizard (Volt-Stalker Cyber-Raptor — electric cobalt scales + gold capacitor crest!)
function drawLizard(ctx, t, attacking, _enemy, L) {
  const dash = t * 11.2;
  const bob = Math.abs(Math.sin(dash)) * -2.2;
  const rim = '#5cf4ff';

  drawGroundBase(ctx, 12.2, 4.2, L, { lift: -bob, reflectColor: '#4eeeff', reflectH: 10 });
  ctx.save();
  ctx.translate(0, bob);

  // Whipping segmented cyber-tail trailing electric sparks
  const tailSway = Math.sin(t * 14) * 4.6;
  ctx.strokeStyle = atmo('#1a5476', L, 0.45);
  ctx.lineWidth = 4.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -14); ctx.quadraticCurveTo(tailSway, -21, -tailSway * 0.85, -25.8);
  ctx.stroke();
  ctx.strokeStyle = rgba(emissive('#78f6ff', L), 0.78);
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Glowing golden dorsal capacitor fin spikes
  for (const sy of [-18.8, -14.8, -10.8]) {
    drawGlow(ctx, 0, sy - 2.6, 4.4, '#ffe852', 0.44);
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(-2.2, sy); ctx.lineTo(2.2, sy); ctx.lineTo(0, sy - 5.4); ctx.closePath();
    }, -2, sy - 5.4, 2, sy, '#fff8a6', '#ffde3c', '#986c0e', L, '#ffffff');
  }

  // Muscular crouched hind legs
  for (const s of [-1, 1]) {
    const sy = Math.sin(dash + s * 1.5) * 2.6;
    shadeLimb(ctx, s * 6.4, -10.5, s * 7.8, -2.0 + sy * 0.4, 2.5, 1.7, '#4cb8de', '#12304c', L, s > 0 ? rim : null);
  }

  // Sleek crouched electro-cobalt reptilian torso
  shadeOrb(ctx, 0, -11.0, 9.2, 7.2, 0, '#62d4f4', '#246b96', '#0d2640', L, rim, 0.76);

  // Rapid slashing monomolecular charged claws
  for (const s of [-1, 1]) {
    const slash = attacking ? Math.sin(t * 25 + s * 2) * 3.8 : 0;
    shadeLimb(ctx, s * 7.4, -11, s * 10.6, -6.0 + slash, 2.3, 1.8, '#80ecff', '#1c4d6e', L, rim);
    ctx.strokeStyle = emissive('#d8fcff', L);
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(s * 9.8, -5.0 + slash); ctx.lineTo(s * 11.8, -1.6 + slash);
    ctx.moveTo(s * 11.2, -5.8 + slash); ctx.lineTo(s * 13.4, -2.4 + slash);
    ctx.stroke();
  }

  // Angular snouted cyber-raptor skull
  shadeSkull(ctx, 0, -13.0, 6.2, 0, '#62d6f8', '#287ca8', '#0e2d48', L, rim);
  drawBioFace3D(ctx, 0, -13.2, 5.6, { eyeColor: '#fff04c', angry: true, biting: attacking, veinColor: '#88f8ff' }, L);

  if (attacking || Math.floor(t * 15) % 2 === 0) {
    ctx.strokeStyle = emissive('#fff272', L);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-8.8, -14.5); ctx.lineTo(-5.4, -18.2); ctx.lineTo(-2.4, -15.6);
    ctx.moveTo(8.8, -13.5); ctx.lineTo(5.6, -16.8); ctx.lineTo(2.8, -14.8);
    ctx.stroke();
  }
  ctx.restore();
}

// 15. Frost Beast (Cryo-Carapace Glacier Behemoth — faceted 3D ice shell, blocks pierce!)
function drawFrostBeast(ctx, t, attacking, _enemy, L) {
  const stride = t * 3.0;
  const stomp = Math.abs(Math.sin(stride)) * -1.4;
  const rim = '#a8f8ff';

  drawGroundBase(ctx, 19.0, 7.4, L, {
    reflectColor: '#66e4ff', reflectH: 13, feetSpan: 11.2,
    footOffsetL: Math.sin(stride) * 2.0, footOffsetR: -Math.sin(stride) * 2.0,
  });

  for (const s of [-1, 1]) {
    const sy = s * Math.sin(stride) * 2.0;
    shadePlate(ctx, () => {
      rRect(ctx, s * 11.2 - 4.4, -9.5 + Math.min(0, sy), 8.8, 8.6, 3.0);
    }, s * 11.2 - 4.4, -9.5, s * 11.2 + 4.4, -1, '#78c4e0', '#38769c', '#142e48', L, rim);
  }

  ctx.save();
  ctx.translate(0, stomp);

  const sg = ctx.createRadialGradient(-5.5, -24, 2.5, 0, -17.5, 20);
  sg.addColorStop(0, '#f4ffff');
  sg.addColorStop(0.38, atmo('#82e2fc', L, 0.32));
  sg.addColorStop(0.78, atmo('#2c7eb0', L, 0.42));
  sg.addColorStop(1, atmo('#102f50', L, 0.48));
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.ellipse(0, -17.8, 18.2, 13.8, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = rgba('#ffffff', 0.28);
  ctx.beginPath();
  ctx.moveTo(-8, -23.5); ctx.lineTo(0, -28.4); ctx.lineTo(8, -23.5); ctx.lineTo(0, -18.5);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = rgba('#e4fcff', 0.74);
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(-7.5, -23.5); ctx.lineTo(0, -28.0); ctx.lineTo(7.5, -23.5);
  ctx.lineTo(7.5, -14.2); ctx.lineTo(0, -10.2); ctx.lineTo(-7.5, -14.2);
  ctx.closePath();
  ctx.moveTo(-7.5, -23.5); ctx.lineTo(-16.5, -20.0);
  ctx.moveTo(7.5, -23.5); ctx.lineTo(16.5, -20.0);
  ctx.stroke();

  for (const [sx, sy, ang, h] of [[-12.5, -24.5, -0.58, 7.4], [0, -30.5, 0, 8.8], [12.5, -24.5, 0.58, 7.4]]) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(ang);
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(-3.4, 3.0); ctx.lineTo(0, -h); ctx.lineTo(3.4, 3.0); ctx.closePath();
    }, -3, -h, 3, 3, '#ffffff', '#94ecff', '#226c98', L, '#ffffff');
    ctx.restore();
  }

  ctx.fillStyle = rgba('#061828', 0.62);
  ctx.beginPath(); ctx.ellipse(0, -8.5, 11.0, 4.0, 0, 0, Math.PI * 2); ctx.fill();

  const hy = -6.4 + (attacking ? 2.5 : 0);
  shadeSkull(ctx, 0, hy, 7.0, 0, '#8ad2ec', '#428ab0', '#163854', L, rim);
  drawBioFace3D(ctx, 0, hy - 0.3, 6.2, { eyeColor: '#d2feff', angry: true, biting: attacking }, L);
  ctx.restore();
}

// 16. Chainsaw Berserker (Cyber-Psycho Ripper — thermal chainsaw + blistering crimson overclock!)
function drawBerserker(ctx, t, attacking, enemy, L) {
  const raging = Boolean(enemy?.enraged || (enemy?.invulnTimer > 0));
  const stride = t * (raging ? 11.4 : 6.2);

  if (raging) {
    const pulse = 0.72 + 0.28 * Math.sin(t * 18);
    ctx.save();
    drawGlow(ctx, 0, -18, 25, '#ff2c24', 0.56 * pulse);
    ctx.strokeStyle = rgba('#ff8654', 0.88 * pulse);
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.ellipse(0, -18, 17.5, 20.5, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = rgba('#ffd272', 0.80);
    ctx.lineWidth = 1.4;
    for (const lx of [-13.5, 0, 13.5]) {
      ctx.beginPath(); ctx.moveTo(lx, -34); ctx.lineTo(lx, -45); ctx.stroke();
    }
    ctx.restore();
  }

  drawHumanoid3D(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -2.2, lean: Math.sin(stride) * 1.45,
    attacking: attacking || raging,
    skinHi: raging ? '#f48066' : '#a6c67c', skinMid: raging ? '#c23a2c' : '#648644', skinDark: raging ? '#4c1012' : '#283a1c',
    coatHi: '#d43634', coatMid: '#7c181a', coatDark: '#2e080c',
    pantsHi: '#323846', pantsDark: '#12151e',
    cyberArmSide: -1, rimColor: raging ? '#ff5830' : '#ff4c58', reflectColor: raging ? '#ff2a1c' : '#d83238',
    headR: 6.3, torsoW: 15.0, torsoH: 12.6, armLen: 11.2, legH: 9.0,
    eyeColor: raging ? '#ffffff' : '#ffea54', cyberEye: '#ff3038', angry: true,
    hatFn: (hx, hy, r) => {
      // Scarred ballistic cyber-psycho mask plate
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.arc(hx, hy - 0.5, r * 0.94, Math.PI * 1.04, Math.PI * 1.96);
        ctx.closePath();
      }, hx - r, hy - r, hx + r, hy, '#f2eae0', '#b4a99c', '#58504c', L, raging ? '#ff7440' : '#ff4c58');
    },
    propFrontFn: (ty) => {
      const vib = Math.sin(t * 44) * 1.15;
      ctx.save();
      ctx.translate(8.0 + vib * 0.5, ty + 4.8 + vib);
      shadePlate(ctx, () => {
        rRect(ctx, -4.4, -4.4, 9.6, 7.6, 2.2);
      }, -4.4, -4.4, 5.2, 3.2, '#ff5c42', '#cc241c', '#4e0c0c', L, '#ffaa64');
      ctx.fillStyle = '#181c24';
      ctx.fillRect(-3.0, -2.6, 3.2, 2.4);
      shadePlate(ctx, () => {
        rRect(ctx, -1.6, 2.2, 5.4, 14.0, 2.2);
      }, -1.6, 2.2, 3.8, 16.2, '#eef6fc', '#90a4b4', '#34404c', L, raging ? '#ffaa38' : '#b8d4e8');
      const shift = (t * 32) % 3;
      ctx.fillStyle = raging ? '#fff068' : '#262e36';
      for (let cy = 3.0 + shift; cy < 14.4; cy += 3.0) {
        ctx.fillRect(-2.7, cy, 1.4, 1.6);
        ctx.fillRect(3.6, cy, 1.4, 1.6);
      }
      if (raging || attacking) drawGlow(ctx, 1.0, 14.8, 6.0, '#ff9838', 0.68);
      ctx.restore();
    },
  }, L);
}

// 17. Parasite Splitter (Bio-Spliced Brood Carrier — 3 translucent pulsing bio-pods!)
function drawSplitter(ctx, t, attacking, _enemy, L) {
  const wobble = Math.sin(t * 5.8) * 1.3;
  const pulse = 1 + Math.sin(t * 7.2) * 0.055;
  const rim = '#9eff4c';

  drawGroundBase(ctx, 13.2, 4.8, L, { reflectColor: '#7ef038', reflectH: 11 });
  ctx.save();
  ctx.translate(wobble, -Math.abs(Math.sin(t * 5.8)) * 1.4);
  ctx.scale(pulse, 2 - pulse);

  // Bloated necrotic plum-violet host mass + stubby claw feet
  for (const s of [-1, 1]) {
    shadeLimb(ctx, s * 6.5, -6, s * 8.2, -1.4, 2.4, 1.7, '#6f3b8c', '#200c2e', L);
  }
  shadeOrb(ctx, 0, -13.4, 13.4, 11.4, 0, '#c486e2', '#6f3b8c', '#261036', L, rim, 0.68);

  // Cracked containment harness straps
  ctx.strokeStyle = rgba(atmo('#222834', L, 0.45), 0.78);
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(-10.5, -17.5); ctx.quadraticCurveTo(0, -14.5, 10.5, -17.5);
  ctx.moveTo(-11.0, -9.2); ctx.quadraticCurveTo(0, -6.5, 11.0, -9.2);
  ctx.stroke();

  // 3 Glowing translucent 3D acid-green brood pods ready to hatch!
  const podPulse = 0.86 + 0.14 * Math.sin(t * 10);
  for (const [px, py, pr] of [[-9.8, -18.2, 4.1], [9.8, -18.2, 4.1], [0, -24.0, 4.6]]) {
    drawGlow(ctx, px, py, pr * 2.2, '#8ef83c', 0.50);
    shadeOrb(ctx, px, py, pr * podPulse, pr * podPulse, 0, '#e2ff8a', '#7ce62e', '#1e4a0c', L, '#d8ff82', 0.74);
    ctx.fillStyle = rgba('#18360a', 0.56);
    ctx.beginPath(); ctx.arc(px + 0.4, py + 0.4, pr * 0.42, 0, Math.PI * 1.4); ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.74)';
    ctx.beginPath(); ctx.ellipse(px - pr * 0.3, py - pr * 0.32, pr * 0.28, pr * 0.16, -0.5, 0, Math.PI * 2); ctx.fill();
  }

  drawGlow(ctx, 0, -13, 6.5, '#a2ff48', 0.40);
  ctx.strokeStyle = emissive(attacking ? '#fff078' : '#b8ff58', L);
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  ctx.moveTo(0, -22); ctx.lineTo(-2.4, -15.8); ctx.lineTo(2.4, -10.4); ctx.lineTo(-0.8, -3.6);
  ctx.stroke();

  drawBioFace3D(ctx, -5.2, -12.6, 3.8, { eyeColor: '#e8ff78', biting: attacking }, L);
  drawBioFace3D(ctx, 5.2, -12.6, 3.8, { eyeColor: '#e8ff78', biting: attacking }, L);
  ctx.restore();
}

// 18. Tunnel Burrower (Asphalt-Heaving Subterranean Auger-Mole)
function drawBurrower(ctx, t, attacking, enemy, L) {
  const burrowed = enemy?.burrowed === true;
  if (burrowed) {
    const rumble = Math.sin(t * 24) * 1.4;
    ctx.save();
    ctx.translate(rumble, 0);

    const ringExp = (t * 14) % 5.5;
    ctx.strokeStyle = rgba(emissive('#ff9e48', L), Math.max(0.1, 0.64 - ringExp * 0.09));
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, -2.5, 12.5 + ringExp, 4.8 + ringExp * 0.36, 0, 0, Math.PI * 2);
    ctx.stroke();

    drawGroundBase(ctx, 13.5, 4.6, L, { reflectColor: '#ff8a38', reflectH: 6 });

    const dg = ctx.createRadialGradient(-3, -10, 1.5, 0, -5, 14);
    dg.addColorStop(0, keyTint('#9e7a56', L, 0.16));
    dg.addColorStop(0.55, atmo('#58402e', L, 0.45));
    dg.addColorStop(1, atmo('#1e1818', L, 0.52));
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.moveTo(-13.0, -1.0);
    ctx.quadraticCurveTo(-8.5, -13.2, 0, -14.2 + Math.sin(t * 16) * 1.2);
    ctx.quadraticCurveTo(8.5, -13.2, 13.0, -1.0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = atmo('#2c323e', L, 0.46);
    ctx.beginPath();
    ctx.moveTo(-9, -4); ctx.lineTo(-4, -10); ctx.lineTo(-1, -5); ctx.closePath();
    ctx.moveTo(9, -3); ctx.lineTo(5, -11); ctx.lineTo(1, -5); ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = rgba(emissive('#ff9438', L), 0.78);
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-5, -5); ctx.lineTo(0, -9); ctx.lineTo(4, -4); ctx.stroke();

    ctx.fillStyle = atmo('#b48c62', L, 0.42);
    for (let k = 0; k < 3; k++) {
      const cyc = (t * 3.8 + k * 0.33) % 1;
      const px = (k - 1) * 7.2 + Math.sin(t * 8 + k) * 2.0;
      const py = -8.5 - Math.sin(cyc * Math.PI) * 9.5;
      ctx.beginPath(); ctx.arc(px, py, 1.8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    return;
  }

  // Surfaced Burrower: Armored cyber-excavator mole-mutant with mining headlamp & giant titanium claws!
  const stride = t * 7.8;
  const rim = lerpColor(L.rimColor, '#ffbe4c', 0.5);
  drawGroundBase(ctx, 12.6, 4.6, L, { reflectColor: '#ffa842', reflectH: 9 });
  ctx.save();
  ctx.translate(Math.sin(stride) * 1.0, Math.abs(Math.sin(stride)) * -1.5);

  // Fractured asphalt emergence crater collar
  shadeOrb(ctx, 0, -2.5, 11.6, 3.8, 0, '#785a3e', '#4c3624', '#1e1612', L);

  // Armored excavator shoulder rig + scarred mole-mutant torso
  shadeOrb(ctx, 0, -11.4, 9.6, 9.6, 0, '#b48e66', '#684a32', '#241812', L, rim, 0.65);
  shadePlate(ctx, () => {
    rRect(ctx, -8.5, -15.5, 17.0, 5.2, 2.0);
  }, -8.5, -15.5, 8.5, -10.3, '#8ea2b4', '#465464', '#1a222c', L, rim);

  // Twin massive curved hydraulic steel excavator claws with ribbed blades!
  for (const s of [-1, 1]) {
    const dig = attacking ? Math.sin(t * 16) * 3.4 : 0;
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 7.6, -15.4 + dig);
      ctx.lineTo(s * 15.8, -9.2 + dig);
      ctx.lineTo(s * 12.0, -1.8 + dig);
      ctx.lineTo(s * 6.8, -7.8 + dig);
      ctx.closePath();
    }, s * 7, -15.5 + dig, s * 16, -2 + dig, '#f2f8fc', '#98aec0', '#344250', L, rim);
  }

  // Sculpted mole-mutant head + bolted mining hard-hat + glowing headlamp visor!
  shadeSkull(ctx, 0, -16.8, 5.8, 0, '#b8946c', '#6e5038', '#2a1c14', L, rim);
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.arc(0, -18.4, 6.2, Math.PI, Math.PI * 2);
    ctx.closePath();
  }, -6.2, -24.6, 6.2, -18.4, '#ffdc62', '#d28e1c', '#5a3608', L, '#fff29c');
  drawGlow(ctx, 0, -21.2, 5.5, '#fff078', 0.78);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(0, -21.2, 1.5, 0, Math.PI * 2); ctx.fill();

  drawBioFace3D(ctx, 0, -16.4, 5.6, { eyeColor: '#ffdc58', angry: true, biting: attacking }, L);
  ctx.restore();
}

// 19. Mini Rusher (Parasitic Bio-Skitterer — swarm imp)
function drawMiniRusher(ctx, t, attacking, _enemy, L) {
  const hop = Math.abs(Math.sin(t * 11.5)) * 3.2;
  const rim = '#a4ff48';
  drawGroundBase(ctx, 6.4, 2.6, L, { lift: hop, reflectColor: '#88f038', reflectH: 6 });
  ctx.save();
  ctx.translate(0, -hop);

  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 4.8, -9.5); ctx.lineTo(s * 8.8, -12.8); ctx.lineTo(s * 5.6, -6.0); ctx.closePath();
    }, s * 4.8, -12.8, s * 8.8, -6.0, '#b8f064', '#5c982e', '#1c3810', L, rim);
  }

  shadeOrb(ctx, 0, -8.2, 6.3, 5.8, 0, '#c8f66e', '#6aa834', '#224012', L, rim, 0.74);
  drawBioFace3D(ctx, 0, -8.4, 5.0, { eyeColor: '#fff678', angry: true, biting: attacking }, L);
  ctx.restore();
}

// =========================================================================
// 11 TOWERING 3D COLOSSUS BOSSES (CYBERPUNK 2077 × GTA 6 SHOWPIECES)
// =========================================================================

function drawBossDominanceBase(ctx, t, color, enraged, radius, L) {
  const threatCol = enraged ? '#ff3a24' : color;
  drawGroundBase(ctx, radius * 1.04, radius * 0.37, L, {
    reflectColor: threatCol,
    reflectH: radius * 0.68,
  });

  ctx.save();
  const pulse = 0.62 + 0.38 * Math.sin(t * (enraged ? 11 : 4.5));
  const fade = 1 - L.fog * 0.32;
  const em = emissive(threatCol, L);

  drawGlow(ctx, 0, -2, radius * 1.08, em, (enraged ? 0.32 : 0.16) * pulse * fade);

  ctx.strokeStyle = rgba(em, (enraged ? 0.88 : 0.64) * pulse * fade);
  ctx.lineWidth = enraged ? 2.6 : 1.8;
  const rot = t * (enraged ? 2.4 : 0.9);
  for (let i = 0; i < 4; i++) {
    const a0 = rot + (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.ellipse(0, -2, radius * 1.04, radius * 0.39, 0, a0, a0 + Math.PI * 0.32);
    ctx.stroke();
  }

  if (enraged) {
    drawGlow(ctx, 0, -radius * 1.15, radius * 1.38, '#ff3418', 0.28 * pulse * fade);
  }
  ctx.restore();
}

// Boss 1: Corpse Ball Overlord (Amalgamated rolling colossus of bio-corpses, reaching arms & rebar!)
function drawBossCorpseBall(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const roll = t * (enraged ? 4.5 : 2.6);
  const rim = enraged ? '#ff5828' : '#e27c54';
  drawBossDominanceBase(ctx, t, '#d8684c', enraged, 27, L);

  ctx.save();
  ctx.translate(0, -28 + Math.abs(Math.sin(roll * 2)) * -2.8 + (attacking ? Math.sin(t * 10) * 4.2 : 0));

  ctx.save();
  ctx.rotate(roll);
  shadeOrb(ctx, 0, 0, 26.2, 26.2, 0,
    enraged ? '#d86248' : '#a4ba82',
    enraged ? '#7a2622' : '#586a44',
    '#1c1c1c', L, rim, 0.78);

  // Amalgamated protruding zombie skulls, grasping corpse-arms & rusted rebar girders!
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const sx = Math.cos(a) * 18.8;
    const sy = Math.sin(a) * 18.8;
    const ra = a + 0.52;
    // Rusted steel rebar beam
    shadeLimb(ctx, Math.cos(ra) * 18, Math.sin(ra) * 18, Math.cos(ra) * 30.2, Math.sin(ra) * 30.2,
      1.9, 1.15, '#9caab4', '#38424c', L, rim);
    // Protruding reaching corpse-arm claw on alternating spokes
    if (i % 2 === 0) {
      const ca = a + 0.26;
      shadeLimb(ctx, Math.cos(ca) * 20, Math.sin(ca) * 20, Math.cos(ca) * 28.5, Math.sin(ca) * 28.5,
        2.4, 1.6, enraged ? '#cc5844' : '#96b672', '#26301e', L);
    }
    // Amalgamated protruding skull
    shadeOrb(ctx, sx, sy, 6.4, 6.0, a,
      i % 2 === 0 ? '#a8cc7c' : '#dfd7c4',
      i % 2 === 0 ? '#628246' : '#8a8272',
      '#242a1e', L, rim, 0.45);
    ctx.fillStyle = enraged ? '#ff4c28' : '#18141a';
    ctx.beginPath();
    ctx.arc(sx - 1.8, sy - 0.5, 1.1, 0, Math.PI * 2);
    ctx.arc(sx + 1.8, sy - 0.5, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Persistent overhead 3D spherical key-light & under-shadow shading
  const ov = ctx.createRadialGradient(-9, -11, 3, 0, 4, 28);
  ov.addColorStop(0, rgba(L.keyLight, 0.24));
  ov.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
  ov.addColorStop(1, 'rgba(4, 6, 12, 0.50)');
  ctx.fillStyle = ov;
  ctx.beginPath(); ctx.arc(0, 0, 26.2, 0, Math.PI * 2); ctx.fill();

  // Stitched bio-flesh seams (glowing magma fissures when enraged!)
  ctx.strokeStyle = enraged ? rgba(emissive('#ff6428', L), 0.88) : rgba('#1c1414', 0.65);
  ctx.lineWidth = enraged ? 1.7 : 1.3;
  ctx.beginPath();
  ctx.moveTo(-14, -10); ctx.lineTo(-4, -3); ctx.lineTo(10, -12);
  ctx.moveTo(-11, 10); ctx.lineTo(3, 6); ctx.lineTo(14, 12);
  ctx.stroke();

  drawBioFace3D(ctx, 0, 0.5, 11.8, {
    eyeColor: enraged ? '#fff048' : '#ffe878',
    cyberEye: enraged ? '#ff3c24' : '#ff9c38',
    angry: true, biting: true,
  }, L);
  ctx.restore();
}

// Boss 2: The Glutton (Towering bio-horror titan — shackles, muscle folds & glowing toothed BELLY MAW!)
function drawBossGlutton(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const stride = t * 3.0;
  const stomp = Math.abs(Math.sin(stride)) * -2.6;
  const rim = enraged ? '#ff5896' : '#c074f0';
  drawBossDominanceBase(ctx, t, '#a864d8', enraged, 29, L);

  for (const s of [-1, 1]) {
    const sy = s * Math.sin(stride) * 3.0;
    shadePlate(ctx, () => {
      rRect(ctx, s * 11.5 - 6.6, -15 + Math.min(0, sy), 13.2, 13.5, 4.2);
    }, s * 11.5 - 6.6, -15, s * 11.5 + 6.6, -1, '#705078', '#422c4a', '#180e1e', L, s > 0 ? rim : null);
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.4, stomp);

  // Massive hunched bloated bio-horror torso + bolted iron shoulder shackles
  shadeOrb(ctx, 0, -28.5, 25.4, 21.4, 0, '#d2a482', '#7e4e6c', '#2a1228', L, rim, 0.72);
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      rRect(ctx, s * 16 - 5, -44, 10, 7.5, 2.2);
    }, s * 16 - 5, -44, s * 16 + 5, -36.5, '#9eb0be', '#4e5c6a', '#1a2028', L, rim);
  }
  ctx.strokeStyle = atmo('#8294a4', L, 0.45);
  ctx.lineWidth = 2.6;
  ctx.setLineDash?.([3.6, 2.2]);
  ctx.beginPath();
  ctx.moveTo(-18, -38); ctx.quadraticCurveTo(-13, -30, -17, -18);
  ctx.moveTo(18, -38); ctx.quadraticCurveTo(13, -30, 17, -18);
  ctx.stroke();
  ctx.setLineDash?.([]);

  // Giant gaping 3D cavernous BELLY MAW ringed with surgical cyber-staples & glowing acid gullet!
  const mawOpen = 7.8 + (attacking ? Math.abs(Math.sin(t * 10)) * 5.2 : Math.sin(t * 4) * 1.5);
  shadeOrb(ctx, 0, -22.2, 16.4, mawOpen + 2.5, 0, '#8a4458', '#4a1828', '#1c0610', L);
  const mg = ctx.createRadialGradient(0, -22.2, 1.5, 0, -22.2, 14.5);
  mg.addColorStop(0, '#c8ff48');
  mg.addColorStop(0.35, '#4c1428');
  mg.addColorStop(1, '#12040a');
  ctx.fillStyle = mg;
  ctx.beginPath(); ctx.ellipse(0, -22.2, 14.4, mawOpen, 0, 0, Math.PI * 2); ctx.fill();

  // Upper & lower jagged ivory fangs
  ctx.fillStyle = atmo('#fff4d4', L, 0.32);
  for (let i = -3; i <= 3; i++) {
    const fx = i * 3.7;
    ctx.beginPath();
    ctx.moveTo(fx - 1.6, -22.2 - mawOpen + 0.8);
    ctx.lineTo(fx + 1.6, -22.2 - mawOpen + 0.8);
    ctx.lineTo(fx, -22.2 - mawOpen + 5.8);
    ctx.closePath();
    ctx.fill();
    if (Math.abs(i) <= 2) {
      ctx.beginPath();
      ctx.moveTo(fx - 1.4, -22.2 + mawOpen - 0.8);
      ctx.lineTo(fx + 1.4, -22.2 + mawOpen - 0.8);
      ctx.lineTo(fx, -22.2 + mawOpen - 4.6);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Heavy cleaver-swinging arms with iron wrist cuffs
  for (const s of [-1, 1]) {
    const sw = attacking ? Math.sin(t * 9 + s) * 6.5 : 0;
    shadeLimb(ctx, s * 19, -36, s * 25.8, -23.5 + sw, 5.8, 6.2, '#b28286', '#3c1e28', L, s > 0 ? rim : null);
    shadePlate(ctx, () => {
      rRect(ctx, s * 25.5 - 4.2, -25.5 + sw, 8.4, 4.2, 1.6);
    }, s * 25.5 - 4, -25.5 + sw, s * 25.5 + 4, -21 + sw, '#9eb0be', '#4a5866', '#182028', L);
  }

  // Small furious gaunt cyber-implanted cranium nestled above giant traps
  ctx.fillStyle = rgba('#06040c', 0.58);
  ctx.beginPath(); ctx.ellipse(0, -41.5, 10.2, 3.8, 0, 0, Math.PI * 2); ctx.fill();
  shadeSkull(ctx, 0, -48.5, 9.4, 0, '#c49880', '#7e5456', '#301620', L, rim);
  drawBioFace3D(ctx, 0, -48.2, 8.8, { eyeColor: '#d4ff68', cyberEye: '#ff52b8', angry: true, biting: attacking }, L);
  ctx.restore();
}

// Boss 3: Abyssal Leviathan (Armored Deep-Sea Bio-Mech Kraken — carapace fins, gill vents & 4 tentacles!)
function drawBossAbyssal(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const rim = enraged ? '#ff5888' : '#38f4ff';
  drawBossDominanceBase(ctx, t, '#32d8f0', enraged, 30, L);

  ctx.save();
  ctx.translate(0, Math.sin(t * 3.6) * 2.2);

  // 4 thick 3D undulating armored tentacles with bioluminescent suction nodes & barbed tips!
  for (const [side, idx] of [[-1, 0], [-1, 1], [1, 2], [1, 3]]) {
    const wave = Math.sin(t * 5.2 + idx * 1.45) * 6.8;
    const baseY = -19 - (idx % 2) * 13;
    const midX = side * 24.5;
    const midY = baseY + wave;
    const tipX = side * 30.5;
    const tipY = baseY + 15.0 - wave * 0.5;

    ctx.lineCap = 'round';
    ctx.strokeStyle = atmo('#0a3248', L, 0.48);
    ctx.lineWidth = 7.8;
    ctx.beginPath(); ctx.moveTo(side * 12, baseY); ctx.quadraticCurveTo(midX, midY, tipX, tipY); ctx.stroke();

    ctx.strokeStyle = atmo('#32b6d2', L, 0.4);
    ctx.lineWidth = 3.8;
    ctx.beginPath(); ctx.moveTo(side * 12, baseY - 0.8); ctx.quadraticCurveTo(midX, midY - 1.0, tipX, tipY - 0.6); ctx.stroke();

    ctx.fillStyle = emissive('#98fff8', L);
    ctx.beginPath();
    ctx.arc(side * 19.5, baseY + wave * 0.45 + 1.5, 1.6, 0, Math.PI * 2);
    ctx.arc(side * 26.0, baseY + 8.8 + wave * 0.1, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Swept jagged abyssal dorsal fin crests flanking mantle!
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 12, -52);
      ctx.lineTo(s * 26, -59);
      ctx.lineTo(s * 22, -40);
      ctx.lineTo(s * 16, -34);
      ctx.closePath();
    }, s * 12, -59, s * 26, -34, '#7cf4f8', '#1c7894', '#08243a', L, rim);
  }

  // Sculpted angular biomechanical Kraken carapace mantle
  const bg = ctx.createRadialGradient(-6, -40, 4, 0, -30, 30);
  bg.addColorStop(0, keyTint('#76f2f6', L, 0.16));
  bg.addColorStop(0.45, atmo('#1a7694', L, 0.42));
  bg.addColorStop(0.84, atmo('#0a324e', L, 0.48));
  bg.addColorStop(1, atmo('#051424', L, 0.52));
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(0, -62.5);
  ctx.lineTo(14, -52);
  ctx.bezierCurveTo(24.5, -40, 24.5, -20, 16.5, -7.5);
  ctx.quadraticCurveTo(0, -2.5, -16.5, -7.5);
  ctx.bezierCurveTo(-24.5, -20, -24.5, -40, -14, -52);
  ctx.closePath();
  ctx.fill();

  // Layered chitin-steel carapace plate ribs & glowing bioluminescent gill vents
  ctx.strokeStyle = rgba('#041220', 0.65);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-16, -39); ctx.quadraticCurveTo(0, -34, 16, -39);
  ctx.moveTo(-19, -24); ctx.quadraticCurveTo(0, -18.5, 19, -24);
  ctx.stroke();

  // Razor neon rim along mantle edge
  ctx.strokeStyle = rgba(emissive(rim, L), 0.80 * (1 - L.fog * 0.25));
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -62.0); ctx.lineTo(14, -51.5);
  ctx.bezierCurveTo(23.5, -39.5, 23.5, -20, 16.0, -8.0);
  ctx.stroke();

  // Bioluminescent coral-tech vents + flanking glowing gill slits
  for (const [ox, oy, r] of [[-9.5, -46, 2.5], [0, -52.5, 3.2], [9.5, -46, 2.5]]) {
    drawGlow(ctx, ox, oy, r * 2.8, '#66fff4', 0.68);
    ctx.fillStyle = '#d4fffc';
    ctx.beginPath(); ctx.arc(ox, oy, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = emissive('#72fff6', L);
  ctx.lineWidth = 1.6;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 14, -33); ctx.lineTo(s * 19, -35);
    ctx.moveTo(s * 15, -28); ctx.lineTo(s * 20, -30);
    ctx.stroke();
  }

  // Triple ranged plasma-hydro orbs charging during attack!
  if (attacking) {
    for (const sx of [-13, 0, 13]) {
      const rr = 4.4 + Math.sin(t * 14 + sx) * 1.1;
      drawGlow(ctx, sx, -11.5, rr * 2.6, '#58fff0', 0.80);
      shadeOrb(ctx, sx, -11.5, rr, rr, 0, '#ffffff', '#72fff2', '#0c6878', L, '#ffffff', 0.8);
    }
  }

  // Heavy armored brow overhang + menacing predator visage
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-12, -36); ctx.lineTo(0, -32.5); ctx.lineTo(12, -36);
    ctx.lineTo(9, -39); ctx.lineTo(-9, -39); ctx.closePath();
  }, -12, -39, 12, -32.5, '#66dce4', '#165a74', '#061a2c', L, rim);
  drawBioFace3D(ctx, 0, -29.0, 11.4, { eyeColor: '#ffea58', angry: true, biting: attacking, veinColor: '#66fff4' }, L);
  ctx.restore();
}

// Boss 4: Regenerating Troll (Scarred Bio-Regen Behemoth — spiked pauldrons, emerald veins & Bone Club!)
function drawBossTroll(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const stride = t * 3.4;
  const rim = enraged ? '#ff6438' : '#58ff92';
  drawBossDominanceBase(ctx, t, '#4ef07c', enraged, 29, L);

  for (const s of [-1, 1]) {
    const sy = s * Math.sin(stride) * 3.2;
    shadePlate(ctx, () => {
      rRect(ctx, s * 10.5 - 6.0, -16 + Math.min(0, sy), 12.0, 14.2, 4.0);
    }, s * 10.5 - 6.0, -16, s * 10.5 + 6.0, -1, '#3d7c4a', '#20482b', '#0d2014', L, s > 0 ? rim : null);
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.4, Math.abs(Math.sin(stride)) * -2.6);

  // Broad hunched mossy-emerald musculature with scarred rib topography
  shadeOrb(ctx, 0, -29.8, 22.4, 18.4, 0, '#78e884', '#2c8446', '#0d2c1a', L, rim, 0.72);
  ctx.strokeStyle = rgba('#092012', 0.62);
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-12, -26); ctx.quadraticCurveTo(-5, -22, 0, -25); ctx.quadraticCurveTo(5, -22, 12, -26);
  ctx.moveTo(-10, -20); ctx.quadraticCurveTo(0, -17, 10, -20);
  ctx.stroke();

  // Bolted spiked scrap-iron left shoulder pauldron!
  shadePlate(ctx, () => {
    rRect(ctx, -23, -43, 14, 11.5, 3.8);
  }, -23, -43, -9, -31.5, '#96a8b4', '#465460', '#182028', L, rim);
  for (const [sx, sy, ang] of [[-21, -42, -0.5], [-15, -44, -0.15]]) {
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(ang);
    shadePlate(ctx, () => {
      ctx.beginPath(); ctx.moveTo(-2.5, 1); ctx.lineTo(0, -7); ctx.lineTo(2.5, 1); ctx.closePath();
    }, -2.5, -7, 2.5, 1, '#eef6fc', '#8698a6', '#2a343e', L);
    ctx.restore();
  }

  // Pulsing emerald nanite regeneration veins across chest!
  const glow = 0.58 + 0.42 * Math.sin(t * 7);
  drawGlow(ctx, 0, -29.5, 18, '#46ff88', 0.25 * glow);
  ctx.strokeStyle = rgba(emissive('#a4ffb8', L), 0.90 * glow);
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(-11, -35); ctx.lineTo(-4, -26); ctx.lineTo(5.5, -34.5); ctx.lineTo(13.5, -24.5);
  ctx.moveTo(-4, -26); ctx.lineTo(-1, -16);
  ctx.stroke();

  // Left heavy mutant arm
  shadeLimb(ctx, -18.5, -35, -24.0, -19 + Math.sin(stride) * 3, 5.4, 5.8, '#6ad278', '#1b482a', L);

  // Right arm swinging colossal steel-banded bone demolition club!
  ctx.save();
  ctx.translate(22, -26);
  ctx.rotate(attacking ? Math.sin(t * 11) * 0.68 : 0.24);
  shadeLimb(ctx, -4, -10, 0, 0, 5.2, 4.6, '#6ad278', '#1b482a', L, rim);
  shadePlate(ctx, () => {
    rRect(ctx, -4.8, -3, 9.6, 28, 4.2);
  }, -5, -3, 5, 25, '#9e744c', '#64442a', '#28180e', L, '#d2b48c');
  ctx.fillStyle = atmo('#8294a2', L, 0.45);
  ctx.fillRect(-4.8, 10, 9.6, 2.5);
  ctx.fillRect(-4.8, 18, 9.6, 2.5);
  ctx.fillStyle = atmo('#f2f6ee', L, 0.35);
  ctx.beginPath(); ctx.moveTo(-4.6, 15.5); ctx.lineTo(-10.4, 18); ctx.lineTo(-4.6, 20.5); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(4.6, 11.5); ctx.lineTo(10.4, 14); ctx.lineTo(4.6, 16.5); ctx.closePath(); ctx.fill();
  ctx.restore();

  // Gaunt brutal troll skull + bolted neck restraint + upturned gleaming tusks
  ctx.fillStyle = rgba('#040c08', 0.56);
  ctx.beginPath(); ctx.ellipse(0, -40.8, 11.2, 4.0, 0, 0, Math.PI * 2); ctx.fill();
  shadeSkull(ctx, 0, -47.6, 10.6, 0, '#6ce07a', '#308448', '#12341e', L, rim);
  drawBioFace3D(ctx, 0, -47.5, 9.6, { eyeColor: '#fff678', angry: true, biting: attacking }, L);
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 5.8, -40.0); ctx.lineTo(s * 10.6, -48.6); ctx.lineTo(s * 3.2, -41.8); ctx.closePath();
    }, s * 3, -48.6, s * 10.6, -40, '#fffbf0', '#d8cdb4', '#7a705c', L);
  }
  ctx.restore();
}

// Boss 5: Harvester Drill (100% PHYSICAL IMMUNE — Industrial Yellow-Steel Mech + Spinning Auger!)
function drawBossHarvester(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const rim = enraged ? '#ff5424' : '#ffda52';
  drawBossDominanceBase(ctx, t, '#f6c442', enraged, 30, L);

  ctx.save();
  ctx.translate(0, Math.sin(t * 15) * 0.8);

  // Heavy articulated caterpillar treads
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      rRect(ctx, s * 22.5 - 5.4, -37.5, 10.8, 34, 3.2);
    }, s * 22.5 - 5.4, -37.5, s * 22.5 + 5.4, -3.5, '#525e6a', '#242c34', '#0c1016', L, s > 0 ? rim : null);
    ctx.fillStyle = atmo('#8292a0', L, 0.42);
    const shift = (t * 36) % 6;
    for (let ty = -35 + shift; ty < -5; ty += 6) ctx.fillRect(s * 22.5 - 4.0, ty, 8.0, 2.2);
  }

  // Twin rear heavy industrial smokestacks + heat glow
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      rRect(ctx, s * 14.5 - 3.2, -64.5, 6.4, 14.5, 2.0);
    }, s * 14.5 - 3.2, -64.5, s * 14.5 + 3.2, -50, '#8ca0b0', '#485664', '#1a222a', L, rim);
    drawGlow(ctx, s * 14.5, -64.8, 6.0, '#ff7828', 0.50);
  }

  // Beveled Militech hazard-yellow armored chassis!
  shadePlate(ctx, () => {
    rRect(ctx, -19.8, -53.5, 39.6, 35.5, 6.5);
  }, -20, -54, 20, -18, '#ffea7a', '#d8921e', '#4c2e0a', L, rim);

  shadePlate(ctx, () => {
    rRect(ctx, -14.5, -51.0, 29.0, 8.5, 3.0);
  }, -14.5, -51, 14.5, -42.5, '#fff4a6', '#e0a428', '#7a5210', L);

  // Hazard chevron bumper strip
  ctx.fillStyle = '#181a20';
  ctx.fillRect(-17.5, -24.5, 35.0, 4.2);
  ctx.fillStyle = atmo('#ffd84c', L, 0.38);
  for (let kx = -16; kx <= 12; kx += 7) {
    ctx.beginPath();
    ctx.moveTo(kx, -24.5); ctx.lineTo(kx + 3.5, -24.5); ctx.lineTo(kx + 1.5, -20.3); ctx.lineTo(kx - 2.0, -20.3);
    ctx.closePath();
    ctx.fill();
  }

  // Recessed crimson scanning Cylon mech-visor slit!
  rRect(ctx, -12.0, -40.5, 24.0, 7.6, 3.0);
  ctx.fillStyle = '#0c1218';
  ctx.fill();
  const scanX = Math.sin(t * 5.2) * 5.2;
  drawGlow(ctx, scanX, -36.7, 9.5, '#ff3428', 0.85);
  ctx.fillStyle = '#ff4430';
  ctx.fillRect(-9.2, -38.2, 18.4, 3.0);
  ctx.fillStyle = '#fff2c4';
  ctx.fillRect(scanX - 2.8, -38.2, 5.6, 3.0);

  // MASSIVE SPINNING CONICAL TITANIUM AUGER DRILL!
  const drillY = -18.5 + (attacking ? Math.sin(t * 24) * 3.2 : 0);
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-16.8, drillY); ctx.lineTo(16.8, drillY); ctx.lineTo(0, drillY + 26.2); ctx.closePath();
  }, -16.8, drillY, 16.8, drillY + 26.2, '#f6fbff', '#92a8ba', '#303e4a', L, '#d6f4ff');

  const fluteShift = (t * 32) % 6;
  ctx.strokeStyle = rgba('#18222c', 0.78);
  ctx.lineWidth = 2.0;
  for (let fy = 3 + fluteShift; fy < 22; fy += 6) {
    const hw = 15.8 * (1 - fy / 26.2);
    ctx.beginPath(); ctx.moveTo(-hw, drillY + fy); ctx.lineTo(hw, drillY + fy - 2.8); ctx.stroke();
  }
  if (attacking || enraged) drawGlow(ctx, 0, drillY + 25.5, 8.8, '#ffba48', 0.78);
  ctx.restore();
}

// Boss 6: Element Breaker (100% ELEMENTAL IMMUNE — Obsidian-Chrome Apex Sentinel + Gyro Rings!)
function drawBossElemBreaker(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const rim = '#e2eeff';
  drawBossDominanceBase(ctx, t, '#d6e4ff', enraged, 29, L);

  ctx.save();
  ctx.translate(0, Math.sin(t * 4.2) * 2.6);

  // BACK half of counter-rotating 3D anti-element gyro rings
  for (const [tilt, col, rx, ry] of [
    [0.32, 'rgba(218, 236, 255, 0.72)', 30, 9.5],
    [-0.42, 'rgba(186, 146, 255, 0.72)', 28, 8.8],
  ]) {
    ctx.save();
    ctx.translate(0, -32);
    ctx.rotate(tilt);
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // Faceted obsidian-and-liquid-chrome sentinel chassis
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(0, -60); ctx.lineTo(19.5, -43); ctx.lineTo(14.5, -10);
    ctx.lineTo(0, -3.5); ctx.lineTo(-14.5, -10); ctx.lineTo(-19.5, -43);
    ctx.closePath();
  }, -20, -60, 20, -4, '#edf4ff', '#48526a', '#0e101c', L, rim);

  ctx.fillStyle = rgba('#ffffff', 0.22);
  ctx.beginPath(); ctx.moveTo(0, -58.5); ctx.lineTo(-17.5, -42.5); ctx.lineTo(0, -35); ctx.closePath(); ctx.fill();

  const coreCols = ['#ff5a3c', '#5cf2ff', '#ffe84c', '#5cf2a4', '#d86eff'];
  const coreCol = coreCols[Math.floor(t * 5) % coreCols.length];
  drawGlow(ctx, 0, -28.5, 14.5, coreCol, 0.74);
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(0, -39.5); ctx.lineTo(8.8, -28.5); ctx.lineTo(0, -17.5); ctx.lineTo(-8.8, -28.5); ctx.closePath();
  }, -9, -40, 9, -18, '#ffffff', coreCol, '#1c1832', L, '#ffffff');

  const eyeC = attacking ? '#ffffff' : '#b8f4ff';
  drawGlow(ctx, -5.5, -44, 5.5, eyeC, 0.62);
  drawGlow(ctx, 5.5, -44, 5.5, eyeC, 0.62);
  ctx.fillStyle = eyeC;
  ctx.beginPath();
  ctx.moveTo(-10, -47); ctx.lineTo(-2, -43.5); ctx.lineTo(-7.5, -41.5); ctx.closePath();
  ctx.moveTo(10, -47); ctx.lineTo(2, -43.5); ctx.lineTo(7.5, -41.5); ctx.closePath();
  ctx.fill();

  // FRONT half of counter-rotating 3D gyro rings sweeping IN FRONT of torso!
  for (const [tilt, speed, col, rx, ry] of [
    [0.32, 1.8, 'rgba(232, 246, 255, 0.90)', 30, 9.5],
    [-0.42, -2.5, 'rgba(202, 168, 255, 0.88)', 28, 8.8],
  ]) {
    ctx.save();
    ctx.translate(0, -32);
    ctx.rotate(tilt);
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI); ctx.stroke();
    const a = t * speed;
    if (Math.sin(a) >= -0.15) {
      const nx = Math.cos(a) * rx;
      const ny = Math.sin(a) * ry;
      drawGlow(ctx, nx, ny, 5.5, '#ffffff', 0.74);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(nx, ny, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}

// Boss 7: Flame Overlord ("火爹" — 100% FIRE & ICE IMMUNE Volcanic Magma Cyber-Warlord!)
function drawBossFlameOverlord(ctx, t, attacking, _enemy, L) {
  const stride = t * 3.8;
  const stomp = Math.abs(Math.sin(stride)) * -3.0;
  const slam = attacking ? Math.sin(t * 9) * 8.5 : 0;
  const pulse = 0.72 + 0.28 * Math.sin(t * 9);
  drawBossDominanceBase(ctx, t, '#ff4818', true, 32, L);

  drawGlow(ctx, 0, -37, 42, '#ff5614', 0.44 * pulse);
  drawGlow(ctx, 0, -36, 24, '#ffda58', 0.34 * pulse);

  for (const s of [-1, 1]) {
    const sy = s * Math.sin(stride) * 3.5;
    shadePlate(ctx, () => {
      rRect(ctx, s * 11 - 6.2, -16.5 + Math.min(0, sy), 12.4, 14.8, 4.0);
    }, s * 11 - 6.2, -16.5, s * 11 + 6.2, -1.5, '#542022', '#260e12', '#0e0408', L, '#ff7828');
    ctx.fillStyle = '#ff8828';
    ctx.fillRect(s * 11 - 3.2, -11.5 + Math.min(0, sy), 6.4, 2.6);
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.4, stomp);

  // Colossal volcanic obsidian armored torso with jagged shoulder plates
  const bg = ctx.createRadialGradient(-5, -36, 4, 0, -30, 30);
  bg.addColorStop(0, '#ff8e30');
  bg.addColorStop(0.42, atmo('#921e18', L, 0.35));
  bg.addColorStop(0.82, atmo('#320c10', L, 0.45));
  bg.addColorStop(1, atmo('#140408', L, 0.48));
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(-24.5, -43.5); ctx.lineTo(-14, -50); ctx.lineTo(14, -50); ctx.lineTo(24.5, -43.5);
  ctx.lineTo(18.5, -13.5); ctx.quadraticCurveTo(0, -8.5, -18.5, -13.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba('#ff8c30', 0.85);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Jagged molten magma fissures cracking obsidian chest plates
  ctx.strokeStyle = '#ffdc58';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-18, -40); ctx.lineTo(-10, -33); ctx.lineTo(-14, -22);
  ctx.moveTo(18, -40); ctx.lineTo(10, -33); ctx.lineTo(14, -22);
  ctx.stroke();

  // Incandescent solar furnace reactor core in chest!
  drawGlow(ctx, 0, -28.5, 16.8, '#ff7418', 0.84);
  const cg = ctx.createRadialGradient(0, -28.5, 1.0, 0, -28.5, 10.5);
  cg.addColorStop(0, '#ffffff');
  cg.addColorStop(0.45, '#fff064');
  cg.addColorStop(0.82, '#ff4c14');
  cg.addColorStop(1, '#7c120c');
  ctx.fillStyle = cg;
  ctx.beginPath(); ctx.ellipse(0, -28.5, 8.8, 10.4, 0, 0, Math.PI * 2); ctx.fill();

  // Lava-dripping obsidian gauntlet fists!
  for (const s of [-1, 1]) {
    const fy = -24 + (s < 0 ? slam : -slam * 0.5);
    drawGlow(ctx, s * 24.5, fy + 2, 12.0, '#ff5c18', 0.64);
    shadeOrb(ctx, s * 24.5, fy, 8.4, 10.4, s * 0.2, '#ff9838', '#c82c14', '#380a0c', L, '#ffe268', 0.84);
    ctx.fillStyle = '#fff496';
    ctx.beginPath(); ctx.arc(s * 24.5, fy + 2.2, 3.4, 0, Math.PI * 2); ctx.fill();
  }

  // Twin sweeping flaming obsidian horns + sculpted angular warlord skull!
  const hy = -49;
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 8.5, hy - 3);
      ctx.quadraticCurveTo(s * 27.5, hy - 10, s * 23.5, hy - 26);
      ctx.quadraticCurveTo(s * 14.5, hy - 15, s * 5.8, hy - 10.5);
      ctx.closePath();
    }, s * 6, hy - 26, s * 27, hy - 3, '#ffdc64', '#ff5c14', '#3a0a0c', L, '#fff088');
  }
  shadeSkull(ctx, 0, hy, 11.4, 0, '#84241e', '#3c0e12', '#120408', L, '#ff9638');
  drawBioFace3D(ctx, 0, hy + 0.4, 10.2, { eyeColor: '#fffc96', angry: true, biting: true, veinColor: '#ff7820' }, L);
  ctx.restore();
}

// Boss 8: Storm Vanguard (100% ELECTRIC & ENERGY IMMUNE — Angular Cyber-Valkyrie Cyclone Knight!)
function drawBossStormVanguard(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const rim = enraged ? '#ffe858' : '#72ffca';
  drawBossDominanceBase(ctx, t, '#63e2a0', enraged, 28, L);

  // Back half of 3D swirling cyclone wind vortex
  ctx.save();
  ctx.strokeStyle = rgba(emissive('#78ffd0', L), 0.56);
  ctx.lineWidth = 2.2;
  for (let k = 0; k < 2; k++) {
    const rot = t * 5.4 + k * Math.PI;
    ctx.beginPath(); ctx.ellipse(0, -15 - k * 15, 25 - k * 3, 6.8, 0, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, -15 - k * 15, 25 - k * 3, 6.8, 0, rot, rot + Math.PI * 0.9); ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(0, Math.sin(t * 6) * 2.6);

  // Swept aerodynamic turbine shoulder wings
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 12, -41); ctx.lineTo(s * 29, -51); ctx.lineTo(s * 24, -34); ctx.lineTo(s * 11, -31);
      ctx.closePath();
    }, s * 11, -51, s * 29, -31, '#b8ffee', '#2c8a92', '#103044', L, rim);
  }

  // Sculpted emerald-titanium aerodynamic storm armor + beveled shoulder pauldrons
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-18.5, -43); ctx.lineTo(18.5, -43); ctx.lineTo(13, -10); ctx.lineTo(0, -3.5); ctx.lineTo(-13, -10);
    ctx.closePath();
  }, -18.5, -43, 18.5, -4, '#9cf8e0', '#2a7e88', '#0e283c', L, rim);
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 11, -44); ctx.lineTo(s * 21.5, -40); ctx.lineTo(s * 17.5, -31); ctx.lineTo(s * 10, -34);
      ctx.closePath();
    }, s * 10, -44, s * 22, -31, '#c8fff2', '#3a9ca6', '#12384c', L, rim);
  }

  // Chest turbine plasma core
  drawGlow(ctx, 0, -29, 9.8, '#72ffca', 0.68);
  ctx.fillStyle = '#e2fff6';
  ctx.beginPath(); ctx.arc(0, -29, 3.6, 0, Math.PI * 2); ctx.fill();

  // Elongated High-Voltage Storm Plasma Lance thrusting downward!
  ctx.save();
  ctx.translate(18.8, -26 + (attacking ? 6.5 : 0));
  shadeLimb(ctx, 0, -25, 0, 21, 1.8, 1.5, '#e6fbff', '#3a6278', L, '#ffffff');
  drawGlow(ctx, 0, 23, 9.8, '#ffe852', attacking ? 0.88 : 0.58);
  shadePlate(ctx, () => {
    ctx.beginPath(); ctx.moveTo(-5.2, 15.5); ctx.lineTo(5.2, 15.5); ctx.lineTo(0, 29.8); ctx.closePath();
  }, -5.2, 15.5, 5.2, 29.8, '#ffffff', '#ffea58', '#98640e', L, '#ffffff');
  ctx.restore();

  // Angular Winged Cyber-Valkyrie Storm Helmet with glowing V-visor!
  const hy = -48.5;
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 8, hy - 2); ctx.lineTo(s * 22, hy - 16); ctx.lineTo(s * 14.5, hy + 2.5); ctx.closePath();
    }, s * 8, hy - 16, s * 22, hy + 2.5, '#fff6a4', '#f2c838', '#7c540c', L, '#ffffff');
  }
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(0, hy - 11.5); ctx.lineTo(10.4, hy - 5.0); ctx.lineTo(8.4, hy + 6.5);
    ctx.lineTo(0, hy + 10.5); ctx.lineTo(-8.4, hy + 6.5); ctx.lineTo(-10.4, hy - 5.0);
    ctx.closePath();
  }, -10.5, hy - 11.5, 10.5, hy + 10.5, '#9cf4f4', '#2c8496', '#0e2c40', L, rim);
  // Glowing golden tactical V-visor slit
  drawGlow(ctx, 0, hy - 0.5, 7.5, '#fff478', 0.72);
  ctx.fillStyle = '#0c1824';
  ctx.beginPath();
  ctx.moveTo(-7.8, hy - 3.2); ctx.lineTo(0, hy - 0.6); ctx.lineTo(7.8, hy - 3.2);
  ctx.lineTo(6.2, hy + 2.2); ctx.lineTo(0, hy + 4.0); ctx.lineTo(-6.2, hy + 2.2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#fff886';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(-6.4, hy - 1.2); ctx.lineTo(0, hy + 1.2); ctx.lineTo(6.4, hy - 1.2);
  ctx.stroke();
  ctx.restore();

  // Front sweeping cyclone wind ribbon across lower body
  ctx.strokeStyle = rgba(emissive('#a8ffe2', L), 0.78);
  ctx.lineWidth = 2.0;
  ctx.beginPath(); ctx.ellipse(0, -14, 24.5, 6.2, 0, 0.15, Math.PI - 0.15); ctx.stroke();
}

// Boss 9: Iron Warden (-90% BALLISTIC DMG — Walking Fortress + Twin Interlocking Tower Shields!)
function drawBossWarden(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const stride = t * 2.6;
  const rim = enraged ? '#ff8248' : '#72dcff';
  drawBossDominanceBase(ctx, t, '#8ab4d8', enraged, 30, L);

  ctx.save();
  ctx.translate(0, Math.abs(Math.sin(stride)) * -1.8);

  // Heavy fortress citadel chassis + twin shoulder turret pods
  shadePlate(ctx, () => {
    rRect(ctx, -23.5, -54, 47, 44, 6.0);
  }, -24, -54, 24, -10, '#cedee8', '#5a7288', '#1c2632', L, rim);

  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      rRect(ctx, s * 18.5 - 4.2, -59.5, 8.4, 7.5, 2.0);
    }, s * 18.5 - 4, -60, s * 18.5 + 4, -52, '#9eb2c2', '#4a5c6e', '#1a242e', L, rim);
    drawGlow(ctx, s * 18.5, -55.5, 5.5, enraged ? '#ff4430' : '#ffba38', 0.70);
    ctx.fillStyle = emissive(enraged ? '#ff5840' : '#ffd452', L);
    ctx.beginPath(); ctx.arc(s * 18.5, -55.5, 2.0, 0, Math.PI * 2); ctx.fill();
  }

  // TWIN MASSIVE interlocking 3D beveled fortress tower shields!
  const spread = attacking ? 4.5 : 0;
  for (const s of [-1, 1]) {
    const sx = s < 0 ? -29 - spread : 4 + spread;
    shadePlate(ctx, () => {
      rRect(ctx, sx, -43.5, 25, 39.5, 4.2);
    }, sx, -43.5, sx + 25, -4, '#edf6fc', '#7e96ac', '#243442', L, rim);

    rRect(ctx, sx + 2.2, -41.2, 20.6, 35.0, 2.6);
    ctx.strokeStyle = rgba('#ffffff', 0.28);
    ctx.lineWidth = 1.0;
    ctx.stroke();

    ctx.fillStyle = atmo('#f4c84c', L, 0.36);
    ctx.fillRect(sx + 3.8, -26.5, 17.4, 4.4);
    ctx.fillStyle = '#182028';
    for (let k = 0; k < 3; k++) ctx.fillRect(sx + 5.6 + k * 5.2, -26.5, 2.2, 4.4);

    const innerX = s < 0 ? sx + 24.0 : sx + 1.0;
    ctx.strokeStyle = emissive(rim, L);
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(innerX, -40); ctx.lineTo(innerX, -7); ctx.stroke();
  }

  // Armored fortress bunker helmet peering over shields
  shadePlate(ctx, () => {
    rRect(ctx, -11.5, -60.5, 23, 16.5, 4.8);
  }, -11.5, -60.5, 11.5, -44, '#b8ccd8', '#5e7488', '#1e2a36', L, rim);
  ctx.fillStyle = '#0c141c';
  ctx.fillRect(-8.5, -54.0, 17.0, 4.8);
  const opticC = enraged ? '#ff5438' : '#72f4ff';
  drawGlow(ctx, 0, -51.6, 9.5, opticC, 0.65);
  ctx.fillStyle = emissive(opticC, L);
  ctx.fillRect(-6.4, -52.8, 4.8, 2.4);
  ctx.fillRect(1.6, -52.8, 4.8, 2.4);
  ctx.restore();
}

// Boss 10: Chaos Maker (Apex S+ Warlord — Cosmic Void Mantle, Gold Imperial Crown & 4 Orbiting Runes!)
function drawBossChaosMaker(ctx, t, attacking, _enemy, L) {
  const pulse = 0.72 + 0.28 * Math.sin(t * 6.5);
  const rim = '#e276ff';
  drawBossDominanceBase(ctx, t, '#d25cff', true, 33, L);

  drawGlow(ctx, 0, -37, 42, '#a834ff', 0.44 * pulse);
  drawGlow(ctx, 0, -37, 22, '#ffd858', 0.32 * pulse);

  ctx.save();
  ctx.translate(0, Math.sin(t * 3.4) * 3.0);

  // Back orbiting Chaos Runes
  for (let i = 0; i < 4; i++) {
    const a = t * 2.4 + (i * Math.PI) / 2;
    if (Math.sin(a) < 0) {
      const rx = Math.cos(a) * 29.5;
      const ry = -32.5 + Math.sin(a) * 11.5;
      const col = i % 2 === 0 ? '#ffd854' : '#e072ff';
      drawGlow(ctx, rx, ry, 7.5, col, 0.45);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(rx, ry - 4.2); ctx.lineTo(rx + 3.6, ry); ctx.lineTo(rx, ry + 4.2); ctx.lineTo(rx - 3.6, ry);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Layered obsidian-violet eldritch cyber-mantle & burnished gold pauldrons
  const bg = ctx.createRadialGradient(-4, -38, 3, 0, -28, 30);
  bg.addColorStop(0, '#b85cf2');
  bg.addColorStop(0.5, atmo('#4a1878', L, 0.35));
  bg.addColorStop(1, atmo('#120422', L, 0.46));
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(-23.5, -47); ctx.quadraticCurveTo(0, -56, 23.5, -47);
  ctx.lineTo(19, -8); ctx.lineTo(8.5, -14.5); ctx.lineTo(0, -3.5); ctx.lineTo(-8.5, -14.5); ctx.lineTo(-19, -8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba(emissive(rim, L), 0.78);
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Burnished gold cathedral-armor shoulder crests
  for (const s of [-1, 1]) {
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 12, -48); ctx.lineTo(s * 26.0, -47.5); ctx.lineTo(s * 21.5, -35.5); ctx.lineTo(s * 11, -39); ctx.closePath();
    }, s * 11, -48, s * 26, -35.5, '#fff29c', '#e6a828', '#5e3808', L, '#fff6b2');
  }
  drawGlow(ctx, 0, -29, 10.5, '#ffd858', 0.64);
  ctx.strokeStyle = '#ffe878';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -36); ctx.lineTo(6.5, -29); ctx.lineTo(0, -22); ctx.lineTo(-6.5, -29); ctx.closePath();
  ctx.stroke();

  // Floating jagged gold-and-obsidian imperial cyber-crown
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-13.5, -56); ctx.lineTo(-16, -67.5); ctx.lineTo(-6.2, -60);
    ctx.lineTo(0, -72); ctx.lineTo(6.2, -60); ctx.lineTo(16, -67.5); ctx.lineTo(13.5, -56);
    ctx.closePath();
  }, -16, -72, 16, -56, '#fff8a8', '#f0b82c', '#684208', L, '#ffffff');

  // Sculpted angular cosmic void skull visage (5 glowing golden-white eyes!)
  shadeSkull(ctx, 0, -47.5, 11.4, 0, '#582086', '#220a3a', '#090212', L, rim);
  for (const [ex, ey, er] of [[-5.0, -48, 2.4], [5.0, -48, 2.4], [0, -52.5, 2.0], [-3.4, -43.2, 1.65], [3.4, -43.2, 1.65]]) {
    const ec = attacking ? '#ffffff' : '#ffe85c';
    drawGlow(ctx, ex, ey, er * 2.8, ec, 0.74);
    ctx.fillStyle = ec;
    ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2); ctx.fill();
  }

  // Front orbiting Chaos Runes sweeping IN FRONT of mantle!
  for (let i = 0; i < 4; i++) {
    const a = t * 2.4 + (i * Math.PI) / 2;
    if (Math.sin(a) >= 0) {
      const rx = Math.cos(a) * 29.5;
      const ry = -32.5 + Math.sin(a) * 11.5;
      const col = i % 2 === 0 ? '#ffe058' : '#e478ff';
      drawGlow(ctx, rx, ry, 9.5, col, 0.74);
      shadePlate(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(rx, ry - 5.2); ctx.lineTo(rx + 4.4, ry); ctx.lineTo(rx, ry + 5.2); ctx.lineTo(rx - 4.4, ry);
        ctx.closePath();
      }, rx - 4.5, ry - 5.2, rx + 4.5, ry + 5.2, '#ffffff', col, '#3a105c', L, '#ffffff');
    }
  }
  ctx.restore();
}

// Boss 11: Mutant Wasp Queen (AIRBORNE + RANGED Empress — 4 beating iridescent wings & twin stingers!)
function drawBossWaspQueen(ctx, t, attacking, enemy, L) {
  const enraged = enemy?.enraged === true;
  const rim = enraged ? '#ff5248' : '#ffe864';
  const venomCol = attacking ? '#d4ff3c' : '#8ef036';

  ctx.save();
  ctx.translate(0, -24);

  for (const s of [-1, 1]) {
    for (const [wy, scaleW, phase] of [[-12.5, 1.04, 0], [-2.0, 0.80, 0.62]]) {
      ctx.save();
      ctx.rotate(s * (0.24 + Math.sin(t * 28 + phase) * 0.22));
      const wg = ctx.createLinearGradient(0, wy, s * 38 * scaleW, wy);
      wg.addColorStop(0, rgba('#e0fcff', 0.72));
      wg.addColorStop(0.5, rgba('#5ae2fa', 0.36));
      wg.addColorStop(1, rgba('#c278ff', 0.20));
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.ellipse(s * 24.5 * scaleW, wy, 17.8 * scaleW, 7.8 * scaleW, s * -0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = rgba(emissive('#a8f8ff', L), 0.78);
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.strokeStyle = rgba('#ffffff', 0.35);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(s * 9 * scaleW, wy + 1); ctx.lineTo(s * 34 * scaleW, wy - 3 * scaleW);
      ctx.stroke();
      ctx.restore();
    }
  }

  shadeOrb(ctx, 0, -4, 16.0, 20.6, 0, '#ffec64', '#d88c14', '#4a2206', L, rim, 0.82);

  ctx.strokeStyle = atmo('#141218', L, 0.42);
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(-14.2, -13.5); ctx.quadraticCurveTo(0, -10.5, 14.2, -13.5);
  ctx.moveTo(-15.2, -3.5); ctx.quadraticCurveTo(0, -0.2, 15.2, -3.5);
  ctx.moveTo(-12.5, 6.5); ctx.quadraticCurveTo(0, 9.2, 12.5, 6.5);
  ctx.stroke();

  for (const s of [-1, 1]) {
    drawGlow(ctx, s * 9.5, -8, 4.5, venomCol, 0.56);
    ctx.fillStyle = emissive(venomCol, L);
    ctx.beginPath(); ctx.arc(s * 9.5, -8, 1.6, 0, Math.PI * 2); ctx.fill();
  }

  for (const s of [-1, 1]) {
    drawGlow(ctx, s * 10, 20.5, attacking ? 9.2 : 5.5, venomCol, attacking ? 0.86 : 0.48);
    shadePlate(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(s * 10 - 3.4, 11.5); ctx.lineTo(s * 10 + 3.4, 11.5);
      ctx.lineTo(s * 10, 24.5 + (attacking ? 3.5 : 0));
      ctx.closePath();
    }, s * 10 - 3.4, 11.5, s * 10 + 3.4, 25, '#e8ff86', venomCol, '#1c4c10', L, venomCol);
  }

  // Royal Crimson Spiked Crown Crest + Angular Mandible Visor
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-10.5, -22.5); ctx.lineTo(-13.0, -32.5); ctx.lineTo(-4.2, -25.8);
    ctx.lineTo(0, -36.0); ctx.lineTo(4.2, -25.8); ctx.lineTo(13.0, -32.5); ctx.lineTo(10.5, -22.5);
    ctx.closePath();
  }, -13, -36, 13, -22, '#ff7878', enraged ? '#ff2424' : '#d41c30', '#4a0612', L, '#ff9898');

  for (const s of [-1, 1]) {
    drawGlow(ctx, s * 6.8, -1.0, 8.2, '#ff2c38', 0.74);
    shadeOrb(ctx, s * 6.8, -1.0, 4.8, 6.0, s * 0.2, '#ff8686', '#e61c2c', '#4a0610', L, '#ffaaaa', 0.65);
  }
  ctx.restore();
}

// =========================================================================
// LEGACY SPECIES PAINTERS (UPGRADED TO FULL 3D CYBERPUNK QUALITY)
// =========================================================================

function drawRunner(ctx, t, attacking, _enemy, L) {
  const stride = t * 11.8;
  if (!L.reduced) {
    ctx.strokeStyle = rgba(emissive('#ff8a32', L), 0.36 * (1 - L.fog * 0.3));
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-6, -24); ctx.lineTo(-6, -32);
    ctx.moveTo(6, -22); ctx.lineTo(6, -30);
    ctx.stroke();
  }
  drawHumanoid3D(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -2.6, lean: Math.sin(stride) * 1.9, attacking,
    skinHi: '#b4dc7c', skinMid: '#709c42', skinDark: '#2c461c',
    coatHi: '#f88632', coatMid: '#b84214', coatDark: '#48180a',
    pantsHi: '#2c3442', pantsDark: '#12161e',
    vestAccent: '#ffdc64', rimColor: '#ff9638', reflectColor: '#ff7424',
    cyberArmSide: 1, headR: 5.4, torsoW: 11.2, torsoH: 9.6, armLen: 9.2, legH: 7.6,
    eyeColor: '#fff682', angry: true,
  }, L);
}

function drawSpitter(ctx, t, attacking, _enemy, L) {
  const stride = t * 5.0;
  drawHumanoid3D(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.6, lean: Math.sin(stride) * 1.0, attacking,
    skinHi: '#86d268', skinMid: '#44883c', skinDark: '#1a3c1c',
    coatHi: '#42684c', coatMid: '#223e2c', coatDark: '#0e1c16',
    pantsHi: '#28362e', pantsDark: '#101814',
    rimColor: '#9cf848', reflectColor: '#82f038', veinColor: '#b4ff52',
    headR: 6.1, torsoW: 14.4, torsoH: 11.6, armLen: 10.4, legH: 8.6, eyeColor: '#dcff5c', angry: true,
    propFrontFn: (ty) => {
      const glow = 0.8 + 0.2 * Math.sin(t * 9);
      drawGlow(ctx, 0, ty + 6.0, 8.2, '#9cf838', 0.56 * glow);
      shadeOrb(ctx, 0, ty + 6.0, 4.6 * glow, 4.0 * glow, 0, '#e6ff84', '#86e82e', '#224c0e', L, '#d8ff72', 0.72);
    },
  }, L);
}

function drawShade(ctx, t, attacking, _enemy, L) {
  const floatY = Math.sin(t * 4.8) * 3.0;
  drawGroundBase(ctx, 8.0, 3.2, L, { lift: 4 + floatY, reflectColor: '#58f0ff', reflectH: 9 });
  ctx.save();
  ctx.translate(Math.cos(t * 3.6) * 2.0, -4 + floatY);

  drawGlow(ctx, 0, -14, 15, '#52e8ff', 0.34);
  const g = ctx.createLinearGradient(0, -27, 0, 2);
  g.addColorStop(0, rgba('#b8fbff', 0.90));
  g.addColorStop(0.5, rgba('#3e84b8', 0.72));
  g.addColorStop(1, rgba('#182a4c', 0.14));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, -27);
  ctx.bezierCurveTo(10.5, -24.5, 11.5, -10, 9.2, -1);
  ctx.lineTo(0, 1.5);
  ctx.lineTo(-9.2, -1);
  ctx.bezierCurveTo(-11.5, -10, -10.5, -24.5, 0, -27);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = rgba('#98f8ff', 0.45);
  ctx.lineWidth = 0.85;
  for (const gy of [-20, -13, -7]) {
    const gx = Math.sin(t * 14 + gy) * 1.5;
    ctx.beginPath(); ctx.moveTo(-7 + gx, gy); ctx.lineTo(7 + gx, gy); ctx.stroke();
  }

  const ec = attacking ? '#ffffff' : '#c8ffff';
  for (const s of [-1, 1]) {
    drawGlow(ctx, s * 3.3, -16, 4.2, ec, 0.75);
    ctx.fillStyle = ec;
    ctx.beginPath(); ctx.ellipse(s * 3.3, -16, 2.0, 2.6, 0, 0, Math.PI * 2); ctx.fill();
  }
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
// ELITE CYBER-CROWN, HIT-SHIELD HEX BARRIER & 3D DIEGETIC STATUS OVERLAYS
// =========================================================================

function drawEliteCrownAndAura(ctx, enemy, sz, t, L) {
  if (!enemy?.isElite || enemy?.isBoss) return;
  const pulse = 0.72 + 0.28 * Math.sin(t * 5.2);
  const fade = 1 - L.fog * 0.3;

  ctx.save();
  drawGlow(ctx, 0, -2, sz.width * 0.68, '#ffce44', 0.22 * pulse * fade);
  ctx.strokeStyle = rgba('#ffd84c', 0.85 * pulse * fade);
  ctx.lineWidth = 1.9;
  const rot = t * 1.6;
  for (let i = 0; i < 3; i++) {
    const a0 = rot + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.ellipse(0, -2, sz.width * 0.60, 6.2, 0, a0, a0 + Math.PI * 0.48);
    ctx.stroke();
  }

  const cy = -sz.height - 6 + Math.sin(t * 4.5) * 1.5;
  drawGlow(ctx, 0, cy - 2, 8.5, '#ffd84c', 0.45 * fade);
  shadePlate(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-6.2, cy + 2.2);
    ctx.lineTo(-7.2, cy - 4.8);
    ctx.lineTo(-2.6, cy - 1.2);
    ctx.lineTo(0, cy - 6.4);
    ctx.lineTo(2.6, cy - 1.2);
    ctx.lineTo(7.2, cy - 4.8);
    ctx.lineTo(6.2, cy + 2.2);
    ctx.closePath();
  }, -7.2, cy - 6.4, 7.2, cy + 2.2, '#fff8a8', '#f6c234', '#7a520c', L, '#ffffff');
  ctx.restore();
}

function drawHitShieldPips(ctx, enemy, sz, t, L) {
  const hits = Number.isFinite(enemy?.hitShield) ? Math.floor(enemy.hitShield) : 0;
  if (!(hits > 0)) return;
  const maxHits = Math.max(hits, Number.isFinite(enemy?.maxHitShield) ? Math.floor(enemy.maxHitShield) : 6);
  const cx = 0;
  const cy = -sz.height * 0.52;
  const rx = sz.width * 0.62;
  const ry = sz.height * 0.52;
  const fade = 1 - L.fog * 0.3;

  ctx.save();
  const shellGrad = ctx.createRadialGradient(cx - rx * 0.3, cy - ry * 0.3, 2, cx, cy, Math.max(rx, ry));
  shellGrad.addColorStop(0, rgba('#d2fbff', 0.24 * fade));
  shellGrad.addColorStop(0.65, rgba('#44c8ff', 0.14 * fade));
  shellGrad.addColorStop(1, rgba('#5ef2ff', 0.34 * fade));
  ctx.fillStyle = shellGrad;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba('#7ef6ff', 0.78 * fade);
  ctx.lineWidth = 1.45;
  ctx.stroke();

  const shown = Math.min(10, hits);
  const denom = Math.max(shown, maxHits > 6 ? shown : 6);
  for (let i = 0; i < shown; i++) {
    const a = t * 2.6 + (i * Math.PI * 2) / denom;
    const px = cx + Math.cos(a) * (rx + 2.4);
    const py = cy + Math.sin(a) * (ry * 0.62);
    const front = Math.sin(a) >= 0;
    const pr = front ? 3.2 : 2.3;
    drawGlow(ctx, px, py, pr * 2.2, '#5cf2ff', (front ? 0.65 : 0.32) * fade);
    ctx.fillStyle = front ? '#82f6ff' : '#3298c4';
    ctx.beginPath();
    ctx.moveTo(px, py - pr); ctx.lineTo(px + pr * 0.85, py); ctx.lineTo(px, py + pr); ctx.lineTo(px - pr * 0.85, py);
    ctx.closePath();
    ctx.fill();
    if (front) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(px, py - 0.5, 1.0, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Draws 3D diegetic status overlays on top of an enemy at its rendered body anchor (x, y).
 * Scales cleanly with `options.scale`, respects `altitudeApplied`/`skipAltitude`, and
 * blends subtly with `options.fog`.
 * Supports both `#13` object-map statuses and legacy array statuses.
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
  const fade = 1 - fog * 0.34;
  const sz = enemySize(enemy);
  const altApplied = Boolean(options.altitudeApplied || options.skipAltitude);
  const lift = altApplied ? 0 : enemyAltitude(enemy) * sc;
  const baseY = y - lift;

  const cy = -sz.height * 0.48;
  const rx = sz.width * 0.56;
  const ry = sz.height * 0.50;

  ctx.save();
  ctx.translate(x, baseY);
  ctx.scale(sc, sc);

  // 1. Slow — perspective-foreshortened cryogenic frost ring at feet
  if (isSlow && !isFreeze) {
    drawGlow(ctx, 0, -2, rx * 1.1, '#68e8ff', 0.25 * fade);
    ctx.fillStyle = rgba('#78eeff', 0.20 * fade);
    ctx.beginPath();
    ctx.ellipse(0, -2, rx * 0.98, 5.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba('#caf9ff', 0.80 * fade);
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }

  // 2. Frostbite — jagged frosted crystal rim shards & sub-zero mist
  if (isFrostbite) {
    ctx.strokeStyle = rgba('#8ef4ff', 0.84 * fade);
    ctx.lineWidth = 1.65;
    ctx.setLineDash?.([4, 3]);
    ctx.beginPath();
    ctx.ellipse(0, cy, rx * 0.96, ry * 0.96, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash?.([]);
    ctx.fillStyle = rgba('#e4fcff', 0.82 * fade);
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * rx * 0.72, cy - ry * 0.35);
      ctx.lineTo(s * (rx * 0.72 + 4.2), cy - ry * 0.55);
      ctx.lineTo(s * rx * 0.58, cy - ry * 0.15);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 3. Freeze — 3D FACETED TRANSLUCENT ICE CRYSTAL ENCASEMENT!
  if (isFreeze) {
    const cw = sz.width * 1.02;
    const ch = sz.height * 1.02;
    const left = -cw / 2;
    const top = -ch;
    const cham = Math.min(5.5, cw * 0.2);

    drawGlow(ctx, 0, cy, Math.max(cw, ch) * 0.72, '#62e4ff', 0.30 * fade);

    const iceGrad = ctx.createLinearGradient(left, top, left + cw, top + ch);
    iceGrad.addColorStop(0, rgba('#e8feff', 0.62 * fade));
    iceGrad.addColorStop(0.42, rgba('#78e2ff', 0.44 * fade));
    iceGrad.addColorStop(0.82, rgba('#2a94d0', 0.50 * fade));
    iceGrad.addColorStop(1, rgba('#164c82', 0.58 * fade));

    ctx.beginPath();
    ctx.moveTo(left + cham, top);
    ctx.lineTo(left + cw - cham, top);
    ctx.lineTo(left + cw, top + cham * 1.1);
    ctx.lineTo(left + cw - 1.2, 0);
    ctx.lineTo(left + 1.2, 0);
    ctx.lineTo(left, top + cham * 1.1);
    ctx.closePath();
    ctx.fillStyle = iceGrad;
    ctx.fill();

    ctx.fillStyle = rgba('#ffffff', 0.42 * fade);
    ctx.beginPath();
    ctx.moveTo(left + cham, top);
    ctx.lineTo(left + cw - cham, top);
    ctx.lineTo(left + cw - cham * 0.6, top + cham * 1.1);
    ctx.lineTo(left + cham * 0.6, top + cham * 1.1);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = rgba('#ffffff', 0.48 * fade);
    ctx.beginPath();
    ctx.moveTo(left + 3, top + cham);
    ctx.lineTo(left + cw * 0.52, top + 1.5);
    ctx.lineTo(left + cw * 0.22, top + ch * 0.55);
    ctx.lineTo(left + 2, top + ch * 0.42);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = rgba('#dcfeff', 0.86 * fade);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(left + cham, top);
    ctx.lineTo(left + cw - cham, top);
    ctx.lineTo(left + cw, top + cham * 1.1);
    ctx.lineTo(left + cw - 1.2, 0);
    ctx.lineTo(left + 1.2, 0);
    ctx.lineTo(left, top + cham * 1.1);
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = rgba('#ffffff', 0.62 * fade);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(left + cw * 0.68, top + ch * 0.28);
    ctx.lineTo(left + cw * 0.45, top + ch * 0.52);
    ctx.lineTo(left + cw * 0.62, top + ch * 0.72);
    ctx.stroke();
  }

  // 4. Burn — volumetric flickering 3D flames + warm body light + rising embers!
  if (isBurn) {
    const pulse = reduced ? 0.85 : 0.72 + 0.28 * Math.sin(time * 16 + x);
    drawGlow(ctx, 0, cy + 2, Math.max(rx, ry) * 1.22, '#ff6818', 0.38 * pulse * fade);

    for (let k = 0; k < 4; k++) {
      const fx = (k - 1.5) * rx * 0.42;
      const phase = time * 26 + k * 4.7 + x * 0.3;
      const rise = reduced ? 4 : (phase % 13);
      const sway = reduced ? 0 : Math.sin(time * 18 + k * 2.1) * 1.8;
      const fAlpha = Math.max(0.18, 1 - rise / 14) * fade;

      ctx.fillStyle = rgba('#ff5e18', 0.88 * fAlpha);
      ctx.beginPath();
      ctx.moveTo(fx - 3.0, cy + 7 - rise);
      ctx.quadraticCurveTo(fx + sway, cy - 3.5 - rise, fx + 3.0, cy + 7 - rise);
      ctx.quadraticCurveTo(fx, cy + 9.2 - rise, fx - 3.0, cy + 7 - rise);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = rgba('#fff286', 0.92 * fAlpha);
      ctx.beginPath();
      ctx.ellipse(fx + sway * 0.35, cy + 4.8 - rise, 1.4, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();

      const emberY = cy - 4 - ((phase * 1.35) % 16);
      ctx.fillStyle = rgba('#ffe472', 0.85 * fade);
      ctx.beginPath(); ctx.arc(fx + sway * 1.4, emberY, 0.95, 0, Math.PI * 2); ctx.fill();
    }
  }

  // 5. Paralyze — crackling neon cyan-gold high-voltage lightning arcs!
  if (isParalyze) {
    const jag = reduced ? 0 : Math.sin(time * 42 + x) * 3.8;
    const jag2 = reduced ? 0 : Math.cos(time * 36 + y) * 3.0;
    drawGlow(ctx, 0, cy, rx * 1.15, '#58ecff', 0.28 * fade);

    for (const [lw, col] of [[3.2, rgba('#ffe040', 0.42 * fade)], [1.35, rgba('#fff8a8', 0.95 * fade)]]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(-rx * 0.85, cy - ry * 0.52);
      ctx.lineTo(-rx * 0.18, cy - ry * 0.08 + jag);
      ctx.lineTo(rx * 0.26, cy - ry * 0.42 - jag);
      ctx.lineTo(rx * 0.85, cy + ry * 0.18);
      ctx.stroke();
    }

    for (const [lw, col] of [[2.8, rgba('#3ee8ff', 0.44 * fade)], [1.15, rgba('#d8fbff', 0.95 * fade)]]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(-rx * 0.72, cy + ry * 0.36);
      ctx.lineTo(-rx * 0.10, cy + jag2);
      ctx.lineTo(rx * 0.30, cy + ry * 0.30 - jag2);
      ctx.lineTo(rx * 0.72, cy + ry * 0.06);
      ctx.stroke();
    }
  }

  // 6. Vulnerable / Brittle — holographic Cyberpunk cyber-fracture target reticle!
  if (isVuln) {
    const vr = Math.max(8.5, sz.width * 0.36);
    const pulse = reduced ? 1 : 0.92 + 0.08 * Math.sin(time * 9);
    const rot = reduced ? 0 : time * 1.4;
    drawGlow(ctx, 0, cy, vr * 1.35, '#df5cff', 0.28 * fade);

    ctx.strokeStyle = rgba('#e474ff', 0.90 * fade);
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      const a0 = rot + (i * Math.PI) / 2 + 0.18;
      ctx.beginPath();
      ctx.arc(0, cy, vr * pulse, a0, a0 + Math.PI * 0.32);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(-vr - 3.2, cy); ctx.lineTo(-vr + 2.8, cy);
    ctx.moveTo(vr - 2.8, cy); ctx.lineTo(vr + 3.2, cy);
    ctx.moveTo(0, cy - vr - 3.2); ctx.lineTo(0, cy - vr + 2.8);
    ctx.moveTo(0, cy + vr - 2.8); ctx.lineTo(0, cy + vr + 3.2);
    ctx.stroke();

    ctx.strokeStyle = rgba('#ffd6ff', 0.95 * fade);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-4.4, cy - 4.4); ctx.lineTo(1.2, cy - 0.4); ctx.lineTo(-2.0, cy + 2.0); ctx.lineTo(4.4, cy + 5.2);
    ctx.stroke();
  }

  // 7. Poison — glowing toxic vapor miasma & rising bubbling acid sheen!
  if (isPoison) {
    drawGlow(ctx, 0, cy + 2, rx * 1.15, '#78f038', 0.28 * fade);
    for (let k = 0; k < 3; k++) {
      const px = (k - 1) * rx * 0.44;
      const rise = reduced ? 3 : ((time * 18 + k * 4.5 + y * 0.2) % 11);
      const br = 2.0 + (k === 1 ? 0.6 : 0);
      const bAlpha = Math.max(0.2, 1 - rise / 12) * fade;
      ctx.fillStyle = rgba('#8ef448', 0.85 * bAlpha);
      ctx.beginPath(); ctx.arc(px, cy + 4 - rise, br, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = rgba('#f0ffc8', 0.92 * bAlpha);
      ctx.beginPath(); ctx.arc(px - br * 0.3, cy + 3.4 - rise, br * 0.34, 0, Math.PI * 2); ctx.fill();
    }
  }

  // 8. Stun — tilted 3D holographic gold disorientation orbit above cranium!
  if (isStun) {
    const headY = -sz.height - 2.5;
    const orbitRx = Math.max(8.5, sz.width * 0.38);
    const orbitRy = 3.2;
    ctx.strokeStyle = rgba('#ffe468', 0.56 * fade);
    ctx.lineWidth = 1.0;
    ctx.beginPath(); ctx.ellipse(0, headY, orbitRx, orbitRy, 0, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k < 3; k++) {
      const ang = (reduced ? 0 : time * 5.2) + (k * Math.PI * 2) / 3;
      const sx = Math.cos(ang) * orbitRx;
      const sy = headY + Math.sin(ang) * orbitRy;
      const front = Math.sin(ang) >= 0;
      const rr = front ? 3.2 : 2.3;
      drawGlow(ctx, sx, sy, rr * 2.0, '#ffe858', 0.52 * fade);
      ctx.fillStyle = front ? '#fff496' : '#d8a832';
      ctx.beginPath();
      for (let p = 0; p < 8; p++) {
        const rad = p % 2 === 0 ? rr : rr * 0.42;
        const a = (p * Math.PI) / 4;
        const vx = sx + Math.cos(a) * rad;
        const vy = sy + Math.sin(a) * rad;
        if (p === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fill();
    }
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
  const frozen = getEnemyStatusValue(enemy, 'freeze') > 0;
  const t = (frozen ? 0 : time) + seedFrom(enemy);
  const attacking = enemy.attacking === true;
  const air = isAirEnemy(enemy);
  const altApplied = Boolean(opts.altitudeApplied || opts.skipAltitude);
  const altitude = altApplied ? 0 : enemyAltitude(enemy);
  const hoverBob = air && !opts.reducedMotion && !frozen ? Math.sin(t * 4.5) * 3.0 : 0;
  const sz = enemySize(enemy);
  const L = createLightRig(opts);

  if (air && opts.skipShadow !== true) {
    drawAirShadow(ctx, enemy, x, y, opts);
  }

  const sx = sc * (1 + fl * 0.13);
  const sy = sc * (1 - fl * 0.11);

  ctx.save();
  try {
    ctx.translate(x, y - altitude * sc + hoverBob * sc);
    ctx.scale(sx, sy);

    if (!enemy.burrowed) drawEliteCrownAndAura(ctx, enemy, sz, t, L);

    PAINTERS[kind](ctx, t, attacking, enemy, L);

    if (!enemy.burrowed && enemy.hitShield > 0) {
      drawHitShieldPips(ctx, enemy, sz, t, L);
    }

    if (air && !enemy.dead) {
      drawAirWingBadge(ctx, sz.width * 0.56, -sz.height * 0.92, L);
    }

    if (L.fog > 0.14 && !air) {
      const mistR = Math.max(sz.width * 0.65, 14);
      const mist = ctx.createRadialGradient(0, -sz.height * 0.2, 2, 0, -sz.height * 0.2, mistR);
      mist.addColorStop(0, rgba(L.fogColor, L.fog * 0.24));
      mist.addColorStop(1, rgba(L.fogColor, 0));
      ctx.fillStyle = mist;
      ctx.beginPath();
      ctx.ellipse(0, -sz.height * 0.18, mistR, sz.height * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    if (fl > 0.05) {
      const rad = Math.max(sz.width, sz.height) * 0.58;
      const gleam = ctx.createRadialGradient(0, -sz.height * 0.50, 1, 0, -sz.height * 0.50, rad);
      gleam.addColorStop(0, `rgba(255, 255, 255, ${(fl * 0.54).toFixed(3)})`);
      gleam.addColorStop(0.58, `rgba(182, 244, 255, ${(fl * 0.22).toFixed(3)})`);
      gleam.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = gleam;
      ctx.beginPath();
      ctx.arc(0, -sz.height * 0.50, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
}
