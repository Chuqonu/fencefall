/**
 * Fencefall v6 — Free GitHub Gist Auto Cloud Sync.
 *
 * Stores each login code's save as `fencefall-<CODE>.json` inside a single
 * Secret (private) GitHub Gist (`[Fencefall Cloud Save]`).
 *
 * Security guarantees:
 * - The user's GitHub Personal Access Token (`gist` scope only) lives strictly
 *   in local browser storage (`GIST_TOKEN_KEY`) and is NEVER written into any
 *   profile save, export payload, or URL query string.
 * - Cross-device pairing links put the token ONLY in the URL `#hash` fragment
 *   (`#ghsync=<token>`), which browsers never transmit to HTTP servers, and
 *   boot.js strips the `#hash` immediately via `history.replaceState`.
 */
import {normalizeCode} from './account.js';

export const GIST_API_BASE = 'https://api.github.com';
export const GIST_DESCRIPTION = '[Fencefall Cloud Save] Auto-synced multi-device game saves';
export const GIST_DESCRIPTION_PREFIX = '[Fencefall Cloud Save]';
export const GIST_TOKEN_KEY = 'fencefall.v1.cloud.gist.token';
export const GIST_ID_KEY = 'fencefall.v1.cloud.gist.id';
export const GIST_USER_KEY = 'fencefall.v1.cloud.gist.user';
export const CLOUD_FORMAT = 'fencefall-cloud-v1';
export const GITHUB_TOKEN_CREATE_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=Fencefall+Cloud+Sync';

const MAX_SETTLED_RUNS_CLOUD = 120;

function defaultStorage() {
  try {
    if (typeof globalThis.localStorage !== 'undefined') return globalThis.localStorage;
  } catch { /* ignore */ }
  return null;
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

export function loadCloudConfig(storage) {
  const store = storage || defaultStorage();
  if (!store || typeof store.getItem !== 'function') {
    return {token: '', gistId: '', user: ''};
  }
  try {
    return {
      token: String(store.getItem(GIST_TOKEN_KEY) || '').trim(),
      gistId: String(store.getItem(GIST_ID_KEY) || '').trim(),
      user: String(store.getItem(GIST_USER_KEY) || '').trim(),
    };
  } catch {
    return {token: '', gistId: '', user: ''};
  }
}

export function saveCloudConfig({token, gistId, user} = {}, storage) {
  const store = storage || defaultStorage();
  if (!store || typeof store.setItem !== 'function') return false;
  try {
    if (typeof token === 'string') {
      const clean = token.trim();
      if (clean) store.setItem(GIST_TOKEN_KEY, clean);
      else store.removeItem?.(GIST_TOKEN_KEY);
    }
    if (typeof gistId === 'string') {
      const clean = gistId.trim();
      if (clean) store.setItem(GIST_ID_KEY, clean);
      else store.removeItem?.(GIST_ID_KEY);
    }
    if (typeof user === 'string') {
      const clean = user.trim();
      if (clean) store.setItem(GIST_USER_KEY, clean);
      else store.removeItem?.(GIST_USER_KEY);
    }
    return true;
  } catch {
    return false;
  }
}

export function clearCloudConfig(storage) {
  const store = storage || defaultStorage();
  if (!store || typeof store.removeItem !== 'function') return false;
  try {
    store.removeItem(GIST_TOKEN_KEY);
    store.removeItem(GIST_ID_KEY);
    store.removeItem(GIST_USER_KEY);
    return true;
  } catch {
    return false;
  }
}

export function loadLocalUpdatedAt(code, storage) {
  const store = storage || defaultStorage();
  if (!store || typeof store.getItem !== 'function') return 0;
  try {
    const raw = store.getItem(accountMetaKey(code));
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    const ts = Number(parsed?.updatedAt);
    return Number.isFinite(ts) && ts > 0 ? ts : 0;
  } catch {
    return 0;
  }
}

export function saveLocalUpdatedAt(code, ts, storage) {
  const store = storage || defaultStorage();
  if (!store || typeof store.setItem !== 'function') return false;
  const cleanTs = Number.isFinite(Number(ts)) && Number(ts) > 0 ? Math.floor(Number(ts)) : Date.now();
  try {
    store.setItem(accountMetaKey(code), JSON.stringify({updatedAt: cleanTs}));
    return true;
  } catch {
    return false;
  }
}

export function isLikelyGitHubToken(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (s.length < 16 || s.length > 256) return false;
  if (/\s/.test(s)) return false;
  return /^[A-Za-z0-9_.-]+$/.test(s);
}

/**
 * Builds a private pairing link for your own second device.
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
 * Parses either a raw GitHub token (`ghp_...` / `github_pat_...`)
 * or a pairing URL (`https://.../?code=CHUQONU#ghsync=ghp_...`).
 */
export function parseCloudPairingInput(raw) {
  if (typeof raw !== 'string') return {ok: false, reason: 'cloudInvalidToken'};
  const trimmed = raw.trim();
  if (!trimmed) return {ok: false, reason: 'cloudInvalidToken'};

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
        return {ok: true, token, code};
      }
      return {ok: false, reason: 'cloudInvalidToken'};
    } catch {
      return {ok: false, reason: 'cloudInvalidToken'};
    }
  }

  if (isLikelyGitHubToken(trimmed)) {
    return {ok: true, token: trimmed, code: null};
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
  // 1. Fast path: try cached gistId directly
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

  // 2. Discover existing Fencefall Cloud Save Gist on this GitHub account
  const listRes = await ghRequest('/gists?per_page=100', {token, fetchImpl});
  if (!listRes.ok) return listRes;

  const list = Array.isArray(listRes.data) ? listRes.data : [];
  const found = list.find((g) => (
    g && typeof g.description === 'string' && g.description.startsWith(GIST_DESCRIPTION_PREFIX)
  ));
  if (found && found.id) {
    // List endpoint omits file contents; fetch full Gist payload
    const full = await ghRequest(`/gists/${encodeURIComponent(found.id)}`, {token, fetchImpl});
    if (!full.ok) return full;
    return {
      ok: true,
      gist: full.data,
      gistId: full.data.id,
      user: full.data.owner?.login || found.owner?.login || '',
    };
  }

  // 3. First-time setup: create a brand-new Secret (private) Gist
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
 *
 * mode:
 * - 'auto': newer updatedAt wins; if local was never saved (localUpdatedAt === 0) and
 *           remote exists, always pulls remote; if remote doesn't exist, pushes local.
 * - 'push': force-upload local profile to cloud with updatedAt > remote.updatedAt.
 * - 'pull': force-download remote profile from cloud.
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
      direction: 'pushed',
      updatedAt: pushed.updatedAt,
      gistId: pushed.gistId,
      user: pushed.user || user,
    };
  }

  // mode === 'auto'
  if (remote && (remoteTs > localTs || (localTs === 0 && remoteTs > 0))) {
    return {
      ok: true,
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
      direction: 'pushed',
      updatedAt: pushed.updatedAt,
      gistId: pushed.gistId,
      user: pushed.user || user,
    };
  }

  return {
    ok: true,
    direction: 'noop',
    updatedAt: remoteTs,
    gistId: resolvedId,
    user,
  };
}
