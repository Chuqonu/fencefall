// Every v6 Gun upgrade card measurably updates live Gun stats, every Active Skill learn card
// registers the skill and cooldown, and representative active combos/branches alter live skill
// parameters — all while keeping the solo gunner as one unit on slot 2.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {ACTIVE_SKILL_IDS} from '../src/shared.js';
import {DRAFT_CARDS} from '../src/data/skills.js';
import {applyDraftCard, getGunStats, getHeroStats} from '../src/systems/hero.js';
import {getUnitStats} from '../src/data/towers.js';
import {getEffectiveSkillCooldown} from '../src/systems/skills.js';

function assertSingleHero(state, label) {
  const units = state.slots.map((s) => s.unit).filter(Boolean);
  assert.equal(units.length, 1, `${label} unit count`);
  assert.equal(state.slots[2].unit, units[0], `${label} anchored on slot 2`);
  assert.equal(units[0].kind, 'hero', `${label} kind`);
  assert.equal(units[0].type, 'hero', `${label} type`);
  assert.equal(units[0].rank, 1, `${label} rank`);
  return units[0];
}

const GUN_CASES = [
  {id: 'gun_dmg_amp', check: (a, b, ha, hb, ua, ub) => b.inRunDmgPct > a.inRunDmgPct && b.bulletVisualScale > a.bulletVisualScale && hb.damage > ha.damage && ub.damage > ua.damage},
  {id: 'gun_burst', check: (a, b, ha, hb) => b.burstCount === a.burstCount + 1 && hb.burst === ha.burst + 1},
  {id: 'gun_volley', check: (a, b, ha, hb) => b.volleyCount === a.volleyCount + 1 && hb.multishot === ha.multishot + 1},
  {id: 'gun_rapid_fire', check: (a, b, ha, hb, ua, ub) => b.fireInterval < a.fireInterval && hb.interval < ha.interval && ub.interval < ua.interval},
  {id: 'gun_split_2', prereqs: ['gun_dmg_amp'], check: (a, b, ha, hb) => a.splitCount === 0 && b.splitCount === 2 && hb.split === 2},
  {id: 'gun_split_4', prereqs: ['gun_dmg_amp', 'gun_split_2'], check: (a, b, ha, hb) => a.splitCount === 2 && b.splitCount === 4 && hb.split === 4},
  {id: 'gun_sub_amp', prereqs: ['gun_dmg_amp', 'gun_split_2'], check: (a, b) => b.splitDmgRatio > a.splitDmgRatio},
  {id: 'gun_explosive', check: (a, b, _ha, _hb, ua, ub) => a.explosive === false && b.explosive === true && b.explosiveRadius > 0 && ub.splash > ua.splash},
  {id: 'gun_explosive_amp', prereqs: ['gun_explosive'], check: (a, b, _ha, _hb, ua, ub) => b.explosiveRadius > a.explosiveRadius && b.explosiveDmgRatio > a.explosiveDmgRatio && ub.splash > ua.splash},
  {id: 'gun_split_blast', prereqs: ['gun_dmg_amp', 'gun_split_2', 'gun_explosive'], check: (a, b) => a.splitExplosive === false && b.splitExplosive === true},
  {id: 'gun_pierce', check: (a, b, ha, hb, ua, ub) => b.pierce === a.pierce + 1 && hb.pierce === ha.pierce + 1 && ub.pierce === ua.pierce + 1},
  {id: 'gun_ricochet', check: (a, b, ha, hb) => b.wallBounces === a.wallBounces + 1 && hb.wallBounces === ha.wallBounces + 1},
  {id: 'gun_pierce_bounce', check: (a, b) => b.pierce === a.pierce + 1 && b.wallBounces === a.wallBounces + 1},
  {id: 'gun_fire_bullet', check: (a, b, _ha, hb) => a.element === 'physical' && b.element === 'fire' && b.burnDuration > 0 && hb.element === 'fire'},
  {id: 'gun_electro_bullet', check: (a, b, _ha, hb) => a.element === 'physical' && b.element === 'electric' && b.paralyzeDuration > 0 && hb.element === 'electric'},
  {id: 'gun_cryo_bullet', check: (a, b, _ha, hb) => a.element === 'physical' && b.element === 'ice' && b.freezeDuration > 0 && hb.element === 'ice'},
  {id: 'gun_cryo_shards', prereqs: ['gun_cryo_bullet'], check: (a, b) => a.cryoShardCount === 0 && b.cryoShardCount === 4},
];

test('every non-learn draft card in the v6 catalog declares concrete effects', () => {
  const gunCards = DRAFT_CARDS.filter((c) => c.skillId === 'gun');
  assert.equal(gunCards.length, GUN_CASES.length);
  for (const card of DRAFT_CARDS) {
    assert.ok(card.effects && typeof card.effects === 'object', `${card.id} missing effects`);
    if (card.kind !== 'learn') {
      assert.ok(Object.keys(card.effects).length > 0, `${card.id} has empty effects`);
    }
  }
});

for (const row of GUN_CASES) {
  test(`gun card ${row.id} changes its live firearm stat while keeping the solo gunner anchored`, () => {
    const state = prepare(createRun({seed: 13, difficulty: 'normal', runId: `hero-effect-${row.id}`}));
    const hero = assertSingleHero(state, `${row.id} start`);
    for (const pre of row.prereqs || []) {
      assert.equal(applyDraftCard(state, pre).ok, true, `${row.id} prereq ${pre}`);
    }

    const beforeGun = getGunStats(state);
    const beforeHero = getHeroStats(hero, state);
    const beforeUnit = getUnitStats(hero, state);

    const applied = applyDraftCard(state, row.id);
    assert.equal(applied.ok, true, `${row.id} failed: ${applied.reason}`);

    const afterHeroUnit = assertSingleHero(state, `${row.id} after`);
    assert.equal(afterHeroUnit.id, hero.id);
    const afterGun = getGunStats(state);
    const afterHero = getHeroStats(afterHeroUnit, state);
    const afterUnit = getUnitStats(afterHeroUnit, state);

    assert.equal(
      row.check(beforeGun, afterGun, beforeHero, afterHero, beforeUnit, afterUnit),
      true,
      `${row.id} did not produce its expected Gun stat change`
    );
  });
}

test('all 13 active skill learn cards register their skill and cooldown while keeping 1 hero unit', () => {
  assert.equal(ACTIVE_SKILL_IDS.length, 13);
  for (const skillId of ACTIVE_SKILL_IDS) {
    const state = prepare(createRun({seed: 17, difficulty: 'normal', runId: `learn-${skillId}`}));
    const hero = assertSingleHero(state, `learn_${skillId} start`);
    const res = applyDraftCard(state, `learn_${skillId}`);
    assert.equal(res.ok, true, `learn_${skillId}: ${res.reason}`);
    assert.equal(res.learned, true);
    assert.ok(state.learnedSkills.includes(skillId));
    assert.equal(state.skillCooldowns[skillId], 0.25);
    assert.equal(state.skillDamage[skillId], 0);
    assert.equal(assertSingleHero(state, `learn_${skillId} after`).id, hero.id);
  }
});

test('active skill branch & combo cards measurably adjust live skill cooldowns', () => {
  const state = prepare(createRun({seed: 18, difficulty: 'normal', runId: 'combo-effects'}));
  applyDraftCard(state, 'learn_high_energy_ray');
  const rayBaseCd = getEffectiveSkillCooldown(state, 'high_energy_ray');
  applyDraftCard(state, 'ray_overload');
  const rayOverloadCd = getEffectiveSkillCooldown(state, 'high_energy_ray');
  assert.ok(rayOverloadCd > rayBaseCd, 'ray_overload adds +50% cooldown before Lv.22');

  applyDraftCard(state, 'learn_electro_pierce');
  applyDraftCard(state, 'learn_arc_electron');
  const elecBaseCd = getEffectiveSkillCooldown(state, 'electro_pierce');
  applyDraftCard(state, 'combo_elec_cdr');
  const elecComboCd = getEffectiveSkillCooldown(state, 'electro_pierce');
  assert.ok(elecComboCd < elecBaseCd, 'combo_elec_cdr cuts electric skill cooldown by 20%');
});
