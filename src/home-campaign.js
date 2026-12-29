import {accountProfileKey, accountRunKey, loadActiveCode, normalizeCode} from './account.js';

// The VIP code is shared. Never erase a save based on the code or user agent.
// Isolate only the iPhone Home Screen campaign and keep the previous slot recoverable.
const code = 'CHUQONU';
const profileKey = accountProfileKey(code);
const runKey = accountRunKey(code);
const prefix = 'fencefall.v14.360.iphone.';
const choiceKey = prefix + code + '.slot';

export function homeCampaign(env) {
  try {
    const nav = env.navigator;
    if (!/iPhone/i.test(nav?.userAgent || '') ||
        !(nav.standalone === true || env.matchMedia?.('(display-mode: standalone)')?.matches)) return null;
    const store = env.localStorage;
    const url = new URL(env.location.href);
    const linkedCode = normalizeCode(url.searchParams.get('code'));
    const active = loadActiveCode(store);
    const selected = store.getItem(choiceKey);
    const previous = store.getItem(profileKey) != null || store.getItem(runKey) != null;
    // A first-time install must never mistake its first earned progress for a legacy save.
    const target = (linkedCode || active) === code;
    if (!selected && !previous && !target) {
      store.setItem(choiceKey, 'current');
      return null;
    }
    if (selected === 'current' || (!selected && (linkedCode || active) !== code)) return null;
    if (!selected) {
      store.setItem(choiceKey, 'fresh');
      if (store.getItem(choiceKey) !== 'fresh') return null;
    }
    const fresh = selected !== 'original';
    const map = key => fresh && (key === profileKey || key === runKey ||
        (target && key.startsWith('fencefall.v1.cloud.'))) ? prefix + key : key;
    const storage = {
      getItem: key => store.getItem(map(key)),
      setItem: (key, value) => store.setItem(map(key), value),
      removeItem: key => store.removeItem(map(key)),
    };
    // Old Home Screen links can carry a pairing token. Don't import it on boot.
    if (target && fresh) {
      url.searchParams.delete('sync');
      if (/cfsync=|ghsync=/.test(url.hash)) url.hash = '';
      if (url.href !== env.location.href) {
        try { env.history.replaceState(null, '', url.href); } catch { /* Also guarded in boot. */ }
      }
    }
    return {
      storage, skipPairing: target && fresh,
      // Do not reuse an already loaded cloud session across the slot boundary.
      cloudMatches: current => !fresh || (current === code) === target,
      slotFor: current => previous && current === code ? (fresh ? 'fresh' : 'original') : null,
      switchSlot(current) {
        if (current !== code || !previous) return false;
        const next = fresh ? 'original' : 'fresh';
        try {
          store.setItem(choiceKey, next);
          if (store.getItem(choiceKey) !== next) return false;
          env.location.reload();
          return true;
        } catch { return false; }
      },
    };
  } catch { return null; }
}
