// Use the same archived engine, start inventory, policy and seed for each
// recommendation. Only the active gem page can change between paired fights.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const opt = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
const dir = resolve(opt.out || 'artifacts/doctrines/gems');
const base = resolve(opt.base || '../scratch/progression/gems');
const candidate = resolve(opt.candidate || '.');
const local = (root, path) => import(pathToFileURL(join(root, path)));
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const save = (path, value) => writeFileSync(path, JSON.stringify(value));
const { createProfile } = await local(base, 'src/state.js');
const { TOTAL_STAGES } = await local(base, 'src/shared.js');
const { configureDoctrine, DOCTRINE_IDS } = await local(base, 'src/systems/doctrines.js');
const { setBlueprint } = await local(base, 'src/systems/blueprints.js');
const { fresh, invest, describe } = await local(base, 'scripts/doctrines-profile.mjs');
const { fight, syntheticStarts } = await local(base, 'scripts/doctrines-sim.mjs');
const { validateProfile } = await local(base, 'src/storage.js');
const {
  autoEquipBestGear, autoFillGemPage, computeMetaStats, gemAutoScore, settleRun,
} = await local(base, 'src/systems/progression.js');
const { createGemFit } = await local(candidate, 'src/systems/doctrines-gems.js');

const stages = (opt.stages || '10,40,50,57,66,100,143,175,184,199,200,214,219,230,250,256,260,269,282,290,300')
  .split(',').map(Number);
const seeds = (opt.seeds || '73,104,135').split(',').map(Number);
const modes = (opt.modes || 'legacy,match').split(',');
const targets = ['gun_cryo_bullet', 'combo_energy_amp', 'combo_drone_blade'];
const weights = { cap: 0, soft: 0.55, match: 1, strong: 1.8 };
const planners = Object.fromEntries(Object.entries(weights).map(([key, weight]) =>
  [key, createGemFit(computeMetaStats, gemAutoScore, weight)]));
assert.ok(modes.every((id) => id === 'legacy' || Object.hasOwn(planners, id)));
const interval = opt.rebuild?.split('-').map(Number);
const attempts = opt.attempts || 'first';
if (interval) {
  assert.ok(opt.careers && interval.length === 2 && interval.every(Number.isInteger));
  assert.ok(0 < interval[0] && interval[0] <= interval[1] && interval[1] <= TOTAL_STAGES);
  assert.ok(['first', 'all', 'losses'].includes(attempts));
}
const rows = [];
let actual = 0;
mkdirSync(dir, { recursive: true });

function compare(source, profile, stage, seed, id, recorded = null) {
  const page = DOCTRINE_IDS.indexOf(id);
  if (!recorded) {
    assert.ok(configureDoctrine(profile, { id, page }).ok);
    autoEquipBestGear(profile);
    if (opt.targets !== 'no') assert.ok(setBlueprint(profile, { id: targets[page] }).ok);
  }
  assert.equal(profile.doctrines.active, id);
  const bag = new Map(profile.gems.bag.map((item) => [item.id, item]));
  const priorWaste = planners.cap.recommend(profile).capped.length;
  const cache = new Map();
  for (const mode of modes) {
    const p = structuredClone(profile);
    let changed = 0;
    if (mode === 'legacy') {
      if (!recorded) changed = autoFillGemPage(p).gemsChanged || 0;
    } else {
      const fit = planners[mode];
      const expected = fit.preview(p);
      assert.deepEqual(p, profile);
      if (expected.ok) {
        const result = fit.apply(p, { expected: structuredClone(expected) });
        assert.ok(result.ok);
        assert.deepEqual(expected.after, computeMetaStats(p));
        assert.equal(fit.preview(p).gemsChanged, 0);
        assert.ok(fit.restore(p, result).ok);
        assert.deepEqual(p, profile);
        assert.ok(fit.apply(p, { expected }).ok);
        changed = expected.gemsChanged;
      }
    }
    const stats = computeMetaStats(p);
    const ids = Object.values(p.gems.pages[p.gems.activePageIndex].sockets).flat().filter(Boolean);
    const gems = ids.map((gid) => bag.get(gid).affixId);
    const waste = planners.cap.recommend(p).capped.map((item) => item.affixId);
    const key = JSON.stringify(stats);
    const row = {
      source, stage, seed, id, mode, changed, reused: cache.has(key),
      power: stats.combatPower, opening: stats.openingExtraDrafts, crit: stats.critChance,
      cdr: stats.cdr, coverage: new Set(gems).size, ids, gems, waste, priorWaste,
    };
    if (opt.fights !== 'no') {
      if (!cache.has(key)) {
        const policy = recorded?.policy || id;
        const result = fight(p, stage, seed, policy, {
          guided: !!recorded, focus: !recorded && opt.targets !== 'no',
          check: opt.check !== 'no', abandonAt: 360,
        });
        cache.set(key, result);
        ++actual;
      }
      const result = cache.get(key);
      if (recorded && mode === 'legacy') {
        for (const key of ['result', 'wave', 'duration']) assert.equal(result[key], recorded[key]);
      }
      row.win = result.result === 'victory';
      for (const key of ['duration', 'stars', 'firstPick', 'checks', 'pauses', 'cards', 'skills', 'gun', 'minHp', 'wave']) {
        row[key] = result[key];
      }
    }
    rows.push(row);
  }
}

// Historical trajectories are reproduced from public actions and recorded
// outcomes, never by replaying arbitrary transient events from the save.
// Compare each balance and item against the actual end-of-career profile.
function replay(starter) {
  const path = join(resolve(opt.careers), 'starter-' + starter, 'advised-42');
  const log = read(path + '.json');
  const end = read(path + '-profile.json');
  const { seed, buyCrates, safeSynthesis = false } = log.summary;
  const p = starter === 'yes' ? fresh(seed) : createProfile('zh', { nowMs: 1700000000000 });
  const shots = new Set([10, 20, 40, 50, 66, 100, 125, 143, 150, 175, 184, 199, 200, 201,
    210, 214, 219, 220, 230, 240, 250, 256, 260, 261, 269, 270, 280, 290, 300]);
  const folder = join(dir, 'rebuilt-' + starter);
  const audit = [];
  mkdirSync(folder, { recursive: true });
  invest(p, { buyCrates, safeSynthesis });
  for (const r of log.rows) {
    const stage = r.stage;
    if (r.plan !== 'none') {
      assert.ok(configureDoctrine(p, { id: r.plan, page: DOCTRINE_IDS.indexOf(r.plan) }).ok);
      autoEquipBestGear(p);
      autoFillGemPage(p);
    }
    assert.deepEqual(describe(p), r.before);
    const wanted = attempts === 'all' || (attempts === 'losses' ? r.result !== 'victory' : r.attempt === 1);
    const selected = interval ? stage >= interval[0] && stage <= interval[1] && wanted
      : r.result !== 'victory' || (r.attempt === 1 && shots.has(stage));
    if (selected) {
      const checked = validateProfile({ ...p, settlementLedger: {} });
      assert.ok(checked.ok);
      const file = 'S' + stage + '-' + r.attempt + '.json';
      save(join(folder, file), checked.value);
      audit.push({ file, stage, attempt: r.attempt, plan: r.plan, seed: r.seed, policy: r.policy,
        result: r.result, wave: r.wave, duration: r.duration, cardCount: r.cards.length });
    }
    // Rebuild only the counters needed to reproduce this recorded reward.
    const upgrades = Object.fromEntries(r.mastered.map((id) => [id, 1]));
    if (r.goal === 'mods') {
      const n = Object.keys(upgrades).filter((id) => id.startsWith('gun_')).length;
      for (let i = n; i < r.actions; i++) upgrades['gun_trace_' + i] = 1;
    }
    const flags = r.goal === 'elements' || r.goal?.endsWith('Waves');
    const actions = flags ? (1 << r.actions) - 1 : r.actions;
    const receipt = settleRun(p, {
      stageNumber: stage, seed: r.seed, runId: ['fight', r.seed, stage, r.policy].join('-'),
      difficulty: 'normal', phase: r.result, kills: r.kills, time: r.duration,
      wave: { current: r.wave, cleared: r.result === 'victory' ? 20 : r.wave - 1 },
      fence: { hp: [0, 25, 75, 100][r.stars], maxHp: 100 },
      systems: { doctrine: { [r.goal]: actions } }, upgrades, learnedSkills: r.skills,
      overdrive: { uses: r.od }, metaStats: computeMetaStats(p),
    });
    assert.equal(receipt.coins, r.coins);
    assert.equal(!!receipt.doctrine?.isNew, r.medal);
    assert.deepEqual(receipt.masteredCards, r.mastered);
    if (r.frontier) {
      p.campaign.frontierMedals.push(stage);
      p.currencies.washSolvent += 2;
    }
    invest(p, { buyCrates, safeSynthesis });
    assert.deepEqual(describe(p), r.after);
  }
  for (const key of ['commander', 'gear', 'gems', 'skills', 'bastion', 'campaign', 'currencies',
    'doctrines', 'blueprints', 'metaRng', 'totalKills', 'totalRuns', 'settledRuns', 'claimedMissions']) {
    assert.deepEqual(p[key], end[key], key);
  }
  save(join(folder, 'audit.json'), audit);
  if (interval) {
    console.log(folder, audit.length, 'pre-fight profiles');
    return;
  }
  for (const r of audit) {
    if (r.plan !== 'none') compare(starter, read(join(folder, r.file)), r.stage, r.seed, r.plan, r);
  }
}

if (opt.careers) {
  for (const starter of ['yes', 'no']) replay(starter);
} else {
  for (const seed of seeds) {
    const starts = syntheticStarts(stages, seed, 2, { buyCrates: opt.crates !== 'no' });
    for (const stage of stages) {
      for (const id of DOCTRINE_IDS) compare('income', structuredClone(starts.get(stage)), stage, seed, id);
      if (opt.verbose === 'yes') console.log(seed, stage, rows.length, actual);
    }
  }
}

const summary = (interval ? [] : modes).map((mode) => {
  const take = rows.filter((r) => r.mode === mode);
  const sum = (field) => take.reduce((n, r) => n + Number(r[field] || 0), 0);
  const wasted = take.reduce((n, r) => n + r.waste.length, 0);
  if (opt.fights === 'no') return { mode, cases: take.length, wasted };
  return {
    mode, cases: take.length, battles: take.filter((r) => !r.reused && r.win !== undefined).length,
    wins: sum('win'), checks: take.reduce((n, r) => n + (!r.reused ? r.checks || 0 : 0), 0), avgWall: +(sum('minHp') / take.length).toFixed(2),
    avgSeconds: +(sum('duration') / take.length).toFixed(2), wasted,
  };
});
if (!interval) {
  console.table(summary);
  save(join(dir, 'gems.json'), { seeds, stages, modes, actual, summary, rows });
}
