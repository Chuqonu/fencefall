import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, step, exportRun } from '../src/engine.js';
import { TARGET_WASH_ROUTES } from '../src/data/doctrines.js';
import { GEM_AFFIXES, getGemAffixValue, getGemBucketForAffix } from '../src/data/meta-catalog.js';
import { configureDoctrine } from '../src/systems/doctrines.js';
import {
  getTargetWashOptions, applyTargetWash, createGemItem, equipGem, computeMetaStats,
  toggleGemLock, washGem, autoSynthesizeAllGems, setActiveGemPage,
} from '../src/systems/progression.js';
import { validateProfile, validateRun, exportSave, importSave } from '../src/storage.js';
import { encodeSyncToken, decodeSyncToken } from '../src/account.js';

function kit(n = 260) {
  const p = createProfile();
  p.campaign.highestCleared = n;
  p.campaign.selectedStage = Math.min(260, n + 1);
  for (const route of Object.values(p.doctrines.routes)) {
    if (n >= 203) route.stages = [201, 202, 203];
  }
  p.currency = 1e6;
  for (const k of Object.keys(p.currencies)) p.currencies[k] = 1e6;
  return p;
}

function option(p, id, target) {
  return getTargetWashOptions(p, id).options.find((o) => o.affixId === target);
}

function apply(p, expected) {
  return applyTargetWash(p, { gemId: expected.gemId, affixId: expected.affixId, expected });
}

test('all existing affixes have a unique recipe with no change of category, quality, RNG or active loadout', () => {
  const all = Object.values(TARGET_WASH_ROUTES).flatMap((r) => [...r.regular, ...r.frontier]);
  assert.deepEqual([...all].sort(), Object.keys(GEM_AFFIXES).sort());
  const costs = {
    epic: [1500, 3, 12], legendary: [4500, 6, 48], mythic: [15000, 12, 192], supreme: [45000, 24, 768],
  };
  const reached = new Set();
  for (const rarity of Object.keys(costs)) {
    for (const affixId of all) {
      const bucket = getGemBucketForAffix(affixId);
      const source = all.find((a) => a !== affixId && getGemBucketForAffix(a) === bucket && getGemAffixValue(a, rarity) != null);
      if (!source) continue;
      const p = kit();
      const gem = createGemItem(p, { rarity, affixId: source });
      const before = structuredClone(p);
      const quote = option(p, gem.id, affixId);
      assert.deepEqual(p, before);
      if (getGemAffixValue(affixId, rarity) == null) {
        assert.equal(quote, undefined);
        continue;
      }
      assert.ok(quote.unlocked && quote.affordable);
      assert.equal(quote.oldAffixId, source);
      assert.equal(quote.value, getGemAffixValue(affixId, rarity));
      const material = TARGET_WASH_ROUTES[quote.routeId].material;
      const [coins, washSolvent, amount] = costs[rarity];
      assert.deepEqual(quote.cost, { coins, washSolvent, [material]: amount });
      const result = apply(p, quote);
      assert.ok(result.ok);
      assert.equal(gem.id, quote.gemId);
      assert.equal(gem.affixId, affixId);
      assert.equal(gem.value, quote.value);
      assert.equal(gem.rarity, rarity);
      assert.equal(gem.bucket, bucket);
      assert.equal(gem.locked, true);
      assert.equal(p.metaRng, before.metaRng);
      assert.equal(p.currency, p.currencies.coins);
      for (const [key, balance] of Object.entries(before.currencies)) {
        assert.equal(balance - p.currencies[key], quote.cost[key] || 0);
      }
      assert.deepEqual(computeMetaStats(p), computeMetaStats(before));
      assert.ok(validateProfile(p).ok);
      reached.add(affixId);
    }
  }
  assert.equal(reached.size, all.length);
});

test('ordinary recipes use five medals on any equipped or inactive route, plus an old-stage-200 catch-up', () => {
  const p = kit(8);
  assert.ok(configureDoctrine(p, { id: 'arc' }).ok);
  const gem = createGemItem(p, { rarity: 'legendary', affixId: 'crit_rate' });
  p.doctrines.routes.breach.stages = [1, 2, 5, 6];
  const notYet = option(p, gem.id, 'gun_pierce');
  assert.equal(notYet.earned, 4);
  assert.equal(notYet.required, 5);
  assert.equal(apply(p, notYet).reason, 'doctrineLocked');
  p.doctrines.routes.breach.stages.push(8);
  assert.equal(apply(p, notYet).reason, 'staleWash');
  assert.ok(apply(p, option(p, gem.id, 'gun_pierce')).ok);
  assert.equal(p.doctrines.active, 'arc');
  const old = kit(200);
  delete old.doctrines;
  const next = createGemItem(old, { rarity: 'legendary', affixId: 'crit_rate' });
  const preview = option(old, next.id, 'gun_pierce');
  assert.equal(preview.earned, 0);
  assert.equal(preview.unlocked, true);
  assert.ok(apply(old, preview).ok);
});

test('frontier-only workshop recipes require three distinct medals and enable real opening picks after local and transfer reload', () => {
  const p = kit(260);
  const gem = createGemItem(p, { rarity: 'mythic', affixId: 'skill_cdr' });
  p.doctrines.routes.guard.stages = [1, 2, 3, 4, 5, 201, 219];
  const quote = option(p, gem.id, 'opening_draft');
  assert.equal(quote.frontier, true);
  assert.equal(quote.earned, 2);
  assert.equal(quote.required, 3);
  assert.equal(apply(p, quote).reason, 'doctrineLocked');
  p.doctrines.routes.guard.stages.push(219);
  assert.equal(getTargetWashOptions(p, gem.id).reason, 'invalidProfile');
  p.doctrines.routes.guard.stages.pop();
  p.doctrines.routes.guard.stages.push(258);
  assert.ok(apply(p, option(p, gem.id, 'opening_draft')).ok);
  assert.equal(computeMetaStats(p).openingExtraDrafts, 0);
  assert.ok(equipGem(p, gem.bucket, 0, gem.id).ok);
  const restored = validateProfile(decodeSyncToken(encodeSyncToken(null, p)).profile).value;
  const data = new Map();
  const local = importSave(exportSave(p, null), {
    getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key),
  });
  assert.ok(local.ok);
  for (const saved of [restored, local.profile]) {
    assert.equal(saved.gems.bag[0].locked, true);
    const run = startRun({ profile: saved, stage: 202, seed: 91 });
    assert.equal(run.openingDraftPending, 1);
    for (let n = 0; n < 18 && run.phase !== 'draft'; ++n) step(run);
    assert.equal(run.draft.openingDrop, true);
    assert.ok(validateRun(exportRun(run)).ok);
  }
});

test('incomplete, changed, stale and double confirmations cost nothing, including locked and equipped backup gems', () => {
  const base = kit();
  const g = createGemItem(base, { rarity: 'supreme', affixId: 'gun_volley' });
  const expected = option(base, g.id, 'hit_max_hp');
  for (const change of [
    (p) => { toggleGemLock(p, g.id); },
    (p) => { equipGem(p, 'quint', 0, g.id, 2); setActiveGemPage(p, 0); },
    (p) => { washGem(p, g.id, { previewOnly: true }); },
    (p) => { p.currencies.coins = p.currency = expected.cost.coins - 1; },
    (p) => { p.currencies.blueprints = expected.cost.blueprints - 1; },
    (p) => { p.currencies.washSolvent = expected.cost.washSolvent - 1; },
    (p) => { p.currencies.washSolvent = Infinity; },
    (p) => { p.doctrines.routes.breach.stages = []; },
    (_, r) => { r.expected.cost.coins = 0; },
    (_, r) => { r.expected.value = 100; },
    (_, r) => { r.expected.oldAffixId = 'crit_max_hp'; },
    (_, r) => { r.expected.rarity = 'mythic'; },
    (_, r) => { r.affixId = 'crit_max_hp'; },
    (_, r) => { r.affixId = 'gun_pierce'; },
    (_, r) => { delete r.expected; },
  ]) {
    const p = structuredClone(base);
    const request = { expected: structuredClone(expected), gemId: g.id, affixId: expected.affixId };
    change(p, request);
    const before = structuredClone(p);
    assert.equal(applyTargetWash(p, request).ok, false);
    assert.deepEqual(p, before);
  }
  assert.ok(apply(base, expected).ok);
  const done = structuredClone(base);
  assert.equal(apply(base, expected).reason, 'gemLocked');
  assert.deepEqual(base, done);
  toggleGemLock(base, g.id);
  assert.equal(apply(base, expected).ok, false);
});

test('a confirmed craft is protected from synthesis but can still be equipped and deliberately unlocked', () => {
  const p = kit();
  const g = createGemItem(p, { rarity: 'epic', affixId: 'flat_atk' });
  for (let i = 0; i < 4; ++i) createGemItem(p, { rarity: 'epic', affixId: 'flat_atk' });
  assert.ok(apply(p, option(p, g.id, 'gun_pierce')).ok);
  assert.equal(autoSynthesizeAllGems(p).ok, false);
  const locked = structuredClone(p);
  assert.equal(washGem(p, g.id, { previewOnly: true }).reason, 'gemLocked');
  assert.equal(washGem(p, g.id).reason, 'gemLocked');
  assert.deepEqual(p, locked);
  const before = computeMetaStats(p).gunPierceBonus;
  assert.ok(equipGem(p, g.bucket, 0, g.id).ok);
  assert.ok(computeMetaStats(p).gunPierceBonus > before);
  assert.ok(toggleGemLock(p, g.id).ok);
  assert.equal(g.locked, false);
  assert.equal(autoSynthesizeAllGems(p).ok, false);
});
