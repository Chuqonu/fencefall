// Independent deterministic starts. The second run of each pair resumes
// from validated in-memory saves at regular intervals and during warnings.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { CHAPTERS, STAGE_ORDER, getStagePhases, getStageSpec, nextStageId } from '../src/data/expeditions.js';
import { TOTAL_STAGES, STAGES_PER_CHAPTER, WAVES_PER_STAGE } from '../src/shared.js';
import { getFrontierTrial } from '../src/data/frontier.js';
import { buildJourney } from './doctrines-profile.mjs';
import { simulateFrontier } from './frontier-sim.mjs';

const options = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
const seed = Number(options.seed ?? 11);
const saveEvery = Number(options.interval ?? 7);
const speed = Number(options.speed ?? 3);
assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff);
assert.ok(Number.isFinite(saveEvery) && saveEvery >= .3);
assert.ok([1, 2, 3].includes(speed));

assert.equal(TOTAL_STAGES, 360);
assert.equal(STAGE_ORDER.length, TOTAL_STAGES);
assert.equal(CHAPTERS.length, TOTAL_STAGES / STAGES_PER_CHAPTER);
for (let n = 1; n <= TOTAL_STAGES; n++) {
  assert.equal(STAGE_ORDER[n - 1], 'stage_' + n);
  assert.equal(getStageSpec(n).chapter, Math.ceil(n / STAGES_PER_CHAPTER));
  assert.equal(getStagePhases(n).length, WAVES_PER_STAGE);
  assert.equal(nextStageId(n), n === TOTAL_STAGES ? null : 'stage_' + (n + 1));
  assert.equal(!!getFrontierTrial(n), n > 200 && n % STAGES_PER_CHAPTER === 0);
}

const stages = (options.stages || '301,310,320,330,340,350,360').split(',').map(Number);
assert.ok(stages.length && stages.every(n => Number.isInteger(n) && n >= 301 && n <= TOTAL_STAGES));
const profile = buildJourney({ through: 300, seed: 11, stars: 2 });
const report = { seed, speed, saveEvery, campaign: TOTAL_STAGES, chapters: CHAPTERS.length, rows: [] };
const path = resolve(options.out || 'artifacts/frontier-replay.json');
mkdirSync(dirname(path), { recursive: true });
function run(stage, trial, reload) {
  let final;
  const row = simulateFrontier({
    stage, profile, seed, source: 'restart', picks: 'hint', trial, reload,
    route: 'match', speed, latency: .5, mode: 'selective', saveEvery,
    onSettled(p, state) {
      final = {
        time: state.time, tick: state.tick, rng: state.rng, stats: state.stats,
        skills: state.learnedSkills, upgrades: state.upgrades, run: state.systems.frontier,
        metaRng: p.metaRng, campaign: p.campaign, currencies: p.currencies,
      };
    },
  });
  assert.ok(final);
  return { row, final };
}
for (const stage of stages) {
  for (const trial of getFrontierTrial(stage) ? [false, true] : [false]) {
    const a = run(stage, trial, false);
    const b = run(stage, trial, true);
    assert.ok(b.row.saveChecks > 0);
    assert.deepEqual(b.final, a.final, 'drift at S' + stage + (trial ? ' trial' : ''));
    assert.deepEqual(b.row.cards, a.row.cards);
    const { time, chosen, stars, kills, win, medal, feats, coins, saveChecks } = b.row;
    report.rows.push({ stage, trial, chosen, win, stars, kills, time, coins, medal, feats, saveChecks });
    console.log(stage, trial ? 'trial' : 'normal', win ? 'win' : 'loss', time, saveChecks, 'saves, same result');
    writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
  }
}
