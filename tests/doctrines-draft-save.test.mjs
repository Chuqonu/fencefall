// Synthetic V14 saves only. All real draws are rolled by the same 60 Hz engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, chooseDraft, claimEliteRoulette } from '../src/engine.js';
import {
  draftXpCost, generateDraft, getRoulettePool, queuePendingDraftsIfOpen, rerollDraft,
  rollEliteRoulette, updateDrafts,
} from '../src/systems/drafts.js';
import { applyDraftCard } from '../src/systems/hero.js';
import { createGemItem, equipGem, settleRun } from '../src/systems/progression.js';
import { getEligibleCards } from '../src/data/skills.js';
import { PLAN_CARDS, createBlueprints } from '../src/systems/blueprints.js';
import { validateRun, validateProfile, exportSave, importSave, loadRun, PROFILE_KEY, RUN_KEY } from '../src/storage.js';

function memory() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function fresh(seed = 31, profile = createProfile()) {
  return startRun({ profile, seed, runId: 'plan-' + seed });
}

function pick(state) {
  state.xp = state.nextDraftXp;
  assert.ok(updateDrafts(state).ok);
  return state;
}

function roundtrip(state) {
  const store = memory();
  const before = structuredClone(state);
  const payload = exportSave(state.profileSnapshot, exportRun(state));
  const imported = importSave(payload, store);
  assert.ok(imported.ok, imported.reason);
  assert.deepEqual(state, before);
  const loaded = loadRun(store);
  assert.ok(loaded);
  assert.equal(loaded.rng, state.rng);
  return loaded;
}

test('old V14 save reads a legal choice by ID and restores canonical labels, values and skill metadata', () => {
  const state = pick(fresh());
  const original = structuredClone(state.draft.options);
  const old = exportRun(state);
  delete old.profileSnapshot.blueprints;
  delete old.profileSnapshot.doctrines;
  old.draft.options = original.map((card) => ({ id: card.id, effects: { gunDmgPct: 99 }, name: { en: 'custom' } }));
  const loaded = roundtrip(old);
  assert.deepEqual(loaded.draft.options, original);
  assert.deepEqual(loaded.profileSnapshot.blueprints, createBlueprints());
  assert.ok(chooseDraft(loaded, 0).ok);
});

test('unoffered, gated, capped and duplicate cards and unpaid queue entries cannot replace a good local save', () => {
  const store = memory();
  const state = pick(fresh());
  const payload = exportSave(state.profileSnapshot, exportRun(state));
  assert.ok(importSave(payload, store).ok);
  const bytes = [store.getItem(PROFILE_KEY), store.getItem(RUN_KEY)];
  const cases = [
    (s) => { s.draft.options = [{ id: 'fake' }, { id: 'fake' }, { id: 'fake' }]; },
    (s) => { s.draft.options[0] = s.draft.options[1]; },
    (s) => { s.draft.options.length = 1; },
    (s) => { s.draft.options[0].cardId = 'gun_split_4'; },
    (s) => { s.draft.options[0] = { id: 'gun_split_4' }; },
    (s) => { s.draft.options[0] = { id: 'gun_rapid_fire' }; },
    (s) => { s.draft.options[0] = { id: 'learn_drone' }; },
    (s) => { s.draft.options[0] = { id: 'skill_overclock' }; },
    (s) => { s.upgrades.gun_volley = 2; s.draft.options[0] = { id: 'gun_volley' }; },
    (s) => { s.upgrades.gun_split_4 = 1; },
    (s) => { s.upgrades.gun_dmg_amp = 9000; },
    (s) => { s.upgrades.gun_nonsense = 1; },
    (s) => { s.metaStats.skillLevels.gun = 26; s.draft.options[0] = { id: 'gun_pierce_bounce' }; },
    (s) => { s.metaStats.unlockedSkills.push('drone'); s.draft.options[0] = { id: 'learn_drone' }; },
    (s) => { s.rerollsLeft = 50; },
    (s) => { s.draftRerollsUsed = 1; s.rerollsLeft = 3; },
    (s) => { s.pendingDrafts = s.draft.queuedPicks = 64; },
    (s) => { s.pendingDrafts = s.draft.queuedPicks = 64; s.draftLevel = 65; s.level = 66; },
    (s) => { s.xp = 1e15; }, (s) => { s.systems.xpScale = 1e10; },
    (s) => { s.draft.queuedPicks = 4; },
    (s) => { s.openingDraftPending = 20; },
    (s) => { s.openingDraftPending = 1; s.metaStats.openingExtraDrafts = 1; },
    (s) => { s.draft.openingDrop = true; s.draft.openingRemaining = 1; },
    (s) => { s.pendingRoulettes = [{ id: 'roul0', wave: 1, rolls: 5 }]; },
    (s) => { s.phase = 'roulette'; s.draft = null; },
  ];
  for (const modify of cases) {
    const input = JSON.parse(payload);
    modify(input.run);
    assert.equal(importSave(JSON.stringify(input), store).ok, false, String(modify));
    assert.deepEqual([store.getItem(PROFILE_KEY), store.getItem(RUN_KEY)], bytes);
  }
});

test('a real three-gem opening can queue XP, reroll three times and resume at every pick without losing or duplicating any', () => {
  const p = createProfile();
  for (let i = 0; i < 3; ++i) {
    const gem = createGemItem(p, { rarity: 'supreme', affixId: 'opening_draft' });
    assert.ok(equipGem(p, gem.bucket, i, gem.id).ok);
  }
  let s = fresh(211, p);
  assert.equal(s.openingDraftPending, 3);
  s = roundtrip(s);
  s.paused = false;
  s.time = 0.25;
  assert.ok(updateDrafts(s).ok);
  assert.equal(s.draft.openingRemaining, 2);
  s.xp = draftXpCost(1) + draftXpCost(2) + draftXpCost(3);
  assert.equal(queuePendingDraftsIfOpen(s), 3);
  assert.equal(s.pendingDrafts, 5);
  for (let i = 0; i < 3; ++i) {
    s = roundtrip(s);
    assert.ok(rerollDraft(s).ok);
  }
  assert.equal(rerollDraft(s).ok, false);
  for (let n = 5; n >= 0; --n) {
    s = roundtrip(s);
    assert.equal(s.pendingDrafts, n);
    assert.equal(s.rerollsLeft, 0);
    assert.ok(chooseDraft(s, 0).ok);
  }
  assert.equal(s.phase, 'playing');
  assert.equal(Object.values(s.upgrades).reduce((a, b) => a + b, 0), 6);
});

test('each legal supply jackpot replays in order, including repeated stackable ranks and unlocked evolutions', () => {
  for (const rolls of [1, 3, 5]) {
    const s = fresh(81 + rolls);
    assert.ok(rollEliteRoulette(s, { rolls, wave: 5 }).ok);
    const restored = roundtrip(s);
    assert.deepEqual(restored.eliteRoulette, s.eliteRoulette);
    assert.ok(claimEliteRoulette(restored).ok);
    assert.equal(claimEliteRoulette(restored).ok, false);
    assert.equal(Object.values(restored.upgrades).reduce((a, b) => a + b, 0), rolls);
  }
  const s = fresh(101);
  s.eliteRoulette = {
    id: 'roul10', wave: 5, rolls: 5, resolved: false,
    awardedCards: ['gun_dmg_amp', 'gun_split_2', 'gun_split_4', 'gun_volley', 'gun_volley'],
  };
  s.eliteKills = 2;
  s.pendingRoulettes = [{ id: 'roul11', wave: 5, rolls: 3 }];
  const restored = roundtrip(s);
  assert.deepEqual(restored.eliteRoulette.awardedOptions.map((c) => c.currentRank), [0, 0, 0, 0, 1]);
  assert.ok(claimEliteRoulette(restored).ok);
  assert.equal(restored.upgrades.gun_split_4, 1);
  assert.equal(restored.upgrades.gun_volley, 2);
  assert.ok(updateDrafts(restored).ok);
  assert.equal(roundtrip(restored).eliteRoulette.rolls, 3);
});

test('malformed supplies reject wrong counts, reordered dependencies, unearned fallbacks and stale options', () => {
  const s = fresh();
  rollEliteRoulette(s, { rolls: 3, wave: 5 });
  s.eliteKills = 2;
  for (const change of [
    (r) => { r.rolls = 1; }, (r) => { r.rolls = 2; },
    (r) => { r.awardedCards[0] = 'bad'; },
    (r) => { r.awardedCards = ['gun_split_4', 'gun_split_2', 'gun_dmg_amp']; delete r.awardedOptions; },
    (r) => { r.awardedCards = ['gun_overclock', 'gun_overclock', 'gun_overclock']; delete r.awardedOptions; },
    (r) => { r.awardedCards = Array(3).fill('gun_volley'); delete r.awardedOptions; },
    (r) => { r.awardedCards = Array(3).fill('learn_dry_ice'); delete r.awardedOptions; },
    (r) => { r.awardedOptions[1].currentRank = 10; }, (r) => { r.resolved = true; },
    (r, q) => { q.pendingRoulettes.push({ id: r.id, wave: 5, rolls: 1 }); },
    (r, q) => { q.pendingRoulettes.push({ id: 'other', wave: 5, rolls: 100 }); },
  ]) {
    const candidate = exportRun(s);
    change(candidate.eliteRoulette, candidate);
    assert.equal(validateRun(candidate).ok, false, String(change));
  }
});

test('endless fallback offers only legal repeatable cards and preserves levels above 200', () => {
  const s = fresh(517);
  s.endless = true;
  s.level = 235;
  s.draftLevel = 234;
  for (let n = 0; n < 250; ++n) {
    const card = getEligibleCards(s)[0];
    if (!card) break;
    assert.ok(applyDraftCard(s, card.id).ok);
  }
  assert.equal(getRoulettePool(s).length, 0);
  s.upgrades.gun_overclock = 110;
  s.phase = 'draft';
  s.draft = { level: 235, options: generateDraft(s) };
  assert.deepEqual(s.draft.options.map((o) => o.id), ['gun_overclock', 'skill_overclock']);
  const next = roundtrip(s);
  assert.equal(next.level, 235);
  assert.ok(chooseDraft(next, 0).ok);
  assert.equal(next.upgrades.gun_overclock, 111);
  assert.ok(rollEliteRoulette(next, { wave: 60, rolls: 5 }).ok);
  const after = roundtrip(next);
  assert.ok(claimEliteRoulette(after).ok);
  assert.equal(after.upgrades.gun_overclock, 114);
});

test('blueprint mastery is distinct from blueprint material and awarded once at first clear even through reload', () => {
  const p = createProfile();
  const state = fresh(741, p);
  for (const id of ['gun_dmg_amp', 'gun_split_2', 'gun_split_4']) assert.ok(applyDraftCard(state, id).ok);
  state.phase = 'victory';
  const paid = settleRun(p, state);
  assert.equal(typeof paid.blueprints, 'number');
  assert.ok(paid.masteredCards.includes('gun_split_4'));
  assert.equal(p.blueprints.mastered.gun_split_4, 1);
  const before = structuredClone(p);
  const loaded = roundtrip(state);
  assert.deepEqual(settleRun(p, loaded).masteredCards, paid.masteredCards);
  assert.deepEqual(p, before);
  const retry = fresh(742, p);
  retry.upgrades = { ...state.upgrades };
  retry.phase = 'victory';
  assert.deepEqual(settleRun(p, retry).masteredCards, []);
  for (const entry of [PLAN_CARDS[0].id, 'unknown_card', 'gun_dmg_amp']) {
    const bad = structuredClone(p);
    bad.blueprints.mastered[entry] = p.campaign.highestCleared + 1;
    assert.equal(validateProfile(bad).ok, false);
  }
});
