import test from 'node:test';
import assert from 'node:assert/strict';
import {createController} from '../src/boot.js';
import {
  GIST_DESCRIPTION,
  GIST_TOKEN_KEY,
  buildCloudPairingUrl,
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

function createFakeGitHubGistServer({validToken = 'ghp_TestValidToken1234567890', owner = 'Chuqonu'} = {}) {
  const gists = new Map();
  let seq = 1;
  const calls = [];

  const fetchImpl = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    const auth = init.headers?.Authorization || '';
    calls.push({method, url});

    const jsonRes = (status, data) => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => data,
      text: async () => JSON.stringify(data),
    });

    if (auth !== `Bearer ${validToken}`) {
      return jsonRes(401, {message: 'Bad credentials'});
    }

    const parsed = new URL(url);
    if (parsed.pathname === '/gists' && method === 'GET') {
      const list = [...gists.values()].map((g) => ({
        id: g.id,
        description: g.description,
        public: g.public,
        owner: g.owner,
        files: Object.fromEntries(Object.keys(g.files).map((k) => [k, {filename: k}])),
      }));
      return jsonRes(200, list);
    }

    if (parsed.pathname === '/gists' && method === 'POST') {
      const body = JSON.parse(init.body || '{}');
      const id = `gist_${seq++}`;
      const record = {
        id,
        description: body.description || '',
        public: Boolean(body.public),
        owner: {login: owner},
        files: {},
      };
      for (const [fn, spec] of Object.entries(body.files || {})) {
        record.files[fn] = {filename: fn, content: spec.content, truncated: false};
      }
      gists.set(id, record);
      return jsonRes(201, record);
    }

    const match = parsed.pathname.match(/^\/gists\/([^/]+)$/);
    if (match) {
      const id = decodeURIComponent(match[1]);
      const record = gists.get(id);
      if (!record) return jsonRes(404, {message: 'Not Found'});
      if (method === 'GET') return jsonRes(200, JSON.parse(JSON.stringify(record)));
      if (method === 'PATCH') {
        const body = JSON.parse(init.body || '{}');
        if (typeof body.description === 'string') record.description = body.description;
        for (const [fn, spec] of Object.entries(body.files || {})) {
          if (spec === null) delete record.files[fn];
          else record.files[fn] = {filename: fn, content: spec.content, truncated: false};
        }
        return jsonRes(200, JSON.parse(JSON.stringify(record)));
      }
    }

    return jsonRes(404, {message: 'Unknown route'});
  };

  return {fetchImpl, gists, calls};
}

test('cloud pairing URL keeps token strictly in #hash (never query string) and parses cleanly', () => {
  const token = 'ghp_SecretTokenExample1234567890';
  const url = buildCloudPairingUrl('https://chuqonu.github.io/fencefall/?old=1', token, 'CHUQONU');
  assert.ok(url.startsWith('https://chuqonu.github.io/fencefall/?code=CHUQONU#ghsync='));
  const parsedUrl = new URL(url);
  assert.equal(parsedUrl.searchParams.get('code'), 'CHUQONU');
  assert.equal(parsedUrl.searchParams.has('ghsync'), false, 'token must never be in query string');
  assert.ok(parsedUrl.hash.includes('ghsync='));

  const decoded = parseCloudPairingInput(url);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.token, token);
  assert.equal(decoded.code, 'CHUQONU');

  const rawParsed = parseCloudPairingInput(token);
  assert.equal(rawParsed.ok, true);
  assert.equal(rawParsed.token, token);
  assert.equal(rawParsed.code, null);

  assert.equal(parseCloudPairingInput('short').ok, false);
  assert.equal(parseCloudPairingInput('').ok, false);
});

test('PC and Phone auto-sync CHUQONU bidirectionally via a private GitHub Gist without losing progress', async () => {
  const token = 'ghp_ChuqonuTestToken9876543210';
  const server = createFakeGitHubGistServer({validToken: token, owner: 'Chuqonu'});

  // --- DEVICE 1: PC ---
  const pcStorage = memoryStorage();
  const pc = await createController({storage: pcStorage, fetch: server.fetchImpl, cloudDebounceMs: 0});
  assert.equal(pc.act('loginCode', {code: 'CHUQONU'}).ok, true);
  assert.equal(pc.act('vipTopUpMats').ok, true);
  assert.equal(pc.act('vipUnlockStages').ok, true);
  assert.equal(pc.act('openSupplyCrate', {tier: 'radiant', count: 10}).ok, true);
  const pcGemsAfterPull = pc.getProfile().gems.bag.length;
  assert.ok(pcGemsAfterPull >= 8);

  // Connect PC to GitHub Gist Cloud Sync -> creates Secret (public:false) Gist & pushes CHUQONU
  const pcConn = pc.act('cloudConnect', {token});
  assert.equal(pcConn.ok, true);
  const pcFirstSync = await pcConn.promise;
  assert.equal(pcFirstSync.ok, true);
  assert.equal(pcFirstSync.direction, 'pushed');
  assert.equal(pc.getCloudSync().connected, true);
  assert.equal(pc.getCloudSync().user, 'Chuqonu');
  assert.equal(pc.getCloudSync().status, 'synced');

  assert.equal(server.gists.size, 1);
  const createdGist = [...server.gists.values()][0];
  assert.equal(createdGist.public, false, 'cloud save Gist must be Secret (private)');
  assert.equal(createdGist.description, GIST_DESCRIPTION);
  assert.ok(createdGist.files['fencefall-CHUQONU.json']);

  // Ensure token is NEVER leaked into exported save JSON or profile
  const exported = pc.act('exportSave');
  assert.equal(exported.ok, true);
  assert.equal(exported.text.includes(token), false, 'token must never leak into exported save');

  // Generate 1-tap pairing link for Phone
  const pairLink = pc.act('getCloudPairingLink', {baseUrl: 'https://chuqonu.github.io/fencefall/'});
  assert.equal(pairLink.ok, true);
  assert.ok(pairLink.url.includes('?code=CHUQONU#ghsync='));

  // --- DEVICE 2: BRAND-NEW PHONE ---
  const phoneStorage = memoryStorage();
  const phone = await createController({storage: phoneStorage, fetch: server.fetchImpl, cloudDebounceMs: 0});
  const phoneConn = phone.act('loginCode', {input: pairLink.url});
  assert.equal(phoneConn.ok, true);
  assert.equal(phoneConn.cloud, true);
  const phoneFirstSync = await phoneConn.promise;
  assert.equal(phoneFirstSync.ok, true);
  assert.equal(phoneFirstSync.direction, 'pulled', 'new phone must auto-pull PC save, never overwrite it');

  assert.equal(phone.getAccount().code, 'CHUQONU');
  assert.equal(phone.getProfile().unlimitedDiamonds, true);
  assert.equal(phone.getProfile().currencies.diamonds, UNLIMITED_DIAMONDS);
  assert.equal(highestUnlockedStage(phone.getProfile()), TOTAL_STAGES);
  assert.equal(phone.getProfile().gems.bag.length, pcGemsAfterPull);

  // --- PHONE MAKES NEW PROGRESS -> AUTO-PUSHES -> PC AUTO-PULLS ---
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(phone.act('upgradeSkill', {skillId: 'thermobaric'}).ok, true);
  assert.equal(phone.act('openSupplyCrate', {tier: 'radiant', count: 10}).ok, true);
  // Wait for immediate debounced push to settle
  await new Promise((r) => setTimeout(r, 30));
  const phoneGemsNow = phone.getProfile().gems.bag.length;
  const phoneThermoLv = phone.getProfile().skills.thermobaric;
  assert.ok(phoneGemsNow > pcGemsAfterPull);
  assert.ok(phoneThermoLv >= 2);

  // PC comes back into foreground and runs auto sync -> pulls Phone's newer save!
  const pcPull = await pc.syncCloud('auto');
  assert.equal(pcPull.ok, true);
  assert.equal(pcPull.direction, 'pulled');
  assert.equal(pc.getProfile().gems.bag.length, phoneGemsNow);
  assert.equal(pc.getProfile().skills.thermobaric, phoneThermoLv);

  // Second sync with no changes is a clean noop
  const noop = await pc.syncCloud('auto');
  assert.equal(noop.ok, true);
  assert.equal(noop.direction, 'noop');

  // --- MULTI-ACCOUNT ISOLATION INSIDE SAME GIST ---
  assert.equal(pc.act('loginCode', {code: 'TEST2'}).ok, true);
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(createdGist.files['fencefall-TEST2.json'], 'TEST2 gets its own file in the same Gist');
  assert.ok(createdGist.files['fencefall-CHUQONU.json'], 'CHUQONU save remains intact');
});

test('cloud sync handles bad token (401), force push/pull, and clean disconnect', async () => {
  const validToken = 'ghp_RealToken1234567890abcdef';
  const server = createFakeGitHubGistServer({validToken});
  const storage = memoryStorage();
  const api = await createController({storage, fetch: server.fetchImpl, cloudDebounceMs: 0});

  // Invalid token returns auth error cleanly without crashing
  const bad = api.act('cloudConnect', {token: 'ghp_WrongToken0000000000000'});
  assert.equal(bad.ok, true);
  const badRes = await bad.promise;
  assert.equal(badRes.ok, false);
  assert.equal(badRes.reason, 'cloudAuthFailed');
  assert.equal(api.getCloudSync().status, 'error');

  // Reconnect with valid token & force push
  assert.equal(api.act('loginCode', {code: 'CHUQONU'}).ok, true);
  const good = api.act('cloudConnect', {token: validToken});
  const goodRes = await good.promise;
  assert.equal(goodRes.ok, true);
  const forcePush = await api.act('cloudForcePush').promise;
  assert.equal(forcePush.ok, true);
  assert.equal(forcePush.direction, 'pushed');

  // Disconnect clears token from storage while preserving local CHUQONU profile
  assert.equal(storage.getItem(GIST_TOKEN_KEY), validToken);
  assert.equal(api.act('cloudDisconnect').ok, true);
  assert.equal(storage.getItem(GIST_TOKEN_KEY), null);
  assert.equal(api.getCloudSync().connected, false);
  assert.equal(api.getAccount().code, 'CHUQONU');
});

test('a newer cloud profile preserves a paused local battle across menu reloads', async () => {
  const token = 'ghp_TestValidToken1234567890';
  const server = createFakeGitHubGistServer({validToken: token});
  const storage = memoryStorage();
  const options = {storage, fetch: server.fetchImpl, cloudDebounceMs: 0};
  const playing = await createController(options);
  playing.act('loginCode', {code: 'LOCALRUN'});
  await playing.act('cloudConnect', {token}).promise;
  playing.act('start', {seed: 15, runId: 'keep-local-run'});
  playing.act('pause');
  await playing.syncCloud('auto');

  const returning = await createController(options);
  assert.equal(returning.getUI().screen, 'menu');
  const record = [...server.gists.values()][0].files['fencefall-LOCALRUN.json'];
  const remote = JSON.parse(record.content);
  remote.updatedAt = Date.now() + 10000;
  remote.profile.currencies.coins += 150;
  record.content = JSON.stringify(remote);

  const before = returning.getState();
  assert.equal((await returning.syncCloud('auto')).direction, 'pulled');
  assert.equal(returning.getProfile().currencies.coins, remote.profile.currencies.coins);
  assert.equal(returning.getState(), before);
  const reopened = await createController(options);
  assert.equal(reopened.act('resume').ok, true);
  assert.equal(reopened.getState().runId, 'keep-local-run');
  assert.ok(reopened.getState().paused);
});
