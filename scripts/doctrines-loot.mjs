// Seeded settlement audit, not a win-rate simulation. The synthetic states
// are three-star clears on a previously won map. Neither real time nor a
// service participates in the sweep, patrol or repeat-clear comparison.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createProfile } from '../src/state.js';
import { RARITIES, SKILL_IDS, STAGES_PER_CHAPTER, TOTAL_STAGES } from '../src/shared.js';
import {
  MAX_SWEEPS_PER_DAY, RARITY_INDEX, getSkillMaxMetaLevel, getSkillUpgradeCost,
} from '../src/data/meta-catalog.js';
import {
  configureDoctrine, DOCTRINE_IDS, DOCTRINES, getDoctrineGoal, getDoctrineRewardPreview,
} from '../src/systems/doctrines.js';
import {
  getPatrolPendingRewards, performQuickSweep, getStageBaseRewards, settleRun,
} from '../src/systems/progression.js';

const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
const out = resolve(args.out || '../scratch/progression/loot');
const samples = Number(args.samples || 64);
const stages = (args.stages || '1,10,20,50,66,80,100,150,151,200,201,210,260,300').split(',').map(Number);
const nowMs = 1700000000000;
assert.ok(Number.isInteger(samples) && samples > 0 && samples <= 1000);
assert.ok(stages.every((n) => Number.isInteger(n) && n >= 1 && n <= TOTAL_STAGES));
mkdirSync(out, { recursive: true });

function fixture(stage, id, seed) {
  const p = createProfile('zh', { nowMs });
  p.commander.level = 150;
  p.campaign.highestCleared = p.campaign.selectedStage = stage;
  p.campaign.firstCleared['stage_' + stage] = true;
  p.campaign.stars['stage_' + stage] = 3;
  p.metaRng = (seed * 13831 + 3377) >>> 0;
  assert.ok(configureDoctrine(p, { id }).ok);
  return p;
}

function rewardOnly(stage, id, seed, mode) {
  const p = fixture(stage, id, seed);
  const route = p.doctrines.routes[id];
  const firstInChapter = 1 + STAGES_PER_CHAPTER * Math.floor((stage - 1) / STAGES_PER_CHAPTER);
  const otherStages = Array.from({ length: STAGES_PER_CHAPTER }, (_, i) => firstInChapter + i).filter((n) => n !== stage);
  // Each comparison assumes this chapter is accessible. Prior medals need
  // not follow numeric order because cleared maps remain replayable.
  p.campaign.highestCleared = firstInChapter + STAGES_PER_CHAPTER - 1;
  route.stages = otherStages.slice(0, mode === 'fifth' ? 4 : mode === 'tenth' ? 9 : 0);
  const target = getDoctrineRewardPreview(p, id, stage);
  if (mode === 'repeat') route.stages.push(stage);
  const { key, target: threshold } = getDoctrineGoal(id, stage);
  const value = key === 'elements' || key.endsWith('Waves') ? (1 << threshold) - 1 : threshold;
  const state = {
    stageNumber: stage, runId: 'sample-' + stage + '-' + id + '-' + seed + '-' + mode,
    phase: 'victory', difficulty: 'normal', time: 120, kills: 200 + stage * 3, seed,
    wave: { current: 20, cleared: 20 }, fence: { hp: 100, maxHp: 100 },
    metaStats: { doctrine: { id, picks: [0, 0, 0, 0] } },
    systems: { doctrine: { [key]: value } },
    learnedSkills: DOCTRINES.guard.skills.slice(), overdrive: { uses: 4 },
    upgrades: { gun_burst: 1, gun_volley: 1, gun_pierce: 1, gun_dmg_amp: 1, gun_split_2: 1, gun_split_4: 1 },
  };
  const paid = settleRun(p, state);
  assert.ok(!paid.isFirstClear && paid.stars === 3);
  assert.equal(paid.doctrine.isNew, mode !== 'repeat');
  if (mode !== 'repeat') {
    assert.equal(paid.gemDrops[0].affixId, target.affixId);
    assert.ok(RARITY_INDEX[paid.gemDrops[0].rarity] >= RARITY_INDEX[target.gemRarity]);
  }
  return { coins: paid.coins, gems: paid.gemDrops, gear: paid.gearDrops, target };
}

function group() {
  return {
    count: 0, gems: 0, parts: 0, coins: 0, matching: 0, exactFocus: 0, mythicOrBetter: 0, supreme: 0,
  };
}
function add(group, gems, gear, coins, target) {
  group.count++;
  group.coins += coins;
  group.gems += gems.length;
  group.parts += gear.length;
  group.matching += Number(gems.some((g) => g.affixId === target.affixId));
  group.exactFocus += Number(gems.some((g) => g.affixId === target.affixId
    && RARITY_INDEX[g.rarity] >= RARITY_INDEX[target.gemRarity]));
  group.mythicOrBetter += gems.filter((g) => RARITY_INDEX[g.rarity] >= RARITY_INDEX.mythic).length;
  group.supreme += gems.filter((g) => g.rarity === 'supreme').length;
}

const table = [];
for (const stage of stages) {
  const row = {
    stage, base: getStageBaseRewards(stage),
    patrol: getPatrolPendingRewards(fixture(stage, 'arc', 11), nowMs + 12 * 3600_000),
    sweep: group(), repeat: group(), first: group(), fifth: group(), tenth: group(),
  };
  for (const [i, id] of DOCTRINE_IDS.entries()) {
    for (let n = 0; n < samples; ++n) {
      const seed = 11 + n * 997 + 31 * i;
      const p = fixture(stage, id, seed);
      const target = getDoctrineRewardPreview(p, id, stage);
      for (let j = 0; j < MAX_SWEEPS_PER_DAY; ++j) {
        const sweep = performQuickSweep(p, nowMs);
        assert.ok(sweep.ok);
        const { gems, gear, coins } = sweep.rewards;
        add(row.sweep, gems, gear, coins, target);
        assert.deepEqual(p.doctrines.routes[id].stages, []);
        assert.equal(p.totalRuns, 0);
        assert.deepEqual(p.campaign.frontierMedals, []);
      }
      assert.equal(performQuickSweep(p, nowMs).reason, 'noSweepsLeft');
      let repeat;
      for (const mode of ['repeat', 'first', 'fifth', 'tenth']) {
        const r = rewardOnly(stage, id, seed, mode);
        if (repeat) {
          assert.equal(r.coins, repeat.coins);
          assert.equal(r.gems.length, repeat.gems.length);
          assert.deepEqual(r.gear, repeat.gear);
        } else repeat = r;
        add(row[mode], r.gems, r.gear, r.coins, r.target);
      }
    }
  }
  table.push(row);
}
const guarantees = Object.fromEntries(RARITIES.map((r) => [r, 0]));
const chapters = [];
for (let index = 0; index < TOTAL_STAGES / STAGES_PER_CHAPTER; index++) {
  const tiers = [];
  for (const id of DOCTRINE_IDS) {
    const p = fixture(TOTAL_STAGES, id, 11);
    const seq = [];
    for (let i = 1; i <= STAGES_PER_CHAPTER; ++i) {
      const stage = index * STAGES_PER_CHAPTER + i;
      const preview = getDoctrineRewardPreview(p, id, stage);
      ++guarantees[preview.gemRarity];
      seq.push(preview.gemRarity);
      p.doctrines.routes[id].stages.push(stage);
      assert.equal(getDoctrineRewardPreview(p, id, stage), null);
    }
    tiers.push(seq);
  }
  assert.deepEqual(tiers[0], tiers[1]);
  assert.deepEqual(tiers[0], tiers[2]);
  chapters.push({ chapter: index + 1, guarantees: tiers[0] });
}
const completion = [];
if (args.careers) {
  for (const starter of ['yes', 'no']) {
    const path = resolve(args.careers, 'starter-' + starter, 'advised-42-profile.json');
    const p = JSON.parse(readFileSync(path, 'utf8'));
    const budget = { starter, stage: p.campaign.highestCleared, upgrades: 0, coins: 0, manuals: 0 };
    for (const id of SKILL_IDS) {
      for (let n = p.skills[id]; n < getSkillMaxMetaLevel(id); n++) {
        const cost = getSkillUpgradeCost(id, n);
        ++budget.upgrades;
        budget.coins += cost.coins;
        budget.manuals += cost.manuals;
      }
    }
    budget.remainingCoins = p.currencies.coins - budget.coins;
    budget.remainingManuals = p.currencies.manuals - budget.manuals;
    completion.push(budget);
  }
}
const avg = (g, key) => +(g[key] / g.count).toFixed(3);
console.table(table.map((r) => ({
  stage: r.stage, sweepCoins: avg(r.sweep, 'coins'), replayCoins: avg(r.repeat, 'coins'),
  sweepDrops: avg(r.sweep, 'gems'), replayDrops: avg(r.repeat, 'gems'),
  sweptFocus: avg(r.sweep, 'exactFocus'), replayFocus: avg(r.repeat, 'exactFocus'),
  newFocus: avg(r.first, 'exactFocus'), primeSupreme: avg(r.first, 'supreme'),
})));
console.log(guarantees, completion);
writeFileSync(resolve(out, 'rewards.json'), JSON.stringify({ samples, table, guarantees, chapters, completion }, null, 2));
