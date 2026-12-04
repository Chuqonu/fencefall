// The center gunner starts on slot 2 and fires gun_bullet projectiles tagged
// with skillId='gun' and the active bullet element (physical/fire/ice/electric).
// Active skill shells and enemy projectiles carry distinct kind, skillId, and owner fields.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {ARENA, STEP} from '../src/shared.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {updateCombat} from '../src/systems/combat.js';
import {applyDraftCard} from '../src/systems/hero.js';
import {updateSkills} from '../src/systems/skills.js';

function heroOnSlot2(state) {
  const hero = state.slots[2].unit;
  assert.ok(hero, 'the hero starts on slot 2');
  assert.equal(hero.kind, 'hero');
  assert.equal(hero.type, 'hero');
  assert.equal(state.slots.findIndex(slot => slot.unit && (slot.unit.kind === 'hero' || slot.unit.type === 'hero')), 2);
  return hero;
}

function spawnInFront(state, y = ARENA.fenceY - 140) {
  return spawnEnemy(state, 'walker', {
    x: ARENA.heroX,
    y,
    hp: 1e6,
    damage: 0,
    speed: 0,
    exactStats: true,
  });
}

function fireOneGunShot(state) {
  state.gun.fireTimer = 0;
  state.gun.reloadTimer = 0;
  state.projectiles = [];
  state.events = [];
  updateCombat(state, STEP);
  assert.equal(state.projectiles.length, 1, 'one firearm shot');
  return state.projectiles[0];
}

test('a fire-converted hero shot tags skillId=gun, element=fire, and ignites the target on impact', () => {
  const state = createRun({seed: 41, difficulty: 'normal', runId: 'hero-shot-tag'});
  prepare(state);
  const hero = heroOnSlot2(state);

  // Baseline physical gun bullet
  const enemy = spawnInFront(state);
  const phys = fireOneGunShot(state);
  assert.equal(phys.kind, 'gun_bullet');
  assert.equal(phys.skillId, 'gun');
  assert.equal(phys.owner, 'player');
  assert.equal(phys.element, 'physical');
  assert.equal(phys.damageType, 'physical');
  assert.equal(phys.burnDuration, 0);

  // Apply Fire Bullet conversion
  assert.equal(applyDraftCard(state, 'gun_fire_bullet').ok, true);
  assert.equal(state.gun.element, 'fire');
  assert.equal(state.slots[2].unit, hero);

  const fiery = fireOneGunShot(state);
  assert.equal(fiery.kind, 'gun_bullet');
  assert.equal(fiery.skillId, 'gun');
  assert.equal(fiery.owner, 'player');
  assert.equal(fiery.element, 'fire');
  assert.equal(fiery.damageType, 'fire');
  assert.ok(fiery.burnDuration > 0 && fiery.burnCoeff > 0, 'fire bullet carries burn payload');

  // Advance until the bullet impacts the walker and applies burn
  state.gun.fireTimer = 99;
  for (let i = 0; i < 60 && state.projectiles.length > 0; i += 1) {
    updateCombat(state, STEP);
    state.projectiles = state.projectiles.filter(p => p.life > 0);
  }
  assert.ok(enemy.statuses.burn && enemy.statuses.burn.remaining > 0, 'fire bullet ignited target');
  assert.equal(enemy.statuses.burn.skillId, 'gun');
});

test('active skill projectiles and enemy ranged shots are distinct from gun_bullet shots', () => {
  const state = createRun({seed: 42, difficulty: 'normal', runId: 'skill-enemy-shot-tag'});
  prepare(state);
  const hero = heroOnSlot2(state);

  assert.equal(applyDraftCard(state, 'learn_thermobaric').ok, true);
  state.skillCooldowns.thermobaric = 0;
  state.gun.fireTimer = 99;
  spawnInFront(state, 220);

  updateSkills(state, STEP);
  const thermo = state.projectiles.find(p => p.kind === 'thermobaric');
  assert.ok(thermo, 'thermobaric skill spawned its own projectile');
  assert.equal(thermo.skillId, 'thermobaric');
  assert.equal(thermo.owner, 'player');
  assert.equal(thermo.damageType, 'fire');
  assert.notEqual(thermo.kind, 'gun_bullet');

  // Enemy ranged projectile (basketball zombie) carries owner='enemy' and kind='enemy_shot'
  state.projectiles = [];
  const ranged = spawnEnemy(state, 'basketball', {x: ARENA.heroX, y: ARENA.fenceY - 200, hp: 1e6, exactStats: true});
  ranged.attacking = true;
  ranged.attackTimer = 0;
  updateCombat(state, STEP);
  const enemyShot = state.projectiles.find(p => p.owner === 'enemy');
  assert.ok(enemyShot, 'basketball zombie fired an enemy_shot');
  assert.equal(enemyShot.kind, 'enemy_shot');
  assert.equal(enemyShot.attackerId, ranged.id);
  assert.equal(state.slots[2].unit, hero);
});
