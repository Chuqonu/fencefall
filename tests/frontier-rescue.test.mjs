import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, prepare, triggerOverdrive, setManualAim, step, enterEndless } from '../src/engine.js';
import { getStageSpec, getStagePhases } from '../src/data/expeditions.js';
import { readRescue, RESCUE_EXIT_Y, RESCUE_START_Y } from '../src/data/frontier-restart-signals.js';
import { STEP } from '../src/shared.js';
import { validateRun } from '../src/storage.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { addProjectile, applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import {
  finishFrontierEncounter, frontierDamage, getFrontierCue, getFrontierObjective, getTrialFeats, updateFrontier,
} from '../src/systems/frontier.js';
import { updateWaves } from '../src/systems/waves.js';

const zone = s => s.systems.frontier;
const truck = s => zone(s).truck;
const liveLeader = s => s.enemies.find(e => (e.isElite || e.isBoss) && e.hp > 0);

function wave(s, wave) {
  s.time = getStagePhases(s.stageNumber)[wave - 1].from + 2;
  s.enemies.length = s.director.queue.length = 0;
  s.director.nextWave = wave - 1;
  s.wave.current = wave;
  updateWaves(s, STEP);
  s.enemies = s.enemies.filter(e => e.isElite || e.isBoss);
  for (const e of s.enemies) e.y = 68;
}

function fresh(stage = 310, trial = true) {
  const p = createProfile();
  p.campaign.highestCleared = stage;
  p.campaign.firstCleared['stage_' + stage] = true;
  const s = startRun({ profile: p, stage, trial, seed: 42, runId: 'escort-' + stage });
  wave(s, 1);
  assert.equal(s.trial, trial);
  return s;
}

function tick(s, dt = STEP) {
  s.time += dt;
  updateFrontier(s, dt, applyWallDamage, addProjectile);
}

function resume(s) {
  const saved = validateRun(exportRun(s));
  assert.ok(saved.ok, 'W' + s.wave.current + ' · ' + saved.reason);
  const restored = prepare(saved.value);
  assert.ok(restored.paused);
  assert.deepEqual(zone(restored), zone(s));
  assert.deepEqual(getFrontierCue(restored, 'zh'), getFrontierCue(s, 'zh'));
  assert.deepEqual(getTrialFeats(restored), getTrialFeats(s));
  restored.paused = false;
  return restored;
}

function invalid(s, change) {
  const data = exportRun(s);
  change(zone(data), data);
  assert.equal(validateRun(data).ok, false);
}

function drive(s) {
  s.overdrive.charge = s.overdrive.maxCharge;
  assert.ok(triggerOverdrive(s).ok);
  tick(s);
}

function deliver(s) {
  for (let i = 0; i < 2400 && truck(s)?.status === 'moving'; ++i) tick(s);
  assert.equal(truck(s)?.status, 'safe');
  assert.equal(truck(s)?.y, RESCUE_EXIT_Y);
  tick(s, 1.21);
  assert.equal(truck(s), null);
}

function fourth() {
  const s = fresh();
  for (const w of [6, 11, 16]) {
    deliver(s);
    wave(s, w);
  }
  assert.equal(zone(s).delivered, 3);
  assert.equal(truck(s).leg, 4);
  return s;
}

test('all crossing deployments retain 20 waves, original rewards and a real independent ally', () => {
  for (let n = 301; n <= 310; n++) {
    const spec = getStageSpec(n), phases = getStagePhases(n);
    assert.equal(spec.biome, 'rescue');
    assert.equal(phases.length, 20);
    assert.ok(phases.every(phase => phase.frontierRule === 'rescue'));
    assert.equal(phases.flatMap(p => p.groups.filter(g => g.dropsRoulette)).length, 3);
    const s = fresh(n, false);
    const t = truck(s);
    assert.equal(t.y, RESCUE_START_Y);
    assert.equal(t.ally, true);
    assert.equal(s.enemies.some(e => e.id === t.id), false);
    assert.equal(readRescue(s).truck, t);
    assert.equal(readRescue({ ...s, endless: true }), null);
    tick(s);
    assert.equal(t.prevY, RESCUE_START_Y);
    assert.ok(t.y < t.prevY && t.strideDistance > 0);
    const held = structuredClone(t);
    for (const pause of ['paused', 'hiddenPaused']) {
      s[pause] = true;
      updateFrontier(s, .7, applyWallDamage, addProjectile);
      s[pause] = false;
    }
    assert.deepEqual(t, held);
    resume(s);
  }
});

test('delivery pays at most one wall block and six seconds of actual support fire', () => {
  let s = fresh(301, false);
  const unit = { id: 'e0' };
  const base = () => frontierDamage(s, unit, 100, 'physical', 'gun');
  assert.equal(base(), 100);
  const before = s.fence.immunityHits;
  deliver(s);
  s = resume(s);
  assert.equal(zone(s).delivered, 1);
  assert.equal(getFrontierObjective(s).count, 1);
  assert.equal(s.fence.immunityHits, before + 1);
  assert.equal(base(), 120);
  const hp = s.fence.hp;
  applyWallDamage(s, 100);
  assert.equal(s.fence.hp, hp);
  assert.equal(s.fence.immunityHits, before);
  tick(s, 6);
  assert.equal(base(), 100);
  assert.equal(zone(s).delivered, 1);
});

test('aiming at a projected collision protects the truck, while Overdrive repairs actual hull damage', () => {
  let s = fresh();
  const blocker = spawnEnemy(s, 'walker', { x: truck(s).x, y: truck(s).y - 68, hp: 10000, waveNum: 1 });
  tick(s);
  assert.equal(readRescue(s).hazard?.id, blocker.id);
  assert.equal(getFrontierCue(s, 'en').tone, 'danger');
  s = resume(s);
  const target = readRescue(s).hazard;
  setManualAim(s, true, target.x, target.y);
  damageEnemy(s, target, 42, { damageType: 'physical', skillId: 'gun', allowProcs: false });
  assert.equal(zone(s).braces, 1);
  assert.equal(readRescue(s).hazard, null);
  setManualAim(s, false);
  tick(s, 2.5);
  target.x = truck(s).x;
  target.y = truck(s).y;
  tick(s);
  assert.equal(zone(s).bumps, 0);
  const other = spawnEnemy(s, 'heavy', { x: truck(s).x, y: truck(s).y });
  tick(s);
  assert.equal(other.rescueContact, 1);
  assert.equal(truck(s).hp, 1);
  drive(s);
  assert.equal(zone(s).repaired, 1);
  assert.equal(truck(s).hp, 2);
  tick(s);
  assert.equal(zone(s).repaired, 1);
  resume(s);
});

test('a hook holds position, survives reload, counts ice twice and ignores damage-over-time ticks', () => {
  let s = fresh(301, false);
  wave(s, 3);
  const y = truck(s).y;
  tick(s);
  assert.equal(truck(s).status, 'blocked');
  assert.equal(truck(s).y, y);
  assert.equal(readRescue(s).target, liveLeader(s));
  const ice = dot => frontierDamage(s, liveLeader(s), 100, 'ice', 'dry_ice', dot);
  ice(true);
  assert.equal(zone(s).hook.hits, 0);
  ice(false);
  assert.equal(zone(s).hook.hits, 2);
  ice(false);
  assert.equal(zone(s).hook.hits, 2);
  s = resume(s);
  tick(s, .36);
  ice(false);
  assert.equal(zone(s).interrupts, 1);
  assert.equal(zone(s).hook, null);
  assert.equal(ice(false), 125);
  tick(s);
  assert.ok(truck(s).y < y);
  assert.equal(zone(s).hook, null);
});

test('a failed trial hook wrecks exactly one truck and fires a bounded real volley', () => {
  let s = fresh();
  wave(s, 3);
  tick(s);
  tick(s, 4.41);
  assert.equal(truck(s).status, 'lost');
  assert.equal(truck(s).hp, 0);
  assert.equal(zone(s).hookMisses, 1);
  assert.equal(zone(s).lost, 1);
  assert.equal(zone(s).volleys, 1);
  assert.equal(s.projectiles.filter(p => p.owner === 'enemy').length, 4);
  s = resume(s);
  tick(s, 1.3);
  tick(s);
  assert.equal(zone(s).lost, 1);
  assert.equal(truck(s), null);
  wave(s, 6);
  assert.equal(truck(s).hp, 2);
  assert.equal(truck(s).leg, 2);
});

test('final claw, active interruption and fast victory preserved without an extra escort wait', () => {
  let s = fourth();
  wave(s, 20);
  tick(s);
  assert.ok(zone(s).hook.crab);
  assert.equal(zone(s).hook.need, 7);
  s = resume(s);
  drive(s);
  assert.equal(zone(s).crabCut, true);
  assert.equal(zone(s).activeCuts, 1);
  assert.equal(getTrialFeats(s)[2].limits[0].count, 1);
  finishFrontierEncounter(s);
  assert.equal(zone(s).delivered, 3, 'enemies and waves are still present');
  s.enemies.length = s.director.queue.length = 0;
  s.director.done = true;
  step(s);
  assert.equal(s.phase, 'victory');
  assert.equal(zone(s).delivered, 4);
  assert.equal(getFrontierObjective(s).achieved, true);
  assert.equal(getTrialFeats(s)[1].achieved, true);
  assert.equal(getTrialFeats(s)[2].achieved, false, 'still requires two active rescues');
  finishFrontierEncounter(s);
  assert.equal(zone(s).delivered, 4);
  assert.ok(enterEndless(s).ok);
  assert.equal(readRescue(s), null);
  assert.equal(getFrontierObjective(s), null);
});

test('a destroyed last truck or same-frame defeat cannot be credited as an arrival', () => {
  for (const lost of [false, true]) {
    const s = fourth();
    wave(s, 20);
    tick(s);
    if (lost) tick(s, 5.21);
    else s.fence.hp = 0;
    s.enemies.length = s.director.queue.length = 0;
    s.director.done = true;
    step(s);
    assert.equal(s.phase, lost ? 'victory' : 'defeat');
    assert.equal(zone(s).delivered, 3);
    assert.equal(getTrialFeats(s)[1].achieved, false);
  }
});

test('escort saves reject forged awards, impossible coordinates, unknown actors and malformed hooks', () => {
  const s = fresh();
  wave(s, 3);
  tick(s);
  for (const bad of [{ delivered: 4 }, { dispatched: 4 }, { activeCuts: 9 }, { crabCut: true },
    { braces: .1 }, { repaired: 1 }, { lost: 9 }, { supportUntil: 99 }, { hazard: { id: 'e1', at: s.time } }]) {
    invalid(s, f => Object.assign(f, bad));
  }
  for (const bad of [{ hp: 0 }, { maxHp: 4 }, { ally: false }, { prevY: -1 }, { prevX: 9 },
    { strideDistance: -1 }, { status: 'moving' }, { id: 'bad' }, { guardUntil: s.time + 5 }]) {
    invalid(s, f => Object.assign(f.truck, bad));
  }
  for (const bad of [{ id: 'player' }, { need: 8 }, { assisted: 1 }, { until: s.time + 99 }, { hits: 8 }, { crab: true }]) {
    invalid(s, f => Object.assign(f.hook, bad));
  }
  invalid(s, (_, snap) => { liveLeader(snap).rescueContact = 5; });
  const older = fresh(300, false);
  invalid(older, f => { f.truck = structuredClone(truck(s)); });
});
