// Continue the independently earned three-route save. Pay ordinary focus
// rerolls, respond to incoming tides, and collect the six optional trials.
// Nothing in this file awards a victory, fills a card slot or sets a medal.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TOTAL_STAGES } from '../src/shared.js';
import { getStageSpec } from '../src/data/expeditions.js';
import { getFrontierTrial } from '../src/data/frontier.js';
import { validateProfile, importSave, exportSave } from '../src/storage.js';
import { encodeSyncToken, decodeSyncToken } from '../src/account.js';
import { PLAN_CARDS, planInLobby, setBlueprint } from '../src/systems/blueprints.js';
import { configureDoctrine, DOCTRINE_IDS } from '../src/systems/doctrines.js';
import {
  autoEquipBestGear, autoFillGemPage, computeMetaStats, getTrialRewardPreview,
} from '../src/systems/progression.js';
import { fight } from './doctrines-sim.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((v) => v.replace(/^--/, '').split('=')));
const incoming = resolve(args.start || '../scratch/progression/replay/save.json');
const out = resolve(args.out || '../scratch/progression/collection');
const seed = Number(args.seed || 42);
const attempts = Number(args.attempts || 6);
assert.ok(Number.isInteger(seed));
assert.ok(Number.isInteger(attempts) && attempts > 0 && attempts <= 20);
mkdirSync(out, { recursive: true });

const memory = new Map();
const storage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value),
  removeItem: (key) => memory.delete(key),
};
const first = importSave(readFileSync(incoming, 'utf8'), storage);
assert.ok(first.ok);
let profile = first.profile;
assert.equal(profile.campaign.highestCleared, TOTAL_STAGES);
const rows = [];
const unresolved = [];

function summary() {
  return {
    battles: rows.length, checks: rows.reduce((n, row) => n + row.checks, 0),
    focused: rows.reduce((n, row) => n + (row.focused || 0), 0),
    seconds: Math.round(rows.reduce((n, row) => n + row.duration, 0)),
    defeats: rows.filter((row) => row.result === 'defeat').length,
    frontier: profile.campaign.frontierMedals.length, trials: profile.campaign.frontierTrials.length,
    cards: Object.keys(profile.blueprints.mastered).length, totalCards: PLAN_CARDS.length,
  };
}

const initial = summary();
function checkpoint() {
  const raw = exportSave(profile, null);
  const copy = importSave(raw, storage);
  const transfer = decodeSyncToken(encodeSyncToken(null, profile));
  assert.ok(copy.ok && transfer.ok);
  const compact = validateProfile(transfer.profile);
  assert.ok(compact.ok);
  for (const p of [copy.profile, compact.value]) {
    for (const key of ['campaign', 'doctrines', 'blueprints', 'gear', 'gems', 'currencies']) {
      assert.deepEqual(p[key], profile[key]);
    }
  }
  profile = copy.profile;
  writeFileSync(resolve(out, 'save.json'), raw);
  writeFileSync(resolve(out, 'results.json'), JSON.stringify({ initial, final: summary(), unresolved, rows }));
}

function battle(stage, id, { trial = false, target = null } = {}) {
  const page = DOCTRINE_IDS.indexOf(id);
  assert.ok(configureDoctrine(profile, { id, page }).ok);
  autoEquipBestGear(profile);
  autoFillGemPage(profile);
  assert.ok(setBlueprint(profile, { id: target }).ok);
  const path = target && planInLobby(computeMetaStats(profile), target);
  if (path?.blocked) throw Error('Blocked ' + target + ': ' + JSON.stringify(path.blocked));
  const before = trial && getTrialRewardPreview(profile, stage);
  const key = (seed + 10000019 * (rows.length + 1) + 997 * stage) >>> 0;
  const row = fight(profile, stage, key, id, {
    trial, check: true, focus: Boolean(target), tides: true, abandonAt: 360,
  });
  if (target) {
    row.target = target;
    assert.ok(row.focused <= 3);
    assert.equal(row.focused, row.rerolls || 0);
  }
  assert.ok(!row.medal, 'Repeated specializations should not award another medal');
  if (trial) {
    assert.equal(row.trial.isNew, !before.claimed && row.result === 'victory');
    if (row.trial.isNew) {
      assert.equal(row.trial.affixId, before.affixId);
      if (before.full) assert.equal(row.trial.convertedCoins, before.convertedCoins);
      else assert.equal(profile.gems.bag.find((item) => item.id === row.trial.gemId)?.rarity, 'supreme');
    } else {
      assert.equal(row.trial.gemId, null);
      assert.equal(row.trial.affixId, null);
    }
  }
  assert.ok(validateProfile(profile).ok);
  rows.push(row);
  console.log(stage, id, target || (trial ? 'trial' : 'objective'), row.result, row.frontier || row.trial?.isNew || row.mastered);
  return row;
}

for (let stage = 201; stage <= TOTAL_STAGES; ++stage) {
  const id = getStageSpec(stage).frontier.doctrine;
  const achieved = () => profile.campaign.frontierMedals.includes(stage);
  for (let i = 0; i < attempts && !achieved(); i++) battle(stage, id);
  if (!achieved()) unresolved.push({ stage, goal: 'frontier' });
}
checkpoint();

for (let stage = 201; stage <= TOTAL_STAGES; ++stage) {
  if (!getFrontierTrial(stage)) continue;
  const id = getStageSpec(stage).frontier.doctrine;
  const earned = () => profile.campaign.frontierTrials.includes(stage);
  for (let i = 0; i < attempts && !earned(); i++) battle(stage, id, { trial: true });
  if (!earned()) unresolved.push({ stage, goal: 'trial' });
  else {
    checkpoint();
    let repeated = false;
    for (let i = 0; i < attempts && !repeated; i++) {
      const row = battle(stage, id, { trial: true });
      if (row.result === 'victory') repeated = true;
    }
    if (!repeated) unresolved.push({ stage, goal: 'repeat' });
  }
}
checkpoint();

for (const [index, card] of PLAN_CARDS.entries()) {
  const achieved = () => Boolean(profile.blueprints.mastered[card.id]);
  for (let i = 0; i < attempts && !achieved(); ++i) {
    const stage = 201 + (index + i) % 10;
    const id = card.skillId === 'gun' ? 'breach' : 'arc';
    battle(stage, id, { target: card.id });
  }
  if (!achieved()) unresolved.push({ id: card.id, goal: 'card' });
}
checkpoint();
console.log({ initial, final: summary(), unresolved });
if (unresolved.length) process.exitCode = 1;
