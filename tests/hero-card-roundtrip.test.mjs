// Draft cards and Elite Supply Crate Roulettes preserve their bilingual names/descriptions
// and wall HP cleanly through exportRun -> exportSave -> importSave.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun, exportRun, prepare} from '../src/engine.js';
import {generateDraft, rollEliteRoulette} from '../src/systems/drafts.js';
import {exportSave, importSave} from '../src/storage.js';

function memoryStorage() {
  const data = new Map();
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); },
  };
}

test('draft cards keep their bilingual name and description through exportSave / importSave', () => {
  const profile = createProfile();
  const state = prepare(createRun({seed: 4, difficulty: 'normal', profile, runId: 'desc-round'}));
  const cards = generateDraft(state);
  assert.equal(cards.length, 3);
  for (const card of cards) {
    assert.equal(typeof card.name?.en, 'string');
    assert.equal(typeof card.name?.zh, 'string');
    assert.ok(card.name.en.length > 0 && card.name.zh.length > 0);
    assert.equal(typeof card.description?.en, 'string');
    assert.equal(typeof card.description?.zh, 'string');
    assert.ok(card.description.en.length > 0 && card.description.zh.length > 0);
  }

  state.phase = 'draft';
  state.paused = true;
  state.draft = {options: cards, level: 2, openingDrop: false};
  const beforeHp = state.fence.hp;

  const imported = importSave(exportSave(profile, exportRun(state)), memoryStorage());
  assert.equal(imported.ok, true, imported.reason);
  assert.equal(imported.run.phase, 'draft');
  assert.equal(imported.run.draft.options.length, 3);
  for (let i = 0; i < cards.length; i += 1) {
    assert.equal(imported.run.draft.options[i].id, cards[i].id);
    assert.equal(imported.run.draft.options[i].name.en, cards[i].name.en);
    assert.equal(imported.run.draft.options[i].name.zh, cards[i].name.zh);
    assert.equal(imported.run.draft.options[i].description.en, cards[i].description.en);
    assert.equal(imported.run.draft.options[i].description.zh, cards[i].description.zh);
  }
  assert.equal(imported.run.fence.hp, beforeHp);
});

test('a pending Elite Supply Crate Roulette keeps its rolled cards through exportSave / importSave', () => {
  const profile = createProfile();
  const state = prepare(createRun({seed: 8, difficulty: 'normal', profile, runId: 'roulette-round'}));
  assert.equal(rollEliteRoulette(state, {wave: 5, rolls: 3}).ok, true);
  assert.equal(state.eliteRoulette.rolls, 3);
  assert.equal(state.eliteRoulette.awardedCards.length, 3);

  const imported = importSave(exportSave(profile, exportRun(state)), memoryStorage());
  assert.equal(imported.ok, true, imported.reason);
  assert.deepEqual(imported.run.eliteRoulette.awardedCards, state.eliteRoulette.awardedCards);
  assert.equal(imported.run.eliteRoulette.rolls, 3);
  assert.equal(imported.run.eliteRoulette.resolved, false);
});
