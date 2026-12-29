// Compare legal alternate nodes and sampled manual aiming. Runs only the
// tiers actually unlocked by the incoming profile. Never writes a device save.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ARENA, TOTAL_STAGES } from '../src/shared.js';
import { setManualAim } from '../src/engine.js';
import { configureDoctrine, DOCTRINE_IDS, getDoctrineView } from '../src/systems/doctrines.js';
import { autoEquipBestGear, autoFillGemPage } from '../src/systems/progression.js';
import { fight, syntheticStarts } from './doctrines-sim.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((s) => s.replace(/^--/, '').split('=')));
const stages = (args.stages || '200,210,220,230,240,250,260').split(',').map(Number);
const seeds = (args.seeds || '11,42').split(',').map(Number);
const plans = args.plans?.split(',') || DOCTRINE_IDS;
const variantsToPlay = args.variants?.split(',');
assert.ok(plans.every((id) => DOCTRINE_IDS.includes(id)));
const out = resolve(args.out || '../scratch/progression/branches');
assert.ok(stages.every((n) => Number.isInteger(n) && n >= 2 && n <= TOTAL_STAGES));
assert.ok(seeds.every(Number.isInteger));
mkdirSync(out, { recursive: true });

function variants(nodes, id) {
  const base = nodes.map(() => 0);
  const rows = [{ name: 'default', picks: base }];
  for (const [i, node] of nodes.entries()) {
    if (node.unlocked) rows.push({ name: 'tier' + (i + 1), picks: base.with(i, 1) });
  }
  const other = nodes.map((node) => node.unlocked ? 1 : 0);
  if (other.filter(Boolean).length > 1) rows.push({ name: 'alternate', picks: other });
  if (id === 'breach' && nodes[2]?.unlocked) {
    rows.push({ name: 'aim', picks: base, aim: true });
    rows.push({ name: 'aimFlak', picks: base.with(2, 1), aim: true });
  }
  return rows;
}

function observe(aim) {
  const row = { aimTicks: 0, guardBlocks: 0, repair: 0, shots: 0, switches: 0, hits: 0, focusHits: 0,
    wallLoss: 0, waterlineTicks: 0, pressureTicks: 0, fullWallTicks: 0 };
  const control = (state) => {
    if (!aim || state.tick % 24) return;
    // Refresh priority coordinates at most once each 0.4s. In quiet periods
    // release the cursor and let the built-in auto-aim handle the crowd.
    const target = state.enemies.find((enemy) => !enemy.dead && !enemy.burrowed && enemy.y > 0
      && (enemy.frontierPriority || enemy.isElite || enemy.isBoss));
    setManualAim(state, !!target, target?.x, target?.y);
  };
  const observeTick = (state, events) => {
    if (state.manualAim.active) ++row.aimTicks;
    if (state.fence.hp < state.fence.maxHp / 2) ++row.waterlineTicks;
    if (state.fence.hp === state.fence.maxHp) ++row.fullWallTicks;
    if (state.enemies.some((enemy) => !enemy.dead && enemy.y >= ARENA.fenceY * .85)) ++row.pressureTicks;
    const rec = state.systems?.doctrine;
    if (rec?.supplyWave && row.suppliedWave !== rec.supplyWave) {
      row.suppliedWave = rec.supplyWave;
      row.supplies = (row.supplies || 0) + 1;
    }
    if (rec) {
      row.switches = rec.switches;
      row.hits = rec.hits;
      row.focusHits = rec.focusHits || 0;
    }
    for (const event of events) {
      if (event.type === 'shot') ++row.shots;
      if (event.type === 'wall_hit') {
        if (event.doctrine === 'guard') ++row.guardBlocks;
        row.wallLoss += event.amount || 0;
      }
      if (event.type === 'popup' && event.source === 'field_repair') row.repair += event.amount;
    }
  };
  return { row, control, observeTick };
}

const rows = [];
for (const seed of seeds) {
  const profiles = syntheticStarts(stages, seed, 2, { buyCrates: args.crates !== 'no' });
  for (const stage of stages) {
    const input = profiles.get(stage);
    for (const [page, id] of DOCTRINE_IDS.entries()) {
      if (!plans.includes(id)) continue;
      const route = getDoctrineView(input, stage).routes.find((r) => r.id === id);
      for (const variant of variants(route.nodes, id)) {
        if (variantsToPlay && !variantsToPlay.includes(variant.name)) continue;
        const p = structuredClone(input);
        assert.ok(configureDoctrine(p, { id, page, picks: variant.picks }).ok);
        autoEquipBestGear(p);
        autoFillGemPage(p);
        const { row, control, observeTick } = observe(variant.aim);
        const played = fight(p, stage, seed, 'balanced', {
          control, observeTick, check: args.check !== 'no', abandonAt: 360,
        });
        rows.push({ ...played, ...row, ...variant });
      }
    }
    console.log(seed, stage, rows.length);
    writeFileSync(resolve(out, 'branches.json'), JSON.stringify({ stages, seeds, rows }));
  }
}
