import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile } from '../src/state.js';
import { STARTER_PACK } from '../src/data/meta-catalog.js';
import {
  createGemItem, equipGem, getActionableBadges, previewStarterPack, claimStarterPack,
  GEM_BAG_LIMIT, MAX_CURRENCY_AMOUNT, UNLIMITED_DIAMONDS,
} from '../src/systems/progression.js';
import { validateProfile, exportSave, importSave } from '../src/storage.js';
import { encodeSyncToken, decodeSyncToken, compactTransferProfile } from '../src/account.js';

const fresh = () => createProfile('zh', { nowMs: 1700000000000 });

function roundtrip(p) {
  const map = new Map();
  const data = importSave(exportSave(p, null), {
    getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k),
  });
  assert.ok(data.ok);
  return data.profile;
}

function verifyWallet(p, before, actual) {
  for (const key of Object.keys(STARTER_PACK.currencies)) {
    assert.equal(actual.rewards[key], p.currencies[key] - before.currencies[key], key);
  }
  assert.equal(actual.bonus, actual.rewards.coins);
  assert.equal(p.currency, p.currencies.coins);
  assert.equal(actual.gemsAdded, p.gems.bag.length - before.gems.bag.length);
  assert.equal(p.starterClaimed, true);
  assert.ok(validateProfile(p).ok);
}

test('the first welcome click still grants exactly the original pack and mirrors the Crit Mark into the active page', () => {
  for (const page of [0, 2]) {
    const p = fresh();
    p.gems.activePageIndex = page;
    const before = structuredClone(p);
    const expected = previewStarterPack(p);
    assert.deepEqual(p, before);
    assert.ok(expected.ok && !expected.atRisk && expected.willEquip);
    assert.equal(expected.pageIndex, page);
    assert.equal(expected.socketIdx, 0);
    assert.deepEqual(expected.rewards, STARTER_PACK.currencies);
    const actual = claimStarterPack(p);
    verifyWallet(p, before, actual);
    assert.equal(actual.autoEquipped, true);
    assert.deepEqual(actual.rewards, expected.rewards);
    assert.equal(p.gems.pages[page].sockets.mark[0], actual.gem.id);
    assert.equal(p.gems.sockets.helmet[0], actual.gem.id);
    assert.equal(actual.gem.affixId, 'crit_rate');
    assert.equal(actual.gem.rarity, 'rare');
    assert.equal(getActionableBadges(p, p.patrol.lastClaimMs).menuBreakdown.starter, 0);
    const token = decodeSyncToken(encodeSyncToken(null, p));
    assert.ok(token.ok);
    for (const copy of [roundtrip(p), token.profile, compactTransferProfile(p)]) {
      const loaded = validateProfile(copy).value;
      const frozen = structuredClone(loaded);
      assert.equal(previewStarterPack(loaded).reason, 'alreadyClaimed');
      assert.equal(claimStarterPack(loaded, { expected }).reason, 'alreadyClaimed');
      assert.deepEqual(loaded, frozen);
    }
  }
});

test('an existing legacy duplicate cannot block a free page socket and full pages never lose a stone', () => {
  const p = fresh();
  const prior = createGemItem(p, STARTER_PACK.starterGem);
  assert.ok(equipGem(p, 'helmet', 0, prior.id).ok);
  p.gems.activePageIndex = 1;
  const legacy = structuredClone(p.gems.sockets);
  const expected = previewStarterPack(p);
  const actual = claimStarterPack(p, { expected });
  assert.ok(actual.autoEquipped);
  assert.deepEqual(p.gems.sockets, legacy);
  assert.equal(p.gems.pages[0].sockets.mark[0], prior.id);
  assert.equal(p.gems.pages[1].sockets.mark[0], actual.gem.id);

  const full = fresh();
  for (let i = 0; i < full.gems.pages[0].sockets.mark.length; ++i) {
    const gem = createGemItem(full, STARTER_PACK.starterGem);
    assert.ok(equipGem(full, 'mark', i, gem.id).ok);
  }
  const before = structuredClone(full);
  const q = previewStarterPack(full);
  assert.ok(!q.atRisk && !q.willEquip && q.gemsAdded === 1);
  assert.equal(q.socketIdx, null);
  const result = claimStarterPack(full, { expected: q });
  verifyWallet(full, before, result);
  assert.equal(result.autoEquipped, false);
  assert.deepEqual(full.gems.pages, before.gems.pages);
  assert.deepEqual(full.gems.sockets, before.gems.sockets);
  assert.ok(full.gems.bag.some(g => g.id === result.gem.id));
});

test('a full welcome inventory credits the actual conversion once, including capped currency and no phantom equip', () => {
  const base = fresh();
  while (base.gems.bag.length < GEM_BAG_LIMIT) createGemItem(base, { rarity: 'common', affixId: 'flat_atk' });
  for (const room of [0, 100, 500, 580, 650, 1000]) {
    const p = structuredClone(base);
    p.currency = p.currencies.coins = MAX_CURRENCY_AMOUNT - room;
    const before = structuredClone(p);
    const q = previewStarterPack(p);
    assert.equal(q.gemFree, 0);
    assert.ok(q.atRisk && !q.willEquip && q.gemsAdded === 0 && q.convertedGems === 1);
    assert.equal(q.convertedCoins, Math.max(0, Math.min(room - 500, 150)));
    assert.equal(q.rewards.coins, Math.min(room, 650));
    assert.equal(q.lost.coins, Math.max(0, 650 - room));
    assert.equal(q.capRisk.includes('coins'), room < 650);
    assert.equal(claimStarterPack(p, { expected: q }).reason, 'confirmStarterOverflow');
    assert.deepEqual(p, before);
    const paid = claimStarterPack(p, { expected: q, confirmed: true });
    verifyWallet(p, before, paid);
    assert.deepEqual(paid.rewards, q.rewards);
    assert.ok(paid.gem.autoConverted && !paid.autoEquipped);
    assert.equal(paid.gem.coins, q.convertedCoins);
    assert.ok(!p.gems.bag.some(g => g.id === paid.gem.id));
    assert.deepEqual(p.gems.sockets, before.gems.sockets);
    assert.deepEqual(p.gems.pages, before.gems.pages);
    const reloaded = roundtrip(p);
    const settled = structuredClone(reloaded);
    assert.equal(claimStarterPack(reloaded, { expected: q, confirmed: true }).reason, 'alreadyClaimed');
    assert.deepEqual(reloaded, settled);
  }
});

test('an old pack forecast cannot consume a different destination or capped payout', () => {
  const q = previewStarterPack(fresh());
  for (const alter of [
    p => { p.gems.activePageIndex = 2; },
    p => { createGemItem(p, STARTER_PACK.starterGem); },
    p => { p.currencies.manuals = MAX_CURRENCY_AMOUNT; },
    p => { p.currencies.wallMats = MAX_CURRENCY_AMOUNT; },
  ]) {
    const p = fresh();
    alter(p);
    const before = structuredClone(p);
    assert.equal(claimStarterPack(p, { expected: q, confirmed: true }).reason, 'staleStarter');
    assert.deepEqual(p, before);
  }
  const p = fresh();
  p.unlimitedDiamonds = true;
  p.currencies.diamonds = UNLIMITED_DIAMONDS;
  const before = structuredClone(p);
  const expected = previewStarterPack(p);
  const result = claimStarterPack(p, { expected });
  verifyWallet(p, before, result);
  assert.ok(result.autoEquipped);
  assert.equal(result.rewards.diamonds, 0);
  assert.equal(result.lost.diamonds, 0);
  assert.equal(p.currencies.diamonds, UNLIMITED_DIAMONDS);
  for (const value of ['true', 'false', 0, null]) {
    const damaged = fresh();
    damaged.starterClaimed = value;
    const untouched = structuredClone(damaged);
    assert.equal(claimStarterPack(damaged).reason, 'invalidProfile');
    assert.deepEqual(damaged, untouched);
  }
});
