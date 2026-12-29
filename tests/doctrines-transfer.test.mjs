// All clients below use in-memory fixtures. No browser storage, services,
// credentials, device data or installed user accounts participate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun } from '../src/engine.js';
import { GEAR_SLOTS, STAGES_PER_CHAPTER, TOTAL_STAGES } from '../src/shared.js';
import {
  createGearItem, createGemItem, settleRun, GEAR_BAG_LIMIT, GEM_BAG_LIMIT, claimIdlePatrol,
  equipGearItem, saveDoctrineLoadout, previewDoctrineLoadout, previewImprint, applyImprint,
} from '../src/systems/progression.js';
import { getFrontierTrial } from '../src/data/frontier.js';
import { PLAN_CARDS } from '../src/systems/blueprints.js';
import { validateProfile, exportSave, importSave, STORAGE_LIMITS } from '../src/storage.js';
import { buildSyncUrl, compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';
import { syncWithWorker, pushAccountToGist } from '../src/cloud-sync.js';

function memory() {
  const values = new Map();
  return { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: (k) => values.delete(k) };
}

function history() {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.campaign.highestCleared = p.campaign.selectedStage = TOTAL_STAGES;
  p.settings.expedition = 'stage_' + TOTAL_STAGES;
  for (let i = 1; i <= TOTAL_STAGES; ++i) {
    p.campaign.stars['stage_' + i] = 3;
    p.campaign.firstCleared['stage_' + i] = true;
    if (i > 200) p.campaign.frontierMedals.push(i);
    if (getFrontierTrial(i)) {
      p.campaign.frontierTrials.push(i);
      p.campaign.frontierFeats[i] = 3;
    }
    for (const route of Object.values(p.doctrines.routes)) route.stages.push(i);
    if (i % 5 === 0) p.campaign.claimedStageKeys[String(i)] = true;
  }
  for (let c = 0; c < TOTAL_STAGES / STAGES_PER_CHAPTER; ++c) {
    for (const n of [10, 20, 30]) p.campaign.claimedChapterChests[c + '_' + n] = true;
  }
  for (const card of PLAN_CARDS) p.blueprints.mastered[card.id] = TOTAL_STAGES;
  for (const id of Object.keys(p.doctrines.routes)) {
    for (const slot of GEAR_SLOTS) {
      const item = createGearItem(p, { slot, rarity: 'supreme' });
      assert.ok(equipGearItem(p, item.id).ok);
    }
    const expected = previewDoctrineLoadout(p, { id });
    assert.ok(saveDoctrineLoadout(p, { id, expected }).ok);
    const setId = { breach: 'vanguard_ballistics', arc: 'tesla_grid', guard: 'aegis_bastion' }[id];
    const itemIds = Object.values(p.gear.equipped);
    const mark = previewImprint(p, { itemIds, setId });
    assert.ok(applyImprint(p, { itemIds, setId, expected: mark }).ok);
  }
  assert.equal(p.gear.bag.filter((g) => g.imprint).length, 18);
  for (let i = 0; i < STORAGE_LIMITS.MAX_SETTLED; ++i) {
    const runId = 'run-1700000000000-00000000-0000-4000-b000-' + String(i).padStart(12, '0');
    p.settledRuns.push(runId);
    if (i >= STORAGE_LIMITS.MAX_SETTLED - 128) {
      p.settlementLedger[runId] = { runId, result: 'victory', coins: 1000, currency: 1000 };
    }
  }
  assert.ok(validateProfile(p).ok);
  return p;
}

async function simulatedClients(p) {
  const out = { worker: null, gist: null };
  const worker = await syncWithWorker({
    endpoint: 'https://fixture.invalid', token: 'ffcf1.synthetic-test.synthetic-test-only',
    code: 'SYNTHETIC', profile: p, mode: 'push', localUpdatedAt: 1700000000000,
    fetchImpl: async (_unused, init) => {
      if (init.method === 'PUT') {
        assert.ok(Buffer.byteLength(init.body) < 256 * 1024);
        out.worker = JSON.parse(init.body).profile;
      } else assert.equal(init.method, 'GET');
      return { ok: true, status: 200, json: async () => ({ ok: true, exists: false, rev: 0 }) };
    },
  });
  const gist = await pushAccountToGist({
    token: 'synthetic', gistId: 'fixture', code: 'SYNTHETIC', profile: p, updatedAt: 1700000000000,
    fetchImpl: async (_unused, init) => {
      assert.equal(init.method, 'PATCH');
      out.gist = JSON.parse(Object.values(JSON.parse(init.body).files)[0].content).profile;
      return { ok: true, status: 200, text: async () => '{"id":"fixture"}' };
    },
  });
  return { worker, gist, out };
}

function checkHistory(p, raw, full) {
  const checked = validateProfile(raw);
  assert.ok(checked.ok, checked.reason);
  const restored = checked.value;
  assert.deepEqual(restored.gear, p.gear);
  assert.deepEqual(restored.gems, p.gems);
  assert.deepEqual(restored.doctrines, p.doctrines);
  assert.deepEqual(restored.blueprints, p.blueprints);
  assert.deepEqual(restored.campaign, p.campaign);
  assert.deepEqual(restored.patrol, p.patrol);
  assert.deepEqual(restored.settlementLedger, {});
  const ids = restored.settledRuns;
  if (full) assert.equal(ids.length, 2000);
  else assert.ok(ids.length >= 120 && ids.length < 2000);
  assert.deepEqual(ids, p.settledRuns.slice(-ids.length));
  for (const runId of [ids[0], ids.at(-1)]) {
    const duplicate = startRun({ stage: TOTAL_STAGES, profile: restored, runId, seed: 11, trial: true });
    duplicate.phase = 'victory';
    const before = structuredClone(restored);
    const paid = settleRun(restored, duplicate);
    assert.equal(paid.coins, 0);
    assert.deepEqual(restored, before);
  }
}

test('a standard inventory keeps all 2,000 paid IDs through local export, offline tokens and both mocked transfer adapters', async () => {
  const p = history();
  const before = structuredClone(p);
  const local = importSave(exportSave(p, null), memory());
  assert.ok(local.ok);
  assert.deepEqual(local.profile.settlementLedger, p.settlementLedger);
  assert.deepEqual(local.profile.settledRuns, p.settledRuns);
  const token = decodeSyncToken(encodeSyncToken(null, p));
  assert.ok(token.ok);
  const { out, worker, gist } = await simulatedClients(p);
  assert.ok(worker.ok && gist.ok);
  for (const raw of [token.profile, out.worker, out.gist]) checkHistory(p, raw, true);
  assert.deepEqual(p, before);
});

test('a locked maximum inventory keeps all 2,000 IDs offline, trimming only oldest IDs to fit the 256 KiB wire format', async () => {
  const p = history();
  while (p.gear.bag.length < GEAR_BAG_LIMIT) createGearItem(p, { rarity: 'supreme' });
  while (p.gems.bag.length < GEM_BAG_LIMIT) createGemItem(p, { rarity: 'supreme' });
  for (const item of [...p.gear.bag, ...p.gems.bag]) item.locked = true;
  assert.ok(claimIdlePatrol(p, p.patrol.lastClaimMs + 7890123).ok);
  assert.equal(p.patrol.carry.cycleMs, 7890123);
  p.gear.bag[0].baseAtk += 88; // customized legacy base stats must survive
  const before = structuredClone(p);
  const packed = compactTransferProfile(p);
  const bytes = Buffer.byteLength(JSON.stringify(packed));
  assert.ok(bytes > 250 * 1024 && bytes <= 255 * 1024);
  assert.ok(packed.gear.bag.every((g) => g.id && g.slot && g.rarity && Array.isArray(g.subAffixes)));
  assert.ok(packed.gems.bag.every((g) => g.id && g.slot && g.rarity && g.affixId));
  const { out, worker, gist } = await simulatedClients(p);
  assert.ok(worker.ok && gist.ok);
  for (const raw of [packed, out.worker, out.gist]) checkHistory(p, raw, false);
  const offline = decodeSyncToken(encodeSyncToken(null, p));
  assert.ok(offline.ok);
  checkHistory(p, offline.profile, true);
  assert.deepEqual(p, before);
});

test('a profile beyond either UTF-8 budget is kept locally, with no clipped inventory or outbound writes', async () => {
  const p = history();
  // A legal extension may contain multibyte text. Character count alone
  // would still fit the transport budget, but encoded bytes would overflow.
  p.localNotes = Array.from({ length: 21 }, () => '墙'.repeat(7000));
  const before = structuredClone(p);
  const raw = exportSave(p, null);
  const local = importSave(raw, memory());
  assert.ok(local.ok);
  assert.deepEqual(local.profile.localNotes, p.localNotes);
  assert.equal(compactTransferProfile(p), null);
  assert.equal(encodeSyncToken(null, p), null);
  assert.deepEqual(buildSyncUrl('https://fixture.invalid/', null, p), { url: null, token: null, reason: 'too_large' });
  const { out, worker, gist } = await simulatedClients(p);
  assert.equal(worker.reason, 'cfTooLarge');
  assert.equal(gist.reason, 'too_large');
  assert.deepEqual(out, { worker: null, gist: null });
  assert.deepEqual(p, before);
});
