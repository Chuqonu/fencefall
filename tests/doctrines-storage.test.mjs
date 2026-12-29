import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, step } from '../src/engine.js';
import { ARENA, TOTAL_STAGES } from '../src/shared.js';
import {
  GEM_BAG_LIMIT, GEAR_BAG_LIMIT, createGemItem, createGearItem, equipGem, settleRun,
  washGem, resolveGemWash, synthesizeGems, computeMetaStats, toggleGearLock, toggleGemLock,
} from '../src/systems/progression.js';
import { getFrontierObjective } from '../src/systems/frontier.js';
import { configureDoctrine } from '../src/systems/doctrines.js';
import { PLAN_CARDS } from '../src/systems/blueprints.js';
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
    s.systems.frontier.wave = 20;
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
  for (const card of PLAN_CARDS) p.blueprints.mastered[card.id] = TOTAL_STAGES;
  for (const style of Object.keys(p.blueprints.targets)) p.blueprints.targets[style] = PLAN_CARDS[0].id;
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
  assert.deepEqual(packed.settledRuns, p.settledRuns);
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
    assert.deepEqual(restored.blueprints, p.blueprints);
    assert.deepEqual(computeMetaStats(restored), computeMetaStats(p));
  }
  assert.deepEqual(p, before);
});

test('all chapter trials require a prior standard clear and grant one Supreme gem across repeats, transfer and endless', () => {
  const p = createProfile();
  p.campaign.highestCleared = TOTAL_STAGES;
  p.campaign.frontierTrials = [];
  for (let stage = 210; stage <= TOTAL_STAGES; stage += 10) {
    const make = (id) => {
      const s = startRun({ stage, profile: p, seed: 123, runId: id });
      s.trial = true;
      s.wave.current = s.wave.cleared = 20;
      s.phase = 'victory';
      return s;
    };
    const locked = make('locked-' + stage);
    assert.equal(validateRun(exportRun(locked)).ok, false);
    const before = structuredClone(p.currencies);
    assert.equal(settleRun(p, locked).coins, 0);
    assert.deepEqual(p.currencies, before);
    if (stage % 20 === 0) p.campaign.stars['stage_' + stage] = 2;
    else p.campaign.firstCleared['stage_' + stage] = true;

    const failed = make('failed-' + stage);
    failed.phase = 'defeat';
    assert.equal(settleRun(p, failed).trial.isNew, false);
    assert.equal(p.campaign.frontierTrials.includes(stage), false);

    const win = make('win-' + stage);
    assert.equal(validateRun(exportRun(win)).ok, true);
    const s = settleRun(p, win);
    assert.equal(s.trial.isNew, true);
    assert.equal(s.isFirstClear, false);
    assert.equal(s.trial.medals, stage / 10 - 20);
    assert.equal(s.gemDrops.find((g) => g.id === s.trial.gemId).rarity, 'supreme');
    const local = store();
    assert.ok(importSave(exportSave(p, exportRun(win)), local).ok);
    const restored = loadProfile(local);
    const loaded = loadRun(local);
    assert.equal(loaded.trial, true);
    assert.equal(settleRun(restored, loaded).trial.isNew, true);
    assert.deepEqual(restored.gems, p.gems);
    const repeat = make('repeat-' + stage);
    const r = settleRun(restored, repeat);
    assert.equal(r.trial.isNew, false);
    assert.equal(s.gemDrops.length, r.gemDrops.length + 1);
    const endless = make('endless-' + stage);
    endless.endless = true;
    assert.equal(settleRun(p, endless).coins, 0);
  }
  assert.deepEqual(p.campaign.frontierTrials, Array.from({ length: (TOTAL_STAGES - 200) / 10 }, (_, i) => 210 + i * 10));
  for (const invalid of [[211], [200], [260, 260], ['210'], [-1]]) {
    assert.equal(validateProfile({ ...p, campaign: { ...p.campaign, frontierTrials: invalid } }).ok, false);
  }
  const live = exportRun(startRun({ stage: 210, profile: p, seed: 11 }));
  for (const edit of [{ stageNumber: TOTAL_STAGES + 1 }, { stageNumber: 0 }, { stageNum: 1 },
    { stageId: 'stage_1' }, { expedition: 'stage_1' }, { trial: 1 }, { trial: 'true' }]) {
    assert.equal(validateRun({ ...live, ...edit }).ok, false);
  }
});

test('max-level and full-bag debrief reports only actual gains and does not silently destroy any gear', () => {
  const p = createProfile();
  p.commander.level = 150;
  p.campaign.highestCleared = 210;
  p.campaign.firstCleared.stage_210 = true;
  configureDoctrine(p, { id: 'guard' });
  while (p.gear.bag.length < GEAR_BAG_LIMIT) createGearItem(p, { rarity: 'legendary' });
  while (p.gems.bag.length < GEM_BAG_LIMIT) createGemItem(p, { rarity: 'legendary' });
  const s = startRun({ stage: 210, profile: p, runId: 'full' });
  s.trial = true;
  s.phase = 'victory';
  const before = structuredClone(p);
  const res = settleRun(p, s);
  assert.equal(res.trial.isNew, true);
  assert.equal(res.trial.gemId, null);
  assert.equal(res.trial.convertedCoins, 350);
  assert.equal(res.coins, p.currencies.coins - before.currencies.coins);
  assert.equal(res.forgingStones, p.currencies.forgingStones - before.currencies.forgingStones);
  assert.equal(res.exp, 0);
  assert.deepEqual(p.gear.bag, before.gear.bag);
  assert.deepEqual(p.gems.bag, before.gems.bag);
  assert.ok(validateProfile(p).ok);
});

test('old in-progress saves omit 128 duplicate reports from the battle copy while keeping owner history and paid IDs', () => {
  const p = createProfile();
  p.campaign.highestCleared = 200;
  const s = startRun({ profile: p, stage: 201, seed: 11 });
  const legacy = JSON.parse(exportSave(p, exportRun(s)));
  for (let n = 0; n < 128; ++n) {
    const id = 'prior-' + n;
    legacy.profile.settledRuns.push(id);
    legacy.profile.settlementLedger[id] = {
      runId: id, result: 'victory', currency: 54, coins: 54, name: 'prior'.repeat(100),
    };
  }
  legacy.run.profileSnapshot = structuredClone(legacy.profile);
  const local = store();
  const raw = JSON.stringify(legacy);
  const imported = importSave(raw, local);
  assert.ok(imported.ok);
  const owner = loadProfile(local);
  const loaded = loadRun(local);
  assert.deepEqual(owner.settlementLedger, legacy.profile.settlementLedger);
  assert.deepEqual(loaded.profileSnapshot.settledRuns, owner.settledRuns);
  assert.deepEqual(loaded.profileSnapshot.settlementLedger, {});
  assert.ok(exportSave(owner, loaded).length < raw.length * 0.7);
  const duplicate = startRun({ profile: owner, seed: 1, stage: 200, runId: 'prior-10' });
  duplicate.phase = 'victory';
  const before = structuredClone(owner);
  assert.equal(settleRun(owner, duplicate).coins, 54);
  assert.deepEqual(owner, before);
});

test('terminal loot, objectives and mastery extensions are safe before display, retaining minimal old receipts', () => {
  const p = createProfile();
  p.campaign.highestCleared = 240;
  p.campaign.firstCleared.stage_210 = true;
  assert.ok(configureDoctrine(p, { id: 'guard' }).ok);
  const state = startRun({ profile: p, stage: 210, seed: 404, trial: true });
  state.phase = 'victory';
  state.wave.current = state.wave.cleared = 20;
  settleRun(p, state);
  const original = exportRun(state);
  assert.ok(validateRun(original).ok);
  const storeNow = store();
  const text = exportSave(p, original);
  assert.ok(importSave(text, storeNow).ok);
  const restored = loadRun(storeNow);
  for (const change of [
    { gearDrops: [null] }, { gearDrops: [{ id: 'fake' }] }, { gemDrops: [null] },
    { gemDrops: [...original.settlement.gemDrops, ...original.settlement.gemDrops] },
    { masteredCards: 'invalid' }, { masteredCards: ['gun_dmg_amp'] }, { newlyUnlockedSkills: ['wrong'] },
    { doctrine: { id: 'fake' } }, { doctrine: { ...original.settlement.doctrine, unlockedNodes: [100] } },
    { frontier: { ...original.settlement.frontier, goal: null } }, { trial: { ...original.settlement.trial, stage: 220 } },
    { trial: { ...original.settlement.trial, affixId: 'constructor' } }, { stageNumber: 1 }, { stageId: 'stage_211' },
    { stars: 4 }, { coins: -1 }, { combatStats: 99 }, { skillDamage: [null] },
  ]) {
    const parsed = JSON.parse(text);
    Object.assign(parsed.run.settlement, change);
    const response = importSave(JSON.stringify(parsed), storeNow);
    assert.equal(response.reason, 'invalid_settlement', JSON.stringify(change));
  }
  assert.deepEqual(loadRun(storeNow), restored);
  const legacy = structuredClone(original);
  const { runId, currency, result, difficulty, time, kills, wave } = legacy.settlement;
  legacy.settlement = { runId, currency, result, difficulty, time, kills, wave };
  assert.ok(validateRun(legacy).ok);
});

test('untrusted effect records and first-frame iteration counts cannot overrun actual shot and wave limits', () => {
  const p = createProfile();
  p.campaign.highestCleared = 240;
  assert.ok(configureDoctrine(p, { id: 'breach', picks: [0, 0, 0, 1] }).ok);
  const s = startRun({ profile: p, stage: 5, seed: 25 });
  s.projectiles.push({ id: 'p401', kind: 'gun_bullet', skillId: 'gun', coeff: 0.28,
    x: 120, y: 210, life: 1.4, speed: 230, damage: 10, cryoShardCount: 4, splitCount: 4 });
  s.metaStats.gunVolleyBonus = 5;
  s.systems.waves = { pendingWaveClears: 1 };
  s.systems.skillQueue = [{ skillId: 'dry_ice', delay: 0.1 }];
  const ok = exportRun(s);
  assert.ok(validateRun(ok).ok);
  for (const corrupt of [
    (r) => { r.projectiles[0].cryoShardCount = 1e12; },
    (r) => { r.projectiles[0].splitCount = -1; },
    (r) => { r.metaStats.gunVolleyBonus = 1e12; },
    (r) => { r.systems.waves.pendingWaveClears = 1e12; },
    (r) => { r.systems.skillQueue = [null]; },
    (r) => { r.systems.skillQueue[0].delay = '1e200'; },
    (r) => { r.effects = [null]; },
    (r) => { r.hazards = [null]; },
    (r) => { r.clouds = [null]; },
  ]) {
    const copy = structuredClone(ok);
    corrupt(copy);
    assert.equal(validateRun(copy).ok, false, String(corrupt));
  }
});

test('locking or reworking new loot cannot rewrite a paid receipt in the battle or the owner ledger', () => {
  const owner = createProfile();
  owner.campaign.highestCleared = 210;
  owner.campaign.firstCleared.stage_210 = true;
  owner.currencies.washSolvent = 120;
  const run = startRun({ profile: owner, stage: 210, trial: true, seed: 19, runId: 'record-210' });
  run.wave.current = run.wave.cleared = 20;
  run.phase = 'victory';
  const receipt = settleRun(owner, run);
  const original = structuredClone(receipt);
  const gearId = receipt.gearDrops[0].id, gemId = receipt.trial.gemId;
  assert.ok(toggleGearLock(owner, gearId).ok);
  assert.ok(washGem(owner, gemId, { rng: () => 0.25 }).ok);
  assert.ok(toggleGemLock(owner, gemId).ok);
  assert.notEqual(owner.gems.bag.find((g) => g.id === gemId).affixId, original.trial.affixId);
  assert.deepEqual(run.settlement, original);
  assert.deepEqual(owner.settlementLedger[run.runId], original);
  const current = importSave(exportSave(owner, exportRun(run)), store());
  assert.ok(current.ok);
  assert.deepEqual(settleRun(current.profile, current.run), original);
});

test('a non-endless live battle cannot inherit a result that blocks every future draft', () => {
  const owner = createProfile();
  const run = startRun({ profile: owner, seed: 32, runId: 'live-result' });
  run.phase = 'victory';
  run.wave.current = run.wave.cleared = 20;
  settleRun(owner, run);
  const next = exportRun(run);
  next.phase = 'playing';
  assert.equal(validateRun(next).reason, 'invalid_settlement');
  next.endless = true;
  assert.ok(validateRun(next).ok);
  next.phase = 'defeat';
  assert.ok(validateRun(next).ok);
  next.endless = false;
  assert.equal(validateRun(next).reason, 'invalid_settlement');
});

test('wall injury recap accepts old and partial runs and bounds each damage source', () => {
  const raw = exportRun(startRun({ stage: 1, seed: 11, profile: createProfile('zh'), runId: 'injury-1' }));
  raw.stats ??= {};
  delete raw.stats.wallLoss;
  assert.ok(validateRun(raw).ok);
  for (const loss of [{}, { partial: false }, { melee: 0, blast: 1e12, partial: true },
    { melee: 120, ranged: 18, blast: 110, burn: 40, other: 1, partial: false }]) {
    raw.stats.wallLoss = loss;
    const checked = validateRun(raw);
    assert.ok(checked.ok);
    assert.deepEqual(checked.value.stats.wallLoss, loss);
  }
  for (const loss of [null, [], 0, true, '0', { partial: 0 }, { partial: null }, { walls: 1 },
    { melee: -1 }, { blast: 0.6 }, { burn: 1e12 + 1 }, { other: [] }, { ranged: '1' },
    { other: Infinity }, { melee: NaN }, { ranged: null }, { melee: 1, partial: 'yes' }]) {
    raw.stats.wallLoss = loss;
    assert.ok(!validateRun(raw).ok);
  }
});

test('sparse and mismatched historical receipts never corrupt a restored battle or pay twice', () => {
  const p = createProfile();
  const runId = 'restored-paid';
  const first = startRun({ profile: p, stage: 1, seed: 45, runId });
  first.phase = 'victory';
  const receipt = settleRun(p, first);
  const minimal = { runId, currency: receipt.currency, result: receipt.result, coins: receipt.coins };
  for (const [row, amount] of [
    [minimal, receipt.coins],
    [receipt, receipt.coins],
    [{ ...receipt, gearDrops: [null] }, 0],
    [{ ...receipt, gemDrops: [{}] }, 0],
    [{ ...receipt, masteredCards: ['not-a-card'] }, 0],
    [{ ...receipt, wave: 1e10 }, 0],
    [{ ...receipt, stageNumber: 2, stageId: 'stage_2' }, 0],
    [{ ...receipt, difficulty: 'veteran' }, 0],
    [{ ...receipt, result: 'defeat' }, 0],
    [{ ...receipt, stageId: 'stage_2' }, 0],
  ]) {
    const raw = structuredClone(p);
    raw.settlementLedger[runId] = row;
    const loaded = validateProfile(raw);
    assert.ok(loaded.ok);
    const owner = loaded.value;
    const before = structuredClone(owner);
    const replay = startRun({ profile: owner, stage: 1, seed: 45, runId });
    replay.phase = 'victory';
    const again = settleRun(owner, replay);
    assert.equal(again.coins, amount);
    assert.ok(validateRun(exportRun(replay)).ok);
    assert.deepEqual(owner, before);
    const stored = importSave(exportSave(owner, exportRun(replay)), store());
    assert.ok(stored.ok);
    const settled = structuredClone(stored.profile);
    settleRun(stored.profile, stored.run);
    assert.deepEqual(stored.profile, settled);
  }
  const ambiguous = structuredClone(p);
  ambiguous.settledRuns = [];
  ambiguous.settlementLedger[runId].gemDrops = [null];
  assert.ok(!validateProfile(ambiguous).ok);
});

test('manual targeting round trips live V14 coordinates and rejects invalid held input and gunner modes', () => {
  const base = exportRun(startRun({ profile: createProfile(), stage: 1, seed: 73, runId: 'manual-aim' }));
  for (const aim of [
    { active: true, x: 0, y: 0 }, { active: true, x: ARENA.width, y: ARENA.fenceY },
    { active: false, x: 29.75, y: 55.5 },
  ]) {
    const checked = validateRun({ ...base, manualAim: aim });
    assert.ok(checked.ok);
    assert.deepEqual(checked.value.manualAim, aim);
  }
  for (const invalid of [true, null, [], { active: 1 }, { active: 'false' }, { active: null },
    { x: null }, { x: {} }, { x: -1 }, { x: ARENA.width + 1 }, { y: '110' }, { y: ARENA.fenceY + 1 }]) {
    assert.ok(!validateRun({ ...base, manualAim: invalid }).ok);
  }
  for (const invalid of [{ targeting: 0 }, { targeting: 'elite' }, { x: '180' },
    { y: ARENA.height + 1 }, { angle: null }]) {
    assert.ok(!validateRun({ ...base, hero: { ...base.hero, ...invalid } }).ok);
  }
  const partial = { active: true };
  const repaired = validateRun({ ...base, manualAim: partial });
  assert.deepEqual(repaired.value.manualAim, { ...partial, x: ARENA.heroX, y: ARENA.fenceY / 2 });
  assert.deepEqual(partial, { active: true });
});
