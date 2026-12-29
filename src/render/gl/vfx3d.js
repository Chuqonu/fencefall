/**
 * Fencefall — WebGL 2 Real-Time 48-Dynamic-Light Collector, GPU-Instanced 3D VFX
 * & 3,200+ GPU Particle Engine (GLSL 300 es, Zero-Dependency Pure ESM).
 *
 * Systems:
 *   1. `collectDynamicLights(state, time, opts)`:
 *      Extracts up to 48 live 3D dynamic point lights `{ pos, color, radius, intensity }`
 *      packed into zero-GC `Float32Array(48 * 4)` uniform arrays from Hero muzzle flash,
 *      active bullets, thermobaric/nuke explosions, fuel/car bombs, fire moat flames,
 *      lightning strikes, orbital lasers, cryo fields, drones, manual-aim reticle,
 *      flanking Cyberpunk streetlamps, and distant emergency strobes.
 *   2. `createVfx3D(gl)`:
 *      - **3,200+ GPU-Instanced Particle Engine** (1 instanced draw call):
 *        Additive sparks, glowing embers, muzzle smoke puffs, bio-ichor bursts,
 *        spinning brass shell casings, flat expanding ground shockwaves, cryo ice crystals,
 *        and angled neon-lit rain streaks + wet puddle splash rings.
 *      - **GPU-Instanced 3D Volumetric Bullets & Tracer Bolts** (1 instanced draw call):
 *        Up to 360 simultaneous velocity-aligned 3D elemental plasma/railgun bolts
 *        descending smoothly along true 3D ballistic arcs from the elevated rampart.
 *      - **3D Volumetric Beams, Jagged Lightning Ribbons, Hazards, Vehicles, Drones & Laser**:
 *        Orbital `high_energy_ray` / `guided_laser` columns, multi-segment `electro_bolt` /
 *        `arc_chain` lightning ribbons, 3D `fuel_fire` / `thermo_fire` / `ice_storm` /
 *        `electro_field` / `wall_fire_moat` / `airstrike_marker` ground shaders,
 *        swirling 3D `cyclone` funnels, 3D `armored_car` / `heavy_tank` / `scorched_train`
 *        ramming wedges, hovering 3D `drone` units, curved holographic Aegis wall shield,
 *        and descending 3D manual-aim optical laser designator + holographic ground reticle.
 */

import { ARENA, HERO_POS, clamp } from '../../shared.js';
import { CAMERA_3D, getBiomeLighting } from '../camera3d.js';
import { isAirEnemy, enemyAltitude } from '../enemies.js';
import { beaconBand, railGates, sideBattery } from '../dawn-signals.js';
import { admitImpact, visibilityGain } from '../impact-layer.js';
import { createShaderBatch, createBuffer } from './context.js';
import { deriveBattleCameraParams, worldTo3DInto } from './math3d.js';
import { isColorblindMode, getElementLinearRgb } from './palette-cvd.js';

export const MAX_DYNAMIC_LIGHTS = 48;

const MAX_PARTICLES = 3400;
const PARTICLE_STRIDE_FLOATS = 16; // 4 x vec4 per instance
const MAX_BULLETS = 360;
const BULLET_STRIDE_FLOATS = 16; // 4 x vec4 per instance
const MAX_DYNAMIC_QUADS = 1400; // batched 3D ribbons / beams / ground decals / lightning
const QUAD_VERTS = 6;
const QUAD_VERTEX_FLOATS = 10; // pos(3), uv(2), color(4), mode(1)

const SCRATCH_P0 = new Float32Array(3);
const SCRATCH_P1 = new Float32Array(3);

// Linear HDR RGB palette for elements & VFX (values > 1.0 bloom via Kawase!)
const ELEM_RGB = Object.freeze({
  physical: [1.0, 0.72, 0.24],
  bolt: [1.0, 0.78, 0.28],
  hero: [1.0, 0.62, 0.22],
  fire: [1.0, 0.30, 0.06],
  burn: [1.0, 0.34, 0.08],
  thermobaric: [1.0, 0.38, 0.08],
  ice: [0.16, 0.88, 1.0],
  frost: [0.22, 0.90, 1.0],
  dry_ice: [0.18, 0.92, 1.0],
  electric: [0.30, 0.82, 1.0],
  lightning: [1.0, 0.88, 0.20],
  wind: [0.18, 0.96, 0.62],
  air_blade: [0.22, 0.98, 0.68],
  energy: [0.80, 0.28, 1.0],
  laser: [0.86, 0.28, 1.0],
  poison: [0.38, 0.92, 0.16],
  support: [0.96, 0.84, 0.42],
  overdrive: [0.22, 0.95, 1.0],
  enemy: [0.86, 0.22, 0.92],
  crimson: [1.0, 0.14, 0.26],
});

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function hexToLinearRgb(input, fallback = [0.2, 0.9, 1.0]) {
  if (Array.isArray(input) && input.length >= 3) {
    const div = (input[0] > 1.01 || input[1] > 1.01 || input[2] > 1.01) ? 255 : 1;
    return [
      Math.pow(clamp(input[0] / div, 0, 1), 2.2),
      Math.pow(clamp(input[1] / div, 0, 1), 2.2),
      Math.pow(clamp(input[2] / div, 0, 1), 2.2),
    ];
  }
  if (typeof input === 'string' && input.startsWith('#')) {
    const h = input.slice(1);
    let r = 255, g = 255, b = 255;
    if (h.length === 3) {
      r = parseInt(h[0] + h[0], 16) || 0;
      g = parseInt(h[1] + h[1], 16) || 0;
      b = parseInt(h[2] + h[2], 16) || 0;
    } else if (h.length >= 6) {
      r = parseInt(h.slice(0, 2), 16) || 0;
      g = parseInt(h.slice(2, 4), 16) || 0;
      b = parseInt(h.slice(4, 6), 16) || 0;
    }
    return [
      Math.pow(r / 255, 2.2),
      Math.pow(g / 255, 2.2),
      Math.pow(b / 255, 2.2),
    ];
  }
  return fallback;
}

function elemRgbOf(name) {
  if (isColorblindMode()) return getElementLinearRgb(name, true);
  if (!name) return ELEM_RGB.physical;
  const k = String(name).toLowerCase();
  if (ELEM_RGB[k]) return ELEM_RGB[k];
  if (k.includes('fire') || k.includes('burn') || k.includes('thermo') || k.includes('napalm') || k.includes('fuel')) return ELEM_RGB.fire;
  if (k.includes('ice') || k.includes('frost') || k.includes('cryo') || k.includes('glacier')) return ELEM_RGB.ice;
  if (k.includes('elec') || k.includes('spark') || k.includes('arc')) return ELEM_RGB.electric;
  if (k.includes('light') || k.includes('volt')) return ELEM_RGB.lightning;
  if (k.includes('wind') || k.includes('blade') || k.includes('cyclone')) return ELEM_RGB.wind;
  if (k.includes('energy') || k.includes('laser') || k.includes('ray')) return ELEM_RGB.energy;
  if (k.includes('poison') || k.includes('acid')) return ELEM_RGB.poison;
  return ELEM_RGB.physical;
}

function hashSeed(n) {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function isEnemyProjectile(p) {
  return p && (p.team === 'enemy' || p.owner === 'enemy' || p.kind === 'enemy_shot' || p.kind === 'boss_bolt');
}

function projectileRgb(p, overdrive) {
  if (isEnemyProjectile(p)) {
    const sk = String(p.projectileKind || p.subKind || p.kind || '');
    if (sk === 'zap') return ELEM_RGB.electric;
    if (sk === 'basketball') return ELEM_RGB.fire;
    if (sk === 'tennis') return [0.76, 1.0, 0.14];
    if (sk === 'chaos_bolt' || p.kind === 'boss_bolt') return ELEM_RGB.energy;
    return [0.45, 0.95, 0.16];
  }
  if (overdrive && (p.kind === 'gun_bullet' || p.kind === 'split_bullet' || !p.kind)) {
    return ELEM_RGB.overdrive;
  }
  const k = String(p.kind || '');
  if (k === 'thermobaric') return ELEM_RGB.fire;
  if (k === 'dry_ice' || k === 'dry_ice_shard' || k === 'glacier') return ELEM_RGB.ice;
  if (k === 'air_blade') return ELEM_RGB.wind;
  if (k === 'interceptor_missile') return [0.28, 0.92, 1.0];
  if (p.element) return elemRgbOf(p.element);
  if (p.damageType) return elemRgbOf(p.damageType);
  if (p.towerType) return elemRgbOf(p.towerType);
  return ELEM_RGB.physical;
}

/**
 * Computes true 3D world position `(out[0], out[1], out[2])` of a projectile,
 * descending smoothly from Hero's 3D barrel muzzle across the parapet onto targets.
 */
export function computeProjectile3DInto(out, p, muzzle3D, cameraCfg = CAMERA_3D, target = null) {
  const wx = finite(p.x) ?? HERO_POS.x;
  const wy = finite(p.y) ?? 260;
  const pKind = String(p.kind || '');
  const enemyShot = isEnemyProjectile(p);

  if (enemyShot) {
    const clampedY = clamp(wy, cameraCfg.worldMinY, ARENA.fenceY);
    const u = clamp(clampedY / ARENA.fenceY, 0, 1);
    const subKind = String(p.projectileKind || p.subKind || pKind);
    let wz = 14 + 14 * Math.sin(u * Math.PI);
    if (subKind === 'stinger' || subKind === 'queen_stinger') wz = 30 - 14 * u;
    else if (subKind === 'basketball' || subKind === 'tennis') wz = 14 + 34 * Math.sin(u * Math.PI);
    else if (subKind === 'chaos_bolt' || pKind === 'boss_bolt') wz = 22 + 8 * Math.sin(u * Math.PI * 2);
    return worldTo3DInto(out, wx, clampedY, wz, cameraCfg);
  }

  const isMissile = pKind === 'thermobaric' || pKind === 'interceptor_missile';
  const isCryo = pKind === 'dry_ice' || pKind === 'dry_ice_shard' || pKind === 'glacier';
  const isBlade = pKind === 'air_blade';
  const isSplit = pKind === 'split_bullet' || (Array.isArray(p.tags) && p.tags.includes('split'));
  const targetIsAir = Boolean(target && isAirEnemy(target));
  const targetWz = targetIsAir ? (enemyAltitude(target) * 1.15 + 11) : (isBlade ? 18 : 13);
  const wzAtFence = isSplit ? targetWz : isMissile ? 36 : targetIsAir ? 36 : isCryo ? 28 : 26;

  if (wy > ARENA.fenceY && muzzle3D) {
    const muzzleWorldY = HERO_POS.y - 10;
    const frac = clamp((wy - ARENA.fenceY) / Math.max(1, muzzleWorldY - ARENA.fenceY), 0, 1);
    worldTo3DInto(SCRATCH_P0, wx, ARENA.fenceY, wzAtFence, cameraCfg);
    const isHeroSide = Math.abs(wx - HERO_POS.x) < 48;
    if (isHeroSide) {
      const startX = muzzle3D[0] + (wx - HERO_POS.x) * 0.35;
      const startY = muzzle3D[1];
      const startZ = muzzle3D[2];
      out[0] = SCRATCH_P0[0] + (startX - SCRATCH_P0[0]) * frac;
      out[1] = SCRATCH_P0[1] + (startY - SCRATCH_P0[1]) * frac;
      out[2] = SCRATCH_P0[2] + (startZ - SCRATCH_P0[2]) * frac;
      return out;
    }
    worldTo3DInto(SCRATCH_P1, wx, wy, 20, cameraCfg);
    out[0] = SCRATCH_P0[0] + (SCRATCH_P1[0] - SCRATCH_P0[0]) * frac;
    out[1] = SCRATCH_P0[1] + (SCRATCH_P1[1] - SCRATCH_P0[1]) * frac;
    out[2] = SCRATCH_P0[2] + (SCRATCH_P1[2] - SCRATCH_P0[2]) * frac;
    return out;
  }

  const clampedY = clamp(wy, cameraCfg.worldMinY, ARENA.fenceY);
  const u = clamp(clampedY / ARENA.fenceY, 0, 1);
  const arcBoost = isMissile ? Math.sin(u * Math.PI) * 38 : isCryo ? Math.sin(u * Math.PI) * 7 : 0;
  const wz = targetWz + (wzAtFence - targetWz) * Math.pow(u, 1.3) + arcBoost;
  return worldTo3DInto(out, wx, clampedY, wz, cameraCfg);
}

// =========================================================================
// 1. REAL-TIME 48-DYNAMIC-POINT-LIGHT COLLECTOR
// =========================================================================

// Deck meshes and defenders sit beyond the moat (z >= -10). Even
// allowing 72 world units for a rotated barrel, distant streetlamps and
// blast lights cannot reach them. Preserve the original light order.
export function selectDeckLights(src,out) {
  let n=0;
  for (let i=0;i<src.count && n<out.posRad.length/4;i++) {
    const p=i*4;
    if(src.posRad[p+2]+src.posRad[p+3]<-82) continue;
    for(let k=0;k<4;k++) {
      out.posRad[n*4+k]=src.posRad[p+k];
      out.colInt[n*4+k]=src.colInt[p+k];
    }
    n++;
  }
  out.count=n;
  return out;
}

export function createLightCollector() {
  const lights = [];
  for (let i = 0; i < MAX_DYNAMIC_LIGHTS; i += 1) {
    lights.push({ pos: [0, 0, 0], color: [0, 0, 0], radius: 0, intensity: 0 });
  }
  return {
    count: 0,
    posRad: new Float32Array(MAX_DYNAMIC_LIGHTS * 4),
    colInt: new Float32Array(MAX_DYNAMIC_LIGHTS * 4),
    lights,
  };
}

const DEFAULT_COLLECTOR = createLightCollector();

/**
 * Collects up to 48 prioritized live 3D dynamic point lights every frame from:
 * - Hero muzzle flash & Overdrive aura
 * - Explosions, lightning strikes, blast flashes, shockwaves, cryo novas
 * - Fire moat flames, fuel bombs, orbital beams, armored vehicles, drones
 * - Flying bullets & elemental tracers (sweeping live reflections over puddles!)
 * - Manual-aim holographic reticle & wall shield dome
 * - Biome flanking Cyberpunk streetlamps & distant police/emergency strobes
 */
export function collectDynamicLights(state, time = 0, opts = {}) {
  const out = opts.collector || DEFAULT_COLLECTOR;
  const posRad = out.posRad;
  const colInt = out.colInt;
  const lights = out.lights;
  const cameraCfg = opts.cameraCfg || CAMERA_3D;
  const p = deriveBattleCameraParams(cameraCfg);
  const t = Number.isFinite(time) ? time : 0;
  const lighting = opts.lighting || getBiomeLighting(state || 1, Boolean(opts.hasBoss));
  const maxLights = clamp(Math.floor(finite(opts.maxLights) ?? MAX_DYNAMIC_LIGHTS), 6, MAX_DYNAMIC_LIGHTS);

  let count = 0;
  function pushLight(x, y, z, r, g, b, radius, intensity) {
    if (count >= maxLights || !(radius > 1) || !(intensity > 0.01)) return;
    const o = count * 4;
    posRad[o] = x;
    posRad[o + 1] = y;
    posRad[o + 2] = z;
    posRad[o + 3] = radius;
    colInt[o] = r;
    colInt[o + 1] = g;
    colInt[o + 2] = b;
    colInt[o + 3] = intensity;
    const item = lights[count];
    item.pos[0] = x; item.pos[1] = y; item.pos[2] = z;
    item.color[0] = r; item.color[1] = g; item.color[2] = b;
    item.radius = radius;
    item.intensity = intensity;
    count += 1;
  }

  // Reserve slots for biome flanking streetlamps + emergency strobes
  const staticReserve = maxLights <= 22 ? 6 : 10;
  const DYNAMIC_BUDGET = Math.max(4, maxLights - staticReserve);

  // 1. Hero Muzzle Flash (projected forward of barrel to sculpt parapet & road without blinding Hero chest!)
  const muzzleStr = clamp(finite(opts.muzzleStr) ?? 0, 0, 1.5);
  const muzzle3D = opts.muzzle3D;
  const gunElem = String(state?.gun?.element || opts.gunElement || 'physical').toLowerCase();
  const overdriveActive = Boolean((state?.overdrive?.activeTimer || 0) > 0);
  if (muzzleStr > 0.02) {
    const mc = overdriveActive ? ELEM_RGB.overdrive : elemRgbOf(gunElem);
    const mx = muzzle3D ? muzzle3D[0] : 8;
    const my = muzzle3D ? muzzle3D[1] : p.deckElevationY + 46;
    const mz = (muzzle3D ? muzzle3D[2] : p.deckHeroZ - 26) - 24;
    pushLight(mx, my, mz, mc[0] * 1.1, mc[1] * 1.05, mc[2] * 1.05, 260, 1.85 * muzzleStr);
  }

  // 2. Hero Command Pad / Overdrive Aura & Wall Breach / Shield Glow
  const neonPrim = hexToLinearRgb(lighting.neonPrimary, [0.06, 0.85, 1.0]);
  const neonSec = hexToLinearRgb(lighting.neonSecondary, [1.0, 0.12, 0.36]);
  if (overdriveActive) {
    const pulse = 0.82 + 0.18 * Math.sin(t * 14);
    pushLight(0, p.deckElevationY + 18, p.deckHeroZ, 0.25, 0.92, 1.0, 210, 1.05 * pulse);
  } else {
    pushLight(0, p.deckElevationY + 12, p.deckHeroZ, neonPrim[0], neonPrim[1], neonPrim[2], 150, 0.48);
  }

  const fenceFlash = clamp(finite(opts.fenceFlash) ?? 0, 0, 1);
  const shieldTimer = Math.max(state?.surge?.shieldTimer || 0, state?.fence?.shieldTimer || 0);
  const aegisFlash = clamp(finite(opts.aegisFlash) ?? 0, 0, 1);
  if (fenceFlash > 0.04) {
    pushLight(0, 26, -8, 1.0, 0.10, 0.18, 300, 2.0 * fenceFlash);
  }
  if (shieldTimer > 0 || aegisFlash > 0.04) {
    const str = Math.max(shieldTimer > 0 ? 0.95 : 0, aegisFlash * 1.8);
    pushLight(0, 28, -10, 0.24, 0.90, 1.0, 280, str);
  }

  // 3. Transient Event Blast Flashes (thermobaric, airstrike, kills, crits, reactions)
  const blastFlashes = Array.isArray(opts.blastFlashes) ? opts.blastFlashes : [];
  const now = finite(opts.now) ?? (t * 1000);
  for (let i = blastFlashes.length - 1; i >= 0 && count < DYNAMIC_BUDGET; i -= 1) {
    const fl = blastFlashes[i];
    if (!fl) continue;
    const age = now - fl.at;
    const dur = fl.duration || 260;
    if (age < 0 || age > dur) continue;
    const str = 1 - age / dur;
    const c = hexToLinearRgb(fl.color, ELEM_RGB.fire);
    worldTo3DInto(SCRATCH_P0, fl.wx, clamp(fl.wy, cameraCfg.worldMinY, ARENA.fenceY), 28, cameraCfg);
    const rad = clamp((fl.radius || 90) * 2.6, 160, 420);
    pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], c[0], c[1], c[2], rad, 2.15 * (fl.power || 1) * str * str);
  }

  // 4. Active Run Effects (`state.effects`: explosions, lightning strikes, frost novas, portals)
  const runEffects = Array.isArray(state?.effects) ? state.effects : [];
  for (let i = runEffects.length - 1; i >= 0 && count < DYNAMIC_BUDGET; i -= 1) {
    const ef = runEffects[i];
    if (!ef || !Number.isFinite(ef.x) || !Number.isFinite(ef.y)) continue;
    const maxT = finite(ef.maxTimer) ?? finite(ef.duration) ?? 0.35;
    const curT = finite(ef.timer) ?? finite(ef.life) ?? maxT;
    const frac = (ef.vfxWeight??1)*(maxT > 0 ? clamp(curT / maxT, 0, 1) : 0.7);
    if (frac <= 0.02) continue;
    const k = String(ef.kind || '');
    const wy = clamp(ef.y, cameraCfg.worldMinY, ARENA.fenceY);
    worldTo3DInto(SCRATCH_P0, ef.x, wy, 26, cameraCfg);
    if (k === 'explosion' || k === 'mega_explosion' || k === 'nuke_explosion') {
      const mul = k === 'nuke_explosion' ? 1.45 : k === 'mega_explosion' ? 1.2 : 1.0;
      const rad = clamp((finite(ef.radius) ?? 55) * 3.2 * mul, 180, 440);
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 1.0, 0.34, 0.06, rad, 2.35 * mul * frac);
    } else if (k === 'electro_bolt' || k === 'arc_chain') {
      const tx = finite(ef.tx) ?? ef.x;
      const ty = clamp(finite(ef.ty) ?? wy, cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, tx, ty, 34, cameraCfg);
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 0.38, 0.86, 1.0, 290, 2.2 * frac);
    } else if (k === 'freeze_nova') {
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 0.16, 0.88, 1.0, 270, 1.85 * frac);
    } else if (k === 'shockwave') {
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 0.22, 0.90, 1.0, 340, 1.95 * frac);
    } else if (k === 'instakill_slash') {
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 1.0, 0.14, 0.28, 190, 2.0 * frac);
    } else if (k === 'teleport_portal') {
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 0.78, 0.24, 1.0, 210, 1.65 * frac);
    } else if (k === 'crate_drop') {
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1] + 24, SCRATCH_P0[2], 1.0, 0.78, 0.24, 210, 1.45 * frac);
    }
  }

  // 5. Active Hazards (fire moat, fuel fires, orbital lasers, cyclones, vehicles, drones)
  const hazards = Array.isArray(state?.hazards) ? state.hazards : [];
  let hasFireMoat = false;
  for (let i = 0; i < hazards.length && count < DYNAMIC_BUDGET; i += 1) {
    const h = hazards[i];
    if (!h) continue;
    const k = String(h.kind || '');
    if (k === 'wall_fire_moat') {
      hasFireMoat = true;
      for (let m = -1; m <= 1 && count < DYNAMIC_BUDGET; m += 1) {
        const flick = 0.82 + 0.18 * Math.sin(t * 16.0 + m * 2.1);
        pushLight(m * 112, 20, -14, 1.0, 0.32, 0.05, 220, 1.55 * flick);
      }
    } else if (k === 'fuel_fire' || k === 'thermo_fire') {
      const wy = clamp(finite(h.y) ?? 320, cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, finite(h.x) ?? 180, wy, 20, cameraCfg);
      const flick = 0.84 + 0.16 * Math.sin(t * 14 + i * 1.9);
      const rad = clamp((finite(h.radius) ?? 55) * 3.4, 180, 340);
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 1.0, 0.34, 0.06, rad, 1.75 * flick * (h.vfxWeight??1));
    } else if (k === 'ice_storm') {
      const wy = clamp(finite(h.y) ?? 260, cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, finite(h.x) ?? 180, wy, 24, cameraCfg);
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 0.16, 0.84, 1.0, 250, 1.55);
    } else if (k === 'electro_field' || k === 'electric_fence') {
      const wy = clamp(finite(h.y) ?? (ARENA.fenceY - 14), cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, finite(h.x) ?? 180, wy, 22, cameraCfg);
      const flick = 0.72 + 0.28 * Math.sin(t * 28 + i);
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 0.32, 0.82, 1.0, 240, 1.65 * flick);
    } else if (k === 'high_energy_ray' || k === 'high_energy_wave') {
      const x = finite(h.x) ?? 180;
      const ty = clamp(finite(h.ty) ?? finite(h.y) ?? 260, 0, ARENA.fenceY);
      const c = (h.evolved || k === 'high_energy_wave') ? [1.0, 0.24, 0.84] : [0.16, 0.90, 1.0];
      worldTo3DInto(SCRATCH_P0, x, ty, 38, cameraCfg);
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], c[0], c[1], c[2], 340, 2.35);
      worldTo3DInto(SCRATCH_P0, x, ty * 0.45, 55, cameraCfg);
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], c[0], c[1], c[2], 280, 1.75);
    } else if (k === 'guided_laser') {
      const wy = clamp(finite(h.y) ?? 260, cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, finite(h.x) ?? 180, wy, 32, cameraCfg);
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 0.80, 0.24, 1.0, 280, 2.05);
    } else if (k === 'airstrike_blast' || k === 'nuke_blast') {
      const wy = clamp(finite(h.y) ?? 240, cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, finite(h.x) ?? 180, wy, 44, cameraCfg);
      const isNuke = k === 'nuke_blast' || h.evolved === true;
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 1.0, 0.36, 0.08, isNuke ? 460 : 360, isNuke ? 2.85 : 2.25);
    } else if (k === 'cyclone' || k === 'fire_cyclone' || k === 'frost_cyclone') {
      const wy = clamp(finite(h.y) ?? 260, cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, finite(h.x) ?? 180, wy, 38, cameraCfg);
      const c = (k === 'fire_cyclone' || h.isFireTornado)
        ? ELEM_RGB.fire
        : (k === 'frost_cyclone' || h.frostCyclone) ? ELEM_RGB.ice : ELEM_RGB.wind;
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], c[0], c[1], c[2], 240, 1.55*Math.max(.29,h.vfxWeight??1));
    } else if (k === 'armored_car' || k === 'heavy_tank' || k === 'scorched_train') {
      const wy = clamp(finite(h.y) ?? 320, cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, finite(h.x) ?? 180, wy - 24, 22, cameraCfg);
      const c = k === 'scorched_train' ? ELEM_RGB.fire : [0.45, 0.88, 1.0];
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], c[0], c[1], c[2], 220, 1.65);
    } else if (k === 'drone' || k === 'repair_drone') {
      const wy = clamp(finite(h.y) ?? 240, cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, finite(h.x) ?? 180, wy, 40, cameraCfg);
      const c = k === 'repair_drone' ? [0.22, 0.96, 0.54] : [0.22, 0.88, 1.0];
      pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], c[0], c[1], c[2], 165, 1.05);
    }
  }

  // Subtle ambient warm defensive trench ember glow along fortress base when fire moat not active
  if (!hasFireMoat && count < DYNAMIC_BUDGET) {
    const emberPulse = 0.78 + 0.22 * Math.sin(t * 5.2);
    pushLight(0, 14, -10, 1.0, 0.34, 0.07, 190, 0.62 * emberPulse);
  }

  // Legacy arsenal beams
  const beams = Array.isArray(state?.arsenal?.beams) ? state.arsenal.beams : [];
  for (let i = 0; i < beams.length && count < DYNAMIC_BUDGET; i += 1) {
    const b = beams[i];
    if (!b || !Number.isFinite(b.x) || !(b.life > 0)) continue;
    worldTo3DInto(SCRATCH_P0, b.x, 260, 34, cameraCfg);
    pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 0.20, 0.92, 1.0, 300, 2.0);
  }

  // 6. Manual Aim Reticle Ground Pool
  const manualAim = state?.manualAim;
  if (manualAim && manualAim.active === true && finite(manualAim.x) != null && finite(manualAim.y) != null && count < DYNAMIC_BUDGET) {
    const ay = clamp(manualAim.y, cameraCfg.worldMinY, ARENA.fenceY);
    worldTo3DInto(SCRATCH_P0, manualAim.x, ay, 14, cameraCfg);
    const ac = opts.manualAimLocked ? ELEM_RGB.crimson : elemRgbOf(gunElem);
    pushLight(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], ac[0], ac[1], ac[2], 165, 1.25);
  }

  // 7. Flying Projectiles (sweeping crisp specular glints across wet road without blowing out actors!)
  const projectiles = Array.isArray(state?.projectiles) ? state.projectiles : [];
  const remainingProjBudget = Math.max(0, DYNAMIC_BUDGET - count);
  if (projectiles.length > 0 && remainingProjBudget > 0) {
    const stride = Math.max(1, Math.ceil(projectiles.length / remainingProjBudget));
    for (let i = projectiles.length - 1; i >= 0 && count < DYNAMIC_BUDGET; i -= stride) {
      const pr = projectiles[i];
      if (!pr || !Number.isFinite(pr.x) || !Number.isFinite(pr.y)) continue;
      if (finite(pr.life) != null && pr.life <= 0) continue;
      computeProjectile3DInto(SCRATCH_P0, pr, muzzle3D, cameraCfg);
      const pc = projectileRgb(pr, overdriveActive);
      const isHeavy = pr.kind === 'thermobaric' || pr.kind === 'dry_ice' || pr.kind === 'air_blade' || pr.crit === true;
      pushLight(
        SCRATCH_P0[0],
        SCRATCH_P0[1] + 6,
        SCRATCH_P0[2],
        pc[0],
        pc[1],
        pc[2],
        isHeavy ? 145 : 105,
        isHeavy ? 0.85 : 0.52
      );
    }
  }

  out.movingCount = count;
  // 8. Biome Flanking Cyberpunk Streetlamps + Neon Signage + Distant Police/Emergency Strobes
  const lampZs = maxLights <= 22 ? [-260, -920] : [-190, -560, -980, -1380];
  for (let i = 0; i < lampZs.length && count < maxLights - 2; i += 1) {
    const lz = lampZs[i];
    const flickerL = 0.92 + 0.08 * Math.sin(t * 7.3 + i * 2.4);
    const flickerR = 0.92 + 0.08 * Math.cos(t * 6.7 + i * 1.8);
    pushLight(-196, 86, lz, neonPrim[0], neonPrim[1], neonPrim[2], 340, 1.28 * flickerL);
    pushLight(196, 86, lz, neonSec[0], neonSec[1], neonSec[2], 340, 1.28 * flickerR);
  }

  // Distant emergency police red/blue strobes flanking the viaduct horizon!
  const strobePhase = Math.sin(t * 9.5);
  const redStrobe = strobePhase > 0 ? Math.pow(strobePhase, 2.0) : 0.08;
  const blueStrobe = strobePhase < 0 ? Math.pow(-strobePhase, 2.0) : 0.08;
  pushLight(-140, 74, p.roadFarZ * 0.82, 1.0, 0.08, 0.16, 460, 1.55 * redStrobe + 0.22);
  pushLight(140, 74, p.roadFarZ * 0.82, 0.10, 0.44, 1.0, 460, 1.55 * blueStrobe + 0.22);

  out.count = count;
  return out;
}

// =========================================================================
// 2. GLSL 300 ES SHADERS FOR PARTICLES, BULLETS & 3D VOLUMETRIC VFX
// =========================================================================

const PARTICLE_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aCorner; // [-0.5..+0.5] quad
layout(location = 1) in vec4 aPosSize;   // xyz = worldPos, w = size
layout(location = 2) in vec4 aVelSpin;   // xyz = velocity, w = rotation/stretch
layout(location = 3) in vec4 aColor;     // rgba linear HDR color
layout(location = 4) in vec4 aMeta;      // x = shape (0..5), y = ageFrac [0..1], z = aspect, w = unused

uniform mat4 uViewProj;
uniform vec3 uCamRight;
uniform vec3 uCamUp;

out vec2 vUv;
out vec4 vColor;
out vec2 vShapeAge;

void main() {
  float size = aPosSize.w;
  float shape = aMeta.x;
  vec3 worldPos = aPosSize.xyz;
  vUv = aCorner * 2.0; // [-1..+1]
  vColor = aColor;
  vShapeAge = vec2(shape, aMeta.y);

  vec3 offset;
  if (shape > 1.5 && shape < 2.5) {
    // Shape 2: Flat horizontal ground shockwave / wet puddle splash ring on Y plane
    offset = vec3(aCorner.x * size, 0.0, aCorner.y * size);
  } else if (shape > 0.5 && shape < 1.5) {
    // Shape 1: Velocity-stretched spark / neon rain streak
    vec3 vel = aVelSpin.xyz;
    float spd = length(vel);
    vec3 dir = spd > 0.01 ? (vel / spd) : uCamUp;
    // Project dir into camera screen plane for consistent ribbon thickness
    vec3 rightDir = normalize(cross(dir, normalize(cross(uCamRight, uCamUp))) + vec3(0.0001, 0.0, 0.0));
    float len = size * max(1.0, aMeta.z);
    float thick = size * 0.26;
    offset = rightDir * (aCorner.x * thick) + dir * (aCorner.y * len);
  } else {
    // Shapes 0 (orb), 3 (smoke), 4 (casing/shard), 5 (crystal): camera-aligned billboard with rotation
    float ang = aVelSpin.w;
    float ca = cos(ang);
    float sa = sin(ang);
    vec2 rot = vec2(aCorner.x * ca - aCorner.y * sa, aCorner.x * sa + aCorner.y * ca);
    offset = uCamRight * (rot.x * size * aMeta.z) + uCamUp * (rot.y * size);
  }

  gl_Position = uViewProj * vec4(worldPos + offset, 1.0);
}
`;

const PARTICLE_FS = `#version 300 es
precision highp float;

in vec2 vUv;
in vec4 vColor;
in vec2 vShapeAge;

out vec4 fragColor;

void main() {
  float shape = vShapeAge.x;
  float age = vShapeAge.y;
  float r2 = dot(vUv, vUv);
  if (r2 > 0.92 && shape < 3.5) discard;
  float r = sqrt(r2);
  float edgeZero = smoothstep(0.94, 0.24, r);

  float alpha = 0.0;
  vec3 col = vColor.rgb;

  if (shape < 0.5) {
    // Soft glowing HDR orb / ember core (guaranteed 0 at quad edge!)
    float core = exp(-r2 * 6.2) * edgeZero;
    float halo = pow(clamp(1.0 - r / 0.94, 0.0, 1.0), 2.5) * edgeZero;
    alpha = clamp(core * 0.78 + halo * 0.42, 0.0, 1.0);
    col = mix(col, col * 1.28 + vec3(0.12, 0.09, 0.05), core * 0.75);
  } else if (shape < 1.5) {
    // Stretched incandescent spark / rain streak (elliptical zero falloff — zero square corners!)
    float ellip = smoothstep(0.95, 0.20, r);
    float across = clamp(1.0 - abs(vUv.x) / 0.92, 0.0, 1.0);
    float along = smoothstep(0.94, 0.16, abs(vUv.y));
    alpha = pow(across, 2.0) * along * ellip;
    col = col * (0.95 + across * 0.45);
  } else if (shape < 2.5) {
    // Expanding ground shockwave / raindrop puddle splash ring
    float ringCenter = 0.68 + age * 0.14;
    float ringW = 0.20 - age * 0.08;
    float d = abs(r - ringCenter);
    float ring = smoothstep(ringW, 0.0, d) * edgeZero;
    float innerWash = smoothstep(ringCenter, 0.0, r) * 0.10 * (1.0 - age) * edgeZero;
    alpha = clamp(ring + innerWash, 0.0, 1.0);
    col = mix(col, col * 1.25 + vec3(0.08), ring);
  } else if (shape < 3.5) {
    // Volumetric soft smoke puff / muzzle vapor
    float puff = pow(clamp(1.0 - r / 0.94, 0.0, 1.0), 2.1) * edgeZero;
    float swirl = 0.84 + 0.16 * sin(vUv.x * 5.0 + vUv.y * 4.0 + age * 6.0);
    alpha = puff * swirl * 0.62;
  } else if (shape < 4.5) {
    // Spinning brass shell casing / metallic shrapnel rectangle
    if (abs(vUv.x) > 0.68 || abs(vUv.y) > 0.34) discard;
    float spec = smoothstep(0.34, 0.0, abs(vUv.y - 0.08));
    col = col * (0.68 + spec * 0.75) + vec3(0.18) * spec;
    alpha = 1.0;
  } else {
    // Faceted diamond cryo crystal / ember shard
    float manh = abs(vUv.x) * 1.18 + abs(vUv.y) * 0.88;
    if (manh > 0.92) discard;
    float facet = smoothstep(0.92, 0.18, manh);
    col = mix(col, col * 1.25 + vec3(0.18), facet * 0.55);
    alpha = smoothstep(0.92, 0.60, manh);
  }

  float finalA = alpha * vColor.a;
  if (finalA < 0.005) discard;
  fragColor = vec4(col * finalA, finalA);
}
`;

const BULLET_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aCorner; // x in [-0.5..0.5] across, y in [-1.0..+0.2] tail->nose
layout(location = 1) in vec4 aPosLen;  // xyz = nose worldPos, w = trailLength
layout(location = 2) in vec4 aDirRad;  // xyz = normalized 3D velocity dir, w = thickness
layout(location = 3) in vec4 aColor;   // rgb linear HDR, a = alpha
layout(location = 4) in vec4 aCoreCol; // rgb hot core color, a = kind (0=tracer, 1=ice, 2=blade, 3=missile)

uniform mat4 uViewProj;
uniform vec3 uCamPos;

out vec2 vUv;
out vec4 vColor;
out vec4 vCoreCol;

void main() {
  vec3 nose = aPosLen.xyz;
  float len = aPosLen.w;
  vec3 dir = normalize(aDirRad.xyz + vec3(0.0, 0.0, -0.0001));
  float rad = aDirRad.w;

  vec3 toCam = normalize(uCamPos - nose);
  vec3 side = cross(dir, toCam);
  float sLen = length(side);
  side = sLen > 0.001 ? (side / sLen) : vec3(1.0, 0.0, 0.0);

  if (aCoreCol.a > 3.5) {
    // Keep a visible nose when a boss fires directly at the camera.
    dir = normalize(cross(toCam,side));
  }

  // Taper slightly toward tail
  float along = aCorner.y; // -1 at tail, +0.2 at nose tip
  float tAlong = clamp((along + 1.0) / 1.2, 0.0, 1.0);
  float widthProfile = aCoreCol.a > 1.5 && aCoreCol.a < 2.5
    ? (sin(tAlong * 3.14159) * 1.45 + 0.35) // wide crescent air blade
    : (0.28 + 0.72 * tAlong);

  vec3 worldPos = nose + dir * (along * len) + side * (aCorner.x * rad * 2.0 * widthProfile);
  vUv = vec2(aCorner.x * 2.0, tAlong);
  vColor = aColor;
  vCoreCol = aCoreCol;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

const BULLET_FS = `#version 300 es
precision highp float;

in vec2 vUv;
in vec4 vColor;
in vec4 vCoreCol;

out vec4 fragColor;

void main() {
  float across = abs(vUv.x); // 0 center .. 1 edge
  float along = vUv.y;       // 0 tail .. 1 nose
  float kind = vCoreCol.a;

  if (kind>3.5) {
    float arm = abs(along + .32*across - .88);
    float wing = (1.-smoothstep(.074,.17,arm)) * (1.-smoothstep(.73,1.,across));
    float wake = (1.-smoothstep(.08,.24,across)) * smoothstep(.1,.68,along);
    float ember = max(0.,1.-length(vec2(across*2.5,(along-.78)*4.52)));
    vec3 light = vec3(2.14,.13,.042)*(wing+.47*wake) + vec3(1.,1.,.44)*ember;
    fragColor = vec4(light,clamp(wing+wake,0.,1.));
    return;
  }

  float head = smoothstep(0.62, 0.90, along) * smoothstep(0.98, 0.86, along);
  float tailFade = smoothstep(0.02, 0.82, along);
  float softEdge = pow(clamp(1.0 - across / 0.94, 0.0, 1.0), kind > 1.5 && kind < 2.5 ? 1.4 : 2.1);
  float hotFilament = exp(-across * across * 16.0) * smoothstep(0.10, 0.86, along) * smoothstep(0.96, 0.65, across);

  // Nose bright flare
  vec2 headD = vec2(vUv.x * 1.35, (along - 0.86) * 5.2);
  float headGlow = exp(-dot(headD, headD) * 3.2) * smoothstep(0.95, 0.45, across);

  float energy = (tailFade * softEdge * 0.72 + hotFilament * 0.82 + headGlow * 0.95 + head * 0.35);
  vec3 col = mix(vColor.rgb, vCoreCol.rgb, clamp(hotFilament * 0.70 + headGlow * 0.75, 0.0, 0.85));
  float alpha = clamp(energy * vColor.a, 0.0, 1.0);
  if (alpha < 0.01) discard;
  fragColor = vec4(col * energy * vColor.a * 0.82, alpha);
}
`;

const DYNAMIC_QUAD_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec4 aColor;
layout(location = 3) in float aMode;

uniform mat4 uViewProj;

out vec2 vUv;
out vec4 vColor;
out float vMode;
out vec3 vWorldPos;

void main() {
  vUv = aUv;
  vColor = aColor;
  vMode = aMode;
  vWorldPos = aPos;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const DYNAMIC_QUAD_FS = `#version 300 es
precision highp float;

uniform float uTime;

in vec2 vUv;
in vec4 vColor;
in float vMode;
in vec3 vWorldPos;

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec2 c = vUv * 2.0 - 1.0;
  float r = length(c);
  float radialZero = smoothstep(0.94, 0.24, r);
  vec3 col = vColor.rgb;
  float a = vColor.a;

  if (vMode < 0.5) {
    // Mode 0: Volumetric Beam / Laser Ribbon (vUv.x across [0..1], vUv.y along [0..1])
    float across = abs(vUv.x * 2.0 - 1.0);
    float outer = pow(clamp(1.0 - across / 0.94, 0.0, 1.0), 2.4);
    float core = exp(-across * across * 22.0) * smoothstep(0.95, 0.50, across);
    float flow = 0.85 + 0.15 * sin(vUv.y * 26.0 - uTime * 22.0);
    float endFade = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
    float inten = (outer * 0.65 + core * 1.15) * flow * endFade;
    col = mix(col, col * 0.75 + vec3(0.85, 0.92, 1.0), core * 0.65);
    a *= inten;
  } else if (vMode < 1.5) {
    // Mode 1: Jagged Lightning Ribbon (crisp electric plasma filament)
    float across = abs(vUv.x * 2.0 - 1.0);
    float aura = pow(clamp(1.0 - across / 0.94, 0.0, 1.0), 2.8);
    float bolt = exp(-across * across * 28.0) * smoothstep(0.95, 0.50, across);
    col = mix(col, col * 0.5 + vec3(1.1, 1.25, 1.45), bolt * 0.72);
    a *= (aura * 0.55 + bolt * 1.35);
  } else if (vMode < 2.5) {
    // Mode 2: Animated Procedural Fire Pool / Fuel Blaze on Ground (zero square edges!)
    if (r > 0.94) discard;
    float ang = atan(c.y, c.x);
    // Compressed field age uses the fractional part of mode 2. Separate
    // impacts release staggered ignition rings without extra draw calls.
    bool timed = vMode > 2.01;
    float age = timed ? max(0.0, (vMode - 2.02) * 100.0) : 1.0;
    float flameTime = timed ? age : (vMode < 1.98 ? 0.0 : uTime);
    float strike = 1.0 - smoothstep(0.03, 0.32, age);
    float n1 = vnoise(vUv * 7.0 - vec2(0.0, flameTime * 2.1));
    float n2 = vnoise(vUv * 14.0 + vec2(flameTime * 1.2, -flameTime * 3.8));
    float fire = n1 * 0.62 + n2 * 0.38;
    // Charred translucent centre, torn tongues and a thin hot perimeter.
    // The world pass precedes actors so the coals never cover a silhouette.
    float front = r + (fire - 0.5) * 0.27;
    float mask = 1.0 - smoothstep(0.2, 0.83, front);
    float rim = 1.0 - smoothstep(0.022, 0.076, abs(front - 0.68 + strike * .34));
    float breaks = smoothstep(0.18, 0.72, n2 + 0.18 * sin(ang * 11.0 + flameTime * 4.0));
    float tongues = smoothstep(0.45, 0.77, n1 * 0.7 + n2 * 0.51) * mask;
    float hot = rim * (0.21 + 0.71 * breaks + strike * 0.5) + tongues * .83;
    col = col * vec3(1.03, 0.34, 0.30) + vec3(0.48, 0.42 + 0.46 * strike, 0.12) * hot;
    a *= min(0.94, mask * (0.18 + fire * 0.26) + hot * 0.83);
  } else if (vMode < 3.5) {
    // Mode 3: Cryo Frost Field / Ice Storm Crystalline Perimeter (subtle center so PBR cryo_pylon shines!)
    if (r > 0.94) discard;
    float ang = atan(c.y, c.x);
    float hex = 0.80 + 0.10 * cos(ang * 6.0 + uTime * 1.4);
    float n = vnoise(vUv * 10.0 + vec2(uTime * 0.8, -uTime * 0.6));
    float centerClear = smoothstep(0.10, 0.34, r);
    float field = smoothstep(hex, 0.22, r) * radialZero * (0.28 + 0.72 * centerClear);
    float rim = smoothstep(0.075, 0.0, abs(r - hex * 0.88)) * radialZero;
    float crystal = smoothstep(0.66, 0.92, n) * field;
    col = mix(col, vec3(0.65, 1.25, 1.55), crystal * 0.50 + rim * 0.65);
    a *= (field * 0.34 + rim * 0.78 + crystal * 0.32);
  } else if (vMode < 4.5) {
    // Mode 4: Holographic Lock-On Reticle / Airstrike Target Ring
    if (r > 0.94) discard;
    float ang = atan(c.y, c.x) + uTime * 2.4;
    float outerRing = smoothstep(0.060, 0.014, abs(r - 0.82)) * radialZero;
    float innerRing = smoothstep(0.050, 0.012, abs(r - 0.48)) * radialZero;
    float ticks = step(0.65, abs(cos(ang * 2.0))) * smoothstep(0.14, 0.02, abs(r - 0.66)) * radialZero;
    float centerDot = smoothstep(0.13, 0.04, r);
    float wash = smoothstep(0.84, 0.15, r) * 0.14 * radialZero;
    float pat = outerRing + innerRing * 0.75 + ticks * 0.80 + centerDot * 0.95 + wash;
    col = mix(col, col * 1.22 + vec3(0.18), centerDot + outerRing * 0.35);
    a *= pat;
  } else if (vMode < 5.5) {
    // Mode 5: Holographic Hexagonal Aegis Wall Shield Dome / Barrier
    float edgeFadeX = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
    float edgeGlow = smoothstep(0.35, 0.0, vUv.y) + smoothstep(0.82, 1.0, vUv.y) * 1.1;
    vec2 hexUv = vec2(vUv.x * 24.0, vUv.y * 6.0);
    vec2 cell = abs(fract(hexUv) - 0.5);
    float grid = smoothstep(0.38, 0.48, max(cell.x, cell.y));
    float scan = 0.72 + 0.28 * sin(vUv.x * 18.0 - uTime * 9.0);
    float pat = (0.20 + grid * 0.42 + edgeGlow * 0.65) * scan * edgeFadeX;
    col = mix(col, vec3(0.65, 1.35, 1.65), clamp(edgeGlow * 0.55 + grid * 0.35, 0.0, 1.0));
    a *= pat;
  } else if (vMode < 6.5) {
    // Mode 6: Soft Radial Energy Core / Explosion Plume (guaranteed 0 at r=0.92 — zero white orb clipping!)
    if (r > 0.94) discard;
    float core = pow(clamp(1.0 - r / 0.92, 0.0, 1.0), 2.15) * radialZero;
    float ring = smoothstep(0.18, 0.02, abs(r - 0.62)) * 0.55 * radialZero;
    float plume = 0.82 + 0.18 * vnoise(vUv * 8.0 + vec2(0.0, -uTime * 4.5));
    col = mix(col, col * 1.22 + vec3(0.22, 0.14, 0.06), core * 0.55);
    a *= (core * 0.78 + ring) * plume;
  } else if (vMode < 7.5) {
    // Mode 7: RAZOR-THIN Tactical Laser Trigger Ring (frag_mine / drone laser target — ZERO blurry fill!)
    if (r > 0.96 || r < 0.72) discard;
    float ang = atan(c.y, c.x);
    float dash = smoothstep(0.26, 0.36, fract((ang / 6.283185) * 12.0 + uTime * 0.18));
    float hairRing = smoothstep(0.024, 0.004, abs(r - 0.88)) * (0.35 + 0.65 * dash);
    float cardinalTicks = smoothstep(0.065, 0.008, abs(r - 0.84)) * smoothstep(0.955, 0.992, abs(cos(ang * 2.0)));
    float pat = clamp(hairRing + cardinalTicks * 0.95, 0.0, 1.0);
    col = mix(col, col * 1.25 + vec3(0.18, 0.08, 0.08), cardinalTicks * 0.45);
    a *= pat;
  } else if (vMode < 8.5) {
    // Foglight Quay. The outer edge is the actual reveal boundary.
    float edge = abs(c.x);
    float border = smoothstep(.91,.985,edge);
    float rays = max(0.,cos(c.x*19.+.6)); rays *= rays*rays;
    float taper = (.38+.62*smoothstep(.0,.13,vUv.y))*(1.-.36*vUv.y);
    col = mix(col,vec3(.56,1.24,1.06),border*.78);
    a *= taper*(.068+.038*rays+.67*border+.034*(1.-edge));
  } else if (vMode<9.5) {
    // Railbreak. Broken diagonal hazard tape and a pair of end lamps
    // distinguish a crossing from the beam even in monochrome.
    float edge = abs(c.y);
    float end = smoothstep(.951,.968,abs(c.x));
    float dash = 1.-smoothstep(.14,.24,abs(fract(vUv.x*22.-vUv.y*.49)-.5));
    float rail = 1.-smoothstep(.10,.30,abs(edge-.75));
    col = mix(col,vec3(1.32,.55,.09),max(end,rail*.35));
    a *= (.012+.49*dash+.23*rail+1.05*end)*(1.-smoothstep(.88,1.,edge));
  } else if (vMode<10.5) {
    // Endless flank. World-aligned rails continue through the transition
    // from amber to mint and remain underneath actors and aimed rounds.
    float edge=1.-abs(c.x);
    float rail=1.-smoothstep(.031,.059,edge);
    float slash=1.-smoothstep(.12,.24,abs(fract(vWorldPos.z*.038-edge*2.6)-.5));
    float hatch=slash*(1.-smoothstep(.09,.16,edge));
    col=mix(col,col+vec3(.25,.17,.10),hatch);
    a*=.043+rail*.88+hatch*.55;
  } else if (vMode<11.5) {
    // Side brackets point inward. Mirror the UVs for the right rail.
    float h=abs(c.y);
    float tip=1.-h;
    float silhouette=(1.-smoothstep(tip-.065,tip+.075,vUv.x))
      *smoothstep(tip*.32-.08,tip*.32+.04,vUv.x);
    a*=silhouette;
  } else {
    // Facing triangles make the centreline visible through broken fire.
    float span=1.-vUv.y;
    a*=1.-smoothstep(span-.07,span+.03,abs(c.x));
  }

  if (a < 0.005) discard;
  fragColor = vec4(col * a, clamp(a, 0.0, 1.0));
}
`;

// =========================================================================
// 3. GPU-INSTANCED VFX & 3,200+ PARTICLE ENGINE
// =========================================================================

export function createVfx3D(gl) {
  if (!gl) return null;

  const [particleProg, bulletProg, quadProg] = createShaderBatch(gl, [
    [PARTICLE_VS, PARTICLE_FS, 'vfx:particles'],
    [BULLET_VS, BULLET_FS, 'vfx:bullets'],
    [DYNAMIC_QUAD_VS, DYNAMIC_QUAD_FS, 'vfx:quads'],
  ]);
  if (!particleProg || !bulletProg || !quadProg) {
    particleProg?.dispose();
    bulletProg?.dispose();
    quadProg?.dispose();
    return null;
  }

  // Shared unit quad corners [-0.5..+0.5]
  const unitQuadData = new Float32Array([
    -0.5, -0.5,  0.5, -0.5,  0.5,  0.5,
    -0.5, -0.5,  0.5,  0.5, -0.5,  0.5,
  ]);
  const bulletQuadData = new Float32Array([
    -0.5, -1.0,  0.5, -1.0,  0.5,  0.2,
    -0.5, -1.0,  0.5,  0.2, -0.5,  0.2,
  ]);

  // --- Particle VAO (instanced) ---
  const pVao = gl.createVertexArray();
  const pQuadVbo = createBuffer(gl, unitQuadData, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
  const pInstData = new Float32Array(MAX_PARTICLES * PARTICLE_STRIDE_FLOATS);
  const pInstVbo = createBuffer(gl, pInstData, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);

  gl.bindVertexArray(pVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, pQuadVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, pInstVbo);
  const pStrideBytes = PARTICLE_STRIDE_FLOATS * 4;
  for (let loc = 1; loc <= 4; loc += 1) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, pStrideBytes, (loc - 1) * 16);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);

  // --- Bullet VAO (instanced) ---
  const bVao = gl.createVertexArray();
  const bQuadVbo = createBuffer(gl, bulletQuadData, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
  const bInstData = new Float32Array(MAX_BULLETS * BULLET_STRIDE_FLOATS);
  const bInstVbo = createBuffer(gl, bInstData, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);

  gl.bindVertexArray(bVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, bQuadVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, bInstVbo);
  const bStrideBytes = BULLET_STRIDE_FLOATS * 4;
  for (let loc = 1; loc <= 4; loc += 1) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, bStrideBytes, (loc - 1) * 16);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);

  // --- Dynamic 3D Quads VAO (beams, ribbons, ground hazards, vehicles, laser) ---
  const qVao = gl.createVertexArray();
  const qVertData = new Float32Array(MAX_DYNAMIC_QUADS * QUAD_VERTS * QUAD_VERTEX_FLOATS);
  const qVbo = createBuffer(gl, qVertData, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);

  gl.bindVertexArray(qVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, qVbo);
  const qStrideBytes = QUAD_VERTEX_FLOATS * 4;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, qStrideBytes, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, qStrideBytes, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, qStrideBytes, 20);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, qStrideBytes, 36);
  gl.bindVertexArray(null);

  // --- Flat Structure-of-Arrays Particle Pool (zero GC!) ---
  const px = new Float32Array(MAX_PARTICLES);
  const py = new Float32Array(MAX_PARTICLES);
  const pz = new Float32Array(MAX_PARTICLES);
  const pvx = new Float32Array(MAX_PARTICLES);
  const pvy = new Float32Array(MAX_PARTICLES);
  const pvz = new Float32Array(MAX_PARTICLES);
  const pSize = new Float32Array(MAX_PARTICLES);
  const pEndSize = new Float32Array(MAX_PARTICLES);
  const pRot = new Float32Array(MAX_PARTICLES);
  const pSpin = new Float32Array(MAX_PARTICLES);
  const pR = new Float32Array(MAX_PARTICLES);
  const pG = new Float32Array(MAX_PARTICLES);
  const pB = new Float32Array(MAX_PARTICLES);
  const pA = new Float32Array(MAX_PARTICLES);
  const pAge = new Float32Array(MAX_PARTICLES);
  const pLife = new Float32Array(MAX_PARTICLES);
  const pGrav = new Float32Array(MAX_PARTICLES);
  const pDrag = new Float32Array(MAX_PARTICLES);
  const pShape = new Uint8Array(MAX_PARTICLES);
  const pAspect = new Float32Array(MAX_PARTICLES);
  const pBlend = new Uint8Array(MAX_PARTICLES); // 0 = additive, 1 = alpha (smoke/ichor/casings)
  const pBounce = new Uint8Array(MAX_PARTICLES);

  let activeCount = 0;
  let cursor = 0;
  let rngState = 0x51a7f319;
  let weatherAccum = 0;
  let lastDrawCalls = 0;
  let disposed = false;

  function rand() {
    rngState = (rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function spawnParticle(
    x, y, z, vx, vy, vz,
    r, g, b, a,
    size, endSize, life,
    shape = 0, grav = 0, drag = 1.5, aspect = 1.0, blend = 0, bounce = 0
  ) {
    if (life <= 0.01) return;
    let idx;
    if (activeCount < MAX_PARTICLES) {
      idx = activeCount;
      activeCount += 1;
    } else {
      idx = cursor;
      cursor = (cursor + 1) % MAX_PARTICLES;
    }
    px[idx] = x; py[idx] = y; pz[idx] = z;
    pvx[idx] = vx; pvy[idx] = vy; pvz[idx] = vz;
    pR[idx] = r; pG[idx] = g; pB[idx] = b; pA[idx] = a;
    pSize[idx] = size; pEndSize[idx] = endSize;
    pRot[idx] = rand() * Math.PI * 2;
    pSpin[idx] = (rand() - 0.5) * 14.0;
    pAge[idx] = 0;
    pLife[idx] = life;
    pGrav[idx] = grav;
    pDrag[idx] = drag;
    pShape[idx] = shape;
    pAspect[idx] = aspect;
    pBlend[idx] = blend;
    pBounce[idx] = bounce;
  }

  function emitBurst(x, y, z, rgb, count, speed, size, life, shape = 0, grav = -220, blend = 0) {
    for (let i = 0; i < count; i += 1) {
      const a = rand() * Math.PI * 2;
      const elev = (rand() - 0.15) * Math.PI * 0.55;
      const sp = speed * (0.35 + rand() * 0.85);
      const vx = Math.cos(a) * Math.cos(elev) * sp;
      const vy = Math.abs(Math.sin(elev)) * sp * 0.95 + speed * 0.25;
      const vz = Math.sin(a) * Math.cos(elev) * sp;
      const bright = 0.85 + rand() * 0.65;
      spawnParticle(
        x + (rand() - 0.5) * 6,
        y + (rand() - 0.5) * 6,
        z + (rand() - 0.5) * 6,
        vx, vy, vz,
        rgb[0] * bright, rgb[1] * bright, rgb[2] * bright, 0.95,
        size * (0.65 + rand() * 0.7), size * 0.15,
        life * (0.6 + rand() * 0.6),
        shape, grav, 1.8, shape === 1 ? 2.6 : 1.0, blend, shape === 4 ? 1 : 0
      );
    }
  }

  function emitShockRing(x, y, z, rgb, startSize, endSize, life) {
    spawnParticle(
      x, Math.max(0.8, y), z, 0, 0, 0,
      rgb[0] * 1.4, rgb[1] * 1.4, rgb[2] * 1.4, 0.92,
      startSize, endSize, life, 2, 0, 0, 1.0, 0, 0
    );
  }

  const impactPoints=[];
  let impactTime=0;
  function ingestEvents(events, state, opts = {}) {
    if (disposed || !Array.isArray(events) || events.length === 0) return;
    const cameraCfg = opts.cameraCfg || CAMERA_3D;
    const muzzle3D = opts.muzzle3D;
    const reduced = Boolean(opts.reduced);
    const pScale = clamp(finite(opts.particleScale) ?? 1.0, 0.3, 1.25);
    const scaleCount = (reduced ? 0.35 : 1.0) * pScale;

    const maxEvents = Math.min(events.length, 90);
    for (let i = events.length - maxEvents; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev || !ev.type) continue;
      const type = ev.type;

      if (type === 'shot') {
        const isHero = ev.towerType === 'hero' || ev.element != null || finite(ev.angle) != null;
        if (isHero && muzzle3D) {
          const rgb = elemRgbOf(ev.element || state?.gun?.element || 'physical');
          const aim = finite(opts.aimAngle) ?? -Math.PI / 2;
          const dirX = Math.cos(aim);
          const dirZ = Math.sin(aim); // negative Z forward
          // Muzzle sparks
          const sparkN = Math.max(1, Math.round(6 * scaleCount));
          for (let s = 0; s < sparkN; s += 1) {
            const sp = 140 + rand() * 220;
            spawnParticle(
              muzzle3D[0], muzzle3D[1], muzzle3D[2],
              dirX * sp + (rand() - 0.5) * 90,
              (rand() - 0.3) * 65,
              dirZ * sp - 80 + (rand() - 0.5) * 90,
              rgb[0] * 1.9, rgb[1] * 1.8, rgb[2] * 1.6, 0.95,
              5.5, 1.2, 0.14 + rand() * 0.10, 1, -120, 4.5, 2.8, 0, 0
            );
          }
          // Ejected spinning brass shell casing bouncing onto titanium deck!
          if (!reduced && rand() <= pScale) {
            spawnParticle(
              muzzle3D[0] + 6, muzzle3D[1] - 4, muzzle3D[2] + 8,
              48 + rand() * 44, 62 + rand() * 42, 18 + rand() * 24,
              1.0, 0.78, 0.28, 0.95,
              4.2, 3.8, 0.52 + rand() * 0.2, 4, -360, 0.6, 1.6, 1, 1
            );
            // Subtle gunsmoke wisp
            spawnParticle(
              muzzle3D[0], muzzle3D[1] + 2, muzzle3D[2] - 4,
              (rand() - 0.5) * 26, 28 + rand() * 22, -24,
              0.38, 0.44, 0.52, 0.32,
              8, 26, 0.42, 3, 18, 2.2, 1.0, 1, 0
            );
          }
        }
      } else if (type === 'hit') {
        const ex = finite(ev.x);
        const ey = finite(ev.y);
        if (ex == null || ey == null) continue;
        worldTo3DInto(SCRATCH_P0, ex, clamp(ey, cameraCfg.worldMinY, ARENA.fenceY), 16, cameraCfg);
        const rgb = elemRgbOf(ev.element || ev.damageType || ev.skillId);
        const isCrit = Boolean(ev.crit || ev.isCrit || ev.pointBlank);
        if (!admitImpact(impactPoints,ex,ey,isCrit,impactTime)) continue;
        emitBurst(
          SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2],
          rgb,
          Math.max(1, Math.round((isCrit ? 9 : 4) * scaleCount)),
          isCrit ? 175 : 115,
          isCrit ? 6.5 : 4.2,
          isCrit ? 0.34 : 0.22,
          1, -260, 0
        );
        // Dark crimson bio-ichor spray
        if (!reduced && pScale >= 0.5) {
          emitBurst(
            SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2],
            [0.52, 0.04, 0.08],
            Math.max(1, Math.round((isCrit ? 5 : 2) * pScale)),
            110, 5.5, 0.36, 0, -340, 1
          );
        }
      } else if (type === 'xp_orb') {
        // Subtle luminous cyan world-space release sparkle on slain zombie (HUD orb arcs up to XP bar!)
        const ex = finite(ev.x);
        const ey = finite(ev.y);
        if (ex == null || ey == null || reduced) continue;
        worldTo3DInto(SCRATCH_P0, ex, clamp(ey, cameraCfg.worldMinY, ARENA.fenceY), 16, cameraCfg);
        const n = ev.isBoss ? 6 : ev.isElite ? 3 : 2;
        emitBurst(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], [0.22, 1.35, 1.65], Math.max(1, Math.round(n * pScale)), 110, 5.2, 0.28, 0, 40, 0);
      } else if (type === 'kill' || type === 'enemy_kill') {
        const ex = finite(ev.x);
        const ey = finite(ev.y);
        if (ex == null || ey == null) continue;
        worldTo3DInto(SCRATCH_P0, ex, clamp(ey, cameraCfg.worldMinY, ARENA.fenceY), 18, cameraCfg);
        const isBoss = Boolean(ev.isBoss);
        const rgb = isBoss ? ELEM_RGB.crimson : elemRgbOf(ev.element || 'fire');
        emitBurst(
          SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2],
          rgb,
          Math.max(3, Math.round((isBoss ? 48 : 12) * scaleCount)),
          isBoss ? 290 : 155,
          isBoss ? 11.0 : 6.2,
          isBoss ? 0.72 : 0.42,
          1, -240, 0
        );
        emitBurst(
          SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2],
          [0.44, 0.03, 0.06],
          Math.max(2, Math.round((isBoss ? 22 : 6) * scaleCount)),
          140, isBoss ? 12 : 7, 0.48, 0, -360, 1
        );
        emitShockRing(SCRATCH_P0[0], 1.2, SCRATCH_P0[2], rgb, isBoss ? 24 : 10, isBoss ? 210 : 54, isBoss ? 0.55 : 0.28);
      } else if (type === 'skill_cast' || type === 'napalm_blast' || type === 'corpse_explode') {
        const ex = finite(ev.x) ?? 180;
        const ey = clamp(finite(ev.y) ?? 260, cameraCfg.worldMinY, ARENA.fenceY);
        worldTo3DInto(SCRATCH_P0, ex, ey, 16, cameraCfg);
        const sk = String(ev.skillId || type);
        const isCryo = sk.includes('ice') || sk.includes('cryo');
        const isElec = sk.includes('elec') || sk.includes('arc');
        const isEnergy = sk.includes('ray') || sk.includes('laser');
        const rgb = isCryo ? ELEM_RGB.ice : isElec ? ELEM_RGB.electric : isEnergy ? ELEM_RGB.energy : ELEM_RGB.fire;
        const big = sk === 'airstrike' || ev.evolved === true;
        emitBurst(
          SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2],
          rgb,
          Math.max(5, Math.round((big ? 44 : 18) * scaleCount)),
          big ? 310 : 190,
          big ? 11 : 7.5,
          big ? 0.68 : 0.45,
          isCryo ? 5 : 1,
          isCryo ? -110 : -220, 0
        );
        if (!isCryo && !reduced) {
          emitBurst(SCRATCH_P0[0], SCRATCH_P0[1] + 8, SCRATCH_P0[2], [0.18, 0.16, 0.18], Math.max(2, Math.round((big ? 14 : 6) * pScale)), 95, big ? 28 : 16, 0.82, 3, 45, 1);
        }
        emitShockRing(SCRATCH_P0[0], 1.4, SCRATCH_P0[2], rgb, 16, big ? 220 : 120, big ? 0.52 : 0.34);
      } else if (type === 'cryo_shatter' || type === 'reaction') {
        const ex = finite(ev.x) ?? 180;
        const ey = clamp(finite(ev.y) ?? 260, cameraCfg.worldMinY, ARENA.fenceY);
        worldTo3DInto(SCRATCH_P0, ex, ey, 16, cameraCfg);
        const rgb = ev.reaction === 'catalyst' ? ELEM_RGB.lightning : ev.reaction === 'steam' ? [1.0, 0.65, 0.25] : ELEM_RGB.ice;
        emitBurst(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], rgb, Math.max(4, Math.round(16 * scaleCount)), 210, 7.5, 0.48, 5, -180, 0);
        emitShockRing(SCRATCH_P0[0], 1.4, SCRATCH_P0[2], rgb, 12, 110, 0.32);
      } else if (type === 'wall_hit' || type === 'fence_hit' || type === 'wall_immune') {
        const ex = finite(ev.x) ?? HERO_POS.x;
        worldTo3DInto(SCRATCH_P0, ex, ARENA.fenceY - 2, 14, cameraCfg);
        const blocked = type === 'wall_immune' || ev.blockedByImmunity || ev.blockedByShield;
        const rgb = blocked ? ELEM_RGB.ice : ELEM_RGB.crimson;
        emitBurst(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], rgb, Math.max(3, Math.round(14 * scaleCount)), 165, 6.0, 0.38, 1, -220, 0);
        emitShockRing(SCRATCH_P0[0], 1.5, SCRATCH_P0[2], rgb, 14, 96, 0.30);
      } else if (type === 'overdrive_start' || type === 'fence_surge' || type === 'evolution') {
        const p = deriveBattleCameraParams(cameraCfg);
        const rgb = type === 'evolution' ? ELEM_RGB.lightning : ELEM_RGB.overdrive;
        emitBurst(0, p.deckElevationY + 18, p.deckHeroZ, rgb, Math.max(6, Math.round(32 * scaleCount)), 220, 8.5, 0.65, 0, 90, 0);
        emitShockRing(0, 1.5, -10, rgb, 28, 340, 0.56);
      }
    }
  }

  function update(dt, state, cam, opts = {}) {
    if (disposed) return;
    const step = clamp(Number.isFinite(dt) ? dt : 1 / 60, 0, 0.06);
    const reduced = Boolean(opts.reduced);
    const pScale = clamp(finite(opts.particleScale) ?? 1.0, 0.3, 1.25);
    const lighting = opts.lighting || getBiomeLighting(state || 1, Boolean(opts.hasBoss));
    const weather = lighting.weather || 'rain';
    const p = cam?.params || deriveBattleCameraParams(CAMERA_3D);

    impactTime+=step;
    // 1. Ambient Biome Weather Particles (dynamic-quality scaled!)
    if (!reduced && step > 0) {
      const neonP = hexToLinearRgb(lighting.neonPrimary, [0.12, 0.88, 1.0]);
      const neonS = hexToLinearRgb(lighting.neonSecondary, [1.0, 0.16, 0.42]);
      const keyC = hexToLinearRgb(lighting.keyLight, [1.0, 0.72, 0.34]);

      if (weather === 'rain' || weather === 'storm') {
        const isStorm = weather === 'storm';
        const rate = (isStorm ? 360 : 220) * pScale;
        weatherAccum += rate * step;
        const nSpawn = Math.min(28, Math.floor(weatherAccum));
        weatherAccum -= nSpawn;
        for (let i = 0; i < nSpawn; i += 1) {
          const rx = (rand() - 0.5) * 520;
          const rz = p.roadFarZ * (0.04 + rand() * 0.84) + 60;
          const ry = 220 + rand() * 240;
          const tint = rx < 0 ? neonP : neonS;
          spawnParticle(
            rx, ry, rz,
            isStorm ? -95 : -48,
            isStorm ? -780 : -620,
            25,
            0.42 + tint[0] * 0.55, 0.54 + tint[1] * 0.55, 0.68 + tint[2] * 0.55,
            isStorm ? 0.44 : 0.32,
            10 + rand() * 8, 10,
            0.55 + rand() * 0.25,
            1, 0, 0, 3.6, 0, 0
          );
          // Puddle splash rings landing on the wet asphalt!
          if ((i & 3) === 0 && Math.abs(rx) < 178 && rz < -8 && rz > p.roadFarZ * 0.75) {
            spawnParticle(
              rx, 0.6, rz, 0, 0, 0,
              0.45 + tint[0] * 0.7, 0.55 + tint[1] * 0.7, 0.72 + tint[2] * 0.7, 0.42,
              4.0, 18.0 + rand() * 12, 0.34 + rand() * 0.16,
              2, 0, 0, 1.0, 0, 0
            );
          }
        }
      } else if (weather === 'embers') {
        weatherAccum += 120 * pScale * step;
        const nSpawn = Math.min(14, Math.floor(weatherAccum));
        weatherAccum -= nSpawn;
        for (let i = 0; i < nSpawn; i += 1) {
          const rx = (rand() - 0.5) * 440;
          const rz = p.roadFarZ * rand() * 0.82;
          spawnParticle(
            rx, 4 + rand() * 40, rz,
            (rand() - 0.5) * 48, 52 + rand() * 85, (rand() - 0.5) * 35,
            1.4, 0.35 + rand() * 0.45, 0.08, 0.85,
            4.5 + rand() * 4.5, 1.0, 1.4 + rand() * 1.1,
            0, 14, 0.4, 1.0, 0, 0
          );
        }
      } else if (weather === 'snow') {
        weatherAccum += 140 * pScale * step;
        const nSpawn = Math.min(16, Math.floor(weatherAccum));
        weatherAccum -= nSpawn;
        for (let i = 0; i < nSpawn; i += 1) {
          const rx = (rand() - 0.5) * 480;
          const rz = p.roadFarZ * rand() * 0.85 + 60;
          spawnParticle(
            rx, 240 + rand() * 160, rz,
            18 + (rand() - 0.5) * 34, -85 - rand() * 55, (rand() - 0.5) * 20,
            0.78, 0.94, 1.15, 0.58,
            5.0 + rand() * 4.5, 3.0, 2.2 + rand() * 1.2,
            5, 0, 0.2, 1.0, 0, 0
          );
        }
      } else {
        // Neon mist / spores / aurora motes
        weatherAccum += 90 * pScale * step;
        const nSpawn = Math.min(12, Math.floor(weatherAccum));
        weatherAccum -= nSpawn;
        for (let i = 0; i < nSpawn; i += 1) {
          const rx = (rand() - 0.5) * 460;
          const rz = p.roadFarZ * rand() * 0.85;
          const c = (i & 1) === 0 ? neonP : keyC;
          spawnParticle(
            rx, 10 + rand() * 160, rz,
            (rand() - 0.5) * 24, 18 + rand() * 28, (rand() - 0.5) * 20,
            c[0] * 1.3, c[1] * 1.3, c[2] * 1.3, 0.55,
            5.5 + rand() * 4, 2.0, 1.8 + rand() * 1.2,
            0, 0, 0.3, 1.0, 0, 0
          );
        }
      }

      // Continuous rising sparks/embers from active fire hazards, cryo storms, armored vehicles & drones
      const hazards = Array.isArray(state?.hazards) ? state.hazards : [];
      for (let i = 0; i < hazards.length; i += 1) {
        const h = hazards[i];
        if (!h) continue;
        const k = String(h.kind || '');
        if (k === 'wall_fire_moat') {
          const nEmber = Math.max(1, Math.round(3 * pScale));
          for (let e = 0; e < nEmber; e += 1) {
            spawnParticle(
              (rand() - 0.5) * 340, 6 + rand() * 12, -8 + (rand() - 0.5) * 14,
              (rand() - 0.5) * 32, 75 + rand() * 95, (rand() - 0.5) * 26,
              1.6, 0.45 + rand() * 0.4, 0.08, 0.88,
              6.5, 1.5, 0.42 + rand() * 0.28, 0, 45, 1.2, 1.0, 0, 0
            );
          }
        } else if (k === 'fuel_fire' || k === 'thermo_fire') {
          if (rand() < 0.7 * pScale) {
            const rad = finite(h.radius) ?? 50;
            worldTo3DInto(SCRATCH_P0, (finite(h.x) ?? 180) + (rand() - 0.5) * rad * 1.3, clamp((finite(h.y) ?? 300) + (rand() - 0.5) * rad, 0, ARENA.fenceY), 4, CAMERA_3D);
            spawnParticle(
              SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2],
              (rand() - 0.5) * 34, 65 + rand() * 85, (rand() - 0.5) * 34,
              1.5, 0.38 + rand() * 0.35, 0.06, 0.85,
              8.0, 2.0, 0.48 + rand() * 0.3, 0, 35, 1.0, 1.0, 0, 0
            );
          }
        } else if (k === 'ice_storm') {
          if (rand() < 0.6 * pScale) {
            const rad = finite(h.radius) ?? 58;
            worldTo3DInto(SCRATCH_P0, (finite(h.x) ?? 180) + (rand() - 0.5) * rad * 1.4, clamp((finite(h.y) ?? 260) + (rand() - 0.5) * rad, 0, ARENA.fenceY), 4 + rand() * 30, CAMERA_3D);
            spawnParticle(
              SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2],
              (rand() - 0.5) * 55, 22 + rand() * 35, (rand() - 0.5) * 55,
              0.35, 1.25, 1.65, 0.78,
              6.5, 1.8, 0.55, 5, -18, 0.8, 1.0, 0, 0
            );
          }
        } else if (k === 'armored_car' || k === 'heavy_tank' || k === 'scorched_train') {
          // Crisp wheel/plow & exhaust sparks trailing behind charging armored vehicle!
          if (rand() < 0.85 * pScale) {
            const hx = finite(h.x) ?? 180;
            const hy = clamp(finite(h.y) ?? 320, CAMERA_3D.worldMinY, ARENA.fenceY);
            const wheelSide = rand() < 0.5 ? -1 : 1;
            const hw = clamp((finite(h.width) ?? 46) * 0.42, 16, 44);
            worldTo3DInto(SCRATCH_P0, hx, hy, 4, CAMERA_3D);
            const isTrain = k === 'scorched_train';
            spawnParticle(
              SCRATCH_P0[0] + wheelSide * hw, 3 + rand() * 6, SCRATCH_P0[2] + 18 + rand() * 14,
              wheelSide * (30 + rand() * 55), 32 + rand() * 68, 95 + rand() * 120,
              isTrain ? 1.8 : 1.55, isTrain ? 0.52 : 0.92, isTrain ? 0.12 : 0.28, 0.92,
              4.8, 1.2, 0.24 + rand() * 0.16, 1, -280, 1.6, 2.4, 0, 1
            );
            // Dark diesel/exhaust smoke puff behind vehicle
            if (rand() < 0.35) {
              spawnParticle(
                SCRATCH_P0[0] + wheelSide * hw * 0.5, 18, SCRATCH_P0[2] + 28,
                (rand() - 0.5) * 20, 42 + rand() * 28, 35,
                isTrain ? 0.42 : 0.22, isTrain ? 0.22 : 0.24, 0.26, 0.34,
                9, 24, 0.48, 3, 25, 1.8, 1.0, 1, 0
              );
            }
          }
        } else if (k === 'repair_drone') {
          // Rising emerald nanite weld sparks below repair drone
          if (rand() < 0.55 * pScale) {
            worldTo3DInto(SCRATCH_P0, finite(h.x) ?? 180, clamp(finite(h.y) ?? 240, 0, ARENA.fenceY), 4, CAMERA_3D);
            spawnParticle(
              SCRATCH_P0[0] + (rand() - 0.5) * 18, 4 + rand() * 14, SCRATCH_P0[2] + (rand() - 0.5) * 16,
              (rand() - 0.5) * 24, 48 + rand() * 44, (rand() - 0.5) * 20,
              0.32, 1.65, 0.85, 0.85,
              4.2, 1.0, 0.36, 0, 18, 1.2, 1.0, 0, 0
            );
          }
        }
      }

      // Progressive Damaged Rampart Wall Sparks (< 70% / < 40% / < 20% Wall HP!)
      const fence = state?.fence;
      if (fence && Number.isFinite(fence.hp) && Number.isFinite(fence.maxHp) && fence.maxHp > 0) {
        const hpRatio = clamp(fence.hp / fence.maxHp, 0, 1);
        if (hpRatio < 0.70) {
          const sparkChance = (hpRatio < 0.20 ? 0.58 : hpRatio < 0.40 ? 0.30 : 0.14) * pScale;
          if (rand() < sparkChance) {
            const sx = (rand() - 0.5) * 320;
            const sy = 10 + rand() * 24;
            const sz = 16 + (sy / 34) * (p.parapetFrontZ - 14);
            const isElec = rand() < 0.42;
            spawnParticle(
              sx, sy, sz,
              (rand() - 0.5) * 85, 45 + rand() * 95, -45 - rand() * 65,
              isElec ? 0.42 : 1.85, isElec ? 1.45 : 0.72, isElec ? 1.95 : 0.16, 0.94,
              4.6, 1.0, 0.28 + rand() * 0.22, 1, -300, 1.2, 2.4, 0, 1
            );
          }
        }
      }

      // Overdrive rising energy sparks around Hero deck
      if ((state?.overdrive?.activeTimer || 0) > 0) {
        const nOd = Math.max(1, Math.round(2 * pScale));
        for (let e = 0; e < nOd; e += 1) {
          const ang = rand() * Math.PI * 2;
          const c = (e & 1) === 0 ? ELEM_RGB.overdrive : ELEM_RGB.lightning;
          spawnParticle(
            Math.cos(ang) * 52, p.deckElevationY + 2, p.deckHeroZ + Math.sin(ang) * 26,
            0, 95 + rand() * 70, 0,
            c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, 0.82,
            5.5, 1.5, 0.45, 1, 20, 0.5, 2.5, 0, 0
          );
        }
      }
    }

    // 2. Simulate all active particles in-place (swap-with-last removal, zero GC!)
    let i = 0;
    while (i < activeCount) {
      const nextAge = pAge[i] + step;
      if (nextAge >= pLife[i]) {
        activeCount -= 1;
        if (i < activeCount) {
          px[i] = px[activeCount]; py[i] = py[activeCount]; pz[i] = pz[activeCount];
          pvx[i] = pvx[activeCount]; pvy[i] = pvy[activeCount]; pvz[i] = pvz[activeCount];
          pSize[i] = pSize[activeCount]; pEndSize[i] = pEndSize[activeCount];
          pRot[i] = pRot[activeCount]; pSpin[i] = pSpin[activeCount];
          pR[i] = pR[activeCount]; pG[i] = pG[activeCount]; pB[i] = pB[activeCount]; pA[i] = pA[activeCount];
          pAge[i] = pAge[activeCount]; pLife[i] = pLife[activeCount];
          pGrav[i] = pGrav[activeCount]; pDrag[i] = pDrag[activeCount];
          pShape[i] = pShape[activeCount]; pAspect[i] = pAspect[activeCount];
          pBlend[i] = pBlend[activeCount]; pBounce[i] = pBounce[activeCount];
        }
        continue;
      }
      pAge[i] = nextAge;
      const damp = Math.max(0, 1 - pDrag[i] * step);
      pvx[i] *= damp;
      pvy[i] = pvy[i] * damp + pGrav[i] * step;
      pvz[i] *= damp;
      px[i] += pvx[i] * step;
      py[i] += pvy[i] * step;
      pz[i] += pvz[i] * step;
      pRot[i] += pSpin[i] * step;

      if (pBounce[i]) {
        const floorY = pz[i] > p.parapetFrontZ ? p.deckElevationY + 1 : 1;
        if (py[i] < floorY) {
          py[i] = floorY;
          pvy[i] = Math.abs(pvy[i]) * 0.42;
          pvx[i] *= 0.65;
          pvz[i] *= 0.65;
        }
      } else if (pShape[i] === 1 && py[i] < 0.5 && pvy[i] < -200) {
        // Raindrop hit asphalt — expire quickly
        pAge[i] = pLife[i];
      }
      i += 1;
    }
  }

  // --- Dynamic Batched Quad Writer Helper ---
  let qCount = 0;

  function resetQuads() {
    qCount = 0;
  }

  function pushQuad(
    x0, y0, z0, u0, v0,
    x1, y1, z1, u1, v1,
    x2, y2, z2, u2, v2,
    x3, y3, z3, u3, v3,
    r, g, b, a, mode
  ) {
    if (qCount >= MAX_DYNAMIC_QUADS) return;
    let o = qCount * QUAD_VERTS * QUAD_VERTEX_FLOATS;
    // Triangle 1: 0, 1, 2
    qVertData[o++] = x0; qVertData[o++] = y0; qVertData[o++] = z0; qVertData[o++] = u0; qVertData[o++] = v0;
    qVertData[o++] = r;  qVertData[o++] = g;  qVertData[o++] = b;  qVertData[o++] = a;  qVertData[o++] = mode;

    qVertData[o++] = x1; qVertData[o++] = y1; qVertData[o++] = z1; qVertData[o++] = u1; qVertData[o++] = v1;
    qVertData[o++] = r;  qVertData[o++] = g;  qVertData[o++] = b;  qVertData[o++] = a;  qVertData[o++] = mode;

    qVertData[o++] = x2; qVertData[o++] = y2; qVertData[o++] = z2; qVertData[o++] = u2; qVertData[o++] = v2;
    qVertData[o++] = r;  qVertData[o++] = g;  qVertData[o++] = b;  qVertData[o++] = a;  qVertData[o++] = mode;

    // Triangle 2: 0, 2, 3
    qVertData[o++] = x0; qVertData[o++] = y0; qVertData[o++] = z0; qVertData[o++] = u0; qVertData[o++] = v0;
    qVertData[o++] = r;  qVertData[o++] = g;  qVertData[o++] = b;  qVertData[o++] = a;  qVertData[o++] = mode;

    qVertData[o++] = x2; qVertData[o++] = y2; qVertData[o++] = z2; qVertData[o++] = u2; qVertData[o++] = v2;
    qVertData[o++] = r;  qVertData[o++] = g;  qVertData[o++] = b;  qVertData[o++] = a;  qVertData[o++] = mode;

    qVertData[o++] = x3; qVertData[o++] = y3; qVertData[o++] = z3; qVertData[o++] = u3; qVertData[o++] = v3;
    qVertData[o++] = r;  qVertData[o++] = g;  qVertData[o++] = b;  qVertData[o++] = a;  qVertData[o++] = mode;

    qCount += 1;
  }

  function pushGroundDisc(cx, cy, cz, rx, rz, r, g, b, a, mode) {
    pushQuad(
      cx - rx, cy, cz - rz, 0, 0,
      cx + rx, cy, cz - rz, 1, 0,
      cx + rx, cy, cz + rz, 1, 1,
      cx - rx, cy, cz + rz, 0, 1,
      r, g, b, a, mode
    );
  }

  function pushBeamRibbon(ax, ay, az, bx, by, bz, halfW, camEye, r, g, b, a, mode) {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const mx = (ax + bx) * 0.5;
    const my = (ay + by) * 0.5;
    const mz = (az + bz) * 0.5;
    const vx = camEye[0] - mx;
    const vy = camEye[1] - my;
    const vz = camEye[2] - mz;
    let sx = dy * vz - dz * vy;
    let sy = dz * vx - dx * vz;
    let sz = dx * vy - dy * vx;
    const sLen = Math.hypot(sx, sy, sz);
    if (sLen > 1e-4) {
      sx = (sx / sLen) * halfW;
      sy = (sy / sLen) * halfW;
      sz = (sz / sLen) * halfW;
    } else {
      sx = halfW; sy = 0; sz = 0;
    }
    pushQuad(
      ax - sx, ay - sy, az - sz, 0, 0,
      ax + sx, ay + sy, az + sz, 1, 0,
      bx + sx, by + sy, bz + sz, 1, 1,
      bx - sx, by - sy, bz - sz, 0, 1,
      r, g, b, a, mode
    );
  }

  function flushQuads(cam, time, additive = true) {
    if (qCount <= 0) return 0;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    if (additive) {
      gl.blendFunc(gl.ONE, gl.ONE);
    } else {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.disable(gl.CULL_FACE);

    quadProg.use();
    gl.uniformMatrix4fv(quadProg.uniform('uViewProj'), false, cam.viewProj);
    gl.uniform1f(quadProg.uniform('uTime'), time);

    gl.bindVertexArray(qVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, qVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, qVertData.subarray(0, qCount * QUAD_VERTS * QUAD_VERTEX_FLOATS));
    gl.drawArrays(gl.TRIANGLES, 0, qCount * QUAD_VERTS);
    gl.bindVertexArray(null);
    return 1;
  }

  function flankRegion(x0,x1,y0,y1,tint,alpha,mode,cfg) {
    if (Math.abs(y1-y0)<.001) return;
    const a=worldTo3DInto(SCRATCH_P0,x0,y0,.84,cfg);
    const b=worldTo3DInto(SCRATCH_P1,x1,y1,.84,cfg);
    pushQuad(a[0],a[1],a[2],0,0,b[0],a[1],a[2],1,0,
      b[0],b[1],b[2],1,1,a[0],b[1],b[2],0,1,
      tint[0],tint[1],tint[2],alpha,mode);
  }

  function flankWarning(lane,cfg) {
    const {left:l,right:r,center:x,front:y}=lane;
    const hot=lane.urgent ? [1.78,.15,.065] : [1.48,.42,.045];
    const ready=[.24,1.44,.95];
    flankRegion(l,r,0,y,hot,.91,10,cfg);
    flankRegion(l,r,y,ARENA.fenceY,ready,.91,10,cfg);
    for(const at of [116,238,354,444]) {
      const tint=at>=y ? ready : hot;
      const h=16.8-at*.017;
      const w=25-at*.019;
      flankRegion(l+3,l+w,at-h,at+h,tint,1.3,11,cfg);
      flankRegion(r-3,r-w,at-h,at+h,tint,1.3,11,cfg);
    }
    flankRegion(x-19,x+19,69,96,y<=83?ready:hot,1.22,12,cfg);
    flankRegion(x-10,x+10,465,457,y<=462?ready:hot,1.22,12,cfg);
  }

  /**
   * Pass 1 (BEFORE Actors): 3D Ground Hazards, Legacy Clouds, Fire Pools, Frost Fields,
   * Airstrike Markers, Armored Vehicles & Manual Aim Holographic Ground Reticle.
   */
  function renderGroundVfx(cam, state, time, opts = {}) {
    if (disposed || !cam || !state) return 0;
    const cameraCfg = opts.cameraCfg || CAMERA_3D;
    let draws = 0;
    resetQuads();

    // Submit before disposable effects so a full queue cannot suppress a
    // crossing or misrepresent a blackout. Share the normal additive pass.
    if (state.missionView?.links) for(const beam of state.missionView.links) {
      const a=worldTo3DInto(SCRATCH_P0,beam.x0,beam.y0,beam.z0,cameraCfg);
      const b=worldTo3DInto(SCRATCH_P1,beam.x1,beam.y1,beam.z1,cameraCfg);
      const tint=beam.hue;
      pushBeamRibbon(a[0],a[1],a[2],b[0],b[1],b[2],beam.width,cam.eye,
        (tint>>>16)/255,((tint>>>8)&255)/255,(tint&255)/255,beam.gain,0);
    }
    const lane=sideBattery(state);
    if (lane) flankWarning(lane,cameraCfg);
    const band=beaconBand(state);
    const gates=railGates(state);
    if (band) {
      const {x0,x1,u0,u1}=band;
      const a=worldTo3DInto(SCRATCH_P0,x0,0,.68,cameraCfg);
      const b=worldTo3DInto(SCRATCH_P1,x1,ARENA.fenceY,.68,cameraCfg);
      pushQuad(a[0],a[1],a[2],u0,0, b[0],a[1],a[2],u1,0,
        b[0],b[1],b[2],u1,1, a[0],b[1],b[2],u0,1,
        .14,1.,.87,.82,8);
    }
    if (gates) for(const y of gates) {
      const a=worldTo3DInto(SCRATCH_P0,0,y-5,.74,cameraCfg);
      const b=worldTo3DInto(SCRATCH_P1,ARENA.width,y+5,.74,cameraCfg);
      pushQuad(a[0],a[1],a[2],0,0,b[0],a[1],a[2],1,0,
        b[0],b[1],b[2],1,1,a[0],b[1],b[2],0,1,
        .96,.29,.033,.87,9);
    }

    // 1. Legacy ground clouds
    const clouds = Array.isArray(state.clouds) ? state.clouds : [];
    for (let i = 0; i < clouds.length; i += 1) {
      const c = clouds[i];
      if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
      const rad = clamp(finite(c.radius) ?? finite(c.range) ?? 40, 10, 130);
      const wy = clamp(c.y, cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, c.x, wy, 1.0, cameraCfg);
      const k = String(c.type || c.kind || c.element || '').toLowerCase();
      const isFire = k.includes('fire') || k.includes('napalm');
      const isIce = k.includes('ice') || k.includes('frost');
      const rgb = isFire ? ELEM_RGB.fire : isIce ? ELEM_RGB.ice : ELEM_RGB.poison;
      const zSpan = rad * 2.2;
      pushGroundDisc(SCRATCH_P0[0], 1.1, SCRATCH_P0[2], rad * 1.15, zSpan, rgb[0] * 1.3, rgb[1] * 1.3, rgb[2] * 1.3, 0.72, isFire ? 2 : 3);
    }

    // 2. Ground Hazards (`fuel_fire`, `thermo_fire`, `ice_storm`, `electro_field`, `frag_mine`, `airstrike_marker`, vehicles)
    const hazards = Array.isArray(state.hazards) ? state.hazards : [];
    for (let i = 0; i < hazards.length; i += 1) {
      const h = hazards[i];
      if (!h) continue;
      const k = String(h.kind || '');
      const hx = finite(h.x) ?? 180;
      const hy = clamp(finite(h.y) ?? 300, cameraCfg.worldMinY, ARENA.fenceY);
      const rad = clamp(finite(h.radius) ?? 55, 16, 150);
      const maxT = finite(h.maxTimer) ?? finite(h.duration) ?? 2;
      const curT = finite(h.timer) ?? finite(h.life) ?? maxT;
      const fade = maxT > 0 ? clamp((curT / maxT) * 2.5, 0.25, 1.0) : 1.0;

      if (k === 'fuel_fire' || k === 'thermo_fire') {
        worldTo3DInto(SCRATCH_P0, hx, hy, 1.2, cameraCfg);
        const mode=opts.reduced ? 1.875 : 2.02+clamp((maxT-curT)*.01,0,.42);
        pushGroundDisc(SCRATCH_P0[0], 1.3, SCRATCH_P0[2], rad * 1.15, rad * 2.2, 1.28, 0.34, 0.06, 0.78 * fade * (h.vfxWeight??1), mode);
      } else if (k === 'ice_storm') {
        worldTo3DInto(SCRATCH_P0, hx, hy, 1.2, cameraCfg);
        pushGroundDisc(SCRATCH_P0[0], 1.3, SCRATCH_P0[2], rad * 1.18, rad * 2.2, 0.22, 0.92, 1.30, 0.72 * fade, 3);
      } else if (k === 'electro_field') {
        worldTo3DInto(SCRATCH_P0, hx, hy, 1.2, cameraCfg);
        pushGroundDisc(SCRATCH_P0[0], 1.3, SCRATCH_P0[2], rad * 1.12, rad * 2.1, 0.32, 0.86, 1.38, 0.72 * fade, 4);
      } else if (k === 'electric_fence') {
        pushQuad(
          -176, 1.8, -16, 0, 0,
          176, 1.8, -16, 1, 0,
          176, 1.8, 4, 1, 1,
          -176, 1.8, 4, 0, 1,
          0.32, 0.92, 1.48, 0.76 * fade, 1
        );
      } else if (k === 'frag_mine') {
        // RAZOR-THIN tactical laser trip-ring ONLY (zero opaque red blob — PBR steel mine renders in actors3d!)
        worldTo3DInto(SCRATCH_P0, hx, hy, 1.0, cameraCfg);
        const pulse = 0.72 + 0.28 * Math.sin(time * 7.5 + i);
        pushGroundDisc(SCRATCH_P0[0], 1.05, SCRATCH_P0[2], rad * 0.84, rad * 1.45, 1.38, 0.16, 0.18, 0.54 * pulse, 7);
      } else if (k === 'airstrike_marker') {
        worldTo3DInto(SCRATCH_P0, hx, hy, 1.5, cameraCfg);
        const isNuke = h.evolved === true || h.tacticalNuke === true;
        pushGroundDisc(SCRATCH_P0[0], 1.6, SCRATCH_P0[2], rad * 1.15, rad * 2.2, isNuke ? 1.48 : 1.28, isNuke ? 0.42 : 0.14, 0.16, 0.78, 4);
      } else if (k === 'armored_car' || k === 'heavy_tank' || k === 'scorched_train') {
        // Crisp twin volumetric headlight beams sweeping wet asphalt ahead (PBR armor chassis renders in actors3d!)
        worldTo3DInto(SCRATCH_P0, hx, hy, 6, cameraCfg);
        const hw = clamp((finite(h.width) ?? 46) * 0.52, 18, 62);
        const hl = k === 'scorched_train' ? 110 : 66;
        const headCol = k === 'scorched_train' ? [1.45, 0.58, 0.14] : [0.76, 1.28, 1.55];
        pushBeamRibbon(SCRATCH_P0[0] - hw * 0.48, 11, SCRATCH_P0[2] - hl * 0.45, SCRATCH_P0[0] - hw * 0.85, 2.2, SCRATCH_P0[2] - hl * 2.0, 14, cam.eye, headCol[0], headCol[1], headCol[2], 0.46, 0);
        pushBeamRibbon(SCRATCH_P0[0] + hw * 0.48, 11, SCRATCH_P0[2] - hl * 0.45, SCRATCH_P0[0] + hw * 0.85, 2.2, SCRATCH_P0[2] - hl * 2.0, 14, cam.eye, headCol[0], headCol[1], headCol[2], 0.46, 0);
        if (k === 'scorched_train') {
          // Subtle molten rail-blaze wake BEHIND the locomotive
          pushGroundDisc(SCRATCH_P0[0], 1.4, SCRATCH_P0[2] + 34, hw * 0.85, 44, 1.38, 0.34, 0.06, 0.56, 2);
        }
      }
    }

    // Legacy arsenal sweepers: twin headlight beams ONLY (PBR armored_car renders in actors3d!)
    const sweepers = Array.isArray(state.arsenal?.sweepers) ? state.arsenal.sweepers : [];
    for (let i = 0; i < sweepers.length; i += 1) {
      const sw = sweepers[i];
      if (!sw || !Number.isFinite(sw.x) || !Number.isFinite(sw.y)) continue;
      worldTo3DInto(SCRATCH_P0, sw.x, clamp(sw.y, cameraCfg.worldMinY, ARENA.fenceY), 4, cameraCfg);
      const hw = (sw.halfWidth || 34) * 0.65;
      pushBeamRibbon(SCRATCH_P0[0] - hw * 0.5, 10, SCRATCH_P0[2] - 26, SCRATCH_P0[0] - hw * 0.85, 2, SCRATCH_P0[2] - 120, 13, cam.eye, 0.72, 1.25, 1.55, 0.44, 0);
      pushBeamRibbon(SCRATCH_P0[0] + hw * 0.5, 10, SCRATCH_P0[2] - 26, SCRATCH_P0[0] + hw * 0.85, 2, SCRATCH_P0[2] - 120, 13, cam.eye, 0.72, 1.25, 1.55, 0.44, 0);
    }

    // 3. Manual Aim 3D Holographic Ground Lock-On Reticle
    const manualAim = state.manualAim;
    if (manualAim && manualAim.active === true && finite(manualAim.x) != null && finite(manualAim.y) != null) {
      const ay = clamp(manualAim.y, cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, manualAim.x, ay, 1.8, cameraCfg);
      const locked = Boolean(opts.manualAimLocked);
      const ac = locked ? [1.45, 0.14, 0.28] : elemRgbOf(state.gun?.element || 'physical');
      const rSize = locked ? 34 : 28;
      pushGroundDisc(SCRATCH_P0[0], 2.0, SCRATCH_P0[2], rSize, rSize * 1.9, ac[0] * 1.18, ac[1] * 1.18, ac[2] * 1.18, 0.85, 4);
    }

    // 4. Active Run Effect ground rings (`freeze_nova`, `shockwave`, `crate_drop` landing pad)
    const runEffects = Array.isArray(state.effects) ? state.effects : [];
    for (let i = 0; i < runEffects.length; i += 1) {
      const ef = runEffects[i];
      if (!ef || !Number.isFinite(ef.x) || !Number.isFinite(ef.y)) continue;
      const maxT = finite(ef.maxTimer) ?? 0.35;
      const curT = finite(ef.timer) ?? maxT;
      const ratio = maxT > 0 ? clamp(curT / maxT, 0, 1) : 0.7;
      const prog = 1 - ratio;
      const wy = clamp(ef.y, cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, ef.x, wy, 1.5, cameraCfg);
      if (ef.kind === 'freeze_nova') {
        const rad = clamp(finite(ef.radius) ?? 56, 20, 130) * (0.3 + prog * 0.95);
        pushGroundDisc(SCRATCH_P0[0], 1.6, SCRATCH_P0[2], rad * 1.1, rad * 2.1, 0.26, 0.98, 1.42, 0.78 * ratio, 3);
      } else if (ef.kind === 'shockwave') {
        const rad = clamp(finite(ef.radius) ?? 120, 36, 240) * (0.25 + prog * 0.95);
        pushGroundDisc(SCRATCH_P0[0], 1.8, SCRATCH_P0[2], rad * 1.15, rad * 2.0, 0.24, 1.08, 1.48, 0.80 * ratio, 4);
      } else if (ef.kind === 'crate_drop') {
        pushGroundDisc(SCRATCH_P0[0], 1.8, SCRATCH_P0[2], 28, 48, 1.32, 0.96, 0.20, 0.75 * ratio, 4);
      }
    }

    draws += flushQuads(cam, time, true);
    lastDrawCalls = draws;
    return draws;
  }

  /**
   * Pass 2 (AFTER Actors & Rampart): GPU-Instanced 3D Bullets, Volumetric Orbital Beams,
   * Jagged 3D Lightning Ribbons, Swirling Cyclones, Drone Targeting Lasers, Aegis Shield Dome,
   * Descending Manual Aim Optical Laser Sight, and ALL GPU Particles!
   */
  function renderVolumetricVfx(cam, state, time, opts = {}) {
    if (disposed || !cam) return 0;
    const cameraCfg = opts.cameraCfg || CAMERA_3D;
    const muzzle3D = opts.muzzle3D;
    const reduced = Boolean(opts.reduced);
    const overdriveActive = Boolean((state?.overdrive?.activeTimer || 0) > 0);
    let draws = 0;

    // ------------------------------------------------------------------
    // A. GPU-INSTANCED 3D VOLUMETRIC BULLETS & ELEMENTAL TRACER BOLTS
    //    (PBR warheads render in actors3d; here they get ONLY a sleek trailing wake!)
    // ------------------------------------------------------------------
    const enemies = Array.isArray(state?.enemies) ? state.enemies : [];
    const enemiesById = Object.create(null);
    for (let i = 0; i < enemies.length; i += 1) {
      const en = enemies[i];
      if (en && en.id != null) enemiesById[en.id] = en;
    }

    const projectiles = Array.isArray(state?.projectiles) ? state.projectiles : [];
    let bulletCount = 0;
    const shotStart = Math.max(0, projectiles.length - MAX_BULLETS);
    for (let i = shotStart; i < projectiles.length && bulletCount < MAX_BULLETS; i += 1) {
      const pr = projectiles[i];
      if (!pr || !Number.isFinite(pr.x) || !Number.isFinite(pr.y)) continue;
      if (finite(pr.life) != null && pr.life <= 0) continue;

      const target = pr.targetId != null ? enemiesById[pr.targetId] : null;
      computeProjectile3DInto(SCRATCH_P0, pr, muzzle3D, cameraCfg, target);
      // Compute true 3D tangent velocity direction
      const vx = finite(pr.vx) ?? 0;
      const vy = finite(pr.vy) ?? (isEnemyProjectile(pr) ? 180 : -460);
      const speed = Math.hypot(vx, vy) || 1;
      const dtStep = 14 / speed;
      const prevFake = { ...pr, x: pr.x - vx * dtStep, y: pr.y - vy * dtStep };
      computeProjectile3DInto(SCRATCH_P1, prevFake, muzzle3D, cameraCfg, target);

      let dx = SCRATCH_P0[0] - SCRATCH_P1[0];
      let dy = SCRATCH_P0[1] - SCRATCH_P1[1];
      let dz = SCRATCH_P0[2] - SCRATCH_P1[2];
      const dLen = Math.hypot(dx, dy, dz);
      if (dLen > 1e-4) {
        dx /= dLen; dy /= dLen; dz /= dLen;
      } else {
        dx = 0; dy = -0.05; dz = isEnemyProjectile(pr) ? 1 : -1;
      }

      const rgb = projectileRgb(pr, overdriveActive);
      const k = String(pr.kind || '');
      const isCrit = Boolean(pr.crit || pr.isCrit);
      const incoming = isEnemyProjectile(pr) && (k==='boss_bolt' || pr.projectileKind==='chaos_bolt');
      const isBlade = k === 'air_blade';
      const isIce = k === 'dry_ice' || k === 'dry_ice_shard' || k === 'glacier';
      const isMissile = k === 'thermobaric' || k === 'interceptor_missile';
      const isPbrOrdnance = !isEnemyProjectile(pr) && (isMissile || isIce || isBlade);
      const vScale = clamp(finite(pr.visualScale) ?? 1, 0.7, 2.0);

      // For PBR warheads/spears/blades, offset thruster wake BEHIND the sprite so the sharp 256px sprite stays 100% crisp!
      const backShift = isPbrOrdnance ? (isMissile ? 12 : isBlade ? 8 : 10) * vScale : 0;
      const trailLen = isPbrOrdnance
        ? (isMissile ? 40 : isBlade ? 24 : 30) * vScale
        : (isCrit ? 52 : overdriveActive ? 50 : 38) * vScale;
      const thick = isPbrOrdnance
        ? (isMissile ? 3.4 : isBlade ? 4.4 : 2.6) * vScale
        : (isCrit ? 5.5 : 4.2) * vScale;
      const boost = isPbrOrdnance ? 0.95 : (isCrit ? 1.45 : overdriveActive ? 1.35 : 1.18);
      const alpha = isPbrOrdnance ? (isMissile ? 0.62 : 0.44) : 0.88;

      const o = bulletCount * BULLET_STRIDE_FLOATS;
      bInstData[o] = SCRATCH_P0[0] - dx * backShift;
      bInstData[o + 1] = SCRATCH_P0[1] - dy * backShift;
      bInstData[o + 2] = SCRATCH_P0[2] - dz * backShift;
      bInstData[o + 3] = incoming ? 22 : trailLen;

      bInstData[o + 4] = dx;
      bInstData[o + 5] = dy;
      bInstData[o + 6] = dz;
      bInstData[o + 7] = incoming ? 10 : thick;

      bInstData[o + 8] = rgb[0] * boost;
      bInstData[o + 9] = rgb[1] * boost;
      bInstData[o + 10] = rgb[2] * boost;
      bInstData[o+11]=isEnemyProjectile(pr) ? alpha
        : alpha*(.42+.58*visibilityGain(state.effectFocus,pr.x,pr.y));

      bInstData[o + 12] = Math.min(1.65, rgb[0] * 0.55 + 0.95);
      bInstData[o + 13] = Math.min(1.65, rgb[1] * 0.55 + 0.92);
      bInstData[o + 14] = Math.min(1.65, rgb[2] * 0.55 + 0.88);
      bInstData[o + 15] = incoming ? 4.0 : isBlade ? 0.0 : isIce ? 1.0 : isMissile ? 3.0 : 0.0;

      bulletCount += 1;
    }

    if (bulletCount > 0) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.disable(gl.CULL_FACE);

      bulletProg.use();
      gl.uniformMatrix4fv(bulletProg.uniform('uViewProj'), false, cam.viewProj);
      gl.uniform3fv(bulletProg.uniform('uCamPos'), cam.eye);

      gl.bindVertexArray(bVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, bInstVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, bInstData.subarray(0, bulletCount * BULLET_STRIDE_FLOATS));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, bulletCount);
      gl.bindVertexArray(null);
      draws += 1;
    }

    // ------------------------------------------------------------------
    // B. 3D VOLUMETRIC BEAMS, LIGHTNING, CYCLONES, DRONE LASERS, SHIELD & LASER
    // ------------------------------------------------------------------
    resetQuads();

    // 1. Descending 3D Manual Aim Optical Laser Sight from Hero Barrel Muzzle!
    const manualAim = state?.manualAim;
    if (manualAim && manualAim.active === true && muzzle3D && finite(manualAim.x) != null && finite(manualAim.y) != null) {
      const ay = clamp(manualAim.y, cameraCfg.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_P0, manualAim.x, ay, 4, cameraCfg);
      const locked = Boolean(opts.manualAimLocked);
      const ac = locked ? [1.55, 0.14, 0.30] : elemRgbOf(state.gun?.element || 'physical');
      pushBeamRibbon(
        muzzle3D[0], muzzle3D[1], muzzle3D[2],
        SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2],
        locked ? 4.4 : 3.4,
        cam.eye, ac[0] * 1.15, ac[1] * 1.15, ac[2] * 1.15, 0.78, 0
      );
    }

    // 2. Overhead Hazards (`high_energy_ray`, `high_energy_wave`, `guided_laser`, `cyclone`, `airstrike_blast`, `drone` laser)
    const hazards = Array.isArray(state?.hazards) ? state.hazards : [];
    for (let i = 0; i < hazards.length; i += 1) {
      const h = hazards[i];
      if (!h) continue;
      const k = String(h.kind || '');
      const hx = finite(h.x) ?? 180;
      const hy = clamp(finite(h.y) ?? 260, cameraCfg.worldMinY, ARENA.fenceY);
      const maxT = finite(h.maxTimer) ?? finite(h.duration) ?? 1.2;
      const curT = finite(h.timer) ?? finite(h.life) ?? maxT;
      const fade = maxT > 0 ? clamp((curT / maxT) * 2.2, 0.2, 1.0) : 1.0;

      if (k === 'high_energy_ray' || k === 'high_energy_wave') {
        const ty = clamp(finite(h.ty) ?? hy, 0, ARENA.fenceY);
        const w = clamp(finite(h.width) ?? 34, 18, 220);
        const isWave = k === 'high_energy_wave' || h.evolved === true;
        const c = isWave ? [1.45, 0.22, 1.25] : [0.18, 1.25, 1.55];
        worldTo3DInto(SCRATCH_P0, hx, ty, 6, cameraCfg);
        worldTo3DInto(SCRATCH_P1, hx, Math.max(0, ty - 280), 420, cameraCfg);
        pushBeamRibbon(SCRATCH_P1[0], SCRATCH_P1[1], SCRATCH_P1[2], SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], w * 0.65, cam.eye, c[0], c[1], c[2], 0.80 * fade, 0);
        pushGroundDisc(SCRATCH_P0[0], 2.4, SCRATCH_P0[2], w * 1.15, w * 2.0, c[0], c[1], c[2], 0.72 * fade, 6);
      } else if (k === 'guided_laser') {
        worldTo3DInto(SCRATCH_P0, hx, hy, 4, cameraCfg);
        pushBeamRibbon(SCRATCH_P0[0], 680, SCRATCH_P0[2] - 40, SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], 16, cam.eye, 1.18, 0.24, 1.58, 0.82 * fade, 0);
        pushGroundDisc(SCRATCH_P0[0], 2.5, SCRATCH_P0[2], 38, 66, 1.24, 0.26, 1.62, 0.74 * fade, 6);
      } else if (k === 'cyclone' || k === 'fire_cyclone' || k === 'frost_cyclone') {
        worldTo3DInto(SCRATCH_P0, hx, hy, 2, cameraCfg);
        const isFire = k === 'fire_cyclone' || h.isFireTornado === true;
        const isFrost = k === 'frost_cyclone' || h.frostCyclone === true;
        const c = isFire ? [1.45, 0.36, 0.06] : isFrost ? [0.22, 1.10, 1.48] : [0.20, 1.22, 0.74];
        const baseR = clamp(finite(h.radius) ?? 42, 20, 95);
        for (let lv = 0; lv < 5; lv += 1) {
          const frac = lv / 4;
          const swayX = Math.sin(time * 9 + lv * 1.3 + i) * (5 + frac * 14);
          const swayZ = Math.cos(time * 8 + lv * 1.1 + i) * (4 + frac * 10);
          const rLv = baseR * (0.48 + frac * 0.92);
          pushGroundDisc(SCRATCH_P0[0] + swayX, 6 + lv * 24, SCRATCH_P0[2] + swayZ, rLv, rLv * 1.35, c[0], c[1], c[2], (0.50 - frac * 0.12) * fade * Math.max(.45,h.vfxWeight??1), 4);
        }
      } else if (k === 'airstrike_blast' || k === 'nuke_blast') {
        worldTo3DInto(SCRATCH_P0, hx, hy, 24, cameraCfg);
        const isNuke = k === 'nuke_blast' || h.evolved === true;
        const r = clamp(finite(h.radius) ?? (isNuke ? 96 : 62), 28, 150) * (1.18 - fade * 0.30);
        pushBeamRibbon(SCRATCH_P0[0], 0, SCRATCH_P0[2], SCRATCH_P0[0], r * 1.75, SCRATCH_P0[2], r * 0.68, cam.eye, 1.48, 0.42, 0.08, 0.72 * fade, 6);
        pushGroundDisc(SCRATCH_P0[0], 2.5, SCRATCH_P0[2], r * 1.18, r * 1.95, 1.48, 0.38, 0.07, 0.74 * fade, 2);
      } else if (k === 'drone' || k === 'repair_drone') {
        // Crisp downward optical targeting laser / emerald nanite repair beam ONLY (256px PBR drone renders in actors3d!)
        const isRepair = k === 'repair_drone';
        const isFlame = !isRepair && (h.flameDrone === true || h.evolved === true);
        const bob = reduced ? 0 : Math.sin(time * 6.5 + i * 2.1) * 3.2;
        const hoverWz = (isRepair ? 36 : 41) + bob;
        worldTo3DInto(SCRATCH_P0, hx, hy, hoverWz, cameraCfg);
        const sweepX = reduced ? 0 : Math.sin(time * 2.4 + i * 1.9) * 14;
        const sweepZ = reduced ? 0 : Math.cos(time * 1.9 + i * 1.3) * 14;
        const c = isRepair ? [0.24, 1.42, 0.72] : isFlame ? [1.45, 0.46, 0.12] : [0.22, 1.24, 1.62];
        const beamW = isRepair ? 3.8 : 2.1;
        pushBeamRibbon(
          SCRATCH_P0[0], SCRATCH_P0[1] - 4, SCRATCH_P0[2],
          SCRATCH_P0[0] + sweepX, 1.4, SCRATCH_P0[2] + sweepZ,
          beamW, cam.eye, c[0], c[1], c[2], isRepair ? 0.56 : 0.62, 0
        );
        // Tight crisp razor scanner ring on the wet asphalt beneath beam
        pushGroundDisc(SCRATCH_P0[0] + sweepX, 1.3, SCRATCH_P0[2] + sweepZ, 12, 18, c[0], c[1], c[2], 0.46, 7);
      }
    }

    // Legacy arsenal beams
    const beams = Array.isArray(state?.arsenal?.beams) ? state.arsenal.beams : [];
    for (let i = 0; i < beams.length; i += 1) {
      const b = beams[i];
      if (!b || !Number.isFinite(b.x) || !(b.life > 0)) continue;
      const fade = clamp(b.life / (b.maxLife || 0.65), 0, 1);
      worldTo3DInto(SCRATCH_P0, b.x, ARENA.fenceY - 12, 8, cameraCfg);
      worldTo3DInto(SCRATCH_P1, b.x, 0, 260, cameraCfg);
      pushBeamRibbon(SCRATCH_P1[0], SCRATCH_P1[1], SCRATCH_P1[2], SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], (b.width || 34) * 0.65, cam.eye, 0.20, 1.25, 1.55, 0.80 * fade, 0);
    }

    // 3. Transient Run Effects (`electro_bolt`, `arc_chain`, `explosion`, `instakill_slash`, `teleport_portal`, `crate_drop`, `shield_flash`)
    const runEffects = Array.isArray(state?.effects) ? state.effects : [];
    for (let i = 0; i < runEffects.length; i += 1) {
      const ef = runEffects[i];
      if (!ef || !Number.isFinite(ef.x) || !Number.isFinite(ef.y)) continue;
      const maxT = finite(ef.maxTimer) ?? 0.32;
      const curT = finite(ef.timer) ?? maxT;
      const ratio = maxT > 0 ? clamp(curT / maxT, 0, 1) : 0.7;
      if (ratio <= 0.02) continue;
      const k = String(ef.kind || '');
      const seed = (i * 97 + Math.floor(time * 24)) | 0;

      if (k === 'electro_bolt') {
        const tx = finite(ef.tx) ?? ef.x;
        const ty = clamp(finite(ef.ty) ?? ef.y, cameraCfg.worldMinY, ARENA.fenceY);
        worldTo3DInto(SCRATCH_P0, tx, ty, 6, cameraCfg);
        const topX = SCRATCH_P0[0] + (hashSeed(seed) - 0.5) * 65;
        const topY = 580;
        const topZ = SCRATCH_P0[2] - 40;
        const segs = 8;
        let lx = topX, ly = topY, lz = topZ;
        for (let s = 1; s <= segs; s += 1) {
          const f = s / segs;
          const jx = s === segs ? 0 : (hashSeed(seed + s * 17) - 0.5) * 44;
          const jz = s === segs ? 0 : (hashSeed(seed + s * 31) - 0.5) * 32;
          const nx = topX + (SCRATCH_P0[0] - topX) * f + jx;
          const ny = topY + (SCRATCH_P0[1] - topY) * f;
          const nz = topZ + (SCRATCH_P0[2] - topZ) * f + jz;
          pushBeamRibbon(lx, ly, lz, nx, ny, nz, 10.5 * ratio + 2.5, cam.eye, 0.36, 1.15, 1.65, 0.85 * ratio * Math.max(.37,ef.vfxWeight??1), 1);
          if (s === 3 || s === 5) {
            const dir = s === 3 ? 1 : -1;
            pushBeamRibbon(nx, ny, nz, nx + dir * 34, ny - 52, nz + 14, 4.8, cam.eye, 0.30, 1.05, 1.50, 0.62 * ratio * Math.max(.37,ef.vfxWeight??1), 1);
          }
          lx = nx; ly = ny; lz = nz;
        }
        pushGroundDisc(SCRATCH_P0[0], 2.6, SCRATCH_P0[2], 42 * (1.2 - ratio * 0.4), 70, 0.45, 1.20, 1.60, 0.72 * ratio * (ef.vfxWeight??1), 6);
      } else if (k === 'arc_chain') {
        const pts = Array.isArray(ef.points) && ef.points.length >= 2
          ? ef.points
          : (finite(ef.tx) != null && finite(ef.ty) != null ? [{ x: ef.x, y: ef.y }, { x: ef.tx, y: ef.ty }] : []);
        for (let m = 1; m < pts.length; m += 1) {
          const a = pts[m - 1];
          const b = pts[m];
          worldTo3DInto(SCRATCH_P0, a.x, clamp(a.y, cameraCfg.worldMinY, ARENA.fenceY), 18, cameraCfg);
          worldTo3DInto(SCRATCH_P1, b.x, clamp(b.y, cameraCfg.worldMinY, ARENA.fenceY), 18, cameraCfg);
          const midX = (SCRATCH_P0[0] + SCRATCH_P1[0]) * 0.5 + (hashSeed(seed + m * 23) - 0.5) * 26;
          const midY = (SCRATCH_P0[1] + SCRATCH_P1[1]) * 0.5 + 10 + (hashSeed(seed + m * 41) - 0.5) * 18;
          const midZ = (SCRATCH_P0[2] + SCRATCH_P1[2]) * 0.5 + (hashSeed(seed + m * 59) - 0.5) * 20;
          pushBeamRibbon(SCRATCH_P0[0], SCRATCH_P0[1], SCRATCH_P0[2], midX, midY, midZ, 7.5, cam.eye, 0.42, 1.22, 1.65, 0.84 * ratio, 1);
          pushBeamRibbon(midX, midY, midZ, SCRATCH_P1[0], SCRATCH_P1[1], SCRATCH_P1[2], 7.5, cam.eye, 0.42, 1.22, 1.65, 0.84 * ratio, 1);
        }
      } else if (k === 'explosion' || k === 'mega_explosion' || k === 'nuke_explosion') {
        worldTo3DInto(SCRATCH_P0, ef.x, clamp(ef.y, cameraCfg.worldMinY, ARENA.fenceY), 16, cameraCfg);
        const mult = k === 'nuke_explosion' ? 1.45 : k === 'mega_explosion' ? 1.22 : 0.95;
        const r = clamp((finite(ef.radius) ?? 42) * mult, 20, 130) * (0.65 + (1 - ratio) * 0.55);
        pushBeamRibbon(SCRATCH_P0[0], 0, SCRATCH_P0[2], SCRATCH_P0[0], r * 1.25, SCRATCH_P0[2], r * 0.62, cam.eye, 1.45, 0.40, 0.08, 0.68 * ratio * (ef.vfxWeight??1), 6);
      } else if (k === 'instakill_slash') {
        worldTo3DInto(SCRATCH_P0, ef.x, clamp(ef.y, cameraCfg.worldMinY, ARENA.fenceY), 24, cameraCfg);
        const len = 34 + (1 - ratio) * 18;
        pushBeamRibbon(SCRATCH_P0[0] - len, SCRATCH_P0[1] - len * 0.8, SCRATCH_P0[2], SCRATCH_P0[0] + len, SCRATCH_P0[1] + len * 0.8, SCRATCH_P0[2], 8.0, cam.eye, 1.55, 0.14, 0.34, 0.85 * ratio, 0);
        pushBeamRibbon(SCRATCH_P0[0] + len, SCRATCH_P0[1] - len * 0.8, SCRATCH_P0[2], SCRATCH_P0[0] - len, SCRATCH_P0[1] + len * 0.8, SCRATCH_P0[2], 8.0, cam.eye, 1.55, 0.14, 0.34, 0.85 * ratio, 0);
      } else if (k === 'teleport_portal') {
        worldTo3DInto(SCRATCH_P0, ef.x, clamp(ef.y, cameraCfg.worldMinY, ARENA.fenceY), 24, cameraCfg);
        pushBeamRibbon(SCRATCH_P0[0], 2, SCRATCH_P0[2], SCRATCH_P0[0], 54, SCRATCH_P0[2], 22, cam.eye, 1.15, 0.24, 1.58, 0.74 * ratio, 6);
      } else if (k === 'crate_drop') {
        worldTo3DInto(SCRATCH_P0, ef.x, clamp(ef.y, cameraCfg.worldMinY, ARENA.fenceY), 2, cameraCfg);
        pushBeamRibbon(SCRATCH_P0[0], 320, SCRATCH_P0[2], SCRATCH_P0[0], 2, SCRATCH_P0[2], 18, cam.eye, 1.32, 0.96, 0.22, 0.52 * ratio, 0);
      }
    }

    // 4. Curved 3D Holographic Aegis Wall Shield Dome (when surge shield or aegis flash active!)
    const shieldTimer = Math.max(state?.surge?.shieldTimer || 0, state?.fence?.shieldTimer || 0);
    const aegisFlash = clamp(finite(opts.aegisFlash) ?? 0, 0, 1);
    if (shieldTimer > 0 || aegisFlash > 0.04) {
      const sAlpha = clamp(Math.max(shieldTimer > 0 ? 0.68 : 0, aegisFlash * 0.95), 0, 1);
      const segs = 12;
      for (let s = 0; s < segs; s += 1) {
        const u0 = s / segs;
        const u1 = (s + 1) / segs;
        const x0 = -184 + u0 * 368;
        const x1 = -184 + u1 * 368;
        const arch0 = Math.sin(u0 * Math.PI) * 26;
        const arch1 = Math.sin(u1 * Math.PI) * 26;
        pushQuad(
          x0, 2, -6 - arch0 * 0.4, u0, 0,
          x1, 2, -6 - arch1 * 0.4, u1, 0,
          x1, 40 + arch1, -6 - arch1 * 0.2, u1, 1,
          x0, 40 + arch0, -6 - arch0 * 0.2, u0, 1,
          0.32, 1.55, 2.0, sAlpha, 5
        );
      }
    }

    draws += flushQuads(cam, time, true);

    // ------------------------------------------------------------------
    // C. GPU-INSTANCED 3,200+ PARTICLE ENGINE (Alpha Pass + Additive Pass)
    // ------------------------------------------------------------------
    if (activeCount > 0) {
      let alphaN = 0;
      let addN = 0;
      // Pack alpha particles first, additive particles second into `pInstData`
      for (let pass = 0; pass < 2; pass += 1) {
        const wantBlend = pass === 0 ? 1 : 0;
        const startIdx = pass === 0 ? 0 : alphaN;
        let writeIdx = startIdx;
        for (let i = 0; i < activeCount; i += 1) {
          if (pBlend[i] !== wantBlend) continue;
          const ageFrac = clamp(pAge[i] / Math.max(0.001, pLife[i]), 0, 1);
          const sz = pSize[i] + (pEndSize[i] - pSize[i]) * ageFrac;
          const fadeIn = Math.min(1, ageFrac * 7.5);
          const fadeOut = Math.pow(1 - ageFrac, 1.35);
          const o = writeIdx * PARTICLE_STRIDE_FLOATS;
          pInstData[o] = px[i];
          pInstData[o + 1] = py[i];
          pInstData[o + 2] = pz[i];
          pInstData[o + 3] = sz;
          pInstData[o + 4] = pvx[i];
          pInstData[o + 5] = pvy[i];
          pInstData[o + 6] = pvz[i];
          pInstData[o + 7] = pRot[i];
          pInstData[o + 8] = pR[i];
          pInstData[o + 9] = pG[i];
          pInstData[o + 10] = pB[i];
          pInstData[o + 11] = pA[i] * fadeIn * fadeOut;
          pInstData[o + 12] = pShape[i];
          pInstData[o + 13] = ageFrac;
          pInstData[o + 14] = pAspect[i];
          pInstData[o + 15] = 0;
          writeIdx += 1;
        }
        if (pass === 0) alphaN = writeIdx;
        else addN = writeIdx - alphaN;
      }

      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.CULL_FACE);

      particleProg.use();
      gl.uniformMatrix4fv(particleProg.uniform('uViewProj'), false, cam.viewProj);
      gl.uniform3fv(particleProg.uniform('uCamRight'), cam.right);
      gl.uniform3fv(particleProg.uniform('uCamUp'), cam.up);

      gl.bindVertexArray(pVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, pInstVbo);

      if (alphaN > 0) {
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, pInstData.subarray(0, alphaN * PARTICLE_STRIDE_FLOATS));
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, alphaN);
        draws += 1;
      }

      if (addN > 0) {
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, pInstData.subarray(alphaN * PARTICLE_STRIDE_FLOATS, (alphaN + addN) * PARTICLE_STRIDE_FLOATS));
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, addN);
        draws += 1;
      }

      gl.bindVertexArray(null);
    }

    gl.depthMask(true);
    gl.disable(gl.BLEND);
    lastDrawCalls += draws;
    return draws;
  }

  function clear() {
    impactTime=0;impactPoints.length=0;
    activeCount = 0;
    cursor = 0;
    weatherAccum = 0;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    clear();
    particleProg.dispose();
    bulletProg.dispose();
    quadProg.dispose();
    gl.deleteVertexArray(pVao);
    gl.deleteBuffer(pQuadVbo);
    gl.deleteBuffer(pInstVbo);
    gl.deleteVertexArray(bVao);
    gl.deleteBuffer(bQuadVbo);
    gl.deleteBuffer(bInstVbo);
    gl.deleteVertexArray(qVao);
    gl.deleteBuffer(qVbo);
  }

  return {
    update,
    ingestEvents,
    renderGroundVfx,
    renderVolumetricVfx,
    getParticleCount: () => activeCount,
    getDrawCallCount: () => lastDrawCalls,
    clear,
    dispose,
  };
}
