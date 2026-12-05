/**
 * Fencefall — Pseudo-3D Elevated-Rampart Cyberpunk 2077 × GTA 6
 * Hero Gunner, 3D Laser Designator & Automated Rampart Turrets Renderer.
 *
 * Coordinate Convention (synced with `camera3d.js` & `renderer.js`):
 * - Hero stands high on the elevated city fortress rampart (`anchorY ≈ 592`, `scale ≈ 1.18`),
 *   rendered from an elevated rear-3/4 tactical gunner perspective aiming downward over the
 *   parapet (`parapetTopY = 504..534`) into the neon-lit boulevard below.
 * - Weapon pivot in Hero local unscaled space: `(0, -34)`.
 * - Barrel muzzle tip in Hero local unscaled space: `28 - recoil * 4.5` along `aimAngle`,
 *   matching `renderer.js` `muzzleSx / muzzleSy` to the exact pixel.
 * - `drawManualAim` draws a 3D descending volumetric laser designator onto a perspective-
 *   foreshortened elliptical tactical reticle locked onto the street plane below.
 * - All 6 auxiliary rampart turrets (`bolt`, `fire`, `frost`, `lightning`, `poison`, `support`)
 *   render as 3D-shaded cyberpunk automated wall turrets with biome-matched rim lighting.
 *
 * Preserves `defenderSize`, `drawDefender`, `drawManualAim` exports and `!isRichCtx` fallback.
 */
import { clamp } from '../shared.js';
import { projectPoint, rgba, lerpColor } from './camera3d.js';

const HERO_W = 50;
const HERO_H = 54;
const GUN_PIVOT_X = 0;
const GUN_PIVOT_Y = -34;
const MUZZLE_BASE_REACH = 28;
const MUZZLE_RECOIL_SHIFT = 4.5;

const ELEMENT_VISUALS = Object.freeze({
  physical: {
    flash: '#ffb848',
    core: '#fff8dc',
    deep: '#b85c14',
    laser: '#ffd966',
    coil: '#f5c75a',
    shell: '#e8b954',
    accent: '#ffcf5c',
    rim: '#ffbe55',
  },
  fire: {
    flash: '#ff5e1f',
    core: '#fff0be',
    deep: '#9e1c0a',
    laser: '#ff6e2e',
    coil: '#ff6a22',
    shell: '#ff8a3c',
    accent: '#ff7d30',
    rim: '#ff6b28',
  },
  ice: {
    flash: '#5ceeff',
    core: '#f4feff',
    deep: '#12648c',
    laser: '#72f0ff',
    coil: '#6cecff',
    shell: '#b4f4ff',
    accent: '#82f2ff',
    rim: '#58e8ff',
  },
  electric: {
    flash: '#4ce2ff',
    core: '#fffbe0',
    deep: '#1b50a8',
    laser: '#60e6ff',
    coil: '#ffe84a',
    shell: '#ffe962',
    accent: '#ffe852',
    rim: '#5ee8ff',
  },
  wind: {
    flash: '#4ee8a8',
    core: '#ecfff7',
    deep: '#126c4c',
    laser: '#68f2bc',
    coil: '#56e8ac',
    shell: '#9cf6d2',
    accent: '#68f0b8',
    rim: '#52eab0',
  },
  energy: {
    flash: '#d262ff',
    core: '#fdf0ff',
    deep: '#5b168c',
    laser: '#dc7cff',
    coil: '#cf64ff',
    shell: '#e6a0ff',
    accent: '#dc78ff',
    rim: '#d468ff',
  },
});

const TURRET_PALETTES = Object.freeze({
  bolt: {
    primary: '#f5cb5c',
    bright: '#fff2b2',
    deep: '#8a5d14',
    chassisTop: '#56697a',
    chassisMid: '#2b3844',
    chassisDark: '#121820',
  },
  fire: {
    primary: '#ff6424',
    bright: '#ffd898',
    deep: '#8e1c0c',
    chassisTop: '#5c4b4a',
    chassisMid: '#302628',
    chassisDark: '#161014',
  },
  frost: {
    primary: '#66eeff',
    bright: '#e8feff',
    deep: '#155c82',
    chassisTop: '#648096',
    chassisMid: '#2e4456',
    chassisDark: '#111d28',
  },
  lightning: {
    primary: '#ffe44a',
    bright: '#fffce0',
    deep: '#24589c',
    secondary: '#4ce8ff',
    chassisTop: '#4e627a',
    chassisMid: '#263448',
    chassisDark: '#101724',
  },
  poison: {
    primary: '#7ef248',
    bright: '#ddffba',
    deep: '#205818',
    chassisTop: '#4b5e50',
    chassisMid: '#253229',
    chassisDark: '#111914',
  },
  support: {
    primary: '#4cf0d4',
    bright: '#d8fff8',
    deep: '#126068',
    secondary: '#ffd468',
    chassisTop: '#5a7280',
    chassisMid: '#2b3e4a',
    chassisDark: '#121d26',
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

export function defenderSize(unit) {
  if (unit && (unit.kind === 'hero' || unit.type === 'hero')) {
    return { width: HERO_W, height: HERO_H };
  }
  return { width: 40, height: 40 };
}

// =========================================================================
// 1. DIEGETIC HOLOGRAPHIC DECK RING, WET-METAL REFLECTION & MAGAZINE ARC
// =========================================================================
function drawDeckHologram(ctx, gun, style, lighting, time, reduced, totalLevels, flash, recoil) {
  const hasGun = Boolean(gun && typeof gun === 'object');
  const maxMag = hasGun && Number.isFinite(gun.maxMag) && gun.maxMag > 0 ? gun.maxMag : 30;
  const mag = hasGun && Number.isFinite(gun.mag) ? clamp(gun.mag, 0, maxMag) : maxMag;
  const reloadTime = hasGun && Number.isFinite(gun.reloadTime) && gun.reloadTime > 0 ? gun.reloadTime : 1.5;
  const reloadTimer = hasGun && Number.isFinite(gun.reloadTimer) && gun.reloadTimer > 0 ? gun.reloadTimer : 0;
  const reloading = reloadTimer > 0;
  const ratio = reloading
    ? clamp(1 - reloadTimer / reloadTime, 0, 1)
    : clamp(mag / maxMag, 0, 1);

  const rx = 25.5;
  const ry = 10.6;
  const cy = -1.5;

  ctx.save();

  // 1a. Wet-metal rampart reflection sheen beneath the Hero's stance
  const reflPulse = reduced ? 0.85 : 0.78 + 0.22 * Math.sin(time * 2.8);
  const reflGrad = ctx.createRadialGradient(-2, cy + 2, 2, -2, cy + 2, rx * 1.18);
  reflGrad.addColorStop(0, rgba(lighting.rimColor, 0.20 * reflPulse + flash * 0.14));
  reflGrad.addColorStop(0.55, rgba(style.flash, 0.10 + recoil * 0.18));
  reflGrad.addColorStop(1, rgba(style.flash, 0));
  ctx.fillStyle = reflGrad;
  ctx.beginPath();
  ctx.ellipse(-2, cy + 2, rx * 1.18, ry * 1.25, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle vertical inverted wet-steel leg/cloak reflection streaks on the deck
  const smearGrad = ctx.createLinearGradient(0, -1, 0, 13);
  smearGrad.addColorStop(0, rgba(lighting.ambientDark, 0.42));
  smearGrad.addColorStop(0.55, rgba(lighting.rimColor, 0.11));
  smearGrad.addColorStop(1, rgba(lighting.ambientDark, 0));
  ctx.fillStyle = smearGrad;
  ctx.beginPath();
  ctx.ellipse(-10, 4.5, 5.2, 6.2, 0, 0, Math.PI * 2);
  ctx.ellipse(6.5, 6.0, 5.0, 5.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // 1b. Outer subtle holographic tactical grid ring projected on deck
  ctx.strokeStyle = rgba(lighting.neonPrimary, 0.22);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.ellipse(0, cy, rx + 3.4, ry + 1.6, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Rotating holo-brackets on the deck plane
  const holoSpin = reduced ? 0.35 : time * 0.55;
  ctx.strokeStyle = rgba(totalLevels >= 6 ? style.accent : lighting.neonPrimary, totalLevels >= 4 ? 0.55 : 0.34);
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 4; i += 1) {
    const a0 = holoSpin + (i * Math.PI) / 2 + 0.18;
    const a1 = a0 + 0.52;
    ctx.beginPath();
    ctx.ellipse(0, cy, rx + 3.4, ry + 1.6, 0, a0, a1);
    ctx.stroke();
  }

  // Cardinal tick notches
  ctx.strokeStyle = rgba(lighting.rimColor, 0.48);
  ctx.lineWidth = 1.0;
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    ctx.beginPath();
    ctx.moveTo(ca * (rx - 2.2), cy + sa * (ry - 1.0));
    ctx.lineTo(ca * (rx + 1.8), cy + sa * (ry + 0.8));
    ctx.stroke();
  }

  // 1c. Live Magazine / Reload Holographic Arc
  if (hasGun) {
    // Dark recessed holo-track
    ctx.strokeStyle = 'rgba(6, 12, 20, 0.72)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    const start = -Math.PI / 2;
    const end = start + Math.PI * 2 * ratio;
    const lowAmmo = !reloading && ratio <= 0.25;
    const pulse = reduced ? 0.92 : 0.74 + 0.26 * Math.sin(time * (reloading ? 11 : 7.5));
    const arcColor = reloading
      ? '#5ceeff'
      : lowAmmo
        ? '#ff4f42'
        : style.flash;

    if (ratio > 0.01) {
      // Soft outer neon bloom along active arc
      ctx.strokeStyle = rgba(arcColor, 0.34 * pulse);
      ctx.lineWidth = 4.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(0, cy, rx, ry, 0, start, end);
      ctx.stroke();

      // Razor-bright inner holo arc
      ctx.strokeStyle = rgba(reloading ? '#bdf9ff' : lowAmmo ? '#ff8b78' : style.core, 0.94 * pulse);
      ctx.lineWidth = reloading ? 2.1 : 1.85;
      ctx.beginPath();
      ctx.ellipse(0, cy, rx, ry, 0, start, end);
      ctx.stroke();

      // Leading holographic cursor node at arc tip
      const tipX = Math.cos(end) * rx;
      const tipY = cy + Math.sin(end) * ry;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sleek holographic RELOAD badge below stance
    if (reloading && typeof ctx.fillText === 'function') {
      const bx = -19;
      const by = 6.2;
      const bw = 38;
      const bh = 9.5;
      ctx.fillStyle = 'rgba(6, 14, 24, 0.88)';
      rRect(ctx, bx, by, bw, bh, 3.2);
      ctx.fill();
      ctx.strokeStyle = rgba('#5ceeff', 0.85 * pulse);
      ctx.lineWidth = 0.95;
      ctx.stroke();
      // Progress fill bar inside badge
      ctx.fillStyle = rgba('#38e8ff', 0.28);
      rRect(ctx, bx + 1.2, by + 1.2, Math.max(0, (bw - 2.4) * ratio), bh - 2.4, 2.2);
      ctx.fill();

      ctx.fillStyle = '#d4fcff';
      ctx.font = '800 6.5px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('RELOAD', 0, by + bh * 0.52);
    }
  }

  // 1d. Elite Commander Overdrive Floor Halo
  if (totalLevels >= 4) {
    const auraA = reduced ? 0.22 : 0.16 + 0.10 * Math.sin(time * 4.2);
    ctx.strokeStyle = rgba(style.accent, auraA);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, cy, rx - 3.6, ry - 1.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 1e. Deep Grounded Contact Ambient Occlusion Shadow beneath stance
  const aoGrad = ctx.createRadialGradient(-2, -1.5, 2, -2, -1.5, 19);
  aoGrad.addColorStop(0, 'rgba(3, 5, 10, 0.78)');
  aoGrad.addColorStop(0.65, 'rgba(3, 5, 10, 0.45)');
  aoGrad.addColorStop(1, 'rgba(3, 5, 10, 0)');
  ctx.fillStyle = aoGrad;
  ctx.beginPath();
  ctx.ellipse(-2, -1.5, 19, 7.6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// =========================================================================
// 2. HERO BODY PARTS (REAR-3/4 ELEVATED CYBERPUNK EXOSUIT)
// =========================================================================
function drawTrenchCoat(ctx, torsoX, bob, kickX, kickY, time, reduced, style, lighting, eliteTrim) {
  const w1 = reduced ? 0 : Math.sin(time * 4.8) * 2.4;
  const w2 = reduced ? 0 : Math.cos(time * 6.3 + 0.9) * 1.8;
  const w3 = reduced ? 0 : Math.sin(time * 8.1 + 1.6) * 1.1;

  ctx.save();
  ctx.translate(torsoX + kickX * 0.45, bob * 0.65 + kickY * 0.4);

  // Subtle dark underside shadow of coat tail hovering above the deck
  const underGrad = ctx.createLinearGradient(-12, -21, -14 + w1, -2);
  underGrad.addColorStop(0, '#120810');
  underGrad.addColorStop(0.55, eliteTrim ? '#6b182a' : '#4a1220');
  underGrad.addColorStop(1, rgba(lighting.neonSecondary, 0.55));
  ctx.fillStyle = underGrad;
  ctx.beginPath();
  ctx.moveTo(-6.8, -20.5);
  ctx.quadraticCurveTo(-12.5 + w1 * 0.45, -12.5, -14.8 + w1, -3.5 + w2 * 0.35);
  ctx.lineTo(-9.2 + w2 * 0.6, -2.5 + w3 * 0.25);
  ctx.quadraticCurveTo(-6.2, -10.5, -2.4, -19.5);
  ctx.closePath();
  ctx.fill();

  // Tailored left coattail (weathered matte charcoal/obsidian mercenary runner coat)
  const leftCoat = ctx.createLinearGradient(-13, -22, -2, -3);
  leftCoat.addColorStop(0, lerpColor('#2d3746', lighting.rimColor, 0.08));
  leftCoat.addColorStop(0.45, '#19202b');
  leftCoat.addColorStop(1, '#0c1018');
  ctx.fillStyle = leftCoat;
  ctx.beginPath();
  ctx.moveTo(-7.6, -21.5);
  ctx.quadraticCurveTo(-11.8 + w1 * 0.38, -13.5, -13.8 + w1 * 0.85, -4.4 + w2 * 0.3);
  ctx.lineTo(-4.8 + w2 * 0.48, -3.2 + w3 * 0.25);
  ctx.quadraticCurveTo(-2.6, -11.0, -1.2, -20.5);
  ctx.closePath();
  ctx.fill();

  // Subtle cloth fold crease highlight on left tail
  ctx.strokeStyle = 'rgba(130, 165, 195, 0.22)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-4.8, -20.0);
  ctx.quadraticCurveTo(-7.2 + w1 * 0.35, -12.0, -8.5 + w2 * 0.55, -4.2);
  ctx.stroke();

  // Tailored right split coattail (shorter sleek drape over braced right leg)
  const rightCoat = ctx.createLinearGradient(0, -21, 9, -4);
  rightCoat.addColorStop(0, lerpColor('#293342', lighting.keyLight, 0.07));
  rightCoat.addColorStop(0.55, '#161c26');
  rightCoat.addColorStop(1, '#0b0f17');
  ctx.fillStyle = rightCoat;
  ctx.beginPath();
  ctx.moveTo(0.8, -20.8);
  ctx.quadraticCurveTo(3.0 + w2 * 0.22, -12.0, 2.6 + w2 * 0.45, -4.2 + w3 * 0.2);
  ctx.lineTo(9.0 + w1 * 0.35, -5.8 + w2 * 0.22);
  ctx.quadraticCurveTo(8.8 + w1 * 0.18, -13.0, 7.2, -21.2);
  ctx.closePath();
  ctx.fill();

  // Razor-fine atmospheric skyline rim catch on outer wind-swept coat edge
  ctx.strokeStyle = rgba(lighting.rimColor, 0.42);
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(-7.6, -21.2);
  ctx.quadraticCurveTo(-11.8 + w1 * 0.38, -13.5, -13.8 + w1 * 0.85, -4.4 + w2 * 0.3);
  ctx.stroke();

  // Subtle crimson/gold tactical trim line at coat hem
  ctx.strokeStyle = rgba(eliteTrim ? style.accent : '#d83a58', 0.62);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-13.2 + w1 * 0.82, -4.8 + w2 * 0.3);
  ctx.lineTo(-5.2 + w2 * 0.48, -3.7 + w3 * 0.25);
  ctx.moveTo(3.0 + w2 * 0.44, -4.8 + w3 * 0.2);
  ctx.lineTo(8.6 + w1 * 0.34, -6.2 + w2 * 0.22);
  ctx.stroke();

  ctx.restore();
}

function drawTacticalBoots(ctx, lighting, style, eliteTrim) {
  // Grounded rear-3/4 combat stance: left boot planted forward-left, right boot braced back-right
  const legs = [
    { fx: -10.5, fy: -3.2, hx: -7.2, hy: -18.2, side: -1 },
    { fx: 5.4, fy: 0.8, hx: 2.2, hy: -17.6, side: 1 },
  ];
  const steelHi = lerpColor('#5a7086', lighting.keyLight, 0.16);
  const steelMid = lerpColor('#263344', lighting.rimColor, 0.08);

  for (let i = 0; i < legs.length; i += 1) {
    const leg = legs[i];
    const kx = leg.hx * 0.52 + leg.fx * 0.48 + leg.side * 0.8;
    const ky = leg.hy * 0.5 + leg.fy * 0.5 - 2.2;
    ctx.save();

    // Tight contact AO shadow directly under boot sole
    ctx.fillStyle = 'rgba(2, 4, 9, 0.86)';
    ctx.beginPath();
    ctx.ellipse(leg.fx + leg.side * 0.6, leg.fy + 0.6, 5.4, 2.2, leg.side * 0.14, 0, Math.PI * 2);
    ctx.fill();

    // Sculpted upper thigh exo-armor tapering toward articulated knee
    const thighGrad = ctx.createLinearGradient(leg.hx - 3.5, leg.hy, kx + 3.5, ky);
    thighGrad.addColorStop(0, lerpColor('#3f5064', lighting.rimColor, 0.10));
    thighGrad.addColorStop(0.55, '#1e2734');
    thighGrad.addColorStop(1, '#0f151e');
    ctx.fillStyle = thighGrad;
    tracePoly(ctx, [
      [leg.hx - 3.6, leg.hy],
      [leg.hx + 3.5, leg.hy],
      [kx + 3.1, ky + 1.2],
      [kx - 3.1, ky + 1.2],
    ]);
    ctx.fill();

    // Dark carbon flexible knee joint + articulated knee-guard shell
    ctx.fillStyle = '#0c1118';
    ctx.beginPath();
    ctx.ellipse(kx, ky + 0.6, 3.0, 2.0, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = eliteTrim ? '#cca24c' : lerpColor('#586f84', lighting.keyLight, 0.15);
    tracePoly(ctx, [
      [kx - 2.8, ky - 1.4],
      [kx + 2.8, ky - 1.4],
      [kx + 2.2, ky + 1.8],
      [kx - 2.2, ky + 1.8],
    ]);
    ctx.fill();

    // Beveled lower titanium greave + mag-lock armored combat boot
    const bootGrad = ctx.createLinearGradient(leg.fx - 4, ky + 1, leg.fx + 4, leg.fy + 0.5);
    bootGrad.addColorStop(0, steelHi);
    bootGrad.addColorStop(0.45, steelMid);
    bootGrad.addColorStop(1, '#0d131c');
    ctx.fillStyle = bootGrad;
    tracePoly(ctx, [
      [kx - 3.0, ky + 1.4],
      [kx + 3.0, ky + 1.4],
      [leg.fx + 3.8, leg.fy - 2.0],
      [leg.fx + (leg.side > 0 ? 5.0 : 3.2), leg.fy + 0.3],
      [leg.fx - (leg.side < 0 ? 4.8 : 3.4), leg.fy + 0.3],
      [leg.fx - 3.8, leg.fy - 2.4],
    ]);
    ctx.fill();

    // Heavy armored sole + recessed heel stabilizer
    ctx.fillStyle = '#080c12';
    rRect(ctx, leg.fx - 4.2, leg.fy - 1.6, 8.4, 2.1, 0.9);
    ctx.fill();

    // Subtle ankle servo LED
    ctx.fillStyle = eliteTrim ? style.accent : lighting.neonPrimary;
    rRect(ctx, leg.fx - 1.6, leg.fy - 3.8, 3.2, 1.15, 0.5);
    ctx.fill();

    // Crisp rim light along outer leg/greave contour
    ctx.strokeStyle = rgba(lighting.rimColor, 0.52);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    if (leg.side < 0) {
      ctx.moveTo(leg.hx - 3.4, leg.hy + 1);
      ctx.lineTo(kx - 2.9, ky + 1.4);
      ctx.lineTo(leg.fx - 3.8, leg.fy - 1.6);
    } else {
      ctx.moveTo(leg.hx + 3.3, leg.hy + 1);
      ctx.lineTo(kx + 2.9, ky + 1.4);
      ctx.lineTo(leg.fx + 3.8, leg.fy - 1.6);
    }
    ctx.stroke();

    ctx.restore();
  }
}

function drawExosuitTorso(ctx, torsoX, torsoY, aimCos, style, lighting, time, reduced, eliteTrim) {
  const plateTop = lerpColor('#5c768e', lighting.keyLight, 0.16);
  const plateMid = lerpColor('#243242', lighting.rimColor, 0.08);

  ctx.save();
  ctx.translate(torsoX, torsoY);

  // Broad athletic V-tapered armored torso chassis (rear-3/4 view)
  const backGrad = ctx.createLinearGradient(-12, -13, 12, 8);
  backGrad.addColorStop(0, plateTop);
  backGrad.addColorStop(0.38, plateMid);
  backGrad.addColorStop(0.78, '#141b25');
  backGrad.addColorStop(1, '#0b0f16');
  ctx.fillStyle = backGrad;
  tracePoly(ctx, [
    [-11.8, -13.0],
    [11.8, -13.0],
    [9.8, -2.4],
    [7.4, 6.8],
    [-7.4, 6.8],
    [-9.8, -2.4],
  ]);
  ctx.fill();

  // Layered matte carbon-fiber scapulae dorsal armor wings
  for (const side of [-1, 1]) {
    const plateGrad = ctx.createLinearGradient(side * 2, -12.4, side * 11, 2);
    plateGrad.addColorStop(0, side < 0 ? lerpColor('#637e96', lighting.rimColor, 0.14) : plateTop);
    plateGrad.addColorStop(0.55, '#243140');
    plateGrad.addColorStop(1, '#111822');
    ctx.fillStyle = plateGrad;
    tracePoly(ctx, [
      [side * 2.5, -12.0],
      [side * 10.6, -11.2],
      [side * 9.0, -1.8],
      [side * 3.0, 1.2],
    ]);
    ctx.fill();

    // Subtle secondary carbon panel seam line
    ctx.strokeStyle = 'rgba(8, 12, 18, 0.65)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(side * 3.2, -6.2);
    ctx.lineTo(side * 9.4, -5.8);
    ctx.stroke();

    // Top bevel skyline specular edge
    ctx.strokeStyle = rgba(lighting.keyLight, side < 0 ? 0.48 : 0.40);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(side * 2.6, -11.8);
    ctx.lineTo(side * 10.3, -11.0);
    ctx.stroke();

    // Elite commander inlay accent on upper dorsal plates
    if (eliteTrim) {
      ctx.strokeStyle = rgba(style.accent, 0.82);
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      ctx.moveTo(side * 4.2, -9.4);
      ctx.lineTo(side * 8.4, -8.8);
      ctx.lineTo(side * 7.5, -4.2);
      ctx.stroke();
    }
  }

  // Tactical Utility Belt & Armored Lumbar Pouches
  const beltGrad = ctx.createLinearGradient(-9, 3.0, 9, 7.6);
  beltGrad.addColorStop(0, '#323c48');
  beltGrad.addColorStop(0.5, '#191f28');
  beltGrad.addColorStop(1, '#0c1016');
  ctx.fillStyle = beltGrad;
  rRect(ctx, -8.4, 3.0, 16.8, 4.1, 1.3);
  ctx.fill();
  ctx.fillStyle = '#3e4d5c';
  rRect(ctx, -7.4, 2.6, 3.4, 4.4, 0.9);
  ctx.fill();
  rRect(ctx, 4.0, 2.6, 3.4, 4.4, 0.9);
  ctx.fill();
  ctx.fillStyle = eliteTrim ? '#f4cc5e' : '#7b92a6';
  rRect(ctx, -2.2, 3.5, 4.4, 2.9, 0.8);
  ctx.fill();

  // Sandevistan-Inspired Glowing Neural Spine & Dorsal Power-Core Pack!
  const spineShift = aimCos * 0.7;
  ctx.fillStyle = '#090e17';
  rRect(ctx, spineShift - 2.6, -12.6, 5.2, 15.2, 1.9);
  ctx.fill();

  const corePulse = reduced ? 0.9 : 0.76 + 0.24 * Math.sin(time * 5.4);
  const coreGlow = ctx.createRadialGradient(spineShift, -6.0, 0.6, spineShift, -6.0, 8.8);
  coreGlow.addColorStop(0, rgba(style.flash, 0.62 * corePulse));
  coreGlow.addColorStop(0.55, rgba(style.flash, 0.18 * corePulse));
  coreGlow.addColorStop(1, rgba(style.flash, 0));
  ctx.fillStyle = coreGlow;
  ctx.beginPath();
  ctx.arc(spineShift, -6.0, 8.8, 0, Math.PI * 2);
  ctx.fill();

  for (let n = 0; n < 5; n += 1) {
    const ny = -10.8 + n * 2.8;
    const nw = n === 1 ? 3.8 : n === 0 || n === 2 ? 3.2 : 2.4;
    const nodeBright = reduced ? 0.92 : 0.70 + 0.30 * Math.sin(time * 6.4 - n * 0.75);
    ctx.fillStyle = '#3b4c5e';
    rRect(ctx, spineShift - nw * 0.62, ny - 0.5, nw * 1.24, 1.85, 0.6);
    ctx.fill();
    ctx.fillStyle = rgba(n === 1 ? style.core : style.flash, nodeBright);
    rRect(ctx, spineShift - nw * 0.45, ny - 0.15, nw * 0.9, 1.15, 0.45);
    ctx.fill();
  }

  // High Armored Cyber-Collar (Samurai/Militech upturned collar with glowing inner LED rim!)
  const collarGrad = ctx.createLinearGradient(-8, -16.6, 8, -11.4);
  collarGrad.addColorStop(0, '#44576b');
  collarGrad.addColorStop(0.5, '#1e2734');
  collarGrad.addColorStop(1, '#10151e');
  ctx.fillStyle = collarGrad;
  tracePoly(ctx, [
    [-8.2, -12.4],
    [-6.9, -16.2],
    [6.9, -16.2],
    [8.2, -12.4],
    [5.6, -11.2],
    [-5.6, -11.2],
  ]);
  ctx.fill();
  ctx.strokeStyle = rgba(eliteTrim ? style.accent : lighting.neonPrimary, 0.88);
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(-6.3, -15.6);
  ctx.lineTo(6.3, -15.6);
  ctx.stroke();

  // Crisp silhouette rim light catching neon skyline
  ctx.strokeStyle = rgba(lighting.rimColor, 0.60);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(-11.6, -12.6);
  ctx.lineTo(-9.7, -2.4);
  ctx.lineTo(-7.4, 6.4);
  ctx.stroke();

  ctx.restore();
}

function drawArmorArm(ctx, sx, sy, ex, ey, hx, hy, lighting, style, eliteTrim) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeStyle = '#111720';
  ctx.lineWidth = 5.0;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.lineTo(hx, hy);
  ctx.stroke();

  const armGrad = ctx.createLinearGradient(sx, sy, hx, hy);
  armGrad.addColorStop(0, lerpColor('#4c6176', lighting.keyLight, 0.14));
  armGrad.addColorStop(0.5, '#2b394a');
  armGrad.addColorStop(1, '#3e5166');
  ctx.strokeStyle = armGrad;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.lineTo(hx, hy);
  ctx.stroke();

  ctx.strokeStyle = rgba(lighting.rimColor, 0.50);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(sx, sy - 1.0);
  ctx.lineTo(ex, ey - 1.0);
  ctx.lineTo(hx, hy - 0.8);
  ctx.stroke();

  ctx.fillStyle = '#586e84';
  ctx.beginPath();
  ctx.arc(ex, ey, 2.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = eliteTrim ? '#cfa54c' : '#324354';
  ctx.beginPath();
  ctx.arc(hx, hy, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba(style.coil, 0.72);
  ctx.lineWidth = 0.8;
  ctx.stroke();

  ctx.restore();
}

function drawShoulderPauldron(ctx, px, py, side, lighting, style, eliteTrim) {
  const metalTop = eliteTrim
    ? lerpColor('#f0d582', lighting.keyLight, 0.18)
    : lerpColor('#86a0b8', lighting.keyLight, 0.18);

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(side * 0.24);

  ctx.fillStyle = 'rgba(4, 7, 13, 0.74)';
  ctx.beginPath();
  ctx.ellipse(0, 1.8, 5.9, 5.0, 0, 0, Math.PI * 2);
  ctx.fill();

  const pGrad = ctx.createLinearGradient(-5, -6, 5, 6);
  pGrad.addColorStop(0, metalTop);
  pGrad.addColorStop(0.38, eliteTrim ? '#967230' : '#415568');
  pGrad.addColorStop(0.8, '#1a2432');
  pGrad.addColorStop(1, '#0c1119');
  ctx.fillStyle = pGrad;
  tracePoly(ctx, [
    [-5.6, -3.1],
    [-1.8, -5.8],
    [3.6, -4.9],
    [5.9, -0.5],
    [4.1, 4.5],
    [-3.1, 4.9],
    [-5.7, 1.4],
  ]);
  ctx.fill();

  const specGrad = ctx.createLinearGradient(-4, -5.2, 3, -1);
  specGrad.addColorStop(0, rgba(lighting.keyLight, 0.60));
  specGrad.addColorStop(1, rgba(lighting.keyLight, 0));
  ctx.fillStyle = specGrad;
  tracePoly(ctx, [
    [-4.6, -2.7],
    [-1.6, -5.1],
    [3.0, -4.3],
    [1.6, -1.1],
    [-3.4, -0.8],
  ]);
  ctx.fill();

  ctx.strokeStyle = rgba(side < 0 ? lighting.rimColor : style.rim, 0.92);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(side < 0 ? -5.4 : 3.4, -3.1);
  ctx.lineTo(side < 0 ? -1.8 : 5.5, side < 0 ? -5.5 : -0.6);
  ctx.lineTo(side < 0 ? 3.0 : 3.9, side < 0 ? -4.5 : 4.1);
  ctx.stroke();

  ctx.fillStyle = style.flash;
  rRect(ctx, -2.1, 0.4, 4.2, 1.25, 0.55);
  ctx.fill();

  ctx.restore();
}

function drawCyberHelmet(ctx, hx, hy, aimCos, aimSin, lighting, style, time, reduced, eliteTrim) {
  const crownHi = lerpColor('#96b2cc', lighting.keyLight, 0.16);
  const shellMid = lerpColor('#475f78', lighting.rimColor, 0.08);

  ctx.save();
  ctx.translate(hx, hy);

  // Neck AO shadow under helmet base
  ctx.fillStyle = 'rgba(4, 7, 12, 0.70)';
  ctx.beginPath();
  ctx.ellipse(0, 5.4, 5.6, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sculpted angular MaxTac/Militech tactical helmet shell (chamfered rear-3/4 silhouette)
  const helmGrad = ctx.createRadialGradient(-2.4 + aimCos * 1.4, -3.8, 0.9, 0, 0, 9.2);
  helmGrad.addColorStop(0, crownHi);
  helmGrad.addColorStop(0.36, shellMid);
  helmGrad.addColorStop(0.74, '#1d2938');
  helmGrad.addColorStop(1, '#0b1019');
  ctx.fillStyle = helmGrad;
  tracePoly(ctx, [
    [-4.6, -6.4],
    [0, -7.6],
    [4.6, -6.4],
    [7.2, -1.8],
    [6.6, 3.6],
    [3.8, 6.4],
    [-3.8, 6.4],
    [-6.6, 3.6],
    [-7.2, -1.8],
  ]);
  ctx.fill();

  // Top-forward skyline key-light rim on crown (looking over parapet into neon city!)
  ctx.strokeStyle = rgba(lighting.keyLight, 0.78);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(-5.8, -4.4);
  ctx.lineTo(-4.4, -6.2);
  ctx.lineTo(0, -7.3);
  ctx.lineTo(4.4, -6.2);
  ctx.lineTo(5.8, -4.4);
  ctx.stroke();

  // Sculpted dorsal/occipital titanium crest plate running front-to-back
  const crestX = aimCos * 1.2;
  const crestGrad = ctx.createLinearGradient(crestX, -7.4, crestX, 5.8);
  crestGrad.addColorStop(0, eliteTrim ? '#fce28e' : '#a4c0d8');
  crestGrad.addColorStop(0.45, eliteTrim ? '#c48f32' : '#4d657c');
  crestGrad.addColorStop(1, '#192330');
  ctx.fillStyle = crestGrad;
  tracePoly(ctx, [
    [crestX - 1.7, -7.3],
    [crestX + 1.7, -7.3],
    [crestX + 2.3, 0.8],
    [crestX + 1.4, 5.8],
    [crestX - 1.4, 5.8],
    [crestX - 2.3, 0.8],
  ]);
  ctx.fill();

  // Rear occipital tactical cooling slits + neural link socket LED
  ctx.fillStyle = '#090e16';
  rRect(ctx, crestX - 1.2, 1.0, 2.4, 1.1, 0.45);
  ctx.fill();
  rRect(ctx, crestX - 1.0, 2.9, 2.0, 1.0, 0.45);
  ctx.fill();
  ctx.fillStyle = style.flash;
  ctx.fillRect(crestX - 0.8, 1.25, 1.6, 0.6);

  // Wrap-around Reflective Holographic Visor Edge peeking brightly around both forward cheeks!
  const visorGlow = reduced ? 0.92 : 0.82 + 0.18 * Math.sin(time * 4.5);
  for (const side of [-1, 1]) {
    const visibleFactor = clamp(0.68 + side * aimCos * 0.42, 0.30, 1.0);
    const vx = side * 6.5;
    const vy = -1.6 + aimSin * 0.6;
    ctx.strokeStyle = rgba('#4cf2ff', 0.92 * visibleFactor * visorGlow);
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(vx * 0.84, vy - 2.6);
    ctx.quadraticCurveTo(vx * 1.12, vy, vx * 0.90, vy + 2.4);
    ctx.stroke();

    ctx.strokeStyle = rgba('#ffffff', 0.78 * visibleFactor);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(vx * 0.92, vy - 1.8);
    ctx.lineTo(vx * 1.02, vy - 0.1);
    ctx.stroke();
  }

  // Forward brow holo-visor rim glint
  const browX = aimCos * 2.0;
  ctx.strokeStyle = rgba('#62f6ff', 0.84 * visorGlow);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(browX - 3.8, -5.2);
  ctx.quadraticCurveTo(browX, -6.5, browX + 3.8, -5.2);
  ctx.stroke();

  // Left ear-mounted cybernetic comms unit + micro telemetry antenna
  const earX = -7.0;
  ctx.fillStyle = '#253344';
  rRect(ctx, earX - 1.1, -2.0, 2.2, 4.4, 0.85);
  ctx.fill();
  ctx.strokeStyle = '#849eb5';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(earX - 0.1, -2.0);
  ctx.lineTo(earX - 1.3, -8.2);
  ctx.stroke();
  const blink = reduced ? 0.9 : (Math.sin(time * 5.2) > 0.15 ? 1 : 0.28);
  ctx.fillStyle = rgba(lighting.neonSecondary, blink);
  ctx.beginPath();
  ctx.arc(earX - 1.3, -8.4, 1.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// =========================================================================
// 3. HEAVY MODULAR CYBERPUNK RAILGUN + VOLUMETRIC MUZZLE FLASH + SHELLS
// =========================================================================
function drawVolumetricMuzzleFlash(ctx, mx, my, recoil, flash, element, style, time, reduced) {
  const intensity = Math.max(recoil, flash * 0.85);
  if (intensity < 0.14) return;
  const radius = 6.2 + intensity * 7.6;

  ctx.save();
  ctx.translate(mx, my);

  // 1. Wide atmospheric volumetric bloom halo
  const bloom = ctx.createRadialGradient(2, 0, 0.8, 2, 0, radius * 2.15);
  bloom.addColorStop(0, rgba('#ffffff', Math.min(1, 0.88 * intensity)));
  bloom.addColorStop(0.24, rgba(style.flash, 0.68 * intensity));
  bloom.addColorStop(0.58, rgba(style.deep, 0.22 * intensity));
  bloom.addColorStop(1, rgba(style.flash, 0));
  ctx.fillStyle = bloom;
  ctx.beginPath();
  ctx.arc(2, 0, radius * 2.15, 0, Math.PI * 2);
  ctx.fill();

  // 2. Twin supersonic muzzle-brake side gas jets (sharp military railgun vent flash!)
  const ventLen = radius * 0.95;
  for (const side of [-1, 1]) {
    const vGrad = ctx.createLinearGradient(0, 0, -2.5, side * ventLen);
    vGrad.addColorStop(0, '#ffffff');
    vGrad.addColorStop(0.42, rgba(style.flash, 0.88));
    vGrad.addColorStop(1, rgba(style.flash, 0));
    ctx.fillStyle = vGrad;
    tracePoly(ctx, [
      [-1.4, side * 1.3],
      [1.4, side * 1.6],
      [-2.2, side * ventLen],
      [-4.2, side * ventLen * 0.68],
    ]);
    ctx.fill();
  }

  // 3. Forward supersonic plasma/shock lance
  const coneLen = radius * 1.65;
  const coneGrad = ctx.createLinearGradient(-1, 0, coneLen, 0);
  coneGrad.addColorStop(0, '#ffffff');
  coneGrad.addColorStop(0.32, style.core);
  coneGrad.addColorStop(0.70, rgba(style.flash, 0.82));
  coneGrad.addColorStop(1, rgba(style.flash, 0));
  ctx.fillStyle = coneGrad;
  ctx.beginPath();
  ctx.moveTo(-1, -radius * 0.26);
  ctx.quadraticCurveTo(coneLen * 0.42, -radius * 0.38, coneLen, 0);
  ctx.quadraticCurveTo(coneLen * 0.42, radius * 0.38, -1, radius * 0.26);
  ctx.closePath();
  ctx.fill();

  // 4. Elemental signature flare
  if (element === 'electric') {
    const jag = reduced ? 0 : Math.sin(time * 90) * 1.4;
    ctx.strokeStyle = '#ffe954';
    ctx.lineWidth = 1.25;
    for (const k of [-1, 0, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(radius * 0.58, k * radius * 0.36 + jag * 0.45);
      ctx.lineTo(radius * 1.18, k * radius * 0.20 - jag * 0.7);
      ctx.lineTo(radius * 1.58, k * radius * 0.32);
      ctx.stroke();
    }
  } else if (element === 'ice') {
    ctx.fillStyle = 'rgba(216, 253, 255, 0.94)';
    tracePoly(ctx, [
      [radius * 1.45, 0],
      [radius * 0.32, -radius * 0.42],
      [-1.5, 0],
      [radius * 0.32, radius * 0.42],
    ]);
    ctx.fill();
  } else if (element === 'fire') {
    ctx.fillStyle = 'rgba(255, 92, 24, 0.74)';
    ctx.beginPath();
    ctx.moveTo(-1, -radius * 0.44);
    ctx.quadraticCurveTo(radius * 0.85, -radius * 0.50, radius * 1.78, 0);
    ctx.quadraticCurveTo(radius * 0.85, radius * 0.50, -1, radius * 0.44);
    ctx.closePath();
    ctx.fill();
  }

  // 5. Incandescent white-hot inner shock diamond
  ctx.fillStyle = '#ffffff';
  tracePoly(ctx, [
    [radius * 0.92, 0],
    [radius * 0.20, -radius * 0.20],
    [-1.2, 0],
    [radius * 0.20, radius * 0.20],
  ]);
  ctx.fill();

  // 6. Kinetic forward hot spark streaks streaming off the muzzle blast
  if (!reduced) {
    ctx.strokeStyle = rgba(style.core, 0.88 * intensity);
    ctx.lineWidth = 0.95;
    ctx.lineCap = 'round';
    const phase = (time * 24) % 1;
    for (let s = 0; s < 4; s += 1) {
      const ang = (s - 1.5) * 0.26 + Math.sin(time * 40 + s * 2.1) * 0.08;
      const d0 = radius * (0.65 + ((s * 0.23 + phase) % 0.65));
      const d1 = d0 + 4.2 + intensity * 3.0;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * d0, Math.sin(ang) * d0);
      ctx.lineTo(Math.cos(ang) * d1, Math.sin(ang) * d1);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawEjectedShells(ctx, recoilShift, recoil, style, time, reduced) {
  if (reduced || recoil < 0.06) return;
  const prog = clamp(1 - recoil, 0, 1);
  const spinBase = (Math.floor(time * 18) % 7) * 0.45;
  for (let i = 0; i < 2; i += 1) {
    const p = clamp(prog + i * 0.26, 0, 1);
    if (p <= 0.02 || p >= 0.98) continue;
    const sx = recoilShift + 4.5 - p * 4.8;
    const sy = 5.4 + p * 14.0 + p * p * 3.2;
    const alpha = clamp((1 - p) * 1.35, 0, 1);
    // Faint motion streak trail behind spinning shell casing
    ctx.strokeStyle = rgba(style.shell, alpha * 0.42);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(sx + 1.4, sy - 3.6);
    ctx.lineTo(sx, sy);
    ctx.stroke();

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(spinBase + p * 7.2 + i * 1.8);
    ctx.fillStyle = rgba(style.shell, alpha);
    rRect(ctx, -1.9, -0.8, 3.8, 1.6, 0.45);
    ctx.fill();
    ctx.fillStyle = rgba('#ffffff', alpha * 0.78);
    ctx.fillRect(-1.1, -0.5, 1.9, 0.5);
    ctx.restore();
  }
}

function drawCyberRailgunBody(ctx, aimAngle, recoil, element, style, lighting, time, reduced, weaponOpts) {
  const { hasMulti, hasFire, hasFrost, hasArc, dmgAmp, totalLevels, eliteTrim } = weaponOpts;
  const recoilShift = -recoil * MUZZLE_RECOIL_SHIFT;
  const muzzleLocalX = MUZZLE_BASE_REACH + recoilShift; // EXACT match: 28 - recoil * 4.5!
  const gunmetalTop = lerpColor('#96b2ca', lighting.keyLight, 0.16);

  ctx.save();
  ctx.translate(GUN_PIVOT_X, GUN_PIVOT_Y);
  ctx.rotate(aimAngle);

  // 1. Tactical Stock & Shoulder Brace (tucked in front of Hero's shoulder)
  const stockGrad = ctx.createLinearGradient(recoilShift - 9, -3.4, recoilShift - 9, 4.0);
  stockGrad.addColorStop(0, '#465768');
  stockGrad.addColorStop(0.5, '#1f2936');
  stockGrad.addColorStop(1, '#0e131b');
  ctx.fillStyle = stockGrad;
  tracePoly(ctx, [
    [recoilShift - 8.5, -2.8],
    [recoilShift - 2.0, -3.5],
    [recoilShift - 2.0, 3.6],
    [recoilShift - 8.5, 4.0],
  ]);
  ctx.fill();

  // 2. Heavy Modular Carbon & Gunmetal Receiver Chassis
  const recGrad = ctx.createLinearGradient(recoilShift - 3, -5.0, recoilShift - 3, 5.2);
  recGrad.addColorStop(0, gunmetalTop);
  recGrad.addColorStop(0.24, '#4e6478');
  recGrad.addColorStop(0.62, '#222f3e');
  recGrad.addColorStop(1, '#0e141d');
  ctx.fillStyle = recGrad;
  tracePoly(ctx, [
    [recoilShift - 3.6, -4.4],
    [recoilShift + 11.8, -4.8],
    [recoilShift + 13.6, -3.2],
    [recoilShift + 13.6, 3.6],
    [recoilShift + 10.8, 4.7],
    [recoilShift - 3.6, 4.4],
  ]);
  ctx.fill();

  ctx.strokeStyle = rgba(lighting.keyLight, 0.65);
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(recoilShift - 3.0, -4.1);
  ctx.lineTo(recoilShift + 11.4, -4.5);
  ctx.stroke();

  // Glowing side elemental power-cell window inside receiver
  ctx.fillStyle = '#090f18';
  rRect(ctx, recoilShift + 0.2, -2.4, 8.8, 4.8, 1.3);
  ctx.fill();
  const cellPulse = reduced ? 0.92 : 0.78 + 0.22 * Math.sin(time * 7.2);
  const cellGrad = ctx.createLinearGradient(recoilShift + 0.5, -2.0, recoilShift + 8.5, 2.0);
  cellGrad.addColorStop(0, style.core);
  cellGrad.addColorStop(0.45, style.flash);
  cellGrad.addColorStop(1, style.deep);
  ctx.fillStyle = cellGrad;
  ctx.globalAlpha = clamp(cellPulse + recoil * 0.2, 0.68, 1);
  rRect(ctx, recoilShift + 0.9, -1.6, 7.2, 3.2, 0.9);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#141c26';
  for (let b = 0; b < 3; b += 1) {
    ctx.fillRect(recoilShift + 2.2 + b * 2.1, -1.8, 0.8, 3.6);
  }

  // Top-mounted Holographic Reflex Optic Spine
  if (totalLevels >= 2 || dmgAmp > 0) {
    ctx.fillStyle = '#18222e';
    rRect(ctx, recoilShift + 2.2, -1.35, 6.2, 2.7, 0.85);
    ctx.fill();
    ctx.strokeStyle = rgba(style.laser, 0.90);
    ctx.lineWidth = 0.85;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(recoilShift + 6.8, -0.6, 1.05, 1.2);
  }

  // 3. Forward Railgun Shroud & Extended Barrel Assembly (terminates cleanly at muzzleLocalX!)
  const shroudEnd = muzzleLocalX - 3.6;
  const barrelW = hasMulti ? 4.3 : 3.2 + Math.min(0.8, dmgAmp * 0.25);

  if (hasMulti) {
    for (const by of [-3.2, 0.7]) {
      const bGrad = ctx.createLinearGradient(0, by, 0, by + 2.5);
      bGrad.addColorStop(0, gunmetalTop);
      bGrad.addColorStop(0.45, '#465b6e');
      bGrad.addColorStop(1, '#16202c');
      ctx.fillStyle = bGrad;
      rRect(ctx, recoilShift + 10.6, by, Math.max(8, shroudEnd - (recoilShift + 9.6)), 2.5, 0.85);
      ctx.fill();
    }
    ctx.fillStyle = style.flash;
    ctx.fillRect(recoilShift + 11.6, -0.65, Math.max(6, shroudEnd - (recoilShift + 11.3)), 1.3);
    ctx.fillStyle = style.core;
    ctx.fillRect(recoilShift + 12.6, -0.3, Math.max(4, shroudEnd - (recoilShift + 12.3)), 0.6);
  } else {
    const bGrad = ctx.createLinearGradient(0, -barrelW, 0, barrelW);
    bGrad.addColorStop(0, gunmetalTop);
    bGrad.addColorStop(0.28, '#4e657a');
    bGrad.addColorStop(0.7, '#1d2936');
    bGrad.addColorStop(1, '#0d131c');
    ctx.fillStyle = bGrad;
    rRect(ctx, recoilShift + 10.2, -barrelW, Math.max(9, shroudEnd - (recoilShift + 9.2)), barrelW * 2, 1.2);
    ctx.fill();

    ctx.fillStyle = rgba(style.flash, 0.92);
    ctx.fillRect(recoilShift + 11.2, -1.0, Math.max(6, shroudEnd - (recoilShift + 11.0)), 2.0);
    ctx.fillStyle = style.core;
    ctx.fillRect(recoilShift + 12.2, -0.45, Math.max(4, shroudEnd - (recoilShift + 12.0)), 0.9);
  }

  ctx.fillStyle = eliteTrim ? '#dab052' : '#3b4e60';
  for (let s = 0; s < 3; s += 1) {
    const sx = recoilShift + 13.0 + s * 3.4;
    if (sx < shroudEnd - 1) {
      ctx.fillRect(sx, -barrelW - 0.5, 1.35, (barrelW + 0.5) * 2);
    }
  }

  // 4. Elemental Weapon Attachments (Fire Heat-Vents, Cryo Fins, Tesla Arc Coils)
  if (hasFire) {
    const heatA = reduced ? 0.85 : 0.72 + 0.28 * Math.sin(time * 9) + recoil * 0.25;
    ctx.fillStyle = rgba('#ff5c18', clamp(heatA, 0, 1));
    ctx.fillRect(recoilShift + 12.5, -barrelW - 1.2, 8.8, 1.4);
    ctx.fillRect(recoilShift + 12.5, barrelW - 0.2, 8.8, 1.4);
    ctx.fillStyle = '#ffe896';
    ctx.fillRect(recoilShift + 14.0, -barrelW - 0.85, 5.4, 0.7);
    ctx.fillRect(recoilShift + 14.0, barrelW + 0.15, 5.4, 0.7);
  }
  if (hasFrost) {
    for (const side of [-1, 1]) {
      const fGrad = ctx.createLinearGradient(recoilShift + 13, side * 3, recoilShift + 21, side * 7.2);
      fGrad.addColorStop(0, '#c8fcff');
      fGrad.addColorStop(0.55, '#4ee2ff');
      fGrad.addColorStop(1, '#146288');
      ctx.fillStyle = fGrad;
      tracePoly(ctx, [
        [recoilShift + 12.2, side * (barrelW + 0.2)],
        [recoilShift + 19.6, side * (barrelW + 3.6)],
        [recoilShift + 22.0, side * (barrelW + 0.4)],
      ]);
      ctx.fill();
    }
  }
  if (hasArc) {
    const arcCol = element === 'electric' ? '#ffe852' : '#58f2ff';
    ctx.strokeStyle = arcCol;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(recoilShift + 15.5, -barrelW - 1.5);
    ctx.lineTo(muzzleLocalX - 1.5, -barrelW - 1.5);
    ctx.moveTo(recoilShift + 15.5, barrelW + 1.5);
    ctx.lineTo(muzzleLocalX - 1.5, barrelW + 1.5);
    ctx.stroke();
    if (!reduced && (Math.sin(time * 24) > 0.25 || recoil > 0.15)) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(muzzleLocalX - 3.2, -barrelW - 1.5);
      ctx.lineTo(muzzleLocalX - 1.2, Math.sin(time * 60) * 1.4);
      ctx.lineTo(muzzleLocalX - 3.2, barrelW + 1.5);
      ctx.stroke();
    }
  }

  // 5. Heavy Slotted Cyberpunk Muzzle Brake (tip lands EXACTLY at `muzzleLocalX`!)
  const brakeGrad = ctx.createLinearGradient(0, -4.1, 0, 4.1);
  brakeGrad.addColorStop(0, '#728ca4');
  brakeGrad.addColorStop(0.5, '#2b3846');
  brakeGrad.addColorStop(1, '#101720');
  ctx.fillStyle = brakeGrad;
  tracePoly(ctx, [
    [muzzleLocalX - 4.4, -3.8],
    [muzzleLocalX - 0.6, -3.4],
    [muzzleLocalX, -2.4],
    [muzzleLocalX, 2.4],
    [muzzleLocalX - 0.6, 3.4],
    [muzzleLocalX - 4.4, 3.8],
  ]);
  ctx.fill();

  ctx.fillStyle = rgba(style.flash, clamp(0.45 + recoil * 0.55, 0.45, 1));
  ctx.fillRect(muzzleLocalX - 3.0, -2.5, 1.1, 5.0);
  ctx.fillStyle = rgba(style.core, clamp(0.55 + recoil * 0.45, 0.55, 1));
  ctx.fillRect(muzzleLocalX - 0.8, -1.35, 0.9, 2.7);

  ctx.restore();
}

function drawCyberRailgunFX(ctx, aimAngle, recoil, flash, element, style, time, reduced) {
  const recoilShift = -recoil * MUZZLE_RECOIL_SHIFT;
  const muzzleLocalX = MUZZLE_BASE_REACH + recoilShift;

  ctx.save();
  ctx.translate(GUN_PIVOT_X, GUN_PIVOT_Y);
  ctx.rotate(aimAngle);
  drawEjectedShells(ctx, recoilShift, recoil, style, time, reduced);
  drawVolumetricMuzzleFlash(ctx, muzzleLocalX + 0.5, 0, recoil, flash, element, style, time, reduced);
  ctx.restore();
}

// =========================================================================
// 4. DYNAMIC MUZZLE BOUNCE LIGHT ON PAULDRONS, HELMET & WEAPON
// =========================================================================
function drawMuzzleBounceLight(ctx, leftShoulderX, leftShoulderY, rightShoulderX, rightShoulderY, headX, headY, aimAngle, recoil, flash, style) {
  const power = Math.max(recoil * 0.95, flash * 0.85);
  if (power < 0.06) return;

  ctx.save();

  const mx = GUN_PIVOT_X + Math.cos(aimAngle) * (MUZZLE_BASE_REACH - recoil * MUZZLE_RECOIL_SHIFT);
  const my = GUN_PIVOT_Y + Math.sin(aimAngle) * (MUZZLE_BASE_REACH - recoil * MUZZLE_RECOIL_SHIFT);
  const midX = (mx + headX) * 0.5;
  const midY = (my + headY) * 0.5;

  const wash = ctx.createRadialGradient(mx, my, 2, midX, midY, 34);
  wash.addColorStop(0, rgba(style.core, 0.30 * power));
  wash.addColorStop(0.45, rgba(style.flash, 0.20 * power));
  wash.addColorStop(1, rgba(style.flash, 0));
  ctx.fillStyle = wash;
  ctx.beginPath();
  ctx.arc(midX, midY, 34, 0, Math.PI * 2);
  ctx.fill();

  // Crisp bounce-light specular catch on helmet crown & beveled shoulder pauldrons
  ctx.strokeStyle = rgba(style.core, 0.78 * power);
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(headX - 5.4, headY - 4.4);
  ctx.lineTo(headX - 4.2, headY - 6.2);
  ctx.lineTo(headX, headY - 7.3);
  ctx.lineTo(headX + 4.2, headY - 6.2);
  ctx.lineTo(headX + 5.4, headY - 4.4);
  ctx.stroke();

  ctx.strokeStyle = rgba(style.flash, 0.82 * power);
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(leftShoulderX - 5.0, leftShoulderY - 2.6);
  ctx.quadraticCurveTo(leftShoulderX - 1.2, leftShoulderY - 6.0, leftShoulderX + 3.4, leftShoulderY - 3.6);
  ctx.moveTo(rightShoulderX - 3.4, rightShoulderY - 3.6);
  ctx.quadraticCurveTo(rightShoulderX + 1.2, rightShoulderY - 6.0, rightShoulderX + 5.0, rightShoulderY - 2.6);
  ctx.stroke();

  ctx.restore();
}

// =========================================================================
// 5. MAIN ELEVATED RAMPART HERO COMPOSITOR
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
  const bob = reduced ? 0 : Math.sin(time * 3.1) * 0.85;
  const kickX = -aimCos * recoil * 2.0;
  const kickY = -aimSin * recoil * 1.4;

  // True rear-3/4 elevated rampart firing stance:
  // Boots stay solidly planted on deck while torso & helmet sit behind/beside the weapon
  // so the Hero's armored back & neural spine are closer to camera and the heavy railgun
  // projects boldly FORWARD over the parapet into the street below!
  const leftAmt = clamp(-aimCos, 0, 1);
  const smoothLeft = leftAmt * leftAmt * (3 - 2 * leftAmt);
  const rightAmt = clamp(aimCos, 0, 1);
  const torsoX = -5.4 + rightAmt * 1.0 + smoothLeft * 6.0 + kickX * 0.45;
  const torsoY = -24.2 + bob + kickY * 0.4;
  const headX = torsoX - 1.2 + rightAmt * 0.8 + smoothLeft * 2.8;
  const headY = torsoY - 19.2 + aimSin * 0.65;

  // Exact arm kinematics connecting shoulders forward onto the railgun foregrip & trigger
  const recoilShift = -recoil * MUZZLE_RECOIL_SHIFT;
  const foreDist = 12.2 + recoilShift;
  const gripDist = 1.8 + recoilShift;
  const foreHandX = GUN_PIVOT_X + aimCos * foreDist + aimSin * 2.5;
  const foreHandY = GUN_PIVOT_Y + aimSin * foreDist - aimCos * 2.5;
  const trigHandX = GUN_PIVOT_X + aimCos * gripDist - aimSin * 2.8;
  const trigHandY = GUN_PIVOT_Y + aimSin * gripDist + aimCos * 2.8;

  const leftShoulderX = torsoX - 11.2;
  const leftShoulderY = torsoY - 10.6;
  const rightShoulderX = torsoX + 10.4;
  const rightShoulderY = torsoY - 10.2;

  const leftElbowX = (leftShoulderX + foreHandX) * 0.5 - 3.4;
  const leftElbowY = (leftShoulderY + foreHandY) * 0.5 + 1.6;
  const rightElbowX = (rightShoulderX + trigHandX) * 0.5 + 3.2;
  const rightElbowY = (rightShoulderY + trigHandY) * 0.5 + 1.8;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Pass 1: Holographic Rampart Deck Ring, Live Magazine/Reload Arc, Reflection & Contact AO
  drawDeckHologram(ctx, gun, style, lighting, time, reduced, totalLevels, flash, recoil);

  // Pass 2: Heavy Modular Cyberpunk Railgun Chassis (held IN FRONT of the Hero over the parapet!)
  drawCyberRailgunBody(ctx, aimAngle, recoil, element, style, lighting, time, reduced, {
    hasMulti, hasFire, hasFrost, hasArc, dmgAmp, totalLevels, eliteTrim,
  });

  // Pass 3: Articulated Dual Arms gripping the foregrip & trigger forward of the torso
  drawArmorArm(ctx, leftShoulderX, leftShoulderY, leftElbowX, leftElbowY, foreHandX, foreHandY, lighting, style, eliteTrim);
  drawArmorArm(ctx, rightShoulderX, rightShoulderY, rightElbowX, rightElbowY, trigHandX, trigHandY, lighting, style, eliteTrim);

  // Pass 4: Planted High-Tech Armored Boots & Sculpted Exo-Legs
  drawTacticalBoots(ctx, lighting, style, eliteTrim);

  // Pass 5: Tailored Weathered Cyberpunk Trench-Coat Tail billowing in high-altitude wind
  drawTrenchCoat(ctx, torsoX, bob, kickX, kickY, time, reduced, style, lighting, eliteTrim);

  // Pass 6: Exosuit Carbon/Gunmetal Back Armor, Sandevistan Neural Spine Pack & Cyber-Collar
  drawExosuitTorso(ctx, torsoX, torsoY, aimCos, style, lighting, time, reduced, eliteTrim);

  // Pass 7: Left & Right Beveled Titanium Shoulder Pauldrons
  drawShoulderPauldron(ctx, leftShoulderX, leftShoulderY, -1, lighting, style, eliteTrim);
  drawShoulderPauldron(ctx, rightShoulderX, rightShoulderY, 1, lighting, style, eliteTrim);

  // Pass 8: Rear-3/4 Angular Tactical Helmet with Reflective Holographic Visor Edge
  drawCyberHelmet(ctx, headX, headY, aimCos, aimSin, lighting, style, time, reduced, eliteTrim);

  // Pass 9: Volumetric Muzzle Flash, Kinetic Sparks & Ejected Shell Casings (rendered over silhouette)
  drawCyberRailgunFX(ctx, aimAngle, recoil, flash, element, style, time, reduced);

  // Pass 10: Dynamic Muzzle Bounce Light casting across Pauldrons, Helmet & Chassis
  drawMuzzleBounceLight(
    ctx,
    leftShoulderX,
    leftShoulderY,
    rightShoulderX,
    rightShoulderY,
    headX,
    headY,
    aimAngle,
    recoil,
    flash,
    style
  );

  ctx.restore();
}

// =========================================================================
// 6. 3D DESCENDING CYBERPUNK LASER DESIGNATOR & PERSPECTIVE RETICLE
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
  const squash = 0.38 + 0.20 * targetDepth; // Matches camera3d.js street foreshortening
  const pulse = reduced ? 1 : 1 + Math.sin(time * 8.2) * 0.065;
  const spin = reduced ? 0.2 : time * 1.45;
  const rx = 17.5 * targetScale * pulse;
  const ry = rx * squash;

  const dx = tx - originX;
  const dy = ty - originY;
  const dist = Math.hypot(dx, dy);

  ctx.save();

  // 1. Volumetric 3D Descending Laser Beam Cone (tapering from elevated rampart muzzle down to street!)
  if (dist > 4) {
    const nx = -dy / dist;
    const ny = dx / dist;
    const wStart = 1.6;
    const wEnd = 5.4 * targetScale;

    // Outer atmospheric mist scattering cone
    const coneGrad = ctx.createLinearGradient(originX, originY, tx, ty);
    coneGrad.addColorStop(0, rgba(style.laser, 0.14));
    coneGrad.addColorStop(0.5, rgba(style.laser, 0.22));
    coneGrad.addColorStop(1, rgba(style.laser, 0.36));
    ctx.fillStyle = coneGrad;
    tracePoly(ctx, [
      [originX + nx * wStart, originY + ny * wStart],
      [originX - nx * wStart, originY - ny * wStart],
      [tx - nx * wEnd, ty - ny * wEnd],
      [tx + nx * wEnd, ty + ny * wEnd],
    ]);
    ctx.fill();

    // Mid neon laser bloom
    const glowGrad = ctx.createLinearGradient(originX, originY, tx, ty);
    glowGrad.addColorStop(0, rgba(style.laser, 0.28));
    glowGrad.addColorStop(0.35, rgba(style.laser, 0.52));
    glowGrad.addColorStop(1, rgba(style.laser, 0.92));
    ctx.strokeStyle = glowGrad;
    ctx.lineWidth = 3.2 * Math.max(0.75, targetScale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    // Razor-sharp incandescent laser core
    const coreGrad = ctx.createLinearGradient(originX, originY, tx, ty);
    coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
    coreGrad.addColorStop(0.45, rgba(style.core, 0.85));
    coreGrad.addColorStop(1, '#ffffff');
    ctx.strokeStyle = coreGrad;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    // Animated descending rangefinder laser pulses traveling from barrel down to target
    if (!reduced) {
      for (let i = 0; i < 3; i += 1) {
        const t = (time * 1.35 + i / 3) % 1;
        const t2 = Math.min(1, t + 0.08);
        ctx.strokeStyle = rgba('#ffffff', Math.sin(t * Math.PI) * 0.78);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(originX + dx * t, originY + dy * t);
        ctx.lineTo(originX + dx * t2, originY + dy * t2);
        ctx.stroke();
      }
    }

    // Laser emitter diode glint at muzzle origin
    const emitGlow = ctx.createRadialGradient(originX, originY, 0.5, originX, originY, 5.5);
    emitGlow.addColorStop(0, '#ffffff');
    emitGlow.addColorStop(0.45, rgba(style.laser, 0.72));
    emitGlow.addColorStop(1, rgba(style.laser, 0));
    ctx.fillStyle = emitGlow;
    ctx.beginPath();
    ctx.arc(originX, originY, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Wet-Asphalt Neon Impact Reflection Pool (foreshortened on street plane)
  ctx.save();
  ctx.translate(tx, ty);
  ctx.scale(1, squash);
  const poolGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, rx * 1.48);
  poolGrad.addColorStop(0, rgba(style.core, 0.52));
  poolGrad.addColorStop(0.35, rgba(style.laser, 0.34));
  poolGrad.addColorStop(0.75, rgba(style.deep, 0.12));
  poolGrad.addColorStop(1, rgba(style.laser, 0));
  ctx.fillStyle = poolGrad;
  ctx.beginPath();
  ctx.arc(0, 0, rx * 1.48, 0, Math.PI * 2);
  ctx.fill();

  // Outer rotating segmented cyber-lock ring on the 3D street plane
  ctx.save();
  ctx.rotate(spin);
  ctx.strokeStyle = style.laser;
  ctx.lineWidth = 1.8 / Math.max(0.6, Math.sqrt(squash));
  for (let i = 0; i < 4; i += 1) {
    const a0 = (i * Math.PI) / 2 + 0.24;
    const a1 = a0 + Math.PI / 2 - 0.48;
    ctx.beginPath();
    ctx.arc(0, 0, rx, a0, a1);
    ctx.stroke();
  }
  ctx.restore();

  // Counter-rotating inner telemetry ring
  ctx.save();
  ctx.rotate(-spin * 1.4);
  ctx.strokeStyle = rgba(style.core, 0.72);
  ctx.lineWidth = 1.05;
  ctx.setLineDash?.([4 * targetScale, 4 * targetScale]);
  ctx.beginPath();
  ctx.arc(0, 0, rx * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash?.([]);
  ctx.restore();

  // Cardinal ground-plane targeting ticks
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.25;
  for (const [cx, cy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx * (rx * 0.78), cy * (rx * 0.78));
    ctx.lineTo(cx * (rx * 1.24), cy * (rx * 1.24));
    ctx.stroke();
  }
  ctx.restore(); // end ground-plane squash transform

  // 3. Hovering 3D Holographic Corner Lock Brackets rising vertically off the street plane!
  const hoverH = 11.5 * targetScale;
  const brkW = 4.6 * targetScale;
  const brkH = 4.0 * targetScale;
  const bx = rx * 0.92;
  const byTop = ty - hoverH - ry * 0.35;
  const byBot = ty + ry * 0.45;

  // Faint vertical telemetry pin from impact center upward
  const pinGrad = ctx.createLinearGradient(tx, ty, tx, ty - hoverH * 1.35);
  pinGrad.addColorStop(0, rgba(style.core, 0.85));
  pinGrad.addColorStop(1, rgba(style.laser, 0));
  ctx.strokeStyle = pinGrad;
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx, ty - hoverH * 1.35);
  ctx.stroke();

  // 4 sleek animated corner brackets framing the 3D target volume
  ctx.strokeStyle = rgba(style.core, 0.9);
  ctx.lineWidth = 1.35 * Math.max(0.75, targetScale);
  ctx.lineCap = 'square';
  ctx.beginPath();
  // Top-left
  ctx.moveTo(tx - bx, byTop + brkH);
  ctx.lineTo(tx - bx, byTop);
  ctx.lineTo(tx - bx + brkW, byTop);
  // Top-right
  ctx.moveTo(tx + bx - brkW, byTop);
  ctx.lineTo(tx + bx, byTop);
  ctx.lineTo(tx + bx, byTop + brkH);
  // Bottom-left
  ctx.moveTo(tx - bx, byBot - brkH * 0.8);
  ctx.lineTo(tx - bx, byBot);
  ctx.lineTo(tx - bx + brkW, byBot);
  // Bottom-right
  ctx.moveTo(tx + bx - brkW, byBot);
  ctx.lineTo(tx + bx, byBot);
  ctx.lineTo(tx + bx, byBot - brkH * 0.8);
  ctx.stroke();

  // 4. Incandescent laser impact hotspot dot on street surface
  ctx.fillStyle = style.laser;
  ctx.beginPath();
  ctx.ellipse(tx, ty, 3.4 * targetScale, 3.4 * targetScale * squash, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(tx, ty, 1.7 * targetScale, 1.7 * targetScale * squash, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// =========================================================================
// 7. 3D-SHADED CYBERPUNK AUTOMATED RAMPART TURRETS (6 ARCHETYPES)
// =========================================================================
function drawTurretPedestal(ctx, pal, lighting, rank, time, reduced, flash) {
  // Wet-deck elemental glow reflection beneath turret mount
  const glowR = 19 + rank * 0.8;
  const refl = ctx.createRadialGradient(0, -1, 2, 0, -1, glowR);
  refl.addColorStop(0, rgba(pal.primary, 0.24 + flash * 0.22));
  refl.addColorStop(0.6, rgba(lighting.rimColor, 0.08));
  refl.addColorStop(1, rgba(pal.primary, 0));
  ctx.fillStyle = refl;
  ctx.beginPath();
  ctx.ellipse(0, -1, glowR, glowR * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();

  // Deep contact ambient occlusion shadow
  ctx.fillStyle = 'rgba(3, 6, 12, 0.72)';
  ctx.beginPath();
  ctx.ellipse(0, -1.5, 16.5, 6.4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Splayed hydraulic armored stabilizer feet (4 corners)
  for (const [fx, fy] of [[-13.5, -2.5], [13.5, -2.5], [-10.5, 1.5], [10.5, 1.5]]) {
    ctx.fillStyle = '#18222d';
    tracePoly(ctx, [
      [fx * 0.45, -7.5],
      [fx + (fx < 0 ? -1.8 : 1.8), fy],
      [fx + (fx < 0 ? 2.2 : -2.2), fy + 1.4],
      [fx * 0.3, -5.2],
    ]);
    ctx.fill();
    ctx.strokeStyle = rgba(lighting.rimColor, 0.35);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(fx * 0.45, -7.5);
    ctx.lineTo(fx + (fx < 0 ? -1.5 : 1.5), fy);
    ctx.stroke();
  }

  // Angled Octagonal Armored Pedestal Base
  const baseGrad = ctx.createLinearGradient(-13, -15, 13, 0);
  baseGrad.addColorStop(0, pal.chassisTop);
  baseGrad.addColorStop(0.48, pal.chassisMid);
  baseGrad.addColorStop(1, pal.chassisDark);
  ctx.fillStyle = baseGrad;
  tracePoly(ctx, [
    [-9.5, -14.2],
    [9.5, -14.2],
    [13.2, -5.5],
    [10.2, -0.5],
    [-10.2, -0.5],
    [-13.2, -5.5],
  ]);
  ctx.fill();

  // Pedestal top bevel & glowing perimeter status ring
  ctx.strokeStyle = rgba(lighting.keyLight, 0.48);
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-9.2, -13.9);
  ctx.lineTo(9.2, -13.9);
  ctx.stroke();

  const pulse = reduced ? 0.88 : 0.72 + 0.28 * Math.sin(time * 4.5);
  ctx.strokeStyle = rgba(pal.primary, 0.72 * pulse);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.ellipse(0, -13.6, 8.8, 3.3, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Rank upgrade chevrons / glowing pips on front pedestal plate (rank 1..4)
  const pips = clamp(Math.round(rank), 1, 4);
  const startX = -((pips - 1) * 3.6) * 0.5;
  for (let i = 0; i < pips; i += 1) {
    ctx.fillStyle = i < pips ? pal.bright : '#1d2732';
    rRect(ctx, startX + i * 3.6 - 1.1, -5.8, 2.2, 2.4, 0.6);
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
  const aimShiftX = Math.cos(aimAngle) * 2.2;
  const kickY = flash * 2.2;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // 1. Shared 3D Armored Rampart Pedestal
  drawTurretPedestal(ctx, pal, lighting, rank, time, reduced, flash);

  // 2. Archetype-Specific 3D Turret Head & Glowing Elemental Capacitors
  ctx.save();
  ctx.translate(aimShiftX * 0.35, -19.5 + kickY);

  if (type === 'bolt') {
    // Rivet — Twin Parallel Cyberpunk Rail-Autocannon Sentry
    const headGrad = ctx.createLinearGradient(-10, -8, 10, 6);
    headGrad.addColorStop(0, '#72899e');
    headGrad.addColorStop(0.45, '#334454');
    headGrad.addColorStop(1, '#121922');
    ctx.fillStyle = headGrad;
    tracePoly(ctx, [[-9.5, -5.5], [9.5, -5.5], [11, 2.5], [7.5, 6.2], [-7.5, 6.2], [-11, 2.5]]);
    ctx.fill();

    // Twin heavy barrels pitching forward over parapet
    for (const bx of [-4.2, 4.2]) {
      const bGrad = ctx.createLinearGradient(bx - 2, -16, bx + 2, -4);
      bGrad.addColorStop(0, '#9eb6ca');
      bGrad.addColorStop(0.5, '#465a6c');
      bGrad.addColorStop(1, '#1a2430');
      ctx.fillStyle = bGrad;
      rRect(ctx, bx - 1.9, -17.5, 3.8, 13.5, 1.0);
      ctx.fill();
      // Amber-gold rail conduit strip
      ctx.fillStyle = pal.primary;
      ctx.fillRect(bx - 0.55, -16.2, 1.1, 10.5);
    }

    // Side ammo feed capacitor drums
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#24303c';
      rRect(ctx, side > 0 ? 8.5 : -13.0, -3.5, 4.5, 7.5, 1.4);
      ctx.fill();
      ctx.fillStyle = pal.primary;
      ctx.fillRect(side > 0 ? 9.8 : -11.6, -1.8, 1.8, 4.0);
    }

    // Center holographic targeting optic
    ctx.fillStyle = '#0c121a';
    rRect(ctx, -3.6, -3.4, 7.2, 4.6, 1.4);
    ctx.fill();
    ctx.fillStyle = pal.bright;
    ctx.fillRect(-2.4, -1.8, 4.8, 1.5);
  } else if (type === 'fire') {
    // Cinder — Thermobaric Incinerator Plasma Mortar
    // Twin pressurized molten fuel canisters on flanks
    for (const side of [-1, 1]) {
      const canGrad = ctx.createLinearGradient(side * 8 - 3, -6, side * 8 + 3, 5);
      canGrad.addColorStop(0, '#ff9c42');
      canGrad.addColorStop(0.5, '#d43a14');
      canGrad.addColorStop(1, '#58120a');
      ctx.fillStyle = canGrad;
      rRect(ctx, side * 9.2 - 3.0, -5.8, 6.0, 10.2, 2.5);
      ctx.fill();
      ctx.fillStyle = '#ffe6a6';
      ctx.fillRect(side * 9.2 - 1.2, -3.8, 2.4, 5.2);
    }

    // Heavy armored incinerator cowl
    const bodyGrad = ctx.createLinearGradient(-8, -8, 8, 6);
    bodyGrad.addColorStop(0, '#6e5c58');
    bodyGrad.addColorStop(0.5, '#34292b');
    bodyGrad.addColorStop(1, '#161014');
    ctx.fillStyle = bodyGrad;
    tracePoly(ctx, [[-8.2, -6.5], [8.2, -6.5], [9.2, 3.5], [5.8, 6.8], [-5.8, 6.8], [-9.2, 3.5]]);
    ctx.fill();

    // Wide fluted thermobaric barrel nozzle with live glowing magma core
    ctx.fillStyle = '#241c20';
    tracePoly(ctx, [[-5.6, -16.8], [5.6, -16.8], [4.2, -5.8], [-4.2, -5.8]]);
    ctx.fill();
    const flamePulse = reduced ? 0.9 : 0.72 + 0.28 * Math.sin(time * 9.5);
    const coreGrad = ctx.createRadialGradient(0, -14.5, 0.5, 0, -14.5, 5.4);
    coreGrad.addColorStop(0, '#fff4be');
    coreGrad.addColorStop(0.5, rgba('#ff6420', 0.95 * flamePulse));
    coreGrad.addColorStop(1, 'rgba(255, 70, 20, 0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, -14.5, 5.4, 0, Math.PI * 2);
    ctx.fill();

    // Ribbed glowing heat-vent grille on back of mortar
    for (let r = 0; r < 3; r += 1) {
      ctx.fillStyle = rgba('#ff7224', 0.85 * flamePulse);
      rRect(ctx, -4.4, -3.6 + r * 2.5, 8.8, 1.3, 0.5);
      ctx.fill();
    }
  } else if (type === 'frost') {
    // Rime — Cryo-Lance Liquid-Nitrogen Emitter
    // Twin frosted cyan cryo-coolant glass tubes on flanks
    for (const side of [-1, 1]) {
      const tubeGrad = ctx.createLinearGradient(side * 8.5 - 2.5, -7, side * 8.5 + 2.5, 5);
      tubeGrad.addColorStop(0, '#e8feff');
      tubeGrad.addColorStop(0.45, '#54e4ff');
      tubeGrad.addColorStop(1, '#14587c');
      ctx.fillStyle = tubeGrad;
      rRect(ctx, side * 8.8 - 2.6, -6.5, 5.2, 10.6, 2.2);
      ctx.fill();
      ctx.fillStyle = '#2a3d4e';
      ctx.fillRect(side * 8.8 - 3.0, -6.8, 6.0, 2.0);
      ctx.fillRect(side * 8.8 - 3.0, 2.4, 6.0, 2.0);
    }

    // Angular white-titanium cryo chassis
    const bodyGrad = ctx.createLinearGradient(-8, -7, 8, 6);
    bodyGrad.addColorStop(0, '#8ba8be');
    bodyGrad.addColorStop(0.5, '#3b5468');
    bodyGrad.addColorStop(1, '#162432');
    ctx.fillStyle = bodyGrad;
    tracePoly(ctx, [[-7.6, -6.4], [7.6, -6.4], [8.6, 3.0], [5.2, 6.6], [-5.2, 6.6], [-8.6, 3.0]]);
    ctx.fill();

    // Central cryo-lance emitter flanked by crystalline frost prongs
    ctx.fillStyle = '#9cf4ff';
    tracePoly(ctx, [[0, -19.5], [2.6, -7.2], [0, -5.2], [-2.6, -7.2]]);
    ctx.fill();
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#4ad8ff';
      tracePoly(ctx, [
        [side * 3.2, -6.2],
        [side * 7.2, -14.5],
        [side * 4.4, -11.2],
        [side * 1.8, -6.2],
      ]);
      ctx.fill();
    }

    // Glowing cryo core crystal
    ctx.fillStyle = '#e4feff';
    tracePoly(ctx, [[0, -3.8], [3.2, -0.4], [0, 3.0], [-3.2, -0.4]]);
    ctx.fill();
  } else if (type === 'lightning') {
    // Arc — High-Voltage Cyberpunk Tesla Coil Pylon
    const bodyGrad = ctx.createLinearGradient(-8, -4, 8, 6);
    bodyGrad.addColorStop(0, '#627a96');
    bodyGrad.addColorStop(0.5, '#2b3b52');
    bodyGrad.addColorStop(1, '#101826');
    ctx.fillStyle = bodyGrad;
    tracePoly(ctx, [[-8.6, -3.5], [8.6, -3.5], [9.4, 3.6], [6.0, 6.8], [-6.0, 6.8], [-9.4, 3.6]]);
    ctx.fill();

    // Stacked metallic Tesla toroid rings rising vertically
    ctx.fillStyle = '#384c62';
    ctx.fillRect(-1.8, -16.8, 3.6, 14.0);
    for (let t = 0; t < 3; t += 1) {
      const ty = -5.6 - t * 3.8;
      const rw = 7.4 - t * 1.1;
      const rGrad = ctx.createLinearGradient(-rw, ty, rw, ty);
      rGrad.addColorStop(0, '#3a4e68');
      rGrad.addColorStop(0.5, '#a2c2dc');
      rGrad.addColorStop(1, '#26364c');
      ctx.fillStyle = rGrad;
      rRect(ctx, -rw, ty - 1.3, rw * 2, 2.6, 1.3);
      ctx.fill();
    }

    // Glowing plasma capacitor sphere at apex + twin arc prongs
    const orbPulse = reduced ? 0.92 : 0.78 + 0.22 * Math.sin(time * 12);
    const orbGlow = ctx.createRadialGradient(0, -17.5, 0.8, 0, -17.5, 7.6);
    orbGlow.addColorStop(0, '#ffffff');
    orbGlow.addColorStop(0.35, rgba('#ffe84a', 0.92 * orbPulse));
    orbGlow.addColorStop(0.7, rgba('#48e4ff', 0.45 * orbPulse));
    orbGlow.addColorStop(1, 'rgba(72, 228, 255, 0)');
    ctx.fillStyle = orbGlow;
    ctx.beginPath();
    ctx.arc(0, -17.5, 7.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fffce0';
    ctx.beginPath();
    ctx.arc(0, -17.5, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Live animated crackling micro-arcs between coil & flanks
    if (!reduced) {
      const jig = Math.sin(time * 36) * 2.2;
      ctx.strokeStyle = '#ffe84a';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(-6.5, -5.5);
      ctx.lineTo(-4.5 + jig * 0.4, -11.5);
      ctx.lineTo(0, -17.5);
      ctx.lineTo(4.5 - jig * 0.4, -11.5);
      ctx.lineTo(6.5, -5.5);
      ctx.stroke();
    }
  } else if (type === 'poison') {
    // Blight — Bio-Hazard Pressurized Acid Rail-Injector
    const bodyGrad = ctx.createLinearGradient(-9, -6, 9, 6);
    bodyGrad.addColorStop(0, '#5a6e5e');
    bodyGrad.addColorStop(0.5, '#2b3a30');
    bodyGrad.addColorStop(1, '#121b15');
    ctx.fillStyle = bodyGrad;
    tracePoly(ctx, [[-9.2, -4.5], [9.2, -4.5], [10.0, 3.2], [6.5, 6.8], [-6.5, 6.8], [-10.0, 3.2]]);
    ctx.fill();

    // Twin syringe-like corrosive injector barrels
    for (const bx of [-4.4, 4.4]) {
      ctx.fillStyle = '#384a3e';
      rRect(ctx, bx - 1.5, -16.8, 3.0, 12.5, 0.9);
      ctx.fill();
      ctx.fillStyle = '#8ef852';
      ctx.fillRect(bx - 0.55, -15.5, 1.1, 9.5);
    }

    // Translucent pressurized bio-acid dome with bubbling neon-green toxin
    const vatGrad = ctx.createRadialGradient(-1.5, -6.5, 1.0, 0, -4.5, 7.2);
    vatGrad.addColorStop(0, '#e2ffba');
    vatGrad.addColorStop(0.42, '#7ef248');
    vatGrad.addColorStop(0.85, '#1f6418');
    vatGrad.addColorStop(1, '#0d2610');
    ctx.fillStyle = vatGrad;
    ctx.beginPath();
    ctx.arc(0, -4.5, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3b4e40';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Animated rising acid bubbles inside dome
    const bShift = reduced ? 0 : (time * 8) % 6;
    ctx.fillStyle = 'rgba(232, 255, 198, 0.85)';
    ctx.beginPath();
    ctx.arc(-2.0, -2.5 - bShift * 0.7, 1.1, 0, Math.PI * 2);
    ctx.arc(1.8, -4.2 - ((bShift + 3) % 6) * 0.55, 0.9, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Support (Banner) — Tactical Holo-Command Relay & Buff Beacon
    // Subtle buff aura halo projected on deck
    const auraPulse = reduced ? 0.85 : 0.65 + 0.35 * Math.sin(time * 3.8);
    ctx.strokeStyle = rgba(pal.primary, 0.42 * auraPulse);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 17.5, 19.5, 7.8, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Tri-fin armored relay pylon
    const bodyGrad = ctx.createLinearGradient(-8, -6, 8, 6);
    bodyGrad.addColorStop(0, '#7290a2');
    bodyGrad.addColorStop(0.5, '#2f4554');
    bodyGrad.addColorStop(1, '#121f29');
    ctx.fillStyle = bodyGrad;
    tracePoly(ctx, [[-8.0, -3.5], [8.0, -3.5], [9.2, 3.8], [5.8, 6.8], [-5.8, 6.8], [-9.2, 3.8]]);
    ctx.fill();

    // Twin angled emitter fins framing levitating core
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#486070';
      tracePoly(ctx, [
        [side * 5.2, -3.2],
        [side * 10.2, -13.5],
        [side * 7.8, -14.8],
        [side * 3.4, -3.2],
      ]);
      ctx.fill();
      ctx.strokeStyle = rgba(pal.primary, 0.8);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(side * 9.0, -13.8);
      ctx.lineTo(side * 4.4, -4.2);
      ctx.stroke();
    }

    // Levitating holographic diamond relay core
    const hover = reduced ? 0 : Math.sin(time * 4.2) * 1.6;
    const coreY = -12.5 + hover;
    const hGlow = ctx.createRadialGradient(0, coreY, 0.6, 0, coreY, 8.2);
    hGlow.addColorStop(0, '#ffffff');
    hGlow.addColorStop(0.38, rgba(pal.primary, 0.82));
    hGlow.addColorStop(1, rgba(pal.primary, 0));
    ctx.fillStyle = hGlow;
    ctx.beginPath();
    ctx.arc(0, coreY, 8.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#d8fff8';
    tracePoly(ctx, [[0, coreY - 4.8], [3.6, coreY], [0, coreY + 4.8], [-3.6, coreY]]);
    ctx.fill();
    ctx.strokeStyle = pal.secondary || '#ffd468';
    ctx.lineWidth = 1.0;
    ctx.stroke();
  }

  // Directional skyline/neon rim light catch across upper turret silhouette
  ctx.strokeStyle = rgba(lighting.rimColor, 0.56);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(-7.8, -5.6);
  ctx.lineTo(0, -7.0);
  ctx.lineTo(7.8, -5.6);
  ctx.stroke();

  // Dynamic firing flash halo when turret fires
  if (flash > 0.08) {
    const fGlow = ctx.createRadialGradient(0, -16, 1, 0, -16, 13 * flash + 4);
    fGlow.addColorStop(0, rgba('#ffffff', 0.85 * flash));
    fGlow.addColorStop(0.45, rgba(pal.primary, 0.62 * flash));
    fGlow.addColorStop(1, rgba(pal.primary, 0));
    ctx.fillStyle = fGlow;
    ctx.beginPath();
    ctx.arc(0, -16, 13 * flash + 4, 0, Math.PI * 2);
    ctx.fill();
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
