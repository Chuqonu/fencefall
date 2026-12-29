import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, exportRun, prepare, startRun, triggerOverdrive } from '../src/engine.js';
import { getStagePhases, getStageSpec } from '../src/data/expeditions.js';
import { updateWaves } from '../src/systems/waves.js';
import { addProjectile, applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import { beginFrontierWave, getFrontierReview, updateFrontier } from '../src/systems/frontier.js';
import { validateRun } from '../src/storage.js';
import { STEP } from '../src/shared.js';

function encounter(stage, wave, trial = false) {
  const profile = createProfile('zh', { nowMs: 1700000000000 });
  profile.campaign.highestCleared = stage;
  profile.campaign.firstCleared['stage_' + stage] = true;
  const s = startRun({ stage, profile, trial, seed: 42, runId: 'debrief-' + stage });
  s.director.nextWave = wave - 1;
  s.time = getStagePhases(stage)[wave - 1].from;
  updateWaves(s, STEP);
  for (const e of s.enemies) e.y = 100;
  return s;
}

function tick(s, seconds) {
  s.time += seconds;
  updateFrontier(s, seconds, applyWallDamage, addProjectile);
}

function load(s) {
  const checkpoint = validateRun(exportRun(s));
  assert.ok(checkpoint.ok, checkpoint.reason);
  const restored = prepare(checkpoint.value);
  assert.deepEqual(restored.systems.frontier.review, s.systems.frontier.review);
  restored.paused = false;
  return restored;
}

function review(s, phase = 'victory') {
  return getFrontierReview({ ...s, phase });
}

test('a late armor break is credited only once, before the timer and after restoring the run', () => {
  const s = encounter(201, 3);
  const e = s.enemies.find(e => e.frontierStacks === 8);
  tick(s, STEP);
  assert.ok(e.frontierDue > s.time);
  tick(s, 3.1);
  for (let i = 0; i < 4; ++i) {
    tick(s, .2);
    damageEnemy(s, e, 50, { damageType: 'physical', skillId: 'gun', noCrit: true, allowProcs: false });
  }
  assert.equal(s.systems.frontier.breaks, 1);
  assert.equal(getFrontierReview(s), null);
  const replay = load(s);
  const headline = review(replay);
  assert.equal(headline.key, 'lastSecond');
  assert.equal(headline.count, 1);
  assert.equal(headline.wave, 3);
  assert.equal(headline.tone, 'success');
  assert.match(headline.label.en, /Last-second/);
  assert.ok(headline.hint.zh);
  assert.deepEqual(review(replay), headline);
});

test('a fired tide is reported as a wave event without assuming wall damage, then a later cancel supersedes it', () => {
  const s = encounter(220, 5);
  tick(s, 2.7);
  assert.equal(s.fence.hp, s.fence.maxHp);
  assert.ok(s.projectiles.length > 0);
  const danger = review(load(s), 'defeat');
  assert.equal(danger.key, 'surges');
  assert.equal(danger.tone, 'warning');
  assert.equal(danger.wave, 5);
  assert.equal(danger.count, 1);
  assert.match(danger.hint.zh, /超载/);

  const wave = getStagePhases(220)[7];
  s.wave.current = 8;
  s.time = wave.from;
  beginFrontierWave(s, getStageSpec(220), wave);
  s.overdrive.charge = 100;
  assert.ok(triggerOverdrive(s).ok);
  tick(s, STEP);
  assert.equal(review(s).key, 'tideStop');
  assert.equal(review(s).wave, 8);
  // An old missed tide is not described as the reason for a defeat much later.
  s.wave.current = s.systems.frontier.wave = 20;
  assert.equal(review(s, 'defeat').key, 'wave');
  assert.equal(review(s, 'defeat').wave, 20);
});

test('crossfire and overload reports call out the exact trial counter', () => {
  const cliff = encounter(240, 3, true);
  tick(cliff, STEP);
  cliff.enemies = [];
  tick(cliff, 6);
  assert.equal(review(load(cliff)).key, 'backup');
  assert.match(review(cliff).hint.en, /manually/);

  const relay = encounter(230, 8, true);
  relay.systems.frontier.heat = 99;
  tick(relay, .5);
  assert.equal(review(load(relay)).key, 'eruption');
  assert.match(review(relay).hint.en, /prism/);
  assert.doesNotMatch(review(relay).hint.zh, /冰电/);
});

test('the first unhandled Eclipse sector has a precise next step, old runs and endless remain safe', () => {
  const s = encounter(260, 20);
  const f = s.systems.frontier;
  f.blockMask = 11;
  const report = review(s);
  assert.equal(report.key, 'sector');
  assert.equal(report.count, 3);
  assert.equal(report.wave, 11);
  assert.match(report.hint.zh, /排热/);
  f.blockMask = 15;
  assert.equal(review(s).key, 'wave');
  assert.equal(review({ ...s, endless: true }), null);
  assert.equal(getFrontierReview(null), null);
  assert.equal(review({ stageNumber: 200 }), null);
  assert.equal(review(s, 'abandon'), null);
});

test('reporting accepts missing legacy records but rejects forged or oversized counters', () => {
  const s = encounter(220, 5);
  tick(s, 3);
  for (const invalid of [
    { surges: { wave: 6, count: 1 } },
    { surges: { wave: 5, count: 2 } },
    { surges: { wave: 5, count: -1 } },
    { surges: { wave: 5, count: 1.5 } },
    { constructor: { wave: 5, count: 1 } },
    { armor: { wave: 5, count: 1 } },
    [], 'surges', null,
  ]) {
    const checkpoint = exportRun(s);
    checkpoint.systems.frontier.review = invalid;
    assert.equal(validateRun(checkpoint).ok, false, JSON.stringify(invalid));
  }
  delete s.systems.frontier.review;
  assert.ok(load(s));
});

