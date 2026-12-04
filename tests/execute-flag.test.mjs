// v6 Execute / Percent-HP Proc Flags (instakillChance 秒杀, critMaxHpPct 暴百, hitMaxHpPct 头百):
// - Non-Boss/Elite instakill sets hit.isPercentHp = true, increments stats.instakills, and emits popup:'instakill'.
// - Bosses and Elites are strictly immune to instakill.
// - critMaxHpPct flags isPercentHp only on crits; DoTs never trigger direct-hit procs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {damageEnemy} from '../src/systems/combat.js';

function fresh(runId, metaOverrides = {}) {
  const state = prepare(createRun({seed: 41, difficulty: 'normal', runId}));
  Object.assign(state.metaStats, {
    baseAtk: 100,
    critChance: 0,
    critDamage: 2.0,
    instakillChance: 0,
    instakillCapMult: 2500,
    critMaxHpPct: 0,
    critMaxHpCapMult: 4.0,
    hitMaxHpPct: 0,
    hitMaxHpCapMult: 3.0,
    ...metaOverrides,
  });
  return state;
}

test('instakill gem triggers on regular zombies with popup:instakill, slash VFX, and hit.isPercentHp true', () => {
  const state = fresh('flag-instakill-reg', {instakillChance: 1.0, instakillCapMult: 50});
  const enemy = spawnEnemy(state, 'walker', {x: 180, y: 220, hp: 2000, exactStats: true});
  state.events = [];

  const dealt = damageEnemy(state, enemy, 50, {damageType: 'physical', skillId: 'gun', noCrit: true});
  assert.equal(dealt, 2000);
  assert.equal(enemy.dead, true);
  assert.equal(state.stats.instakills, 1);
  const hit = state.events.find((e) => e.type === 'hit');
  assert.ok(hit);
  assert.equal(hit.isPercentHp, true);
  assert.ok(state.events.some((e) => e.type === 'popup' && e.tag === 'instakill'));
  assert.ok(state.effects.some((fx) => fx.kind === 'instakill_slash'));
});

test('bosses and elites are strictly immune to instakill even at 100% instakillChance', () => {
  const state = fresh('flag-instakill-immune', {instakillChance: 1.0, instakillCapMult: 2500});
  const elite = spawnEnemy(state, 'heavy', {x: 150, y: 220, hp: 10000, isElite: true, exactStats: true});
  const boss = spawnEnemy(state, 'boss_corpse_ball', {x: 210, y: 220, hp: 50000, exactStats: true});
  state.events = [];

  const dElite = damageEnemy(state, elite, 80, {damageType: 'physical', skillId: 'gun', noCrit: true});
  const dBoss = damageEnemy(state, boss, 80, {damageType: 'physical', skillId: 'gun', noCrit: true});

  assert.equal(dElite, 80);
  assert.equal(dBoss, 80);
  assert.equal(elite.dead, false);
  assert.equal(boss.dead, false);
  assert.equal(state.stats.instakills, 0);
  assert.equal(state.events.some((e) => e.type === 'popup' && e.tag === 'instakill'), false);
  assert.ok(state.events.filter((e) => e.type === 'hit').every((h) => h.isPercentHp === false));
});

test('critMaxHpPct sets hit.isPercentHp true only on crits, while plain hits and DoTs stay false', () => {
  const state = fresh('flag-crit-pct', {critMaxHpPct: 0.05, critMaxHpCapMult: 4.0});
  const enemy = spawnEnemy(state, 'walker', {x: 180, y: 220, hp: 10000, exactStats: true});

  // Non-crit direct hit -> isPercentHp false
  state.events = [];
  const plainDealt = damageEnemy(state, enemy, 80, {damageType: 'physical', skillId: 'gun', noCrit: true});
  assert.equal(plainDealt, 80);
  assert.equal(state.events.find((e) => e.type === 'hit')?.isPercentHp, false);

  // Crit hit -> adds min(10000*0.05=500, 100*4=400) = 400 and flags isPercentHp true
  state.events = [];
  const critDealt = damageEnemy(state, enemy, 80, {damageType: 'physical', skillId: 'gun', forceCrit: true});
  assert.equal(critDealt, 80 * 2.0 + 400);
  const critHit = state.events.find((e) => e.type === 'hit');
  assert.equal(critHit?.isCrit, true);
  assert.equal(critHit?.isPercentHp, true);

  // Plain DoT tick never triggers direct-hit procs (isPercentHp false)
  state.metaStats.hitMaxHpPct = 0.04;
  state.metaStats.instakillChance = 1.0;
  state.events = [];
  const dotDealt = damageEnemy(state, enemy, 40, {damageType: 'fire', skillId: 'fuel_bomb', isDot: true, noCrit: true});
  assert.equal(dotDealt, 40);
  assert.equal(state.events.find((e) => e.type === 'hit')?.isPercentHp, false);
  assert.equal(state.stats.instakills, 0);
});
