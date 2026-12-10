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

test('background and lobby checkpoints keep the latest battle tick without manual pause', async () => {
  const storage = memoryStorage();
  const game = await createController({storage});
  game.act('start', {seed: 12, runId: 'suspend-checkpoint'});
  const run = game.getState();
  for (let i = 0; i < 40; i++) step(run);
  game.suspend();
  const afterBackground = (await createController({storage})).getState();
  assert.equal(afterBackground.tick, 40);
  assert.ok(afterBackground.paused);
  assert.ok(run.hiddenPaused);

  game.act('resume');
  for (let i = 0; i < 10; i++) step(run);
  game.act('screen', {name: 'menu'});
  const afterMenu = (await createController({storage})).getState();
  assert.equal(afterMenu.tick, 50);
  assert.ok(afterMenu.paused);
});

test('quota failures remain visible until a successful retry saves the current progress', async () => {
  const storage = memoryStorage();
  const write = storage.setItem;
  let full = true;
  storage.setItem = (key, value) => {
    if (full) throw Object.assign(new Error('out of space'), {name: 'QuotaExceededError'});
    write(key, value);
  };
  const game = await createController({storage});
  game.act('start', {seed: 15, runId: 'quota-retry'});
  step(game.getState());
  game.act('pause');
  assert.equal(game.getUI().saveError, 'quota');
  assert.equal(game.act('retrySave').ok, false);
  assert.equal((await createController({storage})).getState(), null);

  full = false;
  assert.equal(game.act('retrySave').ok, true);
  assert.equal(game.getUI().saveError, '');
  assert.equal((await createController({storage})).getState().tick, 1);
});

test('a tracked build card survives a reload, rejects an unknown card, and can be cleared', async () => {
  const storage = memoryStorage();
  const game = await createController({storage});
  game.act('start', {seed: 13});
  assert.equal(game.act('trackBuildCard', {id: 'combo_drone_blade'}).ok, true);
  assert.equal(game.act('trackBuildCard', {id: '__proto__'}).ok, false);
  const restored = await createController({storage});
  restored.act('resume');
  assert.equal(restored.getState().trackedBuildCard, 'combo_drone_blade');
  assert.equal(restored.act('trackBuildCard', {id: null}).ok, true);
  assert.equal((await createController({storage})).getState().trackedBuildCard, undefined);
});
