import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun, prepare} from '../src/engine.js';
import {ARENA, STEP} from '../src/shared.js';
import {SKILLS} from '../src/data/skills.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {updateCombat} from '../src/systems/combat.js';
import {applyDraftCard} from '../src/systems/hero.js';
import {updateSkills} from '../src/systems/skills.js';
import {isBurning} from '../src/systems/status.js';

function spawn(state, x, y) {
  const e = spawnEnemy(state, 'walker', {
    x,
    y,
    hp: 1e6,
    damage: 0,
    speed: 0,
    exactStats: true,
  });
  e.driftAmp = 0;
  e.driftVelocity = 0;
  return e;
}

function gap(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

test('a burning thermobaric splash applies burn inside the blast radius and not outside it', () => {
  const state = createRun({
    seed: 13,
    runId: 'splash-status',
    difficulty: 'normal',
    profile: createProfile(),
  });
  prepare(state);

  assert.equal(applyDraftCard(state, 'learn_thermobaric').ok, true);
  assert.equal(applyDraftCard(state, 'thermo_incinerate').ok, true);
  state.skillCooldowns.thermobaric = 0;
  state.gun.fireTimer = 999; // isolate thermobaric splash from primary gun

  const blastRadius = SKILLS.thermobaric.baseParams.blastRadius;
  assert.ok(blastRadius > 0, 'thermobaric blast radius');

  const primary = spawn(state, ARENA.heroX, 260);
  const inside = spawn(state, ARENA.heroX + blastRadius * 0.5, 260);
  // Place outside laterally so it is neither inside blastRadius nor along the pierce=1 flight path
  const outside = spawn(state, ARENA.heroX - (blastRadius + 48), 260);
  assert.ok(gap(primary, inside) <= blastRadius, 'second enemy starts inside the blast');
  assert.ok(gap(primary, outside) > blastRadius + outside.radius, 'third enemy starts outside the blast');

  updateSkills(state, STEP);
  const shell = state.projectiles.find(p => p.kind === 'thermobaric');
  assert.ok(shell, 'thermobaric shell launched');
  assert.equal(shell.blastRadius, blastRadius);
  assert.ok(shell.burnDuration > 0 && shell.burnCoeff > 0, 'incinerate burn payload attached');

  // Keep thermobaric on cooldown while shell flies and detonates
  state.skillCooldowns.thermobaric = 99;
  for (let i = 0; i < 120 && state.projectiles.length > 0; i += 1) {
    updateCombat(state, STEP);
    state.projectiles = state.projectiles.filter(p => p.life > 0);
  }
  assert.equal(state.projectiles.length, 0, 'shell resolved');

  assert.equal(isBurning(primary), true, 'primary target is burning');
  assert.equal(isBurning(inside), true, 'enemy inside blast radius is burning');
  assert.equal(inside.statuses.burn.skillId, 'thermobaric');
  assert.ok(inside.statuses.burn.dps > 0 && inside.statuses.burn.remaining > 0);
  assert.ok(inside.hp < inside.maxHp, 'inside enemy took splash damage');

  assert.equal(isBurning(outside), false, 'outside enemy must not receive burn');
  assert.equal(outside.statuses.burn, null);
  assert.equal(outside.hp, outside.maxHp, 'outside enemy took zero damage');
});
