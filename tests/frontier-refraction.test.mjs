import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, prepare, setManualAim, triggerOverdrive } from '../src/engine.js';
import { getStagePhases } from '../src/data/expeditions.js';
import { readRefraction, getFrontierMarkers } from '../src/data/frontier-restart-signals.js';
import { STEP } from '../src/shared.js';
import { validateRun } from '../src/storage.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { addProjectile, applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import { getFrontierCue, getFrontierReview, updateFrontier } from '../src/systems/frontier.js';
import { updateWaves } from '../src/systems/waves.js';

const zone = s => s.systems.frontier;
const carrier = s => readRefraction(s)?.crystal;
const living = (s, x) => s.enemies.find(e => e.x === x);
function add(s, x, y, opts = {}) {
  return spawnEnemy(s, opts.kind || 'walker', {
    x, y, hp: 100000, exactStats: true, waveNum: s.wave.current, _spawnedInWave: true, ...opts,
  });
}
function tick(s, dt = STEP) {
  s.time += dt;
  updateFrontier(s, dt, applyWallDamage, addProjectile, damageEnemy);
}
function init(stage = 311, wave = 3, trial = false) {
  const profile = createProfile();
  profile.campaign.highestCleared = stage;
  profile.campaign.firstCleared['stage_' + stage] = true;
  const s = startRun({ profile, stage, trial, seed: 42, runId: 'mirror-' + stage });
  s.time = getStagePhases(stage)[wave - 1].from + 2;
  s.director.nextWave = wave - 1;
  s.wave.current = wave;
  updateWaves(s, STEP);
  s.enemies.length = 0;
  add(s, 180, 150, wave === 20 ? { kind: 'boss_wasp_queen', isBoss: true } : { isElite: true });
  add(s, 40, 150);
  add(s, 99, 150);
  add(s, 112, 177);
  add(s, 280, 150);
  add(s, 122, 310);
  tick(s);
  assert.ok(carrier(s));
  return s;
}
function hit(s, type = 'physical', amount = 500) {
  return damageEnemy(s, carrier(s), amount, { skillId: 'gun', noCrit: true, allowProcs: false, damageType: type });
}
function resume(s) {
  const checked = validateRun(exportRun(s));
  assert.ok(checked.ok, checked.reason);
  const out = prepare(checked.value);
  assert.ok(out.paused);
  assert.deepEqual(zone(out), zone(s));
  assert.deepEqual(getFrontierCue(out, 'zh'), getFrontierCue(s, 'zh'));
  assert.deepEqual(getFrontierMarkers(out), getFrontierMarkers(s));
  out.paused = false;
  return out;
}
function reject(s, change) {
  const data = exportRun(s);
  change(zone(data), data);
  assert.equal(validateRun(data).ok, false);
}

test('direct shots refract through a live line of targets and spend their charge once after reloading', () => {
  let s = init();
  const pins = getFrontierMarkers(s);
  assert.deepEqual(pins.map(p => p.kind), ['target', 'objective']);
  assert.equal(living(s, 40).id, pins[1].id);
  assert.deepEqual(getFrontierMarkers({ ...s, endless: true }), []);
  assert.equal(readRefraction({ ...s, endless: true }), null);
  damageEnemy(s, carrier(s), 300, { skillId: 'gun', isDot: true, damageType: 'fire' });
  assert.equal(zone(s).lens.stored, 0);
  hit(s);
  assert.ok(zone(s).lens.stored > 0);
  s = resume(s);
  tick(s, 2.55);
  assert.equal(living(s, 40).hp, 100000);
  tick(s, .1);
  assert.equal(zone(s).lens, null);
  assert.equal(zone(s).rays.length, 1);
  assert.equal(zone(s).reflectedHits, 2);
  assert.ok(living(s, 40).hp < 100000 && living(s, 99).hp < 100000);
  assert.equal(living(s, 112).hp, 100000);
  assert.equal(living(s, 280).hp, 100000);
  assert.equal(living(s, 122).hp, 100000);
  s = resume(s);
  tick(s, 1);
  assert.equal(zone(s).rays.length, 0);
  assert.equal(zone(s).interrupts, 1);
});

test('energy widens a beam and an aimed shot reaches both sides without double hits', () => {
  const wide = init();
  hit(wide, 'energy');
  tick(wide, 2.61);
  assert.equal(zone(wide).reflectedHits, 3);
  assert.equal(zone(wide).multiBursts, 1);
  const s = init();
  setManualAim(s, true, 180, 150);
  hit(s, 'electric');
  setManualAim(s, true, 280, 150);
  tick(s);
  assert.equal(readRefraction(s).target.x, 280);
  tick(s, 2.61);
  assert.equal(zone(s).rays.length, 2);
  assert.equal(zone(s).boostedBursts, 1);
  assert.equal(zone(s).multiBursts, 1);
  assert.equal(zone(s).reflectedHits, 4);
  assert.equal(living(s, 122).hp, 100000);
  assert.ok(zone(s).rays.every(r => r.strong && r.type === 'electric'));
});

test('a fallen carrier leaves its charged crystal, while an ignored one fires a real counter-volley', () => {
  let s = init();
  hit(s, 'physical', 1e9);
  s.enemies = s.enemies.filter(e => !e.dead && e.hp > 0);
  assert.equal(readRefraction(s).crystal, null);
  assert.equal(getFrontierMarkers(s)[0].kind, 'objective');
  s = resume(s);
  tick(s, 2.61);
  assert.equal(zone(s).interrupts, 1);
  const neglected = init();
  tick(neglected, 5.41);
  assert.equal(zone(neglected).volleys, 1);
  assert.equal(neglected.projectiles.filter(p => p.owner === 'enemy').length, 4);
  tick(neglected, 6);
  assert.equal(zone(neglected).volleys, 1);
});

test('the wing crystal returns fire to the Queen or to the wall according to the trial response', () => {
  for (const active of [true, false]) {
    let s = init(320, 20, true);
    hit(s);
    tick(s, .96);
    assert.equal(zone(s).queenUses, 2);
    assert.equal(zone(s).lens.echo, true);
    assert.equal(zone(s).lens.targetId, living(s, 180).id);
    const hp = living(s, 180).hp;
    s = resume(s);
    if (active) {
      s.overdrive.charge = s.overdrive.maxCharge;
      assert.ok(triggerOverdrive(s).ok);
      tick(s);
    }
    tick(s, 2.61);
    assert.equal(zone(s).volleys, active ? 0 : 1);
    assert.equal(zone(s).boostedBursts, active ? 1 : 0);
    assert.equal(living(s, 180).hp < hp, active);
    assert.equal(zone(s).lens, null);
    tick(s, 1.3);
    assert.equal(zone(s).lens, null);
  }
});

test('refraction snapshots reject fake beams, cyclic targeting and impossible energy', () => {
  const s = init();
  hit(s);
  for (const patch of [{ stored: 1e18 }, { targetId: zone(s).lens.id }, { releaseAt: 0 },
    { echo: true }, { x: -1 }, { wide: 2 }, { type: 'fire' }, { source: 'unknown' }]) {
    reject(s, f => Object.assign(f.lens, patch));
  }
  reject(s, f => { f.rays = [null]; });
  reject(s, f => { f.multiBursts = 1; });
  reject(s, f => { f.queenUses = 1; });
  reject(s, (_, run) => { living(run, 180).frontierCrystal = false; });
  tick(s, 2.61);
  reject(s, f => { f.rays[0].x1 = -20; });
  reject(s, f => { f.rays.push(f.rays[0], f.rays[0]); });
});

test('queen charge HUD tracks its shorter window and neither a stale nor a future actor can hold the beam', () => {
  const s = init(320, 20, true);
  hit(s);
  assert.equal(getFrontierCue(s, 'en').ratio, 1);
  tick(s, .475);
  assert.ok(Math.abs(getFrontierCue(s, 'zh').ratio - .5) < .001);
  reject(s, (f, run) => { f.lens.targetId = 'e' + run.nextId; });
  reject(s, f => { f.lens.source = 'dry_ice'; });
  const hidden = init();
  const actor = carrier(hidden);
  actor.y = -1;
  tick(hidden);
  assert.equal(zone(hidden).lens, null);
  assert.equal(actor.frontierPriority, false);
  assert.equal(actor.frontierCrystal, false);
});


test('missing the guided-ray objective gives a usable hint in both languages', () => {
  const s = init(314);
  s.phase = 'victory';
  const debrief = getFrontierReview(s);
  assert.ok(debrief.hint.zh.includes('手瞄'));
  assert.ok(debrief.hint.en.includes('Aim'));
});
