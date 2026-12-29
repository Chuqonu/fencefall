import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, prepare, triggerOverdrive, setManualAim } from '../src/engine.js';
import { getStagePhases } from '../src/data/expeditions.js';
import { getFrontierMarkers, readSalvage, SCRAP_RANGE } from '../src/data/frontier-restart-signals.js';
import { STEP } from '../src/shared.js';
import { validateRun } from '../src/storage.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { addProjectile, applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import { getFrontierCue, getTrialFeats, updateFrontier } from '../src/systems/frontier.js';
import { largestChain, scrapChain } from '../src/systems/frontier-salvage.js';
import { updateWaves } from '../src/systems/waves.js';

const zone = s => s.systems.frontier;
const scraps = s => zone(s).scraps;
const magnet = s => zone(s).magnet;
function tick(s, count = 1) {
  while (count-- > 0) {
    s.time += STEP;
    updateFrontier(s, STEP, applyWallDamage, addProjectile, damageEnemy);
  }
}
function add(s, x, y = 120, hp = 100, kind = 'walker', extra = {}) {
  return spawnEnemy(s, kind, {
    x, y, waveNum: s.wave.current, hp, exactStats: true, _spawnedInWave: true, ...extra,
  });
}
function wave(s, n) {
  s.time = getStagePhases(s.stageNumber)[n - 1].from + 2;
  s.director.queue.length = s.enemies.length = 0;
  s.director.nextWave = n - 1;
  s.wave.current = n;
  updateWaves(s, STEP);
  s.enemies.length = 0;
}
function hit(s, enemy, amount = 1e7, type = 'physical', dot = false) {
  return damageEnemy(s, enemy, amount, {
    skillId: 'gun', damageType: type, hitsAir: true, allowProcs: false, noCrit: true, isDot: dot,
  });
}
function scrap(s, x = 78, y = 122) {
  const e = add(s, x, y);
  hit(s, e);
  s.enemies = s.enemies.filter(e => !e.dead && e.hp > 0);
  return e;
}
function fresh(stage = 341, trial = false) {
  const p = createProfile();
  p.campaign.highestCleared = stage;
  p.campaign.firstCleared['stage_' + stage] = true;
  const s = startRun({ profile: p, stage, seed: 42, trial, runId: 'scrap-' + stage });
  wave(s, 1);
  assert.equal(s.trial, trial);
  return s;
}
function resume(s) {
  const check = validateRun(exportRun(s));
  assert.ok(check.ok, check.reason);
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
  const copy = exportRun(s);
  patch(zone(copy), copy);
  assert.equal(validateRun(copy).ok, false);
}
function pull(n = 5) {
  const s = fresh(350, true);
  scrap(s, 40);
  wave(s, 2);
  scrap(s, 320);
  wave(s, n);
  const queen = n === 20;
  add(s, 180, 60, 1e8, queen ? 'boss_warden' : 'heavy', queen ? { isBoss: true } : { isElite: true });
  tick(s);
  assert.ok(magnet(s));
  return s;
}

test('real ground deaths create up to one piece per wave, with a five-piece cap and transitive chain geometry', () => {
  const s = fresh();
  const crow = add(s, 70, 65, 120, 'crow');
  hit(s, crow);
  assert.equal(readSalvage(s), null);
  const e = scrap(s);
  assert.equal(scraps(s)[0].id, 'scrap-' + e.id);
  assert.deepEqual(getFrontierMarkers(s).map(p => p.kind), ['target']);
  scrap(s, 290);
  assert.equal(scraps(s).length, 1);
  for (let i = 2; i <= 7; i++) { wave(s, i); scrap(s); }
  assert.equal(scraps(s).length, 5);
  assert.equal(zone(s).scrapCreated, 5);
  assert.equal(readSalvage({ ...s, endless: true }), null);
  resume(s);
  const pieces = [
    { x: 24, y: 95 }, { x: 24 + SCRAP_RANGE * 2, y: 95 }, { x: 24 + SCRAP_RANGE, y: 95 },
    { x: 80, y: 332 }, { x: 82, y: 348 },
  ];
  assert.equal(scrapChain(pieces, 0), 7);
  assert.equal(scrapChain(pieces, 3), 24);
  assert.equal(largestChain(pieces), 7);
  assert.equal(scrapChain(pieces, 8), 0);
});

test('one hold ignites a connected component once, without collateral chain recursion', () => {
  let s = fresh();
  scrap(s, 110);
  wave(s, 2);
  scrap(s, 162);
  wave(s, 4);
  const near = add(s, 134);
  const far = add(s, 300);
  setManualAim(s, true, 110, 122);
  tick(s, 12);
  assert.ok(scraps(s)[0].hold > .5 && scraps(s)[0].hold < .6);
  s = resume(s);
  setManualAim(s, true, 110, 122);
  tick(s, 14);
  const f = zone(s);
  assert.deepEqual([f.interrupts, f.scrapBursts, f.linkedBursts, f.manualLinks, f.scrapVictims], [2, 1, 1, 1, 1]);
  assert.equal(f.scrapCreated, 2);
  assert.equal(f.scraps.length, 0);
  assert.equal(readSalvage(s).flash.points.length, 2);
  assert.ok(s.enemies.find(e => e.id === near.id).dead);
  assert.equal(s.enemies.find(e => e.id === far.id).hp, far.maxHp);
  s.enemies = s.enemies.filter(e => !e.dead);
  s = resume(s);
  tick(s, 55);
  assert.equal(readSalvage(s), null);
  assert.equal(zone(s).manualLinks, 1);
});

test('pulling a distant pair into the same charge makes a real two-piece Overdrive chain', () => {
  let s = pull();
  assert.equal(largestChain(scraps(s)), 1);
  assert.equal(readSalvage(s).carrier.id, magnet(s).id);
  assert.equal(getFrontierMarkers(s)[0].kind, 'objective');
  tick(s, 100);
  assert.equal(largestChain(scraps(s)), 3);
  assert.ok(scraps(s).every(p => Math.hypot(p.x - p.prevX, p.y - p.prevY) < 2));
  s = resume(s);
  s.overdrive.charge = s.overdrive.maxCharge;
  assert.ok(triggerOverdrive(s).ok);
  tick(s);
  assert.equal(zone(s).interrupts, 2);
  assert.equal(zone(s).linkedBursts, 1);
  assert.equal(zone(s).activeLinks, 1);
  assert.equal(zone(s).manualLinks, 0);
  assert.equal(magnet(s), null);
  assert.equal(s.enemies[0].frontierPriority, false);
  assert.equal(zone(s).ironGranted, 0);
});

test('counter-polarity separates pieces, then an untouched crane converts metal to real shields', () => {
  let s = pull(20);
  assert.ok(magnet(s).boss);
  tick(s, 198);
  assert.equal(magnet(s).reversing, true);
  const old = structuredClone(zone(s));
  for (const pause of [{ paused: true }, { hiddenPaused: true }, { phase: 'draft' }]) {
    updateFrontier({ ...s, ...pause }, 1, applyWallDamage, addProjectile, damageEnemy);
    assert.deepEqual(zone(s), old);
  }
  s = resume(s);
  tick(s, 118);
  assert.equal(zone(s).volleys, 2);
  assert.equal(zone(s).ironGranted, 4);
  assert.ok(!readSalvage(s).flash.detonated);
  assert.equal(s.enemies[0].hitShield, 4);
  assert.equal(hit(s, s.enemies[0]), 0);
  assert.equal(s.enemies[0].hitShield, 3);
  s = resume(s);
  tick(s, 390);
  assert.equal(s.enemies[0].hitShield, 3);
});

test('the coil persists at the death location. Stored plates go to the next enemy just once', () => {
  let s = pull();
  hit(s, readSalvage(s).carrier, 1e10);
  s.enemies.length = 0;
  assert.equal(readSalvage(s).carrier, null);
  s = resume(s);
  tick(s, 325);
  assert.equal(zone(s).ironReserve, 6);
  const e = add(s, 100);
  tick(s);
  assert.equal(e.hitShield, 6);
  assert.equal(zone(s).ironReserve, 0);
  assert.equal(zone(s).ironGranted, 6);
  tick(s);
  assert.equal(e.hitShield, 6);
});

test('timed direct electric hits charge the coil while damage over time cannot trigger it', () => {
  const s = pull();
  const e = readSalvage(s).carrier;
  hit(s, e, 100, 'electric', true);
  assert.equal(magnet(s).charge, 0);
  for (let i = 0; i < 4; ++i) {
    hit(s, e, 100, 'electric');
    tick(s, 16);
  }
  assert.equal(magnet(s).charge, 1);
  assert.ok(!zone(s).interrupts);
  tick(s, 170);
  assert.ok(zone(s).interrupts > 0);
  assert.equal(zone(s).activeLinks, 0);
  assert.equal(zone(s).manualLinks, 0);
});

test('salvage snapshot boundaries reject extra metal, future enemies, time, forged armor and rotary states', () => {
  const s = pull();
  for (const patch of [
    { scrapCreated: 3 }, { scrapBursts: 2 }, { ironGranted: 1 }, { scrapCooldown: s.time + 1 },
    { largestLink: 5 }, { manualTriples: 1 }, { manualLinks: 1 }, { scrapVictims: 8 }, { salvageWave: 4 },
  ]) invalid(s, f => Object.assign(f, patch));
  for (const patch of [
    { id: 'e999999' }, { x: -30 }, { at: s.time + 10 }, { reversing: 1 }, { reverseAt: 0 }, { charge: 2 },
  ]) invalid(s, f => Object.assign(f.magnet, patch));
  invalid(s, f => { f.scraps[0].id = f.scraps[1].id; });
  invalid(s, f => { f.scraps[0].id = 'scrap-e999999'; });
  invalid(s, f => { f.scraps[0].hold = 2; });
  invalid(s, f => { f.scraps[1].wave = 1; });
  invalid(s, (f, run) => { run.enemies[0].frontierMagnet = false; });
});


test('mastery distinguishes a deliberate three-way chain from two smaller blasts', () => {
  const s = fresh(350, true);
  scrap(s, 80);
  wave(s, 2);
  scrap(s, 170);
  wave(s, 3);
  scrap(s, 264);
  setManualAim(s, true, 169, 120);
  tick(s, 25);
  assert.equal(zone(s).manualTriples, 1);
  assert.equal(zone(s).manualLinks, 1);
  assert.equal(getTrialFeats(s)[2].count, 1);
  assert.equal(getTrialFeats(s)[2].target, 3);
  assert.ok(!getTrialFeats(s)[2].met);
  resume(s);
});
