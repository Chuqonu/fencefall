import {ARENA, DIFFICULTIES, GEAR_SLOTS, MAX_ACTIVE_SKILLS, SKILL_IDS, WAVES_PER_STAGE, clone} from './shared.js';
import {createDefaultProfile, createRunState} from './state.js';
import {
  highestUnlockedStageId,
  isExpedition,
  isStageUnlocked,
  stageIdFor,
  stageNumber,
} from './data/expeditions.js';
import {isFrontierTrialUnlocked} from './data/frontier.js';
import {SKILLS} from './data/skills.js';
import * as engine from './engine.js';
import * as combat from './systems/combat.js';
import * as hero from './systems/hero.js';
import * as drafts from './systems/drafts.js';
import * as progression from './systems/progression.js';
import {setChainMode, takeChain} from './systems/draft-chain.js';
import {setAutoSupply,syncAutoSupply} from './systems/auto-supply.js';
import {isRematchUnlocked} from './data/rematch.js';
import {setGemTarget} from './systems/gem-goal.js';
import {setBlueprint} from './systems/blueprints.js';
import {collectClaims} from './systems/claims.js';
import {applyRefit} from './systems/refit.js';
import {configureDoctrine} from './systems/doctrines.js';
import * as runes from './systems/runes.js';
import * as storage from './storage.js';
import {localProgress, previewSave} from './local-progress.js';
import * as i18n from './i18n.js';
import * as waves from './systems/waves.js';
import * as shellMod from './ui/shell.js';
import * as build from './ui/build-panel.js';
import * as meta from './ui/meta-panel.js';
import {catalogIcon} from './ui/icons.js';
import * as audioMod from './audio.js';
import * as rendererMod from './render/renderer.js';
import {createWebGL2BattleRenderer} from './render/gl/index.js';
import * as account from './account.js';
import {homeCampaign} from './home-campaign.js';
import * as cloudSync from './cloud-sync.js';
import {flyIconToTarget, readCssPalette, triggerHaptic} from './motion.js';
import {getFeedback} from './feedback-table.js';

const SCREENS = ['menu', 'battle', 'armory', 'gems', 'skills', 'bastion', 'codex', 'settings', 'howto', 'results'];
const PERMITTED_SPEEDS = [1, 1.5, 2, 3, 10];
const TERMINAL_CHOREO_MS = 1050;
const INSPECTOR_LIVE_THROTTLE_MS = 100;
const TAB_ORDER = Object.freeze(['menu', 'armory', 'gems', 'skills', 'bastion', 'codex']);
const TAB_ALIASES = Object.freeze({
  lobby: 'menu',
  fortress: 'bastion',
  settings: 'codex',
  howto: 'codex',
  results: 'menu',
});

let viewTransitionSeq = 0;

/**
 * Computes the directional View Transition token (`'slide-left' | 'slide-right' | 'enter-battle' | 'exit-battle'`)
 * from screen/tab order (`['lobby'/'menu', 'armory', 'skills', 'fortress'/'bastion', 'codex']`).
 */
export function resolveViewTransitionDirection(fromScreen, toScreen) {
  if (!fromScreen || !toScreen || fromScreen === toScreen) return '';
  if (toScreen === 'battle') return 'enter-battle';
  if (fromScreen === 'battle') return 'exit-battle';
  const fromTab = TAB_ALIASES[fromScreen] || fromScreen;
  const toTab = TAB_ALIASES[toScreen] || toScreen;
  const fromIdx = TAB_ORDER.indexOf(fromTab);
  const toIdx = TAB_ORDER.indexOf(toTab);
  if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
    return toIdx > fromIdx ? 'slide-left' : 'slide-right';
  }
  if (toScreen === toTab && fromScreen !== fromTab) return 'slide-right';
  return 'slide-left';
}

/**
 * Wraps a DOM screen/tab update in `document.startViewTransition` when supported and not reducedMotion.
 * Sets `document.documentElement.dataset.vt = vtDirection` and cleans it up on `vt.finished.finally(...)`.
 * Gracefully runs `updateFn()` synchronously in Safari, older browsers, headless Node tests, and reducedMotion.
 */
export function runViewTransition(vtDirection, updateFn, options = {}) {
  if (typeof updateFn !== 'function') return null;
  const doc = options.doc !== undefined ? options.doc : (typeof document !== 'undefined' ? document : null);
  const reduced = Boolean(options.reducedMotion);
  const rootEl = doc?.documentElement || null;
  const canTransition = Boolean(
    vtDirection
    && !reduced
    && doc
    && !doc.hidden
    && typeof doc.startViewTransition === 'function'
    && rootEl
  );

  if (!canTransition) {
    updateFn();
    return null;
  }

  const dir = String(vtDirection);
  const token = ++viewTransitionSeq;
  if (rootEl.dataset) rootEl.dataset.vt = dir;
  else rootEl.setAttribute?.('data-vt', dir);

  const clearVt = () => {
    if (token !== viewTransitionSeq) return;
    try {
      if (rootEl.dataset) delete rootEl.dataset.vt;
      else rootEl.removeAttribute?.('data-vt');
    } catch { /* ignore */ }
  };

  let ran = false;
  const runOnce = () => {
    if (ran) return;
    ran = true;
    updateFn();
  };

  let vt = null;
  try {
    vt = doc.startViewTransition(() => runOnce());
  } catch {
    clearVt();
    runOnce();
    return null;
  }

  if (vt && vt.finished && typeof vt.finished.finally === 'function') {
    vt.finished.finally(clearVt).catch(() => {});
  } else if (vt && vt.finished && typeof vt.finished.then === 'function') {
    vt.finished.then(clearVt, clearVt);
  } else {
    clearVt();
  }
  if (vt && vt.ready && typeof vt.ready.catch === 'function') {
    vt.ready.catch(() => {});
  }
  if (vt && vt.updateCallbackDone && typeof vt.updateCallbackDone.catch === 'function') {
    vt.updateCallbackDone.catch(() => {});
  }
  return vt;
}

/**
 * Manages the skippable ~1050ms Victory / Defeat terminal choreography window so the renderer
 * plays its 0.3s hitstop -> 0.25x visual slow-mo & Victory/Wall Breached banner before entering `results`.
 * Immediately transitions synchronously with zero hanging timers under `reducedMotion`, `abandon`, or headless Node.
 */
export function createTerminalChoreography({
  durationMs = TERMINAL_CHOREO_MS,
  doc = null,
  schedule = globalThis.setTimeout,
  cancelSchedule = globalThis.clearTimeout,
} = {}) {
  let pending = false;
  let activeRunId = null;
  let activePhase = '';
  let timer = null;
  let skipHandler = null;
  let finishCallback = null;
  let swallowHandler = null;
  let swallowTimer = null;

  const detachSwallow = () => {
    if (swallowTimer != null) {
      try { cancelSchedule(swallowTimer); } catch { /* ignore */ }
      swallowTimer = null;
    }
    if (swallowHandler && doc && typeof doc.removeEventListener === 'function') {
      try { doc.removeEventListener('click', swallowHandler, true); } catch { /* ignore */ }
    }
    swallowHandler = null;
  };

  const detachListeners = () => {
    if (!skipHandler || !doc || typeof doc.removeEventListener !== 'function') {
      skipHandler = null;
      return;
    }
    try { doc.removeEventListener('pointerdown', skipHandler, true); } catch { /* ignore */ }
    try { doc.removeEventListener('click', skipHandler, true); } catch { /* ignore */ }
    try { doc.removeEventListener('keydown', skipHandler, true); } catch { /* ignore */ }
    skipHandler = null;
  };

  const clearTimer = () => {
    if (timer != null) {
      try { cancelSchedule(timer); } catch { /* ignore */ }
      timer = null;
    }
  };

  const armTrailingClickGuard = () => {
    detachSwallow();
    if (!doc || typeof doc.addEventListener !== 'function' || typeof schedule !== 'function') return;
    swallowHandler = (ev) => {
      ev?.preventDefault?.();
      ev?.stopPropagation?.();
      detachSwallow();
    };
    try { doc.addEventListener('click', swallowHandler, true); } catch { swallowHandler = null; return; }
    swallowTimer = schedule(() => detachSwallow(), 240);
    if (swallowTimer && typeof swallowTimer.unref === 'function') swallowTimer.unref();
  };

  const finish = (skipped) => {
    if (!pending) return false;
    const cb = finishCallback;
    clearTimer();
    detachListeners();
    pending = false;
    activeRunId = null;
    activePhase = '';
    finishCallback = null;
    if (typeof cb === 'function') cb({skipped: Boolean(skipped), immediate: false});
    return true;
  };

  const cancel = () => {
    clearTimer();
    detachListeners();
    detachSwallow();
    pending = false;
    activeRunId = null;
    activePhase = '';
    finishCallback = null;
  };

  const start = ({runId, phase, reducedMotion = false, onTrigger, onComplete} = {}) => {
    const keyRun = runId ?? '';
    const keyPhase = phase || '';
    if (pending && activeRunId === keyRun && activePhase === keyPhase) {
      return {started: false, pending: true, immediate: false};
    }
    cancel();
    if (typeof onTrigger === 'function') onTrigger();

    const interactive = Boolean(
      !reducedMotion
      && (keyPhase === 'victory' || keyPhase === 'defeat')
      && doc
      && typeof doc.addEventListener === 'function'
      && typeof schedule === 'function'
      && durationMs > 0
    );

    if (!interactive) {
      if (typeof onComplete === 'function') onComplete({skipped: false, immediate: true});
      return {started: true, pending: false, immediate: true};
    }

    pending = true;
    activeRunId = keyRun;
    activePhase = keyPhase;
    finishCallback = typeof onComplete === 'function' ? onComplete : null;

    skipHandler = (ev) => {
      if (!pending) return;
      if (ev?.type === 'pointerdown') {
        armTrailingClickGuard();
      }
      ev?.stopPropagation?.();
      finish(true);
    };
    try { doc.addEventListener('pointerdown', skipHandler, true); } catch { /* ignore */ }
    try { doc.addEventListener('click', skipHandler, true); } catch { /* ignore */ }
    try { doc.addEventListener('keydown', skipHandler, true); } catch { /* ignore */ }

    timer = schedule(() => finish(false), durationMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
    return {started: true, pending: true, immediate: false};
  };

  return {
    start,
    skip: () => finish(true),
    cancel,
    isPending: () => pending,
  };
}

export const ACTIONS = Object.freeze([
  'start', 'resume', 'restart', 'abandon', 'pause', 'focusTrial', 'speed', 'language', 'sound', 'reducedMotion', 'setRenderer',
  'screen', 'selectStage', 'selectSlot', 'move', 'dragDrop', 'chooseDraft', 'rerollDraft',
  'claimEliteRoulette', 'autoSupply', 'manualAim', 'setTargeting', 'triggerOverdrive', 'dismissHint',
  'reinforceSlot', 'equipGear', 'equip', 'autoEquipBest', 'autoEquipBestGear', 'restoreAutoEquipGear', 'toggleGearLock', 'salvageGear', 'salvageAllLowerGear', 'forgeSlot',
  'applyGemFit', 'restoreGemFit', 'applyGemSynthesis', 'applyGemRecycle',
  'equipGem', 'unequipGem', 'setGemPage', 'clearGemPage', 'autoFillGemPage', 'toggleGemLock', 'synthesizeGems', 'autoSynthesizeGems', 'washGem', 'applyTargetWash', 'resolveGemWash', 'openSupplyCrate',
  'setRunePage', 'clearRunePage', 'allocateRune', 'fillRuneCategory', 'refineRune', 'synthesizeRunes', 'setRuneWishlist', 'migrateToRunes',
  'applyImprint', 'restoreImprint', 'applyGearExchange', 'restoreGearExchange',
  'saveDoctrineLoadout', 'deleteDoctrineLoadout', 'applyDoctrineLoadout', 'restoreDoctrineLoadout',
  'upgradeSkill', 'upgradeBastion', 'configureDoctrine', 'applyTraining', 'applyRefit', 'setBlueprint', 'setGemTarget', 'focusDraft', 'chainMode',
  'collectClaims', 'claimChapterChest', 'claimStageKey', 'claimPatrol', 'quickSweep', 'claimStarterPack', 'claimMission',
  'loginCode', 'logoutAccount', 'getSyncLink', 'vipTopUpMats', 'vipUnlockStages', 'vipResetProgress',
  'cloudConnect', 'cloudConnectWorker', 'cloudDisconnect', 'cloudSyncNow', 'cloudForcePush', 'cloudForcePull', 'getCloudPairingLink',
  'exportSave', 'importSave', 'previewSave', 'retrySave', 'rescueSave', 'hover', 'endless',
]);

const MODULES = {
  engine, combat, drafts, progression, runes, storage, i18n, waves, account, cloudSync,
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
    if (!it) continue;
    gSig = (gSig * 31 + (it.tier || 0) * 7 + (it.rarity?.charCodeAt(0) || 0) + (it.locked ? 3 : 0)) | 0;
    const setId=it.imprint?.setId || it.setId;
    if (setId) {
      for (let j=0;j<setId.length;j++) gSig=(gSig*31+setId.charCodeAt(j))|0;
      gSig=(gSig*31+(it.imprint?.index??-1))|0;
    }
  }
  let mSig = mBag.length;
  for (let i = 0; i < mBag.length; i += 1) {
    const gm = mBag[i];
    if (gm) mSig = (mSig * 31 + (gm.affixId?.length || 0) * 13 + (gm.affixId?.charCodeAt(0) || 0) + (gm.rarity?.charCodeAt(0) || 0) + (gm.locked ? 5 : 0) + (gm.pendingWash ? 11 : 0)) | 0;
  }
  const socks = GEAR_SLOTS.map((s) => (p.gems?.sockets?.[s] || []).join('.')).join(';');
  const activePgIdx = Number.isInteger(p.gems?.activePageIndex) ? p.gems.activePageIndex : 0;
  const activePg = Array.isArray(p.gems?.pages) ? p.gems.pages[activePgIdx] : null;
  const pageSocks = activePg?.sockets
    ? ['mark', 'seal', 'glyph', 'quint'].map((b) => (activePg.sockets[b] || []).join('.')).join(';')
    : '';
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
    activePgIdx,
    pageSocks,
    mSig,
    skLvs,
    p.bastion?.level ?? 1,
    p.doctrines?.active || '',
    p.blueprints?.targets?.[p.doctrines?.active || 'standard'] || '',
    p.blueprints?.gemTarget?.affixId || '',p.blueprints?.gemTarget?.minRarity || '',p.blueprints?.gemTarget?.count || 0,
    Object.keys(p.blueprints?.mastered || {}).length,
    p.campaign?.frontierTrials?.length ?? 0,
    Object.entries(p.campaign?.frontierFeats || {}).map(([id,v])=>id+'-'+v).join('/'),
    ...Object.values(p.doctrines?.routes || {}).map(r => [r.page, r.picks?.join(''), r.stages?.length, ...GEAR_SLOTS.map(k=>r.gear?.[k]||'')].join('/')),
    p.campaign?.highestCleared ?? 0,
    p.campaign?.selectedStage ?? 1,
    p.campaign?.frontierMedals?.length ?? 0,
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

/**
 * Computes the structural UI signature used to decide whether `build.renderBuildPanel` or
 * `meta.renderMetaPanel` needs to run. Deliberately excludes per-gunshot `gun.mag`,
 * `gun.reloadTimer`, and `kills` so an open Gunner Inspector never rebuilds DOM per shot.
 */
export function computeUiMark(view, state, prof, cloud) {
  const hasRoulette = Boolean(state?.eliteRoulette && !state.eliteRoulette.resolved) || state?.phase === 'roulette';
  const queuedPicks = Math.max(0, Math.floor(Number(state?.draft?.queuedPicks ?? state?.pendingDrafts ?? 0) || 0));
  const upg = state?.upgrades;
  const upgSig = upg && typeof upg === 'object'
    ? Object.entries(upg).map(([k, v]) => `${k}:${v}`).join(',')
    : '';
  return [
    view?.screen || 'menu',
    view?.selectedSlot ?? -1,
    view?.message || '',
    view?.saveIssue || '',
    view?.exportText?.length || 0,
    state?.runId || '',
    state?.phase || '',
    state?.trial ? state.systems?.trialFocus || '' : '',
    state?.paused ? 1 : 0,
    state?.hiddenPaused ? 1 : 0,
    state?.speed ?? 1,
    state?.level ?? state?.draftLevel ?? 0,
    queuedPicks,
    prof?.blueprints?.chain ? 1 : 0,
    prof?.settings?.autoSupply ? 1 : 0,
    state?.draft?.openingDrop ? 1 : 0,
    state?.rerollsLeft ?? 0,
    state?.draftRerollsUsed ?? 0,
    state?.draft?.options?.map((o) => `${o?.id || o?.cardId || ''}:${o?.nextRank || ''}`).join(',') || '',
    hasRoulette ? `R:${state?.eliteRoulette?.id || 1}:${state?.eliteRoulette?.rolls || 1}` : '',
    (state?.learnedSkills || []).join(','),
    upgSig,
    state?.hero?.targeting || '',
    state?.gun?.element || '',
    cloud ? `C:${cloud.rev}:${cloud.status}` : '',
    // Inventory cannot change an active run's combat snapshot. Scanning every
    // gem and settlement on every frame penalizes precisely the longest saves.
    view?.screen === 'battle'
      ? [prof?.settings?.language, prof?.settings?.sound, prof?.settings?.reducedMotion, prof?.hintDismissed].join('|')
      : profileHash(prof),
  ].join('||');
}

/**
 * Patches an already-mounted Gunner Inspector sheet (`container.__ffInspector`) in-place
 * without tearing down or replacing any DOM nodes. Returns `true` when patched in-place.
 */
export function patchGunnerInspectorLive(container, state, api) {
  if (!container || !state) return false;
  const cached = container.__ffInspector;
  if (!cached || !cached.sheet) return false;
  const mounted = container.firstElementChild === cached.sheet || container.children?.[0] === cached.sheet;
  if (!mounted) return false;

  const prof = api?.getProfile?.();
  const lang = (prof?.settings?.language || prof?.language) === 'zh' ? 'zh' : 'en';
  const tr = (key, vars) => {
    try {
      const val = api?.t?.(key, vars);
      if (typeof val === 'string' && val !== key) return val;
    } catch { /* fallback */ }
    return i18n.t(lang, key, vars);
  };

  const gun = state.gun || {};
  const metaStats = state.metaStats || {};
  const liveGun = typeof hero.getGunStats === 'function' ? hero.getGunStats(state) : null;
  const curMag = Math.max(0, Math.floor(Number(gun.mag ?? liveGun?.maxMag ?? 30)));
  const maxMag = Math.max(1, Math.floor(Number(gun.maxMag ?? liveGun?.maxMag ?? 30)));
  const elem = liveGun?.element || gun.element || 'physical';
  const nextMag = `${tr(`elem.${elem}`)} · ${curMag}/${maxMag}`;
  if (cached.magPill && cached.magPill.textContent !== nextMag) cached.magPill.textContent = nextMag;

  const baseAtk = liveGun ? liveGun.baseAtk : (metaStats.baseAtk || 60);
  const elemPct = Number(metaStats.elemDmg?.[elem]) || 0;
  const metaDmgBonus = Math.max(0.2, 1 + (Number(metaStats.gunDmgPct) || 0) + elemPct);
  const liveAtkVal = liveGun
    ? Math.round(baseAtk * (liveGun.metaMult || 1) * metaDmgBonus * (liveGun.inRunTotalMult || 1))
    : baseAtk;
  const nextAtk = i18n.formatNum(liveAtkVal, lang);
  if (cached.statAtk && cached.statAtk.textContent !== nextAtk) cached.statAtk.textContent = nextAtk;

  const aimCritBonus = state.manualAim?.active ? 0.15 : 0;
  const liveCritChance = Math.min(1, (liveGun ? liveGun.critChance : (metaStats.critChance || 0.05)) + aimCritBonus);
  const nextCritRate = `${Math.round(liveCritChance * 100)}%`;
  if (cached.statCritRate && cached.statCritRate.textContent !== nextCritRate) cached.statCritRate.textContent = nextCritRate;

  const liveCritDmg = liveGun ? liveGun.critDamage : (metaStats.critDamage || 1.5);
  const nextCritDmg = `${Math.round(liveCritDmg * 100)}%`;
  if (cached.statCritDmg && cached.statCritDmg.textContent !== nextCritDmg) cached.statCritDmg.textContent = nextCritDmg;

  const nextKills = i18n.formatNum(state.kills || 0, lang);
  if (cached.statKills && cached.statKills.textContent !== nextKills) cached.statKills.textContent = nextKills;

  return true;
}

// The director and combat stay on their normal 60 Hz timeline. Let the
// two-second warning actually read at 2×/3×, without rewriting player speed
// or introducing a real-time timer. A tap or speed input skips this beat.
export function bossEntryVisible(run) {
  if (!run || run.endless || run.phase !== 'playing' || run.bossKills > 0) return false;
  const waves = run.systems?.waves;
  const until = waves?.approach?.spawnAt;
  if (Number.isFinite(until) && until >= run.time && until - run.time <= 2.1) return true;
  const at = waves?.bossAt;
  return Number.isFinite(at) && at <= run.time && run.time - at < 1.1;
}

export async function createController(options = {}) {
  const modules = MODULES;
  const injected = options.storage || null;
  const fetchImpl = options.fetch || null;
  const hasCustomCloudDebounce = Number.isFinite(options.cloudDebounceMs);
  const cloudDebounceMs = hasCustomCloudDebounce ? Math.max(0, options.cloudDebounceMs) : 1200;
  let activeCode = options.profile ? null : account.loadActiveCode(injected);
  let recentCodes = account.loadRecentCodes(injected);
  const writes = localProgress();
  let profile = options.profile || null;
  let run = null;
  let storedRun = null;
  let audio = null;
  let rendererChangeHandler = null;
  let renderStatsProvider = null;
  let terminalChoreoHandler = null;
  let terminalCancelHandler = null;
  let draftPickHandler = null;
  let screenChangeHandler = null;
  let terminalChoreoPending = false;
  const settledIds = new Set();
  let skippedEntry = null;
  function entryPacing() {
    return run?.speed > 1 && skippedEntry !== run.runId && !run.manualAim?.active && bossEntryVisible(run);
  }
  function skipEntry() {
    if (run && bossEntryVisible(run)) skippedEntry = run.runId;
  }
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

  function notifyScreenChange(fromScreen, toScreen) {
    if (!fromScreen || !toScreen || fromScreen === toScreen) return;
    if (typeof screenChangeHandler !== 'function') return;
    try { screenChangeHandler(fromScreen, toScreen); } catch (error) { console.error('[fencefall] screen transition failed', error); }
  }

  function cancelTerminalChoreo() {
    terminalChoreoPending = false;
    if (typeof terminalCancelHandler !== 'function') return;
    try { terminalCancelHandler(); } catch (error) { console.error('[fencefall] terminal choreo cancel failed', error); }
  }

  // --- Multi-Provider Cloud Sync State (Cloudflare Workers KV/D1 + GitHub Gist) ---
  let cloudCfg = options.profile
    ? {provider: '', endpoint: cloudSync.normalizeWorkerEndpoint(cloudSync.DEFAULT_CF_WORKER_URL), cfToken: '', cfCode: '', token: '', gistId: '', user: ''}
    : cloudSync.loadCloudConfig(injected);

  function isCloudReadyForActive() {
    if (options.home && !options.home.cloudMatches(activeCode)) return false;
    if (writes.isBlocked()) return false;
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

  const initialProfile = profile || loadProfile();
  if (!profile) {
    const maker = engine.createProfile || createDefaultProfile;
    profile = initialProfile || maker(detectLanguage());
    if (activeCode) account.applyAccountEntitlements(profile, activeCode);
  }
  if (profile && typeof profile === 'object') {
    if (!profile.settings || typeof profile.settings !== 'object') profile.settings = {};
    profile.settings.renderer = rendererModeOf(profile);
  }
  storedRun = loadStoredRun();
  if (!storedRun) ui.message = storageCall('legacyRunNotice', []) || '';
  writes.inspect(currentStore(), !!initialProfile, !!storedRun, ui.message === 'legacyRunReset');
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
    const result = writes.write('profile', () => storageCall('saveProfile', [profile]));
    if (result.ok && markDirty) {
      cloudSync.saveLocalUpdatedAt(activeCode, Date.now(), injected);
      scheduleCloudPush(pushImmediate);
    }
    return result;
  }
  function saveRun() {
    if (!run) return {ok: true};
    return writes.write('run', () => storageCall('saveRun', [exportRunSafe(run)]));
  }
  function retrySave() {
    writes.retry(currentStore());
    const saved = saveProfile();
    if (!saved.ok || !run) return saved;
    return saveRun();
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
    if (run.endless) {
      // Campaign loot and stars are final at wave 20. The extension only
      // records a personal best and must replace its last playable checkpoint.
      const wave = Math.min(100000, Number(run.wave?.current) || 0);
      if (Number.isInteger(wave) && wave > WAVES_PER_STAGE && wave > (Number(profile.best?.endless?.wave) || 0)) {
        profile.best ||= {};
        profile.best.endless = {wave, stage: run.stageNumber, kills: run.kills, time: run.time};
        saveProfile();
      }
      saveRun();
      return run.settlement || null;
    }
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

  function settleTerminal(opts = {}) {
    if (!run) return {ok: false, reason: 'no-run'};
    if (!isTerminalPhase(run.phase)) return {ok: false, reason: 'bad-phase'};
    maybeSettle();

    const reduced = profile?.settings?.reducedMotion === true;
    const isVictoryOrDefeat = run.phase === 'victory' || run.phase === 'defeat';
    const useChoreo = Boolean(
      !opts?.immediate
      && !reduced
      && isVictoryOrDefeat
      && ui.screen === 'battle'
      && typeof terminalChoreoHandler === 'function'
    );

    if (useChoreo) {
      if (terminalChoreoPending) {
        return {ok: true, settlement: run.settlement || null, deferred: true};
      }
      terminalChoreoPending = true;
      const targetRunId = run.runId;
      const completeToResults = () => {
        terminalChoreoPending = false;
        if (!run || run.runId !== targetRunId || !isTerminalPhase(run.phase)) return;
        const prevScreen = ui.screen;
        if (ui.screen === 'battle') {
          ui.screen = 'results';
          syncMusic();
          notifyScreenChange(prevScreen, ui.screen);
        }
      };
      try {
        terminalChoreoHandler(run, opts, completeToResults);
      } catch (error) {
        console.error('[fencefall] terminal choreography failed', error);
        completeToResults();
        return {ok: true, settlement: run.settlement || null, deferred: false};
      }
      syncMusic();
      return {ok: true, settlement: run.settlement || null, deferred: terminalChoreoPending};
    }

    cancelTerminalChoreo();
    const prevScreen = ui.screen;
    if (ui.screen === 'battle') ui.screen = 'results';
    syncMusic();
    if (ui.screen !== prevScreen) notifyScreenChange(prevScreen, ui.screen);
    return {ok: true, settlement: run.settlement || null, deferred: false};
  }

  function prepareRestoredBattle(state) {
    syncAutoSupply(profile,state);
    if (state.phase==='playing' || state.phase==='roulette') {
      state.paused=true;
      // A pending elite award sits above Pause. Claiming it must not clear
      // the pause that was set on restore and start a timed volley unseen.
      if (state.eliteRoulette && !state.eliteRoulette.resolved) state.userPaused=true;
    }
    if (state.manualAim) state.manualAim.active=false;
    state.hiddenPaused=false;
    engine.prepare?.(state);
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
      if (rawStage != null && (!stageNumber(rawStage)
          || (typeof rawStage === 'number' && !Number.isInteger(rawStage)))) {
        return {ok: false, reason: 'invalidStage'};
      }
      const requestedId = rawStage == null ? null : stageIdFor(stageNumber(rawStage));
      const expedition = requestedId || (isStageUnlocked(profile, savedExp) ? savedExp : highestUnlockedStageId(profile));
      if (stageNumber(expedition) > 0 && !isStageUnlocked(profile, expedition)) {
        return {ok: false, reason: 'stageLocked'};
      }
      const sNum = stageNumber(expedition) || 1;
      if (payload.trial !== undefined && typeof payload.trial !== 'boolean') {
        return {ok: false, reason: 'invalidTrial'};
      }
      if (payload.trialFocus !== undefined &&
          (!payload.trial || !['counter','mastery'].includes(payload.trialFocus))) {
        return {ok:false,reason:'invalidTrial'};
      }
      if((payload.rematch!==undefined&&typeof payload.rematch!=='boolean')||
          (payload.rematch&&payload.trial))return {ok:false,reason:'invalidRematch'};
      if(payload.rematch&&!isRematchUnlocked(profile,sNum))return {ok:false,reason:'rematchLocked'};
      if (payload.trial && !isFrontierTrialUnlocked(profile, sNum)) {
        return {ok: false, reason: 'trialLocked'};
      }
      cancelTerminalChoreo();
      profile.settings.difficulty = difficulty;
      const runCreator = engine.startRun || engine.createRun || createRunState;
      run = runCreator({
        seed,
        difficulty,
        profile,
        runId: typeof payload.runId === 'string' ? payload.runId : undefined,
        expedition,
        stageId: expedition,
        stage: sNum,
        trial: payload.trial === true,
        rematch: payload.rematch === true,
      });
      storedRun = null;
      profile.settings.expedition = expedition;
      if (profile.campaign) profile.campaign.selectedStage = sNum;
      engine.prepare?.(run);
      if (run.trial && payload.trialFocus) run.systems.trialFocus=payload.trialFocus;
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
      const selected = payload.stage ?? payload.stageId ?? payload.expedition;
      if (typeof selected === 'number' && !Number.isInteger(selected)) return {ok: false, reason: 'invalidStage'};
      const sNum = stageNumber(selected);
      if (sNum <= 0) return {ok: false, reason: 'invalidStage'};
      if (!isStageUnlocked(profile, sNum)) return {ok: false, reason: 'stageLocked'};
      if (profile.campaign) profile.campaign.selectedStage = sNum;
      profile.settings.expedition = stageIdFor(sNum);
      saveProfile();
      return {ok: true, stage: sNum};
    }

    if (action === 'restart') {
      cancelTerminalChoreo();
      const retry = run || storedRun;
      const difficulty = retry?.difficulty || profile.settings?.difficulty || 'normal';
      const expedition = typeof retry?.expedition === 'string'
        ? retry.expedition
        : stageIdFor(retry?.stageNum || profile.campaign?.selectedStage || 1);
      const trial=retry?.trial===true;
      const trialFocus=trial && ['counter','mastery'].includes(retry.systems?.trialFocus)
        ? retry.systems.trialFocus : undefined;
      const rematch=!!retry?.systems?.rematch;
      return perform('start', {difficulty, seed: payload.seed, expedition, trial, trialFocus, rematch});
    }

    if (action === 'focusTrial') {
      if (!run?.trial || run.endless || run.phase!=='playing' || !run.paused
          || !['counter','mastery'].includes(payload.value)) return {ok:false,reason:'invalidTrial'};
      run.systems.trialFocus=payload.value;
      saveRun();
      return {ok:true};
    }

    if (action === 'resume') {
      cancelTerminalChoreo();
      if (!run) {
        if (!storedRun) storedRun = loadStoredRun();
        if (!storedRun) return {ok: false, reason: 'noSave'};
        run = storedRun;
        storedRun = null;
        prepareRestoredBattle(run);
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
      run.userPaused = false;
      ui.screen = 'battle';
      saveRun();
      return {ok: true, paused: false};
    }

    if (action === 'pause') {
      if (!run) return {ok: false, reason: 'no-run'};
      if (isTerminalPhase(run.phase)) return {ok: false, reason: 'bad-phase'};
      if (typeof engine.togglePause === 'function') engine.togglePause(run);
      else run.paused = run.paused !== true;
      run.userPaused = run.paused === true;
      if (run.paused && run.manualAim) run.manualAim.active=false;
      saveRun();
      return {ok: true, paused: run.paused};
    }

    if (action === 'abandon') {
      if (!run && storedRun) {
        run = storedRun;
        storedRun = null;
      }
      if (!run) return {ok: false, reason: 'no-run'};
      cancelTerminalChoreo();
      if (typeof engine.abandonRun === 'function') {
        engine.abandonRun(run);
      } else if (!isTerminalPhase(run.phase)) {
        run.phase = 'abandon';
      }
      const res = settleTerminal({immediate: true});
      ui.screen = 'results';
      saveRun();
      return res;
    }

    if (action === 'endless') {
      if (!run && storedRun?.phase === 'victory') {
        run = engine.prepare(storedRun);
        storedRun = null;
      }
      if (!run) return {ok: false, reason: 'no-run'};
      cancelTerminalChoreo();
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
      skipEntry();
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
      if (value) cancelTerminalChoreo();
      try {
        audio?.playEvents?.([], {reducedMotion: value});
      } catch { /* ignore */ }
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
      if (payload.name === 'results' && !run) {
        if (!storedRun || !isTerminalPhase(storedRun.phase)) return {ok: false, reason: 'no-run'};
        run = storedRun;
        storedRun = null;
      }
      if (payload.name !== 'battle') {
        cancelTerminalChoreo();
        if (ui.screen === 'battle' && run && run.phase === 'playing') {
          run.paused = true;
          if (run.manualAim) run.manualAim.active=false;
          saveRun();
        }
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

    if (action === 'chainMode') return runMeta(setChainMode, run, payload.enabled);
    if (action === 'chooseDraft') {
      if (payload.chain != null) {
        if (!profile.blueprints?.chain) return {ok:false, reason:'chainUnavailable'};
        const res = takeChain(run, payload.index, payload.chain);
        if (res.ok) saveRun();
        return res;
      }
      return chooseDraft(payload.index);
    }

    if (action === 'focusDraft') {
      if (!run) return {ok: false, reason: 'no-run'};
      const res = drafts.focusDraft(run, payload);
      if (res.ok) saveRun();
      return res;
    }
    if (action === 'rerollDraft') {
      if (!run) return {ok: false, reason: 'no-run'};
      const fn = engine.rerollDraft || drafts.rerollDraft;
      if (typeof fn !== 'function') return {ok: false, reason: 'unavailable'};
      const res = resultOf(fn(run), 'noRerolls');
      if (res.ok) saveRun();
      return res;
    }

    if (action === 'autoSupply') {
      const result=setAutoSupply(profile,run,payload.enabled);
      if(result.ok) {
        saveProfile();
        if(run&&!isTerminalPhase(run.phase))saveRun();
      }
      return result;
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
    if (action === 'setGemTarget') return runMeta(setGemTarget,payload);
    if (action === 'setBlueprint') return runMeta(setBlueprint, payload);
    if (action === 'applyImprint') return runMeta(progression.applyImprint,payload);
    if (action === 'restoreImprint') return runMeta(progression.restoreImprint,payload);
    if (action === 'applyGearExchange') return runMeta(progression.applyGearExchange,payload);
    if (action === 'restoreGearExchange') return runMeta(progression.restoreGearExchange,payload);
    if (action === 'applyRefit') return runMeta(applyRefit,payload);
    if (action === 'applyTraining') return runMeta(progression.applyTraining, payload);
    if (action === 'saveDoctrineLoadout') return runMeta(progression.saveDoctrineLoadout, payload);
    if (action === 'deleteDoctrineLoadout') return runMeta(progression.deleteDoctrineLoadout, payload);
    if (action === 'applyDoctrineLoadout') return runMeta(progression.applyDoctrineLoadout, payload);
    if (action === 'restoreDoctrineLoadout') return runMeta(progression.restoreDoctrineLoadout, payload);
    if (action === 'configureDoctrine') return runMeta(configureDoctrine, payload);
    if (action === 'reinforceSlot') return runMeta(progression.reinforceGearSlot, payload.slot);
    if (action === 'equipGear' || action === 'equip') return runMeta(progression.equipGearItem, payload.itemId || payload.id);
    if (action === 'autoEquipBest') return runMeta(progression.autoEquipBest);
    if (action === 'autoEquipBestGear') return runMeta(progression.autoEquipBestGear, payload);
    if (action === 'restoreAutoEquipGear') return runMeta(progression.restoreAutoEquipGear, payload);
    if (action === 'toggleGearLock') return runMeta(progression.toggleGearLock, payload.itemId || payload.id);
    if (action === 'salvageGear') return runMeta(progression.salvageGearItem, payload.itemId || payload.id);
    if (action === 'salvageAllLowerGear') return runMeta(progression.salvageAllLowerGear, payload);
    if (action === 'forgeSlot') return runMeta(progression.forgeGearSlot, payload.slot);

    if (action === 'equipGem') {
      const target = payload.bucket || payload.slot;
      return runMeta(progression.equipGem, target, payload.socketIdx, payload.gemId || payload.id, payload.pageIndex);
    }
    if (action === 'unequipGem') {
      const target = payload.bucket || payload.slot;
      if (target != null && Number.isInteger(payload.socketIdx)) {
        return runMeta(progression.unequipGem, target, payload.socketIdx, payload.pageIndex);
      }
      return runMeta(progression.unequipGem, payload.gemId || payload.id, undefined, payload.pageIndex);
    }
    if (action === 'applyGemFit') return runMeta(progression.applyGemFit,payload);
    if (action === 'restoreGemFit') return runMeta(progression.restoreGemFit,payload);
    if (action === 'applyGemSynthesis') return runMeta(progression.applyGemSynthesis,payload);
    if (action === 'applyGemRecycle') return runMeta(progression.applyGemRecycle,payload);
    if (action === 'setGemPage') return runMeta(progression.setActiveGemPage, payload.pageIndex ?? payload.index);
    if (action === 'clearGemPage') return runMeta(progression.clearGemPage, payload.pageIndex);
    if (action === 'autoFillGemPage') return payload.expected
      ?runMeta(progression.applyGemFit,payload):runMeta(progression.autoFillGemPage, payload.pageIndex);
    if (action === 'toggleGemLock') return runMeta(progression.toggleGemLock, payload.gemId || payload.id);
    if (action === 'synthesizeGems') return runMeta(progression.synthesizeGems, payload);
    if (action === 'autoSynthesizeGems') return runMeta(progression.autoSynthesizeAllGems, payload);
    if (action === 'applyTargetWash') return runMeta(progression.applyTargetWash, payload);
    if (action === 'washGem') return runMeta(progression.washGem, payload.gemId || payload.id, payload);
    if (action === 'resolveGemWash') return runMeta(progression.resolveGemWash,
      payload.gemId || payload.id, payload.accept === undefined ? true : payload.accept, payload);
    if (action === 'openSupplyCrate') {
      return runMeta(progression.openSupplyCrate, payload.tier ?? 'ordinary', payload.count ?? 1, payload);
    }

    // --- v11 Universal Runes (9/9/9/3) Actions (NO Masteries) ---
    if (action === 'setRunePage') return runMeta(runes.setRunePage, payload);
    if (action === 'clearRunePage') return runMeta(runes.clearRunePage, payload);
    if (action === 'allocateRune') return runMeta(runes.allocateRune, payload);
    if (action === 'fillRuneCategory') return runMeta(runes.fillRuneCategory, payload);
    if (action === 'refineRune') return runMeta(runes.refineRune, payload);
    if (action === 'synthesizeRunes') return runMeta(runes.synthesizeRunes, payload);
    if (action === 'setRuneWishlist') return runMeta(runes.setRuneWishlist, payload.bucket || payload.category, payload.affixId ?? payload.runeId);
    if (action === 'migrateToRunes') {
      const mRes = runes.migrateV4ToV5(profile, payload);
      if (mRes?.ok && mRes.profile) {
        Object.assign(profile, { runes: mRes.profile.runes, migrationV5: mRes.profile.migrationV5 });
        return runMeta(() => ({ ok: true, report: mRes.report }));
      }
      return mRes;
    }

    if (action === 'upgradeSkill') return runMeta(progression.upgradeSkill, payload.skillId || payload.id);
    if (action === 'upgradeBastion') return runMeta(progression.upgradeBastion);

    if (action === 'collectClaims') return runMeta(collectClaims,payload);
    if (action === 'claimChapterChest') {
      return runMeta(progression.claimChapterStarChest, payload.chapterIdx, payload.milestone);
    }
    if (action === 'claimStageKey') return runMeta(progression.claimStageKeyMilestone, payload.stageMilestone);
    if (action === 'claimPatrol') return runMeta(progression.claimIdlePatrol);
    if (action === 'quickSweep') return runMeta(progression.performQuickSweep);
    if (action === 'claimStarterPack') return runMeta(progression.claimStarterPack,payload);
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
    if (action === 'retrySave') return retrySave();
    if (action === 'rescueSave') return writes.rescue(currentStore());
    if (action === 'previewSave') return previewSave(payload.text);
    if (action === 'exportSave') return exportCurrent(payload.profileOnly === true);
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
      writes.clear();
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
      // Keep the current local slot selected until the offline transfer
      // validates and both destination writes have succeeded.
      const targetCode = parsed.code || null;
      let savePayload;
      try { savePayload = storage.exportSave(parsed.profile, null); }
      catch { return {ok: false, reason: 'invalidSave'}; }
      const store = account.scopedStorage(injected, targetCode);
      const imported = store ? storage.importSave(savePayload, store) : storage.importSave(savePayload);
      if (!imported?.ok) return {ok: false, reason: imported?.reason || 'invalidSave'};
      activeCode = targetCode;
      account.saveActiveCode(activeCode, injected);
      if (activeCode) recentCodes = account.rememberCode(activeCode, injected);
      profile = imported.profile;
      writes.clear();
      account.applyAccountEntitlements(profile, activeCode);
      saveProfile({markDirty: true, pushImmediate: true});
      cancelTerminalChoreo();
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
    storedRun = loadStoredRun();
    writes.inspect(currentStore(), !!existing, !!storedRun, !!storageCall('legacyRunNotice', []));
    // Do NOT mark brand-new untouched accounts dirty so cloud auto-pull restores progress instead of overwriting it!
    saveProfile({markDirty: false});

    cancelTerminalChoreo();
    run = null;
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
    const guest = loadProfile();
    profile = guest || maker(prevLang);
    account.applyAccountEntitlements(profile, null);
    cancelTerminalChoreo();
    run = null;
    storedRun = loadStoredRun();
    writes.inspect(currentStore(), !!guest, !!storedRun, !!storageCall('legacyRunNotice', []));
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
    if (!token || !url) return {ok: false, reason: 'too_large'};
    return {ok: true, url, token, code: activeCode};
  }

  function runVipTool(kind) {
    if (!isVipActive()) return {ok: false, reason: 'vipOnly'};
    if (kind === 'mats') account.vipTopUpMaterials(profile);
    else if (kind === 'unlock') account.vipUnlockStages(profile);
    else if (kind === 'reset') {
      account.vipResetProgress(profile, activeCode);
      cancelTerminalChoreo();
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

  function exportCurrent(profileOnly = false) {
    const store = currentStore();
    const callExport = (runArg) => (
      store
        ? storage.exportSave(profile, runArg, store)
        : storage.exportSave(profile, runArg)
    );
    try {
      // A loaded snapshot belongs in the backup even before pressing Continue.
      // Never silently replace a rejected run with a profile-only backup.
      const snapshot = profileOnly ? null : (run || storedRun);
      const text = callExport(snapshot ? exportRunSafe(snapshot) : null);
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
      writes.clear();
      cancelTerminalChoreo();
      if (imported.profile && typeof imported.profile === 'object') profile = imported.profile;
      else {
        const loaded = loadProfile();
        if (loaded) profile = loaded;
      }
      account.applyAccountEntitlements(profile, activeCode);
      if (profile && typeof profile === 'object') {
        if (!profile.settings || typeof profile.settings !== 'object') profile.settings = {};
        profile.settings.renderer = rendererModeOf(profile);
      }
      const nextRun = imported.run && typeof imported.run === 'object' ? imported.run : loadStoredRun();
      storedRun = null;
      settledIds.clear();
      if (nextRun) {
        run = nextRun;
        prepareRestoredBattle(run);
        ui.screen = isTerminalPhase(run.phase) ? 'results' : 'battle';
      } else {
        run = null;
        if (ui.screen === 'battle' || ui.screen === 'results') ui.screen = 'menu';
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
    'applyTraining', 'applyRefit', 'reinforceSlot', 'forgeSlot', 'upgradeSkill', 'upgradeBastion', 'claimStarterPack',
    'collectClaims', 'claimChapterChest', 'claimStageKey', 'claimPatrol', 'quickSweep',
  ]);
  const SYNTH_SFX_ACTIONS = new Set(['applyGemSynthesis','synthesizeGems', 'autoSynthesizeGems', 'washGem', 'applyTargetWash']);
  const EQUIP_SFX_ACTIONS = new Set(['applyGemFit','restoreGemFit','applyImprint','restoreImprint','applyGearExchange','restoreGearExchange','saveDoctrineLoadout','applyDoctrineLoadout','restoreDoctrineLoadout','configureDoctrine', 'setBlueprint', 'autoEquipBest', 'autoEquipBestGear', 'restoreAutoEquipGear', 'autoFillGemPage', 'equipGear', 'equip', 'equipGem']);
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
    const prevScreen = ui.screen;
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
        } else if (action === 'chooseDraft') {
          if (typeof audio?.playEquip === 'function') audio.playEquip();
          else if (typeof audio?.playUiClick === 'function') audio.playUiClick();
          else audio?.playEvents?.([{type: 'ui', cue: 'equip', time: 0}], audioHint);
          try { draftPickHandler?.(payload?.index, outcome); } catch { /* ignore */ }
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
      if (ui.screen !== prevScreen) {
        notifyScreenChange(prevScreen, ui.screen);
      }
    }
    return outcome;
  }

  return {
    getState: () => run || storedRun,
    getProfile: () => profile,
    getAccount: () => ({
      code: activeCode,
      vip: isVipActive(),
      homeSlot: options.home?.slotFor(activeCode),
      recentCodes: recentCodes.slice(),
      cloud: cloudSnapshot(),
    }),
    switchHomeSlot: () => options.home?.switchSlot(activeCode),
    getCloudSync: cloudSnapshot,
    syncCloud,
    flushCloudPush,
    connectCloud: connectCloudSync,
    connectCloudWorker,
    disconnectCloud: disconnectCloudSync,
    t: translate,
    act,
    skipEntry,
    getUI: () => ({
      entryPacing: entryPacing(),
      screen: ui.screen,
      selectedSlot: ui.selectedSlot,
      hoverSlot: ui.hoverSlot,
      hoverIntent: ui.hoverIntent || '',
      message: ui.message,
      saveIssue: writes.issue(),
      canRescue: writes.canRescue(),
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
      const reducedMotion = profile.settings.reducedMotion === true;
      const audioHint = {reducedMotion};
      let hasDraftCue = false;
      let hasLevelUp = false;
      let levelUpTime = 0;
      const filtered = [];
      for (let i = 0; i < events.length; i += 1) {
        const ev = events[i];
        if (!ev || typeof ev !== 'object') continue;
        // `chooseDraft` already plays crisp confirmation SFX synchronously in `act()`,
        // so drop its duplicate `{ type: 'ui', action: 'choose_draft' }` echo here.
        if (ev.type === 'ui' && ev.action === 'choose_draft') continue;
        if (ev.type === 'draft' || ev.type === 'draft_open') hasDraftCue = true;
        if (ev.type === 'level_up') {
          hasLevelUp = true;
          levelUpTime = Number.isFinite(ev.time) ? ev.time : 0;
        }
        filtered.push(ev);
      }
      // Queued level-ups (while draft is already open) emit `level_up` without `draft`;
      // forward a single `draft` SFX cue so audio plays once without double-playing.
      if (hasLevelUp && !hasDraftCue) {
        filtered.push({type: 'draft', time: levelUpTime});
      }
      if (!filtered.length) return;
      try {
        if (typeof audio.consumeEvents === 'function') audio.consumeEvents(filtered, audioHint);
        else audio.playEvents?.(filtered, audioHint);
      } catch (error) { console.error(error); }
    },
    settleTerminal,
    saveCheckpoint: saveRun,
    cancelTerminalChoreo,
    isTerminalChoreoPending: () => terminalChoreoPending,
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
        hardwareActors: null,
        qualityTier: 'balanced',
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
      terminalChoreoHandler = typeof bridge?.onTerminal === 'function' ? bridge.onTerminal : null;
      terminalCancelHandler = typeof bridge?.onTerminalCancel === 'function' ? bridge.onTerminalCancel : null;
      draftPickHandler = typeof bridge?.onDraftPick === 'function' ? bridge.onDraftPick : null;
      screenChangeHandler = typeof bridge?.onScreenChange === 'function' ? bridge.onScreenChange : null;
    },
    integration: () => ({
      engine: engine.integrationInfo?.() || {contract: 4},
      modules: Object.fromEntries(Object.entries(MODULES).map(([k, v]) => [k, !!v])),
    }),
  };
}

function clear(node) {
  if (!node) return;
  if ('__ffInspector' in node) node.__ffInspector = null;
  if ('__ffDraftSig' in node) node.__ffDraftSig = '';
  if (node.childNodes && node.childNodes.length === 0) return;
  node.replaceChildren();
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
  const home = homeCampaign(globalThis);
  const api = await createController({storage:home?.storage, home});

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
      const syncParam = !home?.skipPairing && params.get('sync');
      const codeParam = params.get('code');
      const rawHash = window.location.hash || '';
      const hasCloudHash = !home?.skipPairing && (rawHash.includes('cfsync=') || rawHash.includes('ghsync='));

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

  // iOS 26/27 standalone Home Screen Web App guard:
  // - Fresh installs (no deprecated black-translucent meta tag): safe-area-inset-top is 0px,
  //   #ff-ios-statusbar-guard (12px solid #0d1014 at top:0 z-index:9999) + fixed topbar trigger
  //   WebKit's top-edge color sampling -> solid #0d1014 status bar with ZERO blur & ZERO chin gap.
  // - Legacy cached black-translucent shortcuts: safe-area-inset-top > 20px (~47-62px), so we add
  //   `is-ios-translucent-pwa` to apply 100vh chin-gap cure and push header clear below the ~86pt blur.
  try {
    const nav = globalThis.navigator;
    const isStandalone = nav?.standalone === true
      || globalThis.matchMedia?.('(display-mode: standalone)')?.matches === true
      || globalThis.matchMedia?.('(display-mode: fullscreen)')?.matches === true;
    const ua = String(nav?.userAgent || '');
    const isIos = /iPhone|iPad|iPod/i.test(ua)
      || (/Macintosh/i.test(ua) && Number(nav?.maxTouchPoints || 0) > 1);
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
      const syncTranslucentClass = () => {
        if (!guard || !document.documentElement) return;
        const gh = guard.getBoundingClientRect ? guard.getBoundingClientRect().height : 0;
        document.documentElement.classList.toggle('is-ios-translucent-pwa', gh > 20);
      };
      const armGuard = () => {
        if (!guard) return;
        syncTranslucentClass();
        guard.style.top = '5px';
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (guard) {
              guard.style.top = '0px';
              syncTranslucentClass();
            }
          });
        });
      };
      armGuard();
      window.addEventListener?.('resize', syncTranslucentClass, {passive: true});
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
  let staticMenu = false;
  let frozenBattleFrame = '';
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
    if (typeof node.addEventListener === 'function') {
      node.addEventListener('webglcontextlost', (ev) => {
        ev?.preventDefault?.();
      }, false);
      node.addEventListener('webglcontextrestored', () => {
        if (api.getProfile()?.settings?.renderer !== 'canvas2d') {
          activateWebGL2();
        }
      }, false);
    }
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
    glRenderer?.suspend?.();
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

  const isReducedMotion = () => Boolean(api.getProfile()?.settings?.reducedMotion);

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
        qualityTier: stats.qualityTier || 'high',
        hardwareActors: stats.hardwareActors ?? null,
        fallbackReason: '',
      };
    }
    const stateNow = api.getState();
    const dpr = Number((globalThis.devicePixelRatio || 1).toFixed(2));
    const c2dStats = (activeRenderer && typeof activeRenderer.getStats === 'function')
      ? (activeRenderer.getStats() || {})
      : {};
    return {
      ...c2dStats,
      backend: 'canvas2d',
      requested,
      ready: Boolean(activeRenderer),
      fps: Math.round(c2dFps),
      drawCalls: c2dStats.drawCalls ?? 0,
      lights: c2dStats.lights ?? 0,
      particles: c2dStats.particles ?? 0,
      actors: c2dStats.actors ?? (Array.isArray(stateNow?.enemies) ? stateNow.enemies.length : 0),
      hardwareActors: c2dStats.hardwareActors ?? null,
      qualityTier: c2dStats.qualityTier || 'balanced',
      dpr,
      hdr: false,
      frameMs: Number(c2dFrameMs.toFixed(2)),
      cameraReady: true,
      fallbackReason,
    };
  };

  let draw = () => {};
  let refresh = () => {};
  let last = performance.now();
  let seen = '';
  let lastFocusSyncMs = Date.now();
  let lastRenderedScreen = api.getUI().screen;
  let vtPending = false;
  let vtPendingToken = 0;
  let lastInspectorLiveKey = '';
  let lastInspectorPaintAt = 0;
  let lastDraftCardClickAt = -1000;

  const terminalChoreo = createTerminalChoreography({
    durationMs: TERMINAL_CHOREO_MS,
    doc: typeof document !== 'undefined' ? document : null,
  });

  if (shell.overlayRoot && typeof shell.overlayRoot.addEventListener === 'function') {
    shell.overlayRoot.addEventListener('click', (event) => {
      const btn = event.target?.closest?.('button[data-action="chooseDraft"]');
      if (btn && !btn.disabled) lastDraftCardClickAt = performance.now();
    }, true);
  }

  // Tap/pointerdown anywhere on the battle canvas cleanly skips an active 1.5s Boss Intro!
  if (canvas && typeof canvas.addEventListener === 'function') {
    canvas.addEventListener('pointerdown', () => {
      api.skipEntry?.();
      try { activeRenderer?.skipBossIntro?.(); } catch { /* ignore */ }
    }, {passive: true});
  }

  const handleDraftPickFeedback = (index, outcome) => {
    // Pointer clicks already launch flyIconToTarget + haptic in build-panel.js;
    // handle keyboard picks (`1`/`2`/`3`) cleanly here with zero double-playing!
    if ((performance.now() - lastDraftCardClickAt) <= 80) return;
    const reduced = isReducedMotion();
    const fb = getFeedback('draft_pick', reduced);
    if (fb?.haptic) triggerHaptic(fb.haptic, reduced);
    if (reduced || !Number.isInteger(index) || typeof document === 'undefined') return;
    try {
      const cardBtn = shell.overlayRoot?.querySelector?.(`[data-testid="draft-choice-${index}"]`);
      if (!cardBtn) return;
      const skillId = outcome?.skillId || cardBtn.getAttribute?.('data-skill-id') || 'gun';
      const slotIdx = Number.isInteger(outcome?.slotIndex)
        ? Math.max(0, Math.min(MAX_ACTIVE_SKILLS, outcome.slotIndex))
        : 0;
      const slotSelector = `[data-testid="hud-skill-slot-${slotIdx}"]`;
      const targetEl = document.querySelector?.(slotSelector) || null;
      const sourceEl = cardBtn.querySelector?.('.ff-choice-icon') || cardBtn;
      const sourceRect = sourceEl?.getBoundingClientRect?.() || null;
      const targetRect = targetEl?.getBoundingClientRect?.() || null;
      const palette = readCssPalette(document);
      const color = SKILLS[skillId]?.color || palette.cyan;
      flyIconToTarget(document, sourceRect, targetRect, {
        iconNode: catalogIcon(document, skillId, 34),
        color,
        duration: fb?.flyDurationMs || 350,
        reduced,
        onLand() {
          const landed = document.querySelector?.(slotSelector) || targetEl;
          if (!landed?.classList) return;
          landed.classList.remove('is-slot-landed');
          landed.classList.add('is-slot-landed');
          const tid = setTimeout(() => landed.classList.remove('is-slot-landed'), 380);
          if (tid && typeof tid.unref === 'function') tid.unref();
        },
      });
    } catch { /* ignore in stub DOM */ }
  };

  const handleTerminalChoreo = (state, opts, completeToResults) => {
    const reduced = isReducedMotion();
    terminalChoreo.start({
      runId: state?.runId,
      phase: state?.phase,
      reducedMotion: reduced,
      onTrigger() {
        if (!opts?.alreadyEmitted && state && (state.phase === 'victory' || state.phase === 'defeat')) {
          const ev = {
            type: state.phase === 'victory' ? 'victory' : 'defeat',
            stage: state.stageNum || state.stageNumber || state.stage || 1,
            time: state.time || 0,
          };
          try {
            activeRenderer?.ingestEvents?.([ev], {reducedMotion: reduced});
          } catch (error) { console.error(error); }
          api.publish([ev]);
        }
      },
      onComplete() {
        completeToResults();
      },
    });
  };

  const applyScreenTransition = (fromScreen, toScreen) => {
    if (!toScreen || fromScreen === toScreen) return;
    lastRenderedScreen = toScreen;
    const vtDir = resolveViewTransitionDirection(fromScreen, toScreen);
    const token = ++vtPendingToken;
    vtPending = true;
    const doSwap = () => {
      if (token !== vtPendingToken) return;
      vtPending = false;
      seen = '';
      lastInspectorLiveKey = '';
      try { shell?.render?.(); } catch (error) { console.error(error); }
      refresh({force: true, now: performance.now()});
      try { draw(); } catch (error) { console.error(error); }
      if (toScreen !== 'battle' && !activeRenderer) requestAnimationFrame(warmRenderer);
    };
    const vt = runViewTransition(vtDir, doSwap, {reducedMotion: isReducedMotion()});
    if (!vt) {
      if (token === vtPendingToken) vtPending = false;
    } else if (vt.updateCallbackDone && typeof vt.updateCallbackDone.finally === 'function') {
      vt.updateCallbackDone.finally(() => {
        if (token === vtPendingToken) vtPending = false;
      }).catch(() => {});
    } else if (vt.finished && typeof vt.finished.finally === 'function') {
      vt.finished.finally(() => {
        if (token === vtPendingToken) vtPending = false;
      }).catch(() => {});
    }
  };

  const syncRendererBackend = (requestedMode) => {
    const desired = requestedMode === 'canvas2d' ? 'canvas2d' : 'webgl2';
    staticMenu = false;
    frozenBattleFrame = '';
    lastDrawnScreen = '';
    if (desired === 'webgl2') activateWebGL2();
    else activateCanvas2D('');
    try { activeRenderer?.resize?.(); } catch (error) { console.error(error); }
    try { draw(); } catch (error) { console.error(error); }
  };

  api.setRendererBridge?.({
    onChange: syncRendererBackend,
    getStats: readRenderStats,
    onTerminal: handleTerminalChoreo,
    onTerminalCancel: () => terminalChoreo.cancel(),
    onDraftPick: handleDraftPickFeedback,
    onScreenChange: applyScreenTransition,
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

  // Paint the interactive lobby before shader compilation and the first PBR bake.
  // A renderer switch or immediate deployment can satisfy this earlier.
  let paintObserver = null;
  let warmTimeout;
  const warmRenderer = () => {
    paintObserver?.disconnect();
    clearTimeout(warmTimeout);
    if (!activeRenderer && !document.hidden && !vtPending) syncRendererBackend(api.getProfile()?.settings?.renderer);
  };
  // Two rAFs can still precede presentation on a cold compositor. Let the
  // browser confirm the first content paint before submitting any GL work.
  if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes('paint')) {
    paintObserver = new PerformanceObserver((entries) => {
      if (!entries.getEntriesByName('first-contentful-paint').length) return;
      paintObserver.disconnect();
      clearTimeout(warmTimeout);
      // Leave a brief input window after paint. An immediate deployment
      // compiles directly for the battlefield instead of baking a whole city
      // at lobby resolution and resizing it just as the player taps.
      warmTimeout = setTimeout(() => requestAnimationFrame(warmRenderer), 220);
    });
    paintObserver.observe({type: 'paint', buffered: true});
    // Embedded browsers may implement paint timing without delivering FCP.
    warmTimeout = setTimeout(warmRenderer, 1800);
  } else {
    requestAnimationFrame(() => requestAnimationFrame(warmRenderer));
  }

  if (typeof audioMod.createAudio === 'function') {
    try { api.setAudio(audioMod.createAudio({settings: api.getProfile().settings})); }
    catch (error) { console.error(error); }
  }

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
    if (reason === 'webgl2_context_lost') {
      // BUG-13 fix: keep glCanvas mounted so transient mobile webglcontextrestored can auto-recover 3D!
      activateCanvas2D(reason);
    } else {
      try { glRenderer?.dispose?.(); } catch { /* ignore */ }
      glRenderer = null;
      resetGlCanvas();
      activateCanvas2D(reason);
    }
    lastDrawnScreen = 'battle';
    try { activeRenderer?.resize?.(); } catch (e) { console.error(e); }
    renderWithRenderer(activeRenderer, state, uiState);
  };

  let lastMenuDrawAt = 0;
  let menuBackdropState = null;
  const resolveMenuCamMode = (screen) => {
    if (screen === 'menu' || screen === 'home') return 'lobby';
    if (screen === 'armory') return globalThis.__ffArmorySubTab === 'crates' ? 'supply' : 'gear';
    if (screen === 'gems') return 'runes';
    if (screen === 'runes' || screen === 'skills' || screen === 'bastion' || screen === 'codex' || screen === 'results' || screen === 'supply') return screen;
    return 'lobby';
  };

  draw = () => {
    const view = api.getUI();
    if (!activeRenderer && view.screen === 'battle' && !fallbackReason) {
      syncRendererBackend(api.getProfile()?.settings?.renderer);
      return;
    }
    if (view.screen !== 'battle') {
      frozenBattleFrame = '';
      const screenChanged = lastDrawnScreen !== view.screen;
      const leftBattle = lastDrawnScreen === 'battle';
      lastDrawnScreen = view.screen;
      // Always wipe combat 2D HUD canvas when outside battle so spree/popups/wall HP never bleed through menus
      if (hudCanvas && (screenChanged || leftBattle)) {
        clearCanvas2D(hudCanvas);
      }
      if (activeRenderer) {
        const prof = api.getProfile();
        const reducedMotion = Boolean(prof?.settings?.reducedMotion);
        const nowMs = performance.now();
        const minInterval = activeBackend === 'webgl2' ? 66 : 200;
        if (!screenChanged && !activeRenderer.needsRedraw?.()
            && (reducedMotion || staticMenu || nowMs - lastMenuDrawAt < minInterval)) return;
        lastMenuDrawAt = nowMs;
        const camMode = resolveMenuCamMode(view.screen);
        try {
          if (screenChanged) activeRenderer.resize?.();
          if (activeBackend === 'webgl2') activeRenderer.setMenuCameraMode?.(camMode);
          if (!menuBackdropState) {
            menuBackdropState = createRunState({
              stageId: prof?.settings?.expedition || 'stage_5',
              seed: 1105,
              profile: prof,
            });
            menuBackdropState.enemies = [];
            menuBackdropState.projectiles = [];
            menuBackdropState.hazards = [];
            menuBackdropState.clouds = [];
            menuBackdropState.effects = [];
            menuBackdropState.phase = 'playing';
            menuBackdropState.paused = false;
          } else if (screenChanged) {
            menuBackdropState.metaStats = progression.computeMetaStats(prof);
          }
          const language = (prof?.settings?.language || prof?.language) === 'zh' ? 'zh' : 'en';
          renderWithRenderer(activeRenderer, menuBackdropState, {
            cameraMode: camMode,
            lang: language,
            language,
            reducedMotion,
            settings: { reducedMotion, language },
            range: false,
            isMenuBackdrop: true,
          });
          if (screenChanged && activeBackend === 'webgl2') {
            const stats = activeRenderer.getStats?.();
            // Keep the city backdrop while avoiding a permanent GPU queue on
            // software renderers and phones that hit the lowest quality tier.
            staticMenu = !!stats?.isSoftware || stats?.qualityTier === 'lite';
          }
          if (hudCanvas) clearCanvas2D(hudCanvas);
        } catch (error) {
          console.error('[fencefall] menu render failed', error);
          if (activeBackend === 'webgl2') activateCanvas2D('webgl2_runtime_error');
        }
      }
      return;
    }
    if (activeBackend === 'webgl2' && lastDrawnScreen !== 'battle') {
      try { activeRenderer?.setMenuCameraMode?.('battle'); } catch (_e) {}
    }
    if (lastDrawnScreen !== 'battle') {
      lastDrawnScreen = 'battle';
      try { activeRenderer?.resize?.(); } catch (error) { console.error(error); }
    }
    const state = api.getState();
    if (activeRenderer && state) {
      const prof = api.getProfile();
      const language = (prof?.settings?.language || prof?.language) === 'zh' ? 'zh' : 'en';
      const reducedMotion = Boolean(prof?.settings?.reducedMotion);
      // A parked scene should not keep a second GPU queue running underneath
      // a decision, drain a phone battery, or advance gait and camera time.
      const frozen = state.paused || state.hiddenPaused || state.phase === 'draft'
        || state.phase === 'roulette' || !!state.eliteRoulette;
      const frameKey = frozen
        ? [state.runId, state.tick, state.phase, activeBackend, language, reducedMotion,
          view.selectedSlot, view.hoverSlot, state.draft?.id, state.eliteRoulette?.id].join('|')
        : '';
      if (frozen && frozenBattleFrame === frameKey && activeRenderer.isReady?.() !== false
          && !activeRenderer.needsRedraw?.()) return;
      frozenBattleFrame = frameKey;
      const uiState = {
        selectedSlot: view.selectedSlot,
        hoverSlot: view.hoverSlot,
        hoverIntent: view.hoverIntent,
        lang: language,
        language,
        reducedMotion,
        settings: {
          reducedMotion,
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
          if (canvas && hudCanvas?.__ffCameraTransform) {
            canvas.__ffCameraTransform = hudCanvas.__ffCameraTransform;
          }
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
      shell?.paintSupply?.(state,language,reducedMotion);
    }
  };

  const inspectorLiveKeyOf = (state) => {
    const gun = state?.gun || {};
    return `${Math.floor(Number(gun.mag ?? 0))}|${Math.floor(Number(gun.maxMag ?? 30))}|${Number(gun.reloadTimer) > 0 ? 1 : 0}|${Math.floor(Number(state?.kills ?? 0))}|${state?.manualAim?.active ? 1 : 0}`;
  };

  refresh = ({force = false, now = performance.now()} = {}) => {
    const view = api.getUI();
    const state = api.getState();
    const prof = api.getProfile();
    const cloud = api.getCloudSync?.();
    api.syncMusic?.();
    const hasRoulette = Boolean(state?.eliteRoulette && !state.eliteRoulette.resolved) || state?.phase === 'roulette';
    const isModal = Boolean(state && (state.phase === 'draft' || hasRoulette));
    const mark = computeUiMark(view, state, prof, cloud);

    if (!force && mark === seen) {
      // Live Gunner Inspector updates mag/kills in-place at ~10Hz WITHOUT calling build.renderBuildPanel!
      if (view.screen === 'battle' && state && view.selectedSlot >= 0 && !isModal) {
        const liveKey = inspectorLiveKeyOf(state);
        if (liveKey !== lastInspectorLiveKey && (now - lastInspectorPaintAt) >= INSPECTOR_LIVE_THROTTLE_MS) {
          lastInspectorLiveKey = liveKey;
          lastInspectorPaintAt = now;
          try {
            const patched = patchGunnerInspectorLive(shell.panelRoot, state, api);
            if (!patched && typeof build.updateGunnerInspectorLive === 'function') {
              build.updateGunnerInspectorLive(shell.panelRoot, state, api);
            }
          } catch (error) { console.error('[fencefall] inspector live patch failed', error); }
        }
      }
      if (view.screen === 'battle' && !vtPending && shell.menuRoot?.childNodes?.length > 0) {
        try { meta.renderMetaPanel(shell.menuRoot, 'battle', state, prof, api); }
        catch { clear(shell.menuRoot); }
      }
      return;
    }
    seen = mark;

    try {
      const stateNow = api.getState();
      if (view.screen === 'battle' && stateNow) {
        const host = isModal ? shell.overlayRoot : shell.panelRoot;
        clear(host === shell.overlayRoot ? shell.panelRoot : shell.overlayRoot);
        build.renderBuildPanel(host, stateNow, api);
        if (!isModal && view.selectedSlot >= 0) {
          lastInspectorLiveKey = inspectorLiveKeyOf(stateNow);
          lastInspectorPaintAt = now;
        } else {
          lastInspectorLiveKey = '';
          lastInspectorPaintAt = 0;
        }
        if (shell.menuRoot && shell.menuRoot.childNodes?.length > 0) {
          meta.renderMetaPanel(shell.menuRoot, 'battle', stateNow, api.getProfile(), api);
        } else {
          clear(shell.menuRoot);
        }
      } else if (view.screen === 'battle') {
        clear(shell.overlayRoot);
        clear(shell.panelRoot);
        if (shell.menuRoot && shell.menuRoot.childNodes?.length > 0) {
          meta.renderMetaPanel(shell.menuRoot, 'battle', stateNow, api.getProfile(), api);
        } else {
          clear(shell.menuRoot);
        }
        lastInspectorLiveKey = '';
        lastInspectorPaintAt = 0;
      } else {
        clear(shell.overlayRoot);
        if (shell.menuRoot) clear(shell.panelRoot);
        lastInspectorLiveKey = '';
        lastInspectorPaintAt = 0;
        meta.renderMetaPanel(shell.menuRoot || shell.panelRoot, view.screen, stateNow, api.getProfile(), api);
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
      if (state) {
        state.hiddenPaused = true;
        if (state.manualAim) state.manualAim.active = false;
        if (api.getUI().screen === 'battle') api.saveCheckpoint();
      }
      api.flushCloudPush?.();
    } else {
      requestAnimationFrame(warmRenderer);
    }
    last = performance.now();
    api.syncMusic?.();
    maybePullOnForeground();
    refresh({now: last});
  });
  window.addEventListener('pagehide', () => {
    glRenderer?.suspend?.();
    if (!document.hidden && api.getUI().screen === 'battle') api.saveCheckpoint();
    api.flushCloudPush?.();
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    frozenBattleFrame = '';
    lastDrawnScreen = '';
    last = performance.now();
    requestAnimationFrame(warmRenderer);
  });
  window.addEventListener('focus', maybePullOnForeground);

  const handleViewportResize = () => {
    frozenBattleFrame = '';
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
    // Rendering may compile shaders or await a view transition. Do not run
    // an invisible battle, drain a magazine or level up before its first draw.
    if (state && view.screen === 'battle' && activeRenderer && !vtPending && lastDrawnScreen === 'battle') {
      if (document.hidden) state.hiddenPaused = true;
      const prevPhase = state.phase;
      const prevRoulette = state.eliteRoulette;
      const prevSupply=state.systems?.supplyRecap;
      try {
        const simDt = view.entryPacing ? dt / state.speed : dt;
        if (typeof engine.advanceRun === 'function') engine.advanceRun(state, simDt);
        else engine.advance?.(state, simDt);
      } catch (error) { console.error(error); }
      const events = takeEventsSafe(state);
      let hasTerminalEvent = false;
      if (events.length) {
        const reducedMotion = isReducedMotion();
        const copies = events.map((item) => {
          if (item && (item.type === 'victory' || item.type === 'defeat')) hasTerminalEvent = true;
          return {...item};
        });
        try {
          activeRenderer?.ingestEvents?.(copies.map((item) => ({...item})), {reducedMotion});
        } catch (error) { console.error(error); }
        api.publish(copies);
      }
      if (state.phase !== prevPhase && (state.phase === 'victory' || state.phase === 'defeat' || state.phase === 'abandon')) {
        api.settleTerminal({alreadyEmitted: hasTerminalEvent});
      } else if ((prevPhase !== 'draft' && state.phase === 'draft') || (!prevRoulette && state.eliteRoulette)
          || prevSupply!==state.systems?.supplyRecap) {
        api.saveCheckpoint();
      }
    }
    const curScreen = api.getUI().screen;
    if (!vtPending && curScreen !== lastRenderedScreen) {
      applyScreenTransition(lastRenderedScreen, curScreen);
    }
    if (!vtPending) {
      try { shell?.render?.(); } catch (error) { console.error(error); }
      try { draw(); } catch (error) { console.error(error); }
      refresh({now});
    }
    requestAnimationFrame(frame);
  };

  lastRenderedScreen = api.getUI().screen;
  try { shell?.render?.(); } catch (error) { console.error(error); }
  refresh({force: true, now: last});
  draw();
  requestAnimationFrame(frame);
}

if (typeof document !== 'undefined' && document.getElementById('app')) mount();
