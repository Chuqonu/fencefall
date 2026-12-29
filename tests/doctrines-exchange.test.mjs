import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun } from '../src/engine.js';
import { GEAR_SUB_AFFIXES, RARITY_INDEX } from '../src/data/meta-catalog.js';
import { configureDoctrine } from '../src/systems/doctrines.js';
import {
  MAX_CURRENCY_AMOUNT, createGearItem, getGearExchangeOptions, previewGearExchange, applyGearExchange,
  restoreGearExchange, computeMetaStats, getGearItemScore, equipGearItem, salvageGearItem,
  previewSalvageAllLowerGear, toggleGearLock, getGearExchangeInventory, pendingGearExchangeIds,
  autoEquipBestGear, previewAutoEquipGear, restoreAutoEquipGear, canRestoreDoctrineLoadout, createGemItem, equipGem,
  previewDoctrineLoadout, saveDoctrineLoadout, applyDoctrineLoadout, restoreDoctrineLoadout,
  previewImprint, applyImprint, restoreImprint, getImprintUndoIds, setActiveGemPage,
} from '../src/systems/progression.js';
import { validateProfile, exportSave, importSave } from '../src/storage.js';
import { rememberFit, pendingFitIds } from '../src/ui/loadouts.js';
import { compactTransferProfile } from '../src/account.js';

function kit(stage = 300, rarity = 'supreme') {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.campaign.highestCleared = p.campaign.selectedStage = stage;
  p.currency = 1e6;
  for (const key of Object.keys(p.currencies)) p.currencies[key] = 1e6;
  assert.ok(configureDoctrine(p, { id: 'breach' }).ok);
  function spare(start) {
    const item = createGearItem(p, { slot: 'helmet', rarity });
    item.subAffixes = GEAR_SUB_AFFIXES.slice(start, start + 3)
      .map(s => ({ id: s.id, stat: s.stat, value: s.values[RARITY_INDEX[rarity]] }));
    return item;
  }
  const left = spare(4), right = spare(0);
  return { p, left, right, selected: { itemId: left.id, donorId: right.id, index: 0, donorIndex: 0 } };
}

function exchange(p, selected) {
  const expected = previewGearExchange(p, selected);
  assert.ok(expected.ok);
  return applyGearExchange(p, { ...selected, expected });
}

test('a spare pair has exact on-wear stats and preserves every original roll without modifying the active build', () => {
  for (const rarity of ['mythic', 'supreme']) {
    const { p, left, right, selected } = kit(300, rarity);
    const old = structuredClone(p);
    const options = getGearExchangeOptions(p, left.id);
    assert.equal(options.count, 9);
    assert.equal(options.donors.length, 1);
    assert.ok(options.unlocked && options.affordable);
    assert.equal(options.routeId, 'breach');
    assert.ok(options.donors[0].choices.every(c => Math.abs(c.gain + c.donorGain) <= 1));
    const expected = previewGearExchange(p, selected);
    assert.ok(expected.ok && !expected.reason);
    assert.deepEqual(p, old);
    const all = [left, right].flatMap(x => x.subAffixes).map(a => JSON.stringify(a)).sort();
    const result = applyGearExchange(p, { ...selected, expected });
    assert.ok(result.ok && left.locked && right.locked);
    assert.deepEqual([left, right].flatMap(x => x.subAffixes).map(a => JSON.stringify(a)).sort(), all);
    assert.equal(p.metaRng, old.metaRng);
    assert.equal(p.gear.nextGearId, old.gear.nextGearId);
    assert.deepEqual(computeMetaStats(p), computeMetaStats(old));
    for (const [k, n] of Object.entries(expected.cost)) assert.equal(p.currencies[k], old.currencies[k] - n);
    assert.equal(p.currency, p.currencies.coins);
    const worn = structuredClone(p);
    for (const row of [expected.left, expected.right]) {
      assert.ok(equipGearItem(worn, row.item.itemId).ok);
      assert.deepEqual(row.after, computeMetaStats(worn));
      assert.equal(getGearItemScore(worn.gear.bag.find(g => g.id === row.item.itemId), 'breach'), row.nextScore);
      assert.equal(startRun({ profile: worn, stage: 300, seed: 11 }).metaStats.baseAtk, row.after.baseAtk);
    }
    assert.equal(salvageGearItem(p, left.id).ok, false);
    const disposal = new Set(previewSalvageAllLowerGear(p).salvagedIds || []);
    assert.ok(!disposal.has(left.id) && !disposal.has(right.id));
    assert.ok(validateProfile(p).ok);
    const imported = importSave(exportSave(p, null), { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    assert.ok(imported.ok);
    for (const copy of [imported.profile, validateProfile(compactTransferProfile(p)).value]) {
      assert.deepEqual(copy.gear, p.gear);
      assert.equal(restoreGearExchange(copy, result).reason, 'staleExchange');
    }
    assert.equal(applyGearExchange(p, { ...selected, expected }).reason, 'itemLocked');
    result.left.item.affixes[0].value = 99;
    result.cost.coins = MAX_CURRENCY_AMOUNT;
    const undone = restoreGearExchange(p, result);
    assert.ok(undone.ok);
    assert.deepEqual(undone.refunded, expected.cost);
    assert.deepEqual(p, old);
    assert.equal(restoreGearExchange(p, result).reason, 'staleExchange');
  }
});

test('already-equipped, assigned, native, imprinted, reserved, custom, repeated and mismatched affixes stay unchanged', () => {
  for (const [change, error] of [
    [({ p, right }) => equipGearItem(p, right.id), 'itemEquipped'],
    [({ p, left }) => toggleGearLock(p, left.id), 'itemLocked'],
    [({ left }) => { left.setId = 'vanguard_ballistics'; }, 'nativeGear'],
    [({ right }) => { right.imprint = { setId: 'vanguard_ballistics', index: 2 }; }, 'itemImprinted'],
    [({ p, left }) => { p.doctrines.routes.arc.gear = { ...p.gear.equipped, helmet: left.id }; }, 'itemSaved'],
    [({ selected, right }) => { selected.keepIds = [right.id]; }, 'itemProtected'],
    [({ selected }) => { selected.keepIds = ['absent']; }, 'invalid_items'],
    [({ right }) => { right.slot = 'boots'; }, 'exchangeMismatch'],
    [({ right }) => { right.rarity = 'legendary'; }, 'exchangeRarity'],
    [({ left, right }) => { right.subAffixes[1] = structuredClone(left.subAffixes[0]); }, 'duplicateAffix'],
    [({ right }) => { right.subAffixes[0].value = 0.98; }, 'nonstandardGear'],
    [({ right }) => { right.subAffixes.push(right.subAffixes[0]); }, 'nonstandardGear'],
    [({ selected }) => { selected.index = 1.5; }, 'invalidExchange'],
    [({ selected }) => { selected.donorIndex = 3; }, 'invalidExchange'],
    [({ selected }) => { selected.itemId = selected.donorId; }, 'invalidExchange'],
  ]) {
    const original = kit();
    const expected = previewGearExchange(original.p, original.selected);
    change(original);
    const { p, selected } = original;
    const before = structuredClone(p);
    assert.equal(previewGearExchange(p, selected).reason, error);
    assert.equal(applyGearExchange(p, { ...selected, expected }).reason, error);
    assert.deepEqual(p, before);
  }
});

test('exact unlock floors, short balances and stale transactions are non-consuming', () => {
  for (const [rarity, unlock, coins, stones, plans] of [['mythic', 240, 120000, 90, 360], ['supreme', 260, 350000, 180, 720]]) {
    const { p, selected } = kit(unlock - 1, rarity);
    const locked = previewGearExchange(p, selected);
    assert.ok(locked.ok && !locked.unlocked);
    assert.equal(locked.unlockStage, unlock);
    assert.equal(exchange(p, selected).reason, 'exchangeLocked');
    p.campaign.highestCleared = unlock;
    const expected = previewGearExchange(p, selected);
    assert.deepEqual(expected.cost, { coins, blueprints: plans, forgingStones: stones });
    assert.ok(expected.unlocked);
    assert.equal(applyGearExchange(p, { ...selected, expected: locked }).reason, 'staleExchange');
    for (const [key, amount] of Object.entries(expected.cost)) {
      const player = structuredClone(p);
      player.currencies[key] = amount - 1;
      player.currency = player.currencies.coins;
      const before = structuredClone(player);
      assert.equal(applyGearExchange(player, { ...selected, expected }).ok, false);
      assert.deepEqual(player, before);
    }
    for (const mutation of [q => { q.cost.coins = 0; }, q => { q.left.item.affixes = []; }, q => { q.index = 2; }]) {
      const quote = structuredClone(expected);
      mutation(quote);
      const before = structuredClone(p);
      assert.equal(applyGearExchange(p, { ...selected, expected: quote }).reason, 'staleExchange');
      assert.deepEqual(p, before);
    }
    assert.ok(configureDoctrine(p, { id: 'arc' }).ok);
    assert.equal(applyGearExchange(p, { ...selected, expected }).reason, 'staleExchange');
  }
});

test('an undo cannot refund changed parts, a replayed receipt, a completed run, an overflow or somebody else’s profile', () => {
  for (const mutate of [
    ({ result }) => { result.undo.serial += 1; },
    ({ p }) => { p.totalRuns++; },
    ({ p }) => { p.settledRuns.push('battle'); },
    ({ p }) => { p.currency = p.currencies.coins = MAX_CURRENCY_AMOUNT; },
    ({ p, right }) => { equipGearItem(p, right.id); },
    ({ p, left }) => { toggleGearLock(p, left.id); },
    ({ right }) => { right.subAffixes[1].value = .8; },
    ({ left, result }) => { result.keepIds = [left.id]; },
  ]) {
    const x = kit();
    x.result = exchange(x.p, x.selected);
    assert.ok(x.result.ok);
    mutate(x);
    const before = structuredClone(x.p);
    assert.equal(restoreGearExchange(x.p, x.result).ok, false);
    assert.deepEqual(x.p, before);
  }
  const { p, selected } = kit();
  const r = exchange(p, selected);
  assert.equal(restoreGearExchange(structuredClone(p), r).reason, 'staleExchange');
  assert.ok(restoreGearExchange(p, r).ok);
  const second = exchange(p, selected);
  assert.equal(restoreGearExchange(p, r).ok, false);
  assert.ok(restoreGearExchange(p, second).ok);
});

test('one scan matches every detailed menu and repeated offers are grouped by origin and wanted affix', () => {
  const { p, left, right } = kit();
  const extra = createGearItem(p, { slot: 'helmet', rarity: 'supreme' });
  const other = createGearItem(p, { slot: 'helmet', rarity: 'supreme' });
  other.subAffixes = structuredClone(left.subAffixes).reverse();
  extra.subAffixes = [0, 8, 9].map(i => {
    const mod = GEAR_SUB_AFFIXES[i];
    return { id: mod.id, stat: mod.stat, value: mod.values[RARITY_INDEX.supreme] };
  });
  const before = structuredClone(p);
  const inventory = getGearExchangeInventory(p);
  assert.equal(inventory.ready, 4);
  assert.equal(inventory.available, 4);
  const menu = getGearExchangeOptions(p, left.id);
  assert.equal(menu.donors.length, 2);
  assert.equal(menu.alternatives.length, 15);
  assert.equal(menu.count, 18);
  const wantGun = menu.alternatives.find(x => x.index === 0 && x.affixId === 'sub_gun_dmg');
  assert.equal(wantGun.donorCount, 2);
  assert.equal(wantGun.choice.donorId, extra.id);
  assert.equal(menu.blocked.duplicateAffix, 1);
  for (const entry of inventory.items) {
    const q = getGearExchangeOptions(p, entry.itemId);
    assert.equal(entry.donorCount, q.donors?.length ?? 0);
    assert.equal(entry.reason, q.reason);
    for (const donor of q.donors ?? []) {
      const selected = new Set();
      for (const choice of donor.choices) {
        const quote = previewGearExchange(p, choice);
        assert.ok(quote.ok);
        assert.equal(quote.left.nextScore - quote.left.score, choice.gain);
        assert.equal(quote.right.nextScore - quote.right.score, choice.donorGain);
        assert.equal(quote.left.after.combatPower - quote.current.combatPower, quote.left.vsWorn);
        const key = choice.index + ':' + choice.donorIndex;
        assert.ok(!selected.has(key));
        selected.add(key);
      }
    }
  }
  const reserve = { keepIds: [extra.id] };
  const revised = getGearExchangeOptions(p, left.id, reserve);
  assert.equal(revised.donors.length, 1);
  assert.equal(revised.donors[0].item.itemId, right.id);
  assert.equal(revised.blocked.itemProtected, 1);
  assert.deepEqual(p, before);
});

test('an auto-fit keeps its original through page changes, including a formerly empty slot', () => {
  for (const empty of [false, true]) {
    const { p, left, right } = kit();
    if (empty) p.gear.equipped.helmet = null;
    else assert.ok(equipGearItem(p, left.id).ok);
    const request = { slots: ['helmet'], mode: 'route' };
    const expected = previewAutoEquipGear(p, request);
    assert.equal(expected.replacements[0].to, right.id);
    const fitted = autoEquipBestGear(p, { ...request, expected });
    assert.ok(fitted.ok);
    rememberFit(p, fitted.undo);
    assert.ok(setActiveGemPage(p, 1).ok);
    const keepIds = pendingFitIds(p);
    assert.deepEqual(keepIds, empty ? [] : [left.id]);
    if (!empty) {
      assert.equal(getGearExchangeOptions(p, left.id, { keepIds }).reason, 'itemProtected');
      assert.equal(getGearExchangeInventory(p, { keepIds }).items.find(x => x.itemId === left.id).reason, 'itemProtected');
    }
    assert.ok(restoreAutoEquipGear(p, fitted).ok);
    assert.deepEqual(pendingFitIds(p), []);
    assert.equal(p.gear.equipped.helmet, empty ? null : left.id);
  }
});

test('a preset reserves its displaced parts exactly while the saved arrangement can still be restored', () => {
  for (const stale of [null, 'page', 'socket', 'branch', 'gear']) {
    const { p, left, right } = kit();
    const id = 'breach';
    assert.ok(configureDoctrine(p, { id, page: 0 }).ok);
    assert.ok(equipGearItem(p, right.id).ok);
    const save = previewDoctrineLoadout(p, { id });
    assert.ok(saveDoctrineLoadout(p, { id, expected: save }).ok);
    assert.ok(configureDoctrine(p, { id: 'arc', page: 1 }).ok);
    assert.ok(equipGearItem(p, left.id).ok);
    assert.equal(getGearExchangeOptions(p, right.id).reason, 'itemSaved');
    const expected = previewDoctrineLoadout(p, { id });
    const result = applyDoctrineLoadout(p, { id, expected });
    assert.ok(result.ok);
    rememberFit(p, result.undo);
    const keepIds = pendingFitIds(p);
    assert.deepEqual(keepIds, [left.id]);
    assert.equal(getGearExchangeOptions(p, left.id, { keepIds }).reason, 'itemProtected');
    assert.ok(canRestoreDoctrineLoadout(p, result));
    if (stale) {
      if (stale === 'page') assert.ok(setActiveGemPage(p, 2).ok);
      if (stale === 'branch') p.doctrines.routes.breach.picks[1] ^= 1;
      if (stale === 'gear') p.gear.slotLevels.helmet++;
      if (stale === 'socket') {
        const gem = createGemItem(p, { affixId: 'crit_rate', rarity: 'epic' });
        assert.ok(equipGem(p, 'mark', 0, gem.id).ok);
      }
      assert.equal(canRestoreDoctrineLoadout(p, result), false);
      assert.deepEqual(pendingFitIds(p), []);
      assert.equal(restoreDoctrineLoadout(p, result).reason, 'staleGear');
    } else {
      assert.ok(restoreDoctrineLoadout(p, result).ok);
      assert.equal(p.gear.equipped.helmet, left.id);
      assert.equal(p.gems.activePageIndex, 1);
      assert.equal(p.doctrines.active, 'arc');
    }
  }
});

test('a just-removed imprint reserves its spare and a confirmed exchange cannot be imprinted or salvaged', () => {
  const { p, left, right, selected } = kit();
  const itemIds = [left.id], setId = 'vanguard_ballistics';
  const mark = () => previewImprint(p, { itemIds, setId });
  const remove = () => {
    const expected = previewImprint(p, { itemIds, setId: null });
    return applyImprint(p, { itemIds, setId: null, expected });
  };
  assert.ok(applyImprint(p, { itemIds, setId, expected: mark() }).ok);
  const taken = remove();
  assert.ok(taken.ok && !left.imprint);
  const before = structuredClone(p);
  const keepIds = getImprintUndoIds(p, taken);
  assert.deepEqual(keepIds, [left.id]);
  assert.equal(getGearExchangeOptions(p, right.id, { keepIds }).blocked.itemProtected, 1);
  assert.equal(previewGearExchange(p, { ...selected, keepIds }).reason, 'itemProtected');
  assert.deepEqual(before, p);
  assert.ok(restoreImprint(p, taken).ok);
  assert.deepEqual(getImprintUndoIds(p, taken), []);
  assert.ok(remove().ok);
  const result = exchange(p, selected);
  assert.ok(result.ok);
  assert.equal(mark().reason, 'itemLocked');
  assert.deepEqual(pendingGearExchangeIds(p), [left.id, right.id]);
  for (const id of pendingGearExchangeIds(p)) assert.equal(salvageGearItem(p, id).reason, 'itemLocked');
  assert.ok(restoreGearExchange(p, result).ok);
  assert.deepEqual(pendingGearExchangeIds(p), []);
});

test('a second exchange supersedes the first refund and does not unlock its original pair', () => {
  const { p, left, right, selected } = kit();
  const spare = [left, right].map(item => {
    const part = createGearItem(p, { slot: 'boots', rarity: item.rarity });
    part.subAffixes = structuredClone(item.subAffixes);
    return part;
  });
  const first = exchange(p, selected);
  const second = exchange(p, { ...selected, itemId: spare[0].id, donorId: spare[1].id });
  assert.ok(first.ok && second.ok);
  assert.equal(restoreGearExchange(p, first).reason, 'staleExchange');
  assert.ok(restoreGearExchange(p, second).ok);
  assert.equal(restoreGearExchange(p, first).reason, 'staleExchange');
  assert.ok(left.locked && right.locked);
  assert.equal(p.currency, 1e6 - first.cost.coins);
});

test('a 512-part single-slot inventory offers at most nine target effects per outgoing stat with no lost donors', () => {
  const { p, left } = kit();
  while (p.gear.bag.length < 512) createGearItem(p, { slot: left.slot, rarity: left.rarity });
  const original = structuredClone(p);
  const table = getGearExchangeInventory(p);
  const menu = getGearExchangeOptions(p, left.id);
  assert.ok(menu.donors.length >= 490);
  assert.equal(table.items.find(x => x.itemId === left.id).donorCount, menu.donors.length);
  assert.equal(menu.count, menu.alternatives.reduce((n, alt) => n + alt.donorCount, 0));
  for (const index of [0, 1, 2]) {
    const list = menu.alternatives.filter(r => r.index === index);
    assert.equal(list.length, 9);
    assert.equal(new Set(list.map(r => r.affixId)).size, 9);
  }
  assert.deepEqual(p, original);
});
