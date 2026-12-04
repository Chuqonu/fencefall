import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, createProfile} from '../src/state.js';
import {exportRun, prepare} from '../src/engine.js';
import {applyDraftCard} from '../src/systems/hero.js';
import {exportSave, importSave} from '../src/storage.js';
import {CONTRACT_VERSION} from '../src/shared.js';

function memory() {
  const map = new Map();
  return {
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: k => map.delete(k),
  };
}

test('v4 rerollsLeft, learnedSkills, upgrades, wall immunity, manualAim, and targeting survive round-trip; invalid fields are rejected', () => {
  const profile = createProfile();
  const run = createRun({stage: 12, profile, runId: 'v4-roundtrip-check'});
  prepare(run);
  run.rerollsLeft = 2;
  run.fence.immunityHits = 3;
  run.fence.maxImmunityHits = 5;
  run.fence.shieldTimer = 2.5;
  run.hero.targeting = 'priority';
  run.slots[2].unit.targeting = 'priority';
  run.manualAim = {active: true, x: 210, y: 180};
  assert.equal(applyDraftCard(run, 'learn_thermobaric').ok, true);
  assert.equal(applyDraftCard(run, 'gun_volley').ok, true);
  run.hazards.push({
    id: 'h91',
    kind: 'fuel_fire',
    skillId: 'fuel_bomb',
    x: 130,
    y: 360,
    radius: 62,
    timer: 2.1,
    maxTimer: 4,
  });

  const save = exportSave(profile, exportRun(run));
  const restored = importSave(save, memory());
  assert.equal(restored.ok, true, restored.reason);
  assert.equal(restored.profile.version, CONTRACT_VERSION);
  assert.equal(restored.run.version, CONTRACT_VERSION);
  assert.equal(CONTRACT_VERSION, 4);
  for (const k of ['rerollsLeft', 'learnedSkills', 'upgrades', 'hazards', 'manualAim', 'hero', 'fence', 'slots']) {
    assert.deepEqual(restored.run[k], run[k], k);
  }
  assert.equal(restored.run.stageId, 'stage_12');
  assert.equal(restored.run.stageNumber, 12);
  assert.equal(restored.run.energy, undefined);
  assert.equal(restored.run.fieldSlots, undefined);

  // Invalid bounds / enums are strictly rejected
  const badRerolls = JSON.parse(save);
  badRerolls.run.rerollsLeft = -1;
  assert.equal(importSave(JSON.stringify(badRerolls), memory()).ok, false);

  const badSkill = JSON.parse(save);
  badSkill.run.learnedSkills = ['nonexistent_skill'];
  assert.equal(importSave(JSON.stringify(badSkill), memory()).ok, false);
});

test('v1, v2, and v3 profiles migrate cleanly to v4 while resetting legacy runs', () => {
  // v1 migration preserves coins, language, settledRuns, and converts permanent ranks into v4 mats/EXP
  const p1 = {
    version: 1,
    currency: 87,
    settings: {language: 'zh', sound: true, reducedMotion: false, difficulty: 'normal'},
    permanent: {damage: 2, haste: 1, vitality: 1},
    equipmentOwned: ['hawk_brace'],
    equipped: {weapon: 'hawk_brace', armor: null, charm: null},
    settledRuns: ['old-paid'],
    best: {},
  };
  const restored1 = importSave(JSON.stringify({format: 'fencefall-save', version: 1, profile: p1, run: {version: 1}}), memory());
  assert.equal(restored1.ok, true, restored1.reason);
  assert.equal(restored1.notice, 'legacyRunReset');
  assert.equal(restored1.run, null);
  assert.equal(restored1.profile.version, CONTRACT_VERSION);
  assert.equal(restored1.profile.currencies.coins, 87);
  assert.equal(restored1.profile.currency, 87);
  assert.equal(restored1.profile.settings.language, 'zh');
  assert.equal(restored1.profile.language, 'zh');
  assert.deepEqual(restored1.profile.settledRuns, ['old-paid']);
  assert.ok(restored1.profile.currencies.blueprints > 2, 'legacy permanent ranks converted into blueprints');
  assert.ok(restored1.profile.currencies.manuals > 2, 'legacy permanent ranks converted into manuals');

  // v2 migration preserves currency, starterClaimed, muted state while resetting legacy v2 run
  const p2 = {
    version: 2,
    currency: 145,
    starterClaimed: true,
    settings: {language: 'zh', sound: false, reducedMotion: true, difficulty: 'hard'},
    expeditions: {stage_1: {clears: 2, stars: 3}, stage_2: {clears: 1, stars: 2}},
    settledRuns: ['v2-run'],
  };
  const restored2 = importSave(JSON.stringify({format: 'fencefall-save', version: 2, profile: p2, run: {version: 2, energy: 40, fieldSlots: []}}), memory());
  assert.equal(restored2.ok, true, restored2.reason);
  assert.equal(restored2.notice, 'legacyRunReset');
  assert.equal(restored2.run, null);
  assert.equal(restored2.profile.version, CONTRACT_VERSION);
  assert.equal(restored2.profile.currencies.coins, 145);
  assert.equal(restored2.profile.currency, 145);
  assert.equal(restored2.profile.starterClaimed, true);
  assert.equal(restored2.profile.muted, true);
  assert.equal(restored2.profile.settings.sound, false);
  assert.equal(restored2.profile.settings.reducedMotion, true);
  assert.equal(restored2.profile.campaign.highestCleared, 2);
  assert.equal(restored2.profile.campaign.selectedStage, 3);
  assert.equal(restored2.profile.campaign.stars.stage_1, 3);
  assert.equal(restored2.profile.campaign.stars.stage_2, 2);

  // v3 migration upgrades cleanly to v4 with 20-stage history preserved into 200-stage campaign
  const p3 = {
    version: 3,
    currency: 620,
    starterClaimed: true,
    speed: 3,
    settings: {language: 'en', sound: true, reducedMotion: false, difficulty: 'normal'},
    expeditions: {stage_10: {clears: 1, stars: 3}},
    settledRuns: ['v3-run'],
  };
  const restored3 = importSave(JSON.stringify({format: 'fencefall-save', version: 3, profile: p3, run: {version: 3}}), memory());
  assert.equal(restored3.ok, true, restored3.reason);
  assert.equal(restored3.notice, 'legacyRunReset');
  assert.equal(restored3.run, null);
  assert.equal(restored3.profile.version, CONTRACT_VERSION);
  assert.equal(restored3.profile.currencies.coins, 620);
  assert.equal(restored3.profile.speed, 3);
  assert.equal(restored3.profile.campaign.highestCleared, 10);
  assert.equal(restored3.profile.campaign.selectedStage, 11);
});
