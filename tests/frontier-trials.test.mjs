import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, exportRun, prepare, startRun, triggerOverdrive } from '../src/engine.js';
import { validateRun } from '../src/storage.js';
import { getStagePhases } from '../src/data/expeditions.js';
import { updateWaves } from '../src/systems/waves.js';
import { addProjectile, applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { getFrontierCue, getFrontierObjective, updateFrontier } from '../src/systems/frontier.js';
import { STEP } from '../src/shared.js';

function trialAt(stage, wave, trial = true) {
  const profile = createProfile();
  profile.campaign.highestCleared = stage;
  profile.campaign.firstCleared['stage_' + stage] = true;
  const s = startRun({ stage, trial, profile, seed: 50, runId: 'test-' + stage });
  assert.equal(s.trial, trial);
  s.time = getStagePhases(stage)[wave - 1].from + (wave === 20 ? .5 : 0);
  s.director.nextWave = wave - 1;
  s.wave.current = wave;
  updateWaves(s, STEP);
  for (const e of s.enemies) e.y = 100;
  return s;
}

function tick(s, dt = STEP) {
  s.time += dt;
  updateFrontier(s, dt, applyWallDamage, addProjectile);
}

function direct(s, e, damageType, amount = 100) {
  return damageEnemy(s, e, amount, { damageType, skillId: 'gun', noCrit: true, allowProcs: false });
}

function charge(s) {
  s.overdrive.charge = 100;
  assert.equal(triggerOverdrive(s).ok, true);
  tick(s);
}

function resume(s) {
  const saved = validateRun(exportRun(s));
  assert.ok(saved.ok, saved.reason);
  const loaded = prepare(saved.value);
  assert.equal(loaded.trial, true);
  assert.equal(loaded.paused, true);
  assert.deepEqual(loaded.systems.frontier, s.systems.frontier);
  assert.deepEqual(getFrontierCue(loaded), getFrontierCue(s));
  loaded.paused = false;
  return loaded;
}

test('Mirror Plating prefers alternating direct hits, is free of hidden HP scaling and can be cracked by Overdrive', () => {
  const s = trialAt(210, 3);
  const e = s.enemies[0];
  assert.equal(e.hp, trialAt(210, 3, false).enemies[0].hp);
  e.hitShield = 0;
  tick(s);
  direct(s, e, 'physical');
  const afterFirst = e.frontierStacks;
  tick(s, .2);
  direct(s, e, 'physical');
  assert.equal(e.frontierStacks, afterFirst);
  tick(s, .2);
  direct(s, e, 'electric');
  assert.equal(e.frontierStacks, afterFirst - 4);
  charge(s);
  assert.equal(e.frontierStacks, 0);
  assert.equal(s.systems.frontier.breaks, 1);
  assert.equal(getFrontierObjective(s).count, 1);
  assert.equal(resume(s).systems.frontier.breaks, 1);
});

test('Storm Pilots can be interrupted by killing the designated pilot, not unrelated minions', () => {
  for (const kill of [true, false]) {
    const s = resume(trialAt(220, 5));
    const f = s.systems.frontier;
    const pilot = s.enemies.find(e => e.id === f.pilotId);
    assert.ok(pilot.frontierPriority);
    const other = spawnEnemy(s, 'walker', { y: 120 });
    direct(s, kill ? pilot : other, 'electric', 1e10);
    tick(s, 4.7);
    assert.equal(f.surges, kill ? 0 : 1);
    assert.equal(f.volleys, kill ? 0 : 1);
    assert.equal(f.interrupts, kill ? 1 : 0);
    assert.equal(s.projectiles.length, kill ? 0 : 10);
    assert.equal(f.pilotId, null);
  }
});

test('Prism Overload tracks a real heat meter and breaks lower it', () => {
  const s = trialAt(230, 3);
  const e = s.enemies[0];
  tick(s, 5);
  const f = s.systems.frontier;
  assert.ok(f.heat > 0);
  direct(s, e, 'physical');
  const before = f.heat;
  tick(s, .3);
  direct(s, e, 'physical');
  assert.ok(f.heat > before + 5);
  direct(s, e, 'fire');
  assert.ok(f.heat < before - 10);
  assert.equal(f.vented, 25);
  assert.ok(resume(s).trial);
});

test('Crossfire has two independent targets, and one Overdrive only interrupts one of them', () => {
  const s = trialAt(240, 3);
  const support = spawnEnemy(s, 'antenna', { x: 60, y: 140 });
  tick(s);
  const f = s.systems.frontier;
  assert.notEqual(f.salvo.id, f.flank.id);
  assert.equal(f.flank.id, support.id);
  assert.ok(f.flank.until > f.salvo.until);
  assert.match(getFrontierCue(s, 'zh').label, /双炮/);
  charge(s);
  assert.equal(f.salvo, null);
  assert.equal(f.flank.id, support.id);
  assert.equal(f.stopped, 1);
  const loaded = resume(s);
  tick(loaded, 5.2);
  assert.equal(loaded.systems.frontier.volleys, 1);
  assert.equal(loaded.projectiles.filter(p => p.owner === 'enemy').length, 4);
});

test('Steam Tide links heat and surge timers, rewarding a well-timed vent', () => {
  const s = trialAt(250, 5);
  const f = s.systems.frontier;
  f.heat = 65;
  assert.match(getFrontierCue(s, 'en').hint, /Heat/);
  charge(s);
  assert.ok(f.heat < 16);
  assert.equal(f.tideAt, 0);
  const ignored = trialAt(250, 5);
  tick(ignored, 2.65);
  assert.equal(ignored.systems.frontier.surges, 1);
  assert.ok(ignored.systems.frontier.heat > 50);
  assert.ok(resume(ignored).trial);
});

test('Second Sunrise rotates the paired threats, half-HP twin charge and endless boundary', () => {
  for (const [wave, rule] of [[5, 'tide'], [8, 'siege'], [13, 'molten'], [18, 'relay']]) {
    const s = trialAt(260, wave);
    tick(s);
    const f = s.systems.frontier;
    assert.equal(f.rule, rule);
    if (wave === 5) assert.ok(f.pilotId);
    if (wave === 8) assert.ok(f.flank);
    if (wave === 13) assert.ok(f.tideAt);
    if (wave === 18) assert.ok(f.heat > 0);
    assert.ok(resume(s).trial);
  }
  const s = trialAt(260, 20);
  const boss = s.enemies.find(e => e.isBoss);
  direct(s, boss, 'physical', 1e11);
  tick(s);
  const f = s.systems.frontier;
  assert.equal(f.rule, 'siege');
  assert.equal(f.salvo.id, boss.id);
  assert.ok(f.flank);
  const snapshot = structuredClone(f);
  s.endless = true;
  tick(s, 6);
  assert.deepEqual(f, snapshot);
  assert.equal(getFrontierCue(s), null);
  assert.equal(getFrontierObjective(s), null);
});

test('import boundary rejects crossed directives, forged actor fields and implausible pilot or control state', () => {
  const s = trialAt(260, 8);
  tick(s);
  for (const mutate of [
    out => { out.trial = false; },
    out => { out.systems.frontier.wave = 11; },
    out => { out.systems.frontier.blockMask = 15; },
    out => { out.enemies[0].frontierRule = 'eclipse'; },
    out => { out.enemies[0].frontierStacks = 13; },
    out => { out.enemies[0].frontierDue = 1e12; },
    out => { out.enemies[0].frontierAffinity = 'fireball'; },
    out => { out.enemies[0].frontierWindow = 0; },
    out => { out.enemies[0].entryControls = { freeze: { remaining: 200 } }; },
    out => { out.enemies[0].entryControls = { fake: { remaining: 2 } }; },
    out => { out.enemies[0].activeHoverSec = -1; },
    out => { out.systems.waves.approach = { kind: 'fake', x: 180 }; },
  ]) {
    const out = exportRun(s);
    assert.ok(validateRun(out).ok);
    mutate(out);
    assert.equal(validateRun(out).ok, false, String(mutate));
  }
});

test('trial cues identify the remaining gunner and distinguish same-target twin shots', () => {
  const twins = trialAt(240, 3);
  spawnEnemy(twins, 'antenna', { x: 60, y: 140 });
  tick(twins);
  assert.match(getFrontierCue(twins, 'en').hint, /both/);
  twins.overdrive.charge = 100;
  assert.match(getFrontierCue(twins, 'en').hint, /Overdrive/);
  charge(twins);
  assert.match(getFrontierCue(twins, 'en').hint, /last/);
  const lone = trialAt(240, 3);
  lone.enemies = lone.enemies.filter(e => e.isElite);
  tick(lone);
  assert.match(getFrontierCue(lone, 'zh').hint, /同一目标/);
  const storm = trialAt(220, 5);
  assert.match(getFrontierCue(storm, 'zh').hint, /引潮者/);
  assert.match(getFrontierObjective(storm).goal.en, /pilots/);
});
