import assert from 'node:assert/strict';
import test from 'node:test';
import { createRun, prepare } from '../src/engine.js';
import { applyWallDamage, damageEnemy, lockGunTarget, updateCombat } from '../src/systems/combat.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { tappedEnemy } from '../src/render/target-cues.js';
import { projectPoint } from '../src/render/camera3d.js';
import { enemySize, enemyAltitude } from '../src/render/enemies.js';
import { ARENA } from '../src/shared.js';

function setup() {
  const s = createRun({ stageId: 'stage_4', seed: 133 });
  prepare(s);
  return s;
}

test('aiming at a winding thrower interrupts one throw, automatic gunfire leaves the telegraph intact', () => {
  for (const focus of [false, true]) {
    const s = setup();
    const enemy = spawnEnemy(s, 'basketball', { x: ARENA.heroX, y: ARENA.fenceY - 95, hp: 2000 });
    Object.assign(enemy, { attacking: true, attackTimer: 0.35 });
    updateCombat(s, 1 / 60);
    assert.ok(enemy.throwWinding);
    assert.ok(s.events.some(ev => ev.type === 'telegraph' && ev.targetId === enemy.id));
    if (focus) assert.ok(lockGunTarget(s, null, true).ok);
    for (let i = 0; i < 48; i++) {
      s.time += 1 / 60;
      updateCombat(s, 1 / 60);
    }
    assert.equal(s.events.filter(ev => ev.tag === 'throw_interrupted').length, focus ? 1 : 0);
    if (focus) {
      s.time += 3;
      updateCombat(s, 1 / 60);
      assert.equal(s.gunLock, null);
    }
  }
});

test('taps hit the sprite center for both airborne and ground targets', () => {
  const s = setup();
  for (const kind of ['basketball', 'crow']) {
    const enemy = spawnEnemy(s, kind, { x: 85, y: 300 });
    const foot = projectPoint(enemy.x, enemy.y + enemy.radius, enemyAltitude(enemy) * 1.15);
    const centerY = foot.sy - enemySize(enemy).height * foot.scale / 2;
    assert.equal(tappedEnemy([enemy], foot.sx, centerY).id, enemy.id);
    assert.equal(tappedEnemy([enemy], 350, centerY), null);
  }
});

test('recap attributes effective wall HP loss by wave, including a shot after its thrower died', () => {
  const s = setup();
  s.wave.current = 7;
  const medic = spawnEnemy(s, 'bandage');
  s.fence.immunityHits = 1;
  applyWallDamage(s, 10, medic);
  assert.deepEqual(s.stats.wallDamageByWave || {}, {});
  s.fence.hp = 14;
  applyWallDamage(s, 10, medic);
  s.wave.current = 8;
  s.projectiles.push({ id: 'p', kind: 'enemy_shot', owner: 'enemy', attackerId: 'gone',
    attackerKind: 'basketball', x: 120, y: ARENA.fenceY - 1, vx: 0, vy: 200, damage: 19, life: 1 });
  updateCombat(s, 0.02);
  assert.deepEqual(s.stats.wallDamageByWave, { 7: { bandage: 10 }, 8: { basketball: 4 } });
});

test('focused hits explain the combined elemental and ballistic multiplier on a shield', () => {
  const s = setup();
  const shield = spawnEnemy(s, 'shield', { hp: 400 });
  const options = { damageType: 'electric', isBallistic: true, aimedShot: true, noCrit: true };
  damageEnemy(s, shield, 20, options);
  assert.ok(s.events.some(e => e.tag === 'armor_resist'));
  s.time += 2;
  damageEnemy(s, shield, 20, { ...options, isBallistic: false });
  assert.ok(s.events.some(e => e.tag === 'vulnerable_hit'));
});
