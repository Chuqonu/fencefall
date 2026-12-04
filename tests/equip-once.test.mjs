import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile} from '../src/state.js';
import {
  computeMetaStats,
  createGearItem,
  createGemItem,
  equipGearItem,
  equipGem,
  unequipGem,
} from '../src/systems/progression.js';

test('creating and equipping a gear item applies its stats exactly once even if equipped repeatedly', () => {
  const profile = createProfile();
  const baseline = computeMetaStats(profile);

  // Unequipped bag item must not alter stats
  const starterHelmetId = profile.gear.equipped.helmet;
  const starterHelmet = profile.gear.bag.find((g) => g.id === starterHelmetId);
  assert.ok(starterHelmet, 'starter helmet exists');

  const highHelmet = createGearItem(profile, {slot: 'helmet', tier: 5, rarity: 'epic', rng: () => 0.2});
  assert.ok(highHelmet && highHelmet.slot === 'helmet');
  assert.ok(highHelmet.baseAtk > starterHelmet.baseAtk);
  assert.deepEqual(computeMetaStats(profile), baseline, 'unequipped bag item does not change stats');

  // First equip applies the exact delta once
  const firstEquip = equipGearItem(profile, highHelmet.id);
  assert.equal(firstEquip.ok, true);
  assert.equal(firstEquip.previousItemId, starterHelmetId);
  assert.equal(profile.gear.equipped.helmet, highHelmet.id);

  const once = computeMetaStats(profile);
  const subAtk = highHelmet.subAffixes.filter((s) => s.stat === 'baseAtk').reduce((a, s) => a + s.value, 0);
  const expectedAtk = baseline.baseAtk - starterHelmet.baseAtk + highHelmet.baseAtk + subAtk;
  assert.equal(once.baseAtk, expectedAtk);
  assert.ok(once.combatPower > baseline.combatPower);

  // Equipping the exact same item again must be idempotent and never double its stats
  const secondEquip = equipGearItem(profile, highHelmet.id);
  assert.equal(secondEquip.ok, true);
  assert.equal(profile.gear.equipped.helmet, highHelmet.id);
  const twice = computeMetaStats(profile);
  assert.deepEqual(twice, once);
  assert.equal(twice.baseAtk, expectedAtk);
});

test('socketing a gem applies its bonus once, moving/re-equipping does not double it, and duplicate affixes in the same slot are blocked', () => {
  const profile = createProfile();
  const baseline = computeMetaStats(profile);

  const gem1 = createGemItem(profile, {slot: 'helmet', rarity: 'epic', affixId: 'crit_rate'});
  const gem2 = createGemItem(profile, {slot: 'helmet', rarity: 'epic', affixId: 'crit_rate'});
  assert.ok(gem1 && gem2 && gem1.value > 0);

  // Unsocketed gems in bag do not apply bonuses
  assert.equal(computeMetaStats(profile).critChance, baseline.critChance);

  // Equipping gem1 into socket 0 applies its bonus exactly once
  const eq1 = equipGem(profile, 'helmet', 0, gem1.id);
  assert.equal(eq1.ok, true);
  const once = computeMetaStats(profile);
  assert.equal(once.critChance, Number((baseline.critChance + gem1.value).toFixed(4)));

  // Re-equipping gem1 into the same socket is a no-op
  const eqSame = equipGem(profile, 'helmet', 0, gem1.id);
  assert.equal(eqSame.ok, true);
  assert.equal(eqSame.alreadyEquipped, true);
  assert.equal(computeMetaStats(profile).critChance, once.critChance);

  // Moving gem1 to socket 1 vacates socket 0 and still applies its bonus exactly once
  const eqMove = equipGem(profile, 'helmet', 1, gem1.id);
  assert.equal(eqMove.ok, true);
  assert.equal(profile.gems.sockets.helmet[0], null);
  assert.equal(profile.gems.sockets.helmet[1], gem1.id);
  assert.equal(computeMetaStats(profile).critChance, once.critChance);

  // Socketing a second gem with the same affixId on the same gear slot is rejected
  const dup = equipGem(profile, 'helmet', 2, gem2.id);
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, 'duplicateAffixInSlot');
  assert.equal(profile.gems.sockets.helmet[2], null);
  assert.equal(computeMetaStats(profile).critChance, once.critChance);

  // Unequipping restores exact baseline
  const uneq = unequipGem(profile, 'helmet', 1);
  assert.equal(uneq.ok, true);
  assert.equal(computeMetaStats(profile).critChance, baseline.critChance);
});
