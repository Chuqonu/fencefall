import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun } from '../src/engine.js';
import { GEAR_SLOTS } from '../src/shared.js';
import { GEAR_SET_IDS } from '../src/data/runes.js';
import { createGearItem, equipGearItem, forgeGearSlot, computeMetaStats } from '../src/systems/progression.js';
import { computeGearSetBonuses } from '../src/systems/runes.js';
import { validateProfile, validateRun, exportSave, importSave } from '../src/storage.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';

function smith() {
  const owner = createProfile('zh', { nowMs: 1700000000000 });
  owner.currencies.coins = owner.currency = 100000;
  owner.currencies.forgingStones = 10000;
  const piece = createGearItem(owner, { rarity: 'epic', slot: 'helmet' });
  assert.ok(equipGearItem(owner, piece.id).ok);
  return { owner, piece };
}

test('a loaded sub-affix cannot invoke inherited properties or consume currency before a safe forge', () => {
  for (const id of ['constructor', '__proto__', 'valueOf', 'toString', 'prototype', 'sub_crit_rate']) {
    const { owner, piece } = smith();
    piece.subAffixes = [{ id, stat: 'wallMaxHp', value: 100 }];
    const snapshot = structuredClone(owner);
    assert.ok(!validateProfile(owner).ok);
    assert.equal(forgeGearSlot(owner, 'helmet').reason, 'invalidProfile');
    assert.deepEqual(owner, snapshot);
  }
});

test('extreme item values fail before battle but customized and tiered legacy parts survive', () => {
  for (const patch of [
    { baseAtk: 1e15 }, { baseHp: 1e15 },
    { subAffixes: [{ id: 'sub_gun_dmg', stat: 'gunDmgPct', value: 10 }] },
    { subAffixes: [{ id: 'sub_wall_hp', stat: 'wallMaxHp', value: 1e15 }] },
  ]) {
    const { owner, piece } = smith();
    Object.assign(piece, patch);
    assert.ok(!validateProfile(owner).ok);
  }
  const { owner, piece } = smith();
  piece.baseAtk = 999;
  piece.subAffixes = [{ id: 'old_attack', stat: 'baseAtk', value: 88 }];
  const checked = validateProfile(owner);
  assert.ok(checked.ok);
  const old = checked.value.gear.bag.find((part) => part.id === piece.id);
  assert.equal(old.baseAtk, 999);
  assert.equal(old.subAffixes[0].id, 'old_attack');
  assert.ok(forgeGearSlot(checked.value, 'helmet', { rng: () => 1 }).ok);
  assert.equal(old.subAffixes[0].id, 'sub_flat_atk');
  assert.ok(validateProfile(checked.value).ok);
  piece.tier = 20;
  piece.baseAtk = 1e15;
  const collapsed = validateProfile(owner);
  assert.ok(collapsed.ok);
  assert.equal(collapsed.value.gear.bag.find((part) => part.id === piece.id).tier, 1);
});

test('known V14 set IDs and their combat calculations survive load, transfer and forging', () => {
  for (const setId of GEAR_SET_IDS) {
    const { owner } = smith();
    const slots = new Set(GEAR_SLOTS.slice(0, 4));
    for (const piece of owner.gear.bag) {
      if (slots.has(piece.slot) && owner.gear.equipped[piece.slot] === piece.id) piece.setId = setId;
    }
    assert.equal(computeGearSetBonuses(owner).counts[setId], 4);
    const stats = computeMetaStats(owner);
    const memory = new Map();
    const store = {
      getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: k => memory.delete(k),
    };
    const local = importSave(exportSave(owner, null), store);
    const transfer = decodeSyncToken(encodeSyncToken(null, owner));
    assert.ok(local.ok && transfer.ok);
    for (const raw of [local.profile, transfer.profile, compactTransferProfile(owner)]) {
      const checked = validateProfile(raw);
      assert.ok(checked.ok);
      assert.deepEqual(checked.value.gear, owner.gear);
      assert.deepEqual(computeMetaStats(checked.value), stats);
      assert.ok(validateRun(exportRun(startRun({ profile: checked.value, stage: 1, seed: 11 }))).ok);
      assert.ok(forgeGearSlot(checked.value, 'helmet').ok);
      assert.equal(computeGearSetBonuses(checked.value).counts[setId], 4);
    }
  }
  const { owner, piece } = smith();
  for (const id of ['prototype', '__proto__', 'constructor', 'bogus', 1, []]) {
    piece.setId = id;
    assert.ok(!validateProfile(owner).ok);
  }
});
