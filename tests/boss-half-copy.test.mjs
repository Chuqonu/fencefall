// v6 Boss catalog copy & authentic mechanical invariants:
// Verifies boss_corpse_ball half-HP enrage copy + stats, and all 11 Boss entries' bilingual data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {BOSS_KINDS, ENEMIES} from '../src/data/enemies.js';

const boss = ENEMIES.boss_corpse_ball;

test('boss_corpse_ball catalog keeps 0.5 enrage threshold, stats, and bilingual copy', () => {
  assert.equal(boss.isBoss, true);
  assert.equal(boss.bossTier, 'C');
  assert.equal(boss.firstStage, 5);
  assert.equal(boss.hpMult, 45);
  assert.equal(boss.speed, 18);
  assert.equal(boss.damageMult, 3.8);
  assert.equal(boss.resists.fire, 1.5);
  assert.deepEqual(boss.special, {
    rollSmash: true,
    enrageThreshold: 0.5,
    enrageSpeedMult: 1.25,
  });

  const en = boss.description.en;
  const zh = boss.description.zh;
  assert.match(en, /fire/i);
  assert.match(en, /\+50%/);
  assert.match(zh, /半血狂暴/);
  assert.match(zh, /火系伤害 \+50%/);
});

test('all 11 v6 bosses expose bilingual copy and signature resistances/immunities', () => {
  assert.equal(BOSS_KINDS.length, 11);
  for (const kind of BOSS_KINDS) {
    const def = ENEMIES[kind];
    assert.ok(def && def.isBoss === true, kind);
    assert.ok(def.name.en.length > 0 && def.name.zh.length > 0, `${kind} name`);
    assert.ok(def.role.en.length > 0 && def.role.zh.length > 0, `${kind} role`);
    assert.ok(def.description.en.length > 0 && def.description.zh.length > 0, `${kind} desc`);
  }

  assert.equal(ENEMIES.boss_abyssal.healOnFreeze, 0.008);
  assert.match(ENEMIES.boss_abyssal.description.zh, /冰冻.*0\.8%/);
  assert.equal(ENEMIES.boss_harvester.resists.physical, 0.25);
  assert.match(ENEMIES.boss_harvester.description.en, /75% PHYSICAL ARMOR/i);
  assert.equal(ENEMIES.boss_elem_breaker.resists.fire, 0.25);
  assert.equal(ENEMIES.boss_elem_breaker.resists.ice, 0.25);
  assert.equal(ENEMIES.boss_elem_breaker.resists.electric, 0.25);
  assert.equal(ENEMIES.boss_elem_breaker.resists.wind, 0.25);
  assert.equal(ENEMIES.boss_elem_breaker.resists.energy, 0.25);
  assert.equal(ENEMIES.boss_flame_overlord.resists.fire, 0.25);
  assert.equal(ENEMIES.boss_flame_overlord.resists.ice, 0.25);
  assert.equal(ENEMIES.boss_warden.ballisticMult, 0.35);
  assert.equal(ENEMIES.boss_wasp_queen.layer, 'air');
});
