// Carry a real S300 profile through every remaining ordinary mission, optional
// challenge replays and first-win trials. Record actual engine and wallet deltas.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TOTAL_STAGES, CURRENCIES } from '../src/shared.js';
import { setManualAim, setTargeting, triggerOverdrive } from '../src/engine.js';
import { getStageSpec, highestUnlockedStage, totalStarsEarned } from '../src/data/expeditions.js';
import { getFrontierTrial } from '../src/data/frontier.js';
import { getFrontierObjective, getTrialFeats } from '../src/systems/frontier.js';
import { getRematchStatus } from '../src/systems/rematch.js';
import { openingAdvice } from '../src/systems/opening-advice.js';
import { DOCTRINE_IDS, configureDoctrine } from '../src/systems/doctrines.js';
import {
  autoEquipBestGear, autoFillGemPage, applyDoctrineLoadout, previewDoctrineLoadout,
  GEAR_BAG_LIMIT, GEM_BAG_LIMIT, previewSalvageAllLowerGear, salvageAllLowerGear,
  previewGemSynthesis, applyGemSynthesis, previewGemRecycle, applyGemRecycle,
  getTrialRewardPreview, getRematchView, claimStageKeyMilestone, claimChapterStarChest, getImprintView,
} from '../src/systems/progression.js';
import { exportSave, importSave, validateProfile } from '../src/storage.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';
import { describe, invest } from './doctrines-profile.mjs';
import { fight } from './doctrines-sim.mjs';
import { signalController } from './doctrines-recovery-controls.mjs';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
if (!args.out || !args.start) throw Error('Supply --out and --start=<earned S300 profile>');
const out = resolve(args.out);
mkdirSync(out, { recursive: true });
const seed = Number(args.seed || 42), through = Number(args.through || TOTAL_STAGES);
const spend = args.spend === 'yes', crates = args.crates !== 'no';
const full = args.complete === 'yes', trials = args.trials !== 'no';
const manual = args.manual === 'yes';
const linked = args.presets === 'yes';
const signals = args.signals === 'yes';
const aimOnMedals = args.aimOnMedals === 'yes';
const reserve = args.reserve === 'yes';
const revisit = args.revisit === 'yes';
const medalThrough = Number(args.medalThrough || through);
const workshop = [];
assert.ok(Number.isInteger(medalThrough) && medalThrough >= 300 && medalThrough <= through);
assert.ok(Number.isInteger(through) && through > 300 && through <= TOTAL_STAGES);
const raw = JSON.parse(readFileSync(resolve(args.start), 'utf8'));
const owner = validateProfile(raw.profile ?? raw);
assert.ok(owner.ok);
let p = owner.value;
const prior = p.campaign.highestCleared;
assert.ok(prior >= 300 && prior <= through);
const write = (name, value) => writeFileSync(resolve(out, name), value);
const initial = describe(p), initialWallet = structuredClone(p.currencies), oldEndless = structuredClone(p.best.endless);
const rows = [], captures = [], pending = [];
const prefix = ['city', seed, p.totalRuns].join('-');
const content = new Map();
const memory = {
  getItem: key => content.get(key) ?? null,
  setItem: (key, value) => content.set(key, value),
  removeItem: key => content.delete(key),
};

function save(stage) {
  const local = exportSave(p, null);
  const loaded = importSave(local, memory);
  const token = decodeSyncToken(encodeSyncToken(null, p));
  const compact = compactTransferProfile(p);
  assert.ok(loaded.ok && token.ok && compact);
  for (const profile of [loaded.profile, token.profile, compact]) {
    const verified = validateProfile(profile);
    assert.ok(verified.ok);
    for (const k of ['commander', 'gear', 'gems', 'doctrines', 'campaign', 'blueprints', 'skills', 'currencies', 'bastion']) {
      assert.deepEqual(verified.value[k], p[k], k);
    }
    assert.deepEqual(verified.value.best.endless, oldEndless);
  }
  p = loaded.profile;
  const masks = Object.values(p.campaign.frontierFeats);
  const summary = {
    stage, ...describe(p), battles: rows.length, defeats: rows.filter(x => x.result === 'defeat').length,
    stalls: rows.filter(x => x.stalled).length, seconds: Math.round(rows.reduce((a, x) => a + x.duration, 0)),
    checks: rows.reduce((a, x) => a + x.checks, 0), stars: totalStarsEarned(p),
    routes: DOCTRINE_IDS.map(id => p.doctrines.routes[id].stages.length),
    frontier: p.campaign.frontierMedals.length, trials: p.campaign.frontierTrials.length,
    honors: p.campaign.frontierTrials.length + masks.reduce((n, bits) => n + Number(!!(bits & 1)) + Number(!!(bits & 2)), 0),
    cards: Object.keys(p.blueprints.mastered).length, imprints: getImprintView(p).used,
    operations: Object.keys(p.campaign.rematches || {}).length,
    masters: Object.values(p.campaign.rematches || {}).filter(x => x === 3).length,
    wallet: { ...p.currencies }, earnedNet: Object.fromEntries(CURRENCIES.map(k => [k, p.currencies[k] - initialWallet[k]])),
    localBytes: Buffer.byteLength(local), compactBytes: Buffer.byteLength(JSON.stringify(compact)),
    paidIds: p.settledRuns.length, compactIds: compact.settledRuns.length,
    autoSalvage: rows.reduce((n, r) => n + r.conversions.gear, 0),
    autoCoins: rows.reduce((n, r) => n + r.conversions.gems, 0),
  };
  captures.push(summary);
  write('results.json', JSON.stringify({ seed, through, prior, full, trials, spend, crates, manual, linked, signals,
    aimOnMedals, reserve, revisit, medalThrough, initial, initialWallet, workshop, captures, pending, rows }));
  write('save.json', local);
  if (args.checkpoints === 'yes' && stage % 10 === 0 && rows.at(-1)?.kind === 'campaign') {
    write('first-' + stage + '.json', local);
  }
  console.log('S' + stage, summary.battles, 'defeats', summary.defeats, 'routes', summary.routes.join('/'),
    'responses', summary.frontier, 'honors', summary.honors, 'pending', pending.length);
}

function aiming(trial) {
  let observed, since;
  return state => {
    if (state.tick % 15) return;
    const f = state.systems.frontier;
    if (!f) return;
    const key = f.hook?.id || f.hazard?.id || f.pulse?.id || f.link?.remainingId || f.pilotId;
    const visible = e => e && !e.dead && e.hp > 0 && !e.burrowed && e.y >= 0;
    const target = state.enemies.find(e => visible(e) && e.id === key)
      || state.enemies.find(e => visible(e) && e.frontierPriority);
    if (target?.id !== observed) { observed = target?.id; since = state.time; }
    setManualAim(state, !!target && state.time - since >= .35, target?.x, target?.y);
    if (!state.manualAim.active) setTargeting(state, 'priority');
    if (!trial) return;
    const boost = state.overdrive;
    if (boost.charge < boost.maxCharge || boost.activeTimer > 0) return;
    if (f.rule === 'rescue' && !(f.hook || f.hazard)) return;
    triggerOverdrive(state);
  };
}

// Simulate explicit approvals in the workshop when the offline collector
// approaches the bag limit. No part of this script is called by the game.
function makeSpace(stage) {
  const free = 32;
  if (p.gear.bag.length > GEAR_BAG_LIMIT - free) {
    const expected = previewSalvageAllLowerGear(p);
    assert.ok(expected.ok && !expected.capped);
    if (expected.count) {
      assert.ok(salvageAllLowerGear(p, { expected }).ok);
      workshop.push({ stage, action: 'salvage', count: expected.count, coins: expected.coins });
    }
  }
  if (p.gems.bag.length > GEM_BAG_LIMIT - free) {
    const expected = previewGemSynthesis(p);
    if (expected.ok) {
      assert.ok(applyGemSynthesis(p, { expected }).ok);
      workshop.push({ stage, action: 'synthesis', used: expected.consumedCount, kept: expected.retainedCount });
    }
    if (p.gems.bag.length > GEM_BAG_LIMIT - free) {
      const recycle = previewGemRecycle(p);
      assert.ok(recycle.ok && !recycle.capped);
      assert.ok(applyGemRecycle(p, { expected: recycle, confirmed: true }).ok);
      workshop.push({ stage, action: 'recycle', count: recycle.count, coins: recycle.coins });
    }
  }
}

function supplyController(state) {
  const a = getRematchStatus(state).active;
  if (!a) {
    if (state.manualAim.active) setManualAim(state, false);
    if (state.overdrive.charge >= state.overdrive.maxCharge) triggerOverdrive(state);
    return;
  }
  if (state.tick % 12 || a.duration - a.timeLeft < 1.8) return;
  const offer = a.offers[a.suggestedIndex ?? a.offers.findIndex(x => x.ready)];
  if (offer) setManualAim(state, true, offer.x, offer.y);
}

function play(stage, id, attempt, kind) {
  const trial = kind === 'trial';
  const rematch = kind === 'supply';
  assert.ok(stage <= highestUnlockedStage(p));
  if (reserve) makeSpace(stage);
  p.campaign.selectedStage = stage;
  p.settings.expedition = 'stage_' + stage;
  if (linked) {
    const expected = previewDoctrineLoadout(p, { id });
    assert.ok(expected.hasSaved);
    if (!expected.applied) assert.ok(applyDoctrineLoadout(p, { id, expected }).ok);
  } else {
    assert.ok(configureDoctrine(p, { id, page: DOCTRINE_IDS.indexOf(id) }).ok);
    autoEquipBestGear(p);
    autoFillGemPage(p);
  }
  const before = describe(p);
  const forecast = trial ? getTrialRewardPreview(p, stage) : rematch ? getRematchView(p, stage) : null;
  if (trial || rematch) assert.ok(forecast?.unlocked);
  const key = (seed + 997 * stage + attempt * 1000003 + (trial ? 50000003 : 0)) >>> 0;
  const runId = [prefix, kind, stage, id, attempt].join('-');
  const live = {};
  assert.ok(!p.settledRuns.includes(runId));
  // Spending every boost on the map can miss turn-specific medal
  // requirements. In a medal replay prioritize the tracked challenge.
  const useAim = (manual && (kind !== 'medal' || aimOnMedals)) || kind === 'objective' || trial;
  const row = fight(p, stage, key, kind === 'trial' ? 'balanced' : id, {
    runId, trial, rematch, guided: !trial && !rematch, check: true, abandonAt: 360,
    overdrive: !trial && !rematch && !(signals && useAim), focus: attempt > 1,
    control: rematch ? supplyController : useAim ? (signals ? signalController() : aiming(trial)) : undefined,
    chooseCard(state, scores, cards) {
      if (cards.length || trial || kind === 'medal') return;
      return openingAdvice(state)?.index;
    },
    observeTick(state) {
      if (state.phase !== 'victory') return;
      const f = state.systems?.frontier;
      const objective = getFrontierObjective(state);
      live.answer = objective ? [objective.id, objective.count, objective.target, objective.achieved] : null;
      if (trial) live.feats = getTrialFeats(state);
      if (f) live.detail = Object.fromEntries([
        'interrupts', 'volleys', 'multiBursts', 'boostedBursts', 'backwashes', 'steered',
        'podCount', 'podGuided', 'podClusters', 'linkedBursts', 'manualTriples', 'largestLink',
        'preparedStops', 'doubleBreaks', 'aimedTrains', 'manualRoles',
      ].filter(k => f[k] !== undefined).map(k => [k, f[k]]));
      if (f?.rule === 'rescue') live.escort = {
        sent: f.dispatched, delivered: f.delivered, lost: f.lost, braces: f.braces, hooks: f.activeCuts, claw: f.crabCut,
      };
    },
  });
  const paid = p.settlementLedger[runId];
  assert.equal(paid.runId, runId);
  if (rematch) {
    const paidSignal = paid.rematch;
    assert.ok(paidSignal);
    assert.equal(paidSignal.isNew, !forecast.claimed && row.result === 'victory' && paidSignal.met);
    if (paidSignal.isNew) {
      assert.deepEqual(paidSignal.reward, forecast.reward);
      assert.equal(forecast.full, !paidSignal.gemId);
      assert.equal(forecast.convertedCoins, paidSignal.convertedCoins);
    }
    live.supply = paidSignal;
  }
  if (row.result === 'victory' && trial) {
    assert.equal(row.trial.isNew, !forecast.claimed);
    if (!forecast.claimed) {
      const expected = row.medal ? forecast.withMedalAffixId : forecast.affixId;
      assert.equal(expected, row.trial.affixId);
      assert.equal(forecast.full, !row.trial.gemId);
      if (forecast.full) assert.equal(row.trial.convertedCoins, forecast.convertedCoins);
    }
  }
  const conversions = {
    gear: paid.gearDrops.filter(g => g.autoSalvaged).length,
    gems: paid.gemDrops.filter(g => g.autoConverted).length,
  };
  if (spend) invest(p, { buyCrates: crates, safeSynthesis: true });
  else if (row.result === 'victory') {
    if (stage % 5 === 0) claimStageKeyMilestone(p, stage);
    for (const n of [10, 20, 30]) claimChapterStarChest(p, Math.floor((stage - 1) / 10), n);
  }
  const checked = validateProfile(p);
  assert.ok(checked.ok, checked.reason);
  p = checked.value;
  rows.push({ stage, kind, attempt, before, after: describe(p), ...row, ...live, conversions });
  return row;
}

for (let stage = prior + 1; stage <= through; ++stage) {
  const spec = getStageSpec(stage).frontier;
  const order = [spec.doctrine, ...DOCTRINE_IDS.filter(id => id !== spec.doctrine)];
  let won = false;
  for (let i = 0; i < 9; i++) {
    const row = play(stage, order[i % order.length], i, 'campaign');
    if (row.result === 'victory') { won = true; break; }
  }
  if (!won) { save(stage); throw Error('Uncleared stage ' + stage); }
  if (stage % 5 === 0 || stage === through) save(stage);
}
if (trials) {
  for (let n = 310; n <= through; n += 10) {
    const spec = getFrontierTrial(n);
    assert.ok(spec);
    const order = [spec.doctrine, ...DOCTRINE_IDS.filter(id => id !== spec.doctrine)];
    for (let i = 0; i < (full ? 9 : 3); i++) {
      const done = p.campaign.frontierTrials.includes(n);
      if (done && (!full || p.campaign.frontierFeats[n] === 3)) break;
      play(n, order[i % order.length], i, 'trial');
    }
    if (!p.campaign.frontierTrials.includes(n)) pending.push([n, 'trial']);
    if (full && p.campaign.frontierFeats[n] !== 3) pending.push([n, 'honors']);
    save(n);
  }
}
if (full) {
  for (let n = 301; n <= medalThrough; ++n) {
    for (const id of DOCTRINE_IDS) {
      for (let i = 0; !p.doctrines.routes[id].stages.includes(n) && i < 4; ++i) play(n, id, i, 'medal');
      if (!p.doctrines.routes[id].stages.includes(n)) pending.push([n, id]);
    }
    for (let i = 0; (!p.campaign.frontierMedals.includes(n) || p.campaign.stars['stage_' + n] < 3) && i < 6; ++i) {
      play(n, DOCTRINE_IDS[i % 3], i, 'objective');
    }
    if (!p.campaign.frontierMedals.includes(n)) pending.push([n, 'answer']);
    if (p.campaign.stars['stage_' + n] < 3) pending.push([n, 'stars']);
    if (n % 5 === 0) save(n);
  }
}
if (revisit) {
  for (let n = 10; n <= 200; n += 10) {
    const id = getStageSpec(n).advice?.doctrine || 'breach';
    for (let i = 0; i < 4 && !getRematchView(p, n).mastered; ++i) play(n, id, i, 'supply');
    if (!getRematchView(p, n).mastered) pending.push([n, 'supply']);
    if (n % 50 === 0) save(n);
  }
}
save(through);
