import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile } from '../src/state.js';
import { TOTAL_STAGES } from '../src/shared.js';
import { SUPPLY_CRATES } from '../src/data/meta-catalog.js';
import {
  previewSupplyCrate, openSupplyCrate, createGemItem, createGearItem, equipGem, equipGearItem, getActionableBadges,
  GEM_BAG_LIMIT, GEAR_BAG_LIMIT, MAX_CURRENCY_AMOUNT, UNLIMITED_DIAMONDS,
} from '../src/systems/progression.js';
import { validateProfile, exportSave, importSave } from '../src/storage.js';

const base = createProfile('zh', { nowMs: 1700000000000 });
base.campaign.highestCleared = TOTAL_STAGES;
base.currencies.keys = 30;
base.currencies.diamonds = 1800;
const full = structuredClone(base);
while (full.gems.bag.length < GEM_BAG_LIMIT) createGemItem(full, { rarity: 'common', affixId: 'flat_atk' });
while (full.gear.bag.length < GEAR_BAG_LIMIT) createGearItem(full, { rarity: 'common', slot: 'boots' });
const fields = ['coins', 'manuals', 'washSolvent', 'forgingStones'];

function fixture(gemFree = 0, gearFree = 0) {
  const p = structuredClone(full);
  p.gems.bag.length -= gemFree;
  p.gear.bag.length -= gearFree;
  return p;
}

function reload(p) {
  const map = new Map();
  const loaded = importSave(exportSave(p, null), {
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: k => map.delete(k),
  });
  assert.ok(loaded.ok, loaded.reason);
  return loaded.profile;
}

function compareWallet(p, before, result) {
  assert.ok(result.ok, result.reason);
  for (const key of fields) {
    assert.equal(result.currencies[key], p.currencies[key] - before.currencies[key], 'received ' + key);
    assert.ok(Number.isFinite(result.lost[key]) && result.lost[key] >= 0);
  }
  for (const key of ['keys', 'diamonds']) {
    assert.equal(before.currencies[key] - p.currencies[key], result.paidWith === key ? result.actualCost : 0);
  }
  assert.equal(result.gemsAdded, p.gems.bag.length - before.gems.bag.length);
  assert.equal(result.gearAdded, p.gear.bag.length - before.gear.bag.length);
  assert.equal(result.gemsAdded + result.convertedGems, result.gems.length);
  assert.equal(result.gearAdded + result.salvagedGear, result.gear.length);
  assert.equal(result.coins, result.currencies.coins);
  assert.equal(result.forgingStones, result.currencies.forgingStones);
  const converted = result.gems.reduce((n, g) => n + (g.autoConverted ? g.coins : 0), 0);
  const salvage = result.gear.reduce((n, g) => n + (g.autoSalvaged ? g.salvageYield.coins : 0), 0);
  assert.equal(result.convertedCoins, converted + salvage);
  assert.equal(p.currency, p.currencies.coins);
}

test('cost and risk preview is pure for all draw counts, both key and diamond prices, and synthetic unlimited currency', () => {
  for (const tier of ['ordinary', 'radiant']) for (const count of [1, 2, 7, 10]) {
    const spec = SUPPLY_CRATES[tier];
    for (const currency of [undefined, 'keys', 'diamonds']) for (const unlimited of [false, true]) {
      const p = structuredClone(base);
      if (unlimited) {
        p.unlimitedDiamonds = true;
        p.currencies.diamonds = UNLIMITED_DIAMONDS;
      }
      const initial = structuredClone(p);
      const q = previewSupplyCrate(p, tier, count, { currency, rng() { assert.fail('preview rolled'); } });
      assert.ok(q.ok);
      assert.deepEqual(p, initial);
      assert.equal(q.paidWith, currency || (unlimited ? 'diamonds' : 'keys'));
      assert.equal(q.cost, count * (q.paidWith === 'keys' ? spec.costKeys : spec.costDiamonds));
      assert.equal(q.actualCost, unlimited && q.paidWith === 'diamonds' ? 0 : q.cost);
      assert.equal(q.atRisk, false);
      assert.deepEqual(q.capRisk, []);
      assert.equal(q.gemsAdded, count);
      assert.equal(q.gearFree, GEAR_BAG_LIMIT - p.gear.bag.length);
      for (const k of ['gems', 'gear', 'metaRng', 'rarity', 'affixId', 'drops']) assert.ok(!Object.hasOwn(q, k));
      const oldPath = structuredClone(p);
      const result = openSupplyCrate(p, tier, count, { currency, expected: structuredClone(q) });
      compareWallet(p, initial, result);
      const plain = openSupplyCrate(oldPath, tier, count, { currency });
      assert.deepEqual(p, oldPath);
      assert.deepEqual(result, plain);
    }
  }
});

test('one or both bags full require explicit acceptance of the quote without revealing a single roll', () => {
  for (const tier of ['ordinary', 'radiant']) for (const [gemFree, gearFree] of [[0, 0], [0, 10], [10, 0], [2, 3], [9, 9], [10, 10]]) {
    const p = fixture(gemFree, gearFree);
    const prior = structuredClone(p);
    const expected = previewSupplyCrate(p, tier, 10);
    assert.equal(expected.convertedGems, 10 - gemFree);
    assert.equal(expected.maxSalvagedGear, 10 - gearFree);
    assert.equal(expected.atRisk, gemFree < 10 || gearFree < 10);
    if (expected.atRisk) {
      const blocked = openSupplyCrate(p, tier, 10, { expected, rng() { assert.fail('unconfirmed roll'); } });
      assert.equal(blocked.reason, 'confirmCrateOverflow');
      assert.deepEqual(p, prior);
    }
    const result = openSupplyCrate(p, tier, 10, { expected, confirmed: true, rng: () => .02 });
    compareWallet(p, prior, result);
    assert.equal(result.gems.length, 10);
    assert.equal(result.gear.length, 10);
    assert.equal(result.convertedGems, 10 - gemFree);
    assert.equal(result.salvagedGear, 10 - gearFree);
    assert.ok(validateProfile(p).ok);
    const restored = reload(p);
    for (const g of result.gems) {
      if (g.autoConverted) assert.equal(equipGem(restored, g.bucket, 0, g.id).reason, 'gemNotFound');
      else assert.ok(restored.gems.bag.some(item => item.id === g.id));
    }
    for (const item of result.gear) {
      if (item.autoSalvaged) assert.equal(equipGearItem(restored, item.id).reason, 'itemNotFound');
      else assert.ok(restored.gear.bag.some(g => g.id === item.id));
    }
  }
});

test('all cap losses, including auto-salvage and gem conversion, reconcile to the same unbounded draw', () => {
  for (const tier of ['ordinary', 'radiant']) for (const room of [0, 10, 1000, 1e8]) {
    const p = fixture(2, 0);
    for (const key of fields) p.currencies[key] = MAX_CURRENCY_AMOUNT - room;
    p.currency = p.currencies.coins;
    const reference = fixture(2, 0);
    const expected = previewSupplyCrate(p, tier, 10);
    assert.ok(expected.atRisk);
    assert.equal(expected.capRisk.length === 0, room >= 1e8);
    const before = structuredClone(p);
    const actual = openSupplyCrate(p, tier, 10, { expected, confirmed: true });
    const gross = openSupplyCrate(reference, tier, 10);
    assert.equal(p.metaRng, reference.metaRng);
    assert.deepEqual(p.cratePity, reference.cratePity);
    assert.deepEqual(p.gems.bag, reference.gems.bag);
    assert.deepEqual(p.gear.bag, reference.gear.bag);
    compareWallet(p, before, actual);
    for (const key of fields) {
      assert.equal(actual.currencies[key] + actual.lost[key], gross.currencies[key]);
      assert.equal(actual.currencies[key], Math.min(room, gross.currencies[key]));
      if (actual.lost[key]) assert.ok(expected.capRisk.includes(key));
    }
    assert.ok(validateProfile(p).ok);
  }
  const p = structuredClone(base);
  p.currency = p.currencies.coins = MAX_CURRENCY_AMOUNT;
  const q = previewSupplyCrate(p, 'ordinary', 1);
  assert.ok(!q.atRisk);
  assert.deepEqual(q.capRisk, ['coins']);
  assert.equal(openSupplyCrate(p, 'ordinary', 1, { expected: q }).reason, 'confirmCrateOverflow');
});

test('gear capacity is a risk, never a guaranteed drop, while the gem count is exact', () => {
  const p = fixture(10, 0);
  const q = previewSupplyCrate(p, 'radiant', 10);
  assert.equal(q.maxSalvagedGear, 10);
  assert.equal(q.convertedGems, 0);
  const result = openSupplyCrate(p, 'radiant', 10, { expected: q, confirmed: true, rng: () => .999 });
  assert.equal(result.gear.length, 0);
  assert.equal(result.convertedGems, 0);
  assert.equal(result.gemsAdded, 10);
  assert.equal(result.salvagedGear, 0);
  assert.equal(result.convertedCoins, 0);
  assert.equal(result.coins, q.baseCoins);
});

test('check the price again before charging, never switch payment currency or reuse an old confirmation', () => {
  const q = previewSupplyCrate(base, 'radiant', 10);
  assert.equal(q.paidWith, 'keys');
  const replay = p => openSupplyCrate(p, 'radiant', 10, {
    expected: structuredClone(q), confirmed: true, rng: () => assert.fail('stale roll'),
  });
  for (const mutate of [
    p => { p.currencies.keys = 29; }, p => { p.currencies.diamonds = 100; },
    p => { p.totalCratesOpened = (p.totalCratesOpened || 0) + 1; }, p => { p.cratePity.radiant = 2; },
    p => { p.gems.nextGemId = (p.gems.nextGemId || 1) + 1; }, p => { p.gear.bag.pop(); },
    p => { --p.campaign.highestCleared; }, p => { p.unlimitedDiamonds = true; },
    p => { createGemItem(p, { rarity: 'common', affixId: 'flat_atk' }); },
  ]) {
    const p = structuredClone(base);
    mutate(p);
    const before = structuredClone(p);
    assert.equal(replay(p).reason, 'staleCrate');
    assert.deepEqual(p, before);
  }
  const one = structuredClone(base);
  const copied = structuredClone(one);
  for (const bad of [{ ...q, cost: 0 }, { ...q, atRisk: true }, { ...q, gemFree: 2 }, undefined, null]) {
    assert.equal(openSupplyCrate(one, 'radiant', 10, { expected: bad, confirmed: true }).reason, 'staleCrate');
    assert.deepEqual(one, copied);
  }
  const first = openSupplyCrate(one, 'radiant', 10, { expected: q });
  assert.equal(first.actualCost, 30);
  assert.equal(one.currencies.keys, 0);
  assert.equal(one.currencies.diamonds, 1800);
  const restored = reload(one);
  const before = structuredClone(restored);
  assert.equal(replay(restored).reason, 'staleCrate');
  assert.deepEqual(restored, before);
  const second = previewSupplyCrate(restored, 'radiant', 10);
  assert.equal(second.paidWith, 'diamonds');
  assert.equal(second.actualCost, 1800);
  assert.equal(previewSupplyCrate(restored, 'radiant', 10, { currency: 'keys' }).reason, 'insufficientKeys');
});

test('a capped all-converted synthetic draw remains single-use when both the wallet and lifetime counter cannot move', () => {
  const p = fixture();
  p.unlimitedDiamonds = true;
  p.currencies.diamonds = UNLIMITED_DIAMONDS;
  p.totalCratesOpened = 1e10;
  for (const key of fields) p.currencies[key] = MAX_CURRENCY_AMOUNT;
  p.currency = p.currencies.coins;
  const expected = previewSupplyCrate(p, 'ordinary', 10);
  const args = { expected, confirmed: true, rng: () => .02 };
  assert.equal(expected.actualCost, 0);
  assert.equal(expected.convertedGems, 10);
  const result = openSupplyCrate(p, 'ordinary', 10, args);
  assert.ok(result.ok);
  assert.equal(result.gemsAdded + result.gearAdded, 0);
  assert.equal(result.actualCost, 0);
  assert.equal(result.coins, 0);
  assert.deepEqual(result.pity, expected.pity);
  const before = structuredClone(p);
  assert.equal(openSupplyCrate(p, 'ordinary', 10, args).reason, 'staleCrate');
  assert.deepEqual(p, before);
});

test('malformed wallets, inventory, price selectors and crate identifiers leave all metadata intact', () => {
  const p = structuredClone(base);
  const before = structuredClone(p);
  for (const n of [0, -1, false, '1', 1.1, 11, Infinity]) {
    assert.equal(previewSupplyCrate(p, 'ordinary', n).reason, 'invalidCount');
  }
  for (const id of [null, 5, 'prototype', 'constructor', 'toString', '__proto__']) {
    assert.equal(previewSupplyCrate(p, id, 1).reason, 'invalidCrateTier');
  }
  for (const value of [null, false, 'coin', 'diamond', {}, 1]) {
    assert.equal(previewSupplyCrate(p, 'ordinary', 1, { currency: value }).reason, 'invalidCurrency');
  }
  assert.deepEqual(p, before);
  for (const breakProfile of [
    a => { a.currencies.keys = NaN; }, a => { a.currencies.coins = Infinity; },
    a => { a.currencies.keys = -1; }, a => { a.currencies.diamonds = '900'; },
    a => { a.gear.bag = {}; }, a => { a.gems.bag = null; },
    a => { a.cratePity.radiant = -3; }, a => { a.totalCratesOpened = 1e10 + 1; },
    a => { a.campaign.highestCleared = TOTAL_STAGES + 1; },
  ]) {
    const bad = structuredClone(base);
    breakProfile(bad);
    const original = structuredClone(bad);
    assert.equal(previewSupplyCrate(bad).reason, 'invalidProfile');
    assert.equal(openSupplyCrate(bad).reason, 'invalidProfile');
    assert.deepEqual(bad, original);
  }
});

test('a full gem bag removes crate urgency without erasing key purchasing power or an explicit choice to convert', () => {
  for (const [free, keys] of [[0, 3], [1, 9], [6, 4], [120, 120], [10, 0]]) {
    const p = fixture(free, 0);
    p.currencies.keys = keys;
    const before = structuredClone(p);
    const q = getActionableBadges(p, p.patrol.lastClaimMs);
    assert.deepEqual(p, before);
    assert.equal(q.armoryCrates, Math.min(99, keys, free));
    assert.equal(q.crateKeyPulls, keys);
    assert.equal(q.crateRadiantKeyPulls, Math.floor(keys / 3));
    if (!free && keys >= 3) {
      const expected = previewSupplyCrate(p, 'radiant', 1);
      assert.ok(expected.atRisk);
      const result = openSupplyCrate(p, 'radiant', 1, { expected, confirmed: true });
      assert.ok(result.ok && result.convertedGems === 1 && result.gemsAdded === 0);
      assert.equal(before.currencies.keys - p.currencies.keys, 3);
    }
  }
});
