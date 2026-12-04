// Slow scales the speed already stored on the enemy, once.
// A 0.5 slow moves half of that speed in one second and leaves enemy.speed alone.
// Stun, freeze, and paralyze at the same spot do not move. The hero stays on slot 2.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../src/engine.js';
import {spawnEnemy, updateMovement} from '../src/systems/movement.js';
import {applyStatus} from '../src/systems/status.js';

const SPEED = 80;
const SLOW_FACTOR = 0.5;
const STEP_SECONDS = 1;
const X = 180;
const Y = 40;

function heroSlots(state) {
  const slots = [];
  for (let index = 0; index < state.slots.length; index += 1) {
    const unit = state.slots[index].unit;
    if (unit && (unit.kind === 'hero' || unit.type === 'hero')) slots.push(index);
  }
  return slots;
}

function placeWalker(state) {
  const enemy = spawnEnemy(state, 'walker', {
    x: X,
    y: Y,
    speed: SPEED,
  });
  enemy.speed = SPEED;
  enemy.driftAmp = 0;
  enemy.driftFreq = 0;
  enemy.driftPhase = 0;
  enemy.driftVelocity = 0;
  assert.equal(enemy.kind, 'walker');
  assert.equal(enemy.speed, SPEED);
  assert.equal(enemy.x, X);
  assert.equal(enemy.y, Y);
  assert.equal(enemy.dead, false);
  return enemy;
}

test('a slowed walker moves at half speed once, and stun/freeze/paralyze do not move or rewrite speed', () => {
  const state = createRun({seed: 614, difficulty: 'normal', runId: 'slow-speed-lock'});
  assert.equal(state.phase, 'playing');
  assert.equal(state.paused, false);
  assert.equal(state.hiddenPaused, false);
  const hero = state.slots[2].unit;
  assert.equal(hero.kind, 'hero');
  assert.deepEqual(heroSlots(state), [2]);

  const slowed = placeWalker(state);
  const stunned = placeWalker(state);
  const frozen = placeWalker(state);
  const paralyzed = placeWalker(state);

  assert.equal(applyStatus(state, slowed, {type: 'slow', power: SLOW_FACTOR, duration: 4}).ok, true);
  assert.equal(applyStatus(state, stunned, {type: 'stun', duration: 2}).ok, true);
  assert.equal(applyStatus(state, frozen, {type: 'freeze', duration: 2}).ok, true);
  assert.equal(applyStatus(state, paralyzed, {type: 'paralyze', duration: 2}).ok, true);

  const startY = slowed.y;
  updateMovement(state, STEP_SECONDS);

  assert.equal(slowed.y - startY, SPEED * SLOW_FACTOR);
  assert.equal(slowed.y, startY + SPEED / 2);
  assert.equal(slowed.speed, SPEED);
  for (const held of [stunned, frozen, paralyzed]) {
    assert.equal(held.y, startY);
    assert.equal(held.x, X);
    assert.equal(held.speed, SPEED);
  }
  assert.equal(state.slots[2].unit, hero);
  assert.equal(state.slots[2].unit.kind, 'hero');
  assert.deepEqual(heroSlots(state), [2]);
});
