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
import { ENEMIES } from '../../data/enemies.js';
import { footWorldY, sampleEnemy } from '../actor-motion.js';
import { MAX_REFLECTIONS, createRoadReflections } from './road-reflections.js';
import { missionMesh } from '../mission-art.js';
import { prismRig } from '../prism.js';
import { repairTruck } from '../truck-rig.js';
import { bridgeLink } from '../dawn-signals.js';
import { stagePoint } from '../viewport.js';
import { createRigBatch,RIG_PROGRAM } from './rig-batch.js';
import { CAMERA_3D, getBiomeLighting } from '../camera3d.js';
import {
  enemySize,
  enemyAltitude,
  isAirEnemy,
  getEnemyStatusValue,
} from '../enemies.js';
import { HERO_ANCHOR_Y_OFFSET, heroMuzzleOffset } from '../defenders.js';
import { createShaderBatch, createBuffer } from './context.js';
import { deriveBattleCameraParams, worldTo3DInto, screenToWorld3D } from './math3d.js';
import { MAX_DYNAMIC_LIGHTS, computeProjectile3DInto } from './vfx3d.js';

const FULL_UV = new Float32Array([0,0,1,1]);
const MAX_ACTORS = 450;
const ACTOR_INSTANCE_FLOATS = 20; // 5 x vec4
const MAX_SHADOWS = MAX_ACTORS * 3;
const SHADOW_INSTANCE_FLOATS = 8; // 2 x vec4

const SCRATCH_POS = new Float32Array(3);
const SCRATCH_POS_PREV = new Float32Array(3);
const SCRATCH_GND = new Float32Array(3);

export const PBR_PROJECTILE_KINDS = new Set([
  'thermobaric',
  'interceptor_missile',
  'dry_ice',
  'dry_ice_shard',
  'glacier',
  'air_blade',
]);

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
  // The base is bolted to the deck, not the display. Undo the staged
  // projection in screenToWorld3D using a point through that same lens.
  const lens=cam?.stageLens;
  const staged=lens ? stagePoint(heroX,heroSy,lens) : null;
  const hit = screenToWorld3D(staged?.sx ?? heroX, staged?.sy ?? heroSy, p.deckElevationY, cam, cameraCfg);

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

/**
 * The top assembly is baked upright around its trunnion. Solve the translation
 * from the live muzzle so barrel tip, beam and projectile always coincide.
 * Returned coordinates are camera-right and camera-up in unscaled hero units.
 */
export function heroAssemblyPose(aimAngle, liveMuzzle) {
  const angle = finite(aimAngle) ?? -Math.PI / 2;
  const neutral = heroMuzzleOffset(angle);
  return {
    right: neutral.pivotX + liveMuzzle.x - neutral.x,
    up: -(neutral.pivotY + liveMuzzle.y - neutral.y),
    rotation: -(angle + Math.PI / 2),
  };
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
flat out vec3 vSignal;
out vec3 vMeta; // x = alpha, y = auraType, z = phase

void main() {
  vUv = aCorner * 2.0;
  vMeta = vec3(aRadZAlpha.y, aRadZAlpha.z, aRadZAlpha.w);
  vec3 worldPos = aPosRadX.xyz + vec3(aCorner.x * aPosRadX.w * 2.0, 0.0, aCorner.y * aRadZAlpha.x * 2.0);
  vSignal = vec3(0.);
  if (aRadZAlpha.z < 0.) {
    uint ink = uint(aRadZAlpha.w);
    vec3 rgb = vec3(ink >> 16, (ink >> 8) & 255u, ink & 255u) / 255.;
    vSignal = rgb*rgb*aRadZAlpha.y;
    vMeta.z = worldPos.x*.53-worldPos.z*.94;
  }
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

const SHADOW_FS = `#version 300 es
precision highp float;

uniform float uTime;

in vec2 vUv;
in vec3 vMeta;
flat in vec3 vSignal;

out vec4 fragColor;

void main() {
  if (vMeta.y<0.) {
    float phase=sin(vMeta.z);
    float x=vUv.x+phase*.09;
    float pool=max(0.,1.-x*x-vUv.y*vUv.y);
    float strip=max(0.,1.-abs(x)*3.4);
    float ripple=.37+.63*smoothstep(-.93,.38,phase);
    fragColor=vec4(vSignal*pool*pool*(.43+1.32*strip*ripple),0.);
    return;
  }
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0) discard;
  float r = sqrt(r2);

  // Soft grounded elliptical ambient-occlusion shadow
  float shadow = exp(-r2 * 2.85) * (1.-smoothstep(.32,1.,r)) * vMeta.x;
  vec3 col = vec3(0.005, 0.008, 0.018);
  float alpha = shadow;

  // Optional pulsing Boss / Elite / Hero ground tactical ring
  float aura = vMeta.y;
  if (aura > 0.5) {
    float ring = 1.-smoothstep(.025,.078,abs(r-.84));
    if (aura<2.5) {
      float gaps = sin(atan(vUv.y,vUv.x)*6.+vMeta.z);
      ring *= .32+.68*smoothstep(-.75,-.38,gaps);
    }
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
  fragColor = vec4(col*alpha, alpha);
}
`;

// =========================================================================
// GLSL 300 ES SHADER 2: GPU-INSTANCED HD-2.5D PBR ACTORS & TACTICAL HARDWARE
// Supports upright billboards (mode=0), ground-plane decals (mode=1: frag_mine),
// and velocity-rotated warhead sprites (mode=2: missiles/cryo spears/air blades)!
// =========================================================================

const ACTOR_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aCorner;      // x in [0..1] left->right, y in [0..1] top->bottom
layout(location = 1) in vec4 aPosQuadW;    // xyz = anchor worldPos, w = quadWidthWorld
layout(location = 2) in vec4 aQuadHAnchor; // x = quadHeightWorld, y = footU, z = footV, w = fogAmount
layout(location = 3) in vec4 aCombatFx;    // x = hitFlash (>1.05 = 1-frame white pop), y = cryoFreeze, z = burnEmber, w = poisonToxic
layout(location = 4) in vec4 aAuraMeta;    // x = bossAura, y = eliteOrWard, z = alphaMul, w = seed
layout(location = 5) in vec4 aOrient;      // x = mode (0=billboard, 1=groundPlane, 2=rotatedBillboard), y = rotRad, z = squashX, w = squashY

uniform mat4 uViewProj;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec4 uInk;

out vec2 vUv;
out vec3 vWorldPos;
out float vFog;
out vec4 vFx;
out vec4 vAura;
out vec2 vOrientModeRot;

void main() {
  float qw = aPosQuadW.w;
  float qh = aQuadHAnchor.x;
  float footU = aQuadHAnchor.y;
  float footV = aQuadHAnchor.z;
  float mode = aOrient.x;
  float rot = aOrient.y;
  float sqX = aOrient.z > 0.01 ? aOrient.z : 1.0;
  float sqY = aOrient.w > 0.01 ? aOrient.w : 1.0;

  // uv.x = 0 left .. 1 right; uv.y = 0 top .. 1 bottom (matches textures-pbr.js UNPACK_FLIP_Y=false!)
  vUv = mix(uInk.xy,uInk.zw,aCorner);
  float localRight = (vUv.x - footU) * qw * sqX;
  float localUp = (footV - vUv.y) * qh * sqY;

  vec3 worldPos;
  if (mode > 0.5 && mode < 1.5) {
    // Mode 1: Flush Ground-Plane Perspective PBR Decal (e.g. Military Armored Landmine)
    float localZ = (vUv.y - footV) * qh * sqY;
    worldPos = aPosQuadW.xyz + vec3(localRight, 0.0, localZ);
  } else if (mode > 1.5) {
    // Mode 2: In-Plane Rotated Camera-Facing PBR Sprite (Velocity-Aligned Warheads/Blades)
    float c = cos(rot);
    float s = sin(rot);
    float rx = localRight * c - localUp * s;
    float ry = localRight * s + localUp * c;
    worldPos = aPosQuadW.xyz + uCamRight * rx + uCamUp * ry;
  } else {
    // Mode 0: Upright HD-2.5D Camera-Facing Billboard (Zombies, Bosses, Hero, Drones, Vehicles, Pylons)
    worldPos = aPosQuadW.xyz + uCamRight * localRight + uCamUp * localUp;
  }

  vWorldPos = worldPos;
  vFog = aQuadHAnchor.w;
  vFx = aCombatFx;
  vAura = aAuraMeta;
  vOrientModeRot = vec2(mode, rot);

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
uniform float uAlphaCutoff;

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
in vec2 vOrientModeRot;

out vec4 fragColor;

void main() {
  vec4 albedoSample = texture(uAlbedoTex, vUv);
  float alpha = albedoSample.a * vAura.z;
  float cutoff = uAlphaCutoff > 0.01 ? uAlphaCutoff : 0.44;
  if (alpha < cutoff) discard;

  vec3 albedo = pow(max(albedoSample.rgb, vec3(0.001)), vec3(2.2));
  vec3 nLocal = texture(uNormalTex, vUv).xyz * 2.0 - 1.0;
  float nLen = length(nLocal);
  nLocal = nLen > 0.01 ? (nLocal / nLen) : vec3(0.0, 0.0, 1.0);
  vec3 emissiveTex = pow(max(texture(uEmissiveTex, vUv).rgb, vec3(0.0)), vec3(2.2));

  // Transform OpenGL tangent normal (+X right, +Y up, +Z outward) into world space per orientation mode
  float oMode = vOrientModeRot.x;
  vec3 N;
  if (oMode > 0.5 && oMode < 1.5) {
    // Ground-plane decal normal: +X right, +Y upward out of asphalt, -Z forward
    N = normalize(vec3(nLocal.x, max(0.32, nLocal.z), -nLocal.y));
  } else if (oMode > 1.5) {
    float c = cos(vOrientModeRot.y);
    float s = sin(vOrientModeRot.y);
    float rnx = nLocal.x * c - nLocal.y * s;
    float rny = nLocal.x * s + nLocal.y * c;
    N = normalize(uCamRight * rnx + uCamUp * rny - uCamForward * nLocal.z);
  } else {
    N = normalize(uCamRight * nLocal.x + uCamUp * nLocal.y - uCamForward * nLocal.z);
  }

  vec3 V = normalize(uCamPos - vWorldPos);
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float fRim = clamp(1.0 - NdotV, 0.0, 1.0);
  float rimFactor = fRim * fRim * fRim;

  // 1. Crisp Biome Ambient + Key Light + Tight Cyberpunk Rim (preserves rich dark armor & hardware detail!)
  vec3 hemi = mix(uRoadTint * 0.30 + vec3(0.06), uSkyHorizon * 0.36 + vec3(0.18), N.y * 0.5 + 0.5);
  vec3 keyDir = normalize(vec3(0.24, 0.72, 0.65));
  float keyDiff = max(dot(N, keyDir), 0.0);
  vec3 keyH = normalize(keyDir + V);
  float keySpec = pow(max(dot(N, keyH), 0.0), 30.0) * 0.16;

  vec3 lit = albedo * (hemi + vec3(0.26) + uKeyLight * keyDiff * 0.54) + (0.35 + 0.65 * albedo) * uKeyLight * keySpec;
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
    float spec = pow(max(dot(N, H), 0.0), 32.0) * 0.16;
    float dynRim = rimFactor * max(dot(normalize(vec3(L.x, L.y, 0.0) + vec3(0.0001)), normalize(vec3(N.x, N.y, 0.0) + vec3(0.0001))), 0.0) * 0.18;
    dynAccum += (albedo * ndl * 0.68 + specTint * spec + specTint * dynRim) * radCol;
  }
  lit += dynAccum / (vec3(1.0) + dynAccum * 0.68);

  // 3. Emissive Map (glowing zombie eyes, drone optical lens, mine LED, vehicle headlights, cryo coils)
  lit += emissiveTex * 1.42;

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

  // 1-Frame Crisp White Hit-Flash (hitFlash > 1.05 from hitFlashTimer) + trailing specular hit glow
  if (hitFlash > 1.05) {
    float whiteMix = bossAura > 0.5 ? 0.54 : 0.82;
    lit = mix(lit, vec3(1.48, 1.52, 1.58), whiteMix);
  } else if (hitFlash > 0.01) {
    float hf = clamp(hitFlash, 0.0, 1.0);
    lit += (albedo * 0.65 + vec3(0.36, 0.26, 0.18) * (0.28 + rimFactor * 0.95)) * (hf * 0.82);
  }

  // 5. Aerial Perspective Horizon Mist (keeps glowing eyes/lenses piercing through fog!)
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

  const [shadowProg, actorProg, rigProgram] = createShaderBatch(gl, [
    [SHADOW_VS, SHADOW_FS, 'actors:shadows'],
    [ACTOR_VS, ACTOR_FS, 'actors:pbr-instanced'],
    RIG_PROGRAM,
  ]);
  if (!shadowProg || !actorProg || !rigProgram) {
    rigProgram?.dispose();
    shadowProg?.dispose();
    actorProg?.dispose();
    return null;
  }

  // Resolve locations while the program batch is still local. Doing this
  // on the first spawn forced a round trip behind several full frames of
  // queued graphics. The mesh, materials and instance streams stay lazy.
  for (const key of ['atlas','vp','eye','rim','key','fog','count','posRad[0]','colInt[0]']) {
    rigProgram.uniform(key);
  }

  // Shadow centered unit quad [-0.5..+0.5]
  const shadowQuad = new Float32Array([
    -0.5, -0.5,  0.5, -0.5,  0.5,  0.5,
    -0.5, -0.5,  0.5,  0.5, -0.5,  0.5,
  ]);
  const shadowVao = gl.createVertexArray();
  const shadowQuadVbo = createBuffer(gl, shadowQuad, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
  const reflections = createRoadReflections();
  const shadowInstData = new Float32Array((MAX_SHADOWS + MAX_REFLECTIONS) * SHADOW_INSTANCE_FLOATS);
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
  // Ring-allocated streaming VBO (2048 instance capacity) prevents mobile TBDR pipeline sync stalls
  // caused by repeatedly overwriting byte offset 0 on consecutive drawArraysInstanced batches!
  const RING_INSTANCE_CAPACITY = MAX_ACTORS * 8;
  const strideBytes = ACTOR_INSTANCE_FLOATS * 4;
  const ringBufferByteSize = RING_INSTANCE_CAPACITY * strideBytes;
  const actorVao = gl.createVertexArray();
  const actorQuadVbo = createBuffer(gl, actorQuad, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
  const actorInstData = new Float32Array(MAX_ACTORS * ACTOR_INSTANCE_FLOATS);
  const actorInstVbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, actorInstVbo);
  gl.bufferData(gl.ARRAY_BUFFER, ringBufferByteSize, gl.STREAM_DRAW);
  let ringInstanceCursor = 0;

  gl.bindVertexArray(actorVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, actorQuadVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, actorInstVbo);
  for (let loc = 1; loc <= 5; loc += 1) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, strideBytes, (loc - 1) * 16);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);

  const heroAnchorOut = new Float32Array(3);
  const heroMuzzleOut = new Float32Array(3);
  let lastActorCount = 0;
  let rig = null;
  let hwCounts = { drones: 0, mines: 0, vehicles: 0, pylons: 0, warheads: 0, total: 0 };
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
    gl.uniform1f(actorProg.uniform('uAlphaCutoff'), 0.42);
  }

  function drawInstancedBatch(sprite, count) {
    if (!sprite || count <= 0) return 0;
    gl.uniform4fv(actorProg.uniform('uInk'),sprite.bounds || FULL_UV);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sprite.albedoTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, sprite.normalTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, sprite.emissiveTex);

    gl.bindBuffer(gl.ARRAY_BUFFER, actorInstVbo);
    if (ringInstanceCursor + count > RING_INSTANCE_CAPACITY) {
      // Orphan streaming buffer cleanly once when ring wraps around (zero driver sync stall!)
      gl.bufferData(gl.ARRAY_BUFFER, ringBufferByteSize, gl.STREAM_DRAW);
      ringInstanceCursor = 0;
    }
    const baseByteOffset = ringInstanceCursor * strideBytes;
    gl.bufferSubData(gl.ARRAY_BUFFER, baseByteOffset, actorInstData.subarray(0, count * ACTOR_INSTANCE_FLOATS));
    for (let loc = 1; loc <= 5; loc += 1) {
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, strideBytes, baseByteOffset + (loc - 1) * 16);
    }
    ringInstanceCursor += count;
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    return 1;
  }

  function flushShadowBatch(cam, time, shadowCount, road=null) {
    if (shadowCount <= 0) return 0;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    // Premultiplied shadows and additive (alpha zero) highlights can share
    // the same stream, blend equation and draw call.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);

    shadowProg.use();
    gl.uniformMatrix4fv(shadowProg.uniform('uViewProj'), false, cam.viewProj);
    gl.uniform1f(shadowProg.uniform('uTime'), time);

    gl.bindVertexArray(shadowVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, shadowInstVbo);
    // A single upload feeds both shadow and reflection quads. The latter
    // reuse the existing VAO and are additive, limited by the actual road mask.
    const lamps=road ? reflections.count : 0;
    const start=shadowCount*SHADOW_INSTANCE_FLOATS;
    if (lamps) shadowInstData.set(reflections.data,start);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,shadowInstData,0,start+lamps*SHADOW_INSTANCE_FLOATS);
    gl.drawArraysInstanced(gl.TRIANGLES,0,6,shadowCount+lamps);
    gl.bindVertexArray(null);
    return 1;
  }

  function pushActorInstance(
    idx, wx, wy, wz, qw, qh, footU, footV, fog,
    hitFlash, cryo, burn, poison,
    bossAura, eliteWard, alphaMul, seed,
    orientMode = 0.0, rotRad = 0.0, squashX = 1.0, squashY = 1.0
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
    actorInstData[o + 16] = orientMode;
    actorInstData[o + 17] = rotRad;
    actorInstData[o + 18] = squashX;
    actorInstData[o + 19] = squashY;
  }

  function drawGroupedActorBatches(cam, time, lighting, lightPack, groups, depthWrite = true) {
    if (groups.size === 0) return 0;
    const sortedGroups = Array.from(groups.values());
    sortedGroups.sort((a, b) => (a.sumZ / a.items.length) - (b.sumZ / b.items.length));

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(depthWrite);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);

    bindCommonActorUniforms(cam, time, lighting, lightPack);
    gl.uniform1f(actorProg.uniform('uAlphaCutoff'), depthWrite ? 0.46 : 0.12);
    gl.bindVertexArray(actorVao);

    let draws = 0;
    for (let g = 0; g < sortedGroups.length; g += 1) {
      const grp = sortedGroups[g];
      const items = grp.items;
      items.sort((a, b) => a.wz - b.wz);
      const sprite = grp.sprite;
      const n = Math.min(items.length, MAX_ACTORS);
      for (let k = 0; k < n; k += 1) {
        const it = items[k];
        pushActorInstance(
          k, it.wx, it.wy, it.wz, it.qw, it.qh,
          sprite.footU, sprite.footV, it.fog,
          it.flash, it.cryo, it.burn, it.poison,
          it.bossAura, it.eliteWard, it.alphaMul, it.seed,
          it.orientMode ?? 0.0, it.rotRad ?? 0.0, it.squashX ?? 1.0, it.squashY ?? 1.0
        );
      }
      draws += drawInstancedBatch(sprite, n);
    }

    gl.bindVertexArray(null);
    return draws;
  }

  function pushGroupItem(groups, sprite, item) {
    let grp = groups.get(sprite.key);
    if (!grp) {
      grp = { sprite, items: [], sumZ: 0 };
      groups.set(sprite.key, grp);
    }
    grp.items.push(item);
    grp.sumZ += item.wz;
  }

  function computePerspectiveMetrics(pos3D, wy, cam, p) {
    const dx = pos3D[0] - cam.eye[0];
    const dy = pos3D[1] - cam.eye[1];
    const dz = pos3D[2] - cam.eye[2];
    const camDepth = Math.max(12, dx * cam.forward[0] + dy * cam.forward[1] + dz * cam.forward[2]);
    const pxToWorld = camDepth / p.billboardFactor;
    const u = clamp(wy / p.worldFenceY, 0, 1);
    const tRaw = u / Math.max(0.05, p.perspRatio - p.perspRatioM1 * u);
    const actorScale = Math.max(0.26, p.scaleFar + p.scaleSpan * tRaw);
    const fog = clamp(Math.pow(1 - clamp(tRaw, 0, 1), 1.8), 0, 1);
    return { camDepth, pxToWorld, actorScale, fog };
  }

  /**
   * Renders ALL Ground-Level Tactical Hardware through the 256×256 3-Channel PBR pipeline:
   * - Military Armored Landmines (`frag_mine`): flush ground-plane perspective PBR decals (`mode=1`)
   * - Armored War-Rig / Heavy Tank / Scorched Train (`armored_car`, `heavy_tank`, `scorched_train`)
   * - Cryo Generator Pylons (`ice_storm` core) & Pressurized Incendiary Canisters (`fuel_fire`)
   */
  function renderGroundHardware(cam, state, time, lightPack, opts = {}) {
    if (disposed || !cam || !state || !actorAtlasCache) return 0;
    const lighting = opts.lighting || getBiomeLighting(state, Boolean(opts.hasBoss));
    const p = cam.params || deriveBattleCameraParams(cameraCfg);
    const reduced = Boolean(opts.reduced);

    const decalGroups = new Map();
    const uprightGroups = new Map();
    let shadowCount = 0;
    let mineCount = 0;
    let vehicleCount = 0;
    let pylonCount = 0;

    const hazards = Array.isArray(state.hazards) ? state.hazards : [];
    for (let i = 0; i < hazards.length; i += 1) {
      const h = hazards[i];
      if (!h) continue;
      const k = String(h.kind || '');
      const hx = finite(h.x) ?? 180;
      const hy = clamp(finite(h.y) ?? 300, p.worldMinY, ARENA.fenceY);

      if (k === 'frag_mine' && typeof actorAtlasCache.getMineSprite === 'function') {
        const armedPhase = reduced ? 0 : ((Math.floor(time * 3.8 + i * 1.3)) & 1);
        const sprite = actorAtlasCache.getMineSprite({ armedPhase });
        if (!sprite) continue;
        worldTo3DInto(SCRATCH_GND, hx, hy, 0, cameraCfg);
        const m = computePerspectiveMetrics(SCRATCH_GND, hy, cam, p);

        // Tight grounded AO contact shadow directly beneath octagonal mine housing
        if (shadowCount < MAX_ACTORS) {
          const so = shadowCount * SHADOW_INSTANCE_FLOATS;
          shadowInstData[so] = SCRATCH_GND[0];
          shadowInstData[so + 1] = 0.30;
          shadowInstData[so + 2] = SCRATCH_GND[2];
          shadowInstData[so + 3] = 15.5;
          shadowInstData[so + 4] = 19.5;
          shadowInstData[so + 5] = 0.72 * (1 - m.fog * 0.5);
          shadowInstData[so + 6] = 0.0;
          shadowInstData[so + 7] = i;
          shadowCount += 1;
        }

        // Flush horizontal perspective ground-plane PBR decal (`orientMode = 1.0`)
        pushGroupItem(decalGroups, sprite, {
          wx: SCRATCH_GND[0],
          wy: 0.85,
          wz: SCRATCH_GND[2],
          qw: sprite.logicalW * 1.15,
          qh: sprite.logicalH * 1.50,
          fog: m.fog,
          flash: 0,
          cryo: 0,
          burn: 0,
          poison: 0,
          bossAura: 0,
          eliteWard: 0,
          alphaMul: 1.0,
          seed: i * 1.7,
          orientMode: 1.0,
          rotRad: 0,
          squashX: 1,
          squashY: 1,
        });
        mineCount += 1;
      } else if ((k === 'armored_car' || k === 'heavy_tank' || k === 'scorched_train') && typeof actorAtlasCache.getVehicleSprite === 'function') {
        const sprite = actorAtlasCache.getVehicleSprite(k);
        if (!sprite) continue;
        worldTo3DInto(SCRATCH_GND, hx, hy, 0, cameraCfg);
        const m = computePerspectiveMetrics(SCRATCH_GND, hy, cam, p);
        const widthBoost = finite(h.width) ? clamp(h.width / 46, 0.9, 1.55) : 1.0;
        const sizeMul = 1.12 * widthBoost;

        // Grounded heavy vehicle chassis contact shadow
        if (shadowCount < MAX_ACTORS) {
          const so = shadowCount * SHADOW_INSTANCE_FLOATS;
          const shW = (k === 'heavy_tank' ? 38 : k === 'scorched_train' ? 36 : 32) * widthBoost;
          const shL = (k === 'scorched_train' ? 76 : 52) * widthBoost;
          shadowInstData[so] = SCRATCH_GND[0];
          shadowInstData[so + 1] = 0.35;
          shadowInstData[so + 2] = SCRATCH_GND[2];
          shadowInstData[so + 3] = shW;
          shadowInstData[so + 4] = shL;
          shadowInstData[so + 5] = 0.82 * (1 - m.fog * 0.45);
          shadowInstData[so + 6] = 0.0;
          shadowInstData[so + 7] = i;
          shadowCount += 1;
        }

        // Subtle engine chassis rumble vibration (purely visual)
        const rumble = reduced ? 0 : Math.sin(time * 48 + i) * 0.6;
        pushGroupItem(uprightGroups, sprite, {
          wx: SCRATCH_GND[0],
          wy: 0.5 + Math.abs(rumble),
          wz: SCRATCH_GND[2],
          qw: sprite.logicalW * m.actorScale * m.pxToWorld * sizeMul,
          qh: sprite.logicalH * m.actorScale * m.pxToWorld * sizeMul,
          fog: m.fog,
          flash: 0,
          cryo: 0,
          burn: k === 'scorched_train' ? 0.35 : 0,
          poison: 0,
          bossAura: 0,
          eliteWard: 0,
          alphaMul: 1.0,
          seed: i * 2.3,
          orientMode: 0.0,
          rotRad: 0,
          squashX: 1,
          squashY: 1,
        });
        vehicleCount += 1;
      } else if (k === 'ice_storm' && typeof actorAtlasCache.getHazardPropSprite === 'function') {
        const phase = reduced ? 0 : ((Math.floor(time * 5 + i)) & 1);
        const sprite = actorAtlasCache.getHazardPropSprite('cryo_pylon', phase);
        if (!sprite) continue;
        worldTo3DInto(SCRATCH_GND, hx, hy, 0, cameraCfg);
        const m = computePerspectiveMetrics(SCRATCH_GND, hy, cam, p);
        if (shadowCount < MAX_ACTORS) {
          const so = shadowCount * SHADOW_INSTANCE_FLOATS;
          shadowInstData[so] = SCRATCH_GND[0];
          shadowInstData[so + 1] = 0.35;
          shadowInstData[so + 2] = SCRATCH_GND[2];
          shadowInstData[so + 3] = 22;
          shadowInstData[so + 4] = 28;
          shadowInstData[so + 5] = 0.65 * (1 - m.fog * 0.5);
          shadowInstData[so + 6] = 0.0;
          shadowInstData[so + 7] = i;
          shadowCount += 1;
        }
        pushGroupItem(uprightGroups, sprite, {
          wx: SCRATCH_GND[0],
          wy: 0.5,
          wz: SCRATCH_GND[2],
          qw: sprite.logicalW * m.actorScale * m.pxToWorld * 1.05,
          qh: sprite.logicalH * m.actorScale * m.pxToWorld * 1.05,
          fog: m.fog,
          flash: 0,
          cryo: 0.15,
          burn: 0,
          poison: 0,
          bossAura: 0,
          eliteWard: 0,
          alphaMul: 0.98,
          seed: i * 1.1,
          orientMode: 0.0,
          rotRad: 0,
          squashX: 1,
          squashY: 1,
        });
        pylonCount += 1;
      } else if (k === 'fuel_fire' && typeof actorAtlasCache.getHazardPropSprite === 'function') {
        const sprite = actorAtlasCache.getHazardPropSprite('fuel_canister', 0);
        if (!sprite) continue;
        worldTo3DInto(SCRATCH_GND, hx, hy, 0, cameraCfg);
        const m = computePerspectiveMetrics(SCRATCH_GND, hy, cam, p);
        pushGroupItem(uprightGroups, sprite, {
          wx: SCRATCH_GND[0],
          wy: 0.5,
          wz: SCRATCH_GND[2],
          qw: sprite.logicalW * m.actorScale * m.pxToWorld * 0.85,
          qh: sprite.logicalH * m.actorScale * m.pxToWorld * 0.85,
          fog: m.fog,
          flash: 0,
          cryo: 0,
          burn: 0.35,
          poison: 0,
          bossAura: 0,
          eliteWard: 0,
          alphaMul: 0.92,
          seed: i * 1.9,
          orientMode: 0.0,
          rotRad: 0,
          squashX: 1,
          squashY: 1,
        });
        pylonCount += 1;
      }
    }

    // Legacy arsenal sweepers also upgraded to crisp PBR armored_car sprite!
    const sweepers = Array.isArray(state.arsenal?.sweepers) ? state.arsenal.sweepers : [];
    for (let i = 0; i < sweepers.length; i += 1) {
      const sw = sweepers[i];
      if (!sw || !Number.isFinite(sw.x) || !Number.isFinite(sw.y)) continue;
      if (typeof actorAtlasCache.getVehicleSprite !== 'function') break;
      const sprite = actorAtlasCache.getVehicleSprite('armored_car');
      if (!sprite) continue;
      const hy = clamp(sw.y, p.worldMinY, ARENA.fenceY);
      worldTo3DInto(SCRATCH_GND, sw.x, hy, 0, cameraCfg);
      const m = computePerspectiveMetrics(SCRATCH_GND, hy, cam, p);
      if (shadowCount < MAX_ACTORS) {
        const so = shadowCount * SHADOW_INSTANCE_FLOATS;
        shadowInstData[so] = SCRATCH_GND[0];
        shadowInstData[so + 1] = 0.35;
        shadowInstData[so + 2] = SCRATCH_GND[2];
        shadowInstData[so + 3] = 30;
        shadowInstData[so + 4] = 48;
        shadowInstData[so + 5] = 0.78;
        shadowInstData[so + 6] = 0;
        shadowInstData[so + 7] = i;
        shadowCount += 1;
      }
      pushGroupItem(uprightGroups, sprite, {
        wx: SCRATCH_GND[0],
        wy: 0.5,
        wz: SCRATCH_GND[2],
        qw: sprite.logicalW * m.actorScale * m.pxToWorld * 1.08,
        qh: sprite.logicalH * m.actorScale * m.pxToWorld * 1.08,
        fog: m.fog,
        flash: 0,
        cryo: 0,
        burn: 0,
        poison: 0,
        bossAura: 0,
        eliteWard: 0,
        alphaMul: 1.0,
        seed: i,
        orientMode: 0.0,
        rotRad: 0,
        squashX: 1,
        squashY: 1,
      });
      vehicleCount += 1;
    }

    hwCounts.mines = mineCount;
    hwCounts.vehicles = vehicleCount;
    hwCounts.pylons = pylonCount;

    let draws = 0;
    draws += flushShadowBatch(cam, time, shadowCount);
    draws += drawGroupedActorBatches(cam, time, lighting, lightPack, decalGroups, false);
    draws += drawGroupedActorBatches(cam, time, lighting, lightPack, uprightGroups, true);

    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    return draws;
  }

  /**
   * Renders ALL enemy contact shadows (1 instanced draw call) + ALL GPU-instanced
   * HD-2.5D PBR zombies & bosses (with 1-frame white hit flash + 2-4px knockback + squash-stretch!).
   */
  function renderEnemies(cam, state, time, lightPack, opts = {}) {
    if (disposed || !cam || !state || !actorAtlasCache) return 0;
    const enemies = Array.isArray(state.enemies) ? state.enemies : [];
    const lighting = opts.lighting || getBiomeLighting(state, Boolean(opts.hasBoss));
    const hitFlashFn = opts.getEnemyFlash;
    const hitRecoilFn = opts.getEnemyRecoil;
    const reduced = Boolean(opts.reduced);
    const p = cam.params || deriveBattleCameraParams(cameraCfg);

    const groups = new Map();
    let shadowCount = 0;
    let totalLiving = 0;
    let footScale = 1;
    let footShade = 1;
    function shadow(x,z,rx,rz,opacity,aura=0,phase=0) {
      if (shadowCount >= MAX_SHADOWS) return;
      const so = shadowCount++ * SHADOW_INSTANCE_FLOATS;
      shadowInstData[so] = x;
      shadowInstData[so+1] = .35;
      shadowInstData[so+2] = z;
      shadowInstData[so+3] = rx;
      shadowInstData[so+4] = rz;
      shadowInstData[so+5] = opacity;
      shadowInstData[so+6] = aura;
      shadowInstData[so+7] = phase;
    }
    function foot(x,z,w,lift) {
      if(lift>3.5 || shadowCount>=MAX_SHADOWS-Math.min(MAX_ACTORS,enemies.length)) return;
      shadow(SCRATCH_GND[0]+x*footScale,SCRATCH_GND[2]+z*footScale,
        4.1*w*footScale,7.2*w*footScale,footShade*(1-lift*.25));
    }
    const mission=state.missionView;
    const truck=mission?.truck;
    const prism=mission?.prism;
    if (!rig && (enemies.length || state.preview || truck || prism || mission?.props?.length)) {
      rig = createRigBatch(gl,rigProgram);
      if (!rig) throw new Error('Failed to initialise WebGL joint meshes');
    }
    rig?.begin(foot);
    reflections.begin(cam,opts.road);
    const link=bridgeLink(state);
    let hookPin=null;
    let linkFrom=null,linkTo=null;
    const crowded = enemies.length > 36;
    const pixelDensity = gl.drawingBufferHeight / p.height * cam.proj[5] / p.fy;
    const slopeAt = p.dFar*p.roadRatioM1*p.perspRatio/(p.worldFenceY*p.cosP);
    for(let i=state.preview ? -1 : 0; i<enemies.length && totalLiving<MAX_ACTORS-12; i++) {
      const source = i<0 ? state.preview : enemies[i];
      if (!source || source.dead || !Number.isFinite(source.x) || !Number.isFinite(source.y)) continue;
      const e = source.pose ? source : sampleEnemy(source,1,reduced,false,state);
      if (e.pose.visible < .01) continue;
      const sz = enemySize(e);
      const air = isAirEnemy(e);
      const footOffset = finite(e.radius) ?? Math.min(sz.height * .38,16);
      const footWy = footWorldY(e,footOffset);
      const wz = air ? enemyAltitude(e)*1.15 : (e.leapTimer>0 ? Math.sin(clamp(e.leapTimer,0,1)*Math.PI)*18 : 0);
      worldTo3DInto(SCRATCH_GND,e.x,footWy,0,cameraCfg,e.approaching);
      worldTo3DInto(SCRATCH_POS,e.x,footWy,wz,cameraCfg,e.approaching);

      const isBoss = Boolean(e.isBoss || e.kind==='boss' || String(e.kind||'').startsWith('boss_'));
      const isElite = Boolean(!isBoss && e.isElite);
      const m = computePerspectiveMetrics(SCRATCH_POS,footWy,cam,p);
      const size = isBoss ? 1.16 : isElite ? 1.30 : 1.16;
      const visualScale = size * m.actorScale * m.pxToWorld;
      if (link && e.hp>0 && !e.burrowed && (link.aId===e.id || link.bId===e.id)) {
        const point=[SCRATCH_POS[0],SCRATCH_POS[1]+sz.height*.49*visualScale,SCRATCH_POS[2]];
        if (link.aId===e.id) linkFrom=point;
        else linkTo=point;
      }
      if (truck && mission.target===source && !e.burrowed) {
        hookPin=[SCRATCH_POS[0],SCRATCH_POS[1]+sz.height*.54*visualScale,SCRATCH_POS[2]];
      }
      const cueRecoil = typeof hitRecoilFn === 'function' ? hitRecoilFn(e) : 0;
      const recoil = reduced ? 0 : clamp(Math.max(e.hitRecoil || 0, cueRecoil),0,1);
      const cueFlash = typeof hitFlashFn === 'function' ? hitFlashFn(e) : (e.flashTimer || 0)*6;
      const flash = Math.max(clamp((e.hitFlashTimer || 0)/.06,0,1),clamp(cueFlash,0,1)*.58);
      const freeze = getEnemyStatusValue(e, 'freeze');
      const slow = Math.max(getEnemyStatusValue(e,'slow'),getEnemyStatusValue(e,'frostbite'));
      const cryo=(freeze>0 ? .93 : slow>0 ? .44 : 0)*(isBoss||e.frontierPriority ? .67 : 1);
      const burn = getEnemyStatusValue(e,'burn')>0 ? 1 : 0;
      const poison = getEnemyStatusValue(e,'poison')>0 || getEnemyStatusValue(e,'vulnerable')>0 || getEnemyStatusValue(e,'paralyze')>0 ? .8 : 0;

      if (!e.burrowed) {
        if (e.pose.finale?.id==='citadel') {
          const lift=Math.sin(e.pose.cycles*6.283185)*e.pose.motion;
          shadow(SCRATCH_GND[0],SCRATCH_GND[2]-2,
            26+lift,38+lift*1.6,(.81-lift*.07)*(1-m.fog*.38)*e.pose.visible);
        }
        const radius = sz.width*size*(air ? .51 : .59);
        shadow(SCRATCH_GND[0]+wz*.19,SCRATCH_GND[2]+wz*.11,
          radius,radius*(isBoss?1.24:1.48),(air ? .38 : .79)*(1-m.fog*.45)*e.pose.visible,
          isBoss && !e.approaching ? 2 : isElite ? 1 : 0,e.pose.seed*6.28);
      }
      if (Object.hasOwn(ENEMIES,e.kind)) {
        const pixels = sz.height * m.actorScale * pixelDensity * size;
        const detail = isBoss || (!crowded && pixels >= 45) ? 2
          : isElite || (m.actorScale > .52 && !crowded) ? 1 : 0;
        const slope = slopeAt / (p.perspRatio + (p.roadRatioM1-p.perspRatioM1) * footWy/p.worldFenceY) ** 2;
        footScale = visualScale;
        footShade = .82 * (1-m.fog*.66) * e.pose.visible;
        const attachment=rig.add(e,SCRATCH_POS,visualScale,detail,m.fog,flash*(isBoss ? .48 : 1),cryo,burn,poison,recoil,slope,
          reflections.select(e,m.fog,visualScale,crowded,flash));
        if (attachment && mission?.target===source) hookPin=attachment;
      } else {
        // Older saves can contain retired species lacking a modern rig.
        const sprite = actorAtlasCache.getEnemySprite(e,{time:reduced?0:time,isBoss,isElite});
        if(!sprite)continue;
        pushGroupItem(groups,sprite,{
          wx:SCRATCH_POS[0],wy:SCRATCH_POS[1]+.4,wz:SCRATCH_POS[2],
          qw:sprite.logicalW*visualScale,qh:sprite.logicalH*visualScale,fog:m.fog,
          flash,cryo,burn,poison,bossAura:isBoss?1:0,eliteWard:isElite?1:0,
          alphaMul:e.phased ? .42 : 1,seed:e.pose.seed,orientMode:0,rotRad:0,squashX:1,squashY:1,
        });
      }
      totalLiving++;
    }

    if (truck) {
      const pos=worldTo3DInto(SCRATCH_POS,truck.x,truck.y,0,cameraCfg);
      const m=computePerspectiveMetrics(pos,truck.y,cam,p);
      const scale=m.actorScale*m.pxToWorld;
      const slope=slopeAt/(p.perspRatio+(p.roadRatioM1-p.perspRatioM1)*truck.y/p.worldFenceY)**2;
      const heading=-Math.atan(truck.turn/slope);
      shadow(pos[0],pos[2],18.2*scale,26.9*scale,.84*truck.visible);
      rig.prop(pos,scale,heading,m.fog*.6,truck,repairTruck);
      if (hookPin) rig.tether(hookPin,[pos[0],pos[1]+14*scale,pos[2]],mission.urgent,mission.bow);
    }
    if (prism) {
      const pos=worldTo3DInto(SCRATCH_POS,prism.x,prism.y,prism.z,cameraCfg);
      const m=computePerspectiveMetrics(pos,prism.y,cam,p);
      rig.prop(pos,m.actorScale*m.pxToWorld,prism.turn,m.fog*.25,prism,prismRig);
    }
    if (mission?.props) for(const v of mission.props) {
      const mesh=missionMesh(v);
      if (!mesh || !(v.visible>0)) continue;
      const pos=worldTo3DInto(SCRATCH_POS,v.x,v.y,v.z,cameraCfg);
      const m=computePerspectiveMetrics(pos,v.y,cam,p);
      const scale=v.fixed?1:m.actorScale*m.pxToWorld;
      if (v.shade>0) shadow(pos[0],pos[2],v.shade*scale,v.shade*1.31*scale,.55*v.visible);
      rig.prop(pos,scale,v.turn,m.fog*.3,v,mesh);
    }
    if (linkFrom && linkTo) rig.tether(linkFrom,linkTo,link.until-state.time<1.35);
    lastActorCount = totalLiving;
    let draws = 0;
    draws += flushShadowBatch(cam, time, shadowCount, opts.road);
    if (rig) draws += rig.flush(cam,lighting,lightPack);
    draws += drawGroupedActorBatches(cam, time, lighting, lightPack, groups, true);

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

    draws += flushShadowBatch(cam, time, shCount);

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
        0, 0, 1.0, i,
        0.0, 0.0, 1.0, 1.0
      );
      draws += drawInstancedBatch(te.sprite, 1);
    }

    const heroOpts = { element: gunElement, overdrive, totalLevels };
    const base = actorAtlasCache.getHeroSprite({ ...heroOpts, heroLayer: 'base' });
    const assembly = actorAtlasCache.getHeroSprite({
      ...heroOpts, heroLayer: 'assembly', reloading,
      volleyCount: opts.volleyCount, barrelAngle: opts.barrelAngle, spinSpeed: opts.spinSpeed,
    });
    const scale = heroGeom.heroScale * heroGeom.pxToWorld;
    if (base) {
      // Draw on the same plane without competing depth writes at the pivot.
      gl.depthMask(false);
      pushActorInstance(
        0, heroAnchorOut[0], heroAnchorOut[1] + .35, heroAnchorOut[2],
        base.logicalW * scale, base.logicalH * scale, base.footU, base.footV, 0,
        0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 1
      );
      draws += drawInstancedBatch(base, 1);
      gl.depthMask(true);
    }
    if (assembly) {
      const { right, up, rotation } = heroAssemblyPose(aimAngle, heroGeom.muz);
      pushActorInstance(
        0,
        heroAnchorOut[0] + (cam.right[0] * right + cam.up[0] * up) * scale,
        heroAnchorOut[1] + (cam.right[1] * right + cam.up[1] * up) * scale,
        heroAnchorOut[2] + (cam.right[2] * right + cam.up[2] * up) * scale,
        assembly.logicalW * scale, assembly.logicalH * scale, assembly.footU, assembly.footV, 0,
        0, 0, 0, 0, 0, 0, 1, 0, 2, rotation, 1, 1
      );
      draws += drawInstancedBatch(assembly, 1);
    }
    lastActorCount += (base || assembly ? 1 : 0) + turretEntries.length;

    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);

    return { draws, heroAnchor3D: heroAnchorOut, muzzle3D: heroMuzzleOut };
  }

  /**
   * Renders ALL Aerial Tactical Hardware through the 256×256 3-Channel PBR pipeline:
   * - Quad-Rotor Drones (`drone` / `repair_drone`): hovering at real 3D altitude `wz ≈ 34–44`
   *   with smooth bobbing, animated 4-phase spinning rotors, and crisp grounded elliptical shadow!
   * - Detailed PBR Warhead Missiles & Heavy Ordnance (`thermobaric`, `interceptor_missile`,
   *   `dry_ice`, `dry_ice_shard`, `glacier`, `air_blade`) velocity-aligned along 3D trajectory!
   */
  function renderAerialHardware(cam, state, time, lightPack, opts = {}) {
    if (disposed || !cam || !state || !actorAtlasCache) return 0;
    const lighting = opts.lighting || getBiomeLighting(state, Boolean(opts.hasBoss));
    const p = cam.params || deriveBattleCameraParams(cameraCfg);
    const reduced = Boolean(opts.reduced);
    const muzzle3D = opts.muzzle3D || heroMuzzleOut;

    const groups = new Map();
    let shadowCount = 0;
    let droneCount = 0;
    let warheadCount = 0;

    // 1. Hovering Quad-Rotor Combat & Repair Drones (`wz ≈ 34–44`, spinning rotors + grounded shadow!)
    const hazards = Array.isArray(state.hazards) ? state.hazards : [];
    for (let i = 0; i < hazards.length; i += 1) {
      const h = hazards[i];
      if (!h) continue;
      const k = String(h.kind || '');
      if (k !== 'drone' && k !== 'repair_drone') continue;
      if (typeof actorAtlasCache.getDroneSprite !== 'function') continue;

      const isRepair = k === 'repair_drone';
      const isFlame = Boolean(!isRepair && (h.flameDrone === true || h.evolved === true));
      const isBlade = Boolean(!isRepair && h.bladeDrone === true);
      const rotorPhase = reduced ? 0 : ((Math.floor(time * 24 + i * 3)) & 3);
      const sprite = actorAtlasCache.getDroneSprite({ isRepair, isFlame, isBlade, rotorPhase });
      if (!sprite) continue;

      const hx = finite(h.x) ?? 180;
      const hy = clamp(finite(h.y) ?? 240, p.worldMinY, ARENA.fenceY);
      const bob = reduced ? 0 : Math.sin(time * 6.5 + i * 2.1) * 3.2;
      const hoverWz = (isRepair ? 36 : 41) + bob; // Real 3D altitude wz ≈ 34–44

      worldTo3DInto(SCRATCH_GND, hx, hy, 0, cameraCfg);
      worldTo3DInto(SCRATCH_POS, hx, hy, hoverWz, cameraCfg);
      const m = computePerspectiveMetrics(SCRATCH_POS, hy, cam, p);

      // Sharp grounded elliptical shadow directly beneath drone on wet road
      if (shadowCount < MAX_ACTORS) {
        const so = shadowCount * SHADOW_INSTANCE_FLOATS;
        shadowInstData[so] = SCRATCH_GND[0];
        shadowInstData[so + 1] = 0.35;
        shadowInstData[so + 2] = SCRATCH_GND[2];
        shadowInstData[so + 3] = 17.5;
        shadowInstData[so + 4] = 22.0;
        shadowInstData[so + 5] = 0.62 * (1 - m.fog * 0.5);
        shadowInstData[so + 6] = 0.0;
        shadowInstData[so + 7] = i;
        shadowCount += 1;
      }

      pushGroupItem(groups, sprite, {
        wx: SCRATCH_POS[0],
        wy: SCRATCH_POS[1],
        wz: SCRATCH_POS[2],
        qw: sprite.logicalW * m.actorScale * m.pxToWorld * 1.08,
        qh: sprite.logicalH * m.actorScale * m.pxToWorld * 1.08,
        fog: m.fog * 0.75,
        flash: 0,
        cryo: 0,
        burn: 0,
        poison: 0,
        bossAura: 0,
        eliteWard: 0,
        alphaMul: 1.0,
        seed: i * 1.7,
        orientMode: 0.0,
        rotRad: 0,
        squashX: 1,
        squashY: 1,
      });
      droneCount += 1;
    }

    // 2. Detailed PBR Warhead Missiles, Cryo Spears & Plasma Air Blades (velocity-rotated!)
    const projectiles = Array.isArray(state.projectiles) ? state.projectiles : [];
    if (projectiles.length > 0 && typeof actorAtlasCache.getHazardPropSprite === 'function') {
      const enemies = Array.isArray(state.enemies) ? state.enemies : [];
      const enemiesById = Object.create(null);
      for (let i = 0; i < enemies.length; i += 1) {
        const en = enemies[i];
        if (en && en.id != null) enemiesById[en.id] = en;
      }

      for (let i = 0; i < projectiles.length && warheadCount < 140; i += 1) {
        const pr = projectiles[i];
        if (!pr || !Number.isFinite(pr.x) || !Number.isFinite(pr.y)) continue;
        if (finite(pr.life) != null && pr.life <= 0) continue;
        if (pr.team === 'enemy' || pr.owner === 'enemy') continue;
        const k = String(pr.kind || '');
        if (!PBR_PROJECTILE_KINDS.has(k)) continue;

        const sprite = actorAtlasCache.getHazardPropSprite(k, 0);
        if (!sprite) continue;

        const target = pr.targetId != null ? enemiesById[pr.targetId] : null;
        computeProjectile3DInto(SCRATCH_POS, pr, muzzle3D, cameraCfg, target);

        // Compute 3D velocity direction projected onto billboard plane (cam.right, cam.up)
        const vx = finite(pr.vx) ?? 0;
        const vy = finite(pr.vy) ?? -420;
        const spd = Math.hypot(vx, vy) || 1;
        const dtStep = 14 / spd;
        const prevFake = { ...pr, x: pr.x - vx * dtStep, y: pr.y - vy * dtStep };
        computeProjectile3DInto(SCRATCH_POS_PREV, prevFake, muzzle3D, cameraCfg, target);

        const ddx = SCRATCH_POS[0] - SCRATCH_POS_PREV[0];
        const ddy = SCRATCH_POS[1] - SCRATCH_POS_PREV[1];
        const ddz = SCRATCH_POS[2] - SCRATCH_POS_PREV[2];
        const vr = ddx * cam.right[0] + ddy * cam.right[1] + ddz * cam.right[2];
        const vu = ddx * cam.up[0] + ddy * cam.up[1] + ddz * cam.up[2];
        const rotRad = (Math.hypot(vr, vu) > 1e-4) ? Math.atan2(-vr, vu) : 0;

        const clampedY = clamp(pr.y, p.worldMinY, ARENA.fenceY);
        const m = computePerspectiveMetrics(SCRATCH_POS, clampedY, cam, p);
        const vScale = clamp(finite(pr.visualScale) ?? 1.0, 0.7, 1.8);
        const kindScale = k === 'dry_ice_shard' ? 0.56 : k === 'air_blade' ? 0.92 : 0.76;

        pushGroupItem(groups, sprite, {
          wx: SCRATCH_POS[0],
          wy: SCRATCH_POS[1],
          wz: SCRATCH_POS[2],
          qw: sprite.logicalW * m.actorScale * m.pxToWorld * kindScale * vScale,
          qh: sprite.logicalH * m.actorScale * m.pxToWorld * kindScale * vScale,
          fog: m.fog * 0.5,
          flash: 0,
          cryo: 0,
          burn: 0,
          poison: 0,
          bossAura: 0,
          eliteWard: 0,
          alphaMul: 1.0,
          seed: i * 0.9,
          orientMode: 2.0,
          rotRad,
          squashX: 1,
          squashY: 1,
        });
        warheadCount += 1;
      }
    }

    hwCounts.drones = droneCount;
    hwCounts.warheads = warheadCount;
    hwCounts.total = hwCounts.mines + hwCounts.vehicles + hwCounts.pylons + droneCount + warheadCount;
    lastActorCount += hwCounts.total;

    let draws = 0;
    draws += flushShadowBatch(cam, time, shadowCount);
    draws += drawGroupedActorBatches(cam, time, lighting, lightPack, groups, true);

    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    return draws;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (rig) rig.dispose(); else rigProgram.dispose();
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
    renderGroundHardware,
    renderEnemies,
    renderDefenders,
    renderAerialHardware,
    getActorCount: () => lastActorCount,
    getRigStats: () => rig ? {...rig.stats(), reflections:reflections.count} : null,
    getHardwareCounts: () => ({ ...hwCounts }),
    dispose,
  };
}
