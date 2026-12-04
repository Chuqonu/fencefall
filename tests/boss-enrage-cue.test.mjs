// A boss_enrage event maps to boss feedback in describeFeedback/collectFeedback,
// and live boss_corpse_ball enrage at its 0.5 HP threshold emits both boss_enrage and popup:'enrage'.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {STEP} from '../src/shared.js';
import {ENEMIES} from '../src/data/enemies.js';
import {spawnEnemy, updateMovement} from '../src/systems/movement.js';
import {collectFeedback, describeFeedback} from '../src/render/effects.js';

const threshold = ENEMIES.boss_corpse_ball.special?.enrageThreshold;

function cue(x, y) {
  return {type: 'boss_enrage', bossId: 'boss_corpse_ball', x, y, time: 1.25};
}

function bossItems(batch) {
  return batch.filter((item) => item && item.type === 'boss');
}

test('describeFeedback returns type boss for a boss_enrage event with finite x and y', () => {
  const event = cue(180, 120);
  assert.equal(Number.isFinite(event.x), true);
  assert.equal(Number.isFinite(event.y), true);
  const desc = describeFeedback(event);
  assert.ok(desc, 'describeFeedback returned null for boss_enrage');
  assert.equal(desc.type, 'boss');
  assert.equal(desc.x, 180);
  assert.equal(desc.y, 120);
  assert.equal(event.type, 'boss_enrage');
});

test('collectFeedback keeps the boss item from a boss_enrage event without mutating input', () => {
  const event = cue(180, 120);
  const input = [
    {type: 'shot', x: 180, y: 546, angle: -Math.PI / 2, element: 'physical', time: 1},
    {type: 'hit', x: 90, y: 210, amount: 42, damageType: 'fire', time: 1.1},
    event,
    {type: 'enemy_kill', x: 90, y: 210, kind: 'walker', time: 1.2},
  ];
  const before = JSON.stringify(input);
  const batch = collectFeedback(input);
  assert.equal(JSON.stringify(input), before, 'collectFeedback mutated the event list');
  const bosses = bossItems(batch);
  assert.equal(bosses.length, 1, 'collectFeedback did not keep the boss item');
  assert.equal(bosses[0].x, 180);
  assert.equal(bosses[0].y, 120);
  assert.equal(batch.some((item) => item.type === 'shot'), true);
  assert.equal(batch.some((item) => item.type === 'hit'), true);
  assert.equal(batch.some((item) => item.type === 'kill'), true);
});

test('live boss_corpse_ball enrage at catalog threshold feeds boss and enrage popup feedback', () => {
  assert.equal(threshold, 0.5, 'catalog enrage threshold moved');
  const maxHp = 1000;
  const atHp = maxHp * threshold;
  const aboveHp = Math.floor(atHp) + 1;

  const state = prepare(createRun({seed: 401, difficulty: 'normal', stage: 5, runId: 'boss-enrage-cue'}));
  const enemy = spawnEnemy(state, 'boss_corpse_ball', {x: 180, y: 120, hp: maxHp, exactStats: true});
  enemy.hp = aboveHp;

  updateMovement(state, STEP);
  assert.equal(
    state.events.some((event) => event?.type === 'boss_enrage'),
    false,
    'boss_enrage emitted above catalog threshold'
  );

  enemy.hp = atHp;
  updateMovement(state, STEP);
  const event = state.events.find((item) => item?.type === 'boss_enrage' && item.bossId === 'boss_corpse_ball');
  assert.ok(event, 'boss_enrage was not emitted at catalog threshold');
  const popup = state.events.find((item) => item?.type === 'popup' && item.tag === 'enrage');
  assert.ok(popup, 'enrage popup was not emitted at catalog threshold');
  assert.equal(Number.isFinite(popup.x), true);
  assert.equal(Number.isFinite(popup.y), true);

  const bossDesc = describeFeedback(event);
  assert.ok(bossDesc, 'describeFeedback returned null for emitted boss_enrage');
  assert.equal(bossDesc.type, 'boss');

  const popupDesc = describeFeedback(popup);
  assert.ok(popupDesc, 'describeFeedback returned null for emitted enrage popup');
  assert.equal(popupDesc.type, 'popup');
  assert.equal(popupDesc.tag, 'enrage');

  const types = state.events.map((item) => item.type);
  const batch = collectFeedback(state.events);
  assert.deepEqual(state.events.map((item) => item.type), types);
  assert.equal(bossItems(batch).length, 1, 'collectFeedback did not keep the emitted boss item');
  assert.equal(batch.filter((item) => item.type === 'popup' && item.tag === 'enrage').length, 1);
});
