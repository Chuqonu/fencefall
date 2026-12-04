// Foremost targeting, priority/strongest/weakest modes, burrowed skipping, and manualAim override.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare, setManualAim, setTargetMode} from '../src/engine.js';
import {ARENA, STEP} from '../src/shared.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {selectTarget, updateCombat} from '../src/systems/combat.js';

test('in foremost mode the solo gunner targets and shoots the enemy closest to the defense wall', () => {
  const state = prepare(createRun({seed: 3, difficulty: 'normal', runId: 'foremost'}));
  const origin = {x: ARENA.heroX, y: ARENA.heroY};
  state.gun.fireTimer = 0;

  const near = spawnEnemy(state, 'walker', {
    x: ARENA.heroX,
    y: ARENA.heroY - 80, // y = 480, Euclidean dist = 80
    hp: 1e6,
    exactStats: true,
  });
  const fence = spawnEnemy(state, 'hyena', {
    x: ARENA.heroX + 140,
    y: ARENA.fenceY - 12, // y = 500, Euclidean dist ~ 152, closer to wall!
    hp: 1e6,
    exactStats: true,
  });
  near.speed = 0;
  fence.speed = 0;

  assert.ok(fence.y > near.y);
  assert.ok(Math.hypot(origin.x - near.x, origin.y - near.y) < Math.hypot(origin.x - fence.x, origin.y - fence.y));

  const picked = selectTarget(state, origin, 620, 'foremost', {hitsAir: true, minY: 24});
  assert.equal(picked?.id, fence.id);

  updateCombat(state, STEP);
  const expectedAngle = Math.atan2(fence.y - ARENA.heroY, fence.x - ARENA.heroX);
  const shot = state.events.find((event) => event.type === 'shot');
  assert.ok(shot, 'gunner did not emit a shot event');
  assert.ok(Math.abs(shot.angle - expectedAngle) < 1e-6, `aimed ${shot.angle} vs expected ${expectedAngle}`);
  assert.ok(state.projectiles.some((p) => p.kind === 'gun_bullet'));
});

test('strongest, weakest, priority targeting, burrowed skipping, and manualAim override work cleanly', () => {
  const state = prepare(createRun({seed: 4, difficulty: 'normal', runId: 'targeting-modes'}));
  const origin = {x: ARENA.heroX, y: ARENA.heroY};

  const weak = spawnEnemy(state, 'walker', {x: 160, y: 300, hp: 50, exactStats: true});
  const strong = spawnEnemy(state, 'heavy', {x: 200, y: 260, hp: 5000, exactStats: true});
  const boss = spawnEnemy(state, 'boss_corpse_ball', {x: 180, y: 200, hp: 4000, exactStats: true});
  const burrowed = spawnEnemy(state, 'burrower', {x: 180, y: 100, hp: 99999, exactStats: true});
  assert.equal(burrowed.burrowed, true);

  assert.equal(selectTarget(state, origin, 620, 'strongest')?.id, strong.id);
  assert.equal(selectTarget(state, origin, 620, 'weakest')?.id, weak.id);
  assert.equal(selectTarget(state, origin, 620, 'priority')?.id, boss.id);

  assert.equal(setTargetMode(state, 'priority').ok, true);
  assert.equal(state.hero.targeting, 'priority');

  // Manual Aim ("控枪") overrides auto-target cleanly
  assert.equal(setManualAim(state, true, 60, 260).ok, true);
  state.gun.fireTimer = 0;
  state.events = [];
  updateCombat(state, STEP);
  const manualAngle = Math.atan2(260 - ARENA.heroY, 60 - ARENA.heroX);
  const shot = state.events.find((e) => e.type === 'shot');
  assert.ok(shot);
  assert.ok(Math.abs(shot.angle - manualAngle) < 1e-6);
});
