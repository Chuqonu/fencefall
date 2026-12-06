/**
 * Fencefall — GPU-Instanced HD-2.5D PBR Actor Renderer (WebGL 2 / GLSL 300 es).
 * Zero-dependency pure ESM.
 *
 * Handles 120–250+ simultaneous zombies, bosses, turrets, and the Hero effortlessly:
 *   1. Pass A (`renderShadows`): 1 single GPU-instanced draw call for ALL grounded soft
 *      elliptical contact shadows + pulsing Boss/Elite ground halos across the wet road & deck.
 *   2. Pass B (`renderEnemies`): GPU-instanced HD-2.5D PBR upright billboards grouped by
 *      `ActorAtlasCache` sprite key (Albedo + Normal + Emissive), sorted back-to-front by depth,
 *      with real-time per-pixel lighting against up to 48 live 3D dynamic point lights,
 *      Cyberpunk neon rim lighting, and shader-driven Combat FX (hit-flash emissive burst,
 *      cryo crystalline ice sheen, burn ember flames, poison/vulnerable rim, ward bubble,
 *      and pulsing boss/elite aura).
 *   3. Pass C (`renderDefenders`): Elevated Rampart Turrets & Hero standing tall on the
 *      compressed command deck (`deckHeroY = 604`, `HERO_ANCHOR_Y_OFFSET = -6 -> sy = 598`)
 *      so Hero's helmet, shoulders, and elemental rifle naturally rise in front of the parapet
 *      and overlap the lower boulevard edge with true hardware 3D depth!
 */

import { ARENA, HERO_POS, clamp, slotGeometry } from '../../shared.js';
import { CAMERA_3D, getBiomeLighting } from '../camera3d.js';
import {
  enemySize,
  enemyAltitude,
  isAirEnemy,
  getEnemyStatusValue,
} from '../enemies.js';
import { HERO_ANCHOR_Y_OFFSET, heroMuzzleOffset } from '../defenders.js';
import { createShaderProgram, createBuffer } from './context.js';
import { deriveBattleCameraParams, worldTo3DInto, screenToWorld3D } from './math3d.js';
import { MAX_DYNAMIC_LIGHTS } from './vfx3d.js';

const MAX_ACTORS = 450;
const ACTOR_INSTANCE_FLOATS = 16; // 4 x vec4
const SHADOW_INSTANCE_FLOATS = 8; // 2 x vec4

const SCRATCH_POS = new Float32Array(3);
const SCRATCH_GND = new Float32Array(3);

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function hexToLinear(input, fallback = [0.2, 0.85, 1.0]) {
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
    let r = 180, g = 180, b = 180;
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

/**
 * Computes exact 3D world-space Hero foot anchor (`outAnchor`) and exact 3D world-space
 * barrel muzzle tip (`outMuzzle`) synced pixel-for-pixel with `defenders.js` `heroMuzzleOffset`
 * and `HERO_ANCHOR_Y_OFFSET = -6` across all aim angles, recoil, reload, and aspect ratios!
 */
export function computeHero3DAnchors(outAnchor, outMuzzle, state, cam, aimAngle, recoil = 0, reloadProg = 0, cameraCfg = CAMERA_3D) {
  const p = cam?.params || deriveBattleCameraParams(cameraCfg);
  const heroX = finite(state?.hero?.x) ?? HERO_POS.x;
  const heroSy = p.deckHeroY + HERO_ANCHOR_Y_OFFSET; // 604 - 6 = 598
  const hit = screenToWorld3D(heroX, heroSy, p.deckElevationY, cam, cameraCfg);

  outAnchor[0] = hit.x;
  outAnchor[1] = p.deckElevationY;
  outAnchor[2] = hit.z;

  const dx = outAnchor[0] - cam.eye[0];
  const dy = outAnchor[1] - cam.eye[1];
  const dz = outAnchor[2] - cam.eye[2];
  const camDepth = Math.max(10, dx * cam.forward[0] + dy * cam.forward[1] + dz * cam.forward[2]);
  const pxToWorld = camDepth / p.billboardFactor;
  const heroScale = p.deckScale;
  const muz = heroMuzzleOffset(aimAngle, recoil, reloadProg);

  const ox = muz.x * heroScale * pxToWorld;
  const oy = -muz.y * heroScale * pxToWorld; // Canvas2D -Y is +up in 3D

  outMuzzle[0] = outAnchor[0] + cam.right[0] * ox + cam.up[0] * oy;
  outMuzzle[1] = outAnchor[1] + cam.right[1] * ox + cam.up[1] * oy;
  outMuzzle[2] = outAnchor[2] + cam.right[2] * ox + cam.up[2] * oy;

  return { camDepth, pxToWorld, heroScale, muz };
}

// =========================================================================
// GLSL 300 ES SHADER 1: INSTANCED GROUND CONTACT SHADOWS & AURA RINGS
// =========================================================================

const SHADOW_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aCorner;      // [-0.5..+0.5]
layout(location = 1) in vec4 aPosRadX;     // xyz = groundPos, w = radiusX
layout(location = 2) in vec4 aRadZAlpha;   // x = radiusZ, y = shadowAlpha, z = auraType (0=none, 1=elite, 2=boss, 3=hero), w = phase

uniform mat4 uViewProj;

out vec2 vUv;
out vec3 vMeta; // x = alpha, y = auraType, z = phase

void main() {
  vUv = aCorner * 2.0;
  vMeta = vec3(aRadZAlpha.y, aRadZAlpha.z, aRadZAlpha.w);
  vec3 worldPos = aPosRadX.xyz + vec3(aCorner.x * aPosRadX.w * 2.0, 0.0, aCorner.y * aRadZAlpha.x * 2.0);
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

const SHADOW_FS = `#version 300 es
precision highp float;

uniform float uTime;

in vec2 vUv;
in vec3 vMeta;

out vec4 fragColor;

void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0) discard;
  float r = sqrt(r2);

  // Soft grounded elliptical ambient-occlusion shadow
  float shadow = exp(-r2 * 2.85) * smoothstep(1.0, 0.32, r) * vMeta.x;
  vec3 col = vec3(0.005, 0.008, 0.018);
  float alpha = shadow;

  // Optional pulsing Boss / Elite / Hero ground tactical ring
  float aura = vMeta.y;
  if (aura > 0.5) {
    float ring = smoothstep(0.14, 0.02, abs(r - 0.84));
    float pulse = 0.72 + 0.28 * sin(uTime * 6.5 + vMeta.z);
    vec3 ringCol = aura > 2.5
      ? vec3(0.24, 1.15, 1.45) // Hero pad ring
      : aura > 1.5
        ? vec3(1.85, 0.16, 0.34) // Boss crimson threat ring
        : vec3(1.65, 1.12, 0.18); // Elite golden aura ring
    col = mix(col, ringCol, clamp(ring * 1.15, 0.0, 1.0));
    alpha = clamp(max(shadow, ring * 0.78 * pulse), 0.0, 0.95);
  }

  if (alpha < 0.01) discard;
  fragColor = vec4(col, alpha);
}
`;

// =========================================================================
// GLSL 300 ES SHADER 2: GPU-INSTANCED HD-2.5D PBR ACTORS (48-LIGHT LIT!)
// =========================================================================

const ACTOR_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aCorner;      // x in [0..1] left->right, y in [0..1] top->bottom
layout(location = 1) in vec4 aPosQuadW;    // xyz = foot anchor worldPos, w = quadWidthWorld
layout(location = 2) in vec4 aQuadHAnchor; // x = quadHeightWorld, y = footU, z = footV, w = fogAmount
layout(location = 3) in vec4 aCombatFx;    // x = hitFlash, y = cryoFreeze, z = burnEmber, w = poisonToxic
layout(location = 4) in vec4 aAuraMeta;    // x = bossAura, y = eliteOrWard, z = alphaMul, w = seed

uniform mat4 uViewProj;
uniform vec3 uCamRight;
uniform vec3 uCamUp;

out vec2 vUv;
out vec3 vWorldPos;
out float vFog;
out vec4 vFx;
out vec4 vAura;

void main() {
  float qw = aPosQuadW.w;
  float qh = aQuadHAnchor.x;
  float footU = aQuadHAnchor.y;
  float footV = aQuadHAnchor.z;

  // uv.x = 0 left .. 1 right; uv.y = 0 top .. 1 bottom (matches textures-pbr.js UNPACK_FLIP_Y=false!)
  vUv = aCorner;
  float localRight = (aCorner.x - footU) * qw;
  float localUp = (footV - aCorner.y) * qh;

  vec3 worldPos = aPosQuadW.xyz + uCamRight * localRight + uCamUp * localUp;
  vWorldPos = worldPos;
  vFog = aQuadHAnchor.w;
  vFx = aCombatFx;
  vAura = aAuraMeta;

  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

const ACTOR_FS = `#version 300 es
precision highp float;

uniform sampler2D uAlbedoTex;
uniform sampler2D uNormalTex;
uniform sampler2D uEmissiveTex;

uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamForward;
uniform float uTime;

uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform vec3 uKeyLight;
uniform vec3 uRimColor;
uniform vec3 uRoadTint;

uniform int uLightCount;
uniform vec4 uLightPosRad[${MAX_DYNAMIC_LIGHTS}];
uniform vec4 uLightColInt[${MAX_DYNAMIC_LIGHTS}];

in vec2 vUv;
in vec3 vWorldPos;
in float vFog;
in vec4 vFx;
in vec4 vAura;

out vec4 fragColor;

void main() {
  vec4 albedoSample = texture(uAlbedoTex, vUv);
  float alpha = albedoSample.a * vAura.z;
  if (alpha < 0.16) discard;

  vec3 albedo = pow(max(albedoSample.rgb, vec3(0.001)), vec3(2.2));
  vec3 nLocal = texture(uNormalTex, vUv).xyz * 2.0 - 1.0;
  float nLen = length(nLocal);
  nLocal = nLen > 0.01 ? (nLocal / nLen) : vec3(0.0, 0.0, 1.0);
  vec3 emissiveTex = pow(max(texture(uEmissiveTex, vUv).rgb, vec3(0.0)), vec3(2.2));

  // Transform OpenGL billboard tangent normal (+X right, +Y up, +Z toward camera) to world space
  vec3 N = normalize(uCamRight * nLocal.x + uCamUp * nLocal.y - uCamForward * nLocal.z);
  vec3 V = normalize(uCamPos - vWorldPos);
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float rimFactor = pow(clamp(1.0 - NdotV, 0.0, 1.0), 3.15);

  // 1. Crisp Biome Ambient + Key Light + Tight Cyberpunk Rim (preserves rich dark armor & sprite color!)
  vec3 hemi = mix(uRoadTint * 0.30 + vec3(0.06), uSkyHorizon * 0.36 + vec3(0.18), N.y * 0.5 + 0.5);
  vec3 keyDir = normalize(vec3(0.24, 0.72, 0.65));
  float keyDiff = max(dot(N, keyDir), 0.0);
  vec3 keyH = normalize(keyDir + V);
  float keySpec = pow(max(dot(N, keyH), 0.0), 30.0) * 0.14;

  vec3 lit = albedo * (hemi + vec3(0.26) + uKeyLight * keyDiff * 0.54) + (0.35 + 0.65 * albedo) * uKeyLight * keySpec;
  // Tight silhouette Cyberpunk rim light (no chalky wash across torso/face!)
  lit += uRimColor * (rimFactor * 0.30);

  // 2. Real-Time Dynamic Point Lights Loop with Hyperbolic Soft-Clamp (zero whiteout on Hero/Boss!)
  vec3 dynAccum = vec3(0.0);
  vec3 specTint = mix(vec3(0.38), albedo * 1.15, 0.65);
  for (int i = 0; i < ${MAX_DYNAMIC_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    vec4 pr = uLightPosRad[i];
    vec3 toL = pr.xyz - vWorldPos;
    float d2 = dot(toL, toL);
    float rad = pr.w;
    float r2 = rad * rad;
    if (d2 >= r2) continue;

    float invD = inversesqrt(max(d2, 1.0));
    vec3 L = toL * invD;
    float ndl = clamp((dot(N, L) + 0.22) / 1.22, 0.0, 1.0);
    if (ndl <= 0.001) continue;

    float q = clamp(1.0 - d2 / r2, 0.0, 1.0);
    float atten = (q * q) / (1.0 + d2 * 0.000055);
    vec4 ci = uLightColInt[i];
    vec3 radCol = ci.rgb * (ci.a * atten);

    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 32.0) * 0.14;
    float dynRim = rimFactor * max(dot(normalize(vec3(L.x, L.y, 0.0) + vec3(0.0001)), normalize(vec3(N.x, N.y, 0.0) + vec3(0.0001))), 0.0) * 0.18;
    dynAccum += (albedo * ndl * 0.68 + specTint * spec + specTint * dynRim) * radCol;
  }
  // Hyperbolic tone compression keeps Hero armor & Boss silhouettes vivid under stacked explosions!
  lit += dynAccum / (vec3(1.0) + dynAccum * 0.68);

  // 3. Emissive Map (glowing zombie eyes, boss cores, Hero cyan visor & elemental coils)
  lit += emissiveTex * 1.35;

  // 4. Shader-Driven Combat FX
  float hitFlash = vFx.x;
  float cryo = vFx.y;
  float burn = vFx.z;
  float poison = vFx.w;

  // Cryo Frozen / Slowed Crystalline Ice Sheen
  if (cryo > 0.01) {
    float facet = 0.7 + 0.3 * sin(vUv.x * 28.0 + vUv.y * 22.0 + uTime * 3.0);
    vec3 iceTint = vec3(0.24, 0.85, 1.22);
    lit = mix(lit, lit * vec3(0.55, 0.88, 1.12) + iceTint * (0.20 + rimFactor * 0.85 * facet), cryo * 0.78);
  }

  // Burn Ember Flickering Rim Glow
  if (burn > 0.01) {
    float lick = 0.6 + 0.4 * sin(vUv.y * 18.0 + uTime * 16.0 + vAura.w * 7.0);
    lit += vec3(1.45, 0.34, 0.06) * (rimFactor * 1.05 + 0.10) * lick * burn;
  }

  // Poison / Vulnerable / Paralyze Toxic Bio-Rim
  if (poison > 0.01) {
    float pulse = 0.72 + 0.28 * sin(uTime * 9.0 + vAura.w * 5.0);
    lit += vec3(0.42, 1.30, 0.18) * (rimFactor * 0.88 + 0.08) * pulse * poison;
  }

  // Boss / Elite / Ward Shield Aura Pulse
  float bossAura = vAura.x;
  float eliteWard = vAura.y;
  if (bossAura > 0.01) {
    float bp = 0.72 + 0.28 * sin(uTime * 7.5);
    lit += vec3(1.35, 0.12, 0.26) * (rimFactor * 0.88 * bp * bossAura);
  }
  if (eliteWard > 0.01) {
    if (eliteWard > 1.2) {
      float shieldHex = 0.75 + 0.25 * sin(vUv.x * 24.0 + vUv.y * 24.0 - uTime * 8.0);
      lit += vec3(0.22, 1.15, 1.55) * (rimFactor * 1.05 + 0.12) * shieldHex;
    } else {
      float ep = 0.75 + 0.25 * sin(uTime * 6.0 + vAura.w * 4.0);
      lit += vec3(1.28, 0.86, 0.18) * (rimFactor * 0.75 * ep * eliteWard);
    }
  }

  // Crisp Anatomy-Preserving Hit-Flash (never washes out Boss into solid white under rapid fire!)
  if (hitFlash > 0.01) {
    float hf = clamp(hitFlash, 0.0, 1.0);
    lit += (albedo * 0.65 + vec3(0.36, 0.26, 0.18) * (0.28 + rimFactor * 0.95)) * (hf * 0.82);
  }

  // 5. Aerial Perspective Horizon Mist (keeps glowing eyes piercing through fog!)
  float fogAmt = clamp(vFog * 0.62, 0.0, 0.72);
  lit = mix(lit, uFogColor * 0.95 + emissiveTex * 1.6, fogAmt);

  fragColor = vec4(max(lit, vec3(0.0)), clamp(alpha, 0.0, 1.0));
}
`;

// =========================================================================
// ACTORS 3D RENDERER FACTORY
// =========================================================================

export function createActors3D(gl, actorAtlasCache, cameraCfg = CAMERA_3D) {
  if (!gl) return null;

  const shadowProg = createShaderProgram(gl, SHADOW_VS, SHADOW_FS, 'actors:shadows');
  const actorProg = createShaderProgram(gl, ACTOR_VS, ACTOR_FS, 'actors:pbr-instanced');
  if (!shadowProg || !actorProg) {
    shadowProg?.dispose();
    actorProg?.dispose();
    return null;
  }

  // Shadow centered unit quad [-0.5..+0.5]
  const shadowQuad = new Float32Array([
    -0.5, -0.5,  0.5, -0.5,  0.5,  0.5,
    -0.5, -0.5,  0.5,  0.5, -0.5,  0.5,
  ]);
  const shadowVao = gl.createVertexArray();
  const shadowQuadVbo = createBuffer(gl, shadowQuad, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
  const shadowInstData = new Float32Array(MAX_ACTORS * SHADOW_INSTANCE_FLOATS);
  const shadowInstVbo = createBuffer(gl, shadowInstData, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);

  gl.bindVertexArray(shadowVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, shadowQuadVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, shadowInstVbo);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, SHADOW_INSTANCE_FLOATS * 4, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, SHADOW_INSTANCE_FLOATS * 4, 16);
  gl.vertexAttribDivisor(2, 1);
  gl.bindVertexArray(null);

  // Actor UV unit quad [0..1] x [0..1]
  const actorQuad = new Float32Array([
    0, 0,  1, 0,  1, 1,
    0, 0,  1, 1,  0, 1,
  ]);
  const actorVao = gl.createVertexArray();
  const actorQuadVbo = createBuffer(gl, actorQuad, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
  const actorInstData = new Float32Array(MAX_ACTORS * ACTOR_INSTANCE_FLOATS);
  const actorInstVbo = createBuffer(gl, actorInstData, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);

  gl.bindVertexArray(actorVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, actorQuadVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, actorInstVbo);
  const strideBytes = ACTOR_INSTANCE_FLOATS * 4;
  for (let loc = 1; loc <= 4; loc += 1) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, strideBytes, (loc - 1) * 16);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);

  const heroAnchorOut = new Float32Array(3);
  const heroMuzzleOut = new Float32Array(3);
  let lastActorCount = 0;
  let disposed = false;

  function bindCommonActorUniforms(cam, time, lighting, lightPack) {
    const skyHor = hexToLinear(lighting.skyHorizon, [0.16, 0.04, 0.08]);
    const fogCol = hexToLinear(lighting.fogColor, [0.08, 0.04, 0.08]);
    const keyCol = hexToLinear(lighting.keyLight, [1.0, 0.56, 0.16]);
    const rimCol = hexToLinear(lighting.rimColor, [0.08, 0.88, 1.0]);
    const roadCol = hexToLinear(lighting.roadTint, [0.02, 0.03, 0.05]);

    actorProg.use();
    gl.uniformMatrix4fv(actorProg.uniform('uViewProj'), false, cam.viewProj);
    gl.uniform3fv(actorProg.uniform('uCamPos'), cam.eye);
    gl.uniform3fv(actorProg.uniform('uCamRight'), cam.right);
    gl.uniform3fv(actorProg.uniform('uCamUp'), cam.up);
    gl.uniform3fv(actorProg.uniform('uCamForward'), cam.forward);
    gl.uniform1f(actorProg.uniform('uTime'), time);
    gl.uniform3fv(actorProg.uniform('uSkyHorizon'), skyHor);
    gl.uniform3fv(actorProg.uniform('uFogColor'), fogCol);
    gl.uniform3fv(actorProg.uniform('uKeyLight'), keyCol);
    gl.uniform3fv(actorProg.uniform('uRimColor'), rimCol);
    gl.uniform3fv(actorProg.uniform('uRoadTint'), roadCol);

    gl.uniform1i(actorProg.uniform('uLightCount'), lightPack?.count || 0);
    if (lightPack) {
      gl.uniform4fv(actorProg.uniform('uLightPosRad[0]'), lightPack.posRad);
      gl.uniform4fv(actorProg.uniform('uLightColInt[0]'), lightPack.colInt);
    }

    gl.uniform1i(actorProg.uniform('uAlbedoTex'), 0);
    gl.uniform1i(actorProg.uniform('uNormalTex'), 1);
    gl.uniform1i(actorProg.uniform('uEmissiveTex'), 2);
  }

  function drawInstancedBatch(sprite, count) {
    if (!sprite || count <= 0) return 0;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sprite.albedoTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, sprite.normalTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, sprite.emissiveTex);

    gl.bindBuffer(gl.ARRAY_BUFFER, actorInstVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, actorInstData.subarray(0, count * ACTOR_INSTANCE_FLOATS));
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    return 1;
  }

  function pushActorInstance(
    idx, wx, wy, wz, qw, qh, footU, footV, fog,
    hitFlash, cryo, burn, poison,
    bossAura, eliteWard, alphaMul, seed
  ) {
    const o = idx * ACTOR_INSTANCE_FLOATS;
    actorInstData[o] = wx;
    actorInstData[o + 1] = wy;
    actorInstData[o + 2] = wz;
    actorInstData[o + 3] = qw;
    actorInstData[o + 4] = qh;
    actorInstData[o + 5] = footU;
    actorInstData[o + 6] = footV;
    actorInstData[o + 7] = fog;
    actorInstData[o + 8] = hitFlash;
    actorInstData[o + 9] = cryo;
    actorInstData[o + 10] = burn;
    actorInstData[o + 11] = poison;
    actorInstData[o + 12] = bossAura;
    actorInstData[o + 13] = eliteWard;
    actorInstData[o + 14] = alphaMul;
    actorInstData[o + 15] = seed;
  }

  /**
   * Renders ALL enemy contact shadows (1 instanced draw call) + ALL GPU-instanced
   * HD-2.5D PBR zombies & bosses (grouped by sprite key, sorted back-to-front).
   */
  function renderEnemies(cam, state, time, lightPack, opts = {}) {
    if (disposed || !cam || !state || !actorAtlasCache) return 0;
    const enemies = Array.isArray(state.enemies) ? state.enemies : [];
    const lighting = opts.lighting || getBiomeLighting(state, Boolean(opts.hasBoss));
    const hitFlashFn = opts.getEnemyFlash;
    const p = cam.params || deriveBattleCameraParams(cameraCfg);

    const groups = new Map();
    let shadowCount = 0;
    let totalLiving = 0;

    for (let i = 0; i < enemies.length && totalLiving < MAX_ACTORS - 12; i += 1) {
      const e = enemies[i];
      if (!e || e.dead || !Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;

      const sz = enemySize(e);
      const air = isAirEnemy(e);
      const footOffset = finite(e.radius) ?? Math.min(sz.height * 0.38, 16);
      const footWy = clamp(e.y + footOffset, p.worldMinY, ARENA.fenceY);

      let wz = 0;
      if (air) {
        wz = enemyAltitude(e) * 1.15;
      } else if (e.leapTimer > 0) {
        wz = Math.sin(clamp(e.leapTimer, 0, 1) * Math.PI) * 20;
      }

      worldTo3DInto(SCRATCH_GND, e.x, footWy, 0, cameraCfg);
      worldTo3DInto(SCRATCH_POS, e.x, footWy, wz, cameraCfg);

      const isBoss = Boolean(e.isBoss || e.kind === 'boss' || String(e.kind || '').startsWith('boss_'));
      const isElite = Boolean(!isBoss && e.isElite);

      // Compute exact camera-space depth & scale
      const dx = SCRATCH_POS[0] - cam.eye[0];
      const dy = SCRATCH_POS[1] - cam.eye[1];
      const dz = SCRATCH_POS[2] - cam.eye[2];
      const camDepth = Math.max(12, dx * cam.forward[0] + dy * cam.forward[1] + dz * cam.forward[2]);
      const pxToWorld = camDepth / p.billboardFactor;

      // Match CAMERA_3D scale curve
      const u = clamp(footWy / p.worldFenceY, 0, 1);
      const tRaw = u / Math.max(0.05, p.perspRatio - p.perspRatioM1 * u);
      const actorScale = Math.max(0.26, p.scaleFar + p.scaleSpan * tRaw);
      const fog = clamp(Math.pow(1 - clamp(tRaw, 0, 1), 1.8), 0, 1);

      // 1. Add contact shadow instance (1 single GPU draw call for all 250+ shadows!)
      if (!e.burrowed && shadowCount < MAX_ACTORS) {
        const so = shadowCount * SHADOW_INSTANCE_FLOATS;
        const shRadX = Math.max(10, sz.width * 0.56);
        const shRadZ = Math.max(14, sz.width * 0.92);
        const airDim = air ? 0.52 : 1.0;
        shadowInstData[so] = SCRATCH_GND[0];
        shadowInstData[so + 1] = 0.35;
        shadowInstData[so + 2] = SCRATCH_GND[2];
        shadowInstData[so + 3] = shRadX * (isBoss ? 1.25 : 1.0);
        shadowInstData[so + 4] = shRadZ * (isBoss ? 1.25 : 1.0);
        shadowInstData[so + 5] = 0.68 * airDim * (1 - fog * 0.55);
        shadowInstData[so + 6] = isBoss ? 2.0 : isElite ? 1.0 : 0.0;
        shadowInstData[so + 7] = (e.driftPhase || i * 0.7);
        shadowCount += 1;
      }

      // 2. Acquire baked 3-channel PBR sprite trio from ActorAtlasCache
      const sprite = actorAtlasCache.getEnemySprite(e, { time: opts.reduced ? 0 : time, isBoss, isElite });
      if (!sprite) continue;

      let grp = groups.get(sprite.key);
      if (!grp) {
        grp = { sprite, items: [], sumZ: 0 };
        groups.set(sprite.key, grp);
      }

      const flash = typeof hitFlashFn === 'function'
        ? hitFlashFn(e)
        : (Number.isFinite(e.flashTimer) && e.flashTimer > 0 ? clamp(e.flashTimer * 6, 0, 1) : 0);
      const freezeV = getEnemyStatusValue(e, 'freeze');
      const slowV = Math.max(getEnemyStatusValue(e, 'slow'), getEnemyStatusValue(e, 'frostbite'));
      const cryo = freezeV > 0 ? 1.0 : slowV > 0 ? 0.52 : 0.0;
      const burn = getEnemyStatusValue(e, 'burn') > 0 ? 1.0 : 0.0;
      const poison = (getEnemyStatusValue(e, 'poison') > 0 || getEnemyStatusValue(e, 'vulnerable') > 0 || getEnemyStatusValue(e, 'paralyze') > 0) ? 0.9 : 0.0;
      const hasWard = Number.isFinite(e.wardShield) && e.wardShield > 0;
      const eliteWard = hasWard ? 1.5 : (isElite ? 1.0 : 0.0);
      const alphaMul = e.phased === true ? 0.42 : 1.0;

      grp.items.push({
        wx: SCRATCH_POS[0],
        wy: SCRATCH_POS[1] + 0.4,
        wz: SCRATCH_POS[2],
        qw: sprite.logicalW * actorScale * pxToWorld,
        qh: sprite.logicalH * actorScale * pxToWorld,
        fog,
        flash,
        cryo,
        burn,
        poison,
        bossAura: isBoss ? 1.0 : 0.0,
        eliteWard,
        alphaMul,
        seed: finite(e.driftPhase) ?? (i * 0.37),
      });
      grp.sumZ += SCRATCH_POS[2];
      totalLiving += 1;
    }

    lastActorCount = totalLiving;
    let draws = 0;

    // Draw Pass A: ALL contact shadows + boss/elite ground halos in 1 single instanced draw call!
    if (shadowCount > 0) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);

      shadowProg.use();
      gl.uniformMatrix4fv(shadowProg.uniform('uViewProj'), false, cam.viewProj);
      gl.uniform1f(shadowProg.uniform('uTime'), time);

      gl.bindVertexArray(shadowVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, shadowInstVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, shadowInstData.subarray(0, shadowCount * SHADOW_INSTANCE_FLOATS));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, shadowCount);
      gl.bindVertexArray(null);
      draws += 1;
    }

    // Draw Pass B: GPU-Instanced PBR Zombies & Bosses sorted back-to-front by depth!
    if (groups.size > 0) {
      const sortedGroups = Array.from(groups.values());
      sortedGroups.sort((a, b) => (a.sumZ / a.items.length) - (b.sumZ / b.items.length));

      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);

      bindCommonActorUniforms(cam, time, lighting, lightPack);
      gl.bindVertexArray(actorVao);

      for (let g = 0; g < sortedGroups.length; g += 1) {
        const grp = sortedGroups[g];
        const items = grp.items;
        // Sort instances within each texture group back-to-front (smaller Z = farther)
        items.sort((a, b) => a.wz - b.wz);
        const sprite = grp.sprite;
        const n = Math.min(items.length, MAX_ACTORS);
        for (let k = 0; k < n; k += 1) {
          const it = items[k];
          pushActorInstance(
            k, it.wx, it.wy, it.wz, it.qw, it.qh,
            sprite.footU, sprite.footV, it.fog,
            it.flash, it.cryo, it.burn, it.poison,
            it.bossAura, it.eliteWard, it.alphaMul, it.seed
          );
        }
        draws += drawInstancedBatch(sprite, n);
      }

      gl.bindVertexArray(null);
    }

    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    return draws;
  }

  /**
   * Renders Elevated Rampart Defenders (Turrets + Foreground Hero overlapping parapet!)
   * after `world3d.renderRampart`, returning exact 3D Hero anchor & rifle muzzle coordinates.
   */
  function renderDefenders(cam, state, time, lightPack, opts = {}) {
    if (disposed || !cam || !state || !actorAtlasCache) {
      return { draws: 0, heroAnchor3D: heroAnchorOut, muzzle3D: heroMuzzleOut };
    }

    const lighting = opts.lighting || getBiomeLighting(state, Boolean(opts.hasBoss));
    const p = cam.params || deriveBattleCameraParams(cameraCfg);
    const aimAngle = finite(opts.aimAngle) ?? -Math.PI / 2;
    const recoil = clamp(finite(opts.recoil) ?? 0, 0, 1);
    const muzzleStr = clamp(finite(opts.muzzleStr) ?? 0, 0, 1);
    const overdrive = Boolean((state.overdrive?.activeTimer || 0) > 0);
    const reloading = Boolean((state.gun?.reloadTimer || 0) > 0);
    const reloadProg = reloading && state.gun?.reloadTime > 0
      ? clamp(1 - state.gun.reloadTimer / state.gun.reloadTime, 0, 1)
      : 0;
    const gunElement = String(state.gun?.element || 'physical').toLowerCase();

    const upgrades = state.upgrades || {};
    let totalLevels = 0;
    for (const v of Object.values(upgrades)) {
      if (Number.isFinite(v)) totalLevels += v;
    }

    // 1. Exact 3D Hero anchor & rifle muzzle synced with `defenders.js`
    const heroGeom = computeHero3DAnchors(
      heroAnchorOut, heroMuzzleOut, state, cam, aimAngle, recoil, reloadProg, cameraCfg
    );

    let draws = 0;

    // 2. Grounded shadow on elevated Command Deck under Hero & Turrets
    let shCount = 0;
    shadowInstData[0] = heroAnchorOut[0];
    shadowInstData[1] = p.deckElevationY + 0.35;
    shadowInstData[2] = heroAnchorOut[2];
    shadowInstData[3] = 28;
    shadowInstData[4] = 22;
    shadowInstData[5] = 0.65;
    shadowInstData[6] = overdrive ? 3.0 : 0.0;
    shadowInstData[7] = 0;
    shCount = 1;

    const slots = Array.isArray(state.slots) ? state.slots : [];
    const turretEntries = [];
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      const unit = slot?.unit;
      if (!unit) continue;
      if (unit.kind === 'hero' || unit.type === 'hero') continue;
      const origin = (Number.isFinite(slot.x) && Number.isFinite(slot.y)) ? slot : slotGeometry(i);
      worldTo3DInto(SCRATCH_POS, origin.x, origin.y, 0, cameraCfg);
      const dx = SCRATCH_POS[0] - cam.eye[0];
      const dy = SCRATCH_POS[1] - cam.eye[1];
      const dz = SCRATCH_POS[2] - cam.eye[2];
      const camDepth = Math.max(10, dx * cam.forward[0] + dy * cam.forward[1] + dz * cam.forward[2]);
      const pxToWorld = camDepth / p.billboardFactor;
      const sprite = actorAtlasCache.getTurretSprite(unit, { aimAngle: -Math.PI / 2 });
      if (!sprite) continue;
      turretEntries.push({
        sprite,
        x: SCRATCH_POS[0],
        y: p.deckElevationY + 0.4,
        z: SCRATCH_POS[2],
        qw: sprite.logicalW * p.deckScale * pxToWorld,
        qh: sprite.logicalH * p.deckScale * pxToWorld,
        flash: typeof opts.getUnitFlash === 'function' ? opts.getUnitFlash(unit.id) : 0,
      });
      if (shCount < MAX_ACTORS) {
        const so = shCount * SHADOW_INSTANCE_FLOATS;
        shadowInstData[so] = SCRATCH_POS[0];
        shadowInstData[so + 1] = p.deckElevationY + 0.35;
        shadowInstData[so + 2] = SCRATCH_POS[2];
        shadowInstData[so + 3] = 20;
        shadowInstData[so + 4] = 16;
        shadowInstData[so + 5] = 0.58;
        shadowInstData[so + 6] = 0;
        shadowInstData[so + 7] = i;
        shCount += 1;
      }
    }

    if (shCount > 0) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);

      shadowProg.use();
      gl.uniformMatrix4fv(shadowProg.uniform('uViewProj'), false, cam.viewProj);
      gl.uniform1f(shadowProg.uniform('uTime'), time);
      gl.bindVertexArray(shadowVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, shadowInstVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, shadowInstData.subarray(0, shCount * SHADOW_INSTANCE_FLOATS));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, shCount);
      gl.bindVertexArray(null);
      draws += 1;
    }

    // 3. Draw Elevated Rampart Turrets + Foreground Hero (true 3D overlap over parapet & road!)
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);

    bindCommonActorUniforms(cam, time, lighting, lightPack);
    gl.bindVertexArray(actorVao);

    for (let i = 0; i < turretEntries.length; i += 1) {
      const te = turretEntries[i];
      pushActorInstance(
        0, te.x, te.y, te.z, te.qw, te.qh,
        te.sprite.footU, te.sprite.footV, 0.0,
        te.flash * 0.45, 0, 0, 0,
        0, 0, 1.0, i
      );
      draws += drawInstancedBatch(te.sprite, 1);
    }

    const heroSprite = actorAtlasCache.getHeroSprite({
      element: gunElement,
      aimAngle,
      overdrive,
      reloading,
      totalLevels,
    });
    if (heroSprite) {
      const recoilKickWorld = recoil * 2.2 * heroGeom.pxToWorld;
      const hx = heroAnchorOut[0] - Math.cos(aimAngle) * recoilKickWorld * 0.4;
      const hy = heroAnchorOut[1] + 0.5;
      const hz = heroAnchorOut[2] + recoilKickWorld * 0.5;
      pushActorInstance(
        0, hx, hy, hz,
        heroSprite.logicalW * heroGeom.heroScale * heroGeom.pxToWorld,
        heroSprite.logicalH * heroGeom.heroScale * heroGeom.pxToWorld,
        heroSprite.footU, heroSprite.footV, 0.0,
        0.0, 0, 0, 0,
        0, 0.0, 1.0, 0
      );
      draws += drawInstancedBatch(heroSprite, 1);
      lastActorCount += 1 + turretEntries.length;
    }

    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);

    return { draws, heroAnchor3D: heroAnchorOut, muzzle3D: heroMuzzleOut };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    shadowProg.dispose();
    actorProg.dispose();
    gl.deleteVertexArray(shadowVao);
    gl.deleteBuffer(shadowQuadVbo);
    gl.deleteBuffer(shadowInstVbo);
    gl.deleteVertexArray(actorVao);
    gl.deleteBuffer(actorQuadVbo);
    gl.deleteBuffer(actorInstVbo);
  }

  return {
    renderEnemies,
    renderDefenders,
    getActorCount: () => lastActorCount,
    dispose,
  };
}
