// Exhaustive path verification and optional live fights. Ordinary map
// access and inventory for the live segment come from an explicitly
// synthetic two-star income profile. No medals exist on those initial
// profiles. All newly earned medals and trial rewards use real combat.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createProfile } from '../src/state.js';
import { STAGES_PER_CHAPTER as span, TOTAL_STAGES } from '../src/shared.js';
import { RARITY_INDEX } from '../src/data/meta-catalog.js';
import {
  DOCTRINE_IDS, configureDoctrine, getDoctrineRewardPreview,
} from '../src/systems/doctrines.js';
import {
  autoEquipBestGear, autoFillGemPage, getDoctrineRewardSources, getTrialRewardPreview,
} from '../src/systems/progression.js';
import { exportSave, importSave } from '../src/storage.js';
import { buildJourney } from './doctrines-profile.mjs';
import { fight } from './doctrines-sim.mjs';

const opt = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
const out = resolve(opt.out || '../scratch/progression/sources');
const n = Number(opt.seed || 11);
mkdirSync(out, { recursive: true });
const save = (file, data) => writeFileSync(resolve(out, file), typeof data === 'string' ? data : JSON.stringify(data, null, 2));
const timing = [];
const summary = { maps: 0, projections: 0, planned: 0, bonus: 0, changes: 0, actualFights: 0, checks: 0 };
const all = Array.from({ length: TOTAL_STAGES }, (_, index) => index + 1);

function verifyPath(p, target, destination) {
  const { stage, routeId, chapter, prerequisites } = destination;
  const stages = p.doctrines.routes[routeId].stages.filter((n) => Math.ceil(n / span) === chapter);
  const view = { doctrines: { routes: { [routeId]: { stages } } } };
  for (const prerequisite of prerequisites) {
    assert.equal(Math.ceil(prerequisite / span), chapter);
    assert.notEqual(prerequisite, stage);
    assert.ok(getDoctrineRewardPreview(view, routeId, prerequisite));
    stages.push(prerequisite);
  }
  const final = getDoctrineRewardPreview(view, routeId, stage);
  assert.equal(final.affixId, target.affixId);
  assert.equal(final.chapterMedals, destination.chapterMedals);
  assert.equal(final.gemRarity, destination.gemRarity);
  assert.ok(RARITY_INDEX[final.gemRarity] >= RARITY_INDEX[target.gemRarity]);
}

function enumerate() {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.campaign.highestCleared = TOTAL_STAGES;
  for (const id of DOCTRINE_IDS) p.doctrines.routes[id].stages = all.slice();
  for (const routeId of DOCTRINE_IDS) {
    assert.ok(configureDoctrine(p, { id: routeId }).ok);
    for (const stage of all) {
      p.campaign.selectedStage = stage;
      const same = (s) => Math.ceil(s / span) === Math.ceil(stage / span);
      const prior = all.filter((s) => !same(s));
      const remaining = all.filter((s) => same(s) && s !== stage);
      let previous = null;
      for (let i = 0; i < span; ++i) {
        p.doctrines.routes[routeId].stages = [...prior, ...remaining.slice(0, i)];
        const expected = getDoctrineRewardPreview(p, routeId, stage);
        const then = performance.now();
        const view = getDoctrineRewardSources(p, { affixId: expected.affixId, minRarity: expected.gemRarity });
        timing.push(performance.now() - then);
        assert.ok(view.ok);
        assert.equal(view.immediate.stage, stage);
        assert.equal(view.immediate.routeId, routeId);
        assert.equal(view.immediate.chapterMedals, i + 1);
        assert.equal(view.immediate.gemRarity, expected.gemRarity);
        verifyPath(p, expected, view.immediate);
        if (view.planned) {
          verifyPath(p, expected, view.planned);
          assert.ok(view.planned.prerequisites.length);
          ++summary.planned;
        }
        if (previous && previous.affixId !== expected.affixId) ++summary.changes;
        if (expected.chapterMedals === 5 || expected.chapterMedals === span) ++summary.bonus;
        previous = expected;
        ++summary.projections;
      }
      ++summary.maps;
    }
    p.doctrines.routes[routeId].stages = all.slice();
  }
  timing.sort((a, b) => a - b);
  summary.queryMs = { median: +timing[Math.floor(timing.length / 2)].toFixed(3),
    p95: +timing[Math.floor(timing.length * 0.95)].toFixed(3) };
  console.log(summary);
}

const rounds = [];
function reload(p, file) {
  const store = new Map();
  const raw = exportSave(p, null);
  if (file) save(file, raw);
  const reloaded = importSave(raw, {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  });
  assert.ok(reloaded.ok);
  assert.deepEqual(reloaded.profile.gems, p.gems);
  assert.deepEqual(reloaded.profile.doctrines, p.doctrines);
  return reloaded.profile;
}

function use(p, id) {
  const choice = id ? { id, page: DOCTRINE_IDS.indexOf(id) } : { id: null };
  assert.ok(configureDoctrine(p, choice).ok);
  autoEquipBestGear(p);
  autoFillGemPage(p);
}

function compete(p, stage, id, label, trial = false) {
  use(p, id);
  const next = getDoctrineRewardPreview(p, id, stage);
  const forecast = trial && getTrialRewardPreview(p, stage);
  if (trial) assert.ok(forecast.unlocked && !forecast.claimed);
  for (let attempt = 0; attempt < 5; ++attempt) {
    const seed = (n + 997 * stage + 1000003 * attempt + (trial ? 5e7 : 0)) >>> 0;
    const runId = 'target-' + label + '-' + stage + '-' + attempt;
    const row = fight(p, stage, seed, attempt % 2 === 0 && id ? id : 'balanced', {
      trial, runId, guided: true, check: true, abandonAt: 360,
    });
    const reward = p.settlementLedger[runId];
    rounds.push({ label, next, forecast, row, gem: reward.doctrine, trial: reward.trial });
    ++summary.actualFights;
    summary.checks += row.checks;
    save('rounds.json', rounds);
    if (row.result !== 'victory') continue;
    if (row.medal) {
      assert.equal(next.affixId, reward.doctrine.affixId);
      assert.ok(RARITY_INDEX[reward.doctrine.gemRarity] >= RARITY_INDEX[next.gemRarity]);
    }
    if (trial) {
      assert.ok(reward.trial.isNew);
      assert.equal(reward.trial.affixId, row.medal ? forecast.withMedalAffixId : forecast.affixId);
      return reward;
    }
    if (row.medal) return reward;
  }
  throw Error('No successful medal or trial at stage ' + stage + ' for ' + label);
}

function hunt() {
  let p = buildJourney({ through: 200, seed: n, stars: 2 });
  for (const [index, affixId] of ['gun_pierce', 'crit_dmg', 'elem_fire_dmg', 'wall_immunity'].entries()) {
    const label = 'hunt-' + affixId;
    const request = { affixId, minRarity: 'supreme' };
    for (let i = 0; i < span; ++i) {
      const view = getDoctrineRewardSources(p, request);
      const goal = view.immediate || view.planned;
      assert.ok(goal);
      if (i === 0) p = reload(p, label + '-start.json');
      const paid = compete(p, goal.nextStage, goal.routeId, label);
      p = reload(p);
      if (view.immediate) {
        assert.equal(paid.doctrine.affixId, affixId);
        assert.equal(paid.doctrine.gemRarity, 'supreme');
        const item = p.gems.bag.find((g) => g.id === paid.doctrine.gemId);
        assert.equal(item.affixId, affixId);
        assert.equal(getDoctrineRewardPreview(p, goal.routeId, goal.stage), null);
        console.log(index + 1, affixId, goal.stage, paid.doctrine.chapterMedals, item.rarity, i + 1);
        break;
      }
      assert.ok(i + 1 < span);
    }
  }
  reload(p, 'earned.json');
}

function trialPaths() {
  const starting = buildJourney({ through: 250, seed: n, stars: 2 });
  for (const [stage, id, affixId, condition] of [
    [210, null, 'opening_draft', 'win'],
    [250, 'breach', 'gun_pierce', 'withMedal'],
    [250, 'breach', 'crit_dmg', 'medalFirst'],
  ]) {
    let p = structuredClone(starting);
    const request = { affixId, minRarity: 'supreme' };
    const view = getDoctrineRewardSources(p, request);
    const trial = view.trials.find((r) => r.stage === stage && r.routeId === id);
    assert.equal(trial?.condition, condition);
    if (trial.condition === 'medalFirst') {
      compete(p, stage, id, condition + '-normal');
      p = reload(p);
      assert.equal(getTrialRewardPreview(p, stage).withMedalAffixId, affixId);
    }
    const earned = compete(p, stage, id, condition, true);
    assert.equal(earned.trial.affixId, affixId);
    assert.equal(p.gems.bag.find((g) => g.id === earned.trial.gemId)?.rarity, 'supreme');
    assert.equal(getDoctrineRewardSources(p, request).trials.some((row) => row.stage === stage), false);
    reload(p, 'trial-' + condition + '.json');
    console.log('trial', stage, id, condition, affixId);
  }
}

if (opt.enumerate !== 'no') enumerate();
if (opt.fights !== 'no') hunt();
if (opt.trials !== 'no' && opt.fights !== 'no') trialPaths();
save('summary.json', summary);
console.log(summary);
