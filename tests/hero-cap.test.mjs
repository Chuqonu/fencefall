// Draft card maxRank enforcement across all 115 v6 DRAFT_CARDS, live Gun stat preservation
// after rejected past-cap applies, and strict 4-active-skill slot cap enforcement.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {MAX_ACTIVE_SKILLS} from '../src/shared.js';
import {DRAFT_CARDS} from '../src/data/skills.js';
import {applyDraftCard, getGunStats, getHeroStats} from '../src/systems/hero.js';

function heroUnits(state) {
  return state.slots
    .filter((slot) => slot.unit && (slot.unit.kind === 'hero' || slot.unit.type === 'hero'))
    .map((slot) => slot.unit);
}

function assertSingleHero(state, id, heroId) {
  const heroes = heroUnits(state);
  assert.equal(heroes.length, 1, `${id} hero count`);
  assert.equal(state.slots.filter((slot) => slot.unit).length, 1, `${id} unit count`);
  assert.equal(heroes[0].id, heroId, `${id} hero id`);
  assert.equal(heroes[0].kind, 'hero', `${id} kind`);
  assert.equal(heroes[0].type, 'hero', `${id} type`);
  assert.equal(heroes[0].rank, 1, `${id} rank`);
  return heroes[0];
}

// Gun prerequisite setup so Tier-2/3 Gun cards visibly change their named stat on getGunStats
const GUN_PREREQS = {
  gun_split_4: ['gun_dmg_amp', 'gun_split_2'],
  gun_sub_amp: ['gun_dmg_amp', 'gun_split_2'],
  gun_explosive_amp: ['gun_explosive'],
  gun_split_blast: ['gun_dmg_amp', 'gun_split_2', 'gun_explosive'],
  gun_cryo_shards: ['gun_cryo_bullet'],
};

const GUN_STAT_CHECK = {
  gun_dmg_amp: (a, b) => b.inRunDmgPct > a.inRunDmgPct && b.bulletVisualScale > a.bulletVisualScale,
  gun_burst: (a, b) => b.burstCount > a.burstCount,
  gun_volley: (a, b) => b.volleyCount > a.volleyCount,
  gun_rapid_fire: (a, b) => b.fireInterval < a.fireInterval,
  gun_split_2: (a, b) => b.splitCount === 2 && a.splitCount === 0,
  gun_split_4: (a, b) => b.splitCount === 4 && a.splitCount === 2,
  gun_sub_amp: (a, b) => b.splitDmgRatio > a.splitDmgRatio,
  gun_explosive: (a, b) => b.explosive === true && a.explosive === false && b.explosiveRadius > 0,
  gun_explosive_amp: (a, b) => b.explosiveRadius > a.explosiveRadius && b.explosiveDmgRatio > a.explosiveDmgRatio,
  gun_split_blast: (a, b) => b.splitExplosive === true && a.splitExplosive === false,
  gun_pierce: (a, b) => b.pierce > a.pierce,
  gun_ricochet: (a, b) => b.wallBounces > a.wallBounces,
  gun_pierce_bounce: (a, b) => b.pierce > a.pierce && b.wallBounces > a.wallBounces,
  gun_fire_bullet: (a, b) => b.element === 'fire' && b.burnDuration > 0,
  gun_electro_bullet: (a, b) => b.element === 'electric' && b.paralyzeDuration > 0,
  gun_cryo_bullet: (a, b) => b.element === 'ice' && b.freezeDuration > 0,
  gun_cryo_shards: (a, b) => b.cryoShardCount === 4 && a.cryoShardCount === 0,
};

test('every v6 draft card applies up to maxRank, rejects past cap with card_capped, and preserves stats', () => {
  assert.ok(DRAFT_CARDS.length >= 100, `expected full v6 catalog, got ${DRAFT_CARDS.length}`);

  for (const card of DRAFT_CARDS) {
    assert.ok(Number.isInteger(card.maxRank) && card.maxRank >= 1, `${card.id} maxRank ${card.maxRank}`);
    const state = prepare(createRun({seed: 19, difficulty: 'normal', runId: `cap-${card.id}`}));
    const hero = assertSingleHero(state, card.id, heroUnits(state)[0].id);
    const heroId = hero.id;

    for (const prereq of GUN_PREREQS[card.id] || []) {
      assert.equal(applyDraftCard(state, prereq).ok, true, `${card.id} prereq ${prereq}`);
    }
    const beforeGun = getGunStats(state);

    for (let rank = 1; rank <= card.maxRank; rank += 1) {
      const applied = applyDraftCard(state, card.id);
      assert.equal(applied.ok, true, `${card.id} rank ${rank}: ${applied.reason}`);
      assert.equal(state.upgrades[card.id], rank, `${card.id} stored rank`);
      assertSingleHero(state, card.id, heroId);
    }

    const atCapGun = getGunStats(state);
    const atCapHero = getHeroStats(hero, state);
    if (GUN_STAT_CHECK[card.id]) {
      assert.equal(GUN_STAT_CHECK[card.id](beforeGun, atCapGun), true, `${card.id} did not change its Gun stat`);
    }

    // Applying one more past maxRank must reject with card_capped and leave all stats unchanged
    const extra = applyDraftCard(state, card.id);
    assert.equal(extra.ok, false, `${card.id} applied past maxRank`);
    assert.equal(extra.reason, 'card_capped', `${card.id} reason`);
    assert.equal(state.upgrades[card.id], card.maxRank, `${card.id} rank mutated past cap`);
    assert.deepEqual(getGunStats(state), atCapGun, `${card.id} gun stats mutated past cap`);
    assert.deepEqual(getHeroStats(hero, state), atCapHero, `${card.id} hero stats mutated past cap`);
    assertSingleHero(state, card.id, heroId);
  }
});

test('learning a 5th active skill is rejected with slots_full while keeping the 4 learned skills intact', () => {
  assert.equal(MAX_ACTIVE_SKILLS, 4);
  const state = prepare(createRun({seed: 22, difficulty: 'normal', runId: 'active-slot-cap'}));
  const four = ['learn_thermobaric', 'learn_dry_ice', 'learn_electro_pierce', 'learn_fuel_bomb'];
  for (const id of four) {
    assert.equal(applyDraftCard(state, id).ok, true, id);
  }
  assert.equal(state.learnedSkills.length, 4);

  const fifth = applyDraftCard(state, 'learn_armored_car');
  assert.equal(fifth.ok, false);
  assert.equal(fifth.reason, 'slots_full');
  assert.equal(state.learnedSkills.length, 4);
  assert.equal(state.learnedSkills.includes('armored_car'), false);
  assert.equal(state.upgrades.learn_armored_car, undefined);
});
