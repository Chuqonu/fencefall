import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, prepare, triggerOverdrive, setManualAim } from '../src/engine.js';
import { getStagePhases, getStageSpec } from '../src/data/expeditions.js';
import { getFrontierMarkers, readFortress, readTurnout } from '../src/data/frontier-restart-signals.js';
import { STEP } from '../src/shared.js';
import { validateRun } from '../src/storage.js';
import { spawnEnemy, updateMovement, applyKnockback, pullEnemyToward, teleportEnemyToSpawn } from '../src/systems/movement.js';
import { applyStatus } from '../src/systems/status.js';
import { addProjectile, applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import { getFrontierCue, getTrialFeats, updateFrontier } from '../src/systems/frontier.js';
import { updateWaves, MAX_LIVING_ENEMIES } from '../src/systems/waves.js';

const zone = s => s.systems.frontier;
const train = s => zone(s).train;
function tick(s, count = 1, movement = true) {
  while (count-- > 0) {
    s.time += STEP;
    if (movement) updateMovement(s, STEP);
    updateFrontier(s, STEP, applyWallDamage, addProjectile, damageEnemy);
  }
}
function wave(s, n) {
  s.time = getStagePhases(s.stageNumber)[n - 1].from + .7;
  s.director.queue.length = s.enemies.length = 0;
  s.director.nextWave = n - 1;
  s.wave.current = n;
  s.systems.waves = {};
  updateWaves(s, STEP);
}
function fresh(stage = 360, trial = true, n = 5) {
  const p = createProfile();
  p.campaign.highestCleared = stage;
  p.campaign.firstCleared['stage_' + stage] = true;
  const s = startRun({ profile: p, stage, seed: 42, trial, runId: 'train-' + stage });
  wave(s, n);
  assert.equal(s.trial, trial);
  return s;
}
function resume(s) {
  const check = validateRun(exportRun(s));
  assert.ok(check.ok, 'W' + s.wave.current + ': ' + check.reason);
  const restored = prepare(check.value);
  assert.ok(restored.paused);
  assert.deepEqual(zone(restored), zone(s));
  assert.deepEqual(getFrontierCue(restored, 'zh'), getFrontierCue(s, 'zh'));
  assert.deepEqual(getFrontierMarkers(restored), getFrontierMarkers(s));
  assert.deepEqual(getTrialFeats(restored), getTrialFeats(s));
  restored.paused = false;
  return restored;
}
function invalid(s, patch) {
  const save = exportRun(s);
  patch(zone(save), save);
  assert.equal(validateRun(save).ok, false);
}
function enter(s) {
  for (let n = 0; n < 150 && !train(s)?.action; n++) tick(s);
  assert.ok(train(s)?.action);
}
function hold(s, point, n) {
  setManualAim(s, true, point.x, point.y);
  tick(s, n);
}
const hit = (s, e, amount) => damageEnemy(s, e, amount, {
  skillId: 'gun', damageType: 'ice', hitsAir: true, noCrit: true, allowProcs: false,
});
const group = list => list.reduce((r, x) => (r[x.kind] = (r[x.kind] || 0) + (x.count || 1), r), {});

test('all forty train waves retain the original roster, total HP, quotas and supply budget', () => {
  for (let stage = 351; stage <= 360; stage++) {
    const stages = getStagePhases(stage);
    assert.equal(getStageSpec(stage).frontier.id, 'fortress');
    for (const n of [5, 10, 15, 20]) {
      const s = fresh(stage, false, n);
      const roster = [...s.enemies, ...s.director.queue];
      const expected = stages[n - 1].groups;
      assert.deepEqual(group(roster), group(expected));
      assert.equal(roster.reduce((total, e) => total + e.hp, 0), expected.reduce((total, e) => total + e.hp * e.count, 0));
      assert.equal(roster.filter(e => e.dropsRoulette).length, Number(n < 20));
      assert.equal(roster.length, s.wave.totalInWave);
      assert.equal(s.enemies.length, s.wave.spawned);
      assert.equal(s.enemies.filter(e => e.frontierCoupled).length, 3);
      assert.equal(new Set(s.enemies.map(e => e.id)).size, s.enemies.length);
      assert.equal(zone(s).trainCount, 1);
      assert.ok(readFortress(s).engine.isElite || readFortress(s).engine.isBoss);
      assert.equal(readFortress({ ...s, endless: true }), null);
      assert.deepEqual(getFrontierMarkers({ ...s, endless: true }), []);
      resume(s);
    }
  }
});

test('an articulated turn is continuous with reachable couplings, visible cars and actual wheel travel', () => {
  const s = fresh(360, true, 20);
  const rig = readFortress(s);
  assert.equal(rig.engine.kind, 'boss_harvester');
  const firstX = rig.ram.x;
  let vertical = false;
  for (let n = 0; n < 800 && train(s).turn < 1; n++) {
    const before = [rig.ram, rig.gun, rig.engine].map(e => [e.x, e.y, e.strideDistance]);
    updateMovement(s, STEP);
    for (const [i, e] of [rig.ram, rig.gun, rig.engine].entries()) {
      assert.deepEqual([e.prevX, e.prevY, e.prevStrideDistance], before[i]);
      const delta = Math.hypot(e.x - e.prevX, e.y - e.prevY);
      assert.ok(delta < 4);
      assert.ok(Math.abs(e.strideDistance - e.prevStrideDistance - delta) < 1e-6);
      assert.ok(e.x >= 20 && e.x <= 340);
    }
    if (Math.abs(train(s).turn - .5) < .02) vertical = true;
    if (rig.engine.y < 0) continue;
    const links = readFortress(s).links;
    assert.equal(links.length, 2);
    for (const l of links) {
      const wagon = rig[l.role];
      assert.equal(l.x, (wagon.x + rig.engine.x) / 2);
      assert.equal(l.y, (wagon.y + rig.engine.y) / 2);
      assert.equal(l.prevX, (wagon.prevX + rig.engine.prevX) / 2);
      assert.ok(Math.hypot(wagon.x - l.x, wagon.y - l.y) >= 27);
    }
  }
  assert.ok(vertical);
  assert.equal(train(s).turn, 1);
  assert.ok(Math.abs(rig.ram.x - firstX) > 200);
});

test('a freeze on one car stops the whole train. Detachment restores displacement without snapping', () => {
  let s = fresh();
  enter(s);
  const car = readFortress(s).ram;
  car.hitShield = 0;
  applyStatus(s, car, { type: 'freeze', duration: 2, skillId: 'gun' });
  assert.equal(applyKnockback(car, 55), false);
  assert.equal(pullEnemyToward(car, 56, 225, 30, 1), false);
  assert.equal(teleportEnemyToSpawn(s, car), false);
  const coords = () => s.enemies.filter(e => e.frontierCoupled).map(e => [e.x, e.y, e.strideDistance]);
  const still = coords();
  tick(s, 20);
  assert.deepEqual(coords(), still);
  const point = readFortress(s).links.find(l => l.role === 'ram');
  hold(s, point, 20);
  assert.ok(readFortress(s).links.find(l => l.role === 'ram').hold > .4);
  s = resume(s);
  hold(s, point, 25);
  const free = s.enemies.find(e => e.id === car.id);
  assert.equal(free.frontierCoupled, false);
  assert.equal(zone(s).manualStops, 1);
  assert.equal(free.x, car.x);
  assert.ok(teleportEnemyToSpawn(s, free));
});

test('the switch can be changed before arrival and retains its choice through save, pause and a fast kill', () => {
  let s = fresh(360, true, 4);
  assert.equal(readFortress(s).switches.length, 2);
  const left = readTurnout(s)[0], right = readTurnout(s)[1];
  assert.notEqual(left.role, right.role);
  hold(s, left, 20);
  const paused = structuredClone(zone(s));
  for (const pause of [{ hiddenPaused: true }, { paused: true }, { phase: 'draft' }]) {
    updateFrontier({ ...s, ...pause }, 1, applyWallDamage, addProjectile, damageEnemy);
    assert.deepEqual(zone(s), paused);
  }
  s = resume(s);
  hold(s, left, 21);
  assert.equal(zone(s).turnout.choice, left.role);
  hold(s, right, 41);
  assert.equal(zone(s).turnout.choice, right.role);
  setManualAim(s, false);
  tick(s, 6);
  assert.equal(readTurnout(s)[1].selected, true);
  assert.equal(getFrontierMarkers(s)[1].kind, 'ally');
  s = resume(s);
  wave(s, 5);
  const rig = readFortress(s);
  assert.equal(rig.switches.length, 0);
  rig.engine.hitShield = 0;
  hit(s, rig.engine, 1e11);
  assert.equal(zone(s).manualStops, 1);
  assert.equal(zone(s).preparedStops, 1);
  assert.equal(zone(s).aimedTrains, 1);
  assert.equal(zone(s).doubleBreaks, 1);
  assert.equal(zone(s).manualRoles, right.role === 'ram' ? 1 : 2);
  assert.equal(zone(s).train, null);
  tick(s, 240);
  assert.equal(zone(s).manualStops, 1);
});

test('unanswered weapons really fire and rush once. A timed boost and focused hits prevent both', () => {
  let s = fresh(360, true, 20);
  enter(s);
  assert.equal(train(s).action, 'gun');
  s = resume(s);
  tick(s, 265);
  assert.equal(zone(s).volleys, 1);
  assert.equal(s.projectiles.filter(p => p.owner === 'enemy').length, 5);
  tick(s, 294);
  assert.equal(zone(s).surges, 1);
  assert.ok(s.enemies.some(e => e.frontierRushUntil > s.time));
  assert.equal(zone(s).doubleBreaks, 0);
  s = resume(s);
  tick(s, 600);
  assert.equal(zone(s).volleys, 1);
  assert.equal(zone(s).surges, 1);

  const rapid = fresh(360, true, 20);
  enter(rapid);
  rapid.overdrive.charge = rapid.overdrive.maxCharge;
  assert.ok(triggerOverdrive(rapid).ok);
  tick(rapid);
  assert.equal(zone(rapid).gunStops, 1);
  const ram = readFortress(rapid).ram;
  ram.hitShield = 0;
  for (let n = 0; n < 3; n++) {
    setManualAim(rapid, true, ram.x, ram.y);
    hit(rapid, ram, 100);
    tick(rapid, 12);
  }
  assert.equal(zone(rapid).ramStops, 1);
  assert.equal(zone(rapid).doubleBreaks, 1);
  assert.equal(zone(rapid).manualStops, 1);
  assert.equal(zone(rapid).train, null);
  assert.equal(rapid.projectiles.filter(p => p.owner === 'enemy').length, 0);
  resume(rapid);
});

test('train saves reject forged controls, duplicate IDs, impossible count, aliases and wrong actor tags', () => {
  const control = fresh(360, true, 4);
  invalid(control, f => { f.turnout.wave = 10; });
  invalid(control, f => { f.turnout.choice = 'engine'; });
  invalid(control, f => { f.turnout.hold = .8; });
  const s = fresh();
  enter(s);
  resume(s);
  for (const patch of [{ trainCount: 3 }, { gunStops: 1 }, { manualStops: 3 }, { manualRoles: 7 }, { manualRoles: 3 },
    { preparedStops: 1 }, { railFlash: {} }]) invalid(s, f => Object.assign(f, patch));
  for (const patch of [{ id: 'e999999' }, { wave: 10 }, { action: 'engine' }, { turn: 4 },
    { boostUntil: s.time + 8 }, { wings: [null, null] }]) invalid(s, f => Object.assign(f.train, patch));
  invalid(s, f => { f.train.wings[0].id = f.train.wings[1].id; });
  invalid(s, f => { f.train.wings[0].role = f.train.wings[1].role; });
  invalid(s, f => { f.train.wings[0].hold = 2; });
  invalid(s, f => { f.train.entryAt = s.time + 5; });
  const early = structuredClone(s);
  delete zone(early).train.entryAt;
  resume(early);
  invalid(s, (f, run) => { run.enemies.find(e => e.id === f.train.id).frontierTrain = 'gun'; });
});

test('a full lane never creates extra carriages on top of the regular enemy cap', () => {
  const s = fresh(360, false, 1);
  s.enemies.length = s.director.queue.length = 0;
  s.time = getStagePhases(360)[4].from;
  s.director.nextWave = 4;
  for (let i = 0; i < MAX_LIVING_ENEMIES - 1; i++) spawnEnemy(s, 'walker', { x: 180, y: 150 });
  updateWaves(s, STEP);
  assert.ok(s.enemies.length <= MAX_LIVING_ENEMIES);
  assert.equal(zone(s).trainCount, 0);
  assert.ok(s.director.queue.length > 0);
});

test('a coupled engine and its active cars cannot disappear from a save and grant free stops', () => {
  const s = fresh();
  enter(s);
  for (const role of ['engine', 'ram', 'gun']) {
    const id = readFortress(s)[role].id;
    invalid(s, (_, snapshot) => {
      snapshot.enemies = snapshot.enemies.filter(e => e.id !== id);
    });
  }
});

test('minimum-damage hits resolve the coupling before an eliminated car is cleaned up', () => {
  const s = fresh();
  const ram = readFortress(s).ram;
  ram.hp = .8;
  const applied = damageEnemy(s, ram, .1, { isDot: true, damageType: 'physical' });
  assert.equal(applied, 1);
  assert.equal(ram.frontierCoupled, false);
  assert.equal(ram.dead, true);
  assert.equal(zone(s).ramStops, 1);
  s.enemies = s.enemies.filter(actor => actor.id !== ram.id);
  const restored = resume(s);
  tick(restored);
  assert.equal(zone(restored).ramStops, 1);
  assert.ok(readFortress(restored).gun);
});
