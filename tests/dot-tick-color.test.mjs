// DoT ticks (ATK Burn, True %HP Burn, and Frostbite Frostburn) emit typed hit events
// that describeFeedback maps to their elemental palettes (fire/ice/wind/electric/energy), never neutral.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {DAMAGE_TYPES} from '../src/shared.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {STATUS_LIMITS, applyPercentDot, applyStatus, updateStatuses} from '../src/systems/status.js';
import {damageEnemy} from '../src/systems/combat.js';
import {describeFeedback} from '../src/render/effects.js';

function tickingEnemy(id, kind = 'walker') {
  const state = prepare(createRun({seed: 11, difficulty: 'normal', runId: id}));
  const enemy = spawnEnemy(state, kind, {x: 180, y: 300, hp: 5000, exactStats: true});
  state.events.length = 0;
  return {state, enemy};
}

test('a burn DoT tick emits damageType fire so describeFeedback uses the fire palette', () => {
  const {state, enemy} = tickingEnemy('burn-tick');
  assert.equal(
    applyStatus(state, enemy, {type: 'burn', dps: 20, duration: 2.0, skillId: 'fuel_bomb'}).ok,
    true
  );
  updateStatuses(state, STATUS_LIMITS.dotTick, damageEnemy);

  const hits = state.events.filter((e) => e.type === 'hit' && e.skillId === 'fuel_bomb');
  assert.equal(hits.length, 1);
  const hit = hits[0];
  assert.equal(hit.damageType, 'fire');
  assert.equal(hit.isCrit, false);
  assert.equal(hit.amount, 10);

  const feedback = describeFeedback(hit);
  assert.equal(feedback?.type, 'hit');
  assert.equal(feedback.damageType, 'fire');
  assert.equal(feedback.behavior, 'fire');
  assert.notEqual(feedback.behavior, 'neutral');
  assert.equal(feedback.crit, false);
});

test('a frostbite frostburn DoT tick emits damageType ice so describeFeedback uses the ice palette', () => {
  const {state, enemy} = tickingEnemy('frostburn-tick');
  assert.equal(
    applyStatus(state, enemy, {
      type: 'frostbite',
      stacks: 2,
      duration: 2.0,
      frostburnDps: 12,
      skillId: 'dry_ice',
    }).ok,
    true
  );
  updateStatuses(state, STATUS_LIMITS.dotTick, damageEnemy);

  const hits = state.events.filter((e) => e.type === 'hit' && e.skillId === 'dry_ice');
  assert.equal(hits.length, 1);
  const hit = hits[0];
  assert.equal(hit.damageType, 'ice');
  assert.equal(hit.isCrit, false);
  // 12 dps * 2 stacks * 0.5s = 12 raw, amplified +10% by 2 frostbite stacks on ice damage -> 13.2 -> 13
  assert.equal(hit.amount, 13);

  const feedback = describeFeedback(hit);
  assert.equal(feedback?.type, 'hit');
  assert.equal(feedback.damageType, 'ice');
  assert.equal(feedback.behavior, 'ice');
  assert.notEqual(feedback.behavior, 'neutral');
});

test('true %HP DoT ticks flag isPercentHp and preserve their elemental behavior across all damage types', () => {
  const {state, enemy} = tickingEnemy('pct-dot-tick');
  assert.equal(
    applyPercentDot(state, enemy, {
      sourceKey: 'wind_pct',
      damageType: 'wind',
      pctPerSec: 0.02,
      duration: 2.0,
      skillId: 'cyclone',
    }),
    true
  );
  updateStatuses(state, STATUS_LIMITS.dotTick, damageEnemy);

  const hits = state.events.filter((e) => e.type === 'hit' && e.skillId === 'cyclone');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].damageType, 'wind');
  assert.equal(hits[0].isPercentHp, true);
  assert.equal(hits[0].amount, 50); // 5000 * 0.02 * 0.5s

  const fb = describeFeedback(hits[0]);
  assert.equal(fb?.behavior, 'wind');
  assert.equal(fb?.isPercentHp, true);

  for (const dt of DAMAGE_TYPES) {
    const desc = describeFeedback({type: 'hit', x: 180, y: 200, amount: 100, damageType: dt, skillId: 'gun'});
    assert.equal(desc?.type, 'hit', dt);
    assert.equal(desc?.behavior, dt, dt);
    assert.notEqual(desc?.behavior, 'neutral', dt);
  }
});
