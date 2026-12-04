/**
 * Fencefall — Native Retina HD Vector Battlefield Backdrop (360×640 logical space).
 *
 * Supports all 20 Chapter Biomes from `src/data/expeditions.js`, boss atmosphere
 * shifts, progressive armored steel Bastion Wall damage & cracks, glowing Aegis
 * Wall Immunity barrier + stack badge, Bastion Defense Line passive hardware
 * (Reinforced Armor, High-Voltage Fence coils, Ballistic Deflector emitters),
 * and the Central Commander Gunnery Platform (ZERO 2×5 grid).
 */
import { ARENA, clamp } from '../shared.js';
import { CHAPTERS, getChapterForStage } from '../data/expeditions.js';

const W = ARENA.width;
const H = ARENA.height;
const FENCE_Y = ARENA.fenceY; // 512

const STARS = Object.freeze([
  [22, 10, 1.3, false], [58, 16, 1.1, false], [92, 8, 1.5, true],
  [136, 14, 1.0, false], [178, 7, 1.2, false], [218, 15, 1.5, true],
  [254, 9, 1.1, false], [326, 12, 1.2, false], [346, 7, 1.0, false],
  [40, 26, 0.9, false], [156, 24, 0.9, false], [272, 22, 1.0, false],
]);

const SCRUBS = Object.freeze([
  [12, 118, 1.0], [18, 198, 0.85], [10, 278, 1.1], [16, 356, 0.95], [13, 434, 1.05],
  [348, 134, 0.95], [343, 218, 1.1], [350, 304, 0.9], [344, 386, 1.0], [348, 450, 0.85],
]);

const CRACKS = Object.freeze([
  [[62, 118], [76, 130], [70, 144], [84, 152]],
  [[264, 164], [250, 178], [262, 194], [248, 206]],
  [[112, 248], [126, 258], [120, 274], [134, 284]],
  [[282, 312], [268, 326], [276, 342]],
  [[88, 378], [102, 392], [96, 408], [110, 418]],
  [[234, 416], [248, 428], [240, 444]],
]);

const PEBBLES = Object.freeze([
  [44, 102, 3.2, 2.0], [312, 124, 3.8, 2.2], [52, 178, 2.6, 1.7], [306, 202, 3.0, 1.9],
  [40, 260, 3.6, 2.1], [318, 282, 2.8, 1.8], [48, 342, 3.1, 2.0], [308, 366, 3.5, 2.2],
  [54, 424, 2.9, 1.8], [304, 442, 3.4, 2.0], [132, 196, 2.4, 1.5], [228, 276, 2.6, 1.6],
  [144, 352, 2.2, 1.4], [216, 398, 2.5, 1.5],
]);

const SCORCH_MARKS = Object.freeze([
  [104, 174, 18, 10], [246, 238, 22, 12], [148, 322, 20, 11], [266, 386, 19, 10],
]);

const SKID_MARKS = Object.freeze([
  [124, 126, 128, 184], [134, 126, 138, 184],
  [218, 286, 224, 352], [228, 286, 234, 352],
]);

// =========================================================================
// 20 CHAPTER BIOME VISUAL THEMES (MATCHING CHAPTERS[i].biome)
// =========================================================================
const BIOME_THEMES = Object.freeze({
  wasteland: {
    skyTop: '#0b1622', skyMid: '#1c3144', skyBot: '#3b4e54', glow: 'rgba(216, 155, 82, 0.24)',
    mesa: '#17232b', mesaRim: 'rgba(216, 155, 82, 0.32)', horizon: 'mesas',
    shoulderA: '#2d342c', shoulderB: '#383e32', roadA: '#2a363c', roadB: '#344348',
    curb: '#5c6b6e', curbHi: '#889aa0', stripe: 'rgba(236, 196, 106, 0.24)',
    accent: '#d89b52', prop: 'scrubs', weather: 'mist', moonColor: '#fff0c4',
  },
  harbor: {
    skyTop: '#081826', skyMid: '#132e44', skyBot: '#244e64', glow: 'rgba(98, 178, 216, 0.26)',
    mesa: '#0e2030', mesaRim: 'rgba(110, 196, 235, 0.34)', horizon: 'cranes',
    shoulderA: '#122c3e', shoulderB: '#18394e', roadA: '#25323c', roadB: '#2f404c',
    curb: '#4c6678', curbHi: '#7da2ba', stripe: 'rgba(122, 208, 240, 0.26)',
    accent: '#62b2d8', prop: 'water', weather: 'mist', moonColor: '#e6f6ff',
  },
  tundra: {
    skyTop: '#0a1c2e', skyMid: '#183550', skyBot: '#335d78', glow: 'rgba(141, 226, 255, 0.28)',
    mesa: '#132b40', mesaRim: 'rgba(170, 236, 255, 0.44)', horizon: 'peaks',
    shoulderA: '#3a5468', shoulderB: '#4a697f', roadA: '#2b4052', roadB: '#385266',
    curb: '#7fa4bc', curbHi: '#c8ecff', stripe: 'rgba(168, 234, 255, 0.28)',
    accent: '#8de2ff', prop: 'snow', weather: 'snow', moonColor: '#eefaff',
  },
  industrial: {
    skyTop: '#161110', skyMid: '#2a1f1c', skyBot: '#4a3228', glow: 'rgba(224, 139, 70, 0.28)',
    mesa: '#1d1614', mesaRim: 'rgba(232, 146, 74, 0.38)', horizon: 'stacks',
    shoulderA: '#2d2522', shoulderB: '#3a2e28', roadA: '#312b29', roadB: '#3c3430',
    curb: '#69564c', curbHi: '#9e8474', stripe: 'rgba(244, 168, 72, 0.28)',
    accent: '#e08b46', prop: 'grates', weather: 'embers', moonColor: '#ffd8a0',
  },
  canyon: {
    skyTop: '#1c0f0e', skyMid: '#371e1a', skyBot: '#5c3124', glow: 'rgba(239, 110, 72, 0.28)',
    mesa: '#271412', mesaRim: 'rgba(248, 134, 88, 0.40)', horizon: 'mesas',
    shoulderA: '#44281e', shoulderB: '#563426', roadA: '#382520', roadB: '#462e26',
    curb: '#7a4b3c', curbHi: '#ad725c', stripe: 'rgba(245, 162, 92, 0.26)',
    accent: '#ef6e48', prop: 'rocks', weather: 'mist', moonColor: '#ffd2a8',
  },
  shadow_factory: {
    skyTop: '#0d0b18', skyMid: '#1a162c', skyBot: '#30254a', glow: 'rgba(168, 125, 255, 0.28)',
    mesa: '#120f20', mesaRim: 'rgba(178, 138, 255, 0.42)', horizon: 'stacks',
    shoulderA: '#1d192b', shoulderB: '#262038', roadA: '#232032', roadB: '#2d2940',
    curb: '#544a72', curbHi: '#8a7ab4', stripe: 'rgba(176, 138, 255, 0.28)',
    accent: '#a87dff', prop: 'conduits', weather: 'mist', moonColor: '#e2d4ff',
  },
  scorched: {
    skyTop: '#1c0a08', skyMid: '#3a150f', skyBot: '#662416', glow: 'rgba(255, 93, 46, 0.34)',
    mesa: '#220b08', mesaRim: 'rgba(255, 116, 62, 0.48)', horizon: 'crags',
    shoulderA: '#3a1a12', shoulderB: '#4c2216', roadA: '#321c16', roadB: '#3f221a',
    curb: '#6e3626', curbHi: '#b45a3a', stripe: 'rgba(255, 112, 54, 0.30)',
    accent: '#ff5d2e', prop: 'lava', weather: 'embers', moonColor: '#ff9468',
  },
  storm_tower: {
    skyTop: '#081224', skyMid: '#12223d', skyBot: '#243a5e', glow: 'rgba(255, 225, 79, 0.26)',
    mesa: '#0d182b', mesaRim: 'rgba(255, 228, 96, 0.44)', horizon: 'spires',
    shoulderA: '#1a2334', shoulderB: '#222e44', roadA: '#20293a', roadB: '#2a364c',
    curb: '#4c5c78', curbHi: '#8aa2c8', stripe: 'rgba(255, 226, 84, 0.30)',
    accent: '#ffe14f', prop: 'conduits', weather: 'rain', moonColor: '#fff4b2',
  },
  frost_citadel: {
    skyTop: '#081628', skyMid: '#122b46', skyBot: '#254f70', glow: 'rgba(99, 216, 255, 0.32)',
    mesa: '#0d2136', mesaRim: 'rgba(130, 232, 255, 0.48)', horizon: 'fortress',
    shoulderA: '#233b50', shoulderB: '#2e4e68', roadA: '#22384c', roadB: '#2d4962',
    curb: '#6392b4', curbHi: '#b2e6ff', stripe: 'rgba(116, 224, 255, 0.30)',
    accent: '#63d8ff', prop: 'crystals', weather: 'snow', moonColor: '#dcf8ff',
  },
  chaos_front: {
    skyTop: '#16091e', skyMid: '#2a1338', skyBot: '#4c205e', glow: 'rgba(224, 92, 255, 0.32)',
    mesa: '#1c0c26', mesaRim: 'rgba(232, 114, 255, 0.46)', horizon: 'obelisks',
    shoulderA: '#2a1532', shoulderB: '#371c42', roadA: '#2c1934', roadB: '#382144',
    curb: '#683b7a', curbHi: '#b674d4', stripe: 'rgba(226, 108, 255, 0.30)',
    accent: '#e05cff', prop: 'rifts', weather: 'spores', moonColor: '#f2b8ff',
  },
  polar_zone: {
    skyTop: '#061222', skyMid: '#0e243e', skyBot: '#1d4662', glow: 'rgba(117, 232, 255, 0.34)',
    mesa: '#0a1c30', mesaRim: 'rgba(138, 240, 255, 0.50)', horizon: 'peaks',
    shoulderA: '#1d3448', shoulderB: '#28465e', roadA: '#1d3042', roadB: '#274156',
    curb: '#5c8aa6', curbHi: '#a8e8ff', stripe: 'rgba(128, 236, 255, 0.30)',
    accent: '#75e8ff', prop: 'snow', weather: 'aurora', moonColor: '#d8faff',
  },
  magma_abyss: {
    skyTop: '#220806', skyMid: '#40120c', skyBot: '#702214', glow: 'rgba(255, 110, 38, 0.38)',
    mesa: '#260906', mesaRim: 'rgba(255, 134, 62, 0.52)', horizon: 'crags',
    shoulderA: '#5c1e0e', shoulderB: '#842d12', roadA: '#2e1816', roadB: '#3b1e1a',
    curb: '#783622', curbHi: '#d46834', stripe: 'rgba(255, 130, 52, 0.34)',
    accent: '#ff6e26', prop: 'lava_river', weather: 'embers', moonColor: '#ff8a4c',
  },
  mech_graveyard: {
    skyTop: '#10151b', skyMid: '#1e262e', skyBot: '#34404a', glow: 'rgba(185, 200, 214, 0.24)',
    mesa: '#151c22', mesaRim: 'rgba(194, 212, 228, 0.36)', horizon: 'cranes',
    shoulderA: '#232930', shoulderB: '#2d353e', roadA: '#2a3139', roadB: '#353e47',
    curb: '#5d6b78', curbHi: '#9eb0c0', stripe: 'rgba(202, 216, 230, 0.24)',
    accent: '#b9c8d6', prop: 'grates', weather: 'mist', moonColor: '#e4eef6',
  },
  plague_city: {
    skyTop: '#0a180e', skyMid: '#142c1a', skyBot: '#254a2c', glow: 'rgba(126, 224, 88, 0.28)',
    mesa: '#0e2013', mesaRim: 'rgba(136, 234, 98, 0.42)', horizon: 'fortress',
    shoulderA: '#1b2c1e', shoulderB: '#243a26', roadA: '#213024', roadB: '#2b3e2e',
    curb: '#48684c', curbHi: '#7eb878', stripe: 'rgba(132, 228, 92, 0.28)',
    accent: '#7ee058', prop: 'toxic', weather: 'spores', moonColor: '#d6ffb8',
  },
  void_rift: {
    skyTop: '#0e061b', skyMid: '#1d0d36', skyBot: '#361a5e', glow: 'rgba(192, 107, 255, 0.34)',
    mesa: '#140826', mesaRim: 'rgba(204, 128, 255, 0.50)', horizon: 'obelisks',
    shoulderA: '#1c0f30', shoulderB: '#261442', roadA: '#241638', roadB: '#301d4a',
    curb: '#5c3c86', curbHi: '#aa7ef0', stripe: 'rgba(198, 122, 255, 0.32)',
    accent: '#c06bff', prop: 'rifts', weather: 'spores', moonColor: '#e0b8ff',
  },
  dark_abbey: {
    skyTop: '#120c18', skyMid: '#24172b', skyBot: '#422645', glow: 'rgba(216, 118, 156, 0.28)',
    mesa: '#180f1f', mesaRim: 'rgba(226, 134, 172, 0.40)', horizon: 'spires',
    shoulderA: '#231a28', shoulderB: '#2f2336', roadA: '#2b2232', roadB: '#382c42',
    curb: '#624b6c', curbHi: '#a682b2', stripe: 'rgba(222, 132, 168, 0.26)',
    accent: '#d8769c', prop: 'cobble', weather: 'mist', moonColor: '#ffd4e6',
  },
  sky_cliff: {
    skyTop: '#0b1b30', skyMid: '#163556', skyBot: '#2f5f88', glow: 'rgba(114, 212, 255, 0.32)',
    mesa: '#122944', mesaRim: 'rgba(142, 224, 255, 0.46)', horizon: 'peaks',
    shoulderA: '#1c3a56', shoulderB: '#284f72', roadA: '#26384c', roadB: '#314760',
    curb: '#6d8aa6', curbHi: '#b4d8f4', stripe: 'rgba(130, 218, 255, 0.28)',
    accent: '#72d4ff', prop: 'clouds', weather: 'mist', moonColor: '#eef8ff',
  },
  iron_throne: {
    skyTop: '#121116', skyMid: '#23212a', skyBot: '#3d3944', glow: 'rgba(242, 184, 87, 0.28)',
    mesa: '#19181f', mesaRim: 'rgba(248, 196, 102, 0.42)', horizon: 'fortress',
    shoulderA: '#24222a', shoulderB: '#2f2d38', roadA: '#2e2c36', roadB: '#3a3744',
    curb: '#6d645c', curbHi: '#c8a66c', stripe: 'rgba(244, 190, 96, 0.30)',
    accent: '#f2b857', prop: 'runes', weather: 'embers', moonColor: '#ffe4a6',
  },
  doomsday: {
    skyTop: '#240606', skyMid: '#480e0e', skyBot: '#7c1a16', glow: 'rgba(255, 72, 56, 0.40)',
    mesa: '#2a0808', mesaRim: 'rgba(255, 96, 74, 0.56)', horizon: 'crags',
    shoulderA: '#541210', shoulderB: '#741c16', roadA: '#351616', roadB: '#461c1c',
    curb: '#7c2e28', curbHi: '#d85c4a', stripe: 'rgba(255, 92, 72, 0.34)',
    accent: '#ff4838', prop: 'lava_river', weather: 'embers', moonColor: '#ff5e4c',
  },
  ruined_temple: {
    skyTop: '#140a1d', skyMid: '#271538', skyBot: '#4a2a5c', glow: 'rgba(255, 207, 84, 0.34)',
    mesa: '#1b0f26', mesaRim: 'rgba(255, 214, 104, 0.48)', horizon: 'temple',
    shoulderA: '#261832', shoulderB: '#332142', roadA: '#2e203a', roadB: '#3c2a4c',
    curb: '#7b6248', curbHi: '#e6c274', stripe: 'rgba(255, 210, 96, 0.32)',
    accent: '#ffcf54', prop: 'runes', weather: 'aurora', moonColor: '#ffe078',
  },
});

const CHAPTER_BY_BIOME = Object.freeze(
  Object.fromEntries(CHAPTERS.map((ch) => [ch.biome, ch]))
);

function resolveTheme(state) {
  if (state && typeof state.biome === 'string' && BIOME_THEMES[state.biome]) {
    return BIOME_THEMES[state.biome];
  }
  const stageRef = state?.stageNum ?? state?.stageNumber ?? state?.stageId ?? state?.expedition;
  if (stageRef != null) {
    const ch = getChapterForStage(stageRef);
    if (ch && BIOME_THEMES[ch.biome]) return BIOME_THEMES[ch.biome];
  }
  if (state?.chapter && CHAPTERS[state.chapter - 1]) {
    const ch = CHAPTERS[state.chapter - 1];
    if (BIOME_THEMES[ch.biome]) return BIOME_THEMES[ch.biome];
  }
  return BIOME_THEMES.wasteland;
}

export function getBiomeTheme(biomeOrStage) {
  if (typeof biomeOrStage === 'string' && BIOME_THEMES[biomeOrStage]) return BIOME_THEMES[biomeOrStage];
  const ch = CHAPTER_BY_BIOME[biomeOrStage] || getChapterForStage(biomeOrStage || 1);
  return BIOME_THEMES[ch?.biome] || BIOME_THEMES.wasteland;
}

function isRichCtx(ctx) {
  return Boolean(
    ctx
    && typeof ctx.beginPath === 'function'
    && typeof ctx.arc === 'function'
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

function fenceRatio(state) {
  const fence = state && state.fence;
  const max = fence && fence.maxHp;
  const hp = fence && fence.hp;
  if (!Number.isFinite(max) || max <= 0 || !Number.isFinite(hp)) return 1;
  if (hp <= 0) return 0;
  if (hp >= max) return 1;
  return hp / max;
}

function hasLiveBoss(state) {
  if (!state) return false;
  if (state.director && state.director.hasBoss === true) return true;
  if (state.wave && state.wave.bossSpawned === true) {
    const enemies = state.enemies;
    if (!Array.isArray(enemies) || enemies.some((e) => e && !e.dead && (e.isBoss || String(e.kind || '').startsWith('boss')))) {
      return true;
    }
  }
  if (Array.isArray(state.enemies)) {
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (e && !e.dead && (e.isBoss || e.kind === 'boss' || String(e.kind || '').startsWith('boss_'))) return true;
    }
  }
  return false;
}

function wallImmunityCount(state) {
  const fromFence = state?.fence?.immunityHits;
  if (Number.isFinite(fromFence) && fromFence > 0) return Math.floor(fromFence);
  const legacy = state?.wallImmunity;
  if (Number.isFinite(legacy) && legacy > 0) return Math.floor(legacy);
  return 0;
}

function unlockedWallSkillSet(state) {
  const raw = state?.metaStats?.unlockedWallSkills || state?.metaStats?.wallSkills;
  if (Array.isArray(raw)) return new Set(raw);
  return new Set();
}

function heroUpgrades(state) {
  if (state?.upgrades && typeof state.upgrades === 'object') return state.upgrades;
  const slots = state?.slots;
  if (!Array.isArray(slots)) return {};
  for (const s of slots) {
    if (s?.unit && (s.unit.kind === 'hero' || s.unit.type === 'hero')) {
      return s.unit.upgrades || {};
    }
  }
  return {};
}

// =========================================================================
// SKY, BIOME HORIZON SILHOUETTE & WEATHER (y = 0 .. 66)
// =========================================================================
function drawHorizonSilhouette(ctx, kind, fill, rim) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, 66);
  if (kind === 'peaks') {
    ctx.lineTo(0, 48);
    ctx.lineTo(36, 24);
    ctx.lineTo(74, 46);
    ctx.lineTo(118, 20);
    ctx.lineTo(166, 48);
    ctx.lineTo(212, 26);
    ctx.lineTo(256, 44);
    ctx.lineTo(304, 18);
    ctx.lineTo(344, 42);
    ctx.lineTo(360, 36);
  } else if (kind === 'cranes') {
    ctx.lineTo(0, 46);
    ctx.lineTo(32, 46);
    ctx.lineTo(32, 24);
    ctx.lineTo(66, 18);
    ctx.lineTo(66, 22);
    ctx.lineTo(40, 28);
    ctx.lineTo(40, 46);
    ctx.lineTo(106, 46);
    ctx.lineTo(106, 36);
    ctx.lineTo(154, 36);
    ctx.lineTo(154, 46);
    ctx.lineTo(222, 46);
    ctx.lineTo(222, 22);
    ctx.lineTo(258, 17);
    ctx.lineTo(258, 21);
    ctx.lineTo(232, 27);
    ctx.lineTo(232, 46);
    ctx.lineTo(308, 46);
    ctx.lineTo(308, 34);
    ctx.lineTo(348, 34);
    ctx.lineTo(348, 46);
    ctx.lineTo(360, 46);
  } else if (kind === 'stacks') {
    ctx.lineTo(0, 46);
    ctx.lineTo(24, 46);
    ctx.lineTo(24, 22);
    ctx.lineTo(36, 22);
    ctx.lineTo(36, 42);
    ctx.lineTo(54, 42);
    ctx.lineTo(54, 18);
    ctx.lineTo(66, 18);
    ctx.lineTo(66, 46);
    ctx.lineTo(124, 46);
    ctx.lineTo(138, 34);
    ctx.lineTo(164, 34);
    ctx.lineTo(174, 46);
    ctx.lineTo(238, 46);
    ctx.lineTo(238, 20);
    ctx.lineTo(250, 20);
    ctx.lineTo(250, 40);
    ctx.lineTo(286, 40);
    ctx.lineTo(286, 26);
    ctx.lineTo(300, 26);
    ctx.lineTo(300, 46);
    ctx.lineTo(360, 46);
  } else if (kind === 'spires') {
    ctx.lineTo(0, 48);
    ctx.lineTo(28, 44);
    ctx.lineTo(42, 16);
    ctx.lineTo(56, 44);
    ctx.lineTo(106, 46);
    ctx.lineTo(124, 24);
    ctx.lineTo(142, 46);
    ctx.lineTo(188, 42);
    ctx.lineTo(204, 14);
    ctx.lineTo(220, 42);
    ctx.lineTo(278, 46);
    ctx.lineTo(298, 20);
    ctx.lineTo(318, 46);
    ctx.lineTo(360, 44);
  } else if (kind === 'fortress') {
    ctx.lineTo(0, 44);
    for (let x = 0; x < 360; x += 45) {
      ctx.lineTo(x + 8, 44);
      ctx.lineTo(x + 8, 32);
      ctx.lineTo(x + 22, 32);
      ctx.lineTo(x + 22, 38);
      ctx.lineTo(x + 34, 38);
      ctx.lineTo(x + 34, 28);
      ctx.lineTo(x + 45, 28);
      ctx.lineTo(x + 45, 44);
    }
  } else if (kind === 'obelisks') {
    ctx.lineTo(0, 48);
    ctx.lineTo(30, 48);
    ctx.lineTo(38, 16);
    ctx.lineTo(48, 48);
    ctx.lineTo(116, 44);
    ctx.lineTo(126, 20);
    ctx.lineTo(138, 44);
    ctx.lineTo(214, 48);
    ctx.lineTo(226, 14);
    ctx.lineTo(238, 48);
    ctx.lineTo(304, 44);
    ctx.lineTo(316, 22);
    ctx.lineTo(328, 44);
    ctx.lineTo(360, 48);
  } else if (kind === 'crags') {
    ctx.lineTo(0, 42);
    ctx.lineTo(26, 24);
    ctx.lineTo(52, 44);
    ctx.lineTo(84, 26);
    ctx.lineTo(110, 40);
    ctx.lineTo(156, 28);
    ctx.lineTo(188, 46);
    ctx.lineTo(232, 22);
    ctx.lineTo(268, 42);
    ctx.lineTo(312, 20);
    ctx.lineTo(342, 40);
    ctx.lineTo(360, 34);
  } else if (kind === 'temple') {
    ctx.lineTo(0, 46);
    ctx.lineTo(42, 46);
    ctx.lineTo(42, 28);
    ctx.lineTo(54, 28);
    ctx.lineTo(54, 46);
    ctx.lineTo(120, 46);
    ctx.lineTo(136, 24);
    ctx.lineTo(180, 14);
    ctx.lineTo(224, 24);
    ctx.lineTo(240, 46);
    ctx.lineTo(306, 46);
    ctx.lineTo(306, 28);
    ctx.lineTo(318, 28);
    ctx.lineTo(318, 46);
    ctx.lineTo(360, 46);
  } else {
    // mesas (default wasteland / canyon)
    ctx.lineTo(0, 44);
    ctx.lineTo(24, 34);
    ctx.lineTo(48, 42);
    ctx.lineTo(66, 30);
    ctx.lineTo(84, 30);
    ctx.lineTo(94, 46);
    ctx.lineTo(132, 40);
    ctx.lineTo(154, 46);
    ctx.lineTo(192, 36);
    ctx.lineTo(222, 44);
    ctx.lineTo(254, 32);
    ctx.lineTo(278, 32);
    ctx.lineTo(294, 45);
    ctx.lineTo(324, 35);
    ctx.lineTo(360, 42);
  }
  ctx.lineTo(360, 66);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function drawSkyAndHorizon(ctx, theme, time, reduced, hasBoss) {
  const skyGrad = ctx.createLinearGradient(0, 0, 0, 68);
  if (hasBoss) {
    skyGrad.addColorStop(0, '#180710');
    skyGrad.addColorStop(0.55, '#421220');
    skyGrad.addColorStop(1, '#782428');
  } else {
    skyGrad.addColorStop(0, theme.skyTop);
    skyGrad.addColorStop(0.55, theme.skyMid);
    skyGrad.addColorStop(1, theme.skyBot);
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, W, 68);

  // Horizon atmospheric glow
  const glowGrad = ctx.createRadialGradient(W * 0.5, 58, 12, W * 0.5, 58, 210);
  if (hasBoss) {
    glowGrad.addColorStop(0, 'rgba(255, 86, 56, 0.36)');
    glowGrad.addColorStop(1, 'rgba(255, 60, 40, 0)');
  } else {
    glowGrad.addColorStop(0, theme.glow);
    glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  }
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, W, 68);

  // Polar / Temple Aurora ribbon
  if (!hasBoss && theme.weather === 'aurora') {
    ctx.save();
    const wave = reduced ? 0 : Math.sin(time * 1.4) * 5;
    const aurGrad = ctx.createLinearGradient(40, 12, 320, 32);
    aurGrad.addColorStop(0, 'rgba(80, 238, 255, 0)');
    aurGrad.addColorStop(0.35, 'rgba(98, 244, 210, 0.24)');
    aurGrad.addColorStop(0.65, 'rgba(176, 134, 255, 0.22)');
    aurGrad.addColorStop(1, 'rgba(80, 238, 255, 0)');
    ctx.strokeStyle = aurGrad;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(28, 24 + wave);
    ctx.bezierCurveTo(120, 8 - wave, 220, 36 + wave, 336, 16 - wave);
    ctx.stroke();
    ctx.restore();
  }

  // Twinkling stars
  for (let i = 0; i < STARS.length; i++) {
    const [sx, sy, sr, gold] = STARS[i];
    const tw = reduced ? 0.85 : 0.45 + 0.55 * Math.sin(time * 1.8 + i * 1.7);
    ctx.save();
    ctx.globalAlpha = tw * (hasBoss ? 0.55 : 0.9);
    ctx.fillStyle = gold ? '#ffe39a' : '#d8f1ff';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Crescent / Eclipse / Blood Moon
  const mx = 296;
  const my = 20;
  const moonGlow = ctx.createRadialGradient(mx, my, 4, mx, my, 32);
  if (hasBoss) {
    moonGlow.addColorStop(0, 'rgba(255, 110, 82, 0.46)');
    moonGlow.addColorStop(1, 'rgba(255, 70, 50, 0)');
  } else {
    moonGlow.addColorStop(0, theme.glow);
    moonGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  }
  ctx.fillStyle = moonGlow;
  ctx.beginPath();
  ctx.arc(mx, my, 32, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = hasBoss ? '#ff7662' : (theme.moonColor || '#fff0c4');
  ctx.beginPath();
  ctx.arc(mx, my, 9.5, 0.35 * Math.PI, 1.65 * Math.PI, false);
  ctx.quadraticCurveTo(mx - 3.2, my, mx + Math.cos(0.35 * Math.PI) * 9.5, my + Math.sin(0.35 * Math.PI) * 9.5);
  ctx.closePath();
  ctx.fill();

  // Biome-specific horizon silhouette
  drawHorizonSilhouette(
    ctx,
    theme.horizon,
    hasBoss ? '#2c0d16' : theme.mesa,
    hasBoss ? 'rgba(255, 118, 96, 0.38)' : theme.mesaRim
  );

  // Entry Overpass Lip
  const lipGrad = ctx.createLinearGradient(0, 50, 0, 68);
  lipGrad.addColorStop(0, hasBoss ? '#4d2228' : theme.curb);
  lipGrad.addColorStop(0.45, hasBoss ? '#311418' : theme.roadA);
  lipGrad.addColorStop(1, '#121a1e');
  ctx.fillStyle = lipGrad;
  ctx.fillRect(0, 52, W, 14);

  ctx.fillStyle = hasBoss ? '#99484e' : theme.curbHi;
  ctx.fillRect(0, 52, W, 2);
  ctx.strokeStyle = '#0d1418';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, 65.5);
  ctx.lineTo(W, 65.5);
  ctx.stroke();
  for (let px = 18; px < W; px += 36) {
    ctx.fillStyle = '#1b262c';
    ctx.fillRect(px, 46, 5, 8);
    ctx.fillStyle = theme.curbHi;
    ctx.fillRect(px + 1, 46, 3, 2);
  }

  // Drifting stylized atmospheric mist wisps
  ctx.save();
  ctx.globalAlpha = hasBoss ? 0.16 : 0.12;
  ctx.fillStyle = hasBoss ? '#ff8b78' : theme.accent;
  const drift = reduced ? 0 : (time * 9) % (W + 80);
  for (let i = 0; i < 4; i++) {
    const mxp = ((i * 105 + drift) % (W + 80)) - 40;
    const myp = 20 + (i % 2) * 14;
    ctx.beginPath();
    ctx.ellipse(mxp, myp, 26, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// =========================================================================
// BIOME-THEMED BATTLEFIELD HIGHWAY (y = 65 .. 500)
// =========================================================================
function drawBiomeProps(ctx, theme, fieldTop, fieldBot, time, reduced) {
  const prop = theme.prop;
  if (prop === 'lava_river' || prop === 'lava') {
    // Glowing molten magma channels along outer shoulders
    const pulse = reduced ? 0.85 : 0.72 + 0.28 * Math.sin(time * 3.8);
    ctx.save();
    for (const sx of [0, W - 24]) {
      const lg = ctx.createLinearGradient(sx, fieldTop, sx + 24, fieldBot);
      lg.addColorStop(0, `rgba(255, 112, 32, ${(0.55 * pulse).toFixed(3)})`);
      lg.addColorStop(0.5, `rgba(255, 188, 56, ${(0.65 * pulse).toFixed(3)})`);
      lg.addColorStop(1, `rgba(220, 48, 22, ${(0.55 * pulse).toFixed(3)})`);
      ctx.fillStyle = lg;
      ctx.fillRect(sx + 3, fieldTop + 4, 16, fieldBot - fieldTop - 8);
    }
    // Subtle magma veins across road cracks
    ctx.strokeStyle = `rgba(255, 128, 44, ${(0.35 * pulse).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    for (const poly of CRACKS) {
      ctx.beginPath();
      ctx.moveTo(poly[0][0], poly[0][1]);
      for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (prop === 'water') {
    // Animated dock water ripples on outer flanks
    ctx.save();
    ctx.strokeStyle = 'rgba(130, 214, 248, 0.34)';
    ctx.lineWidth = 1.4;
    const shift = reduced ? 0 : (time * 18) % 34;
    for (let y = fieldTop + 14; y < fieldBot - 12; y += 34) {
      const wy = y + shift * 0.5;
      if (wy > fieldBot - 8) continue;
      for (const sx of [5, W - 21]) {
        ctx.beginPath();
        ctx.moveTo(sx, wy);
        ctx.quadraticCurveTo(sx + 8, wy - 3, sx + 16, wy);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  if (prop === 'snow' || prop === 'crystals') {
    // Snowdrifts & faceted ice crystals on shoulders
    ctx.save();
    for (let i = 0; i < SCRUBS.length; i++) {
      const [gx, gy, sc] = SCRUBS[i];
      ctx.fillStyle = prop === 'crystals' ? '#7ce8ff' : '#d2f0ff';
      ctx.strokeStyle = '#1d3c52';
      ctx.lineWidth = 1.3;
      if (prop === 'crystals') {
        ctx.beginPath();
        ctx.moveTo(gx, gy - 11 * sc);
        ctx.lineTo(gx + 5 * sc, gy);
        ctx.lineTo(gx - 5 * sc, gy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.ellipse(gx, gy, 7 * sc, 3.8 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  if (prop === 'conduits' || prop === 'runes' || prop === 'rifts') {
    // Glowing tech conduits / temple runes / void rifts along road margins
    const pulse = reduced ? 0.8 : 0.55 + 0.45 * Math.sin(time * 3.4);
    ctx.save();
    ctx.strokeStyle = theme.accent;
    ctx.globalAlpha = 0.24 * pulse;
    ctx.lineWidth = 1.6;
    for (const lx of [42, W - 42]) {
      ctx.beginPath();
      ctx.moveTo(lx, fieldTop + 12);
      ctx.lineTo(lx, fieldBot - 16);
      ctx.stroke();
      for (let y = fieldTop + 40; y < fieldBot - 24; y += 64) {
        ctx.beginPath();
        ctx.arc(lx, y, 3.2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  if (prop === 'toxic') {
    // Bubbling biohazard pools on shoulders
    ctx.save();
    for (let i = 0; i < SCRUBS.length; i += 2) {
      const [gx, gy, sc] = SCRUBS[i];
      ctx.fillStyle = 'rgba(126, 224, 88, 0.34)';
      ctx.beginPath();
      ctx.ellipse(gx, gy, 7 * sc, 4 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (prop === 'clouds') {
    // High-altitude drifting clouds along cliffside shoulders
    ctx.save();
    ctx.fillStyle = 'rgba(206, 236, 255, 0.24)';
    const drift = reduced ? 0 : (time * 14) % 80;
    for (let y = fieldTop + 20; y < fieldBot - 20; y += 80) {
      const cy = y + drift * 0.4;
      ctx.beginPath();
      ctx.ellipse(10, cy, 14, 9, 0, 0, Math.PI * 2);
      ctx.ellipse(W - 10, cy + 28, 14, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (prop === 'grates' || prop === 'cobble' || prop === 'rocks') {
    ctx.save();
    ctx.fillStyle = prop === 'rocks' ? '#6e4030' : '#3a424c';
    ctx.strokeStyle = '#12181e';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < SCRUBS.length; i++) {
      const [gx, gy, sc] = SCRUBS[i];
      if (prop === 'rocks') {
        ctx.beginPath();
        ctx.ellipse(gx, gy, 6 * sc, 4 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillRect(gx - 5, gy - 4, 10, 8);
        ctx.strokeRect(gx - 5, gy - 4, 10, 8);
      }
    }
    ctx.restore();
    return;
  }

  // Default wasteland grass tufts
  for (let i = 0; i < SCRUBS.length; i++) {
    const [gx, gy, sc] = SCRUBS[i];
    const sway = reduced ? 0 : Math.sin(time * 2.1 + i * 1.4) * 2.0;
    ctx.save();
    ctx.strokeStyle = '#131d19';
    ctx.lineWidth = 3.2 * sc;
    ctx.lineCap = 'round';
    for (const [dx, h] of [[-4, 8], [0, 11], [4, 7]]) {
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.quadraticCurveTo(gx + dx * 0.6 + sway * 0.5, gy - h * 0.55, gx + dx + sway, gy - h * sc);
      ctx.stroke();
    }
    ctx.strokeStyle = '#538a5e';
    ctx.lineWidth = 1.8 * sc;
    for (const [dx, h] of [[-4, 8], [0, 11], [4, 7]]) {
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.quadraticCurveTo(gx + dx * 0.6 + sway * 0.5, gy - h * 0.55, gx + dx + sway, gy - h * sc);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawBiomeWeather(ctx, theme, fieldTop, fieldBot, time, reduced) {
  if (reduced) return;
  const w = theme.weather;
  if (w === 'snow') {
    ctx.save();
    ctx.fillStyle = 'rgba(232, 248, 255, 0.55)';
    for (let i = 0; i < 16; i++) {
      const fx = ((i * 53 + time * (16 + (i % 4) * 6)) % W);
      const fy = fieldTop + ((i * 71 + time * (26 + (i % 3) * 10)) % (fieldBot - fieldTop));
      ctx.beginPath();
      ctx.arc(fx, fy, 1.2 + (i % 2) * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (w === 'embers' || w === 'spores') {
    ctx.save();
    ctx.fillStyle = w === 'embers' ? 'rgba(255, 134, 48, 0.62)' : theme.accent;
    ctx.globalAlpha = w === 'embers' ? 0.65 : 0.42;
    for (let i = 0; i < 12; i++) {
      const fx = ((i * 67 + Math.sin(time * 1.8 + i) * 16 + W) % W);
      const fy = fieldBot - ((i * 49 + time * (22 + (i % 3) * 8)) % (fieldBot - fieldTop));
      ctx.beginPath();
      ctx.arc(fx, fy, 1.3 + (i % 2) * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (w === 'rain') {
    ctx.save();
    ctx.strokeStyle = 'rgba(176, 214, 255, 0.28)';
    ctx.lineWidth = 1.0;
    for (let i = 0; i < 14; i++) {
      const rx = ((i * 61 + time * 45) % W);
      const ry = fieldTop + ((i * 83 + time * 190) % (fieldBot - fieldTop));
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 3, ry + 11);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawHighwayField(ctx, theme, time, reduced, hasBoss) {
  const fieldTop = 65;
  const fieldBot = FENCE_Y - 12; // 500
  const fieldH = fieldBot - fieldTop;

  // Shoulders
  const shoulderGrad = ctx.createLinearGradient(0, fieldTop, 0, fieldBot);
  shoulderGrad.addColorStop(0, hasBoss ? '#312122' : theme.shoulderA);
  shoulderGrad.addColorStop(0.55, hasBoss ? '#3a2624' : theme.shoulderB);
  shoulderGrad.addColorStop(1, hasBoss ? '#2c1c1a' : theme.shoulderA);
  ctx.fillStyle = shoulderGrad;
  ctx.fillRect(0, fieldTop, W, fieldH);

  // Main Battlefield Highway (x = 26..334)
  const roadLeft = 26;
  const roadW = W - roadLeft * 2;
  const roadGrad = ctx.createLinearGradient(0, fieldTop, 0, fieldBot);
  roadGrad.addColorStop(0, hasBoss ? '#2c2228' : theme.roadA);
  roadGrad.addColorStop(0.45, hasBoss ? '#34272d' : theme.roadB);
  roadGrad.addColorStop(0.88, hasBoss ? '#2e2226' : theme.roadA);
  roadGrad.addColorStop(1, '#1a2228');
  ctx.fillStyle = roadGrad;
  ctx.fillRect(roadLeft, fieldTop, roadW, fieldH);

  // Subtle center lighting crown on road
  const crownGrad = ctx.createLinearGradient(roadLeft, 0, roadLeft + roadW, 0);
  crownGrad.addColorStop(0, 'rgba(8, 14, 18, 0.34)');
  crownGrad.addColorStop(0.22, 'rgba(130, 175, 185, 0.05)');
  crownGrad.addColorStop(0.5, 'rgba(200, 228, 236, 0.10)');
  crownGrad.addColorStop(0.78, 'rgba(130, 175, 185, 0.05)');
  crownGrad.addColorStop(1, 'rgba(8, 14, 18, 0.34)');
  ctx.fillStyle = crownGrad;
  ctx.fillRect(roadLeft, fieldTop, roadW, fieldH);

  // Concrete / Stone / Metal road curbs
  for (const cx of [roadLeft - 5, roadLeft + roadW - 1]) {
    ctx.fillStyle = theme.curb;
    ctx.fillRect(cx, fieldTop, 6, fieldH);
    ctx.fillStyle = theme.curbHi;
    ctx.fillRect(cx + 1, fieldTop, 2, fieldH);
    ctx.strokeStyle = '#121a1e';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(cx, fieldTop, 6, fieldH);
    ctx.fillStyle = '#1b262b';
    for (let jy = fieldTop + 26; jy < fieldBot - 10; jy += 44) {
      ctx.fillRect(cx, jy, 6, 2);
    }
  }

  // Painted edge & center dashed lane markings
  ctx.save();
  ctx.fillStyle = hasBoss ? 'rgba(235, 142, 92, 0.24)' : theme.stripe;
  ctx.fillRect(roadLeft + 10, fieldTop + 4, 3, fieldH - 12);
  ctx.fillRect(roadLeft + roadW - 13, fieldTop + 4, 3, fieldH - 12);
  for (let dy = fieldTop + 18; dy < fieldBot - 36; dy += 44) {
    rRect(ctx, W / 2 - 2.5, dy, 5, 22, 2);
    ctx.fill();
  }
  ctx.restore();

  // Tire skid marks
  ctx.save();
  ctx.strokeStyle = 'rgba(14, 20, 24, 0.24)';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  for (const [x1, y1, x2, y2] of SKID_MARKS) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();

  // Scorch marks & asphalt cracks
  for (const [sx, sy, rx, ry] of SCORCH_MARKS) {
    const sg = ctx.createRadialGradient(sx, sy, 1, sx, sy, rx);
    sg.addColorStop(0, 'rgba(14, 16, 18, 0.30)');
    sg.addColorStop(1, 'rgba(14, 16, 18, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.strokeStyle = 'rgba(15, 22, 26, 0.42)';
  ctx.lineWidth = 1.4;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const poly of CRACKS) {
    ctx.beginPath();
    ctx.moveTo(poly[0][0], poly[0][1]);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
    ctx.stroke();
  }
  ctx.restore();

  // Pebbles along road edges
  for (const [px, py, rx, ry] of PEBBLES) {
    ctx.fillStyle = '#182226';
    ctx.beginPath();
    ctx.ellipse(px, py + 1, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = theme.curb;
    ctx.beginPath();
    ctx.ellipse(px, py, rx * 0.85, ry * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Biome-specific ground props & ambient particles
  drawBiomeProps(ctx, theme, fieldTop, fieldBot, time, reduced);
  drawBiomeWeather(ctx, theme, fieldTop, fieldBot, time, reduced);

  // Kill-zone warning chevrons ahead of wall
  const dangerY = FENCE_Y - 22;
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = '#f8d260';
  for (let hx = 34; hx < W - 38; hx += 22) {
    ctx.beginPath();
    ctx.moveTo(hx, dangerY);
    ctx.lineTo(hx + 11, dangerY);
    ctx.lineTo(hx + 7, dangerY + 5);
    ctx.lineTo(hx - 4, dangerY + 5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Twin floodlight cones illuminating kill-zone
  const sweep = reduced ? 0 : Math.sin(time * 0.9) * 14;
  const beamTopY = FENCE_Y - 225;
  for (const [lx, dir] of [[86, -1], [274, 1]]) {
    const beamGrad = ctx.createLinearGradient(lx, FENCE_Y - 12, lx, beamTopY);
    beamGrad.addColorStop(0, hasBoss ? 'rgba(255, 204, 134, 0.24)' : 'rgba(255, 236, 168, 0.18)');
    beamGrad.addColorStop(0.45, hasBoss ? 'rgba(255, 166, 106, 0.09)' : 'rgba(250, 228, 152, 0.07)');
    beamGrad.addColorStop(0.85, 'rgba(255, 224, 148, 0.015)');
    beamGrad.addColorStop(1, 'rgba(255, 224, 148, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(lx - 9, FENCE_Y - 12);
    ctx.lineTo(lx + 9, FENCE_Y - 12);
    ctx.lineTo(lx + 76 + sweep * dir, beamTopY);
    ctx.lineTo(lx - 76 + sweep * dir, beamTopY);
    ctx.closePath();
    ctx.fill();
  }

  // Boss crimson tension wash
  if (hasBoss) {
    const pulse = reduced ? 0.14 : 0.11 + 0.05 * Math.sin(time * 2.2);
    const wash = ctx.createLinearGradient(0, fieldTop, 0, fieldBot);
    wash.addColorStop(0, `rgba(210, 44, 58, ${pulse})`);
    wash.addColorStop(1, 'rgba(180, 32, 42, 0.03)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, fieldTop, W, fieldH);
  }
}

// =========================================================================
// ILLUSTRATED ARMORED STEEL BASTION WALL (y = 494 .. 532)
// =========================================================================
function drawFortressWall(ctx, ratio, wallSkills, theme, time, reduced) {
  const wallTop = FENCE_Y - 18; // 494
  const wallH = 38;
  const damaged = ratio <= 0.65;
  const critical = ratio <= 0.35;
  const hasArmor = wallSkills.has('reinforced_armor');
  const hasElecFence = wallSkills.has('electric_fence');
  const hasDeflector = wallSkills.has('deflect_ranged');

  // Ground drop shadow under wall front
  const shGrad = ctx.createLinearGradient(0, wallTop - 10, 0, wallTop + 2);
  shGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  shGrad.addColorStop(1, 'rgba(0, 0, 0, 0.52)');
  ctx.fillStyle = shGrad;
  ctx.fillRect(0, wallTop - 10, W, 12);

  // Main beveled steel wall body
  const bodyGrad = ctx.createLinearGradient(0, wallTop, 0, wallTop + wallH);
  if (critical) {
    bodyGrad.addColorStop(0, '#967c76');
    bodyGrad.addColorStop(0.24, '#6a524d');
    bodyGrad.addColorStop(0.76, '#483532');
    bodyGrad.addColorStop(1, '#261a18');
  } else if (damaged) {
    bodyGrad.addColorStop(0, '#b8c4cc');
    bodyGrad.addColorStop(0.24, '#7d8e98');
    bodyGrad.addColorStop(0.76, '#4f5e68');
    bodyGrad.addColorStop(1, '#28323a');
  } else {
    bodyGrad.addColorStop(0, hasArmor ? '#e6f0f8' : '#dce8f0');
    bodyGrad.addColorStop(0.22, hasArmor ? '#a4baca' : '#9ab0be');
    bodyGrad.addColorStop(0.75, hasArmor ? '#5d7486' : '#5b707e');
    bodyGrad.addColorStop(1, '#2d3b45');
  }
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(0, wallTop, W, wallH);

  // Razor-wire coils OR High-Voltage Electric Fence along top parapet
  ctx.save();
  if (hasElecFence) {
    // High-voltage ceramic insulator posts + crackling electric wire
    const spark = reduced ? 0.8 : 0.6 + 0.4 * Math.sin(time * 24);
    ctx.strokeStyle = `rgba(116, 236, 255, ${(0.82 * spark).toFixed(3)})`;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(8, wallTop - 4);
    for (let wx = 18; wx <= W - 8; wx += 12) {
      const jit = reduced ? 0 : Math.sin(time * 32 + wx) * 1.8;
      ctx.lineTo(wx, wallTop - 4 + jit);
    }
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 242, 134, ${(0.72 * spark).toFixed(3)})`;
    ctx.lineWidth = 1.0;
    ctx.stroke();
    for (let px = 22; px < W - 12; px += 44) {
      ctx.fillStyle = '#365066';
      ctx.fillRect(px - 2, wallTop - 7, 4, 8);
      ctx.fillStyle = '#8ef4ff';
      ctx.beginPath();
      ctx.arc(px, wallTop - 6.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = critical ? '#5a443e' : '#32424c';
    ctx.lineWidth = 1.8;
    for (let wx = 8; wx < W - 4; wx += 14) {
      ctx.beginPath();
      ctx.ellipse(wx, wallTop - 1, 7, 4.2, -0.25, Math.PI, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = critical ? '#a68b80' : '#d2e2ec';
    ctx.lineWidth = 0.9;
    for (let wx = 8; wx < W - 4; wx += 14) {
      ctx.beginPath();
      ctx.ellipse(wx, wallTop - 1.5, 6.2, 3.6, -0.25, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Bright beveled top armor lip
  ctx.fillStyle = critical ? '#c49d90' : '#eef7fc';
  ctx.fillRect(0, wallTop, W, hasArmor ? 4.2 : 3.2);
  ctx.fillStyle = '#12191e';
  ctx.fillRect(0, wallTop + (hasArmor ? 4.2 : 3.2), W, 1.5);

  // Armor panel seams & rivets (biome accent trim if Reinforced Armor unlocked)
  const panelW = 36;
  for (let px = 0; px < W; px += panelW) {
    ctx.fillStyle = '#172128';
    ctx.fillRect(px, wallTop + 4, 2, wallH - 6);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.fillRect(px + 2, wallTop + 5, 1.2, wallH - 8);
    if (hasArmor) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.fillRect(px + 5, wallTop + 7, panelW - 10, 15);
    }
    for (const [rx, ry] of [[px + 6, wallTop + 9], [px + panelW - 6, wallTop + 9], [px + 6, wallTop + 21], [px + panelW - 6, wallTop + 21]]) {
      ctx.fillStyle = '#19232a';
      ctx.beginPath();
      ctx.arc(rx, ry + 0.7, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = critical ? '#a88c82' : '#d8e6ee';
      ctx.beginPath();
      ctx.arc(rx, ry, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Caution diagonal hazard girder
  const bandY = wallTop + 25;
  const bandH = 8;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, bandY, W, bandH);
  ctx.clip();
  ctx.fillStyle = '#1b2226';
  ctx.fillRect(0, bandY, W, bandH);
  ctx.fillStyle = critical ? '#d96b38' : damaged ? '#d8a63c' : '#f4c84c';
  for (let sx = -10; sx < W + 16; sx += 18) {
    ctx.beginPath();
    ctx.moveTo(sx, bandY + bandH);
    ctx.lineTo(sx + 8, bandY + bandH);
    ctx.lineTo(sx + 14, bandY);
    ctx.lineTo(sx + 6, bandY);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = '#10161c';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, bandY);
  ctx.lineTo(W, bandY);
  ctx.moveTo(0, bandY + bandH);
  ctx.lineTo(W, bandY + bandH);
  ctx.stroke();

  // Heavy Reinforced Steel Buttress Pylons + Floodlight Lamps / Deflector Emitters
  const pylons = [14, 86, 274, 346];
  for (const cx of pylons) {
    const pw = 18;
    const ph = 42;
    const px = cx - pw / 2;
    const py = wallTop - 4;
    const pg = ctx.createLinearGradient(px, py, px + pw, py);
    pg.addColorStop(0, '#3e4f5a');
    pg.addColorStop(0.45, '#9ab0be');
    pg.addColorStop(1, '#2b3740');
    rRect(ctx, px, py, pw, ph, 4);
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.strokeStyle = '#10161c';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Subtle biome stripe on outer pylons
    if (cx === 14 || cx === 346) {
      ctx.fillStyle = theme.accent;
      ctx.fillRect(px + 3, py + 6, pw - 6, 3);
    }

    if (cx === 86 || cx === 274) {
      const blink = critical ? (0.45 + 0.55 * Math.sin(time * 9)) : 1;
      ctx.save();
      ctx.globalAlpha = blink;
      ctx.fillStyle = critical ? '#ff4a32' : (hasDeflector ? '#7ef0ff' : '#ffe896');
      ctx.beginPath();
      ctx.arc(cx, py + 9, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#141c22';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Progressive Damage: Jagged Vector Cracks & Glowing Embers
  if (damaged) {
    const cracks = [
      [[52, wallTop + 4], [58, wallTop + 14], [53, wallTop + 23]],
      [[148, wallTop + 3], [142, wallTop + 13], [150, wallTop + 24]],
      [[216, wallTop + 5], [224, wallTop + 15], [218, wallTop + 25]],
      [[308, wallTop + 4], [302, wallTop + 16], [310, wallTop + 24]],
    ];
    const shown = critical ? cracks.length : 2;
    ctx.save();
    ctx.strokeStyle = '#100c0b';
    ctx.lineWidth = critical ? 2.4 : 1.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < shown; i++) {
      const pts = cracks[i];
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j][0], pts[j][1]);
      ctx.stroke();
      if (critical) {
        ctx.strokeStyle = '#ff6a28';
        ctx.lineWidth = 1.0;
        ctx.stroke();
        ctx.strokeStyle = '#100c0b';
        ctx.lineWidth = 2.4;
      }
    }
    ctx.restore();
  }

  if (critical && !reduced) {
    for (let i = 0; i < 3; i++) {
      const sx = 64 + i * 116;
      const cycle = (time * 0.9 + i * 0.37) % 1;
      const sy = wallTop + 8 - cycle * 24;
      ctx.save();
      ctx.globalAlpha = (1 - cycle) * 0.36;
      ctx.fillStyle = '#201818';
      ctx.beginPath();
      ctx.arc(sx + Math.sin(time * 3 + i) * 4, sy, 4 + cycle * 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.strokeStyle = '#0e1419';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, wallTop + wallH);
  ctx.lineTo(W, wallTop + wallH);
  ctx.stroke();
}

// =========================================================================
// GLOWING ENERGY WALL SHIELD (WALL IMMUNITY + STACK INDICATOR)
// =========================================================================
function drawWallShield(ctx, count, shieldTimer, time, reduced) {
  const hasShield = count > 0 || shieldTimer > 0;
  if (!hasShield) return;
  const pulse = reduced ? 0.85 : 0.72 + 0.28 * Math.sin(time * 4.2);
  const y = FENCE_Y - 22;

  ctx.save();
  // Translucent curved plasma barrier band
  const shieldGrad = ctx.createLinearGradient(0, y - 12, 0, y + 10);
  shieldGrad.addColorStop(0, 'rgba(72, 224, 255, 0)');
  shieldGrad.addColorStop(0.5, `rgba(92, 232, 255, ${(0.28 * pulse).toFixed(3)})`);
  shieldGrad.addColorStop(1, 'rgba(42, 168, 220, 0.08)');
  ctx.fillStyle = shieldGrad;
  ctx.fillRect(0, y - 12, W, 22);

  // Crisp glowing energy ridge arc
  ctx.strokeStyle = `rgba(154, 246, 255, ${(0.88 * pulse).toFixed(3)})`;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(6, y + 3);
  ctx.quadraticCurveTo(W / 2, y - 9, W - 6, y + 3);
  ctx.stroke();

  ctx.strokeStyle = `rgba(255, 255, 255, ${(0.78 * pulse).toFixed(3)})`;
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(16, y + 1);
  ctx.quadraticCurveTo(W / 2, y - 8, W - 16, y + 1);
  ctx.stroke();

  // Shield Charge Pips + Stack Badge centered above wall
  if (count > 0) {
    const shown = Math.min(8, Math.floor(count));
    const spacing = 12;
    const startX = W / 2 - ((shown - 1) * spacing) / 2;
    for (let i = 0; i < shown; i++) {
      const px = startX + i * spacing;
      const py = y - 6;
      ctx.fillStyle = '#0e2c3a';
      ctx.beginPath();
      ctx.moveTo(px, py - 5);
      ctx.lineTo(px + 4.5, py - 2);
      ctx.lineTo(px + 3.5, py + 3);
      ctx.lineTo(px, py + 5.5);
      ctx.lineTo(px - 3.5, py + 3);
      ctx.lineTo(px - 4.5, py - 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#8ef4ff';
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (count > 8 && typeof ctx.fillText === 'function') {
      const bx = startX + shown * spacing + 8;
      const by = y - 6;
      rRect(ctx, bx - 12, by - 6, 24, 12, 6);
      ctx.fillStyle = 'rgba(10, 32, 46, 0.92)';
      ctx.fill();
      ctx.strokeStyle = '#8ef4ff';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillStyle = '#d4fbff';
      ctx.font = '800 8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`x${count}`, bx, by + 0.5);
    }
  }
  ctx.restore();
}

// =========================================================================
// CENTRAL COMMANDER BASTION DECK (y = 532 .. 640) — ZERO 2×5 GRID!
// =========================================================================
function drawCommanderDeck(ctx, state, theme, time, reduced) {
  const deckTop = FENCE_Y + 20; // 532
  const deckH = H - deckTop;

  const deckGrad = ctx.createLinearGradient(0, deckTop, 0, H);
  deckGrad.addColorStop(0, '#222d34');
  deckGrad.addColorStop(0.42, '#1a242b');
  deckGrad.addColorStop(1, '#10181d');
  ctx.fillStyle = deckGrad;
  ctx.fillRect(0, deckTop, W, deckH);

  ctx.save();
  ctx.strokeStyle = 'rgba(130, 174, 190, 0.08)';
  ctx.lineWidth = 1;
  for (let y = deckTop + 18; y < H; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  for (let x = 45; x < W; x += 90) {
    ctx.beginPath();
    ctx.moveTo(x, deckTop);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  ctx.restore();

  const cx = W / 2;
  const cy = ARENA.frontY + 4; // 564
  const upg = heroUpgrades(state);
  const learned = Array.isArray(state?.learnedSkills) ? state.learnedSkills : [];
  const hasFire = (upg.napalm || 0) > 0 || (upg.shrapnel || 0) > 0 || learned.includes('thermobaric') || learned.includes('fuel_bomb');
  const hasFrost = (upg.cryo_barrage || 0) > 0 || (upg.frostbite || 0) > 0 || learned.includes('dry_ice') || learned.includes('ice_storm');
  const hasTech = (upg.orbital_beam || 0) > 0 || (upg.ricochet || 0) > 0 || learned.includes('high_energy_ray') || learned.includes('guided_laser') || learned.includes('electro_pierce') || learned.includes('arc_electron');
  const hasCar = (upg.armored_car || 0) > 0 || learned.includes('armored_car') || learned.includes('airstrike') || learned.includes('drone');
  const hasWind = learned.includes('cyclone') || learned.includes('air_blade');

  ctx.save();
  ctx.strokeStyle = '#10171d';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(74, 574);
  ctx.lineTo(cx, cy + 4);
  ctx.lineTo(286, 574);
  ctx.stroke();
  ctx.strokeStyle = '#334652';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  if (hasFire || hasFrost || hasTech || hasCar || hasWind) {
    const glow = reduced ? 0.7 : 0.45 + 0.45 * Math.sin(time * 4.5);
    ctx.strokeStyle = hasTech ? `rgba(100, 240, 255, ${glow})`
      : hasFire ? `rgba(255, 140, 56, ${glow})`
      : hasWind ? `rgba(99, 226, 160, ${glow})`
      : `rgba(246, 206, 100, ${glow})`;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  ctx.restore();

  // Flanking Auto-Skill Support Pods
  for (const [px, accent, lit] of [
    [74, hasFire ? '#ff7c32' : hasCar ? '#f0c454' : theme.accent, hasFire || hasCar],
    [286, hasFrost ? '#78ecff' : hasWind ? '#63e2a0' : '#64e2ff', hasFrost || hasTech || hasWind],
  ]) {
    const py = 574;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath();
    ctx.ellipse(px, py + 7, 22, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    const padGrad = ctx.createLinearGradient(px - 18, py - 10, px + 18, py + 10);
    padGrad.addColorStop(0, '#506470');
    padGrad.addColorStop(1, '#26333c');
    rRect(ctx, px - 18, py - 10, 36, 20, 7);
    ctx.fillStyle = padGrad;
    ctx.fill();
    ctx.strokeStyle = '#0f161c';
    ctx.lineWidth = 2;
    ctx.stroke();

    const pulse = reduced ? 0.85 : 0.55 + 0.45 * Math.sin(time * 3.8 + px);
    ctx.fillStyle = lit ? accent : '#394b56';
    ctx.save();
    ctx.globalAlpha = lit ? pulse : 0.65;
    ctx.beginPath();
    ctx.arc(px, py, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#12191e';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // Ammo Crates on outer flanks
  for (const [bx, by] of [[18, 564], [316, 564]]) {
    rRect(ctx, bx, by, 26, 16, 3);
    ctx.fillStyle = '#485a46';
    ctx.fill();
    ctx.strokeStyle = '#111815';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#6c8468';
    ctx.fillRect(bx + 2, by + 2, 22, 4);
    ctx.fillStyle = '#e8c45e';
    ctx.fillRect(bx + 10, by + 7, 6, 3);
  }

  // Central Commander Gunnery Platform
  const platRx = 46;
  const platRy = 22;
  const halo = ctx.createRadialGradient(cx, cy, 10, cx, cy, 56);
  halo.addColorStop(0, 'rgba(246, 204, 96, 0.22)');
  halo.addColorStop(1, 'rgba(246, 204, 96, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 58, 30, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#10171d';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 4, platRx + 2, platRy + 2, 0, 0, Math.PI * 2);
  ctx.fill();

  const outerGrad = ctx.createLinearGradient(cx, cy - platRy, cx, cy + platRy);
  outerGrad.addColorStop(0, '#6a808e');
  outerGrad.addColorStop(0.5, '#3b4c57');
  outerGrad.addColorStop(1, '#212c34');
  ctx.fillStyle = outerGrad;
  ctx.beginPath();
  ctx.ellipse(cx, cy, platRx, platRy, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0e1419';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.fillStyle = '#1b262e';
  ctx.beginPath();
  ctx.ellipse(cx, cy, platRx - 8, platRy - 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const ringAlpha = reduced ? 0.78 : 0.58 + 0.34 * Math.sin(time * 2.8);
  ctx.save();
  ctx.strokeStyle = `rgba(248, 206, 94, ${ringAlpha})`;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(cx, cy, platRx - 7, platRy - 4, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#f2c864';
  for (const [tx, ty] of [[cx, cy - platRy + 2], [cx, cy + platRy - 2], [cx - platRx + 5, cy], [cx + platRx - 5, cy]]) {
    ctx.beginPath();
    ctx.arc(tx, ty, 2.1, 0, Math.PI * 2);
    ctx.fill();
  }
}

// =========================================================================
// MINIMAL-CTX FALLBACK (for unit tests with fillRect-only stubs)
// =========================================================================
function drawMinimalFallback(ctx, ratio, theme) {
  ctx.fillStyle = theme.skyMid || '#1a2c38';
  ctx.fillRect(0, 0, W, 65);
  ctx.fillStyle = theme.roadA || '#2a3940';
  ctx.fillRect(0, 65, W, FENCE_Y - 75);
  ctx.fillStyle = ratio > 0.35 ? '#8ca0ae' : '#6c4d48';
  ctx.fillRect(0, FENCE_Y - 12, W, 28);
  ctx.fillStyle = '#1b262e';
  ctx.fillRect(0, FENCE_Y + 16, W, H - (FENCE_Y + 16));
}

export function drawWorld(ctx, state, options) {
  if (!ctx || typeof ctx.fillRect !== 'function') return;
  const opts = options || {};
  const time = Number.isFinite(opts.time) ? opts.time : 0;
  const reduced = Boolean(opts.reducedMotion || opts.settings?.reducedMotion);
  const ratio = fenceRatio(state);
  const hasBoss = hasLiveBoss(state);
  const theme = resolveTheme(state);
  const immunity = wallImmunityCount(state);
  const shieldTimer = Number.isFinite(state?.fence?.shieldTimer) ? state.fence.shieldTimer : 0;
  const wallSkills = unlockedWallSkillSet(state);

  if (!isRichCtx(ctx)) {
    drawMinimalFallback(ctx, ratio, theme);
    return;
  }

  ctx.save();
  try {
    drawSkyAndHorizon(ctx, theme, time, reduced, hasBoss);
    drawHighwayField(ctx, theme, time, reduced, hasBoss);
    drawFortressWall(ctx, ratio, wallSkills, theme, time, reduced);
    drawWallShield(ctx, immunity, shieldTimer, time, reduced);
    drawCommanderDeck(ctx, state, theme, time, reduced);
  } finally {
    ctx.restore();
  }
}

/** Crisp vector icon drawer (kept exported for compatibility). */
export function drawIcon(ctx, id, x, y, size = 16) {
  if (!ctx || typeof ctx.fillRect !== 'function') return;
  const s = Math.max(8, Number.isFinite(size) ? size : 16);
  const cx = x + s / 2;
  const cy = y + s / 2;
  const r = s * 0.38;
  const key = String(id || '').toLowerCase();

  if (!isRichCtx(ctx)) {
    ctx.fillStyle = '#f0cb72';
    ctx.fillRect(x + 2, y + 2, Math.max(2, s - 4), Math.max(2, s - 4));
    return;
  }

  ctx.save();
  try {
    rRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, s * 0.22);
    ctx.fillStyle = '#132028';
    ctx.fill();
    ctx.strokeStyle = '#486772';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const color = key.includes('fire') || key.includes('napalm') || key.includes('thermo') || key.includes('fuel') || key.includes('burn') ? '#ff6c30'
      : key.includes('frost') || key.includes('cryo') || key.includes('ice') || key.includes('slow') ? '#7ce8ff'
      : key.includes('light') || key.includes('elec') || key.includes('arc') || key.includes('stun') ? '#ffe14a'
      : key.includes('wind') || key.includes('cyclone') || key.includes('blade') ? '#63e2a0'
      : key.includes('energy') || key.includes('ray') || key.includes('laser') || key.includes('orbital') ? '#d26bff'
      : key.includes('poison') ? '#7dce6a'
      : '#f0cb72';

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.arc(cx - r * 0.28, cy - r * 0.28, r * 0.32, 0, Math.PI * 2);
    ctx.fill();
  } finally {
    ctx.restore();
  }
}
