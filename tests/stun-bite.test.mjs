// A stun stops fence bites. A stunnable melee enemy already on the fence with a living stun
// does not reduce wall HP when updateCombat runs for less than that stun.
// After the stun expires, one attack deals catalog damage (multiplied by multiHit where applicable).
// Stun-immune enemies and shielded Armored zombies properly reject stun.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {ARENA, DIFFICULTIES, STEP} from '../src/shared.js';
import {ENEMIES} from '../src/data/enemies.js';
import {getStopY, spawnEnemy} from '../src/systems/movement.js';
import {updateCombat} from '../src/systems/combat.js';
import {applyStatus, isStunned, updateStatuses} from '../src/systems/status.js';

const MELEE_KINDS = Object.keys(ENEMIES).filter(kind => !(ENEMIES[kind].range > 0));
const STUNNABLE_MELEE = MELEE_KINDS.filter(
  kind => !(ENEMIES[kind].statusImmune || []).includes('stun') && !(ENEMIES[kind].hitShield > 0)
);
const IMMUNE_MELEE = MELEE_KINDS.filter(
  kind => (ENEMIES[kind].statusImmune || []).includes('stun')
);
const STUN = 3.2;

function fresh(runId) {
  const state = createRun({seed: 514, difficulty: 'normal', runId});
  prepare(state);
  // Isolate pure enemy bite behavior from hero shots and Lv.1 Bastion shockwave knockback
  state.gun.fireTimer = 999;
  state.metaStats.wallSkills = [];
  state.fence.flatDr = 0;
  state.fence.pctDr = 0;
  state.fence.immunityHits = 0;
  return state;
}

function plantAtFence(state, kind) {
  const def = ENEMIES[kind];
  const stopY = getStopY({radius: def.radius, range: def.range});
  const enemy = spawnEnemy(state, kind, {
    x: 180,
    y: stopY,
    hp: 1e7,
    exactStats: false,
  });
  enemy.y = stopY;
  enemy.attacking = true;
  enemy.burrowed = false;
  enemy.driftAmp = 0;
  enemy.driftVelocity = 0;
  return enemy;
}

function livingStun(state, enemy) {
  const applied = applyStatus(state, enemy, {type: 'stun', duration: STUN, skillId: 'stun-bite'});
  assert.equal(applied.ok, true, `${enemy.kind}: ${applied.reason}`);
  const status = enemy.statuses.stun;
  assert.ok(status, 'stun was not applied');
  assert.equal(Number.isFinite(status.remaining), true);
  assert.ok(status.remaining > STEP, `stun remaining ${status.remaining} is shorter than one step`);
  assert.ok(status.remaining <= STUN + 1e-9, `stun remaining ${status.remaining} exceeds ${STUN}`);
  assert.equal(isStunned(enemy), true);
  return status;
}

// Time that pays exactly one bite from the current attackTimer, and no second bite.
function oneBiteDt(enemy) {
  const interval = enemy.attackInterval;
  const cooldown = Number.isFinite(enemy.attackTimer) ? Math.max(0, enemy.attackTimer) : 0;
  const slack = Math.min(STEP, interval * 0.5);
  if (cooldown <= 1e-9) return slack;
  return cooldown + slack;
}

for (const kind of STUNNABLE_MELEE) {
  test(`a living stun stops a ${kind} on the fence from biting, then one bite uses catalog damage`, () => {
    const state = fresh(`stun-bite-${kind}`);
    const enemy = plantAtFence(state, kind);
    const def = ENEMIES[kind];
    const stopY = ARENA.fenceY - enemy.radius;
    assert.ok(Math.abs(enemy.y - stopY) <= 1e-6, `${kind} is not on the fence at ${enemy.y}`);

    const damage = Math.round(def.damage * DIFFICULTIES[state.difficulty].damage);
    const multiHit = Math.max(1, def.special?.multiHit || 1);
    const interval = def.attackCooldown;
    assert.equal(enemy.damage, damage, kind);
    assert.equal(enemy.attackInterval, interval, kind);
    assert.ok(damage > 0, kind);
    assert.ok(interval > STEP, kind);

    const status = livingStun(state, enemy);
    const stunLeft = status.remaining;
    const ready = oneBiteDt(enemy);
    const combatDt = Math.min(stunLeft - STEP, Math.max(ready, Math.min(interval, stunLeft * 0.5)));
    assert.ok(combatDt > 0, kind);
    assert.ok(combatDt >= ready, `${kind} combat dt ${combatDt} is shorter than one bite`);
    assert.ok(combatDt < stunLeft, `${kind} combat dt ${combatDt} is not shorter than stun ${stunLeft}`);

    const startHp = state.fence.hp;
    const startMax = state.fence.maxHp;
    updateCombat(state, combatDt);

    assert.equal(state.fence.hp, startHp, kind);
    assert.equal(state.fence.maxHp, startMax, kind);
    assert.equal(state.stats.fenceDamage, 0, kind);
    assert.equal(isStunned(enemy), true, kind);
    assert.equal(status.remaining, stunLeft, kind);
    assert.equal(enemy.dead, false, kind);
    assert.equal(state.phase, 'playing', kind);

    const maxFrames = Math.ceil(stunLeft / STEP) + 5;
    let frames = 0;
    for (; frames < maxFrames && isStunned(enemy); frames += 1) updateStatuses(state, STEP);
    assert.equal(isStunned(enemy), false, `${kind} stun still active after ${frames} status ticks`);
    assert.equal(enemy.statuses.stun, null, kind);
    assert.equal(state.fence.hp, startHp, kind);
    assert.equal(state.stats.fenceDamage, 0, kind);

    const window = oneBiteDt(enemy);
    const cooldown = Number.isFinite(enemy.attackTimer) ? Math.max(0, enemy.attackTimer) : 0;
    assert.ok(window > 0 && window > cooldown - 1e-9 && window < cooldown + interval, kind);
    updateCombat(state, window);

    const expectedDamage = damage * multiHit;
    assert.equal(startHp - state.fence.hp, expectedDamage, kind);
    assert.equal(state.stats.fenceDamage, expectedDamage, kind);
    assert.equal(state.fence.maxHp, startMax, kind);
    assert.ok(state.fence.hp > 0, kind);
    assert.equal(enemy.dead, false, kind);
    assert.equal(state.phase, 'playing', kind);
  });
}

test('stun-immune melee zombies and shielded armored zombies reject stun until shield breaks', () => {
  assert.ok(IMMUNE_MELEE.includes('heavy') && IMMUNE_MELEE.includes('berserker'));
  for (const kind of IMMUNE_MELEE) {
    const state = fresh(`stun-immune-${kind}`);
    const enemy = plantAtFence(state, kind);
    const res = applyStatus(state, enemy, {type: 'stun', duration: STUN});
    assert.equal(res.ok, false, `${kind} must be stun-immune`);
    assert.equal(res.reason, 'immune', kind);
    assert.equal(isStunned(enemy), false, kind);
  }

  // Armored Zombie (6-hit shield) blocks stun while hitShield > 0, then becomes stunnable at 0
  const armState = fresh('stun-armored-shield');
  const armored = plantAtFence(armState, 'armored');
  assert.equal(armored.hitShield, 6);
  assert.equal(applyStatus(armState, armored, {type: 'stun', duration: STUN}).reason, 'immune');
  armored.hitShield = 0;
  assert.equal(applyStatus(armState, armored, {type: 'stun', duration: STUN}).ok, true);
  assert.equal(isStunned(armored), true);
});
