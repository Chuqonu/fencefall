import test from 'node:test';
import assert from 'node:assert/strict';
import {createController} from '../src/boot.js';
import {
  VIP_CODES,
  isVipCode,
  normalizeCode,
  parseLoginInput,
} from '../src/account.js';
import {UNLIMITED_DIAMONDS} from '../src/systems/progression.js';
import {highestUnlockedStage} from '../src/data/expeditions.js';
import {TOTAL_STAGES} from '../src/shared.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    keys: () => [...map.keys()],
  };
}

test('code normalization and VIP code recognition', () => {
  assert.equal(normalizeCode('  chuqonu  '), 'CHUQONU');
  assert.equal(normalizeCode('#vip_01'), 'VIP_01');
  assert.equal(normalizeCode('a'), null);
  assert.equal(normalizeCode('bad code!'), null);
  assert.equal(normalizeCode(''), null);

  for (const code of VIP_CODES) {
    assert.equal(isVipCode(code), true);
    assert.equal(isVipCode(code.toLowerCase()), true);
  }
  assert.equal(isVipCode('TEST1'), false);
  assert.equal(isVipCode('GUEST'), false);
});

test('VIP code CHUQONU logs in with unlimited diamonds and draws Radiant 10x crates endlessly without depleting diamonds', async () => {
  const storage = memoryStorage();
  const api = await createController({storage});

  assert.equal(api.getAccount().code, null);
  assert.equal(api.getAccount().vip, false);
  assert.equal(Boolean(api.getProfile().unlimitedDiamonds), false);

  const res = api.act('loginCode', {code: 'chuqonu'});
  assert.equal(res.ok, true);
  assert.equal(res.code, 'CHUQONU');
  assert.equal(res.vip, true);

  assert.equal(api.getAccount().code, 'CHUQONU');
  assert.equal(api.getAccount().vip, true);
  assert.deepEqual(api.getAccount().recentCodes, ['CHUQONU']);
  assert.equal(api.getProfile().unlimitedDiamonds, true);
  assert.equal(api.getProfile().currencies.diamonds, UNLIMITED_DIAMONDS);

  const keysBefore = api.getProfile().currencies.keys;
  for (let i = 0; i < 5; i += 1) {
    const draw = api.act('openSupplyCrate', {tier: 'radiant', count: 10});
    assert.equal(draw.ok, true, `radiant 10x draw #${i + 1} should succeed`);
    assert.equal(draw.paidWith, 'diamonds');
    assert.equal(api.getProfile().currencies.diamonds, UNLIMITED_DIAMONDS);
    assert.equal(api.getProfile().currencies.keys, keysBefore);
  }
  assert.ok(api.getProfile().gems.bag.length >= 40, 'should accumulate gems from 50 radiant draws');
});

test('per-code storage isolation between Guest, VIP CHUQONU, and normal tester codes', async () => {
  const storage = memoryStorage();
  const api = await createController({storage});

  // Guest claims starter pack
  const guestStarter = api.act('claimStarterPack');
  assert.equal(guestStarter.ok, true);
  const guestCoins = api.getProfile().currencies.coins;
  assert.ok(guestCoins > 0);

  // Switch to VIP CHUQONU and pull crates
  assert.equal(api.act('loginCode', {code: 'CHUQONU'}).ok, true);
  assert.equal(api.getProfile().unlimitedDiamonds, true);
  assert.equal(api.act('openSupplyCrate', {tier: 'radiant', count: 10}).ok, true);
  const vipGemCount = api.getProfile().gems.bag.length;
  assert.ok(vipGemCount >= 8);

  // Switch to normal code TEST1 — completely isolated, no VIP, cannot pull radiant 10x with 0 diamonds
  const t1 = api.act('loginCode', {code: 'TEST1'});
  assert.equal(t1.ok, true);
  assert.equal(t1.vip, false);
  assert.equal(api.getProfile().unlimitedDiamonds, false);
  assert.ok(api.getProfile().currencies.diamonds < 1000);
  assert.equal(api.act('openSupplyCrate', {tier: 'radiant', count: 10}).ok, false);

  // VIP tools are blocked for non-VIP codes
  assert.equal(api.act('vipTopUpMats').reason, 'vipOnly');
  assert.equal(api.act('vipUnlockStages').reason, 'vipOnly');
  assert.equal(api.act('vipResetProgress').reason, 'vipOnly');

  // Switch back to CHUQONU — gems & unlimited diamonds preserved
  assert.equal(api.act('loginCode', {code: 'CHUQONU'}).ok, true);
  assert.equal(api.getProfile().gems.bag.length, vipGemCount);
  assert.equal(api.getProfile().unlimitedDiamonds, true);

  // Logout returns to Guest with original Guest balance preserved
  const out = api.act('logoutAccount');
  assert.equal(out.ok, true);
  assert.equal(api.getAccount().code, null);
  assert.equal(api.getAccount().vip, false);
  assert.equal(api.getProfile().unlimitedDiamonds, false);
  assert.equal(api.getProfile().currencies.coins, guestCoins);
});

test('VIP tester shortcuts top up all materials, unlock all 200 stages + Lv.60, and reset cleanly', async () => {
  const storage = memoryStorage();
  const api = await createController({storage});

  assert.equal(api.act('loginCode', {code: 'CHUQONU'}).ok, true);
  assert.equal(highestUnlockedStage(api.getProfile()), 1);

  assert.equal(api.act('vipTopUpMats').ok, true);
  assert.ok(api.getProfile().currencies.coins >= 9_999_999);
  assert.ok(api.getProfile().currencies.blueprints >= 999_999);
  assert.ok(api.getProfile().currencies.manuals >= 999_999);
  assert.ok(api.getProfile().currencies.wallMats >= 999_999);
  assert.ok(api.getProfile().currencies.keys >= 9_999);
  assert.equal(api.getProfile().currencies.diamonds, UNLIMITED_DIAMONDS);

  assert.equal(api.act('vipUnlockStages').ok, true);
  assert.equal(highestUnlockedStage(api.getProfile()), TOTAL_STAGES);
  assert.equal(api.getProfile().campaign.selectedStage, TOTAL_STAGES);
  assert.ok(api.getProfile().commander.level >= 60);

  // Reset returns to Stage 1 fresh test save while retaining VIP unlimited diamonds
  assert.equal(api.act('vipResetProgress').ok, true);
  assert.equal(highestUnlockedStage(api.getProfile()), 1);
  assert.equal(api.getProfile().commander.level, 1);
  assert.equal(api.getProfile().unlimitedDiamonds, true);
  assert.equal(api.getProfile().currencies.diamonds, UNLIMITED_DIAMONDS);
});

test('1-tap cross-device sync link transfers full v6 progress onto a brand-new device', async () => {
  const deviceAStorage = memoryStorage();
  const deviceA = await createController({storage: deviceAStorage});

  assert.equal(deviceA.act('loginCode', {code: 'CHUQONU'}).ok, true);
  assert.equal(deviceA.act('vipTopUpMats').ok, true);
  assert.equal(deviceA.act('vipUnlockStages').ok, true);
  assert.equal(deviceA.act('openSupplyCrate', {tier: 'radiant', count: 10}).ok, true);
  const expectedGems = deviceA.getProfile().gems.bag.length;

  const link = deviceA.act('getSyncLink', {baseUrl: 'https://chuqonu.github.io/fencefall/'});
  assert.equal(link.ok, true);
  assert.ok(link.url.startsWith('https://chuqonu.github.io/fencefall/?code=CHUQONU&sync=FFSYNC1.'));

  // Brand-new Device B with empty storage pastes/opens the sync link!
  const deviceBStorage = memoryStorage();
  const deviceB = await createController({storage: deviceBStorage});
  const synced = deviceB.act('loginCode', {input: link.url});
  assert.equal(synced.ok, true);
  assert.equal(synced.synced, true);
  assert.equal(synced.code, 'CHUQONU');
  assert.equal(synced.vip, true);

  assert.equal(highestUnlockedStage(deviceB.getProfile()), TOTAL_STAGES);
  assert.ok(deviceB.getProfile().commander.level >= 60);
  assert.equal(deviceB.getProfile().gems.bag.length, expectedGems);
  assert.equal(deviceB.getProfile().unlimitedDiamonds, true);
  assert.equal(deviceB.getProfile().currencies.diamonds, UNLIMITED_DIAMONDS);

  // Reloading Device B persists the synced CHUQONU session automatically!
  const deviceBReloaded = await createController({storage: deviceBStorage});
  assert.equal(deviceBReloaded.getAccount().code, 'CHUQONU');
  assert.equal(deviceBReloaded.getAccount().vip, true);
  assert.equal(highestUnlockedStage(deviceBReloaded.getProfile()), TOTAL_STAGES);
});

test('invalid login inputs and corrupted sync tokens are rejected cleanly', async () => {
  assert.equal(parseLoginInput('').kind, 'invalid');
  assert.equal(parseLoginInput('!@#').kind, 'invalid');
  assert.equal(parseLoginInput('FFSYNC1.not_valid_base64').kind, 'invalid');

  const api = await createController({storage: memoryStorage()});
  assert.equal(api.act('loginCode', {}).ok, false);
  assert.equal(api.act('loginCode', {input: 'x'}).ok, false);
  assert.equal(api.act('loginCode', {input: 'FFSYNC1.corrupted'}).ok, false);
});
