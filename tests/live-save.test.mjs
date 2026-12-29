import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun, exportRun, prepare} from '../src/engine.js';
import {STEP, ARENA} from '../src/shared.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {applyPercentDot, applyStatus, ensureStatuses, updateStatuses} from '../src/systems/status.js';
import {applyDraftCard} from '../src/systems/hero.js';
import {damageEnemy, updateCombat} from '../src/systems/combat.js';
import {exportSave, importSave} from '../src/storage.js';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: k => data.delete(k),
  };
}

test('burn, true %HP burn, and frostbite remain saveable at every fixed-step cadence boundary', () => {
  const profile = createProfile();
  const state = createRun({seed: 12, profile, runId: 'live-status-save'});
  prepare(state);
  const enemy = spawnEnemy(state, 'heavy', {x: 180, y: 300, hp: 50000, maxHp: 50000, speed: 0});
  assert.equal(applyStatus(state, enemy, {type: 'burn', dps: 36, duration: 4, skillId: 'fuel_bomb'}).ok, true);
  assert.equal(applyPercentDot(state, enemy, {sourceKey: 'fuel_lv26', damageType: 'fire', pctPerSec: 0.01, duration: 4, skillId: 'fuel_bomb'}), true);
  assert.equal(applyStatus(state, enemy, {type: 'frostbite', stacks: 3, duration: 4, frostburnDps: 12, skillId: 'dry_ice'}).ok, true);

  const store = memoryStorage();
  for (let i = 0; i < 239; i += 1) {
    updateStatuses(state, STEP, damageEnemy);
    const statuses = ensureStatuses(enemy);
    if (statuses.burn) assert.ok(statuses.burn.tickTimer >= 0, `burn tickTimer at frame ${i}`);
    if (statuses.frostbite) assert.ok(statuses.frostbite.tickTimer >= 0, `frostbite tickTimer at frame ${i}`);
    const text = exportSave(profile, exportRun(state));
    const res = importSave(text, store);
    assert.equal(res.ok, true, `round trip at frame ${i}: ${res.reason}`);
  }
  assert.ok(enemy.hp < 50000, 'DoT statuses dealt damage over 4 seconds');
});

test('live piercing shots near the arena edge round-trip until combat culls them', () => {
  const profile = createProfile();
  const state = createRun({seed: 17, profile, runId: 'live-projectile-save'});
  prepare(state);
  // The live skill tree requires Dry Ice before Bullet Pierce.
  assert.equal(applyDraftCard(state, 'learn_dry_ice').ok, true);
  assert.equal(applyDraftCard(state, 'gun_pierce').ok, true);
  spawnEnemy(state, 'heavy', {x: 14, y: ARENA.fenceY - 14, hp: 50000, maxHp: 50000, speed: 0, damage: 0});

  const store = memoryStorage();
  let nearEdge = null;
  let sawProjectiles = false;
  for (let i = 0; i < 180; i += 1) {
    updateCombat(state, STEP);
    state.time += STEP;
    state.tick += 1;
    // Remove expired projectiles just like engine cleanup does
    state.projectiles = state.projectiles.filter((p) => p && p.life > 0);
    if (state.projectiles.length > 0) sawProjectiles = true;
    const text = exportSave(profile, exportRun(state));
    const res = importSave(text, store);
    assert.equal(res.ok, true, `projectile frame ${i}: ${res.reason}`);
    if (state.projectiles.some((p) => p.x < 10 || p.x > ARENA.width - 10)) {
      nearEdge = JSON.parse(text);
    }
  }
  assert.equal(sawProjectiles, true, 'gun fired live piercing projectiles');
  assert.ok(nearEdge && nearEdge.run.projectiles.length > 0, 'a real piercing projectile reached the arena edge');

  // Out-of-bounds projectile coordinates (> 160px off-arena) must still fail import validation
  nearEdge.run.projectiles[0].x = -161;
  const rejected = importSave(JSON.stringify(nearEdge), store);
  assert.equal(rejected.ok, false, 'out-of-bounds projectile imports still fail');
  assert.equal(rejected.reason, 'invalid_bounds');
});
