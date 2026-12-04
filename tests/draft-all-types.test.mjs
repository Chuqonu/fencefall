// v6 Draft generation, determinism, XP curve, 1-tap apply, and overclock fallback.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../src/state.js';
import {ACTIVE_SKILL_IDS, MAX_ACTIVE_SKILLS} from '../src/shared.js';
import {DRAFT_CARDS, DRAFT_CARD_MAP, isCardEligible, xpRequiredForRunLevel} from '../src/data/skills.js';
import {draftXpCost, generateDraft, updateDrafts, chooseDraft} from '../src/systems/drafts.js';

function offer(seed, runId = `solo-draft-${seed}`) {
  const state = createRun({seed, difficulty: 'normal', runId});
  return {state, options: generateDraft(state)};
}

function assertValidTrio(state, options, seed) {
  assert.equal(options.length, 3, `seed ${seed}`);
  assert.equal(new Set(options.map((card) => card.id)).size, 3, `seed ${seed}`);
  assert.equal(options.some((card) => card.kind === 'tower'), false, `seed ${seed} must never offer turrets`);
  for (const card of options) {
    const def = DRAFT_CARD_MAP[card.id];
    assert.ok(def, `seed ${seed} unknown card ${card.id}`);
    assert.equal(card.upgradeId, card.id);
    assert.equal(isCardEligible(def, state), true, `seed ${seed} offered ineligible card ${card.id}`);
  }
}

test('drafts always offer 3 unique eligible Gun / Active Skill cards across 48 seeds with zero turrets', () => {
  let sawGun = 0;
  let sawLearn = 0;
  let mixedCount = 0;
  for (let seed = 1; seed <= 48; seed += 1) {
    const {state, options} = offer(seed);
    assertValidTrio(state, options, seed);
    const hasGun = options.some((c) => c.skillId === 'gun');
    const hasActive = options.some((c) => c.skillId !== 'gun');
    if (hasGun) sawGun += 1;
    if (hasActive) sawLearn += 1;
    if (hasGun && hasActive) mixedCount += 1;
  }
  assert.ok(sawGun >= 40, `expected gun cards in most seeds, got ${sawGun}`);
  assert.ok(sawLearn >= 40, `expected active skill cards in most seeds, got ${sawLearn}`);
  assert.ok(mixedCount >= 32, `expected mixed Gun+Active drafts most of the time, got ${mixedCount}`);
});

test('the same seed offers the same three draft cards without mutating XP or level', () => {
  const first = offer(11).options;
  const second = offer(11).options;
  assert.deepEqual(second, first);
  assert.equal(first.length, 3);

  const economy = createRun({seed: 11, difficulty: 'normal', runId: 'economy'});
  const xp = economy.xp;
  const next = economy.nextDraftXp;
  const level = economy.level;
  const draftLevel = economy.draftLevel;
  generateDraft(economy);
  assert.equal(economy.xp, xp);
  assert.equal(economy.nextDraftXp, next);
  assert.equal(economy.level, level);
  assert.equal(economy.draftLevel, draftLevel);
});

test('1-tap draft applies upgrades to run state and advances the v6 XP curve cleanly', () => {
  const levels = [1, 2, 3, 4, 5];
  assert.deepEqual(levels.map(draftXpCost), levels.map(xpRequiredForRunLevel));

  const state = createRun({seed: 9, difficulty: 'normal', runId: 'curve'});
  const cost = state.nextDraftXp;
  assert.equal(cost, draftXpCost(1));
  state.xp = cost + 3;

  assert.equal(updateDrafts(state).ok, true);
  assert.equal(state.phase, 'draft');
  assert.equal(state.xp, 3);
  assert.equal(state.level, 2);
  assert.equal(state.draftLevel, 1);
  assert.equal(state.nextDraftXp, draftXpCost(2));
  assertValidTrio(state, state.draft.options, 9);

  const picked = state.draft.options[0];
  assert.equal(chooseDraft(state, 0).ok, true);
  assert.equal(state.phase, 'playing');
  assert.equal(state.draft, null);
  assert.equal(state.upgrades[picked.id], 1);
  if (picked.kind === 'learn') {
    assert.ok(state.learnedSkills.includes(picked.skillId));
  }
  assert.equal(state.slots.filter((slot) => slot.unit).length, 1);
});

test('when all eligible catalog cards are maxed out, drafts fall back cleanly to repeatable Overclock cards', () => {
  const state = createRun({seed: 6, difficulty: 'normal', runId: 'capped-main'});
  // Fill all 4 active skill slots and max every card in DRAFT_CARDS
  state.learnedSkills = ACTIVE_SKILL_IDS.slice(0, MAX_ACTIVE_SKILLS);
  for (const card of DRAFT_CARDS) {
    state.upgrades[card.id] = card.maxRank;
  }

  const options = generateDraft(state);
  assert.equal(options.length, 2);
  assert.deepEqual(options.map((c) => c.id), ['gun_overclock', 'skill_overclock']);

  // Leaving 1 eligible catalog card yields that card + the 2 repeatable overclock fallbacks = 3 cards
  delete state.upgrades.gun_volley;
  const trio = generateDraft(state);
  assert.equal(trio.length, 3);
  assert.ok(trio.some((c) => c.id === 'gun_volley'));
  assert.ok(trio.some((c) => c.id === 'gun_overclock'));
  assert.ok(trio.some((c) => c.id === 'skill_overclock'));
  assert.equal(trio.some((c) => c.kind === 'tower'), false);
});
