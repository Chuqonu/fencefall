// Draft variety, determinism, 1-tap active skill learning, max-rank exclusion, and rerollDraft.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../src/state.js';
import {DRAFT_CARD_MAP} from '../src/data/skills.js';
import {draftXpCost, generateDraft, rerollDraft, updateDrafts, chooseDraft} from '../src/systems/drafts.js';

function offer(seed) {
  const state = createRun({seed, difficulty: 'normal', runId: `variety-${seed}`});
  return {state, options: generateDraft(state)};
}

test('3-of-1 drafts offer diverse Gun Mods and Active Skills with zero turrets and apply in 1 tap', () => {
  const seenSkills = new Set();
  const seenGunCards = new Set();
  let mixed = 0;

  for (let seed = 1; seed <= 64; seed += 1) {
    const {options} = offer(seed);
    assert.equal(options.length, 3, `seed ${seed}`);
    assert.equal(new Set(options.map((card) => card.id)).size, 3, `seed ${seed}`);
    assert.equal(options.some((card) => card.kind === 'tower'), false, `seed ${seed} no turrets`);
    for (const card of options) {
      assert.ok(DRAFT_CARD_MAP[card.id], `seed ${seed} unknown ${card.id}`);
      if (card.skillId === 'gun') seenGunCards.add(card.id);
      else seenSkills.add(card.skillId);
    }
    if (options.some((c) => c.skillId === 'gun') && options.some((c) => c.skillId !== 'gun')) {
      mixed += 1;
    }
  }

  assert.ok(seenSkills.size >= 5, `expected starter active skills across 64 seeds, got ${seenSkills.size}`);
  assert.ok(seenGunCards.size >= 3, `expected core gun mods across 64 seeds, got ${seenGunCards.size}`);
  assert.ok(mixed >= 40, `expected mixed drafts in majority of seeds, got ${mixed}/64`);

  // Find a seed with an active skill learn card and verify 1-tap learning
  const state = createRun({seed: 10, difficulty: 'normal', runId: 'pick-skill'});
  state.xp = state.nextDraftXp;
  assert.equal(updateDrafts(state).ok, true);
  assert.equal(state.draft.options.length, 3);
  assert.equal(state.nextDraftXp, draftXpCost(2));

  let skillIndex = state.draft.options.findIndex((card) => card.kind === 'learn');
  if (skillIndex < 0) {
    assert.equal(rerollDraft(state).ok, true);
    skillIndex = state.draft.options.findIndex((card) => card.kind === 'learn');
  }
  assert.ok(skillIndex >= 0, 'expected a learn card option');
  const pickedCard = state.draft.options[skillIndex];
  assert.equal(chooseDraft(state, skillIndex).ok, true);
  assert.equal(state.phase, 'playing');
  assert.equal(state.upgrades[pickedCard.id], 1);
  assert.ok(state.learnedSkills.includes(pickedCard.skillId));
  assert.ok(Number.isFinite(state.skillCooldowns[pickedCard.skillId]));
  assert.equal(state.slots.filter((slot) => slot.unit).length, 1);
});

test('the same seed offers the exact same three draft cards', () => {
  const first = offer(10).options;
  const second = offer(10).options;
  assert.deepEqual(second, first);
  assert.equal(first.length, 3);
  assert.deepEqual(offer(25).options, offer(25).options);
});

test('maxed cards are excluded from drafts and rerollDraft spends 1 of 3 free rerolls', () => {
  const state = createRun({seed: 18, difficulty: 'normal', runId: 'valid-caps'});
  state.upgrades.gun_volley = DRAFT_CARD_MAP.gun_volley.maxRank;
  state.upgrades.gun_burst = DRAFT_CARD_MAP.gun_burst.maxRank;
  state.upgrades.learn_thermobaric = DRAFT_CARD_MAP.learn_thermobaric.maxRank;
  state.learnedSkills.push('thermobaric');
  state.xp = state.nextDraftXp;

  assert.equal(updateDrafts(state).ok, true);
  assert.equal(state.rerollsLeft, 3);
  assert.equal(state.draft.options.length, 3);
  for (const card of state.draft.options) {
    assert.ok(DRAFT_CARD_MAP[card.id], card.id);
    assert.notEqual(card.id, 'gun_volley');
    assert.notEqual(card.id, 'gun_burst');
    assert.notEqual(card.id, 'learn_thermobaric');
  }

  // Reroll 3 times then verify 4th fails with no_rerolls
  for (let i = 1; i <= 3; i += 1) {
    const res = rerollDraft(state);
    assert.equal(res.ok, true);
    assert.equal(state.rerollsLeft, 3 - i);
    assert.equal(state.draft.options.length, 3);
  }
  const exhausted = rerollDraft(state);
  assert.equal(exhausted.ok, false);
  assert.equal(exhausted.reason, 'no_rerolls');
});

test('the first campaign offer demonstrates volley, burst and area damage; reroll still explores the full pool', () => {
  const state = createRun({seed: 11, stageId: 'stage_1'});
  state.xp = state.nextDraftXp;
  assert.equal(updateDrafts(state).ok, true);
  assert.deepEqual(state.draft.options.map((o) => o.id), ['gun_volley', 'gun_burst', 'learn_thermobaric']);
  assert.equal(rerollDraft(state).ok, true);
  assert.notDeepEqual(state.draft.options.map((o) => o.id), ['gun_volley', 'gun_burst', 'learn_thermobaric']);
});

test('the wind/fire route offers its trial when both skills are owned, without modifying their research levels', () => {
  const state = createRun({seed: 2, stageId: 'stage_1'});
  state.xp = state.nextDraftXp;
  updateDrafts(state);
  chooseDraft(state, 2);
  state.time = 20;
  state.xp = state.nextDraftXp;
  updateDrafts(state);
  const wind = state.draft.options.findIndex((o) => o.id === 'learn_cyclone');
  assert.notEqual(wind, -1);
  chooseDraft(state, wind);
  state.time += 20;
  state.xp = state.nextDraftXp;
  updateDrafts(state);
  assert.ok(state.draft.options.some((o) => o.id === 'trial_fire_tornado'));
  assert.equal(state.metaStats.skillLevels.cyclone, 1);
});
