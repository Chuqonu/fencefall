import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile } from '../src/engine.js';
import { DOCTRINE_IDS, configureDoctrine } from '../src/systems/doctrines.js';
import { RARITIES, createSeededRng } from '../src/shared.js';
import { validateProfile } from '../src/storage.js';
import {
  GEM_BAG_LIMIT, createGemItem, equipGem, unequipGem, washGem, toggleGemLock,
  computeMetaStats, computeGemPageStats, getActionableBadges, setActiveGemPage, autoFillGemPage, autoEquipBest,
  autoSynthesizeAllGems, previewGemFit, applyGemFit, restoreGemFit, previewGemSynthesis, applyGemSynthesis,
} from '../src/systems/progression.js';

function owner() {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.commander.level = 120;
  p.campaign.highestCleared = 200;
  p.currencies.washSolvent = 100;
  return p;
}

function stone(p, affixId, rarity = 'supreme') {
  const g = createGemItem(p, { affixId, rarity });
  assert.equal(g.affixId, affixId);
  return g;
}

const portable = data => JSON.parse(JSON.stringify(data));
const page = (p, i = p.gems.activePageIndex) => p.gems.pages[i].sockets;
function wear(p, gem, index, pageIndex = p.gems.activePageIndex) {
  assert.ok(equipGem(p, gem.bucket, index, gem.id, pageIndex).ok);
}

test('empty and invalid gem requests are no-ops and existing page bindings remain intact', () => {
  const p = owner();
  const snapshot = structuredClone(p);
  assert.equal(previewGemFit(p).reason, 'emptyGems');
  assert.equal(previewGemSynthesis(p).reason, 'emptyGems');
  assert.equal(autoFillGemPage(p).reason, 'already_optimal');
  for (const pageIndex of [null, -1, 3, true, '1', NaN]) {
    assert.equal(previewGemFit(p, { pageIndex }).reason, 'invalidPage');
    assert.equal(applyGemFit(p, { pageIndex }).reason, 'invalidPage');
  }
  for (const bucket of ['helmet', 'constructor', 'fake', 1]) {
    assert.equal(previewGemSynthesis(p, { bucket }).reason, 'invalidBucket');
  }
  assert.equal(previewGemFit(p, { fillOnly: 'yes' }).reason, 'invalidPage');
  assert.equal(previewGemSynthesis(p, { protectPlans: 1 }).reason, 'invalid_items');
  assert.equal(getActionableBadges(p).armoryGems, 0);
  assert.deepEqual(p, snapshot);
});

test('five opening gems become three plus two useful alternatives, without an extra opening or a ghost badge', () => {
  const p = owner();
  assert.ok(configureDoctrine(p, { id: 'breach', page: 1 }).ok);
  for (let i = 0; i < 5; i++) wear(p, stone(p, 'opening_draft'), i);
  for (let i = 0; i < 2; i++) stone(p, 'skill_cdr', 'epic');
  const snapshot = structuredClone(p);
  const q = previewGemFit(p);
  assert.ok(q.ok);
  assert.equal(q.capped.length, 2);
  assert.equal(q.remaining.length, 0);
  assert.equal(q.before.openingExtraDrafts, 3);
  assert.equal(q.after.openingExtraDrafts, 3);
  assert.ok(q.after.cdr > q.before.cdr);
  assert.equal(q.gemsChanged, 2);
  assert.equal(q.powerGain, q.after.combatPower - q.before.combatPower);
  assert.equal(previewGemFit(p, { fillOnly: true }).reason, 'already_optimal');
  assert.ok(getActionableBadges(p).gemBuckets.glyph > 0);
  assert.deepEqual(p, snapshot);
  const applied = applyGemFit(p, { pageIndex: 1, expected: portable(q) });
  assert.ok(applied.ok);
  assert.deepEqual(computeMetaStats(p), q.after);
  assert.equal(getActionableBadges(p).gemBuckets.glyph, 0);
  assert.equal(autoFillGemPage(p).reason, 'already_optimal');
  const saved = validateProfile(p);
  assert.ok(saved.ok);
  assert.ok(restoreGemFit(saved.value, { undo: portable(applied.undo) }).ok);
  assert.deepEqual(saved.value, snapshot);
  assert.equal(restoreGemFit(saved.value, applied).reason, 'staleGems');
});

test('resistance and maximal path effects cannot occupy additional slots with zero marginal value', () => {
  const p = owner();
  for (let i = 0; i < 5; i++) {
    wear(p, stone(p, 'ignore_resist'), i);
    wear(p, stone(p, 'arc_path_paralyze'), i);
  }
  for (const name of ['wall_immunity', 'kill_heal', 'wave_heal', 'teleport',
    'gun_pierce', 'all_pierce', 'crit_rate', 'crit_dmg']) stone(p, name, 'legendary');
  const q = previewGemFit(p);
  assert.equal(q.capped.filter((g) => g.affixId === 'ignore_resist').length, 3);
  assert.equal(q.capped.filter((g) => g.affixId === 'arc_path_paralyze').length, 4);
  assert.equal(q.remaining.length, 0);
  assert.ok(q.after.critChance > q.before.critChance);
  assert.equal(q.after.specialGems.arcPathParalyzeAtk, q.before.specialGems.arcPathParalyzeAtk);
  assert.ok(autoFillGemPage(p).ok);
  assert.deepEqual(computeMetaStats(p), q.after);
  assert.equal(previewGemFit(p).gemsChanged, 0);
});

test('fill-only avoids displacing manual choices and either fit mode protects locks and unresolved washes', () => {
  const p = owner();
  const manual = stone(p, 'crit_rate', 'common');
  const locked = stone(p, 'crit_rate', 'common');
  const pending = stone(p, 'gun_pierce', 'epic');
  const held = stone(p, 'gun_pierce');
  const pendingSpare = stone(p, 'all_pierce');
  wear(p, manual, 0);
  wear(p, locked, 1);
  wear(p, pending, 2);
  wear(p, pending, 4, 1);
  for (const g of [locked, held]) assert.ok(toggleGemLock(p, g.id).ok);
  for (const g of [pending, pendingSpare]) {
    assert.ok(washGem(p, g.id, { previewOnly: true, rng: () => 0.1 }).ok);
  }
  for (let i = 0; i < 5; i++) stone(p, 'all_pierce', 'legendary');
  const original = structuredClone(p);
  const q = previewGemFit(p, { fillOnly: true });
  assert.equal(q.blocked.length, 2);
  assert.ok(q.changes.every((c) => c.from === null && ![held.id, pendingSpare.id].includes(c.to)));
  const result = applyGemFit(p, { fillOnly: true, expected: q });
  assert.equal(result.gemsChanged, 2);
  assert.deepEqual(page(p).mark.slice(0, 3), [manual.id, locked.id, pending.id]);
  assert.deepEqual(page(p, 1), page(original, 1));
  assert.ok(restoreGemFit(p, result).ok);
  assert.deepEqual(p, original);
  const full = previewGemFit(p);
  assert.equal(full.gemsChanged, 3);
  assert.ok(applyGemFit(p, { expected: full }).ok);
  assert.deepEqual(page(p).mark.slice(1, 3), [locked.id, pending.id]);
  assert.ok(!page(p).mark.includes(held.id));
  assert.ok(!page(p).mark.includes(pendingSpare.id));
  assert.deepEqual(p.gems.bag, original.gems.bag);
  assert.ok(validateProfile(p).ok);
});

test('same-tier identical copies never churn and inactive-page changes do not mutate the current page', () => {
  const p = owner();
  const stones = Array.from({ length: 12 }, () => stone(p, 'crit_rate'));
  for (let i = 0; i < 5; ++i) wear(p, stones[11 - i], i);
  assert.ok(configureDoctrine(p, { id: 'arc', page: 1 }).ok);
  assert.ok(configureDoctrine(p, { id: 'breach', page: 0 }).ok);
  assert.equal(previewGemFit(p).reason, 'already_optimal');
  const initial = structuredClone(p);
  const q = previewGemFit(p, { pageIndex: 1 });
  assert.equal(q.routeId, 'arc');
  assert.equal(q.gemsChanged, 5);
  const res = applyGemFit(p, { pageIndex: 1, expected: q });
  assert.ok(res.ok);
  assert.deepEqual(page(p), page(initial));
  assert.deepEqual(computeMetaStats(p), computeMetaStats(initial));
  assert.equal(p.doctrines.active, 'breach');
  assert.ok(restoreGemFit(p, res).ok);
  assert.deepEqual(p, initial);
});

test('fit confirmation and undo reject changed pages or lock status before writing any socket', () => {
  const p = owner();
  for (let i = 0; i < 5; i++) stone(p, 'gun_pierce');
  const old = structuredClone(p);
  const q = previewGemFit(p);
  const altered = portable(q);
  altered.changes[0].to = 'absent';
  assert.equal(applyGemFit(p, { expected: altered }).reason, 'staleGems');
  assert.equal(applyGemFit(p, {}).reason, 'staleGems');
  assert.deepEqual(p, old);
  const res = applyGemFit(p, { expected: q });
  assert.ok(res.ok);
  for (const change of [
    (profile) => toggleGemLock(profile, q.changes[0].to),
    (profile) => setActiveGemPage(profile, 1),
    (profile) => unequipGem(profile, 'mark', 0),
    (profile) => configureDoctrine(profile, { id: 'guard' }),
  ]) {
    const current = structuredClone(p);
    change(current);
    const before = structuredClone(current);
    assert.equal(restoreGemFit(current, res).reason, 'staleGems');
    assert.deepEqual(current, before);
  }
});

test('cascading synthesis shows exact input and surviving output counts without rolling any preview affix', () => {
  const p = owner();
  for (let i = 0; i < 25; i++) stone(p, 'crit_rate', 'common');
  const original = structuredClone(p);
  const options = { protectPlans: false };
  const q = previewGemSynthesis(p, options);
  assert.ok(q.ok);
  assert.equal(q.count, 6);
  assert.equal(q.consumedCount, 25);
  assert.equal(q.retainedCount, 1);
  assert.equal(q.byRarity.common.consumed, 25);
  assert.equal(q.byRarity.fine.retained, 0);
  assert.equal(q.byRarity.rare.retained, 1);
  assert.ok(!Object.hasOwn(q, 'created'));
  assert.deepEqual(previewGemSynthesis(p, options), q);
  assert.deepEqual(p, original);
  const copy = structuredClone(p);
  assert.ok(autoSynthesizeAllGems(copy).ok);
  const result = applyGemSynthesis(p, { ...options, expected: portable(q) });
  assert.equal(result.created.length, 1);
  assert.equal(result.created[0].rarity, 'rare');
  assert.deepEqual(p.gems, copy.gems);
  assert.equal(p.metaRng, copy.metaRng);
  const done = structuredClone(p);
  assert.ok(!applyGemSynthesis(p, { ...options, expected: q }).ok);
  assert.deepEqual(p, done);
});

test('recommended spare stones survive default synthesis and can be explicitly released', () => {
  const p = owner();
  for (let i = 0; i < 5; i++) stone(p, 'crit_rate', 'common');
  const safe = previewGemSynthesis(p);
  assert.equal(safe.reason, 'insufficientGems');
  assert.equal(safe.protected.plans, 5);
  const all = previewGemSynthesis(p, { protectPlans: false });
  assert.equal(all.count, 1);
  const before = structuredClone(p);
  assert.equal(applyGemSynthesis(p, { protectPlans: false, expected: safe }).reason, 'staleGems');
  assert.deepEqual(p, before);
  assert.ok(applyGemSynthesis(p, { protectPlans: false, expected: all }).ok);
  assert.ok(validateProfile(p).ok);
});

test('confirmed synthesis can never use an active, inactive, legacy, locked, pending or manually preserved stone', () => {
  const p = owner();
  const fixed = Array.from({ length: 4 }, () => stone(p, 'crit_rate', 'common'));
  wear(p, fixed[0], 0);
  wear(p, fixed[1], 0, 1);
  p.gems.sockets[fixed[2].slot][0] = fixed[2].id;
  fixed[3].locked = true;
  const pending = stone(p, 'crit_rate', 'epic');
  assert.ok(washGem(p, pending.id, { previewOnly: true, rng: () => 0.2 }).ok);
  const supreme = stone(p, 'crit_rate');
  const keep = stone(p, 'crit_rate', 'common');
  const ingredients = Array.from({ length: 5 }, () => stone(p, 'crit_rate', 'common'));
  for (let i = 0; i < 5; i++) stone(p, 'skill_cdr', 'common');
  const options = { bucket: 'mark', protectPlans: false, keepIds: [keep.id] };
  const q = previewGemSynthesis(p, options);
  assert.deepEqual(q.protected, { equipped: 3, locked: 1, pending: 1, keep: 1, plans: 0, supreme: 1 });
  assert.equal(q.protectedCount, 7);
  assert.equal(q.count, 1);
  assert.deepEqual(q.consumedIds, ingredients.map((g) => g.id));
  assert.ok(applyGemSynthesis(p, { ...options, expected: q }).ok);
  for (const g of [...fixed, pending, supreme, keep]) assert.ok(p.gems.bag.includes(g));
  assert.equal(p.gems.bag.filter((g) => g.affixId === 'skill_cdr').length, 5);
  assert.ok(validateProfile(p).ok);
});

test('menu hints, prices and actual fit converge after reloading many mixed inventories', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const p = owner();
    const f = createSeededRng(seed);
    p.metaRng = seed + 100;
    assert.ok(configureDoctrine(p, { id: DOCTRINE_IDS[seed % 3], page: seed % 3 }).ok);
    for (let i = 0; i < 70; i++) {
      if (i === 30) autoFillGemPage(p);
      const gem = createGemItem(p, { rarity: RARITIES[Math.floor(f() * RARITIES.length)] });
      if (f() < 0.2) gem.locked = true;
    }
    const prior = structuredClone(p);
    const q = previewGemFit(p);
    if (q.ok) {
      const res = applyGemFit(p, { expected: q });
      assert.ok(res.ok);
      assert.equal(previewGemFit(p).reason, 'already_optimal');
      assert.deepEqual(q.after, computeMetaStats(p));
      assert.ok(restoreGemFit(p, res).ok);
      assert.deepEqual(p, prior);
    }
    const old = previewGemSynthesis(p, { protectPlans: false });
    if (old.ok) {
      toggleGemLock(p, old.consumedIds[0]);
      const snapshot = structuredClone(p);
      assert.ok(!applyGemSynthesis(p, { protectPlans: false, expected: old }).ok);
      assert.deepEqual(p, snapshot);
    }
  }
});

test('legacy quick equip cannot remove a locked stone or place an unresolved spare', () => {
  const p = owner();
  const manual = stone(p, 'crit_rate', 'common');
  const replacement = stone(p, 'crit_rate');
  const pending = stone(p, 'gun_pierce', 'legendary');
  assert.ok(equipGem(p, manual.slot, 0, manual.id).ok);
  manual.locked = true;
  assert.ok(washGem(p, pending.id, { previewOnly: true, rng: () => 0.2 }).ok);
  autoEquipBest(p);
  const legacy = Object.values(p.gems.sockets).flat();
  assert.ok(legacy.includes(manual.id));
  assert.ok(!legacy.includes(replacement.id));
  assert.ok(!legacy.includes(pending.id));
  assert.ok(page(p).mark.includes(manual.id));
  assert.ok(!page(p).mark.includes(pending.id));
});

test('synthesis at full capacity uses only confirmed inputs, keeps the rest and cannot overflow into coins', () => {
  const p = owner();
  for (let i = 0; i < GEM_BAG_LIMIT; i++) {
    const item = createGemItem(p, { rarity: RARITIES[i % (RARITIES.length - 1)] });
    if (i % 37 === 0) item.locked = true;
    if (i % 256 === 255) autoFillGemPage(p);
  }
  const before = structuredClone(p);
  const q = previewGemSynthesis(p);
  assert.ok(q.ok && q.count > 1 && q.retainedCount < q.count);
  assert.equal(q.availableCount + q.protectedCount, GEM_BAG_LIMIT);
  assert.equal(q.consumedCount - q.retainedCount, q.count * 4);
  assert.deepEqual(p, before);
  const res = applyGemSynthesis(p, { expected: portable(q) });
  assert.ok(res.ok && res.created.length === q.retainedCount);
  assert.deepEqual(p.currencies, before.currencies);
  assert.equal(p.gems.bag.length, GEM_BAG_LIMIT - q.count * 4);
  const consumed = new Set(q.consumedIds);
  const surviving = new Set(p.gems.bag.map((gem) => gem.id));
  assert.equal(surviving.size, p.gems.bag.length);
  for (const gem of before.gems.bag) {
    assert.equal(surviving.has(gem.id), !consumed.has(gem.id));
    if (gem.locked) assert.ok(surviving.has(gem.id));
  }
  assert.ok(validateProfile(p).ok);
});

test('page totals show only the combat gain from capped stats, including inactive pages', () => {
  const p = owner();
  for (let i = 0; i < 5; ++i) {
    wear(p, stone(p, 'opening_draft'), i, 1);
    wear(p, stone(p, 'ignore_resist'), i, 1);
    wear(p, stone(p, 'arc_path_paralyze', i < 2 ? 'legendary' : 'supreme'), i, 1);
  }
  const original = structuredClone(p);
  const { totals } = computeGemPageStats(p, 1);
  assert.equal(totals.opening_draft.rawValue, 5);
  assert.equal(totals.opening_draft.value, 3);
  assert.equal(totals.ignore_resist.rawValue, 3.5);
  assert.equal(totals.ignore_resist.value, 1);
  assert.ok(Object.values(totals).every((total) => total.capped));
  assert.deepEqual(p, original);
  assert.ok(setActiveGemPage(p, 1).ok);
  const stats = computeMetaStats(p);
  assert.equal(totals.arc_path_paralyze.value, stats.specialGems.arcPathParalyzeAtk);
  assert.equal(totals.opening_draft.value, stats.openingExtraDrafts);
  assert.equal(totals.ignore_resist.value, stats.ignoreResistChance);
});

test('lower-rarity volley rolls cannot cannibalize their own opening damage in a quick fit', () => {
  const volley = (stats) => (1 + stats.gunVolleyBonus) * Math.max(0.2, 1 + stats.gunDmgPct + stats.elemDmg.physical);
  for (const [rarity, count] of [['rare', 1], ['epic', 2], ['legendary', 3]]) {
    const p = createProfile('zh', { nowMs: 1700000000000 });
    const items = Array.from({ length: 3 }, () => stone(p, 'gun_volley', rarity));
    const expected = previewGemFit(p);
    assert.equal(expected.gemsChanged, count);
    assert.ok(volley(expected.after) > volley(expected.before));
    const manual = structuredClone(p);
    for (let i = 0; i < items.length; i++) wear(manual, items[i], i);
    assert.ok(volley(expected.after) >= volley(computeMetaStats(manual)));
    assert.ok(applyGemFit(p, { expected }).ok);
    assert.equal(previewGemFit(p).reason, 'already_optimal');
    assert.equal(getActionableBadges(p).gemBuckets.quint, 0);
  }
});

test('loot, training and changes to untouched stones do not erase a safe undo', () => {
  const p = owner();
  const old = Array.from({ length: 5 }, () => stone(p, 'crit_rate', 'common'));
  old.forEach((g, i) => wear(p, g, i));
  const stable = stone(p, 'skill_cdr');
  wear(p, stable, 0);
  for (let i = 0; i < 5; ++i) stone(p, 'crit_rate', 'legendary');
  const action = applyGemFit(p, { expected: previewGemFit(p) });
  assert.ok(action.ok);
  const keepIds = action.undo.changes.map((c) => c.from).filter(Boolean);
  for (let i = 0; i < 5; ++i) stone(p, 'crit_rate', 'mythic');
  const options = { keepIds, protectPlans: false };
  const synthesis = previewGemSynthesis(p, options);
  assert.ok(applyGemSynthesis(p, { ...options, expected: synthesis }).ok);
  stone(p, 'crit_rate');
  p.skills.gun = 25;
  p.gear.slotLevels.helmet = 70;
  assert.ok(toggleGemLock(p, stable.id).ok);
  assert.ok(previewGemFit(p).ok);
  const before = computeMetaStats(p);
  const result = restoreGemFit(p, { undo: portable(action.undo) });
  assert.ok(result.ok);
  assert.deepEqual(page(p).mark, old.map((g) => g.id));
  assert.deepEqual(result.before, before);
  assert.deepEqual(result.after, computeMetaStats(p));
  assert.equal(result.powerGain, computeMetaStats(p).combatPower - before.combatPower);
  assert.ok(stable.locked);
  assert.ok(validateProfile(p).ok);
});

test('missing, washed, locked, pending, and misidentified replaced gems make undo stale', () => {
  const p = owner();
  const old = Array.from({ length: 5 }, () => stone(p, 'crit_rate', 'epic'));
  old.forEach((g, i) => wear(p, g, i));
  for (let i = 0; i < 5; ++i) stone(p, 'crit_rate');
  const result = applyGemFit(p, { expected: previewGemFit(p) });
  assert.ok(result.ok);
  for (const change of [
    (s) => { s.gems.bag.shift(); },
    (s) => { s.gems.bag[0].affixId = 'crit_dmg'; },
    (s) => { s.gems.bag[0].locked = true; },
    (s) => { s.gems.bag[0].pendingWash = { affixId: 'crit_dmg' }; },
    (s, undo) => { undo.changes[0].from = null; },
    (s, undo) => { undo.sockets.mark[0] = undo.sockets.mark[1]; },
    (s, undo) => { undo.changes.push(undo.changes[0]); },
  ]) {
    const sample = structuredClone(p);
    const undo = portable(result.undo);
    change(sample, undo);
    const before = structuredClone(sample);
    assert.equal(restoreGemFit(sample, { undo }).reason, 'staleGems');
    assert.deepEqual(sample, before);
  }
});
