/**
 * Fencefall — Sharp Cel-Shaded Wall Gunner (Hero) Vector Renderer.
 *
 * - 360° articulated weapon tracking (`options.aimAngle`) & spring kickback (`options.recoil`)
 * - Dynamic elemental muzzle flash tinted by `gun.element` (Physical gold, Fire blazing orange,
 *   Ice frosty cyan, Electric neon blue/yellow)
 * - Live Magazine / Reload Ring Arc wrapping the turret platform
 * - Weapon visual evolutions driven by `gun.mods` / `upgrades` / `learnedSkills`
 * - `drawManualAim` tactical laser aim line + crosshair reticle when `run.manualAim.active` is true
 */
import { clamp } from '../shared.js';

const HERO_W = 50;
const HERO_H = 54;
const INK = '#11171d';

const ELEMENT_VISUALS = Object.freeze({
  physical: {
    flash: '#ffb848',
    core: '#fff9d8',
    glow: 'rgba(255, 190, 70, 0)',
    laser: '#ffe478',
    laserGlow: 'rgba(255, 224, 102, 0.35)',
    coil: '#f2c862',
    aura: 'rgba(248, 206, 94, ',
  },
  fire: {
    flash: '#ff6420',
    core: '#fff0b8',
    glow: 'rgba(255, 92, 24, 0)',
    laser: '#ff7634',
    laserGlow: 'rgba(255, 108, 40, 0.40)',
    coil: '#ff6e26',
    aura: 'rgba(255, 128, 48, ',
  },
  ice: {
    flash: '#6ceeff',
    core: '#f4feff',
    glow: 'rgba(92, 232, 255, 0)',
    laser: '#7cf0ff',
    laserGlow: 'rgba(116, 236, 255, 0.40)',
    coil: '#7ceeff',
    aura: 'rgba(122, 234, 255, ',
  },
  electric: {
    flash: '#5ce0ff',
    core: '#fff9c4',
    glow: 'rgba(84, 212, 255, 0)',
    laser: '#6ee6ff',
    laserGlow: 'rgba(98, 226, 255, 0.42)',
    coil: '#ffe852',
    aura: 'rgba(96, 232, 255, ',
  },
  wind: {
    flash: '#63e2a0',
    core: '#ecfff5',
    glow: 'rgba(99, 226, 160, 0)',
    laser: '#72f0b4',
    laserGlow: 'rgba(99, 226, 160, 0.38)',
    coil: '#63e2a0',
    aura: 'rgba(99, 226, 160, ',
  },
  energy: {
    flash: '#d26bff',
    core: '#fdf0ff',
    glow: 'rgba(210, 107, 255, 0)',
    laser: '#dc82ff',
    laserGlow: 'rgba(210, 107, 255, 0.40)',
    coil: '#d26bff',
    aura: 'rgba(210, 107, 255, ',
  },
});

function elementStyle(element) {
  const key = String(element || 'physical').toLowerCase();
  return ELEMENT_VISUALS[key] || ELEMENT_VISUALS.physical;
}

function isRichCtx(ctx) {
  return Boolean(
    ctx
    && typeof ctx.beginPath === 'function'
    && typeof ctx.arc === 'function'
    && typeof ctx.ellipse === 'function'
    && typeof ctx.createLinearGradient === 'function'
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

export function defenderSize(unit) {
  if (unit && (unit.kind === 'hero' || unit.type === 'hero')) {
    return { width: HERO_W, height: HERO_H };
  }
  return { width: 40, height: 40 };
}

function drawMuzzleStar(ctx, x, y, radius, element) {
  const style = elementStyle(element);
  ctx.save();
  ctx.translate(x, y);

  // Outer luminous burst
  const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, radius * 1.55);
  glow.addColorStop(0, '#ffffff');
  glow.addColorStop(0.42, style.flash);
  glow.addColorStop(1, style.glow);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.55, 0, Math.PI * 2);
  ctx.fill();

  // Elemental accent flare
  if (element === 'electric') {
    // Jagged electric discharge prongs
    ctx.strokeStyle = '#ffe852';
    ctx.lineWidth = 1.6;
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(radius * 0.65, k * radius * 0.45);
      ctx.lineTo(radius * 1.25, k * radius * 0.25);
      ctx.stroke();
    }
  } else if (element === 'fire') {
    // Roaring forward flame plume
    ctx.fillStyle = '#ff5416';
    ctx.beginPath();
    ctx.moveTo(-2, -radius * 0.48);
    ctx.quadraticCurveTo(radius * 0.9, -radius * 0.3, radius * 1.45, 0);
    ctx.quadraticCurveTo(radius * 0.9, radius * 0.3, -2, radius * 0.48);
    ctx.closePath();
    ctx.fill();
  } else if (element === 'ice') {
    // Crisp 4-point frost diamond flare
    ctx.fillStyle = '#c8fbff';
    ctx.beginPath();
    ctx.moveTo(radius * 1.35, 0);
    ctx.lineTo(0, -radius * 0.55);
    ctx.lineTo(-radius * 0.4, 0);
    ctx.lineTo(0, radius * 0.55);
    ctx.closePath();
    ctx.fill();
  }

  // Sharp cartoon 6-point starburst
  ctx.beginPath();
  const spikes = 6;
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.42;
    const a = (i * Math.PI) / spikes;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = style.core;
  ctx.fill();
  ctx.strokeStyle = style.flash;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws the magazine / reload progress ring arc cleanly around the Gunner's turret base.
 */
function drawMagazineRing(ctx, gun, style, time, reduced) {
  if (!gun || typeof gun !== 'object') return;
  const maxMag = Number.isFinite(gun.maxMag) && gun.maxMag > 0 ? gun.maxMag : 30;
  const mag = Number.isFinite(gun.mag) ? clamp(gun.mag, 0, maxMag) : maxMag;
  const reloadTime = Number.isFinite(gun.reloadTime) && gun.reloadTime > 0 ? gun.reloadTime : 1.5;
  const reloadTimer = Number.isFinite(gun.reloadTimer) && gun.reloadTimer > 0 ? gun.reloadTimer : 0;
  const reloading = reloadTimer > 0;

  const ratio = reloading
    ? clamp(1 - reloadTimer / reloadTime, 0, 1)
    : clamp(mag / maxMag, 0, 1);

  const rx = 25;
  const ry = 11.2;
  const cy = -3.2;

  ctx.save();
  // Dark recessed arc track
  ctx.strokeStyle = 'rgba(10, 16, 22, 0.72)';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Active magazine / reload progress arc (sweeps clockwise from 12 o'clock)
  const start = -Math.PI / 2;
  const end = start + Math.PI * 2 * ratio;
  const lowAmmo = !reloading && ratio <= 0.25;
  const pulse = reduced ? 0.9 : 0.72 + 0.28 * Math.sin(time * (reloading ? 10 : 7));

  if (ratio > 0.01) {
    ctx.strokeStyle = reloading
      ? `rgba(110, 232, 255, ${(0.95 * pulse).toFixed(3)})`
      : lowAmmo
        ? `rgba(255, 118, 56, ${(0.95 * pulse).toFixed(3)})`
        : style.flash;
    ctx.lineWidth = reloading ? 2.6 : 2.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.ellipse(0, cy, rx, ry, 0, start, end);
    ctx.stroke();
  }

  // Reloading pulsing indicator badge below boots
  if (reloading && typeof ctx.fillText === 'function') {
    ctx.fillStyle = 'rgba(12, 22, 30, 0.88)';
    rRect(ctx, -18, 4.5, 36, 10, 5);
    ctx.fill();
    ctx.strokeStyle = '#7ceeff';
    ctx.lineWidth = 1.0;
    ctx.stroke();
    ctx.fillStyle = '#c8fbff';
    ctx.font = '800 7px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RELOAD', 0, 9.7);
  }
  ctx.restore();
}

/**
 * Draws the subtle laser aim line + crosshair reticle when `run.manualAim.active` is true!
 */
export function drawManualAim(ctx, originX, originY, manualAim, element = 'physical', time = 0, reduced = false) {
  if (!ctx || !manualAim || manualAim.active !== true) return;
  const tx = manualAim.x;
  const ty = manualAim.y;
  if (!Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(originX) || !Number.isFinite(originY)) return;

  const style = elementStyle(element);

  if (!isRichCtx(ctx)) {
    ctx.save?.();
    ctx.fillStyle = style.laser;
    ctx.fillRect?.(Math.round(tx - 4), Math.round(ty - 4), 8, 8);
    ctx.restore?.();
    return;
  }

  ctx.save();
  // 1. Subtle gradient laser sight line from Gunner muzzle to manual target
  const grad = ctx.createLinearGradient(originX, originY, tx, ty);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  grad.addColorStop(0.55, style.laserGlow);
  grad.addColorStop(1, style.laser);
  ctx.strokeStyle = grad;
  ctx.lineWidth = 1.6;
  ctx.setLineDash?.([6, 5]);
  ctx.beginPath();
  ctx.moveTo(originX, originY);
  ctx.lineTo(tx, ty);
  ctx.stroke();
  ctx.setLineDash?.([]);

  // 2. Rotating tactical crosshair reticle at (tx, ty)
  const pulse = reduced ? 1 : 1 + Math.sin(time * 8) * 0.08;
  const r = 13 * pulse;
  const spin = reduced ? 0 : time * 1.4;

  // Soft target glow
  const glow = ctx.createRadialGradient(tx, ty, 1, tx, ty, r * 1.35);
  glow.addColorStop(0, style.laserGlow);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(tx, ty, r * 1.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(tx, ty);

  // Outer rotating segmented ring
  ctx.save();
  ctx.rotate(spin);
  ctx.strokeStyle = style.laser;
  ctx.lineWidth = 1.7;
  for (let i = 0; i < 4; i++) {
    const a0 = (i * Math.PI) / 2 + 0.22;
    const a1 = a0 + Math.PI / 2 - 0.44;
    ctx.beginPath();
    ctx.arc(0, 0, r, a0, a1);
    ctx.stroke();
  }
  ctx.restore();

  // Crisp cardinal crosshair ticks
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.3;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.beginPath();
    ctx.moveTo(dx * (r - 4), dy * (r - 4));
    ctx.lineTo(dx * (r + 4), dy * (r + 4));
    ctx.stroke();
  }

  // Center lock dot
  ctx.fillStyle = style.laser;
  ctx.beginPath();
  ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();
}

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

  const bob = reduced ? 0 : Math.sin(time * 3.4) * 1.3;
  const sway = reduced ? 0 : Math.cos(time * 2.1) * 0.6;
  const aimCos = Math.cos(aimAngle);
  const aimSin = Math.sin(aimAngle);
  const kickX = -aimCos * recoil * 3.6;
  const kickY = -aimSin * recoil * 2.4;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // 0. Magazine / Reload Ring Arc around Turret Base
  drawMagazineRing(ctx, gun, style, time, reduced);

  // 1. Soft Ground Contact Shadow
  ctx.fillStyle = 'rgba(6, 10, 14, 0.52)';
  ctx.beginPath();
  ctx.ellipse(0, -3, 18, 7.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle Commander Aura when upgraded
  if (totalLevels >= 4) {
    const auraAlpha = reduced ? 0.18 : 0.14 + 0.08 * Math.sin(time * 4.2);
    ctx.strokeStyle = `${style.aura}${auraAlpha.toFixed(3)})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, -3, 21.5, 8.8, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 2. Fluttering Crimson Commander Scarf (behind torso)
  const wave1 = reduced ? 0 : Math.sin(time * 5.6) * 3.2;
  const wave2 = reduced ? 0 : Math.cos(time * 6.8) * 2.6;
  ctx.save();
  ctx.translate(kickX * 0.5, bob * 0.8 + kickY * 0.5);
  const scarfGrad = ctx.createLinearGradient(-16, -24, -22, -6);
  scarfGrad.addColorStop(0, '#e8464c');
  scarfGrad.addColorStop(1, '#981e28');
  ctx.fillStyle = scarfGrad;
  ctx.beginPath();
  ctx.moveTo(-6, -25);
  ctx.quadraticCurveTo(-15 + wave1 * 0.5, -21, -21 + wave1, -12 + wave2 * 0.5);
  ctx.lineTo(-15 + wave2, -9 + wave1 * 0.3);
  ctx.quadraticCurveTo(-10, -16, -3, -21);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();

  // 3. Sturdy Armored Tactical Boots & Legs
  for (const side of [-1, 1]) {
    const lx = side * 6.5;
    const bootGrad = ctx.createLinearGradient(lx - 4, -15, lx + 4, -3);
    bootGrad.addColorStop(0, '#465866');
    bootGrad.addColorStop(1, '#1e2830');
    rRect(ctx, lx - 4.4, -14.5, 8.8, 11.5, 3.2);
    ctx.fillStyle = bootGrad;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    ctx.stroke();

    ctx.fillStyle = eliteTrim ? '#f4cc62' : '#7b92a2';
    rRect(ctx, lx - 3, -13.2, 6, 3.6, 1.5);
    ctx.fill();
  }

  // 4. Torso Armor & Brass Shoulder Pauldrons
  ctx.save();
  ctx.translate(sway + kickX * 0.7, bob + kickY * 0.7);

  const torsoGrad = ctx.createLinearGradient(-12, -31, 12, -13);
  torsoGrad.addColorStop(0, '#4e7898');
  torsoGrad.addColorStop(0.55, '#2b4a62');
  torsoGrad.addColorStop(1, '#182b3a');
  rRect(ctx, -11.5, -30, 23, 18.5, 6);
  ctx.fillStyle = torsoGrad;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.0;
  ctx.stroke();

  // Tactical Belt & Buckle
  ctx.fillStyle = '#3b2c20';
  ctx.fillRect(-10.5, -16, 21, 4.2);
  ctx.fillStyle = '#f4cb62';
  rRect(ctx, -3.5, -16.4, 7, 5, 1.4);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Glowing chest power core reflecting current gun element!
  ctx.fillStyle = '#121d24';
  ctx.beginPath();
  ctx.arc(0, -22.5, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = style.flash;
  ctx.beginPath();
  ctx.arc(0, -22.5, 2.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-0.8, -23.3, 1.0, 0, Math.PI * 2);
  ctx.fill();

  // Left & Right Brass Shoulder Pauldrons
  for (const side of [-1, 1]) {
    const px = side * 12.2;
    const py = -25.5;
    const pGrad = ctx.createLinearGradient(px - 4, py - 5, px + 4, py + 5);
    pGrad.addColorStop(0, '#fae08a');
    pGrad.addColorStop(0.5, '#d69c36');
    pGrad.addColorStop(1, '#7c5116');
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.ellipse(px, py, 5.2, 6.2, side * 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 252, 232, 0.72)';
    ctx.beginPath();
    ctx.ellipse(px - side * 1.2, py - 2.2, 1.8, 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crimson Neck Collar
  rRect(ctx, -8.5, -31.5, 17, 5, 2.5);
  ctx.fillStyle = '#d93d44';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // 5. Combat Helmet & Glowing Visor
  const headX = aimCos * 1.6;
  const headY = -39.5 + aimSin * 0.8;

  const helmGrad = ctx.createRadialGradient(headX - 4, headY - 5, 2, headX, headY, 13.5);
  helmGrad.addColorStop(0, '#78a8c8');
  helmGrad.addColorStop(0.55, '#3b6482');
  helmGrad.addColorStop(1, '#1c3346');
  ctx.fillStyle = helmGrad;
  ctx.beginPath();
  ctx.arc(headX, headY, 11.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.1;
  ctx.stroke();

  ctx.fillStyle = '#f6cf66';
  ctx.beginPath();
  ctx.moveTo(headX - 2.6, headY - 11.2);
  ctx.lineTo(headX + 2.6, headY - 11.2);
  ctx.lineTo(headX + 1.8, headY - 3.5);
  ctx.lineTo(headX - 1.8, headY - 3.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  ctx.fillStyle = 'rgba(235, 250, 255, 0.55)';
  ctx.beginPath();
  ctx.ellipse(headX - 4.8, headY - 5.2, 3.2, 1.7, -0.55, 0, Math.PI * 2);
  ctx.fill();

  const visorX = headX + aimCos * 2.2;
  const visorY = headY - 0.5 + aimSin * 1.4;
  rRect(ctx, visorX - 7.8, visorY - 3.4, 15.6, 6.8, 3.2);
  const vGrad = ctx.createLinearGradient(visorX - 7, visorY - 3, visorX + 7, visorY + 3);
  vGrad.addColorStop(0, '#9cf8ff');
  vGrad.addColorStop(0.5, '#38c8ec');
  vGrad.addColorStop(1, '#166e92');
  ctx.fillStyle = vGrad;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.beginPath();
  ctx.moveTo(visorX - 4.8, visorY - 2.2);
  ctx.lineTo(visorX - 1.8, visorY - 2.2);
  ctx.lineTo(visorX - 3.5, visorY + 2.1);
  ctx.lineTo(visorX - 6.0, visorY + 2.1);
  ctx.closePath();
  ctx.fill();

  // 6. ARTICULATED ROTATING HEAVY ASSAULT CANNON / RAILGUN
  ctx.save();
  ctx.translate(6.5, -23.5);
  ctx.rotate(aimAngle);
  const gunBack = -recoil * 5.2;

  const recGrad = ctx.createLinearGradient(gunBack - 4, -5.5, gunBack - 4, 5.5);
  recGrad.addColorStop(0, '#96aebc');
  recGrad.addColorStop(0.45, '#526876');
  recGrad.addColorStop(1, '#243038');
  rRect(ctx, gunBack - 6, -5.2, 22, 10.4, 3);
  ctx.fillStyle = recGrad;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.9;
  ctx.stroke();

  // Elemental tactical receiver rail
  ctx.fillStyle = style.coil;
  ctx.fillRect(gunBack - 2, -4.4, 13, 2.2);

  // Extended Barrel(s) — evolves with Volley / Split / Damage Amp
  const dmgAmp = Number(mods.damageAmp) || Number(upg.gun_dmg_amp) || 0;
  const barrelLen = (hasMulti ? 26 : 24) + Math.min(4, dmgAmp * 1.2);
  if (hasMulti) {
    for (const by of [-3.3, 1.1]) {
      rRect(ctx, gunBack + 12, by, barrelLen - 10, 3.0, 1.2);
      ctx.fillStyle = '#6c8492';
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  } else {
    rRect(ctx, gunBack + 12, -2.5, barrelLen - 10, 5.0, 1.5);
    ctx.fillStyle = '#738b9a';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Elemental Cannon Attachments
  if (hasFire) {
    ctx.fillStyle = '#ff6820';
    ctx.fillRect(gunBack + 14, -1.2, 7, 2.4);
    ctx.fillStyle = '#ffe27a';
    ctx.fillRect(gunBack + 15.5, -0.6, 4, 1.2);
  }
  if (hasFrost) {
    ctx.fillStyle = '#7ceeff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(gunBack + 13, -4.8);
    ctx.lineTo(gunBack + 21, -7.2);
    ctx.lineTo(gunBack + 20, -3.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(gunBack + 13, 4.8);
    ctx.lineTo(gunBack + 21, 7.2);
    ctx.lineTo(gunBack + 20, 3.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  if (hasArc) {
    ctx.strokeStyle = element === 'electric' ? '#ffe852' : '#62f2ff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(gunBack + 18, -4.5);
    ctx.lineTo(gunBack + 24, -4.5);
    ctx.moveTo(gunBack + 18, 4.5);
    ctx.lineTo(gunBack + 24, 4.5);
    ctx.stroke();
  }

  // Muzzle Brake
  rRect(ctx, gunBack + barrelLen, -3.8, 4.5, 7.6, 1.4);
  ctx.fillStyle = '#2d3a42';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Armored Glove
  ctx.fillStyle = '#d49a38';
  ctx.beginPath();
  ctx.arc(gunBack + 2, 3.2, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Dynamic Elemental Muzzle Flash Starburst on Shot!
  if (recoil > 0.22) {
    const flashSize = 9.5 + recoil * 9.5;
    drawMuzzleStar(ctx, gunBack + barrelLen + 7, 0, flashSize, element);
  }

  ctx.restore(); // end gun rotation
  ctx.restore(); // end torso bob

  // Subtle radial muzzle bounce glow
  if (flash > 0.05) {
    ctx.save();
    const glow = ctx.createRadialGradient(0, -28, 2, 0, -28, 22);
    glow.addColorStop(0, `${style.aura}${(flash * 0.34).toFixed(3)})`);
    glow.addColorStop(1, `${style.aura}0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, -28, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

function drawLegacyTurret(ctx, unit, x, y, opts) {
  const scale = Number.isFinite(opts.scale) && opts.scale > 0 ? opts.scale : 1;
  const type = String(unit.type || 'bolt').toLowerCase();
  const colorMap = {
    bolt: '#f2d56a',
    fire: '#ff6c30',
    frost: '#7ce8ff',
    lightning: '#ffe14a',
    poison: '#7dce6a',
    support: '#68d8c4',
  };
  const accent = colorMap[type] || '#f0cb72';
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.beginPath();
  ctx.ellipse(0, -3, 14, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  rRect(ctx, -12, -26, 24, 22, 6);
  ctx.fillStyle = '#334652';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(0, -16, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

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
    drawLegacyTurret(ctx, unit, x, y, opts);
  }
}
