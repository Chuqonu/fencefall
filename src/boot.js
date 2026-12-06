import {ARENA, DIFFICULTIES, GEAR_SLOTS, SKILL_IDS, clone} from './shared.js';
import {createDefaultProfile, createRunState} from './state.js';
import {
  highestUnlockedStageId,
  isExpedition,
  isStageUnlocked,
  stageIdFor,
  stageNumber,
} from './data/expeditions.js';
import * as engine from './engine.js';
import * as combat from './systems/combat.js';
import * as drafts from './systems/drafts.js';
import * as progression from './systems/progression.js';
import * as storage from './storage.js';
import * as i18n from './i18n.js';
import * as waves from './systems/waves.js';
import * as shellMod from './ui/shell.js';
import * as build from './ui/build-panel.js';
import * as meta from './ui/meta-panel.js';
import * as audioMod from './audio.js';
import * as rendererMod from './render/renderer.js';
import {createWebGL2BattleRenderer} from './render/gl/index.js';
import * as account from './account.js';
import * as cloudSync from './cloud-sync.js';

const SCREENS = ['menu', 'battle', 'armory', 'skills', 'bastion', 'codex', 'settings', 'howto', 'results'];
const PERMITTED_SPEEDS = [1, 1.5, 2, 3, 10];

export const ACTIONS = Object.freeze([
  'start', 'resume', 'restart', 'abandon', 'pause', 'speed', 'language', 'sound', 'reducedMotion', 'setRenderer',
  'screen', 'selectStage', 'selectSlot', 'move', 'dragDrop', 'chooseDraft', 'rerollDraft',
  'claimEliteRoulette', 'manualAim', 'setTargeting', 'triggerOverdrive', 'dismissHint',
  'reinforceSlot', 'equipGear', 'equip', 'autoEquipBest', 'toggleGearLock', 'salvageGear', 'salvageAllLowerGear', 'forgeSlot',
  'equipGem', 'unequipGem', 'toggleGemLock', 'synthesizeGems', 'autoSynthesizeGems', 'washGem', 'openSupplyCrate',
  'upgradeSkill', 'upgradeBastion',
  'claimChapterChest', 'claimStageKey', 'claimPatrol', 'quickSweep', 'claimStarterPack', 'claimMission',
  'loginCode', 'logoutAccount', 'getSyncLink', 'vipTopUpMats', 'vipUnlockStages', 'vipResetProgress',
  'cloudConnect', 'cloudConnectWorker', 'cloudDisconnect', 'cloudSyncNow', 'cloudForcePush', 'cloudForcePull', 'getCloudPairingLink',
  'exportSave', 'importSave', 'hover', 'endless',
]);

const MODULES = {
  engine, combat, drafts, progression, storage, i18n, waves, account, cloudSync,
  shell: shellMod, build, meta, audio: audioMod, renderer: rendererMod,
  glRenderer: {createWebGL2BattleRenderer},
};

function detectLanguage() {
  const value = globalThis.navigator?.languages?.[0] || globalThis.navigator?.language || 'zh';
  return String(value).toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

function resultOf(value, reason = 'error') {
  if (value && typeof value === 'object' && typeof value.ok === 'boolean') return value;
  return {ok: false, reason};
}

function integerSlot(index) {
  return Number.isInteger(index) && index >= 0 && index < 10;
}

function exportRunSafe(run) {
  if (typeof engine.exportRun === 'function') return engine.exportRun(run);
  const out = clone(run);
  out.events = [];
  out.accumulator = 0;
  return out;
}

function takeEventsSafe(run) {
  if (typeof engine.takeEvents === 'function') return engine.takeEvents(run);
  if (!run || !Array.isArray(run.events)) return [];
  return run.events.splice(0);
}

function profileHash(p) {
  if (!p || typeof p !== 'object') return '';
  const cur = p.currencies || {};
  const gBag = Array.isArray(p.gear?.bag) ? p.gear.bag : [];
  const mBag = Array.isArray(p.gems?.bag) ? p.gems.bag : [];
  let gSig = gBag.length;
  for (let i = 0; i < gBag.length; i += 1) {
    const it = gBag[i];
    if (it) gSig = (gSig * 31 + it.tier * 7 + (it.rarity?.charCodeAt(0) || 0) + (it.locked ? 3 : 0)) | 0;
  }
  let mSig = mBag.length;
  for (let i = 0; i < mBag.length; i += 1) {
    const gm = mBag[i];
    if (gm) mSig = (mSig * 31 + (gm.affixId?.length || 0) * 13 + (gm.affixId?.charCodeAt(0) || 0) + (gm.rarity?.charCodeAt(0) || 0) + (gm.locked ? 5 : 0)) | 0;
  }
  const socks = GEAR_SLOTS.map((s) => (p.gems?.sockets?.[s] || []).join('.')).join(';');
  const slotLvs = GEAR_SLOTS.map((s) => p.gear?.slotLevels?.[s] ?? 0).join(',');
  const eqGear = GEAR_SLOTS.map((s) => p.gear?.equipped?.[s] || '').join(',');
  const skLvs = SKILL_IDS.map((s) => p.skills?.[s] ?? 1).join(',');
  const starMap = p.campaign?.stars || {};
  let starSum = 0;
  for (const v of Object.values(starMap)) starSum += Number(v) || 0;

  return [
    p.settings?.language || p.language || 'zh',
    p.settings?.sound ? 1 : 0,
    p.settings?.reducedMotion ? 1 : 0,
    p.settings?.renderer === 'canvas2d' ? '2d' : 'gl',
    p.commander?.level ?? 1,
    p.commander?.exp ?? 0,
    cur.coins ?? p.currency ?? 0,
    cur.blueprints ?? 0,
    cur.manuals ?? 0,
    cur.forgingStones ?? 0,
    cur.washSolvent ?? 0,
    cur.wallMats ?? 0,
    cur.keys ?? 0,
    cur.diamonds ?? 0,
    slotLvs,
    eqGear,
    gSig,
    socks,
    mSig,
    skLvs,
    p.bastion?.level ?? 1,
    p.campaign?.highestCleared ?? 0,
    p.campaign?.selectedStage ?? 1,
    starSum,
    Object.keys(p.campaign?.claimedChapterChests || {}).length,
    Object.keys(p.campaign?.claimedStageKeys || {}).length,
    p.patrol?.lastClaimMs ?? 0,
    p.patrol?.sweepsToday ?? 0,
    p.cratePity?.ordinary ?? 0,
    p.cratePity?.radiant ?? 0,
    p.cratePity?.radiantMythic ?? 0,
    p.starterClaimed ? 1 : 0,
    Object.keys(p.claimedMissions || {}).length,
    p.hintDismissed ? 1 : 0,
    p.accountCode || '',
    p.unlimitedDiamonds ? 1 : 0,
  ].join('|');
}

export async function createController(options = {}) {
  const modules = MODULES;
  const injected = options.storage || null;
  const fetchImpl = options.fetch || null;
  const hasCustomCloudDebounce = Number.isFinite(options.cloudDebounceMs);
  const cloudDebounceMs = hasCustomCloudDebounce ? Math.max(0, options.cloudDebounceMs) : 1200;
  let activeCode = options.profile ? null : account.loadActiveCode(injected);
  let recentCodes = account.loadRecentCodes(injected);
  let profile = options.profile || null;
  let run = null;
  let storedRun = null;
  let audio = null;
  let rendererChangeHandler = null;
  let renderStatsProvider = null;
  const settledIds = new Set();
  const ui = {screen: 'menu', selectedSlot: -1, hoverSlot: -1, hoverIntent: '', message: '', exportText: ''};

  function rendererModeOf(prof = profile) {
    if (typeof engine.sanitizeRendererMode === 'function') {
      return engine.sanitizeRendererMode(prof?.settings?.renderer);
    }
    return prof?.settings?.renderer === 'canvas2d' ? 'canvas2d' : 'webgl2';
  }

  function notifyRendererChange() {
    if (typeof rendererChangeHandler !== 'function') return;
    try { rendererChangeHandler(rendererModeOf(profile)); } catch (error) { console.error('[fencefall] renderer switch failed', error); }
  }

  // --- Multi-Provider Cloud Sync State (Cloudflare Workers KV/D1 + GitHub Gist) ---
  let cloudCfg = options.profile
    ? {provider: '', endpoint: cloudSync.normalizeWorkerEndpoint(cloudSync.DEFAULT_CF_WORKER_URL), cfToken: '', cfCode: '', token: '', gistId: '', user: ''}
    : cloudSync.loadCloudConfig(injected);

  function isCloudReadyForActive() {
    if (cloudCfg.provider === 'cloudflare') {
      return Boolean(cloudCfg.endpoint && cloudCfg.cfToken && cloudCfg.cfCode && activeCode === cloudCfg.cfCode);
    }
    if (cloudCfg.provider === 'gist' || (!cloudCfg.provider && cloudCfg.token)) {
      return Boolean(cloudCfg.token);
    }
    return false;
  }

  function hasAnyCloudSession() {
    if (cloudCfg.provider === 'cloudflare') return Boolean(cloudCfg.endpoint && cloudCfg.cfToken && cloudCfg.cfCode);
    return Boolean(cloudCfg.token);
  }

  const cloudState = {
    connected: hasAnyCloudSession(),
    provider: cloudCfg.provider || (cloudCfg.token ? 'gist' : ''),
    endpoint: cloudCfg.endpoint || '',
    cfCode: cloudCfg.cfCode || '',
    status: hasAnyCloudSession() ? 'idle' : 'off',
    user: cloudCfg.provider === 'cloudflare' ? (cloudCfg.cfCode || '') : (cloudCfg.user || ''),
    gistId: cloudCfg.gistId || '',
    lastSyncAt: 0,
    lastDirection: '',
    error: '',
    rev: 0,
    remoteRev: 0,
  };
  let cloudTimer = null;
  let cloudInFlight = null;
  let lastCloudAttemptAt = 0;

  function cloudSnapshot() {
    return {
      connected: cloudState.connected && isCloudReadyForActive(),
      sessionActive: cloudState.connected,
      provider: cloudState.provider,
      endpoint: cloudState.endpoint,
      cfCode: cloudState.cfCode,
      status: cloudState.status,
      user: cloudState.user,
      gistId: cloudState.gistId,
      lastSyncAt: cloudState.lastSyncAt,
      lastDirection: cloudState.lastDirection,
      error: cloudState.error,
      rev: cloudState.rev,
      remoteRev: cloudState.remoteRev,
    };
  }

  function currentStore() {
    return account.scopedStorage(injected, activeCode);
  }

  function isVipActive() {
    return Boolean((activeCode && account.isVipCode(activeCode)) || profile?.unlimitedDiamonds === true);
  }

  function storageCall(name, args) {
    const fn = modules.storage && modules.storage[name];
    if (typeof fn !== 'function') return undefined;
    const store = currentStore();
    return store ? fn(...args, store) : fn(...args);
  }

  function loadProfile() {
    try {
      const loaded = storageCall('loadProfile', []);
      if (loaded && typeof loaded === 'object' && loaded.settings) return loaded;
    } catch (error) {
      console.error('[fencefall] profile load failed', error);
    }
    return null;
  }

  function loadStoredRun() {
    try {
      const loaded = storageCall('loadRun', []);
      if (loaded && typeof loaded === 'object' && Array.isArray(loaded.slots)) return loaded;
    } catch (error) {
      console.error('[fencefall] run load failed', error);
    }
    return null;
  }

  if (!profile) {
    const maker = engine.createProfile || createDefaultProfile;
    profile = loadProfile() || maker(detectLanguage());
    if (activeCode) account.applyAccountEntitlements(profile, activeCode);
  }
  if (profile && typeof profile === 'object') {
    if (!profile.settings || typeof profile.settings !== 'object') profile.settings = {};
    profile.settings.renderer = rendererModeOf(profile);
  }
  storedRun = loadStoredRun();
  if (!storedRun) ui.message = storageCall('legacyRunNotice', []) || '';
  if (storedRun && storedRun.phase === 'playing') storedRun.paused = true;

  function effectiveCloudDebounceMs() {
    if (hasCustomCloudDebounce) return cloudDebounceMs;
    return cloudCfg.provider === 'cloudflare' ? 6000 : cloudDebounceMs;
  }

  function scheduleCloudPush(immediate = false) {
    if (!isCloudReadyForActive()) return;
    if (cloudTimer) {
      clearTimeout(cloudTimer);
      cloudTimer = null;
    }
    const waitMs = effectiveCloudDebounceMs();
    if (immediate || waitMs === 0) {
      void syncCloud('auto');
      return;
    }
    cloudTimer = setTimeout(() => {
      cloudTimer = null;
      void syncCloud('auto');
    }, waitMs);
  }

  function flushCloudPush() {
    if (!cloudTimer || !isCloudReadyForActive()) return;
    clearTimeout(cloudTimer);
    cloudTimer = null;
    void syncCloud('auto');
  }

  function saveProfile({markDirty = true, pushImmediate = false} = {}) {
    try { storageCall('saveProfile', [profile]); } catch (error) { console.error('[fencefall] profile save failed', error); }
    if (markDirty) {
      cloudSync.saveLocalUpdatedAt(activeCode, Date.now(), injected);
      scheduleCloudPush(pushImmediate);
    }
  }
  function saveRun() {
    if (!run) return;
    try { storageCall('saveRun', [exportRunSafe(run)]); } catch (error) { console.error('[fencefall] run save failed', error); }
  }

  function isTerminalPhase(phase) {
    return phase === 'victory' || phase === 'defeat' || phase === 'abandon';
  }

  function translate(key, vars) {
    const language = (profile.settings?.language || profile.language) === 'zh' ? 'zh' : 'en';
    const aliases = {
      'not-planning': 'notPlanning', 'bad-slot': 'invalidSlot', 'no-run': 'noSave', 'bad-choice': 'invalidChoice',
      not_planning: 'notPlanning', hero_protected: 'heroProtected', invalid_slot: 'invalidSlot',
      empty_slot: 'emptySlot', same_slot: 'sameSlot', max_rank: 'maxRank',
      no_rerolls: 'noRerolls', no_draft: 'noSave', bad_index: 'invalidChoice',
      quotaExceeded: 'quota', tooLarge: 'too_large', storageUnavailable: 'storage_unavailable',
      versionMismatch: 'invalid_version', corruptSave: 'invalid_json',
    };
    const lookupKey = aliases[key] || key;
    return i18n.t(language, lookupKey, vars || {});
  }

  function maybeSettle() {
    if (!run || !isTerminalPhase(run.phase)) return null;
    if (run.settlement || settledIds.has(run.runId)) return run.settlement || null;
    settledIds.add(run.runId);
    try {
      const settled = progression.settleRun(profile, run);
      if (profile.settings && profile.campaign?.selectedStage >= 1) {
        profile.settings.expedition = stageIdFor(profile.campaign.selectedStage);
      }
      saveProfile({markDirty: true, pushImmediate: true});
      saveRun();
      return settled;
    } catch (error) {
      console.error('[fencefall] settlement failed', error);
      ui.message = 'error';
      return null;
    }
  }

  function settleTerminal() {
    if (!run) return {ok: false, reason: 'no-run'};
    if (!isTerminalPhase(run.phase)) return {ok: false, reason: 'bad-phase'};
    maybeSettle();
    if (ui.screen === 'battle') ui.screen = 'results';
    return {ok: true, settlement: run.settlement || null};
  }

  function runMeta(fn, ...args) {
    if (typeof fn !== 'function') return {ok: false, reason: 'unavailable'};
    const res = resultOf(fn(profile, ...args));
    if (res.ok) saveProfile();
    return res;
  }

  function perform(action, payload) {
    if (action === 'start') {
      const requested = payload.difficulty || profile.settings?.difficulty || 'normal';
      const difficulty = Object.prototype.hasOwnProperty.call(DIFFICULTIES, requested) ? requested : 'normal';
      profile.settings.difficulty = difficulty;
      const seed = Number.isFinite(Number(payload.seed))
        ? Number(payload.seed) >>> 0
        : Math.floor(Math.random() * 0x100000000) >>> 0;

      const campStage = Number(profile.campaign?.selectedStage);
      const campExp = Number.isInteger(campStage) && campStage >= 1 ? stageIdFor(campStage) : null;
      const settingsExp = typeof profile.settings?.expedition === 'string' && isExpedition(profile.settings.expedition)
        ? profile.settings.expedition
        : null;
      const savedExp = campExp || settingsExp || highestUnlockedStageId(profile);
      const rawStage = payload.expedition ?? payload.stageId ?? payload.stage;
      const requestedId = typeof rawStage === 'number'
        ? stageIdFor(rawStage)
        : (typeof rawStage === 'string' && isExpedition(rawStage) ? rawStage : null);
      const expedition = requestedId || (isStageUnlocked(profile, savedExp) ? savedExp : highestUnlockedStageId(profile));
      if (stageNumber(expedition) > 0 && !isStageUnlocked(profile, expedition)) {
        return {ok: false, reason: 'stageLocked'};
      }
      const sNum = stageNumber(expedition) || 1;
      const runCreator = engine.startRun || engine.createRun || createRunState;
      run = runCreator({
        seed,
        difficulty,
        profile,
        runId: typeof payload.runId === 'string' ? payload.runId : undefined,
        expedition,
        stageId: expedition,
        stage: sNum,
      });
      profile.settings.expedition = expedition;
      if (profile.campaign) profile.campaign.selectedStage = sNum;
      engine.prepare?.(run);
      ui.screen = 'battle';
      ui.selectedSlot = -1;
      ui.hoverSlot = -1;
      ui.hoverIntent = '';
      ui.exportText = '';
      saveProfile();
      saveRun();
      return {ok: true};
    }

    if (action === 'selectStage') {
      const sNum = stageNumber(payload.stage ?? payload.stageId ?? payload.expedition);
      if (sNum <= 0) return {ok: false, reason: 'invalidStage'};
      if (!isStageUnlocked(profile, sNum)) return {ok: false, reason: 'stageLocked'};
      if (profile.campaign) profile.campaign.selectedStage = sNum;
      profile.settings.expedition = stageIdFor(sNum);
      saveProfile();
      return {ok: true, stage: sNum};
    }

    if (action === 'restart') {
      const difficulty = run?.difficulty || profile.settings?.difficulty || 'normal';
      const expedition = typeof run?.expedition === 'string'
        ? run.expedition
        : stageIdFor(run?.stageNum || profile.campaign?.selectedStage || 1);
      return perform('start', {difficulty, seed: payload.seed, expedition});
    }

    if (action === 'resume') {
      if (!run) {
        if (!storedRun) storedRun = loadStoredRun();
        if (!storedRun) return {ok: false, reason: 'noSave'};
        run = storedRun;
        storedRun = null;
        if (run.phase === 'playing') run.paused = true;
        engine.prepare?.(run);
        ui.screen = isTerminalPhase(run.phase) ? 'results' : 'battle';
        return {ok: true, paused: run.paused === true};
      }
      if (run.hiddenPaused) {
        run.hiddenPaused = false;
        ui.screen = 'battle';
        saveRun();
        return {ok: true, paused: run.paused === true};
      }
      run.paused = false;
      ui.screen = 'battle';
      saveRun();
      return {ok: true, paused: false};
    }

    if (action === 'pause') {
      if (!run) return {ok: false, reason: 'no-run'};
      if (isTerminalPhase(run.phase)) return {ok: false, reason: 'bad-phase'};
      if (typeof engine.togglePause === 'function') engine.togglePause(run);
      else run.paused = run.paused !== true;
      saveRun();
      return {ok: true, paused: run.paused};
    }

    if (action === 'abandon') {
      if (!run) return {ok: false, reason: 'no-run'};
      if (typeof engine.abandonRun === 'function') {
        engine.abandonRun(run);
      } else if (!isTerminalPhase(run.phase)) {
        run.phase = 'abandon';
      }
      const res = settleTerminal();
      ui.screen = 'results';
      saveRun();
      return res;
    }

    if (action === 'endless') {
      if (!run) return {ok: false, reason: 'no-run'};
      if (typeof engine.enterEndless === 'function') {
        const outcome = engine.enterEndless(run);
        if (!outcome.ok) return outcome;
      } else {
        run.endless = true;
        run.phase = 'playing';
        run.paused = false;
      }
      ui.screen = 'battle';
      saveRun();
      return {ok: true};
    }

    if (action === 'speed') {
      if (!run) return {ok: false, reason: 'no-run'};
      const value = Number(payload.value);
      if (!PERMITTED_SPEEDS.includes(value)) return {ok: false, reason: 'bad-speed'};
      engine.setSpeed?.(run, value);
      run.speed = value;
      profile.speed = value;
      saveProfile();
      return {ok: true, speed: run.speed};
    }

    if (action === 'language') {
      if (payload.value !== 'en' && payload.value !== 'zh') return {ok: false, reason: 'bad-language'};
      profile.settings.language = payload.value;
      profile.language = payload.value;
      if (globalThis.document?.documentElement) {
        globalThis.document.documentElement.lang = payload.value === 'zh' ? 'zh-CN' : 'en';
      }
      saveProfile();
      return {ok: true};
    }

    if (action === 'sound') {
      const value = typeof payload.value === 'boolean' ? payload.value : profile.settings.sound !== true;
      profile.settings.sound = value;
      profile.muted = !value;
      try {
        audio?.setEnabled?.(value);
        audio?.setMuted?.(!value);
        if (value) {
          const unlocked = audio?.unlock?.();
          if (unlocked && typeof unlocked.then === 'function') {
            unlocked.then(() => syncMusic(true));
          } else {
            syncMusic(true);
          }
        } else {
          syncMusic(true);
        }
      } catch (error) { console.error(error); }
      saveProfile();
      return {ok: true, sound: value};
    }

    if (action === 'reducedMotion') {
      const value = typeof payload.value === 'boolean' ? payload.value : profile.settings.reducedMotion !== true;
      profile.settings.reducedMotion = value;
      saveProfile();
      return {ok: true, reducedMotion: value};
    }

    if (action === 'setRenderer') {
      const res = typeof engine.setRenderer === 'function'
        ? engine.setRenderer(profile, payload)
        : ((payload?.mode === 'webgl2' || payload?.mode === 'canvas2d')
          ? ((profile.settings = profile.settings || {}), (profile.settings.renderer = payload.mode), {ok: true, mode: payload.mode})
          : {ok: false, reason: 'bad-renderer'});
      if (!res.ok) return res;
      saveProfile();
      notifyRendererChange();
      return {ok: true, mode: res.mode};
    }

    if (action === 'screen') {
      if (!SCREENS.includes(payload.name)) return {ok: false, reason: 'bad-screen'};
      if (payload.name === 'battle' && !run) return perform('resume');
      if (payload.name === 'results' && !run) return {ok: false, reason: 'no-run'};
      if (payload.name !== 'battle' && ui.screen === 'battle' && run && run.phase === 'playing') {
        run.paused = true;
      }
      ui.screen = payload.name;
      return {ok: true};
    }

    if (action === 'hover') {
      ui.hoverSlot = integerSlot(payload.index) ? payload.index : -1;
      const intent = payload.intent;
      ui.hoverIntent = ui.hoverSlot >= 0 && (intent === 'empty' || intent === 'swap' || intent === 'illegal') ? intent : '';
      return {ok: true};
    }

    if (action === 'manualAim') {
      if (!run) return {ok: false, reason: 'no-run'};
      const active = Boolean(payload.active);
      const x = Number.isFinite(Number(payload.x)) ? Number(payload.x) : 180;
      const y = Number.isFinite(Number(payload.y)) ? Number(payload.y) : 256;
      if (typeof engine.setManualAim === 'function') {
        engine.setManualAim(run, active, x, y);
      } else {
        run.manualAim = {active, x, y};
      }
      return {ok: true};
    }

    if (action === 'setTargeting') {
      if (!run) return {ok: false, reason: 'no-run'};
      if (typeof engine.setTargetMode === 'function') {
        const res = resultOf(engine.setTargetMode(run, payload.mode, payload.index));
        if (res.ok) saveRun();
        return res;
      }
      if (typeof combat.setTargeting === 'function') {
        const res = resultOf(combat.setTargeting(run, payload.index, payload.mode));
        if (res.ok) {
          if (run.hero && payload.mode) run.hero.targeting = payload.mode;
          saveRun();
        }
        return res;
      }
      if (run.hero && payload.mode) run.hero.targeting = payload.mode;
      saveRun();
      return {ok: true};
    }

    if (action === 'chooseDraft') return chooseDraft(payload.index);

    if (action === 'rerollDraft') {
      if (!run) return {ok: false, reason: 'no-run'};
      const fn = engine.rerollDraft || drafts.rerollDraft;
      if (typeof fn !== 'function') return {ok: false, reason: 'unavailable'};
      const res = resultOf(fn(run), 'noRerolls');
      if (res.ok) saveRun();
      return res;
    }

    if (action === 'claimEliteRoulette') {
      if (!run) return {ok: false, reason: 'no-run'};
      const fn = engine.claimEliteRoulette || drafts.claimEliteRoulette;
      if (typeof fn === 'function') {
        const res = resultOf(fn(run));
        if (res.ok) saveRun();
        return res;
      }
      if (run.eliteRoulette) {
        run.eliteRoulette.resolved = true;
        run.eliteRoulette = null;
      }
      if (run.phase === 'roulette') run.phase = 'playing';
      run.paused = false;
      saveRun();
      return {ok: true};
    }

    if (action === 'selectSlot') {
      if (!run) return {ok: false, reason: 'no-run'};
      const index = payload.index;
      if (index === -1) { ui.selectedSlot = -1; return {ok: true, index: -1}; }
      if (!integerSlot(index)) return {ok: false, reason: 'bad-slot'};
      if (!run.slots?.[index]?.unit) { ui.selectedSlot = -1; return {ok: true, index: -1}; }
      ui.selectedSlot = ui.selectedSlot === index ? -1 : index;
      return {ok: true, index: ui.selectedSlot};
    }

    if (action === 'triggerOverdrive') {
      if (!run) return {ok: false, reason: 'not_ready'};
      const fn = engine.triggerOverdrive || combat.triggerOverdrive;
      if (typeof fn !== 'function') return {ok: false, reason: 'not_ready'};
      const res = resultOf(fn(run), 'not_ready');
      if (res.ok) saveRun();
      return res;
    }

    if (action === 'dismissHint') {
      profile.hintDismissed = true;
      saveProfile();
      return {ok: true};
    }

    // --- Wave-1 Meta Progression Actions ---
    if (action === 'reinforceSlot') return runMeta(progression.reinforceGearSlot, payload.slot);
    if (action === 'equipGear' || action === 'equip') return runMeta(progression.equipGearItem, payload.itemId || payload.id);
    if (action === 'autoEquipBest') return runMeta(progression.autoEquipBest);
    if (action === 'toggleGearLock') return runMeta(progression.toggleGearLock, payload.itemId || payload.id);
    if (action === 'salvageGear') return runMeta(progression.salvageGearItem, payload.itemId || payload.id);
    if (action === 'salvageAllLowerGear') return runMeta(progression.salvageAllLowerGear);
    if (action === 'forgeSlot') return runMeta(progression.forgeGearSlot, payload.slot);

    if (action === 'equipGem') {
      return runMeta(progression.equipGem, payload.slot, payload.socketIdx, payload.gemId || payload.id);
    }
    if (action === 'unequipGem') {
      if (payload.slot != null && Number.isInteger(payload.socketIdx)) {
        return runMeta(progression.unequipGem, payload.slot, payload.socketIdx);
      }
      return runMeta(progression.unequipGem, payload.gemId || payload.id);
    }
    if (action === 'toggleGemLock') return runMeta(progression.toggleGemLock, payload.gemId || payload.id);
    if (action === 'synthesizeGems') return runMeta(progression.synthesizeGems, payload);
    if (action === 'autoSynthesizeGems') return runMeta(progression.autoSynthesizeAllGems);
    if (action === 'washGem') return runMeta(progression.washGem, payload.gemId || payload.id);
    if (action === 'openSupplyCrate') {
      return runMeta(progression.openSupplyCrate, payload.tier || 'ordinary', payload.count || 1, payload);
    }

    if (action === 'upgradeSkill') return runMeta(progression.upgradeSkill, payload.skillId || payload.id);
    if (action === 'upgradeBastion') return runMeta(progression.upgradeBastion);

    if (action === 'claimChapterChest') {
      return runMeta(progression.claimChapterStarChest, payload.chapterIdx, payload.milestone);
    }
    if (action === 'claimStageKey') return runMeta(progression.claimStageKeyMilestone, payload.stageMilestone);
    if (action === 'claimPatrol') return runMeta(progression.claimIdlePatrol);
    if (action === 'quickSweep') return runMeta(progression.performQuickSweep);
    if (action === 'claimStarterPack') return runMeta(progression.claimStarterPack);
    if (action === 'claimMission') return runMeta(progression.claimMission, payload.id || payload.missionId);

    if (action === 'loginCode') return loginWithInput(payload.input ?? payload.code);
    if (action === 'logoutAccount') return logoutToGuest();
    if (action === 'getSyncLink') return generateSyncLink(payload.baseUrl);
    if (action === 'vipTopUpMats') return runVipTool('mats');
    if (action === 'vipUnlockStages') return runVipTool('unlock');
    if (action === 'vipResetProgress') return runVipTool('reset');

    if (action === 'cloudConnect') return connectCloudSync(payload.token ?? payload.input);
    if (action === 'cloudConnectWorker') return connectCloudWorker(payload);
    if (action === 'cloudDisconnect') return disconnectCloudSync();
    if (action === 'cloudSyncNow') return triggerCloudSync('auto');
    if (action === 'cloudForcePush') return triggerCloudSync('push');
    if (action === 'cloudForcePull') return triggerCloudSync('pull');
    if (action === 'getCloudPairingLink') return generateCloudPairingLink(payload.baseUrl);

    if (action === 'move' || action === 'dragDrop') return {ok: false, reason: 'heroFixed'};
    if (action === 'exportSave') return exportCurrent();
    if (action === 'importSave') return importCurrent(payload.text);
    return {ok: false, reason: 'unknown-action'};
  }

  function syncAudioAndLang() {
    const lang = (profile.settings?.language || profile.language) === 'zh' ? 'zh' : 'en';
    if (globalThis.document?.documentElement) {
      globalThis.document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    }
    try {
      const soundOn = profile.settings?.sound === true;
      audio?.setEnabled?.(soundOn);
      audio?.setMuted?.(!soundOn);
      syncMusic(true);
    } catch { /* ignore */ }
    notifyRendererChange();
  }

  function applyRemoteProfile(remoteProfile, remoteUpdatedAt, remoteRev = undefined) {
    if (!remoteProfile || typeof remoteProfile !== 'object') return false;
    try {
      const savePayload = storage.exportSave(remoteProfile, null);
      const store = currentStore();
      const imported = store ? storage.importSave(savePayload, store) : storage.importSave(savePayload);
      if (!imported?.ok || !imported.profile) return false;
      profile = imported.profile;
      account.applyAccountEntitlements(profile, activeCode);
      saveProfile({markDirty: false});
      cloudSync.saveLocalSyncMeta(activeCode, {
        updatedAt: remoteUpdatedAt || Date.now(),
        rev: Number.isFinite(Number(remoteRev)) ? Number(remoteRev) : undefined,
      }, injected);
      if (ui.screen !== 'battle') {
        run = null;
        storedRun = null;
        settledIds.clear();
      }
      syncAudioAndLang();
      return true;
    } catch (error) {
      console.error('[fencefall] apply remote profile failed', error);
      return false;
    }
  }

  async function syncCloud(mode = 'auto', {forceNew = false} = {}) {
    if (!isCloudReadyForActive()) {
      return {ok: false, reason: 'cloudNotConnected'};
    }
    if (cloudInFlight) {
      if (mode === 'auto' && !forceNew) return cloudInFlight;
      try { await cloudInFlight; } catch { /* proceed with fresh sync */ }
    }

    const syncCode = activeCode;
    const provider = cloudCfg.provider === 'cloudflare' ? 'cloudflare' : 'gist';
    const localMeta = cloudSync.loadLocalSyncMeta(syncCode, injected);
    lastCloudAttemptAt = Date.now();
    cloudState.status = 'syncing';
    cloudState.error = '';
    cloudState.rev += 1;

    const task = (async () => {
      try {
        const res = provider === 'cloudflare'
          ? await cloudSync.syncWithWorker({
              endpoint: cloudCfg.endpoint,
              token: cloudCfg.cfToken,
              code: syncCode,
              profile,
              localUpdatedAt: localMeta.updatedAt,
              localRev: localMeta.rev,
              mode,
              fetchImpl,
            })
          : await cloudSync.syncWithGist({
              token: cloudCfg.token,
              gistId: cloudCfg.gistId,
              code: syncCode,
              profile,
              localUpdatedAt: localMeta.updatedAt,
              mode,
              fetchImpl,
            });

        if (!res?.ok) {
          cloudState.status = 'error';
          cloudState.error = res?.reason || 'cloudApiError';
          cloudState.rev += 1;
          return res || {ok: false, reason: 'cloudApiError'};
        }

        if (provider === 'gist') {
          if (res.gistId && res.gistId !== cloudCfg.gistId) cloudCfg.gistId = res.gistId;
          if (res.user && res.user !== cloudCfg.user) cloudCfg.user = res.user;
          cloudSync.saveCloudConfig(cloudCfg, injected);
          cloudState.gistId = cloudCfg.gistId;
          cloudState.user = cloudCfg.user;
        } else {
          cloudState.user = cloudCfg.cfCode || syncCode || '';
          if (Number.isFinite(Number(res.rev))) cloudState.remoteRev = Number(res.rev);
        }

        // Guard against switching accounts mid-flight
        if (syncCode === activeCode && res.direction === 'pulled' && res.remoteProfile) {
          if (ui.screen !== 'battle' || mode === 'pull') {
            applyRemoteProfile(res.remoteProfile, res.updatedAt, res.rev);
          }
        } else if (syncCode === activeCode && (res.updatedAt || Number.isFinite(Number(res.rev)))) {
          cloudSync.saveLocalSyncMeta(syncCode, {
            updatedAt: res.updatedAt,
            rev: Number.isFinite(Number(res.rev)) ? Number(res.rev) : undefined,
          }, injected);
        }

        cloudState.status = 'synced';
        cloudState.lastSyncAt = Date.now();
        cloudState.lastDirection = res.direction || 'noop';
        cloudState.error = '';
        cloudState.rev += 1;
        return {
          ok: true,
          provider,
          direction: res.direction,
          conflictResolved: Boolean(res.conflictResolved),
          user: cloudState.user,
          gistId: cloudState.gistId,
          updatedAt: res.updatedAt,
          rev: res.rev,
        };
      } catch (error) {
        console.error('[fencefall] cloud sync failed', error);
        cloudState.status = 'error';
        cloudState.error = provider === 'cloudflare' ? 'cfNetworkError' : 'cloudNetworkError';
        cloudState.rev += 1;
        return {ok: false, reason: cloudState.error};
      } finally {
        cloudInFlight = null;
      }
    })();

    cloudInFlight = task;
    return task;
  }

  function connectCloudWorker({endpoint, code, pin} = {}) {
    const cleanEp = cloudSync.normalizeWorkerEndpoint(
      typeof endpoint === 'string' && endpoint.trim()
        ? endpoint
        : (cloudCfg.endpoint || cloudSync.DEFAULT_CF_WORKER_URL),
    );
    if (!cleanEp) return {ok: false, reason: 'cfInvalidEndpoint'};

    const normCode = account.normalizeCode(typeof code === 'string' && code.trim() ? code : (activeCode || ''));
    if (!normCode) return {ok: false, reason: 'invalidCode'};

    if (!cloudSync.isValidCloudPin(pin)) return {ok: false, reason: 'cfInvalidPin'};

    // Remember endpoint immediately so it stays prefilled if auth fails
    cloudCfg.endpoint = cleanEp;
    cloudSync.saveCloudConfig({endpoint: cleanEp}, injected);
    cloudState.endpoint = cleanEp;
    cloudState.status = 'syncing';
    cloudState.error = '';
    cloudState.rev += 1;

    const promise = (async () => {
      const auth = await cloudSync.authenticateWithWorker({
        endpoint: cleanEp,
        code: normCode,
        pin,
        fetchImpl,
      });
      if (!auth?.ok) {
        cloudState.status = 'error';
        cloudState.error = auth?.reason || 'cloudApiError';
        cloudState.rev += 1;
        return auth || {ok: false, reason: 'cloudApiError'};
      }

      if (normCode !== activeCode) {
        loginWithInput(normCode);
      }

      cloudCfg = {
        ...cloudCfg,
        provider: 'cloudflare',
        endpoint: cleanEp,
        cfToken: auth.token,
        cfCode: normCode,
      };
      cloudSync.saveCloudConfig(cloudCfg, injected);
      cloudState.connected = true;
      cloudState.provider = 'cloudflare';
      cloudState.endpoint = cleanEp;
      cloudState.cfCode = normCode;
      cloudState.user = normCode;
      cloudState.status = 'syncing';
      cloudState.error = '';
      cloudState.rev += 1;

      const synced = await syncCloud('auto', {forceNew: true});
      return {
        ...synced,
        registered: auth.registered,
        code: normCode,
        provider: 'cloudflare',
      };
    })();

    return {ok: true, connecting: true, provider: 'cloudflare', code: normCode, promise};
  }

  function connectCloudSync(rawInput) {
    const parsed = cloudSync.parseCloudPairingInput(rawInput);
    if (!parsed.ok) return {ok: false, reason: parsed.reason || 'cloudInvalidToken'};

    if (parsed.provider === 'cloudflare') {
      if (parsed.code && parsed.code !== activeCode) {
        loginWithInput(parsed.code);
      }
      cloudCfg = {
        ...cloudCfg,
        provider: 'cloudflare',
        endpoint: parsed.endpoint,
        cfToken: parsed.token,
        cfCode: parsed.code,
      };
      cloudSync.saveCloudConfig(cloudCfg, injected);
      cloudState.connected = true;
      cloudState.provider = 'cloudflare';
      cloudState.endpoint = parsed.endpoint;
      cloudState.cfCode = parsed.code;
      cloudState.user = parsed.code;
      cloudState.status = 'syncing';
      cloudState.error = '';
      cloudState.rev += 1;
      const promise = syncCloud('auto', {forceNew: true});
      return {ok: true, connecting: true, provider: 'cloudflare', code: activeCode, promise};
    }

    if (parsed.code && parsed.code !== activeCode) {
      loginWithInput(parsed.code);
    }
    cloudCfg = {
      ...cloudCfg,
      provider: 'gist',
      token: parsed.token,
      gistId: parsed.token === cloudCfg.token ? cloudCfg.gistId : '',
      user: parsed.token === cloudCfg.token ? cloudCfg.user : '',
    };
    cloudSync.saveCloudConfig(cloudCfg, injected);
    cloudState.connected = true;
    cloudState.provider = 'gist';
    cloudState.status = 'syncing';
    cloudState.gistId = cloudCfg.gistId;
    cloudState.user = cloudCfg.user;
    cloudState.error = '';
    cloudState.rev += 1;
    const promise = syncCloud('auto', {forceNew: true});
    return {ok: true, connecting: true, provider: 'gist', code: activeCode, promise};
  }

  function disconnectCloudSync() {
    if (cloudTimer) {
      clearTimeout(cloudTimer);
      cloudTimer = null;
    }
    const rememberedEndpoint = cloudCfg.endpoint || cloudSync.normalizeWorkerEndpoint(cloudSync.DEFAULT_CF_WORKER_URL);
    cloudCfg = {provider: '', endpoint: rememberedEndpoint, cfToken: '', cfCode: '', token: '', gistId: '', user: ''};
    cloudSync.clearCloudConfig(injected, {keepEndpoint: true});
    cloudState.connected = false;
    cloudState.provider = '';
    cloudState.endpoint = rememberedEndpoint;
    cloudState.cfCode = '';
    cloudState.status = 'off';
    cloudState.user = '';
    cloudState.gistId = '';
    cloudState.lastSyncAt = 0;
    cloudState.lastDirection = '';
    cloudState.error = '';
    cloudState.remoteRev = 0;
    cloudState.rev += 1;
    return {ok: true};
  }

  function triggerCloudSync(mode = 'auto') {
    if (!isCloudReadyForActive()) return {ok: false, reason: 'cloudNotConnected'};
    const promise = syncCloud(mode);
    return {ok: true, mode, promise};
  }

  function generateCloudPairingLink(baseUrl) {
    if (!isCloudReadyForActive()) return {ok: false, reason: 'cloudNotConnected'};
    const href = typeof baseUrl === 'string' && baseUrl
      ? baseUrl
      : (globalThis.location?.href || 'https://chuqonu.github.io/fencefall/');
    const url = cloudCfg.provider === 'cloudflare'
      ? cloudSync.buildCloudflarePairingUrl(href, {
          endpoint: cloudCfg.endpoint,
          token: cloudCfg.cfToken,
          code: cloudCfg.cfCode || activeCode,
        })
      : cloudSync.buildCloudPairingUrl(href, cloudCfg.token, activeCode);
    if (!url) return {ok: false, reason: 'cloudNotConnected'};
    return {ok: true, url, code: activeCode, provider: cloudCfg.provider || 'gist'};
  }

  function loginWithInput(rawInput) {
    // Allow pasting a Cloudflare (#cfsync=...) or GitHub (#ghsync=...) Cloud Pairing link directly into the login box!
    if (typeof rawInput === 'string' && (rawInput.includes('#cfsync=') || rawInput.includes('#ghsync='))) {
      const paired = cloudSync.parseCloudPairingInput(rawInput);
      if (paired.ok) {
        if (paired.code) loginWithInput(paired.code);
        const conn = connectCloudSync(rawInput);
        return {ok: true, code: activeCode, synced: true, vip: isVipActive(), cloud: true, provider: paired.provider, promise: conn.promise};
      }
    }

    const parsed = account.parseLoginInput(rawInput);
    if (parsed.kind === 'invalid') return {ok: false, reason: 'invalidCode'};

    const prevLang = (profile.settings?.language || profile.language) === 'en' ? 'en' : 'zh';
    const prevSound = profile.settings?.sound !== false;
    const prevMotion = profile.settings?.reducedMotion === true;
    const prevRenderer = rendererModeOf(profile);

    if (parsed.kind === 'sync') {
      activeCode = parsed.code || null;
      account.saveActiveCode(activeCode, injected);
      if (activeCode) recentCodes = account.rememberCode(activeCode, injected);

      const candidate = parsed.profile;
      const savePayload = storage.exportSave(candidate, null);
      const store = currentStore();
      const imported = store ? storage.importSave(savePayload, store) : storage.importSave(savePayload);
      if (!imported?.ok) return {ok: false, reason: imported?.reason || 'invalidSave'};
      profile = imported.profile;
      account.applyAccountEntitlements(profile, activeCode);
      saveProfile({markDirty: true, pushImmediate: true});
      run = null;
      storedRun = null;
      settledIds.clear();
      ui.screen = 'menu';
      ui.selectedSlot = -1;
      ui.exportText = '';
      syncAudioAndLang();
      return {ok: true, code: activeCode, synced: true, vip: isVipActive()};
    }

    activeCode = parsed.code;
    account.saveActiveCode(activeCode, injected);
    recentCodes = account.rememberCode(activeCode, injected);

    const existing = loadProfile();
    if (existing) {
      profile = existing;
    } else {
      const maker = engine.createProfile || createDefaultProfile;
      profile = maker(prevLang);
      profile.settings.sound = prevSound;
      profile.muted = !prevSound;
      profile.settings.reducedMotion = prevMotion;
      profile.settings.renderer = prevRenderer;
    }
    account.applyAccountEntitlements(profile, activeCode);
    // Do NOT mark brand-new untouched accounts dirty so cloud auto-pull restores progress instead of overwriting it!
    saveProfile({markDirty: false});

    run = null;
    storedRun = loadStoredRun();
    if (storedRun && storedRun.phase === 'playing') storedRun.paused = true;
    settledIds.clear();
    ui.screen = 'menu';
    ui.selectedSlot = -1;
    ui.exportText = '';
    syncAudioAndLang();
    if (isCloudReadyForActive()) void syncCloud('auto');
    return {ok: true, code: activeCode, synced: false, vip: isVipActive()};
  }

  function logoutToGuest() {
    const prevLang = (profile.settings?.language || profile.language) === 'en' ? 'en' : 'zh';
    activeCode = null;
    account.saveActiveCode(null, injected);
    const maker = engine.createProfile || createDefaultProfile;
    profile = loadProfile() || maker(prevLang);
    account.applyAccountEntitlements(profile, null);
    run = null;
    storedRun = loadStoredRun();
    if (storedRun && storedRun.phase === 'playing') storedRun.paused = true;
    settledIds.clear();
    ui.screen = 'menu';
    ui.selectedSlot = -1;
    ui.exportText = '';
    syncAudioAndLang();
    if (isCloudReadyForActive()) void syncCloud('auto');
    return {ok: true, code: null, vip: false};
  }

  function generateSyncLink(baseUrl) {
    const href = typeof baseUrl === 'string' && baseUrl
      ? baseUrl
      : (globalThis.location?.href || 'https://chuqonu.github.io/fencefall/');
    const {url, token} = account.buildSyncUrl(href, activeCode, profile);
    return {ok: true, url, token, code: activeCode};
  }

  function runVipTool(kind) {
    if (!isVipActive()) return {ok: false, reason: 'vipOnly'};
    if (kind === 'mats') account.vipTopUpMaterials(profile);
    else if (kind === 'unlock') account.vipUnlockStages(profile);
    else if (kind === 'reset') {
      account.vipResetProgress(profile, activeCode);
      run = null;
      storedRun = null;
      try { storageCall('clearRun', []); } catch { /* ignore */ }
    } else {
      return {ok: false, reason: 'unknown-action'};
    }
    saveProfile({markDirty: true, pushImmediate: kind === 'reset'});
    return {ok: true, kind};
  }

  function chooseDraft(index) {
    if (!run) return {ok: false, reason: 'no-run'};
    if (run.phase !== 'draft' || !run.draft || !Array.isArray(run.draft.options)) return {ok: false, reason: 'bad-phase'};
    if (!Number.isInteger(index) || index < 0 || index >= run.draft.options.length) return {ok: false, reason: 'bad-choice'};
    const fn = engine.chooseDraftOption || drafts.chooseDraft || drafts.chooseDraftOption;
    if (typeof fn !== 'function') return {ok: false, reason: 'unavailable'};
    const choice = resultOf(fn(run, index));
    if (choice.ok) saveRun();
    return choice;
  }

  function exportCurrent() {
    const store = currentStore();
    const callExport = (runArg) => (
      store
        ? storage.exportSave(profile, runArg, store)
        : storage.exportSave(profile, runArg)
    );
    try {
      let text;
      try {
        text = callExport(run ? exportRunSafe(run) : null);
      } catch {
        text = callExport(null);
      }
      if (typeof text !== 'string') return {ok: false, reason: 'exportSave'};
      ui.exportText = text;
      return {ok: true, text};
    } catch (error) {
      console.error(error);
      return {ok: false, reason: 'exportSave'};
    }
  }

  function importCurrent(text) {
    if (typeof text !== 'string' || text.length === 0) return {ok: false, reason: 'importEmpty'};
    try {
      const store = currentStore();
      const imported = store ? storage.importSave(text, store) : storage.importSave(text);
      const parsed = resultOf(imported, 'invalidSave');
      if (!parsed.ok) return parsed;
      if (imported.profile && typeof imported.profile === 'object') profile = imported.profile;
      else {
        const loaded = loadProfile();
        if (loaded) profile = loaded;
      }
      if (activeCode) account.applyAccountEntitlements(profile, activeCode);
      if (profile && typeof profile === 'object') {
        if (!profile.settings || typeof profile.settings !== 'object') profile.settings = {};
        profile.settings.renderer = rendererModeOf(profile);
      }
      const nextRun = imported.run && typeof imported.run === 'object' ? imported.run : loadStoredRun();
      if (nextRun) {
        run = nextRun;
        if (run.phase === 'playing') run.paused = true;
        engine.prepare?.(run);
        ui.screen = isTerminalPhase(run.phase) ? 'results' : 'battle';
      } else {
        run = null;
        storedRun = null;
      }
      if (imported.notice) { run = null; storedRun = null; ui.screen = 'menu'; }
      syncAudioAndLang();
      return {ok: true, notice: imported.notice};
    } catch (error) {
      console.error(error);
      return {ok: false, reason: 'invalidSave'};
    }
  }

  const UPGRADE_SFX_ACTIONS = new Set([
    'reinforceSlot', 'forgeSlot', 'upgradeSkill', 'upgradeBastion', 'claimStarterPack',
    'claimChapterChest', 'claimStageKey', 'claimPatrol', 'quickSweep',
  ]);
  const SYNTH_SFX_ACTIONS = new Set(['synthesizeGems', 'autoSynthesizeGems', 'washGem']);
  const EQUIP_SFX_ACTIONS = new Set(['autoEquipBest', 'equipGear', 'equip', 'equipGem']);
  const RARITY_RANK = ['common', 'fine', 'rare', 'epic', 'legendary', 'mythic', 'supreme'];

  function bestLootRarity(outcome) {
    let bestIdx = 0;
    for (const list of [outcome?.gems, outcome?.gear]) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        const idx = RARITY_RANK.indexOf(item?.rarity);
        if (idx > bestIdx) bestIdx = idx;
      }
    }
    return RARITY_RANK[bestIdx] || 'rare';
  }

  function computeMusicMode() {
    if (globalThis.document?.hidden) return 'silent';
    if (profile.settings?.sound !== true) return 'silent';
    if (ui.screen === 'results') return 'silent';
    if (ui.screen !== 'battle') return 'menu';
    const state = run || storedRun;
    if (!state || state.paused || state.hiddenPaused) return 'silent';
    if (isTerminalPhase(state.phase)) return 'silent';
    if (state.phase === 'draft' || state.phase === 'roulette' || (state.eliteRoulette && !state.eliteRoulette.resolved)) {
      return 'draft';
    }
    const hasBoss = Array.isArray(state.enemies) && state.enemies.some((e) => e && !e.dead && (e.isBoss || String(e.kind || '').startsWith('boss_')));
    if (hasBoss || waves.bossApproaching?.(state)) return 'boss';
    return 'battle';
  }

  let lastMusicMode = '';

  function syncMusic(force = false) {
    if (!audio) return;
    const next = computeMusicMode();
    if (!force && next === lastMusicMode) return;
    lastMusicMode = next;
    try {
      if (typeof audio.updateBgm === 'function') audio.updateBgm(next);
      else audio.setMusicMode?.(next);
    } catch (error) { console.error(error); }
  }

  function act(action, payload = {}) {
    let outcome;
    try {
      outcome = perform(action, payload || {});
    } catch (error) {
      console.error('[fencefall] action failed', action, error);
      outcome = {ok: false, reason: 'error'};
    }
    if (action !== 'manualAim' && action !== 'hover') {
      if (!outcome.ok) ui.message = outcome.reason || 'error';
      else ui.message = outcome.notice || '';
      const audioHint = {reducedMotion: profile.settings.reducedMotion === true};
      try {
        if (!outcome.ok) {
          audio?.playEvents?.([{type: 'ui', cue: 'error', time: 0}], audioHint);
        } else if (action === 'claimEliteRoulette') {
          audio?.playRouletteJackpot?.();
        } else if (action === 'claimMission') {
          if (typeof audio?.playMissionClaim === 'function') audio.playMissionClaim();
          else audio?.playEvents?.([{type: 'mission_claim', time: 0}], audioHint);
        } else if (action === 'openSupplyCrate') {
          const rarity = bestLootRarity(outcome);
          if (typeof audio?.playCrateOpen === 'function') audio.playCrateOpen(rarity);
          else audio?.playGemSynth?.();
        } else if (EQUIP_SFX_ACTIONS.has(action)) {
          if (typeof audio?.playEquip === 'function') audio.playEquip();
          else if (typeof audio?.playUiClick === 'function') audio.playUiClick();
          else audio?.playEvents?.([{type: 'ui', cue: 'equip', time: 0}], audioHint);
        } else if (SYNTH_SFX_ACTIONS.has(action)) {
          audio?.playGemSynth?.();
        } else if (UPGRADE_SFX_ACTIONS.has(action)) {
          audio?.playUpgrade?.();
        } else if (action !== 'sound' && action !== 'triggerOverdrive' && action !== 'dismissHint') {
          if (typeof audio?.playUiClick === 'function') audio.playUiClick();
          else audio?.playEvents?.([{type: 'ui', time: 0}], audioHint);
        }
      } catch { /* ignore */ }
      syncMusic();
    }
    return outcome;
  }

  return {
    getState: () => run || storedRun,
    getProfile: () => profile,
    getAccount: () => ({
      code: activeCode,
      vip: isVipActive(),
      recentCodes: recentCodes.slice(),
      cloud: cloudSnapshot(),
    }),
    getCloudSync: cloudSnapshot,
    syncCloud,
    flushCloudPush,
    connectCloud: connectCloudSync,
    connectCloudWorker,
    disconnectCloud: disconnectCloudSync,
    t: translate,
    act,
    getUI: () => ({
      screen: ui.screen,
      selectedSlot: ui.selectedSlot,
      hoverSlot: ui.hoverSlot,
      hoverIntent: ui.hoverIntent || '',
      message: ui.message,
      exportText: ui.exportText,
    }),
    setAudio(instance) {
      audio = instance || null;
      lastMusicMode = '';
      try {
        const on = profile.settings.sound === true;
        audio?.setEnabled?.(on);
        audio?.setMuted?.(!on);
        syncMusic(true);
      } catch (error) { console.error(error); }
    },
    unlockAudio() {
      try {
        const res = audio?.unlock?.();
        if (res && typeof res.then === 'function') res.then(() => syncMusic());
        else syncMusic();
      } catch (error) { console.error(error); }
    },
    syncMusic,
    publish(events) {
      if (!events?.length || !audio) return;
      try {
        if (typeof audio.consumeEvents === 'function') audio.consumeEvents(events);
        else audio.playEvents?.(events, {reducedMotion: profile.settings.reducedMotion === true});
      } catch (error) { console.error(error); }
    },
    settleTerminal,
    getRenderStats() {
      if (typeof renderStatsProvider === 'function') {
        try { return renderStatsProvider(); } catch (error) { console.error(error); }
      }
      const stateNow = run || storedRun;
      return {
        backend: 'canvas2d',
        requested: rendererModeOf(profile),
        ready: false,
        fps: 0,
        drawCalls: 0,
        lights: 0,
        particles: 0,
        actors: Array.isArray(stateNow?.enemies) ? stateNow.enemies.length : 0,
        dpr: Number((globalThis.devicePixelRatio || 1).toFixed(2)),
        hdr: false,
        frameMs: 0,
        cameraReady: false,
        fallbackReason: 'headless',
      };
    },
    setRendererBridge(bridge) {
      rendererChangeHandler = typeof bridge?.onChange === 'function' ? bridge.onChange : null;
      renderStatsProvider = typeof bridge?.getStats === 'function' ? bridge.getStats : null;
    },
    integration: () => ({
      engine: engine.integrationInfo?.() || {contract: 4},
      modules: Object.fromEntries(Object.entries(MODULES).map(([k, v]) => [k, !!v])),
    }),
  };
}

function clear(node) {
  if (node) node.replaceChildren();
}

function mountShell(root, api) {
  try {
    const mounted = shellMod.mountShell(root, api);
    return mounted?.canvas ? mounted : null;
  } catch (error) {
    console.error('[fencefall] shell unavailable', error);
    return null;
  }
}

async function mount() {
  const root = document.getElementById('app');
  if (!root) return;
  const api = await createController();

  // Support 1-tap bookmark/cross-device links:
  //   ?code=CHUQONU
  //   ?code=CHUQONU&sync=FFSYNC1...
  //   ?code=CHUQONU#cfsync=<payload> (hash-only Cloudflare Worker pairing — stripped immediately)
  //   ?code=CHUQONU#ghsync=<token>   (hash-only GitHub Gist auto cloud pairing — stripped immediately)
  let cloudConnectedFromHash = false;
  if (typeof window !== 'undefined' && (window.location?.search || window.location?.hash)) {
    try {
      const fullHref = window.location.href;
      const params = new URLSearchParams(window.location.search || '');
      const syncParam = params.get('sync');
      const codeParam = params.get('code');
      const rawHash = window.location.hash || '';
      const hasCloudHash = rawHash.includes('cfsync=') || rawHash.includes('ghsync=');

      if (syncParam) {
        const res = api.act('loginCode', {input: fullHref});
        if (res?.ok && window.history?.replaceState) {
          const clean = new URL(fullHref);
          clean.searchParams.delete('sync');
          if (res.code) clean.searchParams.set('code', res.code);
          window.history.replaceState(null, '', clean.toString());
        }
      } else if (codeParam) {
        api.act('loginCode', {code: codeParam});
      }

      if (hasCloudHash) {
        const paired = api.connectCloud(fullHref);
        if (paired?.ok) cloudConnectedFromHash = true;
        if (window.history?.replaceState) {
          const clean = new URL(window.location.href);
          clean.hash = '';
          window.history.replaceState(null, '', clean.toString());
        }
      }
    } catch (error) {
      console.error('[fencefall] url account sync failed', error);
    }
  }

  // Trigger background cloud sync on startup when already connected
  if (!cloudConnectedFromHash && api.getCloudSync?.().connected) {
    void api.syncCloud('auto');
  }

  // iOS 26/27 standalone Home Screen Web App guard: suppress Liquid Glass top-edge blur
  // even on already-installed shortcuts that cached the old black-translucent meta tag.
  try {
    const nav = globalThis.navigator;
    const isStandalone = nav?.standalone === true
      || globalThis.matchMedia?.('(display-mode: standalone)')?.matches === true;
    const isIos = /iPhone|iPad|iPod/i.test(String(nav?.userAgent || ''));
    if (isStandalone && isIos && document.documentElement && document.body) {
      document.documentElement.classList.add('is-ios-standalone');
      let guard = document.getElementById('ff-ios-statusbar-guard');
      if (!guard) {
        guard = document.createElement('div');
        guard.id = 'ff-ios-statusbar-guard';
        guard.className = 'ios-statusbar-guard';
        guard.setAttribute('aria-hidden', 'true');
        document.body.appendChild(guard);
      }
      const armGuard = () => {
        if (!guard) return;
        guard.style.top = '5px';
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (guard) guard.style.top = '0px';
          });
        });
      };
      armGuard();
      window.addEventListener?.('pageshow', armGuard);
      document.addEventListener?.('visibilitychange', () => {
        if (!document.hidden) armGuard();
      });
    }
  } catch { /* ignore in non-browser stubs */ }

  const shell = mountShell(root, api);
  if (!shell) return;
  const canvas = shell.canvas;
  const hudCanvas = shell.hudCanvas || null;
  const fieldFrame = canvas?.parentElement || null;

  let glCanvas = null;
  let glRenderer = null;
  let c2dRenderer = null;
  let activeRenderer = null;
  let activeBackend = 'canvas2d';
  let fallbackReason = '';
  let lastDrawnScreen = '';
  let c2dFrameMs = 16.6;
  let c2dFps = 60;
  let lastC2dFrameAt = null;

  const clearCanvas2D = (node) => {
    if (!node || typeof node.getContext !== 'function') return;
    try {
      const ctx2d = node.getContext('2d');
      if (ctx2d) {
        ctx2d.setTransform?.(1, 0, 0, 1, 0, 0);
        ctx2d.clearRect?.(0, 0, node.width || ARENA.width, node.height || ARENA.height);
      }
    } catch { /* ignore */ }
  };

  const resetGlCanvas = () => {
    if (glCanvas && glCanvas.parentElement) {
      try { glCanvas.parentElement.removeChild(glCanvas); } catch { /* ignore */ }
    }
    glCanvas = null;
  };

  const ensureGlCanvas = () => {
    if (glCanvas && glCanvas.parentElement === fieldFrame) return glCanvas;
    if (!fieldFrame || typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    resetGlCanvas();
    const node = document.createElement('canvas');
    node.id = 'ff-gl-canvas';
    node.className = 'field field-gl';
    node.setAttribute('data-testid', 'field-gl-canvas');
    node.setAttribute('aria-hidden', 'true');
    node.width = ARENA.width;
    node.height = ARENA.height;
    node.style.position = 'absolute';
    node.style.inset = '0';
    node.style.width = '100%';
    node.style.height = '100%';
    node.style.display = 'block';
    node.style.pointerEvents = 'none';
    node.style.zIndex = '1';
    if (hudCanvas && hudCanvas.parentElement === fieldFrame) {
      fieldFrame.insertBefore(node, hudCanvas);
    } else {
      fieldFrame.appendChild(node);
    }
    glCanvas = node;
    return glCanvas;
  };

  const ensureCanvas2DRenderer = () => {
    if (c2dRenderer) return c2dRenderer;
    if (canvas && typeof rendererMod.createRenderer === 'function') {
      try {
        c2dRenderer = rendererMod.createRenderer(canvas);
      } catch (error) {
        console.error('[fencefall] canvas2d renderer init failed', error);
        c2dRenderer = null;
      }
    }
    return c2dRenderer;
  };

  const activateCanvas2D = (reason = '') => {
    const inst = ensureCanvas2DRenderer();
    activeRenderer = inst;
    activeBackend = 'canvas2d';
    fallbackReason = reason;
    lastC2dFrameAt = null;
    if (glCanvas) glCanvas.style.display = 'none';
    if (hudCanvas) {
      hudCanvas.style.display = 'none';
      clearCanvas2D(hudCanvas);
    }
    if (canvas) {
      canvas.style.opacity = '1';
      if (canvas.dataset) canvas.dataset.rendererBackend = 'canvas2d';
    }
    lastDrawnScreen = '';
    return Boolean(inst);
  };

  const activateWebGL2 = () => {
    if (typeof createWebGL2BattleRenderer !== 'function') {
      activateCanvas2D('webgl2_unavailable');
      return false;
    }
    const existingReady = Boolean(
      glRenderer
      && glCanvas
      && (typeof glRenderer.isReady !== 'function' || glRenderer.isReady())
    );
    if (!existingReady) {
      if (glRenderer) {
        try { glRenderer.dispose?.(); } catch { /* ignore */ }
        glRenderer = null;
      }
      resetGlCanvas();
      const target = ensureGlCanvas();
      if (!target) {
        activateCanvas2D('webgl2_unavailable');
        return false;
      }
      try {
        glRenderer = createWebGL2BattleRenderer(target, hudCanvas);
      } catch (error) {
        console.error('[fencefall] webgl2 renderer init failed, falling back to canvas2d', error);
        glRenderer = null;
      }
    }

    const ready = Boolean(glRenderer && (typeof glRenderer.isReady !== 'function' || glRenderer.isReady()));
    if (!ready) {
      if (glRenderer) {
        try { glRenderer.dispose?.(); } catch { /* ignore */ }
        glRenderer = null;
      }
      resetGlCanvas();
      activateCanvas2D('webgl2_unavailable');
      return false;
    }

    activeRenderer = glRenderer;
    activeBackend = 'webgl2';
    fallbackReason = '';
    if (glCanvas) glCanvas.style.display = 'block';
    if (hudCanvas) hudCanvas.style.display = 'block';
    if (canvas) {
      // Keep shell.canvas transparent in WebGL2 mode so pointer/keyboard listeners stay 100% intact.
      canvas.style.opacity = '0';
      if (canvas.dataset) canvas.dataset.rendererBackend = 'webgl2';
    }
    lastDrawnScreen = '';
    return true;
  };

  const readRenderStats = () => {
    const prof = api.getProfile();
    const requested = prof?.settings?.renderer === 'canvas2d' ? 'canvas2d' : 'webgl2';
    if (activeBackend === 'webgl2' && activeRenderer && typeof activeRenderer.getStats === 'function') {
      const stats = activeRenderer.getStats() || {};
      return {
        ...stats,
        backend: 'webgl2',
        requested,
        ready: typeof activeRenderer.isReady === 'function' ? activeRenderer.isReady() : true,
        fallbackReason: '',
      };
    }
    const stateNow = api.getState();
    const dpr = Number((globalThis.devicePixelRatio || 1).toFixed(2));
    return {
      backend: 'canvas2d',
      requested,
      ready: Boolean(activeRenderer),
      fps: Math.round(c2dFps),
      drawCalls: 0,
      lights: 0,
      particles: 0,
      actors: Array.isArray(stateNow?.enemies) ? stateNow.enemies.length : 0,
      dpr,
      hdr: false,
      frameMs: Number(c2dFrameMs.toFixed(2)),
      cameraReady: true,
      fallbackReason,
    };
  };

  let draw = () => {};

  const syncRendererBackend = (requestedMode) => {
    const desired = requestedMode === 'canvas2d' ? 'canvas2d' : 'webgl2';
    if (desired === 'webgl2') activateWebGL2();
    else activateCanvas2D('');
    if (api.getUI().screen === 'battle') {
      try { activeRenderer?.resize?.(); } catch (error) { console.error(error); }
      try { draw(); } catch (error) { console.error(error); }
    }
  };

  api.setRendererBridge?.({
    onChange: syncRendererBackend,
    getStats: readRenderStats,
  });

  if (typeof window !== 'undefined') {
    try {
      Object.defineProperty(window, '__FENCEFALL_RENDER_STATS__', {
        configurable: true,
        enumerable: true,
        get() { return api.getRenderStats(); },
      });
      window.getRenderStats = () => api.getRenderStats();
      window.__FENCEFALL_API__ = api;
    } catch { /* ignore in restricted environments */ }
  }

  syncRendererBackend(api.getProfile()?.settings?.renderer);

  if (typeof audioMod.createAudio === 'function') {
    try { api.setAudio(audioMod.createAudio({settings: api.getProfile().settings})); }
    catch (error) { console.error(error); }
  }

  let last = performance.now();
  let seen = '';
  let lastFocusSyncMs = Date.now();

  const maybePullOnForeground = () => {
    if (document.hidden) return;
    const cloud = api.getCloudSync?.();
    if (!cloud?.connected || cloud.status === 'syncing') return;
    if (api.getUI?.().screen === 'battle') return;
    const now = Date.now();
    if (now - lastFocusSyncMs < 12000) return;
    lastFocusSyncMs = now;
    void api.syncCloud('auto');
  };

  const renderWithRenderer = (targetRenderer, state, uiState) => {
    if (!targetRenderer) return;
    if (typeof targetRenderer.render === 'function') targetRenderer.render(state, uiState);
    else targetRenderer.draw?.(state, uiState);
  };

  const fallbackFromWebGL2 = (reason, state, uiState) => {
    try { glRenderer?.dispose?.(); } catch { /* ignore */ }
    glRenderer = null;
    resetGlCanvas();
    activateCanvas2D(reason);
    lastDrawnScreen = 'battle';
    try { activeRenderer?.resize?.(); } catch (e) { console.error(e); }
    renderWithRenderer(activeRenderer, state, uiState);
  };

  draw = () => {
    const view = api.getUI();
    if (view.screen !== 'battle') {
      lastDrawnScreen = view.screen;
      return;
    }
    if (lastDrawnScreen !== 'battle') {
      lastDrawnScreen = 'battle';
      try { activeRenderer?.resize?.(); } catch (error) { console.error(error); }
    }
    const state = api.getState();
    if (activeRenderer && state) {
      const prof = api.getProfile();
      const language = (prof?.settings?.language || prof?.language) === 'zh' ? 'zh' : 'en';
      const uiState = {
        selectedSlot: view.selectedSlot,
        hoverSlot: view.hoverSlot,
        hoverIntent: view.hoverIntent,
        lang: language,
        language,
        settings: {
          reducedMotion: prof?.settings?.reducedMotion === true,
          language,
        },
        range: true,
      };
      if (activeBackend === 'webgl2') {
        if (typeof activeRenderer.isReady === 'function' && !activeRenderer.isReady()) {
          console.warn('[fencefall] webgl2 context lost, falling back to canvas2d');
          fallbackFromWebGL2('webgl2_context_lost', state, uiState);
          return;
        }
        try {
          renderWithRenderer(activeRenderer, state, uiState);
        } catch (error) {
          console.error('[fencefall] webgl2 render failed, falling back to canvas2d', error);
          fallbackFromWebGL2('webgl2_runtime_error', state, uiState);
          return;
        }
        if (activeBackend === 'webgl2' && typeof activeRenderer?.isReady === 'function' && !activeRenderer.isReady()) {
          console.warn('[fencefall] webgl2 context lost during render, falling back to canvas2d');
          fallbackFromWebGL2('webgl2_context_lost', state, uiState);
        }
      } else {
        const frameStart = performance.now();
        if (lastC2dFrameAt != null) {
          const dtSec = Math.max(0.001, Math.min(0.25, (frameStart - lastC2dFrameAt) / 1000));
          c2dFps = c2dFps * 0.9 + (1 / dtSec) * 0.1;
        }
        lastC2dFrameAt = frameStart;
        renderWithRenderer(activeRenderer, state, uiState);
        c2dFrameMs = c2dFrameMs * 0.9 + (performance.now() - frameStart) * 0.1;
      }
    }
  };

  const refresh = () => {
    const view = api.getUI();
    const state = api.getState();
    const prof = api.getProfile();
    const cloud = api.getCloudSync?.();
    api.syncMusic?.();
    const hasRoulette = Boolean(state?.eliteRoulette && !state.eliteRoulette.resolved) || state?.phase === 'roulette';

    const mark = [
      view.screen,
      view.selectedSlot,
      view.selectedSlot >= 0 ? (state?.gun?.mag ?? 0) : '',
      view.selectedSlot >= 0 ? (state?.gun?.reloadTimer > 0 ? 1 : 0) : '',
      view.selectedSlot >= 0 ? (state?.kills ?? 0) : '',
      view.message,
      view.exportText.length,
      state?.phase || '',
      state?.paused ? 1 : 0,
      state?.hiddenPaused ? 1 : 0,
      state?.speed ?? 1,
      state?.level ?? state?.draftLevel ?? 0,
      state?.rerollsLeft ?? 0,
      state?.draftRerollsUsed ?? 0,
      state?.draft?.options?.map((o) => o?.id || o?.cardId || '').join(',') || '',
      hasRoulette ? `R:${state?.eliteRoulette?.id || 1}:${state?.eliteRoulette?.rolls || 1}` : '',
      (state?.learnedSkills || []).join(','),
      Object.keys(state?.upgrades || {}).length,
      state?.hero?.targeting || '',
      state?.gun?.element || '',
      cloud ? `C:${cloud.rev}:${cloud.status}` : '',
      profileHash(prof),
    ].join('||');

    if (mark === seen) return;
    seen = mark;

    try {
      const stateNow = api.getState();
      if (view.screen === 'battle' && stateNow) {
        const isModal = stateNow.phase === 'draft' || hasRoulette;
        const host = isModal ? shell.overlayRoot : shell.panelRoot;
        clear(host === shell.overlayRoot ? shell.panelRoot : shell.overlayRoot);
        build.renderBuildPanel(host, stateNow, api);
      } else if (view.screen === 'battle') {
        clear(shell.overlayRoot);
        clear(shell.panelRoot);
      }
      if (view.screen !== 'battle') {
        meta.renderMetaPanel(shell.menuRoot || shell.panelRoot, view.screen, stateNow, api.getProfile(), api);
      } else {
        clear(shell.menuRoot);
      }
    } catch (error) {
      console.error('[fencefall] ui render failed', error);
    }
  };

  document.addEventListener('pointerdown', () => api.unlockAudio(), {passive: true});
  document.addEventListener('keydown', () => api.unlockAudio(), {passive: true});
  document.addEventListener('visibilitychange', () => {
    const state = api.getState();
    if (document.hidden) {
      if (state) state.hiddenPaused = true;
      api.flushCloudPush?.();
    }
    last = performance.now();
    api.syncMusic?.();
    maybePullOnForeground();
    refresh();
  });
  window.addEventListener('pagehide', () => api.flushCloudPush?.());
  window.addEventListener('focus', maybePullOnForeground);

  const handleViewportResize = () => {
    if (api.getUI().screen === 'battle') {
      try { activeRenderer?.resize?.(); } catch (error) { console.error(error); }
    } else {
      lastDrawnScreen = '';
    }
  };

  if (fieldFrame && typeof globalThis.ResizeObserver === 'function') {
    try {
      const ro = new globalThis.ResizeObserver(handleViewportResize);
      ro.observe(fieldFrame);
    } catch { /* ignore in stub DOMs */ }
  }
  window.addEventListener('resize', handleViewportResize);

  const frame = (now) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    const state = api.getState();
    const view = api.getUI();
    if (state && view.screen === 'battle') {
      if (document.hidden) state.hiddenPaused = true;
      const prevPhase = state.phase;
      try {
        if (typeof engine.advanceRun === 'function') engine.advanceRun(state, dt);
        else engine.advance?.(state, dt);
      } catch (error) { console.error(error); }
      const events = takeEventsSafe(state);
      if (events.length) {
        const copies = events.map((item) => ({...item}));
        try { activeRenderer?.ingestEvents?.(copies.map((item) => ({...item}))); } catch (error) { console.error(error); }
        api.publish(copies);
      }
      if (state.phase !== prevPhase && (state.phase === 'victory' || state.phase === 'defeat' || state.phase === 'abandon')) {
        api.settleTerminal();
      }
    }
    try { shell?.render?.(); } catch (error) { console.error(error); }
    if (api.getUI().screen === 'battle') {
      try { draw(); } catch (error) { console.error(error); }
    } else {
      lastDrawnScreen = api.getUI().screen;
    }
    refresh();
    requestAnimationFrame(frame);
  };

  try { shell?.render?.(); } catch (error) { console.error(error); }
  refresh();
  draw();
  requestAnimationFrame(frame);
}

if (typeof document !== 'undefined' && document.getElementById('app')) mount();
