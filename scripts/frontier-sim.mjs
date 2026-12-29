// Fixed-step campaign verifier. Synthetic fixtures only, no I/O with player saves.
// node scripts/frontier-sim.mjs --stages=201-260 --profiles=legacy --seeds=11,42 --require-medal
// node scripts/frontier-sim.mjs --profiles=legacy,income --routes=match,none,breach,arc,guard
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLegacyProfile, chooseBestDraft } from './simulation-fixtures.mjs';
import { buildJourney } from './doctrines-profile.mjs';
import {
  advance, claimEliteRoulette, exportRun, prepare, startRun, takeEvents, triggerOverdrive,
} from '../src/engine.js';
import { getFrontierTrial } from '../src/data/frontier.js';
import { getStageSpec, TOTAL_STAGES } from '../src/data/expeditions.js';
import { configureDoctrine, getDoctrineProgress } from '../src/systems/doctrines.js';
import { getFrontierCue, getFrontierObjective } from '../src/systems/frontier.js';
import { settleRun } from '../src/systems/progression.js';
import { validateProfile, validateRun } from '../src/storage.js';

const POLICIES = {
  breach: { prefSkills: ['electro_pierce', 'cyclone', 'thermobaric', 'dry_ice'], gunElem: 'electric' },
  arc: { prefSkills: ['electro_pierce', 'thermobaric', 'dry_ice', 'cyclone'], gunElem: 'ice', truePctPriority: true },
  guard: { prefSkills: ['electro_pierce', 'dry_ice', 'thermobaric', 'cyclone'], gunElem: 'ice' },
  none: { prefSkills: ['thermobaric', 'electro_pierce', 'cyclone', 'fuel_bomb'], gunElem: ['electric', 'fire', 'ice'], truePctPriority: true },
};

const round = n => Math.round(n * 10) / 10;

// Simulate a player who sees normal HUD cues. No targeting assistance or
// aim boost. Leave 0.4s to respond to a warning, enough for four input polls.
function respond(state, mode) {
  const od = state.overdrive;
  if (mode === 'off' || od.charge < od.maxCharge || od.activeTimer > 0) return;
  const f = state.systems.frontier;
  if (mode === 'react' && f && state.fence.hp > state.fence.maxHp * 0.35) {
    if (f.rule === 'tide' && (!f.tideAt || f.tideAt - state.time > 2.2)) return;
    const salvo = f.salvo || f.flank;
    if (f.rule === 'siege' && (!salvo || state.time - salvo.at < .4)) return;
    if (state.trial && f.rule === 'convoy' && !state.enemies.some(e => e.frontierStacks > 0)) return;
    if (state.trial && f.rule === 'relay' && f.heat < 52) return;
    if (state.trial && f.rule === 'molten' && !f.tideAt && f.heat < 85) return;
    if (f.rule === 'molten' && f.heat < 52 && !f.tideAt) return;
  }
  assert.equal(triggerOverdrive(state).ok, true);
}

function verifySave(state) {
  const before = getFrontierCue(state, 'zh');
  const output = validateRun(exportRun(state));
  assert.equal(output.ok, true, 'stage ' + state.stageNumber + ', t=' + state.time + ': ' + output.reason);
  const restored = prepare(output.value);
  assert.ok(restored.paused);
  assert.equal(restored.trial, state.trial);
  assert.deepEqual(getFrontierCue(restored, 'zh'), before);
  assert.deepEqual(getFrontierObjective(restored), getFrontierObjective(state));
  restored.paused = false;
  return restored;
}

export function simulateFrontier({ stage, profile, seed, route = 'match', mode = 'react', source = 'fixture', reload = true, trial = false }) {
  const spec = getStageSpec(stage);
  assert.ok(spec);
  const guide = trial ? getFrontierTrial(stage) : spec.frontier;
  const chosen = route === 'match' ? (guide?.doctrine || 'arc') : route;
  const p = structuredClone(profile);
  if (trial) {
    assert.ok(guide, 'Trials run only at Frontier chapter finales');
    // Model a previously cleared sector without changing the gear budget.
    p.campaign.highestCleared = stage;
    p.campaign.selectedStage = stage;
    p.campaign.firstCleared['stage_' + stage] = true;
    p.campaign.stars['stage_' + stage] = 2;
    p.settings.expedition = 'stage_' + stage;
  }
  assert.equal(configureDoctrine(p, { id: chosen === 'none' ? null : chosen }).ok, true);
  const runId = [source, stage, seed, route, mode].join('-');
  let state = startRun({ profile: p, stage, seed, runId, trial });
  assert.equal(state.trial, trial);
  let decisions = 0, windows = 0, roulettes = 0, peak = 0, hits = 0;
  let firstDraft = null, bossStart = null, bossEnd = null, savedAt = null;
  let minWall = 1, stalled = 0;
  const selected = [];
  while (state.phase === 'playing' || state.phase === 'draft') {
    assert.ok(state.time < 500 && stalled < 100, 'Stalled run ' + runId);
    if (state.eliteRoulette && !state.eliteRoulette.resolved) {
      assert.ok(claimEliteRoulette(state).ok);
      roulettes++;
    }
    if (state.phase === 'draft') {
      windows++;
      firstDraft ??= round(state.time);
      while (state.phase === 'draft') {
        assert.ok(decisions < 90);
        const result = chooseBestDraft(state, POLICIES[chosen]);
        selected.push(result.cardId || result.id);
        decisions++;
      }
    }
    respond(state, mode);
    const before = state.time;
    advance(state, .1);
    stalled = state.time === before ? stalled + 1 : 0;
    peak = Math.max(peak, state.enemies.length);
    minWall = Math.min(minWall, state.fence.hp / state.fence.maxHp);
    const events = takeEvents(state);
    for (const ev of events) {
      if (ev.type === 'wall_hit') hits++;
      if (ev.type === 'boss_spawn') bossStart = ev.time;
    }
    if (state.bossKills > 0 && bossEnd == null) bossEnd = state.time;
    if (reload && !savedAt && state.phase === 'playing' && state.time > 15
        && (getFrontierCue(state)?.tone === 'danger' || state.time >= 50)) {
      savedAt = round(state.time);
      state = verifySave(state);
    }
  }
  const f = state.systems.frontier;
  const objective = getFrontierObjective(state);
  const settlement = settleRun(p, state);
  assert.equal(settlement.result, state.phase);
  assert.equal(validateProfile(p).ok, true, 'invalid profile ' + runId);
  const ledger = JSON.stringify(p.currencies);
  settleRun(p, { ...state, settlement: null });
  assert.equal(JSON.stringify(p.currencies), ledger, 'double payment ' + runId);
  if (trial) assert.equal(settlement.trial?.isNew, state.phase === 'victory');
  if (objective) assert.equal(settlement.frontier.achieved, objective.achieved);
  assert.ok(Number.isFinite(state.stats.damage) && state.stats.damage >= 0);
  return {
    stage, seed, source, route, chosen, mode, trial, atk: state.metaStats.baseAtk,
    power: state.metaStats.combatPower, maxHp: state.fence.maxHp,
    win: state.phase === 'victory', wave: state.wave.current,
    time: round(state.time), bossTime: bossStart && round((bossEnd ?? state.time) - bossStart),
    minWallPct: round(100 * minWall), hpPct: round(100 * state.fence.hp / state.fence.maxHp),
    wallHits: hits, peak, kills: state.kills, firstDraft, decisions, windows, roulettes,
    cards: selected, skills: state.learnedSkills, gun: state.gun.element,
    od: state.overdrive.uses, doctrine: getDoctrineProgress(state)?.met ?? false,
    medal: objective?.achieved ?? false, count: objective?.count, target: objective?.target,
    counters: f && {
      breaks: f.breaks, surges: f.surges, interrupts: f.interrupts, stops: f.stopped,
      volleys: f.volleys, cooled: f.cooled, vented: round(f.vented), meltdowns: f.meltdowns,
      blocks: f.blockMask,
    },
    savedAt, coins: settlement.coins, solvent: settlement.washSolvent,
  };
}

function numbers(input, min, max) {
  const values = [];
  for (const token of input.split(',')) {
    const [a,b = a] = token.split('-').map(Number);
    assert.ok(Number.isInteger(a) && Number.isInteger(b) && a >= min && a <= b && b <= max && b - a < 500);
    for (let n = a; n <= b; n++) values.push(n);
  }
  return [...new Set(values)];
}

function choices(input, allowed) {
  const list = input.split(',');
  assert.ok(list.every(key => allowed.includes(key)), 'expected ' + allowed.join(','));
  return [...new Set(list)];
}

function run() {
  const opts = Object.fromEntries(process.argv.slice(2).map(arg => {
    const [key, value] = arg.replace(/^--/, '').split('=');
    return [key, value ?? true];
  }));
  const trial = Boolean(opts.trial);
  const stages = numbers(opts.stages || (trial ? '210,220,230,240,250,260' : '199-201,210,220,230,240,250,260'), 2, TOTAL_STAGES);
  const seeds = numbers(opts.seeds || '11,42,73', 0, 0xffffffff);
  const profiles = choices(opts.profiles || 'legacy,income', ['legacy', 'income']);
  const routes = choices(opts.routes || 'match', ['match', ...Object.keys(POLICIES)]);
  const modes = choices(opts.modes || 'react', ['react', 'ready', 'off']);
  const path = resolve(opts.out || 'artifacts/frontier-sim.json');
  const rows = [];
  const settings = { trial, stages, seeds, profiles, routes, modes, reload: !opts['no-reload'] };
  const fixtures = {
    legacy: () => buildLegacyProfile(200),
    income: () => buildJourney({ through: 200, seed: 11, stars: 2 }),
  };
  const start = Date.now();
  for (const source of profiles) {
    // Freeze the loadout at S200 to isolate encounter and tactic differences.
    // Direct engine snapshots skip stage selection, not combat.
    const profile = fixtures[source]();
    for (const stage of stages) {
      const wins = [];
      for (const route of routes) for (const mode of modes) for (const seed of seeds) {
        const row = simulateFrontier({ source, stage, profile, seed, route, mode, trial, reload: settings.reload });
        rows.push(row);
        if (row.win) wins.push(row);
      }
      const total = routes.length * modes.length * seeds.length;
      const avgTime = wins.reduce((sum, row) => sum + row.time, 0) / Math.max(1, wins.length);
      console.log(source, stage, 'won', wins.length + '/' + total, 'medals', wins.filter(r => r.medal).length, 'mean win time', round(avgTime));
    }
  }
  const uncleared = stages.filter(n => !rows.some(r => r.stage === n && r.win));
  const missed = stages.filter(n => n > 200 && !rows.some(r => r.stage === n && r.medal));
  const result = { settings, elapsedMs: Date.now() - start, uncleared, missed, rows };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(result, null, 2) + '\n');
  console.log(rows.length + ' runs, uncleared ' + uncleared.join(',') + ', objectives missed ' + missed.join(','));
  if ((opts['require-clear'] && uncleared.length) || (opts['require-medal'] && missed.length)) process.exitCode = 1;
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) run();
