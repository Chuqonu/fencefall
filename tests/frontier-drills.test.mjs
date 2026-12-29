import test from 'node:test';
import assert from 'node:assert/strict';
import { startRun, triggerOverdrive, exportRun, prepare } from '../src/engine.js';
import { validateRun } from '../src/storage.js';
import { getStageSpec, getStagePhases, TOTAL_STAGES } from '../src/data/expeditions.js';
import { getFrontierTrial, isFrontierTrialUnlocked } from '../src/data/frontier.js';
import { updateWaves } from '../src/systems/waves.js';
import { addProjectile, applyWallDamage, damageEnemy, updateCombat } from '../src/systems/combat.js';
import { getFrontierCue, updateFrontier } from '../src/systems/frontier.js';
import { STEP } from '../src/shared.js';

const COUNTERS = [
  [35, 'physical', 'wind'],
  [40, 'ice', 'physical'],
  [45, 'fire', 'electric'],
  [50, 'energy', 'ice'],
];

function begin(stage) {
  const s = startRun({ stage, seed: 541 });
  s.director.nextWave = 19;
  s.time = getStagePhases(stage).at(-1).from + .5;
  updateWaves(s, STEP);
  const boss = s.enemies.find(e => e.isBoss);
  assert.equal(boss.kind, getStageSpec(stage).boss);
  boss.y = 120;
  updateFrontier(s, STEP, applyWallDamage, addProjectile);
  s.time += 3;
  updateFrontier(s, STEP, applyWallDamage, addProjectile);
  return { s, boss };
}

function hit(s, e, type) {
  damageEnemy(s, e, 25, {skillId:'gun', damageType:type, noCrit:true, allowProcs:false});
}

test('the four armor drills respect nonzero resistance and can be countered with damage or Overdrive', () => {
  for (const [stage, blocked, counter] of COUNTERS) {
    for (const useOD of [true, false]) {
      const { s, boss } = begin(stage);
      assert.equal(getFrontierCue(s, 'zh').tone, 'danger');
      const initial = boss.hp;
      for (let i = 0; i < 6; ++i) hit(s, boss, blocked);
      assert.ok(boss.hp < initial && boss.hp > initial - 6 * 25);
      assert.equal(boss.counterHits, 0);
      if (useOD) {
        s.overdrive.charge = 100;
        assert.equal(triggerOverdrive(s).ok, true);
        updateFrontier(s, STEP, applyWallDamage, addProjectile);
      } else {
        hit(s, boss, counter);
        hit(s, boss, counter);
        assert.equal(getFrontierCue(s, 'en').tone, 'danger');
        hit(s, boss, counter);
      }
      assert.equal(getFrontierCue(s, 'en').tone, 'success');
      assert.equal(s.projectiles.length, 0);
      assert.equal(boss.frontierPriority, false);
      s.endless = true;
      assert.equal(getFrontierCue(s), null);
    }
  }
});

test('uncountered armor drill fires real projectiles that survive a paused save and hit through ordinary wall rules', () => {
  const { s } = begin(35);
  s.time += 4.5;
  updateFrontier(s, STEP, applyWallDamage, addProjectile);
  assert.equal(s.projectiles.length, 6);
  assert.ok(s.projectiles.every(p => p.owner === 'enemy' && p.vy > 0));
  const save = validateRun(exportRun(s));
  assert.ok(save.ok, save.reason);
  const next = prepare(save.value);
  next.paused = false;
  next.fence.immunityHits = 1;
  const starting = next.fence.hp;
  assert.equal(next.fence.hp, next.fence.maxHp);
  for (let i = 0; i < 160; ++i) {
    next.time += STEP;
    updateCombat(next, STEP);
  }
  assert.equal(next.fence.immunityHits, 0);
  assert.ok(next.fence.hp > starting * 0.65 && next.fence.hp < starting);
});

test('only real sector finales with clear evidence unlock a trial', () => {
  for (let stage = 210; stage <= TOTAL_STAGES; stage += 10) {
    const profile = { campaign: { highestCleared: TOTAL_STAGES, stars: {}, firstCleared: {} } };
    const c = profile.campaign;
    const trial = getFrontierTrial(stage);
    assert.ok(trial && trial.hint.en && trial.hint.zh && trial.counter.en && trial.counter.zh);
    assert.equal(isFrontierTrialUnlocked(profile, stage), false);
    c.stars[stage] = 2;
    assert.equal(isFrontierTrialUnlocked(profile, stage), true);
    delete c.stars[stage];
    c.firstCleared['stage_' + stage] = true;
    assert.equal(isFrontierTrialUnlocked(profile, stage), true);
    c.highestCleared = stage - 1;
    assert.equal(isFrontierTrialUnlocked(profile, stage), false);
  }
  for (const x of [1, 200, 201, 211, 259, 261, 271, 299, 301, TOTAL_STAGES + 1, TOTAL_STAGES + 10, NaN, '210', null, {}, []]) {
    assert.equal(getFrontierTrial(x), null);
  }
});

test('a legitimate star on either legacy key survives an empty or invalid counterpart', () => {
  for (const invalid of [0, -1, 4, 1.5, '2', false, null, {}, []]) {
    const p = { campaign: { highestCleared: 210, stars: { 210: invalid, stage_210: invalid } } };
    assert.equal(isFrontierTrialUnlocked(p, 210), false);
    p.campaign.stars[210] = 2;
    assert.equal(isFrontierTrialUnlocked(p, 210), true);
    p.campaign.stars = { 210: invalid, stage_210: 1 };
    assert.equal(isFrontierTrialUnlocked(p, 210), true);
    p.campaign.highestCleared = 209;
    assert.equal(isFrontierTrialUnlocked(p, 210), false);
  }
});
