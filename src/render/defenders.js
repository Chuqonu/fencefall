/**
 * Fencefall — v2 Photorealistic Pseudo-3D Elevated-Rampart Cyberpunk 2077 × GTA 6
 * Special-Ops Mercenary Hero, Optical Laser Designator & Militech/Arasaka Sentry Turrets.
 *
 * Coordinate & Contract Convention (synced with `camera3d.js`, `renderer.js`, `textures.js`):
 * - Hero stands high on the elevated city fortress rampart (`anchorX = 180`, `anchorY = 592`,
 *   `scale = 1.18`), sculpted with realistic athletic adult proportions (~1:7 head-to-body ratio,
 *   ~65 local units tall, helmet crown at `sy ≈ 520` cleanly clearing the Wall HP Bar at `507..517`).
 * - Weapon pivot contract in Hero local unscaled space: `(0, -34)`.
 * - Barrel muzzle tip contract in Hero local unscaled space:
 *     `(cos(aimAngle) * (28 - recoil * 4.5), -34 + sin(aimAngle) * (28 - recoil * 4.5))`
 *   matching `renderer.js` `muzzleSx / muzzleSy` to the exact pixel at every aim angle & recoil.
 * - `drawManualAim` renders a collimated 3D descending optical laser designator with atmospheric
 *   dust scatter, distance attenuation, wet-asphalt reflection streaks (`drawWetStreak`), and a
 *   foreshortened 3D holographic lock-on reticle on the street plane.
 * - All 6 automated rampart turrets (`bolt`, `fire`, `frost`, `lightning`, `poison`, `support`)
 *   render as Militech/Arasaka-grade open-frame hydraulic tripod automated sentry mounts with
 *   metallic bevels, optical sensors, recoil, cooling fins & cached optical bloom.
 *
 * Preserves `defenderSize`, `drawDefender`, `drawManualAim` exports, `!isRichCtx` fallback,
 * and mock-context guards (`drawImage`, `setLineDash`, `fillText`).
 */
import { clamp } from '../shared.js';
import { projectPoint, rgba, lerpColor } from './camera3d.js';
import { getGlowSprite, drawWetStreak } from './textures.js';

const HERO_W = 50;
const HERO_H = 54;
const GUN_PIVOT_X = 0;
const GUN_PIVOT_Y = -34;
const MUZZLE_BASE_REACH = 28;
const MUZZLE_RECOIL_SHIFT = 4.5;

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

export function defenderSize(unit) {
  if (unit && (unit.kind === 'hero' || unit.type === 'hero')) {
    return { width: HERO_W, height: HERO_H };
  }
  return { width: 40, height: 40 };
}

// =========================================================================
// 1. REFINED DIEGETIC HOLOGRAPHIC DECK HUD & WET-STEEL REFLECTIONS
// =========================================================================
function drawDeckHologram(ctx, gun, style, lighting, time, reduced, totalLevels, flash, recoil, stance) {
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

  ctx.save();

  // 1a. Wet-steel specular reflection pool beneath Hero's stance + live muzzle bounce
  const reflPulse = reduced ? 0.86 : 0.78 + 0.22 * Math.sin(time * 2.5);
  stampGlow(ctx, -2.5, cy + 1.5, rx * 1.15, ry * 1.35, lighting.rimColor, 0.15 * reflPulse, 'lighter');
  if (muzzlePower > 0.06) {
    stampGlow(ctx, 2.0, cy - 0.8, rx * 1.25, ry * 1.45, style.flash, 0.28 * muzzlePower, 'lighter');
  }

  // Wet-deck vertical neon & silhouette reflection streaks beneath boots
  drawWetStreak(ctx, stance.leftFootX + 0.5, stance.leftFootY + 0.8, 5.4, 8.6, lighting.rimColor, 0.20, time, reduced);
  drawWetStreak(ctx, stance.rightFootX - 0.5, stance.rightFootY + 0.8, 5.8, 8.0, muzzlePower > 0.12 ? style.flash : lighting.neonPrimary, 0.18 + muzzlePower * 0.22, time, reduced);

  // Grounded inverted dark boot reflection smear on rain-slicked steel pad
  const smearGrad = ctx.createLinearGradient(0, -2, 0, 13);
  smearGrad.addColorStop(0, 'rgba(3, 6, 12, 0.46)');
  smearGrad.addColorStop(0.55, rgba(lighting.rimColor, 0.08));
  smearGrad.addColorStop(1, 'rgba(3, 6, 12, 0)');
  ctx.fillStyle = smearGrad;
  ctx.beginPath();
  ctx.ellipse(stance.leftFootX + 0.4, stance.leftFootY + 4.4, 4.6, 4.6, 0, 0, Math.PI * 2);
  ctx.ellipse(stance.rightFootX - 0.4, stance.rightFootY + 4.0, 5.0, 4.4, 0, 0, Math.PI * 2);
  ctx.fill();

  // 1b. Ultra-sleek holographic outer perimeter dial (razor hairline + 24 degree ticks)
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

  // 4 crisp rotating tactical scanner arcs
  const holoSpin = reduced ? 0.35 : time * 0.48;
  ctx.strokeStyle = rgba(totalLevels >= 6 ? style.accent : lighting.neonPrimary, totalLevels >= 4 ? 0.54 : 0.34);
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 4; i += 1) {
    const a0 = holoSpin + (i * Math.PI) / 2 + 0.24;
    const a1 = a0 + 0.38;
    ctx.beginPath();
    ctx.ellipse(0, cy, rx + 3.8, ry + 1.65, 0, a0, a1);
    ctx.stroke();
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
    const arcColor = reloading ? '#5ceeff' : lowAmmo ? '#ff4a3e' : style.flash;

    if (ratio > 0.01) {
      ctx.strokeStyle = rgba(arcColor, 0.26 * pulse);
      ctx.lineWidth = 3.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(0, cy, rx, ry, 0, start, end);
      ctx.stroke();

      ctx.strokeStyle = rgba(reloading ? '#c6fbff' : lowAmmo ? '#ff9080' : style.core, 0.94 * pulse);
      ctx.lineWidth = reloading ? 1.5 : 1.3;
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
      const by = 7.4;
      const bw = 37;
      const bh = 8.2;
      ctx.fillStyle = 'rgba(5, 12, 22, 0.86)';
      rRect(ctx, bx, by, bw, bh, 2.0);
      ctx.fill();
      ctx.strokeStyle = rgba('#5ceeff', 0.72 * pulse);
      ctx.lineWidth = 0.75;
      ctx.stroke();

      ctx.fillStyle = rgba('#3ceeff', 0.30);
      rRect(ctx, bx + 1.0, by + 1.0, Math.max(0, (bw - 2.0) * ratio), bh - 2.0, 1.4);
      ctx.fill();

      ctx.fillStyle = '#dcfdff';
      ctx.font = '700 5.6px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('RELOAD', 0, by + bh * 0.53);
    }
  }

  if (totalLevels >= 4) {
    const auraA = reduced ? 0.24 : 0.16 + 0.10 * Math.sin(time * 4.0);
    ctx.strokeStyle = rgba(style.accent, auraA);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.ellipse(0, cy, rx - 3.8, ry - 1.6, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 1d. Grounded contact ambient occlusion shadow beneath Hero's wide combat stance
  const aoGrad = ctx.createRadialGradient(-3.0, 0.8, 2, -3.0, 0.8, 19.2);
  aoGrad.addColorStop(0, 'rgba(2, 4, 9, 0.84)');
  aoGrad.addColorStop(0.58, 'rgba(2, 4, 9, 0.44)');
  aoGrad.addColorStop(1, 'rgba(2, 4, 9, 0)');
  ctx.fillStyle = aoGrad;
  ctx.beginPath();
  ctx.ellipse(-3.0, 0.8, 19.2, 7.4, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// =========================================================================
// 2. REALISTIC ANATOMICAL HERO PARTS (CYBERPUNK 2077 SPECIAL-OPS MERCENARY)
// =========================================================================
function drawTacticalLegs(ctx, stance, lighting, style, eliteTrim) {
  const {
    hipX, hipY,
    leftKneeX, leftKneeY, leftFootX, leftFootY,
    rightKneeX, rightKneeY, rightFootX, rightFootY,
  } = stance;

  const steelHi = lerpColor('#829cb4', lighting.keyLight, 0.18);
  const steelMid = lerpColor('#2d3e50', lighting.rimColor, 0.10);
  const kevlarTop = lerpColor('#2c384a', lighting.rimColor, 0.10);

  // Subtle dark pelvic seat / Kevlar under-suit bridge joining hips naturally
  ctx.fillStyle = '#121822';
  tracePoly(ctx, [
    [hipX - 6.2, hipY - 2.4],
    [hipX + 6.4, hipY - 2.2],
    [hipX + 5.8, hipY + 3.2],
    [hipX, hipY + 4.4],
    [hipX - 5.8, hipY + 3.0],
  ]);
  ctx.fill();

  const legs = [
    {
      hx: hipX - 3.6, hy: hipY,
      kx: leftKneeX, ky: leftKneeY,
      fx: leftFootX, fy: leftFootY,
      side: -1,
    },
    {
      hx: hipX + 3.8, hy: hipY + 0.5,
      kx: rightKneeX, ky: rightKneeY,
      fx: rightFootX, fy: rightFootY,
      side: 1,
    },
  ];

  for (let i = 0; i < legs.length; i += 1) {
    const leg = legs[i];
    const dir = leg.side;
    ctx.save();

    // Tight grounded boot contact AO directly under heavy sole
    ctx.fillStyle = 'rgba(2, 4, 8, 0.90)';
    ctx.beginPath();
    ctx.ellipse(leg.fx + dir * 0.5, leg.fy + 0.8, 5.4, 2.0, dir * 0.14, 0, Math.PI * 2);
    ctx.fill();

    // 1. Muscular sculpted athletic thigh in dark matte ballistic cargo/Kevlar pants
    const thighGrad = ctx.createLinearGradient(leg.hx - 4.0, leg.hy, leg.kx + 3.6, leg.ky);
    thighGrad.addColorStop(0, kevlarTop);
    thighGrad.addColorStop(0.48, '#192230');
    thighGrad.addColorStop(1, '#0b0f17');
    ctx.fillStyle = thighGrad;
    ctx.beginPath();
    ctx.moveTo(leg.hx - 3.7, leg.hy - 1.0);
    ctx.lineTo(leg.hx + 3.7, leg.hy - 0.8);
    ctx.quadraticCurveTo((leg.hx + leg.kx) * 0.5 + 3.8, (leg.hy + leg.ky) * 0.5, leg.kx + 2.7, leg.ky + 0.8);
    ctx.lineTo(leg.kx - 2.7, leg.ky + 0.8);
    ctx.quadraticCurveTo((leg.hx + leg.kx) * 0.5 - 3.8, (leg.hy + leg.ky) * 0.5, leg.hx - 3.7, leg.hy - 1.0);
    ctx.closePath();
    ctx.fill();

    // Athletic thigh crease & muscle contour shadow
    const midTx = (leg.hx + leg.kx) * 0.5;
    const midTy = (leg.hy + leg.ky) * 0.5;
    ctx.strokeStyle = 'rgba(5, 8, 14, 0.58)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(leg.hx + dir * 0.6, leg.hy + 1.5);
    ctx.lineTo(leg.kx + dir * 0.3, leg.ky - 1.2);
    ctx.stroke();

    // Tactical drop-leg harness: right thigh combat sidearm holster, left thigh dual mag pouches
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(midTx - 3.2, midTy - 1.6);
    ctx.lineTo(midTx + 3.2, midTy - 1.1);
    ctx.moveTo(midTx - 3.0, midTy + 1.6);
    ctx.lineTo(midTx + 3.0, midTy + 2.0);
    ctx.stroke();

    if (dir > 0) {
      // Sculpted Militech drop-leg sidearm holster on exposed braced right thigh
      const holGrad = ctx.createLinearGradient(midTx + 1.4, midTy - 3.0, midTx + 4.8, midTy + 3.4);
      holGrad.addColorStop(0, '#44576c');
      holGrad.addColorStop(0.5, '#202b38');
      holGrad.addColorStop(1, '#0e141d');
      ctx.fillStyle = holGrad;
      tracePoly(ctx, [
        [midTx + 1.4, midTy - 3.0],
        [midTx + 4.8, midTy - 2.3],
        [midTx + 4.0, midTy + 3.8],
        [midTx + 1.2, midTy + 3.0],
      ]);
      ctx.fill();
      // Exposed brushed-steel sidearm grip & slide catch
      ctx.fillStyle = '#7c94aa';
      ctx.fillRect(midTx + 2.1, midTy - 2.6, 2.0, 1.2);
      ctx.strokeStyle = rgba(lighting.keyLight, 0.45);
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.moveTo(midTx + 4.6, midTy - 2.1);
      ctx.lineTo(midTx + 3.9, midTy + 3.4);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#24303e';
      rRect(ctx, midTx - 4.4, midTy - 2.4, 2.9, 4.8, 0.7);
      ctx.fill();
      ctx.fillStyle = rgba(style.accent, 0.72);
      ctx.fillRect(midTx - 3.8, midTy - 1.7, 1.6, 0.85);
    }

    // 2. Sculpted muscular calf & tapered composite-titanium combat greave + heavy tactical boot
    const calfX = leg.kx * 0.56 + leg.fx * 0.44 + dir * 0.7;
    const calfY = leg.ky * 0.56 + leg.fy * 0.44;
    const greaveGrad = ctx.createLinearGradient(leg.kx - 3.5, leg.ky, leg.fx + 4.2, leg.fy);
    greaveGrad.addColorStop(0, steelHi);
    greaveGrad.addColorStop(0.36, steelMid);
    greaveGrad.addColorStop(0.76, '#151f2b');
    greaveGrad.addColorStop(1, '#080c13');
    ctx.fillStyle = greaveGrad;
    ctx.beginPath();
    ctx.moveTo(leg.kx - 2.6, leg.ky + 0.6);
    ctx.lineTo(leg.kx + 2.6, leg.ky + 0.6);
    ctx.quadraticCurveTo(calfX + 3.1, calfY, leg.fx + 2.6, leg.fy - 3.6);
    ctx.lineTo(leg.fx + (dir > 0 ? 4.8 : 3.0), leg.fy - 0.6);
    ctx.lineTo(leg.fx + (dir > 0 ? 4.6 : 2.8), leg.fy + 0.6);
    ctx.lineTo(leg.fx - (dir < 0 ? 4.6 : 3.0), leg.fy + 0.6);
    ctx.lineTo(leg.fx - (dir < 0 ? 4.4 : 2.8), leg.fy - 1.0);
    ctx.lineTo(leg.fx - 2.5, leg.fy - 3.8);
    ctx.quadraticCurveTo(calfX - 3.1, calfY, leg.kx - 2.6, leg.ky + 0.6);
    ctx.closePath();
    ctx.fill();

    // Recessed Achilles hydraulic calf stabilizer channel
    ctx.fillStyle = '#0c1118';
    tracePoly(ctx, [
      [leg.kx - 1.0, leg.ky + 2.4],
      [leg.kx + 1.0, leg.ky + 2.4],
      [leg.fx + 1.15, leg.fy - 3.5],
      [leg.fx - 1.15, leg.fy - 3.5],
    ]);
    ctx.fill();
    // Brushed metallic shin/calf spine glint
    ctx.strokeStyle = rgba(lighting.keyLight, 0.42);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(leg.kx, leg.ky + 2.5);
    ctx.lineTo(leg.fx, leg.fy - 3.6);
    ctx.stroke();

    // Sculpted angular ballistic knee guard with retention straps
    ctx.fillStyle = '#090e15';
    ctx.beginPath();
    ctx.ellipse(leg.kx, leg.ky + 0.3, 3.0, 2.0, 0, 0, Math.PI * 2);
    ctx.fill();
    const kneeGrad = ctx.createLinearGradient(leg.kx - 2.6, leg.ky - 1.8, leg.kx + 2.6, leg.ky + 2.0);
    kneeGrad.addColorStop(0, eliteTrim ? '#edd078' : lerpColor('#88a4be', lighting.keyLight, 0.2));
    kneeGrad.addColorStop(0.52, eliteTrim ? '#8f6b28' : '#324456');
    kneeGrad.addColorStop(1, '#111822');
    ctx.fillStyle = kneeGrad;
    tracePoly(ctx, [
      [leg.kx - 2.5, leg.ky - 1.6],
      [leg.kx + 2.5, leg.ky - 1.6],
      [leg.kx + 2.0, leg.ky + 1.7],
      [leg.kx, leg.ky + 2.4],
      [leg.kx - 2.0, leg.ky + 1.7],
    ]);
    ctx.fill();

    // Heavy armored mag-lock combat boot sole & ankle collar
    ctx.fillStyle = '#070b11';
    rRect(ctx, leg.fx - (dir < 0 ? 4.6 : 3.1), leg.fy - 1.2, 7.7, 2.0, 0.8);
    ctx.fill();
    ctx.fillStyle = eliteTrim ? style.accent : lighting.neonPrimary;
    rRect(ctx, leg.fx - 1.3, leg.fy - 3.2, 2.6, 0.9, 0.35);
    ctx.fill();

    // Crisp biome-reactive neon skyline rim light tracing outer silhouette
    ctx.strokeStyle = rgba(dir < 0 ? lighting.rimColor : lighting.keyLight, dir < 0 ? 0.64 : 0.38);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    if (dir < 0) {
      ctx.moveTo(leg.hx - 3.6, leg.hy);
      ctx.quadraticCurveTo(midTx - 3.6, midTy, leg.kx - 2.6, leg.ky + 0.4);
      ctx.lineTo(leg.fx - 2.6, leg.fy - 3.8);
      ctx.lineTo(leg.fx - 4.4, leg.fy - 0.6);
    } else {
      ctx.moveTo(leg.hx + 3.6, leg.hy);
      ctx.quadraticCurveTo(midTx + 3.6, midTy, leg.kx + 2.6, leg.ky + 0.4);
      ctx.lineTo(leg.fx + 2.7, leg.fy - 3.8);
      ctx.lineTo(leg.fx + 4.6, leg.fy - 0.6);
    }
    ctx.stroke();

    ctx.restore();
  }
}

function drawWindsweptCoatTails(ctx, stance, bob, kickX, kickY, time, reduced, style, lighting, eliteTrim) {
  // High-altitude rooftop crosswind blowing organically LEFTWARD across the elevated rampart!
  // Exposes the braced right armored leg & thigh holster while sweeping dramatic wet leather
  // folds smoothly across and behind the left lead leg — zero rigid symmetric A-frame skirt!
  const w1 = reduced ? 0.6 : Math.sin(time * 4.4) * 2.4 + Math.sin(time * 2.0 + 0.6) * 0.9;
  const w2 = reduced ? -0.2 : Math.cos(time * 6.0 + 1.2) * 1.8 + Math.sin(time * 3.1) * 0.6;
  const w3 = reduced ? 0.1 : Math.sin(time * 7.6 + 2.1) * 1.2;

  const wx = stance.waistX + kickX * 0.35;
  const wy = stance.waistY + bob * 0.45 + kickY * 0.3;

  ctx.save();
  ctx.translate(wx, wy);

  // 1. Deep shadowed crimson/burgundy ballistic silk inner coat lining fluttering behind left edge
  const linerGrad = ctx.createLinearGradient(-8, 1, -18 + w1, 25);
  linerGrad.addColorStop(0, '#1a0a12');
  linerGrad.addColorStop(0.45, eliteTrim ? '#7a1c32' : '#521424');
  linerGrad.addColorStop(1, rgba(lighting.neonSecondary, 0.58));
  ctx.fillStyle = linerGrad;
  ctx.beginPath();
  ctx.moveTo(-5.2, 0.4);
  ctx.bezierCurveTo(-11.5 + w1 * 0.42, 7.2, -16.2 + w1 * 0.92, 15.8, -19.0 + w1 * 1.25, 22.8 + w2 * 0.35);
  ctx.quadraticCurveTo(-13.8 + w2 * 0.8, 25.0 + w3 * 0.3, -9.6 + w2 * 0.65, 23.6 + w3 * 0.25);
  ctx.bezierCurveTo(-7.2 + w2 * 0.3, 15.6, -4.4, 8.4, -1.2, 1.0);
  ctx.closePath();
  ctx.fill();

  // 2. Main Long Windswept Left Duster Panel (rain-slicked dark charcoal tactical leather/weave)
  const leftCoat = ctx.createLinearGradient(-16, 0, 1, 25);
  leftCoat.addColorStop(0, lerpColor('#344254', lighting.rimColor, 0.14));
  leftCoat.addColorStop(0.28, '#1e2837');
  leftCoat.addColorStop(0.68, '#121824');
  leftCoat.addColorStop(1, '#080c13');
  ctx.fillStyle = leftCoat;
  ctx.beginPath();
  ctx.moveTo(-5.8, -0.4);
  ctx.bezierCurveTo(-10.4 + w1 * 0.35, 7.6, -14.8 + w1 * 0.85, 16.0, -17.4 + w1 * 1.15, 22.4 + w2 * 0.32);
  ctx.bezierCurveTo(-12.6 + w2 * 0.72, 24.4 + w3 * 0.32, -8.0 + w2 * 0.52, 23.6 + w3 * 0.24, -4.2 + w2 * 0.38, 21.0 + w3 * 0.20);
  ctx.bezierCurveTo(-2.6 + w2 * 0.18, 13.8, -1.2, 7.2, 0.2, 0.2);
  ctx.closePath();
  ctx.fill();

  // Organic deep cloth fold valleys & rain-slicked specular ridge highlights
  ctx.strokeStyle = 'rgba(4, 7, 13, 0.76)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-4.0, 1.0);
  ctx.bezierCurveTo(-7.2 + w1 * 0.32, 8.6, -10.2 + w1 * 0.65, 15.6, -12.4 + w2 * 0.72, 22.8);
  ctx.moveTo(-1.5, 1.4);
  ctx.bezierCurveTo(-3.4 + w2 * 0.25, 8.8, -5.0 + w2 * 0.45, 15.2, -6.4 + w2 * 0.50, 21.4);
  ctx.stroke();

  const wetRidge = ctx.createLinearGradient(-12, 1, -10 + w1 * 0.6, 22);
  wetRidge.addColorStop(0, rgba(lighting.rimColor, 0.46));
  wetRidge.addColorStop(0.45, rgba('#c8e2f6', 0.30));
  wetRidge.addColorStop(1, rgba(lighting.rimColor, 0.06));
  ctx.strokeStyle = wetRidge;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-4.8, 1.0);
  ctx.bezierCurveTo(-8.2 + w1 * 0.36, 8.4, -11.4 + w1 * 0.72, 15.4, -13.8 + w2 * 0.78, 22.4);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(156, 190, 220, 0.22)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-2.3, 1.6);
  ctx.bezierCurveTo(-4.4 + w2 * 0.26, 8.8, -6.2 + w2 * 0.48, 15.2, -7.8 + w2 * 0.54, 21.6);
  ctx.stroke();

  // 3. Swept-Back Asymmetric Right Split Tail (shorter, blown diagonally left-back, showing off right thigh holster & greave!)
  const rightCoat = ctx.createLinearGradient(0, 0, 7, 16);
  rightCoat.addColorStop(0, lerpColor('#2d3a4c', lighting.keyLight, 0.12));
  rightCoat.addColorStop(0.5, '#192230');
  rightCoat.addColorStop(1, '#0b0f18');
  ctx.fillStyle = rightCoat;
  ctx.beginPath();
  ctx.moveTo(1.2, -0.2);
  ctx.bezierCurveTo(2.0 + w2 * 0.22, 6.2, 1.0 + w2 * 0.45, 11.8, -0.4 + w2 * 0.55, 16.4 + w3 * 0.20);
  ctx.quadraticCurveTo(3.4 + w1 * 0.25, 16.8 + w2 * 0.18, 6.0 + w1 * 0.30, 12.6 + w2 * 0.18);
  ctx.bezierCurveTo(6.4 + w1 * 0.15, 7.6, 6.2, 3.6, 5.4, -0.4);
  ctx.closePath();
  ctx.fill();

  // Wet specular fold crease on right split flap
  ctx.strokeStyle = rgba(lighting.keyLight, 0.30);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(3.6, 0.8);
  ctx.quadraticCurveTo(4.4 + w1 * 0.18, 7.2, 3.2 + w1 * 0.28, 14.8);
  ctx.stroke();

  // Crisp neon skyline rim catch tracing the windswept leading edge of the trenchcoat
  ctx.strokeStyle = rgba(lighting.rimColor, 0.74);
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-5.8, -0.2);
  ctx.bezierCurveTo(-10.4 + w1 * 0.35, 7.6, -14.8 + w1 * 0.85, 16.0, -17.4 + w1 * 1.15, 22.4 + w2 * 0.32);
  ctx.stroke();

  // Subtle metallic/crimson weighted hem piping
  ctx.strokeStyle = rgba(eliteTrim ? style.accent : '#dc3a5a', 0.72);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-16.8 + w1 * 1.1, 21.8 + w2 * 0.3);
  ctx.bezierCurveTo(-12.4 + w2 * 0.7, 23.6 + w3 * 0.3, -8.0 + w2 * 0.5, 22.9 + w3 * 0.24, -4.6 + w2 * 0.36, 20.5 + w3 * 0.2);
  ctx.moveTo(0.1 + w2 * 0.52, 15.7 + w3 * 0.18);
  ctx.quadraticCurveTo(3.2 + w1 * 0.24, 16.0 + w2 * 0.16, 5.6 + w1 * 0.28, 12.1 + w2 * 0.16);
  ctx.stroke();

  ctx.restore();
}

function drawMercenaryTorso(ctx, stance, aimCos, style, lighting, time, reduced, eliteTrim) {
  const { torsoX, torsoY } = stance;
  const coatTop = lerpColor('#3f4f63', lighting.rimColor, 0.12);
  const plateTop = lerpColor('#7692ac', lighting.keyLight, 0.18);
  const plateMid = lerpColor('#283749', lighting.rimColor, 0.10);

  ctx.save();
  ctx.translate(torsoX, torsoY);

  // 1. Tailored Tactical Trenchcoat Upper Jacket & Broad Sculpted Trapezius Yoke (seamless shoulder slope!)
  const jacketGrad = ctx.createLinearGradient(-9.5, -10.5, 9.5, 10.5);
  jacketGrad.addColorStop(0, coatTop);
  jacketGrad.addColorStop(0.32, '#1f2a38');
  jacketGrad.addColorStop(0.74, '#131a24');
  jacketGrad.addColorStop(1, '#090d14');
  ctx.fillStyle = jacketGrad;
  ctx.beginPath();
  ctx.moveTo(-4.6, -10.4); // natural trapezius slope into neck
  ctx.lineTo(4.6, -10.4);
  ctx.quadraticCurveTo(8.4, -9.2, 9.0, -5.8); // athletic right shoulder slope
  ctx.lineTo(7.4, 1.4);
  ctx.lineTo(5.4, 9.6); // cinched narrow waist
  ctx.lineTo(-5.4, 9.6);
  ctx.lineTo(-7.4, 1.4);
  ctx.lineTo(-9.0, -5.8); // athletic left shoulder slope
  ctx.quadraticCurveTo(-8.4, -9.2, -4.6, -10.4);
  ctx.closePath();
  ctx.fill();

  // Tailored diagonal tactical coat storm-flap / combat harness webbing
  ctx.strokeStyle = 'rgba(6, 10, 16, 0.72)';
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(-7.6, -6.2);
  ctx.lineTo(-4.8, 7.6);
  ctx.moveTo(7.6, -6.2);
  ctx.lineTo(4.8, 7.6);
  ctx.stroke();

  // 2. Sculpted Layered Brushed-Titanium Scapulae Armor Rig Over Coat Yoke
  for (const side of [-1, 1]) {
    const pGrad = ctx.createLinearGradient(side * 1.8, -8.4, side * 8.4, 2.6);
    pGrad.addColorStop(0, side < 0 ? lerpColor('#7a98b4', lighting.rimColor, 0.20) : plateTop);
    pGrad.addColorStop(0.46, plateMid);
    pGrad.addColorStop(1, '#101721');
    ctx.fillStyle = pGrad;
    tracePoly(ctx, [
      [side * 1.9, -8.4],
      [side * 5.6, -8.2],
      [side * 8.2, -5.8],
      [side * 6.8, 0.4],
      [side * 2.2, 2.4],
    ]);
    ctx.fill();

    // Recessed micro armor panel seam
    ctx.strokeStyle = 'rgba(6, 10, 16, 0.68)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(side * 2.2, -3.4);
    ctx.lineTo(side * 7.2, -2.6);
    ctx.stroke();

    // Brushed metallic upper bevel catching horizon key light
    ctx.strokeStyle = rgba(lighting.keyLight, side < 0 ? 0.56 : 0.44);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(side * 2.0, -8.2);
    ctx.lineTo(side * 5.5, -8.0);
    ctx.lineTo(side * 7.9, -5.8);
    ctx.stroke();

    if (eliteTrim) {
      ctx.strokeStyle = rgba(style.accent, 0.85);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(side * 2.9, -6.0);
      ctx.lineTo(side * 6.4, -5.2);
      ctx.lineTo(side * 5.6, -1.6);
      ctx.stroke();
    }
  }

  // 3. Cinched Modular Tactical Utility Belt, Lumbar Pouches & Coat-Clasp
  const beltGrad = ctx.createLinearGradient(-6.0, 7.2, 6.0, 10.8);
  beltGrad.addColorStop(0, '#3a4654');
  beltGrad.addColorStop(0.5, '#1b222c');
  beltGrad.addColorStop(1, '#0b0f16');
  ctx.fillStyle = beltGrad;
  rRect(ctx, -5.8, 7.2, 11.6, 3.0, 0.9);
  ctx.fill();

  ctx.fillStyle = '#334150';
  rRect(ctx, -5.2, 6.8, 2.6, 3.5, 0.7);
  ctx.fill();
  rRect(ctx, 2.6, 6.8, 2.6, 3.5, 0.7);
  ctx.fill();
  // Metallic quick-release cobra buckle + micro charge LED
  ctx.fillStyle = eliteTrim ? '#f4cc5e' : '#7e96ac';
  rRect(ctx, -1.55, 7.6, 3.1, 2.2, 0.55);
  ctx.fill();
  ctx.fillStyle = style.flash;
  ctx.fillRect(-0.7, 8.4, 1.4, 0.55);

  // 4. Sleek Recessed Sandevistan-Style Segmented Cyber-Spine (fine interlocking vertebrae!)
  const spineShift = aimCos * 0.4;
  ctx.fillStyle = '#060a12';
  rRect(ctx, spineShift - 1.65, -8.4, 3.3, 15.2, 1.2);
  ctx.fill();

  const corePulse = reduced ? 0.90 : 0.74 + 0.26 * Math.sin(time * 5.2);
  stampGlow(ctx, spineShift, -1.4, 5.8, 9.6, style.flash, 0.42 * corePulse, 'lighter');

  for (let n = 0; n < 6; n += 1) {
    const ny = -7.2 + n * 2.35;
    const nw = n === 1 ? 2.8 : n === 0 || n === 2 ? 2.5 : n === 3 ? 2.15 : 1.8;
    const wave = reduced ? 0.92 : 0.62 + 0.38 * Math.sin(time * 6.8 - n * 0.72);
    // Chevron-shaped brushed titanium vertebral fin
    ctx.fillStyle = '#485d72';
    tracePoly(ctx, [
      [spineShift - nw * 0.54, ny - 0.55],
      [spineShift, ny - 0.9],
      [spineShift + nw * 0.54, ny - 0.55],
      [spineShift + nw * 0.42, ny + 0.85],
      [spineShift, ny + 0.55],
      [spineShift - nw * 0.42, ny + 0.85],
    ]);
    ctx.fill();
    // Recessed glowing optical neural node
    ctx.fillStyle = rgba(n === 1 ? style.core : style.flash, wave);
    rRect(ctx, spineShift - nw * 0.30, ny - 0.2, nw * 0.60, 0.72, 0.3);
    ctx.fill();
  }

  // 5. High Upturned Samurai / Cyberpunk Armored Trenchcoat Collar with Inner Neon Neural Rim
  const collarGrad = ctx.createLinearGradient(-5.6, -12.6, 5.6, -8.2);
  collarGrad.addColorStop(0, '#4f657c');
  collarGrad.addColorStop(0.45, '#1f2b3a');
  collarGrad.addColorStop(1, '#0d131c');
  ctx.fillStyle = collarGrad;
  tracePoly(ctx, [
    [-5.8, -8.6],
    [-4.8, -12.2],
    [0, -11.6],
    [4.8, -12.2],
    [5.8, -8.6],
    [3.8, -7.6],
    [-3.8, -7.6],
  ]);
  ctx.fill();

  // Glowing inner neural neck-ring LED peeking inside upturned collar
  ctx.strokeStyle = rgba(eliteTrim ? style.accent : lighting.neonPrimary, 0.92);
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-4.3, -11.7);
  ctx.lineTo(0, -11.15);
  ctx.lineTo(4.3, -11.7);
  ctx.stroke();

  // Crisp left-flank neon rim light tracing athletic silhouette
  ctx.strokeStyle = rgba(lighting.rimColor, 0.72);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-4.8, -10.3);
  ctx.quadraticCurveTo(-8.3, -9.0, -8.9, -5.8);
  ctx.lineTo(-7.3, 1.4);
  ctx.lineTo(-5.4, 9.2);
  ctx.stroke();

  ctx.restore();
}

function drawArticulatedArm(ctx, sx, sy, ex, ey, hx, hy, lighting, style, eliteTrim, isForeHand) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Upper arm tactical coat sleeve
  ctx.strokeStyle = '#0b1018';
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  const upperGrad = ctx.createLinearGradient(sx, sy, ex, ey);
  upperGrad.addColorStop(0, lerpColor('#3f5266', lighting.rimColor, 0.14));
  upperGrad.addColorStop(1, '#1d2735');
  ctx.strokeStyle = upperGrad;
  ctx.lineWidth = 3.3;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  // Beveled composite-titanium forearm bracer
  ctx.strokeStyle = '#0b1018';
  ctx.lineWidth = 4.0;
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(hx, hy);
  ctx.stroke();

  const foreGrad = ctx.createLinearGradient(ex, ey, hx, hy);
  foreGrad.addColorStop(0, lerpColor('#5c758e', lighting.keyLight, 0.16));
  foreGrad.addColorStop(0.55, '#2b3b4d');
  foreGrad.addColorStop(1, '#3f5368');
  ctx.strokeStyle = foreGrad;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(hx, hy);
  ctx.stroke();

  // Rim highlight catching neon skyline along arm edge
  ctx.strokeStyle = rgba(lighting.rimColor, 0.56);
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(sx, sy - 0.8);
  ctx.lineTo(ex, ey - 0.8);
  ctx.lineTo(hx, hy - 0.6);
  ctx.stroke();

  // Contoured elbow armor cap
  ctx.fillStyle = '#4e667e';
  ctx.beginPath();
  ctx.arc(ex, ey, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8faac2';
  ctx.beginPath();
  ctx.arc(ex - 0.3, ey - 0.4, 0.7, 0, Math.PI * 2);
  ctx.fill();

  // Articulated carbon-knuckle tactical glove actively gripping weapon foregrip / pistol grip
  ctx.fillStyle = '#111720';
  ctx.beginPath();
  ctx.arc(hx, hy, 2.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = eliteTrim ? '#cfa54c' : '#3a4e62';
  ctx.beginPath();
  ctx.arc(hx, hy, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba(isForeHand ? lighting.rimColor : style.coil, 0.78);
  ctx.lineWidth = 0.72;
  ctx.stroke();

  ctx.restore();
}

function drawContouredShoulderPlate(ctx, px, py, side, lighting, style, eliteTrim) {
  // Sleek, low-profile contoured overlapping composite-titanium deltoid armor hugging
  // the natural downward slope of athletic human shoulders (NO round robot balls!)
  const metalTop = eliteTrim
    ? lerpColor('#f2d684', lighting.keyLight, 0.18)
    : lerpColor('#8aa6c0', lighting.keyLight, 0.22);

  ctx.save();
  ctx.translate(px, py);
  // Natural anatomical downward deltoid slope outward from trapezius
  ctx.rotate(side * 0.46);

  // Subtle recessed seam shadow underneath lower armor plate
  ctx.fillStyle = 'rgba(3, 6, 11, 0.66)';
  tracePoly(ctx, [
    [-3.4, 0.6],
    [3.4, 0.6],
    [3.9, 3.8],
    [-3.9, 3.8],
  ]);
  ctx.fill();

  // Lower overlapping carbon-composite bicep guard
  ctx.fillStyle = '#182230';
  tracePoly(ctx, [
    [-3.2, 0.4],
    [3.2, 0.4],
    [3.6, 3.4],
    [1.4, 4.4],
    [-1.4, 4.4],
    [-3.6, 3.4],
  ]);
  ctx.fill();

  // Main sleek angled layered titanium deltoid shell (flat-chamfered tactical profile)
  const pGrad = ctx.createLinearGradient(-3.8, -3.2, 3.8, 3.2);
  pGrad.addColorStop(0, metalTop);
  pGrad.addColorStop(0.38, eliteTrim ? '#967230' : '#435a70');
  pGrad.addColorStop(0.76, '#1a2534');
  pGrad.addColorStop(1, '#0b1018');
  ctx.fillStyle = pGrad;
  tracePoly(ctx, [
    [-3.9, -1.6],
    [-1.6, -3.2],
    [1.8, -3.0],
    [4.0, -0.8],
    [3.2, 2.4],
    [-3.2, 2.4],
  ]);
  ctx.fill();

  // Brushed upper chamfer specular highlight
  const specGrad = ctx.createLinearGradient(-3.2, -3.0, 2.2, -0.4);
  specGrad.addColorStop(0, rgba(lighting.keyLight, 0.56));
  specGrad.addColorStop(1, rgba(lighting.keyLight, 0));
  ctx.fillStyle = specGrad;
  tracePoly(ctx, [
    [-3.2, -1.4],
    [-1.4, -2.8],
    [1.6, -2.6],
    [0.8, -0.6],
    [-2.4, -0.4],
  ]);
  ctx.fill();

  // Crisp directional skyline/weapon rim light
  ctx.strokeStyle = rgba(side < 0 ? lighting.rimColor : style.rim, 0.90);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  if (side < 0) {
    ctx.moveTo(-3.8, -1.5);
    ctx.lineTo(-1.6, -3.1);
    ctx.lineTo(1.6, -2.9);
  } else {
    ctx.moveTo(1.7, -2.8);
    ctx.lineTo(3.9, -0.8);
    ctx.lineTo(3.1, 2.2);
  }
  ctx.stroke();

  // Subtle recessed micro-vent LED line
  ctx.fillStyle = style.flash;
  rRect(ctx, -1.4, 0.35, 2.8, 0.8, 0.35);
  ctx.fill();

  ctx.restore();
}

function drawTacticalHelmet(ctx, hx, hy, aimCos, aimSin, lighting, style, time, reduced, eliteTrim) {
  // Realistic human-proportioned angular stealth helmet / exosuit ballistic cowl (~8.6 wide × 9.4 tall)
  const crownHi = lerpColor('#9cb8d2', lighting.keyLight, 0.20);
  const shellMid = lerpColor('#465f78', lighting.rimColor, 0.10);

  ctx.save();
  ctx.translate(hx, hy);

  // Fitted ballistic Kevlar neck-shroud connecting helmet smoothly into upturned coat collar
  ctx.fillStyle = '#0a0f18';
  tracePoly(ctx, [
    [-3.8, 2.6],
    [3.8, 2.6],
    [4.4, 5.4],
    [-4.4, 5.4],
  ]);
  ctx.fill();

  // Sculpted angular Spec-Ops / MaxTac composite helmet dome
  const helmGrad = ctx.createRadialGradient(-1.5 + aimCos * 0.9, -2.8, 0.6, 0, 0, 6.1);
  helmGrad.addColorStop(0, crownHi);
  helmGrad.addColorStop(0.36, shellMid);
  helmGrad.addColorStop(0.74, '#1b2636');
  helmGrad.addColorStop(1, '#090e16');
  ctx.fillStyle = helmGrad;
  tracePoly(ctx, [
    [-2.9, -4.3],
    [0, -4.9],
    [2.9, -4.3],
    [4.4, -1.4],
    [4.0, 1.9],
    [2.6, 4.2],
    [-2.6, 4.2],
    [-4.0, 1.9],
    [-4.4, -1.4],
  ]);
  ctx.fill();

  // Rear occipital ballistic armor seam bevel
  ctx.strokeStyle = 'rgba(6, 10, 16, 0.68)';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(-4.0, -0.5);
  ctx.lineTo(-1.7, 1.4);
  ctx.lineTo(1.7, 1.4);
  ctx.lineTo(4.0, -0.5);
  ctx.stroke();

  // Horizon sky top-key specular edge on helmet crown
  ctx.strokeStyle = rgba(lighting.keyLight, 0.80);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(-3.7, -2.9);
  ctx.lineTo(-2.7, -4.2);
  ctx.lineTo(0, -4.7);
  ctx.lineTo(2.7, -4.2);
  ctx.lineTo(3.7, -2.9);
  ctx.stroke();

  // Brushed-titanium occipital dorsal crest plate
  const crestX = aimCos * 0.8;
  const crestGrad = ctx.createLinearGradient(crestX, -4.8, crestX, 4.0);
  crestGrad.addColorStop(0, eliteTrim ? '#fde492' : '#a8c4dc');
  crestGrad.addColorStop(0.45, eliteTrim ? '#c48f32' : '#4a627a');
  crestGrad.addColorStop(1, '#16202c');
  ctx.fillStyle = crestGrad;
  tracePoly(ctx, [
    [crestX - 1.1, -4.7],
    [crestX + 1.1, -4.7],
    [crestX + 1.45, 0.4],
    [crestX + 0.95, 4.0],
    [crestX - 0.95, 4.0],
    [crestX - 1.45, 0.4],
  ]);
  ctx.fill();

  // Rear occipital neural-link telemetry slit & cooling vent
  ctx.fillStyle = '#070b12';
  rRect(ctx, crestX - 0.9, 0.7, 1.8, 0.85, 0.35);
  ctx.fill();
  rRect(ctx, crestX - 0.75, 2.0, 1.5, 0.72, 0.3);
  ctx.fill();
  const linkPulse = reduced ? 0.9 : 0.72 + 0.28 * Math.sin(time * 5.6);
  ctx.fillStyle = rgba(style.flash, linkPulse);
  ctx.fillRect(crestX - 0.6, 0.9, 1.2, 0.45);

  // Wrap-around glowing cyan tactical visor slivers peeking around forward cheeks
  const visorGlow = reduced ? 0.92 : 0.82 + 0.18 * Math.sin(time * 4.4);
  for (const side of [-1, 1]) {
    const visibleFactor = clamp(0.66 + side * aimCos * 0.44, 0.28, 1.0);
    const vx = side * 4.25;
    const vy = -1.1 + aimSin * 0.35;
    ctx.strokeStyle = rgba('#48f2ff', 0.92 * visibleFactor * visorGlow);
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(vx * 0.86, vy - 1.65);
    ctx.quadraticCurveTo(vx * 1.10, vy, vx * 0.90, vy + 1.55);
    ctx.stroke();

    ctx.strokeStyle = rgba('#ffffff', 0.78 * visibleFactor);
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(vx * 0.94, vy - 1.15);
    ctx.lineTo(vx * 1.01, vy - 0.1);
    ctx.stroke();
  }

  // Forward brow holo-visor rim glint
  const browX = aimCos * 1.2;
  ctx.strokeStyle = rgba('#62f6ff', 0.78 * visorGlow);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(browX - 2.3, -3.5);
  ctx.quadraticCurveTo(browX, -4.3, browX + 2.3, -3.5);
  ctx.stroke();

  // Crisp left-side neon skyline rim highlight along helmet edge
  ctx.strokeStyle = rgba(lighting.rimColor, 0.72);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-4.3, -1.2);
  ctx.lineTo(-3.95, 1.9);
  ctx.lineTo(-2.6, 4.0);
  ctx.stroke();

  // Left-ear compact Militech tactical comms pod + low-profile micro-antenna (safely below sy=517!)
  const earX = -4.45;
  ctx.fillStyle = '#223040';
  rRect(ctx, earX - 0.7, -1.25, 1.4, 2.9, 0.55);
  ctx.fill();
  ctx.strokeStyle = '#8aa4bc';
  ctx.lineWidth = 0.68;
  ctx.beginPath();
  ctx.moveTo(earX - 0.1, -1.25);
  ctx.lineTo(earX - 0.85, -5.0);
  ctx.stroke();
  const blink = reduced ? 0.9 : (Math.sin(time * 5.0) > 0.15 ? 1 : 0.26);
  ctx.fillStyle = rgba(lighting.neonSecondary, blink);
  ctx.beginPath();
  ctx.arc(earX - 0.85, -5.15, 0.72, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// =========================================================================
// 3. HEAVY CYBER-RAILGUN / TACTICAL ASSAULT RIFLE, SHELLS, SMOKE & OPTICAL FLASH
// =========================================================================
/**
 * Weapon local frame is anchored at EXACT `(muzzleX, muzzleY)` (`x = 0` is the
 * muzzle brake tip!) and extends backward to `x = -25.5` along `-X`.
 * Guarantees 100% pixel-lock with `renderer.js` bullet spawns & manual aim while
 * presenting the full sleek long-profile rifle silhouette even when aiming straight ahead!
 */
function drawCyberRailgunBody(ctx, weapon, element, style, lighting, time, reduced, weaponOpts) {
  const { hasMulti, hasFire, hasFrost, hasArc, dmgAmp, totalLevels, eliteTrim } = weaponOpts;
  const { muzzleX, muzzleY, weaponAngle, sideFlip, recoil } = weapon;
  const gunmetalTop = lerpColor('#a2bcd4', lighting.keyLight, 0.20);
  const s = sideFlip;

  ctx.save();
  ctx.translate(muzzleX, muzzleY);
  ctx.rotate(weaponAngle);

  // 1. Skeletonized Adjustable Tactical Buttstock (`x = -25.5 .. -19.8`)
  const stockGrad = ctx.createLinearGradient(-25.5, -2.5 * s, -25.5, 2.8 * s);
  stockGrad.addColorStop(0, '#4e6378');
  stockGrad.addColorStop(0.5, '#1f2936');
  stockGrad.addColorStop(1, '#0c1118');
  ctx.fillStyle = stockGrad;
  tracePoly(ctx, [
    [-25.4, -1.8 * s],
    [-19.8, -2.2 * s],
    [-19.8, 2.0 * s],
    [-25.4, 2.7 * s],
  ]);
  ctx.fill();
  ctx.fillStyle = '#070b12';
  rRect(ctx, -23.8, -0.45 * s - (s < 0 ? 1.1 : 0), 3.0, 1.1, 0.35);
  ctx.fill();
  ctx.fillStyle = '#121822';
  ctx.fillRect(-25.8, -1.9, 0.9, 4.2);

  // 2. Angled Ergonomic Pistol Grip & Curved Tactical Magazine (`+Y * s` underside)
  ctx.fillStyle = '#18212d';
  tracePoly(ctx, [
    [-20.0, 1.5 * s],
    [-17.8, 1.5 * s],
    [-19.2, 5.4 * s],
    [-21.0, 5.1 * s],
  ]);
  ctx.fill();
  ctx.fillStyle = '#1c2734';
  tracePoly(ctx, [
    [-15.2, 1.7 * s],
    [-12.6, 1.7 * s],
    [-11.6, 5.6 * s],
    [-14.0, 5.9 * s],
  ]);
  ctx.fill();
  ctx.fillStyle = rgba(style.coil, 0.78);
  ctx.fillRect(-13.8, s > 0 ? 2.7 : -4.6, 0.95, 1.9);

  // 3. Contoured Carbon & Brushed-Titanium Receiver (`x = -20.4 .. -11.0`)
  const recGrad = ctx.createLinearGradient(-20.4, -3.0 * s, -20.4, 3.0 * s);
  recGrad.addColorStop(0, gunmetalTop);
  recGrad.addColorStop(0.24, '#52697e');
  recGrad.addColorStop(0.62, '#202d3c');
  recGrad.addColorStop(1, '#0b1018');
  ctx.fillStyle = recGrad;
  tracePoly(ctx, [
    [-20.4, -2.5 * s],
    [-11.6, -2.7 * s],
    [-10.6, -1.9 * s],
    [-10.6, 2.2 * s],
    [-12.4, 2.7 * s],
    [-20.4, 2.4 * s],
  ]);
  ctx.fill();

  // Crisp brushed specular upper receiver chamfer
  ctx.strokeStyle = rgba(lighting.keyLight, 0.72);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-20.0, -2.3 * s);
  ctx.lineTo(-11.8, -2.5 * s);
  ctx.stroke();

  // Recessed Brass Ejection Port (`x = -17.4 .. -14.8`)
  ctx.fillStyle = '#070b11';
  rRect(ctx, -17.4, -1.7, 2.6, 1.15, 0.3);
  ctx.fill();
  if (recoil > 0.12) {
    ctx.fillStyle = rgba(style.flash, recoil * 0.78);
    ctx.fillRect(-17.0, -1.45, 1.8, 0.65);
  }

  // Luminous Elemental Plasma/Cryo/Thermal Capacitor Chamber inside Receiver
  const cellPulse = reduced ? 0.90 : 0.76 + 0.24 * Math.sin(time * 7.4);
  ctx.fillStyle = '#080d16';
  rRect(ctx, -17.8, -0.35, 5.6, 2.15, 0.65);
  ctx.fill();
  const cellGrad = ctx.createLinearGradient(-17.6, 0, -12.4, 0);
  cellGrad.addColorStop(0, style.deep);
  cellGrad.addColorStop(0.45, style.flash);
  cellGrad.addColorStop(1, style.core);
  ctx.fillStyle = cellGrad;
  ctx.globalAlpha = clamp(cellPulse + recoil * 0.2, 0.68, 1);
  rRect(ctx, -17.3, 0.05, 4.6, 1.35, 0.45);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#141d28';
  ctx.fillRect(-16.0, -0.1, 0.6, 1.75);
  ctx.fillRect(-14.2, -0.1, 0.6, 1.75);

  // 4. Picatinny Rail & Elevated Holographic Reflex Optic Sight (`-Y * s` topside!)
  ctx.fillStyle = '#18222e';
  ctx.fillRect(-19.2, s > 0 ? -3.2 : 2.35, 8.6, 0.85);
  const optY = s > 0 ? -5.3 : 3.0;
  ctx.fillStyle = '#111923';
  rRect(ctx, -17.8, optY, 5.2, 2.3, 0.55);
  ctx.fill();
  ctx.strokeStyle = '#68829a';
  ctx.lineWidth = 0.65;
  ctx.stroke();
  ctx.fillStyle = rgba(totalLevels >= 2 || dmgAmp > 0 ? style.laser : '#4cf4ff', 0.54);
  ctx.fillRect(-17.0, optY + 0.45, 3.6, 1.35);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-15.0, optY + 0.85, 0.9, 0.58);

  // 5. Sleek Extended Heat-Shrouded Twin/Quad Rail Barrel Assembly (`x = -11.4 .. -3.2`)
  const barrelHalf = hasMulti ? 2.55 : 1.9 + Math.min(0.45, dmgAmp * 0.14);
  if (hasMulti) {
    for (const by of [-2.4, 0.55]) {
      const bGrad = ctx.createLinearGradient(0, by, 0, by + 1.85);
      bGrad.addColorStop(0, gunmetalTop);
      bGrad.addColorStop(0.48, '#465c70');
      bGrad.addColorStop(1, '#141e2a');
      ctx.fillStyle = bGrad;
      rRect(ctx, -11.4, by, 8.5, 1.85, 0.55);
      ctx.fill();
    }
    ctx.fillStyle = style.flash;
    ctx.fillRect(-11.0, -0.45, 8.0, 0.9);
    ctx.fillStyle = style.core;
    ctx.fillRect(-10.4, -0.2, 7.2, 0.4);
  } else {
    const bGrad = ctx.createLinearGradient(0, -barrelHalf, 0, barrelHalf);
    bGrad.addColorStop(0, gunmetalTop);
    bGrad.addColorStop(0.28, '#50687e');
    bGrad.addColorStop(0.72, '#1b2735');
    bGrad.addColorStop(1, '#0b111a');
    ctx.fillStyle = bGrad;
    rRect(ctx, -11.6, -barrelHalf, 8.8, barrelHalf * 2, 0.75);
    ctx.fill();

    ctx.fillStyle = rgba(style.flash, 0.94);
    ctx.fillRect(-11.0, -0.68, 7.8, 1.36);
    ctx.fillStyle = style.core;
    ctx.fillRect(-10.2, -0.3, 6.8, 0.6);
  }

  // Barrel shroud cooling vents & heat ribs
  ctx.fillStyle = eliteTrim ? '#ddb456' : '#3c5064';
  for (let i = 0; i < 3; i += 1) {
    const rx = -10.0 + i * 2.35;
    ctx.fillRect(rx, -barrelHalf - 0.35, 0.85, (barrelHalf + 0.35) * 2);
  }

  // Angled tactical vertical foregrip mounted under barrel handguard
  ctx.fillStyle = '#1b2430';
  rRect(ctx, -10.6, s > 0 ? barrelHalf - 0.2 : -barrelHalf - 2.6, 1.75, 2.8, 0.45);
  ctx.fill();

  // 6. Elemental Tactical Barrel Attachments
  if (hasFire) {
    const heatA = reduced ? 0.86 : 0.72 + 0.28 * Math.sin(time * 9.5) + recoil * 0.25;
    ctx.fillStyle = rgba('#ff5816', clamp(heatA, 0, 1));
    ctx.fillRect(-10.2, -barrelHalf - 0.85, 6.6, 0.9);
    ctx.fillRect(-10.2, barrelHalf - 0.05, 6.6, 0.9);
    ctx.fillStyle = '#ffe896';
    ctx.fillRect(-9.2, -barrelHalf - 0.6, 4.0, 0.45);
    ctx.fillRect(-9.2, barrelHalf + 0.15, 4.0, 0.45);
  }
  if (hasFrost) {
    for (const side of [-1, 1]) {
      const fGrad = ctx.createLinearGradient(-9.8, side * 1.8, -3.5, side * 4.4);
      fGrad.addColorStop(0, '#ccfaff');
      fGrad.addColorStop(0.55, '#4ee2ff');
      fGrad.addColorStop(1, '#125c84');
      ctx.fillStyle = fGrad;
      tracePoly(ctx, [
        [-10.2, side * (barrelHalf + 0.1)],
        [-4.8, side * (barrelHalf + 2.4)],
        [-3.2, side * (barrelHalf + 0.2)],
      ]);
      ctx.fill();
    }
  }
  if (hasArc) {
    const arcCol = element === 'electric' ? '#ffe850' : '#58f2ff';
    ctx.strokeStyle = arcCol;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(-9.2, -barrelHalf - 1.0);
    ctx.lineTo(-1.2, -barrelHalf - 1.0);
    ctx.moveTo(-9.2, barrelHalf + 1.0);
    ctx.lineTo(-1.2, barrelHalf + 1.0);
    ctx.stroke();
    if (!reduced && (Math.sin(time * 24) > 0.2 || recoil > 0.15)) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(-2.6, -barrelHalf - 1.0);
      ctx.lineTo(-0.8, Math.sin(time * 62) * 1.0);
      ctx.lineTo(-2.6, barrelHalf + 1.0);
      ctx.stroke();
    }
  }

  // 7. Precision Slotted Side-Vent Muzzle Brake (terminating EXACTLY at `x = 0`!)
  const brakeGrad = ctx.createLinearGradient(0, -2.5, 0, 2.5);
  brakeGrad.addColorStop(0, '#829eb6');
  brakeGrad.addColorStop(0.48, '#2b3948');
  brakeGrad.addColorStop(1, '#0e151e');
  ctx.fillStyle = brakeGrad;
  tracePoly(ctx, [
    [-3.4, -2.35],
    [-0.5, -2.15],
    [0, -1.45],
    [0, 1.45],
    [-0.5, 2.15],
    [-3.4, 2.35],
  ]);
  ctx.fill();

  ctx.fillStyle = rgba(style.flash, clamp(0.44 + recoil * 0.56, 0.44, 1));
  ctx.fillRect(-2.5, -1.75, 0.75, 3.5);
  ctx.fillRect(-1.4, -1.65, 0.65, 3.3);
  ctx.fillStyle = rgba(style.core, clamp(0.55 + recoil * 0.45, 0.55, 1));
  ctx.fillRect(-0.55, -0.95, 0.6, 1.9);

  ctx.restore();
}

function drawEjectedShellsAndSmoke(ctx, weapon, recoil, flash, style, time, reduced) {
  if (reduced) return;
  const { muzzleX, muzzleY, weaponAngle, sideFlip } = weapon;
  const cosW = Math.cos(weaponAngle);
  const sinW = Math.sin(weaponAngle);

  // 1. Rising translucent gunsmoke wisps off muzzle brake vents & receiver ejection port
  const smokePower = Math.max(recoil * 0.85, flash * 0.95);
  if (smokePower > 0.05) {
    const portX = muzzleX - cosW * 15.8;
    const portY = muzzleY - sinW * 15.8;
    ctx.save();
    for (let i = 0; i < 4; i += 1) {
      const phase = ((time * 1.9 + i * 0.27) % 1);
      const fromMuzzle = i < 2;
      const ox = fromMuzzle ? muzzleX - cosW * 2.2 : portX;
      const oy = fromMuzzle ? muzzleY - sinW * 2.2 : portY;
      const driftX = Math.sin(time * 3.8 + i * 1.9) * (2.2 + phase * 4.2) + phase * 2.6;
      const driftY = -phase * (fromMuzzle ? 14.5 : 11.0);
      const r = (2.1 + phase * 4.4) * (fromMuzzle ? 1.0 : 0.78);
      const a = Math.sin(phase * Math.PI) * smokePower * (fromMuzzle ? 0.24 : 0.16);
      if (a <= 0.008) continue;
      const puffGrad = ctx.createRadialGradient(ox + driftX, oy + driftY, 0.3, ox + driftX, oy + driftY, r);
      puffGrad.addColorStop(0, rgba(style.smoke, a));
      puffGrad.addColorStop(0.6, rgba('#6e8298', a * 0.45));
      puffGrad.addColorStop(1, rgba('#6e8298', 0));
      ctx.fillStyle = puffGrad;
      ctx.beginPath();
      ctx.arc(ox + driftX, oy + driftY, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 2. Tumbling hot glowing brass / energy shell casings arcing out of ejection port
  if (recoil < 0.05) return;
  const prog = clamp(1 - recoil, 0, 1);
  const ejectX = muzzleX - cosW * 16.0;
  const ejectY = muzzleY - sinW * 16.0;
  const ejDirX = -sinW * sideFlip;
  const ejDirY = cosW * sideFlip;
  const spinSeed = (Math.floor(time * 20) % 9) * 0.52;

  ctx.save();
  for (let i = 0; i < 3; i += 1) {
    const p = clamp(prog + i * 0.22, 0, 1);
    if (p <= 0.02 || p >= 0.98) continue;
    const spread = 1 + i * 0.14;
    const sx = ejectX + ejDirX * (2.0 + p * 12.8 * spread) - cosW * (p * 3.8);
    const sy = ejectY + ejDirY * (1.2 + p * 4.5) - p * 4.6 + p * p * 14.5;
    const alpha = clamp((1 - p) * 1.4, 0, 1);

    const prevP = Math.max(0, p - 0.11);
    const px = ejectX + ejDirX * (2.0 + prevP * 12.8 * spread) - cosW * (prevP * 3.8);
    const py = ejectY + ejDirY * (1.2 + prevP * 4.5) - prevP * 4.6 + prevP * prevP * 14.5;
    ctx.strokeStyle = rgba(style.shell, alpha * 0.42);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(sx, sy);
    ctx.stroke();

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(spinSeed + p * 9.5 + i * 2.1);
    ctx.fillStyle = rgba(style.shell, alpha);
    rRect(ctx, -1.65, -0.65, 3.3, 1.3, 0.35);
    ctx.fill();
    ctx.fillStyle = rgba('#ffffff', alpha * 0.85);
    ctx.fillRect(-1.0, -0.4, 1.7, 0.45);
    ctx.restore();
  }
  ctx.restore();
}

function drawOpticalMuzzleFlash(ctx, weapon, recoil, flash, element, style, time, reduced) {
  const intensity = Math.max(recoil, flash * 0.88);
  if (intensity < 0.12) return;

  const { muzzleX, muzzleY, weaponAngle } = weapon;
  const radius = 5.2 + intensity * 6.4;

  ctx.save();
  ctx.translate(muzzleX, muzzleY);
  ctx.rotate(weaponAngle);

  // 1. Multi-layer optical bloom (`getGlowSprite` from `./textures.js`) + anamorphic flare
  stampGlow(ctx, 2.0, 0, radius * 2.25, radius * 2.25, style.flash, 0.62 * intensity, 'lighter');
  stampGlow(ctx, 1.0, 0, radius * 1.05, radius * 1.05, style.core, 0.78 * intensity, 'lighter');
  stampGlow(ctx, 0.6, 0, radius * 0.42, radius * 2.55, style.flash, 0.44 * intensity, 'lighter');

  // 2. Twin angled supersonic muzzle-brake side gas jets
  const ventLen = radius * 1.0;
  for (const side of [-1, 1]) {
    const vGrad = ctx.createLinearGradient(-1.5, 0, -3.2, side * ventLen);
    vGrad.addColorStop(0, '#ffffff');
    vGrad.addColorStop(0.38, rgba(style.flash, 0.88));
    vGrad.addColorStop(1, rgba(style.flash, 0));
    ctx.fillStyle = vGrad;
    tracePoly(ctx, [
      [-2.2, side * 1.0],
      [0.6, side * 1.2],
      [-2.6, side * ventLen],
      [-4.6, side * ventLen * 0.60],
    ]);
    ctx.fill();
  }

  // 3. Forward supersonic plasma / shock-cone lance
  const coneLen = radius * 1.68;
  const coneGrad = ctx.createLinearGradient(-0.8, 0, coneLen, 0);
  coneGrad.addColorStop(0, '#ffffff');
  coneGrad.addColorStop(0.30, style.core);
  coneGrad.addColorStop(0.68, rgba(style.flash, 0.82));
  coneGrad.addColorStop(1, rgba(style.flash, 0));
  ctx.fillStyle = coneGrad;
  ctx.beginPath();
  ctx.moveTo(-0.8, -radius * 0.21);
  ctx.quadraticCurveTo(coneLen * 0.40, -radius * 0.32, coneLen, 0);
  ctx.quadraticCurveTo(coneLen * 0.40, radius * 0.32, -0.8, radius * 0.21);
  ctx.closePath();
  ctx.fill();

  // 4. Elemental signature flare
  if (element === 'electric') {
    const jag = reduced ? 0 : Math.sin(time * 90) * 1.2;
    ctx.strokeStyle = '#ffe954';
    ctx.lineWidth = 1.05;
    for (const k of [-1, 0, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(radius * 0.56, k * radius * 0.34 + jag * 0.45);
      ctx.lineTo(radius * 1.15, k * radius * 0.18 - jag * 0.65);
      ctx.lineTo(radius * 1.56, k * radius * 0.30);
      ctx.stroke();
    }
  } else if (element === 'ice') {
    ctx.fillStyle = 'rgba(220, 253, 255, 0.94)';
    tracePoly(ctx, [
      [radius * 1.44, 0],
      [radius * 0.32, -radius * 0.36],
      [-1.2, 0],
      [radius * 0.32, radius * 0.36],
    ]);
    ctx.fill();
  } else if (element === 'fire') {
    ctx.fillStyle = 'rgba(255, 92, 24, 0.68)';
    ctx.beginPath();
    ctx.moveTo(-0.8, -radius * 0.38);
    ctx.quadraticCurveTo(radius * 0.82, -radius * 0.44, radius * 1.76, 0);
    ctx.quadraticCurveTo(radius * 0.82, radius * 0.44, -0.8, radius * 0.38);
    ctx.closePath();
    ctx.fill();
  }

  // 5. Incandescent white-hot inner Mach shock diamond
  ctx.fillStyle = '#ffffff';
  tracePoly(ctx, [
    [radius * 0.90, 0],
    [radius * 0.18, -radius * 0.17],
    [-0.9, 0],
    [radius * 0.18, radius * 0.17],
  ]);
  ctx.fill();

  // 6. High-velocity streaming spark streaks
  if (!reduced) {
    ctx.strokeStyle = rgba(style.core, 0.86 * intensity);
    ctx.lineWidth = 0.82;
    ctx.lineCap = 'round';
    const phase = (time * 24) % 1;
    for (let s = 0; s < 5; s += 1) {
      const ang = (s - 2) * 0.22 + Math.sin(time * 42 + s * 2.3) * 0.07;
      const d0 = radius * (0.55 + ((s * 0.21 + phase) % 0.65));
      const d1 = d0 + 3.6 + intensity * 2.8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * d0, Math.sin(ang) * d0);
      ctx.lineTo(Math.cos(ang) * d1, Math.sin(ang) * d1);
      ctx.stroke();
    }
  }

  ctx.restore();
}

// =========================================================================
// 4. LIVE COLORED MUZZLE RIM-BOUNCE ACROSS HELMET, SHOULDERS & TRENCHCOAT
// =========================================================================
function drawMuzzleBounceLight(ctx, stance, weapon, recoil, flash, style) {
  const power = Math.max(recoil * 0.95, flash * 0.85);
  if (power < 0.06) return;

  const {
    leftShoulderX, leftShoulderY, rightShoulderX, rightShoulderY,
    headX, headY, waistX, waistY,
  } = stance;
  const { muzzleX, muzzleY } = weapon;

  ctx.save();

  const midX = (muzzleX + headX) * 0.5;
  const midY = (muzzleY + headY) * 0.5;
  stampGlow(ctx, midX, midY, 26, 24, style.flash, 0.24 * power, 'lighter');

  // Hot specular rim-bounce tracing helmet cheek & brow
  ctx.strokeStyle = rgba(style.core, 0.80 * power);
  ctx.lineWidth = 1.15;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(headX - 3.4, headY - 3.0);
  ctx.lineTo(headX - 2.5, headY - 4.2);
  ctx.lineTo(headX, headY - 4.7);
  ctx.lineTo(headX + 2.7, headY - 4.1);
  ctx.lineTo(headX + 4.1, headY - 1.5);
  ctx.stroke();

  // Live bounce rim-glint across right & left contoured titanium shoulder armor
  ctx.strokeStyle = rgba(style.flash, 0.82 * power);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(leftShoulderX - 3.2, leftShoulderY - 1.5);
  ctx.quadraticCurveTo(leftShoulderX - 0.6, leftShoulderY - 3.4, leftShoulderX + 2.2, leftShoulderY - 2.2);
  ctx.moveTo(rightShoulderX - 2.0, rightShoulderY - 2.6);
  ctx.quadraticCurveTo(rightShoulderX + 1.2, rightShoulderY - 3.4, rightShoulderX + 3.6, rightShoulderY - 0.6);
  ctx.stroke();

  // Subtle colored bounce glint along wet trenchcoat ridge
  ctx.strokeStyle = rgba(style.flash, 0.40 * power);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(waistX + 2.8, waistY + 0.8);
  ctx.quadraticCurveTo(waistX + 4.4, waistY + 7.2, waistX + 3.4, waistY + 14.0);
  ctx.stroke();

  ctx.restore();
}

// =========================================================================
// 5. MAIN ELEVATED RAMPART SPECIAL-OPS HERO COMPOSITOR
// =========================================================================
function drawHeroGunner(ctx, unit, x, y, opts) {
  const time = Number.isFinite(opts.time) ? opts.time : 0;
  const scale = Number.isFinite(opts.scale) && opts.scale > 0 ? opts.scale : 1;
  const flash = Number.isFinite(opts.flash) && opts.flash > 0 ? Math.min(1, opts.flash) : 0;
  const recoil = Number.isFinite(opts.recoil) ? Math.max(0, Math.min(1, opts.recoil)) : 0;
  const aimAngle = Number.isFinite(opts.aimAngle) ? opts.aimAngle : -Math.PI / 2;
  const reduced = Boolean(opts.reducedMotion);
  const gun = opts.gun && typeof opts.gun === 'object' ? opts.gun : null;
  const mods = gun?.mods && typeof gun.mods === 'object' ? gun.mods : {};
  const upg = (opts.upgrades && typeof opts.upgrades === 'object') ? opts.upgrades : (unit.upgrades || {});
  const learned = Array.isArray(opts.learnedSkills) ? opts.learnedSkills : [];

  const element = gun?.element || (
    (upg.gun_fire_bullet || upg.shrapnel || upg.napalm) ? 'fire'
    : (upg.gun_cryo_bullet || upg.frostbite || upg.cryo_barrage) ? 'ice'
    : (upg.gun_electro_bullet || upg.ricochet || upg.orbital_beam) ? 'electric'
    : 'physical'
  );
  const style = elementStyle(element);
  const lighting = resolveLighting(opts);

  const hasMulti = (mods.volley || 0) > 0 || (mods.split || 0) > 0 || (mods.burst || 0) > 0
    || (upg.gun_volley || 0) > 0 || (upg.gun_split_2 || 0) > 0
    || (upg.volley || 0) > 0 || (upg.split_shot || 0) > 0;
  const hasFire = element === 'fire' || (mods.explosive || 0) > 0 || (upg.shrapnel || 0) > 0 || (upg.napalm || 0) > 0 || learned.includes('thermobaric');
  const hasFrost = element === 'ice' || (upg.frostbite || 0) > 0 || (upg.cryo_barrage || 0) > 0 || learned.includes('dry_ice');
  const hasArc = element === 'electric' || (mods.ricochet || 0) > 0 || (upg.ricochet || 0) > 0 || (upg.orbital_beam || 0) > 0 || learned.includes('electro_pierce');

  const modLevels = Object.values(mods).reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
  const upgLevels = Object.values(upg).reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
  const totalLevels = Math.max(modLevels + learned.length, upgLevels);
  const eliteTrim = totalLevels >= 6;
  const dmgAmp = Number(mods.damageAmp) || Number(upg.gun_dmg_amp) || 0;

  const aimCos = Math.cos(aimAngle);
  const aimSin = Math.sin(aimAngle);
  const bob = reduced ? 0 : Math.sin(time * 2.9) * 0.6;
  const kickX = -aimCos * recoil * 1.85;
  const kickY = -aimSin * recoil * 1.25;

  // EXACT muzzle coordinate locked to `renderer.js` (`pivot (0, -34)`, reach `28 - recoil * 4.5`)!
  const reach = MUZZLE_BASE_REACH - recoil * MUZZLE_RECOIL_SHIFT;
  const muzzleX = GUN_PIVOT_X + aimCos * reach;
  const muzzleY = GUN_PIVOT_Y + aimSin * reach;

  // Dynamic rear-3/4 bladed combat stance (total height ~65.4 units, ~1:7 adult head-to-body ratio):
  // Body shifts slightly left of centerline when aiming straight ahead so the entire sleek
  // Cyber-Railgun silhouette is dramatically visible alongside the right shoulder & helmet!
  const leftT = clamp(-aimCos, 0, 1);
  const leftS = leftT * leftT * (3 - 2 * leftT);

  const torsoX = -7.0 - aimCos * 1.4 + leftS * 10.4 + kickX * 0.42;
  const torsoY = -40.5 + bob + kickY * 0.30;
  const waistX = torsoX * 0.72 - 0.6;
  const waistY = torsoY + 8.6;
  const hipX = waistX * 0.65 - 1.0;
  const hipY = -29.2 + bob * 0.32;

  const leftFootX = -12.6;
  const leftFootY = -2.2;
  const rightFootX = 6.4;
  const rightFootY = 4.2;
  const leftKneeX = (hipX - 3.6) * 0.46 + leftFootX * 0.54 - 0.8;
  const leftKneeY = hipY * 0.48 + leftFootY * 0.52 - 1.1;
  const rightKneeX = (hipX + 3.8) * 0.46 + rightFootX * 0.54 + 0.8;
  const rightKneeY = hipY * 0.48 + rightFootY * 0.52 - 1.0;

  const leftShoulderX = torsoX - 7.8;
  const leftShoulderY = torsoY - 7.3;
  const rightShoulderX = torsoX + 7.6;
  const rightShoulderY = torsoY - 7.0;

  const headX = torsoX + 0.45 + aimCos * 1.0;
  const headY = torsoY - 15.3 + aimSin * 0.32;

  // Over-the-shoulder realistic rifle axis passing from braced right flank directly to EXACT `(muzzleX, muzzleY)`!
  const braceX = rightShoulderX + 4.4 - leftS * 6.8;
  const braceY = rightShoulderY + 4.2 + (1 + aimSin) * 3.8;
  const wDx = muzzleX - braceX;
  const wDy = muzzleY - braceY;
  const weaponAngle = (Math.hypot(wDx, wDy) > 2.5) ? Math.atan2(wDy, wDx) : aimAngle;
  const cosW = Math.cos(weaponAngle);
  const sinW = Math.sin(weaponAngle);
  const sideFlip = cosW < -0.42 ? -1 : 1;

  // Exact articulated hand grips on rifle foregrip (`u = -10.0`) & pistol grip (`u = -18.8`)
  const foreHandX = muzzleX - cosW * 10.0 - sinW * (2.3 * sideFlip);
  const foreHandY = muzzleY - sinW * 10.0 + cosW * (2.3 * sideFlip);
  const trigHandX = muzzleX - cosW * 18.8 - sinW * (2.7 * sideFlip);
  const trigHandY = muzzleY - sinW * 18.8 + cosW * (2.7 * sideFlip);

  const leftElbowX = (leftShoulderX + foreHandX) * 0.5 - 2.2 + leftS * 1.2;
  const leftElbowY = (leftShoulderY + foreHandY) * 0.5 + 2.6;
  const rightElbowX = (rightShoulderX + trigHandX) * 0.5 + 2.8 - leftS * 1.4;
  const rightElbowY = (rightShoulderY + trigHandY) * 0.5 + 3.0;

  const stance = {
    torsoX, torsoY, waistX, waistY, hipX, hipY,
    leftFootX, leftFootY, rightFootX, rightFootY,
    leftKneeX, leftKneeY, rightKneeX, rightKneeY,
    leftShoulderX, leftShoulderY, rightShoulderX, rightShoulderY,
    headX, headY,
  };
  const weapon = {
    muzzleX, muzzleY, weaponAngle, sideFlip, recoil,
  };

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Pass 1: Sleek Holographic Deck Ring, Live Magazine/Reload Arc, Wet-Steel Reflection & Contact AO
  drawDeckHologram(ctx, gun, style, lighting, time, reduced, totalLevels, flash, recoil, stance);

  // Pass 2: Left Support Arm reaching forward across torso to grip rifle handguard
  drawArticulatedArm(ctx, leftShoulderX, leftShoulderY, leftElbowX, leftElbowY, foreHandX, foreHandY, lighting, style, eliteTrim, true);

  // Pass 3: Muscular Athletic Armored Legs, Exposed Right Drop-Leg Holster, Kneepads & Heavy Combat Boots
  drawTacticalLegs(ctx, stance, lighting, style, eliteTrim);

  // Pass 4: Windswept Asymmetric Rain-Slicked Tactical Trenchcoat Tails billowing leftward in rooftop wind
  drawWindsweptCoatTails(ctx, stance, bob, kickX, kickY, time, reduced, style, lighting, eliteTrim);

  // Pass 5: Tailored Armored Trenchcoat Upper Back, Utility Belt & Recessed Sandevistan Cyber-Spine
  drawMercenaryTorso(ctx, stance, aimCos, style, lighting, time, reduced, eliteTrim);

  // Pass 6: Sleek Heavy Cyber-Railgun / Tactical Assault Rifle (boldly visible & exact muzzle-locked!)
  drawCyberRailgunBody(ctx, weapon, element, style, lighting, time, reduced, {
    hasMulti, hasFire, hasFrost, hasArc, dmgAmp, totalLevels, eliteTrim,
  });

  // Pass 7: Right Firing Arm & Gloved Hand actively gripping pistol grip / bracing buttstock
  drawArticulatedArm(ctx, rightShoulderX, rightShoulderY, rightElbowX, rightElbowY, trigHandX, trigHandY, lighting, style, eliteTrim, false);

  // Pass 8: Low-Profile Contoured Composite-Titanium Deltoid Armor Plates
  drawContouredShoulderPlate(ctx, leftShoulderX, leftShoulderY, -1, lighting, style, eliteTrim);
  drawContouredShoulderPlate(ctx, rightShoulderX, rightShoulderY, 1, lighting, style, eliteTrim);

  // Pass 9: Realistic Human-Proportioned Angular Tactical Helmet & Wrap-Around Holo-Visor
  drawTacticalHelmet(ctx, headX, headY, aimCos, aimSin, lighting, style, time, reduced, eliteTrim);

  // Pass 10: Tumbling Glowing Shell Casings, Rising Gunsmoke Wisps & Multi-Layered Optical Muzzle Flash
  drawEjectedShellsAndSmoke(ctx, weapon, recoil, flash, style, time, reduced);
  drawOpticalMuzzleFlash(ctx, weapon, recoil, flash, element, style, time, reduced);

  // Pass 11: Live Colored Muzzle Rim-Bounce Light across Helmet, Pauldrons & Wet Trenchcoat
  drawMuzzleBounceLight(ctx, stance, weapon, recoil, flash, style);

  ctx.restore();
}

// =========================================================================
// 6. UPGRADED 3D DESCENDING OPTICAL LASER DESIGNATOR & WET-STREET RETICLE
// =========================================================================
export function drawManualAim(ctx, originX, originY, manualAim, element = 'physical', time = 0, reduced = false) {
  if (!ctx || !manualAim || manualAim.active !== true) return;
  if (!Number.isFinite(originX) || !Number.isFinite(originY)) return;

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
    ctx.fillStyle = style.laser;
    ctx.fillRect?.(Math.round(tx - 4), Math.round(ty - 4), 8, 8);
    ctx.restore?.();
    return;
  }

  const targetScale = Number.isFinite(scale) && scale > 0 ? clamp(scale, 0.35, 1.35) : 1;
  const targetDepth = Number.isFinite(depth) ? clamp(depth, 0, 1) : 0.72;
  const squash = 0.38 + 0.20 * targetDepth;
  const pulse = reduced ? 1 : 1 + Math.sin(time * 7.8) * 0.05;
  const spin = reduced ? 0.2 : time * 1.35;
  const rx = 16.5 * targetScale * pulse;
  const ry = rx * squash;

  const dx = tx - originX;
  const dy = ty - originY;
  const dist = Math.hypot(dx, dy);
  const atten = clamp(0.68 + 0.32 * targetDepth, 0.65, 1.0);

  ctx.save();

  // 1. Tight Collimated Optical Laser Shaft + Atmospheric Dust Scatter
  if (dist > 4) {
    const nx = -dy / dist;
    const ny = dx / dist;
    const wStart = 1.05;
    const wEnd = 3.8 * targetScale;

    const scatterGrad = ctx.createLinearGradient(originX, originY, tx, ty);
    scatterGrad.addColorStop(0, rgba(style.laser, 0.08 * atten));
    scatterGrad.addColorStop(0.45, rgba(style.laser, 0.16 * atten));
    scatterGrad.addColorStop(1, rgba(style.laser, 0.28 * atten));
    ctx.fillStyle = scatterGrad;
    tracePoly(ctx, [
      [originX + nx * wStart, originY + ny * wStart],
      [originX - nx * wStart, originY - ny * wStart],
      [tx - nx * wEnd, ty - ny * wEnd],
      [tx + nx * wEnd, ty + ny * wEnd],
    ]);
    ctx.fill();

    const beamGrad = ctx.createLinearGradient(originX, originY, tx, ty);
    beamGrad.addColorStop(0, rgba(style.laser, 0.30 * atten));
    beamGrad.addColorStop(0.35, rgba(style.laser, 0.56 * atten));
    beamGrad.addColorStop(1, rgba(style.laser, 0.94 * atten));
    ctx.strokeStyle = beamGrad;
    ctx.lineWidth = 2.05 * Math.max(0.7, targetScale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    const coreGrad = ctx.createLinearGradient(originX, originY, tx, ty);
    coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
    coreGrad.addColorStop(0.5, rgba(style.core, 0.88 * atten));
    coreGrad.addColorStop(1, '#ffffff');
    ctx.strokeStyle = coreGrad;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    if (!reduced) {
      const moteCount = clamp(Math.round(dist / 34), 4, 10);
      for (let m = 0; m < moteCount; m += 1) {
        const frac = ((m + 0.35) / moteCount + time * 0.07 * (m % 2 === 0 ? 1 : -0.6) + 1) % 1;
        const sway = Math.sin(time * 3.1 + m * 2.4) * (1.1 + frac * 1.7);
        const mx = originX + dx * frac + nx * sway;
        const my = originY + dy * frac + ny * sway;
        const twinkle = Math.sin(time * 9.5 + m * 3.7) * 0.5 + 0.5;
        ctx.fillStyle = rgba(style.core, 0.52 * twinkle * atten);
        ctx.beginPath();
        ctx.arc(mx, my, 0.7 + twinkle * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let i = 0; i < 3; i += 1) {
        const t = (time * 1.45 + i / 3) % 1;
        const t2 = Math.min(1, t + 0.055);
        ctx.strokeStyle = rgba('#ffffff', Math.sin(t * Math.PI) * 0.82 * atten);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(originX + dx * t, originY + dy * t);
        ctx.lineTo(originX + dx * t2, originY + dy * t2);
        ctx.stroke();
      }
    }

    stampGlow(ctx, originX, originY, 5.2, 5.2, style.laser, 0.78, 'lighter');
  }

  // 2. Real Wet-Asphalt Colored Reflection Glint projected vertically beneath reticle!
  drawWetStreak(
    ctx,
    tx,
    ty + ry * 0.10,
    Math.max(6.2, rx * 0.92),
    Math.max(14, 30 * targetScale),
    style.laser,
    0.48 * atten,
    time,
    reduced
  );

  stampGlow(ctx, tx, ty, rx * 1.40, ry * 1.44, style.laser, 0.45 * atten, 'lighter');

  // 3. Razor-Sharp Foreshortened 3D Holographic Lock-On Reticle on Street Plane
  ctx.save();
  ctx.translate(tx, ty);
  ctx.scale(1, squash);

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
  for (const [cx, cy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx * (rx * 0.28), cy * (rx * 0.28));
    ctx.lineTo(cx * (rx * 0.72), cy * (rx * 0.72));
    ctx.stroke();
  }
  ctx.restore();

  // 4. Sleek 3D Vertical Holographic Lock Brackets & Rangefinder Telemetry Pin
  const hoverH = 10.5 * targetScale;
  const brkW = 4.2 * targetScale;
  const brkH = 3.6 * targetScale;
  const bx = rx * 0.92;
  const byTop = ty - hoverH - ry * 0.30;
  const byBot = ty + ry * 0.42;

  const pinGrad = ctx.createLinearGradient(tx, ty, tx, ty - hoverH * 1.3);
  pinGrad.addColorStop(0, rgba(style.core, 0.82 * atten));
  pinGrad.addColorStop(1, rgba(style.laser, 0));
  ctx.strokeStyle = pinGrad;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx, ty - hoverH * 1.3);
  ctx.stroke();

  ctx.strokeStyle = rgba(style.core, 0.90 * atten);
  ctx.lineWidth = 1.1 * Math.max(0.75, targetScale);
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(tx - bx, byTop + brkH); ctx.lineTo(tx - bx, byTop); ctx.lineTo(tx - bx + brkW, byTop);
  ctx.moveTo(tx + bx - brkW, byTop); ctx.lineTo(tx + bx, byTop); ctx.lineTo(tx + bx, byTop + brkH);
  ctx.moveTo(tx - bx, byBot - brkH * 0.75); ctx.lineTo(tx - bx, byBot); ctx.lineTo(tx - bx + brkW, byBot);
  ctx.moveTo(tx + bx - brkW, byBot); ctx.lineTo(tx + bx, byBot); ctx.lineTo(tx + bx, byBot - brkH * 0.75);
  ctx.stroke();

  // 5. Incandescent Optical Laser Impact Hotspot on Wet Street
  stampGlow(ctx, tx, ty, 6.2 * targetScale, 3.6 * targetScale, style.core, 0.85 * atten, 'lighter');
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(tx, ty, 1.5 * targetScale, 1.5 * targetScale * squash, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// =========================================================================
// 7. MILITECH / ARASAKA-GRADE OPEN-FRAME HYDRAULIC AUTOMATED SENTRY TURRETS
// =========================================================================
function drawOpenHydraulicTripod(ctx, pal, lighting, rank, time, reduced, flash) {
  // Wet-steel elemental glow + vertical specular reflection streak beneath sentry tripod
  const glowR = 17.5 + rank * 0.7;
  stampGlow(ctx, 0, -0.5, glowR, glowR * 0.44, pal.primary, 0.22 + flash * 0.26, 'lighter');
  drawWetStreak(ctx, 0, 1.0, 9.2, 9.6, pal.primary, 0.22 + flash * 0.24, time, reduced);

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

  // Rear center stabilizer leg (adds unmistakable 3D tripod depth!)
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

  // 4 Open-Frame Splayed Hydraulic Recoil Legs (visible space between legs — NO solid cone skirt!)
  const legs = [
    { fx: -14.2, fy: -2.4, kx: -9.4, ky: -7.8, ox: -5.4, oy: -11.6, front: false },
    { fx: 14.2, fy: -2.4, kx: 9.4, ky: -7.8, ox: 5.4, oy: -11.6, front: false },
    { fx: -10.6, fy: 2.0, kx: -7.4, ky: -5.2, ox: -4.4, oy: -10.4, front: true },
    { fx: 10.6, fy: 2.0, kx: 7.4, ky: -5.2, ox: 4.4, oy: -10.4, front: true },
  ];
  for (let i = 0; i < legs.length; i += 1) {
    const l = legs[i];
    const dir = l.fx < 0 ? -1 : 1;

    // Upper armored hydraulic cylinder arm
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

    // Exposed brushed-chrome hydraulic shock absorber piston rod down to deck clamp
    ctx.strokeStyle = l.front ? '#b4cce0' : '#768ea4';
    ctx.lineWidth = l.front ? 1.45 : 1.15;
    ctx.beginPath();
    ctx.moveTo(l.kx, l.ky);
    ctx.lineTo(l.fx, l.fy);
    ctx.stroke();

    // Articulated knee knuckle bolt
    ctx.fillStyle = '#4e6378';
    ctx.beginPath();
    ctx.arc(l.kx, l.ky, l.front ? 1.65 : 1.3, 0, Math.PI * 2);
    ctx.fill();

    // Heavy bolted magnetic deck clamp footpad
    ctx.fillStyle = '#111822';
    rRect(ctx, l.fx - 2.5, l.fy - 1.0, 5.0, 2.2, 0.6);
    ctx.fill();
    ctx.fillStyle = rgba(lighting.rimColor, l.front ? 0.65 : 0.40);
    ctx.fillRect(l.fx - 1.5, l.fy - 0.8, 3.0, 0.5);

    // Subtle rim light on outer leg face
    if (l.front) {
      ctx.strokeStyle = rgba(lighting.rimColor, 0.42);
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.moveTo(l.ox + dir * 0.4, l.oy - 0.5);
      ctx.lineTo(l.kx + dir * 0.5, l.ky - 0.4);
      ctx.stroke();
    }
  }

  // Compact Mechanical Azimuth Gimbal Hub & Swivel Bearing (`y = -14.2 .. -8.8`)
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

  // Horizontal brushed specular lip & rotating azimuth LED bearing ring
  const pulse = reduced ? 0.88 : 0.74 + 0.26 * Math.sin(time * 4.4);
  ctx.fillStyle = '#121b26';
  ctx.beginPath();
  ctx.ellipse(0, -13.8, 7.8, 2.7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba(pal.primary, 0.82 * pulse);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.ellipse(0, -13.8, 7.2, 2.4, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Minimal precision rank chevrons on compact gimbal faceplate (rank 1..4)
  const pips = clamp(Math.round(rank), 1, 4);
  const startX = -((pips - 1) * 2.8) * 0.5;
  for (let i = 0; i < pips; i += 1) {
    ctx.fillStyle = pal.bright;
    rRect(ctx, startX + i * 2.8 - 0.85, -11.4, 1.7, 1.5, 0.35);
    ctx.fill();
  }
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
