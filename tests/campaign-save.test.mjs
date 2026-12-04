import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun, exportRun, prepare} from '../src/engine.js';
import {applyDraftCard} from '../src/systems/hero.js';
import {chooseDraft, draftXpCost, updateDrafts} from '../src/systems/drafts.js';
import {settleRun} from '../src/systems/progression.js';
import {exportSave, importSave, loadProfile, loadRun} from '../src/storage.js';
import {MAX_ACTIVE_SKILLS} from '../src/shared.js';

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

function beginRun(seed, runId, stage = 1) {
  const profile = createProfile();
  const state = createRun({seed, difficulty: 'normal', stage, profile, runId});
  prepare(state);
  state.time = 96;
  state.tick = 120;
  state.kills = 11;
  state.wave.current = 3;
  state.wave.cleared = 2;
  state.xp = state.nextDraftXp + 2.5;
  return {profile, state};
}

function liveStamp(state) {
  return JSON.stringify({
    phase: state.phase,
    paused: state.paused,
    hiddenPaused: state.hiddenPaused,
    accumulator: state.accumulator,
    events: state.events,
    rng: state.rng,
    nextId: state.nextId,
    xp: state.xp,
    level: state.level,
    draftLevel: state.draftLevel,
    nextDraftXp: state.nextDraftXp,
    rerollsLeft: state.rerollsLeft,
    draft: state.draft,
    upgrades: state.upgrades,
    learnedSkills: state.learnedSkills,
    slots: state.slots.map(slot => slot.unit),
  });
}

function jsonView(value) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

function boardView(state) {
  return state.slots.map(slot => ({
    index: slot.index,
    unit: jsonView(slot.unit)
  }));
}

function openDraft(state) {
  assert.equal(state.phase, 'playing');
  assert.equal(state.draft, null);
  if (!(state.xp >= state.nextDraftXp)) state.xp = state.nextDraftXp;
  const opened = updateDrafts(state);
  assert.equal(opened.ok, true, opened.reason);
  assert.equal(state.phase, 'draft');
  assert.equal(state.draft.options.length, 3);
  return opened;
}

function assertRoundTrip(loaded, state) {
  assert.equal(loaded.runId, state.runId);
  assert.equal(loaded.seed, state.seed);
  assert.equal(loaded.rng, state.rng);
  assert.equal(loaded.nextId, state.nextId);
  assert.equal(loaded.phase, state.phase);
  assert.equal(loaded.paused, true);
  assert.equal(loaded.hiddenPaused, false);
  assert.equal(loaded.accumulator, 0);
  assert.deepEqual(loaded.events, []);
  assert.equal(loaded.time, state.time);
  assert.equal(loaded.tick, state.tick);
  assert.equal(loaded.kills, state.kills);
  assert.deepEqual(loaded.wave, state.wave);
  assert.equal(loaded.xp, state.xp);
  assert.equal(loaded.level, state.level);
  assert.equal(loaded.draftLevel, state.draftLevel);
  assert.equal(loaded.nextDraftXp, state.nextDraftXp);
  assert.equal(loaded.rerollsLeft, state.rerollsLeft);
  assert.equal(loaded.difficulty, state.difficulty);
  assert.equal(loaded.speed, state.speed);
  assert.equal(loaded.stageId, state.stageId);
  assert.equal(loaded.stageNumber, state.stageNumber);
  assert.equal(loaded.fence.hp, state.fence.hp);
  assert.equal(loaded.fence.maxHp, state.fence.maxHp);
  assert.deepEqual(loaded.learnedSkills, state.learnedSkills);
  assert.deepEqual(loaded.upgrades, state.upgrades);
  assert.deepEqual(boardView(loaded), boardView(state));
  assert.deepEqual(jsonView(loaded.draft), jsonView(state.draft));
}

function exportText(profile, state) {
  const before = liveStamp(state);
  const snapshot = exportRun(state);
  const text = exportSave(profile, snapshot);
  assert.equal(typeof text, 'string');
  assert.equal(liveStamp(state), before);
  assert.notEqual(snapshot, state);
  assert.equal(snapshot.phase, state.phase);
  assert.equal(snapshot.accumulator, 0);
  assert.deepEqual(snapshot.events, []);
  assert.equal(state.paused, false);
  return text;
}

function importText(text) {
  const storage = memoryStorage();
  const imported = importSave(text, storage);
  assert.equal(imported.ok, true, imported.reason);
  const loaded = loadRun(storage);
  const loadedProfile = loadProfile(storage);
  assert.ok(loaded);
  assert.ok(loadedProfile);
  assert.deepEqual(loaded, imported.run);
  assert.deepEqual(loadedProfile, imported.profile);
  return {storage, loaded, loadedProfile};
}

test('a draft-phase run exports and imports with the same offer and 1-tap applies immediately', () => {
  const {profile, state} = beginRun(2101, 'campaign-draft');
  assert.equal(state.nextDraftXp, draftXpCost(1));
  openDraft(state);
  assert.equal(state.level, 2);
  assert.equal(state.draftLevel, 1);
  assert.equal(state.nextDraftXp, draftXpCost(2));
  assert.equal(state.xp, 2.5);
  assert.ok(state.events.some(event => event.type === 'draft_open'));
  assert.equal(state.slots.filter(slot => slot.unit).length, 1);

  const {loaded, loadedProfile} = importText(exportText(profile, state));
  assertRoundTrip(loaded, state);
  assert.equal(loaded.phase, 'draft');
  assert.equal(loadedProfile.currencies.coins, profile.currencies.coins);
  assert.equal(state.phase, 'draft');
  assert.ok(state.events.some(event => event.type === 'draft_open'));

  const card = loaded.draft.options[0];
  assert.ok(card && typeof card.id === 'string');
  const chosen = chooseDraft(loaded, 0);
  assert.equal(chosen.ok, true, chosen.reason);
  assert.equal(loaded.phase, 'playing');
  assert.equal(loaded.draft, null);
  assert.equal(loaded.upgrades[card.id], 1);
  if (card.kind === 'learn') {
    assert.ok(loaded.learnedSkills.includes(card.skillId));
  }
  assert.equal(loaded.slots.filter(slot => slot.unit).length, 1);
});

test('a run with 4 learned active skills and gun upgrades round-trips and enforces the 4-skill cap on next draft', () => {
  const {profile, state} = beginRun(2103, 'campaign-four-skills', 15);
  for (const learnId of ['learn_thermobaric', 'learn_dry_ice', 'learn_electro_pierce', 'learn_high_energy_ray']) {
    assert.equal(applyDraftCard(state, learnId).ok, true, learnId);
  }
  assert.equal(applyDraftCard(state, 'gun_dmg_amp').ok, true);
  assert.equal(applyDraftCard(state, 'gun_volley').ok, true);
  assert.equal(state.learnedSkills.length, MAX_ACTIVE_SKILLS);
  state.skillDamage.gun = 14200;
  state.skillDamage.thermobaric = 8900;

  const {loaded, loadedProfile} = importText(exportText(profile, state));
  assertRoundTrip(loaded, state);
  assert.equal(loaded.phase, 'playing');
  assert.equal(loaded.stageNumber, 15);
  assert.equal(loaded.learnedSkills.length, MAX_ACTIVE_SKILLS);
  assert.equal(loaded.upgrades.gun_dmg_amp, 1);
  assert.equal(loaded.upgrades.gun_volley, 1);
  assert.equal(loaded.skillDamage.gun, 14200);
  assert.equal(loaded.skillDamage.thermobaric, 8900);
  assert.equal(loadedProfile.currencies.coins, 100);

  // Unpause and open the next draft — must not offer any new 'learn' cards when 4 active skills are full
  loaded.paused = false;
  loaded.xp = loaded.nextDraftXp;
  const reopened = updateDrafts(loaded);
  assert.equal(reopened.ok, true, reopened.reason);
  assert.equal(loaded.phase, 'draft');
  assert.equal(loaded.draft.options.length, 3);
  assert.equal(loaded.draft.options.some(o => o.kind === 'learn'), false, '4-active-skill cap locks out new learn cards');
});

test('a settled victory pays currency once when settleRun is called twice and across import', () => {
  const profile = createProfile();
  const state = createRun({seed: 2104, difficulty: 'normal', stage: 1, profile, runId: 'campaign-victory'});
  state.phase = 'victory';
  state.time = 250;
  state.kills = 132;
  state.wave.current = 20;
  state.wave.cleared = 20;
  const starting = profile.currencies.coins;

  const first = settleRun(profile, state);
  assert.equal(first.result, 'victory');
  assert.equal(first.stars, 3);
  assert.equal(first.isFirstClear, true);
  assert.ok(first.coins > 0);
  assert.equal(first.currency, first.coins);
  assert.equal(profile.currencies.coins, starting + first.coins);
  assert.equal(profile.currency, starting + first.coins);
  assert.equal(profile.campaign.highestCleared, 1);
  assert.equal(profile.campaign.stars.stage_1, 3);
  assert.deepEqual(profile.settledRuns, [state.runId]);
  assert.equal(profile.best.normal.victories, 1);
  assert.equal(profile.best.normal.currency, first.currency);

  const second = settleRun(profile, state);
  assert.equal(second, first);
  assert.equal(second.currency, first.currency);
  assert.equal(second.result, 'victory');
  assert.equal(profile.currencies.coins, starting + first.coins);
  assert.deepEqual(profile.settledRuns, [state.runId]);
  assert.equal(profile.best.normal.victories, 1);

  const {loaded, loadedProfile} = importText(exportText(profile, state));
  assertRoundTrip(loaded, state);
  assert.equal(loaded.phase, 'victory');
  assert.equal(loaded.settlement.runId, state.runId);
  assert.equal(loaded.settlement.result, 'victory');
  assert.equal(loaded.settlement.currency, first.currency);
  assert.equal(loaded.settlement.time, 250);
  assert.equal(loaded.settlement.kills, 132);
  assert.equal(loaded.settlement.wave, 20);
  assert.equal(loadedProfile.currencies.coins, profile.currencies.coins);
  assert.deepEqual(loadedProfile.settledRuns, [state.runId]);
  assert.equal(loadedProfile.best.normal.victories, 1);

  const third = settleRun(loadedProfile, loaded);
  assert.equal(third.currency, first.currency);
  assert.equal(third.result, 'victory');
  assert.equal(loadedProfile.currencies.coins, profile.currencies.coins);
  assert.deepEqual(loadedProfile.settledRuns, [state.runId]);
  assert.equal(loadedProfile.best.normal.victories, 1);
});
