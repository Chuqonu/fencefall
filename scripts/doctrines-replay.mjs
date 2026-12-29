// One returning player's profile, all archived stages, all three routes.
// Every medal must be earned by the live engine after a real stage clear.
// No direct edits are made to equipment, stars, currency, XP or rewards.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TOTAL_STAGES, SKILL_IDS } from '../src/shared.js';
import { DOCTRINE_IDS, configureDoctrine } from '../src/systems/doctrines.js';
import {
  autoEquipBestGear, autoFillGemPage, claimChapterStarChest,
  salvageAllLowerGear, autoSynthesizeAllGems,
} from '../src/systems/progression.js';
import { validateProfile, exportSave, importSave } from '../src/storage.js';
import { encodeSyncToken, decodeSyncToken } from '../src/account.js';
import { buildJourney, describe, invest } from './doctrines-profile.mjs';
import { fight } from './doctrines-sim.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((s) => s.replace(/^--/, '').split('=')));
const out = resolve(args.out || '../scratch/progression/replay');
const seed = Number(args.seed || 11);
const first = Number(args.first || 1), last = Number(args.last || TOTAL_STAGES);
const attempts = Number(args.attempts || 5);
const check = args.check !== 'no';
assert.ok(Number.isInteger(first) && Number.isInteger(last) && first >= 1 && last <= TOTAL_STAGES && first <= last);
assert.ok(Number.isInteger(attempts) && attempts >= 1 && attempts <= 15);
mkdirSync(out, { recursive: true });
let profile = buildJourney({ through: TOTAL_STAGES, stars: 2, seed });
invest(profile, { buyCrates: false, skills: SKILL_IDS });
const initial = describe(profile);
const rows = [];
const unresolved = [];
const checkpoints = [];
const storage = new Map();
const memory = {
  getItem: (key) => storage.get(key) ?? null, setItem: (key, s) => storage.set(key, s),
  removeItem: (key) => storage.delete(key),
};
function report(stage) {
  const raw = exportSave(profile, null);
  const imported = importSave(raw, memory);
  assert.ok(imported.ok);
  const transfer = decodeSyncToken(encodeSyncToken(null, profile));
  assert.ok(transfer.ok);
  const compact = validateProfile(transfer.profile);
  assert.ok(compact.ok);
  for (const saved of [imported.profile, compact.value]) {
    assert.deepEqual(saved.doctrines, profile.doctrines);
    assert.deepEqual(saved.blueprints, profile.blueprints);
    assert.deepEqual(saved.campaign, profile.campaign);
    assert.deepEqual(saved.currencies, profile.currencies);
  }
  const medals = DOCTRINE_IDS.reduce((n, id) => n + profile.doctrines.routes[id].stages.length, 0);
  assert.equal(medals + unresolved.length, (stage - first + 1) * DOCTRINE_IDS.length);
  const stats = {
    stage, medals, unresolved: unresolved.length, fights: rows.length,
    defeats: rows.filter((row) => row.result === 'defeat').length,
    abandoned: rows.filter((row) => row.result === 'abandon').length,
    time: Math.round(rows.reduce((t, row) => t + row.duration, 0)),
    checks: rows.reduce((t, row) => t + row.checks, 0),
    bytes: Buffer.byteLength(raw), compactBytes: Buffer.byteLength(JSON.stringify(compact.value)),
    ...describe(profile),
  };
  checkpoints.push(stats);
  writeFileSync(resolve(out, 'results.json'), JSON.stringify({
    seed, first, last, attempts, check, initial, checkpoints, unresolved, rows,
  }));
  writeFileSync(resolve(out, 'save.json'), raw);
  console.log('S' + stage, 'medals', stats.medals, 'missing', stats.unresolved, 'tries', stats.fights,
    'losses', stats.defeats, 'checks', stats.checks);
  profile = imported.profile;
}

for (let stage = first; stage <= last; ++stage) {
  for (const [page, id] of DOCTRINE_IDS.entries()) {
    assert.ok(configureDoctrine(profile, { id, page }).ok);
    autoEquipBestGear(profile);
    autoFillGemPage(profile);
    let earned = false;
    for (let n = 0; n < attempts; ++n) {
      // Retry with a different card priority, then with the other unlocked
      // field modifications. Still spend no rerolls or paid resources.
      const picks = n >= 2 ? [n % 2, (n + 1) % 2, 1, n % 2] : [0, 0, 0, 0];
      assert.ok(configureDoctrine(profile, { id, page, picks }).ok);
      const fightSeed = (seed + stage * 997 + page * 10000019 + n * 1000003) >>> 0;
      const policy = n % 2 ? id : 'balanced';
      const trial = fight(profile, stage, fightSeed, policy, { guided: true, check, abandonAt: 360 });
      trial.attempt = n + 1;
      trial.picks = picks;
      rows.push(trial);
      assert.equal(trial.plan, id);
      if (trial.medal) {
        assert.equal(trial.result, 'victory');
        earned = true;
        break;
      }
    }
    if (!earned) {
      unresolved.push({ stage, id });
      console.log('Missed', stage, id, rows.at(-1).goal, rows.at(-1).actions, rows.at(-1).result);
    }
  }
  if (stage % 5 === 0) {
    salvageAllLowerGear(profile);
    autoSynthesizeAllGems(profile);
    invest(profile, { buyCrates: false, skills: SKILL_IDS });
  }
  if (stage % 10 === 0) claimChapterStarChest(profile, stage / 10 - 1, 30);
  if (stage % 10 === 0 || stage === first || stage === last) report(stage);
}
if (unresolved.length) process.exitCode = 1;
