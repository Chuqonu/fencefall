import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, prepare, exportRun, setManualAim, triggerOverdrive } from '../src/engine.js';
import { validateRun } from '../src/storage.js';
import { getStagePhases } from '../src/data/expeditions.js';
import { DAMAGE_TYPES, STEP } from '../src/shared.js';
import { updateWaves } from '../src/systems/waves.js';
import {
  frontierDamage, getFrontierCue, getFrontierObjective, getFrontierReview,
} from '../src/systems/frontier.js';

function start(stage) {
  const s = prepare(createRun({ stage, seed: 11, runId: 'challenge-' + stage }));
  s.time = getStagePhases(stage)[2].from;
  s.director.nextWave = 2;
  s.wave.current = 3;
  updateWaves(s, STEP);
  const leader = s.enemies.find(e => e.isElite);
  assert.ok(leader);
  leader.y = 150;
  return s;
}

function shot(s, type = 'physical', dot = false, skill = 'gun') {
  s.time += .2;
  const leader = s.enemies.find(e => e.isElite);
  return frontierDamage(s, leader, 100, type, skill, dot);
}

function restore(s) {
  const result = validateRun(exportRun(s));
  assert.equal(result.ok, true, result.reason);
  const t = prepare(result.value);
  assert.deepEqual(getFrontierObjective(t), getFrontierObjective(s));
  assert.deepEqual(getFrontierCue(t), getFrontierCue(s));
  t.paused = false;
  return t;
}

test('first three missions teach ordinary armor and prism breaks, late missions require different actions', () => {
  for (const stage of [201, 203, 221, 223]) {
    const s = start(stage);
    for (let i = 0; i < 4; ++i) shot(s, i === 1 ? 'fire' : 'physical');
    assert.equal(getFrontierObjective(s).count, 1);
  }
  for (const stage of [204, 207, 224, 227]) assert.equal(getFrontierObjective(stage).target, 3);
  for (const stage of [208, 209, 210]) assert.equal(getFrontierObjective(stage).target, 5);
  for (const stage of [228, 229, 230]) assert.equal(getFrontierObjective(stage).target, 4);
});

test('a manual impact marks a live set, survives a reload and credits only once when the last plate breaks', () => {
  let s = start(204);
  setManualAim(s, true, 100, 150);
  shot(s);
  setManualAim(s, false);
  assert.equal(getFrontierObjective(s).count, 0);
  s = restore(s);
  for (let i = 0; i < 3; ++i) shot(s);
  assert.equal(getFrontierObjective(s).count, 1);
  assert.match(getFrontierCue(s, 'zh').label, /精准/);
  assert.match(getFrontierCue(s).hint, /1\/3/);
  for (let i = 0; i < 4; ++i) shot(s);
  assert.equal(getFrontierObjective(s).count, 1);
  s.phase = 'victory';
  const review = getFrontierReview(s);
  assert.equal(review.key, 'precision');
  assert.match(review.hint.en, /aiming/);
});

test('Overdrive hits count and unaimed automatic hits, dots or an unrelated manual skill do not', () => {
  for (const mode of ['trigger', 'dot', 'skill', 'none']) {
    const s = start(208);
    if (mode === 'trigger') {
      s.overdrive.charge = 100;
      assert.ok(triggerOverdrive(s).ok);
    }
    if (mode === 'dot' || mode === 'skill') {
      setManualAim(s, true, 100, 150);
      shot(s, 'electric', mode === 'dot', mode === 'skill' ? 'electro_pierce' : 'gun');
      setManualAim(s, false);
    }
    for (let i = 0; i < 4; ++i) shot(s);
    assert.equal(s.systems.frontier.breaks, 1);
    assert.equal(getFrontierObjective(s).count, mode === 'trigger' ? 1 : 0);
  }
});

test('prism pairs ignore order, DoT ticks and repeats, then remember all fifteen combinations after saves', () => {
  let s = start(228);
  shot(s);
  shot(s, 'fire', true);
  assert.equal(getFrontierObjective(s).count, 0);
  shot(s, 'fire');
  assert.equal(getFrontierObjective(s).count, 1);
  assert.match(getFrontierCue(s).label, /Phys\+Fire/);
  s = restore(s);
  s.time += 2;
  shot(s, 'fire');
  shot(s);
  assert.equal(s.systems.frontier.breaks, 2);
  assert.equal(getFrontierObjective(s).count, 1);
  assert.equal(getFrontierReview({ ...s, phase: 'victory' }).key, 'pairs');
  for (let i = 0; i < DAMAGE_TYPES.length; ++i) {
    for (let j = 0; j < i; ++j) {
      s.time += 2;
      shot(s, DAMAGE_TYPES[i]);
      shot(s, DAMAGE_TYPES[j]);
    }
  }
  s = restore(s);
  assert.equal(s.systems.frontier.prismPairs.length, 15);
  assert.equal(getFrontierObjective(s).count, 4);
  assert.equal(getFrontierObjective(s).achieved, false);
  s.phase = 'victory';
  assert.equal(getFrontierObjective(s).achieved, true);
});

test('invalid timestamps, pair direction, repetitions and marks cannot manufacture a medal on reload', () => {
  const s = start(224);
  shot(s);
  shot(s, 'fire');
  const saved = exportRun(s);
  for (const edit of [
    { prismPairs: [6] }, { prismPairs: [0] }, { prismPairs: [-1] }, { prismPairs: ['1'] },
    { prismPairs: [1, 1], breaks: 2 }, { prismPairs: [99] }, { lastPairAt: s.time + 1 },
    { precisionBreaks: 1, lastPrecisionAt: 0 }, { prismPairs: [] },
  ]) {
    const corrupt = structuredClone(saved);
    Object.assign(corrupt.systems.frontier, edit);
    assert.equal(validateRun(corrupt).ok, false, JSON.stringify(edit));
  }
  const armor = start(204);
  const raw = exportRun(armor);
  const leader = raw.enemies.find(e => e.isElite);
  leader.frontierAimed = 42;
  assert.equal(validateRun(raw).ok, false);
  leader.frontierAimed = true;
  Object.assign(raw.systems.frontier, { precisionBreaks: 2, lastPrecisionAt: 0 });
  assert.equal(validateRun(raw).ok, false);
});
