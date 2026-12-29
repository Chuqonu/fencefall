import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, exportRun, prepare, startRun } from '../src/engine.js';
import { getStagePhases, getStageSpec, TOTAL_STAGES } from '../src/data/expeditions.js';
import { STEP } from '../src/shared.js';
import { validateRun } from '../src/storage.js';
import { addProjectile, applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import { getTrialFeats, getTrialRecord, updateFrontier } from '../src/systems/frontier.js';
import { updateWaves } from '../src/systems/waves.js';

function battle(stage, view) {
  const profile = createProfile();
  profile.campaign.highestCleared = stage;
  profile.campaign.firstCleared['stage_' + stage] = true;
  const s = startRun({ profile, stage, trial: true, seed: 11, runId: 'check-' + stage });
  assert.equal(s.trial, true);
  if (view) {
    s.systems.frontier = { id: getStageSpec(stage).frontier.id, wave: 20, volleys: 0, ...view };
    s.wave.current = s.systems.frontier.wave;
  }
  return s;
}

const clear = feats => feats.every(f => !Object.hasOwn(f, 'blocked'));

test('previews, records, unopened stages, new runs, finished runs and Endless never get live warnings', () => {
  for (let n = 210; n <= TOTAL_STAGES; n += 10) {
    const s = battle(n);
    assert.ok(clear(getTrialFeats(n)));
    assert.ok(clear(getTrialRecord(s.profileSnapshot, n)));
    assert.ok(clear(getTrialFeats(s)));
    s.time = getStagePhases(n)[0].from + .1;
    updateWaves(s, STEP);
    assert.ok(clear(getTrialFeats(s)));
  }
  const lost = battle(310, { lost: 1, delivered: 3, crabCut: false });
  assert.ok(!clear(getTrialFeats(lost)));
  for (const phase of ['victory', 'defeat', 'abandon']) assert.ok(clear(getTrialFeats({ ...lost, phase })));
  assert.equal(getTrialFeats({ ...lost, trial: false }), null);
  assert.equal(getTrialFeats({ ...lost, endless: true }), null);
  delete lost.profileSnapshot.campaign.firstCleared.stage_310;
  assert.equal(getTrialFeats(lost), null);
});

test('a lost opportunity is specific, bilingual and read-only even while a choice panel is open', () => {
  for (const [stage, slot, patch, id, wave = 20] of [
    [230, 1, { bossAction: { kind: 'prism', count: 2, result: 'missed' } }, 'prism'],
    [250, 1, { bossAction: { kind: 'valve', result: 'missed' } }, 'valve'],
    [260, 1, { blockMask: 13 }, 'sector', 10],
    [300, 1, { blockMask: 11 }, 'module', 15],
    [310, 1, { lost: 1, review: { truckLost: { count: 1, wave: 13 } } }, 'truck', 13],
    [310, 2, { hookWave: 20, hook: null, crabCut: false }, 'claw'],
    [310, 2, { delivered: 4, lost: 0, activeCuts: 1, crabCut: true }, 'brace'],
    [320, 2, { boostedBursts: 2, lensWave: 20, queenUses: 2, lens: { echo: true } }, 'lens'],
    [330, 1, { interrupts: 3, volleys: 1, backwashes: 1 }, 'surge'],
    [330, 2, { interrupts: 3, steered: 0 }, 'rudder'],
    [340, 2, { podGuided: 2, liftWave: 20, queenPods: 2, pod: { phase: 'drop' } }, 'pod'],
    [350, 1, { interrupts: 13, scrapWave: 20, scraps: [{}] }, 'scrap'],
    [350, 2, { manualTriples: 2, scrapWave: 20, scraps: [{}, {}] }, 'scrap'],
    [360, 1, { surges: 1, review: { ramRush: { count: 1, wave: 5 } } }, 'weapon', 5],
    [360, 2, { trainWave: 15, aimedTrains: 1 }, 'train'],
  ]) {
    const s = battle(stage, patch);
    const before = structuredClone(s);
    const feat = getTrialFeats(s)[slot];
    assert.equal(feat.met, false);
    assert.equal(feat.achieved, false);
    assert.equal(feat.blocked?.id, id, 'stage ' + stage);
    assert.equal(feat.blocked.wave, wave);
    for (const lang of ['zh', 'en']) {
      assert.ok(feat.blocked.label[lang].length);
      assert.ok(feat.blocked.hint[lang].length);
    }
    assert.deepEqual(getTrialFeats({ ...s, paused: true })[slot], feat);
    assert.deepEqual(getTrialFeats({ ...s, phase: 'draft' })[slot], feat);
    assert.deepEqual(s, before);
  }
});

test('the final live hook, mine, echo, pod, scrap and train all count as remaining chances', () => {
  for (const [stage, patch] of [
    [230, { bossAction: { kind: 'prism', count: 2, result: 'active' } }],
    [250, { bossAction: { kind: 'valve', result: 'active' } }],
    [260, { wave: 5, blockMask: 0 }],
    [300, { wave: 15, blockMask: 3 }],
    [310, { hookWave: 20, hook: { crab: true }, crabCut: false, delivered: 3, lost: 0 }],
    [320, { lensWave: 20, queenUses: 1, lens: {}, multiBursts: 1, boostedBursts: 2 }],
    [320, { lensWave: 20, queenUses: 2, lens: { echo: true }, multiBursts: 2, boostedBursts: 3 }],
    [330, { interrupts: 5, backwashes: 2, steered: 3, mine: { id: 'sluice-6' } }],
    [340, { liftWave: 18, queenPods: 0, pod: {}, podGuided: 1, podClusters: 0 }],
    [340, { liftWave: 20, queenPods: 2, pod: {}, podGuided: 3, podClusters: 2 }],
    [350, { interrupts: 12, scrapWave: 18, scraps: [{}], manualTriples: 2 }],
    [360, { trainWave: 20, train: {}, aimedTrains: 2, doubleBreaks: 3 }],
  ]) {
    assert.ok(clear(getTrialFeats(battle(stage, patch))), 'premature block on stage ' + stage);
  }
});

test('a real escaped mine survives a reload, closes only Helmsman and preserves numeric budget warnings', () => {
  const s = battle(330);
  s.time = getStagePhases(330)[1].from + 2;
  s.director.nextWave = 1;
  s.wave.current = 2;
  updateWaves(s, STEP);
  s.enemies = [];
  for (let i = 0; i < 440; i++) {
    s.time += STEP;
    updateFrontier(s, STEP, applyWallDamage, addProjectile, damageEnemy);
  }
  const f = getTrialFeats(s);
  assert.equal(f[1].blocked, undefined);
  assert.equal(f[2].blocked.id, 'mine');
  assert.equal(f[2].blocked.wave, 2);
  const saved = exportRun(s);
  assert.equal(JSON.stringify(saved).includes('"blocked":{'), false);
  const loaded = validateRun(saved);
  assert.ok(loaded.ok, loaded.reason);
  const restored = prepare(loaded.value);
  assert.ok(restored.paused);
  assert.deepEqual(getTrialFeats(restored), f);
  restored.overdrive.uses = 3;
  assert.equal(getTrialFeats(restored)[2].blocked, undefined);
  assert.equal(getTrialFeats(restored)[2].met, false);
});
