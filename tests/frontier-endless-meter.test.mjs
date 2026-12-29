import test from 'node:test';
import assert from 'node:assert/strict';
import { startRun, advance, setSpeed } from '../src/engine.js';
import { ARENA, WAVES_PER_STAGE, emit } from '../src/shared.js';
import { addProjectile } from '../src/systems/combat.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { measureEndlessSample } from '../scripts/frontier-endless.mjs';

function encounter(speed, shots) {
  const s = startRun({ stage: 1, seed: 11, runId: 'wall-meter' });
  s.time = 123;
  s.endless = true;
  s.wave.current = 64;
  s.director.nextWave = WAVES_PER_STAGE;
  s.systems.waves = { endlessIndex: 44, endlessNextAt: s.time + .14 };
  spawnEnemy(s, 'walker', { x: 40, y: 60, hp: 1e6, waveNum: 64 });
  assert.ok(setSpeed(s, speed).ok);
  s.stats.fenceDamage = 40;
  s.fence.immunityHits = 1;
  for (let i = 0; i < shots; ++i) {
    addProjectile(s, {
      owner: 'enemy', kind: 'boss_bolt', x: 90, y: ARENA.fenceY - 2, vx: 0, vy: 440,
      damage: 40, radius: 6, damageType: 'energy', life: 1,
    });
  }
  return s;
}
const counters = () => ({ firstDamage: null, shieldsSpent: 0, minWallPct: 100 });

test('Endless measurement preserves the engine cadence and identifies the actual hit wave before a transition', () => {
  for (const speed of [1, 2, 3]) {
    const s = encounter(speed, 2);
    const ordinary = structuredClone(s);
    const stats = counters();
    measureEndlessSample(s, stats);
    advance(ordinary, .1);
    assert.deepEqual(s, ordinary);
    assert.equal(s.wave.current, speed === 1 ? 64 : 65);
    assert.equal(stats.firstDamage, 64);
    assert.equal(stats.shieldsSpent, 1);
    assert.ok(stats.minWallPct < 100);
    for (let n = 0; n < 420; ++n) emit(s, 'popup', { tag: 'crit' });
    assert.ok(s.events.every(e => e.type !== 'wall_hit'));
    measureEndlessSample(s, stats);
    assert.equal(stats.firstDamage, 64);
    assert.equal(stats.shieldsSpent, 1);
  }
});

test('Endless first hit ignores campaign damage and shield blocks, and a paused sample does not mutate state', () => {
  const s = encounter(3, 1);
  const stats = counters();
  measureEndlessSample(s, stats);
  assert.deepEqual(stats, { firstDamage: null, shieldsSpent: 1, minWallPct: 100 });
  s.paused = true;
  const before = structuredClone(s);
  measureEndlessSample(s, stats);
  assert.deepEqual(s, before);
});
