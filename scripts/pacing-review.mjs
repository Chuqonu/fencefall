/**
 * Compare combat snapshots with the same policy and generated profiles.
 * node scripts/pacing-review.mjs --game=../old --seeds=11,42 --out=old.json
 * node scripts/pacing-review.mjs --seeds=11,42 --out=current.json
 * Physics runs at 60 Hz. Wall-clock time, animation and human input delays
 * do not contribute to simulated seconds. No real save files are read.
 */
import {resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {buildLegacyProfile, scoreCard} from './simulation-fixtures.mjs';

const flags = Object.fromEntries(process.argv.slice(2).map(s => s.slice(2).split('=')));
const url = file => pathToFileURL(resolve(flags.game || '.', 'src', file)).href;
const engine = await import(url('engine.js'));
const {TOTAL_STAGES} = await import(url('shared.js'));
const {settleRun} = await import(url('systems/progression.js'));
const {triggerOverdrive} = await import(url('systems/combat.js'));
const drafts = await import(url('systems/drafts.js'));
const {SKILLS} = await import(url('data/skills.js'));
const plans = flags.plan ? await import(url('systems/blueprints.js')) : null;
const doctrines = flags.route ? await import(url('systems/doctrines.js')) : null;
const toNumbers = s => s.split(',').map(Number);
const seeds = toNumbers(flags.seeds || '11,42,73,104,135');
const stages = toNumbers(flags.stages || '1,2,5,10,20,35,40,45,50,100,150,199,200,201,210,220,230,240,250,260');
const presets = {1:'fresh', 2:'starter_spent', 5:'era1_s5', 10:'era1_s10', 15:'era1_s15', 20:'era1_s20',
  35:'era2_s35', 40:'era2_s40', 45:'era2_s45', 50:'era2_s50'};
const round = n => Math.round(n * 100) / 100;
const mean = items => items.length ? round(items.reduce((a,b)=>a+b,0) / items.length) : null;
function play(stage, seed) {
  const preset = flags.profile || presets[stage];
  const profile = buildLegacyProfile(stage, {key:preset, highest:stage-1, selected:stage});
  if (doctrines && !doctrines.configureDoctrine(profile,{id:flags.route}).ok) throw new Error('Route locked');
  if (plans && !plans.setBlueprint(profile,{id:flags.plan}).ok) throw new Error('Plan locked');
  const state = engine.startRun({profile, stage, seed, runId:'pace-' + stage + '-' + seed});
  const decisions = [], actions = [], supplies = [], goal = [], hp = state.fence.maxHp;
  let lastTick = -Infinity, minWall = hp, firstShot = null, firstKill = null;
  let bossAt = null, bossEnd = null, focus = 0, maxEnemies = 0, guard = 0;
  let windows = 0, stack = 0, maxStack = 0, hurries = 0, warnAt = null;
  const record = (type, id) => {
    const gap = state.tick - lastTick;
    if (gap > 12) { windows++; if (gap < 180) hurries++; stack = 0; }
    stack++;
    maxStack = Math.max(maxStack, stack);
    lastTick = state.tick;
    actions.push([round(state.time),state.wave.current,type,id]);
  };
  while (['playing','draft','roulette'].includes(state.phase)) {
    if (++guard > 8000 || state.time >= 600) break;
    if (state.eliteRoulette) {
      const n = state.eliteRoulette.rolls;
      supplies.push(n);
      record('supply', n);
      if (!engine.claimEliteRoulette(state).ok) throw new Error('Crate not claimable');
      continue;
    }
    if (state.phase === 'draft') {
      let idx = -1;
      if (plans) {
        const path = plans.blueprintPath(state);
        const offer = drafts.getFocusOffer(state, path);
        if (offer && state.rerollsLeft > 0 && drafts.focusDraft(state, offer).ok) focus++;
        idx = state.draft.options.findIndex(c => path.candidates.has(c.id));
        if (idx >= 0) goal.push(state.draft.options[idx].id);
      }
      if (idx < 0) {
        const scores = state.draft.options.map(c => scoreCard(c, {}));
        idx = flags.policy === 'first' ? 0 : scores.indexOf(Math.max(...scores));
      }
      const id = state.draft.options[idx].id;
      record('draft', id);
      decisions.push(round(state.time));
      if (!engine.chooseDraft(state, idx).ok) throw new Error('Unpickable card ' + id);
      continue;
    }
    if (flags.boost !== 'off' && state.overdrive.charge >= 100) triggerOverdrive(state);
    engine.advance(state, .1);
    for (const ev of engine.takeEvents(state)) {
      if (ev.type === 'shot') firstShot ??= round(ev.time);
      if (ev.type === 'boss_warning') warnAt = round(ev.time);
      if (ev.type === 'boss_spawn') bossAt = round(ev.time);
    }
    if (state.kills) firstKill ??= round(state.time);
    if (state.bossKills) bossEnd ??= round(state.time);
    minWall = Math.min(minWall, state.fence.hp);
    maxEnemies = Math.max(maxEnemies,state.enemies.length);
  }
  const result = ['victory','defeat'].includes(state.phase) ? settleRun(profile,state) : {};
  const duringEntry = bossAt == null ? 0 : actions.filter(([t]) => {
    const ticks = Math.round(t * 60) - Math.round(bossAt * 60);
    return ticks >= -120 && ticks < 96;
  }).length;
  return {
    stage, seed, profile:preset || 'era', route:flags.route || null, baseAtk:state.metaStats.baseAtk, hp,
    result:result.result || 'stalled', seconds:round(state.time), kills:state.kills, wave:state.wave.current,
    firstShot, firstKill, firstPick:decisions[0] ?? null, windows, picks:decisions.length,
    supplies: supplies.length, freeCards:supplies.reduce((a,b)=>a+b,0), maxStack, hurries,
    duringEntry, warnAt, bossAt, bossEnd, maxEnemies, wallPct:round(state.fence.hp/hp*100),
    lowestPct:round(minWall/hp*100), stars:result.stars, uses:state.overdrive.uses,
    coins:result.coins, blueprints:result.blueprints, wallMats:result.wallMats, manuals:result.manuals,
    skills:state.learnedSkills, elements:[...new Set(state.learnedSkills.map(s=>SKILLS[s]?.damageType))],
    damage:state.skillDamage, upgrades:state.upgrades, actions, goal, focus,
    completed:flags.plan ? !!state.upgrades[flags.plan] : undefined,
  };
}

const rows = [], summary = [];
for (const stage of stages.filter(n => n >= 1 && n <= TOTAL_STAGES)) {
  const group = seeds.map(seed => play(stage, seed));
  rows.push(...group);
  const item = {stage, runs:group.length, wins:group.filter(r=>r.result === 'victory').length};
  for (const k of ['seconds','firstShot','firstKill','firstPick','picks','windows','supplies','maxStack',
    'hurries','duringEntry','lowestPct','coins','blueprints','wallMats','manuals','focus']) {
    item[k] = mean(group.map(r=>r[k]).filter(Number.isFinite));
  }
  if (flags.plan) item.completed = group.filter(r=>r.completed).length;
  summary.push(item);
  console.log([item.stage,item.wins,item.seconds,item.firstPick,item.picks,item.windows,item.maxStack,item.hurries,item.duringEntry,item.lowestPct].join('\t'));
  if (flags.out) writeFileSync(flags.out, JSON.stringify({seeds, policy:flags.policy || 'balanced', summary, rows}, null, 2));
}
if (rows.some(r=>r.result==='stalled')) process.exitCode = 1;
