// Fixed-step campaign verifier. Synthetic fixtures only, no I/O with player saves.
// node scripts/frontier-sim.mjs --stages=201-360 --profiles=scaled --seeds=11,42 --require-clear
// node scripts/frontier-sim.mjs --profiles=legacy,income,scaled --routes=match,none,breach,arc,guard
// node scripts/frontier-sim.mjs --trial --speed=3 --latency=.4 --modes=react,off --save-every=30
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLegacyProfile, chooseBestDraft } from './simulation-fixtures.mjs';
import { buildJourney } from './doctrines-profile.mjs';
import {
  advance, chooseDraft, claimEliteRoulette, exportRun, prepare, setManualAim, setSpeed, startRun, takeEvents, triggerOverdrive,
} from '../src/engine.js';
import { SKILLS } from '../src/data/skills.js';
import { getFrontierTrial, isFrontierTrialUnlocked } from '../src/data/frontier.js';
import { getStageSpec, TOTAL_STAGES } from '../src/data/expeditions.js';
import { getFrontierMarkers, readFortress, GATE_XS } from '../src/data/frontier-restart-signals.js';
import { largestChain } from '../src/systems/frontier-salvage.js';
import { configureDoctrine, getDoctrineProgress } from '../src/systems/doctrines.js';
import { getFrontierCue, getFrontierObjective, getFrontierReview, getTrialFeats } from '../src/systems/frontier.js';
import { settleRun } from '../src/systems/progression.js';
import { validateProfile, validateRun } from '../src/storage.js';

const POLICIES = {
  breach: { prefSkills: ['electro_pierce', 'cyclone', 'thermobaric', 'dry_ice'], gunElem: 'electric' },
  arc: { prefSkills: ['electro_pierce', 'thermobaric', 'dry_ice', 'cyclone'], gunElem: 'ice', truePctPriority: true },
  guard: { prefSkills: ['electro_pierce', 'dry_ice', 'thermobaric', 'cyclone'], gunElem: 'ice' },
  none: { prefSkills: ['thermobaric', 'electro_pierce', 'cyclone', 'fuel_bomb'], gunElem: ['electric', 'fire', 'ice'], truePctPriority: true },
};

function hintPolicy(guide, chosen) {
  const base = POLICIES[chosen];
  if (!guide) return base;
  const skills = [...new Set([...guide.skills, ...base.prefSkills])].filter(id => id !== 'gun');
  const element = SKILLS[guide.skills[0]]?.damageType;
  return {
    ...base, prefSkills: skills.slice(0, 4),
    gunElem: ['ice', 'fire', 'electric'].includes(element) ? element : null,
  };
}

const round = n => Math.round(n * 10) / 10;

// Observe a charged button and the corresponding visible battle cue. Input
// polls are spaced by 100ms of wall time at every speed. A player with a
// 400ms reaction time spends 1.2 seconds of a 3× warning before answering.
// 'aim' points at a visible priority enemy and never uses Overdrive.
// 'selective' aims too, conserving charges for each trial's mastery budget.
// 'reserve' keeps Overdrive from W14 for the final core charge at Dawn.
// Aiming modes assume accurate pointing. All modes simulate player inputs.
function actionCue(state, mode) {
  const od = state.overdrive;
  if (mode === 'off' || mode === 'aim' || od.charge < od.maxCharge || od.activeTimer > 0) return null;
  const f = state.systems.frontier;
  if (mode === 'selective' && f) {
    const max = ({ 220: 4, 240: 3, 260: 6, 290: 4 })[state.stageNumber];
    if (max && od.uses >= max) return null;
    if (state.stageNumber === 220 && f.tideAt - state.time > 2.2) return null;
    if (state.stageNumber === 240 && f.flank && f.flank.until - state.time > 2.4) return null;
    if (state.stageNumber === 260 && !f.tideAt && !f.flank) return null;
  }
  if (f?.id === 'fortress' && mode !== 'ready') {
    if (!f.train?.action || (mode === 'selective' && f.train.until - state.time > 2.4)) return null;
    return f.train.wave + '-' + f.train.action;
  }
  if (f?.id === 'salvage' && mode !== 'ready') {
    const m = f.magnet;
    if (!m || !f.scraps.length) return null;
    const group = largestChain(f.scraps);
    if (mode === 'selective' && (m.until - state.time > 3.4 || f.scraps.length >= 3)) return null;
    if (state.time - m.at < 1.2 && !(group & (group - 1))) return null;
    return 'magnet';
  }
  if (f?.id === 'airlift' && mode !== 'ready') {
    if (!f.pod || f.pod.armed) return null;
    if (mode === 'selective' && f.pod.phase === 'lift') return null;
    return 'pod';
  }
  if (f?.id === 'sluice' && mode !== 'ready') {
    if (!f.mine || f.mine.locked) return null;
    if (mode === 'selective' && (!f.mine.reverseAt || od.uses >= 2)) return null;
    return 'steer';
  }
  if (f?.id === 'refraction' && mode !== 'ready') return f.lens && !f.lens.strong ? 'lens' : null;
  if (f?.id === 'rescue' && mode !== 'ready') {
    if ((mode === 'reserve' || mode === 'selective') && state.stageNumber === 310 && f.wave >= 16 && !f.hook?.crab) return null;
    return f.hook ? 'hook' : f.hazard ? 'block' : null;
  }
  if (mode === 'reserve' && f?.id === 'citadel' && state.trial && state.stageNumber === 300 && f.wave >= 14) {
    return f.wave === 20 && f.pulse?.bit === 0 && !f.pulse.relay ? 'pulse' : null;
  }
  if (mode === 'ready' || !f || state.fence.hp <= state.fence.maxHp * 0.35) return 'ready';
  if (f.pulse) return 'pulse';
  if (f.rule === 'rail') {
    const cart = state.enemies.find(e => e.frontierCarrier && e.frontierDue > state.time && e.hp > 0);
    return cart && (mode !== 'selective' || cart.frontierDue - state.time < 2) ? 'rail' : null;
  }
  if (f.rule === 'tether') return f.link ? 'link' : null;
  if (f.rule === 'beacon') return state.enemies.some(e => e.frontierRevealed === false && e.frontierDue > 0) ? 'fog' : null;
  if (f.tideAt) return 'tide';
  if (f.bossAction?.kind === 'valve' && f.bossAction.result === 'active') return 'valve';
  if (f.rule === 'tide') return null;
  if (f.rule === 'siege') return f.salvo || f.flank ? 'salvo' : null;
  if (state.trial && f.rule === 'convoy') {
    return f.echoAt ? 'reflect' : null;
  }
  if (state.trial && f.rule === 'relay') return f.heat >= 52 ? 'heat' : null;
  if (f.rule === 'molten') return f.heat >= (state.trial ? 85 : 52) ? 'heat' : null;
  return 'ready';
}

function responder(mode, latency) {
  let observed = null, since = 0;
  return (state) => {
    const cue = actionCue(state, mode);
    if (cue !== observed) {
      observed = cue;
      since = state.time;
    }
    if (cue && (mode === 'ready' || state.time - since + 1e-7 >= latency * state.speed)) {
      assert.equal(triggerOverdrive(state).ok, true);
      observed = null;
    }
  };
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
  assert.deepEqual(restored.systems.frontier, state.systems.frontier);
  assert.deepEqual(getFrontierMarkers(restored), getFrontierMarkers(state));
  assert.deepEqual(getTrialFeats(restored), getTrialFeats(state));
  assert.deepEqual(restored.systems.frontier?.review, state.systems.frontier?.review);
  restored.paused = false;
  return restored;
}

export function simulateFrontier({
  stage, profile, seed, route = 'match', mode = 'react', source = 'fixture',
  reload = true, trial = false, speed = 1, latency = .4, saveEvery = 0, picks = 'route', onSettled, onTick,
}) {
  const spec = getStageSpec(stage);
  assert.ok(spec);
  const guide = trial ? getFrontierTrial(stage) : spec.advice;
  const chosen = route === 'match' ? (guide?.doctrine || 'arc') : route;
  const policy = picks === 'hint' ? hintPolicy(guide, chosen) : POLICIES[chosen];
  const p = structuredClone(profile);
  const priorTrial = p.campaign.frontierTrials?.includes(stage);
  const priorFeats = p.campaign.frontierFeats?.[stage] ?? 0;
  if (trial && !isFrontierTrialUnlocked(p, stage)) {
    assert.ok(guide, 'Trials run only at Frontier chapter finales');
    // Model a previously cleared sector without changing the gear budget.
    p.campaign.highestCleared = stage;
    p.campaign.selectedStage = stage;
    p.campaign.firstCleared['stage_' + stage] = true;
    p.campaign.stars['stage_' + stage] = 2;
    p.settings.expedition = 'stage_' + stage;
  }
  assert.equal(configureDoctrine(p, { id: chosen === 'none' ? null : chosen }).ok, true);
  const runId = [source, stage, seed, route, mode, picks, speed].join('-');
  let state = startRun({ profile: p, stage, seed, runId, trial });
  assert.equal(state.trial, trial);
  assert.equal(setSpeed(state, speed).ok, true);
  const respond = responder(mode, latency);
  const shieldsAtStart = state.fence.immunityHits || 0;
  let nextSave = saveEvery, saveChecks = 0, approachChecked = false;
  let warning = null, damagingHits = 0, shieldsSpent = 0, peakQueue = 0;
  let firstDamage = null, firstTrain = null, turns = 0;
  let visibleTrain = 0, peakTurn = 0, fullyVisible = 0, railWave = 0;
  let earlyKills = 0, firstKill = null;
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
        if (picks === 'first') {
          selected.push(state.draft.options[0].id);
          assert.equal(chooseDraft(state, 0).ok, true);
        } else {
          const result = chooseBestDraft(state, policy);
          selected.push(result.cardId || result.id);
        }
        decisions++;
      }
    }
    if (mode === 'aim' || mode === 'selective') {
      const f = state.systems?.frontier;
      const siren = f?.bossAction?.kind === 'siren' && f.bossAction.result === 'active' && f.bossAction;
      const pilot = f?.pilotId && { id: f.pilotId, started: f.startedAt };
      const leader = f?.rule === 'convoy' && state.enemies.find(e => e.frontierStacks > 0 && e.y >= 0);
      const survivor = f?.link && { id: f.link.remainingId || f.link.bId, started: f.link.pursuitAt ?? f.link.at };
      const hidden = state.enemies.find(e => e.frontierRevealed === false && e.frontierDue > 0 && e.hp > 0);
      const beam = hidden && { id: hidden.id, started: hidden.frontierDue - hidden.frontierWindow };
      const prism = f?.lens && { id: f.lens.chargeAt && f.lens.targetId || f.lens.id, at: f.lens.at };
      const rudder = f?.mine && { at: f.mine.at, x: GATE_XS[Number(f.mine.side > 0)], y: 50 };
      const pod = f?.pod;
      const cargo = pod && { at: pod.at, id: pod.carrierId };
      const landing = pod?.phase === 'drop' && (pod.armed
        ? state.enemies.filter(e => e.hp > 0 && !e.burrowed && e.y >= 0)
          .sort((a, b) => b.y - a.y)[0] : pod);
      const mask = f?.magnet ? largestChain(f.scraps) : 0;
      const pair = mask & (mask - 1);
      const chain = mode === 'selective' ? pair & (pair - 1) : pair;
      const piece = mask && (chain || f.magnet.until - state.time < 2.6)
        && f.scraps.find((p, i) => mask & (1 << i));
      const metal = piece && { at: f.magnet.at };
      const rig = (f?.train || f?.turnout) && readFortress(state);
      const coupling = rig?.links?.find(l => l.active);
      const lever = f?.turnout && !f.turnout.choice && rig.switches.find(p => p.role === (f.turnout.wave % 10 ? 'ram' : 'gun'));
      const rail = lever ? { at: f.turnout.at } : coupling && { at: rig.train.at };
      const marker = rail || metal || cargo || rudder || prism || f?.hook || f?.hazard || f?.salvo || f?.flank || siren || pilot || survivor || beam || f?.pulse
        || (leader && { id: leader.id, started: f.startedAt });
      const target = lever || coupling || piece || landing || rudder || marker && state.enemies.find(e => e.id === marker.id && e.hp > 0);
      const aim = target && state.time - (marker.at ?? marker.started) >= latency * speed;
      setManualAim(state, !!aim, aim ? target.x : undefined, aim ? target.y : undefined);
    }
    respond(state);
    const before = state.time;
    const priorDamage = state.stats.fenceDamage || 0;
    advance(state, .1);
    if (state.stats.fenceDamage > priorDamage) firstDamage ??= state.wave.current;
    if (state.systems.frontier?.train) {
      const rig = readFortress(state);
      if (rig?.links.length) {
        firstTrain ??= round(state.time);
        visibleTrain += state.time - before;
        if (rig.links.length === 2) fullyVisible += state.time - before;
        peakTurn = Math.max(peakTurn, rig.train.turn);
        if (rig.train.turn >= .5 && railWave !== rig.train.wave) {
          turns++;
          railWave = rig.train.wave;
        }
      }
    }
    if (onTick) onTick(state);
    stalled = state.time === before ? stalled + 1 : 0;
    peak = Math.max(peak, state.enemies.length);
    peakQueue = Math.max(peakQueue, state.director.queue.length);
    if (state.kills) firstKill ??= round(state.time);
    if (state.time <= 10) earlyKills = state.kills;
    minWall = Math.min(minWall, state.fence.hp / state.fence.maxHp);
    const events = takeEvents(state);
    for (const ev of events) {
      if (ev.type === 'wall_hit') {
        hits++;
        if (ev.amount > 0) damagingHits++;
        if (ev.blockedByImmunity) shieldsSpent++;
      }
      if (ev.type === 'boss_warning') warning = ev.time;
      if (ev.type === 'boss_spawn') bossStart = ev.time;
    }
    if (state.bossKills > 0 && bossEnd == null) bossEnd = state.time;
    if (reload && state.phase === 'playing') {
      const first = !savedAt && state.time > 15 && (getFrontierCue(state)?.tone === 'danger' || state.time >= 50);
      const approach = saveEvery > 0 && !approachChecked && Boolean(state.systems.waves?.approach);
      if (first || approach || (saveEvery > 0 && state.time >= nextSave)) {
        if (first) savedAt = round(state.time);
        if (approach) approachChecked = true;
        if (nextSave && state.time >= nextSave) nextSave += saveEvery;
        state = verifySave(state);
        assert.equal(state.speed, speed, 'speed changed after reload');
        saveChecks++;
      }
    }
  }
  const f = state.systems.frontier;
  const objective = getFrontierObjective(state);
  const review = getFrontierReview(state);
  if (objective) {
    assert.ok(review?.label.zh && review.label.en && review.hint.zh && review.hint.en);
    assert.ok(review.wave > 0 && review.wave <= state.wave.current);
  }
  const feats = getTrialFeats(state)?.reduce((bits, feat) => feat.achieved ? bits | feat.bit : bits, 0);
  const settlement = settleRun(p, state);
  assert.equal(settlement.result, state.phase);
  assert.equal(validateProfile(p).ok, true, 'invalid profile ' + runId);
  const ledger = JSON.stringify(p.currencies);
  settleRun(p, { ...state, settlement: null });
  assert.equal(JSON.stringify(p.currencies), ledger, 'double payment ' + runId);
  if (trial) {
    assert.equal(settlement.trial?.isNew, state.phase === 'victory' && !priorTrial);
    assert.equal(settlement.trial?.newFeats, feats & ~priorFeats);
  }
  if (objective) assert.equal(settlement.frontier.achieved, objective.achieved);
  assert.ok(Number.isFinite(state.stats.damage) && state.stats.damage >= 0);
  if (onSettled) onSettled(p, state, settlement);
  return {
    stage, seed, source, route, chosen, mode, picks, trial, speed, latency, atk: state.metaStats.baseAtk,
    power: state.metaStats.combatPower, maxHp: state.fence.maxHp,
    win: state.phase === 'victory', wave: state.wave.current,
    time: round(state.time), bossTime: bossStart && round((bossEnd ?? state.time) - bossStart),
    minWallPct: round(100 * minWall), hpPct: round(100 * state.fence.hp / state.fence.maxHp),
    // Visual event counts are lower bounds in very busy waves. The
    // cumulative damage value is independent of the capped event queue.
    wallHits: hits, damagingHits, shieldsSpent, shieldsAtStart, firstDamage, grossWallDamage: state.stats.fenceDamage,
    ...(f?.id === 'fortress' ? { firstTrain, turns, visibleTrain: round(visibleTrain),
      fullyVisible: round(fullyVisible), peakTurn: round(peakTurn) } : {}),
    peak, peakQueue, kills: state.kills, firstKill, earlyKills, firstDraft, decisions, windows, roulettes,
    warningLead: bossStart && warning ? round(bossStart - warning) : null, approachChecked,
    cards: selected, skills: state.learnedSkills, gun: state.gun.element,
    od: state.overdrive.uses, doctrine: getDoctrineProgress(state)?.met ?? false,
    medal: objective?.achieved ?? false, count: objective?.count, target: objective?.target,
    counters: f && {
      breaks: f.breaks, surges: f.surges, interrupts: f.interrupts, stops: f.stopped,
      volleys: f.volleys, cooled: f.cooled, vented: round(f.vented), meltdowns: f.meltdowns,
      trains: f.trainCount, gunStops: f.gunStops, ramStops: f.ramStops, manualStops: f.manualStops,
      doubles: f.doubleBreaks, activeTrains: f.aimedTrains, prepared: f.preparedStops, manualRoles: f.manualRoles,
      metal: f.scrapCreated, chained: f.linkedBursts, activeLinks: f.activeLinks, manualLinks: f.manualLinks, triples: f.manualTriples, maxScrap: f.largestLink,
      armor: f.ironGranted, metalHits: f.scrapVictims,
      pods: f.podCount, queenPods: f.queenPods, guided: f.podGuided, podHits: f.podHits,
      clusters: f.podClusters, victims: f.podVictims, shields: f.podShields,
      launched: f.launched, backwashes: f.backwashes, steered: f.steered, shocks: f.shocks,
      reflectedHits: f.reflectedHits, boostedBursts: f.boostedBursts, multiBursts: f.multiBursts, queenUses: f.queenUses,
      dispatched: f.dispatched, delivered: f.delivered, lost: f.lost, bumps: f.bumps,
      activeCuts: f.activeCuts, braces: f.braces, repaired: f.repaired, crabCut: f.crabCut, hookMisses: f.hookMisses,
      modules: f.modules, coreFocused: f.coreFocused, fastLinks: f.fastLinks, guidedLinks: f.guidedLinks,
      darkLights: f.darkLights, darkGuided: f.darkGuided, manualLights: f.manualLights, guidedLights: f.guidedLights,
      earlyCarts: f.earlyCarts, brakes: f.brakes, jammedRails: f.jammedRails,
      blocks: f.blockMask, precision: f.precisionBreaks, pairs: f.prismPairs,
    },
    bossAction: f?.bossAction, feats,
    events: f?.review, pilots: f?.pilotKills, manualJams: f?.manualJams,
    review: review && { key: review.key, wave: review.wave, count: review.count, tone: review.tone },
    savedAt, saveChecks, stars: settlement.stars, coins: settlement.coins, solvent: settlement.washSolvent,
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
  const finales = Array.from({ length: (TOTAL_STAGES - 200) / 10 }, (_, i) => 210 + i * 10).join(',');
  const stages = numbers(opts.stages || (trial ? finales : '199-201,' + finales), 2, TOTAL_STAGES);
  const seeds = numbers(opts.seeds || '11,42,73', 0, 0xffffffff);
  const profiles = choices(opts.profiles || 'legacy,income', ['legacy', 'income', 'restart', 'scaled']);
  const routes = choices(opts.routes || 'match', ['match', ...Object.keys(POLICIES)]);
  const modes = choices(opts.modes || 'react', ['react', 'ready', 'off', 'aim', 'selective', 'reserve']);
  const picking = choices(opts.picks || 'route', ['route', 'hint', 'first']);
  const [fixtureSeed] = numbers(opts['fixture-seed'] || '11', 0, 0xffffffff);
  const path = resolve(opts.out || 'artifacts/frontier-sim.json');
  const rows = [];
  const speed = Number(opts.speed || 1), latency = Number(opts.latency || .4);
  const saveEvery = Number(opts['save-every'] || 0);
  assert.ok([1, 1.5, 2, 3, 10].includes(speed));
  assert.ok(Number.isFinite(latency) && latency >= 0 && latency <= 10);
  assert.ok(Number.isFinite(saveEvery) && saveEvery >= 0 && saveEvery <= 500);
  const settings = { trial, stages, seeds, profiles, routes, modes, picking, fixtureSeed, speed, latency, saveEvery, reload: !opts['no-reload'] };
  const scaled = new Map();
  if (profiles.includes('scaled')) {
    // Synthetic income through the previous stage (or through the original
    // clear for trials). Independent conditional starts, not a career.
    buildJourney({
      through: Math.max(...stages) - (trial ? 0 : 1), seed: fixtureSeed, stars: 2,
      onStage: (p, cleared) => {
        const next = trial ? cleared : cleared + 1;
        if (stages.includes(next)) scaled.set(next, structuredClone(p));
      },
    });
  }
  const fixtures = {
    legacy: () => buildLegacyProfile(200),
    income: () => buildJourney({ through: 200, seed: fixtureSeed, stars: 2 }),
    restart: () => buildJourney({ through: 300, seed: fixtureSeed, stars: 2 }),
  };
  const start = Date.now();
  for (const source of profiles) {
    // Freeze loadouts at the selected checkpoint to isolate encounter differences.
    // Direct engine snapshots skip stage selection, not combat.
    const frozen = fixtures[source]?.();
    for (const stage of stages) {
      const profile = frozen || scaled.get(stage);
      assert.ok(profile, 'Missing ' + source + ' fixture at ' + stage);
      const wins = [];
      for (const route of routes) for (const mode of modes) for (const picks of picking) for (const seed of seeds) {
        const row = simulateFrontier({ source, stage, profile, seed, route, mode, picks, trial, speed, latency, saveEvery, reload: settings.reload });
        rows.push(row);
        if (row.win) wins.push(row);
      }
      const total = routes.length * modes.length * picking.length * seeds.length;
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
