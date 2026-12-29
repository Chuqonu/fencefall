// Earn early access to each four-piece resonance using the archived
// three-route collection. No campaign results or balances are fabricated.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setManualAim, triggerOverdrive } from '../src/engine.js';
import { getTrialFeats } from '../src/systems/frontier.js';
import { configureDoctrine, DOCTRINE_IDS } from '../src/systems/doctrines.js';
import { PLAN_CARDS, setBlueprint } from '../src/systems/blueprints.js';
import { getFrontierTrial } from '../src/data/frontier.js';
import {
  autoEquipBestGear, autoFillGemPage, previewDoctrineLoadout, saveDoctrineLoadout,
  applyDoctrineLoadout, getImprintView, previewImprint, applyImprint, restoreImprint,
} from '../src/systems/progression.js';
import { exportSave, importSave } from '../src/storage.js';
import { fight } from './doctrines-sim.mjs';

const opts = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
const source = resolve(opts.start || '../scratch/progression/collection/save.json');
const out = resolve(opts.out || '../scratch/progression/imprint/earned');
const offset = Number(opts.seed || 11);
const attempts = Number(opts.attempts || 5);
assert.ok(Number.isInteger(attempts) && attempts > 0 && attempts <= 20);
mkdirSync(out, { recursive: true });
const memory = new Map();
const store = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value),
  removeItem: (key) => memory.delete(key),
};
const imported = importSave(readFileSync(source, 'utf8'), store);
assert.ok(imported.ok);
let profile = imported.profile;
assert.ok(profile.campaign.highestCleared >= 260);
const rows = [];
const goals = ['gun_pierce_bounce', 'combo_energy_amp', 'combo_drone_blade'];

function checkpoint(name) {
  const raw = exportSave(profile, null);
  const parsed = importSave(raw, store);
  assert.ok(parsed.ok);
  for (const k of ['campaign', 'gear', 'gems', 'currencies', 'blueprints', 'doctrines']) {
    assert.deepEqual(parsed.profile[k], profile[k]);
  }
  profile = parsed.profile;
  writeFileSync(resolve(out, name + '.json'), raw);
  writeFileSync(resolve(out, 'fights.json'), JSON.stringify({ rows, feats: profile.campaign.frontierFeats }));
}

function select(id) {
  const expected = previewDoctrineLoadout(profile, { id });
  assert.ok(expected.ok && expected.hasSaved);
  if (!expected.applied) assert.ok(applyDoctrineLoadout(profile, { id, expected }).ok);
}

for (const [page, id] of DOCTRINE_IDS.entries()) {
  const picks = [[0, 0, 0, 0], [1, 1, 1, 1], [1, 0, 1, 0]][page];
  assert.ok(configureDoctrine(profile, { id, page, picks }).ok);
  assert.ok(PLAN_CARDS.some((card) => card.id === goals[page]));
  assert.ok(setBlueprint(profile, { id: goals[page] }).ok);
  autoFillGemPage(profile);
  autoEquipBestGear(profile);
  const expected = previewDoctrineLoadout(profile, { id });
  if (expected.changesSaved) assert.ok(saveDoctrineLoadout(profile, { id, expected }).ok);
}
checkpoint('starter');

// Sample a visible priority marker four times per second. Respond to a
// pending warning with Overdrive after an additional 0.4 seconds.
function controlFor(stage, attempt) {
  let since = null;
  return (state) => {
    if (state.tick % 15) return;
    const f = state.systems?.frontier;
    if (!f) return;
    const target = state.enemies.find((e) => e.frontierPriority && e.y >= 0 && !e.dead && !e.burrowed);
    setManualAim(state, Boolean(target), target?.x, target?.y);
    const ready = state.overdrive.activeTimer <= 0 && state.overdrive.charge >= state.overdrive.maxCharge;
    const valve = f.bossAction?.kind === 'valve' && f.bossAction.result === 'active';
    const cue = f.echoAt || f.tideAt || f.flank || f.salvo || valve || f.heat > 76;
    if (!ready || !cue || (stage === 220 && attempt % 2 === 0 && f.tideAt - state.time > 2.2)) {
      since = null;
      return;
    }
    since ??= state.time;
    if (state.time - since >= 0.4) {
      assert.ok(triggerOverdrive(state).ok);
      since = null;
    }
  };
}

const unavailable = [];
for (const gate of getImprintView(profile).patterns) {
  const stage = gate.trial;
  assert.ok(profile.campaign.frontierTrials.includes(stage));
  const hasCounter = () => Boolean(profile.campaign.frontierFeats[stage] & 1);
  for (let n = 0; n < attempts && !hasCounter(); ++n) {
    const id = n % 2 ? (stage === 210 ? 'arc' : 'breach') : getFrontierTrial(stage).doctrine;
    select(id);
    let feats;
    const row = fight(profile, stage, (offset + stage * 997 + n * 1000003) >>> 0, n % 2 ? id : 'balanced', {
      runId: ['counter', offset, stage, n].join('-'),
      trial: true, check: true, overdrive: false, focus: n > 1, abandonAt: 360,
      control: controlFor(stage, n),
      observeTick(state) { if (state.phase === 'victory') feats = getTrialFeats(state); },
    });
    assert.ok(!row.trial.isNew && !row.trial.gemId);
    assert.equal(row.trial.feats, profile.campaign.frontierFeats[stage] ?? 0);
    assert.equal(hasCounter(), Boolean(feats?.find((feat) => feat.bit === 1)?.achieved));
    rows.push({ ...row, feats });
    console.log(stage, id, n + 1, row.result, row.trial.newFeats, row.trial.feats);
  }
  if (!hasCounter()) unavailable.push(stage);
  checkpoint('counterplay');
}

function imprint(setId, itemIds) {
  const expected = previewImprint(profile, { setId, itemIds });
  assert.ok(expected.ok, expected.reason);
  const change = applyImprint(profile, { itemIds, setId, expected });
  assert.ok(change.ok, change.reason);
  return change;
}

select('guard');
const prior = structuredClone(profile);
const layouts = [
  ['breach', ['vanguard_ballistics', 'vanguard_ballistics', 'tempest_recon']],
  ['arc', ['pyroclast_ordnance', 'cryo_containment', 'tesla_grid']],
  ['guard', ['aegis_bastion', 'aegis_bastion', 'vanguard_ballistics']],
];
for (const [id, sets] of layouts) {
  const parts = Object.values(profile.doctrines.routes[id].gear);
  for (const setId of new Set(sets)) {
    const slots = sets.flatMap((set, i) => set === setId ? parts.slice(i * 2, i * 2 + 2) : []);
    imprint(setId, slots);
  }
  checkpoint(id === 'guard' ? 'full' : id);
}
const view = getImprintView(profile);
assert.equal(view.used, 18);
const full = structuredClone(profile);
const cleared = imprint(null, view.parts.map((part) => part.itemId));
assert.deepEqual(profile, prior);
assert.ok(restoreImprint(profile, cleared).ok);
assert.deepEqual(profile, full);
console.log('Active', view.patterns.filter((p) => p.active2).map((p) => [p.id, p.count]));
console.log('Trials', rows.length, 'missing', unavailable, 'checks', rows.reduce((sum, row) => sum + row.checks, 0));
if (unavailable.length) process.exitCode = 1;
