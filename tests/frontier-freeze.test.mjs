// Trigger the actual gun, skill casts, on-hit hooks and area ticks. Applying
// a synthetic status directly would miss immunity swallowing these contacts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun } from '../src/engine.js';
import { random, STEP } from '../src/shared.js';
import { addHazard, addProjectile, damageEnemy, updateCombat } from '../src/systems/combat.js';
import { spawnEnemy, updateMovement } from '../src/systems/movement.js';
import { updateSkills } from '../src/systems/skills.js';
import { updateStatuses } from '../src/systems/status.js';

function charging() {
  const s = startRun({ profile: createProfile(), stage: 57, seed: 42, runId: 'charge' });
  const e = spawnEnemy(s, 'berserker', { x: 180, y: 320, hp: 1000, exactStats: true });
  e.hp = 290;
  updateMovement(s, STEP);
  assert.equal(e.invulnTimer, 2.5);
  assert.ok(e.enraged);
  s.metaStats.specialGems = { freezeBurnStacks: 1 };
  return { s, e };
}

function fire(s, e, source) {
  if (source.startsWith('gun_')) s.upgrades[source] = 1;
  else {
    s.gun.fireTimer = 10;
    s.learnedSkills = [source];
  }
  for (let frame = 0; frame < 50; ++frame) {
    s.time += STEP;
    updateSkills(s, STEP);
    updateCombat(s, STEP);
    if (e.statuses.freeze || s.events.some(ev => ev.tag === 'immune')) return;
    updateMovement(s, STEP);
  }
  assert.fail('No contact from ' + source);
}

function verifyStop(s, e, skill) {
  assert.equal(e.hp, 290, 'the interrupting hit deals no damage');
  assert.equal(s.stats.damage, 0);
  assert.equal(e.invulnTimer, 0);
  assert.equal(e.enraged, false);
  assert.ok(e.statuses.freeze?.remaining > 0);
  assert.equal(e.statuses.freeze.skillId, skill);
  assert.equal(e.statuses.freeze.shatterPctHp, 0);
  assert.equal(e.statuses.slow, null);
  assert.equal(e.statuses.frostbite, null);
  assert.equal(e.statuses.burn, null);
  assert.equal(e.everHit, false);
  assert.ok(!s.events.some(ev => ['hit', 'bullet_split', 'cryo_shatter'].includes(ev.type)));
  const y = e.y;
  updateMovement(s, STEP);
  assert.equal(e.y, y, 'stopped immediately');
  updateStatuses(s, e.statuses.freeze.remaining + STEP, damageEnemy);
  updateMovement(s, STEP);
  assert.ok(e.y > y && !e.enraged, 'cannot restart the charge on thaw');
  assert.ok(damageEnemy(s, e, 40, { damageType: 'physical', noCrit: true }) > 0);
}

test('freezing gunfire, Dry Ice, Ice Storm and Cryo Blade stop a charge on contact with zero hit rewards', () => {
  for (const source of ['gun_cryo_bullet', 'dry_ice', 'ice_storm', 'air_blade']) {
    const { s, e } = charging();
    if (source === 'air_blade') s.upgrades.blade_cryo_wave = 1;
    if (source === 'gun_cryo_bullet') Object.assign(s.upgrades, { gun_split_2: 1, gun_explosive: 1, gun_cryo_shards: 1 });
    fire(s, e, source);
    assert.ok(!s.projectiles.some(p => ['split_bullet', 'dry_ice_shard'].includes(p.kind)));
    verifyStop(s, e, source.startsWith('gun_') ? 'gun' : source);
  }
});

test('a colliding cryo shard consumes its pierce normally without awarding the interrupt hit', () => {
  for (const skillId of ['gun', 'dry_ice']) {
    const { s, e } = charging();
    s.gun.fireTimer = 10;
    const shard = addProjectile(s, {
      kind: 'dry_ice_shard', owner: 'player', skillId,
      x: e.x, y: e.y + 20, vx: 0, vy: -420, radius: 3.5, damageType: 'ice',
      isBallistic: true, coeff: .35, freezeDuration: .6, pierceLeft: 1, hitIds: [], life: .55,
    });
    updateCombat(s, STEP);
    assert.equal(shard.pierceLeft, 0);
    assert.deepEqual(shard.hitIds, [e.id]);
    verifyStop(s, e, skillId);
  }
});

test('outer blizzard and frost cyclone keep their normal 55% and 25% freeze rolls against a charge', () => {
  for (const cyclone of [true, false]) {
    const chance = cyclone ? .25 : .55;
    const results = new Set();
    for (const seed of [1, 2, 5, 7, 9, 11, 42]) {
      const { s, e } = charging();
      const skillId = cyclone ? 'cyclone' : 'ice_storm';
      addHazard(s, {
        kind: cyclone ? 'frost_cyclone' : 'ice_storm', frostCyclone: cyclone,
        x: e.x - 60, y: e.y, radius: 80, timer: 1, coeff: 1,
        tickInterval: .5, tickTimer: .5, freezeDuration: .6, shatterPctHp: .4, skillId,
      });
      s.rng = seed;
      const expect = random({ rng: seed }) < chance;
      updateSkills(s, STEP);
      results.add(expect);
      assert.equal(!!e.statuses.freeze, expect);
      if (expect) verifyStop(s, e, skillId);
      else assert.equal(e.invulnTimer, 2.5);
    }
    assert.equal(results.size, 2);
  }
});

test('invulnerability still blocks generic ice, true damage, status ticks and non-freezing shots', () => {
  const { s, e } = charging();
  for (const options of [
    { damageType: 'ice', skillId: 'gun' },
    { damageType: 'ice', isDot: true, trueDamage: true, skillId: 'ice_storm' },
    { damageType: 'ice', trueDamage: true, skillId: 'dry_ice' },
  ]) {
    assert.equal(damageEnemy(s, e, 5000, options), 0);
    assert.equal(e.invulnTimer, 2.5);
  }
  for (const key of ['gun_fire_bullet', 'gun_electro_bullet', 'air_blade', 'shield', 'immune']) {
    const { s, e } = charging();
    if (key === 'shield') e.hitShield = 2;
    if (key === 'immune') e.statusImmune.push('freeze');
    fire(s, e, key === 'shield' || key === 'immune' ? 'gun_cryo_bullet' : key);
    assert.ok(e.enraged && e.invulnTimer > 0, key);
    assert.equal(e.hp, 290);
    assert.equal(e.statuses.freeze, null);
    if (key === 'shield') assert.equal(e.hitShield, 2);
  }
});

test('outside the charge a cryo bullet still deals damage and applies its normal frostbite gem', () => {
  const { s, e } = charging();
  e.enraged = false;
  e.invulnTimer = 0;
  e.hp = 900;
  fire(s, e, 'gun_cryo_bullet');
  assert.ok(e.hp < 900 && s.stats.damage > 0);
  assert.ok(e.statuses.freeze?.remaining > 0);
  assert.equal(e.statuses.frostbite?.stacks, 1);
});
