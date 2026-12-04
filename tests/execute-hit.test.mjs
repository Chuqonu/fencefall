// v6 Conditional & Percent-HP Damage Math:
// 1. highHpDmgPct amplifies damage strictly when enemy.hp / enemy.maxHp > 0.7 (not at <= 0.7).
// 2. critMaxHpPct (暴百) & hitMaxHpPct (头百) add min(maxHp * pct, baseAtk * capMult).
// 3. instakillChance (秒杀) clamps to baseAtk * instakillCapMult on massive-HP regular zombies.
// 4. Explosive AoE judges each enemy individually by its own health fraction.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {STEP} from '../src/shared.js';
import {applyDraftCard} from '../src/systems/hero.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {addProjectile, damageEnemy, updateCombat} from '../src/systems/combat.js';

function near(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) <= 1e-6, `${label}: ${actual} vs ${expected}`);
}

function fresh(runId, metaOverrides = {}) {
  const state = prepare(createRun({seed: 41, difficulty: 'normal', runId}));
  state.gun.fireTimer = 600;
  Object.assign(state.metaStats, {
    baseAtk: 100,
    critChance: 0,
    critDamage: 2.0,
    highHpDmgPct: 0,
    eliteBossDmgPct: 0,
    debuffDmgPct: 0,
    early5WaveDmgPct: 0,
    perLearnedSkillDmgPct: 0,
    critMaxHpPct: 0,
    critMaxHpCapMult: 4.0,
    hitMaxHpPct: 0,
    hitMaxHpCapMult: 3.0,
    instakillChance: 0,
    instakillCapMult: 2500,
    ...metaOverrides,
  });
  return state;
}

test('highHpDmgPct multiplies hits strictly above 70% HP and keeps ordinary damage at or below 70%', () => {
  const rows = [
    {name: 'full HP', hp: 10000, maxHp: 10000, bonus: true},
    {name: 'just above 70%', hp: 7001, maxHp: 10000, bonus: true},
    {name: 'exactly 70%', hp: 7000, maxHp: 10000, bonus: false},
    {name: 'below 70%', hp: 4000, maxHp: 10000, bonus: false},
  ];
  for (const row of rows) {
    const state = fresh(`high-hp-${row.name}`, {highHpDmgPct: 0.35});
    const enemy = spawnEnemy(state, 'walker', {x: 180, y: 220, hp: row.maxHp, exactStats: true});
    enemy.hp = row.hp;
    const dealt = damageEnemy(state, enemy, 80, {damageType: 'physical', skillId: 'gun', noCrit: true});
    const expected = row.bonus ? 80 * 1.35 : 80;
    near(dealt, expected, row.name);
  }
});

test('critMaxHpPct and hitMaxHpPct add exact capped %HP bonus both below and at the ATK cap', () => {
  // Below cap: maxHp=5000 * 0.04 = 200 < baseAtk(100) * 4 = 400
  const stateSmall = fresh('pct-below-cap', {critMaxHpPct: 0.04, critMaxHpCapMult: 4.0, hitMaxHpPct: 0.02, hitMaxHpCapMult: 3.0});
  const eSmall = spawnEnemy(stateSmall, 'walker', {x: 180, y: 220, hp: 5000, exactStats: true});
  const dNonCrit = damageEnemy(stateSmall, eSmall, 80, {damageType: 'physical', noCrit: true});
  near(dNonCrit, 80 + 100, 'hitMaxHp below cap'); // 5000*0.02 = 100
  const dCrit = damageEnemy(stateSmall, eSmall, 80, {damageType: 'physical', forceCrit: true});
  near(dCrit, 80 * 2.0 + 200 + 100, 'critMaxHp + hitMaxHp below cap');

  // Above cap: maxHp=100000 * 0.04 = 4000 -> capped at baseAtk(100) * 4 = 400; hitMaxHp capped at 300
  const stateBig = fresh('pct-at-cap', {critMaxHpPct: 0.04, critMaxHpCapMult: 4.0, hitMaxHpPct: 0.02, hitMaxHpCapMult: 3.0});
  const eBig = spawnEnemy(stateBig, 'walker', {x: 180, y: 220, hp: 100000, exactStats: true});
  const dBigCrit = damageEnemy(stateBig, eBig, 80, {damageType: 'physical', forceCrit: true});
  near(dBigCrit, 80 * 2.0 + 400 + 300, 'critMaxHp + hitMaxHp clamped to capMult');
});

test('instakill clamps damage to baseAtk * instakillCapMult when regular enemy HP exceeds the cap', () => {
  const state = fresh('instakill-cap', {baseAtk: 100, instakillChance: 1.0, instakillCapMult: 20});
  const tank = spawnEnemy(state, 'heavy', {x: 180, y: 220, hp: 5000, exactStats: true});
  const dealt = damageEnemy(state, tank, 80, {damageType: 'physical', noCrit: true});
  assert.equal(dealt, 2000); // 100 * 20
  assert.equal(tank.hp, 3000);
  assert.equal(tank.dead, false);
  assert.equal(state.stats.instakills, 1);
});

test('one explosive gun shot judges each splashed enemy by its own health fraction', () => {
  const state = fresh('explosive-per-enemy', {baseAtk: 100, highHpDmgPct: 0.50});
  applyDraftCard(state, 'learn_thermobaric');
  applyDraftCard(state, 'gun_explosive');

  const primary = spawnEnemy(state, 'walker', {x: 180, y: 220, hp: 10000, exactStats: true});
  const highNeighbor = spawnEnemy(state, 'walker', {x: 205, y: 220, hp: 10000, exactStats: true});
  const lowNeighbor = spawnEnemy(state, 'walker', {x: 155, y: 220, hp: 10000, exactStats: true});
  lowNeighbor.hp = 5000; // <= 70% HP
  primary.speed = 0;
  highNeighbor.speed = 0;
  lowNeighbor.speed = 0;

  addProjectile(state, {
    kind: 'gun_bullet',
    owner: 'player',
    skillId: 'gun',
    x: 180,
    y: 250,
    vx: 0,
    vy: -2400,
    radius: 4,
    angle: -Math.PI / 2,
    damageType: 'physical',
    element: 'physical',
    isBallistic: true,
    hitsAir: true,
    coeff: 1.0,
    inRunTotalMult: 1.0,
    explosive: true,
    explosiveDmgRatio: 0.60,
    explosiveRadius: 48,
    life: 2,
  });

  updateCombat(state, STEP);
  const highLost = 10000 - highNeighbor.hp;
  const lowLost = 5000 - lowNeighbor.hp;
  assert.ok(highLost > 0 && lowLost > 0, `both neighbors splashed: high=${highLost}, low=${lowLost}`);
  near(highLost / lowLost, 1.5, 'high-HP neighbor should take 1.5x the splash damage of low-HP neighbor');
});
