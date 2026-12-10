import test from 'node:test';
import assert from 'node:assert/strict';
import {createController} from '../src/boot.js';
import {step} from '../src/engine.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
}

test('a saved battle is visible to the menu after reload and resumes paused with its chosen draft card', async () => {
  const storage = memoryStorage();
  const first = await createController({storage});
  assert.equal(first.act('start', {seed: 12, runId: 'menu-resume-regression'}).ok, true);
  const state = first.getState();

  for (let i = 0; i < 6000 && state.phase === 'playing'; i += 1) step(state);
  assert.equal(state.phase, 'draft');
  assert.equal(state.draft.options.length, 3);

  const chosenOption = state.draft.options[0];
  const cardId = chosenOption.id;
  assert.equal(first.act('chooseDraft', {index: 0}).ok, true);
  assert.equal(state.phase, 'playing');
  assert.equal(state.upgrades[cardId], 1, '1-tap chooseDraft applied the selected card');
  if (chosenOption.kind === 'learn') {
    assert.ok(state.learnedSkills.includes(chosenOption.skillId));
  }

  assert.equal(first.act('pause').ok, true);

  const reloaded = await createController({storage});
  assert.equal(reloaded.getUI().screen, 'menu');
  assert.ok(reloaded.getState(), 'the menu must see the saved run so Continue is enabled');
  assert.equal(reloaded.getState().upgrades[cardId], 1);
  assert.deepEqual(reloaded.getState().learnedSkills, state.learnedSkills);
  assert.equal(reloaded.getState().time, state.time);
  assert.equal(reloaded.getState().paused, true);

  assert.equal(reloaded.act('resume').ok, true);
  assert.equal(reloaded.getUI().screen, 'battle');
  assert.equal(reloaded.getState().runId, state.runId);
  assert.equal(reloaded.getState().paused, true);
});
