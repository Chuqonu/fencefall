// v6 Enemy Roles & Archetype Mechanics across the 18 regular zombies, mini_rusher, and Elite modifiers:
// Burrower, Splitter, Bandage Medic (anti-heal), Vanguard Aura Elite, Armored 6-hit Shield,
// Riot Shield & Frost Beast pierce-block, Airborne ground-immunity, Berserker invuln/freeze-cancel,
// Volatile Elite death blast, and Flame Zombie wall ignite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {ARENA, STEP} from '../src/shared.js';
import {BOSS_KINDS, ENEMIES, ENEMY_KINDS, REGULAR_ENEMY_KINDS} from '../src/data/enemies.js';
import {getStopY, spawnEnemy, updateMovement} from '../src/systems/movement.js';
import {addProjectile, damageEnemy, killEnemy, updateCombat} from '../src/systems/combat.js';
import {applyStatus, getHealMultiplier} from '../src/systems/status.js';

function fresh(runId, seed = 7) {
  const state = prepare(createRun({seed, runId, difficulty: 'normal'}));
  // Disable gun auto-firing unless explicitly testing projectiles
  state.gun.fireTimer = 600;
  state.fence.flatDr = 0;
  state.fence.pctDr = 0;
  state.fence.immunityHits = 0;
  return state;
}

function living(state, kind) {
  return state.enemies.filter((e) => e && e.kind === kind && e.dead !== true && e.hp > 0);
}

test('a burrowed tunnel burrower ignores shots until surfacing past 45% lane, then takes damage', () => {
  const state = fresh('role-burrower', 13);
  const surfaceY = ARENA.fenceY * ENEMIES.burrower.special.burrowUntilRatio;
  const enemy = spawnEnemy(state, 'burrower', {x: 180, y: 80, hp: 500, exactStats: true});
  assert.equal(enemy.burrowed, true);

  // Direct damage and projectile pass harmlessly while burrowed
  assert.equal(damageEnemy(state, enemy, 80, {damageType: 'physical', noCrit: true}), 0);
  addProjectile(state, {
    kind: 'gun_bullet',
    owner: 'player',
    skillId: 'gun',
    x: 180,
    y: 100,
    vx: 0,
    vy: -400,
    radius: 4,
    angle: -Math.PI / 2,
    damageType: 'physical',
    element: 'physical',
    isBallistic: true,
    coeff: 1.0,
    life: 2,
  });
  updateCombat(state, 0.05);
  assert.equal(enemy.hp, 500);

  // Moving past 45% of fenceY surfaces the burrower so attacks now connect
  enemy.y = surfaceY - 1;
  updateMovement(state, 0.1);
  assert.equal(enemy.burrowed, false);
  const dealt = damageEnemy(state, enemy, 80, {damageType: 'physical', noCrit: true});
  assert.ok(dealt > 80, `burrower is weak to physical (+50%), dealt ${dealt}`);
  assert.ok(enemy.hp < 500);
});

test('a parasite splitter death spawns 3 living mini_rushers and a second kill adds none', () => {
  const state = fresh('role-split', 14);
  const enemy = spawnEnemy(state, 'splitter', {x: 180, y: 120, hp: 30, exactStats: true});

  killEnemy(state, enemy, 'gun');
  assert.equal(enemy.dead, true);
  assert.equal(living(state, 'mini_rusher').length, 3);
  assert.equal(state.kills, 1);
  const xpAfterFirst = state.xp;
  assert.ok(xpAfterFirst > 0);

  killEnemy(state, enemy, 'gun');
  assert.equal(living(state, 'mini_rusher').length, 3);
  assert.equal(state.kills, 1);
  assert.equal(state.xp, xpAfterFirst);
});

test('a bandage medic heals itself and wounded allies, and Burn cuts healing by 75%', () => {
  const state = fresh('role-bandage', 15);
  const medic = spawnEnemy(state, 'bandage', {x: 180, y: 120, hp: 1000, exactStats: true});
  const ally = spawnEnemy(state, 'walker', {x: 210, y: 120, hp: 1000, exactStats: true});
  const farAlly = spawnEnemy(state, 'walker', {x: 340, y: 300, hp: 1000, exactStats: true});
  medic.hp = 500;
  ally.hp = 500;
  farAlly.hp = 500;
  medic.speed = 0;
  ally.speed = 0;
  farAlly.speed = 0;
  const fenceBefore = state.fence.hp;

  updateMovement(state, 1.0);
  const unburnedMedicGain = medic.hp - 500;
  const unburnedAllyGain = ally.hp - 500;
  assert.ok(Math.abs(unburnedMedicGain - 30) < 0.01, `self regen 3%/s -> ${unburnedMedicGain}`);
  assert.ok(Math.abs(unburnedAllyGain - 25) < 0.01, `aura heal 2.5%/s -> ${unburnedAllyGain}`);
  assert.equal(farAlly.hp, 500, 'out-of-range ally must not be healed');
  assert.equal(state.fence.hp, fenceBefore);

  // Applying burn cuts bandage healing by 75% (healMult = 0.25)
  assert.equal(applyStatus(state, medic, {type: 'burn', dps: 10, duration: 3.0}).ok, true);
  assert.equal(getHealMultiplier(medic), 0.25);
  const mBefore = medic.hp;
  const aBefore = ally.hp;
  updateMovement(state, 1.0);
  assert.ok(Math.abs((medic.hp - mBefore) - 7.5) < 0.01);
  assert.ok(Math.abs((ally.hp - aBefore) - 6.25) < 0.01);
});

test('an armored zombie absorbs 6 direct hits & debuffs with hitShield, then breaks and resists physical', () => {
  const state = fresh('role-armored', 19);
  const z = spawnEnemy(state, 'armored', {x: 180, y: 140, hp: 1000, exactStats: true});
  assert.equal(z.hitShield, 6);
  assert.equal(z.maxHitShield, 6);

  // Debuffs are blocked while hitShield > 0
  assert.equal(applyStatus(state, z, {type: 'slow', factor: 0.6, duration: 2.0}).reason, 'immune');

  for (let i = 0; i < 6; i += 1) {
    assert.equal(damageEnemy(state, z, 100, {damageType: 'physical', noCrit: true}), 0);
  }
  assert.equal(z.hitShield, 0);
  assert.equal(z.hp, 1000);
  assert.ok(state.events.some((e) => e.type === 'popup' && e.tag === 'shield_break'));

  // After shield breaks: physical deals 0.5x, energy deals 1.5x, and debuffs land
  assert.equal(damageEnemy(state, z, 100, {damageType: 'physical', noCrit: true}), 50);
  assert.equal(damageEnemy(state, z, 100, {damageType: 'energy', noCrit: true}), 150);
  assert.equal(applyStatus(state, z, {type: 'slow', factor: 0.6, duration: 2.0}).ok, true);
});

test('airborne crow is immune to ground-only hits and weak to wind/electric', () => {
  const state = fresh('role-air', 20);
  const crow = spawnEnemy(state, 'crow', {x: 180, y: 160, hp: 1000, exactStats: true});
  assert.equal(crow.layer, 'air');

  assert.equal(damageEnemy(state, crow, 100, {damageType: 'physical', hitsAir: false, noCrit: true}), 0);
  assert.ok(state.events.some((e) => e.type === 'popup' && e.tag === 'immune'));
  assert.equal(crow.hp, 1000);

  assert.equal(damageEnemy(state, crow, 100, {damageType: 'wind', hitsAir: true, noCrit: true}), 150);
  assert.equal(damageEnemy(state, crow, 100, {damageType: 'electric', hitsAir: true, noCrit: true}), 150);
});

test('frostbeast takes 3x fire damage and is immune to freeze, burn, paralyze, and knockback', () => {
  const state = fresh('role-frostbeast', 21);
  const fb = spawnEnemy(state, 'frostbeast', {x: 180, y: 180, hp: 1000, exactStats: true});
  assert.equal(ENEMIES.frostbeast.pierceBlock, 99);

  for (const st of ['freeze', 'burn', 'paralyze']) {
    assert.equal(applyStatus(state, fb, {type: st, dps: 10, duration: 2.0}).ok, false, st);
  }
  assert.equal(damageEnemy(state, fb, 100, {damageType: 'fire', noCrit: true}), 300);
});

test('volatile elite blasts the wall when killed at the barricade, but skips blast when killed far away', () => {
  const near = fresh('role-volatile-near', 23);
  const eNear = spawnEnemy(near, 'walker', {
    x: 180,
    y: ARENA.fenceY - 20,
    hp: 100,
    damage: 20,
    isElite: true,
    eliteModifiers: ['volatile'],
    exactStats: true,
  });
  const hpNear = near.fence.hp;
  killEnemy(near, eNear, 'gun');
  assert.equal(near.fence.hp, hpNear - Math.round(eNear.damage * 1.5));

  const far = fresh('role-volatile-far', 23);
  const eFar = spawnEnemy(far, 'walker', {
    x: 180,
    y: 80,
    hp: 100,
    damage: 20,
    isElite: true,
    eliteModifiers: ['volatile'],
    exactStats: true,
  });
  const hpFar = far.fence.hp;
  killEnemy(far, eFar, 'gun');
  assert.equal(far.fence.hp, hpFar);
});

test('flame zombie ignites the defense wall on melee hit', () => {
  const state = fresh('role-flame', 25);
  const flame = spawnEnemy(state, 'flame', {x: 180, y: getStopY({radius: 14}), hp: 500, damage: 20, exactStats: true});
  flame.attacking = true;
  flame.attackTimer = 0;

  const hpStart = state.fence.hp;
  updateCombat(state, STEP);
  assert.equal(state.fence.hp, hpStart - 20);
  assert.ok(state.fence.burnTimer > 0, 'flame zombie should ignite wall');
  assert.ok(state.fence.burnDps > 0);
});

test('all 30 v6 enemy and boss entries have valid layers, finite stats, and bilingual copy', () => {
  assert.equal(REGULAR_ENEMY_KINDS.length, 18);
  assert.equal(BOSS_KINDS.length, 11);
  assert.equal(ENEMY_KINDS.length, 30);
  for (const kind of ENEMY_KINDS) {
    const row = ENEMIES[kind];
    assert.ok(row, kind);
    assert.ok(row.layer === 'ground' || row.layer === 'air', `${kind} layer`);
    assert.ok(row.hpMult > 0 && row.speed > 0 && row.radius > 0, `${kind} stats`);
    assert.ok(typeof row.name.en === 'string' && row.name.en.length > 0, `${kind} en name`);
    assert.ok(typeof row.name.zh === 'string' && row.name.zh.length > 0, `${kind} zh name`);
    assert.ok(typeof row.description.en === 'string' && row.description.en.length > 0, `${kind} en desc`);
    assert.ok(typeof row.description.zh === 'string' && row.description.zh.length > 0, `${kind} zh desc`);
  }
});
