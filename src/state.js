import {
  ARENA,
  CONTRACT_VERSION,
  DIFFICULTIES,
  GEAR_SLOTS,
  MAX_ACTIVE_SKILLS,
  SKILL_IDS,
  WAVES_PER_STAGE,
  clone,
  createUnit,
  slotGeometry,
} from './shared.js';
import {
  GEM_SOCKETS_PER_SLOT,
  createDefaultGemPages,
  createStarterGearBag,
} from './data/meta-catalog.js';
import {
  computeMetaStats,
  parseStageNumber,
} from './systems/progression.js';
import { createDoctrines } from './systems/doctrines.js';
import { battleProfile } from './systems/doctrines-history.js';
import { createBlueprints } from './systems/blueprints.js';
import { isFrontierTrialUnlocked } from './data/frontier.js';
import { getChapterForStage } from './data/expeditions.js';

const VALID_SPEEDS = new Set([1, 1.5, 2, 3, 10]);

export function runXpRequired(level = 1) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  const base = Math.round(18 + 12 * lv + 2.2 * lv * lv);
  if (lv <= 5) return base;
  // Widen Level 6+ thresholds cleanly while preserving 200-stage build economy
  const mult = 1 + Math.min(0.14, (lv - 5) * 0.025);
  return Math.round(base * mult);
}

function dayKeyOf(ms) {
  return new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString().slice(0, 10);
}

export function createDefaultProfile(language = 'en', options = {}) {
  const lang = language === 'zh' ? 'zh' : 'en';
  const nowMs = Number.isFinite(options?.nowMs) ? options.nowMs : Date.now();
  const { bag, equipped } = createStarterGearBag();

  const slotLevels = {};
  const sockets = {};
  for (const slot of GEAR_SLOTS) {
    slotLevels[slot] = 0;
    sockets[slot] = Array.from({ length: GEM_SOCKETS_PER_SLOT }, () => null);
  }

  const skills = {};
  for (const id of SKILL_IDS) {
    skills[id] = 1;
  }

  const starterCoins = 100;

  return {
    version: CONTRACT_VERSION,
    currency: starterCoins,
    commander: {
      level: 1,
      exp: 0,
    },
    currencies: {
      coins: starterCoins,
      blueprints: 2,
      manuals: 2,
      forgingStones: 0,
      washSolvent: 1,
      wallMats: 2,
      keys: 0,
      diamonds: 60,
    },
    gear: {
      slotLevels,
      equipped,
      bag,
      nextGearId: bag.length + 1,
    },
    gems: {
      sockets,
      pages: createDefaultGemPages(),
      activePageIndex: 0,
      bag: [],
      nextGemId: 1,
    },
    skills,
    bastion: {
      level: 1,
    },
    doctrines: createDoctrines(),
    blueprints: createBlueprints(),
    campaign: {
      highestCleared: 0,
      selectedStage: 1,
      stars: {},
      firstCleared: {},
      claimedChapterChests: {},
      claimedStageKeys: {},
      frontierMedals: [],
      frontierTrials: [],
      frontierFeats: {},
    },
    patrol: {
      lastClaimMs: nowMs,
      sweepsToday: 0,
      lastSweepDay: dayKeyOf(nowMs),
    },
    cratePity: {
      ordinary: 0,
      radiant: 0,
      radiantMythic: 0,
    },
    metaRng: 133791,
    starterClaimed: false,
    claimedMissions: {},
    language: lang,
    muted: false,
    speed: 1,
    hintDismissed: false,
    totalRuns: 0,
    totalKills: 0,
    settledRuns: [],
    settlementLedger: {},
    best: {},
    settings: {
      language: lang,
      sound: true,
      reducedMotion: false,
      difficulty: 'normal',
      expedition: 'stage_1',
      renderer: 'webgl2',
    },
  };
}

export const createProfile = createDefaultProfile;

export function createRunState(options = {}) {
  const {
    stageId,
    expedition,
    stage,
    seed = 123456,
    difficulty: rawDifficulty = 'normal',
    profile,
    metaStats: providedMetaStats,
    runId,
    speed: rawSpeed,
  } = options || {};

  const difficulty = Object.hasOwn(DIFFICULTIES, rawDifficulty) ? rawDifficulty : 'normal';
  const prof = profile && typeof profile === 'object' ? profile : createDefaultProfile();
  const metaStats = providedMetaStats && typeof providedMetaStats === 'object'
    ? clone(providedMetaStats)
    : computeMetaStats(prof);

  const stageNum = parseStageNumber(
    stageId ?? expedition ?? stage ?? prof.campaign?.selectedStage ?? 1
  );
  const canonicalStageId = `stage_${stageNum}`;
  const id = typeof runId === 'string' && runId
    ? runId
    : `run-${Date.now()}-${globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)}`;

  const requestedSpeed = rawSpeed ?? prof.speed ?? 1;
  const speed = VALID_SPEEDS.has(requestedSpeed) ? requestedSpeed : 1;

  const wallMaxHp = Math.max(
    1,
    Math.round(Number.isFinite(metaStats.wallMaxHp) && metaStats.wallMaxHp > 0 ? metaStats.wallMaxHp : 1000)
  );
  const wallFlatDr = Math.max(0, Math.round(Number(metaStats.wallFlatDr) || 0));
  const wallPctDr = Math.max(0, Math.min(0.75, Number(metaStats.wallPctDr) || 0));
  const immunityHits = Math.max(0, Math.floor(Number(metaStats.wallImmunityHits) || 0));

  const startSkills = Array.isArray(metaStats.startSkills)
    ? [...new Set(metaStats.startSkills.filter((s) => typeof s === 'string' && s !== 'gun'))].slice(0, MAX_ACTIVE_SKILLS)
    : [];

  const skillDamage = { gun: 0, wall: 0 };
  const skillCooldowns = {};
  for (const s of startSkills) {
    skillDamage[s] = 0;
    skillCooldowns[s] = 0;
  }

  const normalizedSeed = (Number(seed) || 0) >>> 0;
  const chapter = getChapterForStage(stageNum);
  const state = {
    version: CONTRACT_VERSION,
    runId: id,
    seed: normalizedSeed,
    rng: normalizedSeed,
    nextId: 1,
    time: 0,
    tick: 0,
    accumulator: 0,
    phase: 'playing',
    paused: false,
    hiddenPaused: false,
    speed,
    difficulty,
    stageId: canonicalStageId,
    stageNumber: stageNum,
    trial: options?.trial === true && isFrontierTrialUnlocked(prof, stageNum),
    stageNum,
    biome: chapter?.biome || 'wasteland',
    expedition: canonicalStageId,
    metaStats,
    gun: {
      mag: 30,
      maxMag: 30,
      reloadTimer: 0,
      reloadTime: 1.5,
      idleTimer: 0,
      fireTimer: 0,
      baseFireInterval: 0.28,
      burstQueue: 0,
      burstTimer: 0,
      element: 'physical',
      mods: {
        damageAmp: 0,
        burst: 0,
        volley: 0,
        rapidFire: 0,
        split: 0,
        split4: 0,
        subAmp: 0,
        subBlast: 0,
        explosive: 0,
        explosiveAmp: 0,
        pierce: 0,
        ricochet: 0,
        pierceBounce: 0,
        cryoShards: 0,
      },
    },
    learnedSkills: startSkills,
    upgrades: {},
    skillCooldowns,
    skillDamage,
    rerollsLeft: 3,
    draftRerollsUsed: 0,
    openingDraftPending: Math.max(0, Math.floor(Number(metaStats.openingExtraDrafts) || 0)),
    eliteRoulette: null,
    pendingRoulettes: [],
    fence: {
      hp: wallMaxHp,
      maxHp: wallMaxHp,
      flatDr: wallFlatDr,
      pctDr: wallPctDr,
      immunityHits,
      maxImmunityHits: immunityHits,
      skillCooldowns: {},
      shieldTimer: 0,
      flashTimer: 0,
      waveHitTaken: false,
    },
    manualAim: {
      active: false,
      x: ARENA.heroX,
      y: Math.round(ARENA.fenceY * 0.5),
    },
    hero: {
      x: ARENA.heroX,
      y: ARENA.heroY,
      angle: -Math.PI / 2,
      targeting: 'foremost',
    },
    wave: {
      current: 1,
      total: WAVES_PER_STAGE,
      cleared: 0,
      time: 0,
      spawned: 0,
      totalInWave: 0,
      elitesSpawned: 0,
      bossSpawned: false,
      done: false,
    },
    waveTime: 0,
    director: {
      nextWave: 0,
      queue: [],
      done: false,
    },
    kills: 0,
    eliteKills: 0,
    bossKills: 0,
    xp: 0,
    level: 1,
    nextDraftXp: runXpRequired(1),
    draftLevel: 0,
    pendingDrafts: 0,
    lastDraftAt: null,
    slots: Array.from({ length: 10 }, (_, i) => ({ ...slotGeometry(i), unit: null })),
    enemies: [],
    projectiles: [],
    hazards: [],
    clouds: [],
    effects: [],
    events: [],
    draft: null,
    // Keep the actual profile's reward ledger intact. Runs only need the
    // settled IDs and the loadout, not a second copy of 128 detailed debriefs.
    profileSnapshot: clone(battleProfile(prof, id)),
    settlement: null,
    overdrive: {
      charge: 0,
      maxCharge: 100,
      activeTimer: 0,
      duration: 5,
      uses: 0,
    },
    combo: {
      count: 0,
      timer: 0,
      best: 0,
    },
    stats: {
      damage: 0,
      fenceDamage: 0,
      crits: 0,
      instakills: 0,
      teleports: 0,
      maxCombo: 0,
      reactions: 0,
      overdriveUses: 0,
    },
    initialized: false,
    endless: false,
    systems: {},
  };

  state.slots[2].unit = createUnit(state, 'hero');
  return state;
}

export const createRun = createRunState;
