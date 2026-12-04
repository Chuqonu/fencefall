// Boss & Berserker enrage belongs to updateMovement:
// - boss_corpse_ball enrages at <= 50% HP (1.25x speed, boss_enrage + popup:'enrage').
// - berserker enrages below 30% HP (2.5s invulnerability + 2.0x speed), stopped ONLY by Freeze.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {STEP} from '../src/shared.js';
import {ENEMIES} from '../src/data/enemies.js';
import {spawnEnemy, updateMovement} from '../src/systems/movement.js';
import {damageEnemy} from '../src/systems/combat.js';
import {applyStatus} from '../src/systems/status.js';

const bossSpecial = ENEMIES.boss_corpse_ball.special;
const threshold = bossSpecial?.enrageThreshold;

function fresh(runId) {
  return prepare(createRun({seed: 401, difficulty: 'normal', stage: 5, runId}));
}

test('boss_corpse_ball above 50% HP stays calm and advances at base speed', () => {
  assert.equal(threshold, 0.5);
  assert.equal(bossSpecial.enrageSpeedMult, 1.25);

  const state = fresh('boss-enrage-calm');
  const enemy = spawnEnemy(state, 'boss_corpse_ball', {x: 180, y: 120, hp: 1000, exactStats: true});
  enemy.hp = 501;
  const startY = enemy.y;
  const baseSpeed = enemy.speed;

  updateMovement(state, STEP);
  updateMovement(state, STEP);

  assert.equal(enemy.enraged, false);
  assert.equal(enemy.speed, baseSpeed);
  assert.ok(Math.abs((enemy.y - startY) - baseSpeed * 2 * STEP) < 1e-6);
  assert.equal(state.events.some((e) => e?.type === 'boss_enrage'), false);
});

test('boss_corpse_ball at 50% HP sets enraged, moves 1.25x faster without mutating base speed, and emits once', () => {
  const state = fresh('boss-enrage-drop');
  const enemy = spawnEnemy(state, 'boss_corpse_ball', {x: 180, y: 120, hp: 1000, exactStats: true});
  enemy.hp = 501;
  updateMovement(state, STEP);
  assert.equal(enemy.enraged, false);

  const baseSpeed = enemy.speed;
  enemy.hp = 500;
  const yBefore = enemy.y;
  updateMovement(state, STEP);

  assert.equal(enemy.enraged, true);
  assert.equal(enemy.speed, baseSpeed, 'base speed stays intact while multiplier applies in movement');
  assert.ok(
    Math.abs((enemy.y - yBefore) - baseSpeed * bossSpecial.enrageSpeedMult * STEP) < 1e-6,
    `enraged step ${enemy.y - yBefore} vs expected ${baseSpeed * bossSpecial.enrageSpeedMult * STEP}`
  );
  assert.equal(state.events.filter((e) => e?.type === 'boss_enrage' && e.bossId === 'boss_corpse_ball').length, 1);
  assert.equal(state.events.filter((e) => e?.type === 'popup' && e.tag === 'enrage').length, 1);

  const ySecond = enemy.y;
  updateMovement(state, STEP);
  assert.equal(enemy.enraged, true);
  assert.ok(Math.abs((enemy.y - ySecond) - baseSpeed * bossSpecial.enrageSpeedMult * STEP) < 1e-6);
  assert.equal(state.events.filter((e) => e?.type === 'boss_enrage').length, 1);
});

test('berserker below 30% HP gains 2.5s invuln + 2x speed, and Freeze cancels both', () => {
  const spec = ENEMIES.berserker.special;
  assert.equal(spec.enrageThreshold, 0.30);
  assert.equal(spec.enrageDuration, 2.5);
  assert.equal(spec.enrageSpeedMult, 2.0);
  assert.equal(spec.stoppedByFreeze, true);

  const state = fresh('berserker-enrage');
  const z = spawnEnemy(state, 'berserker', {x: 180, y: 100, hp: 1000, exactStats: true});
  z.hp = 290;

  const yBefore = z.y;
  updateMovement(state, STEP);
  assert.equal(z.enraged, true);
  assert.equal(z.enrageTriggered, true);
  assert.ok(z.invulnTimer > 2.4 && z.invulnTimer <= 2.5);
  assert.ok(Math.abs((z.y - yBefore) - z.speed * 2.0 * STEP) < 1e-6);

  // Direct damage is blocked while invulnerable
  const dealtWhileInvuln = damageEnemy(state, z, 200, {damageType: 'physical'});
  assert.equal(dealtWhileInvuln, 0);
  assert.equal(z.hp, 290);

  // Freeze immediately stops berserker enrage and invulnerability
  assert.equal(applyStatus(state, z, {type: 'freeze', duration: 1.5}).ok, true);
  assert.equal(z.enraged, false);
  assert.equal(z.invulnTimer, 0);
  const dealtAfterFreeze = damageEnemy(state, z, 100, {damageType: 'ice', noCrit: true});
  assert.ok(dealtAfterFreeze > 0);
  assert.ok(z.hp < 290);
});
