import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, step } from '../src/engine.js';
import { TOTAL_STAGES } from '../src/shared.js';
import {
  GEM_BAG_LIMIT, GEAR_BAG_LIMIT, createGemItem, createGearItem, equipGem, settleRun,
  washGem, resolveGemWash, synthesizeGems, computeMetaStats,
} from '../src/systems/progression.js';
import { getFrontierObjective } from '../src/systems/frontier.js';
import { configureDoctrine } from '../src/systems/doctrines.js';
import { exportSave, validateProfile, validateRun, importSave, loadProfile, loadRun } from '../src/storage.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';
import { pushAccountToGist } from '../src/cloud-sync.js';

function store() {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
}

test('a washed gem survives refresh and transfer without an extra charge or accidental synthesis', () => {
  const p = createProfile();
  const gems = Array.from({ length: 5 }, () => createGemItem(p, { rarity: 'epic', affixId: 'crit_rate' }));
  const [gem] = gems;
  p.currencies.washSolvent = 6;
  const opts = { previewOnly: true, rng: () => 0.34 };
  const preview = washGem(p, gem.id, opts);
  assert.ok(preview.ok, preview.reason);
  assert.equal(washGem(p, gem.id, opts).ok, false);
  assert.equal(p.currencies.washSolvent, 5);
  assert.equal(synthesizeGems(p, { bucket: gem.bucket, rarity: 'epic' }).ok, false);
  const local = store();
  assert.ok(importSave(exportSave(p, null), local).ok);
  const loaded = loadProfile(local);
  assert.deepEqual(loaded.gems.bag[0].pendingWash, gem.pendingWash);
  const copy = validateProfile(decodeSyncToken(encodeSyncToken(null, p)).profile).value;
  assert.deepEqual(copy.gems.bag[0].pendingWash, gem.pendingWash);
  assert.equal(resolveGemWash(copy, gem.id, true).newAffixId, preview.newAffixId);
  assert.equal(copy.currencies.washSolvent, 5);
  assert.equal(resolveGemWash(copy, gem.id, true).ok, false);
  assert.equal(resolveGemWash(loaded, gem.id, false).newAffixId, preview.oldAffixId);
  assert.equal(loaded.currencies.washSolvent, 5);
  assert.ok(synthesizeGems(loaded, { bucket: gem.bucket, rarity: 'epic' }).ok);
  gem.pendingWash.affixId = 'constructor';
  assert.equal(validateProfile(p).ok, false);
  gem.affixId = '__proto__';
  assert.equal(validateProfile(p).ok, false);
});

test('stale and wrapped item counters never collide with inventory IDs', () => {
  const p = createProfile();
  for (const [name, field, action] of [
    ['gear', 'nextGearId', createGearItem], ['gems', 'nextGemId', createGemItem],
  ]) {
    const first = action(p);
    const n = Number(first.id.split('_').at(-1));
    p[name][field] = n;
    const second = action(p);
    assert.notEqual(first.id, second.id);
    p[name][field] = 1e9;
    action(p);
    const bag = p[name].bag;
    assert.equal(new Set(bag.map((g) => g.id)).size, bag.length);
    assert.ok(validateProfile(p).ok);
  }
});

test('frontier objective pays once per stage across retries, late completion, export/import and endless', () => {
  const p = createProfile();
  p.campaign.highestCleared = 200;
  p.campaign.selectedStage = 201;
  function battle(runId, earned) {
    const s = startRun({ profile: p, stage: 201, seed: 17, runId });
    for (let i = 0; i < 40; ++i) step(s);
    const target = getFrontierObjective(s).target;
    s.systems.frontier.breaks = earned ? target : target - 1;
    s.phase = 'victory';
    s.wave.current = s.wave.cleared = 20;
    return s;
  }
  const missed = settleRun(p, battle('miss', false));
  assert.equal(missed.frontier.isNew, false);
  assert.deepEqual(p.campaign.frontierMedals, []);
  const s = battle('earned', true);
  const before = p.currencies.washSolvent;
  const first = settleRun(p, s);
  assert.ok(first.frontier.isNew);
  assert.equal(first.washSolvent, 2);
  assert.equal(p.currencies.washSolvent, before + 2);
  assert.deepEqual(p.campaign.frontierMedals, [201]);
  const local = store();
  assert.ok(importSave(exportSave(p, exportRun(s)), local).ok);
  const loaded = loadProfile(local);
  const resume = loadRun(local);
  const after = structuredClone(loaded);
  assert.equal(settleRun(loaded, resume).frontier.isNew, true);
  assert.deepEqual(loaded, after);
  const replay = settleRun(loaded, battle('again', true));
  assert.equal(replay.washSolvent, 0);
  assert.equal(replay.frontier.isNew, false);
  assert.deepEqual(loaded.campaign.frontierMedals, [201]);
  const endless = battle('endless', true);
  endless.endless = true;
  assert.equal(settleRun(loaded, endless).washSolvent, 0);
  for (const bad of [[201, 201], [202], [200], [NaN], {}, null]) {
    assert.equal(validateProfile({ ...p, campaign: { ...p.campaign, frontierMedals: bad } }).ok, false);
  }
  const invalid = exportRun(s);
  invalid.systems.frontier.heat = 1000;
  assert.equal(validateRun(invalid).ok, false);
});

test('full inventories and all medals fit compact v4 transfer, with zero real HTTP operations', async () => {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.commander = { level: 150, exp: 0 };
  p.campaign.highestCleared = p.campaign.selectedStage = TOTAL_STAGES;
  p.settings.expedition = 'stage_' + TOTAL_STAGES;
  for (let i = 1; i <= TOTAL_STAGES; ++i) {
    p.campaign.firstCleared['stage_' + i] = true;
    p.campaign.stars['stage_' + i] = 3;
    if (i > 200) p.campaign.frontierMedals.push(i);
    for (const route of Object.values(p.doctrines.routes)) route.stages.push(i);
  }
  configureDoctrine(p, { id: 'arc', page: 1, picks: [1, 1, 1, 1] });
  while (p.gear.bag.length < GEAR_BAG_LIMIT) createGearItem(p, { rarity: 'supreme' });
  while (p.gems.bag.length < GEM_BAG_LIMIT) createGemItem(p, { rarity: 'supreme' });
  p.gear.bag[0].baseAtk += 12;
  p.gear.bag[0].locked = true;
  p.currencies.washSolvent = 11;
  const gem = p.gems.bag[0];
  assert.ok(equipGem(p, gem.bucket, 0, gem.id).ok);
  assert.ok(washGem(p, gem.id, { previewOnly: true }).ok);
  for (let i = 0; i < 160; ++i) {
    const id = 'run-1700000000000-00000000-0000-4000-b000-' + i.toString().padStart(12, '0');
    p.settledRuns.push(id);
    p.settlementLedger[id] = { runId: id, result: 'victory', currency: 2100 };
  }
  const before = structuredClone(p);
  const packed = compactTransferProfile(p);
  assert.ok(Buffer.byteLength(JSON.stringify(packed)) < 255 * 1024);
  assert.deepEqual(packed.settledRuns, p.settledRuns.slice(-120));
  assert.deepEqual(packed.settlementLedger, {});
  assert.deepEqual(packed.doctrines, p.doctrines);
  assert.deepEqual(packed.campaign, p.campaign);
  const offline = decodeSyncToken(encodeSyncToken(null, p));
  assert.ok(offline.ok);
  const queued = [];
  const result = await pushAccountToGist({
    token: 'synthetic', gistId: 'fixture', code: 'GUEST', profile: p, updatedAt: 1700000000000,
    fetchImpl: async (_url, init) => {
      queued.push(JSON.parse(Object.values(JSON.parse(init.body).files)[0].content).profile);
      return { ok: true, status: 200, text: async () => '{"id":"fixture"}' };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(queued.length, 1);
  for (const item of [offline.profile, queued[0]]) {
    const checked = validateProfile(item);
    assert.equal(checked.ok, true, checked.reason);
    const restored = checked.value;
    assert.deepEqual(restored.gems, p.gems);
    assert.deepEqual(restored.gear, p.gear);
    assert.deepEqual(restored.campaign, p.campaign);
    assert.deepEqual(restored.doctrines, p.doctrines);
    assert.deepEqual(computeMetaStats(restored), computeMetaStats(p));
  }
  assert.deepEqual(p, before);
});
