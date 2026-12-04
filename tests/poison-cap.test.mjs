// Extra stacking frostbite applications stop on the stack cap, tickTimer stays >= 0
// through reapplications and damage cadences, and legacy array statuses normalize cleanly.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../src/engine.js';
import {STEP} from '../src/shared.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {
  applyStatus,
  ensureStatuses,
  getDamageTakenFactor,
  updateStatuses,
  STATUS_LIMITS,
} from '../src/systems/status.js';
import {damageEnemy} from '../src/systems/combat.js';

function fresh(runId) {
  return createRun({seed: 609, difficulty: 'normal', runId});
}

function place(state) {
  return spawnEnemy(state, 'walker', {
    x: 180,
    y: 240,
    hp: 100000,
    damage: 0,
    exactStats: true,
  });
}

function assertCapped(enemy, cap, label) {
  const status = enemy.statuses.frostbite;
  assert.ok(status, `${label} frostbite status missing`);
  assert.equal(status.stacks, cap, `${label} stacks`);
  assert.equal(status.maxStacks, cap, `${label} maxStacks`);
  assert.equal(Number.isFinite(status.tickTimer), true, `${label} tickTimer`);
  assert.ok(status.tickTimer >= 0, `${label} tickTimer ${status.tickTimer}`);
  return status;
}

test('applying more frostbite stacks than maxStacks caps at the limit and deals exact Frostburn DoT', () => {
  assert.equal(STATUS_LIMITS.defaultFrostbiteMaxStacks, 6);
  const cases = [
    {label: 'default cap 6', maxStacks: undefined, gemStacks: 0, cap: 6, addPerHit: 2, hits: 10},
    {label: 'custom cap 10', maxStacks: 10, gemStacks: 0, cap: 10, addPerHit: 3, hits: 10},
    {label: 'gem cap 12', maxStacks: undefined, gemStacks: 12, cap: 12, addPerHit: 4, hits: 10},
  ];

  for (const item of cases) {
    const state = fresh(`frostbite-cap-${item.cap}`);
    state.metaStats.specialGems.freezeBurnStacks = item.gemStacks;
    const enemy = place(state);

    for (let i = 0; i < item.hits; i += 1) {
      const applied = applyStatus(state, enemy, {
        type: 'frostbite',
        stacks: item.addPerHit,
        maxStacks: item.maxStacks,
        duration: 5,
        perStackAmp: 0.03,
        frostburnDps: 10,
        skillId: 'dry_ice',
      });
      assert.equal(applied.ok, true, `${item.label} hit ${i + 1}: ${applied.reason}`);
      const fb = enemy.statuses.frostbite;
      assert.ok(fb.stacks >= 1 && fb.stacks <= item.cap, `${item.label} stacks ${fb.stacks}`);
      assert.ok(Number.isFinite(fb.tickTimer) && fb.tickTimer >= 0);
    }

    assertCapped(enemy, item.cap, `${item.label} capped`);

    // Frostbite amplifies ice damage by (0.03 + 0.02) per stack
    const expectedFactor = 1 + item.cap * 0.05;
    assert.ok(Math.abs(getDamageTakenFactor(enemy, 'ice') - expectedFactor) < 1e-9);

    const hpBefore = enemy.hp;
    updateStatuses(state, STATUS_LIMITS.dotTick, damageEnemy);
    const dealt = hpBefore - enemy.hp;
    const expectedDmg = 10 * item.cap * STATUS_LIMITS.dotTick * expectedFactor;
    assert.ok(Math.abs(dealt - expectedDmg) < 1e-5, `${item.label} dealt ${dealt}, expected ${expectedDmg}`);
    assertCapped(enemy, item.cap, `${item.label} after tick`);
    assert.equal(enemy.dead, false);
  }
});

test('tickTimer stays non-negative while repeated frostbite applications hold the cap across steps', () => {
  const state = fresh('frostbite-cap-timer');
  const enemy = place(state);
  const cap = STATUS_LIMITS.defaultFrostbiteMaxStacks;

  for (let i = 0; i < cap + 4; i += 1) {
    const res = applyStatus(state, enemy, {
      type: 'frostbite',
      stacks: 2,
      duration: 8,
      frostburnDps: 8,
      skillId: 'dry_ice',
    });
    assert.equal(res.ok, true, res.reason);
  }
  assertCapped(enemy, cap, 'before ticks');

  const steps = [];
  for (let i = 0; i < 180; i += 1) steps.push(STEP);
  steps.push(STATUS_LIMITS.dotTick, STATUS_LIMITS.dotTick - 1e-8, STATUS_LIMITS.dotTick + 1e-8, 1, 0);

  for (let i = 0; i < steps.length; i += 1) {
    updateStatuses(state, steps[i], damageEnemy);
    const applied = applyStatus(state, enemy, {
      type: 'frostbite',
      stacks: 3,
      duration: 8,
      frostburnDps: 8,
      skillId: 'dry_ice',
    });
    assert.equal(applied.ok, true, `reapply ${i}: ${applied.reason}`);
    const status = assertCapped(enemy, cap, `frame ${i}`);
    assert.ok(status.remaining > 0, `frostbite expired at frame ${i}`);
    assert.equal(enemy.dead, false);
  }
});

test('infiniteStacks (Dry Ice Lv.31) stacks beyond default cap up to 999, ensureStatuses normalizes arrays, and removed poison type is rejected', () => {
  const state = fresh('frostbite-lv31-and-normalize');
  const enemy = place(state);

  // Legacy array statuses normalize cleanly into canonical v6 object-map
  enemy.statuses = [
    {type: 'frostbite', stacks: 3, maxStacks: 6, remaining: 5, perStackAmp: 0.03, dps: 4, tickTimer: 0.2},
  ];
  const map = ensureStatuses(enemy);
  assert.equal(Array.isArray(enemy.statuses), false);
  assert.equal(map.frostbite.stacks, 3);

  // Lv.31 infiniteStacks raises cap to 999
  const res = applyStatus(state, enemy, {
    type: 'frostbite',
    stacks: 15,
    infiniteStacks: true,
    duration: 5,
    frostburnDps: 6,
    skillId: 'dry_ice',
  });
  assert.equal(res.ok, true);
  assert.equal(enemy.statuses.frostbite.maxStacks, 999);
  assert.equal(enemy.statuses.frostbite.stacks, 18);

  // Removed legacy 'poison' status is cleanly rejected
  const legacyPoison = applyStatus(state, enemy, {type: 'poison', power: 4, remaining: 4, sourceId: 'old'});
  assert.equal(legacyPoison.ok, false);
  assert.equal(legacyPoison.reason, 'invalid');
});
