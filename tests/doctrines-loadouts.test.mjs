import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, step } from '../src/engine.js';
import { GEAR_SLOTS, TOTAL_STAGES } from '../src/shared.js';
import { DOCTRINE_IDS, configureDoctrine, getDoctrineView } from '../src/systems/doctrines.js';
import { PLAN_CARDS, activePlan, setBlueprint } from '../src/systems/blueprints.js';
import {
  computeMetaStats, equipGem, equipGearItem, createGearItem, createGemItem,
  saveDoctrineLoadout, previewDoctrineLoadout, restoreDoctrineLoadout, applyDoctrineLoadout,
  deleteDoctrineLoadout, getSavedGearRoutes, salvageAllLowerGear, salvageGearItem,
  previewSalvageAllLowerGear, setActiveGemPage, getGearItemScore,
} from '../src/systems/progression.js';
import { validateProfile, validateRun, exportSave, importSave } from '../src/storage.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';

const nowMs = 1700000000000;
const portable = (raw) => JSON.parse(JSON.stringify(raw));
const quote = (profile, id) => previewDoctrineLoadout(profile, { id });
const request = (profile, id) => ({ id, expected: portable(quote(profile, id)) });
const openProfile = () => {
  const p = createProfile('zh', { nowMs });
  p.campaign.highestCleared = TOTAL_STAGES;
  p.campaign.selectedStage = TOTAL_STAGES;
  p.commander.level = 150;
  return p;
};

function outfit(p, rarity) {
  for (const slot of GEAR_SLOTS) {
    const gear = createGearItem(p, { slot, rarity });
    assert.ok(equipGearItem(p, gear.id).ok);
  }
  return { ...p.gear.equipped };
}

function completeProfile() {
  const p = openProfile();
  for (const [page, id] of DOCTRINE_IDS.entries()) {
    assert.ok(configureDoctrine(p, { id, page, picks: [page % 2, 1, 0, page % 2] }).ok);
    assert.ok(setBlueprint(p, { id: PLAN_CARDS[page].id }).ok);
    const gem = createGemItem(p, { affixId: 'flat_atk', rarity: ['rare', 'epic', 'mythic'][page] });
    assert.ok(equipGem(p, gem.bucket, 0, gem.id, page).ok);
    outfit(p, ['epic', 'legendary', 'supreme'][page]);
    assert.ok(saveDoctrineLoadout(p, request(p, id)).ok);
  }
  return p;
}

test('optional bookmarks start empty and unlock after a first debrief or an old campaign', () => {
  const p = createProfile('zh', { nowMs });
  assert.equal(quote(p, 'arc').reason, 'doctrineLocked');
  assert.equal(saveDoctrineLoadout(p, { id: 'arc' }).reason, 'doctrineLocked');
  p.doctrines.debriefed = true;
  for (const id of [null, undefined, '', 'standard', 'constructor', '__proto__', {}]) {
    assert.equal(quote(p, id).reason, 'invalidDoctrine');
  }
  const initial = structuredClone(p);
  const q = quote(p, 'arc');
  assert.equal(q.ok, true);
  assert.equal(q.canSave, true);
  assert.equal(q.hasSaved, false);
  assert.equal(q.saved, null);
  assert.equal(q.active, null);
  assert.equal(q.linkedPage, null);
  assert.equal(q.page, 0);
  assert.equal(q.changesSaved, true);
  assert.equal(q.applied, false);
  assert.equal(applyDoctrineLoadout(p, { id: 'arc', expected: q }).reason, 'noSavedGear');
  assert.equal(deleteDoctrineLoadout(p, { id: 'arc', expected: q }).reason, 'noSavedGear');
  assert.equal(saveDoctrineLoadout(p, { id: 'arc' }).reason, 'staleGear');
  assert.deepEqual(p, initial);
  assert.ok(saveDoctrineLoadout(p, { id: 'arc', expected: q }).ok);
  assert.equal(p.doctrines.active, null);
  assert.equal(quote(p, 'arc').applied, false);
  const old = openProfile();
  delete old.doctrines;
  assert.ok(saveDoctrineLoadout(old, request(old, 'breach')).ok);
  assert.deepEqual(old.doctrines.routes.breach.gear, old.gear.equipped);
  assert.ok(validateProfile(old).ok);
});

test('applying a saved set switches the live tactic, linked page and card plan atomically', () => {
  const p = completeProfile();
  const source = structuredClone(p);
  const q = quote(p, 'arc');
  assert.deepEqual(p, source);
  assert.equal(q.gearChanged, 6);
  assert.equal(q.routeChanged, true);
  assert.equal(q.pageChanged, true);
  assert.equal(q.active, 'guard');
  assert.equal(q.id, 'arc');
  assert.equal(q.routeId, 'arc');
  assert.equal(q.page, 1);
  assert.equal(q.previousPage, 2);
  assert.equal(q.target, PLAN_CARDS[1].id);
  assert.equal(q.previousTarget, PLAN_CARDS[2].id);
  assert.deepEqual(q.before, computeMetaStats(p));
  assert.deepEqual(q.replacements.map((change) => change.slot), GEAR_SLOTS);
  for (const change of q.replacements) {
    assert.equal(change.from, source.gear.equipped[change.slot]);
    assert.equal(change.to, source.doctrines.routes.arc.gear[change.slot]);
    const part = p.gear.bag.find((g) => g.id === change.to);
    assert.equal(change.toScore, getGearItemScore(part, 'arc'));
  }
  const applied = applyDoctrineLoadout(p, { id: q.id, expected: portable(q) });
  assert.ok(applied.ok);
  assert.equal(applied.powerGain, q.after.combatPower - q.before.combatPower);
  assert.deepEqual(q.after, computeMetaStats(p));
  assert.deepEqual(p.gear.equipped, q.saved);
  assert.equal(p.doctrines.active, 'arc');
  assert.equal(p.gems.activePageIndex, 1);
  assert.equal(activePlan(p).id, q.target);
  assert.equal(quote(p, 'arc').applied, true);
  assert.equal(quote(p, 'arc').changesSaved, false);
  assert.equal(applyDoctrineLoadout(p, request(p, 'arc')).reason, 'already_optimal');
  assert.equal(saveDoctrineLoadout(p, request(p, 'arc')).reason, 'already_optimal');
  const state = startRun({ profile: p, stage: 205, runId: 'saved-outfit', seed: 11 });
  assert.equal(state.metaStats.baseAtk, q.after.baseAtk);
  assert.equal(state.metaStats.wallMaxHp, q.after.wallMaxHp);
  assert.equal(state.metaStats.doctrine.id, 'arc');
  assert.deepEqual(state.metaStats.doctrine.picks, q.picks);
  assert.equal(activePlan(state.profileSnapshot).id, q.target);
  for (let i = 0; i < 8; ++i) step(state);
  assert.ok(validateRun(exportRun(state)).ok);
  const restored = validateProfile(p).value;
  const undone = restoreDoctrineLoadout(restored, { undo: portable(applied.undo) });
  assert.ok(undone.ok);
  assert.equal(applied.powerGain + undone.powerGain, 0);
  assert.deepEqual(restored, source);
  assert.equal(restoreDoctrineLoadout(restored, applied).reason, 'staleGear');
  assert.deepEqual(restored, source);
});

test('ordinary switching and manual changes never replace a saved set without a new confirmation', () => {
  const p = completeProfile();
  const wearing = { ...p.gear.equipped };
  const original = { ...p.doctrines.routes.arc.gear };
  const other = { ...p.doctrines.routes.guard.gear };
  assert.ok(configureDoctrine(p, { id: 'arc' }).ok);
  assert.deepEqual(p.gear.equipped, wearing);
  assert.equal(p.gems.activePageIndex, 1);
  assert.equal(quote(p, 'arc').applied, false);
  assert.ok(setActiveGemPage(p, 0).ok);
  const newTarget = PLAN_CARDS[5].id;
  assert.ok(setBlueprint(p, { id: newTarget }).ok);
  const next = quote(p, 'arc');
  assert.equal(next.linkedPage, 0);
  assert.equal(next.target, newTarget);
  assert.deepEqual(next.saved, original);
  const part = createGearItem(p, { slot: 'boots', rarity: 'rare' });
  assert.ok(equipGearItem(p, part.id).ok);
  assert.equal(saveDoctrineLoadout(p, { id: 'arc', expected: next }).reason, 'staleGear');
  assert.deepEqual(p.doctrines.routes.arc.gear, original);
  const saved = saveDoctrineLoadout(p, request(p, 'arc'));
  assert.ok(saved.ok && saved.replaced);
  assert.equal(p.doctrines.routes.arc.gear.boots, part.id);
  assert.deepEqual(p.doctrines.routes.guard.gear, other);
  assert.ok(deleteDoctrineLoadout(p, request(p, 'arc')).ok);
  assert.equal(quote(p, 'arc').hasSaved, false);
  assert.equal(p.gear.equipped.boots, part.id);
  assert.equal(p.gems.activePageIndex, 0);
  assert.equal(activePlan(p).id, newTarget);
  assert.equal(p.doctrines.routes.arc.page, 0);
  assert.deepEqual(p.doctrines.routes.guard.gear, other);
});

test('missing IDs and intentionally blank slots retain current parts, even when allocation counters roll back', () => {
  const p = openProfile();
  p.gear.equipped.pants = null;
  const absent = createGearItem(p, { slot: 'helmet', rarity: 'legendary' });
  assert.ok(equipGearItem(p, absent.id).ok);
  assert.ok(saveDoctrineLoadout(p, request(p, 'arc')).ok);
  const worn = outfit(p, 'epic');
  p.gear.bag = p.gear.bag.filter((part) => part.id !== absent.id);
  p.gear.nextGearId = Number(absent.id.slice('gear_'.length));
  const checked = validateProfile(p);
  assert.ok(checked.ok);
  const restored = checked.value;
  const newItem = createGearItem(restored, { slot: 'helmet', rarity: 'supreme' });
  assert.notEqual(newItem.id, absent.id);
  const q = quote(restored, 'arc');
  assert.deepEqual(q.missingSlots, ['helmet']);
  assert.deepEqual(q.emptySlots, ['pants']);
  assert.equal(q.gearChanged, 4);
  const applied = applyDoctrineLoadout(restored, { id: 'arc', expected: q });
  assert.ok(applied.ok);
  assert.deepEqual(applied.missingSlots, ['helmet']);
  assert.equal(restored.gear.equipped.helmet, worn.helmet);
  assert.equal(restored.gear.equipped.pants, worn.pants);
  assert.equal(quote(restored, 'arc').applied, true);
  assert.ok(restoreDoctrineLoadout(restored, applied).ok);
  assert.deepEqual(restored.gear.equipped, worn);
  for (const slot of GEAR_SLOTS) restored.gear.equipped[slot] = null;
  assert.equal(quote(restored, 'arc').canSave, false);
  assert.equal(saveDoctrineLoadout(restored, request(restored, 'arc')).reason, 'noSavedGear');
});

test('quick and manual salvage protect all referenced pieces even when they are no longer the best', () => {
  const p = openProfile();
  const starter = { ...p.gear.equipped };
  const relic = createGearItem(p, { slot: 'helmet', rarity: 'common' });
  assert.ok(equipGearItem(p, relic.id).ok);
  const other = createGearItem(p, { slot: 'helmet', rarity: 'common' });
  const upgrade = createGearItem(p, { slot: 'helmet', rarity: 'supreme' });
  assert.ok(equipGearItem(p, upgrade.id).ok);
  const oldQuote = previewSalvageAllLowerGear(p);
  assert.ok(oldQuote.salvagedIds.includes(relic.id));
  assert.ok(equipGearItem(p, relic.id).ok);
  for (const id of DOCTRINE_IDS) assert.ok(saveDoctrineLoadout(p, request(p, id)).ok);
  assert.ok(equipGearItem(p, upgrade.id).ok);
  assert.equal(salvageAllLowerGear(p, { expected: oldQuote }).reason, 'staleGear');
  assert.deepEqual(getSavedGearRoutes(p, relic.id), DOCTRINE_IDS);
  assert.equal(salvageGearItem(p, relic.id).reason, 'savedGear');
  assert.equal(salvageGearItem(p, upgrade.id).reason, 'itemEquipped');
  const result = salvageAllLowerGear(p);
  assert.ok(result.ok && result.salvagedIds.includes(other.id));
  assert.ok(!result.salvagedIds.includes(relic.id));
  assert.ok(!p.gear.bag.some((g) => g.id === starter.helmet));
  for (const id of DOCTRINE_IDS) {
    assert.equal(salvageGearItem(p, relic.id).reason, 'savedGear');
    assert.ok(deleteDoctrineLoadout(p, request(p, id)).ok);
  }
  assert.deepEqual(getSavedGearRoutes(p, relic.id), []);
  assert.ok(salvageGearItem(p, relic.id).ok);
});

test('preview, apply and undo reject stale gear, pages, branches and plan changes without partial writes', () => {
  const baseline = completeProfile();
  const q = quote(baseline, 'arc');
  const other = createGearItem(baseline, { slot: 'boots', rarity: 'epic' });
  for (const change of [
    (p) => { p.gear.equipped.boots = other.id; },
    (p) => { p.doctrines.routes.arc.picks[2] ^= 1; },
    (p) => { p.doctrines.routes.arc.page = 0; },
    (p) => { p.blueprints.targets.arc = null; },
    (p) => { p.blueprints.targets.guard = null; },
    (p) => { p.gems.activePageIndex = 0; },
    (p) => { p.doctrines.active = null; },
    (p) => { p.doctrines.routes.arc.gear.boots = other.id; },
    (p) => { p.gear.slotLevels.helmet++; },
    (p) => {
      const gem = createGemItem(p, { affixId: 'flat_atk', rarity: 'epic' });
      assert.ok(equipGem(p, gem.bucket, 0, gem.id, 1).ok);
    },
  ]) {
    const holder = structuredClone(baseline);
    change(holder);
    const before = structuredClone(holder);
    for (const act of [applyDoctrineLoadout, deleteDoctrineLoadout, saveDoctrineLoadout]) {
      assert.equal(act(holder, { id: 'arc', expected: q }).reason, 'staleGear');
      assert.deepEqual(holder, before);
    }
    const p = structuredClone(baseline);
    const applied = applyDoctrineLoadout(p, request(p, 'arc'));
    assert.ok(applied.ok);
    change(p);
    const snapshot = structuredClone(p);
    assert.equal(restoreDoctrineLoadout(p, applied).reason, 'staleGear');
    assert.deepEqual(p, snapshot);
  }
  const applied = applyDoctrineLoadout(baseline, request(baseline, 'arc'));
  const after = structuredClone(baseline);
  for (const malformed of [null, [], {}, { ...applied.undo, active: 0 },
    { ...applied.undo, previousPage: -1 }, { ...applied.undo, equipped: null }]) {
    assert.equal(restoreDoctrineLoadout(baseline, { undo: malformed }).reason, 'staleGear');
    assert.deepEqual(baseline, after);
  }
  const replaced = applied.undo.equipped.boots;
  baseline.gear.bag = baseline.gear.bag.filter((item) => item.id !== replaced);
  const altered = structuredClone(baseline);
  assert.equal(restoreDoctrineLoadout(baseline, applied).reason, 'staleGear');
  assert.deepEqual(baseline, altered);
});

test('saved sets are canonical in saves and transfers and reject malformed slot maps', () => {
  const p = completeProfile();
  const map = new Map();
  const storage = {
    getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k),
  };
  const imported = importSave(exportSave(p, null), storage);
  const transfer = decodeSyncToken(encodeSyncToken(null, p));
  assert.ok(imported.ok && transfer.ok);
  for (const raw of [imported.profile, transfer.profile, compactTransferProfile(p)]) {
    const checked = validateProfile(raw);
    assert.ok(checked.ok);
    assert.deepEqual(checked.value.doctrines, p.doctrines);
    assert.deepEqual(validateProfile(checked.value).value, checked.value);
    assert.deepEqual(getDoctrineView(checked.value, 1).routes[0].gear, p.doctrines.routes.breach.gear);
  }
  for (const corrupt of [
    (gear) => { delete gear.boots; },
    (gear) => { gear.helmet = 'unknown/' + gear.helmet; },
    (gear) => { gear.helmet = 'a'.repeat(65); },
    (gear) => { gear.helmet = 5; },
    (gear) => { gear.helmet = ''; },
    (gear) => { gear.helmet = gear.boots; },
    (gear) => { gear.helmet = p.gear.equipped.pants; },
    (gear) => { gear.other = 'x'; },
    (gear) => { for (const slot of GEAR_SLOTS) gear[slot] = null; },
  ]) {
    const bad = structuredClone(p);
    corrupt(bad.doctrines.routes.breach.gear);
    assert.ok(!validateProfile(bad).ok);
    assert.equal(quote(bad, 'breach').reason, 'invalidDoctrine');
  }
  const bad = structuredClone(p);
  bad.doctrines.routes.breach.gear.helmet = 'missing';
  bad.doctrines.routes.guard.gear.boots = 'missing';
  assert.ok(!validateProfile(bad).ok);
});
