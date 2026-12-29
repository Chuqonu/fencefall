// Synthetic two-star income up to each boundary. All sampled clears, retries,
// challenge rewards and Endless transitions after that point use the engine.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { advance, enterEndless, exportRun, prepare } from '../src/engine.js';
import { highestUnlockedStage, isStageUnlocked, TOTAL_STAGES } from '../src/data/expeditions.js';
import { isFrontierTrialUnlocked } from '../src/data/frontier.js';
import { getFrontierObjective, getTrialFeats, getTrialRecord } from '../src/systems/frontier.js';
import { settleRun } from '../src/systems/progression.js';
import { exportSave, importSave, validateProfile, validateRun } from '../src/storage.js';
import { buildJourney } from './doctrines-profile.mjs';
import { simulateFrontier } from './frontier-sim.mjs';

function roundTrip(profile, state) {
  const map = new Map();
  const storage = {
    getItem: k => map.get(k) ?? null,
    setItem: (k, data) => map.set(k, data),
    removeItem: k => map.delete(k),
  };
  const text = exportSave(profile, exportRun(state));
  const restored = importSave(text, storage);
  assert.ok(restored.ok, restored.reason);
  assert.equal(restored.run.phase, state.phase);
  assert.deepEqual(restored.profile.currencies, profile.currencies);
  assert.deepEqual(restored.profile.campaign.frontierFeats, profile.campaign.frontierFeats);
  const before = JSON.stringify(restored.profile);
  settleRun(restored.profile, restored.run);
  assert.equal(JSON.stringify(restored.profile), before, 'replayed saved settlement mutated profile');
  return { ...restored, bytes: Buffer.byteLength(text, 'utf8') };
}

function endless(run) {
  const s = prepare(run);
  assert.ok(enterEndless(s).ok);
  assert.equal(s.trial, false);
  assert.equal(s.systems.frontier, undefined);
  assert.equal(getTrialFeats(s), null);
  assert.equal(getFrontierObjective(s), null);
  assert.equal(enterEndless(s).ok, false);
  for (let i = 0; i < 30 && s.wave.current === 20; ++i) advance(s, .1);
  assert.equal(s.wave.current, 21);
  assert.equal(s.wave.total, 21);
  const checked = validateRun(exportRun(s));
  assert.ok(checked.ok, checked.reason);
  return checked.value.wave.current;
}

const args = Object.fromEntries(process.argv.slice(2).map(t => t.replace(/^--/, '').split('=')));
const stages = args.stages
  ? args.stages.split(',').map(Number)
  : Array.from({ length: (TOTAL_STAGES - 200) / 10 + 1 }, (_, i) => 200 + i * 10);
const seed = Number(args.seed || 11);
const rows = [];
for (const boundary of stages) {
  assert.ok(Number.isInteger(boundary) && boundary >= 200 && boundary <= TOTAL_STAGES && boundary % 10 === 0);
  let profile = buildJourney({ seed, through: boundary - 1, stars: 2 });
  assert.equal(highestUnlockedStage(profile), boundary);
  assert.equal(isFrontierTrialUnlocked(profile, boundary), false);
  const play = (stage, context, trial = false) => {
    assert.ok(isStageUnlocked(profile, stage));
    if (trial) assert.ok(isFrontierTrialUnlocked(profile, stage));
    const prior = profile.campaign.frontierTrials?.includes(stage);
    const before = profile.campaign.highestCleared;
    const result = {};
    const row = simulateFrontier({
      stage, seed, profile, trial, mode: trial ? 'selective' : 'react', picks: 'hint', speed: 3,
      saveEvery: 25, source: 'bridge-' + boundary + '-' + context,
      onSettled: (p, state, reward) => {
        assert.equal(state.phase, 'victory', context + ' stage ' + stage);
        const imported = roundTrip(p, state);
        assert.equal(!!reward.firstClearBonus, before < stage);
        if (trial) {
          assert.equal(reward.trial.isNew, !prior);
          assert.equal(getTrialRecord(p, stage)[0].earned, true);
          if (prior) assert.equal(reward.trial.gemId, null);
        }
        profile = imported.profile;
        result.bytes = imported.bytes;
        result.endless = endless(imported.run);
        result.firstClear = !!reward.firstClearBonus;
        result.firstTrial = reward.trial?.isNew;
        result.next = highestUnlockedStage(profile);
        result.newFeats = reward.trial?.newFeats;
        result.damage = state.stats.damage;
      },
    });
    rows.push({ boundary, context, stage, seed, atk: row.atk, hp: row.maxHp, kills: row.kills, stars: row.stars,
      time: row.time, coins: row.coins, solvent: row.solvent, medal: row.medal, ...result });
    console.log(stage, context, row.time, 's', result.next, 'available', result.endless, 'endless', result.bytes, 'bytes');
  };
  play(boundary, 'clear');
  assert.equal(profile.campaign.selectedStage, Math.min(TOTAL_STAGES, boundary + 1));
  assert.equal(profile.campaign.highestCleared, boundary);
  if (boundary > 200) {
    play(boundary, 'trial', true);
    play(boundary, 'repeat', true);
    assert.equal(profile.campaign.frontierTrials.filter(n => n === boundary).length, 1);
  }
  if (boundary < TOTAL_STAGES) play(boundary + 1, 'next');
  assert.ok(validateProfile(profile).ok);
}
const out = resolve(args.out || 'artifacts/frontier-bridge.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ seed, rows }, null, 2) + '\n');
