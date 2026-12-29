import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile } from '../src/state.js';
import {
  GEM_AFFIX_IDS, GEM_AFFIXES, GEM_IMPORT_PAGE_LIMIT, createEmptyGemPageSockets,
  getGemAffixValue, getGemBucketForAffix, getGemWashCost,
} from '../src/data/meta-catalog.js';
import {
  createGemItem, equipGem, unequipGem, toggleGemLock, getGemWashPreview, washGem, resolveGemWash,
  getTargetWashOptions, applyTargetWash, getDoctrineRewardSources, previewGemFit, applyGemFit, restoreGemFit,
} from '../src/systems/progression.js';
import { validateProfile } from '../src/storage.js';
import { encodeSyncToken, decodeSyncToken } from '../src/account.js';

function kit() {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.campaign.highestCleared = p.campaign.selectedStage = 260;
  for (const x of Object.values(p.doctrines.routes)) x.stages = [201, 202, 203];
  for (const key of Object.keys(p.currencies)) p.currencies[key] = 1e6;
  p.currency = p.currencies.coins;
  while (p.gems.pages.length < GEM_IMPORT_PAGE_LIMIT) {
    p.gems.pages.push({ id: 'page_' + (p.gems.pages.length + 1), name: '', sockets: createEmptyGemPageSockets() });
  }
  return p;
}

const add = (p, affixId, rarity = 'supreme', slot) => createGemItem(p, { affixId, rarity, slot });
const query = (p, affixId, keepIds = []) => getDoctrineRewardSources(p, { affixId, minRarity: 'supreme', keepIds }).wash.offer;
const craft = (p, expected, keepIds) => applyTargetWash(p, { gemId: expected.gemId, affixId: expected.affixId, expected, keepIds });

test('all ordinary wash weights, values and costs match actual choices for all legal grades and buckets without consuming a preview', () => {
  let checked = 0, singleton = 0;
  for (const rarity of ['epic', 'legendary', 'mythic', 'supreme']) {
    for (const id of GEM_AFFIX_IDS.filter(a => getGemAffixValue(a, rarity) != null)) {
      const p = kit();
      const g = add(p, id, rarity);
      const before = structuredClone(p);
      const q = getGemWashPreview(p, g.id);
      assert.deepEqual(p, before);
      const pool = GEM_AFFIX_IDS.filter(a => a !== id && getGemBucketForAffix(a) === g.bucket && getGemAffixValue(a, rarity) != null);
      if (!pool.length) {
        assert.equal(q.reason, 'noAlternativeAffix');
        assert.equal(washGem(p, g.id, { previewOnly: true }).reason, 'noAlternativeAffix');
        assert.deepEqual(p, before);
        ++singleton;
        continue;
      }
      assert.ok(q.ok && q.affordable && q.lastCopy);
      assert.equal(q.cost, getGemWashCost(rarity));
      assert.deepEqual(q.options.map(x => x.affixId), pool);
      const total = pool.reduce((sum, a) => sum + (GEM_AFFIXES[a].weight ?? 1), 0);
      let cursor = 0;
      for (const row of q.options) {
        const weight = GEM_AFFIXES[row.affixId].weight ?? 1;
        assert.equal(row.probability, weight / total);
        assert.equal(row.value, getGemAffixValue(row.affixId, rarity));
        const draft = structuredClone(p);
        const receipt = washGem(draft, g.id, { expected: q, previewOnly: true, rng: () => cursor + row.probability / 2 });
        assert.equal(receipt.newAffixId, row.affixId);
        assert.equal(draft.currencies.washSolvent, q.available - q.cost);
        assert.equal(draft.gems.bag[0].affixId, id);
        assert.equal(resolveGemWash(draft, g.id, true).newAffixId, row.affixId);
        assert.equal(draft.gems.bag[0].value, row.value);
        cursor += row.probability;
        ++checked;
      }
      assert.ok(Math.abs(1 - cursor) < 1e-12);
    }
  }
  assert.ok(checked > 800 && singleton >= 1);
});

test('ordinary wash quotes show every preset and legacy exclusions, and changed pages invalidate the payment', () => {
  const p = kit();
  const base = add(p, 'skill_cdr', 'supreme', 'helmet');
  const blocked = add(p, 'opening_draft', 'supreme', 'helmet');
  assert.ok(equipGem(p, 'helmet', 0, base.id).ok);
  assert.ok(equipGem(p, 'helmet', 1, blocked.id).ok);
  const q = getGemWashPreview(p, base.id);
  assert.deepEqual(q.pages, [0]);
  assert.equal(q.legacySlot, 'helmet');
  assert.ok(q.options.every(x => x.affixId !== 'opening_draft' && GEM_AFFIXES[x.affixId].eligibleSlots.includes('helmet')));
  assert.equal(getTargetWashOptions(p, base.id).reason, 'gemEquipped');
  assert.ok(equipGem(p, 'glyph', 0, base.id, 7).ok);
  const before = structuredClone(p);
  assert.equal(washGem(p, base.id, { expected: q, previewOnly: true }).reason, 'staleWash');
  assert.deepEqual(p, before);
  const q8 = getGemWashPreview(p, base.id);
  assert.deepEqual(q8.pages, [0, 7]);
  assert.ok(washGem(p, base.id, { expected: q8, previewOnly: true, rng: () => .2 }).ok);
  const pending = structuredClone(base.pendingWash);
  assert.ok(validateProfile(p).ok);
  const loaded = validateProfile(decodeSyncToken(encodeSyncToken(null, p)).profile).value;
  assert.deepEqual(loaded.gems.bag[0].pendingWash, pending);
  assert.equal(loaded.gems.pages[7].sockets.glyph[0], base.id);
  assert.ok(resolveGemWash(loaded, base.id, true, { expected: pending }).ok);
  assert.equal(getTargetWashOptions(loaded, base.id).reason, 'gemEquipped');
  assert.ok(validateProfile(loaded).ok);
  assert.ok(unequipGem(loaded, 'helmet', 0).ok);
  assert.deepEqual(getGemWashPreview(loaded, base.id).pages, [7]);
  assert.equal(getTargetWashOptions(loaded, base.id).reason, 'gemEquipped');
});

test('duplicate requests never spend twice or discard a changed or protected paid result', () => {
  const p = kit();
  const source = add(p, 'skill_cdr');
  const id = source.id;
  const expected = getGemWashPreview(p, id);
  const request = { expected, previewOnly: true, rng: () => 0 };
  assert.equal(washGem(p, id, request).newAffixId, 'opening_draft');
  const pending = structuredClone(source.pendingWash);
  let before = structuredClone(p);
  assert.equal(washGem(p, id, request).reason, 'pendingWash');
  assert.equal(getTargetWashOptions(p, id).reason, 'pendingWash');
  assert.equal(resolveGemWash(p, id, true, { keepIds: [id] }).reason, 'gemProtected');
  assert.deepEqual(p, before);
  assert.ok(toggleGemLock(p, id).locked);
  before = structuredClone(p);
  assert.equal(resolveGemWash(p, id, true).reason, 'gemLocked');
  assert.deepEqual(p, before);
  assert.ok(resolveGemWash(p, id, false, { keepIds: [id], expected: pending }).ok);
  assert.equal(resolveGemWash(p, id, true).reason, 'noPendingWash');
  assert.equal(toggleGemLock(p, id).locked, false);
  assert.equal(washGem(p, id, request).reason, 'staleWash');
  const newer = getGemWashPreview(p, id);
  assert.ok(washGem(p, id, { ...request, expected: newer, rng: () => .99 }).ok);
  before = structuredClone(p);
  assert.equal(resolveGemWash(p, id, false, { expected: pending }).reason, 'staleWash');
  assert.deepEqual(p, before);
  assert.equal(p.currencies.washSolvent, expected.available - 2 * expected.cost);
});

test('safe target donor favors same-grade duplicates, counts higher copies, and refuses a changed last-copy risk', () => {
  const p = kit();
  const single = add(p, 'gun_volley');
  const twin = add(p, 'hit_max_hp');
  const backup = add(p, 'hit_max_hp');
  const low = add(p, 'gun_volley', 'mythic');
  assert.ok(equipGem(p, 'quint', 0, backup.id, 7).ok);
  const offer = query(p, 'thermo_pct_burn');
  assert.equal(offer.gemId, twin.id);
  assert.equal(offer.ownedAtTier, 2);
  assert.equal(offer.remainingAtTier, 1);
  assert.equal(offer.lastCopy, false);
  assert.equal(getGemWashPreview(p, low.id).remainingAtTier, 1);
  const last = query(p, 'thermo_pct_burn', [twin.id]);
  assert.equal(last.gemId, single.id);
  assert.equal(last.ownedAtTier, 1);
  assert.equal(last.lastCopy, true);
  assert.equal(query(p, 'thermo_pct_burn', [twin.id, single.id]), null);
  let before = structuredClone(p);
  assert.equal(craft(p, offer, [twin.id]).reason, 'gemProtected');
  assert.deepEqual(p, before);
  assert.ok(washGem(p, backup.id, { previewOnly: true, rng: () => 0 }).ok);
  assert.equal(getGemWashPreview(p, twin.id).pendingAtTier, 1);
  assert.equal(query(p, 'thermo_pct_burn').gemId, single.id);
  assert.ok(resolveGemWash(p, backup.id, true).ok);
  before = structuredClone(p);
  assert.equal(craft(p, offer).reason, 'staleWash');
  assert.deepEqual(p, before);
});

test('unavailable, malformed or stale wash quotes never draw or debit the wallet', () => {
  const p = kit();
  const g = add(p, 'skill_cdr');
  const expected = getGemWashPreview(p, g.id);
  const target = query(p, 'opening_draft');
  const original = structuredClone(p);
  for (const keepIds of [null, {}, false, [g.id, g.id], ['missing'], [false]]) {
    assert.equal(getGemWashPreview(p, g.id, { keepIds }).reason, 'invalidKeepIds');
    assert.equal(craft(p, target, keepIds).reason, 'invalidKeepIds');
    assert.equal(getDoctrineRewardSources(p, { affixId: 'opening_draft', keepIds }).reason, 'invalidKeepIds');
  }
  for (const changed of [null, {}, { ...expected, cost: 0 }, { ...expected, options: expected.options.slice(1) }]) {
    assert.equal(washGem(p, g.id, { expected: changed, previewOnly: true }).reason, 'staleWash');
  }
  assert.deepEqual(p, original);
  for (const amount of [0, 7, -1, NaN, Infinity, 0.5]) {
    p.currencies.washSolvent = amount;
    const before = structuredClone(p);
    const q = getGemWashPreview(p, g.id);
    assert.equal(q.reason, amount === 0 || amount === 7 ? 'insufficientWashSolvent' : 'invalidProfile');
    assert.equal(washGem(p, g.id, { expected, previewOnly: true }).ok, false);
    assert.deepEqual(p, before);
  }
});

test('protected originals stay intact throughout a real automatic page fit and undo', () => {
  const p = kit();
  const g = add(p, 'crit_rate', 'epic');
  assert.ok(equipGem(p, 'mark', 0, g.id).ok);
  for (let i = 0; i < 5; ++i) add(p, 'crit_rate');
  const result = applyGemFit(p, { expected: previewGemFit(p) });
  assert.ok(result.ok);
  const keepIds = result.undo.changes.map(x => x.from).filter(Boolean);
  assert.deepEqual(keepIds, [g.id]);
  const before = structuredClone(p);
  const target = getTargetWashOptions(p, g.id).options[0];
  const quote = getGemWashPreview(p, g.id);
  assert.ok(quote.ok && target.unlocked);
  assert.equal(washGem(p, g.id, { expected: quote, previewOnly: true, keepIds }).reason, 'gemProtected');
  assert.equal(craft(p, target, keepIds).reason, 'gemProtected');
  assert.deepEqual(p, before);
  assert.ok(restoreGemFit(p, result).ok);
  assert.equal(p.gems.pages[0].sockets.mark[0], g.id);
});
