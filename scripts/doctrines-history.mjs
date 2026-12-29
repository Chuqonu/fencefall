// Measure local storage only, with a synthetic 5 MiB UTF-16 quota. No
// browser, external account, service, or real localStorage is accessed.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { startRun, exportRun } from '../src/engine.js';
import { createGearItem, createGemItem, GEAR_BAG_LIMIT, GEM_BAG_LIMIT } from '../src/systems/progression.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';
import {
  validateProfile, exportSave, importSave, saveProfile, saveRun, PROFILE_KEY, RUN_KEY,
} from '../src/storage.js';

const opt = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
const out = resolve(opt.out || '../scratch/progression/history');
const source = resolve(opt.start || '../scratch/progression/continuation/final/save.json');
const raw = JSON.parse(readFileSync(source, 'utf8'));
const samples = Number(opt.samples || 11);
const cap = 5 * 1024 * 1024;
assert.ok(Number.isInteger(samples) && samples >= 3 && samples <= 100);
mkdirSync(out, { recursive: true });

function memory(quota) {
  const rows = new Map();
  const bytes = () => [...rows.entries()].reduce((n, [k, v]) => n + 2 * (k.length + v.length), 0);
  return {
    getItem: (k) => rows.get(k) ?? null, removeItem: (k) => rows.delete(k), bytes,
    setItem(k, value) {
      const old = rows.get(k);
      rows.set(k, value);
      if (bytes() > quota) {
        if (old === undefined) rows.delete(k);
        else rows.set(k, old);
        throw Object.assign(Error('synthetic quota'), { name: 'QuotaExceededError' });
      }
    },
  };
}

function measure(fn) {
  const times = [];
  for (let i = 0; i < samples + 2; i++) {
    const t = performance.now();
    fn();
    if (i >= 2) times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  return { median: +times[Math.floor(samples / 2)].toFixed(2), p95: +times[Math.ceil(samples * .95) - 1].toFixed(2) };
}
function length(p) {
  return p ? p.settledRuns.length + (p.settledArchive?.length || 0) : null;
}

const results = [];
for (const [name, count, width, full] of [
  ['control', 2000, 54, false],
  ['archive', 8192, 54, false],
  ['full-bags', 8192, 54, true],
  ['long-ids', 8192, 96, true],
]) {
  const seed = structuredClone(raw.profile);
  // A V14 receipt is keyed by a valid object key (at most 64 chars).
  // Long IDs occur in the ID list only. Keep the latest 128 as ordinary
  // 54-character run IDs so we also stress a full ledger of real receipts.
  const ids = Array.from({ length: count }, (_, index) =>
    ('run-' + (1700000000000 + 120000 * index) + '-00000000-0000-4000-a000-' + String(index).padStart(12, '0')).padEnd(index >= count - 128 ? 54 : width, 'x'));
  const prior = Object.values(seed.settlementLedger).slice(-128);
  seed.settlementLedger = Object.fromEntries(prior.map((entry, i) => {
    const runId = ids[ids.length - prior.length + i];
    return [runId, { ...entry, runId }];
  }));
  seed.settledRuns = ids;
  delete seed.settledArchive;
  const validated = validateProfile(seed);
  assert.ok(validated.ok, validated.reason);
  const p = validated.value;
  assert.equal(length(p), count);
  if (full) {
    while (p.gear.bag.length < GEAR_BAG_LIMIT) createGearItem(p, { rarity: 'supreme' });
    while (p.gems.bag.length < GEM_BAG_LIMIT) createGemItem(p, { rarity: 'supreme' });
    for (const item of [...p.gems.bag, ...p.gear.bag]) item.locked = true;
  }
  const run = exportRun(startRun({ profile: p, seed: 73, stage: 300, trial: true, runId: 'fresh-s300' }));
  assert.equal(run.profileSnapshot.settledArchive, undefined);
  assert.deepEqual(run.profileSnapshot.settlementLedger, {});
  const pair = exportSave(p, run);
  const storage = memory(cap);
  const imported = importSave(pair, storage);
  assert.ok(imported.ok, imported.reason);
  assert.deepEqual(imported.profile.settlementLedger, p.settlementLedger);
  assert.equal(length(imported.profile), count);
  const smaller = memory(storage.bytes() - 2);
  smaller.setItem(PROFILE_KEY, 'previous');
  smaller.setItem(RUN_KEY, 'previous-run');
  const failed = importSave(pair, smaller);
  assert.equal(failed.reason, 'quota');
  assert.equal(smaller.getItem(PROFILE_KEY), 'previous');
  assert.equal(smaller.getItem(RUN_KEY), 'previous-run');
  const transfer = compactTransferProfile(p);
  const token = encodeSyncToken(null, p);
  const offline = token && decodeSyncToken(token).profile;
  const report = {
    name, count, width: ids[0].length, recentWidth: ids.at(-1).length, ledger: prior.length, gems: p.gems.bag.length, gear: p.gear.bag.length,
    jsonChars: pair.length, profileChars: storage.getItem(PROFILE_KEY).length, runChars: storage.getItem(RUN_KEY).length,
    quotaBytes: storage.bytes(), headroom: cap - storage.bytes(), cloudIds: length(transfer),
    cloudBytes: transfer && Buffer.byteLength(JSON.stringify(transfer)), tokenIds: length(offline),
    rawMs: measure(() => JSON.stringify(p)),
    saveMs: measure(() => assert.ok(saveProfile(p, storage).ok)),
    battleMs: measure(() => assert.ok(saveRun(run, storage).ok)),
  };
  results.push(report);
  console.log(report);
  writeFileSync(resolve(out, name + '.json'), pair);
}
writeFileSync(resolve(out, 'measurements.json'), JSON.stringify({ node: process.version, cap, samples, results }, null, 2));
