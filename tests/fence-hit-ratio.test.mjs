// Wall damage & hit events across melee v6 enemies:
// - Melee bites emit wall_hit (aliased to fence_hit in describeFeedback) with exact amount and wall HP ratios.
// - Wall Immunity stacks block damage cleanly (blockedByImmunity: true) + counterattack.
// - Emptying wall HP to 0 triggers true defeat with zero free lethal surge cheese.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare, step} from '../src/engine.js';
import {ARENA, STEP} from '../src/shared.js';
import {ENEMIES, ENEMY_KINDS} from '../src/data/enemies.js';
import {getStopY, spawnEnemy} from '../src/systems/movement.js';
import {updateCombat} from '../src/systems/combat.js';
import {describeFeedback} from '../src/render/effects.js';

const MELEE_KINDS = ENEMY_KINDS.filter((kind) => !ENEMIES[kind].range);
const LOW = 0.3;

function fresh(runId) {
  const state = prepare(createRun({seed: 830, difficulty: 'normal', runId}));
  state.gun.fireTimer = 600;
  state.fence.flatDr = 0;
  state.fence.pctDr = 0;
  state.fence.immunityHits = 0;
  state.metaStats.wallSkills = [];
  return state;
}

function plant(state, kind) {
  const enemy = spawnEnemy(state, kind, {
    x: 180,
    y: ARENA.fenceY,
    hp: 1e7,
    exactStats: true,
  });
  enemy.y = getStopY(enemy);
  enemy.attacking = true;
  enemy.attackTimer = 0;
  enemy.burrowed = false;
  enemy.driftAmp = 0;
  enemy.driftVelocity = 0;
  return enemy;
}

function biteOnce(state) {
  state.events = [];
  updateCombat(state, STEP);
  return state.events.filter((e) => e && e.type === 'wall_hit');
}

for (const kind of MELEE_KINDS) {
  test(`a ${kind} melee attack emits wall_hit and reduces wall HP accurately across high/30%/low bands`, () => {
    const multiHit = Math.max(1, ENEMIES[kind].special?.multiHit || 1);

    // 1) High HP band (> 30%)
    const highState = fresh(`wall-ratio-high-${kind}`);
    const enemy = plant(highState, kind);
    const hitDmg = enemy.damage;
    const totalDmg = hitDmg * multiHit;
    const maxHp = highState.fence.maxHp;
    assert.ok(totalDmg > 0 && totalDmg < maxHp * 0.5, kind);

    const highHits = biteOnce(highState);
    assert.equal(highHits.length, multiHit, kind);
    assert.equal(highState.fence.hp, maxHp - totalDmg, kind);
    assert.equal(highState.stats.fenceDamage, totalDmg, kind);
    assert.ok(highState.fence.hp / maxHp > LOW, kind);
    for (const ev of highHits) {
      assert.equal(ev.amount, hitDmg, kind);
      assert.equal(ev.blockedByImmunity, false, kind);
      const fb = describeFeedback(ev);
      assert.equal(fb?.type, 'fence_hit', kind);
    }

    // 2) Landing exactly at 30% wall HP
    const lineState = fresh(`wall-ratio-line-${kind}`);
    plant(lineState, kind);
    const lineHp = Math.round(lineState.fence.maxHp * LOW);
    lineState.fence.hp = lineHp + totalDmg;
    const lineHits = biteOnce(lineState);
    assert.equal(lineHits.length, multiHit, kind);
    assert.equal(lineState.fence.hp, lineHp, kind);
    assert.ok(lineState.fence.hp / lineState.fence.maxHp <= LOW + 1e-3, kind);

    // 3) Below 30% wall HP
    const lowState = fresh(`wall-ratio-low-${kind}`);
    plant(lowState, kind);
    lowState.fence.hp = lineHp;
    const lowHits = biteOnce(lowState);
    assert.equal(lowHits.length, multiHit, kind);
    assert.equal(lowState.fence.hp, lineHp - totalDmg, kind);
    assert.ok(lowState.fence.hp / lowState.fence.maxHp < LOW, kind);
  });
}

test('wall immunity blocks hits cleanly, counterattacks, and 0 wall HP ends in true defeat', () => {
  const state = fresh('wall-immunity-and-defeat');
  state.fence.immunityHits = 1;
  state.fence.maxImmunityHits = 1;
  const enemy = plant(state, 'walker');
  const hpBefore = state.fence.hp;
  const enemyHpBefore = enemy.hp;

  const blockedHits = biteOnce(state);
  assert.equal(blockedHits.length, 1);
  assert.equal(blockedHits[0].amount, 0);
  assert.equal(blockedHits[0].blockedByImmunity, true);
  assert.equal(state.fence.hp, hpBefore);
  assert.equal(state.fence.immunityHits, 0);
  assert.ok(enemy.hp < enemyHpBefore, 'wall immunity should counterattack the attacker');
  assert.ok(state.events.some((e) => e.type === 'popup' && e.tag === 'wall_immune'));

  // Lethal hit drops wall to 0 HP -> step transitions straight to defeat (no free surge cheese)
  state.fence.hp = 1;
  enemy.attackTimer = 0;
  const lethalHits = biteOnce(state);
  assert.equal(lethalHits.length, 1);
  assert.equal(state.fence.hp, 0);

  step(state);
  assert.equal(state.phase, 'defeat');
  assert.ok(state.events.some((e) => e.type === 'run_end' && e.outcome === 'defeat' && e.stars === 0));
});
