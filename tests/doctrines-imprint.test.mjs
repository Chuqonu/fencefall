import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, step } from '../src/engine.js';
import { GEAR_SLOTS } from '../src/shared.js';
import { GEAR_SETS } from '../src/data/runes.js';
import { getImprintAccess, IMPRINT_GATES, IMPRINT_LIMIT } from '../src/systems/doctrines-imprint.js';
import { computeGearSetBonuses } from '../src/systems/runes.js';
import { configureDoctrine, DOCTRINE_IDS } from '../src/systems/doctrines.js';
import {
  activeGearAffixes, getImprintView, previewImprint, applyImprint, restoreImprint,
  computeMetaStats, equipGearItem, createGearItem, salvageGearItem, salvageAllLowerGear,
  toggleGearLock, forgeGearSlot, saveDoctrineLoadout, previewDoctrineLoadout, applyDoctrineLoadout,
} from '../src/systems/progression.js';
import { validateProfile, validateRun, exportSave, importSave } from '../src/storage.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';

const gun = 'vanguard_ballistics';
const wall = 'aegis_bastion';
const fire = 'pyroclast_ordnance';
const ice = 'cryo_containment';
const wind = 'tempest_recon';
const arc = 'tesla_grid';

function equipSet(p, rarity = 'supreme') {
  for (const slot of GEAR_SLOTS) {
    const item = createGearItem(p, { slot, rarity });
    assert.ok(equipGearItem(p, item.id).ok);
  }
  return GEAR_SLOTS.map((slot) => p.gear.equipped[slot]);
}

function profile(stage = 260, advanced = true) {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.commander.level = 150;
  p.campaign.highestCleared = p.campaign.selectedStage = stage;
  p.currencies.coins = p.currency = 1e6;
  p.currencies.forgingStones = 10000;
  if (advanced) {
    for (const { trial } of Object.values(IMPRINT_GATES)) {
      if (trial > stage) continue;
      p.campaign.frontierTrials.push(trial);
      p.campaign.frontierFeats[trial] = 1;
      p.campaign.firstCleared['stage_' + trial] = true;
    }
  }
  return p;
}

const portable = data => JSON.parse(JSON.stringify(data));
const request = (p, itemIds, setId) => ({
  itemIds, setId, expected: portable(previewImprint(p, { itemIds, setId })),
});
function mark(p, itemIds, setId) {
  const req = request(p, itemIds, setId);
  const action = applyImprint(p, req);
  assert.ok(action.ok, action.reason);
  assert.deepEqual(req.expected.after, computeMetaStats(p));
  return action;
}

test('each basic pair unlocks at its stage and its high tier needs the associated counter or catch-up', () => {
  assert.equal(getImprintView(profile(199)).unlocked, false);
  for (const [id, { stage, trial, catchUp }] of Object.entries(IMPRINT_GATES)) {
    assert.ok(!getImprintAccess(profile(stage - 1), id).basic);
    assert.ok(getImprintAccess(profile(stage), id).basic);
    assert.ok(!getImprintAccess(profile(259), id).advanced);
    const ready = profile(260);
    assert.ok(getImprintAccess(ready, id).advanced);
    ready.campaign.frontierFeats[trial] = 2;
    assert.ok(!getImprintAccess(ready, id).advanced);
    ready.campaign.frontierFeats[trial] = 3;
    assert.ok(getImprintAccess(ready, id).advanced);
    assert.equal(getImprintAccess(profile(catchUp - 1, false), id).advanced, false);
    assert.equal(getImprintAccess(profile(catchUp, false), id).advanced, true);
    const p = profile(stage - 1, false);
    const parts = equipSet(p);
    assert.equal(previewImprint(p, { itemIds: parts.slice(0, 2), setId: id }).reason, 'imprintLocked');
  }
});

test('marking, changing and removing a full layout never rerolls, buys or destroys an affix', () => {
  const p = profile();
  const parts = equipSet(p);
  const before = structuredClone(p);
  const q = previewImprint(p, { itemIds: parts, setId: gun });
  assert.deepEqual(p, before);
  assert.ok(q.ok);
  assert.equal(q.changes.length, 6);
  assert.equal(q.activeAfter.length, 2);
  assert.deepEqual(q.activeBefore, []);
  const first = mark(p, parts, gun);
  for (const change of q.changes) {
    const part = p.gear.bag.find((item) => item.id === change.itemId);
    assert.equal(part.imprint.index, part.subAffixes.length - 1);
    assert.deepEqual(part.subAffixes.at(-1), change.subAffix);
    assert.deepEqual(activeGearAffixes(part), part.subAffixes.slice(0, -1));
  }
  assert.deepEqual(p.currencies, before.currencies);
  assert.equal(p.metaRng, before.metaRng);
  const after = structuredClone(p);
  const mixed = mark(p, parts.slice(4), arc);
  assert.deepEqual(computeGearSetBonuses(p).counts, { [gun]: 4, [arc]: 2 });
  assert.equal(restoreImprint(p, first).reason, 'staleGear');
  assert.ok(restoreImprint(p, { undo: portable(mixed.undo) }).ok);
  assert.deepEqual(p, after);
  const cleared = mark(p, parts, null);
  assert.equal(cleared.used, 0);
  assert.deepEqual(p, before);
  assert.ok(restoreImprint(p, cleared).ok);
  assert.deepEqual(p, after);
  assert.ok(restoreImprint(p, first).ok);
  assert.deepEqual(p, before);
});

test('the 18-mark limit permits in-place replacement but blocks a 19th mark and protects locked marks', () => {
  const p = profile();
  const groups = [];
  for (const [i, id] of DOCTRINE_IDS.entries()) {
    const parts = equipSet(p, 'legendary');
    groups.push(parts);
    assert.ok(configureDoctrine(p, { id }).ok);
    assert.ok(saveDoctrineLoadout(p, { id, expected: previewDoctrineLoadout(p, { id }) }).ok);
    mark(p, parts, [gun, arc, wall][i]);
  }
  const full = getImprintView(p);
  assert.equal(full.used, IMPRINT_LIMIT);
  assert.equal(full.parts.length, IMPRINT_LIMIT);
  assert.ok(full.parts.every((entry) => entry.routes.length === 1 && entry.eligible));
  const fresh = createGearItem(p, { slot: 'helmet', rarity: 'supreme' });
  const snapshot = structuredClone(p);
  assert.equal(launch([fresh.id]).reason, 'imprintLimit');
  assert.equal(launch([fresh.id, groups[0][0]]).reason, 'imprintLimit');
  assert.deepEqual(p, snapshot);
  function launch(itemIds) { return applyImprint(p, request(p, itemIds, wind)); }
  const swap = launch(groups[0]);
  assert.ok(swap.ok);
  assert.equal(swap.used, IMPRINT_LIMIT);
  const foreign = groups[0][0];
  assert.ok(toggleGearLock(p, foreign).ok);
  const locked = structuredClone(p);
  assert.equal(launch(groups[0]).reason, 'itemLocked');
  assert.equal(applyImprint(p, request(p, groups[0], null)).reason, 'itemLocked');
  assert.equal(restoreImprint(p, swap).reason, 'staleGear');
  assert.deepEqual(p, locked);
  assert.ok(toggleGearLock(p, foreign).ok);
  assert.equal(salvageGearItem(p, foreign).reason, 'imprintedGear');
  salvageAllLowerGear(p);
  for (const id of groups.flat()) assert.ok(p.gear.bag.some((item) => item.id === id));
  mark(p, groups.flat(), null);
  assert.equal(getImprintView(p).used, 0);
  assert.equal(salvageGearItem(p, foreign).reason, 'savedGear');
  assert.ok(validateProfile(p).ok);
});

test('forging a marked piece preserves the hidden stat rather than consuming a new one', () => {
  const p = profile();
  const parts = equipSet(p, 'epic');
  const q = mark(p, parts.slice(0, 2), ice);
  const item = p.gear.bag.find((g) => g.id === parts[0]);
  const before = item.subAffixes[item.imprint.index];
  assert.ok(forgeGearSlot(p, item.slot).ok);
  assert.equal(item.rarity, 'legendary');
  assert.equal(item.subAffixes[item.imprint.index].stat, before.stat);
  assert.ok(item.subAffixes[item.imprint.index].value >= before.value);
  assert.equal(restoreImprint(p, q).reason, 'staleGear');
  const earned = structuredClone(item.subAffixes);
  mark(p, [item.id], null);
  assert.deepEqual(activeGearAffixes(item), earned);
  assert.ok(validateProfile(p).ok);
});

test('invalid or stale selections and native set items never receive an imprint', () => {
  const p = profile();
  const parts = equipSet(p);
  const fresh = createGearItem(p, { slot: 'helmet', rarity: 'rare' });
  const native = createGearItem(p, { slot: 'armor', rarity: 'supreme' });
  native.setId = wall;
  const snapshot = structuredClone(p);
  for (const itemIds of [null, [], [null], [parts[0], parts[0]], 'gear_7', ['bad+id'], new Array(2)]) {
    assert.equal(previewImprint(p, { itemIds, setId: gun }).reason, 'invalidImprint');
  }
  for (const setId of ['unknown', 'constructor', 'toString', undefined, false, []]) {
    assert.equal(previewImprint(p, { itemIds: parts, setId }).reason, 'invalidImprint');
  }
  assert.equal(previewImprint(p, { itemIds: ['absent'], setId: gun }).reason, 'itemNotFound');
  assert.equal(previewImprint(p, { itemIds: [native.id], setId: gun }).reason, 'nativeGear');
  assert.equal(previewImprint(p, { itemIds: [fresh.id], setId: gun }).reason, 'imprintRarity');
  assert.equal(applyImprint(p, { itemIds: parts, setId: gun }).reason, 'staleGear');
  const r = request(p, parts, gun);
  r.expected.changes[0].subAffix.value++;
  assert.equal(applyImprint(p, r).reason, 'staleGear');
  assert.deepEqual(p, snapshot);
});

test('four marked parts wait for the trial gate, while a native set continues to work before the campaign unlock', () => {
  const p = profile(240, false);
  const parts = equipSet(p);
  mark(p, parts.slice(0, 4), gun);
  const active = getImprintView(p).patterns.find((pattern) => pattern.id === gun);
  assert.equal(active.active2, true);
  assert.equal(active.active4, false);
  assert.equal(computeMetaStats(p).resonance, undefined);
  p.campaign.highestCleared = p.campaign.selectedStage = 260;
  p.campaign.frontierTrials = [210];
  p.campaign.firstCleared.stage_210 = true;
  p.campaign.frontierFeats[210] = 1;
  assert.ok(getImprintView(p).patterns.find((pattern) => pattern.id === gun).active4);
  assert.equal(computeMetaStats(p).resonance.reloadReduction, GEAR_SETS[gun].bonus4.reloadReduction);
  const old = profile(1, false);
  const native = new Set(equipSet(old).slice(0, 4));
  for (const piece of old.gear.bag) if (native.has(piece.id)) piece.setId = gun;
  assert.equal(getImprintView(old).unlocked, false);
  assert.ok(getImprintView(old).patterns.find((pattern) => pattern.id === gun).active4);
  assert.equal(computeMetaStats(old).resonance.reloadReduction, GEAR_SETS[gun].bonus4.reloadReduction);
  assert.ok(validateProfile(old).ok);
});

test('a stored inactive outfit shows affected routes and the predicted difference when recalled', () => {
  const p = profile();
  const id = 'arc';
  const offhand = equipSet(p);
  assert.ok(saveDoctrineLoadout(p, { id, expected: previewDoctrineLoadout(p, { id }) }).ok);
  equipSet(p);
  const q = previewImprint(p, { itemIds: offhand.slice(0, 4), setId: arc });
  assert.deepEqual(q.routes, [id]);
  assert.equal(q.impacts.length, 1);
  assert.equal(q.impacts[0].before, previewDoctrineLoadout(p, { id }).after.combatPower);
  assert.deepEqual(q.before, q.after);
  const previous = previewDoctrineLoadout(p, { id });
  mark(p, offhand.slice(0, 4), arc);
  const next = previewDoctrineLoadout(p, { id });
  assert.equal(q.impacts[0].after, next.after.combatPower);
  assert.equal(applyDoctrineLoadout(p, { id, expected: previous }).reason, 'staleGear');
  assert.ok(applyDoctrineLoadout(p, { id, expected: next }).ok);
  assert.equal(computeMetaStats(p).resonance.overloadMult, GEAR_SETS[arc].bonus4.overloadMult);
  assert.equal(salvageGearItem(p, offhand[0]).reason, 'itemEquipped');
});

test('marked combat and off-field sets survive reload, manual backup and both compact formats', () => {
  const p = profile();
  const ids = equipSet(p);
  mark(p, ids.slice(0, 4), ice);
  mark(p, ids.slice(4), fire);
  const state = startRun({ stage: 205, seed: 91, profile: p, runId: 'resonance-save' });
  for (let i = 0; i < 15; ++i) step(state);
  const raw = exportRun(state);
  const expected = computeMetaStats(p);
  assert.equal(expected.resonance.frostburnMaxStacks, 2);
  assert.deepEqual(expected.resonance, raw.metaStats.resonance);
  const local = new Map();
  const storage = {
    getItem: key => local.get(key) ?? null,
    setItem: (key, text) => local.set(key, text),
    removeItem: key => local.delete(key),
  };
  const imported = importSave(exportSave(p, raw), storage);
  const offline = decodeSyncToken(encodeSyncToken(null, p));
  assert.ok(imported.ok && offline.ok);
  for (const source of [imported.profile, imported.run.profileSnapshot, offline.profile, compactTransferProfile(p)]) {
    const checked = validateProfile(source);
    assert.ok(checked.ok);
    assert.deepEqual(checked.value.gear, p.gear);
    assert.deepEqual(computeMetaStats(checked.value), expected);
  }
  for (const rogue of [null, {}, { ...expected.resonance, frostburnMaxStacks: 999 },
    { ...expected.resonance, unknown: 1 }, 'ice']) {
    const bad = structuredClone(raw);
    bad.metaStats.resonance = rogue;
    assert.ok(!validateRun(bad).ok);
  }
  delete raw.metaStats.resonance;
  assert.ok(!validateRun(raw).ok);
});

test('malformed, over-cap and pre-unlock imprints are rejected before installation', () => {
  const p = profile();
  const ids = [...equipSet(p), ...equipSet(p), ...equipSet(p)];
  mark(p, ids, ice);
  const extra = createGearItem(p, { slot: 'armor', rarity: 'epic' });
  assert.ok(validateProfile(p).ok);
  for (const invalid of [null, 'ice', {}, { setId: ice, index: -1 }, { setId: fire, index: 99 },
    { setId: 'constructor', index: 0 }, { setId: [arc], index: 0 }, { setId: gun, index: 0, free: true }]) {
    const bad = structuredClone(p);
    bad.gear.bag.find((item) => item.id === ids[0]).imprint = invalid;
    assert.ok(!validateProfile(bad).ok);
  }
  const badGate = structuredClone(p);
  badGate.campaign.highestCleared = 239;
  badGate.campaign.frontierTrials = [];
  badGate.campaign.frontierFeats = {};
  assert.ok(!validateProfile(badGate).ok);
  const native = structuredClone(p);
  native.gear.bag.find((piece) => piece.id === ids[0]).setId = ice;
  assert.ok(!validateProfile(native).ok);
  extra.imprint = { setId: arc, index: 0 };
  assert.ok(!validateProfile(p).ok);
});

test('each imprint has a real two-piece stat effect, and the complete set changes combat state', () => {
  for (const id of Object.keys(IMPRINT_GATES)) {
    const p = profile();
    const slots = equipSet(p);
    const original = structuredClone(p);
    const first = mark(p, slots.slice(0, 2), id);
    const pair = computeMetaStats(p);
    const partial = structuredClone(original);
    for (const part of partial.gear.bag) if (slots.slice(0, 2).includes(part.id)) part.subAffixes.pop();
    const base = computeMetaStats(partial);
    if (id === gun) {
      assert.ok(pair.critChance > base.critChance);
      assert.ok(pair.gunDmgPct > base.gunDmgPct);
    }
    if (id === fire) assert.ok(pair.elemDmg.fire > base.elemDmg.fire && pair.debuffDurationPct > base.debuffDurationPct);
    if (id === ice) assert.ok(pair.elemDmg.ice > base.elemDmg.ice && pair.debuffDmgPct > base.debuffDmgPct);
    if (id === arc) assert.ok(pair.elemDmg.electric > base.elemDmg.electric && pair.cdr > base.cdr);
    if (id === wind) assert.ok(pair.elemDmg.wind > base.elemDmg.wind && pair.eliteBossDmgPct > base.eliteBossDmgPct);
    if (id === wall) assert.ok(pair.wallMaxHp > base.wallMaxHp && pair.wallImmunityHits > base.wallImmunityHits);
    const final = mark(p, slots.slice(2, 4), id);
    const state = startRun({ profile: p, stage: 1, seed: 31 });
    assert.deepEqual(state.metaStats.resonance, computeMetaStats(p).resonance);
    assert.equal(computeGearSetBonuses(p).active.length, 2);
    assert.ok(restoreImprint(p, final).ok);
    assert.ok(restoreImprint(p, first).ok);
    assert.deepEqual(p, original);
  }
});
