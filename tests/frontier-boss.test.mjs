import test from 'node:test';
import assert from 'node:assert/strict';
import { STEP } from '../src/shared.js';
import {
  createProfile, exportRun, prepare, setManualAim, startRun, triggerOverdrive,
} from '../src/engine.js';
import { getStagePhases } from '../src/data/expeditions.js';
import { validateRun } from '../src/storage.js';
import { updateWaves } from '../src/systems/waves.js';
import { addProjectile, applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import { getFrontierCue, getFrontierReview, updateFrontier } from '../src/systems/frontier.js';

function bossAt(stage, trial = false) {
  const profile = createProfile('en', { nowMs: 1700000000000 });
  profile.campaign.highestCleared = stage;
  profile.campaign.firstCleared['stage_' + stage] = true;
  const s = startRun({ stage, trial, profile, seed: 11, runId: 'boss-' + stage });
  s.director.nextWave = 19;
  s.time = getStagePhases(stage)[19].from + .5;
  updateWaves(s, STEP);
  assert.equal(s.trial, trial);
  assert.ok(boss(s));
  boss(s).y = 20;
  return s;
}
const boss = s => s.enemies.find(e => e.isBoss);
const action = s => s.systems.frontier?.bossAction;
function tick(s, dt = STEP) {
  s.time += dt;
  updateFrontier(s, dt, applyWallDamage, addProjectile);
}
function hit(s, damageType, options = {}) {
  const e = boss(s);
  const hp = e.hp;
  damageEnemy(s, e, 1000, {
    damageType, skillId: 'gun', hitsAir: true, noCrit: true, allowProcs: false, noReactions: true, ...options,
  });
  return hp - e.hp;
}
function reload(s) {
  const saved = validateRun(exportRun(s));
  assert.ok(saved.ok, saved.reason);
  const copy = prepare(saved.value);
  assert.deepEqual(action(copy), action(s));
  assert.deepEqual(getFrontierCue(copy), getFrontierCue(s));
  copy.paused = false;
  return copy;
}
function charge(s) {
  s.overdrive.charge = s.overdrive.maxCharge;
  assert.ok(triggerOverdrive(s).ok);
  tick(s);
}

test('the pilot signals once after crossing the harbor line, with electric, manual and Overdrive counters', () => {
  const s = bossAt(220);
  charge(s); // Stop the ordinary wave 20 tide.
  assert.equal(s.systems.frontier.tideAt, 0);
  boss(s).y = 41;
  tick(s, 2);
  assert.equal(action(s), undefined);
  boss(s).y = 43;
  tick(s);
  assert.match(getFrontierCue(s).label, /Siren/);
  const auto = reload(s);
  const late = reload(s);
  const burst = reload(s);
  for (const item of [s, auto]) {
    if (item === s) setManualAim(item, true, boss(item).x, boss(item).y);
    for (let n = 0; n < 3; n++) {
      hit(item, item === s ? 'physical' : 'electric');
      hit(item, 'electric');
      assert.equal(action(item).count, n + 1, 'one token per volley');
      tick(item, .21);
    }
    assert.equal(action(item).result, 'countered');
    assert.equal(item.systems.frontier.interrupts, 2);
    assert.equal(item.systems.frontier.tideAt, 0);
    tick(item, 6);
    assert.equal(item.systems.frontier.tideAt, 0);
    assert.equal(reload(item).projectiles.length, 0);
  }
  burst.overdrive.activeTimer = 0;
  charge(burst);
  assert.equal(action(burst).result, 'countered');
  hit(late, 'physical');
  tick(late, 4);
  assert.equal(action(late).result, 'missed');
  assert.equal(late.systems.frontier.surges, 1);
  assert.equal(late.projectiles.length, 8);
  assert.match(getFrontierReview({ ...late, phase: 'defeat' }).hint.en, /electric|aim/i);
});

test('the third direct type on the first prism break weakens elemental armor without double-counting resistance bypass', () => {
  const s = bossAt(230);
  hit(s, 'physical');
  assert.equal(action(s), undefined);
  hit(s, 'fire');
  assert.deepEqual(action(s).pair, ['physical', 'fire']);
  assert.equal(action(s).count, 2);
  assert.match(getFrontierCue(s).label, /2\/3/);
  hit(s, 'fire');
  hit(s, 'ice', { isDot: true });
  assert.equal(action(s).count, 2);
  const late = reload(s);
  hit(s, 'electric');
  assert.equal(action(s).result, 'countered');
  assert.equal(action(s).count, 3);
  assert.match(getFrontierCue(s).label, /inverted/i);
  const restored = reload(s);
  const plain = structuredClone(restored);
  delete plain.systems.frontier.bossAction;
  for (const type of ['fire', 'ice', 'electric', 'wind', 'energy']) {
    const base = hit(plain, type);
    assert.ok(Math.abs(hit(restored, type) / base - 3) < .001);
  }
  assert.equal(hit(restored, 'physical'), hit(plain, 'physical'));
  assert.equal(hit(restored, 'fire', { isDot: true }), hit(plain, 'fire', { isDot: true }));
  assert.equal(hit(restored, 'fire', { trueDamage: true }), hit(plain, 'fire', { trueDamage: true }));
  restored.metaStats.ignoreResistChance = plain.metaStats.ignoreResistChance = 1;
  assert.equal(hit(restored, 'ice'), hit(plain, 'ice'));
  tick(s, 4.1);
  assert.ok(action(s).openUntil < s.time);
  tick(late, 1.7);
  hit(late, 'electric');
  assert.equal(action(late).result, 'missed');
  assert.equal(reload(late).systems.frontier.bossAction.openUntil, undefined);
});

test('the furnace valve uses actual direct hits or Overdrive, while Steam Tide cannot multiply both heat sources', () => {
  const s = bossAt(250);
  tick(s);
  assert.equal(action(s), undefined);
  boss(s).y = 32;
  tick(s);
  const oldHeat = s.systems.frontier.heat;
  const danger = reload(s);
  const od = reload(s);
  tick(s, 1);
  assert.ok(s.systems.frontier.heat - oldHeat > 20);
  hit(s, 'fire');
  hit(s, 'electric', { isDot: true });
  assert.equal(action(s).count, 0);
  for (let n = 0; n < 4; n++) {
    hit(s, n % 2 ? 'ice' : 'electric');
    hit(s, 'electric');
    assert.equal(action(s).count, n + 1);
    tick(s, .2);
  }
  assert.equal(action(s).result, 'countered');
  assert.equal(reload(s).systems.frontier.meltdowns, 0);
  charge(od);
  assert.equal(action(od).result, 'countered');
  tick(danger, 5);
  assert.equal(danger.systems.frontier.meltdowns, 1);
  assert.equal(action(danger).result, 'missed');
  const storm = bossAt(250, true);
  boss(storm).y = 100;
  tick(storm, 2.7);
  assert.ok(action(storm));
  storm.systems.frontier.heat = 1;
  tick(storm, .5);
  assert.ok(Math.abs(storm.systems.frontier.heat - 18) < .0001);
});

test('boss state rejects incompatible stages, duplicate colors, future records and forged hit counts', () => {
  const s = bossAt(230);
  hit(s, 'physical');
  hit(s, 'energy');
  for (const patch of [
    { kind: 'siren' }, { id: 'echo' }, { result: 'countered' }, { pair: ['ice', 'ice'] },
    { count: -1 }, { count: 15 }, { next: 1e7 }, { started: s.time + .1 }, { openUntil: 1e8 },
  ]) {
    const run = exportRun(s);
    Object.assign(run.systems.frontier.bossAction, patch);
    assert.equal(validateRun(run).ok, false, JSON.stringify(patch));
  }
  delete s.systems.frontier.bossAction;
  assert.ok(reload(s));
});

