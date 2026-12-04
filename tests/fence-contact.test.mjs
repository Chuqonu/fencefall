// Contact lock: melee enemies reduce wall HP only after reaching stopY = fenceY - radius.
// Defenders have no HP, passive wall regen is 0, and enemy projectiles damage the wall
// only upon reaching fenceY.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare, step} from '../src/engine.js';
import {ARENA, STEP, slotGeometry} from '../src/shared.js';
import {ENEMIES, ENEMY_KINDS} from '../src/data/enemies.js';
import {getStopY, spawnEnemy, updateMovement} from '../src/systems/movement.js';
import {FENCE_REGEN_PER_SECOND, addProjectile, updateCombat} from '../src/systems/combat.js';

const MELEE_KINDS = ENEMY_KINDS.filter((kind) => !ENEMIES[kind].range);
const SHORTFALL = 2;
const APPROACH = 24;
const BITE = 12;
const HEALTH_KEYS = ['hp', 'health', 'maxHp', 'durability', 'shield'];
const COLUMN_X = Array.from({length: ARENA.cols}, (_, col) => slotGeometry(col).x);
const POSITIONS = [
  {x: COLUMN_X[0], name: 'column'},
  {x: 200, name: 'between columns'},
];

function fresh(runId) {
  const state = prepare(createRun({seed: 21, runId, difficulty: 'normal'}));
  state.gun.fireTimer = 600;
  state.fence.flatDr = 0;
  state.fence.pctDr = 0;
  state.fence.immunityHits = 0;
  state.metaStats.wallSkills = [];
  // Hold campaign waves so only test-spawned enemies exist
  state.director.nextWave = 20;
  state.director.queue = [{at: 1e9, kind: 'walker', waveNum: 20}];
  return state;
}

function assertHeroNoHealth(state, label) {
  const hero = state.slots[2].unit;
  assert.ok(hero && hero.kind === 'hero', label);
  for (const key of HEALTH_KEYS) {
    assert.equal(Object.hasOwn(hero, key), false, `${label}: hero has ${key}`);
  }
}

function summonMelee(state, kind, x) {
  const enemy = spawnEnemy(state, kind, {
    x,
    y: 0,
    hp: 1e7,
    damage: BITE,
    exactStats: true,
  });
  enemy.attackInterval = 0.35;
  enemy.attackTimer = 0;
  enemy.attackCooldown = 0;
  enemy.damage = BITE;
  enemy.speed = 0;
  enemy.driftAmp = 0;
  enemy.driftVelocity = 0;
  enemy.burrowed = false;
  return enemy;
}

test('melee enemies short of the wall never reduce wall HP', () => {
  assert.equal(FENCE_REGEN_PER_SECOND, 0);
  for (const mode of ['movement', 'engine']) {
    for (const position of POSITIONS) {
      for (const kind of MELEE_KINDS) {
        const label = `${mode} ${kind} ${position.name}`;
        const state = fresh(`short-${mode}-${kind}-${position.x}`);
        assertHeroNoHealth(state, label);
        const enemy = summonMelee(state, kind, position.x);
        const stopY = getStopY(enemy);
        enemy.y = stopY - SHORTFALL;
        enemy.speed = 0;
        const startHp = state.fence.hp;
        const startMax = state.fence.maxHp;

        for (let i = 0; i < 60; i += 1) {
          if (mode === 'engine') {
            state.gun.fireTimer = 600;
            step(state);
          } else {
            updateMovement(state, STEP);
            updateCombat(state, STEP);
          }
        }

        assert.equal(state.fence.hp, startHp, label);
        assert.equal(state.fence.maxHp, startMax, label);
        assert.equal(state.stats.fenceDamage, 0, label);
        assert.equal(state.phase, 'playing', label);
        assert.ok(enemy.y <= stopY - 1.5, `${label} advanced to ${enemy.y}`);
        assert.equal(enemy.attacking, false, label);
      }
    }
  }
});

test('wall loses HP only after a walking melee enemy reaches stopY = fenceY - radius', () => {
  for (const position of POSITIONS) {
    for (const kind of MELEE_KINDS) {
      const label = `walk ${kind} ${position.name}`;
      const state = fresh(`walk-${kind}-${position.x}`);
      const enemy = summonMelee(state, kind, position.x);
      const stopY = getStopY(enemy);
      enemy.y = stopY - APPROACH;
      enemy.speed = 120;
      const startHp = state.fence.hp;
      const multiHit = Math.max(1, ENEMIES[kind].special?.multiHit || 1);
      let sawGap = false;
      let sawHit = false;

      for (let i = 0; i < 120; i += 1) {
        const before = state.fence.hp;
        updateMovement(state, STEP);
        updateCombat(state, STEP);
        assert.ok(enemy.y <= stopY + 1e-4, `${label} crossed wall at ${enemy.y}`);
        assert.ok(enemy.y < ARENA.frontY, label);
        if (enemy.y < stopY - 0.5) {
          sawGap = true;
          assert.equal(state.fence.hp, before, label);
          assert.equal(state.fence.hp, startHp, label);
          assert.equal(state.stats.fenceDamage, 0, label);
        } else if (state.fence.hp < startHp) {
          sawHit = true;
          assert.equal(startHp - state.fence.hp, BITE * multiHit, label);
          assert.equal(state.stats.fenceDamage, BITE * multiHit, label);
          break;
        }
      }

      assert.equal(sawGap, true, label);
      assert.equal(sawHit, true, label);
      assert.ok(state.fence.hp > 0, label);
      assert.equal(state.fence.maxHp, startHp, label);
    }
  }
});

test('a contacting enemy clamps to stopY and bites the wall without passive wall regen', () => {
  for (const kind of MELEE_KINDS) {
    const label = `plant ${kind}`;
    const state = fresh(`plant-${kind}`);
    assertHeroNoHealth(state, label);
    const enemy = summonMelee(state, kind, 200);
    const stopY = getStopY(enemy);
    enemy.y = ARENA.fenceY + 30;
    enemy.speed = 40;
    const startHp = state.fence.hp;
    const multiHit = Math.max(1, ENEMIES[kind].special?.multiHit || 1);

    step(state);
    assert.ok(Math.abs(enemy.y - stopY) <= 1e-4, `${label} y ${enemy.y}`);
    assert.ok(enemy.y < state.slots[0].y, label);
    assert.equal(startHp - state.fence.hp, BITE * multiHit, label);
    assert.equal(state.stats.fenceDamage, BITE * multiHit, label);
    assert.equal(state.phase, 'playing', label);
    assertHeroNoHealth(state, label);
  }
});

test('an enemy projectile reduces wall HP only after reaching fenceY', () => {
  const state = fresh('enemy-bolt');
  const gap = 48;
  const speed = 120;
  const damage = 25;
  const startHp = state.fence.hp;

  addProjectile(state, {
    id: 'enemy_bolt_1',
    kind: 'enemy_shot',
    owner: 'enemy',
    attackerId: 'e_ranged',
    x: 200,
    y: ARENA.fenceY - gap,
    vx: 0,
    vy: speed,
    speed,
    damage,
    life: 3,
  });

  const stepDist = speed * STEP;
  const safeSteps = Math.floor((gap - 8) / stepDist);
  assert.ok(safeSteps >= 8);
  for (let i = 0; i < safeSteps; i += 1) {
    state.gun.fireTimer = 600;
    step(state);
  }
  const bolt = state.projectiles.find((p) => p.id === 'enemy_bolt_1');
  assert.ok(bolt, 'bolt vanished before wall');
  assert.ok(bolt.y < ARENA.fenceY);
  assert.equal(state.fence.hp, startHp);
  assert.equal(state.stats.fenceDamage, 0);

  const arriveSteps = Math.ceil((gap + 4) / stepDist);
  for (let i = 0; i < arriveSteps && state.fence.hp === startHp; i += 1) {
    state.gun.fireTimer = 600;
    step(state);
  }
  assert.equal(state.fence.hp, startHp - damage);
  assert.equal(state.stats.fenceDamage, damage);
  assert.equal(state.projectiles.some((p) => p.id === 'enemy_bolt_1'), false);
  assert.equal(state.phase, 'playing');
});
