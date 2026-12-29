/**
 * Fixed-step 60Hz Combat Engine Orchestrator (Contract v4 / 1:1 《向僵尸开炮》).
 *
 * Tick pipeline:
 *   updateWaves -> updateMovement -> updateStatuses -> updateCombat -> updateSkills
 *   -> cleanup -> resolveOutcome -> updateDrafts
 *
 * Adheres strictly to #8 & #13:
 * - Zero artificial stat caps (NO `out.fence > 1000` bug, NO `BONUS_LIMITS`).
 * - Exposes all #13 actions (`rerollDraft`, `claimEliteRoulette`, `setManualAim`, `getRunSummary`,
 *   `togglePause`, `setTargetMode`, `chooseDraftOption`, `abandonRun`, `startRun`) alongside
 *   backwards-compatible exports (`createRun`, `createProfile`, `step`, `advance`, `simulate`,
 *   `setSpeed`, `takeEvents`, `exportRun`, `enterEndless`, `prepare`, `integrationInfo`).
 */
import {
  ARENA,
  CONTRACT_VERSION,
  STEP,
  WAVES_PER_STAGE,
  clamp,
  clone,
  emit,
} from './shared.js';
import { getStageSpec, stageNumber } from './data/expeditions.js';
import { createProfile, createRun, createRunState } from './state.js';
import { computeMetaStats } from './systems/progression.js';
import { ensureGunState, ensureMetaStats, syncGunState } from './systems/hero.js';
import { finishFrontierEncounter } from './systems/frontier.js';
import { beginRematch, updateRematch } from './systems/rematch.js';
import { updateWaves } from './systems/waves.js';
import { updateMovement } from './systems/movement.js';
import { ensureStatuses, updateStatuses } from './systems/status.js';
import { damageEnemy, healWall, killEnemy, setTargeting, triggerOverdrive, updateCombat } from './systems/combat.js';
import { updateSkills } from './systems/skills.js';
import {
  chooseDraft,
  claimEliteRoulette,
  rerollDraft,
  rollEliteRoulette,
  updateDrafts,
} from './systems/drafts.js';

export {
  createProfile,
  createRun,
  createRunState,
  chooseDraft,
  rerollDraft,
  rollEliteRoulette,
  claimEliteRoulette,
  setTargeting,
  triggerOverdrive,
};

const SPEEDS = Object.freeze([1, 1.5, 2, 3, 10]);
const RENDERERS = Object.freeze(['webgl2', 'canvas2d']);

/**
 * Prepares a newly created or resumed run state (hydrates deserialized statuses, syncs stageNum/biome,
 * Gun state, startSkills cooldowns, metaStats). Zero artificial caps!
 */
export function prepare(state) {
  if (!state || typeof state !== 'object') return state;
  // Hydrate array-serialized enemy.statuses (from storage.validateRun / loadRun) BEFORE any tick executes
  if (Array.isArray(state.enemies)) {
    for (const enemy of state.enemies) {
      if (enemy && typeof enemy === 'object' && (!enemy.statuses || Array.isArray(enemy.statuses))) {
        ensureStatuses(enemy);
      }
    }
  }
  if (!state.overdrive || typeof state.overdrive !== 'object') {
    state.overdrive = { charge: 0, maxCharge: 100, activeTimer: 0, duration: 5, uses: 0 };
  }
  if (!state.combo || typeof state.combo !== 'object') {
    state.combo = { count: 0, timer: 0, best: 0 };
  }
  if (state.stats && typeof state.stats === 'object') {
    if (!Number.isFinite(state.stats.maxCombo)) state.stats.maxCombo = 0;
    if (!Number.isFinite(state.stats.reactions)) state.stats.reactions = 0;
    if (!Number.isFinite(state.stats.overdriveUses)) state.stats.overdriveUses = 0;
  }
  if (state.initialized) return state;

  const meta = ensureMetaStats(state);
  if (!state.systems || typeof state.systems !== 'object' || Array.isArray(state.systems)) {
    state.systems = {};
  }

  const stageNum = stageNumber(state.stageNumber ?? state.stageNum ?? state.stageId ?? state.expedition) || 1;
  const spec = getStageSpec(stageNum);
  state.stageNumber = stageNum;
  state.stageNum = stageNum;
  state.stageId = `stage_${stageNum}`;
  state.expedition = state.stageId;
  state.biome = spec?.biome || 'wasteland';
  state.chapter = spec?.chapter || 1;

  // Ensure fence matches metaStats without capping wallMaxHp!
  if (state.fence && Number.isFinite(meta.wallMaxHp) && meta.wallMaxHp > 0) {
    if (!Number.isFinite(state.fence.maxHp) || state.fence.maxHp <= 0) {
      state.fence.maxHp = Math.round(meta.wallMaxHp);
      state.fence.hp = state.fence.maxHp;
    }
    if (!state.fence.skillCooldowns || typeof state.fence.skillCooldowns !== 'object') {
      state.fence.skillCooldowns = {};
    }
  }

  // Ensure startSkills have cooldowns & damage trackers initialized
  if (!Array.isArray(state.learnedSkills)) state.learnedSkills = [];
  if (!state.skillCooldowns || typeof state.skillCooldowns !== 'object') state.skillCooldowns = {};
  if (!state.skillDamage || typeof state.skillDamage !== 'object') state.skillDamage = { gun: 0, wall: 0 };
  for (const s of state.learnedSkills) {
    if (state.skillCooldowns[s] == null) state.skillCooldowns[s] = 0.25;
    if (state.skillDamage[s] == null) state.skillDamage[s] = 0;
  }

  if (!Number.isFinite(state.rerollsLeft) || state.rerollsLeft < 0) {
    state.rerollsLeft = 3;
  }
  if (!Array.isArray(state.pendingRoulettes)) state.pendingRoulettes = [];
  if (!Array.isArray(state.hazards)) state.hazards = [];
  if (!Array.isArray(state.effects)) state.effects = [];
  if (!Array.isArray(state.events)) state.events = [];

  ensureGunState(state);
  syncGunState(state);

  state.initialized = true;
  return state;
}

/**
 * Convenience helper to create AND prepare a run in one call (#13).
 */
export function startRun(options = {}) {
  const run = createRunState(options);
  if(options?.rematch===true)beginRematch(run);
  return prepare(run);
}

/**
 * Legacy compatibility helper — applies profile bonuses cleanly without any 1000-HP cap!
 */
export function applyProfileBonuses(state, bonuses) {
  if (!state || state.initialized) return state;
  if (bonuses && typeof bonuses === 'object' && Number.isFinite(bonuses.baseAtk)) {
    state.metaStats = clone(bonuses);
    if (state.fence && Number.isFinite(bonuses.wallMaxHp) && bonuses.wallMaxHp > 0) {
      state.fence.maxHp = Math.round(bonuses.wallMaxHp);
      state.fence.hp = state.fence.maxHp;
    }
  } else if (state.profileSnapshot && !state.metaStats) {
    state.metaStats = computeMetaStats(state.profileSnapshot);
  }
  return prepare(state);
}

export function integrationInfo() {
  return {
    contract: CONTRACT_VERSION,
    present: {
      movement: true,
      combat: true,
      skills: true,
      status: true,
      waves: true,
      drafts: true,
      progression: true,
    },
    missing: [],
    failed: {},
  };
}

function halted(state) {
  if (!state || state.phase !== 'playing') return true;
  if (state.paused === true || state.hiddenPaused === true) return true;
  if (state.eliteRoulette && !state.eliteRoulette.resolved) return true;
  return false;
}

function computeStars(state) {
  if (!state?.fence || state.fence.hp <= 0) return 0;
  const maxHp = Math.max(1, Number(state.fence.maxHp) || 1);
  const ratio = state.fence.hp / maxHp;
  if (ratio >= 0.999) return 3;
  if (ratio >= 0.5) return 2;
  return 1;
}

function compactInPlace(arr, pred) {
  let write = 0;
  const len = arr.length;
  for (let read = 0; read < len; read += 1) {
    const item = arr[read];
    if (pred(item)) {
      if (write !== read) arr[write] = item;
      write += 1;
    }
  }
  if (write !== len) arr.length = write;
}

function cleanup(state) {
  if (!Array.isArray(state.enemies)) state.enemies = [];
  if (!Array.isArray(state.projectiles)) state.projectiles = [];
  if (!Array.isArray(state.hazards)) state.hazards = [];
  if (!Array.isArray(state.effects)) state.effects = [];

  // Only allocate a snapshot when an unkilled <=0 HP enemy actually exists this tick
  let hasUnprocessedDeath = false;
  for (let i = 0; i < state.enemies.length; i += 1) {
    const e = state.enemies[i];
    if (e && !e.dead && typeof e.hp === 'number' && e.hp <= 0) {
      hasUnprocessedDeath = true;
      break;
    }
  }
  if (hasUnprocessedDeath) {
    const snapshot = [...state.enemies];
    for (let i = 0; i < snapshot.length; i += 1) {
      const enemy = snapshot[i];
      if (!enemy || enemy.dead || !(typeof enemy.hp === 'number') || enemy.hp > 0) continue;
      killEnemy(state, enemy, null);
    }
  }

  // Zero-GC in-place compaction (eliminates 4 array allocations every 1/60s tick)
  compactInPlace(state.enemies, (e) => e && e.dead !== true && typeof e.hp === 'number' && e.hp > 0);
  compactInPlace(state.projectiles, (p) => p && !(typeof p.life === 'number' && p.life <= 0));
  compactInPlace(state.hazards, (h) => h && !(typeof h.timer === 'number' && h.timer <= 0));
  compactInPlace(state.effects, (fx) => fx && !(typeof fx.timer === 'number' && fx.timer <= 0));
}

function applyFinalWaveClearHeal(state) {
  const meta = ensureMetaStats(state);
  if (!state.fence || state.fence.hp <= 0) return;
  if ((meta.waveHealPct || 0) > 0) {
    healWall(state, Math.round(state.fence.maxHp * meta.waveHealPct), 'wave_heal');
  }
  if (Array.isArray(meta.wallSkills) && meta.wallSkills.includes('repair_drone')) {
    healWall(state, Math.round(state.fence.maxHp * 0.03), 'repair_drone');
  }
}

function resolveOutcome(state) {
  const hp = state.fence && state.fence.hp;
  if (state.phase === 'playing' && typeof hp === 'number' && hp <= 0) {
    state.fence.hp = 0;
    state.phase = 'defeat';
    emit(state, 'run_end', { outcome: 'defeat', stars: 0 });
    emit(state, 'defeat', { time: state.time, wave: state.wave?.current || 1, kills: state.kills });
    return;
  }

  const alive = Array.isArray(state.enemies) && state.enemies.some((e) => e && e.dead !== true && e.hp > 0);
  const queue = state.director?.queue;
  const queueEmpty = !Array.isArray(queue) || queue.length === 0;
  if (state.phase === 'playing' && state.endless !== true && state.director?.done === true && queueEmpty && !alive) {
    if (state.wave) {
      state.wave.cleared = state.wave.total || WAVES_PER_STAGE;
      state.wave.done = true;
    }
    // Resolve any live objective before the last heal and the star tally.
    finishFrontierEncounter(state);
    applyFinalWaveClearHeal(state);
    const stars = computeStars(state);
    state.phase = 'victory';
    emit(state, 'run_end', { outcome: 'victory', stars });
    emit(state, 'victory', { time: state.time, wave: state.wave?.current || WAVES_PER_STAGE, kills: state.kills, stars });
  }
}

function stepBody(state) {
  if (!Array.isArray(state.events)) state.events = [];

  if (state.phase === 'playing' && typeof state.fence?.hp === 'number' && state.fence.hp <= 0) {
    state.time += STEP;
    state.tick += 1;
    state.fence.hp = 0;
    state.phase = 'defeat';
    emit(state, 'run_end', { outcome: 'defeat', stars: 0 });
    emit(state, 'defeat', { time: state.time, wave: state.wave?.current || 1, kills: state.kills });
    return;
  }

  state.time += STEP;
  state.tick += 1;

  updateWaves(state, STEP);
  if(state.systems.rematch)updateRematch(state,STEP);
  if (halted(state)) return;

  updateMovement(state, STEP);
  if (halted(state)) return;

  updateStatuses(state, STEP, damageEnemy);
  if (halted(state)) return;

  updateCombat(state, STEP);
  if (halted(state)) return;

  updateSkills(state, STEP);
  cleanup(state);
  resolveOutcome(state);

  if (!halted(state)) {
    updateDrafts(state);
  }
}

export function step(state) {
  if (!state) return state;
  prepare(state);
  if (halted(state)) return state;
  stepBody(state);
  return state;
}

export const stepRun = step;

export function advance(state, realDt) {
  if (!state || !Number.isFinite(realDt) || realDt < 0) return state;
  prepare(state);
  if (halted(state)) {
    state.accumulator = 0;
    return state;
  }
  const speed = SPEEDS.includes(state.speed) ? state.speed : 1;
  state.accumulator += Math.min(realDt, 0.25) * speed;
  let count = 0;
  while (state.accumulator + 1e-10 >= STEP && count++ < 150) {
    state.accumulator -= STEP;
    stepBody(state);
    if (halted(state)) {
      state.accumulator = 0;
      break;
    }
  }
  if (state.accumulator < 1e-8) state.accumulator = 0;
  return state;
}

export const advanceRun = advance;

export function simulate(state, seconds) {
  if (!state) return state;
  prepare(state);
  if (!Number.isFinite(seconds) || seconds <= 0) return state;
  const steps = Math.min(200000, Math.floor(seconds * 60 + 1e-9));
  for (let i = 0; i < steps; i += 1) {
    if (halted(state)) break;
    stepBody(state);
  }
  return state;
}

export function setSpeed(state, speed) {
  if (state && SPEEDS.includes(speed)) {
    state.speed = speed;
    return { ok: true, speed };
  }
  return { ok: false, reason: 'invalid_speed' };
}

/**
 * Sanitizes any persisted or supplied renderer preference to `'webgl2' | 'canvas2d'`.
 */
export function sanitizeRendererMode(mode) {
  return mode === 'canvas2d' ? 'canvas2d' : 'webgl2';
}

/**
 * Updates `profile.settings.renderer` (`'webgl2' | 'canvas2d'`).
 * Accepts either a mode string or `{ mode }` / `{ value }`.
 */
export function setRenderer(profile, modeOrPayload) {
  if (!profile || typeof profile !== 'object') {
    return { ok: false, reason: 'invalid_profile' };
  }
  const raw = (modeOrPayload && typeof modeOrPayload === 'object')
    ? (modeOrPayload.mode ?? modeOrPayload.value)
    : modeOrPayload;
  if (!RENDERERS.includes(raw)) {
    return { ok: false, reason: 'bad-renderer' };
  }
  if (!profile.settings || typeof profile.settings !== 'object') {
    profile.settings = {};
  }
  profile.settings.renderer = raw;
  return { ok: true, mode: raw };
}

export function togglePause(state, forced) {
  if (!state) return { ok: false, reason: 'invalid_state' };
  state.paused = typeof forced === 'boolean' ? forced : !state.paused;
  return { ok: true, paused: state.paused };
}

export function setTargetMode(state, mode) {
  return setTargeting(state, mode);
}

export function chooseDraftOption(state, index) {
  return chooseDraft(state, index);
}

/**
 * Toggles or updates manual pointer aim override ("控枪") on the battlefield canvas (#13).
 */
export function setManualAim(state, active, x, y) {
  if (!state) return { ok: false, reason: 'invalid_state' };
  if (!state.manualAim || typeof state.manualAim !== 'object') {
    state.manualAim = { active: false, x: ARENA.heroX, y: Math.round(ARENA.fenceY * 0.5) };
  }
  state.manualAim.active = Boolean(active);
  if (Number.isFinite(x)) state.manualAim.x = clamp(x, 0, ARENA.width);
  if (Number.isFinite(y)) state.manualAim.y = clamp(y, 0, ARENA.fenceY);
  return { ok: true, manualAim: { ...state.manualAim } };
}

export function abandonRun(state) {
  if (!state) return { ok: false, reason: 'invalid_state' };
  if (state.phase === 'victory' || state.phase === 'defeat' || state.phase === 'abandon') {
    return { ok: true, outcome: state.phase };
  }
  state.phase = 'abandon';
  state.draft = null;
  state.eliteRoulette = null;
  emit(state, 'run_end', { outcome: 'abandon', stars: 0 });
  return { ok: true, outcome: 'abandon' };
}

/**
 * Structured summary for Settlement / Analytics UI (#13).
 */
export function getRunSummary(state) {
  if (!state) {
    return {
      outcome: 'abandon',
      stars: 0,
      stageNum: 1,
      waveReached: 1,
      totalWaves: WAVES_PER_STAGE,
      kills: 0,
      eliteKills: 0,
      bossKills: 0,
      elapsed: 0,
      skillDamage: { gun: 0, wall: 0 },
      learnedSkills: [],
      level: 1,
      wallHp: 0,
      wallMaxHp: 1000,
    };
  }
  const outcome = state.phase === 'victory'
    ? 'victory'
    : state.phase === 'defeat'
      ? 'defeat'
      : state.phase === 'abandon'
        ? 'abandon'
        : 'playing';
  const stars = outcome === 'victory' ? computeStars(state) : 0;
  return {
    outcome,
    stars,
    stageNum: state.stageNumber || state.stageNum || 1,
    waveReached: state.wave?.current || 1,
    wavesCleared: state.wave?.cleared || 0,
    totalWaves: state.wave?.total || WAVES_PER_STAGE,
    kills: state.kills || 0,
    eliteKills: state.eliteKills || 0,
    bossKills: state.bossKills || 0,
    elapsed: Math.round((state.time || 0) * 100) / 100,
    skillDamage: state.skillDamage ? { ...state.skillDamage } : { gun: 0, wall: 0 },
    learnedSkills: Array.isArray(state.learnedSkills) ? [...state.learnedSkills] : [],
    level: state.level || 1,
    wallHp: state.fence?.hp ?? 0,
    wallMaxHp: state.fence?.maxHp ?? 1000,
  };
}

export function takeEvents(state) {
  if (!state || !Array.isArray(state.events)) return [];
  return state.events.splice(0);
}

export function exportRun(state) {
  const out = clone(state);
  out.events = [];
  out.accumulator = 0;

  if (Array.isArray(out.enemies)) {
    for (const enemy of out.enemies) {
      if (!enemy || typeof enemy !== 'object') continue;
      enemy.attackCooldown = Math.max(0, Number.isFinite(enemy.attackCooldown) ? enemy.attackCooldown : (Number(enemy.attackTimer) || 0));
      enemy.hp = Math.max(0, Math.min(enemy.maxHp || 1, Number(enemy.hp) || 0));
      // Convert canonical #13 status object map to storage.validateStatus array format (hydrated back by ensureStatuses on resume)
      if (enemy.statuses && !Array.isArray(enemy.statuses) && typeof enemy.statuses === 'object') {
        const list = [];
        for (const [type, st] of Object.entries(enemy.statuses)) {
          if (!st || typeof st !== 'object' || !(st.remaining > 0)) continue;
          const power = Number.isFinite(st.power)
            ? st.power
            : Number.isFinite(st.dps)
              ? st.dps
              : 1;
          list.push({
            ...st,
            type,
            power: Math.max(0, power),
            remaining: clamp(st.remaining, 0, 3600),
            sourceId: typeof st.skillId === 'string' && st.skillId ? st.skillId : (typeof st.sourceId === 'string' && st.sourceId ? st.sourceId : type),
          });
        }
        enemy.statuses = list;
      } else if (!Array.isArray(enemy.statuses)) {
        enemy.statuses = [];
      }
    }
  }

  if (Array.isArray(out.projectiles)) {
    out.projectiles = out.projectiles
      .filter((p) => p && typeof p === 'object' && (Number(p.life) || 0) > 0)
      .map((p) => ({
        ...p,
        sourceId: typeof p.sourceId === 'string' && p.sourceId ? p.sourceId : (p.skillId || 'gun'),
        speed: Math.max(0, Number.isFinite(p.speed) ? p.speed : Math.hypot(p.vx || 0, p.vy || 0)),
        damage: Math.max(0, Number.isFinite(p.damage) ? p.damage : 0),
        crit: Boolean(p.crit),
        life: clamp(Number(p.life) || 0.1, 0, 120),
        x: clamp(Number(p.x) || 0, -150, ARENA.width + 150),
        y: clamp(Number(p.y) || 0, -150, ARENA.height + 150),
      }));
  }

  return out;
}

export function enterEndless(state) {
  if (!state || typeof state !== 'object') return { ok: false, reason: 'bad-phase' };
  if (state.endless === true) return { ok: false, reason: 'already' };
  if (state.phase !== 'victory') return { ok: false, reason: 'bad-phase' };
  // Imported victory snapshots may still carry a user pause, aim lock,
  // or a pre-v14 director. Continue the build at wave 21 exactly once.
  state.endless = true;
  state.trial = false;
  // The debrief retains the mark. No crossfire timers or tide pilots should
  // outlive their sector, including when wave 21 is reloaded.
  if (state.systems) {
    delete state.systems.frontier;
    delete state.systems.rematch;
    delete state.systems.trialFocus;
  }
  state.phase = 'playing';
  state.paused = false;
  state.userPaused = false;
  state.hiddenPaused = false;
  if (state.manualAim) state.manualAim.active = false;
  if (state.director) {
    state.director.nextWave = WAVES_PER_STAGE;
    state.director.done = true;
    state.director.queue = [];
  }
  if (state.wave && typeof state.wave === 'object') {
    state.wave.current = state.wave.cleared = WAVES_PER_STAGE;
    state.wave.done = false;
  }
  return { ok: true };
}
