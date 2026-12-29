import {PROFILE_KEY, RUN_KEY, importSave} from './storage.js';

/**
 * Distinguish an unused local slot from unreadable data. Never replace invalid
 * progress by playing a fresh profile. An explicit, validated import can restore
 * the slot. This helper does not create another copy in localStorage.
 */
export function localProgress() {
  let blocked = '';
  let failedProfile = '';
  let failedRun = '';
  let unreadable = false;

  function clear() {
    blocked = failedProfile = failedRun = '';
    unreadable = false;
  }

  function issue() {
    return blocked || failedProfile || failedRun;
  }

  function inspect(store, hasProfile, hasRun, legacyRun = false) {
    clear();
    try {
      if (!store) throw new Error('no local storage');
      if (!hasProfile && store.getItem(PROFILE_KEY) != null) blocked = 'unreadableProfile';
      else if (!hasRun && !legacyRun && store.getItem(RUN_KEY) != null) blocked = 'unreadableRun';
    } catch {
      unreadable = true;
      blocked = 'storage_unavailable';
    }
    return issue();
  }

  function retry(store) {
    if (!unreadable) return;
    // Storage access may be restored while an old profile becomes visible.
    // The user can export the in-memory session before reloading this slot.
    inspect(store, false, false);
  }

  function write(kind, commit) {
    if (blocked || (kind === 'run' && failedProfile)) {
      return {ok:false, reason:issue()};
    }
    let res;
    try {
      res = commit();
    } catch {
      res = {ok:false, reason:'storage_unavailable'};
    }
    const failure = res?.ok ? '' : res?.reason || 'storage_unavailable';
    if (kind === 'profile') failedProfile = failure;
    else failedRun = failure;
    return failure ? {ok:false,reason:failure} : {ok:true};
  }

  /** Access the current scoped game slot only when the player requests an
   * emergency copy. No account settings, other slots or credentials. */
  function rescue(store) {
    if (!blocked || unreadable) return {ok:false,reason:'storage_unavailable'};
    try {
      const profile = store.getItem(PROFILE_KEY);
      const run = store.getItem(RUN_KEY);
      return {ok:true,text:JSON.stringify({format:'fencefall-recovery',profile,run})};
    } catch {
      return {ok:false,reason:'storage_unavailable'};
    }
  }

  return {inspect,clear,issue,write,retry,rescue,isBlocked:()=>!!blocked,canRescue:()=>!!blocked&&!unreadable};
}

/** Validate and migrate in a disposable in-memory slot. */
export function previewSave(text) {
  const buffer = new Map();
  const result = importSave(text, {
    getItem:k=>buffer.get(k) ?? null,
    setItem:(k,v)=>buffer.set(k,v),
    removeItem:k=>buffer.delete(k),
  });
  if (!result.ok) return result;
  const {profile,run,notice}=result;
  return {
    ok:true, level:profile.commander.level, stage:profile.campaign.highestCleared,
    selected:profile.campaign.selectedStage, gems:profile.gems.bag.length,
    trialCount:profile.campaign.frontierTrials.length, gear:profile.gear.bag.length,
    run:run ? {stage:run.stageNumber,wave:run.wave.current,phase:run.phase,endless:!!run.endless} : null,
    notice,
  };
}
