import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile } from '../src/state.js';
import { GEM_AFFIX_IDS, RARITY_INDEX } from '../src/data/meta-catalog.js';
import { validateProfile } from '../src/storage.js';
import { configureDoctrine } from '../src/systems/doctrines.js';
import {
  createGemItem, equipGem, toggleGemLock, washGem, computeMetaStats,
  previewGemFit, applyGemFit, restoreGemFit, previewGemSynthesis, previewGemRecycle, applyGemRecycle,
  GEM_BAG_LIMIT, MAX_CURRENCY_AMOUNT,
} from '../src/systems/progression.js';

const raw = (q) => JSON.parse(JSON.stringify(q));
function profile() {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.commander.level = 150;
  p.campaign.highestCleared = 300;
  p.currencies.washSolvent = 99;
  return p;
}
function create(p, affixId = 'crit_rate', rarity = 'supreme') {
  const g = createGemItem(p, { affixId, rarity });
  assert.equal(g.affixId, affixId);
  assert.equal(g.rarity, rarity);
  assert.ok(!g.autoConverted);
  return g;
}
function plan(p, count = 10) {
  return Array.from({ length: count }, () => create(p));
}

test('no accidental or zero-selection recycle, no use of a changed quote, and no replayed credit', () => {
  const p = profile();
  assert.equal(previewGemRecycle(p).reason, 'emptyGems');
  const first = plan(p, 5);
  assert.equal(previewGemRecycle(p).reason, 'nothingToRecycle');
  const spare = create(p);
  const q = previewGemRecycle(p);
  assert.deepEqual(q.ids, [spare.id]);
  assert.equal(q.items.length, 1);
  assert.equal(q.protectedCount, 5);
  assert.equal(q.coins, 350);
  assert.equal(q.freeAfter - q.freeBefore, 1);
  const before = structuredClone(p);
  for (const confirmed of [false, null, 0, 1, 'yes', undefined]) {
    assert.equal(applyGemRecycle(p, { expected: q, confirmed }).reason, 'confirmRecycle');
  }
  const excluded = { excludeIds: [spare.id] };
  const none = previewGemRecycle(p, excluded);
  assert.equal(none.reason, 'nothingToRecycle');
  assert.equal(none.items[0].selected, false);
  assert.equal(none.coins, 0);
  assert.equal(none.count, 0);
  assert.ok(!applyGemRecycle(p, { ...excluded, expected: none, confirmed: true }).ok);
  const fake = raw(q);
  fake.ids[0] = first[0].id;
  fake.items[0].id = first[0].id;
  for (const expected of [undefined, null, fake, { ...q, coins: 10 }, { ...q, freeAfter: 1500 }]) {
    assert.equal(applyGemRecycle(p, { expected, confirmed: true }).reason, 'staleGems');
  }
  assert.deepEqual(p, before);
  assert.ok(applyGemRecycle(p, { expected: raw(q), confirmed: true }).ok);
  assert.deepEqual(p.gems.bag, first);
  assert.equal(p.currencies.coins, before.currencies.coins + 350);
  assert.equal(p.currency, p.currencies.coins);
  const saved = validateProfile(p).value;
  const original = structuredClone(saved);
  assert.ok(!applyGemRecycle(saved, { expected: q, confirmed: true }).ok);
  assert.deepEqual(saved, original);
});

test('a single-affix full supreme bag has a release path, including zero-credit confirmation at the cap', () => {
  const p = profile();
  const all = plan(p, GEM_BAG_LIMIT);
  p.currency = p.currencies.coins = MAX_CURRENCY_AMOUNT;
  assert.equal(previewGemSynthesis(p).reason, 'insufficientGems');
  const initial = previewGemRecycle(p);
  assert.equal(initial.count, GEM_BAG_LIMIT - 5);
  assert.equal(initial.lostCoins, (GEM_BAG_LIMIT - 5) * 350);
  assert.equal(initial.freeBefore, 0);
  const retain = { excludeIds: initial.ids.slice(2) };
  const q = previewGemRecycle(p, retain);
  assert.equal(q.count, 2);
  assert.equal(q.coins, 0);
  assert.equal(q.baseCoins, 700);
  assert.equal(q.lostCoins, 700);
  assert.equal(q.freeAfter, 2);
  assert.equal(q.capped, true);
  const before = structuredClone(p);
  const opts = { ...retain, expected: raw(q), confirmed: true };
  assert.equal(applyGemRecycle(p, opts).reason, 'recycleCapped');
  assert.equal(applyGemRecycle(p, { ...opts, allowLoss: 'true' }).reason, 'recycleCapped');
  assert.deepEqual(p, before);
  assert.ok(applyGemRecycle(p, { ...opts, allowLoss: true }).ok);
  assert.equal(p.currencies.coins, MAX_CURRENCY_AMOUNT);
  assert.deepEqual(p.gems.bag, all.filter((gem) => !q.ids.includes(gem.id)));
  assert.ok(validateProfile(p).ok);
  create(p, 'opening_draft');
  create(p, 'gun_volley');
  assert.equal(p.gems.bag.length, GEM_BAG_LIMIT);
});

test('all 36 affixes preserve at least five highest usable copies even when weaker ones arrived first', () => {
  const p = profile();
  for (let i = 0; i < 14; ++i) create(p, 'crit_rate', 'common');
  for (let i = 0; i < 11; ++i) create(p, 'gun_pierce', 'rare');
  for (let i = 0; p.gems.bag.length < GEM_BAG_LIMIT; ++i) create(p, GEM_AFFIX_IDS[i % GEM_AFFIX_IDS.length]);
  const before = structuredClone(p);
  const q = previewGemRecycle(p);
  assert.ok(q.ok);
  assert.equal(q.count + q.protectedCount, GEM_BAG_LIMIT);
  assert.equal(q.byRarity.common, 14);
  assert.equal(q.byRarity.rare, 11);
  for (let i = 1; i < q.items.length; ++i) {
    assert.ok(RARITY_INDEX[q.items[i - 1].rarity] <= RARITY_INDEX[q.items[i].rarity]);
  }
  assert.equal(q.baseCoins, 14 * 50 + 11 * 150 + q.byRarity.supreme * 350);
  assert.equal(q.coins, q.baseCoins);
  assert.deepEqual(p, before);
  const reserved = new Set();
  for (const id of ['breach', 'arc', 'guard']) {
    const sample = structuredClone(p);
    assert.ok(configureDoctrine(sample, { id }).ok);
    for (const { to } of previewGemFit(sample).changes) reserved.add(to);
  }
  assert.ok(applyGemRecycle(p, { expected: raw(q), confirmed: true }).ok);
  for (const affix of GEM_AFFIX_IDS) {
    assert.ok(p.gems.bag.filter((g) => g.affixId === affix && g.rarity === 'supreme').length >= 5);
  }
  assert.ok([...reserved].every((id) => p.gems.bag.some((g) => g.id === id)));
  assert.equal(p.metaRng, before.metaRng);
  assert.equal(p.gems.nextGemId, before.gems.nextGemId);
  assert.ok(validateProfile(p).ok);
});

test('pending, locked, undo, every page and old gear sockets are independent of the current page', () => {
  const p = profile();
  const fixed = Array.from({ length: 8 }, () => create(p, 'crit_rate', 'epic'));
  for (let page = 0; page < 3; ++page) {
    assert.ok(equipGem(p, 'mark', 0, fixed[page].id, page).ok);
  }
  p.gems.sockets[fixed[3].slot][0] = fixed[3].id;
  assert.ok(toggleGemLock(p, fixed[4].id).ok);
  assert.ok(washGem(p, fixed[5].id, { previewOnly: true, rng: () => 0.25 }).ok);
  plan(p, 8);
  const inactive = Array.from({ length: 9 }, () => create(p, 'skill_cdr'));
  const opts = { bucket: 'mark', keepIds: [fixed[6].id], excludeIds: [fixed[7].id] };
  const expected = previewGemRecycle(p, opts);
  assert.ok(expected.ok);
  assert.equal(expected.protected.equipped, 4);
  assert.equal(expected.protected.locked, 1);
  assert.equal(expected.protected.pending, 1);
  assert.equal(expected.protected.keep, 1);
  assert.equal(expected.items.find((row) => row.id === fixed[7].id).selected, false);
  const stats = computeMetaStats(p);
  const before = structuredClone(p);
  assert.ok(applyGemRecycle(p, { ...opts, expected: raw(expected), confirmed: true }).ok);
  assert.deepEqual(computeMetaStats(p), stats);
  assert.deepEqual(p.gems.pages, before.gems.pages);
  assert.deepEqual(p.gems.sockets, before.gems.sockets);
  for (const g of [...fixed, ...inactive]) assert.ok(p.gems.bag.includes(g));
  assert.ok(validateProfile(p).ok);
});

test('retired fit items stay available for undo after confirmed recycling', () => {
  const p = profile();
  const old = Array.from({ length: 5 }, () => create(p, 'crit_rate', 'common'));
  old.forEach((g, i) => assert.ok(equipGem(p, 'mark', i, g.id).ok));
  plan(p, 13);
  const expected = previewGemFit(p);
  const job = applyGemFit(p, { expected });
  assert.ok(job.ok);
  const keepIds = job.undo.changes.map((row) => row.from).filter(Boolean);
  const q = previewGemRecycle(p, { keepIds });
  assert.ok(q.ok);
  assert.equal(q.protected.keep, 5);
  assert.ok(applyGemRecycle(p, { keepIds, expected: q, confirmed: true }).ok);
  assert.ok(restoreGemFit(p, job).ok);
  assert.deepEqual(p.gems.pages[0].sockets.mark, old.map((g) => g.id));
});

test('a stale lock, altered candidate, changed wallet or new exclusion aborts the entire exchange', () => {
  const p = profile();
  plan(p, 12);
  p.currency = p.currencies.coins = MAX_CURRENCY_AMOUNT - 25;
  const expected = previewGemRecycle(p);
  assert.equal(expected.coins, 25);
  assert.equal(expected.lostCoins, expected.baseCoins - 25);
  const id = expected.ids[0];
  const req = { expected, confirmed: true, allowLoss: true };
  for (const change of [
    (s) => toggleGemLock(s, id),
    (s) => equipGem(s, 'mark', 0, id, 2),
    (s) => { s.currencies.coins -= 1; },
    (s) => { s.gems.bag.find((g) => g.id === id).rarity = 'fine'; },
  ]) {
    const sample = structuredClone(p);
    change(sample);
    const before = structuredClone(sample);
    assert.equal(applyGemRecycle(sample, req).reason, 'staleGems');
    assert.deepEqual(sample, before);
  }
  const before = structuredClone(p);
  assert.equal(applyGemRecycle(p, { ...req, excludeIds: [id] }).reason, 'staleGems');
  for (const ids of ['bad', [id, id], [null], ['unknown'], { id }]) {
    assert.equal(previewGemRecycle(p, { keepIds: ids }).reason, 'invalid_items');
    assert.equal(previewGemRecycle(p, { excludeIds: ids }).reason, 'invalid_items');
  }
  assert.equal(previewGemRecycle(p, { bucket: 'constructor' }).reason, 'invalidBucket');
  assert.deepEqual(p, before);
  assert.ok(applyGemRecycle(p, req).ok);
  assert.equal(p.currencies.coins, MAX_CURRENCY_AMOUNT);
});

test('corrupted inventory inputs never erase valid items', () => {
  const p = profile();
  plan(p, 12);
  for (const change of [
    (q) => { q.gems.bag[0] = null; },
    (q) => { q.gems.bag[1].id = q.gems.bag[0].id; },
    (q) => { q.gems.pages[2] = null; },
    (q) => { q.gems.pages[1].sockets.mark = []; },
    (q) => { q.gems.sockets.armor = {}; },
    (q) => { q.gems.bag[1].affixId = 'constructor'; },
    (q) => { q.currencies.coins = Infinity; },
  ]) {
    const sample = structuredClone(p);
    change(sample);
    const before = structuredClone(sample);
    assert.equal(previewGemRecycle(sample).reason, 'invalidProfile');
    assert.equal(applyGemRecycle(sample, { confirmed: true, expected: {} }).reason, 'invalidProfile');
    assert.deepEqual(sample, before);
  }
});

test('extended V14 presets retain active and hidden stones across recycling and synthesis', () => {
  const p = profile();
  for (let i = 3; i < 8; ++i) {
    p.gems.pages.push({ ...structuredClone(p.gems.pages[0]), id: 'page_' + (i + 1) });
  }
  const held = create(p, 'crit_rate', 'common');
  assert.ok(equipGem(p, 'mark', 0, held.id, 7).ok);
  for (let i = 0; i < 7; ++i) create(p, 'crit_rate', 'common');
  plan(p, 8);
  const archived = validateProfile(p).value;
  assert.equal(archived.gems.pages.length, 8);
  for (const activePageIndex of [0, 7]) {
    const current = structuredClone(archived);
    current.gems.activePageIndex = activePageIndex;
    const expected = previewGemRecycle(current);
    assert.ok(expected.ok && !expected.ids.includes(held.id));
    const synthesis = previewGemSynthesis(current, { protectPlans: false });
    assert.ok(synthesis.ok && !synthesis.consumedIds.includes(held.id));
    assert.ok(applyGemRecycle(current, { confirmed: true, expected }).ok);
    const stored = validateProfile(current);
    assert.ok(stored.ok);
    assert.equal(stored.value.gems.activePageIndex, activePageIndex);
    assert.equal(stored.value.gems.pages[7].sockets.mark[0], held.id);
    assert.ok(stored.value.gems.bag.some((gem) => gem.id === held.id));
  }
});
