// Full campaign proof: no fabricated victories, purchases, external time or idle
// earnings. Every next stage consumes the profile actually earned in the last.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProfile } from '../src/state.js';
import { TOTAL_STAGES, GEAR_SLOTS, SKILL_IDS, CURRENCIES } from '../src/shared.js';
import { getStageSpec, highestUnlockedStage } from '../src/data/expeditions.js';
import { getSlotReinforceCost, getSkillUpgradeCost, getBastionUpgradeCost } from '../src/data/meta-catalog.js';
import { configureDoctrine, DOCTRINE_IDS } from '../src/systems/doctrines.js';
import { autoEquipBestGear, autoFillGemPage } from '../src/systems/progression.js';
import { validateProfile } from '../src/storage.js';
import { fresh, invest, describe } from './doctrines-profile.mjs';
import { fight } from './doctrines-sim.mjs';

function nextPlan(stage, attempt, advised) {
  const spec = getStageSpec(stage);
  const suggested = (advised && spec.advice?.doctrine) || spec.frontier?.doctrine
    || (spec.enemies.some((k) => k === 'armored' || k === 'shield') ? 'breach'
      : spec.enemies.some((k) => k === 'burrower' || k === 'hyena') ? 'guard' : 'arc');
  return DOCTRINE_IDS[(DOCTRINE_IDS.indexOf(suggested) + attempt - 1) % DOCTRINE_IDS.length];
}

function loadout(profile, strategy, stage, attempt) {
  if (strategy === 'standard' || stage === 1) return;
  const id = strategy === 'adaptive' || strategy === 'advised'
    ? nextPlan(stage, attempt, strategy === 'advised') : strategy;
  const page = DOCTRINE_IDS.indexOf(id);
  const result = configureDoctrine(profile, { id, page });
  if (!result.ok) throw Error('Cannot equip ' + id + ' before ' + stage + ': ' + result.reason);
  autoEquipBestGear(profile);
  autoFillGemPage(profile);
}

function balances(profile) {
  return {
    slots: { ...profile.gear.slotLevels }, skills: { ...profile.skills }, wall: profile.bastion.level,
    currencies: { ...profile.currencies },
  };
}

function costLedger(before, profile) {
  const costs = Object.fromEntries(CURRENCIES.map((key) => [key, 0]));
  function add(cost) {
    for (const [k, n] of Object.entries(cost)) costs[k] += n;
  }
  for (const slot of GEAR_SLOTS) {
    for (let n = before.slots[slot]; n < profile.gear.slotLevels[slot]; ++n) add(getSlotReinforceCost(n));
  }
  for (const id of SKILL_IDS) {
    for (let n = before.skills[id]; n < profile.skills[id]; ++n) add(getSkillUpgradeCost(id, n));
  }
  for (let n = before.wall; n < profile.bastion.level; ++n) add(getBastionUpgradeCost(n));
  return {
    training: costs.coins,
    income: profile.currencies.coins - before.currencies.coins + costs.coins,
    spentBlueprints: costs.blueprints, spentManuals: costs.manuals, spentWallMats: costs.wallMats,
  };
}

export function playCareer({
  seed = 11, through = TOTAL_STAGES, strategy = 'adaptive', maxAttempts = 12, check = false,
  buyCrates = true, starter = true, safeSynthesis = false, policy = 'balanced', guided = false, out = null,
} = {}) {
  if (!Number.isInteger(through) || through < 1 || through > TOTAL_STAGES) throw Error('Invalid campaign length');
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 100) throw Error('Invalid retry limit');
  if (!['standard', 'adaptive', 'advised', ...DOCTRINE_IDS].includes(strategy)) throw Error('Invalid strategy');
  let profile = starter ? fresh(seed) : createProfile('zh', { nowMs: 1700000000000 });
  const budget = balances(profile);
  invest(profile, { buyCrates, safeSynthesis });
  const opening = { ...costLedger(budget, profile), ...describe(profile) };
  const rows = [];
  const config = { seed, through, strategy, maxAttempts, check, buyCrates, starter, safeSynthesis, policy, guided };
  if (out) mkdirSync(out, { recursive: true });
  function save() {
    const summary = {
      ...config, cleared: profile.campaign.highestCleared, battles: rows.length,
      losses: rows.filter((r) => r.result === 'defeat').length,
      stalls: rows.filter((r) => r.stalled).length,
      time: Math.round(rows.reduce((t, r) => t + r.duration, 0)),
      earned: opening.income + rows.reduce((t, r) => t + r.income, 0),
      spent: opening.training + rows.reduce((t, r) => t + r.training, 0),
      balance: profile.currencies.coins,
      checks: rows.reduce((total, r) => total + r.checks, 0),
      medals: rows.filter((r) => r.medal).length,
      mastered: Object.keys(profile.blueprints?.mastered || {}).length,
      frontier: profile.campaign.frontierMedals?.length || 0,
    };
    if (summary.balance !== budget.currencies.coins + summary.earned - summary.spent) {
      throw Error('Coin ledger inconsistent');
    }
    const evidence = { summary, opening, rows };
    if (out) {
      const file = resolve(out, strategy + '-' + seed);
      writeFileSync(file + '.json', JSON.stringify(evidence, null, 2));
      writeFileSync(file + '-profile.json', JSON.stringify(profile));
    }
    return evidence;
  }
  for (let stage = 1; stage <= through; ++stage) {
    if (highestUnlockedStage(profile) < stage || profile.campaign.selectedStage !== stage) {
      throw Error('Progression lost before stage ' + stage);
    }
    for (let attempt = 1; attempt <= maxAttempts; ++attempt) {
      loadout(profile, strategy, stage, attempt);
      const before = balances(profile);
      const pre = describe(profile);
      const fightSeed = (seed + 997 * stage + (attempt - 1) * 1000003) >>> 0;
      const style = policy === 'route' ? (profile.doctrines?.active || 'balanced') : policy;
      // A fight taking over 6 minutes counts as a stall. Use the same legal
      // abandon and retry actions as a player instead of fabricating a win.
      const row = fight(profile, stage, fightSeed, style, { check, guided, abandonAt: 360 });
      if (!['victory', 'defeat', 'abandon'].includes(row.result)) throw Error('Unexpected outcome');
      invest(profile, { buyCrates, safeSynthesis });
      const next = validateProfile(profile);
      if (!next.ok) throw Error('S' + stage + ' profile failed validation: ' + next.reason);
      // Reload the canonical stored representation before every attempt.
      profile = next.value;
      const budgetRow = costLedger(before, profile);
      const evidence = { ...row, attempt, ...budgetRow, before: pre, after: describe(profile) };
      rows.push(evidence);
      if (out && (stage % 10 === 0 || row.result !== 'victory' || stage < 6 || stage === through)) {
        console.log(stage, attempt, row.result, row.plan, 'W' + row.wave, row.duration + 's',
          'HP ' + row.minHp + '%', pre.atk + ' ATK', pre.meanSlot + ' slot');
        save();
      }
      if (row.result === 'victory') break;
      if (attempt === maxAttempts) return save();
    }
  }
  return save();
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const arg = Object.fromEntries(process.argv.slice(2).map((s) => s.replace(/^--/, '').split('=')));
  const result = playCareer({
    strategy: arg.strategy || 'adaptive', seed: Number(arg.seed || 11), through: Number(arg.through || TOTAL_STAGES),
    maxAttempts: Number(arg.attempts || 12), out: resolve(arg.out || 'artifacts/career'),
    buyCrates: arg.crates !== 'no', starter: arg.starter !== 'no', check: arg.check === 'yes',
    policy: arg.policy || 'balanced', guided: arg.guided === 'yes', safeSynthesis: arg.safe === 'yes',
  });
  console.log(result.summary);
  if (result.summary.cleared < result.summary.through) process.exitCode = 1;
}
