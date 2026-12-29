import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {_resetWorkerMemoryCaches} from '../cloud-worker/index.js';
import {createController} from '../src/boot.js';
import {
  CF_ENDPOINT_KEY,
  CF_TOKEN_KEY,
  buildCloudflarePairingUrl,
  checkWorkerHealth,
  normalizeWorkerEndpoint,
  parseCloudPairingInput,
} from '../src/cloud-sync.js';
import {highestUnlockedStage} from '../src/data/expeditions.js';
import {TOTAL_STAGES} from '../src/shared.js';
import {UNLIMITED_DIAMONDS} from '../src/systems/progression.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    keys: () => [...map.keys()],
  };
}

function createMockKV() {
  const store = new Map();
  return {
    store,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, value) {
      store.set(key, String(value));
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

function createMockD1() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      let args = [];
      return {
        bind(...params) {
          args = params;
          return this;
        },
        async run() {
          if (/INSERT INTO fencefall_kv/i.test(sql)) {
            rows.set(args[0], {k: args[0], v: args[1], updated_at: args[2]});
          }
          return {success: true};
        },
        async first() {
          if (/SELECT v FROM fencefall_kv/i.test(sql)) {
            const row = rows.get(args[0]);
            return row ? {v: row.v} : null;
          }
          return null;
        },
      };
    },
  };
}

function createWorkerFetch(env, {origin = 'https://chuqonu.github.io'} = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    const headers = new Headers(init.headers || {});
    if (origin && !headers.has('Origin')) headers.set('Origin', origin);
    calls.push({method, url});
    const req = new Request(url, {
      method,
      headers,
      body: init.body != null ? init.body : undefined,
    });
    return worker.fetch(req, env);
  };
  return {fetchImpl, calls};
}

test('Cloudflare Worker endpoint normalizer & #cfsync pairing URL keep token strictly in #hash', () => {
  assert.equal(normalizeWorkerEndpoint('https://fencefall-sync.demo.workers.dev/'), 'https://fencefall-sync.demo.workers.dev');
  assert.equal(normalizeWorkerEndpoint('fencefall-sync.demo.workers.dev/api/health'), 'https://fencefall-sync.demo.workers.dev');
  assert.equal(normalizeWorkerEndpoint('http://localhost:8787/'), 'http://localhost:8787');
  assert.equal(normalizeWorkerEndpoint('http://insecure.example.com'), '');
  assert.equal(normalizeWorkerEndpoint('javascript:alert(1)'), '');

  const fakeToken = 'ffcf1.eyJzdWIiOiJDSFVRT05VIn0.abcdefghijklmnopqrstuvwxyz123456';
  const url = buildCloudflarePairingUrl('https://chuqonu.github.io/fencefall/?old=1', {
    endpoint: 'https://fencefall-sync.demo.workers.dev/',
    token: fakeToken,
    code: 'CHUQONU',
  });
  assert.ok(url.startsWith('https://chuqonu.github.io/fencefall/?code=CHUQONU#cfsync='));
  const u = new URL(url);
  assert.equal(u.searchParams.get('code'), 'CHUQONU');
  assert.equal(u.searchParams.has('cfsync'), false, 'token must never be in query string');
  assert.equal(u.searchParams.has('token'), false);

  const parsed = parseCloudPairingInput(url);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.provider, 'cloudflare');
  assert.equal(parsed.endpoint, 'https://fencefall-sync.demo.workers.dev');
  assert.equal(parsed.token, fakeToken);
  assert.equal(parsed.code, 'CHUQONU');
});

test('PC and Phone auto-sync bidirectionally via real Cloudflare Worker + KV with PIN auth & conflict protection', async () => {
  _resetWorkerMemoryCaches();
  const kv = createMockKV();
  const env = {SYNC_KV: kv, ALLOWED_ORIGINS: 'https://chuqonu.github.io'};
  const endpoint = 'https://fencefall-sync.demo.workers.dev';
  const {fetchImpl} = createWorkerFetch(env);

  // Health endpoint confirms KV storage
  const health = await checkWorkerHealth({endpoint, fetchImpl});
  assert.equal(health.ok, true);
  assert.equal(health.storage, 'kv');

  // --- DEVICE 1: PC registers CHUQONU with PIN ---
  const pcStorage = memoryStorage();
  const pc = await createController({storage: pcStorage, fetch: fetchImpl, cloudDebounceMs: 0});
  assert.equal(pc.act('loginCode', {code: 'CHUQONU'}).ok, true);
  assert.equal(pc.act('vipTopUpMats').ok, true);
  assert.equal(pc.act('vipUnlockStages').ok, true);
  assert.equal(pc.act('openSupplyCrate', {tier: 'radiant', count: 10}).ok, true);
  const pcGems = pc.getProfile().gems.bag.length;
  assert.ok(pcGems >= 8);

  const pcConn = pc.act('cloudConnectWorker', {endpoint, code: 'CHUQONU', pin: '202699'});
  assert.equal(pcConn.ok, true);
  const pcSync1 = await pcConn.promise;
  assert.equal(pcSync1.ok, true);
  assert.equal(pcSync1.registered, true);
  assert.equal(pcSync1.direction, 'pushed');
  assert.equal(pcSync1.rev, 1);
  assert.equal(pc.getCloudSync().connected, true);
  assert.equal(pc.getCloudSync().provider, 'cloudflare');
  assert.equal(pc.getCloudSync().remoteRev, 1);

  // Verify PIN is NEVER stored in plaintext in KV, and token NEVER leaks into exported save
  const rawKv = kv.store.get('acct:CHUQONU');
  assert.ok(rawKv);
  assert.equal(rawKv.includes('202699'), false, 'PIN must be PBKDF2-hashed, never plaintext');
  const exported = pc.act('exportSave');
  assert.equal(exported.ok, true);
  assert.equal(exported.text.includes('ffcf1.'), false, 'Bearer token must never leak into exported save');

  // --- DEVICE 2: BRAND-NEW PHONE tries wrong PIN -> rejected cleanly with 401 ---
  const phoneStorage = memoryStorage();
  const phone = await createController({storage: phoneStorage, fetch: fetchImpl, cloudDebounceMs: 0});
  const badPin = phone.act('cloudConnectWorker', {endpoint, code: 'CHUQONU', pin: '000000'});
  assert.equal(badPin.ok, true);
  const badRes = await badPin.promise;
  assert.equal(badRes.ok, false);
  assert.equal(badRes.reason, 'cfWrongPin');
  assert.equal(phone.getCloudSync().connected, false);

  // --- DEVICE 2: PHONE signs in with correct PIN -> auto-pulls PC save! ---
  const phoneConn = phone.act('cloudConnectWorker', {endpoint, code: 'CHUQONU', pin: '202699'});
  assert.equal(phoneConn.ok, true);
  const phoneSync1 = await phoneConn.promise;
  assert.equal(phoneSync1.ok, true);
  assert.equal(phoneSync1.registered, false);
  assert.equal(phoneSync1.direction, 'pulled');
  assert.equal(phoneSync1.rev, 1);
  assert.equal(phone.getAccount().code, 'CHUQONU');
  assert.equal(phone.getProfile().unlimitedDiamonds, true);
  assert.equal(phone.getProfile().currencies.diamonds, UNLIMITED_DIAMONDS);
  assert.equal(highestUnlockedStage(phone.getProfile()), TOTAL_STAGES);
  assert.equal(phone.getProfile().gems.bag.length, pcGems);

  // --- PHONE MAKES PROGRESS -> AUTO-PUSHES rev=2 -> PC AUTO-PULLS rev=2 ---
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(phone.act('upgradeSkill', {skillId: 'thermobaric'}).ok, true);
  assert.equal(phone.act('openSupplyCrate', {tier: 'radiant', count: 10}).ok, true);
  // A zero debounce starts the local mock request synchronously. Check it
  // actually started, then join the in-flight task instead of timing the CPU.
  assert.equal(phone.getCloudSync().status,'syncing');
  const phoneUpdate=await phone.syncCloud('auto');
  assert.equal(phoneUpdate.ok,true);
  assert.equal(phoneUpdate.direction,'pushed');
  const phoneGemsNow = phone.getProfile().gems.bag.length;
  const phoneThermoLv = phone.getProfile().skills.thermobaric;
  assert.ok(phoneGemsNow > pcGems);
  assert.ok(phoneThermoLv >= 2);
  assert.ok(phone.getCloudSync().remoteRev >= 2);

  const pcPull = await pc.syncCloud('auto');
  assert.equal(pcPull.ok, true);
  assert.equal(pcPull.direction, 'pulled');
  assert.equal(pc.getProfile().gems.bag.length, phoneGemsNow);
  assert.equal(pc.getProfile().skills.thermobaric, phoneThermoLv);

  // Second sync with no changes is a clean noop (saves KV writes!)
  const noop = await pc.syncCloud('auto');
  assert.equal(noop.ok, true);
  assert.equal(noop.direction, 'noop');

  // --- DEVICE 3: 1-TAP #cfsync= PAIRING LINK ---
  const pairLink = pc.act('getCloudPairingLink', {baseUrl: 'https://chuqonu.github.io/fencefall/'});
  assert.equal(pairLink.ok, true);
  assert.ok(pairLink.url.includes('?code=CHUQONU#cfsync='));

  const tabletStorage = memoryStorage();
  const tablet = await createController({storage: tabletStorage, fetch: fetchImpl, cloudDebounceMs: 0});
  const paired = tablet.act('loginCode', {input: pairLink.url});
  assert.equal(paired.ok, true);
  assert.equal(paired.cloud, true);
  assert.equal(paired.provider, 'cloudflare');
  const tabletSync = await paired.promise;
  assert.equal(tabletSync.ok, true);
  assert.equal(tabletSync.direction, 'pulled');
  assert.equal(tablet.getProfile().gems.bag.length, phoneGemsNow);

  // --- DISCONNECT KEEPS ENDPOINT REMEMBERED BUT CLEARS SESSION TOKEN ---
  assert.ok(tabletStorage.getItem(CF_TOKEN_KEY));
  assert.equal(tablet.act('cloudDisconnect').ok, true);
  assert.equal(tabletStorage.getItem(CF_TOKEN_KEY), null);
  assert.equal(tabletStorage.getItem(CF_ENDPOINT_KEY), endpoint);
  assert.equal(tablet.getCloudSync().connected, false);
});

test('Cloudflare Worker enforces 409 anti-rollback conflict, CORS, payload size cap, and optional D1 backend', async () => {
  _resetWorkerMemoryCaches();
  const d1 = createMockD1();
  const env = {SYNC_DB: d1, ALLOWED_ORIGINS: 'https://chuqonu.github.io'};
  const endpoint = 'https://fencefall-sync.demo.workers.dev';
  const {fetchImpl} = createWorkerFetch(env);

  // Auto-detects D1 storage when SYNC_DB is bound
  const health = await checkWorkerHealth({endpoint, fetchImpl});
  assert.equal(health.ok, true);
  assert.equal(health.storage, 'd1');

  // Reject disallowed Origin with 403
  const badOriginRes = await worker.fetch(
    new Request(`${endpoint}/api/health`, {method: 'GET', headers: {Origin: 'https://evil.example.com'}}),
    env,
  );
  assert.equal(badOriginRes.status, 403);

  // Register account & push rev=1 then rev=2
  const authRes = await fetchImpl(`${endpoint}/api/auth`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({code: 'D1TEST', pin: '998877'}),
  });
  assert.equal(authRes.status, 201);
  const {token} = await authRes.json();
  assert.ok(token.startsWith('ffcf1.'));

  const put1 = await fetchImpl(`${endpoint}/api/save/D1TEST`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
    body: JSON.stringify({baseRev: 0, updatedAt: 1000, profile: {currency: 500}}),
  });
  assert.equal(put1.status, 200);
  assert.equal((await put1.json()).rev, 1);

  const put2 = await fetchImpl(`${endpoint}/api/save/D1TEST`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
    body: JSON.stringify({baseRev: 1, updatedAt: 2000, profile: {currency: 1500}}),
  });
  assert.equal(put2.status, 200);
  assert.equal((await put2.json()).rev, 2);

  // Stale baseRev=0 write without force returns 409 Conflict with latest profile
  const stale = await fetchImpl(`${endpoint}/api/save/D1TEST`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
    body: JSON.stringify({baseRev: 0, updatedAt: 3000, profile: {currency: 100}}),
  });
  assert.equal(stale.status, 409);
  const staleData = await stale.json();
  assert.equal(staleData.error, 'conflict');
  assert.equal(staleData.rev, 2);
  assert.equal(staleData.profile.currency, 1500);

  // Oversized >256KB payload rejected cleanly with 413
  const huge = await fetchImpl(`${endpoint}/api/save/D1TEST`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
    body: JSON.stringify({baseRev: 2, force: true, profile: {junk: 'x'.repeat(270_000)}}),
  });
  assert.equal(huge.status, 413);

  // Cross-account token isolation: D1TEST token cannot read OTHER
  const cross = await fetchImpl(`${endpoint}/api/save/OTHER`, {
    method: 'GET',
    headers: {Authorization: `Bearer ${token}`},
  });
  assert.equal(cross.status, 401);
});
