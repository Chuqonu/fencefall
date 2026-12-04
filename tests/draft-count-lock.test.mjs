// generateDraft stays at three distinct cards, enforces the 4-active-skill cap lock,
// keeps the solo gunner anchored on slot 2, and leaves the XP curve untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../src/state.js';
import {MAX_ACTIVE_SKILLS} from '../src/shared.js';
import {DRAFT_CARDS, DRAFT_CARD_MAP, xpRequiredForRunLevel} from '../src/data/skills.js';
import {draftXpCost, generateDraft} from '../src/systems/drafts.js';

const SEEDS = [11, 23];

function isHero(unit) {
  return Boolean(unit && (unit.kind === 'hero' || unit.type === 'hero'));
}

function heroIndexes(state) {
  const indexes = [];
  for (let index = 0; index < state.slots.length; index += 1) {
    if (isHero(state.slots[index].unit)) indexes.push(index);
  }
  return indexes;
}

function capAllCatalogCards(state) {
  state.learnedSkills = ['thermobaric', 'dry_ice', 'electro_pierce', 'fuel_bomb'];
  for (const card of DRAFT_CARDS) {
    state.upgrades[card.id] = card.maxRank;
  }
}

function assertThreeDistinctCards(cards, label) {
  assert.ok(Array.isArray(cards), label);
  assert.equal(cards.length, 3, label);
  const ids = cards.map((card) => {
    assert.ok(card && typeof card === 'object', label);
    assert.equal(typeof card.id, 'string', label);
    assert.ok(DRAFT_CARD_MAP[card.id], `${label} unknown card ${card.id}`);
    return card.id;
  });
  assert.equal(new Set(ids).size, 3, `${label} ids`);
}

function assertOneHeroOnSlot2(state, hero, label) {
  assert.deepEqual(heroIndexes(state), [2], label);
  assert.equal(state.slots[2].unit, hero, label);
  assert.equal(hero.kind, 'hero', label);
  assert.equal(hero.type, 'hero', label);
}

function assertCurveUntouched(state, label) {
  const lv1Cost = xpRequiredForRunLevel(1);
  assert.equal(draftXpCost(1), lv1Cost, label);
  assert.equal(state.nextDraftXp, lv1Cost, label);
  assert.equal(state.level, 1, label);
  assert.equal(state.draftLevel, 0, label);
  assert.equal(state.xp, 0, label);
}

test('generateDraft returns three unique cards, keeps Gunner on slot 2, and respects overclock cap', () => {
  assert.equal(MAX_ACTIVE_SKILLS, 4);
  assert.deepEqual([1, 2, 3, 4, 5].map(draftXpCost), [1, 2, 3, 4, 5].map(xpRequiredForRunLevel));

  for (const seed of SEEDS) {
    const run = createRun({seed, difficulty: 'normal', runId: `draft-count-solo-${seed}`});
    const hero = run.slots[2].unit;
    assert.equal(run.slots.filter((slot) => slot.unit).length, 1, `solo ${seed}`);
    assertOneHeroOnSlot2(run, hero, `solo ${seed} before`);
    const cards = generateDraft(run);
    assertThreeDistinctCards(cards, `solo ${seed}`);
    assert.equal(run.slots.filter((slot) => slot.unit).length, 1, `solo ${seed} board`);
    assertOneHeroOnSlot2(run, hero, `solo ${seed} after`);
    assertCurveUntouched(run, `solo ${seed} curve`);

    const capped = createRun({seed, difficulty: 'normal', runId: `draft-count-capped-${seed}`});
    capAllCatalogCards(capped);
    const cappedHero = capped.slots[2].unit;
    const cappedCards = generateDraft(capped);
    assert.equal(cappedCards.length, 2, `capped ${seed}`);
    assert.deepEqual(cappedCards.map((c) => c.id), ['gun_overclock', 'skill_overclock'], `capped ${seed}`);
    assertOneHeroOnSlot2(capped, cappedHero, `capped ${seed} after`);
    assertCurveUntouched(capped, `capped ${seed} curve`);
  }
});

test('once 4 active skills are learned, draft pool locks strictly to Gun + those 4 skills', () => {
  const owned = ['thermobaric', 'dry_ice', 'electro_pierce', 'fuel_bomb'];
  const allowedSkills = new Set(['gun', ...owned]);

  for (let seed = 1; seed <= 24; seed += 1) {
    const run = createRun({seed, difficulty: 'normal', runId: `draft-lock4-${seed}`});
    run.learnedSkills = [...owned];
    for (const sk of owned) run.upgrades[`learn_${sk}`] = 1;
    const cards = generateDraft(run);
    assert.equal(cards.length, 3, `seed ${seed}`);
    for (const card of cards) {
      assert.notEqual(card.kind, 'learn', `seed ${seed} must not offer learn card after 4 skills`);
      assert.ok(allowedSkills.has(card.skillId), `seed ${seed} offered unowned skill ${card.skillId}`);
    }
  }
});
