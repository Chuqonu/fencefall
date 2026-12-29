/**
 * Fencefall — True 3D Perspective Cyberpunk 2077 × GTA 6 World, Wet Asphalt PBR Road,
 * Real-Time Planar Puddle Reflections, 3D Megacity Canyon, Overpass Viaduct & Elevated Rampart
 * (WebGL 2 / GLSL 300 es, Zero-Dependency Pure ESM).
 *
 * Render Passes (linear HDR output into `postprocess.sceneTarget`):
 *   1. `renderBackdrop(cam, state, time, lights, opts)`:
 *      - Volumetric twilight/neon Sky Dome (reconstructed 3D view ray, animated fBm backlit
 *        storm clouds, sweeping volumetric searchlights, celestial moon/rift, skyline mist)
 *      - 3D Wet Asphalt Boulevard Road + Curbs/Sidewalks (512x512 PBR albedo/normal/roughness,
 *        Cook-Torrance GGX against up to 48 live dynamic 3D point lights, real-time planar
 *        wet puddle reflections with animated rain ripples, reflected neon skyline/signs,
 *        fire moat mirror glow & volcanic lava/void fissures)
 *      - True 3D Extruded Flanking City Canyon Megastructures, Elevated Horizon Overpass
 *        Viaduct Gantry, Projecting Holographic Billboards & Volumetric Streetlamp Cones
 *   2. `renderRampart(cam, state, time, lights, opts)` (drawn AFTER ground zombies, BEFORE Hero):
 *      - Compressed Elevated Armored Fortress Glacis, 6 Projecting 3D Buttresses, Beveled
 *        Parapet Battlement Lip (aligned pixel-exact to `CAMERA_3D`: `fenceBaseY=530`,
 *        `parapetTopY=546`, `parapetBottomY=564`, `deckHeroY=604`), Brushed-Titanium Command
 *        Deck with glowing holographic Hero Firing Pad, and Volumetric Flickering 3D Fire
 *        Moat Flame Curtain along the wall base.
 */

import { clamp } from '../../shared.js';
import { CAMERA_3D, getBiomeLighting } from '../camera3d.js';
import { createShaderBatch, createBuffer, createFullscreenVao, getGLCaps } from './context.js';
import { PLATE_SKY, PLATE_ROAD, PLATE_CITY, UNDERPASS_GLSL } from './cached-shaders.js';
import { deriveBattleCameraParams } from './math3d.js';
import { MAX_DYNAMIC_LIGHTS } from './vfx3d.js';

/**
 * Locked v11 Dark-Industrial Brutalist Rainy Bastion Visual North Star constants.
 * Cold storm overcast slate-blue sky/ambient/fog (#232f3a) vs warm sodium-amber
 * perimeter lamp & floodlight pools (#f5a60a / #d97706).
 */
export const BASTION_ATMOSPHERE_NORTH_STAR = Object.freeze({
  skyTop: '#141d26',
  skyMid: '#1c2834',
  skyHorizon: '#232f3a',
  fogColor: '#232f3a',
  ambientSlate: '#232f3a',
  searchlight: '#8ea8bd',
  sodiumPrimary: '#f5a60a',
  sodiumSecondary: '#d97706',
  vignetteColor: '#0b1016',
  asphaltBase: '#0d0f12',
});

const WEATHER_WET_PRESETS = Object.freeze({
  storm: Object.freeze({ roughnessScale: 0.52, sheen: 1.05, atmoMix: 0.68 }),
  rain: Object.freeze({ roughnessScale: 0.64, sheen: 0.86, atmoMix: 0.58 }),
  neon_mist: Object.freeze({ roughnessScale: 0.76, sheen: 0.60, atmoMix: 0.42 }),
  aurora: Object.freeze({ roughnessScale: 0.78, sheen: 0.52, atmoMix: 0.34 }),
  snow: Object.freeze({ roughnessScale: 0.82, sheen: 0.44, atmoMix: 0.38 }),
  spores: Object.freeze({ roughnessScale: 0.86, sheen: 0.36, atmoMix: 0.28 }),
  embers: Object.freeze({ roughnessScale: 1.06, sheen: 0.16, atmoMix: 0.14 }),
});

/**
 * Computes weather-, biome-, and camera-mode-reactive wet-asphalt ground shader
 * parameters (roughnessScale, sheen, bastionAtmoMix, fogDensityScale) with zero
 * extra FBO passes. Out-of-battle camera staging boosts the brutalist rainy
 * bastion contrast (#232f3a overcast slate vs #f5a60a / #d97706 sodium pools).
 */
export function computeWetAsphaltParams(lighting = null, opts = {}) {
  const weather = typeof lighting?.weather === 'string' ? lighting.weather.toLowerCase() : 'rain';
  const biome = typeof lighting?.biome === 'string' ? lighting.biome.toLowerCase() : '';
  const menuMode = typeof opts.menuMode === 'string' ? opts.menuMode : 'battle';
  const isMenuShowcase = menuMode !== 'battle';
  const base = WEATHER_WET_PRESETS[weather] || WEATHER_WET_PRESETS.rain;

  let roughnessScale = base.roughnessScale;
  let sheen = base.sheen;
  let bastionAtmoMix = base.atmoMix;
  let fogDensityScale = 1.0;

  // Stage-theme micro-tuning (coastal harbors / storm towers slicker; scorched magma drier)
  if (biome === 'tide' || biome === 'beacon' || biome.includes('harbor') || biome.includes('storm') || biome.includes('polar')) {
    roughnessScale -= 0.05;
    sheen += 0.10;
    bastionAtmoMix += 0.10;
  } else if (biome === 'molten' || biome === 'rail' || biome.includes('magma') || biome.includes('scorched') || biome.includes('canyon')) {
    roughnessScale += 0.06;
    sheen -= 0.06;
    bastionAtmoMix -= 0.08;
  }

  // Out-of-battle Bastion staging reinforces the locked rainy slate-vs-sodium North Star
  if (isMenuShowcase) {
    roughnessScale -= 0.06;
    sheen += 0.16;
    bastionAtmoMix = Math.max(bastionAtmoMix, menuMode === 'lobby' ? 0.82 : 0.72);
    fogDensityScale = menuMode === 'lobby' || menuMode === 'codex' || menuMode === 'results' ? 1.18 : 1.08;
  }

  if (opts.hasBoss) {
    sheen += 0.08;
  }
  if (Number.isFinite(opts.wetRoughnessOverride)) {
    roughnessScale = opts.wetRoughnessOverride;
  }
  if (Number.isFinite(opts.wetSheenOverride)) {
    sheen = opts.wetSheenOverride;
  }
  if (Number.isFinite(opts.bastionAtmoMixOverride)) {
    bastionAtmoMix = opts.bastionAtmoMixOverride;
  }

  return {
    weather,
    biome,
    menuMode,
    roughnessScale: clamp(roughnessScale, 0.35, 1.35),
    sheen: clamp(sheen, 0.0, 1.25),
    bastionAtmoMix: clamp(bastionAtmoMix, 0.0, 1.0),
    fogDensityScale: clamp(fogDensityScale, 0.75, 1.5),
  };
}

function mixLinear3(a, b, t) {
  const k = clamp(t, 0, 1);
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

function hexToLinear(input, fallback = [0.08, 0.14, 0.28]) {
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
    let r = 128, g = 128, b = 128;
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

function makeRng(seed) {
  let s = (seed | 0) || 133791;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// =========================================================================
// GLSL 300 ES SHADER 1: VOLUMETRIC TWILIGHT & NEON SKY DOME
// =========================================================================

const SKY_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vNdc;
void main() {
  vNdc = aPos;
  gl_Position = vec4(aPos, 0.9999, 1.0);
}
`;

const SKY_FS = `#version 300 es
precision highp float;

uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform float uTime;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;
uniform vec3 uKeyLight;
uniform vec3 uNeonPrimary;
uniform vec3 uNeonSecondary;
uniform vec3 uFogColor;
uniform vec3 uSearchlight;
uniform float uIsBoss;
uniform float uIsStorm;
uniform float uBastionAtmoMix;

in vec2 vNdc;
out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = rot * p * 2.04 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  // Reconstruct true 3D view ray per pixel
  vec4 farClip = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 farWorld = farClip.xyz / max(abs(farClip.w), 0.0001);
  vec3 rd = normalize(farWorld - uCamPos);

  // Horizon sits around rd.y ≈ -0.05..+0.02 due to elevated camera pitch
  float h = clamp((rd.y + 0.08) / 0.56, 0.0, 1.0);
  float az = rd.x / max(abs(rd.z), 0.22); // horizontal azimuth across sky

  // 1. Multi-stop Cyberpunk/GTA 6 twilight sky gradient
  vec3 col = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.42, h));
  col = mix(col, uSkyTop, smoothstep(0.32, 0.96, h));

  // Center horizon sunset / city smog bloom
  float horizonBand = exp(-abs(h - 0.06) * 8.5);
  float centerBloom = exp(-az * az * 1.4) * horizonBand;
  col += uKeyLight * centerBloom * (0.58 + uIsBoss * 0.25);

  // Dual Vice-Noir left/right neon light-pollution domes
  float leftDome = exp(-pow(az + 0.58, 2.0) * 2.6) * exp(-h * 4.4);
  float rightDome = exp(-pow(az - 0.58, 2.0) * 2.6) * exp(-h * 4.4);
  col += uNeonPrimary * leftDome * 0.52;
  col += uNeonSecondary * rightDome * (0.54 + uIsBoss * 0.22);

  // 2. Subtle high-altitude twinkling stars
  if (h > 0.28) {
    vec2 starGrid = floor(vec2(az * 72.0, h * 96.0));
    float st = hash21(starGrid);
    if (st > 0.992) {
      vec2 f = fract(vec2(az * 72.0, h * 96.0)) - 0.5;
      float d = length(f);
      float tw = 0.55 + 0.45 * sin(uTime * (2.5 + st * 9.0) + st * 40.0);
      col += vec3(0.95, 0.98, 1.2) * smoothstep(0.32, 0.04, d) * smoothstep(0.28, 0.65, h) * tw * 0.85;
    }
  }

  // 3. Celestial Moon / Crimson Boss Moon
  vec2 moonDir = vec2(0.42, 0.40);
  vec2 dm = vec2(az, h) - moonDir;
  float mDist = length(dm * vec2(1.0, 1.35));
  vec3 moonTint = mix(uKeyLight * 1.25 + vec3(0.25), vec3(1.85, 0.22, 0.16), uIsBoss);
  float moonHalo = exp(-mDist * 9.5) * 0.65 + exp(-mDist * 2.6) * 0.18;
  float moonDisc = smoothstep(0.052, 0.042, mDist);
  float crescentCut = mix(smoothstep(0.036, 0.050, length((dm - vec2(-0.018, 0.010)) * vec2(1.0, 1.35))), 1.0, uIsBoss);
  col += moonTint * (moonHalo + moonDisc * crescentCut * 1.6);

  // 4. Domain-Warped Volumetric Backlit Storm Clouds
  if (h > 0.02) {
    vec2 cloudUv = vec2(az * 1.85 / (h + 0.26), 1.0 / (h + 0.22));
    vec2 drift = vec2(uTime * 0.024, -uTime * 0.012);
    float warp = fbm(cloudUv * 0.7 + drift);
    float dens = fbm(cloudUv * 1.25 + vec2(warp * 0.65, -warp * 0.35) + drift * 1.4);
    float cloudMask = smoothstep(0.42, 0.76, dens) * smoothstep(0.02, 0.22, h) * smoothstep(0.98, 0.52, h);
    // Underside backlit by city neon & horizon sunset
    float rim = smoothstep(0.55, 0.36, dens) * exp(-h * 2.5);
    vec3 cloudDark = mix(uSkyTop * 0.55, uSkyMid * 0.65, 0.5);
    vec3 cloudUnder = mix(uNeonPrimary, uNeonSecondary, smoothstep(-0.6, 0.6, az)) * 0.55 + uKeyLight * 0.55;
    vec3 cloudCol = mix(cloudDark, cloudUnder, clamp(rim * 1.5 + horizonBand * 0.6, 0.0, 1.0));
    col = mix(col, cloudCol, cloudMask * 0.84);
  }

  // 5. Sweeping Volumetric Sky Searchlights & Crepuscular God-Rays behind megastructures
  float raySum = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float ox = -0.58 + fi * 0.58;
    float sweep = sin(uTime * (0.34 + fi * 0.11) + fi * 2.1) * 0.42;
    vec2 p = vec2(az - ox, max(0.0, h - 0.02));
    float angle = p.x - p.y * sweep;
    float beamW = 0.032 + p.y * 0.14;
    float beam = exp(-pow(angle / beamW, 2.0)) * smoothstep(0.0, 0.12, h) * smoothstep(0.88, 0.15, h);
    raySum += beam * (0.20 - fi * 0.02);
  }
  col += uSearchlight * raySum * 1.15;

  // 6. Distant Megacity Arcology Silhouette Horizon & Aviation Beacons
  float cityCol = floor((az + 3.0) * 18.0);
  float bRand = hash21(vec2(cityCol, 3.7));
  float bRand2 = hash21(vec2(floor((az + 3.0) * 34.0), 9.1));
  float silhouetteH = 0.06 + bRand * 0.14 + step(0.76, bRand) * 0.09;
  float spireH = silhouetteH + step(0.80, bRand2) * 0.05;
  float inFarCity = smoothstep(spireH + 0.008, spireH - 0.004, h) * step(-0.02, h);
  if (inFarCity > 0.01) {
    vec3 silCol = mix(uFogColor * 0.34, uSkyMid * 0.25, h * 2.5);
    // Faint distant lit office strips
    float winY = fract(h * 110.0);
    float winX = fract((az + 3.0) * 18.0);
    float winMask = step(0.22, winX) * step(winX, 0.78) * step(0.35, winY) * step(winY, 0.72);
    float winLit = step(0.68, hash21(vec2(cityCol, floor(h * 110.0))));
    vec3 winCol = mix(uKeyLight, uNeonPrimary, step(0.5, bRand));
    silCol += winCol * winMask * winLit * 0.42 * (1.0 - smoothstep(0.05, 0.24, h) * 0.5);
    // Blinking red rooftop aviation beacon
    float beaconPos = abs(h - spireH) < 0.007 && abs(winX - 0.5) < 0.14 ? 1.0 : 0.0;
    float blink = smoothstep(0.2, 0.9, sin(uTime * 3.2 + cityCol * 1.9));
    silCol += vec3(2.2, 0.14, 0.20) * beaconPos * step(0.72, bRand) * blink;
    col = mix(col, silCol, inFarCity * 0.90);
  }

  // 7. Distant Bokeh Aerial AV Traffic Streams cruising across horizon
  for (int lane = 0; lane < 2; lane++) {
    float fl = float(lane);
    float ly = 0.13 + fl * 0.055;
    float dir = lane == 0 ? 1.0 : -1.0;
    float sx = (az * 5.5 + uTime * (0.28 + fl * 0.14) * dir);
    float cell = floor(sx);
    float fx = fract(sx) - 0.5;
    float dy = (h - ly) * 42.0;
    if (hash21(vec2(cell, fl + 41.0)) > 0.46) {
      float dotGlow = exp(-(fx * fx * 18.0 + dy * dy * 1.4));
      vec3 avCol = lane == 0 ? vec3(1.8, 0.22, 0.30) : vec3(0.42, 1.55, 2.0);
      col += avCol * dotGlow * 0.45;
    }
  }

  // 8. Storm sheet-lightning flash
  if (uIsStorm > 0.5) {
    float bolt = sin(uTime * 2.3) * sin(uTime * 8.1);
    float flash = smoothstep(0.92, 0.995, bolt);
    col += (uNeonPrimary + vec3(0.5)) * flash * 0.95 * smoothstep(0.0, 0.5, h);
  }

  // Cold overcast slate-blue storm mist (#232f3a) softens upper-left sky for bold stencil title contrast
  if (uBastionAtmoMix > 0.01) {
    vec3 slateUpper = mix(uSkyTop, uFogColor, smoothstep(0.55, 0.02, h));
    float upperLeftClean = smoothstep(0.35, -0.55, az) * smoothstep(0.02, 0.36, h);
    col = mix(col, slateUpper * 1.08, clamp(uBastionAtmoMix * (0.28 + upperLeftClean * 0.34), 0.0, 0.76));
  }

  // Lower atmospheric exponential-feel horizon mist blend
  float lowMist = smoothstep(0.18, -0.04, h);
  col = mix(col, uFogColor * 0.96 + uKeyLight * 0.08, lowMist * mix(0.72, 0.86, clamp(uBastionAtmoMix, 0.0, 1.0)));

  fragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

// =========================================================================
// GLSL 300 ES SHADER 2: 3D WET ASPHALT ROAD PBR + 48 DYNAMIC LIGHTS +
// REAL-TIME PLANAR WET PUDDLE REFLECTIONS
// =========================================================================

const ROAD_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in float aKind; // 0 = road asphalt, 1 = curb/sidewalk

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out float vKind;

void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vUv = aUv;
  vKind = aKind;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const ROAD_FS = `#version 300 es
precision highp float;

const float PI = 3.14159265;
${UNDERPASS_GLSL}

uniform sampler2D uAlbedoTex;
uniform sampler2D uNormalTex;
uniform sampler2D uRoughnessTex;

uniform vec3 uCamPos;
uniform float uTime;
uniform float uRoadFarZ;
uniform float uFogDensity;
uniform float uWeatherRain;
uniform float uWetAsphaltRoughness;
uniform float uWetAsphaltSheen;
uniform float uBastionAtmoMix;
uniform vec3 uSodiumAmber;
uniform vec3 uSodiumAmberDeep;
uniform float uFireMoatIntensity;
uniform int uQualityTier;
uniform vec4 uRangePosRad; // xy = worldXZ center, z = radius, w = active(0|1)

uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform vec3 uKeyLight;
uniform vec3 uNeonPrimary;
uniform vec3 uNeonSecondary;
uniform vec3 uPuddleSky;

uniform int uLightCount;
uniform vec4 uLightPosRad[${MAX_DYNAMIC_LIGHTS}];
uniform vec4 uLightColInt[${MAX_DYNAMIC_LIGHTS}];

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in float vKind;

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

// Fast 2x2 animated concentric rain-ripple normal perturbation for wet puddles
vec2 computeRainRipples(vec2 wp, float t) {
  vec2 grad = vec2(0.0);
  vec2 cellUv = wp * 0.036;
  vec2 baseCell = floor(cellUv - 0.5);
  for (int j = 0; j <= 1; j++) {
    for (int i = 0; i <= 1; i++) {
      vec2 c = baseCell + vec2(float(i), float(j));
      float h = hash21(c);
      float life = fract(t * (0.72 + h * 0.55) + h * 6.283);
      vec2 center = c + vec2(0.2 + 0.6 * hash21(c + 13.7), 0.2 + 0.6 * hash21(c + 29.1));
      vec2 diff = cellUv - center;
      float d = length(diff);
      float rad = life * 0.72;
      float wave = sin((d - rad) * 26.0) * exp(-abs(d - rad) * 14.0) * (1.0 - life) * smoothstep(0.0, 0.08, life);
      if (d > 0.001) {
        grad += (diff / d) * wave;
      }
    }
  }
  return grad;
}

float distributionGGX(float NdotH, float rough) {
  float a = rough * rough;
  float a2 = a * a;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 0.0001);
}

float geometrySchlick(float NdotV, float rough) {
  float k = (rough + 1.0);
  k = (k * k) * 0.125;
  return NdotV / max(NdotV * (1.0 - k) + k, 0.0001);
}

vec3 evalReflectedEnvironment(vec3 R, vec3 wp, float t) {
  float ry = clamp(R.y, 0.0, 1.0);
  // 1. Sleek dark wet mirror reflection of Cyberpunk twilight sky & cool night slate
  vec3 coolSky = mix(uPuddleSky * 0.24 + uSkyHorizon * 0.20, vec3(0.02, 0.05, 0.12), 0.35);
  vec3 env = mix(coolSky, uSkyTop * 0.35 + vec3(0.01, 0.02, 0.06), smoothstep(0.0, 0.58, ry));
  env += uKeyLight * exp(-abs(R.x) * 3.4) * exp(-ry * 6.0) * 0.22;

  // 2. Flanking Architecture & Long Vertical Sodium-Amber Perimeter Lamp Puddle Streaks
  float flankBiasL = smoothstep(0.0, -178.0, wp.x);
  float flankBiasR = smoothstep(0.0, 178.0, wp.x);
  float signCols = sin(wp.z * 0.022 + 0.7) * 0.5 + 0.5;
  float signBars = smoothstep(0.38, 0.88, signCols) * (0.74 + 0.26 * sin(wp.z * 0.085 - t * 3.2));
  float winSparkle = smoothstep(0.60, 0.92, sin(wp.z * 0.095) * sin(wp.x * 0.075 + R.x * 4.0));
  float neonScale = mix(1.0, 0.38, clamp(uBastionAtmoMix, 0.0, 1.0));
  env += uNeonPrimary * flankBiasL * (0.16 + signBars * 0.38 + winSparkle * 0.16) * neonScale;
  env += uNeonSecondary * flankBiasR * (0.16 + signBars * 0.38 + winSparkle * 0.16) * neonScale;

  // Periodic warm sodium-vapor lamp poles (#f5a60a core + #d97706 pool) reflecting as long vertical streaks along Z
  float sheenAmt = clamp(uWetAsphaltSheen, 0.0, 1.25);
  if (sheenAmt > 0.02) {
    float zPeriod = fract(wp.z * 0.0052 + 0.25) - 0.5;
    float longStreakZ = exp(-zPeriod * zPeriod * 5.2);
    float coreStreakZ = exp(-zPeriod * zPeriod * 22.0);
    float laneL = exp(-pow((wp.x + 118.0) * 0.038, 2.0));
    float laneR = exp(-pow((wp.x - 114.0) * 0.036, 2.0));
    float gateCenter = exp(-pow((wp.x - 18.0) * 0.028, 2.0)) * exp(-max(0.0, -wp.z) * 0.0022);
    float rippleShimmer = 0.84 + 0.16 * sin(wp.z * 0.32 + wp.x * 0.18 - t * 2.6);
    float poolMask = (laneL * 0.88 + laneR * 1.05) * longStreakZ + gateCenter * 0.72;
    float coreMask = (laneL * 0.75 + laneR * 0.95) * coreStreakZ + gateCenter * 0.45;
    vec3 sodiumPool = uSodiumAmberDeep * poolMask * 0.62 + uSodiumAmber * coreMask * 0.95;
    env += sodiumPool * rippleShimmer * sheenAmt * (0.35 + 0.65 * clamp(uBastionAtmoMix, 0.0, 1.0));
  }

  // 3. Reflected Fire Moat Flame Curtain glow near Z = 0!
  if (uFireMoatIntensity > 0.01) {
    float nearWall = exp(-max(0.0, -wp.z) * 0.010);
    float flameWav = 0.72 + 0.28 * sin(wp.x * 0.09 + t * 13.0) * sin(wp.z * 0.04 - t * 9.0);
    env += vec3(1.15, 0.26, 0.05) * nearWall * flameWav * uFireMoatIntensity * 0.85;
  }

  return env;
}

void main() {
  vec3 albedoTex = texture(uAlbedoTex, vUv).rgb;
  vec3 albedoLin = pow(max(albedoTex, vec3(0.001)), vec3(2.2));
  vec4 rma = texture(uRoughnessTex, vUv);
  vec3 nSample = texture(uNormalTex, vUv).xyz * 2.0 - 1.0;

  float rough = clamp(rma.r, 0.05, 0.95);
  float puddle = vKind < 0.5 ? rma.g : rma.g * 0.40;
  float ao = rma.b;
  float emissiveCrack = vKind < 0.5 ? rma.a : 0.0;

  // v11 Weather-reactive wet-asphalt roughness polish (no extra FBO pass)
  float wetRoughMul = clamp(uWetAsphaltRoughness, 0.35, 1.35);
  float wetSheen = clamp(uWetAsphaltSheen, 0.0, 1.25);
  if (vKind > 0.5) {
    // Brutalist damp concrete curb / sidewalk (cooler slate, rougher than road lanes)
    albedoLin *= vec3(0.60, 0.68, 0.78);
    rough = clamp(max(rough, 0.36) * mix(1.0, wetRoughMul, 0.45), 0.22, 0.96);
  } else {
    // Dark rain-soaked moisture absorption + slicker film inside vehicle tire ruts
    float tireTrack = exp(-pow((abs(vWorldPos.x) - 68.0) * 0.036, 2.0));
    float rutWet = tireTrack * wetSheen * 0.26;
    rough = clamp(rough * wetRoughMul * (1.0 - rutWet), 0.042, 0.96);
    puddle = clamp(puddle + wetSheen * (0.07 + tireTrack * 0.13), 0.0, 1.0);
    albedoLin *= mix(1.0, 0.76, clamp(wetSheen * 0.55 + puddle * 0.28, 0.0, 0.68));
  }

  // Tangent-space normal -> World space (+X right, +Y up, -Z forward)
  vec3 N;
  if (vNormal.y > 0.75) {
    N = normalize(vec3(nSample.x * 0.52, max(0.45, nSample.z), -nSample.y * 0.52));
  } else {
    N = normalize(vNormal + vec3(0.0, nSample.y * 0.20, nSample.x * 0.20));
  }

  // Animated rain-ripple perturbation inside near/mid standing puddles (ALU-gated for lite tier & far horizon!)
  vec3 waterN = vec3(0.0, 1.0, 0.0);
  if (puddle > 0.08 && uWeatherRain > 0.01 && uQualityTier > 0 && vWorldPos.z > -760.0) {
    vec2 rip = computeRainRipples(vWorldPos.xz, uTime) * (0.10 * uWeatherRain * puddle);
    waterN = normalize(vec3(rip.x, 1.0, rip.y));
    N = normalize(mix(N, waterN, puddle * 0.88));
  } else if (puddle > 0.06) {
    vec2 windRip = vec2(sin(vWorldPos.x * 0.14 + uTime * 2.2), cos(vWorldPos.z * 0.11 - uTime * 1.9)) * 0.02;
    waterN = normalize(vec3(windRip.x, 1.0, windRip.y));
    N = normalize(mix(N, waterN, puddle * 0.85));
  }

  vec3 V = normalize(uCamPos - vWorldPos);
  float NdotV = max(dot(N, V), 0.001);
  vec3 F0 = vec3(0.04);

  // 1. Sleek Cool Midnight Wet Tarmac Ambient + Restrained Cool-Balanced Key Light
  vec3 coolNightKey = mix(uKeyLight, vec3(0.24, 0.36, 0.58), 0.62);
  vec3 hemi = mix(vec3(0.012, 0.018, 0.032), vec3(0.030, 0.046, 0.082) + uSkyHorizon * 0.10, N.y * 0.5 + 0.5);
  vec3 color = albedoLin * hemi * ao;

  vec3 keyDir = normalize(vec3(0.18, 0.72, -0.66));
  float keyDiff = max(dot(N, keyDir), 0.0);
  vec3 keyH = normalize(keyDir + V);
  float keySpec = distributionGGX(max(dot(N, keyH), 0.0), rough) * geometrySchlick(NdotV, rough) * 0.14;
  color += (albedoLin * (keyDiff / PI) * 0.45 + vec3(keySpec)) * coolNightKey * 0.28 * ao;

  // 2. REAL-TIME DYNAMIC-POINT-LIGHT PBR LOOP (Cook-Torrance GGX + Wet Specular Streak!)
  vec3 dynAccum = vec3(0.0);
  float specRough = mix(rough, 0.07, puddle);
  float gView = geometrySchlick(NdotV, specRough);
  for (int i = 0; i < ${MAX_DYNAMIC_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    vec4 pr = uLightPosRad[i];
    vec3 toL = pr.xyz - vWorldPos;
    float d2 = dot(toL, toL);
    float rad = pr.w;
    float r2 = rad * rad;
    if (d2 >= r2) continue;

    float invDist = inversesqrt(max(d2, 1.0));
    vec3 L = toL * invDist;
    float NdotL = max(dot(N, L), 0.0);
    if (NdotL <= 0.0001) continue;

    float q = clamp(1.0 - d2 / r2, 0.0, 1.0);
    float atten = (q * q) / (1.0 + d2 * 0.000055);

    vec4 ci = uLightColInt[i];
    vec3 radiance = ci.rgb * (ci.a * atten);

    vec3 H = normalize(L + V);
    float NdotH = max(dot(N, H), 0.0);
    float f1 = clamp(1.0 - max(dot(H, V), 0.0), 0.0, 1.0);
    float f2 = f1 * f1;
    float f5 = f2 * f2 * f1;
    float D = distributionGGX(NdotH, specRough);
    float G = gView * geometrySchlick(NdotL, specRough);
    vec3 F = F0 + (1.0 - F0) * f5;
    vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 0.001);

    // Elongated anisotropic wet-asphalt vertical grazing reflection streak in puddles
    float wetStreak = 0.0;
    if (puddle > 0.08 || rough < 0.36) {
      float streakGain = 1.0 + wetSheen * 0.65;
      float dx = abs(vWorldPos.x - pr.x) / max(14.0, rad * 0.11);
      float dz = abs(vWorldPos.z - pr.z) / max(78.0, rad * (0.68 + wetSheen * 0.32));
      wetStreak = exp(-(dx * dx * 3.1 + dz * dz * 0.62)) * (0.18 + puddle * 0.62) * streakGain;
    }

    vec3 diff = (1.0 - F) * albedoLin * (1.0 / PI);
    dynAccum += (diff * NdotL * 0.85 + spec * NdotL * (0.75 + puddle * 0.95) + vec3(wetStreak) * 0.22) * radiance;
  }
  // Soft-compress stacked dynamic light energy on wet tarmac so massive barrages stay rich & legible
  color += dynAccum / (vec3(1.0) + dynAccum * 0.38);

  // 3. Real-Time Planar Wet Puddle Reflection + Cold Slate / Sodium Grazing Sheen (capped for horde readability!)
  float wetness = clamp(puddle * 0.88 + (1.0 - rough) * (0.24 + wetSheen * 0.24), 0.0, 1.0);
  if (wetness > 0.05) {
    vec3 R = reflect(-V, mix(N, waterN, puddle));
    R.y = abs(R.y);
    vec3 envRefl = evalReflectedEnvironment(R, vWorldPos, uTime);
    float f1v = clamp(1.0 - NdotV, 0.0, 1.0);
    float f2v = f1v * f1v;
    float fresnel = 0.04 + 0.96 * (f2v * f2v * f1v);
    float reflAmt = clamp(fresnel * (0.26 + puddle * 0.66 + wetSheen * 0.14) + puddle * 0.24, 0.0, 0.60) * wetness;
    color = mix(color, envRefl, reflAmt);
    if (wetSheen > 0.02 && vKind < 0.5) {
      vec3 coolSlateSheen = mix(uFogColor, uSkyHorizon, 0.55);
      float edgeWarm = smoothstep(42.0, 156.0, abs(vWorldPos.x));
      vec3 sheenTint = mix(coolSlateSheen, uSodiumAmberDeep * 0.72, edgeWarm * clamp(uBastionAtmoMix, 0.0, 1.0) * 0.55);
      float dampMask = smoothstep(0.92, 0.12, rough);
      float grazing = pow(f1v, 2.8) * dampMask * wetSheen * 0.26;
      color += sheenTint * grazing * ao;
    }
  }

  // 4. Glowing Curb Safety Strip right along road edge (X ≈ ±180)
  float curbEdge = exp(-pow((abs(vWorldPos.x) - 180.0) * 0.30, 2.0));
  vec3 edgeNeon = vWorldPos.x < 0.0 ? uNeonPrimary : uNeonSecondary;
  color += edgeNeon * curbEdge * 0.32;

  // 5. Volcanic Lava / Bio-Void Emissive Road Fissures (HDR > 1.0 -> Kawase Bloom!)
  if (emissiveCrack > 0.02) {
    float pulse = 0.78 + 0.22 * sin(uTime * 3.8 + vWorldPos.z * 0.02);
    color += albedoLin * (emissiveCrack * 3.6 * pulse);
  }

  // 6. Optional Selected Defender Perspective Range Ring on Wet Asphalt
  if (uRangePosRad.w > 0.5 && vKind < 0.5) {
    float distR = length(vWorldPos.xz - uRangePosRad.xy);
    float ring = smoothstep(8.0, 1.5, abs(distR - uRangePosRad.z));
    float fill = smoothstep(uRangePosRad.z, uRangePosRad.z * 0.15, distR) * 0.12;
    color += vec3(0.18, 0.92, 1.0) * (ring * 0.95 + fill);
  }

  // 7. Exponential Aerial Horizon Fog (blends smoothly into Sky Dome)
  float depthNorm = clamp(-vWorldPos.z / max(abs(uRoadFarZ), 100.0), 0.0, 1.25);
  float fogAmt = clamp(pow(depthNorm, 1.95) * 0.82 * uFogDensity, 0.0, 0.96);
  vec3 fogCol = mix(uFogColor, uSkyHorizon * 0.85 + uKeyLight * 0.22, clamp(depthNorm * 0.75, 0.0, 1.0));
  color = mix(color, fogCol, fogAmt);
  color = underpass(color, depthNorm, uSkyHorizon);

  fragColor = vec4(max(color, vec3(0.0)), 1.0);
}
`;

// =========================================================================
// GLSL 300 ES SHADER 3: 3D EXTRUDED CYBERPUNK CITY CANYON, OVERPASS VIADUCT
// & HOLOGRAPHIC BILLBOARDS
// =========================================================================

const CITY_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aExtra; // x = type (0=building, 1=billboard, 2=viaduct, 3=neonTrim), y = side(-1/+1), z = seed, w = emissiveBoost

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec4 vExtra;

void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vUv = aUv;
  vExtra = aExtra;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const CITY_FS = `#version 300 es
precision highp float;

uniform sampler2D uAlbedoTex;
uniform sampler2D uNormalTex;
uniform sampler2D uEmissiveTex;
uniform sampler2D uRoughnessTex;

uniform vec3 uCamPos;
uniform float uTime;
uniform float uRoadFarZ;
uniform float uFogDensity;
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform vec3 uKeyLight;
uniform vec3 uNeonPrimary;
uniform vec3 uNeonSecondary;

uniform int uLightCount;
uniform vec4 uLightPosRad[${MAX_DYNAMIC_LIGHTS}];
uniform vec4 uLightColInt[${MAX_DYNAMIC_LIGHTS}];

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec4 vExtra;

out vec4 fragColor;

uniform int uChapter;
int digitBits(int digit) {
  if (digit == 0) return 31599;
  if (digit == 1) return 11415;
  if (digit == 2) return 29671;
  if (digit == 3) return 29647;
  if (digit == 4) return 23497;
  if (digit == 5) return 31183;
  if (digit == 6) return 31215;
  if (digit == 7) return 29257;
  if (digit == 8) return 31727;
  return 31695;
}
int sectorGlyphBits(int idx) {
  if (idx == 0) return 31183; // S
  if (idx == 1) return 31143; // E
  if (idx == 2) return 31015; // C
  if (idx == 3) return 29842; // T
  if (idx == 4) return 31599; // O
  if (idx == 5) return 31661; // R (111_101_110_101_101)
  if (idx == 7) return digitBits(uChapter / 10);
  if (idx == 8) return digitBits(uChapter % 10);
  return 0;                   // space
}

float evalSectorText(vec2 uv) {
  // Maps uv.x in [0.10..0.90], uv.y in [0.18..0.64] (0=top, 1=bottom) to 9 chars "SECTOR NN"
  vec2 g = vec2((uv.x - 0.10) / 0.80, (uv.y - 0.18) / 0.46);
  if (g.x < 0.0 || g.x >= 1.0 || g.y < 0.0 || g.y >= 1.0) return 0.0;
  float charPos = g.x * 9.0;
  int ci = int(floor(charPos));
  float cx = fract(charPos);
  if (cx > 0.78) return 0.0; // inter-character spacing
  int col = int(floor((cx / 0.78) * 3.0));
  int row = int(floor(g.y * 5.0));
  int bits = sectorGlyphBits(ci);
  int shift = (4 - row) * 3 + (2 - col);
  return float((bits >> shift) & 1);
}

void main() {
  float matType = vExtra.x;
  float side = vExtra.y;
  float seed = vExtra.z;
  float emBoost = vExtra.w;

  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 neonSide = side < 0.0 ? uNeonPrimary : uNeonSecondary;
  vec3 neonOpp = side < 0.0 ? uNeonSecondary : uNeonPrimary;

  vec3 color = vec3(0.0);

  if (matType > 7.5) {
    // Type 8: original SECTOR 09 gantry. Two live LED digits now identify the current chapter.
    vec3 boardBg = vec3(0.015, 0.026, 0.044);
    float border = step(vUv.x, 0.025) + step(0.975, vUv.x) + step(vUv.y, 0.06) + step(0.94, vUv.y);
    float glyph = evalSectorText(vUv);
    // Crisp LED matrix pixelation + downward cyan lane arrows along bottom strip
    float dotGrid = 0.82 + 0.18 * sin(vUv.x * 240.0) * sin(vUv.y * 64.0);
    float arrowRow = step(0.70, vUv.y) * step(vUv.y, 0.90);
    float ax = abs(fract(vUv.x * 3.0) - 0.5) * 2.0;
    float ay = (vUv.y - 0.70) / 0.20;
    float arrow = arrowRow * smoothstep(0.08, 0.0, abs(ax - (1.0 - ay) * 0.42)) * step(0.1, ay) * step(ay, 0.9);
    float scan = 0.92 + 0.08 * sin(vUv.y * 48.0 - uTime * 8.0);
    vec3 textCol = mix(vec3(1.55, 1.18, 0.28), uNeonPrimary * 1.4 + vec3(0.4), step(0.55, vUv.x));
    color = boardBg + textCol * (glyph * 2.1 * dotGrid * scan)
      + uNeonPrimary * (arrow * 1.65)
      + neonSide * clamp(border, 0.0, 1.0) * 1.35 * emBoost;
  } else if (matType > 6.5) {
    // Type 7: NCPD Cruiser Red/Blue Strobe Lightbar & Rooftop Aviation Beacons
    float flashPhase = sin(uTime * 11.5 + seed * 3.1);
    bool isBlue = side > 0.0;
    float pulse = isBlue
      ? smoothstep(-0.15, 0.85, -flashPhase)
      : smoothstep(-0.15, 0.85, flashPhase);
    vec3 beaconCol = isBlue ? vec3(0.14, 0.62, 2.6) : vec3(2.5, 0.14, 0.24);
    color = beaconCol * (0.20 + pulse * 1.65) * emBoost;
  } else if (matType > 5.5) {
    // Type 6: Parked NCPD Patrol Cruiser Chassis (glossy dark stealth paint + white/cyan livery + taillights)
    float ndl = max(dot(N, normalize(vec3(0.25, 0.78, 0.56))), 0.0);
    float f1 = clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0);
    float fres = 0.08 + 0.92 * (f1 * f1 * f1);
    vec3 paint = vec3(0.022, 0.032, 0.056);
    float liveryStripe = smoothstep(0.42, 0.48, vUv.y) * smoothstep(0.64, 0.58, vUv.y);
    paint = mix(paint, vec3(0.32, 0.42, 0.52), liveryStripe * 0.72);
    vec3 H = normalize(normalize(vec3(0.2, 0.8, 0.5)) + V);
    float spec = pow(max(dot(N, H), 0.0), 28.0) * 0.55;
    color = paint * (0.35 + ndl * 0.75) + (uSkyHorizon * 0.42 + neonSide * 0.55) * fres * 0.65 + vec3(spec) * uKeyLight;
    // Glowing crimson rear tail-light bar on camera-facing (+Z) rear face
    if (N.z > 0.75) {
      float tailBand = smoothstep(0.36, 0.42, vUv.y) * smoothstep(0.56, 0.50, vUv.y)
        * (step(0.08, vUv.x) * step(vUv.x, 0.34) + step(0.66, vUv.x) * step(vUv.x, 0.92));
      color += vec3(2.2, 0.14, 0.18) * tailBand * 1.25;
    }
  } else if (matType > 4.5) {
    // Type 5: Glowing Street-Level Neon Shopfront Awning (ribbed fabric + bright neon lip!)
    float rib = 0.78 + 0.22 * sin(vUv.x * 28.0);
    float lip = smoothstep(0.76, 0.94, vUv.y);
    vec3 awningCol = mix(neonSide * 0.22, neonOpp * 0.22, step(0.5, fract(seed * 2.3)));
    vec3 lipCol = mix(neonSide, neonOpp, step(0.5, fract(seed * 2.3)));
    float pulse = 0.90 + 0.10 * sin(uTime * 5.0 + seed * 11.0);
    color = awningCol * rib * (0.65 + max(dot(N, vec3(0.0, 0.8, 0.6)), 0.0) * 0.6)
      + lipCol * (lip * 1.85 * emBoost * pulse);
  } else if (matType > 3.5) {
    // Type 4: Concrete Jersey Barriers, Rooftop AC Boxes, Water Towers & Gantry Steel Trusses
    float ndl = max(dot(N, normalize(vec3(0.22, 0.78, 0.58))), 0.0);
    float grain = 0.88 + 0.12 * sin(vWorldPos.x * 0.45 + vWorldPos.z * 0.35);
    vec3 conc = vec3(0.068, 0.078, 0.098) * grain;
    color = conc * (0.38 + ndl * 0.82) + uSkyHorizon * 0.10 * max(N.y, 0.0);
    // Subtle retro-reflective amber/white safety dash along Jersey barrier crown (emBoost > 0.8)
    if (emBoost > 0.8) {
      float stripe = smoothstep(0.76, 0.86, vUv.y) * step(0.35, fract(vUv.x * 3.0));
      color += vec3(1.15, 0.68, 0.14) * stripe * 0.85;
    }
  } else if (matType > 2.5) {
    // Type 3: Glowing Neon Edge Trim / Penthouse Strip / Viaduct Clearance LED
    float flicker = 0.88 + 0.12 * sin(uTime * 7.5 + seed * 19.0);
    color = neonSide * (2.2 * emBoost * flicker);
  } else if (matType > 0.5 && matType < 1.5) {
    // Type 1: Projecting Holographic Cyber Ad Billboard
    vec2 bUv = vUv;
    float scan = 0.86 + 0.14 * sin(bUv.y * 90.0 - uTime * 14.0);
    float border = step(bUv.x, 0.07) + step(0.93, bUv.x) + step(bUv.y, 0.04) + step(0.96, bUv.y);
    float bars = smoothstep(0.35, 0.65, sin(bUv.y * 22.0 + seed * 11.0)) * smoothstep(0.18, 0.25, bUv.x) * smoothstep(0.82, 0.75, bUv.x);
    float pulse = 0.82 + 0.18 * sin(uTime * 3.6 + seed * 7.0);
    vec3 baseCol = mix(neonSide, neonOpp, step(0.5, fract(seed * 3.7)));
    vec3 holo = baseCol * (0.28 + bars * 0.95) + (baseCol * 1.45 + vec3(0.55)) * clamp(border, 0.0, 1.0);
    color = holo * (1.55 * emBoost * scan * pulse);
  } else if (matType > 1.5 && matType < 2.5) {
    // Type 2: Elevated Highway Overpass Viaduct Concrete + Passing Monorail Light Streaks!
    vec3 conc = vec3(0.045, 0.055, 0.082);
    float panel = 0.85 + 0.15 * sin(vWorldPos.x * 0.18);
    float ndl = max(dot(N, normalize(vec3(0.1, 0.7, 0.7))), 0.0);
    color = conc * panel * (0.45 + ndl * 0.75) + uSkyHorizon * 0.12 * max(N.y, 0.0);
    // Animated glowing monorail / traffic headlights speeding across viaduct deck!
    float railBand = smoothstep(0.28, 0.44, vUv.y) * smoothstep(0.76, 0.56, vUv.y);
    float train1 = exp(-pow(fract(vWorldPos.x * 0.0012 - uTime * 0.22) - 0.5, 2.0) * 140.0);
    float train2 = exp(-pow(fract(vWorldPos.x * 0.0014 + uTime * 0.17 + 0.4) - 0.5, 2.0) * 180.0);
    color += uNeonPrimary * (train1 * railBand * 2.8) + uNeonSecondary * (train2 * railBand * 2.4);
    // Underside hazard / clearance strip
    float underLed = smoothstep(0.12, 0.02, vUv.y);
    color += uKeyLight * underLed * 0.85;
  } else {
    // Type 0: 3D Extruded Cyberpunk Megastructure sampled from Facade PBR Atlas
    vec3 albedo = pow(max(texture(uAlbedoTex, vUv).rgb, vec3(0.001)), vec3(2.2));
    vec3 em = pow(max(texture(uEmissiveTex, vUv).rgb, vec3(0.0)), vec3(2.2));
    vec4 rma = texture(uRoughnessTex, vUv);
    vec3 nTex = texture(uNormalTex, vUv).xyz * 2.0 - 1.0;
    float rough = rma.r;
    float ao = rma.b;
    float glassMask = rma.a;

    // Perturb building facade normal using tangent-space facade relief map
    vec3 T = abs(N.x) > 0.5 ? vec3(0.0, 0.0, -sign(N.x)) : vec3(1.0, 0.0, 0.0);
    vec3 B = vec3(0.0, 1.0, 0.0);
    N = normalize(T * (nTex.x * 0.55) + B * (nTex.y * 0.55) + N * max(0.35, nTex.z));

    // Subtle roof/street ambient + key light
    vec3 keyDir = normalize(vec3(-side * 0.45, 0.65, 0.58));
    float diff = max(dot(N, keyDir), 0.0);
    vec3 amb = mix(uFogColor * 0.22, uSkyHorizon * 0.36, N.y * 0.5 + 0.5);
    color = albedo * (amb + uKeyLight * diff * 0.42) * ao;

    // Glass window reflection of neon skyline
    if (glassMask > 0.1) {
      float f1 = clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0);
      float fres = 0.06 + 0.94 * (f1 * f1 * f1 * f1);
      color += mix(uSkyHorizon * 0.5, neonOpp * 0.65, fres) * glassMask * (1.0 - rough) * 0.55;
    }

    // Dynamic point lights illuminate flanking building concrete walls (capped at 16 for mobile ALU!)
    vec3 dyn = vec3(0.0);
    int limit = min(uLightCount, 16);
    for (int i = 0; i < 16; i++) {
      if (i >= limit) break;
      vec4 pr = uLightPosRad[i];
      vec3 toL = pr.xyz - vWorldPos;
      float d2 = dot(toL, toL);
      float r2 = pr.w * pr.w * 1.4;
      if (d2 >= r2) continue;
      float invD = inversesqrt(max(d2, 1.0));
      float ndl = max(dot(N, toL * invD), 0.0);
      if (ndl <= 0.001) continue;
      float q = clamp(1.0 - d2 / r2, 0.0, 1.0);
      vec4 ci = uLightColInt[i];
      dyn += albedo * ci.rgb * (ci.a * ndl * q * q * 0.72);
    }
    color += dyn;

    // Glowing Cyberpunk lit interior windows & wall signage (HDR boost triggers Kawase bloom!)
    float twinkle = 0.92 + 0.08 * sin(uTime * 1.8 + seed * 13.0);
    color += em * (1.85 * emBoost * twinkle);
  }

  // Distance Aerial Fog blending smoothly with horizon sky
  float depthNorm = clamp(-vWorldPos.z / max(abs(uRoadFarZ), 100.0), 0.0, 1.35);
  float fogAmt = clamp(pow(depthNorm, 1.65) * 0.78 * uFogDensity, 0.0, 0.93);
  vec3 fogCol = mix(uFogColor, uSkyHorizon * 0.82 + uKeyLight * 0.22, clamp(depthNorm * 0.7, 0.0, 1.0));
  // Preserve neon signage, beacons & gantry text slightly piercing through atmospheric fog
  float fogScale = (matType > 0.5 && matType < 1.5) || (matType > 2.5 && matType < 3.5) || matType > 6.5 ? 0.50 : 1.0;
  color = mix(color, fogCol, fogAmt * fogScale);

  fragColor = vec4(max(color, vec3(0.0)), 1.0);
}
`;

// =========================================================================
// GLSL 300 ES SHADER 4: ELEVATED FORTRESS RAMPART, PARAPET & COMMAND DECK PBR
// =========================================================================

const RAMPART_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in float aZone; // 0=glacis/buttress, 1=parapetLip, 2=commandDeck, 3=trenchGrate

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out float vZone;

void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vUv = aUv;
  vZone = aZone;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const RAMPART_FS = `#version 300 es
precision highp float;

const float PI = 3.14159265;

uniform sampler2D uAlbedoTex;
uniform sampler2D uNormalTex;
uniform sampler2D uRoughnessTex;
uniform sampler2D uCrackTex;

uniform vec3 uCamPos;
uniform float uTime;
uniform float uDeckHeroZ;
uniform float uFenceFlash;
uniform float uOverdrive;
uniform float uFireMoatIntensity;
uniform float uWallHpRatio;
uniform float uHasCrackTex;
uniform vec3 uSkyHorizon;
uniform vec3 uKeyLight;
uniform vec3 uNeonPrimary;
uniform vec3 uNeonSecondary;

uniform int uLightCount;
uniform vec4 uLightPosRad[${MAX_DYNAMIC_LIGHTS}];
uniform vec4 uLightColInt[${MAX_DYNAMIC_LIGHTS}];

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in float vZone;

out vec4 fragColor;

float distributionGGX(float NdotH, float rough) {
  float a = rough * rough;
  float a2 = a * a;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 0.0001);
}

void main() {
  vec3 albedo = pow(max(texture(uAlbedoTex, vUv).rgb, vec3(0.001)), vec3(2.2));
  vec4 rma = texture(uRoughnessTex, vUv);
  vec3 nTex = texture(uNormalTex, vUv).xyz * 2.0 - 1.0;

  float rough = clamp(rma.r, 0.10, 0.94);
  float metallic = rma.g;
  float ao = rma.b;
  float ledMask = rma.a;

  // Perturb surface normal cleanly
  vec3 baseN = normalize(vNormal);
  vec3 T = abs(baseN.x) > 0.85 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 B = normalize(cross(baseN, T));
  vec3 N = normalize(T * (nTex.x * 0.55) + B * (nTex.y * 0.55) + baseN * max(0.35, nTex.z));
  vec3 V = normalize(uCamPos - vWorldPos);

  float crackSpark = 0.0;
  if (vZone > 4.5) {
    // Zone 5: Military Olive-Steel Ammo Crates on wing-bastions
    float rim = step(vUv.x, 0.08) + step(0.92, vUv.x) + step(vUv.y, 0.12) + step(0.88, vUv.y);
    float stencil = step(0.32, vUv.x) * step(vUv.x, 0.68) * step(0.42, vUv.y) * step(vUv.y, 0.56);
    albedo = mix(vec3(0.055, 0.072, 0.044), vec3(0.028, 0.036, 0.024), clamp(rim, 0.0, 1.0));
    albedo = mix(albedo, vec3(0.34, 0.28, 0.10), stencil * 0.65);
    rough = 0.48;
    metallic = 0.35;
    ao = 0.92;
  } else if (vZone > 3.5) {
    // Zone 4: Tactical Stacked Sandbag Berms flanking outer parapet corners
    float bagSeam = smoothstep(0.10, 0.35, abs(fract(vUv.x * 3.0) - 0.5)) * smoothstep(0.08, 0.32, abs(fract(vUv.y * 2.0) - 0.5));
    float weave = 0.90 + 0.10 * sin(vUv.x * 70.0) * sin(vUv.y * 50.0);
    albedo = vec3(0.14, 0.125, 0.095) * weave * (0.62 + 0.38 * bagSeam);
    rough = 0.88;
    metallic = 0.02;
    ao = 0.72 + 0.28 * bagSeam;
  } else if (vZone > 2.5) {
    // Zone 3: Recessed Fire Moat Defense Trench Grate with Glowing Thermal Burner Coils
    albedo *= 0.24;
    rough = 0.42;
    metallic = 0.75;
  } else if (vZone < 1.5 && uHasCrackTex > 0.5 && uWallHpRatio < 0.70) {
    // Progressive 3-Stage Concrete Fracture Cracks & Exposed Rebar (<70% / <40% / <20% HP)!
    vec2 crackUv = vec2(vWorldPos.x * 0.0095 + 0.5, (vWorldPos.y + vWorldPos.z) * 0.014);
    vec4 cr = texture(uCrackTex, crackUv);
    float thresh = uWallHpRatio >= 0.40
      ? mix(0.72, 0.95, clamp((uWallHpRatio - 0.40) / 0.30, 0.0, 1.0))
      : (uWallHpRatio >= 0.20
          ? mix(0.42, 0.72, clamp((uWallHpRatio - 0.20) / 0.20, 0.0, 1.0))
          : mix(0.15, 0.42, clamp(uWallHpRatio / 0.20, 0.0, 1.0)));
    float vis = smoothstep(thresh - 0.04, thresh + 0.05, cr.r) * step(0.06, cr.a);
    if (vis > 0.01) {
      float cavity = clamp(cr.a * 1.25, 0.0, 1.0) * vis;
      float rebar = smoothstep(0.82, 0.92, cr.a) * vis;
      // Chip bevel normal perturbation from crackTex.gb
      vec2 cN = cr.gb * 2.0 - 1.0;
      N = normalize(N + T * (cN.x * 0.95 * vis) + B * (cN.y * 0.95 * vis));
      // Deep darkened concrete fracture + exposed brushed steel rebar
      albedo = mix(albedo, albedo * 0.12 + vec3(0.008, 0.009, 0.014), cavity * 0.88);
      albedo = mix(albedo, vec3(0.28, 0.32, 0.38), rebar * 0.92);
      rough = mix(rough, 0.88, cavity * (1.0 - rebar));
      rough = mix(rough, 0.24, rebar);
      metallic = mix(metallic, 0.88, rebar);
      ao *= mix(1.0, 0.32, cavity * (1.0 - rebar * 0.7));
      // Severe damage (<40% / <20%): stress heat & intermittent shorting electrical sparks!
      float sev = smoothstep(0.42, 0.14, uWallHpRatio);
      float arcPulse = smoothstep(0.76, 0.98, sin(uTime * 19.0 + vWorldPos.x * 0.17) * sin(uTime * 11.3 - vWorldPos.x * 0.09));
      crackSpark = vis * sev * (0.25 + arcPulse * 2.4) * (0.4 + rebar * 1.2);
    }
  }

  vec3 F0 = mix(vec3(0.04), albedo, metallic);

  // Ambient + Key Light on Titanium/Concrete Rampart
  vec3 amb = mix(vec3(0.025, 0.035, 0.055), uSkyHorizon * 0.36 + uKeyLight * 0.16, N.y * 0.5 + 0.5);
  vec3 color = albedo * amb * ao * (1.0 - metallic * 0.45);

  vec3 keyDir = normalize(vec3(0.15, 0.78, -0.58));
  float keyDiff = max(dot(N, keyDir), 0.0);
  vec3 keyH = normalize(keyDir + V);
  float keyD = distributionGGX(max(dot(N, keyH), 0.0), rough);
  color += ((1.0 - metallic) * albedo * (keyDiff / PI) + F0 * keyD * 0.35) * uKeyLight * 0.65 * ao;

  // Evaluate nearest dynamic point lights (capped to 16 for mobile ALU efficiency!)
  vec3 dyn = vec3(0.0);
  int limit = min(uLightCount, 16);
  for (int i = 0; i < 16; i++) {
    if (i >= limit) break;
    vec4 pr = uLightPosRad[i];
    vec3 toL = pr.xyz - vWorldPos;
    float d2 = dot(toL, toL);
    float r2 = pr.w * pr.w;
    if (d2 >= r2) continue;
    float invD = inversesqrt(max(d2, 1.0));
    vec3 L = toL * invD;
    float ndl = max(dot(N, L), 0.0);
    if (ndl <= 0.001) continue;
    float q = clamp(1.0 - d2 / r2, 0.0, 1.0);
    float atten = (q * q) / (1.0 + d2 * 0.00004);
    vec4 ci = uLightColInt[i];
    vec3 H = normalize(L + V);
    float D = distributionGGX(max(dot(N, H), 0.0), rough);
    vec3 spec = F0 * D * 0.28;
    dyn += ((1.0 - metallic) * albedo * (1.0 / PI) + spec) * ndl * ci.rgb * (ci.a * atten);
  }
  color += dyn;

  // Glowing wall-fracture sparks / exposed glowing breach fissures at low wall HP
  if (crackSpark > 0.01) {
    vec3 spCol = mix(vec3(1.8, 0.42, 0.08), vec3(0.45, 1.65, 2.2), step(0.5, fract(vWorldPos.x * 0.07)));
    color += spCol * crackSpark;
  }

  // Glowing Parapet Cyber LED Strip (embedded in rampart texture A channel)
  if (ledMask > 0.1 && vZone < 1.5) {
    float lowWall = smoothstep(0.35, 0.15, uWallHpRatio);
    vec3 stripCol = mix(uNeonPrimary, vec3(1.8, 0.16, 0.24), clamp(uFenceFlash + lowWall * 0.75, 0.0, 1.0));
    color += stripCol * (ledMask * (1.65 + uOverdrive * 0.8));
  }

  // Zone 3: Glowing burner nozzles inside Fire Moat trench grate
  if (vZone > 2.5 && vZone < 3.5) {
    float grate = smoothstep(0.32, 0.68, sin(vWorldPos.x * 0.42)) * smoothstep(0.2, 0.8, sin(vWorldPos.z * 0.45));
    float flick = 0.72 + 0.28 * sin(uTime * 14.0 + vWorldPos.x * 0.09);
    float ember = max(0.32, uFireMoatIntensity);
    color += vec3(2.1, 0.48, 0.06) * grate * flick * ember;
  }

  // Zone 2: Central Holographic Hero Command Firing Pad Ring on Deck!
  if (vZone > 1.5 && vZone < 2.5) {
    vec2 dp = vec2(vWorldPos.x, (vWorldPos.z - uDeckHeroZ) * 1.45);
    float r = length(dp);
    float ring1 = smoothstep(3.8, 0.8, abs(r - 48.0));
    float ring2 = smoothstep(2.4, 0.5, abs(r - 36.0));
    float wash = smoothstep(54.0, 10.0, r) * 0.18;
    float spin = 0.75 + 0.25 * sin(atan(dp.y, dp.x) * 6.0 - uTime * (2.5 + uOverdrive * 6.0));
    vec3 padCol = mix(uNeonPrimary, vec3(0.35, 1.5, 2.0) + vec3(1.4, 1.1, 0.25) * 0.55, uOverdrive);
    color += padCol * ((ring1 * 1.45 + ring2 * 0.95) * spin + wash) * (1.0 + uOverdrive * 0.65);

    // Subtle recessed deck perspective guide lines
    float lineMask = smoothstep(1.2, 0.3, abs(fract((vWorldPos.x + 22.0) / 56.0) - 0.5) * 56.0);
    color += uNeonPrimary * lineMask * 0.10;
  }

  // Crimson breach alarm flash across front wall & parapet when zombies hit the wall
  if (uFenceFlash > 0.01 && vZone < 1.5) {
    color += vec3(1.75, 0.12, 0.18) * (uFenceFlash * 0.65);
  }

  fragColor = vec4(max(color, vec3(0.0)), 1.0);
}
`;

// =========================================================================
// GLSL 300 ES SHADER 5: VOLUMETRIC 3D FIRE MOAT FLAME CURTAIN & STREETLAMP CONES
// =========================================================================

const VOLUMETRIC_WORLD_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec4 aColor;
layout(location = 3) in float aType; // 0 = streetlamp cone, 1 = fire moat flame curtain

uniform mat4 uViewProj;

out vec2 vUv;
out vec4 vColor;
out float vType;
out vec3 vWorldPos;

void main() {
  vUv = aUv;
  vColor = aColor;
  vType = aType;
  vWorldPos = aPos;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const VOLUMETRIC_WORLD_FS = `#version 300 es
precision highp float;

uniform float uTime;
uniform float uFireMoatIntensity;
uniform vec3 uNeonPrimary;
uniform vec3 uNeonSecondary;

in vec2 vUv;
in vec4 vColor;
in float vType;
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
  if (vType < 0.5) {
    // Type 0: Soft Volumetric Streetlamp Mist Cone
    float across = abs(vUv.x * 2.0 - 1.0);
    float cone = pow(max(0.0, 1.0 - across), 1.9) * smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
    vec3 col = vColor.r < 0.5 ? uNeonPrimary : uNeonSecondary;
    float a = cone * vColor.a;
    if (a < 0.004) discard;
    fragColor = vec4(col * a * 1.15, a);
  } else {
    // Type 1: Procedural Volumetric Flickering 3D Fire Moat Flame Curtain!
    float inten = uFireMoatIntensity;
    if (inten < 0.02) discard;
    vec2 fUv = vec2(vUv.x * 14.0, vUv.y * 2.4);
    float n1 = vnoise(vec2(fUv.x, fUv.y - uTime * 5.4));
    float n2 = vnoise(vec2(fUv.x * 2.3 + 4.1, fUv.y * 1.9 - uTime * 8.6));
    float n3 = vnoise(vec2(fUv.x * 4.7 - 2.3, fUv.y * 3.1 - uTime * 11.2));
    float flame = n1 * 0.52 + n2 * 0.33 + n3 * 0.15;
    float heightMask = smoothstep(0.95, 0.08, vUv.y + (flame - 0.5) * 0.58);
    float edgeMask = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
    float body = smoothstep(0.24, 0.72, flame * heightMask) * edgeMask;
    if (body < 0.01) discard;
    vec3 fireCol = mix(vec3(1.4, 0.16, 0.02), vec3(2.4, 0.85, 0.16), smoothstep(0.2, 0.75, body));
    fireCol = mix(fireCol, vec3(2.8, 2.2, 1.1), smoothstep(0.70, 0.96, body * (1.0 - vUv.y)));
    float a = body * inten * vColor.a;
    fragColor = vec4(fireCol * a, clamp(a, 0.0, 1.0));
  }
}
`;

// =========================================================================
// PROCEDURAL 3D MESH BUILDERS (BUILT ONCE AT INIT — ZERO PER-FRAME ALLOC!)
// =========================================================================

function pushVertex(arr, x, y, z, nx, ny, nz, u, v, extra) {
  arr.push(x, y, z, nx, ny, nz, u, v);
  if (Array.isArray(extra)) {
    for (let i = 0; i < extra.length; i += 1) arr.push(extra[i]);
  } else {
    arr.push(extra);
  }
}

function pushQuadMesh(arr, p0, p1, p2, p3, n, uv0, uv1, uv2, uv3, extra) {
  pushVertex(arr, p0[0], p0[1], p0[2], n[0], n[1], n[2], uv0[0], uv0[1], extra);
  pushVertex(arr, p1[0], p1[1], p1[2], n[0], n[1], n[2], uv1[0], uv1[1], extra);
  pushVertex(arr, p2[0], p2[1], p2[2], n[0], n[1], n[2], uv2[0], uv2[1], extra);
  pushVertex(arr, p0[0], p0[1], p0[2], n[0], n[1], n[2], uv0[0], uv0[1], extra);
  pushVertex(arr, p2[0], p2[1], p2[2], n[0], n[1], n[2], uv2[0], uv2[1], extra);
  pushVertex(arr, p3[0], p3[1], p3[2], n[0], n[1], n[2], uv3[0], uv3[1], extra);
}

function pushBox(arr, cx, y0, cz, w, h, d, styleIdx, extra) {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const x0 = cx - hw, x1 = cx + hw;
  const y1 = y0 + h;
  const z0 = cz - hd, z1 = cz + hd;
  const u0 = styleIdx * 0.25 + 0.004;
  const u1 = (styleIdx + 1) * 0.25 - 0.004;
  const vRepeat = Math.max(0.5, h / 220);

  // Front face (+Z, facing camera)
  pushQuadMesh(arr,
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    [0, 0, 1], [u0, vRepeat], [u1, vRepeat], [u1, 0], [u0, 0], extra
  );
  // Inner/Right face (+X)
  pushQuadMesh(arr,
    [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1],
    [1, 0, 0], [u0, vRepeat], [u1, vRepeat], [u1, 0], [u0, 0], extra
  );
  // Inner/Left face (-X)
  pushQuadMesh(arr,
    [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0],
    [-1, 0, 0], [u0, vRepeat], [u1, vRepeat], [u1, 0], [u0, 0], extra
  );
  // Roof face (+Y)
  pushQuadMesh(arr,
    [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0],
    [0, 1, 0], [u0, 0.02], [u1, 0.02], [u1, 0.06], [u0, 0.06], extra
  );
}

function buildRoadGeometry(params) {
  const verts = [];
  const zFar = params.roadMinZ - 320;
  const zNear = 24;
  const zSegs = 22;
  const vScale = 1 / 310;

  // 1. Main Playable Wet Asphalt Boulevard (`X ∈ [-180..+180]`, `U ∈ [0..1]`)
  for (let i = 0; i < zSegs; i += 1) {
    const f0 = i / zSegs;
    const f1 = (i + 1) / zSegs;
    const za = zFar + (zNear - zFar) * f0;
    const zb = zFar + (zNear - zFar) * f1;
    const va = -za * vScale;
    const vb = -zb * vScale;
    pushQuadMesh(verts,
      [-180, 0, zb], [180, 0, zb], [180, 0, za], [-180, 0, za],
      [0, 1, 0], [0, vb], [1, vb], [1, va], [0, va], 0
    );
  }

  // 2. Raised Curbs & Wide Flanking Wet Concrete Sidewalks (fills desktop widescreen with zero gaps!)
  const curbH = 5.5;
  const walkW = 340;
  // Left curb vertical bevel + sidewalk
  pushQuadMesh(verts,
    [-180, 0, zNear], [-180, 0, zFar], [-180, curbH, zFar], [-180, curbH, zNear],
    [1, 0.15, 0], [0.02, -zNear * vScale], [0.02, -zFar * vScale], [0.06, -zFar * vScale], [0.06, -zNear * vScale], 1
  );
  pushQuadMesh(verts,
    [-180 - walkW, curbH, zNear], [-180, curbH, zNear], [-180, curbH, zFar], [-180 - walkW, curbH, zFar],
    [0, 1, 0], [0, -zNear * vScale], [0.95, -zNear * vScale], [0.95, -zFar * vScale], [0, -zFar * vScale], 1
  );
  // Right curb vertical bevel + sidewalk
  pushQuadMesh(verts,
    [180, 0, zFar], [180, 0, zNear], [180, curbH, zNear], [180, curbH, zFar],
    [-1, 0.15, 0], [0.94, -zFar * vScale], [0.94, -zNear * vScale], [0.98, -zNear * vScale], [0.98, -zFar * vScale], 1
  );
  pushQuadMesh(verts,
    [180, curbH, zNear], [180 + walkW, curbH, zNear], [180 + walkW, curbH, zFar], [180, curbH, zFar],
    [0, 1, 0], [0.05, -zNear * vScale], [1, -zNear * vScale], [1, -zFar * vScale], [0.05, -zFar * vScale], 1
  );

  return new Float32Array(verts);
}

function pushUnitUvBox(arr, cx, y0, cz, w, h, d, extra) {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const x0 = cx - hw, x1 = cx + hw;
  const y1 = y0 + h;
  const z0 = cz - hd, z1 = cz + hd;
  // Front (+Z)
  pushQuadMesh(arr, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [0, 0], [1, 0], [1, 1], [0, 1], extra);
  // Right (+X)
  pushQuadMesh(arr, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [0, 0], [1, 0], [1, 1], [0, 1], extra);
  // Left (-X)
  pushQuadMesh(arr, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [0, 0], [1, 0], [1, 1], [0, 1], extra);
  // Top (+Y)
  pushQuadMesh(arr, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [0, 0], [1, 0], [1, 1], [0, 1], extra);
}

function buildCityGeometry(params) {
  const verts = [];
  const rng = makeRng(207706);

  // 1. Flanking Left & Right Cyberpunk City Canyon Megastructures (front row + background depth tier)
  const zSlices = [-60, -240, -440, -660, -890, -1140, -1420, -1720];
  for (let i = 0; i < zSlices.length; i += 1) {
    const zc = zSlices[i];
    for (const side of [-1, 1]) {
      const style = Math.floor(rng() * 4);
      const w = 115 + rng() * 68;
      const d = 148 + rng() * 44;
      const h = 195 + rng() * 185 + (i > 4 ? 75 : 0);
      const cx = side * (196 + w * 0.5 + rng() * 14);
      const seed = (i + 1) * 1.37 + (side > 0 ? 5.1 : 0.4);

      // Main tower body
      pushBox(verts, cx, 0, zc, w, h, d, style, [0, side, seed, 1.0]);

      let roofY = h;
      let roofW = w;
      let roofD = d;
      // Architectural stepped crown setback
      if (rng() > 0.25) {
        const cw = w * (0.55 + rng() * 0.25);
        const cd = d * (0.55 + rng() * 0.25);
        const ch = 42 + rng() * 78;
        pushBox(verts, cx, h, zc, cw, ch, cd, (style + 1) & 3, [0, side, seed + 0.7, 1.15]);
        roofY = h + ch;
        roofW = cw;
        roofD = cd;

        // Glowing neon rooftop trim strip facing the boulevard!
        const trimX = cx - side * (cw * 0.5 + 1.5);
        pushQuadMesh(verts,
          [trimX, h + ch - 8, zc + cd * 0.48],
          [trimX, h + ch - 8, zc - cd * 0.48],
          [trimX, h + ch - 2, zc - cd * 0.48],
          [trimX, h + ch - 2, zc + cd * 0.48],
          [-side, 0, 0], [0, 0], [1, 0], [1, 1], [0, 1], [3, side, seed, 1.25]
        );
      }

      // Rooftop AC condenser units, industrial water towers & spire antennas (matType 4 + 7 beacon!)
      const acX = cx - side * (roofW * 0.22);
      pushUnitUvBox(verts, acX, roofY, zc + roofD * 0.14, 18, 12, 16, [4, side, seed + 0.3, 0.3]);
      if ((i + (side > 0 ? 1 : 0)) % 2 === 0) {
        // Elevated cylindrical-silhouette rooftop water tower on steel legs
        const wtX = cx - side * (roofW * 0.08);
        const wtZ = zc - roofD * 0.16;
        pushUnitUvBox(verts, wtX, roofY, wtZ, 10, 12, 10, [4, side, seed + 0.5, 0.2]);
        pushUnitUvBox(verts, wtX, roofY + 12, wtZ, 22, 24, 22, [4, side, seed + 0.6, 0.2]);
      } else {
        // Tall slender rooftop broadcast antenna mast + blinking red aviation beacon tip
        const antX = cx - side * (roofW * 0.16);
        const antH = 38 + rng() * 28;
        pushUnitUvBox(verts, antX, roofY, zc, 2.4, antH, 2.4, [4, side, seed + 0.8, 0.2]);
        pushUnitUvBox(verts, antX, roofY + antH, zc, 4.2, 4.2, 4.2, [7, -1, seed * 1.9, 1.25]);
      }

      // Vertical Neon Edge Trim Strip along building front-inner corner
      const edgeX = cx - side * (w * 0.5 + 1.0);
      const edgeZ = zc + d * 0.5 + 1.0;
      pushQuadMesh(verts,
        [edgeX - 2.2, 24, edgeZ],
        [edgeX + 2.2, 24, edgeZ],
        [edgeX + 2.2, h - 8, edgeZ],
        [edgeX - 2.2, h - 8, edgeZ],
        [0, 0, 1], [0, 0], [1, 0], [1, 1], [0, 1], [3, side, seed + 2.1, 1.0]
      );

      // Street-Level Glowing Neon Shopfront Awning jutting over flanking sidewalk (matType 5)
      if (i <= 5) {
        const innerWallX = cx - side * (w * 0.5);
        const outerAwningX = innerWallX - side * 20;
        const aX0 = Math.min(innerWallX, outerAwningX);
        const aX1 = Math.max(innerWallX, outerAwningX);
        const aZ0 = zc - d * 0.34;
        const aZ1 = zc + d * 0.34;
        const yWall = 34;
        const yEdge = 27;
        // Sloped canopy top
        pushQuadMesh(verts,
          [innerWallX, yWall, aZ1], [outerAwningX, yEdge, aZ1], [outerAwningX, yEdge, aZ0], [innerWallX, yWall, aZ0],
          [-side * 0.34, 0.94, 0], [0, 0], [0, 1], [1, 1], [1, 0], [5, side, seed + 3.1, 1.2]
        );
        // Front neon fascia valance facing camera (+Z)
        pushQuadMesh(verts,
          [aX0, yEdge - 3.5, aZ1], [aX1, yEdge - 3.5, aZ1], [aX1, yEdge + 1.5, aZ1], [aX0, yEdge + 1.5, aZ1],
          [0, 0, 1], [0, 0.7], [1, 0.7], [1, 1], [0, 1], [5, side, seed + 3.1, 1.35]
        );
      }

      // Projecting Holographic Ad Billboard jutting out over the sidewalk!
      if (i >= 1 && i <= 6 && (i + (side > 0 ? 1 : 0)) % 2 === 0) {
        const bx = side * 190;
        const bh = 68 + rng() * 48;
        const by = 48 + rng() * 58;
        const bw = 24 + rng() * 14;
        const bz = zc + 18;
        // Front face facing camera
        pushQuadMesh(verts,
          [bx - bw * 0.5 * side, by, bz],
          [bx + bw * 0.5 * side, by, bz],
          [bx + bw * 0.5 * side, by + bh, bz],
          [bx - bw * 0.5 * side, by + bh, bz],
          [0, 0, 1], [0, 1], [1, 1], [1, 0], [0, 0], [1, side, seed + 4.3, 1.2]
        );
      }

      // Outer Widescreen Background Skyscrapers (makes desktop/tablet widescreen look HUGE!)
      const bgW = 160 + rng() * 90;
      const bgH = 290 + rng() * 220;
      const bgCx = side * (365 + rng() * 160);
      pushBox(verts, bgCx, 0, zc - 40, bgW, bgH, 160, (style + 2) & 3, [0, side, seed + 9.2, 0.9]);
    }
  }

  // 1b. Concrete Jersey Barriers lined cleanly along both curbs (matType 4, emBoost 1.0 = reflector strip!)
  const barrierZs = [-58, -138, -238, -420, -525, -630, -815, -940, -1100];
  for (let i = 0; i < barrierZs.length; i += 1) {
    const bz = barrierZs[i];
    for (const side of [-1, 1]) {
      const bx = side * 185.5;
      // Wide concrete base block + tapered upper concrete wall
      pushUnitUvBox(verts, bx, 5.5, bz, 8.5, 4.5, 56, [4, side, i * 1.1, 0.2]);
      pushUnitUvBox(verts, bx, 10.0, bz, 4.8, 7.5, 54, [4, side, i * 1.1, 1.0]);
    }
  }

  // 1c. Parked NCPD Patrol Cruisers along flanking curb bays w/ Intermittent Red/Blue Roof Beacons!
  const cruisers = [
    { x: -206, z: -318, seed: 1.3 },
    { x: 206, z: -712, seed: 3.7 },
    { x: -208, z: -1024, seed: 6.1 },
  ];
  for (let i = 0; i < cruisers.length; i += 1) {
    const cr = cruisers[i];
    const side = cr.x < 0 ? -1 : 1;
    // Lower stealth cruiser chassis + upper sloped greenhouse cab
    pushUnitUvBox(verts, cr.x, 5.5, cr.z, 24, 11, 56, [6, side, cr.seed, 1.0]);
    pushUnitUvBox(verts, cr.x, 16.5, cr.z + 3, 20, 8.5, 28, [6, side, cr.seed, 1.0]);
    // Dual Roof Lightbar Beacons (left = crimson -1, right = cobalt +1, alternating strobe!)
    pushUnitUvBox(verts, cr.x - 4.8, 25.0, cr.z + 2, 7.5, 3.2, 4.5, [7, -1, cr.seed, 1.35]);
    pushUnitUvBox(verts, cr.x + 4.8, 25.0, cr.z + 2, 7.5, 3.2, 4.5, [7, 1, cr.seed, 1.35]);
  }

  // 1d. Mid-Boulevard Overhead Highway Gantry Arch & Illuminated "SECTOR NN" Signboard (matType 8!)
  // Keep the high beam above the projected spawn lane. It used to hide
  // incoming bosses and every other projectile crossing y=118..138.
  const gZ = -1130;
  const gY = 229;
  for (const side of [-1, 1]) {
    pushUnitUvBox(verts, side * 194, 4, gZ, 12, gY + 26, 12, [4, side, 8.1, 0.2]);
  }
  // Horizontal steel truss crossbeam spanning above traffic
  pushUnitUvBox(verts, 0, gY + 6, gZ, 404, 10, 10, [4, -1, 8.2, 0.2]);
  // Crisp Glowing "SECTOR NN" LED Highway Gantry Signboard (uv.y 0=top..1=bottom)
  pushQuadMesh(verts,
    [-112, gY - 8, gZ + 6.5],
    [112, gY - 8, gZ + 6.5],
    [112, gY + 34, gZ + 6.5],
    [-112, gY + 34, gZ + 6.5],
    [0, 0, 1], [0, 1], [1, 1], [1, 0], [0, 0], [8, -1, 9.0, 1.25]
  );

  // 2. Elevated 3D Highway Overpass Viaduct & Gantry spanning the distant boulevard!
  const vZ = params.roadFarZ * 0.84; // ≈ -1295
  const vY0 = 192;
  const vH = 34;
  const vDepth = 72;
  const vHalfSpan = 560;

  // Main viaduct deck fascia facing camera (+Z)
  pushQuadMesh(verts,
    [-vHalfSpan, vY0, vZ + vDepth * 0.5],
    [vHalfSpan, vY0, vZ + vDepth * 0.5],
    [vHalfSpan, vY0 + vH, vZ + vDepth * 0.5],
    [-vHalfSpan, vY0 + vH, vZ + vDepth * 0.5],
    [0, 0, 1], [0, 0], [6, 0], [6, 1], [0, 1], [2, -1, 1.0, 1.0]
  );
  // Viaduct underside soffit (-Y)
  pushQuadMesh(verts,
    [-vHalfSpan, vY0, vZ - vDepth * 0.5],
    [vHalfSpan, vY0, vZ - vDepth * 0.5],
    [vHalfSpan, vY0, vZ + vDepth * 0.5],
    [-vHalfSpan, vY0, vZ + vDepth * 0.5],
    [0, -1, 0], [0, 0], [6, 0], [6, 1], [0, 1], [2, 1, 2.0, 0.8]
  );
  // Viaduct top deck (+Y)
  pushQuadMesh(verts,
    [-vHalfSpan, vY0 + vH, vZ + vDepth * 0.5],
    [vHalfSpan, vY0 + vH, vZ + vDepth * 0.5],
    [vHalfSpan, vY0 + vH, vZ - vDepth * 0.5],
    [-vHalfSpan, vY0 + vH, vZ - vDepth * 0.5],
    [0, 1, 0], [0, 0], [6, 0], [6, 1], [0, 1], [2, 1, 3.0, 0.7]
  );
  // Twin massive concrete highway support piers flanking the boulevard
  for (const side of [-1, 1]) {
    pushBox(verts, side * 212, 0, vZ, 38, vY0 + 4, 48, 1, [2, side, 4.0, 0.6]);
  }
  // Glowing neon highway gantry sign mounted atop the viaduct center
  pushQuadMesh(verts,
    [-112, vY0 + vH + 6, vZ + vDepth * 0.5 + 2],
    [112, vY0 + vH + 6, vZ + vDepth * 0.5 + 2],
    [112, vY0 + vH + 46, vZ + vDepth * 0.5 + 2],
    [-112, vY0 + vH + 46, vZ + vDepth * 0.5 + 2],
    [0, 0, 1], [0, 1], [1, 1], [1, 0], [0, 0], [1, -1, 7.7, 1.15]
  );

  // 3. Boulevard Curb Streetlamp Poles (left & right)
  const lampZs = [-190, -560, -980, -1380];
  for (let i = 0; i < lampZs.length; i += 1) {
    const lz = lampZs[i];
    for (const side of [-1, 1]) {
      const px = side * 188;
      // Pole shaft
      pushBox(verts, px, 4, lz, 4.5, 92, 4.5, 0, [2, side, i * 2.1, 0.5]);
      // Overhanging luminous lamp head bar
      const hx0 = side < 0 ? px : px - 26;
      const hx1 = side < 0 ? px + 26 : px;
      pushQuadMesh(verts,
        [hx0, 93, lz + 3], [hx1, 93, lz + 3], [hx1, 97, lz + 3], [hx0, 97, lz + 3],
        [0, 0, 1], [0, 0], [1, 0], [1, 1], [0, 1], [3, side, i + 1, 1.5]
      );
    }
  }

  return new Float32Array(verts);
}

function buildRampartGeometry(params) {
  const verts = [];
  const deckY = params.deckElevationY;      // 34
  const zFront = params.parapetFrontZ;      // ≈ 52.0 (projects to exact sy=546!)
  const zBack = params.parapetBackZ;        // ≈ 71.6 (projects to exact sy=564!)
  const zDeckEnd = params.deckBackZ + 68;   // extends past bottom edge
  const halfSpan = 480;                     // wide enough for ultra-wide desktop

  // 1. Recessed Armored Fire Moat Trench Grate along wall base (`Z ∈ [-10 .. +14]`, `Y = 0.5`)
  pushQuadMesh(verts,
    [-196, 0.5, 14], [196, 0.5, 14], [196, 0.5, -10], [-196, 0.5, -10],
    [0, 1, 0], [0, 0.4], [6, 0.4], [6, 0.7], [0, 0.7], 3
  );

  // 2. Sloped Armored Fortress Glacis Wall rising from trench `(Y=0, Z=12)` to parapet front `(Y=deckY, Z=zFront)`
  const gnY = zFront - 12;
  const gnZ = -deckY;
  const gLen = Math.hypot(gnY, gnZ) || 1;
  const gNorm = [0, gnY / gLen, gnZ / gLen];
  pushQuadMesh(verts,
    [-halfSpan, deckY, zFront], [halfSpan, deckY, zFront], [halfSpan, 0, 12], [-halfSpan, 0, 12],
    gNorm, [0, 0.16], [8, 0.16], [8, 0.85], [0, 0.85], 0
  );

  // 6 Projecting 3D Armored Fortress Buttress Ribs along the sloped wall
  const buttressXs = [-165, -99, -33, 33, 99, 165];
  for (let i = 0; i < buttressXs.length; i += 1) {
    const bx = buttressXs[i];
    const bw = 14;
    pushQuadMesh(verts,
      [bx - bw * 0.5, deckY + 2, zFront + 1], [bx + bw * 0.5, deckY + 2, zFront + 1],
      [bx + bw * 0.5, 1, 8], [bx - bw * 0.5, 1, 8],
      gNorm, [0.1, 0.25], [0.4, 0.25], [0.4, 0.9], [0.1, 0.9], 0
    );
  }

  // 3. Beveled Parapet Battlement Lip (`Z ∈ [zFront..zBack]`, `Y = deckY + 2.2`)
  // UV v ∈ [0.00..0.15] maps directly onto `textures-pbr.js` hazard chevron strip + glowing cyber LED!
  const lipY = deckY + 2.2;
  pushQuadMesh(verts,
    [-halfSpan, lipY, zBack], [halfSpan, lipY, zBack], [halfSpan, lipY, zFront], [-halfSpan, lipY, zFront],
    [0, 1, 0], [0, 0.145], [8, 0.145], [8, 0.012], [0, 0.012], 1
  );
  // Inner rear bevel step from parapet cap down to deck
  pushQuadMesh(verts,
    [-halfSpan, deckY, zBack + 2], [halfSpan, deckY, zBack + 2], [halfSpan, lipY, zBack], [-halfSpan, lipY, zBack],
    [0, 0.65, 0.76], [0, 0.22], [8, 0.22], [8, 0.145], [0, 0.145], 1
  );

  // 4. Elevated Brushed-Titanium Command Deck Floor (`Z ∈ [zBack..zDeckEnd]`, `Y = deckY`)
  // UV v ∈ [0.22..0.98] uses pure brushed titanium & hex-bolted armor plates (no repeated hazard stripe!)
  pushQuadMesh(verts,
    [-halfSpan, deckY, zDeckEnd], [halfSpan, deckY, zDeckEnd], [halfSpan, deckY, zBack], [-halfSpan, deckY, zBack],
    [0, 1, 0], [0, 0.98], [8, 0.98], [8, 0.22], [0, 0.22], 2
  );

  // 5. Flanking Elevated Wing-Bastion Armor Curb Blocks + Stacked Sandbags (zone 4) & Military Ammo Crates (zone 5)!
  for (const side of [-1, 1]) {
    const xIn = side * 168;
    const xOut = side * 270;
    const x0 = Math.min(xIn, xOut);
    const x1 = Math.max(xIn, xOut);
    pushQuadMesh(verts,
      [x0, deckY + 6, zDeckEnd], [x1, deckY + 6, zDeckEnd], [x1, deckY + 6, zBack + 4], [x0, deckY + 6, zBack + 4],
      [0, 1, 0], [0, 0.92], [1.4, 0.92], [1.4, 0.30], [0, 0.30], 0
    );
    // Stacked tactical sandbag berms tucked neatly along outer parapet corners (clear of Hero & turrets!)
    const sbX = side * 148;
    const sbZ = (zFront + zBack) * 0.5;
    pushUnitUvBox(verts, sbX, lipY, sbZ, 38, 4.5, 11, 4);
    pushUnitUvBox(verts, sbX + side * 4, lipY + 4.4, sbZ, 26, 3.8, 9, 4);

    // Military steel ammo crates resting on outer command deck wings
    const crX = side * 152;
    const crZ = zBack + 24;
    pushUnitUvBox(verts, crX, deckY, crZ, 18, 9.5, 13, 5);
    pushUnitUvBox(verts, crX - side * 14, deckY, crZ + 12, 13, 6.8, 10, 5);
  }

  return new Float32Array(verts);
}

function buildVolumetricQuadsClean() {
  const arr = [];
  function addQuad(p0, p1, p2, p3, uv0, uv1, uv2, uv3, r, g, b, a, type) {
    const pts = [
      [p0, uv0], [p1, uv1], [p2, uv2],
      [p0, uv0], [p2, uv2], [p3, uv3],
    ];
    for (let i = 0; i < 6; i += 1) {
      const pt = pts[i][0];
      const uv = pts[i][1];
      arr.push(pt[0], pt[1], pt[2], uv[0], uv[1], r, g, b, a, type);
    }
  }

  const lampZs = [-190, -560, -980, -1380];
  for (let i = 0; i < lampZs.length; i += 1) {
    const lz = lampZs[i];
    for (const side of [-1, 1]) {
      const cx = side * 170;
      const topW = 14;
      const botW = 74;
      const sideFlag = side < 0 ? 0.0 : 1.0;
      addQuad(
        [cx - botW * 0.5, 2, lz], [cx + botW * 0.5, 2, lz],
        [cx + topW * 0.5, 94, lz], [cx - topW * 0.5, 94, lz],
        [0, 0], [1, 0], [1, 1], [0, 1],
        sideFlag, 0, 0, 0.17, 0
      );
    }
  }
  const coneVerts = arr.length / 10;

  const layers = [
    { z: -6, h: 36, alpha: 0.92 },
    { z: 4, h: 28, alpha: 0.78 },
  ];
  for (let i = 0; i < layers.length; i += 1) {
    const ly = layers[i];
    addQuad(
      [-186, 0.5, ly.z], [186, 0.5, ly.z],
      [186, ly.h, ly.z], [-186, ly.h, ly.z],
      [0, 0], [1, 0], [1, 1], [0, 1],
      1, 0.4, 0.1, ly.alpha, 1
    );
  }
  const moatVerts = arr.length / 10 - coneVerts;

  return { data: new Float32Array(arr), coneVerts, moatVerts };
}

// =========================================================================
// MAIN WORLD 3D RENDERER FACTORY
// =========================================================================

export function createWorld3D(gl, biomePbrCache, cameraCfg = CAMERA_3D) {
  if (!gl) return null;

  const fsVao = createFullscreenVao(gl);
  const plate=getGLCaps(gl)?.isSoftwareRenderer && typeof gl.blitFramebuffer==='function';
  const [skyProg, roadProg, cityProg, rampartProg, volProg] = createShaderBatch(gl, [
    [SKY_VS, plate ? PLATE_SKY : SKY_FS, 'world:sky'],
    [ROAD_VS, plate ? PLATE_ROAD : ROAD_FS, 'world:road-pbr'],
    [CITY_VS, plate ? PLATE_CITY : CITY_FS, 'world:city-3d'],
    [RAMPART_VS, RAMPART_FS, 'world:rampart-pbr'],
    [VOLUMETRIC_WORLD_VS, VOLUMETRIC_WORLD_FS, 'world:volumetric'],
  ]);

  if (!fsVao || !skyProg || !roadProg || !cityProg || !rampartProg || !volProg) {
    fsVao?.dispose();
    skyProg?.dispose();
    roadProg?.dispose();
    cityProg?.dispose();
    rampartProg?.dispose();
    volProg?.dispose();
    return null;
  }

  const params = deriveBattleCameraParams(cameraCfg);

  // --- Road VAO ---
  const roadData = buildRoadGeometry(params);
  const roadVertCount = roadData.length / 9;
  const roadVao = gl.createVertexArray();
  const roadVbo = createBuffer(gl, roadData, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
  gl.bindVertexArray(roadVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, roadVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 24);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 36, 32);
  gl.bindVertexArray(null);

  // --- City Canyon + Urban Storytelling + Viaduct VAO (single draw call!) ---
  const cityData = buildCityGeometry(params);
  const cityVertCount = cityData.length / 12;
  const cityVao = gl.createVertexArray();
  const cityVbo = createBuffer(gl, cityData, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
  gl.bindVertexArray(cityVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, cityVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 48, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 48, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 48, 24);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 48, 32);
  gl.bindVertexArray(null);

  // --- Rampart Fortress & Command Deck VAO (single draw call incl. sandbags & crates!) ---
  const rampartData = buildRampartGeometry(params);
  const rampartVertCount = rampartData.length / 9;
  const rampartVao = gl.createVertexArray();
  const rampartVbo = createBuffer(gl, rampartData, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
  gl.bindVertexArray(rampartVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, rampartVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 24);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 36, 32);
  gl.bindVertexArray(null);

  // --- Volumetric Streetlamp Cones + Fire Moat Curtain VAO ---
  const volBuilt = buildVolumetricQuadsClean();
  const volVao = gl.createVertexArray();
  const volVbo = createBuffer(gl, volBuilt.data, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
  gl.bindVertexArray(volVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, volVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 40, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 20);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 36);
  gl.bindVertexArray(null);

  let disposed = false;

  function fireMoatStrength(state) {
    const hazards = Array.isArray(state?.hazards) ? state.hazards : [];
    for (let i = 0; i < hazards.length; i += 1) {
      if (hazards[i]?.kind === 'wall_fire_moat') return 1.0;
    }
    const wallSkills = state?.metaStats?.unlockedWallSkills || state?.metaStats?.wallSkills;
    if (Array.isArray(wallSkills) && wallSkills.includes('fire_moat')) return 0.36;
    return 0.16; // subtle defensive trench furnace ember glow
  }

  function qualityTierInt(tier) {
    if (tier === 'ultra') return 3;
    if (tier === 'high') return 2;
    if (tier === 'balanced') return 1;
    if (tier === 'lite') return 0;
    return 2;
  }

  /**
   * Renders Sky Dome, Wet Asphalt PBR Road (dynamic-quality GGX lights & puddle reflections),
   * 3D Flanking Cyberpunk City Canyon (w/ Jersey barriers, neon awnings, NCPD cruisers,
   * rooftop utilities, SECTOR NN highway gantry & overpass viaduct) & Volumetric Streetlamp Cones.
   */
  function renderBackdrop(cam, state, time, lightPack, opts = {}) {
    if (disposed || !cam) return 0;
    const lighting = opts.lighting || getBiomeLighting(state || 1, Boolean(opts.hasBoss));
    const pbrOpts = Number.isFinite(opts.texSize) ? { texSize: opts.texSize } : undefined;
    const pbr = biomePbrCache ? biomePbrCache.get(lighting, pbrOpts) : null;
    if (!pbr || !pbr.road || !pbr.facade) return 0;

    const wetParams = computeWetAsphaltParams(lighting, opts);
    const atmoMix = wetParams.bastionAtmoMix;
    const nsSkyTop = hexToLinear(BASTION_ATMOSPHERE_NORTH_STAR.skyTop, [0.008, 0.014, 0.022]);
    const nsSkyMid = hexToLinear(BASTION_ATMOSPHERE_NORTH_STAR.skyMid, [0.014, 0.024, 0.036]);
    const nsSlateFog = hexToLinear(BASTION_ATMOSPHERE_NORTH_STAR.fogColor, [0.018, 0.030, 0.045]);
    const nsSodium = hexToLinear(BASTION_ATMOSPHERE_NORTH_STAR.sodiumPrimary, [0.92, 0.39, 0.003]);
    const nsSodiumDeep = hexToLinear(BASTION_ATMOSPHERE_NORTH_STAR.sodiumSecondary, [0.70, 0.19, 0.002]);
    const nsSearch = hexToLinear(BASTION_ATMOSPHERE_NORTH_STAR.searchlight, [0.27, 0.39, 0.51]);

    const skyTop = mixLinear3(hexToLinear(lighting.skyTop, [0.005, 0.010, 0.032]), nsSkyTop, atmoMix * 0.72);
    const skyMid = mixLinear3(hexToLinear(lighting.skyMid, [0.020, 0.025, 0.068]), nsSkyMid, atmoMix * 0.74);
    const skyHor = mixLinear3(hexToLinear(lighting.skyHorizon, [0.16, 0.04, 0.08]), nsSlateFog, atmoMix * 0.78);
    const fogCol = mixLinear3(hexToLinear(lighting.fogColor, [0.08, 0.04, 0.08]), nsSlateFog, atmoMix * 0.80);
    const keyCol = mixLinear3(hexToLinear(lighting.keyLight, [1.0, 0.56, 0.16]), nsSodium, atmoMix * 0.65);
    const neonP = mixLinear3(hexToLinear(lighting.neonPrimary, [0.04, 0.88, 1.0]), nsSearch, atmoMix * 0.45);
    const neonS = mixLinear3(hexToLinear(lighting.neonSecondary, [1.0, 0.08, 0.24]), nsSodiumDeep, atmoMix * 0.62);
    const pudSky = mixLinear3(hexToLinear(lighting.puddleSky, [1.0, 0.14, 0.32]), nsSlateFog, atmoMix * 0.72);
    const searchCol = mixLinear3(hexToLinear(lighting.searchlight, [1.0, 0.80, 0.42]), nsSearch, atmoMix * 0.60);
    const effFogDensity = (lighting.fogDensity || 1.0) * wetParams.fogDensityScale;

    const moatStr = fireMoatStrength(state);
    const isBoss = opts.hasBoss ? 1.0 : 0.0;
    const isStorm = lighting.weather === 'storm' ? 1.0 : 0.0;
    const isRain = (lighting.weather === 'rain' || lighting.weather === 'storm') ? 1.0 : 0.25;
    const qTierInt = qualityTierInt(opts.qualityTier);
    let draws = 0;

    // 1. SKY & VOLUMETRIC HORIZON DOME
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    skyProg.use();
    if (cam.invViewProj) gl.uniformMatrix4fv(skyProg.uniform('uInvViewProj'), false, cam.invViewProj);
    gl.uniform3fv(skyProg.uniform('uCamPos'), cam.eye);
    gl.uniform1f(skyProg.uniform('uTime'), time);
    gl.uniform3fv(skyProg.uniform('uSkyTop'), skyTop);
    gl.uniform3fv(skyProg.uniform('uSkyMid'), skyMid);
    gl.uniform3fv(skyProg.uniform('uSkyHorizon'), skyHor);
    gl.uniform3fv(skyProg.uniform('uKeyLight'), keyCol);
    gl.uniform3fv(skyProg.uniform('uNeonPrimary'), neonP);
    gl.uniform3fv(skyProg.uniform('uNeonSecondary'), neonS);
    gl.uniform3fv(skyProg.uniform('uFogColor'), fogCol);
    gl.uniform3fv(skyProg.uniform('uSearchlight'), searchCol);
    gl.uniform1f(skyProg.uniform('uIsBoss'), isBoss);
    gl.uniform1f(skyProg.uniform('uIsStorm'), isStorm);
    gl.uniform1f(skyProg.uniform('uBastionAtmoMix'), atmoMix);
    fsVao.draw(gl);
    draws += 1;

    // 2. 3D WET ASPHALT BOULEVARD ROAD (Dynamic-Quality GGX PBR + Planar Wet Puddle Reflections)
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    roadProg.use();
    gl.uniformMatrix4fv(roadProg.uniform('uViewProj'), false, cam.viewProj);
    gl.uniform3fv(roadProg.uniform('uCamPos'), cam.eye);
    gl.uniform1f(roadProg.uniform('uTime'), time);
    gl.uniform1f(roadProg.uniform('uRoadFarZ'), cam.roadFarZ);
    gl.uniform1f(roadProg.uniform('uFogDensity'), effFogDensity);
    gl.uniform1f(roadProg.uniform('uWeatherRain'), opts.reduced ? 0.0 : isRain);
    gl.uniform1f(roadProg.uniform('uWetAsphaltRoughness'), wetParams.roughnessScale);
    gl.uniform1f(roadProg.uniform('uWetAsphaltSheen'), wetParams.sheen);
    gl.uniform1f(roadProg.uniform('uBastionAtmoMix'), atmoMix);
    gl.uniform3fv(roadProg.uniform('uSodiumAmber'), nsSodium);
    gl.uniform3fv(roadProg.uniform('uSodiumAmberDeep'), nsSodiumDeep);
    gl.uniform1f(roadProg.uniform('uFireMoatIntensity'), moatStr);
    gl.uniform1i(roadProg.uniform('uQualityTier'), qTierInt);
    const rngInfo = opts.rangePosRad;
    if (rngInfo) {
      gl.uniform4f(roadProg.uniform('uRangePosRad'), rngInfo[0], rngInfo[1], rngInfo[2], rngInfo[3]);
    } else {
      gl.uniform4f(roadProg.uniform('uRangePosRad'), 0, 0, 0, 0);
    }
    gl.uniform3fv(roadProg.uniform('uSkyTop'), skyTop);
    gl.uniform3fv(roadProg.uniform('uSkyHorizon'), skyHor);
    gl.uniform3fv(roadProg.uniform('uFogColor'), fogCol);
    gl.uniform3fv(roadProg.uniform('uKeyLight'), keyCol);
    gl.uniform3fv(roadProg.uniform('uNeonPrimary'), neonP);
    gl.uniform3fv(roadProg.uniform('uNeonSecondary'), neonS);
    gl.uniform3fv(roadProg.uniform('uPuddleSky'), pudSky);

    gl.uniform1i(roadProg.uniform('uLightCount'), lightPack?.count || 0);
    if (lightPack) {
      gl.uniform4fv(roadProg.uniform('uLightPosRad[0]'), lightPack.posRad);
      gl.uniform4fv(roadProg.uniform('uLightColInt[0]'), lightPack.colInt);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, pbr.road.albedoTex);
    gl.uniform1i(roadProg.uniform('uAlbedoTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pbr.road.normalTex);
    gl.uniform1i(roadProg.uniform('uNormalTex'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, pbr.road.roughnessTex);
    gl.uniform1i(roadProg.uniform('uRoughnessTex'), 2);

    gl.bindVertexArray(roadVao);
    gl.drawArrays(gl.TRIANGLES, 0, roadVertCount);
    draws += 1;

    // 3. 3D EXTRUDED FLANKING CITY CANYON, URBAN STORYTELLING, SECTOR NN GANTRY & VIADUCT (1 draw call!)
    cityProg.use();
    gl.uniform1i(cityProg.uniform('uChapter'), lighting.chapter || 1);
    gl.uniformMatrix4fv(cityProg.uniform('uViewProj'), false, cam.viewProj);
    gl.uniform3fv(cityProg.uniform('uCamPos'), cam.eye);
    gl.uniform1f(cityProg.uniform('uTime'), time);
    gl.uniform1f(cityProg.uniform('uRoadFarZ'), cam.roadFarZ);
    gl.uniform1f(cityProg.uniform('uFogDensity'), effFogDensity);
    gl.uniform3fv(cityProg.uniform('uSkyHorizon'), skyHor);
    gl.uniform3fv(cityProg.uniform('uFogColor'), fogCol);
    gl.uniform3fv(cityProg.uniform('uKeyLight'), keyCol);
    gl.uniform3fv(cityProg.uniform('uNeonPrimary'), neonP);
    gl.uniform3fv(cityProg.uniform('uNeonSecondary'), neonS);

    gl.uniform1i(cityProg.uniform('uLightCount'), lightPack?.count || 0);
    if (lightPack) {
      gl.uniform4fv(cityProg.uniform('uLightPosRad[0]'), lightPack.posRad);
      gl.uniform4fv(cityProg.uniform('uLightColInt[0]'), lightPack.colInt);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, pbr.facade.albedoTex);
    gl.uniform1i(cityProg.uniform('uAlbedoTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pbr.facade.normalTex);
    gl.uniform1i(cityProg.uniform('uNormalTex'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, pbr.facade.emissiveTex);
    gl.uniform1i(cityProg.uniform('uEmissiveTex'), 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, pbr.facade.roughnessTex);
    gl.uniform1i(cityProg.uniform('uRoughnessTex'), 3);

    gl.bindVertexArray(cityVao);
    gl.drawArrays(gl.TRIANGLES, 0, cityVertCount);
    draws += 1;

    // 4. VOLUMETRIC STREETLAMP CONES (Additive mist pools along curbs)
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);

    volProg.use();
    gl.uniformMatrix4fv(volProg.uniform('uViewProj'), false, cam.viewProj);
    gl.uniform1f(volProg.uniform('uTime'), time);
    gl.uniform1f(volProg.uniform('uFireMoatIntensity'), moatStr);
    gl.uniform3fv(volProg.uniform('uNeonPrimary'), neonP);
    gl.uniform3fv(volProg.uniform('uNeonSecondary'), neonS);

    gl.bindVertexArray(volVao);
    gl.drawArrays(gl.TRIANGLES, 0, volBuilt.coneVerts);
    draws += 1;

    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    return draws;
  }

  /**
   * Renders Elevated Armored Fortress Rampart (with progressive crackTex fractures <70/40/20% HP,
   * sandbag berms & military ammo crates), Fire Moat Trench + Volumetric Flame Curtain,
   * Beveled Parapet Battlement Lip & Brushed-Titanium Command Deck.
   */
  function renderRampart(cam, state, time, lightPack, opts = {}) {
    if (disposed || !cam) return 0;
    const lighting = opts.lighting || getBiomeLighting(state || 1, Boolean(opts.hasBoss));
    const pbrOpts = Number.isFinite(opts.texSize) ? { texSize: opts.texSize } : undefined;
    const pbr = biomePbrCache ? biomePbrCache.get(lighting, pbrOpts) : null;
    if (!pbr || !pbr.rampart) return 0;

    const skyHor = hexToLinear(lighting.skyHorizon, [0.16, 0.04, 0.08]);
    const keyCol = hexToLinear(lighting.keyLight, [1.0, 0.56, 0.16]);
    const neonP = hexToLinear(lighting.neonPrimary, [0.04, 0.88, 1.0]);
    const neonS = hexToLinear(lighting.neonSecondary, [1.0, 0.08, 0.24]);
    const moatStr = fireMoatStrength(state);
    const overdrive = (state?.overdrive?.activeTimer || 0) > 0 ? 1.0 : 0.0;
    const fenceFlash = clamp(Number(opts.fenceFlash) || 0, 0, 1);
    const fence = state?.fence;
    const wallHpRatio = (fence && Number.isFinite(fence.hp) && Number.isFinite(fence.maxHp) && fence.maxHp > 0)
      ? clamp(fence.hp / fence.maxHp, 0, 1)
      : 1.0;
    const hasCrackTex = Boolean(pbr.rampart.crackTex);
    let draws = 0;

    // 1. Solid 3D Armored Fortress Wall, Parapet Lip, Sandbags, Ammo Crates & Command Deck PBR
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    rampartProg.use();
    gl.uniformMatrix4fv(rampartProg.uniform('uViewProj'), false, cam.viewProj);
    gl.uniform3fv(rampartProg.uniform('uCamPos'), cam.eye);
    gl.uniform1f(rampartProg.uniform('uTime'), time);
    gl.uniform1f(rampartProg.uniform('uDeckHeroZ'), cam.deckHeroZ);
    gl.uniform1f(rampartProg.uniform('uFenceFlash'), fenceFlash);
    gl.uniform1f(rampartProg.uniform('uOverdrive'), overdrive);
    gl.uniform1f(rampartProg.uniform('uFireMoatIntensity'), moatStr);
    gl.uniform1f(rampartProg.uniform('uWallHpRatio'), wallHpRatio);
    gl.uniform1f(rampartProg.uniform('uHasCrackTex'), hasCrackTex ? 1.0 : 0.0);
    gl.uniform3fv(rampartProg.uniform('uSkyHorizon'), skyHor);
    gl.uniform3fv(rampartProg.uniform('uKeyLight'), keyCol);
    gl.uniform3fv(rampartProg.uniform('uNeonPrimary'), neonP);
    gl.uniform3fv(rampartProg.uniform('uNeonSecondary'), neonS);

    gl.uniform1i(rampartProg.uniform('uLightCount'), lightPack?.count || 0);
    if (lightPack) {
      gl.uniform4fv(rampartProg.uniform('uLightPosRad[0]'), lightPack.posRad);
      gl.uniform4fv(rampartProg.uniform('uLightColInt[0]'), lightPack.colInt);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, pbr.rampart.albedoTex);
    gl.uniform1i(rampartProg.uniform('uAlbedoTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pbr.rampart.normalTex);
    gl.uniform1i(rampartProg.uniform('uNormalTex'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, pbr.rampart.roughnessTex);
    gl.uniform1i(rampartProg.uniform('uRoughnessTex'), 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, pbr.rampart.crackTex || pbr.rampart.roughnessTex);
    gl.uniform1i(rampartProg.uniform('uCrackTex'), 3);

    gl.bindVertexArray(rampartVao);
    gl.drawArrays(gl.TRIANGLES, 0, rampartVertCount);
    draws += 1;

    // 2. Volumetric Flickering 3D Fire Moat Flame Curtain along Wall Base
    if (moatStr > 0.05) {
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE);

      volProg.use();
      gl.uniformMatrix4fv(volProg.uniform('uViewProj'), false, cam.viewProj);
      gl.uniform1f(volProg.uniform('uTime'), time);
      gl.uniform1f(volProg.uniform('uFireMoatIntensity'), moatStr);
      gl.uniform3fv(volProg.uniform('uNeonPrimary'), neonP);
      gl.uniform3fv(volProg.uniform('uNeonSecondary'), neonS);

      gl.bindVertexArray(volVao);
      gl.drawArrays(gl.TRIANGLES, volBuilt.coneVerts, volBuilt.moatVerts);
      draws += 1;
    }

    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    return draws;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    fsVao.dispose();
    skyProg.dispose();
    roadProg.dispose();
    cityProg.dispose();
    rampartProg.dispose();
    volProg.dispose();
    gl.deleteVertexArray(roadVao);
    gl.deleteBuffer(roadVbo);
    gl.deleteVertexArray(cityVao);
    gl.deleteBuffer(cityVbo);
    gl.deleteVertexArray(rampartVao);
    gl.deleteBuffer(rampartVbo);
    gl.deleteVertexArray(volVao);
    gl.deleteBuffer(volVbo);
  }

  return {
    renderBackdrop,
    renderRampart,
    dispose,
  };
}
