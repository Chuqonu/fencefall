import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, prepare, triggerOverdrive, setManualAim } from '../src/engine.js';
import { getStagePhases, getStageSpec } from '../src/data/expeditions.js';
import { getFrontierMarkers, readAirlift } from '../src/data/frontier-restart-signals.js';
import { STEP } from '../src/shared.js';
import { validateRun } from '../src/storage.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { addProjectile, applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import { getFrontierCue, getFrontierReview, getTrialFeats, updateFrontier } from '../src/systems/frontier.js';
import { updateWaves } from '../src/systems/waves.js';

const zone = s => s.systems.frontier;
const pod = s => zone(s).pod;
const carrier = s => readAirlift(s)?.carrier;
function tick(s, n = 1) {
  while (n-- > 0) {
    s.time += STEP;
    updateFrontier(s, STEP, applyWallDamage, addProjectile, damageEnemy);
  }
}
function flyer(s, x, y, kind = 'walker', extra = {}) {
  return spawnEnemy(s, kind, {
    x, y, waveNum: s.wave.current, hp: 1e7, exactStats: true, _spawnedInWave: true, ...extra,
  });
}
function fresh(stage = 331, trial = false, wave = 3) {
  const p = createProfile();
  p.campaign.highestCleared = stage;
  p.campaign.firstCleared['stage_' + stage] = true;
  const s = startRun({ profile: p, stage, trial, seed: 42, runId: 'flight-' + stage });
  s.time = getStagePhases(stage)[wave - 1].from + 2;
  s.director.nextWave = wave - 1;
  s.wave.current = wave;
  updateWaves(s, STEP);
  s.enemies.length = 0;
  const queen = stage === 340 && wave === 20;
  flyer(s, 80, 50, queen ? 'boss_wasp_queen' : getStageSpec(stage).enemies[0], queen ? { isBoss: true } : { isElite: true });
  tick(s);
  assert.equal(s.trial, trial);
  assert.equal(carrier(s)?.layer, 'air');
  return s;
}
function resume(s) {
  const result = validateRun(exportRun(s));
  assert.ok(result.ok, 'W' + s.wave.current + ': ' + result.reason);
  const restored = prepare(result.value);
  assert.ok(restored.paused);
  assert.deepEqual(zone(restored), zone(s));
  assert.deepEqual(getFrontierCue(restored, 'zh'), getFrontierCue(s, 'zh'));
  assert.deepEqual(getFrontierMarkers(restored), getFrontierMarkers(s));
  assert.deepEqual(getTrialFeats(restored), getTrialFeats(s));
  restored.paused = false;
  return restored;
}
function invalid(s, change) {
  const data = exportRun(s);
  change(zone(data), data);
  assert.equal(validateRun(data).ok, false);
}
const hit = (s, e, amount = 100, isDot = false) => damageEnemy(s, e, amount, {
  skillId: 'gun', damageType: 'physical', isDot, noCrit: true, allowProcs: false, hitsAir: true,
});

test('every drop tower keeps its flying squadron in the live roster and its three supply roulettes', () => {
  for (let stage = 331; stage <= 340; stage++) {
    const phases = getStagePhases(stage);
    assert.equal(getStageSpec(stage).frontier.id, 'airlift');
    for (const index of [2, 7, 12, 17]) {
      const captain = phases[index].groups.find(g => g.isElite);
      assert.ok(['crow', 'wasp'].includes(captain.kind));
    }
    assert.equal(phases.flatMap(p => p.groups).filter(g => g.dropsRoulette).length, 3);
    if (stage >= 334) for (const index of [4, 9, 14]) {
      assert.ok(['crow', 'wasp'].includes(phases[index].groups.find(g => g.dropsRoulette).kind));
    }
  }
});

test('an unguided enemy pod supplies armor on impact. The shields actually block attacks after a restore', () => {
  let s = fresh();
  const e = carrier(s);
  const ally = flyer(s, 82, 180);
  const far = flyer(s, 320, 355);
  hit(s, e, 80, true);
  hit(s, far);
  assert.equal(pod(s).charge, 0);
  assert.deepEqual(getFrontierMarkers(s).map(p => p.kind), ['target']);
  tick(s, 232);
  assert.equal(pod(s).phase, 'drop');
  assert.ok(!pod(s).armed);
  assert.deepEqual(getFrontierMarkers(s).map(p => p.kind), ['target', 'objective']);
  s = resume(s);
  tick(s, Math.ceil((pod(s).until - s.time) / STEP) + 2);
  assert.ok(!pod(s));
  assert.equal(zone(s).volleys, 1);
  assert.equal(zone(s).podShields, 1);
  assert.ok(!readAirlift(s).burst.armed);
  s = resume(s);
  const shielded = s.enemies.find(e => e.id === ally.id);
  assert.equal(shielded.hitShield, 3);
  assert.equal(hit(s, shielded), 0);
  assert.equal(shielded.hitShield, 2);
  assert.equal(s.enemies.find(e => e.id === far.id).hitShield, 0);
  tick(s, 52);
  assert.equal(zone(s).volleys, 1);
  assert.equal(readAirlift(s), null);
});

test('a claimed pod follows the projected circle, locks before impact and damages nearby targets only once', () => {
  let s = fresh(340, true);
  const e = carrier(s);
  setManualAim(s, true, e.x, e.y);
  hit(s, e);
  assert.equal(pod(s).charge, pod(s).need);
  assert.equal(e.frontierPriority, false);
  s = resume(s);
  tick(s);
  assert.equal(pod(s).phase, 'drop');
  for (const x of [220, 270, 320]) flyer(s, x, 230);
  const far = flyer(s, 40, 310);
  setManualAim(s, true, 270, 230);
  tick(s, 170);
  assert.equal(readAirlift(s).landingLocked, true);
  assert.equal(readAirlift(s).guideRatio, 1);
  const circle = [pod(s).targetX, pod(s).targetY];
  assert.deepEqual(circle, [270, 230]);
  setManualAim(s, true, 0, 0);
  tick(s, 10);
  assert.deepEqual([pod(s).targetX, pod(s).targetY], circle);
  s = resume(s);
  tick(s, 16);
  const f = zone(s);
  assert.deepEqual([f.podCount, f.podHits, f.podGuided, f.podClusters, f.podVictims], [1, 1, 1, 1, 3]);
  assert.deepEqual([f.burst.x, f.burst.y], circle);
  assert.ok(s.enemies.filter(e => e.y === 230).every(e => e.hp < e.maxHp));
  assert.equal(s.enemies.find(e => e.id === far.id).hp, far.maxHp);
  s = resume(s);
  tick(s, 120);
  assert.equal(zone(s).podVictims, 3);
  assert.equal(zone(s).podCount, 1);
});

test('the trial allows a second chance after the carrier dies. Hold the descending capsule or boost', () => {
  for (const control of ['hold', 'boost']) {
    let s = fresh(340, true);
    hit(s, carrier(s), 1e10);
    s.enemies = s.enemies.filter(e => e.hp > 0);
    s = resume(s);
    tick(s);
    assert.ok(!pod(s).armed && !carrier(s));
    if (control === 'boost') {
      s.overdrive.charge = s.overdrive.maxCharge;
      assert.ok(triggerOverdrive(s).ok);
      tick(s);
    } else {
      for (let i = 0; i < 24; i++) {
        setManualAim(s, true, pod(s).x, pod(s).y);
        if (i === 12) {
          assert.ok(Math.abs(readAirlift(s).captureRatio - .5) < 1e-5);
          assert.equal(readAirlift(s).landingLocked, false);
          s = resume(s);
        }
        tick(s);
      }
    }
    assert.ok(pod(s).armed);
    assert.equal(pod(s).guided, false);
    assert.equal(readAirlift({ ...s, endless: true }), null);
    tick(s, 198);
    assert.equal(zone(s).interrupts, 1);
    assert.equal(zone(s).podGuided, 0);
    assert.equal(zone(s).podHits, 0);
    assert.equal(zone(s).volleys, 0);
  }
});

test('the Broodship uses a second real bay on the other side once, pauses never advance its fuse', () => {
  let s = fresh(340, false, 20);
  const left = pod(s).x;
  const queen = carrier(s).id;
  assert.ok(pod(s).queen);
  setManualAim(s, true, carrier(s).x, carrier(s).y);
  hit(s, carrier(s));
  tick(s, 216);
  assert.equal(zone(s).queenPods, 2);
  assert.equal(carrier(s).id, queen);
  assert.ok(pod(s).x > left);
  s = resume(s);
  for (const pause of [{ paused: true }, { hiddenPaused: true }, { phase: 'draft' }]) {
    const old = structuredClone(zone(s));
    updateFrontier({ ...s, ...pause }, 1, applyWallDamage, addProjectile, damageEnemy);
    assert.deepEqual(zone(s), old);
  }
  tick(s, 680);
  assert.equal(zone(s).queenPods, 2);
  assert.equal(zone(s).podCount, 2);
  assert.equal(pod(s), null);
});

test('payload saves reject fake carriers, blast radii, mismatched capture and extra deliveries', () => {
  const s = fresh(340, true);
  for (const mutation of [
    { id: 'wrong' }, { carrierId: 'e999999' }, { queen: true }, { side: 0 }, { armed: true }, { guided: true },
    { guide: .8 }, { charge: 9 }, { phase: 'blast' }, { until: 3 }, { blastRadius: 999 }, { targetY: 720 },
  ]) invalid(s, f => Object.assign(f.pod, mutation));
  invalid(s, (f, run) => { run.enemies[0].frontierPayload = false; });
  invalid(s, f => { f.liftWave = 4; });
  invalid(s, f => { f.queenPods = 1; });
  invalid(s, f => { f.podShields = 5; });
  invalid(s, f => { f.podCount++; });
  invalid(s, f => { f.podGuided = 8; });
  s.phase = 'victory';
  assert.ok(getFrontierReview(s).hint.en.length > 2);
});
