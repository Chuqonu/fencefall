/**
 * Fencefall v8 — Multi-Device Auto Cloud Sync (Cloudflare Workers + KV/D1 & GitHub Gist).
 *
 * Supports two zero-cost private cloud backends:
 * 1. **Cloudflare Workers + KV (or D1)** (`provider: 'cloudflare'`, recommended):
 *    - Zero GitHub token friction: users sign in once with Account Code + 4–32 char PIN.
 *    - Worker hashes PIN with PBKDF2-SHA256 and issues a signed HMAC-SHA256 Bearer token.
 *    - Monotonic `rev` versioning with HTTP 409 anti-rollback conflict reconciliation.
 *    - 1-tap pairing link encodes `{ endpoint, token, code }` strictly in `#cfsync=...`
 *      (URL `#hash` fragment is never sent to HTTP servers and stripped on load).
 * 2. **GitHub Gist** (`provider: 'gist'`, legacy/fallback):
 *    - Stores each login code as `fencefall-<CODE>.json` inside a Secret GitHub Gist.
 *    - Pairing link keeps `ghp_...` token strictly in `#ghsync=<token>`.
 *
 * Security guarantees:
 * - Auth tokens live strictly in local browser storage and are NEVER written into any
 *   profile save, export payload, or URL query string.
 */
import {normalizeCode} from './account.js';

// Optional: set your deployed Cloudflare Worker URL here (e.g. 'https://fencefall-sync.your-subdomain.workers.dev')
// so players never have to type the endpoint manually.
export const DEFAULT_CF_WORKER_URL = '';

export const CLOUD_PROVIDER_KEY = 'fencefall.v1.cloud.provider';
export const CF_ENDPOINT_KEY = 'fencefall.v1.cloud.cf.endpoint';
export const CF_TOKEN_KEY = 'fencefall.v1.cloud.cf.token';
export const CF_CODE_KEY = 'fencefall.v1.cloud.cf.code';

export const GIST_API_BASE = 'https://api.github.com';
export const GIST_DESCRIPTION = '[Fencefall Cloud Save] Auto-synced multi-device game saves';
export const GIST_DESCRIPTION_PREFIX = '[Fencefall Cloud Save]';
export const GIST_TOKEN_KEY = 'fencefall.v1.cloud.gist.token';
export const GIST_ID_KEY = 'fencefall.v1.cloud.gist.id';
export const GIST_USER_KEY = 'fencefall.v1.cloud.gist.user';
export const CLOUD_FORMAT = 'fencefall-cloud-v1';
export const GITHUB_TOKEN_CREATE_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=Fencefall+Cloud+Sync';

const MAX_SETTLED_RUNS_CLOUD = 120;
const CF_TOKEN_PREFIX = 'ffcf1.';

function defaultStorage() {
  try {
    if (typeof globalThis.localStorage !== 'undefined') return globalThis.localStorage;
  } catch { /* ignore */ }
  return null;
}

function encodeBase64UrlJson(obj) {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64UrlJson(str) {
  const padded = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function cloudAccountTag(code) {
  return normalizeCode(code) || 'GUEST';
}

export function gistFileName(code) {
  return `fencefall-${cloudAccountTag(code)}.json`;
}

export function accountMetaKey(code) {
  return `fencefall.v1.cloud.meta.${cloudAccountTag(code)}`;
}

export function normalizeWorkerEndpoint(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw.trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s) && /^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(\/.*)?$/i.test(s)) {
    s = `https://${s}`;
  }
  try {
    const url = new URL(s);
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
      return '';
    }
    const cleanPath = url.pathname.replace(/\/+$/g, '').replace(/\/api(?:\/(?:health|auth|save))?$/i, '');
    return `${url.origin}${cleanPath}`;
  } catch {
    return '';
  }
}

export function isLikelyCloudflareToken(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s.startsWith(CF_TOKEN_PREFIX) || s.length < 32 || s.length > 512) return false;
  if (/\s/.test(s)) return false;
  const rest = s.slice(CF_TOKEN_PREFIX.length);
  const parts = rest.split('.');
  return parts.length === 2 && parts[0].length >= 10 && parts[1].length >= 16;
}

export function isValidCloudPin(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  return s.length >= 4 && s.length <= 32;
}

export function loadCloudConfig(storage) {
  const store = storage || defaultStorage();
  const defaultEp = normalizeWorkerEndpoint(DEFAULT_CF_WORKER_URL);
  if (!store || typeof store.getItem !== 'function') {
    return {
      provider: '',
      endpoint: defaultEp,
      cfToken: '',
      cfCode: '',
      token: '',
      gistId: '',
      user: '',
    };
  }
  try {
    const rawProvider = String(store.getItem(CLOUD_PROVIDER_KEY) || '').trim();
    const savedEp = normalizeWorkerEndpoint(String(store.getItem(CF_ENDPOINT_KEY) || ''));
    const endpoint = savedEp || defaultEp;
    const cfToken = String(store.getItem(CF_TOKEN_KEY) || '').trim();
    const cfCode = normalizeCode(String(store.getItem(CF_CODE_KEY) || '')) || '';
    const token = String(store.getItem(GIST_TOKEN_KEY) || '').trim();
    const gistId = String(store.getItem(GIST_ID_KEY) || '').trim();
    const user = String(store.getItem(GIST_USER_KEY) || '').trim();

    let provider = '';
    if (rawProvider === 'cloudflare' && endpoint && cfToken) {
      provider = 'cloudflare';
    } else if (rawProvider === 'gist' && token) {
      provider = 'gist';
    } else if (endpoint && cfToken) {
      provider = 'cloudflare';
    } else if (token) {
      provider = 'gist';
    }

    return {
      provider,
      endpoint,
      cfToken,
      cfCode,
      token,
      gistId,
      user,
    };
  } catch {
    return {
      provider: '',
      endpoint: defaultEp,
      cfToken: '',
      cfCode: '',
      token: '',
      gistId: '',
      user: '',
    };
  }
}

export function saveCloudConfig(cfg = {}, storage) {
  const store = storage || defaultStorage();
  if (!store || typeof store.setItem !== 'function') return false;
  try {
    if (typeof cfg.provider === 'string') {
      const clean = cfg.provider.trim();
      if (clean) store.setItem(CLOUD_PROVIDER_KEY, clean);
      else store.removeItem?.(CLOUD_PROVIDER_KEY);
    }
    if (typeof cfg.endpoint === 'string') {
      const clean = normalizeWorkerEndpoint(cfg.endpoint);
      if (clean) store.setItem(CF_ENDPOINT_KEY, clean);
      else store.removeItem?.(CF_ENDPOINT_KEY);
    }
    if (typeof cfg.cfToken === 'string') {
      const clean = cfg.cfToken.trim();
      if (clean) store.setItem(CF_TOKEN_KEY, clean);
      else store.removeItem?.(CF_TOKEN_KEY);
    }
    if (typeof cfg.cfCode === 'string') {
      const clean = normalizeCode(cfg.cfCode) || '';
      if (clean) store.setItem(CF_CODE_KEY, clean);
      else store.removeItem?.(CF_CODE_KEY);
    }
    if (typeof cfg.token === 'string') {
      const clean = cfg.token.trim();
      if (clean) store.setItem(GIST_TOKEN_KEY, clean);
      else store.removeItem?.(GIST_TOKEN_KEY);
    }
    if (typeof cfg.gistId === 'string') {
      const clean = cfg.gistId.trim();
      if (clean) store.setItem(GIST_ID_KEY, clean);
      else store.removeItem?.(GIST_ID_KEY);
    }
    if (typeof cfg.user === 'string') {
      const clean = cfg.user.trim();
      if (clean) store.setItem(GIST_USER_KEY, clean);
      else store.removeItem?.(GIST_USER_KEY);
    }
    return true;
  } catch {
    return false;
  }
}

export function clearCloudConfig(storage, {keepEndpoint = true} = {}) {
  const store = storage || defaultStorage();
  if (!store || typeof store.removeItem !== 'function') return false;
  try {
    store.removeItem(CLOUD_PROVIDER_KEY);
    store.removeItem(CF_TOKEN_KEY);
    store.removeItem(CF_CODE_KEY);
    if (!keepEndpoint) store.removeItem(CF_ENDPOINT_KEY);
    store.removeItem(GIST_TOKEN_KEY);
    store.removeItem(GIST_ID_KEY);
    store.removeItem(GIST_USER_KEY);
    return true;
  } catch {
    return false;
  }
}

export function loadLocalSyncMeta(code, storage) {
  const store = storage || defaultStorage();
  if (!store || typeof store.getItem !== 'function') return {updatedAt: 0, rev: 0};
  try {
    const raw = store.getItem(accountMetaKey(code));
    if (!raw) return {updatedAt: 0, rev: 0};
    const parsed = JSON.parse(raw);
    const ts = Number(parsed?.updatedAt);
    const rev = Number(parsed?.rev);
    return {
      updatedAt: Number.isFinite(ts) && ts > 0 ? Math.floor(ts) : 0,
      rev: Number.isFinite(rev) && rev >= 0 ? Math.floor(rev) : 0,
    };
  } catch {
    return {updatedAt: 0, rev: 0};
  }
}

export function saveLocalSyncMeta(code, {updatedAt, rev} = {}, storage) {
  const store = storage || defaultStorage();
  if (!store || typeof store.setItem !== 'function') return false;
  const prev = loadLocalSyncMeta(code, store);
  const cleanTs = Number.isFinite(Number(updatedAt)) && Number(updatedAt) > 0
    ? Math.floor(Number(updatedAt))
    : (prev.updatedAt || Date.now());
  const cleanRev = Number.isFinite(Number(rev)) && Number(rev) >= 0
    ? Math.floor(Number(rev))
    : prev.rev;
  try {
    store.setItem(accountMetaKey(code), JSON.stringify({updatedAt: cleanTs, rev: cleanRev}));
    return true;
  } catch {
    return false;
  }
}

export function loadLocalUpdatedAt(code, storage) {
  return loadLocalSyncMeta(code, storage).updatedAt;
}

export function saveLocalUpdatedAt(code, ts, storage) {
  const cleanTs = Number.isFinite(Number(ts)) && Number(ts) > 0 ? Math.floor(Number(ts)) : Date.now();
  return saveLocalSyncMeta(code, {updatedAt: cleanTs}, storage);
}

export function isLikelyGitHubToken(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (s.length < 16 || s.length > 256) return false;
  if (/\s/.test(s)) return false;
  return /^[A-Za-z0-9_.-]+$/.test(s);
}

/**
 * Builds a private pairing link for your own second device (GitHub Gist).
 * The token is placed strictly in `#hash` so it is never sent to any HTTP server.
 */
export function buildCloudPairingUrl(baseHref, token, code) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) return '';
  const norm = normalizeCode(code);
  const hash = `#ghsync=${encodeURIComponent(cleanToken)}`;
  try {
    const url = new URL(baseHref || 'https://chuqonu.github.io/fencefall/');
    url.search = '';
    url.hash = '';
    if (norm) url.searchParams.set('code', norm);
    return `${url.toString()}${hash}`;
  } catch {
    const qs = norm ? `?code=${encodeURIComponent(norm)}` : '';
    return `https://chuqonu.github.io/fencefall/${qs}${hash}`;
  }
}

/**
 * Builds a private 1-tap pairing link for Cloudflare Workers + KV sync.
 * Both Worker endpoint and signed Bearer token live strictly inside `#cfsync=...`
 * (URL hash fragment is never sent to HTTP servers and stripped immediately on open).
 */
export function buildCloudflarePairingUrl(baseHref, {endpoint, token, code} = {}) {
  const cleanEp = normalizeWorkerEndpoint(endpoint);
  const cleanToken = String(token || '').trim();
  const norm = normalizeCode(code);
  if (!cleanEp || !isLikelyCloudflareToken(cleanToken) || !norm) return '';
  const payload = encodeBase64UrlJson({e: cleanEp, t: cleanToken, c: norm});
  const hash = `#cfsync=${payload}`;
  try {
    const url = new URL(baseHref || 'https://chuqonu.github.io/fencefall/');
    url.search = '';
    url.hash = '';
    url.searchParams.set('code', norm);
    return `${url.toString()}${hash}`;
  } catch {
    return `https://chuqonu.github.io/fencefall/?code=${encodeURIComponent(norm)}${hash}`;
  }
}

/**
 * Parses:
 * - Cloudflare pairing URL / fragment (`https://.../?code=CHUQONU#cfsync=...`)
 * - GitHub pairing URL / fragment (`https://.../?code=CHUQONU#ghsync=ghp_...`)
 * - Raw GitHub token (`ghp_...` / `github_pat_...`)
 */
export function parseCloudPairingInput(raw) {
  if (typeof raw !== 'string') return {ok: false, reason: 'cloudInvalidToken'};
  const trimmed = raw.trim();
  if (!trimmed) return {ok: false, reason: 'cloudInvalidToken'};

  if (trimmed.includes('#cfsync=') || trimmed.startsWith('cfsync=')) {
    try {
      const url = /^https?:\/\//i.test(trimmed)
        ? new URL(trimmed)
        : new URL(`https://fencefall.local/${trimmed.startsWith('#') ? trimmed : `#${trimmed}`}`);
      const hashStr = (url.hash || '').replace(/^#/, '');
      const hashParams = new URLSearchParams(hashStr);
      const rawPack = (hashParams.get('cfsync') || '').trim();
      if (!rawPack) return {ok: false, reason: 'cloudInvalidToken'};
      const decoded = decodeBase64UrlJson(rawPack);
      const endpoint = normalizeWorkerEndpoint(decoded?.e || '');
      const token = String(decoded?.t || '').trim();
      const code = normalizeCode(decoded?.c || url.searchParams.get('code') || '');
      if (endpoint && isLikelyCloudflareToken(token) && code) {
        return {ok: true, provider: 'cloudflare', endpoint, token, code};
      }
      return {ok: false, reason: 'cloudInvalidToken'};
    } catch {
      return {ok: false, reason: 'cloudInvalidToken'};
    }
  }

  if (trimmed.includes('#ghsync=') || /^https?:\/\//i.test(trimmed)) {
    try {
      const url = /^https?:\/\//i.test(trimmed)
        ? new URL(trimmed)
        : new URL(`https://fencefall.local/${trimmed.startsWith('#') ? trimmed : `#${trimmed}`}`);
      const hashStr = (url.hash || '').replace(/^#/, '');
      const hashParams = new URLSearchParams(hashStr);
      const token = (hashParams.get('ghsync') || '').trim();
      const code = normalizeCode(url.searchParams.get('code') || hashParams.get('code') || '');
      if (isLikelyGitHubToken(token)) {
        return {ok: true, provider: 'gist', token, code};
      }
      return {ok: false, reason: 'cloudInvalidToken'};
    } catch {
      return {ok: false, reason: 'cloudInvalidToken'};
    }
  }

  if (isLikelyGitHubToken(trimmed)) {
    return {ok: true, provider: 'gist', token: trimmed, code: null};
  }
  return {ok: false, reason: 'cloudInvalidToken'};
}

function sanitizeProfileForCloud(profile, code) {
  const compact = JSON.parse(JSON.stringify(profile || {}));
  if (Array.isArray(compact.settledRuns) && compact.settledRuns.length > MAX_SETTLED_RUNS_CLOUD) {
    compact.settledRuns = compact.settledRuns.slice(-MAX_SETTLED_RUNS_CLOUD);
  }
  compact.settlementLedger = {};
  const norm = normalizeCode(code);
  if (norm) compact.accountCode = norm;
  else delete compact.accountCode;
  return compact;
}

// =========================================================================
// PROVIDER 1: CLOUDFLARE WORKERS + KV / D1
// =========================================================================
function mapWorkerError(status, errCode) {
  if (errCode === 'wrong_pin') return 'cfWrongPin';
  if (errCode === 'invalid_pin') return 'cfInvalidPin';
  if (errCode === 'invalid_code') return 'invalidCode';
  if (errCode === 'rate_limited' || status === 429) return 'cfRateLimited';
  if (errCode === 'payload_too_large' || status === 413) return 'cfTooLarge';
  if (errCode === 'unauthorized' || status === 401 || status === 403) return 'cfAuthExpired';
  if (errCode === 'storage_not_configured' || status === 503) return 'cfStorageMissing';
  if (status === 404) return 'cloudNotFound';
  return 'cloudApiError';
}

async function cfRequest(endpoint, path, {token = '', method = 'GET', body = null, fetchImpl = null} = {}) {
  const fetcher = fetchImpl || globalThis.fetch;
  if (typeof fetcher !== 'function') {
    return {ok: false, status: 0, reason: 'cfNetworkError'};
  }
  const base = normalizeWorkerEndpoint(endpoint);
  if (!base) return {ok: false, status: 0, reason: 'cfInvalidEndpoint'};

  const headers = {Accept: 'application/json'};
  if (token) headers.Authorization = `Bearer ${token}`;
  const init = {method, headers, cache: 'no-store'};
  if (body != null) {
    headers['Content-Type'] = 'application/json';
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }

  let res;
  try {
    res = await fetcher(`${base}${path}`, init);
  } catch {
    return {ok: false, status: 0, reason: 'cfNetworkError'};
  }

  let data = null;
  try {
    data = await res.json();
  } catch { /* empty */ }

  if (res.status === 409) {
    return {ok: false, status: 409, conflict: true, reason: 'cfConflict', data};
  }
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      reason: mapWorkerError(res.status, data?.error),
      data,
    };
  }
  return {ok: true, status: res.status, data};
}

export async function checkWorkerHealth({endpoint, fetchImpl = null} = {}) {
  const res = await cfRequest(endpoint, '/api/health', {method: 'GET', fetchImpl});
  if (!res.ok) return res;
  return {
    ok: Boolean(res.data?.ok),
    storage: res.data?.storage || 'kv',
    version: res.data?.version || 1,
  };
}

export async function authenticateWithWorker({endpoint, code, pin, fetchImpl = null} = {}) {
  const cleanEp = normalizeWorkerEndpoint(endpoint);
  if (!cleanEp) return {ok: false, reason: 'cfInvalidEndpoint'};
  const normCode = normalizeCode(code);
  if (!normCode) return {ok: false, reason: 'invalidCode'};
  if (!isValidCloudPin(pin)) return {ok: false, reason: 'cfInvalidPin'};

  const res = await cfRequest(cleanEp, '/api/auth', {
    method: 'POST',
    body: {code: normCode, pin: pin.trim()},
    fetchImpl,
  });
  if (!res.ok) return res;
  const token = String(res.data?.token || '').trim();
  if (!isLikelyCloudflareToken(token)) {
    return {ok: false, reason: 'cloudApiError'};
  }
  return {
    ok: true,
    endpoint: cleanEp,
    code: normCode,
    token,
    registered: Boolean(res.data?.registered),
    hasRemoteSave: Boolean(res.data?.hasRemoteSave),
    rev: Number(res.data?.rev) || 0,
    updatedAt: Number(res.data?.updatedAt) || 0,
  };
}

export async function syncWithWorker({
  endpoint,
  token,
  code,
  profile,
  localUpdatedAt = 0,
  localRev = 0,
  mode = 'auto',
  fetchImpl = null,
} = {}) {
  const cleanEp = normalizeWorkerEndpoint(endpoint);
  if (!cleanEp) return {ok: false, reason: 'cfInvalidEndpoint'};
  const normCode = normalizeCode(code);
  if (!normCode) return {ok: false, reason: 'invalidCode'};
  if (!isLikelyCloudflareToken(token)) return {ok: false, reason: 'cfAuthExpired'};

  const remoteRes = await cfRequest(cleanEp, `/api/save/${encodeURIComponent(normCode)}`, {
    token,
    method: 'GET',
    fetchImpl,
  });
  if (!remoteRes.ok) return remoteRes;

  const remoteExists = Boolean(remoteRes.data?.exists && remoteRes.data?.profile && typeof remoteRes.data.profile === 'object');
  const remoteRev = Number(remoteRes.data?.rev) || 0;
  const remoteTs = Number(remoteRes.data?.updatedAt) || 0;
  const localTs = Number.isFinite(Number(localUpdatedAt)) && Number(localUpdatedAt) > 0
    ? Math.floor(Number(localUpdatedAt))
    : 0;
  const cleanLocalRev = Number.isFinite(Number(localRev)) && Number(localRev) >= 0
    ? Math.floor(Number(localRev))
    : 0;

  if (mode === 'pull') {
    if (!remoteExists) {
      return {ok: false, reason: 'cloudNoRemoteSave'};
    }
    return {
      ok: true,
      provider: 'cloudflare',
      direction: 'pulled',
      remoteProfile: remoteRes.data.profile,
      updatedAt: remoteTs || Date.now(),
      rev: remoteRev,
      user: normCode,
    };
  }

  const doPut = async ({force}) => {
    const nextTs = force
      ? Math.max(Date.now(), remoteTs + 1, localTs)
      : (localTs > 0 ? Math.max(localTs, remoteTs + 1) : Date.now());
    const putRes = await cfRequest(cleanEp, `/api/save/${encodeURIComponent(normCode)}`, {
      token,
      method: 'PUT',
      body: {
        format: CLOUD_FORMAT,
        code: normCode,
        baseRev: remoteRev,
        updatedAt: nextTs,
        force: Boolean(force),
        profile: sanitizeProfileForCloud(profile, normCode),
      },
      fetchImpl,
    });
    if (putRes.conflict && putRes.data?.profile && !force) {
      // Another device wrote a newer rev mid-flight -> gracefully pull the newer remote save!
      return {
        ok: true,
        provider: 'cloudflare',
        direction: 'pulled',
        conflictResolved: true,
        remoteProfile: putRes.data.profile,
        updatedAt: Number(putRes.data.updatedAt) || Date.now(),
        rev: Number(putRes.data.rev) || remoteRev,
        user: normCode,
      };
    }
    if (!putRes.ok) return putRes;
    return {
      ok: true,
      provider: 'cloudflare',
      direction: 'pushed',
      updatedAt: Number(putRes.data?.updatedAt) || nextTs,
      rev: Number(putRes.data?.rev) || (remoteRev + 1),
      user: normCode,
    };
  };

  if (mode === 'push') {
    return doPut({force: true});
  }

  // mode === 'auto': monotonic rev + updatedAt comparison
  const remoteIsNewer = remoteExists && (
    remoteRev > cleanLocalRev
    || (remoteRev === cleanLocalRev && remoteTs > localTs)
    || (localTs === 0 && remoteTs > 0)
  );
  if (remoteIsNewer) {
    return {
      ok: true,
      provider: 'cloudflare',
      direction: 'pulled',
      remoteProfile: remoteRes.data.profile,
      updatedAt: remoteTs,
      rev: remoteRev,
      user: normCode,
    };
  }

  const localIsNewer = !remoteExists || localTs > remoteTs || cleanLocalRev > remoteRev;
  if (localIsNewer) {
    return doPut({force: false});
  }

  return {
    ok: true,
    provider: 'cloudflare',
    direction: 'noop',
    updatedAt: remoteTs,
    rev: remoteRev,
    user: normCode,
  };
}

// =========================================================================
// PROVIDER 2: GITHUB GIST (LEGACY / FALLBACK)
// =========================================================================
async function ghRequest(path, {token, method = 'GET', body = null, fetchImpl = null} = {}) {
  const fetcher = fetchImpl || globalThis.fetch;
  if (typeof fetcher !== 'function') {
    return {ok: false, status: 0, reason: 'cloudNetworkError'};
  }
  const cleanToken = String(token || '').trim();
  if (!cleanToken) return {ok: false, status: 0, reason: 'cloudInvalidToken'};

  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${cleanToken}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const init = {method, headers, cache: 'no-store'};
  if (body != null) {
    headers['Content-Type'] = 'application/json';
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }

  let res;
  try {
    res = await fetcher(`${GIST_API_BASE}${path}`, init);
  } catch {
    return {ok: false, status: 0, reason: 'cloudNetworkError'};
  }

  let data = null;
  try {
    data = await res.json();
  } catch { /* empty body */ }

  if (res.status === 401 || res.status === 403) {
    return {ok: false, status: res.status, reason: 'cloudAuthFailed', data};
  }
  if (res.status === 404) {
    return {ok: false, status: 404, reason: 'cloudNotFound', data};
  }
  if (!res.ok) {
    return {ok: false, status: res.status, reason: 'cloudApiError', data};
  }
  return {ok: true, status: res.status, data};
}

export async function verifyAndFindOrCreateGist({token, gistId = '', fetchImpl = null} = {}) {
  if (gistId) {
    const direct = await ghRequest(`/gists/${encodeURIComponent(gistId)}`, {token, fetchImpl});
    if (direct.ok && direct.data?.id) {
      return {
        ok: true,
        gist: direct.data,
        gistId: direct.data.id,
        user: direct.data.owner?.login || '',
      };
    }
    if (direct.reason === 'cloudAuthFailed' || direct.reason === 'cloudNetworkError') {
      return direct;
    }
  }

  const listRes = await ghRequest('/gists?per_page=100', {token, fetchImpl});
  if (!listRes.ok) return listRes;

  const list = Array.isArray(listRes.data) ? listRes.data : [];
  const found = list.find((g) => (
    g && typeof g.description === 'string' && g.description.startsWith(GIST_DESCRIPTION_PREFIX)
  ));
  if (found && found.id) {
    const full = await ghRequest(`/gists/${encodeURIComponent(found.id)}`, {token, fetchImpl});
    if (!full.ok) return full;
    return {
      ok: true,
      gist: full.data,
      gistId: full.data.id,
      user: full.data.owner?.login || found.owner?.login || '',
    };
  }

  const created = await ghRequest('/gists', {
    token,
    method: 'POST',
    fetchImpl,
    body: {
      description: GIST_DESCRIPTION,
      public: false,
      files: {
        'fencefall-meta.json': {
          content: JSON.stringify({app: 'fencefall', format: CLOUD_FORMAT, createdAt: Date.now()}, null, 2),
        },
      },
    },
  });
  if (!created.ok) return created;
  return {
    ok: true,
    gist: created.data,
    gistId: created.data.id,
    user: created.data.owner?.login || '',
  };
}

export async function readRemoteAccount(gist, code, {fetchImpl = null} = {}) {
  const fileName = gistFileName(code);
  const file = gist?.files?.[fileName];
  if (!file) return null;

  let raw = typeof file.content === 'string' ? file.content : '';
  if (file.truncated && file.raw_url) {
    const fetcher = fetchImpl || globalThis.fetch;
    if (typeof fetcher === 'function') {
      try {
        const res = await fetcher(file.raw_url, {cache: 'no-store'});
        if (res.ok) raw = await res.text();
      } catch { /* fall back to inline content */ }
    }
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.profile || typeof parsed.profile !== 'object') {
      return null;
    }
    const updatedAt = Number(parsed.updatedAt) || 0;
    return {
      code: cloudAccountTag(code),
      updatedAt,
      profile: parsed.profile,
    };
  } catch {
    return null;
  }
}

export async function pushAccountToGist({token, gistId, code, profile, updatedAt, fetchImpl = null}) {
  const ts = Number.isFinite(Number(updatedAt)) && Number(updatedAt) > 0 ? Math.floor(Number(updatedAt)) : Date.now();
  const payload = {
    format: CLOUD_FORMAT,
    code: cloudAccountTag(code),
    updatedAt: ts,
    profile: sanitizeProfileForCloud(profile, code),
  };
  const patched = await ghRequest(`/gists/${encodeURIComponent(gistId)}`, {
    token,
    method: 'PATCH',
    fetchImpl,
    body: {
      description: GIST_DESCRIPTION,
      files: {
        [gistFileName(code)]: {
          content: JSON.stringify(payload),
        },
      },
    },
  });
  if (!patched.ok) return patched;
  return {
    ok: true,
    gistId: patched.data?.id || gistId,
    user: patched.data?.owner?.login || '',
    updatedAt: ts,
  };
}

/**
 * Bidirectional sync for the active login code against the user's Secret GitHub Gist.
 */
export async function syncWithGist({
  token,
  gistId = '',
  code,
  profile,
  localUpdatedAt = 0,
  mode = 'auto',
  fetchImpl = null,
} = {}) {
  const located = await verifyAndFindOrCreateGist({token, gistId, fetchImpl});
  if (!located.ok) return located;

  const {gist, gistId: resolvedId, user} = located;
  const remote = await readRemoteAccount(gist, code, {fetchImpl});
  const remoteTs = remote?.updatedAt || 0;
  const localTs = Number.isFinite(Number(localUpdatedAt)) && Number(localUpdatedAt) > 0
    ? Math.floor(Number(localUpdatedAt))
    : 0;

  if (mode === 'pull') {
    if (!remote) {
      return {ok: false, reason: 'cloudNoRemoteSave', gistId: resolvedId, user};
    }
    return {
      ok: true,
      provider: 'gist',
      direction: 'pulled',
      remoteProfile: remote.profile,
      updatedAt: remoteTs || Date.now(),
      gistId: resolvedId,
      user,
    };
  }

  if (mode === 'push') {
    const nextTs = Math.max(Date.now(), remoteTs + 1, localTs);
    const pushed = await pushAccountToGist({
      token,
      gistId: resolvedId,
      code,
      profile,
      updatedAt: nextTs,
      fetchImpl,
    });
    if (!pushed.ok) return pushed;
    return {
      ok: true,
      provider: 'gist',
      direction: 'pushed',
      updatedAt: pushed.updatedAt,
      gistId: pushed.gistId,
      user: pushed.user || user,
    };
  }

  if (remote && (remoteTs > localTs || (localTs === 0 && remoteTs > 0))) {
    return {
      ok: true,
      provider: 'gist',
      direction: 'pulled',
      remoteProfile: remote.profile,
      updatedAt: remoteTs,
      gistId: resolvedId,
      user,
    };
  }

  if (!remote || localTs > remoteTs) {
    const nextTs = localTs > 0 ? Math.max(localTs, remoteTs + 1) : Date.now();
    const pushed = await pushAccountToGist({
      token,
      gistId: resolvedId,
      code,
      profile,
      updatedAt: nextTs,
      fetchImpl,
    });
    if (!pushed.ok) return pushed;
    return {
      ok: true,
      provider: 'gist',
      direction: 'pushed',
      updatedAt: pushed.updatedAt,
      gistId: pushed.gistId,
      user: pushed.user || user,
    };
  }

  return {
    ok: true,
    provider: 'gist',
    direction: 'noop',
    updatedAt: remoteTs,
    gistId: resolvedId,
    user,
  };
}
