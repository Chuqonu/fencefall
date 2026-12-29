// Alternative legal investments on otherwise identical two-star campaign
// income. No daily income, sweep rewards, external time or generated gear.
// Unlock-driven mission rewards may differ if an entire activity is skipped.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GEAR_SLOTS, SKILL_IDS, TOTAL_STAGES } from '../src/shared.js';
import { getStageSpec } from '../src/data/expeditions.js';
import {
  getBastionUpgradeCost, getSkillUpgradeCost, getSlotReinforceCost,
} from '../src/data/meta-catalog.js';
import { configureDoctrine } from '../src/systems/doctrines.js';
import {
  autoEquipBestGear, autoFillGemPage, clearGemPage, computeMetaStats,
} from '../src/systems/progression.js';
import { validateProfile } from '../src/storage.js';
import { describe } from './doctrines-profile.mjs';
import { fight, syntheticStarts } from './doctrines-sim.mjs';

const options = Object.fromEntries(process.argv.slice(2).map((s) => s.replace(/^--/, '').split('=')));
const stages = (options.stages || '5,20,50,66,100,150,175,199,200,201,210,230,250,260').split(',').map(Number);
const seeds = (options.seeds || '11,42,73').split(',').map(Number);
const root = resolve(options.out || '../scratch/progression/allocations');
assert.ok(stages.every((n) => Number.isInteger(n) && n >= 2 && n <= TOTAL_STAGES));
assert.ok(seeds.every(Number.isInteger));
const variants = {
  balanced: {},
  noWall: { trainWall: false },
  gunOnly: { skills: ['gun'] },
  noResearch: { skills: [] },
  allResearch: { skills: SKILL_IDS },
  emptyPage: { empty: true },
};
mkdirSync(root, { recursive: true });

function investment(p) {
  const expense = { armor: 0, research: 0, slots: 0, manuals: 0, wallMats: 0, blueprints: 0 };
  for (const part of GEAR_SLOTS) {
    for (let i = 0; i < p.gear.slotLevels[part]; ++i) {
      const cost = getSlotReinforceCost(i);
      expense.slots += cost.coins;
      expense.blueprints += cost.blueprints;
    }
  }
  for (const skill of SKILL_IDS) {
    for (let i = 1; i < p.skills[skill]; ++i) {
      const cost = getSkillUpgradeCost(skill, i);
      expense.research += cost.coins;
      expense.manuals += cost.manuals;
    }
  }
  for (let i = 1; i < p.bastion.level; ++i) {
    const cost = getBastionUpgradeCost(i);
    expense.armor += cost.coins;
    expense.wallMats += cost.wallMats;
  }
  expense.total = expense.armor + expense.research + expense.slots;
  return expense;
}

const rows = [];
for (const seed of seeds) {
  const reference = syntheticStarts(stages, seed, 2);
  for (const [policy, params] of Object.entries(variants)) {
    const starts = policy === 'balanced' || params.empty ? reference : syntheticStarts(stages, seed, 2, params);
    for (const stage of stages) {
      const p = structuredClone(starts.get(stage));
      const spec = getStageSpec(stage);
      const id = spec.advice?.doctrine || spec.frontier?.doctrine || 'breach';
      assert.ok(configureDoctrine(p, { id }).ok);
      autoEquipBestGear(p);
      autoFillGemPage(p);
      if (params.empty) assert.ok(clearGemPage(p).ok);
      const equipped = Object.values(p.gems.pages[p.gems.activePageIndex].sockets)
        .reduce((n, list) => n + list.filter(Boolean).length, 0);
      if (params.empty) assert.equal(equipped, 0);
      const stats = computeMetaStats(p);
      const start = describe(p);
      const spent = investment(p);
      const run = fight(p, stage, seed, 'balanced', { check: options.check === 'yes', abandonAt: 360 });
      assert.ok(validateProfile(p).ok);
      rows.push({
        stage, seed, policy, route: id, start, spent, equipped, cdr: stats.cdr,
        crit: stats.critChance, critDamage: stats.critDamage, opening: stats.openingExtraDrafts,
        result: run.result, wave: run.wave, seconds: run.duration, firstPick: run.firstPick,
        cards: run.drafts, interruptions: run.pauses, stars: run.stars, minHpPct: run.minHp,
        gunShare: run.gun, skills: run.skills, od: run.od, checks: run.checks,
      });
    }
    writeFileSync(resolve(root, 'allocations.json'), JSON.stringify({ stages, seeds, rows }));
    console.log(seed, policy, rows.length);
  }
}
