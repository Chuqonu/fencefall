import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun} from '../src/state.js';
import {exportRun, prepare} from '../src/engine.js';
import {applyDraftCard} from '../src/systems/hero.js';
import {chooseDraft} from '../src/systems/drafts.js';
import {getCard} from '../src/data/skills.js';
import {exportSave, importSave, loadRun} from '../src/storage.js';

function memoryStorage() {
  const data = new Map();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    }
  };
}

function heroSlots(state) {
  return state.slots.filter(slot => slot.unit && (slot.unit.kind === 'hero' || slot.unit.type === 'hero'));
}

test('a 1-tap Gun Mod & Active Skill card upgrade to Lv.2 survives export and import', () => {
  const profile = createProfile();
  const state = createRun({seed: 8, difficulty: 'normal', stage: 1, profile, runId: 'rank-save'});
  prepare(state);
  state.paused = true;
  const hero = heroSlots(state);
  assert.equal(hero.length, 1);
  const heroId = hero[0].unit.id;
  const heroIndex = state.slots.findIndex(slot => slot.unit && slot.unit.id === heroId);

  // Learn Thermobaric Bomb and bring both gun_dmg_amp and thermo_dmg to rank 1 first
  assert.equal(applyDraftCard(state, 'learn_thermobaric').ok, true);
  assert.equal(applyDraftCard(state, 'gun_dmg_amp').ok, true);
  assert.equal(applyDraftCard(state, 'thermo_blast_dmg').ok, true);
  assert.equal(state.upgrades.gun_dmg_amp, 1);
  assert.equal(state.upgrades.thermo_blast_dmg, 1);

  const thermoCard = getCard('thermo_blast_dmg');
  const gunCard = getCard('gun_dmg_amp');
  const volleyCard = getCard('gun_volley');
  assert.ok(thermoCard && gunCard && volleyCard);

  state.phase = 'draft';
  state.draft = {
    level: 2,
    openingDrop: false,
    options: [
      {id: thermoCard.id, cardId: thermoCard.id, skillId: thermoCard.skillId, tier: thermoCard.tier, kind: thermoCard.kind, maxRank: thermoCard.maxRank, currentRank: 1, nextRank: 2},
      {id: gunCard.id, cardId: gunCard.id, skillId: gunCard.skillId, tier: gunCard.tier, kind: gunCard.kind, maxRank: gunCard.maxRank, currentRank: 1, nextRank: 2},
      {id: volleyCard.id, cardId: volleyCard.id, skillId: volleyCard.skillId, tier: volleyCard.tier, kind: volleyCard.kind, maxRank: volleyCard.maxRank, currentRank: 0, nextRank: 1},
    ],
  };

  const upgraded = chooseDraft(state, 0);
  assert.equal(upgraded.ok, true, upgraded.reason);
  assert.equal(state.phase, 'playing');
  assert.equal(state.draft, null);
  assert.equal(state.upgrades.thermo_blast_dmg, 2);
  assert.deepEqual(state.learnedSkills, ['thermobaric']);

  const text = exportSave(profile, exportRun(state));
  const storage = memoryStorage();
  const imported = importSave(text, storage);
  assert.equal(imported.ok, true, imported.reason);

  for (const saved of [imported.run, loadRun(storage)]) {
    assert.ok(saved);
    const savedHeroes = heroSlots(saved);
    assert.equal(savedHeroes.length, 1);
    assert.equal(savedHeroes[0].unit.id, heroId);
    assert.equal(savedHeroes[0].unit.type, 'hero');
    assert.equal(savedHeroes[0].unit.kind, 'hero');
    assert.equal(saved.slots[heroIndex].unit.id, heroId);
    assert.equal(saved.upgrades.thermo_blast_dmg, 2);
    assert.equal(saved.upgrades.gun_dmg_amp, 1);
    assert.deepEqual(saved.learnedSkills, ['thermobaric']);
    assert.equal(saved.gun.mods.damageAmp, 1);
  }
});
