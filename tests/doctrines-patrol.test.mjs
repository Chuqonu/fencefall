import test from 'node:test';
import assert from 'node:assert/strict';
import { TOTAL_STAGES } from '../src/shared.js';
import { accruePatrol } from '../src/systems/doctrines-patrol.js';
import { createProfile } from '../src/state.js';
import { validateProfile, exportSave, importSave } from '../src/storage.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';
import {
  getPatrolPendingRewards, claimIdlePatrol, performQuickSweep, getActionableBadges,
  getStageBaseRewards, claimChapterStarChest, createGemItem, createGearItem, GEM_BAG_LIMIT, GEAR_BAG_LIMIT, MAX_CURRENCY_AMOUNT,
} from '../src/systems/progression.js';
import { collectClaims, previewClaims } from '../src/systems/claims.js';
import { MAX_SWEEPS_PER_DAY } from '../src/data/meta-catalog.js';

const now = 1700000000000;
const hour = 3600_000;
const fixture = (stage = 1) => {
  const p = createProfile('zh', { nowMs: now });
  p.campaign.highestCleared = stage;
  return p;
};
function transfer(p) {
  const map = new Map();
  const local = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
  const imported = importSave(exportSave(p, null), local);
  assert.ok(imported.ok);
  const token = decodeSyncToken(encodeSyncToken(null, p));
  assert.ok(token.ok);
  for (const copy of [imported.profile, token.profile, compactTransferProfile(p)]) {
    const profile = validateProfile(copy);
    assert.ok(profile.ok);
    assert.deepEqual(profile.value.patrol, p.patrol);
  }
  return imported.profile;
}

test('early patrol collection and reloads preserve whole payouts, fractional resources, drops and RNG order', () => {
  for (const stage of new Set([1, 5, 20, 66, 200, 300, TOTAL_STAGES])) {
    const once = fixture(stage);
    const full = claimIdlePatrol(once, now + 12 * hour);
    assert.equal(full.rewards.gems.length, 4);
    assert.equal(full.rewards.gear.length, 3);
    for (const minutes of [5, 60, 120]) {
      let frequent = fixture(stage);
      for (let t = minutes; t <= 12 * 60; t += minutes) {
        const at = now + t * 60_000;
        const pending = getPatrolPendingRewards(frequent, at);
        assert.equal(pending.gemProgressMs, (at - now) % (3 * hour));
        assert.equal(pending.gearProgressMs, (at - now) % (4 * hour));
        const claim = claimIdlePatrol(frequent, at);
        assert.ok(claim.ok);
        assert.equal(claim.rewards.gems.length, pending.gemCount);
        assert.equal(claim.rewards.gear.length, pending.gearCount);
        if (t === 120 || t === 360) frequent = transfer(frequent);
      }
      assert.deepEqual(validateProfile(frequent).value, validateProfile(once).value);
    }
    if (stage === 1) {
      const { coins, exp, blueprints, manuals, wallMats } = full.rewards;
      assert.deepEqual([coins, exp, blueprints, manuals, wallMats], [1207, 691, 16, 10, 10]);
    }
  }
});

test('the millisecond before a drop survives a save, repeat tap, rollback and the long absence cap', () => {
  let p = fixture(300);
  const beforeDrop = now + 3 * hour - 1;
  assert.equal(claimIdlePatrol(p, beforeDrop).rewards.gems.length, 0);
  assert.equal(p.patrol.carry.cycleMs, 3 * hour - 1);
  p = transfer(p);
  const before = structuredClone(p);
  for (const t of [beforeDrop, beforeDrop - 1, now - 900 * hour]) {
    assert.equal(getPatrolPendingRewards(p, t).claimable, false);
    assert.equal(claimIdlePatrol(p, t).reason, 'nothingToClaim');
    assert.deepEqual(p, before);
  }
  const t = beforeDrop + 1;
  assert.equal(getActionableBadges(p, t).menuBreakdown.patrolReady, 1);
  assert.equal(claimIdlePatrol(p, t).rewards.gems.length, 1);
  assert.equal(claimIdlePatrol(p, t).reason, 'nothingToClaim');
  const later = t + 1000 * hour;
  const capped = getPatrolPendingRewards(p, later);
  assert.ok(capped.capReached);
  assert.equal(capped.hours, 12);
  assert.equal(capped.gemCount, 4);
  assert.equal(capped.gearCount, 3);
  assert.equal(capped.gearProgressMs, 3 * hour);
  assert.ok(claimIdlePatrol(p, later).ok);
  assert.equal(p.patrol.lastClaimMs, later);
  assert.equal(claimIdlePatrol(p, later).reason, 'nothingToClaim');
  assert.equal(getPatrolPendingRewards(p, later + hour).gearCount, 1);
});

test('a stage change preserves old fractions without repricing them at the new rate', () => {
  const p = fixture(1);
  const first = claimIdlePatrol(p, now + hour / 2);
  p.campaign.highestCleared = 300;
  const second = claimIdlePatrol(p, now + hour);
  for (const key of ['coins', 'exp', 'blueprints', 'manuals', 'wallMats']) {
    const rates = getStageBaseRewards(1)[key] + getStageBaseRewards(300)[key];
    const expected = Math.floor(rates * (key === 'coins' ? 11 : 9) / 40);
    assert.equal(first.rewards[key] + second.rewards[key], expected);
  }
});

test('legacy patrol fields remain unchanged and malformed fractional balances are rejected', () => {
  const p = fixture(200);
  const original = structuredClone(p);
  const upgraded = transfer(p);
  assert.deepEqual(p, original);
  assert.deepEqual(upgraded.patrol, { ...original.patrol });
  assert.equal(Object.hasOwn(upgraded.patrol, 'carry'), false);
  for (const carry of [
    null, false, [], '100', { exp: 72000000 }, { coins: -1 }, { manuals: 1.2 }, { keys: 1 },
    { cycleMs: 43200000 }, { cycleMs: 0.2 }, { blueprints: '1' }, { wallMats: 1e12 },
    JSON.parse('{"__proto__":2}'),
  ]) {
    const bad = structuredClone(p);
    bad.patrol.carry = carry;
    assert.ok(!validateProfile(bad).ok);
  }
  p.patrol.carry = { exp: 71999999, cycleMs: 43199999, wallMats: 1, blueprints: 1, coins: 1 };
  const valid = transfer(p);
  const pending = getPatrolPendingRewards(valid, now + 1);
  assert.deepEqual([pending.gemCount, pending.gearCount, pending.exp], [1, 1, 1]);
  assert.ok(claimIdlePatrol(valid, now + 1).ok);
  assert.equal(claimIdlePatrol(valid, now + 1).ok, false);
});

test('full bags report exactly what was converted before and after numerical wallet caps', () => {
  const p = fixture(300);
  while (p.gems.bag.length < GEM_BAG_LIMIT - 1) createGemItem(p);
  while (p.gear.bag.length < GEAR_BAG_LIMIT - 1) createGearItem(p);
  const t = now + 12 * hour;
  const pending = getPatrolPendingRewards(p, t);
  assert.deepEqual([pending.gemOverflowCount, pending.gearOverflowCount], [3, 2]);
  for (const action of [claimIdlePatrol, performQuickSweep, performQuickSweep]) {
    const old = { ...p.currencies };
    const result = action(p, t);
    assert.ok(result.ok);
    const r = result.rewards;
    assert.equal(r.coins, p.currencies.coins - old.coins);
    assert.equal(r.gemsAdded + r.convertedGems, r.gems.length);
    assert.equal(r.gearAdded + r.salvagedGear, r.gear.length);
    assert.equal(r.forgingStones, p.currencies.forgingStones - old.forgingStones);
    assert.equal(r.convertedGems, r.gems.filter((gem) => gem.autoConverted).length);
    assert.equal(r.salvagedGear, r.gear.filter((gear) => gear.autoSalvaged).length);
    assert.ok(r.convertedGems > 0 && r.salvagedGear > 0);
    assert.equal(p.gems.bag.length, GEM_BAG_LIMIT);
    assert.equal(p.gear.bag.length, GEAR_BAG_LIMIT);
    if (action === claimIdlePatrol) {
      assert.equal(r.coins, pending.coins + r.convertedCoins);
      assert.ok(r.convertedCoins > 0 && r.forgingStones > 0);
    }
    p.currency = p.currencies.coins = MAX_CURRENCY_AMOUNT;
    p.currencies.forgingStones = MAX_CURRENCY_AMOUNT;
  }
  // Bulk actions must hold a full chest. A direct, single chest still
  // follows V14 overflow rules but identifies the exact conversion.
  for (let stage = 291; stage <= 300; ++stage) p.campaign.stars['stage_' + stage] = 3;
  const expected = previewClaims(p);
  assert.ok(expected.ok);
  assert.equal(expected.held, 3);
  assert.ok(collectClaims(p, { expected }).ok);
  assert.equal(p.campaign.claimedChapterChests['29_30'], undefined);
  p.currency = p.currencies.coins = 0;
  p.currencies.forgingStones = 0;
  const chest = claimChapterStarChest(p, 29, 30);
  assert.ok(chest.ok);
  const detail = chest.rewards;
  assert.equal(detail.gemsAdded + detail.gearAdded, 0);
  assert.equal(detail.convertedGems + detail.salvagedGear, 2);
  assert.ok(detail.convertedCoins > 0);
  assert.equal(detail.coins, p.currencies.coins);
  assert.equal(detail.forgingStones, p.currencies.forgingStones);
  assert.equal(claimChapterStarChest(p, 29, 30).ok, false);
  p.commander = { level: 150, exp: 0 };
  for (const key of Object.keys(p.currencies)) p.currencies[key] = MAX_CURRENCY_AMOUNT;
  assert.equal(getActionableBadges(p, t + hour).menuBreakdown.patrolReady, 0);
  assert.equal(claimIdlePatrol(p, t + hour).ok, false);
  const saturated = claimIdlePatrol(p, t + 3 * hour);
  assert.equal(saturated.rewards.coins, 0);
  assert.equal(saturated.rewards.forgingStones, 0);
  assert.ok(validateProfile(p).ok);
});

test('a five-digit year does not reset sweep limits on every click or on date rollback', () => {
  const p = fixture(300);
  const future = 1e15;
  for (let i = 0; i < MAX_SWEEPS_PER_DAY; ++i) assert.ok(performQuickSweep(p, future).ok);
  for (const t of [future, now]) {
    const copy = transfer(p);
    assert.equal(getActionableBadges(copy, t).menuBreakdown.sweepsLeft, 0);
    assert.equal(performQuickSweep(copy, t).reason, 'noSweepsLeft');
  }
});

test('the final patrol rate preserves every fraction and sweep never claims a supply or trial objective', () => {
  const stage = TOTAL_STAGES;
  const p = fixture(stage);
  const keys = ['coins', 'exp', 'blueprints', 'manuals', 'wallMats'];
  const denominator = 20 * hour;
  const cap = 12 * hour;
  const prior = Object.fromEntries(keys.map(key => [key, denominator - 1]));
  prior.cycleMs = cap - 1;
  const base = getStageBaseRewards(stage);
  for (const elapsed of [1, hour - 1, hour, cap - 1, cap]) {
    const result = accruePatrol(base, elapsed, prior);
    for (const key of keys) {
      const rate = key === 'coins' ? 11n : 9n;
      const exact = BigInt(prior[key]) + BigInt(base[key]) * rate * BigInt(elapsed);
      assert.ok(exact <= BigInt(Number.MAX_SAFE_INTEGER));
      assert.equal(result.earned[key], Number(exact / BigInt(denominator)));
      assert.equal(result.carry[key] || 0, Number(exact % BigInt(denominator)));
    }
  }
  p.campaign.firstCleared.stage_10 = true;
  p.campaign.firstCleared['stage_' + stage] = true;
  p.campaign.rematches = { 10: 1 };
  p.campaign.frontierTrials = [stage];
  p.campaign.frontierFeats = { [stage]: 1 };
  p.patrol.carry = prior;
  const q = transfer(p);
  const before = structuredClone(q.campaign);
  assert.ok(claimIdlePatrol(q, now + cap).ok);
  for (let i = 0; i < MAX_SWEEPS_PER_DAY; ++i) assert.ok(performQuickSweep(q, now + cap).ok);
  assert.equal(performQuickSweep(q, now + cap).reason, 'noSweepsLeft');
  assert.deepEqual(transfer(q).campaign, before);
});
