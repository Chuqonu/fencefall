// Boss & Berserker enrage triggers exactly once and never compounds speed or duplicates events.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {STEP} from '../src/shared.js';
import {ENEMIES} from '../src/data/enemies.js';
import {spawnEnemy, updateMovement} from '../src/systems/movement.js';

const bossSpecial = ENEMIES.boss_corpse_ball.special;
const threshold = bossSpecial.enrageThreshold;

function enrageEvents(state) {
  return (state.events || []).filter((event) => event?.type === 'boss_enrage');
}

test('boss_corpse_ball enrage applies once at 50% HP and does not compound or emit twice', () => {
  assert.equal(threshold, 0.5);
  assert.ok(bossSpecial.enrageSpeedMult > 1);

  const maxHp = 1000;
  const atHp = maxHp * threshold;
  const aboveHp = Math.floor(atHp) + 1;

  const state = prepare(createRun({seed: 402, difficulty: 'normal', stage: 5, runId: 'enrage-once'}));
  const enemy = spawnEnemy(state, 'boss_corpse_ball', {x: 180, y: 120, hp: maxHp, exactStats: true});
  enemy.hp = aboveHp;
  const baseSpeed = enemy.speed;
  assert.equal(enemy.enraged, false);

  updateMovement(state, STEP);
  assert.equal(enemy.enraged, false);
  assert.equal(enrageEvents(state).length, 0);

  enemy.hp = atHp;
  const y1 = enemy.y;
  updateMovement(state, STEP);
  const step1 = enemy.y - y1;
  assert.equal(enemy.enraged, true);
  assert.equal(enemy.speed, baseSpeed, 'base speed must not be overwritten');
  assert.ok(Math.abs(step1 - baseSpeed * bossSpecial.enrageSpeedMult * STEP) < 1e-6);
  assert.equal(enrageEvents(state).length, 1);
  assert.equal(enemy.hp, atHp);

  // Repeated ticks at the same HP keep 1.25x speed (no compounding) and 1 boss_enrage event
  const y2 = enemy.y;
  updateMovement(state, STEP);
  const step2 = enemy.y - y2;
  assert.equal(enemy.enraged, true);
  assert.equal(enemy.speed, baseSpeed);
  assert.ok(Math.abs(step2 - step1) < 1e-9, `second step ${step2} differed from first ${step1}`);
  assert.equal(enrageEvents(state).length, 1);
});

test('berserker <30% HP invuln enrage triggers at most once per enemy', () => {
  const state = prepare(createRun({seed: 403, difficulty: 'normal', stage: 26, runId: 'berserker-once'}));
  const z = spawnEnemy(state, 'berserker', {x: 180, y: 60, hp: 1000, exactStats: true});
  z.hp = 250;

  updateMovement(state, STEP);
  assert.equal(z.enrageTriggered, true);
  assert.equal(z.enraged, true);
  assert.ok(z.invulnTimer > 0);
  assert.equal(state.events.filter((e) => e.type === 'popup' && e.tag === 'enrage').length, 1);

  // Let the 2.5s enrage duration expire while still below 30% HP
  for (let i = 0; i < 160; i += 1) {
    updateMovement(state, STEP);
  }
  assert.equal(z.enraged, false);
  assert.equal(z.invulnTimer, 0);

  // Further ticks while still at 25% HP must NOT re-trigger enrage or invulnerability
  updateMovement(state, STEP);
  assert.equal(z.enraged, false);
  assert.equal(z.invulnTimer, 0);
  assert.equal(state.events.filter((e) => e.type === 'popup' && e.tag === 'enrage').length, 1);
});
