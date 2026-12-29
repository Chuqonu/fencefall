/**
 * Fencefall — Lightweight 3D Column-Major Matrix Math & Exact Pinhole Camera Alignment.
 * Zero-dependency pure ESM.
 *
 * Coordinate Convention (Right-Handed OpenGL / WebGL 2):
 *   +X : Right across the boulevard (wx = 180 -> X = 0, road spans [-180 .. +180])
 *   +Y : Upward vertical elevation (street plane at Y = 0, wz >= 0 lifts along +Y,
 *        elevated fortress rampart command deck sits at Y = deckElevationY > 0)
 *   -Z : Forward down the neon boulevard toward the distant horizon
 *        (fence line wy = 512 sits at Z = 0; far road wy = 0 sits at Z = roadFarZ < 0;
 *         elevated rampart & Hero sit at Z > 0 closer to the camera!)
 *
 * Critical Guarantee:
 *   `worldTo3D(wx, wy, 0, cameraCfg)` projected through `buildBattleCamera3D(cameraCfg).viewProj`
 *   matches `CAMERA_3D.projectPoint(wx, wy, 0)` to < 0.001 logical pixels across BOTH the
 *   perspective boulevard (`wy ∈ [-24..512]`) AND the elevated rampart deck (`wy > 512`),
 *   keeping manual aiming, laser sight, hitboxes, and 2D HUD overlays pixel-locked!
 */

import { ARENA, HERO_POS, clamp } from '../../shared.js';
import { CAMERA_3D } from '../camera3d.js';

const DEG_TO_RAD = Math.PI / 180;
const DEFAULT_FOV_Y = 45 * DEG_TO_RAD;
const DEFAULT_DECK_ELEVATION_Y = 34;

// =========================================================================
// 4x4 COLUMN-MAJOR FLOAT32 MATRIX UTILITIES
// =========================================================================

export function mat4Create() {
  const out = new Float32Array(16);
  out[0] = 1;
  out[5] = 1;
  out[10] = 1;
  out[15] = 1;
  return out;
}

export function mat4Identity(out = new Float32Array(16)) {
  out[0] = 1; out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0; out[5] = 1; out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0; out[10] = 1; out[11] = 0;
  out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
  return out;
}

export function mat4Copy(out, a) {
  out.set(a);
  return out;
}

export function mat4Clone(a) {
  return new Float32Array(a);
}

/**
 * Computes `out = a * b` (column-major). Safe when `out === a` or `out === b`.
 */
export function mat4Multiply(out, a, b) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  let b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3];
  out[0] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[4]; b1 = b[5]; b2 = b[6]; b3 = b[7];
  out[4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[5] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[6] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[7] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[8]; b1 = b[9]; b2 = b[10]; b3 = b[11];
  out[8] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[9] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[10] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[11] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[12]; b1 = b[13]; b2 = b[14]; b3 = b[15];
  out[12] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[13] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[14] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[15] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
  return out;
}

/**
 * Right-handed OpenGL perspective projection matrix (NDC Z ∈ [-1..+1]).
 */
export function mat4Perspective(out, fovYRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovYRad * 0.5);
  const nf = 1.0 / (near - far);

  out[0] = f / aspect; out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0; out[5] = f; out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0; out[10] = (far + near) * nf; out[11] = -1;
  out[12] = 0; out[13] = 0; out[14] = 2 * far * near * nf; out[15] = 0;
  return out;
}

/**
 * Right-handed OpenGL look-at view matrix from `eye` toward `target` with `up`.
 */
export function mat4LookAt(out, eye, target, up) {
  const eyex = eye[0], eyey = eye[1], eyez = eye[2];
  const upx = up[0], upy = up[1], upz = up[2];

  let z0 = eyex - target[0];
  let z1 = eyey - target[1];
  let z2 = eyez - target[2];
  let len = Math.hypot(z0, z1, z2);
  if (len < 1e-8) {
    z0 = 0; z1 = 0; z2 = 1;
  } else {
    len = 1 / len;
    z0 *= len; z1 *= len; z2 *= len;
  }

  let x0 = upy * z2 - upz * z1;
  let x1 = upz * z0 - upx * z2;
  let x2 = upx * z1 - upy * z0;
  len = Math.hypot(x0, x1, x2);
  if (len < 1e-8) {
    x0 = 1; x1 = 0; x2 = 0;
  } else {
    len = 1 / len;
    x0 *= len; x1 *= len; x2 *= len;
  }

  const y0 = z1 * x2 - z2 * x1;
  const y1 = z2 * x0 - z0 * x2;
  const y2 = z0 * x1 - z1 * x0;

  out[0] = x0; out[1] = y0; out[2] = z0; out[3] = 0;
  out[4] = x1; out[5] = y1; out[6] = z1; out[7] = 0;
  out[8] = x2; out[9] = y2; out[10] = z2; out[11] = 0;
  out[12] = -(x0 * eyex + x1 * eyey + x2 * eyez);
  out[13] = -(y0 * eyex + y1 * eyey + y2 * eyez);
  out[14] = -(z0 * eyex + z1 * eyey + z2 * eyez);
  out[15] = 1;
  return out;
}

/**
 * Post-multiplies matrix `m` by translation `(x, y, z)`.
 * Also accepts `(out, x, y, z)` shorthand when `m` is omitted? Keep canonical `(out, m, x, y, z)`.
 */
export function mat4Translate(out, m, x, y, z) {
  if (m === out) {
    out[12] = m[0] * x + m[4] * y + m[8] * z + m[12];
    out[13] = m[1] * x + m[5] * y + m[9] * z + m[13];
    out[14] = m[2] * x + m[6] * y + m[10] * z + m[14];
    out[15] = m[3] * x + m[7] * y + m[11] * z + m[15];
  } else {
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
    const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
    const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
    out[0] = a00; out[1] = a01; out[2] = a02; out[3] = a03;
    out[4] = a10; out[5] = a11; out[6] = a12; out[7] = a13;
    out[8] = a20; out[9] = a21; out[10] = a22; out[11] = a23;
    out[12] = a00 * x + a10 * y + a20 * z + m[12];
    out[13] = a01 * x + a11 * y + a21 * z + m[13];
    out[14] = a02 * x + a12 * y + a22 * z + m[14];
    out[15] = a03 * x + a13 * y + a23 * z + m[15];
  }
  return out;
}

/**
 * Post-multiplies matrix `m` by non-uniform scale `(x, y, z)`.
 */
export function mat4Scale(out, m, x, y, z) {
  out[0] = m[0] * x; out[1] = m[1] * x; out[2] = m[2] * x; out[3] = m[3] * x;
  out[4] = m[4] * y; out[5] = m[5] * y; out[6] = m[6] * y; out[7] = m[7] * y;
  out[8] = m[8] * z; out[9] = m[9] * z; out[10] = m[10] * z; out[11] = m[11] * z;
  out[12] = m[12]; out[13] = m[13]; out[14] = m[14]; out[15] = m[15];
  return out;
}

export function mat4RotateX(out, m, rad) {
  const s = Math.sin(rad);
  const c = Math.cos(rad);
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  if (m !== out) {
    out[0] = m[0]; out[1] = m[1]; out[2] = m[2]; out[3] = m[3];
    out[12] = m[12]; out[13] = m[13]; out[14] = m[14]; out[15] = m[15];
  }
  out[4] = a10 * c + a20 * s;
  out[5] = a11 * c + a21 * s;
  out[6] = a12 * c + a22 * s;
  out[7] = a13 * c + a23 * s;
  out[8] = a20 * c - a10 * s;
  out[9] = a21 * c - a11 * s;
  out[10] = a22 * c - a12 * s;
  out[11] = a23 * c - a13 * s;
  return out;
}

export function mat4RotateY(out, m, rad) {
  const s = Math.sin(rad);
  const c = Math.cos(rad);
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  if (m !== out) {
    out[4] = m[4]; out[5] = m[5]; out[6] = m[6]; out[7] = m[7];
    out[12] = m[12]; out[13] = m[13]; out[14] = m[14]; out[15] = m[15];
  }
  out[0] = a00 * c - a20 * s;
  out[1] = a01 * c - a21 * s;
  out[2] = a02 * c - a22 * s;
  out[3] = a03 * c - a23 * s;
  out[8] = a00 * s + a20 * c;
  out[9] = a01 * s + a21 * c;
  out[10] = a02 * s + a22 * c;
  out[11] = a03 * s + a23 * c;
  return out;
}

export function mat4RotateZ(out, m, rad) {
  const s = Math.sin(rad);
  const c = Math.cos(rad);
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  if (m !== out) {
    out[8] = m[8]; out[9] = m[9]; out[10] = m[10]; out[11] = m[11];
    out[12] = m[12]; out[13] = m[13]; out[14] = m[14]; out[15] = m[15];
  }
  out[0] = a00 * c + a10 * s;
  out[1] = a01 * c + a11 * s;
  out[2] = a02 * c + a12 * s;
  out[3] = a03 * c + a13 * s;
  out[4] = a10 * c - a00 * s;
  out[5] = a11 * c - a01 * s;
  out[6] = a12 * c - a02 * s;
  out[7] = a13 * c - a03 * s;
  return out;
}

/**
 * Full 4x4 matrix inverse. Returns `out`, or `null` if matrix is singular.
 */
export function mat4Invert(out, a) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  det = 1.0 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

/**
 * Transforms a 3D point `(v[0], v[1], v[2], 1)` by 4x4 matrix `m` with perspective divide.
 */
export function vec3TransformMat4(out, v, m) {
  const x = v[0], y = v[1], z = v[2];
  const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1.0;
  out[0] = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
  out[1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
  out[2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w;
  return out;
}

/**
 * Projects a 3D world point through `viewProj` into logical `(sx, sy)` screen coordinates.
 */
export function project3DToScreen(x, y, z, viewProj, width = CAMERA_3D.width, height = CAMERA_3D.height) {
  const cx = viewProj[0] * x + viewProj[4] * y + viewProj[8] * z + viewProj[12];
  const cy = viewProj[1] * x + viewProj[5] * y + viewProj[9] * z + viewProj[13];
  const cz = viewProj[2] * x + viewProj[6] * y + viewProj[10] * z + viewProj[14];
  const cw = viewProj[3] * x + viewProj[7] * y + viewProj[11] * z + viewProj[15];
  const invW = Math.abs(cw) > 1e-7 ? 1 / cw : 0;
  const ndcX = cx * invW;
  const ndcY = cy * invW;
  const ndcZ = cz * invW;
  return {
    sx: (ndcX * 0.5 + 0.5) * width,
    sy: (0.5 - ndcY * 0.5) * height,
    ndcX,
    ndcY,
    ndcZ,
    clipW: cw,
    visible: cw > 0 && ndcZ >= -1 && ndcZ <= 1,
  };
}

// =========================================================================
// EXACT ANALYTICAL CAMERA_3D <-> TRUE 3D PINHOLE GEOMETRY SOLVER
// =========================================================================

const PARAM_CACHE = new WeakMap();

/**
 * Derives the exact physical 3D pinhole camera parameters matching a `CAMERA_3D` config.
 * Cached per config object for zero per-frame allocations.
 */
export function deriveBattleCameraParams(cameraCfg = CAMERA_3D) {
  const cfg = cameraCfg && typeof cameraCfg === 'object' ? cameraCfg : CAMERA_3D;
  const cached = PARAM_CACHE.get(cfg);
  if (cached) return cached;

  const width = Number.isFinite(cfg.width) ? cfg.width : ARENA.width;
  const height = Number.isFinite(cfg.height) ? cfg.height : ARENA.height;
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const vanishX = Number.isFinite(cfg.vanishX) ? cfg.vanishX : halfW;
  const horizonY = Number.isFinite(cfg.horizonY) ? cfg.horizonY : 96;
  const fieldTopY = Number.isFinite(cfg.fieldTopY) ? cfg.fieldTopY : 102;
  const fenceBaseY = Number.isFinite(cfg.fenceBaseY) ? cfg.fenceBaseY : 530;
  const parapetTopY = Number.isFinite(cfg.parapetTopY) ? cfg.parapetTopY : 546;
  const parapetBottomY = Number.isFinite(cfg.parapetBottomY) ? cfg.parapetBottomY : 564;
  const deckHeroY = Number.isFinite(cfg.deckHeroY) ? cfg.deckHeroY : 604;
  const roadHalfTop = Number.isFinite(cfg.roadHalfTop) ? cfg.roadHalfTop : 68;
  const roadHalfBottom = Number.isFinite(cfg.roadHalfBottom) ? cfg.roadHalfBottom : 196;
  const worldFenceY = Number.isFinite(cfg.worldFenceY) ? cfg.worldFenceY : ARENA.fenceY;
  const worldMinY = Number.isFinite(cfg.worldMinY) ? cfg.worldMinY : -24;
  const scaleNear = Number.isFinite(cfg.scaleNear) ? cfg.scaleNear : 1.06;
  const scaleFar = Number.isFinite(cfg.scaleFar) ? cfg.scaleFar : 0.38;
  const perspRatio = Number.isFinite(cfg.perspRatio) ? cfg.perspRatio : 2.75;
  const deckScale = Number.isFinite(cfg.deckScale) ? cfg.deckScale : 1.12;
  const zScale = Number.isFinite(cfg.zScale) ? cfg.zScale : 0.85;

  const baseAspect = width / height;
  const fovY = DEFAULT_FOV_Y;
  const fy = 1.0 / Math.tan(fovY * 0.5);
  const fx = fy / baseAspect;

  const roadRatio = roadHalfBottom / Math.max(1, roadHalfTop);
  const roadRatioM1 = Math.max(0.05, roadRatio - 1);
  const fieldSpanY = fenceBaseY - fieldTopY;

  // True 3D horizontal vanishing point where parallel road edges meet
  const vpSy = (roadRatio * fieldTopY - fenceBaseY) / roadRatioM1;
  const vpNdcY = 1.0 - (2.0 * vpSy) / height;
  const tanPitch = vpNdcY / fy;
  const pitch = Math.atan(tanPitch);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  // Camera-space depths at fence (wy=worldFenceY, Z=0) and far road (wy=0)
  const dNear = (halfW * halfW * fx) / Math.max(1, roadHalfBottom);
  const dFar = (halfW * halfW * fx) / Math.max(1, roadHalfTop);

  // Solve camera eye position (0, eyeY, eyeZ)
  const K = dNear * ((fieldSpanY * roadRatio) / roadRatioM1);
  const eyeY = (K * cosP) / (halfH * fy);
  const eyeZ = (dNear - eyeY * sinP) / cosP;

  const roadNearZ = 0;
  const roadFarZ = -(dFar - dNear) / cosP;

  // Depth at spawn horizon wy = worldMinY
  const uMin = worldMinY / worldFenceY;
  const tMin = uMin / Math.max(0.05, perspRatio - (perspRatio - 1) * uMin);
  const dMin = dFar / Math.max(0.05, 1 + roadRatioM1 * tMin);
  const roadMinZ = eyeZ - (dMin - eyeY * sinP) / cosP;

  // Elevated rampart deck plane Y = deckElevationY > 0
  const deckElevationY = DEFAULT_DECK_ELEVATION_Y;
  const deckWorldSpan = Math.max(1, height - worldFenceY);
  const deckSlope = (deckHeroY - parapetBottomY) / Math.max(1, HERO_POS.y - worldFenceY);
  const heroDeckU = Math.max(1e-4, (HERO_POS.y - worldFenceY) / deckWorldSpan);
  const deckScaleSlope = (deckScale - scaleNear) / heroDeckU;

  function intersectHorizontalPlane(sy, planeY) {
    const ndcY = 1.0 - (2.0 * sy) / height;
    const dirY = (ndcY / fy) * cosP - sinP;
    const dirZ = (ndcY / fy) * (-sinP) - cosP;
    const d = (eyeY - planeY) / Math.max(0.02, -dirY);
    return {
      d,
      z: eyeZ + d * dirZ,
      xScale: (halfW * fx) / d,
    };
  }

  const parapetFrontHit = intersectHorizontalPlane(parapetTopY, deckElevationY);
  const parapetBackHit = intersectHorizontalPlane(parapetBottomY, deckElevationY);
  const heroHit = intersectHorizontalPlane(deckHeroY, deckElevationY);
  const deckBackHit = intersectHorizontalPlane(height, deckElevationY);

  const params = Object.freeze({
    width,
    height,
    halfW,
    halfH,
    vanishX,
    horizonY,
    fieldTopY,
    fenceBaseY,
    parapetTopY,
    parapetBottomY,
    deckHeroY,
    roadHalfTop,
    roadHalfBottom,
    roadHalfSpan: roadHalfBottom - roadHalfTop,
    worldFenceY,
    worldMinY,
    scaleNear,
    scaleFar,
    scaleSpan: scaleNear - scaleFar,
    perspRatio,
    perspRatioM1: perspRatio - 1,
    deckScale,
    deckScaleSlope,
    deckWorldSpan,
    deckSlope,
    zScale,
    baseAspect,
    fovY,
    fx,
    fy,
    roadRatio,
    roadRatioM1,
    fieldSpanY,
    vpSy,
    pitch,
    cosP,
    sinP,
    dNear,
    dFar,
    K,
    eyeY,
    eyeZ,
    roadNearZ,
    roadFarZ,
    roadMinZ,
    deckElevationY,
    parapetFrontZ: parapetFrontHit.z,
    parapetBackZ: parapetBackHit.z,
    deckHeroZ: heroHit.z,
    deckBackZ: deckBackHit.z,
    // World-to-screen billboard scale conversion factor: screenPx = worldSize * (halfH * fy) / depth
    billboardFactor: halfH * fy,
  });

  PARAM_CACHE.set(cfg, params);
  return params;
}

/**
 * Maps Fencefall logical coordinates `(wx, wy, wz)` into true 3D world space `(x, y, z)`,
 * writing directly into `out` (`Float32Array` or Array of length >= 3) for zero-GC hot loops.
 *
 * Returns `out`.
 */
export function worldTo3DInto(out, wx, wy, wz = 0, cameraCfg = CAMERA_3D, approach = false) {
  const p = deriveBattleCameraParams(cameraCfg);
  const xIn = Number.isFinite(wx) ? wx : p.vanishX;
  const yIn = Number.isFinite(wy) ? wy : 0;
  const zIn = Number.isFinite(wz) ? wz : 0;

  if (yIn > p.worldFenceY) {
    // Elevated fortress rampart deck: exact ray intersection with Y = deckElevationY
    const deckDy = yIn - p.worldFenceY;
    const groundSy = p.parapetBottomY + deckDy * p.deckSlope;
    const ndcX = (2.0 * xIn) / p.width - 1.0;
    const ndcY = 1.0 - (2.0 * groundSy) / p.height;
    const dirY = (ndcY / p.fy) * p.cosP - p.sinP;
    const dirZ = (ndcY / p.fy) * (-p.sinP) - p.cosP;
    const d = (p.eyeY - p.deckElevationY) / Math.max(0.02, -dirY);

    out[0] = d * (ndcX / p.fx);
    out[1] = p.deckElevationY + zIn;
    out[2] = p.eyeZ + d * dirZ;
    return out;
  }

  // Street boulevard plane (wy <= 512): exact 0.000px match to CAMERA_3D.projectPoint(wx, wy, 0)
  const safeY = Math.max(approach ? -180 : p.worldMinY, yIn);
  const u = safeY / p.worldFenceY;
  const denom = p.perspRatio - p.perspRatioM1 * u;
  const tRaw = denom <= 0.05 ? 1.0 : u / denom;
  const d = p.dFar / Math.max(0.05, 1.0 + p.roadRatioM1 * tRaw);

  out[0] = xIn - p.vanishX;
  out[1] = zIn;
  out[2] = p.eyeZ - (d - p.eyeY * p.sinP) / p.cosP;
  return out;
}

/**
 * Maps Fencefall logical world coordinates `(wx ∈ [0..360], wy ∈ [-24..640], wz >= 0)`
 * to true 3D world coordinates `{ x, y, z, scale, depth, fog, onDeck }`.
 */
export function worldTo3D(wx, wy, wz = 0, cameraCfg = CAMERA_3D) {
  const p = deriveBattleCameraParams(cameraCfg);
  const xIn = Number.isFinite(wx) ? wx : p.vanishX;
  const yIn = Number.isFinite(wy) ? wy : 0;
  const zIn = Number.isFinite(wz) ? wz : 0;

  if (yIn > p.worldFenceY) {
    const deckDy = yIn - p.worldFenceY;
    const deckU = deckDy / p.deckWorldSpan;
    const scale = p.scaleNear + p.deckScaleSlope * clamp(deckU, 0, 1.25);
    const groundSy = p.parapetBottomY + deckDy * p.deckSlope;
    const ndcX = (2.0 * xIn) / p.width - 1.0;
    const ndcY = 1.0 - (2.0 * groundSy) / p.height;
    const dirY = (ndcY / p.fy) * p.cosP - p.sinP;
    const dirZ = (ndcY / p.fy) * (-p.sinP) - p.cosP;
    const d = (p.eyeY - p.deckElevationY) / Math.max(0.02, -dirY);

    return {
      x: d * (ndcX / p.fx),
      y: p.deckElevationY + zIn,
      z: p.eyeZ + d * dirZ,
      scale,
      depth: 1,
      fog: 0,
      onDeck: true,
    };
  }

  const safeY = Math.max(p.worldMinY, yIn);
  const u = safeY / p.worldFenceY;
  const denom = p.perspRatio - p.perspRatioM1 * u;
  const tRaw = denom <= 0.05 ? 1.0 : u / denom;
  const depth = clamp(tRaw, 0, 1);
  const d = p.dFar / Math.max(0.05, 1.0 + p.roadRatioM1 * tRaw);
  const scale = Math.max(0.26, p.scaleFar + p.scaleSpan * tRaw);
  const fog = clamp(Math.pow(1 - depth, 1.8), 0, 1);

  return {
    x: xIn - p.vanishX,
    y: zIn,
    z: p.eyeZ - (d - p.eyeY * p.sinP) / p.cosP,
    scale,
    depth,
    fog,
    onDeck: false,
  };
}

/**
 * Builds the true 3D perspective battle camera aligned pixel-accurately with `CAMERA_3D`.
 *
 * - `aspect`: canvas width/height. Defaults to `cameraCfg.width / cameraCfg.height` (`0.5625`).
 *   When `aspect > 0.5625` (desktop/tablet), extends horizontal FOV smoothly so flanking
 *   Cyberpunk skyscrapers fill the entire widescreen canvas with zero black bars while keeping
 *   the central 360x640 battle arena locked to `arenaViewport`.
 * - `shakeX`, `shakeY`: logical screen-pixel camera shake offsets (exact pixel sync with 2D HUD).
 * - `pitchRecoil`: subtle pitch kick in radians on heavy gunfire/explosions.
 */
export function buildBattleCamera3D(
  cameraCfg = CAMERA_3D,
  aspect = null,
  shakeX = 0,
  shakeY = 0,
  pitchRecoil = 0
) {
  const p = deriveBattleCameraParams(cameraCfg);
  const safeAspect = Number.isFinite(aspect) && aspect > 0.05 ? aspect : p.baseAspect;
  const sxShake = Number.isFinite(shakeX) ? shakeX : 0;
  const syShake = Number.isFinite(shakeY) ? shakeY : 0;
  const recoil = clamp(Number.isFinite(pitchRecoil) ? pitchRecoil : 0, -0.18, 0.18);

  const effPitch = p.pitch - recoil;
  const cosP = Math.cos(effPitch);
  const sinP = Math.sin(effPitch);

  const eye = new Float32Array([0, p.eyeY, p.eyeZ]);
  const forward = new Float32Array([0, -sinP, -cosP]);
  const right = new Float32Array([1, 0, 0]);
  const up = new Float32Array([0, cosP, -sinP]);
  const target = new Float32Array([
    eye[0] + forward[0] * 100,
    eye[1] + forward[1] * 100,
    eye[2] + forward[2] * 100,
  ]);

  // Keep central 360x640 battle zone identically fitted to Canvas2D's `Math.min(w/360, h/640)`
  let effFovY = p.fovY;
  let arenaNormW = 1.0;
  let arenaNormH = 1.0;
  if (safeAspect >= p.baseAspect) {
    arenaNormW = p.baseAspect / safeAspect;
  } else {
    effFovY = 2.0 * Math.atan(Math.tan(p.fovY * 0.5) * (p.baseAspect / safeAspect));
    arenaNormH = safeAspect / p.baseAspect;
  }

  const near = 24.0;
  const far = 6500.0;

  const view = mat4LookAt(new Float32Array(16), eye, target, [0, 1, 0]);
  const proj = mat4Perspective(new Float32Array(16), effFovY, safeAspect, near, far);

  // Pixel-exact lens-shift shake in NDC (preserves 3D depth precision & matches 2D HUD shake!)
  if (sxShake !== 0 || syShake !== 0) {
    proj[8] -= ((2.0 * sxShake) / p.width) * arenaNormW;
    proj[9] += ((2.0 * syShake) / p.height) * arenaNormH;
  }

  const viewProj = mat4Multiply(new Float32Array(16), proj, view);
  const invViewProj = mat4Invert(new Float32Array(16), viewProj);

  return {
    view,
    proj,
    viewProj,
    invViewProj,
    eye,
    target,
    right,
    up,
    forward,
    aspect: safeAspect,
    baseAspect: p.baseAspect,
    fovY: effFovY,
    near,
    far,
    pitch: effPitch,
    roadNearZ: p.roadNearZ,
    roadFarZ: p.roadFarZ,
    roadMinZ: p.roadMinZ,
    deckElevationY: p.deckElevationY,
    parapetFrontZ: p.parapetFrontZ,
    parapetBackZ: p.parapetBackZ,
    deckHeroZ: p.deckHeroZ,
    deckBackZ: p.deckBackZ,
    arenaViewport: {
      normX: (1.0 - arenaNormW) * 0.5,
      normY: (1.0 - arenaNormH) * 0.5,
      normW: arenaNormW,
      normH: arenaNormH,
    },
    params: p,
  };
}

/**
 * Extracts orthonormal camera basis vectors (`right`, `up`, `forward`) and 3D `eye`
 * position directly from EITHER a `viewProj` `Float32Array(16)` matrix OR the camera
 * object returned by `buildBattleCamera3D`.
 *
 * Ideal for 3D camera-facing HD-2.5D actor billboards and PBR specular view-dir lighting.
 */
export function getCameraBasis(viewProjOrCamera) {
  // Fast path if passed the camera object from `buildBattleCamera3D`
  if (
    viewProjOrCamera
    && typeof viewProjOrCamera === 'object'
    && !ArrayBuffer.isView(viewProjOrCamera)
    && viewProjOrCamera.right
    && viewProjOrCamera.up
    && viewProjOrCamera.forward
    && viewProjOrCamera.eye
  ) {
    return {
      eye: new Float32Array(viewProjOrCamera.eye),
      right: new Float32Array(viewProjOrCamera.right),
      up: new Float32Array(viewProjOrCamera.up),
      forward: new Float32Array(viewProjOrCamera.forward),
    };
  }

  const vp = viewProjOrCamera;
  const fallback = {
    eye: new Float32Array([0, 520, 520]),
    right: new Float32Array([1, 0, 0]),
    up: new Float32Array([0, 0.866, -0.5]),
    forward: new Float32Array([0, -0.5, -0.866]),
  };
  if (!vp || vp.length < 16) return fallback;

  const inv = mat4Invert(new Float32Array(16), vp);
  if (!inv) return fallback;

  // Exact pinhole camera eye identity: `inv * [0, 0, 1, 0]^T` = column 2 of `inv`
  let ex, ey, ez;
  const ew = inv[11];
  if (Math.abs(ew) > 1e-9) {
    ex = inv[8] / ew;
    ey = inv[9] / ew;
    ez = inv[10] / ew;
  } else {
    const pNear = vec3TransformMat4(new Float32Array(3), [0, 0, -1], inv);
    ex = pNear[0]; ey = pNear[1]; ez = pNear[2];
  }

  const pFar = vec3TransformMat4(new Float32Array(3), [0, 0, 1], inv);
  let fx = pFar[0] - ex;
  let fy = pFar[1] - ey;
  let fz = pFar[2] - ez;
  let fLen = Math.hypot(fx, fy, fz) || 1;
  fx /= fLen; fy /= fLen; fz /= fLen;

  const pRight = vec3TransformMat4(new Float32Array(3), [1, 0, 0], inv);
  let rx = pRight[0] - ex;
  let ry = pRight[1] - ey;
  let rz = pRight[2] - ez;
  // Gram-Schmidt orthogonalize `right` against `forward`
  const rDotF = rx * fx + ry * fy + rz * fz;
  rx -= rDotF * fx;
  ry -= rDotF * fy;
  rz -= rDotF * fz;
  const rLen = Math.hypot(rx, ry, rz) || 1;
  rx /= rLen; ry /= rLen; rz /= rLen;

  // Right-handed `up = cross(right, forward)`
  let ux = ry * fz - rz * fy;
  let uy = rz * fx - rx * fz;
  let uz = rx * fy - ry * fx;
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen; uy /= uLen; uz /= uLen;

  return {
    eye: new Float32Array([ex, ey, ez]),
    right: new Float32Array([rx, ry, rz]),
    up: new Float32Array([ux, uy, uz]),
    forward: new Float32Array([fx, fy, fz]),
  };
}

/**
 * Unprojects a logical `(sx, sy)` screen point onto a horizontal 3D plane `Y = targetY`.
 * Useful for 3D ground laser reticle placement and mouse/touch raycasting.
 */
export function screenToWorld3D(sx, sy, targetY = 0, cam = null, cameraCfg = CAMERA_3D) {
  const camera = cam || buildBattleCamera3D(cameraCfg);
  const p = camera.params || deriveBattleCameraParams(cameraCfg);
  const inv = camera.invViewProj;
  if (!inv) return { x: 0, y: targetY, z: 0 };

  const av = camera.arenaViewport || { normX: 0, normY: 0, normW: 1, normH: 1 };
  const ndcX = ((sx / p.width) * av.normW + av.normX) * 2.0 - 1.0;
  const ndcY = 1.0 - ((sy / p.height) * av.normH + av.normY) * 2.0;

  const nearPt = vec3TransformMat4(new Float32Array(3), [ndcX, ndcY, -1], inv);
  const farPt = vec3TransformMat4(new Float32Array(3), [ndcX, ndcY, 1], inv);

  const dx = farPt[0] - nearPt[0];
  const dy = farPt[1] - nearPt[1];
  const dz = farPt[2] - nearPt[2];

  if (Math.abs(dy) < 1e-6) {
    return { x: nearPt[0], y: targetY, z: nearPt[2] };
  }
  const t = (targetY - nearPt[1]) / dy;
  return {
    x: nearPt[0] + dx * t,
    y: targetY,
    z: nearPt[2] + dz * t,
  };
}
