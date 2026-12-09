/**
 * Fencefall — Industrial-Military Elevated-Rampart Rotary Gatling Heavy Machine Gun Turret,
 * Optical Laser Designator & Automated Rampart Sentry Turrets.
 *
 * Coordinate & Contract Convention (synced with `camera3d.js`, `renderer.js`, `textures.js`):
 * - Heavy Rotary Gatling Turret mounts on the compressed elevated fortress command deck
 *   (`deckHeroY = 604`, `anchorX = 180`, `anchorY = deckHeroY + HERO_ANCHOR_Y_OFFSET = 598`, `scale = 1.12`).
 * - Hydraulic stabilizer outriggers bolt cleanly at `sy ≈ 596..604` (above the bottom Wall HP Bar at `y = 626`),
 *   while armored gunshield, electro-optic sight pod, and rotating multi-barrel Gatling cluster
 *   (`sy ≈ 506..518`) rise naturally ABOVE `parapetTopY = 546` and overlap the lower zombie road edge!
 * - Physical scaling:
 *     - Volley (`齐射`) increases barrel count (`4 -> 6 -> 8 -> 10 -> 12`), barrel cluster thickness (`clusterRadius`),
 *       and individual barrel gauge (`barrelGauge`) + breech/gunshield housing width.
 *     - Burst (`连射`) + Fire Rate / Attack Speed (`攻速` / Rapid / CDR / Overdrive) increase
 *       rotational barrel spin velocity (`targetSpinRate` rad/s) with flywheel spin-up/coast-down inertia.
 * - Weapon pivot & barrel muzzle tip contract in local unscaled space:
 *     `heroMuzzleOffset(aimAngle, recoil, reloadProg)`
 *   matching `renderer.js` & `actors3d.js` to the exact pixel at every aim angle & recoil.
 */
import { clamp } from '../shared.js';
import { CAMERA_3D, projectPoint, rgba, lerpColor } from './camera3d.js';
import { getGlowSprite } from './textures.js';

const HERO_W = 52;
const HERO_H = 56;
const GUN_PIVOT_Y = -44;
const MUZZLE_BASE_REACH = 38;
const MUZZLE_RECOIL_SHIFT = 3.2;

/**
 * Canonical vertical anchor offset relative to `CAMERA_3D.deckHeroY` (604):
 * plants the hydraulic stabilizer tripod on `sy ≈ 596..604`, elevates the rotary breech &
 * multi-barrel cluster above `parapetTopY` (546) & lower road (`fenceBaseY` = 530), and
 * leaves clean clearance above the bottom Wall HP Bar at `y = 626`.
 */
export const HERO_ANCHOR_Y_OFFSET = -6;

/**
 * Single-source-of-truth Gatling turret barrel muzzle coordinates in local unscaled space.
 * Centered on the turret swivel cradle (`pivotX = 0`) so rotary barrels, tracers, laser sight,
 * and muzzle flash align pixel-for-pixel across Canvas2D & WebGL2 at every aim angle & recoil.
 */
export function heroMuzzleOffset(aimAngle = -Math.PI / 2, recoil = 0, reloadProg = 0) {
  const ang = Number.isFinite(aimAngle) ? aimAngle : -Math.PI / 2;
  const rec = clamp(Number.isFinite(recoil) ? recoil : 0, 0, 1);
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const pivotX = 0;
  const reach = MUZZLE_BASE_REACH - rec * MUZZLE_RECOIL_SHIFT;
  const rProg = Number.isFinite(reloadProg) && reloadProg > 0 && reloadProg < 1 ? reloadProg : 0;
  const reloadDip = rProg > 0 ? Math.sin(rProg * Math.PI) : 0;
  return {
    pivotX,
    pivotY: GUN_PIVOT_Y,
    x: pivotX + cos * reach,
    y: GUN_PIVOT_Y + sin * reach + reloadDip * 3.2,
  };
}

/**
 * Computes physically coherent Gatling turret geometry & rotational kinematics:
 * - Volley (`齐射`) scales barrel count (4..12), cluster thickness (`clusterRadius`), barrel gauge & housing width.
 * - Burst (`连射`) + Fire Rate (`攻速`: rapid fire, CDR, Overdrive) scale rotational spin speed (`targetSpinRate` rad/s).
 */
export function computeGatlingVisualParams(opts = {}) {
  const gun = opts?.gun && typeof opts.gun === 'object' ? opts.gun : null;
  const mods = gun?.mods && typeof gun.mods === 'object' ? gun.mods : {};
  const upg = opts?.upgrades && typeof opts.upgrades === 'object' ? opts.upgrades : {};
  const metaStats = opts?.metaStats && typeof opts.metaStats === 'object' ? opts.metaStats : null;
  const overdriveActive = Boolean(opts?.overdriveActive || opts?.overdrive);

  const rawVolley = Number.isFinite(opts?.volleyCount)
    ? opts.volleyCount
    : (1
      + Math.max(Number(mods.volley) || 0, Number(upg.gun_volley) || 0, Number(upg.volley) || 0)
      + Math.max(0, Math.floor(Number(metaStats?.gunVolleyBonus) || 0)));
  const volleyCount = clamp(Math.floor(rawVolley || 1), 1, 6);

  const rawBurst = Number.isFinite(opts?.burstCount)
    ? opts.burstCount
    : (1 + Math.max(Number(mods.burst) || 0, Number(upg.gun_burst) || 0));
  const burstCount = clamp(Math.floor(rawBurst || 1), 1, 6);

  let fireInterval = Number.isFinite(opts?.fireInterval) && opts.fireInterval > 0
    ? opts.fireInterval
    : null;
  if (fireInterval == null) {
    const rapidLv = Math.max(Number(mods.rapid) || 0, Number(upg.gun_rapid) || 0);
    const cdr = clamp(Number(metaStats?.cdr) || 0, 0, 0.70);
    const baseInt = 0.36 / (1 + 0.25 * rapidLv);
    fireInterval = clamp(baseInt * (1 - cdr * 0.45) * (overdriveActive ? 0.78 : 1), 0.05, 1.2);
  } else {
    fireInterval = clamp(fireInterval, 0.04, 1.5);
  }

  // Volley (`齐射`) -> thicker multi-barrel cluster & heavier breech/shield housing
  const tier = volleyCount - 1; // 0..5
  const barrelCount = 4 + tier * 2; // 4, 6, 8, 10, 12, 14 barrels
  const clusterRadius = Number((2.75 + tier * 1.15).toFixed(3));
  const barrelGauge = Number((1.30 + tier * 0.16).toFixed(3));
  const housingHalf = Number((5.6 + tier * 0.92).toFixed(3));
  const brakeRadius = Number((clusterRadius + barrelGauge * 0.65).toFixed(3));

  // Burst (`连射`) + Attack Speed (`1 / fireInterval`) + Overdrive -> rotational spin velocity (rad/s)
  const fireRate = 1 / fireInterval;
  const burstFactor = 1 + Math.max(0, burstCount - 1) * 0.68;
  const overdriveFactor = overdriveActive ? 1.45 : 1.0;
  const targetSpinRate = Number(clamp(fireRate * burstFactor * overdriveFactor * 2.55, 2.2, 62).toFixed(3));

  return {
    volleyCount,
    burstCount,
    fireInterval: Number(fireInterval.toFixed(4)),
    barrelCount,
    clusterRadius,
    barrelGauge,
    housingHalf,
    brakeRadius,
    targetSpinRate,
  };
}

const ELEMENT_VISUALS = Object.freeze({
  physical: {
    flash: '#ffbe4a',
    core: '#fff9e2',
    deep: '#b45410',
    laser: '#ffd866',
    coil: '#f5c754',
    shell: '#e8bc58',
    accent: '#ffd25e',
    rim: '#ffbc52',
    smoke: '#9cb0c4',
  },
  fire: {
    flash: '#ff5c1c',
    core: '#fff1c2',
    deep: '#9a1808',
    laser: '#ff6c2a',
    coil: '#ff6620',
    shell: '#ff8a3a',
    accent: '#ff7a2c',
    rim: '#ff6824',
    smoke: '#c48668',
  },
  ice: {
    flash: '#54eeff',
    core: '#f4feff',
    deep: '#0e6088',
    laser: '#6cf0ff',
    coil: '#64ecff',
    shell: '#b8f6ff',
    accent: '#7cf2ff',
    rim: '#50e8ff',
    smoke: '#a8d8e8',
  },
  electric: {
    flash: '#48e0ff',
    core: '#fffce2',
    deep: '#184ba4',
    laser: '#5ee6ff',
    coil: '#ffe848',
    shell: '#ffea64',
    accent: '#ffe850',
    rim: '#5ae6ff',
    smoke: '#9cc4dc',
  },
  wind: {
    flash: '#48e8a4',
    core: '#ecfff7',
    deep: '#106848',
    laser: '#62f2b8',
    coil: '#52e8a8',
    shell: '#9af6d0',
    accent: '#64f0b4',
    rim: '#4ceaa8',
    smoke: '#9ec8bc',
  },
  energy: {
    flash: '#d25eff',
    core: '#fdf0ff',
    deep: '#561488',
    laser: '#dc78ff',
    coil: '#ce60ff',
    shell: '#e6a0ff',
    accent: '#dc74ff',
    rim: '#d264ff',
    smoke: '#b8a0cc',
  },
});

const TURRET_PALETTES = Object.freeze({
  bolt: {
    primary: '#f5c854',
    bright: '#fff3ba',
    deep: '#825610',
    sensor: '#ff4256',
    chassisTop: '#6c8296',
    chassisMid: '#2a3745',
    chassisDark: '#10161f',
  },
  fire: {
    primary: '#ff6020',
    bright: '#ffd898',
    deep: '#8c180a',
    sensor: '#ff9634',
    chassisTop: '#6e5a56',
    chassisMid: '#312629',
    chassisDark: '#140f13',
  },
  frost: {
    primary: '#5eeeff',
    bright: '#e8feff',
    deep: '#125a82',
    sensor: '#8ef6ff',
    chassisTop: '#7c9ab0',
    chassisMid: '#2f4658',
    chassisDark: '#101c28',
  },
  lightning: {
    primary: '#ffe448',
    bright: '#fffce0',
    deep: '#205298',
    secondary: '#48e8ff',
    sensor: '#56ecff',
    chassisTop: '#5e7690',
    chassisMid: '#25354a',
    chassisDark: '#0f1724',
  },
  poison: {
    primary: '#7ef246',
    bright: '#dfffba',
    deep: '#1e5416',
    sensor: '#a6ff58',
    chassisTop: '#596e5e',
    chassisMid: '#25342a',
    chassisDark: '#0f1813',
  },
  support: {
    primary: '#46f0d2',
    bright: '#d8fff8',
    deep: '#105c66',
    secondary: '#ffd464',
    sensor: '#68fff0',
    chassisTop: '#6a8494',
    chassisMid: '#2b404e',
    chassisDark: '#101c26',
  },
});

function elementStyle(element) {
  const key = String(element || 'physical').toLowerCase();
  return ELEMENT_VISUALS[key] || ELEMENT_VISUALS.physical;
}

function resolveLighting(opts) {
  const rig = opts?.lighting && typeof opts.lighting === 'object' ? opts.lighting : null;
  return {
    keyLight: opts?.keyLight || rig?.keyLight || '#ffb85c',
    rimColor: opts?.rimColor || rig?.rimColor || '#48e8ff',
    neonPrimary: rig?.neonPrimary || '#38f2ff',
    neonSecondary: rig?.neonSecondary || '#ff4f7a',
    ambientDark: rig?.ambientDark || '#070a12',
  };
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

function chamferRect(ctx, x, y, w, h, cut = 2.6) {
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

function tracePoly(ctx, pts) {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 1) {
    if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
    else ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
}

/**
 * Hardware-accelerated cached optical bloom stamp (`getGlowSprite` from `./textures.js`),
 * supporting circular or elliptical/anamorphic halos with safe radial-gradient fallback
 * on mock contexts lacking `drawImage`.
 */
function stampGlow(ctx, x, y, rx, ry, color, alpha = 1, composite = 'lighter') {
  if (!ctx || !(rx > 0.2) || !(ry > 0.2) || !(alpha > 0.004)) return;
  const a = clamp(alpha, 0, 1);
  const maxR = Math.max(rx, ry);
  const sprite = typeof ctx.drawImage === 'function'
    ? getGlowSprite(color, maxR > 42 ? 128 : 64)
    : null;

  ctx.save();
  if (composite && 'globalCompositeOperation' in ctx) {
    ctx.globalCompositeOperation = composite;
  }
  const baseAlpha = Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1;
  ctx.globalAlpha = baseAlpha * a;
  if (sprite) {
    ctx.drawImage(sprite, x - rx, y - ry, rx * 2, ry * 2);
  } else {
    ctx.translate(x, y);
    if (Math.abs(rx - ry) > 0.02) ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, rgba('#ffffff', 0.85));
    g.addColorStop(0.26, rgba(color, 0.56));
    g.addColorStop(0.65, rgba(color, 0.16));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

const PART_CACHE = new Map();
const MAX_PART_CACHE = 48;
const PART_SCALE = 2;

function createOffscreenPart(w, h) {
  const pw = Math.max(4, Math.ceil(w * PART_SCALE));
  const ph = Math.max(4, Math.ceil(h * PART_SCALE));
  try {
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(pw, ph);
      const octx = c.getContext('2d');
      if (isRichCtx(octx)) return { canvas: c, ctx: octx };
    }
  } catch { /* fallback below */ }
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = pw;
      c.height = ph;
      const octx = c.getContext && c.getContext('2d');
      if (isRichCtx(octx)) return { canvas: c, ctx: octx };
    }
  } catch { /* no offscreen canvas in headless Node */ }
  return null;
}

/**
 * Draws a rich articulated Defender part via a 2× Retina cached offscreen sprite
 * when `drawImage` & offscreen surfaces are available, falling back cleanly inline
 * on headless/mock 2D contexts.
 */
function drawCachedPart(ctx, key, w, h, ox, oy, renderFn) {
  if (typeof ctx.drawImage === 'function') {
    let entry = PART_CACHE.get(key);
    if (entry) {
      PART_CACHE.delete(key);
      PART_CACHE.set(key, entry);
      ctx.drawImage(entry.canvas, -entry.ox, -entry.oy, entry.w, entry.h);
      return;
    }
    const surf = createOffscreenPart(w, h);
    if (surf) {
      surf.ctx.save();
      surf.ctx.scale(PART_SCALE, PART_SCALE);
      surf.ctx.translate(ox, oy);
      renderFn(surf.ctx);
      surf.ctx.restore();
      entry = { canvas: surf.canvas, w, h, ox, oy };
      if (PART_CACHE.size >= MAX_PART_CACHE) {
        const oldest = PART_CACHE.keys().next().value;
        if (oldest !== undefined) PART_CACHE.delete(oldest);
      }
      PART_CACHE.set(key, entry);
      ctx.drawImage(entry.canvas, -entry.ox, -entry.oy, entry.w, entry.h);
      return;
    }
  }
  renderFn(ctx);
}

export function defenderSize(unit) {
  if (unit && (unit.kind === 'hero' || unit.type === 'hero')) {
    return { width: HERO_W, height: HERO_H };
  }
  return { width: 40, height: 40 };
}

// =========================================================================
// 1. REFINED DIEGETIC HOLOGRAPHIC DECK HUD & WET-STEEL REFLECTIONS
// =========================================================================
function drawStaticDeckBase(ctx, lighting) {
  const rx = 26.2;
  const ry = 10.6;
  const cy = 0.2;

  // Grounded hydraulic tripod stabilizer pad reflections on rain-slicked deck steel
  const smearGrad = ctx.createLinearGradient(0, -4, 0, 12);
  smearGrad.addColorStop(0, 'rgba(3, 6, 12, 0.50)');
  smearGrad.addColorStop(0.55, rgba(lighting.rimColor, 0.08));
  smearGrad.addColorStop(1, 'rgba(3, 6, 12, 0)');
  ctx.fillStyle = smearGrad;
  ctx.beginPath();
  ctx.ellipse(-15.5, 2.2, 5.2, 3.0, 0, 0, Math.PI * 2);
  ctx.ellipse(15.5, 2.2, 5.2, 3.0, 0, 0, Math.PI * 2);
  ctx.ellipse(0, 5.8, 6.2, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ultra-sleek holographic outer perimeter dial (razor hairline + 24 degree ticks)
  ctx.strokeStyle = rgba(lighting.neonPrimary, 0.20);
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.ellipse(0, cy, rx + 3.8, ry + 1.65, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = rgba(lighting.rimColor, 0.34);
  ctx.lineWidth = 0.58;
  ctx.beginPath();
  for (let i = 0; i < 24; i += 1) {
    const a = (i * Math.PI * 2) / 24;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const major = (i % 6) === 0;
    const rIn = major ? -2.2 : -1.1;
    const rOut = major ? 2.0 : 0.9;
    ctx.moveTo(ca * (rx + rIn), cy + sa * (ry + rIn * 0.42));
    ctx.lineTo(ca * (rx + rOut), cy + sa * (ry + rOut * 0.42));
  }
  ctx.stroke();

  // Grounded contact ambient occlusion shadow beneath heavy turret tripod mount
  const aoGrad = ctx.createRadialGradient(0, 0.6, 2, 0, 0.6, 21.5);
  aoGrad.addColorStop(0, 'rgba(2, 4, 9, 0.88)');
  aoGrad.addColorStop(0.58, 'rgba(2, 4, 9, 0.46)');
  aoGrad.addColorStop(1, 'rgba(2, 4, 9, 0)');
  ctx.fillStyle = aoGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0.6, 21.5, 8.2, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawDeckHologram(ctx, gun, style, lighting, time, reduced, totalLevels, flash, recoil, stance, lang, overdriveActive = false) {
  const hasGun = Boolean(gun && typeof gun === 'object');
  const maxMag = hasGun && Number.isFinite(gun.maxMag) && gun.maxMag > 0 ? gun.maxMag : 30;
  const mag = hasGun && Number.isFinite(gun.mag) ? clamp(gun.mag, 0, maxMag) : maxMag;
  const reloadTime = hasGun && Number.isFinite(gun.reloadTime) && gun.reloadTime > 0 ? gun.reloadTime : 1.5;
  const reloadTimer = hasGun && Number.isFinite(gun.reloadTimer) && gun.reloadTimer > 0 ? gun.reloadTimer : 0;
  const reloading = reloadTimer > 0;
  const ratio = reloading
    ? clamp(1 - reloadTimer / reloadTime, 0, 1)
    : clamp(mag / maxMag, 0, 1);

  const rx = 26.2;
  const ry = 10.6;
  const cy = 0.2;
  const muzzlePower = Math.max(recoil * 0.9, flash * 0.85);
  const odPulse = reduced ? 0.9 : 0.76 + 0.24 * Math.sin(time * 16.0);

  ctx.save();

  // 1a. Wet-steel specular reflection pool beneath Hero's stance + live muzzle bounce
  const reflPulse = reduced ? 0.86 : 0.78 + 0.22 * Math.sin(time * 2.5);
  stampGlow(ctx, -2.5, cy + 1.5, rx * 1.15, ry * 1.35, lighting.rimColor, 0.16 * reflPulse, 'lighter');
  if (overdriveActive) {
    stampGlow(ctx, -3.5, cy + 0.5, rx * 1.44, ry * 1.65, '#3ef4ff', 0.32 * odPulse, 'lighter');
    stampGlow(ctx, 3.5, cy - 0.4, rx * 1.22, ry * 1.42, '#ffd84d', 0.28 * odPulse, 'lighter');
  }
  if (muzzlePower > 0.06) {
    stampGlow(ctx, 2.0, cy - 0.8, rx * 1.25, ry * 1.45, overdriveActive ? '#4ef6ff' : style.flash, 0.26 * muzzlePower, 'lighter');
  }

  // 1b. Cached 2× Retina static dial, 24 degree ticks, boot smears & contact AO!
  const deckKey = `deck|${lighting.rimColor}|${lighting.neonPrimary}`;
  drawCachedPart(ctx, deckKey, 72, 38, 36, 18, (octx) => {
    drawStaticDeckBase(octx, lighting, stance);
  });

  // 4 crisp rotating tactical scanner arcs (accelerated hyper-cyan/gold overload arcs during Overdrive!)
  const holoSpin = reduced ? 0.35 : time * (overdriveActive ? 1.85 : 0.48);
  ctx.strokeStyle = overdriveActive
    ? rgba('#46f6ff', 0.82 * odPulse)
    : rgba(totalLevels >= 6 ? style.accent : lighting.neonPrimary, totalLevels >= 4 ? 0.54 : 0.34);
  ctx.lineWidth = overdriveActive ? 1.25 : 0.9;
  for (let i = 0; i < 4; i += 1) {
    const a0 = holoSpin + (i * Math.PI) / 2 + 0.24;
    const a1 = a0 + (overdriveActive ? 0.52 : 0.38);
    ctx.beginPath();
    ctx.ellipse(0, cy, rx + 3.8, ry + 1.65, 0, a0, a1);
    ctx.stroke();
  }

  // Overdrive counter-rotating gold overload perimeter ring + crackling discharge arcs
  if (overdriveActive) {
    const goldSpin = reduced ? -0.4 : -time * 2.35;
    ctx.strokeStyle = rgba('#ffd84d', 0.86 * odPulse);
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 4; i += 1) {
      const a0 = goldSpin + (i * Math.PI) / 2 + 0.16;
      const a1 = a0 + 0.44;
      ctx.beginPath();
      ctx.ellipse(0, cy, rx + 5.8, ry + 2.55, 0, a0, a1);
      ctx.stroke();
    }
    ctx.strokeStyle = rgba('#5cf8ff', 0.55 * odPulse);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.ellipse(0, cy, rx - 2.4, ry - 1.0, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (!reduced) {
      ctx.strokeStyle = rgba('#e6ffff', 0.88 * odPulse);
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (let k = 0; k < 4; k += 1) {
        const baseA = time * 3.4 + (k * Math.PI) / 2;
        const aMid = baseA + 0.19;
        const aEnd = baseA + 0.38;
        const jig = Math.sin(time * 42 + k * 2.1) * 2.1;
        const rOutX = rx + 4.8;
        const rOutY = ry + 2.1;
        ctx.moveTo(Math.cos(baseA) * rOutX, cy + Math.sin(baseA) * rOutY);
        ctx.lineTo(Math.cos(aMid) * (rOutX + jig), cy + Math.sin(aMid) * (rOutY + jig * 0.42));
        ctx.lineTo(Math.cos(aEnd) * rOutX, cy + Math.sin(aEnd) * rOutY);
      }
      ctx.stroke();
    }
  }

  // 1c. Ultra-crisp Diegetic Live Magazine / Reload Holographic Arc
  if (hasGun) {
    ctx.strokeStyle = 'rgba(5, 10, 18, 0.62)';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    const start = -Math.PI / 2;
    const end = start + Math.PI * 2 * ratio;
    const lowAmmo = !reloading && ratio <= 0.25;
    const pulse = reduced ? 0.92 : 0.78 + 0.22 * Math.sin(time * (reloading ? 10.5 : 7.0));
    const arcColor = reloading ? '#5ceeff' : lowAmmo ? '#ff4a3e' : (overdriveActive ? '#4cf6ff' : style.flash);

    if (ratio > 0.01) {
      ctx.strokeStyle = rgba(arcColor, (overdriveActive ? 0.40 : 0.26) * pulse);
      ctx.lineWidth = overdriveActive ? 3.5 : 3.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(0, cy, rx, ry, 0, start, end);
      ctx.stroke();

      ctx.strokeStyle = rgba(reloading ? '#c6fbff' : lowAmmo ? '#ff9080' : (overdriveActive ? '#fff2a6' : style.core), 0.94 * pulse);
      ctx.lineWidth = reloading ? 1.5 : (overdriveActive ? 1.55 : 1.3);
      ctx.beginPath();
      ctx.ellipse(0, cy, rx, ry, 0, start, end);
      ctx.stroke();

      const tipX = Math.cos(end) * rx;
      const tipY = cy + Math.sin(end) * ry;
      stampGlow(ctx, tipX, tipY, 4.4, 2.8, arcColor, 0.74 * pulse, 'lighter');
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (reloading && typeof ctx.fillText === 'function') {
      const bx = -18.5;
      const by = 7.2;
      const bw = 37;
      const bh = 8.4;
      ctx.fillStyle = 'rgba(5, 12, 22, 0.88)';
      rRect(ctx, bx, by, bw, bh, 2.0);
      ctx.fill();
      ctx.strokeStyle = rgba('#5ceeff', 0.78 * pulse);
      ctx.lineWidth = 0.75;
      ctx.stroke();

      ctx.fillStyle = rgba('#3ceeff', 0.32);
      rRect(ctx, bx + 1.0, by + 1.0, Math.max(0, (bw - 2.0) * ratio), bh - 2.0, 1.4);
      ctx.fill();

      ctx.fillStyle = '#dcfdff';
      ctx.font = '700 5.6px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lang === 'zh' ? '换弹' : 'RELOAD', 0, by + bh * 0.53);
    }
  }

  if (totalLevels >= 4) {
    const auraA = reduced ? 0.24 : 0.16 + 0.10 * Math.sin(time * 4.0);
    ctx.strokeStyle = rgba(overdriveActive ? '#ffd84d' : style.accent, auraA);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.ellipse(0, cy, rx - 3.8, ry - 1.6, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

// =========================================================================
// 2. INDUSTRIAL-MILITARY ROTARY GATLING HEAVY MACHINE GUN TURRET
//    6 Mechanical Parts: Hydraulic Stabilizer, Belt Ammo Drum, Armored Gunshield,
//    Rotary Drive Motor, Rotating Multi-Barrel Cluster, Fire-Control Optics.
//    - Volley (齐射) physically widens barrel count, cluster radius & breech bulk.
//    - Burst (连射) + Attack Speed (攻速) physically accelerate barrel spin RPM.
// =========================================================================
function renderStaticGatlingPedestal(ctx, lighting, style, eliteTrim) {
  const steelHi = lerpColor("#8aa4bc", lighting.keyLight, 0.22);
  const steelMid = lerpColor("#364656", lighting.rimColor, 0.10);
  const steelDark = "#121922";
  const trimCol = eliteTrim ? "#f5c24a" : style.accent;

  // 1. Splayed 3-point Hydraulic Stabilizer Outrigger Legs (boots / 液压稳座)
  const legs = [
    { bx: -5.5, by: -12.5, fx: -16.8, fy: 1.4, side: -1 },
    { bx: 5.5, by: -12.5, fx: 16.8, fy: 1.4, side: 1 },
    { bx: 0, by: -10.0, fx: 0, fy: 4.8, side: 0 },
  ];

  for (let i = 0; i < legs.length; i += 1) {
    const leg = legs[i];
    // Ground contact AO pad under footplate
    ctx.fillStyle = "rgba(2, 4, 9, 0.90)";
    ctx.beginPath();
    ctx.ellipse(leg.fx, leg.fy + 0.9, leg.side === 0 ? 6.2 : 5.2, 2.1, 0, 0, Math.PI * 2);
    ctx.fill();

    // Heavy bolted steel footplate
    const padGrad = ctx.createLinearGradient(leg.fx - 4.8, leg.fy - 2.2, leg.fx + 4.8, leg.fy + 1.5);
    padGrad.addColorStop(0, steelHi);
    padGrad.addColorStop(0.5, steelMid);
    padGrad.addColorStop(1, "#0b1017");
    ctx.fillStyle = padGrad;
    chamferRect(ctx, leg.fx - (leg.side === 0 ? 5.2 : 4.4), leg.fy - 2.1, leg.side === 0 ? 10.4 : 8.8, 3.0, 1.0);
    ctx.fill();
    ctx.strokeStyle = rgba(lighting.rimColor, 0.35);
    ctx.lineWidth = 0.6;
    ctx.stroke();

    // Anchor bolts
    ctx.fillStyle = "#b8cde0";
    ctx.fillRect(leg.fx - 3.2, leg.fy - 1.1, 1.1, 1.1);
    ctx.fillRect(leg.fx + 2.1, leg.fy - 1.1, 1.1, 1.1);

    // Armored hydraulic strut arm connecting footplate to central swivel pedestal
    const strutGrad = ctx.createLinearGradient(leg.bx, leg.by, leg.fx, leg.fy);
    strutGrad.addColorStop(0, steelHi);
    strutGrad.addColorStop(0.45, steelMid);
    strutGrad.addColorStop(1, steelDark);
    ctx.fillStyle = strutGrad;
    if (leg.side === 0) {
      tracePoly(ctx, [
        [-4.2, leg.by],
        [4.2, leg.by],
        [3.4, leg.fy - 1.4],
        [-3.4, leg.fy - 1.4],
      ]);
      ctx.fill();
      // Chrome hydraulic recoil piston rod
      ctx.fillStyle = "#c8d9e8";
      ctx.fillRect(-1.05, leg.by + 1.2, 2.1, leg.fy - leg.by - 3.2);
      ctx.fillStyle = "#1d2633";
      ctx.fillRect(-2.1, leg.by + 1.4, 4.2, 5.4);
      ctx.fillStyle = trimCol;
      ctx.fillRect(-1.5, leg.by + 3.2, 3.0, 1.0);
    } else {
      const s = leg.side;
      tracePoly(ctx, [
        [leg.bx - s * 1.4, leg.by - 2.0],
        [leg.bx + s * 2.6, leg.by + 1.0],
        [leg.fx + s * 2.4, leg.fy - 1.6],
        [leg.fx - s * 2.4, leg.fy - 1.6],
      ]);
      ctx.fill();
      // Parallel chrome hydraulic damper piston
      ctx.strokeStyle = "#b8d0e4";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(leg.bx + s * 1.2, leg.by - 0.8);
      ctx.lineTo(leg.fx - s * 1.0, leg.fy - 2.2);
      ctx.stroke();
      // Amber hazard stripe badge
      ctx.fillStyle = "#f5a60a";
      ctx.fillRect((leg.bx + leg.fx) * 0.5 - 1.4, (leg.by + leg.fy) * 0.5 - 1.0, 2.8, 1.3);
    }
  }

  // 2. Heavy Azimuth Turret Ring & Gear-Toothed Swivel Pedestal Column
  const ringGrad = ctx.createLinearGradient(-12, -16, 12, -10);
  ringGrad.addColorStop(0, "#19222d");
  ringGrad.addColorStop(0.32, steelHi);
  ringGrad.addColorStop(0.68, steelMid);
  ringGrad.addColorStop(1, "#0b1018");
  ctx.fillStyle = ringGrad;
  ctx.beginPath();
  ctx.ellipse(0, -11.5, 11.4, 4.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba(lighting.keyLight, 0.42);
  ctx.lineWidth = 0.75;
  ctx.stroke();

  // Gear teeth around swivel turret ring
  ctx.fillStyle = "#0a0f16";
  for (let t = -9; t <= 9; t += 3) {
    ctx.fillRect(t - 0.8, -11.8, 1.6, 2.3);
  }

  // Central Armored Elevation Column rising from ring (y=-13) to swivel cradle (y=-37)
  const colGrad = ctx.createLinearGradient(-7.8, -36, 7.8, -12);
  colGrad.addColorStop(0, steelHi);
  colGrad.addColorStop(0.36, steelMid);
  colGrad.addColorStop(0.76, "#1a2430");
  colGrad.addColorStop(1, "#0b1017");
  ctx.fillStyle = colGrad;
  tracePoly(ctx, [
    [-7.4, -12.5],
    [7.4, -12.5],
    [5.8, -34.5],
    [-5.8, -34.5],
  ]);
  ctx.fill();
  ctx.strokeStyle = rgba(lighting.rimColor, 0.34);
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Structural vertical ribs + twin elevation hydraulic rams
  ctx.fillStyle = "#0d131b";
  ctx.fillRect(-3.6, -32.0, 1.6, 18.0);
  ctx.fillRect(2.0, -32.0, 1.6, 18.0);
  ctx.fillStyle = "#a2bcd4";
  ctx.fillRect(-6.8, -31.5, 1.4, 15.5);
  ctx.fillRect(5.4, -31.5, 1.4, 15.5);

  // Turret armored yoke cradle arms embracing the Gatling breech
  const yokeGrad = ctx.createLinearGradient(-11, -44, 11, -33);
  yokeGrad.addColorStop(0, steelHi);
  yokeGrad.addColorStop(0.5, steelMid);
  yokeGrad.addColorStop(1, steelDark);
  ctx.fillStyle = yokeGrad;
  tracePoly(ctx, [
    [-9.6, -33.0],
    [9.6, -33.0],
    [11.0, -42.5],
    [7.6, -42.5],
    [6.6, -36.0],
    [-6.6, -36.0],
    [-7.6, -42.5],
    [-11.0, -42.5],
  ]);
  ctx.fill();

  // Center hazard chevron plate on pedestal chest
  ctx.fillStyle = "#141c26";
  rRect(ctx, -4.4, -27.5, 8.8, 9.2, 1.2);
  ctx.fill();
  ctx.fillStyle = trimCol;
  ctx.fillRect(-3.2, -25.8, 6.4, 1.5);
  ctx.fillStyle = "#f5a60a";
  ctx.fillRect(-3.2, -23.0, 2.2, 1.2);
  ctx.fillRect(0.2, -23.0, 3.0, 1.2);
}

function drawGatlingPedestalBase(ctx, lighting, style, eliteTrim) {
  const key = `gatling_ped|${lighting.keyLight}|${lighting.rimColor}|${style.accent}|${eliteTrim ? 1 : 0}`;
  drawCachedPart(ctx, key, 48, 56, 24, 46, (octx) => {
    renderStaticGatlingPedestal(octx, lighting, style, eliteTrim);
  });
}

function drawGatlingAmmoFeed(ctx, gun, style, lighting, barrelAngle, reduced, overdriveActive) {
  const hasGun = Boolean(gun && typeof gun === "object");
  const maxMag = hasGun && Number.isFinite(gun.maxMag) && gun.maxMag > 0 ? gun.maxMag : 30;
  const mag = hasGun && Number.isFinite(gun.mag) ? clamp(gun.mag, 0, maxMag) : maxMag;
  const magRatio = clamp(mag / maxMag, 0, 1);

  // Left-flank Heavy Belt Ammo Drum (pants / 弹链供弹箱) bolted to pedestal
  const dx = -14.2;
  const dy = -26.5;
  ctx.save();

  // Articulated brass cartridge feed belt curving from drum into rotary breech
  const beltPhase = reduced ? 0 : ((barrelAngle * 1.4) % 1);
  ctx.strokeStyle = "#18202c";
  ctx.lineWidth = 4.2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(dx + 3.8, dy - 3.5);
  ctx.quadraticCurveTo(-11.5, -39.5, -4.5, GUN_PIVOT_Y + 2.0);
  ctx.stroke();

  // Advancing golden brass / elemental cartridge links along the belt
  const linkCol = overdriveActive ? "#58f6ff" : style.shell;
  for (let i = 0; i < 6; i += 1) {
    const t = clamp((i + beltPhase) / 6, 0.04, 0.96);
    const inv = 1 - t;
    const lx = inv * inv * (dx + 3.8) + 2 * inv * t * (-11.5) + t * t * (-4.5);
    const ly = inv * inv * (dy - 3.5) + 2 * inv * t * (-39.5) + t * t * (GUN_PIVOT_Y + 2.0);
    ctx.fillStyle = linkCol;
    ctx.fillRect(lx - 1.5, ly - 0.9, 3.0, 1.5);
    ctx.fillStyle = "#fff6d6";
    ctx.fillRect(lx - 0.8, ly - 0.7, 1.2, 0.6);
  }

  // Heavy cylindrical ammo drum canister
  const drumGrad = ctx.createLinearGradient(dx - 5.2, dy - 6.0, dx + 5.2, dy + 6.5);
  drumGrad.addColorStop(0, lerpColor("#6d8296", lighting.keyLight, 0.16));
  drumGrad.addColorStop(0.45, "#2b3744");
  drumGrad.addColorStop(1, "#0d121a");
  ctx.fillStyle = drumGrad;
  chamferRect(ctx, dx - 5.2, dy - 6.2, 10.4, 12.6, 2.0);
  ctx.fill();
  ctx.strokeStyle = rgba(lighting.rimColor, 0.42);
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Stamped reinforcing drum ribs + hazard amber stencil
  ctx.fillStyle = "#101720";
  ctx.fillRect(dx - 4.2, dy - 2.6, 8.4, 1.3);
  ctx.fillRect(dx - 4.2, dy + 1.8, 8.4, 1.3);
  ctx.fillStyle = "#f5a60a";
  ctx.fillRect(dx - 3.6, dy - 4.8, 3.8, 1.2);

  // Live ammo gauge LED bar on drum flank
  const ledCol = magRatio <= 0.25 ? "#ff4242" : (overdriveActive ? "#4cf6ff" : style.accent);
  ctx.fillStyle = "#080d14";
  ctx.fillRect(dx + 1.4, dy - 4.6, 2.2, 9.2);
  const fillH = Math.max(1.2, 8.4 * magRatio);
  ctx.fillStyle = ledCol;
  ctx.fillRect(dx + 1.7, dy + 4.2 - fillH, 1.6, fillH);

  ctx.restore();
}

function drawGatlingRotaryAssembly(ctx, weapon, gatling, element, style, lighting, time, reduced, weaponOpts) {
  const { hasFire, hasFrost, hasArc, eliteTrim, reloading, overdriveActive, barrelAngle, spinSpeed } = weaponOpts;
  const { muzzleX, muzzleY, weaponAngle, recoil } = weapon;
  const { barrelCount, clusterRadius, barrelGauge, housingHalf, brakeRadius } = gatling;

  const steelTop = lerpColor("#9db4c8", lighting.keyLight, 0.22);
  const steelMid = lerpColor("#425466", lighting.rimColor, 0.08);
  const steelDark = "#121a24";
  const spinNorm = clamp((spinSpeed - 5) / 34, 0, 1);
  const heatGlow = clamp(spinNorm * 0.65 + recoil * 0.55 + (overdriveActive ? 0.45 : 0), 0, 1);

  ctx.save();
  ctx.translate(muzzleX, muzzleY);
  ctx.rotate(weaponAngle);

  // Coordinate frame: x = 0 is EXACT muzzle tip; breech sits around x = -38..-23; barrels span x = -23..-2.2!
  const breechBack = -41.5;
  const breechFront = -22.5;
  const barrelStart = breechFront;
  const barrelEnd = -2.4;
  const barrelLen = barrelEnd - barrelStart;

  // 1. Brushless Rotary Electric Drive Motor (gloves / 电机驱动器) mounted on right flank of breech
  const motorY = housingHalf + 1.8;
  const motorGrad = ctx.createLinearGradient(0, motorY - 2.6, 0, motorY + 3.6);
  motorGrad.addColorStop(0, "#7c94aa");
  motorGrad.addColorStop(0.45, "#283544");
  motorGrad.addColorStop(1, "#0c121a");
  ctx.fillStyle = motorGrad;
  rRect(ctx, -36.5, motorY - 2.2, 13.5, 5.2, 1.6);
  ctx.fill();
  ctx.strokeStyle = rgba(overdriveActive ? "#4cf6ff" : style.coil, 0.45 + spinNorm * 0.45);
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Cooling fins + spinning copper/elemental stator coils glowing brighter at higher RPM!
  const coilCol = overdriveActive ? "#58f6ff" : (spinNorm > 0.45 ? style.flash : "#d98b34");
  for (let f = 0; f < 5; f += 1) {
    const fx = -34.8 + f * 2.25;
    ctx.fillStyle = "#101720";
    ctx.fillRect(fx, motorY - 1.9, 1.0, 4.6);
    ctx.fillStyle = rgba(coilCol, 0.42 + spinNorm * 0.54);
    ctx.fillRect(fx + 1.0, motorY - 1.2, 0.9, 3.2);
  }
  if (spinNorm > 0.25 || overdriveActive) {
    stampGlow(ctx, -29.8, motorY + 0.4, 8.5, 4.0, overdriveActive ? "#48f6ff" : style.flash, 0.26 * (spinNorm + (overdriveActive ? 0.35 : 0)), "lighter");
  }

  // 2. Heavy Armored Rotary Breech Receiver Block (scales cleanly with volley housingHalf!)
  const breechGrad = ctx.createLinearGradient(0, -housingHalf, 0, housingHalf);
  breechGrad.addColorStop(0, steelTop);
  breechGrad.addColorStop(0.28, steelMid);
  breechGrad.addColorStop(0.75, "#1b2532");
  breechGrad.addColorStop(1, "#0b1018");
  ctx.fillStyle = breechGrad;
  chamferRect(ctx, breechBack, -housingHalf, breechFront - breechBack + 1.0, housingHalf * 2, 2.6);
  ctx.fill();
  ctx.strokeStyle = rgba(lighting.keyLight, 0.36);
  ctx.lineWidth = 0.75;
  ctx.stroke();

  // Rear heavy counterweight / hydraulic recoil buffer block
  ctx.fillStyle = "#131b26";
  rRect(ctx, breechBack - 2.6, -housingHalf * 0.68, 3.4, housingHalf * 1.36, 1.1);
  ctx.fill();
  ctx.fillStyle = eliteTrim ? "#f5c24a" : "#4b5e72";
  ctx.fillRect(breechBack + 2.2, -housingHalf + 1.2, 1.4, housingHalf * 2 - 2.4);

  // Receiver ejection chute + live capacitor energy cell strip
  ctx.fillStyle = "#080c12";
  rRect(ctx, -31.8, -housingHalf + 1.5, 6.2, 2.4, 0.6);
  ctx.fill();
  ctx.fillStyle = reloading
    ? rgba("#5ceeff", reduced ? 0.8 : 0.45 + 0.55 * Math.sin(time * 12))
    : rgba(overdriveActive ? "#58f6ff" : style.flash, 0.72 + recoil * 0.28);
  ctx.fillRect(-35.2, -1.25, 9.6, 2.5);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(-34.2, -0.5, 7.6, 1.0);

  // 3. Armored Ballistic Gunshield (armor / 装甲护盾架) — sloped V-wings framing the breech front
  const shieldHalf = housingHalf + 3.8;
  const shieldGrad = ctx.createLinearGradient(-25, -shieldHalf, -18, shieldHalf);
  shieldGrad.addColorStop(0, lerpColor("#98b0c4", lighting.keyLight, 0.24));
  shieldGrad.addColorStop(0.45, "#324354");
  shieldGrad.addColorStop(1, "#0e151f");
  ctx.fillStyle = shieldGrad;
  tracePoly(ctx, [
    [-25.8, -shieldHalf],
    [-20.6, -shieldHalf + 1.8],
    [-19.2, -clusterRadius - 1.2],
    [-19.2, clusterRadius + 1.2],
    [-20.6, shieldHalf - 1.8],
    [-25.8, shieldHalf],
    [-27.8, shieldHalf - 2.4],
    [-27.8, -shieldHalf + 2.4],
  ]);
  ctx.fill();
  ctx.strokeStyle = rgba(overdriveActive ? "#58f8ff" : lighting.rimColor, 0.55);
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Ballistic shield hazard stripes & structural rivets
  ctx.fillStyle = eliteTrim ? "#f5c24a" : "#f5a60a";
  ctx.fillRect(-25.4, -shieldHalf + 1.6, 2.8, 1.5);
  ctx.fillRect(-25.4, shieldHalf - 3.1, 2.8, 1.5);
  ctx.fillStyle = "#b8cee2";
  ctx.fillRect(-22.2, -shieldHalf + 2.8, 1.0, 1.0);
  ctx.fillRect(-22.2, shieldHalf - 3.8, 1.0, 1.0);

  // 4. TRUE 3D-PROJECTED ROTATING MULTI-BARREL GATLING CLUSTER (bracer / 旋转枪管组)
  //    Each +Volley adds barrels & widens clusterRadius; Burst + Attack Speed spin barrelAngle faster!
  const barrelSlots = [];
  for (let i = 0; i < barrelCount; i += 1) {
    const theta = barrelAngle + (i * Math.PI * 2) / barrelCount;
    barrelSlots.push({
      i,
      theta,
      lat: Math.sin(theta) * clusterRadius,
      depth: Math.cos(theta), // -1 = back, +1 = front
    });
  }
  barrelSlots.sort((a, b) => a.depth - b.depth);

  // Central rotary drive shaft visible inside barrel cluster
  ctx.fillStyle = "#090e15";
  ctx.fillRect(barrelStart, -clusterRadius * 0.55, barrelLen, clusterRadius * 1.1);

  // High-RPM thermal core glow radiating from inside spinning barrel assembly
  if (heatGlow > 0.14) {
    stampGlow(ctx, barrelStart + barrelLen * 0.52, 0, barrelLen * 0.52, clusterRadius * 1.35, overdriveActive ? "#4cf6ff" : style.flash, 0.34 * heatGlow, "lighter");
  }

  // Draw individual steel barrels back-to-front with depth shading + specular ridge
  for (let k = 0; k < barrelSlots.length; k += 1) {
    const b = barrelSlots[k];
    const dNorm = (b.depth + 1) * 0.5; // 0 (back) -> 1 (front)
    const tubeH = barrelGauge * (0.86 + dNorm * 0.24);
    const by = b.lat - tubeH * 0.5;

    // Depth-shaded steel barrel tube
    const topCol = dNorm > 0.65 ? steelTop : (dNorm > 0.32 ? "#62788e" : "#2b3847");
    const botCol = dNorm > 0.55 ? "#243140" : "#0b1017";
    ctx.fillStyle = topCol;
    rRect(ctx, barrelStart, by, barrelLen, tubeH, tubeH * 0.35);
    ctx.fill();

    // Lower shadow edge on barrel cylinder
    ctx.fillStyle = botCol;
    ctx.fillRect(barrelStart + 0.4, by + tubeH * 0.58, barrelLen - 0.8, tubeH * 0.42);

    // Crisp specular steel highlight along front-facing barrels
    if (dNorm > 0.45) {
      ctx.fillStyle = rgba("#e8f4ff", 0.24 + dNorm * 0.48);
      ctx.fillRect(barrelStart + 0.6, by + tubeH * 0.16, barrelLen - 1.2, Math.max(0.35, tubeH * 0.24));
    }

    // Incandescent barrel heat/elemental glow along muzzle half when spinning fast or firing
    if (heatGlow > 0.20 && dNorm > 0.30) {
      ctx.fillStyle = rgba(overdriveActive ? "#5cf8ff" : style.flash, heatGlow * dNorm * 0.45);
      ctx.fillRect(barrelEnd - barrelLen * 0.48, by + tubeH * 0.22, barrelLen * 0.46, tubeH * 0.52);
    }
  }

  // High-RPM rotary motion-blur streaks when spinSpeed > 15 rad/s (unmistakable physical spin!)
  if (!reduced && spinSpeed > 15) {
    const blurA = clamp((spinSpeed - 15) / 28, 0.08, 0.42);
    ctx.fillStyle = rgba("#d8ecff", blurA * 0.55);
    ctx.fillRect(barrelStart + 1.2, -clusterRadius * 0.88, barrelLen - 2.4, clusterRadius * 1.76);
    ctx.strokeStyle = rgba(overdriveActive ? "#5cf8ff" : style.core, blurA * 0.75);
    ctx.lineWidth = 0.7;
    for (let s = 0; s < 3; s += 1) {
      const sy = Math.sin(barrelAngle * 2.1 + s * 2.1) * clusterRadius * 0.85;
      ctx.beginPath();
      ctx.moveTo(barrelStart + 2.0, sy);
      ctx.lineTo(barrelEnd - 1.5, sy);
      ctx.stroke();
    }
  }

  // 3 Rotating Fluted Heavy Barrel Clamp Rings (notches physically rotate with barrelAngle!)
  const clampXs = [barrelStart + 3.2, barrelStart + barrelLen * 0.54, barrelEnd - 1.6];
  const clampHalf = brakeRadius + 0.55;
  for (let c = 0; c < clampXs.length; c += 1) {
    const cx = clampXs[c];
    const cw = c === 2 ? 2.4 : 2.0;
    const cGrad = ctx.createLinearGradient(0, -clampHalf, 0, clampHalf);
    cGrad.addColorStop(0, eliteTrim ? "#f2cc6c" : steelTop);
    cGrad.addColorStop(0.5, eliteTrim ? "#9c7426" : steelMid);
    cGrad.addColorStop(1, steelDark);
    ctx.fillStyle = cGrad;
    rRect(ctx, cx - cw * 0.5, -clampHalf, cw, clampHalf * 2, 0.65);
    ctx.fill();

    // Rotating fluted dark grooves & bright machined ribs across clamp face
    for (let k = 0; k < barrelSlots.length; k += 1) {
      const b = barrelSlots[k];
      if (b.depth < -0.15) continue;
      ctx.fillStyle = b.depth > 0.55 ? "#eaf6ff" : "#0b111a";
      ctx.fillRect(cx - cw * 0.38, b.lat - 0.45, cw * 0.76, 0.9);
    }
  }

  // 5. Elemental Barrel Shroud Attachments (Fire / Frost / Electric / Overdrive)
  if (hasFire) {
    ctx.fillStyle = "rgba(255, 92, 22, 0.86)";
    ctx.fillRect(barrelStart + 2.0, -clampHalf - 0.9, barrelLen * 0.62, 0.95);
    ctx.fillRect(barrelStart + 2.0, clampHalf - 0.05, barrelLen * 0.62, 0.95);
    ctx.fillStyle = "#ffe896";
    ctx.fillRect(barrelStart + 3.6, -clampHalf - 0.65, barrelLen * 0.36, 0.45);
    ctx.fillRect(barrelStart + 3.6, clampHalf + 0.15, barrelLen * 0.36, 0.45);
  }
  if (hasFrost) {
    for (const side of [-1, 1]) {
      ctx.fillStyle = "#5eeeff";
      tracePoly(ctx, [
        [barrelStart + 2.6, side * (clampHalf + 0.1)],
        [barrelStart + 9.2, side * (clampHalf + 2.3)],
        [barrelStart + 12.6, side * (clampHalf + 0.2)],
      ]);
      ctx.fill();
    }
  }
  if (hasArc || overdriveActive) {
    const arcCol = overdriveActive ? "#58f8ff" : (element === "electric" ? "#ffe850" : "#58f2ff");
    ctx.strokeStyle = arcCol;
    ctx.lineWidth = overdriveActive ? 1.1 : 0.9;
    const j1 = reduced ? 0 : Math.sin(time * 54) * 0.95;
    const j2 = reduced ? 0 : Math.cos(time * 62 + 1.2) * 0.95;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(barrelStart + 2.2, side * (clampHalf + 0.8));
      ctx.lineTo(barrelStart + barrelLen * 0.48, side * (clampHalf + 1.5) + j1 * side);
      ctx.lineTo(barrelEnd - 0.4, side * (clampHalf + 0.8) - j2 * side);
      ctx.stroke();
    }
  }

  // 6. Heavy Slotted Rotary Muzzle Brake / Flash Hider (terminating EXACTLY at x = 0!)
  const mbHalf = Math.max(2.6, brakeRadius * 0.94);
  const brakeGrad = ctx.createLinearGradient(0, -mbHalf, 0, mbHalf);
  brakeGrad.addColorStop(0, steelTop);
  brakeGrad.addColorStop(0.5, "#2b3948");
  brakeGrad.addColorStop(1, "#0d141d");
  ctx.fillStyle = brakeGrad;
  tracePoly(ctx, [
    [-2.8, -mbHalf],
    [-0.5, -mbHalf * 0.90],
    [0, -mbHalf * 0.68],
    [0, mbHalf * 0.68],
    [-0.5, mbHalf * 0.90],
    [-2.8, mbHalf],
  ]);
  ctx.fill();
  ctx.fillStyle = rgba(overdriveActive ? "#4cf6ff" : style.flash, 0.56 + recoil * 0.40);
  ctx.fillRect(-2.1, -mbHalf * 0.72, 0.75, mbHalf * 1.44);
  ctx.fillStyle = rgba(overdriveActive ? "#fff4a8" : style.core, 0.72 + recoil * 0.28);
  ctx.fillRect(-0.8, -mbHalf * 0.50, 0.75, mbHalf * 1.0);

  // 7. Top-Mounted Fire-Control Electro-Optic Targeting Pod (helmet / 火控瞄具)
  const optX = -32.2;
  const optY = -housingHalf - 2.6;
  const optGrad = ctx.createLinearGradient(optX, optY - 2.6, optX + 10, optY + 2.6);
  optGrad.addColorStop(0, steelTop);
  optGrad.addColorStop(0.5, "#2c3c4c");
  optGrad.addColorStop(1, "#0e151f");
  ctx.fillStyle = optGrad;
  chamferRect(ctx, optX, optY - 2.4, 10.2, 4.8, 1.2);
  ctx.fill();
  ctx.strokeStyle = rgba(lighting.keyLight, 0.45);
  ctx.lineWidth = 0.65;
  ctx.stroke();

  // Luminous forward electro-optic targeting aperture lens
  const lensCol = overdriveActive ? "#58f8ff" : style.laser;
  ctx.fillStyle = lensCol;
  ctx.fillRect(optX + 8.6, optY - 1.5, 1.8, 3.0);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(optX + 9.2, optY - 0.8, 0.9, 1.6);
  stampGlow(ctx, optX + 9.8, optY, 4.2, 3.2, lensCol, 0.46 + recoil * 0.34, "lighter");

  ctx.restore();
}

function drawEjectedShellsAndSmoke(ctx, weapon, recoil, flash, style, time, reduced) {
  if (reduced) return;
  const { muzzleX, muzzleY, weaponAngle } = weapon;
  const cosW = Math.cos(weaponAngle);
  const sinW = Math.sin(weaponAngle);

  // 1. Rising translucent barrel heat smoke wisps via cached stampGlow
  const smokePower = Math.max(recoil * 0.85, flash * 0.95);
  if (smokePower > 0.06) {
    const portX = muzzleX - cosW * 26.0;
    const portY = muzzleY - sinW * 26.0;
    for (let i = 0; i < 3; i += 1) {
      const phase = ((time * 1.9 + i * 0.33) % 1);
      const fromMuzzle = i < 2;
      const ox = fromMuzzle ? muzzleX + cosW * 1.5 : portX;
      const oy = fromMuzzle ? muzzleY + sinW * 1.5 : portY;
      const driftX = Math.sin(time * 3.8 + i * 1.9) * (2.0 + phase * 3.8) + phase * 2.2;
      const driftY = -phase * (fromMuzzle ? 13.5 : 10.5);
      const r = (2.4 + phase * 4.4) * (fromMuzzle ? 1.0 : 0.8);
      const a = Math.sin(phase * Math.PI) * smokePower * (fromMuzzle ? 0.22 : 0.16);
      if (a <= 0.01) continue;
      stampGlow(ctx, ox + driftX, oy + driftY, r, r, style.smoke, a, "screen");
    }
  }

  // 2. High-cadence stream of hot brass shell casings ejecting from right breech chute
  if (recoil < 0.05) return;
  const prog = clamp(1 - recoil, 0, 1);
  const ejectX = muzzleX - cosW * 28.0;
  const ejectY = muzzleY - sinW * 28.0;
  const ejDirX = -sinW;
  const ejDirY = cosW;
  const spinSeed = (Math.floor(time * 24) % 9) * 0.52;

  ctx.save();
  for (let i = 0; i < 4; i += 1) {
    const p = clamp(prog + i * 0.18, 0, 1);
    if (p <= 0.02 || p >= 0.98) continue;
    const spread = 1 + i * 0.14;
    const sx = ejectX + ejDirX * (3.0 + p * 14.5 * spread) - cosW * (p * 4.2);
    const sy = ejectY + ejDirY * (1.2 + p * 4.8) - p * 5.0 + p * p * 15.0;
    const alpha = clamp((1 - p) * 1.4, 0, 1);

    const prevP = Math.max(0, p - 0.10);
    const px = ejectX + ejDirX * (3.0 + prevP * 14.5 * spread) - cosW * (prevP * 4.2);
    const py = ejectY + ejDirY * (1.2 + prevP * 4.8) - prevP * 5.0 + prevP * prevP * 15.0;
    ctx.strokeStyle = rgba(style.shell, alpha * 0.42);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(sx, sy);
    ctx.stroke();

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(spinSeed + p * 10.5 + i * 2.1);
    ctx.fillStyle = rgba(style.shell, alpha);
    ctx.fillRect(-1.6, -0.6, 3.2, 1.2);
    ctx.fillStyle = rgba("#ffffff", alpha * 0.85);
    ctx.fillRect(-0.9, -0.35, 1.6, 0.42);
    ctx.restore();
  }
  ctx.restore();
}

function drawOpticalMuzzleFlash(ctx, weapon, gatling, recoil, flash, element, style, time, reduced, overdriveActive = false) {
  const intensity = Math.min(1, Math.max(recoil, flash * 0.88) * (overdriveActive ? 1.12 : 1));
  if (intensity < 0.12) return;

  const { muzzleX, muzzleY, weaponAngle } = weapon;
  const caliberScale = 1 + (gatling.volleyCount - 1) * 0.13;
  const radius = (4.8 + intensity * 5.6) * caliberScale;

  ctx.save();
  ctx.translate(muzzleX, muzzleY);
  ctx.rotate(weaponAngle);

  stampGlow(ctx, 4.6, 0, radius * 1.85, radius * 1.65, overdriveActive ? "#46f6ff" : style.flash, 0.56 * intensity, "lighter");
  stampGlow(ctx, 2.8, 0, radius * 0.95, radius * 0.95, overdriveActive ? "#fff4a8" : style.core, 0.76 * intensity, "lighter");
  stampGlow(ctx, 2.2, 0, radius * 0.38, radius * 2.20, overdriveActive ? "#ffd84d" : style.flash, 0.40 * intensity, "lighter");

  const ventLen = radius * (overdriveActive ? 1.08 : 0.96);
  ctx.fillStyle = rgba(overdriveActive ? "#4cf6ff" : style.flash, 0.72 * intensity);
  for (const side of [-1, 1]) {
    tracePoly(ctx, [
      [-1.8, side * 1.2],
      [1.0, side * 1.4],
      [-1.4, side * ventLen],
      [-3.4, side * ventLen * 0.58],
    ]);
    ctx.fill();
  }

  const coneLen = radius * (overdriveActive ? 2.08 : 1.85);
  ctx.fillStyle = rgba(overdriveActive ? "#48f6ff" : style.flash, 0.76 * intensity);
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.26);
  ctx.quadraticCurveTo(coneLen * 0.42, -radius * 0.36, coneLen, 0);
  ctx.quadraticCurveTo(coneLen * 0.42, radius * 0.36, 0, radius * 0.26);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = rgba(overdriveActive ? "#ffe868" : style.core, 0.92 * intensity);
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.15);
  ctx.quadraticCurveTo(coneLen * 0.36, -radius * 0.22, coneLen * 0.74, 0);
  ctx.quadraticCurveTo(coneLen * 0.36, radius * 0.22, 0, radius * 0.15);
  ctx.closePath();
  ctx.fill();

  if (element === "electric" || overdriveActive) {
    const jag = reduced ? 0 : Math.sin(time * 90) * 1.2;
    ctx.strokeStyle = overdriveActive ? "#ffe85c" : "#ffe954";
    ctx.lineWidth = 1.05;
    for (const k of [-1, 0, 1]) {
      ctx.beginPath();
      ctx.moveTo(0.8, 0);
      ctx.lineTo(radius * 0.62, k * radius * 0.34 + jag * 0.45);
      ctx.lineTo(radius * 1.22, k * radius * 0.18 - jag * 0.65);
      ctx.lineTo(radius * 1.65, k * radius * 0.30);
      ctx.stroke();
    }
  } else if (element === "ice") {
    ctx.fillStyle = "rgba(220, 253, 255, 0.94)";
    tracePoly(ctx, [
      [radius * 1.56, 0],
      [radius * 0.42, -radius * 0.34],
      [0, 0],
      [radius * 0.42, radius * 0.34],
    ]);
    ctx.fill();
  } else if (element === "fire") {
    ctx.fillStyle = "rgba(255, 92, 24, 0.64)";
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.36);
    ctx.quadraticCurveTo(radius * 0.92, -radius * 0.42, radius * 1.92, 0);
    ctx.quadraticCurveTo(radius * 0.92, radius * 0.42, 0, radius * 0.36);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = "#ffffff";
  tracePoly(ctx, [
    [radius * 1.05, 0],
    [radius * 0.28, -radius * 0.16],
    [0, 0],
    [radius * 0.28, radius * 0.16],
  ]);
  ctx.fill();

  if (!reduced) {
    ctx.strokeStyle = rgba(overdriveActive ? "#68f8ff" : style.core, 0.86 * intensity);
    ctx.lineWidth = 0.82;
    ctx.lineCap = "round";
    const phase = (time * 24) % 1;
    ctx.beginPath();
    for (let s = 0; s < 4; s += 1) {
      const ang = (s - 1.5) * 0.24 + Math.sin(time * 42 + s * 2.3) * 0.07;
      const d0 = radius * (0.60 + ((s * 0.23 + phase) % 0.65));
      const d1 = d0 + 3.6 + intensity * 2.8;
      ctx.moveTo(Math.cos(ang) * d0, Math.sin(ang) * d0);
      ctx.lineTo(Math.cos(ang) * d1, Math.sin(ang) * d1);
    }
    ctx.stroke();
  }

  ctx.restore();
}

function drawGatlingMuzzleBounce(ctx, weapon, gatling, recoil, flash, style) {
  const power = Math.max(recoil * 0.95, flash * 0.85);
  if (power < 0.06) return;
  const { muzzleX, muzzleY, weaponAngle } = weapon;
  const cosW = Math.cos(weaponAngle);
  const sinW = Math.sin(weaponAngle);
  const shieldX = muzzleX - cosW * 22;
  const shieldY = muzzleY - sinW * 22;
  ctx.save();
  stampGlow(ctx, (muzzleX + shieldX) * 0.5, (muzzleY + shieldY) * 0.5, 22, 20, style.flash, 0.22 * power, "lighter");
  ctx.translate(muzzleX, muzzleY);
  ctx.rotate(weaponAngle);
  const sh = gatling.housingHalf + 3.6;
  ctx.strokeStyle = rgba(style.core, 0.80 * power);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(-20.4, -sh + 2.0);
  ctx.lineTo(-19.2, -gatling.clusterRadius - 1.0);
  ctx.moveTo(-19.2, gatling.clusterRadius + 1.0);
  ctx.lineTo(-20.4, sh - 2.0);
  ctx.stroke();
  ctx.restore();
}

// =========================================================================
// 5. MAIN ELEVATED RAMPART ROTARY GATLING HEAVY TURRET COMPOSITOR
// =========================================================================
function drawHeroGunner(ctx, unit, x, y, opts) {
  const time = Number.isFinite(opts.time) ? opts.time : 0;
  const scale = Number.isFinite(opts.scale) && opts.scale > 0 ? opts.scale : 1;
  const flash = Number.isFinite(opts.flash) && opts.flash > 0 ? Math.min(1, opts.flash) : 0;
  const recoil = Number.isFinite(opts.recoil) ? Math.max(0, Math.min(1, opts.recoil)) : 0;
  const aimAngle = Number.isFinite(opts.aimAngle) ? opts.aimAngle : -Math.PI / 2;
  const reduced = Boolean(opts.reducedMotion);
  const lang = opts.lang === "zh" ? "zh" : "en";
  const overdriveActive = Boolean(opts.overdriveActive);
  const gun = opts.gun && typeof opts.gun === "object" ? opts.gun : null;
  const mods = gun?.mods && typeof gun.mods === "object" ? gun.mods : {};
  const upg = (opts.upgrades && typeof opts.upgrades === "object") ? opts.upgrades : (unit.upgrades || {});
  const learned = Array.isArray(opts.learnedSkills) ? opts.learnedSkills : [];

  const reloadTime = gun && Number.isFinite(gun.reloadTime) && gun.reloadTime > 0 ? gun.reloadTime : 1.5;
  const reloadTimer = gun && Number.isFinite(gun.reloadTimer) && gun.reloadTimer > 0 ? gun.reloadTimer : 0;
  const reloading = reloadTimer > 0;
  const reloadProg = reloading ? clamp(1 - reloadTimer / reloadTime, 0, 1) : 0;

  const element = gun?.element || (
    (upg.gun_fire_bullet || upg.shrapnel || upg.napalm) ? "fire"
    : (upg.gun_cryo_bullet || upg.frostbite || upg.cryo_barrage) ? "ice"
    : (upg.gun_electro_bullet || upg.ricochet || upg.orbital_beam) ? "electric"
    : "physical"
  );
  const style = elementStyle(element);
  const lighting = resolveLighting(opts);

  const hasFire = element === "fire" || (mods.explosive || 0) > 0 || (upg.shrapnel || 0) > 0 || (upg.napalm || 0) > 0 || learned.includes("thermobaric");
  const hasFrost = element === "ice" || (upg.frostbite || 0) > 0 || (upg.cryo_barrage || 0) > 0 || learned.includes("dry_ice");
  const hasArc = element === "electric" || (mods.ricochet || 0) > 0 || (upg.ricochet || 0) > 0 || (upg.orbital_beam || 0) > 0 || learned.includes("electro_pierce");

  const modLevels = Object.values(mods).reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
  const upgLevels = Object.values(upg).reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
  const totalLevels = Math.max(Number(opts.totalLevels) || 0, modLevels + learned.length, upgLevels);
  const eliteTrim = totalLevels >= 6;

  // Physical Gatling geometry (volley -> barrel cluster thickness) & spin kinematics (burst/fireRate -> RPM)
  const gatling = computeGatlingVisualParams({
    volleyCount: opts.volleyCount,
    burstCount: opts.burstCount,
    fireInterval: opts.fireInterval,
    overdriveActive,
    gun,
    upgrades: upg,
    metaStats: opts.metaStats,
  });
  const spinSpeed = Number.isFinite(opts.spinSpeed) ? Math.max(0, opts.spinSpeed) : (reloading ? 0.5 : gatling.targetSpinRate * 0.35);
  const barrelAngle = Number.isFinite(opts.barrelAngle)
    ? opts.barrelAngle
    : (reduced ? 0 : (time * spinSpeed) % (Math.PI * 2));

  // EXACT muzzle coordinate locked to renderer.js & actors3d.js via heroMuzzleOffset!
  const muz = heroMuzzleOffset(aimAngle, recoil, reloading && !reduced ? reloadProg : 0);
  const weapon = {
    muzzleX: muz.x,
    muzzleY: muz.y,
    weaponAngle: aimAngle,
    recoil,
  };

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Pass 1: Holographic Deck Pad Ring, Live Magazine/Reload Arc & Contact AO
  drawDeckHologram(ctx, gun, style, lighting, time, reduced, totalLevels, flash, recoil, null, lang, overdriveActive);

  // Pass 2: Bolted Hydraulic Stabilizer Tripod, Azimuth Gear Ring & Elevation Pedestal
  drawGatlingPedestalBase(ctx, lighting, style, eliteTrim);

  // Pass 3: Left-Flank Armored Belt Ammo Drum & Advancing Cartridge Feed Belt
  drawGatlingAmmoFeed(ctx, gun, style, lighting, barrelAngle, reduced, overdriveActive);

  // Pass 4: Armored Gunshield, Brushless Drive Motor, Fire-Control Optics & 3D Rotating Multi-Barrel Gatling Cluster
  drawGatlingRotaryAssembly(ctx, weapon, gatling, element, style, lighting, time, reduced, {
    hasFire, hasFrost, hasArc, eliteTrim, reloading, overdriveActive, barrelAngle, spinSpeed,
  });

  // Pass 5: High-Cadence Ejected Brass Shells, Barrel Heat Smoke, Caliber-Scaled Muzzle Flash & Specular Shield Bounce
  drawEjectedShellsAndSmoke(ctx, weapon, recoil, flash, style, time, reduced);
  drawOpticalMuzzleFlash(ctx, weapon, gatling, recoil, flash, element, style, time, reduced, overdriveActive);
  drawGatlingMuzzleBounce(ctx, weapon, gatling, recoil, flash, style);

  ctx.restore();
}

// =========================================================================
// 6. UPGRADED 3D DESCENDING OPTICAL LASER DESIGNATOR & WET-STREET RETICLE
// =========================================================================
export function drawManualAim(ctx, originX, originY, manualAim, element = 'physical', time = 0, reduced = false, opts = {}) {
  if (!ctx || !manualAim || manualAim.active !== true) return;
  if (!Number.isFinite(originX) || !Number.isFinite(originY)) return;

  const locked = Boolean(opts?.locked ?? manualAim.locked);
  const lang = (opts?.lang ?? manualAim.lang) === 'zh' ? 'zh' : 'en';

  const rich = isRichCtx(ctx);
  let tx = manualAim.sx;
  let ty = manualAim.sy;
  let scale = manualAim.scale;
  let depth = manualAim.depth;

  if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
    const wx = Number.isFinite(manualAim.worldX) ? manualAim.worldX : manualAim.x;
    const wy = Number.isFinite(manualAim.worldY) ? manualAim.worldY : manualAim.y;
    if (!Number.isFinite(wx) || !Number.isFinite(wy)) return;
    if (rich) {
      const p = projectPoint(wx, wy, 0);
      tx = p.sx;
      ty = p.sy;
      scale = p.scale;
      depth = p.depth;
    } else {
      tx = wx;
      ty = wy;
      scale = 1;
      depth = 1;
    }
  }

  const style = elementStyle(element);

  if (!rich) {
    ctx.save?.();
    ctx.fillStyle = locked ? '#ff3858' : style.laser;
    ctx.fillRect?.(Math.round(tx - 4), Math.round(ty - 4), 8, 8);
    ctx.restore?.();
    return;
  }

  const targetScale = Number.isFinite(scale) && scale > 0 ? clamp(scale, 0.35, 1.35) : 1;
  const targetDepth = Number.isFinite(depth) ? clamp(depth, 0, 1) : 0.72;
  const squash = 0.38 + 0.20 * targetDepth;
  const pulse = reduced ? 1 : (locked ? (0.93 + Math.sin(time * 14.0) * 0.08) : (1 + Math.sin(time * 7.8) * 0.05));
  const spin = reduced ? 0.2 : time * 1.35;
  const rx = (locked ? 13.8 : 16.5) * targetScale * pulse;
  const ry = rx * squash;

  const dx = tx - originX;
  const dy = ty - originY;
  const dist = Math.hypot(dx, dy);
  const atten = clamp(0.68 + 0.32 * targetDepth, 0.65, 1.0);
  const beamOuterCol = locked ? '#ff385a' : style.laser;
  const beamCoreCol = locked ? '#ffe668' : style.core;

  ctx.save();

  // 1. Tight Collimated Optical Laser Shaft (gradient-free layered translucent optical strokes!)
  if (dist > 4) {
    const nx = -dy / dist;
    const ny = dx / dist;
    const wStart = locked ? 1.15 : 1.0;
    const wEnd = (locked ? 3.8 : 3.5) * targetScale;

    ctx.fillStyle = rgba(beamOuterCol, (locked ? 0.22 : 0.16) * atten);
    tracePoly(ctx, [
      [originX + nx * wStart, originY + ny * wStart],
      [originX - nx * wStart, originY - ny * wStart],
      [tx - nx * wEnd, ty - ny * wEnd],
      [tx + nx * wEnd, ty + ny * wEnd],
    ]);
    ctx.fill();

    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba(beamOuterCol, (locked ? 0.84 : 0.70) * atten);
    ctx.lineWidth = (locked ? 2.25 : 2.0) * Math.max(0.7, targetScale);
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    ctx.strokeStyle = rgba(beamCoreCol, (locked ? 0.94 : 0.88) * atten);
    ctx.lineWidth = locked ? 1.0 : 0.85;
    ctx.stroke();

    if (!reduced) {
      // Crisp optical data-pulses racing down laser beam (faster when locked!)
      ctx.strokeStyle = rgba('#ffffff', (locked ? 0.90 : 0.76) * atten);
      ctx.lineWidth = locked ? 1.5 : 1.35;
      ctx.beginPath();
      const speed = locked ? 2.25 : 1.45;
      for (let i = 0; i < 3; i += 1) {
        const t = (time * speed + i / 3) % 1;
        const t2 = Math.min(1, t + 0.06);
        ctx.moveTo(originX + dx * t, originY + dy * t);
        ctx.lineTo(originX + dx * t2, originY + dy * t2);
      }
      ctx.stroke();
    }

    stampGlow(ctx, originX, originY, 4.8, 4.8, beamOuterCol, 0.78, 'lighter');
  }

  // 2. Fast Cached Wet-Asphalt Specular Glint beneath reticle (zero per-frame gradients!)
  stampGlow(ctx, tx, ty + ry * 0.65, Math.max(5.5, rx * 0.58), Math.max(10, 20 * targetScale), beamOuterCol, (locked ? 0.44 : 0.36) * atten, 'lighter');
  stampGlow(ctx, tx, ty, rx * 1.45, ry * 1.48, beamOuterCol, (locked ? 0.56 : 0.44) * atten, 'lighter');
  if (locked) {
    stampGlow(ctx, tx, ty, rx * 0.95, ry * 0.95, '#ffd84d', 0.42 * atten, 'lighter');
  }

  // 3. Razor-Sharp Foreshortened 3D Holographic Ground Reticle
  ctx.save();
  ctx.translate(tx, ty);
  ctx.scale(1, squash);

  if (locked) {
    // TIGHT PULSING CRIMSON / GOLD DIAMOND CRIT LOCK-ON!
    const dOuter = rx * 1.12;
    const dInner = rx * 0.66;
    const lockLw = 1.85 / Math.max(0.62, Math.sqrt(squash));

    // Translucent crimson lock-zone fill for unmistakable figure-ground pop
    ctx.fillStyle = `rgba(255, 42, 76, ${(0.16 * atten).toFixed(3)})`;
    tracePoly(ctx, [
      [0, -dOuter],
      [dOuter, 0],
      [0, dOuter],
      [-dOuter, 0],
    ]);
    ctx.fill();

    // Bold crimson outer lock diamond
    ctx.strokeStyle = rgba('#ff3458', 0.96 * atten);
    ctx.lineWidth = lockLw;
    ctx.stroke();

    // Inner razor gold diamond
    ctx.strokeStyle = rgba('#ffd84d', 0.96 * atten);
    ctx.lineWidth = Math.max(1.15, lockLw * 0.72);
    tracePoly(ctx, [
      [0, -dInner],
      [dInner, 0],
      [0, dInner],
      [-dInner, 0],
    ]);
    ctx.stroke();

    // 4 sharp inward-converging cardinal crit ticks (gold + hot white tips)
    ctx.strokeStyle = rgba('#fff6c8', 0.96 * atten);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (const [cx, cy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.moveTo(cx * (dOuter * 1.24), cy * (dOuter * 1.24));
      ctx.lineTo(cx * (dInner * 0.52), cy * (dInner * 0.52));
    }
    ctx.stroke();
  } else {
    ctx.save();
    ctx.rotate(spin);
    ctx.strokeStyle = rgba(style.laser, 0.92 * atten);
    ctx.lineWidth = 1.35 / Math.max(0.62, Math.sqrt(squash));
    for (let i = 0; i < 4; i += 1) {
      const a0 = (i * Math.PI) / 2 + 0.28;
      const a1 = a0 + Math.PI / 2 - 0.56;
      ctx.beginPath();
      ctx.arc(0, 0, rx, a0, a1);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = rgba(style.core, 0.52 * atten);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (let i = 0; i < 16; i += 1) {
      const a = (i * Math.PI * 2) / 16;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const r0 = rx * ((i % 4) === 0 ? 0.82 : 0.90);
      const r1 = rx * ((i % 4) === 0 ? 1.18 : 1.06);
      ctx.moveTo(ca * r0, sa * r0);
      ctx.lineTo(ca * r1, sa * r1);
    }
    ctx.stroke();

    ctx.save();
    ctx.rotate(-spin * 1.5);
    ctx.strokeStyle = rgba(style.core, 0.76 * atten);
    ctx.lineWidth = 0.85;
    ctx.setLineDash?.([3.2 * targetScale, 3.2 * targetScale]);
    ctx.beginPath();
    ctx.arc(0, 0, rx * 0.58, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash?.([]);
    ctx.restore();

    ctx.strokeStyle = rgba('#ffffff', 0.88 * atten);
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    for (const [cx, cy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.moveTo(cx * (rx * 0.28), cy * (rx * 0.28));
      ctx.lineTo(cx * (rx * 0.72), cy * (rx * 0.72));
    }
    ctx.stroke();
  }
  ctx.restore();

  // 4. Sleek 3D Vertical Holographic Lock Brackets & Rangefinder Telemetry Pin
  const hoverH = (locked ? 12.2 : 10.5) * targetScale;
  const brkW = (locked ? 4.8 : 4.2) * targetScale;
  const brkH = (locked ? 4.0 : 3.6) * targetScale;
  const bx = rx * (locked ? 1.02 : 0.92);
  const byTop = ty - hoverH - ry * 0.30;
  const byBot = ty + ry * 0.42;

  ctx.strokeStyle = rgba(locked ? '#ffd84d' : style.core, (locked ? 0.78 : 0.62) * atten);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx, ty - hoverH * 1.25);
  ctx.stroke();

  ctx.strokeStyle = rgba(locked ? '#ffd84d' : style.core, 0.94 * atten);
  ctx.lineWidth = (locked ? 1.35 : 1.1) * Math.max(0.75, targetScale);
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(tx - bx, byTop + brkH); ctx.lineTo(tx - bx, byTop); ctx.lineTo(tx - bx + brkW, byTop);
  ctx.moveTo(tx + bx - brkW, byTop); ctx.lineTo(tx + bx, byTop); ctx.lineTo(tx + bx, byTop + brkH);
  ctx.moveTo(tx - bx, byBot - brkH * 0.75); ctx.lineTo(tx - bx, byBot); ctx.lineTo(tx - bx + brkW, byBot);
  ctx.moveTo(tx + bx - brkW, byBot); ctx.lineTo(tx + bx, byBot); ctx.lineTo(tx + bx, byBot - brkH * 0.75);
  ctx.stroke();

  // 4b. Razor-Sharp `+15% CRIT` / `+15% 暴击` Tactical Lock Micro-Tag above locked reticle!
  if (locked && typeof ctx.fillText === 'function') {
    const tagText = lang === 'zh' ? '+15% 暴击' : '+15% CRIT';
    ctx.font = '900 8.5px system-ui, -apple-system, sans-serif';
    const tw = typeof ctx.measureText === 'function' ? ctx.measureText(tagText).width : (lang === 'zh' ? 44 : 46);
    const pillW = Math.max(50, tw + 12);
    const pillH = 14;
    const pillX = clamp(tx - pillW * 0.5, 6, 360 - pillW - 6);
    const pillY = clamp(byTop - pillH - 4.5, 58, CAMERA_3D.fenceBaseY + 4);

    chamferRect(ctx, pillX, pillY, pillW, pillH, 3.0);
    ctx.fillStyle = 'rgba(14, 5, 14, 0.92)';
    ctx.fill();
    ctx.strokeStyle = rgba('#ff3a5c', 0.96);
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Crisp gold upper specular rail + left crimson lock pip
    ctx.fillStyle = '#ffd84d';
    ctx.fillRect(pillX + 4, pillY + 0.8, pillW - 8, 1.1);
    ctx.fillStyle = '#ff3a5c';
    ctx.fillRect(pillX + 2.2, pillY + 2.8, 2.0, pillH - 5.6);

    // Subtle pointer chevron linking badge down to lock brackets
    const ptrX = clamp(tx, pillX + 6, pillX + pillW - 6);
    ctx.fillStyle = '#ffd84d';
    ctx.beginPath();
    ctx.moveTo(ptrX - 2.6, pillY + pillH);
    ctx.lineTo(ptrX + 2.6, pillY + pillH);
    ctx.lineTo(ptrX, pillY + pillH + 3.0);
    ctx.closePath();
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe86e';
    ctx.fillText(tagText, pillX + pillW * 0.5 + 0.8, pillY + pillH * 0.54);
  }

  // 5. Incandescent Optical Laser Impact Hotspot on Wet Street
  stampGlow(ctx, tx, ty, (locked ? 7.4 : 6.2) * targetScale, (locked ? 4.2 : 3.6) * targetScale, beamCoreCol, 0.90 * atten, 'lighter');
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(tx, ty, (locked ? 1.8 : 1.5) * targetScale, (locked ? 1.8 : 1.5) * targetScale * squash, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// =========================================================================
// 7. MILITECH / ARASAKA-GRADE OPEN-FRAME HYDRAULIC AUTOMATED SENTRY TURRETS
// =========================================================================
function renderStaticHydraulicTripod(ctx, pal, lighting, rank) {
  // Grounded deep contact ambient occlusion shadow beneath open tripod legs
  ctx.fillStyle = 'rgba(2, 4, 9, 0.80)';
  ctx.beginPath();
  ctx.ellipse(0, -0.8, 16.0, 5.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Armored braided power conduits plugged from deck hardpoint up into central gimbal hub
  ctx.strokeStyle = '#0c121a';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(-4.0, -10.0);
  ctx.bezierCurveTo(-11.5, -8.5, -13.5, -4.2, -13.2, 0.2);
  ctx.moveTo(4.0, -10.0);
  ctx.bezierCurveTo(11.5, -8.5, 13.5, -4.2, 13.2, 0.2);
  ctx.stroke();
  ctx.strokeStyle = rgba(pal.primary, 0.44);
  ctx.lineWidth = 0.65;
  ctx.stroke();

  // Rear center stabilizer leg
  ctx.fillStyle = '#151e28';
  tracePoly(ctx, [
    [-2.0, -11.5],
    [2.0, -11.5],
    [3.0, -4.2],
    [-3.0, -4.2],
  ]);
  ctx.fill();
  ctx.fillStyle = '#0c121a';
  rRect(ctx, -3.4, -4.6, 6.8, 1.8, 0.5);
  ctx.fill();

  // 4 Open-Frame Splayed Hydraulic Recoil Legs
  const legs = [
    { fx: -14.2, fy: -2.4, kx: -9.4, ky: -7.8, ox: -5.4, oy: -11.6, front: false },
    { fx: 14.2, fy: -2.4, kx: 9.4, ky: -7.8, ox: 5.4, oy: -11.6, front: false },
    { fx: -10.6, fy: 2.0, kx: -7.4, ky: -5.2, ox: -4.4, oy: -10.4, front: true },
    { fx: 10.6, fy: 2.0, kx: 7.4, ky: -5.2, ox: 4.4, oy: -10.4, front: true },
  ];
  for (let i = 0; i < legs.length; i += 1) {
    const l = legs[i];
    const dir = l.fx < 0 ? -1 : 1;

    const armGrad = ctx.createLinearGradient(l.ox, l.oy, l.kx, l.ky);
    armGrad.addColorStop(0, l.front ? pal.chassisTop : '#3c4d5e');
    armGrad.addColorStop(1, pal.chassisDark);
    ctx.strokeStyle = '#090e15';
    ctx.lineWidth = l.front ? 3.8 : 3.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(l.ox, l.oy);
    ctx.lineTo(l.kx, l.ky);
    ctx.stroke();

    ctx.strokeStyle = armGrad;
    ctx.lineWidth = l.front ? 2.5 : 2.0;
    ctx.beginPath();
    ctx.moveTo(l.ox, l.oy);
    ctx.lineTo(l.kx, l.ky);
    ctx.stroke();

    ctx.strokeStyle = l.front ? '#b4cce0' : '#768ea4';
    ctx.lineWidth = l.front ? 1.45 : 1.15;
    ctx.beginPath();
    ctx.moveTo(l.kx, l.ky);
    ctx.lineTo(l.fx, l.fy);
    ctx.stroke();

    ctx.fillStyle = '#4e6378';
    ctx.beginPath();
    ctx.arc(l.kx, l.ky, l.front ? 1.65 : 1.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#111822';
    rRect(ctx, l.fx - 2.5, l.fy - 1.0, 5.0, 2.2, 0.6);
    ctx.fill();
    ctx.fillStyle = rgba(lighting.rimColor, l.front ? 0.65 : 0.40);
    ctx.fillRect(l.fx - 1.5, l.fy - 0.8, 3.0, 0.5);

    if (l.front) {
      ctx.strokeStyle = rgba(lighting.rimColor, 0.42);
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.moveTo(l.ox + dir * 0.4, l.oy - 0.5);
      ctx.lineTo(l.kx + dir * 0.5, l.ky - 0.4);
      ctx.stroke();
    }
  }

  // Compact Mechanical Azimuth Gimbal Hub & Swivel Bearing
  const hubGrad = ctx.createLinearGradient(-8, -14.2, 8, -8.5);
  hubGrad.addColorStop(0, pal.chassisTop);
  hubGrad.addColorStop(0.45, pal.chassisMid);
  hubGrad.addColorStop(1, pal.chassisDark);
  ctx.fillStyle = hubGrad;
  tracePoly(ctx, [
    [-7.8, -13.8],
    [7.8, -13.8],
    [6.6, -9.2],
    [-6.6, -9.2],
  ]);
  ctx.fill();

  ctx.fillStyle = '#121b26';
  ctx.beginPath();
  ctx.ellipse(0, -13.8, 7.8, 2.7, 0, 0, Math.PI * 2);
  ctx.fill();

  const pips = clamp(Math.round(rank), 1, 4);
  const startX = -((pips - 1) * 2.8) * 0.5;
  for (let i = 0; i < pips; i += 1) {
    ctx.fillStyle = pal.bright;
    rRect(ctx, startX + i * 2.8 - 0.85, -11.4, 1.7, 1.5, 0.35);
    ctx.fill();
  }
}

function drawOpenHydraulicTripod(ctx, pal, lighting, rank, time, reduced, flash) {
  const glowR = 17.5 + rank * 0.7;
  stampGlow(ctx, 0, -0.5, glowR, glowR * 0.44, pal.primary, 0.24 + flash * 0.26, 'lighter');

  // Blit 2× Retina cached hydraulic tripod & azimuth gimbal!
  const pips = clamp(Math.round(rank), 1, 4);
  const key = `tripod|${pal.primary}|${pal.chassisTop}|${lighting.rimColor}|${pips}`;
  drawCachedPart(ctx, key, 40, 26, 20, 19, (octx) => {
    renderStaticHydraulicTripod(octx, pal, lighting, pips);
  });

  // Live pulsing azimuth bearing LED ring
  const pulse = reduced ? 0.88 : 0.74 + 0.26 * Math.sin(time * 4.4);
  ctx.strokeStyle = rgba(pal.primary, 0.82 * pulse);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.ellipse(0, -13.8, 7.2, 2.4, 0, 0, Math.PI * 2);
  ctx.stroke();
}

function drawCyberTurret(ctx, unit, x, y, opts) {
  const time = Number.isFinite(opts.time) ? opts.time : 0;
  const scale = Number.isFinite(opts.scale) && opts.scale > 0 ? opts.scale : 1;
  const flash = Number.isFinite(opts.flash) && opts.flash > 0 ? Math.min(1, opts.flash) : 0;
  const reduced = Boolean(opts.reducedMotion);
  const aimAngle = Number.isFinite(opts.aimAngle) ? opts.aimAngle : -Math.PI / 2;
  const rank = Number.isFinite(unit.rank) ? unit.rank : 1;
  const type = String(unit.type || 'bolt').toLowerCase();
  const pal = TURRET_PALETTES[type] || TURRET_PALETTES.bolt;
  const lighting = resolveLighting(opts);
  const aimShiftX = Math.cos(aimAngle) * 2.4;
  const kickY = flash * 2.4;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // 1. Open-Frame Militech/Arasaka Hydraulic Tripod & Compact Azimuth Gimbal
  drawOpenHydraulicTripod(ctx, pal, lighting, rank, time, reduced, flash);

  // 2. Vertical Elevation Trunnion Fork connecting gimbal up to weapon cradle
  ctx.fillStyle = '#253240';
  rRect(ctx, -5.8, -19.2, 2.0, 6.0, 0.6);
  ctx.fill();
  rRect(ctx, 3.8, -19.2, 2.0, 6.0, 0.6);
  ctx.fill();

  // 3. Bespoke Armored Automated Sentry Weapon Assembly
  ctx.save();
  ctx.translate(aimShiftX * 0.45, -20.2 + kickY);

  if (type === 'bolt') {
    // Rivet — Militech Twin-Rail Autocannon Sentry (wide low-profile stealth cradle!)
    // Twin extended perforated railgun barrels with dynamic recoil slide
    const slide = flash * 1.8;
    for (const bx of [-4.6, 4.6]) {
      const bGrad = ctx.createLinearGradient(bx - 1.6, -19, bx + 1.6, -3);
      bGrad.addColorStop(0, '#acc5da');
      bGrad.addColorStop(0.45, '#425668');
      bGrad.addColorStop(1, '#141d28');
      ctx.fillStyle = bGrad;
      rRect(ctx, bx - 1.45, -18.8 + slide, 2.9, 15.2, 0.6);
      ctx.fill();
      // Cooling shroud ventilation slots
      ctx.fillStyle = '#090f16';
      for (let v = 0; v < 4; v += 1) {
        ctx.fillRect(bx - 1.0, -15.6 + v * 2.4 + slide, 2.0, 0.75);
      }
      ctx.fillStyle = pal.primary;
      ctx.fillRect(bx - 0.35, -17.8 + slide, 0.7, 11.4);
      // Slotted muzzle brake
      ctx.fillStyle = '#263442';
      rRect(ctx, bx - 1.8, -19.5 + slide, 3.6, 2.1, 0.4);
      ctx.fill();
    }

    // Sleek low-profile sloped Militech stealth gun-cradle
    const headGrad = ctx.createLinearGradient(-11, -5, 11, 5);
    headGrad.addColorStop(0, '#849cb2');
    headGrad.addColorStop(0.4, '#324456');
    headGrad.addColorStop(1, '#101720');
    ctx.fillStyle = headGrad;
    tracePoly(ctx, [[-9.6, -4.6], [9.6, -4.6], [11.2, 1.4], [7.2, 4.8], [-7.2, 4.8], [-11.2, 1.4]]);
    ctx.fill();

    // Side box ammo drums with visible gold ammunition feed belt
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#1f2b37';
      rRect(ctx, side > 0 ? 9.2 : -13.6, -2.8, 4.4, 6.2, 0.9);
      ctx.fill();
      ctx.fillStyle = pal.primary;
      for (let b = 0; b < 3; b += 1) {
        ctx.fillRect(side > 0 ? 10.0 : -12.8, -1.6 + b * 1.65, 2.7, 0.85);
      }
    }

    // Offset armored FLIR sensor turret pod with glowing crimson optical targeter
    ctx.fillStyle = '#090e15';
    rRect(ctx, -3.4, -3.4, 6.8, 4.2, 0.9);
    ctx.fill();
    stampGlow(ctx, 0, -1.3, 4.5, 3.0, pal.sensor, 0.72, 'lighter');
    ctx.fillStyle = '#ff5a6c';
    ctx.beginPath();
    ctx.arc(0, -1.3, 1.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-0.4, -1.7, 0.45, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'fire') {
    // Cinder — Arasaka Thermobaric Incinerator Plasma Mortar
    // Dual tilted pressurized molten-napalm cylinders mounted on side outriggers
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * 9.8, -0.5);
      ctx.rotate(side * 0.14);
      const canGrad = ctx.createLinearGradient(-2.6, -5.5, 2.6, 5.5);
      canGrad.addColorStop(0, '#ffa44a');
      canGrad.addColorStop(0.5, '#d23610');
      canGrad.addColorStop(1, '#521008');
      ctx.fillStyle = canGrad;
      rRect(ctx, -2.5, -5.2, 5.0, 9.6, 1.8);
      ctx.fill();
      ctx.fillStyle = '#261e22';
      ctx.fillRect(-2.8, -3.2, 5.6, 1.2);
      ctx.fillRect(-2.8, 1.0, 5.6, 1.2);
      ctx.fillStyle = '#ffeaa8';
      ctx.fillRect(-0.8, -1.6, 1.6, 2.2);
      ctx.restore();
    }

    // Wide rifled thermobaric mortar cannon with heat-dissipation radiator rings
    const nozGrad = ctx.createLinearGradient(-5.2, -18, 5.2, -5);
    nozGrad.addColorStop(0, '#6a585a');
    nozGrad.addColorStop(0.5, '#282024');
    nozGrad.addColorStop(1, '#100c10');
    ctx.fillStyle = nozGrad;
    tracePoly(ctx, [[-5.0, -17.8], [5.0, -17.8], [3.8, -4.8], [-3.8, -4.8]]);
    ctx.fill();
    ctx.fillStyle = '#786466';
    ctx.fillRect(-5.6, -15.4, 11.2, 1.25);
    ctx.fillRect(-5.0, -11.6, 10.0, 1.25);
    ctx.fillRect(-4.5, -8.0, 9.0, 1.15);

    const flamePulse = reduced ? 0.90 : 0.74 + 0.26 * Math.sin(time * 9.5);
    stampGlow(ctx, 0, -17.0, 7.4, 5.8, '#ff601e', 0.86 * flamePulse, 'lighter');
    ctx.fillStyle = '#fff5c8';
    ctx.beginPath();
    ctx.ellipse(0, -17.0, 2.7, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Heavy beveled heat-shielded breech cowl
    const bodyGrad = ctx.createLinearGradient(-8, -5.5, 8, 5);
    bodyGrad.addColorStop(0, '#7e6a66');
    bodyGrad.addColorStop(0.48, '#322629');
    bodyGrad.addColorStop(1, '#140e12');
    ctx.fillStyle = bodyGrad;
    tracePoly(ctx, [[-7.6, -5.2], [7.6, -5.2], [8.8, 1.8], [5.4, 5.2], [-5.4, 5.2], [-8.8, 1.8]]);
    ctx.fill();

    for (let r = 0; r < 3; r += 1) {
      ctx.fillStyle = rgba('#ff7022', 0.86 * flamePulse);
      rRect(ctx, -4.0, -3.0 + r * 2.1, 8.0, 1.05, 0.4);
      ctx.fill();
    }
  } else if (type === 'frost') {
    // Rime — Cryo-Lance Liquid-Nitrogen Magnetic Rail Emitter
    for (const side of [-1, 1]) {
      const tubeGrad = ctx.createLinearGradient(side * 9.0 - 2.2, -5.5, side * 9.0 + 2.2, 4.5);
      tubeGrad.addColorStop(0, '#ecfeff');
      tubeGrad.addColorStop(0.45, '#52e4ff');
      tubeGrad.addColorStop(1, '#125478');
      ctx.fillStyle = tubeGrad;
      rRect(ctx, side * 9.0 - 2.1, -5.4, 4.2, 9.4, 1.6);
      ctx.fill();
      ctx.fillStyle = '#243748';
      ctx.fillRect(side * 9.0 - 2.5, -5.6, 5.0, 1.6);
      ctx.fillRect(side * 9.0 - 2.5, 2.0, 5.0, 1.6);
    }

    // Triple-pronged crystalline magnetic cryo-lance emitter
    ctx.fillStyle = '#baf9ff';
    tracePoly(ctx, [[0, -20.5], [2.1, -6.4], [0, -4.6], [-2.1, -6.4]]);
    ctx.fill();
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#48d8ff';
      tracePoly(ctx, [
        [side * 2.6, -5.2],
        [side * 6.8, -14.8],
        [side * 4.2, -11.2],
        [side * 1.5, -5.2],
      ]);
      ctx.fill();
    }
    stampGlow(ctx, 0, -13.6, 6.6, 8.4, '#5ceeff', 0.50, 'lighter');

    // Angular white-titanium cryo manifold
    const bodyGrad = ctx.createLinearGradient(-8, -5.5, 8, 5);
    bodyGrad.addColorStop(0, '#9cb9cf');
    bodyGrad.addColorStop(0.48, '#385266');
    bodyGrad.addColorStop(1, '#142230');
    ctx.fillStyle = bodyGrad;
    tracePoly(ctx, [[-7.2, -5.2], [7.2, -5.2], [8.2, 1.8], [4.8, 5.0], [-4.8, 5.0], [-8.2, 1.8]]);
    ctx.fill();

    ctx.fillStyle = '#0c1c28';
    tracePoly(ctx, [[0, -3.6], [3.5, -0.2], [0, 3.2], [-3.5, -0.2]]);
    ctx.fill();
    ctx.fillStyle = '#e8feff';
    tracePoly(ctx, [[0, -2.6], [2.3, -0.2], [0, 2.2], [-2.3, -0.2]]);
    ctx.fill();
  } else if (type === 'lightning') {
    // Arc — High-Voltage Cyberpunk Tesla Capacitor Pylon
    const bodyGrad = ctx.createLinearGradient(-8, -3, 8, 5);
    bodyGrad.addColorStop(0, '#7088a4');
    bodyGrad.addColorStop(0.48, '#283950');
    bodyGrad.addColorStop(1, '#0e1624');
    ctx.fillStyle = bodyGrad;
    tracePoly(ctx, [[-8.2, -3.2], [8.2, -3.2], [9.2, 2.4], [5.8, 5.2], [-5.8, 5.2], [-9.2, 2.4]]);
    ctx.fill();

    // Twin insulated copper/titanium lateral arc-horn electrodes
    for (const side of [-1, 1]) {
      ctx.strokeStyle = '#748da6';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(side * 6.8, -3.0);
      ctx.lineTo(side * 9.0, -10.5);
      ctx.lineTo(side * 6.0, -15.4);
      ctx.stroke();
      ctx.fillStyle = '#56ecff';
      ctx.beginPath();
      ctx.arc(side * 6.0, -15.4, 1.15, 0, Math.PI * 2);
      ctx.fill();
    }

    // Central insulated transformer mast + 3 brushed-steel toroidal capacitor coils
    ctx.fillStyle = '#344860';
    ctx.fillRect(-1.5, -17.6, 3.0, 14.8);
    for (let t = 0; t < 3; t += 1) {
      const ty = -5.2 - t * 3.9;
      const rw = 6.8 - t * 1.1;
      const rGrad = ctx.createLinearGradient(-rw, ty, rw, ty);
      rGrad.addColorStop(0, '#364a64');
      rGrad.addColorStop(0.5, '#b8d6ee');
      rGrad.addColorStop(1, '#223248');
      ctx.fillStyle = rGrad;
      rRect(ctx, -rw, ty - 1.1, rw * 2, 2.2, 1.1);
      ctx.fill();
    }

    const orbPulse = reduced ? 0.92 : 0.78 + 0.22 * Math.sin(time * 12);
    stampGlow(ctx, 0, -18.2, 8.8, 8.8, '#4ae8ff', 0.58 * orbPulse, 'lighter');
    stampGlow(ctx, 0, -18.2, 4.8, 4.8, '#ffe848', 0.84 * orbPulse, 'lighter');
    ctx.fillStyle = '#fffee4';
    ctx.beginPath();
    ctx.arc(0, -18.2, 2.3, 0, Math.PI * 2);
    ctx.fill();

    if (!reduced) {
      const jig = Math.sin(time * 38) * 1.9;
      ctx.strokeStyle = '#ffe848';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(-6.0, -15.4);
      ctx.lineTo(-3.0 + jig * 0.35, -16.8 - jig * 0.25);
      ctx.lineTo(0, -18.2);
      ctx.lineTo(3.0 - jig * 0.35, -16.4 + jig * 0.25);
      ctx.lineTo(6.0, -15.4);
      ctx.stroke();
    }
  } else if (type === 'poison') {
    // Blight — Bio-Hazard Corrosive Pressurized Injector Sentry
    for (const bx of [-4.4, 4.4]) {
      const bGrad = ctx.createLinearGradient(bx - 1.3, -18, bx + 1.3, -4);
      bGrad.addColorStop(0, '#728876');
      bGrad.addColorStop(0.5, '#34463a');
      bGrad.addColorStop(1, '#141e18');
      ctx.fillStyle = bGrad;
      rRect(ctx, bx - 1.3, -17.8, 2.6, 13.6, 0.65);
      ctx.fill();
      ctx.fillStyle = '#92fa54';
      ctx.fillRect(bx - 0.42, -16.4, 0.84, 10.2);
    }

    const bodyGrad = ctx.createLinearGradient(-9, -4.5, 9, 5);
    bodyGrad.addColorStop(0, '#687c6c');
    bodyGrad.addColorStop(0.48, '#2a3a2f');
    bodyGrad.addColorStop(1, '#101914');
    ctx.fillStyle = bodyGrad;
    tracePoly(ctx, [[-8.6, -4.0], [8.6, -4.0], [9.6, 2.0], [6.0, 5.2], [-6.0, 5.2], [-9.6, 2.0]]);
    ctx.fill();

    // Caged pressurized borosilicate bio-toxin chamber with bubbling acid fluid
    stampGlow(ctx, 0, -4.0, 8.2, 8.2, '#7ef246', 0.38, 'lighter');
    const vatGrad = ctx.createRadialGradient(-1.5, -5.8, 0.8, 0, -4.0, 5.8);
    vatGrad.addColorStop(0, '#e8ffc2');
    vatGrad.addColorStop(0.44, '#7ef246');
    vatGrad.addColorStop(0.84, '#1d5e16');
    vatGrad.addColorStop(1, '#0c240e');
    ctx.fillStyle = vatGrad;
    ctx.beginPath();
    ctx.arc(0, -4.0, 5.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#384a3e';
    ctx.lineWidth = 1.05;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-5.2, -4.0);
    ctx.lineTo(5.2, -4.0);
    ctx.stroke();

    const bShift = reduced ? 0 : (time * 7.5) % 5.2;
    ctx.fillStyle = 'rgba(234, 255, 200, 0.88)';
    ctx.beginPath();
    ctx.arc(-1.8, -2.2 - bShift * 0.65, 0.9, 0, Math.PI * 2);
    ctx.arc(1.7, -3.8 - ((bShift + 2.6) % 5.2) * 0.5, 0.78, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Support (Banner) — Militech / Trauma-Team Tactical Phased-Array Holo-Relay
    const auraPulse = reduced ? 0.86 : 0.66 + 0.34 * Math.sin(time * 3.8);
    ctx.strokeStyle = rgba(pal.primary, 0.38 * auraPulse);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.ellipse(0, 18.2, 19.0, 7.4, 0, 0, Math.PI * 2);
    ctx.stroke();

    const bodyGrad = ctx.createLinearGradient(-8, -4.5, 8, 5);
    bodyGrad.addColorStop(0, '#7e9cae');
    bodyGrad.addColorStop(0.48, '#2d4454');
    bodyGrad.addColorStop(1, '#101d27');
    ctx.fillStyle = bodyGrad;
    tracePoly(ctx, [[-7.4, -3.2], [7.4, -3.2], [8.6, 2.4], [5.2, 5.2], [-5.2, 5.2], [-8.6, 2.4]]);
    ctx.fill();

    // Twin sleek swept-out phased-array antenna blades
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#4c6678';
      tracePoly(ctx, [
        [side * 4.6, -2.6],
        [side * 10.6, -13.6],
        [side * 8.2, -14.8],
        [side * 3.0, -2.6],
      ]);
      ctx.fill();
      ctx.strokeStyle = rgba(pal.primary, 0.84);
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(side * 9.4, -13.8);
      ctx.lineTo(side * 4.0, -3.6);
      ctx.stroke();
    }

    const hover = reduced ? 0 : Math.sin(time * 4.2) * 1.4;
    const coreY = -12.6 + hover;
    stampGlow(ctx, 0, coreY, 9.0, 9.0, pal.primary, 0.74 * auraPulse, 'lighter');
    ctx.fillStyle = '#dcfff9';
    tracePoly(ctx, [[0, coreY - 4.5], [3.2, coreY], [0, coreY + 4.5], [-3.2, coreY]]);
    ctx.fill();
    ctx.strokeStyle = pal.secondary || '#ffd464';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }

  // Directional skyline/neon rim catch tracing upper weapon housing
  ctx.strokeStyle = rgba(lighting.rimColor, 0.60);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-7.2, -4.6);
  ctx.lineTo(0, -5.8);
  ctx.lineTo(7.2, -4.6);
  ctx.stroke();

  // Dynamic firing optical flash halo
  if (flash > 0.08) {
    stampGlow(ctx, 0, -17.6, 12.5 * flash + 4.5, 11.0 * flash + 4.0, pal.primary, 0.82 * flash, 'lighter');
    stampGlow(ctx, 0, -17.6, 6.2 * flash + 2.0, 5.2 * flash + 2.0, '#ffffff', 0.74 * flash, 'lighter');
  }

  ctx.restore();
  ctx.restore();
}

// =========================================================================
// 8. PUBLIC DISPATCH EXPORT
// =========================================================================
export function drawDefender(ctx, unit, x, y, options = {}) {
  if (!ctx || !unit || typeof unit !== 'object') return;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const opts = options || {};

  if (!isRichCtx(ctx)) {
    const sz = defenderSize(unit);
    ctx.save?.();
    ctx.fillStyle = '#f0cb72';
    ctx.fillRect?.(Math.round(x - sz.width / 2), Math.round(y - sz.height), sz.width, sz.height);
    ctx.restore?.();
    return;
  }

  if (unit.kind === 'hero' || unit.type === 'hero') {
    drawHeroGunner(ctx, unit, x, y, opts);
  } else {
    drawCyberTurret(ctx, unit, x, y, opts);
  }
}
