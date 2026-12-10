// Headless 200-Stage Balance Verifier for Fencefall v6 (1:1 《向僵尸开炮》).
// Uses the exact same engine, legal draft/reroll/roulette actions, meta-progression APIs,
// and 60Hz fixed simulation clock as the browser UI.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  createProfile,
  createRun,
  prepare,
  step,
  takeEvents,
  exportRun,
  chooseDraft,
  rerollDraft,
  claimEliteRoulette,
} from '../src/engine.js';
import {
  claimStarterPack,
  computeMetaStats,
  createGearItem,
  equipGearItem,
  createGemItem,
  equipGem,
  reinforceGearSlot,
  upgradeSkill,
  upgradeBastion,
  openSupplyCrate,
} from '../src/systems/progression.js';
import { exportSave, importSave } from '../src/storage.js';
import { getStageSpec } from '../src/data/expeditions.js';
import { GEAR_SLOTS, SKILL_IDS } from '../src/shared.js';

const MILESTONE_STAGES = [1, 5, 10, 15, 20, 35, 40, 45, 50, 100, 150, 200];

function buildProfile(spec) {
  if (spec.kind === 'fresh') {
    return createProfile();
  }
  if (spec.kind === 'starter_raw') {
    const p = createProfile();
    claimStarterPack(p);
    return p;
  }
  if (spec.kind === 'starter_spent') {
    const p = createProfile();
    claimStarterPack(p);
    // Spend all starter pack resources realistically before attempting higher stages
    for (const slot of GEAR_SLOTS) reinforceGearSlot(p, slot);
    upgradeSkill(p, 'gun');
    upgradeSkill(p, 'thermobaric');
    upgradeBastion(p);
    openSupplyCrate(p, 'ordinary', 1, { currency: 'keys' });
    openSupplyCrate(p, 'ordinary', 1, { currency: 'keys' });
    const used = Object.fromEntries(GEAR_SLOTS.map((s) => [s, 0]));
    for (const g of p.gems.bag) {
      if (used[g.slot] < 5) {
        const res = equipGem(p, g.slot, used[g.slot], g.id);
        if (res.ok) used[g.slot] += 1;
      }
    }
    return p;
  }
  // Era-progressed profile built strictly via authentic progression APIs
  const p = createProfile();
  p.commander.level = spec.cmdLv;
  p.bastion.level = spec.bastionLv;
  for (const slot of GEAR_SLOTS) {
    p.gear.slotLevels[slot] = spec.slotLv;
    const item = createGearItem(p, { slot, tier: spec.gearTier, rarity: spec.rarity });
    equipGearItem(p, item.id);
  }
  for (const id of SKILL_IDS) {
    p.skills[id] = id === 'gun' ? Math.min(30, spec.gunLv ?? spec.skillLv) : spec.skillLv;
  }
  if (spec.extraSkills) {
    for (const [id, lv] of Object.entries(spec.extraSkills)) {
      p.skills[id] = lv;
    }
  }
  const used = Object.fromEntries(GEAR_SLOTS.map((s) => [s, 0]));
  for (const [slot, affixId, rarity] of spec.gems || []) {
    const gem = createGemItem(p, { slot, rarity, affixId });
    if (gem && used[slot] < 5) {
      const res = equipGem(p, slot, used[slot], gem.id);
      if (res.ok) used[slot] += 1;
    }
  }
  return p;
}

const PROFILES = {
  fresh: { kind: 'fresh' },
  starter_raw: { kind: 'starter_raw' },
  starter_spent: { kind: 'starter_spent' },
  era1_s5: {
    kind: 'era',
    cmdLv: 5, slotLv: 5, gearTier: 1, rarity: 'fine', skillLv: 3, bastionLv: 5,
    gems: [['helmet', 'crit_rate', 'rare'], ['armor', 'wall_immunity', 'fine'], ['gloves', 'elem_fire_dmg', 'fine']],
  },
  era1_s10: {
    kind: 'era',
    cmdLv: 10, slotLv: 10, gearTier: 1, rarity: 'rare', skillLv: 6, bastionLv: 10,
    gems: [['helmet', 'crit_rate', 'rare'], ['armor', 'gun_volley', 'rare'], ['gloves', 'gun_pierce', 'rare'], ['boots', 'wall_immunity', 'rare']],
  },
  era1_s15: {
    kind: 'era',
    cmdLv: 15, slotLv: 15, gearTier: 2, rarity: 'rare', skillLv: 8, bastionLv: 15,
    gems: [['helmet', 'crit_rate', 'epic'], ['armor', 'gun_volley', 'rare'], ['gloves', 'gun_pierce', 'rare'], ['boots', 'wall_immunity', 'rare']],
  },
  era1_s20: {
    kind: 'era',
    cmdLv: 20, slotLv: 20, gearTier: 2, rarity: 'epic', skillLv: 10, bastionLv: 20,
    gems: [
      ['helmet', 'crit_rate', 'epic'],
      ['armor', 'gun_volley', 'epic'],
      ['gloves', 'gun_pierce', 'epic'],
      ['bracer', 'elite_boss_dmg', 'epic'],
      ['boots', 'wall_immunity', 'epic'],
    ],
  },
  era2_s35: {
    kind: 'era',
    cmdLv: 28, slotLv: 28, gearTier: 4, rarity: 'epic', skillLv: 14, bastionLv: 30,
    gems: [
      ['helmet', 'crit_rate', 'epic'],
      ['armor', 'gun_volley', 'epic'],
      ['gloves', 'gun_pierce', 'epic'],
      ['bracer', 'elite_boss_dmg', 'epic'],
      ['pants', 'elem_ice_dmg', 'epic'],
      ['boots', 'wall_immunity', 'epic'],
    ],
  },
  era2_s35_phys: {
    // Same Era-2 power, Gun Lv.10 (<14 so no elemental bullet bypass) for pure-physical trap check
    kind: 'era',
    cmdLv: 28, slotLv: 28, gearTier: 4, rarity: 'epic', skillLv: 14, gunLv: 10, bastionLv: 30,
    gems: [
      ['helmet', 'crit_rate', 'epic'],
      ['armor', 'gun_volley', 'epic'],
      ['gloves', 'gun_pierce', 'epic'],
      ['bracer', 'elite_boss_dmg', 'epic'],
      ['pants', 'elem_phys_dmg', 'epic'],
      ['boots', 'wall_immunity', 'epic'],
    ],
  },
  era2_s40: {
    kind: 'era',
    cmdLv: 32, slotLv: 32, gearTier: 4, rarity: 'epic', skillLv: 14, bastionLv: 34,
    gems: [
      ['helmet', 'crit_rate', 'epic'],
      ['armor', 'gun_volley', 'epic'],
      ['gloves', 'gun_pierce', 'epic'],
      ['bracer', 'elite_boss_dmg', 'epic'],
      ['pants', 'elem_phys_dmg', 'epic'],
      ['boots', 'wall_immunity', 'epic'],
    ],
  },
  era2_s45: {
    kind: 'era',
    cmdLv: 38, slotLv: 38, gearTier: 5, rarity: 'epic', skillLv: 16, bastionLv: 38,
    gems: [
      ['helmet', 'crit_rate', 'epic'],
      ['armor', 'gun_volley', 'epic'],
      ['gloves', 'gun_pierce', 'epic'],
      ['bracer', 'elite_boss_dmg', 'epic'],
      ['pants', 'elem_elec_dmg', 'epic'],
      ['boots', 'wall_immunity', 'epic'],
    ],
  },
  era2_s50: {
    kind: 'era',
    cmdLv: 44, slotLv: 44, gearTier: 5, rarity: 'legendary', skillLv: 18, bastionLv: 44,
    gems: [
      ['helmet', 'crit_rate', 'legendary'],
      ['armor', 'gun_volley', 'legendary'],
      ['gloves', 'gun_pierce', 'legendary'],
      ['bracer', 'elite_boss_dmg', 'legendary'],
      ['pants', 'elem_fire_dmg', 'legendary'],
      ['boots', 'wall_immunity', 'legendary'],
    ],
  },
  era3_s100: {
    kind: 'era',
    cmdLv: 96, slotLv: 96, gearTier: 10, rarity: 'mythic', skillLv: 24, bastionLv: 80,
    gems: [
      ['helmet', 'crit_rate', 'mythic'], ['helmet', 'opening_draft', 'mythic'], ['helmet', 'wall_immunity', 'mythic'],
      ['armor', 'gun_volley', 'mythic'], ['armor', 'per_skill_dmg', 'mythic'], ['armor', 'skill_cdr', 'mythic'],
      ['gloves', 'gun_pierce', 'mythic'], ['gloves', 'crit_max_hp', 'mythic'], ['gloves', 'crit_rate', 'mythic'],
      ['bracer', 'elite_boss_dmg', 'mythic'], ['bracer', 'ignore_resist', 'mythic'], ['bracer', 'crit_max_hp', 'mythic'],
      ['pants', 'instakill', 'mythic'], ['pants', 'wind_pct_burn', 'mythic'], ['pants', 'crit_max_hp', 'mythic'],
      ['boots', 'teleport', 'mythic'], ['boots', 'wall_immunity', 'mythic'], ['boots', 'wave_heal', 'mythic'],
    ],
  },
  era4_s150: {
    kind: 'era',
    cmdLv: 125, slotLv: 125, gearTier: 15, rarity: 'supreme', skillLv: 28, bastionLv: 105,
    gems: [
      ['helmet', 'hit_max_hp', 'supreme'], ['helmet', 'crit_rate', 'supreme'], ['helmet', 'opening_draft', 'supreme'], ['helmet', 'skill_cdr', 'supreme'], ['helmet', 'wall_immunity', 'supreme'],
      ['armor', 'gun_volley', 'supreme'], ['armor', 'elec_pct_burn', 'supreme'], ['armor', 'skill_cdr', 'supreme'], ['armor', 'freeze_burn_stacks', 'supreme'], ['armor', 'wall_immunity', 'supreme'],
      ['gloves', 'thermo_pct_burn', 'supreme'], ['gloves', 'crit_max_hp', 'supreme'], ['gloves', 'gun_pierce', 'supreme'], ['gloves', 'crit_rate', 'supreme'], ['gloves', 'wall_immunity', 'supreme'],
      ['bracer', 'ignore_resist', 'supreme'], ['bracer', 'crit_max_hp', 'supreme'], ['bracer', 'crit_rate', 'supreme'], ['bracer', 'debuff_duration', 'supreme'], ['bracer', 'wall_immunity', 'supreme'],
      ['pants', 'instakill', 'supreme'], ['pants', 'wind_pct_burn', 'supreme'], ['pants', 'crit_max_hp', 'supreme'], ['pants', 'crit_rate', 'supreme'], ['pants', 'wall_immunity', 'supreme'],
      ['boots', 'teleport', 'supreme'], ['boots', 'wall_immunity', 'supreme'], ['boots', 'wave_heal', 'supreme'], ['boots', 'skill_cdr', 'supreme'], ['boots', 'thermo_burn_zone', 'supreme'],
    ],
  },
  era5_s200: {
    kind: 'era',
    cmdLv: 150, slotLv: 150, gearTier: 20, rarity: 'supreme', skillLv: 31, gunLv: 30, bastionLv: 120,
    gems: [
      ['helmet', 'hit_max_hp', 'supreme'], ['helmet', 'crit_rate', 'supreme'], ['helmet', 'opening_draft', 'supreme'], ['helmet', 'skill_cdr', 'supreme'], ['helmet', 'wall_immunity', 'supreme'],
      ['armor', 'gun_volley', 'supreme'], ['armor', 'elec_pct_burn', 'supreme'], ['armor', 'skill_cdr', 'supreme'], ['armor', 'freeze_burn_stacks', 'supreme'], ['armor', 'wall_immunity', 'supreme'],
      ['gloves', 'thermo_pct_burn', 'supreme'], ['gloves', 'crit_max_hp', 'supreme'], ['gloves', 'gun_pierce', 'supreme'], ['gloves', 'crit_rate', 'supreme'], ['gloves', 'wall_immunity', 'supreme'],
      ['bracer', 'ignore_resist', 'supreme'], ['bracer', 'crit_max_hp', 'supreme'], ['bracer', 'crit_rate', 'supreme'], ['bracer', 'debuff_duration', 'supreme'], ['bracer', 'wall_immunity', 'supreme'],
      ['pants', 'instakill', 'supreme'], ['pants', 'wind_pct_burn', 'supreme'], ['pants', 'crit_max_hp', 'supreme'], ['pants', 'crit_rate', 'supreme'], ['pants', 'wall_immunity', 'supreme'],
      ['boots', 'teleport', 'supreme'], ['boots', 'wall_immunity', 'supreme'], ['boots', 'wave_heal', 'supreme'], ['boots', 'skill_cdr', 'supreme'], ['boots', 'thermo_burn_zone', 'supreme'],
    ],
  },
};

function scoreCard(card, policy) {
  const {
    prefSkills = ['thermobaric', 'dry_ice', 'electro_pierce', 'high_energy_ray'],
    avoidSkills = [],
    gunElem = null,
    preferGun = true,
    truePctPriority = false,
  } = policy;

  if (avoidSkills.includes(card.skillId)) return -500;
  const wantElem = (el) => (Array.isArray(gunElem) ? gunElem.includes(el) : gunElem === el);
  if (card.id === 'gun_fire_bullet') return wantElem('fire') ? 240 : -300;
  if (card.id === 'gun_electro_bullet') return wantElem('electric') ? 240 : -300;
  if (card.id === 'gun_cryo_bullet') return wantElem('ice') ? 240 : -300;

  if (card.kind === 'learn') {
    const idx = prefSkills.indexOf(card.skillId);
    if (idx >= 0) return (truePctPriority ? 300 : 195) - idx * 15;
    return -80;
  }

  if (card.skillId === 'gun') {
    if (!preferGun) return -120;
    const gunWeights = {
      gun_volley: 145,
      gun_burst: 140,
      gun_split_4: 136,
      gun_split_2: 130,
      gun_pierce: 126,
      gun_split_blast: 124,
      gun_explosive: 120,
      gun_dmg_amp: 116,
      gun_rapid_fire: 114,
      gun_cryo_shards: 118,
      gun_pierce_bounce: 112,
      gun_ricochet: 108,
      gun_sub_amp: 104,
      gun_explosive_amp: 104,
    };
    return gunWeights[card.id] ?? 80;
  }

  const idx = prefSkills.indexOf(card.skillId);
  const base = idx >= 0 ? (truePctPriority ? 165 : 125) - idx * 8 : -20;
  return base + (card.tier || 1) * 20;
}

function chooseBestDraft(state, policy) {
  const pick = () => {
    let bestIdx = 0;
    let bestScore = -1e9;
    const opts = state.draft?.options || [];
    for (let i = 0; i < opts.length; i += 1) {
      const sc = scoreCard(opts[i], policy);
      if (sc > bestScore) {
        bestScore = sc;
        bestIdx = i;
      }
    }
    return { bestIdx, bestScore };
  };

  let { bestIdx, bestScore } = pick();
  const rerollFloor = policy.truePctPriority ? 200 : 60;
  while (
    bestScore < rerollFloor
    && (!policy.truePctPriority || state.learnedSkills.length < 2)
    && state.rerollsLeft > 0
  ) {
    if (!rerollDraft(state).ok) break;
    ({ bestIdx, bestScore } = pick());
  }
  const chosen = chooseDraft(state, bestIdx);
  if (!chosen.ok) {
    throw new Error(`Invalid draft pick on stage ${state.stageNumber}: ${chosen.reason}`);
  }
}

function simulateJob(job) {
  const profile = buildProfile(job.profileSpec ?? PROFILES[job.profileKey]);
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
  let bossSpawnAt = null;
  let bossKilledAt = null;
  let bossReachedWall = false;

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

    for (let i = prevEventLen; i < state.events.length; i += 1) {
      const ev = state.events[i];
      if (ev.type === 'boss_spawn') bossSpawnAt = state.time;
      if (ev.type === 'enemy_kill' && ev.isBoss) bossKilledAt = state.time;
      if (ev.type === 'elite_reward') roulettes += 1;
    }
    if (bossSpawnAt !== null && !bossReachedWall) {
      bossReachedWall = state.enemies.some((enemy) => enemy.isBoss && enemy.attacking);
    }
    takeEvents(state);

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
    targetPowerRatio: job.powerRatio ?? null,
    actualPowerRatio: Number((meta.combatPower / spec.recPower).toFixed(3)),
    bossSpawned: bossSpawnAt !== null,
    bossReachedWall: bossSpawnAt === null ? null : bossReachedWall,
    bossKillSeconds: bossSpawnAt !== null && bossKilledAt !== null ? Number((bossKilledAt - bossSpawnAt).toFixed(2)) : null,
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
      expect: { counterScenario: 'era2_s35_harvester' },
    },
    {
      id: 'wrong_s40_elem_only', group: 'counterplay', stage: 40, profileKey: 'era2_s40', seeds: s3,
      policy: {
        prefSkills: ['dry_ice', 'ice_storm', 'electro_pierce', 'high_energy_ray'],
        avoidSkills: ['armored_car', 'drone', 'airstrike'],
        gunElem: ['ice', 'fire', 'electric'],
        preferGun: false,
      },
      expect: { counterScenario: 'era2_s40_elem_breaker' },
    },
    {
      id: 'wrong_s45_fire_ice_only', group: 'counterplay', stage: 45, profileKey: 'era2_s45', seeds: s3,
      policy: {
        prefSkills: ['thermobaric', 'fuel_bomb', 'dry_ice', 'ice_storm'],
        avoidSkills: ['electro_pierce', 'arc_electron', 'high_energy_ray', 'guided_laser', 'armored_car', 'drone', 'airstrike', 'cyclone', 'air_blade'],
        gunElem: ['fire', 'ice'],
        preferGun: false,
      },
      expect: { counterScenario: 'era2_s45_flame_overlord' },
    },
    {
      id: 'wrong_s50_elec_energy_only', group: 'counterplay', stage: 50, profileKey: 'era2_s50', seeds: s3,
      policy: {
        prefSkills: ['electro_pierce', 'arc_electron', 'high_energy_ray', 'guided_laser'],
        avoidSkills: ['thermobaric', 'fuel_bomb', 'dry_ice', 'ice_storm', 'armored_car', 'drone', 'airstrike', 'cyclone', 'air_blade'],
        gunElem: 'electric',
        preferGun: false,
      },
      expect: { counterScenario: 'era2_s50_storm_vanguard' },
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

// Pair both strategies with an identical, reproducible profile for each power band.
// Estimate attainable profiles using integer levels and actual gear, never a post-hoc stat multiplier.
function readinessScenarios(matrix, seeds) {
  const cases = [];
  const fixtures = [];
  for (let level = 1; level <= 60; level += 1) {
    const spec = { cmdLv: Math.max(10, level), slotLv: level, bastionLv: level,
      skillLv: Math.min(14, Math.max(1, level)), gunLv: 14, gearTier: 1, rarity: 'rare' };
    fixtures.push({ spec, power: computeMetaStats(buildProfile(spec)).combatPower });
  }
  for (const stage of [35, 40, 45, 50]) {
    const recommended = getStageSpec(stage).recPower;
    for (const powerRatio of [0.8, 1, 1.2]) {
      const target = recommended * powerRatio;
      const nearest = fixtures.reduce((a, b) => Math.abs(a.power - target) < Math.abs(b.power - target) ? a : b);
      for (const strategy of ['recommended', 'resisted']) {
        const template = matrix.find((entry) => entry.stage === stage &&
          (strategy === 'recommended' ? entry.group === 'era_clear' : entry.id.startsWith('wrong_')));
        cases.push({ id: `stage_${stage}_${powerRatio}_${strategy}`, group: strategy, stage,
          profileSpec: nearest.spec, powerRatio, policy: template.policy, seeds });
      }
    }
  }
  return cases;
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
    console.log('Usage: node scripts/balance.mjs [--seeds=11,42,73,104,135] [--seed-count=5] [--quick] [--readiness] [--output=balance]');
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

  const matrix = buildMatrix(seeds, quick);
  const readiness = Boolean(args.readiness);
  const scenarios = readiness ? readinessScenarios(matrix, quick ? seeds.slice(0, 1) : seeds) : matrix;
  const jobs = [];
  for (const sc of scenarios) {
    sc.seeds.forEach((seed, idx) => {
      jobs.push({
        id: sc.id,
        group: sc.group,
        stage: sc.stage,
        profileKey: sc.profileKey,
        profileSpec: sc.profileSpec,
        powerRatio: sc.powerRatio,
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
  const outPath = args.out || `artifacts/${args.output || (readiness ? 'readiness' : 'balance')}.json`;
  writeFileSync(outPath, `${JSON.stringify({ milestones: readiness ? [35, 40, 45, 50] : MILESTONE_STAGES, elapsedMs: Date.now() - t0, rows }, null, 2)}\n`);

  const byId = new Map();
  for (const r of rows) {
    if (!byId.has(r.id)) byId.set(r.id, []);
    byId.get(r.id).push(r);
  }

  if (readiness) {
    for (const [id, list] of byId) {
      const kills = list.map((row) => row.bossKillSeconds).filter(Number.isFinite);
      const bossTime = kills.length ? (kills.reduce((sum, n) => sum + n, 0) / kills.length).toFixed(1) + 's' : '—';
      const spawned = list.filter((row) => row.bossSpawned).length;
      const touched = list.filter((row) => row.bossReachedWall).length;
      const averageWave = list.reduce((sum, row) => sum + row.wave, 0) / list.length;
      const averageHp = list.reduce((sum, row) => sum + row.hpPct, 0) / list.length;
      console.log(`${id}  power=${list[0].actualPowerRatio}×  wins=${list.filter((r) => r.result === 'victory').length}/${list.length}  wave=${averageWave.toFixed(1)}  bossReached=${spawned}/${list.length}  bossTTK=${bossTime} (n=${kills.length})  bossAtWall=${touched}/${spawned}  wall=${averageHp.toFixed(1)}%`);
    }
    console.log(outPath);
    process.exit(0);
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
    if (sc.expect.counterScenario) {
      // A high-power build may beat a resisted boss. Compare time against its matching seed;
      // a defeat counts as a slower clear only when the recommended strategy actually beat the boss.
      const counters = byId.get(sc.expect.counterScenario) || [];
      const slower = list.filter((r) => {
        const matched = counters.find((c) => c.seed === r.seed);
        return matched?.bossKillSeconds != null && (r.result === 'defeat' ||
          (r.bossKillSeconds != null && r.bossKillSeconds > matched.bossKillSeconds));
      }).length;
      ok &&= slower > list.length / 2;
    }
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
