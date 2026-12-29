// Reproducible 60-Hz fights using the real engine. Starting balances are
// conditional on previous clears, described separately in doctrines-profile.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOTAL_STAGES } from '../src/shared.js';
import {
  createProfile, startRun, step, chooseDraft, claimEliteRoulette,
  takeEvents, triggerOverdrive, exportRun, abandonRun, setTargeting,
} from '../src/engine.js';
import { blueprintPath, blocksBlueprint } from '../src/systems/blueprints.js';
import { getFocusOffer, focusDraft } from '../src/systems/drafts.js';
import { settleRun } from '../src/systems/progression.js';
import { validateRun } from '../src/storage.js';
import { configureDoctrine, getDoctrineDraftHint, getDoctrineProgress } from '../src/systems/doctrines.js';
import { buildJourney, describe } from './doctrines-profile.mjs';

const PLANS = {
  balanced: ['thermobaric', 'electro_pierce', 'dry_ice', 'cyclone'],
  breach: ['thermobaric', 'electro_pierce', 'high_energy_ray', 'cyclone'],
  arc: ['thermobaric', 'electro_pierce', 'dry_ice', 'cyclone'],
  guard: ['armored_car', 'dry_ice', 'electro_pierce', 'thermobaric'],
};
const GUN_RANK = ['gun_volley', 'gun_burst', 'gun_split_2', 'gun_split_4',
  'gun_pierce', 'gun_explosive', 'gun_split_blast', 'gun_dmg_amp', 'gun_rapid_fire'];

function score(card, plan) {
  if (card.skillId === 'gun') {
    const index = GUN_RANK.indexOf(card.id);
    if (index >= 0) return (plan === 'breach' ? 185 : 123) - index * 4;
    if (plan === 'arc' && ['gun_cryo_bullet', 'gun_fire_bullet', 'gun_electro_bullet'].includes(card.id)) return 188;
    return 40;
  }
  const index = PLANS[plan].indexOf(card.skillId);
  if (index === -1) return card.kind === 'learn' ? 10 : 5;
  return (card.kind === 'learn' ? 206 : (plan === 'arc' ? 128 : 106) + (card.tier || 1) * 10) - index * 8;
}

function guidedScore(state, card, policy, objective) {
  const base = score(card, policy);
  if (!objective) return base;
  const hint = getDoctrineDraftHint(state, card);
  if (hint?.relevant) return 300 + base;
  // Keep an active slot free for a missing defense skill or element.
  if (card.kind === 'learn' && (objective.id === 'arc' || objective.key === 'defenders')) return base - 240;
  return base;
}

function boostNow(state, objective) {
  if (!objective || !objective.key.endsWith('Waves') || getDoctrineProgress(state)?.met) return true;
  const wave = state.wave.current;
  // Hold charge for the last two waves leading up to each elite group.
  if (wave % 5 >= 3) return false;
  if (wave % 5) return true;
  if (objective.key === 'earlyWaves' || objective.key === 'eliteWaves') return true;
  return state.enemies.some((e) => e.y >= 0 && !e.dead && !e.burrowed);
}

export function fight(p, stage, seed, policy = 'balanced', options = {}) {
  const state = startRun({ stage, seed, profile: p, rematch: options.rematch === true, trial: options.trial === true, difficulty: 'normal', runId: options.runId || `fight-${seed}-${stage}-${policy}` });
  if (options.rematch && !state.systems?.rematch) throw Error('Operation locked at stage ' + stage);
  if (options.trial && !state.trial) throw Error('Trial locked at stage ' + stage);
  let focused = 0, warningSeen = null;
  const cards = [];
  const openings = [];
  let roulettes = 0, peak = 0, checks = 0, firstKill, minHp = state.fence.hp;
  let stalled = null;
  const objective = options.guided ? getDoctrineDraftHint(state) : null;
  if (objective?.key === 'focusHits') setTargeting(state, 'priority');
  function verify(when) {
    if (!options.check) return;
    const checked = validateRun(exportRun(state));
    if (!checked.ok) throw Error('Invalid ' + when + ' S' + stage + '@' + state.time + ': ' + checked.reason);
    ++checks;
  }
  while (state.phase === 'playing' || state.phase === 'draft') {
    if (state.time >= options.abandonAt) {
      stalled = state.enemies.slice(0, 3).map(({ kind, y, hp, maxHp, isElite, isBoss }) =>
        ({ kind, y, hp, maxHp, isElite, isBoss }));
      abandonRun(state);
      break;
    }
    if (state.time >= 650) throw Error('Stalled wave at ' + stage);
    if (state.eliteRoulette && !state.eliteRoulette.resolved) {
      verify('supply');
      if (!claimEliteRoulette(state).ok) throw Error('Bad roulette');
      ++roulettes;
    }
    if (state.phase === 'draft') {
      verify('draft');
      const path = options.focus ? blueprintPath(state) : null;
      if (path && state.rerollsLeft > 0) {
        const offer = getFocusOffer(state, path);
        if (offer) {
          if (!focusDraft(state, offer).ok) throw Error('Cannot focus ' + offer.id);
          ++focused;
          verify('focused draft');
        }
      }
      const opts = state.draft.options;
      const goal = objective && !getDoctrineProgress(state).met ? objective : null;
      const priorities = opts.map((card) => {
        const priority = guidedScore(state, card, policy, goal);
        if (!path || path.complete || path.blocked) return priority;
        if (path.candidates.has(card.id)) return priority + 1000;
        return blocksBlueprint(state, card, path) ? priority - 1000 : priority;
      });
      const desired = options.chooseCard?.(state, priorities, cards);
      const best = desired ?? priorities.indexOf(Math.max(...priorities));
      if (!Number.isInteger(best) || !opts[best]) throw Error('Invalid draft policy index');
      cards.push(opts[best].id);
      if (!openings.length || state.time !== openings.at(-1)) openings.push(state.time);
      if (!chooseDraft(state, best).ok) throw Error('Bad pick');
      continue;
    }
    options.control?.(state);
    const holdForTide = options.tides && state.systems.frontier?.rule === 'tide';
    if (holdForTide && state.systems.frontier.tideAt > state.time) warningSeen ??= state.time;
    else warningSeen = null;
    if (state.overdrive?.charge >= state.overdrive?.maxCharge && options.overdrive !== false) {
      const fire = holdForTide ? warningSeen !== null && state.time - warningSeen >= 0.5 : boostNow(state, objective);
      if (fire) triggerOverdrive(state);
    }
    step(state);
    if (state.kills && firstKill == null) firstKill = state.time;
    if (state.enemies.length > peak) peak = state.enemies.length;
    minHp = Math.min(minHp, state.fence.hp);
    if (options.observeTick) options.observeTick(state, takeEvents(state));
    else if (state.events.length > 150) takeEvents(state);
    if (options.check && state.tick % 1800 === 0) verify('live run');
  }
  const progress = getDoctrineProgress(state);
  const s = settleRun(p, state);
  verify('settlement');
  const duration = Math.round(state.time * 10) / 10;
  const skillDamage = Object.entries(state.skillDamage).sort((a, b) => b[1] - a[1]);
  const totalDamage = skillDamage.reduce((sum, [, dmg]) => sum + dmg, 0);
  return {
    seed, stage, plan: progress?.id || 'none', policy, result: state.phase, wave: state.wave.current,
    duration, hp: +(state.fence.hp / state.fence.maxHp * 100).toFixed(1),
    minHp: +(minHp / state.fence.maxHp * 100).toFixed(1),
    drafts: cards.length, pauses: openings.length, roulettes, peak, checks,
    firstKill: +(firstKill || 0).toFixed(2), firstPick: +(openings[0] || 0).toFixed(2),
    od: state.overdrive.uses, medal: Boolean(s.doctrine?.isNew), actions: progress?.current || 0,
    kills: state.kills, stars: s.stars, attack: state.metaStats.baseAtk,
    gun: Math.round(100 * state.skillDamage.gun / Math.max(1, totalDamage)),
    top: skillDamage[0]?.[0], skills: state.learnedSkills, coins: s.coins, exp: s.exp,
    goal: progress?.key || null, frontier: s.frontier?.isNew || false,
    guided: Boolean(options.guided), mastered: s.masteredCards || [], stalled, cards,
    ...(options.focus ? { focused, rerolls: state.draftRerollsUsed } : {}),
    ...(options.trial ? { trial: s.trial } : {}),
  };
}

export function syntheticStarts(stages, seed, stars = 2, options = {}) {
  const starts = new Map();
  if (stages.includes(1)) starts.set(1, createProfile('zh', { nowMs: 1700000000000 }));
  buildJourney({
    through: Math.max(...stages) - 1,
    seed,
    stars,
    ...options,
    onStage: (p, stage) => {
      if (!stages.includes(stage + 1)) return;
      const snapshot = { ...p, settlementLedger: {}, settledRuns: p.settledRuns.slice(-120) };
      starts.set(stage + 1, structuredClone(snapshot));
    },
  });
  return starts;
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const arg = Object.fromEntries(process.argv.slice(2).map((raw) => raw.replace(/^--/, '').split('=')));
  const stages = (arg.stages || '1,2,5,10,20,35,50,75,100,125,150,175,199,200').split(',').map(Number);
  if (stages.some((s) => !Number.isInteger(s) || s < 1 || s > TOTAL_STAGES)) throw Error('Invalid stage');
  const plans = (arg.plans || 'none,breach,arc,guard').split(',');
  const seeds = (arg.seeds || '11,42,73').split(',').map(Number);
  const stars = Number(arg.stars || 2);
  const modes = arg.guided === 'both' ? [false, true] : [arg.guided === 'yes'];
  const out = resolve(arg.out || 'artifacts/doctrines');
  mkdirSync(out, { recursive: true });
  const rows = [], economy = [];
  for (const seed of seeds) {
    const starts = syntheticStarts(stages, seed, stars, { buyCrates: arg.crates !== 'no' });
    for (const stage of stages) {
      const p = starts.get(stage);
      economy.push({ seed, stage, ...describe(p) });
      for (const id of plans) {
        const profile = structuredClone(p);
        if (id !== 'none') {
          if (stage === 1) continue;
          const result = configureDoctrine(profile, { id });
          if (!result.ok) throw Error('Bad doctrine: ' + result.reason);
        }
        const policy = arg.policy || (id === 'none' ? 'balanced' : id);
        for (const guided of modes) {
          const row = fight(structuredClone(profile), stage, seed, policy,
            { check: arg.check === 'yes', overdrive: arg.od !== 'no', guided });
          rows.push(row);
          console.log(seed, stage, id, guided ? 'guided' : 'free', row.result, row.wave, row.duration, row.minHp, row.actions, row.medal ? '*' : '');
        }
      }
    }
    writeFileSync(resolve(out, 'sim.json'), JSON.stringify({ stages, plans, seeds, stars, economy, rows }, null, 2));
  }
}
