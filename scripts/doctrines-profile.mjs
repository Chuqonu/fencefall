// Deterministic synthetic profiles. Every material comes from ordinary rewards
// and every upgrade uses a public action. A synthetic clear models income only:
// it does not claim that the chosen build actually won that battle.
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createProfile } from '../src/state.js';
import { GEAR_SLOTS, TOTAL_STAGES } from '../src/shared.js';
import { SUPPLY_CRATES } from '../src/data/meta-catalog.js';
import {
  autoEquipBestGear, autoFillGemPage, autoSynthesizeAllGems, previewGemSynthesis, applyGemSynthesis,
  claimChapterStarChest, claimMission, claimStageKeyMilestone, claimStarterPack,
  computeMetaStats, getMissionStates, getUnlockedSkills, openSupplyCrate,
  reinforceGearSlot, salvageAllLowerGear, settleRun, upgradeBastion, upgradeSkill,
} from '../src/systems/progression.js';
import { validateProfile } from '../src/storage.js';

const REAL_TIME = 1700000000000;
const RESEARCH = ['gun', 'thermobaric', 'electro_pierce', 'dry_ice', 'cyclone', 'high_energy_ray'];
export function fresh(seed = 11) {
  const p = createProfile('zh', { nowMs: REAL_TIME });
  p.metaRng = (seed * 13831 + 3377) >>> 0;
  claimStarterPack(p);
  return p;
}

export function invest(p, { buyCrates = true, skills = RESEARCH, keepGear = false, trainWall = true, safeSynthesis = false } = {}) {
  const stage = p.campaign.highestCleared;
  for (const mission of getMissionStates(p)) {
    if (mission.claimable) claimMission(p, mission.id);
  }
  if (stage > 0) {
    for (const n of [10, 20, 30]) claimChapterStarChest(p, Math.floor((stage - 1) / 10), n);
    if (stage % 5 === 0) claimStageKeyMilestone(p, stage);
  }
  if (buyCrates) {
    for (const [currency, tier, unit] of [
      ['keys', 'ordinary', SUPPLY_CRATES.ordinary.costKeys],
      ['diamonds', 'radiant', SUPPLY_CRATES.radiant.costDiamonds],
    ]) {
      while (unit > 0 && p.currencies[currency] >= unit) {
        if (!openSupplyCrate(p, tier, Math.min(10, Math.floor(p.currencies[currency] / unit)), { currency }).ok) break;
      }
    }
  }
  autoEquipBestGear(p);
  autoFillGemPage(p);
  if (stage % 5 === 0) {
    if (!keepGear) salvageAllLowerGear(p);
    if (safeSynthesis) {
      // Match the review dialog, including reserve choices on all routes.
      const expected = previewGemSynthesis(p);
      if (expected.ok) {
        const result = applyGemSynthesis(p, { expected });
        if (!result.ok) throw Error('Confirmed synthesis failed: ' + result.reason);
      } else if (!['emptyGems', 'insufficientGems'].includes(expected.reason)) {
        throw Error('Invalid synthesis forecast: ' + expected.reason);
      }
    } else autoSynthesizeAllGems(p);
    autoFillGemPage(p);
  }
  const unlocked = getUnlockedSkills(p);
  const studied = skills.filter((id) => unlocked.includes(id));
  // Skills grow towards a target. The wall and all six slots share remaining funds.
  const skillGoal = Math.min(31, 2 + Math.ceil(stage * .26));
  const wallGoal = Math.min(120, Math.ceil(p.commander.level * .82));
  const priority = ['helmet', 'gloves', 'bracer', 'boots', 'armor', 'pants'];
  let changed;
  do {
    changed = false;
    for (const id of studied) {
      if (p.skills[id] < skillGoal && upgradeSkill(p, id).ok) changed = true;
    }
    if (trainWall && p.bastion.level < wallGoal && upgradeBastion(p).ok) changed = true;
    const order = priority.slice().sort((a, b) => p.gear.slotLevels[a] - p.gear.slotLevels[b]);
    for (const slot of order) {
      if (reinforceGearSlot(p, slot).ok) changed = true;
    }
  } while (changed);
  return p;
}

export function simulatedClear(profile, stage, seed = 11, stars = 2) {
  const state = {
    stageNumber: stage,
    seed: (seed + stage * 997) >>> 0,
    runId: `model-${seed}-${stage}`,
    difficulty: 'normal',
    phase: 'victory',
    kills: 200 + 3 * stage,
    time: 120,
    wave: { current: 20, cleared: 20 },
    fence: { hp: [0, 25, 75, 100][stars], maxHp: 100 },
  };
  return settleRun(profile, state);
}

export function describe(p) {
  const stats = computeMetaStats(p);
  return {
    through: p.campaign.highestCleared,
    commander: p.commander.level,
    meanSlot: +(GEAR_SLOTS.reduce((sum, slot) => sum + p.gear.slotLevels[slot], 0) / GEAR_SLOTS.length).toFixed(1),
    wall: p.bastion.level,
    gun: p.skills.gun,
    atk: stats.baseAtk,
    hp: stats.wallMaxHp,
    power: stats.combatPower,
    coins: p.currencies.coins,
    blueprints: p.currencies.blueprints,
    manuals: p.currencies.manuals,
    wallMats: p.currencies.wallMats,
    gems: p.gems.bag.length,
    gear: p.gear.bag.length,
  };
}

export function buildJourney({ through = 200, seed = 11, stars = 2, ...options } = {}) {
  if (!Number.isInteger(through) || through < 0 || through > TOTAL_STAGES) throw Error('Invalid campaign length');
  const p = fresh(seed);
  invest(p, options);
  for (let stage = 1; stage <= through; ++stage) {
    simulatedClear(p, stage, seed, stars);
    invest(p, options);
    options.onStage?.(p, stage);
  }
  const validation = validateProfile(p);
  if (!validation.ok) throw Error(validation.reason);
  return p;
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const arg = Object.fromEntries(process.argv.slice(2).map((raw) => raw.replace(/^--/, '').split('=')));
  const seed = Number(arg.seed || 11);
  const through = Number(arg.through || 200);
  const stars = Number(arg.stars || 2);
  const rows = [];
  const out = resolve(arg.out || 'artifacts/doctrines');
  mkdirSync(out, { recursive: true });
  const p = buildJourney({
    through, seed, stars, buyCrates: arg.crates !== 'no', safeSynthesis: arg.safe === 'yes',
    onStage: (q, stage) => {
      if (stage <= 5 || stage === through || stage % 10 === 0) rows.push(describe(q));
    },
  });
  console.table(rows);
  writeFileSync(resolve(out, `stage-${through}-seed-${seed}-stars-${stars}.json`), JSON.stringify(p));
  writeFileSync(resolve(out, `income-${through}-seed-${seed}-stars-${stars}.json`), JSON.stringify(rows, null, 2));
}
