/**
 * Fencefall v6 — Passwordless Code Login, VIP Unlimited Diamonds,
 * Per-Account Scoped Storage, and 1-Tap Cross-Device Sync Links.
 */
import {CURRENCIES, TOTAL_STAGES} from './shared.js';
import {stageIdFor} from './data/expeditions.js';
import {getGearBaseStats} from './data/meta-catalog.js';
import {createDefaultProfile} from './state.js';
import {PROFILE_KEY, RUN_KEY} from './storage.js';
import {paidHistory} from './systems/doctrines-history.js';
import {UNLIMITED_DIAMONDS} from './systems/progression.js';

export const ACCOUNT_ACTIVE_KEY = 'fencefall.v1.account.active';
export const ACCOUNT_RECENT_KEY = 'fencefall.v1.account.recent';
export const SYNC_PREFIX = 'FFSYNC1.';
export const VIP_CODES = Object.freeze(['CHUQONU', 'CHUQONU888', 'VIP888']);
const VIP_CODE_SET = new Set(VIP_CODES);
const CODE_RE = /^[A-Z0-9_-]{2,24}$/;
const MAX_RECENT = 6;
// Base64 expands a valid near-256 KiB transfer beyond the old 256k-character limit.
const MAX_SYNC_BODY_CHARS = 512000;
// Leave space for the surrounding request fields in the 256 KiB envelope.
const CLOUD_PROFILE_BYTES = 255 * 1024;
const TOKEN_PROFILE_BYTES = Math.floor(MAX_SYNC_BODY_CHARS * 3 / 4) - 128;
const MIN_TRANSFER_HISTORY = 120;

export function normalizeCode(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^#+/, '').toUpperCase();
  if (!CODE_RE.test(cleaned)) return null;
  return cleaned;
}

export function isVipCode(code) {
  const norm = normalizeCode(code);
  return norm != null && VIP_CODE_SET.has(norm);
}

export function accountProfileKey(code) {
  const norm = normalizeCode(code);
  return norm ? `fencefall.v1.acct.${norm}.profile` : PROFILE_KEY;
}

export function accountRunKey(code) {
  const norm = normalizeCode(code);
  return norm ? `fencefall.v1.acct.${norm}.run` : RUN_KEY;
}

function defaultStorage() {
  try {
    if (typeof globalThis.localStorage !== 'undefined') return globalThis.localStorage;
  } catch { /* ignore */ }
  return null;
}

/**
 * Transparent storage proxy that namespaces PROFILE_KEY & RUN_KEY per login code,
 * keeping Guest (null) mapped verbatim to legacy keys.
 */
export function scopedStorage(baseStorage, code) {
  const store = baseStorage || defaultStorage();
  const norm = normalizeCode(code);
  if (!store || !norm) return store;
  const pKey = accountProfileKey(norm);
  const rKey = accountRunKey(norm);
  const mapKey = (key) => (key === PROFILE_KEY ? pKey : key === RUN_KEY ? rKey : key);
  return {
    getItem(key) { return store.getItem(mapKey(key)); },
    setItem(key, value) { return store.setItem(mapKey(key), value); },
    removeItem(key) { return store.removeItem(mapKey(key)); },
  };
}

export function loadActiveCode(storage) {
  const store = storage || defaultStorage();
  if (!store || typeof store.getItem !== 'function') return null;
  try {
    return normalizeCode(store.getItem(ACCOUNT_ACTIVE_KEY));
  } catch {
    return null;
  }
}

export function saveActiveCode(code, storage) {
  const store = storage || defaultStorage();
  if (!store) return false;
  const norm = normalizeCode(code);
  try {
    if (norm && typeof store.setItem === 'function') store.setItem(ACCOUNT_ACTIVE_KEY, norm);
    else if (typeof store.removeItem === 'function') store.removeItem(ACCOUNT_ACTIVE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function loadRecentCodes(storage) {
  const store = storage || defaultStorage();
  if (!store || typeof store.getItem !== 'function') return [];
  try {
    const raw = store.getItem(ACCOUNT_RECENT_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const item of list) {
      const norm = normalizeCode(item);
      if (norm && !out.includes(norm)) out.push(norm);
      if (out.length >= MAX_RECENT) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function rememberCode(code, storage) {
  const store = storage || defaultStorage();
  const norm = normalizeCode(code);
  if (!store || !norm || typeof store.setItem !== 'function') return loadRecentCodes(store);
  const next = [norm, ...loadRecentCodes(store).filter((item) => item !== norm)].slice(0, MAX_RECENT);
  try {
    store.setItem(ACCOUNT_RECENT_KEY, JSON.stringify(next));
  } catch { /* ignore */ }
  return next;
}

export function applyAccountEntitlements(profile, code) {
  if (!profile || typeof profile !== 'object') return profile;
  if (!profile.currencies || typeof profile.currencies !== 'object') {
    profile.currencies = {};
  }
  const norm = normalizeCode(code);
  if (norm) {
    profile.accountCode = norm;
    if (isVipCode(norm)) {
      profile.unlimitedDiamonds = true;
      profile.currencies.diamonds = UNLIMITED_DIAMONDS;
    } else {
      const wasUnlimited = profile.unlimitedDiamonds === true;
      profile.unlimitedDiamonds = false;
      if (wasUnlimited && profile.currencies.diamonds >= UNLIMITED_DIAMONDS) {
        profile.currencies.diamonds = 0;
      }
    }
  } else {
    const wasUnlimited = profile.unlimitedDiamonds === true;
    delete profile.accountCode;
    profile.unlimitedDiamonds = false;
    if (wasUnlimited && profile.currencies.diamonds >= UNLIMITED_DIAMONDS) {
      profile.currencies.diamonds = 0;
    }
  }
  return profile;
}

// --- Compact Cross-Device Sync Token (UTF-8 safe Base64URL, browser + Node) ---

function toBase64Url(text) {
  if (typeof globalThis.Buffer === 'function') {
    return globalThis.Buffer.from(text, 'utf8').toString('base64')
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return globalThis.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(token) {
  const padded = token.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((token.length + 3) % 4);
  if (typeof globalThis.Buffer === 'function') {
    return globalThis.Buffer.from(padded, 'base64').toString('utf8');
  }
  const binary = globalThis.atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

// The profile inventory stays in standard V14 object form. Strip only
// derivable fields. Drop old payment IDs only when required by the exact
// UTF-8 budget, starting with the archive. Never truncate items or replace
// a profile with an empty inventory.
function fitTransferProfile(profile, budget) {
  const history = paidHistory(profile, Object.keys(profile?.settlementLedger || {}));
  if (!history) return null;
  const ids = history.settledRuns;
  const raw = JSON.stringify({ ...profile, settledArchive: undefined, ...history, settlementLedger: {} });
  const compact = JSON.parse(raw);
  const encoder = new TextEncoder();
  if (raw.length * 3 < 175000 || encoder.encode(raw).byteLength < 175000) return compact;

  for (const gem of compact.gems?.bag || []) {
    delete gem.bucket;
    delete gem.value;
    if (gem.locked === false) delete gem.locked;
    if (gem.pendingWash) delete gem.pendingWash.value;
  }
  for (const item of compact.gear?.bag || []) {
    const defaults = getGearBaseStats(item.slot, 1, item.rarity);
    if (item.baseAtk === defaults.baseAtk) delete item.baseAtk;
    if (item.baseHp === defaults.baseHp) delete item.baseHp;
    if (item.tier === 1) delete item.tier;
    if (item.locked === false) delete item.locked;
  }
  let excess = encoder.encode(JSON.stringify(compact)).byteLength - budget;
  if (excess > 0 && history.settledArchive) {
    const archive = history.settledArchive;
    let cut = 0;
    // The validated alphabet is ASCII and contains no JSON escape chars.
    while (excess > 0 && cut < archive.length) excess -= archive[cut++].length + 3;
    if (cut < archive.length) compact.settledArchive = archive.slice(cut);
    else {
      delete compact.settledArchive;
      excess = encoder.encode(JSON.stringify(compact)).byteLength - budget;
    }
  }
  let first = 0;
  while (excess > 0 && ids.length - first > MIN_TRANSFER_HISTORY) {
    excess -= encoder.encode(JSON.stringify(ids[first++])).byteLength + 1;
  }
  if (excess > 0) return null;
  if (first > 0) compact.settledRuns = ids.slice(first);
  return compact;
}

export function compactTransferProfile(profile) {
  return fitTransferProfile(profile, CLOUD_PROFILE_BYTES);
}

export function encodeSyncToken(code, profile) {
  const norm = normalizeCode(code) || 'GUEST';
  const compact = fitTransferProfile(profile, TOKEN_PROFILE_BYTES);
  if (!compact) return null;
  if (norm === 'GUEST') delete compact.accountCode;
  else compact.accountCode = norm;
  return SYNC_PREFIX + toBase64Url(JSON.stringify({c: norm, p: compact}));
}

export function decodeSyncToken(raw) {
  if (typeof raw !== 'string') return {ok: false, reason: 'invalidSyncToken'};
  const trimmed = raw.trim();
  if (!trimmed.startsWith(SYNC_PREFIX)) return {ok: false, reason: 'invalidSyncToken'};
  const body = trimmed.slice(SYNC_PREFIX.length);
  if (!body || body.length > MAX_SYNC_BODY_CHARS) return {ok: false, reason: 'invalidSyncToken'};
  try {
    const parsed = JSON.parse(fromBase64Url(body));
    if (!parsed || typeof parsed !== 'object' || !parsed.p || typeof parsed.p !== 'object') {
      return {ok: false, reason: 'invalidSyncToken'};
    }
    const code = parsed.c === 'GUEST' ? null : normalizeCode(parsed.c);
    return {ok: true, code, profile: parsed.p};
  } catch {
    return {ok: false, reason: 'invalidSyncToken'};
  }
}

/**
 * Accepts a plain login code ("CHUQONU"), a sync token ("FFSYNC1...."),
 * or a full share URL ("https://.../?code=CHUQONU&sync=FFSYNC1....").
 */
export function parseLoginInput(raw) {
  if (typeof raw !== 'string') return {kind: 'invalid'};
  const trimmed = raw.trim();
  if (!trimmed) return {kind: 'invalid'};

  if (trimmed.startsWith(SYNC_PREFIX)) {
    const decoded = decodeSyncToken(trimmed);
    return decoded.ok ? {kind: 'sync', code: decoded.code, profile: decoded.profile} : {kind: 'invalid'};
  }

  if (trimmed.includes('sync=') || trimmed.includes('code=') || /^https?:\/\//i.test(trimmed)) {
    try {
      const url = /^https?:\/\//i.test(trimmed)
        ? new URL(trimmed)
        : new URL(trimmed.startsWith('?') ? `https://fencefall.local/${trimmed}` : `https://fencefall.local/?${trimmed}`);
      const syncParam = url.searchParams.get('sync');
      const codeParam = url.searchParams.get('code');
      if (syncParam) {
        const decoded = decodeSyncToken(syncParam);
        if (decoded.ok) {
          return {
            kind: 'sync',
            code: normalizeCode(codeParam) || decoded.code,
            profile: decoded.profile,
          };
        }
        return {kind: 'invalid'};
      }
      if (codeParam) {
        const code = normalizeCode(codeParam);
        return code ? {kind: 'code', code} : {kind: 'invalid'};
      }
    } catch { /* fall through */ }
  }

  const code = normalizeCode(trimmed);
  if (code) return {kind: 'code', code};
  return {kind: 'invalid'};
}

export function buildSyncUrl(baseHref, code, profile) {
  const token = encodeSyncToken(code, profile);
  if (!token) return {url: null, token: null, reason: 'too_large'};
  const norm = normalizeCode(code);
  try {
    const url = new URL(baseHref || 'https://chuqonu.github.io/fencefall/');
    url.search = '';
    url.hash = '';
    if (norm) url.searchParams.set('code', norm);
    url.searchParams.set('sync', token);
    return {url: url.toString(), token};
  } catch {
    const qs = norm ? `?code=${encodeURIComponent(norm)}&sync=${encodeURIComponent(token)}` : `?sync=${encodeURIComponent(token)}`;
    return {url: `https://chuqonu.github.io/fencefall/${qs}`, token};
  }
}

// --- VIP Tester Convenience Helpers (only for unlimited-diamond VIP accounts) ---

export function vipTopUpMaterials(profile) {
  if (!profile || typeof profile !== 'object') return false;
  if (!profile.currencies || typeof profile.currencies !== 'object') profile.currencies = {};
  const floorByCurrency = {
    coins: 9_999_999,
    blueprints: 999_999,
    manuals: 999_999,
    forgingStones: 99_999,
    washSolvent: 99_999,
    wallMats: 999_999,
    keys: 9_999,
    diamonds: UNLIMITED_DIAMONDS,
  };
  for (const key of CURRENCIES) {
    const target = floorByCurrency[key] ?? 99_999;
    profile.currencies[key] = Math.max(Number(profile.currencies[key]) || 0, target);
  }
  profile.currency = profile.currencies.coins;
  return true;
}

export function vipUnlockStages(profile) {
  if (!profile || typeof profile !== 'object') return false;
  if (!profile.campaign || typeof profile.campaign !== 'object') {
    profile.campaign = {highestCleared: 0, selectedStage: 1, stars: {}, firstCleared: {}, claimedChapterChests: {}, claimedStageKeys: {}};
  }
  profile.campaign.highestCleared = TOTAL_STAGES;
  profile.campaign.selectedStage = TOTAL_STAGES;
  if (!profile.settings || typeof profile.settings !== 'object') profile.settings = {};
  profile.settings.expedition = stageIdFor(TOTAL_STAGES);
  if (!profile.commander || typeof profile.commander !== 'object') profile.commander = {level: 1, exp: 0};
  if ((profile.commander.level || 1) < 60) {
    profile.commander.level = 60;
    profile.commander.exp = 0;
  }
  return true;
}

export function vipResetProgress(profile, code) {
  if (!profile || typeof profile !== 'object') return false;
  const lang = (profile.settings?.language || profile.language) === 'en' ? 'en' : 'zh';
  const sound = profile.settings?.sound !== false;
  const reducedMotion = profile.settings?.reducedMotion === true;
  const fresh = createDefaultProfile(lang);
  fresh.settings.sound = sound;
  fresh.muted = !sound;
  fresh.settings.reducedMotion = reducedMotion;
  for (const key of Object.keys(profile)) delete profile[key];
  Object.assign(profile, fresh);
  applyAccountEntitlements(profile, code);
  return true;
}
