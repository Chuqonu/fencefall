// v6 Wall HP & Difficulty Scaling:
// - Starting wall max HP derives from metaStats.wallMaxHp (Bastion + Gear + Gems; uncapped > 1000).
// - DIFFICULTIES scales enemy health, speed, damage, count, and reward strictly monotonically
//   from easy -> normal -> hard -> nightmare.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DIFFICULTIES} from '../src/shared.js';
import {createProfile, createRun, prepare} from '../src/engine.js';
import {computeMetaStats, upgradeBastion} from '../src/systems/progression.js';
import {spawnEnemy} from '../src/systems/movement.js';

const ORDER = ['easy', 'normal', 'hard', 'nightmare'];

test('DIFFICULTIES defines strictly monotonic enemy scaling and legacy fence metadata', () => {
  assert.deepEqual(
    ORDER.map((id) => DIFFICULTIES[id].fence),
    [650, 600, 570, 540]
  );
  for (let i = 1; i < ORDER.length; i += 1) {
    const prev = DIFFICULTIES[ORDER[i - 1]];
    const curr = DIFFICULTIES[ORDER[i]];
    assert.ok(curr.health > prev.health, `${ORDER[i]} health`);
    assert.ok(curr.speed > prev.speed, `${ORDER[i]} speed`);
    assert.ok(curr.damage > prev.damage, `${ORDER[i]} damage`);
    assert.ok(curr.count > prev.count, `${ORDER[i]} count`);
    assert.ok(curr.reward > prev.reward, `${ORDER[i]} reward`);
    assert.ok(curr.fence < prev.fence, `${ORDER[i]} fence`);
  }
});

test('starting wall max HP matches computeMetaStats(profile).wallMaxHp without any 600 or 1000 cap', () => {
  const freshProfile = createProfile();
  const freshMeta = computeMetaStats(freshProfile);
  assert.ok(freshMeta.wallMaxHp >= 1000, `fresh wallMaxHp ${freshMeta.wallMaxHp} should be >= 1000`);

  for (const seed of [1, 17, 650]) {
    for (const id of ORDER) {
      const state = createRun({
        seed,
        difficulty: id,
        profile: freshProfile,
        runId: `difficulty-hp-${id}-${seed}`,
      });
      assert.equal(state.fence.maxHp, Math.round(freshMeta.wallMaxHp), `${id} before prepare`);
      assert.equal(state.fence.hp, Math.round(freshMeta.wallMaxHp), `${id} hp before prepare`);
      prepare(state);
      assert.equal(state.difficulty, id);
      assert.equal(state.phase, 'playing');
      assert.equal(state.fence.maxHp, Math.round(freshMeta.wallMaxHp), `${id} after prepare`);
      assert.equal(state.fence.hp, state.fence.maxHp);
    }
  }

  // Upgrading Bastion raises starting wallMaxHp cleanly well above 1000
  const upgraded = createProfile();
  upgraded.currencies.coins = 500000;
  upgraded.currencies.wallMats = 5000;
  for (let i = 0; i < 10; i += 1) {
    assert.equal(upgradeBastion(upgraded).ok, true);
  }
  const upMeta = computeMetaStats(upgraded);
  assert.ok(upMeta.wallMaxHp > freshMeta.wallMaxHp + 1000, `upgraded wallMaxHp ${upMeta.wallMaxHp}`);
  const run = prepare(createRun({seed: 7, difficulty: 'normal', profile: upgraded, runId: 'bastion-wall'}));
  assert.equal(run.fence.maxHp, Math.round(upMeta.wallMaxHp));
  assert.equal(run.fence.hp, run.fence.maxHp);
});

test('harder difficulties spawn strictly stronger, faster, harder-hitting enemies', () => {
  for (const seed of [1, 17]) {
    const spawned = {};
    for (const id of ORDER) {
      const state = prepare(createRun({seed, difficulty: id, stage: 5, runId: `diff-enemy-${id}-${seed}`}));
      spawned[id] = spawnEnemy(state, 'heavy', {x: 180, y: 120});
    }
    assert.ok(spawned.normal.hp > spawned.easy.hp);
    assert.ok(spawned.hard.hp > spawned.normal.hp);
    assert.ok(spawned.nightmare.hp > spawned.hard.hp);

    assert.ok(spawned.normal.damage > spawned.easy.damage);
    assert.ok(spawned.hard.damage > spawned.normal.damage);
    assert.ok(spawned.nightmare.damage > spawned.hard.damage);

    assert.ok(spawned.normal.speed > spawned.easy.speed);
    assert.ok(spawned.hard.speed > spawned.normal.speed);
    assert.ok(spawned.nightmare.speed > spawned.hard.speed);
  }
});
