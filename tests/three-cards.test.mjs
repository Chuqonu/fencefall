import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_ACTIVE_SKILLS} from '../src/shared.js';
import {createRun} from '../src/state.js';
import {applyDraftCard} from '../src/systems/hero.js';
import {chooseDraft, rerollDraft, updateDrafts} from '../src/systems/drafts.js';

const SEEDS = [1, 4, 9, 16, 25, 36, 49, 64];
const OPENS_PER_RUN = 3;

function openDraft(state, label) {
  state.phase = 'playing';
  state.draft = null;
  state.paused = false;
  state.hiddenPaused = false;
  state.xp = state.nextDraftXp;
  const opened = updateDrafts(state);
  assert.equal(opened.ok, true, `${label}: ${opened.reason}`);
  assert.equal(state.phase, 'draft', label);
  const options = state.draft && state.draft.options;
  assert.ok(Array.isArray(options), label);
  assert.equal(options.length, 3, `${label} opened ${options && options.length} options`);
  assert.equal(new Set(options.map(card => card && card.id)).size, 3, label);
  return options;
}

test('every opened draft has 3 distinct eligible cards on fresh runs and when all 4 active skill slots are full', () => {
  for (const seed of SEEDS) {
    // Fresh run: 0 active skills learned
    const fresh = createRun({seed, difficulty: 'normal', runId: `three-fresh-${seed}`});
    assert.equal(fresh.learnedSkills.length, 0);
    for (let opened = 1; opened <= OPENS_PER_RUN; opened += 1) {
      const label = `fresh seed ${seed} draft ${opened}`;
      const options = openDraft(fresh, label);
      assert.ok(options.every(c => typeof c.skillId === 'string' && typeof c.kind === 'string'), label);
      const chosen = chooseDraft(fresh, 0);
      assert.equal(chosen.ok, true, `${label}: ${chosen.reason}`);
      assert.equal(fresh.phase, 'playing', label);
      assert.equal(fresh.draft, null, label);
    }

    // Full 4-active-skill cap: pool locks strictly to Slot 0 Gun + the 4 learned skills
    const full = createRun({seed, difficulty: 'normal', runId: `three-full-${seed}`});
    for (const id of ['learn_thermobaric', 'learn_dry_ice', 'learn_electro_pierce', 'learn_armored_car']) {
      assert.equal(applyDraftCard(full, id).ok, true);
    }
    assert.equal(full.learnedSkills.length, MAX_ACTIVE_SKILLS);
    const allowedSkills = new Set(['gun', ...full.learnedSkills]);

    for (let opened = 1; opened <= OPENS_PER_RUN; opened += 1) {
      const label = `full seed ${seed} draft ${opened}`;
      const options = openDraft(full, label);
      for (const card of options) {
        assert.notEqual(card.kind, 'learn', `${label} offered new learn card ${card.id} when 4 slots full`);
        assert.ok(allowedSkills.has(card.skillId), `${label} offered unlearned skill ${card.skillId}`);
      }
      if (opened === 1) {
        const rerolled = rerollDraft(full);
        assert.equal(rerolled.ok, true, `${label} reroll failed: ${rerolled.reason}`);
        assert.equal(full.draft.options.length, 3, `${label} reroll length`);
        assert.equal(new Set(full.draft.options.map(c => c.id)).size, 3, `${label} reroll distinct`);
        for (const card of full.draft.options) {
          assert.notEqual(card.kind, 'learn');
          assert.ok(allowedSkills.has(card.skillId));
        }
      }
      const chosen = chooseDraft(full, 0);
      assert.equal(chosen.ok, true, `${label}: ${chosen.reason}`);
      assert.equal(full.learnedSkills.length, MAX_ACTIVE_SKILLS);
    }
  }
});
