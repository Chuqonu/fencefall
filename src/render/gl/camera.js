/**
 * Fencefall v11 — Live 3D Bastion Camera Staging & Ryan Juckett Analytical Damped Spring.
 * Zero-dependency pure ESM.
 *
 * Implements frame-rate-independent analytical damped springs (exact matrix exponential
 * solution of x'' + 2 * zeta * omega * x' + omega^2 * (x - x_eq) = 0, Ryan Juckett 2008/2012)
 * driving 9 brutalist rainy-bastion 3D camera presets across combat and out-of-battle screens:
 *   'battle' | 'lobby' | 'gear' | 'runes' | 'skills' | 'bastion' | 'supply' | 'codex' | 'results'
 *
 * Framing follows the locked dark-industrial brutalist bastion North Star:
 * - 'lobby' opens generous clean upper-left stormy sky/fog negative space for bold condensed
 *   stencil titles above the massive angled right concrete bastion wall and bottom-left defender.
 * - 'gear' zooms close onto the defender & turret parapet.
 * - 'runes' frames the bastion gate & warm sodium floodlights with left breathing room.
 * - 'skills' tilts upward toward the towering concrete gun battery buttresses.
 * - 'codex' delivers a clean low-angle establishing shot across the rain-slicked boulevard.
 *
 * Explicitly excludes any 'masteries' mode (Fencefall's 3-pillar progression is Gear / Runes / Skills).
 * When settled on 'battle', outputs zero offsets so the battle camera keeps its <0.0001px
 * exact alignment with `CAMERA_3D`.
 */

import { clamp } from '../../shared.js';
import {
  mat4LookAt,
  mat4Perspective,
  mat4Multiply,
  mat4Invert,
} from './math3d.js';

const SPRING_EPS = 1e-4;
const SETTLE_POS_EPS = 1e-4;
const SETTLE_VEL_EPS = 1e-4;

/**
 * Valid Live 3D Bastion camera modes (strictly 9 modes — NO 'masteries' mode).
 */
export const MENU_CAMERA_MODES = Object.freeze([
  'battle',
  'lobby',
  'gear',
  'runes',
  'skills',
  'bastion',
  'supply',
  'codex',
  'results',
]);

const VALID_MODE_SET = new Set(MENU_CAMERA_MODES);

/**
 * Relative 3D camera staging presets applied on top of `buildBattleCamera3D()`'s
 * baseline (`eye ≈ (0, 521.4, 518.3)`, `pitch ≈ 30.0°` downward, `fovY = 45°`, canyon `|x| <= 180`).
 *
 * Sign conventions:
 * - Negative `pitch` tilts UPWARD toward the stormy overcast sky and concrete buttresses.
 * - Positive `yaw` pans LEFT (`-X`), pushing right-side bastion architecture toward the right
 *   half of the viewport and opening clean left/upper-left negative space for typography & UI.
 *
 * All offsets keep `eyeY >= 235` (safely above deck `y = 34` & ground `y = 0`),
 * `|eyeX| <= 105` (inside the flanking concrete canyon), and `eyeZ >= 335` (behind hero `z = 111.5`).
 * Default damping ratio is `1.0` (critically damped) for zero overshoot drift.
 */
export const MENU_CAMERA_PRESETS = Object.freeze({
  battle: Object.freeze({
    mode: 'battle',
    offsetX: 0,
    offsetY: 0,
    offsetZ: 0,
    yaw: 0,
    pitch: 0,
    fovScale: 1.0,
    breathWeight: 0.0,
    angularFreq: 9.5,
    dampingRatio: 1.0,
    negativeSpace: 'none',
  }),
  lobby: Object.freeze({
    // Generous clean upper-left stormy slate-blue sky/fog negative space for stencil stage title;
    // massive angled concrete bastion wall climbs the right half, defender silhouette bottom-left.
    mode: 'lobby',
    offsetX: -64,
    offsetY: -228,
    offsetZ: 28,
    yaw: 0.145,
    pitch: -0.385,
    fovScale: 0.94,
    breathWeight: 1.0,
    angularFreq: 5.0,
    dampingRatio: 1.0,
    negativeSpace: 'upper-left',
  }),
  gear: Object.freeze({
    // Tight quarter-angle closeup onto the armored defender & turret parapet deck.
    mode: 'gear',
    offsetX: 52,
    offsetY: -248,
    offsetZ: -182,
    yaw: -0.145,
    pitch: -0.125,
    fovScale: 0.78,
    breathWeight: 0.65,
    angularFreq: 6.4,
    dampingRatio: 1.0,
    negativeSpace: 'right',
  }),
  runes: Object.freeze({
    // Frames the heavy bastion gate & warm sodium-amber floodlights with generous left breathing room.
    mode: 'runes',
    offsetX: -72,
    offsetY: -188,
    offsetZ: -116,
    yaw: 0.185,
    pitch: -0.225,
    fovScale: 0.86,
    breathWeight: 0.78,
    angularFreq: 6.2,
    dampingRatio: 1.0,
    negativeSpace: 'left',
  }),
  skills: Object.freeze({
    // Dramatic upward architectural tilt toward the towering concrete gun battery buttresses.
    mode: 'skills',
    offsetX: 84,
    offsetY: -256,
    offsetZ: -86,
    yaw: -0.175,
    pitch: -0.440,
    fovScale: 0.90,
    breathWeight: 0.76,
    angularFreq: 6.2,
    dampingRatio: 1.0,
    negativeSpace: 'upper-left',
  }),
  bastion: Object.freeze({
    // Wide architectural panorama surveying full armored rampart wall, fire moat & perimeter lamps.
    mode: 'bastion',
    offsetX: -18,
    offsetY: 36,
    offsetZ: 92,
    yaw: 0.040,
    pitch: -0.060,
    fovScale: 1.06,
    breathWeight: 0.85,
    angularFreq: 5.0,
    dampingRatio: 1.0,
    negativeSpace: 'top',
  }),
  supply: Object.freeze({
    // Grounded forward-right depot angle framing rampart supply crates, sandbags & sodium spill.
    mode: 'supply',
    offsetX: 102,
    offsetY: -168,
    offsetZ: -68,
    yaw: -0.215,
    pitch: -0.095,
    fovScale: 0.88,
    breathWeight: 0.65,
    angularFreq: 6.0,
    dampingRatio: 1.0,
    negativeSpace: 'left',
  }),
  codex: Object.freeze({
    // Clean low-angle establishing shot sweeping across rain-slicked asphalt puddles & sodium streaks.
    mode: 'codex',
    offsetX: -34,
    offsetY: -282,
    offsetZ: 74,
    yaw: 0.085,
    pitch: -0.365,
    fovScale: 1.00,
    breathWeight: 0.58,
    angularFreq: 5.2,
    dampingRatio: 1.0,
    negativeSpace: 'upper-left',
  }),
  results: Object.freeze({
    // Pulled-back low-horizon epilogue vista bathed in cold #232f3a storm mist & amber reflections.
    mode: 'results',
    offsetX: 28,
    offsetY: -158,
    offsetZ: 118,
    yaw: -0.055,
    pitch: -0.245,
    fovScale: 1.04,
    breathWeight: 0.95,
    angularFreq: 4.4,
    dampingRatio: 1.0,
    negativeSpace: 'center-top',
  }),
});

/**
 * Returns `true` iff `mode` is one of the 9 supported Bastion camera modes.
 */
export function isValidMenuCameraMode(mode) {
  return typeof mode === 'string' && VALID_MODE_SET.has(mode);
}

// =========================================================================
// RYAN JUCKETT'S ANALYTICAL DAMPED SPRING
// =========================================================================

/**
 * Computes exact transition-matrix coefficients `{ posPos, posVel, velPos, velVel }`
 * for a single time step `dt` (seconds), `angularFreq` (rad/s), and `dampingRatio` (zeta >= 0).
 *
 * Handles over-damped (`zeta > 1`), critically damped (`zeta ≈ 1`), and
 * under-damped (`0 <= zeta < 1`) regimes analytically with zero Euler/Verlet drift.
 *
 * Optionally writes into a pre-allocated `out` object for zero-GC hot loops.
 */
export function computeDampedSpringMotionParams(dt, angularFreq, dampingRatio, out = null) {
  const res = out || { posPos: 1, posVel: 0, velPos: 0, velVel: 1 };
  const h = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const omega = Number.isFinite(angularFreq) && angularFreq > 0 ? angularFreq : 0;
  const zeta = Number.isFinite(dampingRatio) && dampingRatio > 0 ? dampingRatio : 0;

  if (h === 0 || omega < SPRING_EPS) {
    res.posPos = 1.0;
    res.posVel = 0.0;
    res.velPos = 0.0;
    res.velVel = 1.0;
    return res;
  }

  if (zeta > 1.0 + SPRING_EPS) {
    // Over-damped regime: two distinct real negative roots z1 < z2 < 0
    const za = -omega * zeta;
    const zb = omega * Math.sqrt(zeta * zeta - 1.0);
    const z1 = za - zb;
    const z2 = za + zb;
    const e1 = Math.exp(z1 * h);
    const e2 = Math.exp(z2 * h);
    const invTwoZb = 1.0 / (2.0 * zb);

    res.posPos = (z2 * e1 - z1 * e2) * invTwoZb;
    res.posVel = (e2 - e1) * invTwoZb;
    res.velPos = (z1 * z2 * (e1 - e2)) * invTwoZb;
    res.velVel = (z2 * e2 - z1 * e1) * invTwoZb;
    return res;
  }

  if (zeta < 1.0 - SPRING_EPS) {
    // Under-damped regime: complex conjugate roots -omega*zeta ± i*alpha
    const omegaZeta = omega * zeta;
    const alpha = omega * Math.sqrt(1.0 - zeta * zeta);
    const expTerm = Math.exp(-omegaZeta * h);
    const cosTerm = Math.cos(alpha * h);
    const sinTerm = Math.sin(alpha * h);
    const invAlpha = 1.0 / alpha;

    res.posPos = expTerm * (cosTerm + omegaZeta * sinTerm * invAlpha);
    res.posVel = expTerm * (sinTerm * invAlpha);
    res.velPos = -expTerm * (omega * omega * sinTerm * invAlpha);
    res.velVel = expTerm * (cosTerm - omegaZeta * sinTerm * invAlpha);
    return res;
  }

  // Critically damped regime (|zeta - 1| <= SPRING_EPS): repeated root -omega
  const expTerm = Math.exp(-omega * h);
  const timeExp = h * expTerm;
  const timeExpFreq = timeExp * omega;

  res.posPos = timeExpFreq + expTerm;
  res.posVel = timeExp;
  res.velPos = -timeExpFreq * omega;
  res.velVel = expTerm - timeExpFreq;
  return res;
}

/**
 * Advances a scalar spring state `{ pos, vel }` toward `equilibrium` using precomputed
 * Ryan Juckett motion parameters (in-place, zero allocations).
 */
export function stepDampedSpring(state, equilibrium, params) {
  const oldPos = state.pos - equilibrium;
  const oldVel = state.vel;
  state.pos = oldPos * params.posPos + oldVel * params.posVel + equilibrium;
  state.vel = oldPos * params.velPos + oldVel * params.velVel;
  return state;
}

/**
 * Creates a scalar damped spring state initialized at `initialPos` with zero velocity.
 */
export function createSpringState(initialPos = 0, initialVel = 0) {
  return {
    pos: Number.isFinite(initialPos) ? initialPos : 0,
    vel: Number.isFinite(initialVel) ? initialVel : 0,
  };
}

// =========================================================================
// IDLE BREATHING PARALLAX (OUT-OF-BATTLE SCREENS)
// =========================================================================

/**
 * Evaluates subtle, deterministic dual-harmonic idle camera breathing + optional
 * pointer parallax scaled by `weight ∈ [0, 1]`. Strictly zero when `weight <= 0`.
 */
export function evalIdleBreathingParallax(timeSec, weight = 1.0, pointerX = 0, pointerY = 0, out = null) {
  const res = out || { dx: 0, dy: 0, dz: 0, dyaw: 0, dpitch: 0 };
  const w = clamp(Number.isFinite(weight) ? weight : 0, 0, 1.5);
  if (w <= 1e-6) {
    res.dx = 0; res.dy = 0; res.dz = 0; res.dyaw = 0; res.dpitch = 0;
    return res;
  }
  const t = Number.isFinite(timeSec) ? timeSec : 0;
  const px = clamp(Number.isFinite(pointerX) ? pointerX : 0, -1, 1);
  const py = clamp(Number.isFinite(pointerY) ? pointerY : 0, -1, 1);

  // Irrational frequency ratios prevent visible mechanical looping
  const swayX = Math.sin(t * 0.41) * 4.2 + Math.sin(t * 0.97 + 1.1) * 1.2;
  const swayY = Math.sin(t * 0.59 + 0.6) * 2.5 + Math.cos(t * 0.27) * 1.0;
  const swayZ = Math.cos(t * 0.33 + 0.4) * 3.0;
  const swayYaw = Math.sin(t * 0.37 + 0.3) * 0.0058;
  const swayPitch = Math.sin(t * 0.53 + 1.4) * 0.0038;

  res.dx = (swayX + px * 10.5) * w;
  res.dy = (swayY - py * 6.0) * w;
  res.dz = swayZ * w;
  res.dyaw = (swayYaw - px * 0.015) * w;
  res.dpitch = (swayPitch + py * 0.010) * w;
  return res;
}

// =========================================================================
// LIVE 3D BASTION MENU CAMERA CONTROLLER
// =========================================================================

const CHANNEL_KEYS = Object.freeze([
  'offsetX',
  'offsetY',
  'offsetZ',
  'yaw',
  'pitch',
  'fovScale',
  'breathWeight',
]);

/**
 * Creates a smooth, frame-rate-independent Live 3D Bastion camera rig controller
 * powered by Ryan Juckett's analytical damped spring across 7 continuous channels.
 */
export function createMenuCameraController(initialMode = 'battle', opts = {}) {
  let currentMode = isValidMenuCameraMode(initialMode) ? initialMode : 'battle';
  const initPreset = MENU_CAMERA_PRESETS[currentMode];

  const channels = {
    offsetX: createSpringState(initPreset.offsetX),
    offsetY: createSpringState(initPreset.offsetY),
    offsetZ: createSpringState(initPreset.offsetZ),
    yaw: createSpringState(initPreset.yaw),
    pitch: createSpringState(initPreset.pitch),
    fovScale: createSpringState(initPreset.fovScale),
    breathWeight: createSpringState(initPreset.breathWeight),
  };

  let pointerX = 0;
  let pointerY = 0;
  let breathClock = 0;
  let activeFreq = initPreset.angularFreq;
  let activeDamping = initPreset.dampingRatio;
  const motionParams = { posPos: 1, posVel: 0, velPos: 0, velVel: 1 };
  const breathScratch = { dx: 0, dy: 0, dz: 0, dyaw: 0, dpitch: 0 };
  const listeners = new Set();
  if (typeof opts.onModeChange === 'function') {
    listeners.add(opts.onModeChange);
  }

  function snapToPreset(preset) {
    for (let i = 0; i < CHANNEL_KEYS.length; i += 1) {
      const k = CHANNEL_KEYS[i];
      channels[k].pos = preset[k];
      channels[k].vel = 0;
    }
  }

  function setMenuCameraMode(mode, modeOpts = {}) {
    if (!isValidMenuCameraMode(mode)) return false;
    const prev = currentMode;
    currentMode = mode;
    const preset = MENU_CAMERA_PRESETS[mode];
    activeFreq = Number.isFinite(modeOpts.angularFreq) && modeOpts.angularFreq > 0
      ? modeOpts.angularFreq
      : preset.angularFreq;
    activeDamping = Number.isFinite(modeOpts.dampingRatio) && modeOpts.dampingRatio >= 0
      ? modeOpts.dampingRatio
      : preset.dampingRatio;

    if (modeOpts.instant || modeOpts.reducedMotion) {
      snapToPreset(preset);
    }

    if (prev !== currentMode) {
      for (const fn of listeners) {
        try { fn(currentMode, prev, preset); } catch { /* ignore listener error */ }
      }
    }
    return true;
  }

  function setPointerParallax(nx, ny) {
    pointerX = clamp(Number.isFinite(nx) ? nx : 0, -1, 1);
    pointerY = clamp(Number.isFinite(ny) ? ny : 0, -1, 1);
  }

  function isSettled() {
    const preset = MENU_CAMERA_PRESETS[currentMode];
    for (let i = 0; i < CHANNEL_KEYS.length; i += 1) {
      const k = CHANNEL_KEYS[i];
      if (
        Math.abs(channels[k].pos - preset[k]) > SETTLE_POS_EPS
        || Math.abs(channels[k].vel) > SETTLE_VEL_EPS
      ) {
        return false;
      }
    }
    return true;
  }

  function isBattleLocked() {
    return (
      currentMode === 'battle'
      && Math.abs(channels.offsetX.pos) < SETTLE_POS_EPS
      && Math.abs(channels.offsetY.pos) < SETTLE_POS_EPS
      && Math.abs(channels.offsetZ.pos) < SETTLE_POS_EPS
      && Math.abs(channels.yaw.pos) < SETTLE_POS_EPS
      && Math.abs(channels.pitch.pos) < SETTLE_POS_EPS
      && Math.abs(channels.fovScale.pos - 1.0) < SETTLE_POS_EPS
      && Math.abs(channels.breathWeight.pos) < SETTLE_POS_EPS
      && Math.abs(channels.offsetX.vel) < SETTLE_VEL_EPS
      && Math.abs(channels.offsetY.vel) < SETTLE_VEL_EPS
      && Math.abs(channels.offsetZ.vel) < SETTLE_VEL_EPS
    );
  }

  /**
   * Advances the camera rig analytically by `dt` seconds.
   * When `reducedMotion` is `true`, snaps immediately to the target preset with zero breathing.
   *
   * Pass `opts.time` to supply an explicit external clock for idle breathing, or omit to use
   * the controller's integrated `breathClock`.
   */
  function update(dt, updateOpts = {}) {
    const h = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const reduced = Boolean(updateOpts.reducedMotion);
    const preset = MENU_CAMERA_PRESETS[currentMode];

    if (reduced) {
      snapToPreset(preset);
      return getPose({ reducedMotion: true, time: updateOpts.time });
    }

    if (h > 0) {
      computeDampedSpringMotionParams(h, activeFreq, activeDamping, motionParams);
      for (let i = 0; i < CHANNEL_KEYS.length; i += 1) {
        const k = CHANNEL_KEYS[i];
        stepDampedSpring(channels[k], preset[k], motionParams);
      }
      breathClock += h;
    }

    return getPose({ reducedMotion: false, time: updateOpts.time });
  }

  function getPose(poseOpts = {}) {
    const reduced = Boolean(poseOpts.reducedMotion);
    const useBreathing = !reduced && poseOpts.breathing !== false;
    const t = Number.isFinite(poseOpts.time) ? poseOpts.time : breathClock;
    const bw = useBreathing ? Math.max(0, channels.breathWeight.pos) : 0;
    evalIdleBreathingParallax(t, bw, pointerX, pointerY, breathScratch);

    return {
      mode: currentMode,
      negativeSpace: MENU_CAMERA_PRESETS[currentMode].negativeSpace,
      offsetX: channels.offsetX.pos + breathScratch.dx,
      offsetY: channels.offsetY.pos + breathScratch.dy,
      offsetZ: channels.offsetZ.pos + breathScratch.dz,
      yaw: channels.yaw.pos + breathScratch.dyaw,
      pitch: channels.pitch.pos + breathScratch.dpitch,
      fovScale: clamp(channels.fovScale.pos, 0.55, 1.45),
      breathWeight: channels.breathWeight.pos,
      spring: {
        offsetX: channels.offsetX.pos,
        offsetY: channels.offsetY.pos,
        offsetZ: channels.offsetZ.pos,
        yaw: channels.yaw.pos,
        pitch: channels.pitch.pos,
        fovScale: channels.fovScale.pos,
        breathWeight: channels.breathWeight.pos,
      },
      settled: isSettled(),
      battleLocked: isBattleLocked(),
    };
  }

  function onModeChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }

  function reset(mode = 'battle') {
    const valid = isValidMenuCameraMode(mode) ? mode : 'battle';
    currentMode = valid;
    const preset = MENU_CAMERA_PRESETS[valid];
    activeFreq = preset.angularFreq;
    activeDamping = preset.dampingRatio;
    snapToPreset(preset);
    pointerX = 0;
    pointerY = 0;
    breathClock = 0;
  }

  return {
    setMenuCameraMode,
    getMenuCameraMode: () => currentMode,
    setPointerParallax,
    update,
    getPose,
    isSettled,
    isBattleLocked,
    onModeChange,
    reset,
    modes: MENU_CAMERA_MODES,
    presets: MENU_CAMERA_PRESETS,
  };
}

// =========================================================================
// APPLY RIG POSE TO `buildBattleCamera3D()` CAMERA OBJECT
// =========================================================================

const WORLD_UP = [0, 1, 0];

/**
 * Mutates a `buildBattleCamera3D()` camera object in-place to reflect `pose`
 * (offset position, yaw/pitch orientation, and `fovScale`), rebuilding `view`,
 * `proj`, `viewProj`, `invViewProj`, and orthonormal basis vectors (`right`, `up`, `forward`).
 *
 * When `pose.battleLocked` is `true`, returns `cam` completely unmodified so combat
 * retains its pixel-exact `<0.0001px` `CAMERA_3D` projection.
 */
export function applyCameraRigToCamera3D(cam, pose) {
  if (!cam || !pose || pose.battleLocked) return cam;

  const isNegligible = (
    Math.abs(pose.offsetX) < 1e-5
    && Math.abs(pose.offsetY) < 1e-5
    && Math.abs(pose.offsetZ) < 1e-5
    && Math.abs(pose.yaw) < 1e-6
    && Math.abs(pose.pitch) < 1e-6
    && Math.abs(pose.fovScale - 1.0) < 1e-6
  );
  if (isNegligible) return cam;

  // Preserve any NDC lens-shift shake already applied to proj[8] / proj[9]
  const shiftX = cam.proj ? cam.proj[8] : 0;
  const shiftY = cam.proj ? cam.proj[9] : 0;

  // Allow slight upward architectural tilt (down to -0.18 rad) for towering bastion shots
  const effPitch = clamp(cam.pitch + pose.pitch, -0.18, 1.38);
  const effYaw = clamp(pose.yaw, -0.85, 0.85);
  const cosP = Math.cos(effPitch);
  const sinP = Math.sin(effPitch);
  const cosY = Math.cos(effYaw);
  const sinY = Math.sin(effYaw);

  // Forward rotated by pitch downward around +X, then yaw around +Y (base yaw=0 looks along -Z)
  const fx = -sinY * cosP;
  const fy = -sinP;
  const fz = -cosY * cosP;

  // Right-handed right = normalize(cross(forward, worldUp))
  let rx = -fz;
  let rz = fx;
  const rLen = Math.hypot(rx, rz) || 1;
  rx /= rLen;
  rz /= rLen;

  // Orthonormal up = cross(right, forward)
  const ux = -rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy;

  cam.eye[0] += pose.offsetX;
  cam.eye[1] = Math.max(80, cam.eye[1] + pose.offsetY);
  cam.eye[2] += pose.offsetZ;

  cam.forward[0] = fx; cam.forward[1] = fy; cam.forward[2] = fz;
  cam.right[0] = rx;   cam.right[1] = 0;    cam.right[2] = rz;
  cam.up[0] = ux;      cam.up[1] = uy;      cam.up[2] = uz;

  cam.target[0] = cam.eye[0] + fx * 100.0;
  cam.target[1] = cam.eye[1] + fy * 100.0;
  cam.target[2] = cam.eye[2] + fz * 100.0;

  const effFovY = clamp(cam.fovY * pose.fovScale, 0.35, 1.55);
  cam.fovY = effFovY;
  cam.pitch = effPitch;
  cam.yaw = effYaw;
  cam.menuMode = pose.mode;

  mat4LookAt(cam.view, cam.eye, cam.target, WORLD_UP);
  mat4Perspective(cam.proj, effFovY, cam.aspect, cam.near, cam.far);
  cam.proj[8] += shiftX;
  cam.proj[9] += shiftY;
  mat4Multiply(cam.viewProj, cam.proj, cam.view);
  if (cam.invViewProj) {
    mat4Invert(cam.invViewProj, cam.viewProj);
  }
  return cam;
}
