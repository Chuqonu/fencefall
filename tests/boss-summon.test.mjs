// v6 Boss summon mechanics:
// 1. boss_wasp_queen periodically summons Mutant Wasps during updateMovement up to maxSummons,
//    without mutating director.done or consuming pending campaign spawns; dead/frozen queens do not summon.
// 2. boss_chaos_maker summons Swift Hyenas on hit (with cooldown & cap) without mutating director.done.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {STEP} from '../src/shared.js';
import {ENEMIES} from '../src/data/enemies.js';
import {spawnEnemy, updateMovement} from '../src/systems/movement.js';
import {damageEnemy} from '../src/systems/combat.js';
import {applyStatus} from '../src/systems/status.js';

const HOLD = Object.freeze({at: 1e9, kind: 'walker', waveNum: 20});

function holdCampaign(state) {
  state.endless = false;
  state.phase = 'playing';
  state.paused = false;
  state.hiddenPaused = false;
  state.director.nextWave = 20;
  state.director.queue = [{...HOLD}];
  state.director.done = false;
}

function living(state, kind) {
  return (state.enemies || []).filter((e) => e && e.dead !== true && e.hp > 0 && (!kind || e.kind === kind));
}

function campaignStillWaiting(state) {
  return (state.director.queue || []).some((item) => item && item.kind === HOLD.kind && item.at > state.time);
}

test('living boss_wasp_queen summons wasps on its interval without setting director.done', () => {
  const spec = ENEMIES.boss_wasp_queen.special;
  assert.equal(spec.summonKind, 'wasp');
  assert.equal(spec.summonCount, 2);
  assert.equal(spec.summonInterval, 10.0);
  assert.equal(spec.maxSummons, 6);

  const state = prepare(createRun({seed: 515, difficulty: 'normal', stage: 28, runId: 'boss-summon-queen'}));
  holdCampaign(state);
  const queen = spawnEnemy(state, 'boss_wasp_queen', {x: 180, y: 120, hp: 50000, exactStats: true});

  assert.equal(living(state, 'wasp').length, 0);
  assert.equal(queen.summonTimer, spec.summonInterval);

  // Advance just short of the interval — no summons yet
  queen.summonTimer = 0.05;
  updateMovement(state, STEP);
  assert.equal(living(state, 'wasp').length, 0);

  // Cross summonTimer <= 0 — spawns exactly summonCount wasps
  for (let i = 0; i < 4; i += 1) updateMovement(state, STEP);
  const wasps = living(state, 'wasp');
  assert.equal(wasps.length, spec.summonCount);
  assert.equal(queen.summonsSpawned, spec.summonCount);
  for (const w of wasps) {
    assert.equal(w.layer, 'air');
    assert.equal(w.dead, false);
    assert.ok(w.hp > 0);
  }
  assert.equal(state.director.done, false, 'boss summons must not set director.done');
  assert.equal(campaignStillWaiting(state), true, 'boss summons must not consume campaign queue');

  // Frozen queen cannot summon even when summonTimer reaches 0
  assert.equal(applyStatus(state, queen, {type: 'freeze', duration: 2.0}).ok, true);
  queen.summonTimer = 0.01;
  updateMovement(state, STEP);
  assert.equal(living(state, 'wasp').length, spec.summonCount);
});

test('dead boss_wasp_queen does not summon or set director.done', () => {
  const state = prepare(createRun({seed: 516, difficulty: 'normal', stage: 28, runId: 'boss-summon-dead'}));
  holdCampaign(state);
  const queen = spawnEnemy(state, 'boss_wasp_queen', {x: 180, y: 120, hp: 50000, exactStats: true});
  queen.hp = 0;
  queen.dead = true;
  queen.summonTimer = 0.01;

  updateMovement(state, STEP);
  updateMovement(state, STEP);

  assert.equal(living(state, 'wasp').length, 0);
  assert.equal(state.director.done, false);
  assert.equal(campaignStillWaiting(state), true);
});

test('boss_chaos_maker summons hyenas on hit respecting cooldown and maxSummons cap', () => {
  const spec = ENEMIES.boss_chaos_maker.special;
  assert.equal(spec.summonKind, 'hyena');
  assert.equal(spec.summonCount, 2);
  assert.equal(spec.maxSummons, 10);

  const state = prepare(createRun({seed: 517, difficulty: 'normal', stage: 100, runId: 'boss-summon-chaos'}));
  holdCampaign(state);
  const chaos = spawnEnemy(state, 'boss_chaos_maker', {x: 180, y: 120, hp: 1e7, exactStats: true});

  damageEnemy(state, chaos, 100, {damageType: 'physical', noCrit: true});
  assert.equal(living(state, 'hyena').length, spec.summonCount);
  assert.equal(chaos.summonsSpawned, spec.summonCount);
  assert.ok(chaos.summonCooldown > 0);

  // Immediate second hit during cooldown spawns no extra hyenas
  damageEnemy(state, chaos, 100, {damageType: 'physical', noCrit: true});
  assert.equal(living(state, 'hyena').length, spec.summonCount);

  // Repeat hits after resetting cooldown until cap
  for (let round = 0; round < 8; round += 1) {
    chaos.summonCooldown = 0;
    damageEnemy(state, chaos, 100, {damageType: 'physical', noCrit: true});
  }
  assert.equal(chaos.summonsSpawned, spec.maxSummons);
  assert.equal(living(state, 'hyena').length, spec.maxSummons);
  assert.equal(state.director.done, false);
  assert.equal(campaignStillWaiting(state), true);
});
