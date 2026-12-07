/**
 * Fencefall Cloud Sync Worker — Cloudflare Workers + KV (with optional D1 auto-upgrade).
 *
 * Zero external dependencies. Runs natively on Cloudflare Workers (ES Module format)
 * and can also be imported directly in Node.js 22+ for end-to-end unit testing.
 *
 * Bindings:
 * - `env.SYNC_KV`  (KVNamespace)  — Default storage backend (free tier: 100k reads / 1k writes / day)
 * - `env.SYNC_DB`  (D1Database)   — Optional strong-consistency SQLite backend (auto-used if bound!)
 * - `env.AUTH_SECRET` (optional)  — HMAC-SHA256 signing key; auto-generated & persisted in storage if unset
 * - `env.ALLOWED_ORIGINS` (opt.)  — Comma-separated CORS allowlist (defaults to chuqonu.github.io + localhost)
 *
 * Routes:
 * - GET  /api/health        -> { ok, service, storage, version }
 * - POST /api/auth          -> { code, pin } -> registers new account or verifies PIN, issues signed Bearer token
 * - GET  /api/save/:code    -> Bearer token required -> returns { ok, code, exists, rev, updatedAt, profile }
 * - PUT  /api/save/:code    -> Bearer token required -> saves profile with monotonic `rev` anti-rollback protection
 */

const CODE_RE = /^[A-Z0-9_-]{2,24}$/;
const TOKEN_PREFIX = 'ffcf1.';
const TOKEN_TTL_MS = 180 * 24 * 3600 * 1000; // 180 days
const MAX_PAYLOAD_BYTES = 256 * 1024; // 256 KB safety cap
const PBKDF2_ITERATIONS = 100_000;
const RATE_LIMIT_MAX_FAILS = 15;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const DEFAULT_ALLOWED_ORIGINS = [
  'https://chuqonu.github.io',
  'http://localhost:8080',
  'http://127.0.0.1:8080',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

const enc = new TextEncoder();
const dec = new TextDecoder();

// Lightweight per-isolate caches (safe across requests, backed by persistent KV/D1)
const memRateLimits = new Map();
const MAX_RATE_LIMIT_ENTRIES = 2048;
const inFlightKeyLocks = new Map();
let cachedSecret = '';
let cachedHmacKey = null;
let cachedWebCrypto = null;

async function getWebCrypto() {
  if (cachedWebCrypto) return cachedWebCrypto;
  if (globalThis.crypto && globalThis.crypto.subtle && typeof globalThis.crypto.getRandomValues === 'function') {
    cachedWebCrypto = globalThis.crypto;
    return cachedWebCrypto;
  }
  const nodeCrypto = await import('node:crypto');
  cachedWebCrypto = nodeCrypto.webcrypto;
  return cachedWebCrypto;
}

async function withKeyLock(lockKey, fn) {
  const prev = inFlightKeyLocks.get(lockKey) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const chain = prev.then(() => gate, () => gate);
  inFlightKeyLocks.set(lockKey, chain);
  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (inFlightKeyLocks.get(lockKey) === chain) {
      inFlightKeyLocks.delete(lockKey);
    }
  }
}

function normalizeCode(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^#+/, '').toUpperCase();
  return CODE_RE.test(cleaned) ? cleaned : null;
}

function normalizePin(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (cleaned.length < 4 || cleaned.length > 32) return null;
  return cleaned;
}

function toBase64Url(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const padded = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function timingSafeEqual(a, b) {
  const ab = typeof a === 'string' ? enc.encode(a) : new Uint8Array(a);
  const bb = typeof b === 'string' ? enc.encode(b) : new Uint8Array(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

async function hashPin(pin, saltBytes) {
  const wc = await getWebCrypto();
  const salt = saltBytes || wc.getRandomValues(new Uint8Array(16));
  const keyMat = await wc.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await wc.subtle.deriveBits(
    {name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS},
    keyMat,
    256,
  );
  return {
    salt: toBase64Url(salt),
    hash: toBase64Url(new Uint8Array(bits)),
  };
}

async function verifyPin(pin, storedSalt, storedHash) {
  if (!storedSalt || !storedHash) return false;
  try {
    const saltBytes = fromBase64Url(storedSalt);
    const derived = await hashPin(pin, saltBytes);
    return timingSafeEqual(derived.hash, storedHash);
  } catch {
    return false;
  }
}

// =========================================================================
// STORAGE ADAPTER: D1 (if env.SYNC_DB bound) or KV (env.SYNC_KV default)
// =========================================================================
function createStore(env) {
  if (env?.SYNC_DB && typeof env.SYNC_DB.prepare === 'function') {
    let schemaReady = false;
    async function ensureSchema() {
      if (schemaReady) return;
      await env.SYNC_DB.prepare(
        `CREATE TABLE IF NOT EXISTS fencefall_kv (
          k TEXT PRIMARY KEY,
          v TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        )`,
      ).run();
      schemaReady = true;
    }
    return {
      kind: 'd1',
      async getJson(key) {
        await ensureSchema();
        const row = await env.SYNC_DB.prepare('SELECT v FROM fencefall_kv WHERE k = ?').bind(key).first();
        if (!row || typeof row.v !== 'string') return null;
        try { return JSON.parse(row.v); } catch { return null; }
      },
      async putJson(key, value) {
        await ensureSchema();
        await env.SYNC_DB.prepare(
          `INSERT INTO fencefall_kv (k, v, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`,
        ).bind(key, JSON.stringify(value), Date.now()).run();
      },
    };
  }

  if (env?.SYNC_KV && typeof env.SYNC_KV.get === 'function') {
    return {
      kind: 'kv',
      async getJson(key) {
        const raw = await env.SYNC_KV.get(key);
        if (!raw) return null;
        try { return JSON.parse(raw); } catch { return null; }
      },
      async putJson(key, value, opts) {
        await env.SYNC_KV.put(key, JSON.stringify(value), opts);
      },
    };
  }

  return null;
}

async function getHmacKey(env, store) {
  const wc = await getWebCrypto();
  let secret = typeof env?.AUTH_SECRET === 'string' ? env.AUTH_SECRET.trim() : '';
  if (!secret) {
    if (cachedSecret) {
      secret = cachedSecret;
    } else {
      secret = await withKeyLock('sys:auth_secret', async () => {
        if (cachedSecret) return cachedSecret;
        const existing = await store.getJson('sys:auth_secret');
        let resolved;
        if (existing?.secret && typeof existing.secret === 'string') {
          resolved = existing.secret;
        } else {
          resolved = toBase64Url(wc.getRandomValues(new Uint8Array(32)));
          await store.putJson('sys:auth_secret', {secret: resolved, createdAt: Date.now()});
        }
        cachedSecret = resolved;
        return resolved;
      });
    }
  }
  if (cachedHmacKey && cachedHmacKey.secret === secret) return cachedHmacKey.key;
  const key = await wc.subtle.importKey(
    'raw',
    enc.encode(secret),
    {name: 'HMAC', hash: 'SHA-256'},
    false,
    ['sign', 'verify'],
  );
  cachedHmacKey = {secret, key};
  return key;
}

async function signSessionToken(env, store, code) {
  const wc = await getWebCrypto();
  const key = await getHmacKey(env, store);
  const now = Date.now();
  const payload = {
    sub: code,
    iat: now,
    exp: now + TOKEN_TTL_MS,
  };
  const body = toBase64Url(enc.encode(JSON.stringify(payload)));
  const sigBuf = await wc.subtle.sign('HMAC', key, enc.encode(body));
  return `${TOKEN_PREFIX}${body}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

async function verifySessionToken(env, store, rawToken) {
  if (typeof rawToken !== 'string' || !rawToken.startsWith(TOKEN_PREFIX)) return null;
  const rest = rawToken.slice(TOKEN_PREFIX.length);
  const dot = rest.indexOf('.');
  if (dot <= 0) return null;
  const body = rest.slice(0, dot);
  const sigStr = rest.slice(dot + 1);
  if (!body || !sigStr) return null;

  try {
    const wc = await getWebCrypto();
    const key = await getHmacKey(env, store);
    const expectedBuf = await wc.subtle.sign('HMAC', key, enc.encode(body));
    if (!timingSafeEqual(toBase64Url(new Uint8Array(expectedBuf)), sigStr)) return null;
    const payload = JSON.parse(dec.decode(fromBase64Url(body)));
    if (!payload || typeof payload.sub !== 'string') return null;
    if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

// =========================================================================
// CORS & HTTP HELPERS
// =========================================================================
function parseAllowedOrigins(env) {
  const raw = typeof env?.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS.trim() : '';
  if (raw === '*') return ['*'];
  if (!raw) return DEFAULT_ALLOWED_ORIGINS;
  const list = raw.split(',').map((s) => s.trim()).filter(Boolean);
  return list.length ? list : DEFAULT_ALLOWED_ORIGINS;
}

function corsHeadersFor(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allow = parseAllowedOrigins(env);
  let allowOrigin = '';
  if (allow.includes('*')) {
    allowOrigin = '*';
  } else if (origin && allow.includes(origin)) {
    allowOrigin = origin;
  } else if (!origin) {
    allowOrigin = allow[0] || '*';
  }
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  if (allowOrigin) headers['Access-Control-Allow-Origin'] = allowOrigin;
  return headers;
}

function isOriginAllowed(request, env) {
  const origin = request.headers.get('Origin') || '';
  if (!origin) return true; // Non-browser / curl / server-side fetch
  const allow = parseAllowedOrigins(env);
  return allow.includes('*') || allow.includes(origin);
}

function jsonResponse(data, status, corsHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders,
    },
  });
}

function pruneRateLimits(now) {
  if (memRateLimits.size <= MAX_RATE_LIMIT_ENTRIES) return;
  for (const [k, v] of memRateLimits) {
    if (!v || now > v.resetAt) memRateLimits.delete(k);
  }
  while (memRateLimits.size > MAX_RATE_LIMIT_ENTRIES) {
    const oldest = memRateLimits.keys().next().value;
    if (oldest === undefined) break;
    memRateLimits.delete(oldest);
  }
}

function checkRateLimit(ip, code) {
  const key = `${ip || 'unknown'}:${code}`;
  const now = Date.now();
  const entry = memRateLimits.get(key);
  if (!entry) return {limited: false, key};
  if (now > entry.resetAt) {
    memRateLimits.delete(key);
    return {limited: false, key};
  }
  if (entry.fails >= RATE_LIMIT_MAX_FAILS) {
    return {limited: true, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000), key};
  }
  return {limited: false, key};
}

function recordAuthFail(key) {
  const now = Date.now();
  const entry = memRateLimits.get(key);
  if (!entry || now > entry.resetAt) {
    memRateLimits.set(key, {fails: 1, resetAt: now + RATE_LIMIT_WINDOW_MS});
    pruneRateLimits(now);
  } else {
    entry.fails += 1;
  }
}

function clearAuthFail(key) {
  memRateLimits.delete(key);
}

async function readJsonBody(request, maxBytes = MAX_PAYLOAD_BYTES) {
  const contentLen = Number(request.headers.get('Content-Length') || 0);
  if (contentLen > maxBytes) return {ok: false, status: 413, error: 'payload_too_large'};
  const text = await request.text();
  const byteLen = enc.encode(text).length;
  if (byteLen > maxBytes) return {ok: false, status: 413, error: 'payload_too_large'};
  if (!text.trim()) return {ok: false, status: 400, error: 'empty_body'};
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return {ok: false, status: 400, error: 'invalid_json'};
    }
    return {ok: true, data};
  } catch {
    return {ok: false, status: 400, error: 'invalid_json'};
  }
}

function extractBearer(request) {
  const auth = request.headers.get('Authorization') || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

function accountKey(code) {
  return `acct:${code}`;
}

/**
 * Reset in-memory isolate caches (useful for automated tests).
 */
export function _resetWorkerMemoryCaches() {
  memRateLimits.clear();
  inFlightKeyLocks.clear();
  cachedSecret = '';
  cachedHmacKey = null;
}

export default {
  async fetch(request, env) {
    const cors = corsHeadersFor(request, env);
    const method = (request.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      if (!isOriginAllowed(request, env)) {
        return jsonResponse({ok: false, error: 'origin_not_allowed'}, 403, cors);
      }
      return new Response(null, {status: 204, headers: cors});
    }

    if (!isOriginAllowed(request, env)) {
      return jsonResponse({ok: false, error: 'origin_not_allowed'}, 403, cors);
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/g, '') || '/';
    const store = createStore(env);

    // Health check route
    if (method === 'GET' && (path === '/' || path === '/api/health')) {
      return jsonResponse({
        ok: Boolean(store),
        service: 'fencefall-sync',
        storage: store ? store.kind : 'unconfigured',
        version: 1,
      }, store ? 200 : 503, cors);
    }

    if (!store) {
      return jsonResponse({ok: false, error: 'storage_not_configured'}, 503, cors);
    }

    // ---------------------------------------------------------------------
    // POST /api/auth — Register new account or verify existing PIN
    // ---------------------------------------------------------------------
    if (method === 'POST' && path === '/api/auth') {
      const parsed = await readJsonBody(request, 8192);
      if (!parsed.ok) return jsonResponse({ok: false, error: parsed.error}, parsed.status, cors);

      const code = normalizeCode(parsed.data.code);
      const pin = normalizePin(parsed.data.pin);
      if (!code) return jsonResponse({ok: false, error: 'invalid_code'}, 400, cors);
      if (!pin) return jsonResponse({ok: false, error: 'invalid_pin'}, 400, cors);

      // Trust CF-Connecting-IP only (never spoofable X-Forwarded-For) to prevent rate-limit bypass & Map bloat
      const ip = request.headers.get('CF-Connecting-IP') || 'local';
      const rl = checkRateLimit(ip, code);
      if (rl.limited) {
        return jsonResponse({ok: false, error: 'rate_limited', retryAfterSec: rl.retryAfterSec}, 429, cors);
      }

      const key = accountKey(code);
      const authOutcome = await withKeyLock(key, async () => {
        const existing = await store.getJson(key);
        if (!existing) {
          const {salt, hash} = await hashPin(pin);
          const now = Date.now();
          await store.putJson(key, {
            code,
            pinSalt: salt,
            pinHash: hash,
            rev: 0,
            updatedAt: 0,
            createdAt: now,
            profile: null,
          });
          return {kind: 'registered', existing: null};
        }
        return {kind: 'existing', existing};
      });

      if (authOutcome.kind === 'registered') {
        clearAuthFail(rl.key);
        const token = await signSessionToken(env, store, code);
        return jsonResponse({
          ok: true,
          code,
          token,
          registered: true,
          hasRemoteSave: false,
          rev: 0,
          updatedAt: 0,
        }, 201, cors);
      }
      const existing = authOutcome.existing;

      const valid = await verifyPin(pin, existing.pinSalt, existing.pinHash);
      if (!valid) {
        recordAuthFail(rl.key);
        return jsonResponse({ok: false, error: 'wrong_pin'}, 401, cors);
      }

      clearAuthFail(rl.key);
      const token = await signSessionToken(env, store, code);
      return jsonResponse({
        ok: true,
        code,
        token,
        registered: false,
        hasRemoteSave: Boolean(existing.profile && typeof existing.profile === 'object'),
        rev: Number(existing.rev) || 0,
        updatedAt: Number(existing.updatedAt) || 0,
      }, 200, cors);
    }

    // ---------------------------------------------------------------------
    // GET / PUT /api/save/:code — Authenticated Cloud Save Read / Write
    // ---------------------------------------------------------------------
    const saveMatch = path.match(/^\/api\/save\/([^/]+)$/);
    if (saveMatch) {
      const code = normalizeCode(decodeURIComponent(saveMatch[1]));
      if (!code) return jsonResponse({ok: false, error: 'invalid_code'}, 400, cors);

      const rawToken = extractBearer(request);
      const session = await verifySessionToken(env, store, rawToken);
      if (!session || session.sub !== code) {
        return jsonResponse({ok: false, error: 'unauthorized'}, 401, cors);
      }

      const key = accountKey(code);

      if (method === 'GET') {
        const record = await store.getJson(key);
        if (!record) {
          return jsonResponse({ok: false, error: 'account_not_found'}, 404, cors);
        }
        const exists = Boolean(record.profile && typeof record.profile === 'object');
        return jsonResponse({
          ok: true,
          code,
          exists,
          rev: Number(record.rev) || 0,
          updatedAt: Number(record.updatedAt) || 0,
          profile: exists ? record.profile : null,
        }, 200, cors);
      }

      if (method === 'PUT') {
        const parsed = await readJsonBody(request, MAX_PAYLOAD_BYTES);
        if (!parsed.ok) return jsonResponse({ok: false, error: parsed.error}, parsed.status, cors);

        const body = parsed.data;
        if (!body.profile || typeof body.profile !== 'object' || Array.isArray(body.profile)) {
          return jsonResponse({ok: false, error: 'invalid_profile'}, 400, cors);
        }

        return withKeyLock(key, async () => {
          const record = await store.getJson(key);
          if (!record) {
            return jsonResponse({ok: false, error: 'account_not_found'}, 404, cors);
          }

          const currentRev = Number(record.rev) || 0;
          const currentTs = Number(record.updatedAt) || 0;
          const hasExplicitBaseRev =
            body.baseRev !== undefined
            && body.baseRev !== null
            && body.baseRev !== ''
            && Number.isFinite(Number(body.baseRev));
          // Missing baseRev on an existing save MUST NOT default to currentRev (closes anti-rollback bypass)
          const baseRev = hasExplicitBaseRev
            ? Math.max(0, Math.floor(Number(body.baseRev)))
            : (currentRev > 0 && record.profile ? -1 : 0);
          const force = body.force === true;

          // Anti-rollback conflict guard: reject stale or baseRev-omitted writes unless forced
          if (!force && record.profile && baseRev < currentRev) {
            return jsonResponse({
              ok: false,
              error: 'conflict',
              code,
              rev: currentRev,
              updatedAt: currentTs,
              profile: record.profile,
            }, 409, cors);
          }

          const requestedTs = Number.isFinite(Number(body.updatedAt)) && Number(body.updatedAt) > 0
            ? Math.floor(Number(body.updatedAt))
            : Date.now();
          const nextRev = currentRev + 1;
          const nextTs = Math.max(Date.now(), requestedTs, currentTs + 1);

          await store.putJson(key, {
            ...record,
            rev: nextRev,
            updatedAt: nextTs,
            profile: body.profile,
          });

          return jsonResponse({
            ok: true,
            code,
            rev: nextRev,
            updatedAt: nextTs,
          }, 200, cors);
        });
      }

      return jsonResponse({ok: false, error: 'method_not_allowed'}, 405, cors);
    }

    return jsonResponse({ok: false, error: 'not_found'}, 404, cors);
  },
};
