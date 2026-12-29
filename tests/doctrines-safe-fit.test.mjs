import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile } from '../src/state.js';
import { GEAR_SLOTS, RARITIES } from '../src/shared.js';
import { validateProfile } from '../src/storage.js';
import { configureDoctrine, DOCTRINE_IDS } from '../src/systems/doctrines.js';
import {
  previewAutoEquipGear, autoEquipBestGear, restoreAutoEquipGear, previewSalvageAllLowerGear,
  computeMetaStats, createGearItem, equipGearItem, getActionableBadges, GEAR_BAG_LIMIT,
} from '../src/systems/progression.js';

const gun = 'vanguard_ballistics';
const wall = 'aegis_bastion';
const portable = (value) => JSON.parse(JSON.stringify(value));

function history(highest = 300) {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.commander.level = 10;
  p.campaign.highestCleared = highest;
  assert.ok(configureDoctrine(p, { id: 'arc' }).ok);
  return p;
}
function tradeProfile() {
  const p = history();
  const current = createGearItem(p, { slot: 'helmet', rarity: 'supreme' });
  current.subAffixes = [{ id: 'sub_flat_atk', stat: 'baseAtk', value: 180 }];
  assert.ok(equipGearItem(p, current.id).ok);
  const favorite = createGearItem(p, { slot: 'helmet', rarity: 'supreme' });
  favorite.subAffixes = [{ id: 'sub_elem_ice', stat: 'elem_ice', value: 0.30 }];
  return p;
}
function markWorn(p) {
  for (const [i, slot] of GEAR_SLOTS.entries()) {
    p.gear.bag.find((g) => g.id === p.gear.equipped[slot]).setId = i < 4 ? gun : wall;
  }
}

test('the default does not trade away combat power and the optional route build remains reversible', () => {
  const p = tradeProfile();
  const before = structuredClone(p);
  const safe = previewAutoEquipGear(p);
  assert.equal(safe.reason, 'already_optimal');
  assert.ok(safe.tradeAvailable && safe.preserved);
  assert.equal(safe.powerGain, 0);
  assert.equal(safe.mode, 'safe');
  assert.equal(getActionableBadges(p).armoryGear, 0);
  assert.equal(autoEquipBestGear(p).ok, false);
  const expected = previewAutoEquipGear(p, { mode: 'route' });
  assert.ok(expected.ok && expected.preserved && expected.powerGain < 0);
  assert.equal(expected.mode, 'route');
  assert.deepEqual(p, before);
  const change = autoEquipBestGear(p, { mode: 'route', expected: portable(expected) });
  assert.ok(change.ok);
  assert.deepEqual(computeMetaStats(p), expected.after);
  assert.ok(restoreAutoEquipGear(p, change).ok);
  assert.deepEqual(p, before);
});

test('a combined upgrade can be beneficial while one displayed replacement alone lowers power', () => {
  const p = tradeProfile();
  const helper = createGearItem(p, { slot: 'armor', rarity: 'supreme' });
  helper.subAffixes = [{ id: 'sub_flat_atk', stat: 'baseAtk', value: 180 }];
  const before = structuredClone(p);
  const both = previewAutoEquipGear(p);
  assert.ok(both.ok && both.preserved && both.powerGain > 0);
  assert.equal(both.gearChanged, 2);
  const risky = previewAutoEquipGear(p, { slots: ['helmet'] });
  assert.equal(risky.reason, 'unsafeGearSelection');
  assert.ok(risky.preserved && risky.powerGain < 0);
  assert.deepEqual(risky.replacements, [both.replacements[0]]);
  assert.equal(autoEquipBestGear(p, { slots: ['helmet'], expected: risky }).ok, false);
  assert.deepEqual(p, before);
  const single = previewAutoEquipGear(p, { slots: ['armor'] });
  assert.deepEqual(single.replacements, [both.replacements[1]]);
  assert.ok(autoEquipBestGear(p, { slots: ['armor'], expected: single }).ok);
  assert.deepEqual(computeMetaStats(p), single.after);
  assert.ok(validateProfile(p).ok);
});

test('an older intrinsic set can swap two parts across sets without ever losing an active two- or four-piece tier', () => {
  const p = history(60);
  markWorn(p);
  for (const slot of GEAR_SLOTS) createGearItem(p, { slot, rarity: 'supreme' });
  const x = createGearItem(p, { slot: 'helmet', rarity: 'epic' });
  x.setId = wall;
  const y = createGearItem(p, { slot: 'pants', rarity: 'epic' });
  y.setId = gun;
  const before = structuredClone(p);
  const route = previewAutoEquipGear(p, { mode: 'route' });
  const safe = previewAutoEquipGear(p);
  assert.equal(route.gearChanged, 6);
  assert.equal(route.preserved, false);
  assert.ok(route.powerGain > safe.powerGain);
  assert.ok(safe.ok && safe.tradeAvailable && safe.preserved && safe.powerGain > 0);
  assert.deepEqual(safe.replacements.map((c) => c.to), [x.id, y.id]);
  assert.equal(getActionableBadges(p).armoryGear, 2);
  for (const [i, slot] of ['helmet', 'pants'].entries()) {
    const part = previewAutoEquipGear(p, { slots: [slot] });
    assert.equal(part.reason, 'unsafeGearSelection');
    assert.equal(part.preserved, false);
    assert.deepEqual(part.replacements, [safe.replacements[i]]);
    assert.equal(autoEquipBestGear(p, { slots: [slot], expected: part }).ok, false);
  }
  assert.deepEqual(p, before);
  const result = autoEquipBestGear(p, { expected: safe });
  assert.ok(result.ok);
  assert.deepEqual(computeMetaStats(p), safe.after);
  assert.equal(getActionableBadges(p).armoryGear, 0);
  assert.ok(restoreAutoEquipGear(p, result).ok);
  assert.deepEqual(p, before);
});

test('a native four-piece tier cannot silently downgrade to a still-locked imprint tier', () => {
  const p = history(200);
  markWorn(p);
  const marked = createGearItem(p, { slot: 'helmet', rarity: 'epic' });
  marked.imprint = { setId: gun, index: marked.subAffixes.length - 1 };
  assert.ok(validateProfile(p).ok);
  const early = previewAutoEquipGear(p);
  assert.ok(!early.ok && early.tradeAvailable);
  const risk = previewAutoEquipGear(p, { mode: 'route' });
  assert.equal(risk.preserved, false);
  p.campaign.highestCleared = 265;
  const open = previewAutoEquipGear(p);
  assert.ok(open.ok && open.preserved && open.powerGain >= 0);
  assert.equal(open.replacements[0].to, marked.id);
});

test('full mixed inventories keep both proposals through salvage and report actual default upgrade badges', () => {
  const p = history();
  while (p.gear.bag.length < GEAR_BAG_LIMIT) {
    const i = p.gear.bag.length;
    createGearItem(p, { slot: GEAR_SLOTS[i % 6], rarity: RARITIES[i % RARITIES.length] });
  }
  for (const id of DOCTRINE_IDS) {
    assert.ok(configureDoctrine(p, { id }).ok);
    const start = structuredClone(p);
    const safe = previewAutoEquipGear(p);
    const trade = previewAutoEquipGear(p, { mode: 'route' });
    const discard = previewSalvageAllLowerGear(p);
    assert.equal(getActionableBadges(p).armoryGear, safe.gearChanged);
    assert.ok(safe.preserved && safe.powerGain >= 0);
    for (const proposal of [safe, trade]) {
      for (const move of proposal.replacements) {
        assert.ok(!discard.salvagedIds.includes(move.to));
        assert.ok(move.toScore > move.fromScore);
      }
    }
    assert.deepEqual(p, start);
    if (!safe.ok) continue;
    const slots = safe.replacements.map((c) => c.slot);
    const scoped = previewAutoEquipGear(p, { slots });
    assert.deepEqual(scoped.replacements, safe.replacements);
    assert.ok(autoEquipBestGear(p, { slots, expected: portable(scoped) }).ok);
    assert.deepEqual(computeMetaStats(p), safe.after);
    assert.equal(getActionableBadges(p).armoryGear, 0);
    assert.ok(validateProfile(p).ok);
  }
});

test('bad modes and stale safety declarations cannot opt a player into a riskier outfit', () => {
  const p = tradeProfile();
  const before = structuredClone(p);
  for (const mode of ['unsafe', 'constructor', true, 1, null, {}]) {
    assert.equal(previewAutoEquipGear(p, { mode }).ok, false);
    assert.equal(autoEquipBestGear(p, { mode }).ok, false);
  }
  const current = previewAutoEquipGear(p, { mode: 'route' });
  for (const change of [
    (q) => { q.mode = 'safe'; }, (q) => { q.preserved = false; },
    (q) => { q.tradeAvailable = false; }, (q) => { q.powerGain = 0; },
    (q) => { q.activeAfter.push({ setId: gun, tier: 4 }); },
  ]) {
    const expected = structuredClone(current);
    change(expected);
    assert.equal(autoEquipBestGear(p, { mode: 'route', expected }).reason, 'staleGear');
    assert.deepEqual(p, before);
  }
});
