// Generate synthetic, in-progress V14 saves using the archived, unmodified
// engine (2b9c6a53a2f708b5c216102a41c239659d1ed0ed), then load each in this build.
// No browser storage, accounts, network or player data are used.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { importSave, exportSave, loadRun, loadProfile, validateRun } from '../src/storage.js';
import { compactTransferProfile } from '../src/account.js';
import {
  chooseDraft, claimEliteRoulette, prepare, step, exportRun,
} from '../src/engine.js';

const args = Object.fromEntries(process.argv.slice(2).map((s) => s.replace(/^--/, '').split('=')));
const original = resolve(args.original || '../scratch/original');
const out = resolve(args.out || '../scratch/progression/legacy-import');
mkdirSync(out, { recursive: true });
const old = (file) => import(pathToFileURL(resolve(original, 'src', file + '.js')).href);
const [engine, rewards, storage, shared] = await Promise.all(
  ['engine', 'systems/progression', 'storage', 'shared'].map(old));
assert.equal(shared.TOTAL_STAGES, 200);
assert.equal(shared.CONTRACT_VERSION, 4);

function memory() {
  const entries = new Map();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
}

function fixture({ stage, gun, opening }) {
  const p = engine.createProfile('zh', { nowMs: 1700000000000 });
  assert.equal(p.doctrines, undefined);
  if (stage === 1) return p;
  // These are intentionally prepared high-level profiles, not income models.
  p.campaign.highestCleared = stage - 1;
  p.campaign.selectedStage = stage;
  p.settings.expedition = 'stage_' + stage;
  for (let n = 1; n < stage; n++) {
    p.campaign.firstCleared['stage_' + n] = true;
    p.campaign.stars['stage_' + n] = 2;
  }
  rewards.addCommanderExp(p, 1e9);
  p.currency = 1e9;
  for (const key of shared.CURRENCIES) p.currencies[key] = 1e9;
  for (const slot of shared.GEAR_SLOTS) {
    const part = rewards.createGearItem(p, { slot, rarity: 'supreme' });
    assert.ok(rewards.equipGearItem(p, part.id).ok);
    for (let i = 0; i < Math.min(150, stage); i++) assert.ok(rewards.reinforceGearSlot(p, slot).ok);
  }
  for (let i = 1; i < Math.min(120, stage); i++) assert.ok(rewards.upgradeBastion(p).ok);
  for (const skill of shared.SKILL_IDS) {
    for (let n = 1; n < gun; n++) assert.ok(rewards.upgradeSkill(p, skill).ok);
  }
  for (let i = 0; i < opening; ++i) {
    const gem = rewards.createGemItem(p, { rarity: 'supreme', affixId: 'opening_draft' });
    assert.ok(rewards.equipGem(p, gem.bucket, i, gem.id).ok);
  }
  assert.equal(p.skills.gun, gun);
  return p;
}

const rows = [];
const labels = new Set();
function inspect(s, p, label, row, choose) {
  const raw = storage.exportSave(p, engine.exportRun(s));
  const store = memory();
  const result = importSave(raw, store);
  assert.ok(result.ok, [label, row.stage, row.seed, s.phase, s.time, result.reason].join(' '));
  const run = loadRun(store);
  const profile = loadProfile(store);
  assert.deepEqual(profile.skills, p.skills);
  assert.deepEqual(profile.gems, p.gems);
  assert.deepEqual(profile.currencies, p.currencies);
  assert.deepEqual(profile.campaign.stars, p.campaign.stars);
  assert.equal(profile.doctrines.active, null);
  assert.deepEqual(profile.blueprints.mastered, {});
  assert.deepEqual(run.upgrades, s.upgrades);
  assert.deepEqual(run.learnedSkills, s.learnedSkills);
  assert.equal(run.gun.element, s.gun.element);
  assert.equal(run.rng, s.rng);
  assert.equal(run.pendingDrafts, s.pendingDrafts);
  assert.equal(run.openingDraftPending, s.openingDraftPending);
  assert.equal(run.paused, true);
  assert.ok(importSave(exportSave(profile, run), memory()).ok);
  if (!labels.has(label)) {
    labels.add(label);
    writeFileSync(resolve(out, label + '.json'), raw);
  }
  row.snapshots++;
  if (choose !== undefined) {
    assert.deepEqual(run.draft.options.map((c) => c.id), s.draft.options.map((c) => c.id));
    assert.ok(chooseDraft(run, choose).ok);
    assert.ok(engine.chooseDraft(s, choose).ok);
    row.drafts++;
  } else if (s.eliteRoulette) {
    assert.ok(claimEliteRoulette(run).ok);
    assert.ok(engine.claimEliteRoulette(s).ok);
    row.supplies++;
  }
  assert.deepEqual(run.upgrades, s.upgrades);
  assert.deepEqual(run.learnedSkills, s.learnedSkills);
  if (run.phase === 'playing' && !run.eliteRoulette) {
    prepare(run);
    run.paused = false;
    const tick = run.tick;
    step(run);
    assert.ok(run.tick > tick || run.phase !== 'playing');
    assert.ok(validateRun(exportRun(run)).ok);
    row.resumes++;
  }
}

for (const config of [
  { stage: 1, gun: 1, opening: 0, seed: 11 },
  { stage: 23, gun: 8, opening: 0, seed: 22942 },
  { stage: 100, gun: 14, opening: 1, seed: 42 },
  { stage: 200, gun: 26, opening: 3, seed: 73 },
  { stage: 200, gun: 26, opening: 3, seed: 1 },
  { stage: 200, gun: 30, opening: 3, seed: 104 },
]) {
  const { stage, gun, opening, seed } = config;
  const p = fixture(config);
  const s = engine.startRun({ profile: p, stage, seed, runId: 'original-' + stage + '-' + seed });
  const row = { ...config, snapshots: 0, drafts: 0, supplies: 0, resumes: 0, rerolls: 0, bypassed: [] };
  const label = 'stage' + stage + '-gun' + gun + '-seed' + seed + '-';
  assert.equal(s.openingDraftPending, opening);
  inspect(s, p, label + 'opening', row);
  while (s.phase === 'playing' || s.phase === 'draft') {
    if (s.time >= 360) break;
    if (s.eliteRoulette) {
      inspect(s, p, label + 'supply' + s.eliteRoulette.rolls, row);
      continue;
    }
    if (s.phase === 'draft') {
      const special = ['gun_pierce_bounce', 'gun_fire_bullet', 'gun_cryo_bullet', 'gun_electro_bullet'];
      const find = () => s.draft.options.findIndex((c) => special.includes(c.id)
        && (c.requiresSkills.some((id) => !s.learnedSkills.includes(id))
          || c.requiresCards.some((id) => !s.upgrades[id])));
      if (s.rerollsLeft && !row.bypassed.length && find() < 0) {
        assert.ok(engine.rerollDraft(s).ok);
        row.rerolls++;
      }
      let choice = find();
      let name = s.draft.openingDrop ? 'gem' : s.pendingDrafts > 0 ? 'multi' : 'draft';
      if (choice >= 0) {
        const id = s.draft.options[choice].id;
        row.bypassed.push(id);
        name = 'waiver-' + id;
      } else {
        const priorities = ['gun_volley', 'gun_burst', 'learn_thermobaric', 'learn_electro_pierce', 'learn_dry_ice'];
        choice = s.draft.options.findIndex((c) => priorities.includes(c.id));
      }
      inspect(s, p, label + name, row, Math.max(0, choice));
      continue;
    }
    if (s.overdrive.charge >= s.overdrive.maxCharge) engine.triggerOverdrive(s);
    engine.step(s);
    if (s.phase === 'playing' && !s.eliteRoulette && s.tick % 600 === 0) inspect(s, p, label + 'live', row);
    if (s.events.length > 150) engine.takeEvents(s);
  }
  row.result = s.phase;
  row.time = +s.time.toFixed(1);
  if (s.phase === 'victory' || s.phase === 'defeat') {
    rewards.settleRun(p, s);
    inspect(s, p, label + 'debrief', row);
  }
  rows.push(row);
  writeFileSync(resolve(out, 'summary.json'), JSON.stringify(rows, null, 2));
  console.log(row);
}
assert.ok(rows.some((r) => r.gun === 14 && r.bypassed.length));
assert.ok(rows.some((r) => r.gun >= 26 && r.bypassed.includes('gun_pierce_bounce')));

// The reverse check deliberately stays inside the original 200-stage range.
// Even the space-saving transfer must be a real V14 inventory to old readers.
const full = engine.createProfile('zh', { nowMs: 1700000000000 });
full.campaign.highestCleared = full.campaign.selectedStage = 200;
full.settings.expedition = 'stage_200';
while (full.gear.bag.length < 512) rewards.createGearItem(full, { rarity: 'supreme' });
while (full.gems.bag.length < 1024) rewards.createGemItem(full, { rarity: 'supreme' });
for (const g of [...full.gear.bag, ...full.gems.bag]) g.locked = true;
for (let i = 0; i < 2000; ++i) {
  full.settledRuns.push('run-1700000000000-00000000-0000-4000-b000-' + String(i).padStart(12, '0'));
}
const packed = compactTransferProfile(full);
const checkedByV14 = storage.validateProfile(packed);
assert.ok(checkedByV14.ok, checkedByV14.reason);
assert.deepEqual(checkedByV14.value.gear, full.gear);
assert.deepEqual(checkedByV14.value.gems, full.gems);
assert.ok(checkedByV14.value.settledRuns.length >= 120);
const check = {
  stage: full.campaign.highestCleared, bytes: Buffer.byteLength(JSON.stringify(packed)),
  retainedPaidIds: checkedByV14.value.settledRuns.length, originalPaidIds: full.settledRuns.length,
  equalGear: full.gear.bag.length, equalGems: full.gems.bag.length,
};
writeFileSync(resolve(out, 'original-inventory-check.json'), JSON.stringify(check, null, 2));
console.log(check);

// Original v4 readers keep unknown root fields, but the original token
// writer deliberately removed recent paid IDs. A token with neither the
// ID nor its receipt cannot reconstruct that information on its own.
const archive = Array.from({length: 6192}, (_, i) => 'archive-' + i);
const extended = { ...full, settledArchive: archive };
const oldRoundTrip = storage.importSave(storage.exportSave(extended, null), memory());
assert.ok(oldRoundTrip.ok);
assert.deepEqual(oldRoundTrip.profile.settledArchive, archive);
assert.deepEqual(oldRoundTrip.profile.settledRuns, full.settledRuns);
assert.deepEqual(oldRoundTrip.profile.gear, full.gear);
assert.deepEqual(oldRoundTrip.profile.gems, full.gems);
const oldAccount = await old('account');
const small = engine.createProfile('zh', {nowMs: 1700000000000});
small.settledRuns = ['old-id'];
small.settlementLedger = { 'old-id': { runId: 'old-id', currency: 18, result: 'victory' } };
const oldToken = oldAccount.decodeSyncToken(oldAccount.encodeSyncToken(null, small));
assert.ok(oldToken.ok);
assert.deepEqual(oldToken.profile.settledRuns, []);
assert.deepEqual(oldToken.profile.settlementLedger, {});
const compatibility = {
  originalReaderPaidIds: archive.length + oldRoundTrip.profile.settledRuns.length,
  originalTokenPaidIds: oldToken.profile.settledRuns.length,
  originalTokenReceipts: Object.keys(oldToken.profile.settlementLedger).length,
};
writeFileSync(resolve(out, 'archive.json'), JSON.stringify(compatibility, null, 2));
console.log(compatibility);
