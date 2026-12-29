// Headless 200-Stage Balance Verifier for Fencefall v6 (1:1 《向僵尸开炮》).
// Uses the exact same engine, legal draft/reroll/roulette actions, meta-progression APIs,
// and 60Hz fixed simulation clock as the browser UI.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  createRun,
  prepare,
  step,
  takeEvents,
  exportRun,
  claimEliteRoulette,
} from '../src/engine.js';
import { computeMetaStats } from '../src/systems/progression.js';
import { buildProfile, PROFILES, chooseBestDraft } from './simulation-fixtures.mjs';
import { exportSave, importSave } from '../src/storage.js';
import { getStageSpec } from '../src/data/expeditions.js';

const MILESTONE_STAGES = [1, 5, 10, 15, 20, 35, 40, 45, 50, 100, 150, 200];

function simulateJob(job) {
  const profile = buildProfile(PROFILES[job.profileKey]);
  const meta = computeMetaStats(profile);
  const spec = getStageSpec(job.stage);
  const state = createRun({
    stageId: `stage_${job.stage}`,
    profile,
    seed: job.seed,
    runId: `bal-${job.id}-${job.stage}-${job.seed}`,
  });
  prepare(state);

  const maxSimSeconds = job.maxSeconds ?? 650;
  let drafts = 0;
  let roulettes = 0;
  let saveChecked = false;
  let stalledTicks = 0;
  let idleTicks = 0;

  while (state.phase === 'playing' || state.phase === 'draft') {
    if (state.time > maxSimSeconds) {
      throw new Error(`Simulation timed out on ${job.id} S${job.stage} seed=${job.seed} at W${state.wave.current}`);
    }
    if (state.eliteRoulette && !state.eliteRoulette.resolved) {
      claimEliteRoulette(state);
      roulettes += 1;
    }
    if (state.phase === 'draft' && state.draft?.options?.length) {
      chooseBestDraft(state, job.policy);
      drafts += 1;
    }

    const prevDmg = state.stats.damage;
    const prevFence = state.fence.hp;
    const prevEventLen = state.events.length;
    const hasEnemies = state.enemies.some((e) => e && !e.dead && e.hp > 0);
    step(state);

    if (hasEnemies) {
      let interacted = state.stats.damage !== prevDmg || state.fence.hp !== prevFence;
      if (!interacted && state.events.length > prevEventLen) {
        for (let ei = prevEventLen; ei < state.events.length; ei += 1) {
          const ev = state.events[ei];
          if (ev && (ev.type === 'hit' || (ev.type === 'popup' && ev.tag === 'immune'))) {
            interacted = true;
            break;
          }
        }
      }
      if (!interacted) {
        idleTicks += 1;
        if (idleTicks > 180) stalledTicks += 1;
      } else {
        idleTicks = 0;
      }
    } else {
      idleTicks = 0;
    }

    if (state.events.length > 256) takeEvents(state);

    if (job.checkSave && !saveChecked && state.tick === 3600) {
      const mem = new Map();
      const store = {
        getItem: (k) => mem.get(k) ?? null,
        setItem: (k, v) => mem.set(k, v),
        removeItem: (k) => mem.delete(k),
      };
      const payload = exportSave(profile, exportRun(state));
      const res = importSave(payload, store);
      if (!res.ok) {
        throw new Error(`Mid-wave checkpoint importSave failed on S${job.stage}: ${res.reason}`);
      }
      saveChecked = true;
    }
  }

  const totalDmg = Object.values(state.skillDamage || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const gunShare = totalDmg > 0 ? (state.skillDamage.gun || 0) / totalDmg : 0;

  return {
    id: job.id,
    group: job.group,
    stage: job.stage,
    boss: spec.boss || null,
    seed: job.seed,
    result: state.phase,
    wave: state.wave.current,
    totalWaves: state.wave.total,
    time: Math.round(state.time * 10) / 10,
    hpPct: Math.round((state.fence.hp / Math.max(1, state.fence.maxHp)) * 100),
    level: state.level,
    drafts,
    roulettes,
    kills: state.kills,
    gunShare: Math.round(gunShare * 1000) / 10,
    atk: Math.round(meta.baseAtk),
    recAtk: spec.recAtk,
    power: Math.round(meta.combatPower),
    recPower: spec.recPower,
    skills: state.learnedSkills.slice(),
    stalled: stalledTicks > 600 ? 1 : 0,
    saveChecked,
  };
}

function buildMatrix(seeds, quick) {
  const s3 = quick ? seeds.slice(0, 1) : seeds.slice(0, Math.min(3, seeds.length));
  const s5 = quick ? seeds.slice(0, 2) : seeds;
  const scenarios = [
    // 1. Fresh 0-meta: must clear S1, must fail S5/S10/S20
    {
      id: 'fresh_s1', group: 'fresh', stage: 1, profileKey: 'fresh', seeds: s3,
      policy: { prefSkills: ['thermobaric', 'dry_ice', 'electro_pierce', 'high_energy_ray'] },
      checkSave: true, expect: { minWinRate: 1.0 },
    },
    {
      id: 'fresh_s5', group: 'fresh', stage: 5, profileKey: 'fresh', seeds: s3,
      policy: { prefSkills: ['thermobaric', 'dry_ice', 'electro_pierce', 'high_energy_ray'] },
      expect: { maxWinRate: 0.0 },
    },
    {
      id: 'fresh_s10', group: 'fresh', stage: 10, profileKey: 'fresh', seeds: s3,
      policy: { prefSkills: ['thermobaric', 'dry_ice', 'electro_pierce', 'high_energy_ray'] },
      expect: { maxWinRate: 0.0 },
    },
    {
      id: 'fresh_s20', group: 'fresh', stage: 20, profileKey: 'fresh', seeds: s3,
      policy: { prefSkills: ['electro_pierce', 'thermobaric', 'high_energy_ray', 'fuel_bomb'] },
      expect: { maxWinRate: 0.0 },
    },

    // 2. Day-1 Starter Pack (raw & optimally spent): must clear S1, must NOT beat S10/S20
    {
      id: 'starter_s1', group: 'starter', stage: 1, profileKey: 'starter_raw', seeds: s3,
      policy: { prefSkills: ['thermobaric', 'dry_ice', 'electro_pierce', 'high_energy_ray'] },
      expect: { minWinRate: 1.0 },
    },
    {
      id: 'starter_spent_s10', group: 'starter', stage: 10, profileKey: 'starter_spent', seeds: s3,
      policy: { prefSkills: ['thermobaric', 'dry_ice', 'electro_pierce', 'high_energy_ray'] },
      expect: { maxWinRate: 0.0 },
    },
    {
      id: 'starter_spent_s20', group: 'starter', stage: 20, profileKey: 'starter_spent', seeds: s3,
      policy: { prefSkills: ['electro_pierce', 'thermobaric', 'high_energy_ray', 'fuel_bomb'] },
      expect: { maxWinRate: 0.0 },
    },

    // 3. Era-progressed counter-builds across all milestone stages
    {
      id: 'era1_s5_corpse_ball', group: 'era_clear', stage: 5, profileKey: 'era1_s5', seeds: s3,
      policy: { prefSkills: ['thermobaric', 'fuel_bomb', 'high_energy_ray', 'electro_pierce'], gunElem: 'fire' },
      expect: { minWinRate: 1.0 },
    },
    {
      id: 'era1_s10', group: 'era_clear', stage: 10, profileKey: 'era1_s10', seeds: s3,
      policy: { prefSkills: ['thermobaric', 'dry_ice', 'electro_pierce', 'high_energy_ray'], gunElem: 'fire' },
      expect: { minWinRate: 1.0 },
    },
    {
      id: 'era1_s15_glutton', group: 'era_clear', stage: 15, profileKey: 'era1_s15', seeds: s3,
      policy: { prefSkills: ['high_energy_ray', 'guided_laser', 'thermobaric', 'electro_pierce'], gunElem: 'fire' },
      expect: { minWinRate: 1.0 },
    },
    {
      id: 'era1_s20_abyssal', group: 'era_clear', stage: 20, profileKey: 'era1_s20', seeds: s3,
      policy: { prefSkills: ['electro_pierce', 'arc_electron', 'thermobaric', 'high_energy_ray'], avoidSkills: ['dry_ice', 'ice_storm'], gunElem: 'electric' },
      checkSave: true, expect: { minWinRate: 1.0 },
    },
    {
      id: 'era2_s35_harvester', group: 'era_clear', stage: 35, profileKey: 'era2_s35', seeds: s3,
      policy: { prefSkills: ['dry_ice', 'cyclone', 'ice_storm', 'air_blade'], avoidSkills: ['armored_car', 'drone', 'airstrike'], gunElem: 'ice' },
      expect: { minWinRate: 1.0 },
    },
    {
      id: 'era2_s40_elem_breaker', group: 'era_clear', stage: 40, profileKey: 'era2_s40', seeds: s3,
      policy: { prefSkills: ['armored_car', 'drone', 'airstrike', 'thermobaric'], gunElem: null },
      expect: { minWinRate: 1.0 },
    },
    {
      id: 'era2_s45_flame_overlord', group: 'era_clear', stage: 45, profileKey: 'era2_s45', seeds: s3,
      policy: { prefSkills: ['electro_pierce', 'arc_electron', 'high_energy_ray', 'cyclone'], avoidSkills: ['thermobaric', 'fuel_bomb', 'dry_ice', 'ice_storm'], gunElem: 'electric' },
      expect: { minWinRate: 1.0 },
    },
    {
      id: 'era2_s50_storm_vanguard', group: 'era_clear', stage: 50, profileKey: 'era2_s50', seeds: s3,
      policy: { prefSkills: ['thermobaric', 'dry_ice', 'ice_storm', 'cyclone'], avoidSkills: ['electro_pierce', 'arc_electron', 'high_energy_ray', 'guided_laser'], gunElem: 'fire' },
      expect: { minWinRate: 1.0 },
    },
    {
      id: 'era3_s100_chaos_maker', group: 'era_clear', stage: 100, profileKey: 'era3_s100', seeds: s3,
      policy: { prefSkills: ['cyclone', 'thermobaric', 'fuel_bomb', 'dry_ice'], gunElem: 'fire', truePctPriority: true },
      expect: { minWinRate: 0.66 },
    },
    {
      id: 'era4_s150_chaos_maker', group: 'era_clear', stage: 150, profileKey: 'era4_s150', seeds: s5,
      policy: { prefSkills: ['thermobaric', 'cyclone', 'fuel_bomb', 'electro_pierce'], gunElem: 'ice', truePctPriority: true },
      expect: { minWinRate: 0.6 },
    },
    {
      id: 'era5_s200_chaos_maker', group: 'era_clear', stage: 200, profileKey: 'era5_s200', seeds: s5,
      policy: { prefSkills: ['thermobaric', 'cyclone', 'fuel_bomb', 'electro_pierce'], gunElem: 'ice', truePctPriority: true },
      expect: { minWinRate: 0.5 },
    },

    // 4. Wrong-element & Under-geared checks proving counter-play & meta scaling matter
    {
      id: 'wrong_s35_phys_only', group: 'counterplay', stage: 35, profileKey: 'era2_s35_phys', seeds: s3,
      policy: {
        prefSkills: ['armored_car', 'drone', 'airstrike'],
        avoidSkills: ['dry_ice', 'ice_storm', 'cyclone', 'air_blade', 'electro_pierce', 'arc_electron', 'high_energy_ray', 'guided_laser', 'thermobaric', 'fuel_bomb'],
        gunElem: null,
      },
      expect: { maxWinRate: 0.0 },
    },
    {
      id: 'wrong_s40_elem_only', group: 'counterplay', stage: 40, profileKey: 'era2_s40', seeds: s3,
      policy: {
        prefSkills: ['dry_ice', 'ice_storm', 'electro_pierce', 'high_energy_ray'],
        avoidSkills: ['armored_car', 'drone', 'airstrike'],
        gunElem: ['ice', 'fire', 'electric'],
        preferGun: false,
      },
      expect: { maxWinRate: 0.0 },
    },
    {
      id: 'wrong_s45_fire_ice_only', group: 'counterplay', stage: 45, profileKey: 'era2_s45', seeds: s3,
      policy: {
        prefSkills: ['thermobaric', 'fuel_bomb', 'dry_ice', 'ice_storm'],
        avoidSkills: ['electro_pierce', 'arc_electron', 'high_energy_ray', 'guided_laser', 'armored_car', 'drone', 'airstrike', 'cyclone', 'air_blade'],
        gunElem: ['fire', 'ice'],
        preferGun: false,
      },
      expect: { maxWinRate: 0.0 },
    },
    {
      id: 'wrong_s50_elec_energy_only', group: 'counterplay', stage: 50, profileKey: 'era2_s50', seeds: s3,
      policy: {
        prefSkills: ['electro_pierce', 'arc_electron', 'high_energy_ray', 'guided_laser'],
        avoidSkills: ['thermobaric', 'fuel_bomb', 'dry_ice', 'ice_storm', 'armored_car', 'drone', 'airstrike', 'cyclone', 'air_blade'],
        gunElem: 'electric',
        preferGun: false,
      },
      expect: { maxWinRate: 0.0 },
    },
    {
      id: 'undergeared_era1_on_s50', group: 'counterplay', stage: 50, profileKey: 'era1_s20', seeds: s3,
      policy: { prefSkills: ['thermobaric', 'dry_ice', 'ice_storm', 'cyclone'], gunElem: 'fire' },
      expect: { maxWinRate: 0.0 },
    },
    {
      id: 'undergeared_era2_on_s100', group: 'counterplay', stage: 100, profileKey: 'era2_s50', seeds: s3,
      policy: { prefSkills: ['cyclone', 'thermobaric', 'fuel_bomb', 'dry_ice'], gunElem: 'fire' },
      expect: { maxWinRate: 0.0 },
    },
  ];
  return scenarios;
}

if (!isMainThread) {
  for (const job of workerData) {
    parentPort.postMessage(simulateJob(job));
  }
} else {
  const args = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    const [key, inline] = argv[i].replace(/^--?/, '').split('=');
    args[key] = inline ?? (argv[i + 1] && !argv[i + 1].startsWith('-') ? argv[++i] : true);
  }
  if ('help' in args || 'h' in args) {
    console.log('Usage: node scripts/balance.mjs [--seeds=11,42,73,104,135] [--seed-count=5] [--quick] [--output=balance]');
    process.exit(0);
  }

  const quick = Boolean(args.quick);
  const defaultSeeds = [11, 42, 73, 104, 135];
  const seeds = args.seeds
    ? String(args.seeds).split(',').map(Number)
    : args['seed-count']
      ? Array.from({ length: Number(args['seed-count']) }, (_, i) => 11 + 31 * i)
      : defaultSeeds;

  if (!seeds.length || seeds.some((s) => !Number.isInteger(s)) || new Set(seeds).size !== seeds.length) {
    throw new Error('Provide distinct integer seeds.');
  }

  const scenarios = buildMatrix(seeds, quick);
  const jobs = [];
  for (const sc of scenarios) {
    sc.seeds.forEach((seed, idx) => {
      jobs.push({
        id: sc.id,
        group: sc.group,
        stage: sc.stage,
        profileKey: sc.profileKey,
        policy: sc.policy,
        seed,
        checkSave: Boolean(sc.checkSave && idx === 0),
      });
    });
  }

  const t0 = Date.now();
  const rows = [];
  const threads = Math.min(8, availableParallelism(), jobs.length);
  await Promise.all(
    Array.from({ length: threads }, (_, i) => new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), {
        workerData: jobs.filter((_, j) => j % threads === i),
      });
      worker.on('message', (row) => rows.push(row));
      worker.on('error', reject);
      worker.on('exit', (code) => (code ? reject(new Error(`Balance worker exited with code ${code}`)) : resolve()));
    }))
  );

  rows.sort((a, b) => a.stage - b.stage || a.id.localeCompare(b.id) || a.seed - b.seed);
  mkdirSync('artifacts', { recursive: true });
  const outPath = args.out || `artifacts/${args.output || 'balance'}.json`;
  writeFileSync(outPath, `${JSON.stringify({ milestones: MILESTONE_STAGES, elapsedMs: Date.now() - t0, rows }, null, 2)}\n`);

  const byId = new Map();
  for (const r of rows) {
    if (!byId.has(r.id)) byId.set(r.id, []);
    byId.get(r.id).push(r);
  }

  console.log(`\n=== Fencefall v6 200-Stage Balance Verifier (${jobs.length} runs in ${((Date.now() - t0) / 1000).toFixed(2)}s) ===`);
  const gates = [];
  const checkGate = (ok, label, detail) => {
    gates.push(Boolean(ok));
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(32)} ${detail}`);
  };

  for (const sc of scenarios) {
    const list = byId.get(sc.id) || [];
    const wins = list.filter((r) => r.result === 'victory').length;
    const rate = list.length ? wins / list.length : 0;
    const avgWave = (list.reduce((a, r) => a + r.wave, 0) / Math.max(1, list.length)).toFixed(1);
    const avgTime = (list.reduce((a, r) => a + r.time, 0) / Math.max(1, list.length)).toFixed(0);
    const avgHp = (list.reduce((a, r) => a + r.hpPct, 0) / Math.max(1, list.length)).toFixed(0);
    const sample = list[0];
    let ok = list.length > 0;
    if (sc.expect.minWinRate != null) ok &&= rate >= sc.expect.minWinRate;
    if (sc.expect.maxWinRate != null) ok &&= rate <= sc.expect.maxWinRate;
    const detail = `S${String(sc.stage).padEnd(3)} ${wins}/${list.length} wins | ATK ${String(sample.atk).padEnd(5)}(rec ${String(sample.recAtk).padEnd(5)}) | W${avgWave}/20 ${avgTime}s HP=${avgHp}% gun=${sample.gunShare}% boss=${sample.boss || '-'}`;
    checkGate(ok, sc.id, detail);
  }

  // Global invariants across all runs
  checkGate(
    rows.every((r) => r.stalled === 0),
    'no_combat_stalls',
    `stalled=${rows.filter((r) => r.stalled > 0).length}/${rows.length}`
  );
  checkGate(
    rows.filter((r) => r.saveChecked).length >= 2,
    'live_checkpoint_save_import',
    `verified=${rows.filter((r) => r.saveChecked).length} mid-wave saves`
  );
  const coveredStages = new Set(rows.map((r) => r.stage));
  checkGate(
    MILESTONE_STAGES.every((s) => coveredStages.has(s)),
    'all_12_milestones_covered',
    MILESTONE_STAGES.join(',')
  );

  const passed = gates.filter(Boolean).length;
  console.log(`\nSummary: ${passed}/${gates.length} gates passed -> ${outPath}`);
  if (passed !== gates.length) {
    process.exitCode = 1;
  }
}
