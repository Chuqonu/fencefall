// v6 Haste mechanics:
// 1. Rapid Fire & meta CDR shorten Primary Firearm fireInterval without changing enemy speed.
// 2. Elemental CDR combos shorten Active Skill cooldowns.
// 3. Elite Vanguard Aura hastes nearby zombies without rewriting their base enemy.speed,
//    and stops applying when the aura holder is incapacitated or out of range.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {STEP} from '../src/shared.js';
import {ELITE_MODIFIERS} from '../src/data/enemies.js';
import {applyDraftCard, getGunStats} from '../src/systems/hero.js';
import {spawnEnemy, updateMovement} from '../src/systems/movement.js';
import {updateCombat} from '../src/systems/combat.js';
import {applyStatus} from '../src/systems/status.js';
import {getEffectiveSkillCooldown} from '../src/systems/skills.js';

test('Rapid Fire and meta CDR shorten gun fireInterval and leave enemy speed untouched', () => {
  const plain = prepare(createRun({seed: 11, difficulty: 'normal', runId: 'haste-plain'}));
  const hasted = prepare(createRun({seed: 11, difficulty: 'normal', runId: 'haste-rapid'}));

  hasted.metaStats.cdr = 0.20;
  assert.equal(applyDraftCard(hasted, 'gun_rapid_fire').ok, true);
  assert.equal(applyDraftCard(hasted, 'gun_rapid_fire').ok, true);

  const plainStats = getGunStats(plain);
  const hastedStats = getGunStats(hasted);
  assert.ok(
    hastedStats.fireInterval < plainStats.fireInterval,
    `hasted interval ${hastedStats.fireInterval} should be shorter than ${plainStats.fireInterval}`
  );
  // Expected: 0.28 * (1 - 0.20) / (1 + 0.20) = 0.1867
  const expectedInterval = Math.round((0.28 * 0.80 / 1.20) * 10000) / 10000;
  assert.equal(hastedStats.fireInterval, expectedInterval);

  const ePlain = spawnEnemy(plain, 'walker', {x: 180, y: 260, hp: 1e6, exactStats: true});
  const eHasted = spawnEnemy(hasted, 'walker', {x: 180, y: 260, hp: 1e6, exactStats: true});
  const baseSpeedPlain = ePlain.speed;
  const baseSpeedHasted = eHasted.speed;

  plain.gun.fireTimer = 0;
  hasted.gun.fireTimer = 0;
  updateCombat(plain, STEP);
  updateCombat(hasted, STEP);

  assert.equal(plain.events.filter((e) => e.type === 'shot').length, 1);
  assert.equal(hasted.events.filter((e) => e.type === 'shot').length, 1);
  assert.ok(hasted.gun.fireTimer < plain.gun.fireTimer);
  assert.equal(ePlain.speed, baseSpeedPlain);
  assert.equal(eHasted.speed, baseSpeedHasted);
  assert.equal(plain.slots[2].unit.kind, 'hero');
  assert.equal(hasted.slots[2].unit.kind, 'hero');
});

test('CDR and cross-skill resonance combos shorten active skill cooldowns', () => {
  const base = prepare(createRun({seed: 12, difficulty: 'normal', runId: 'cdr-base'}));
  const buffed = prepare(createRun({seed: 12, difficulty: 'normal', runId: 'cdr-buffed'}));
  buffed.metaStats.cdr = 0.15;
  applyDraftCard(buffed, 'learn_dry_ice');
  applyDraftCard(buffed, 'learn_ice_storm');
  applyDraftCard(buffed, 'combo_ice_cdr');

  const baseIceCd = getEffectiveSkillCooldown(base, 'ice_storm');
  const buffedIceCd = getEffectiveSkillCooldown(buffed, 'ice_storm');
  assert.ok(buffedIceCd < baseIceCd, `buffed ${buffedIceCd} should be < base ${baseIceCd}`);
  // 9.5 * (1 - 0.35) = 6.18
  assert.equal(buffedIceCd, Math.round(9.5 * (1 - 0.35) * 100) / 100);
});

test('vanguard_aura elite hastes nearby zombies without mutating base speed, and stops when frozen', () => {
  const mod = ELITE_MODIFIERS.vanguard_aura;
  assert.ok(mod && mod.hasteAuraRange > 0 && mod.hasteAuraBonus > 0);

  const control = prepare(createRun({seed: 15, difficulty: 'normal', runId: 'aura-ctrl'}));
  const boosted = prepare(createRun({seed: 15, difficulty: 'normal', runId: 'aura-boost'}));

  const plainWalker = spawnEnemy(control, 'walker', {x: 180, y: 80, hp: 1e5, exactStats: true});
  const auraWalker = spawnEnemy(boosted, 'walker', {x: 180, y: 80, hp: 1e5, exactStats: true});
  const farWalker = spawnEnemy(boosted, 'walker', {x: 180, y: 260, hp: 1e5, exactStats: true});
  const vanguard = spawnEnemy(boosted, 'heavy', {
    x: 180,
    y: 110,
    hp: 1e5,
    isElite: true,
    eliteModifiers: ['vanguard_aura'],
    exactStats: true,
  });

  const baseSpeed = plainWalker.speed;
  assert.equal(auraWalker.speed, baseSpeed);
  assert.equal(vanguard.hasteAuraRange, mod.hasteAuraRange);
  assert.equal(vanguard.hasteAuraBonus, mod.hasteAuraBonus);

  const farStartY = farWalker.y;
  for (let i = 0; i < 30; i += 1) {
    updateMovement(control, STEP);
    updateMovement(boosted, STEP);
  }

  const plainDelta = plainWalker.y - 80;
  const boostedDelta = auraWalker.y - 80;
  const farDelta = farWalker.y - farStartY;

  assert.ok(boostedDelta > plainDelta * 1.20, `boosted ${boostedDelta} vs plain ${plainDelta}`);
  assert.ok(Math.abs(farDelta - plainDelta) < 1e-6, `out-of-range walker moved ${farDelta} vs ${plainDelta}`);
  assert.equal(plainWalker.speed, baseSpeed, 'base speed must not be mutated');
  assert.equal(auraWalker.speed, baseSpeed, 'boosted walker base speed must not be mutated');

  // Freezing the vanguard elite disables its haste aura immediately
  assert.equal(applyStatus(boosted, vanguard, {type: 'freeze', duration: 2.0}).ok, true);
  const yPlainBefore = plainWalker.y;
  const yBoostBefore = auraWalker.y;
  for (let i = 0; i < 15; i += 1) {
    updateMovement(control, STEP);
    updateMovement(boosted, STEP);
  }
  assert.ok(
    Math.abs((auraWalker.y - yBoostBefore) - (plainWalker.y - yPlainBefore)) < 1e-6,
    'frozen vanguard should not grant haste'
  );
});
