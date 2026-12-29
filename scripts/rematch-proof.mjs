// Earned-profile matrix for the twenty chapter finales. These runs are
// fixed-step simulations. Speed affects input cadence and reaction delay,
// not wall-clock timing, drawing or the deterministic physics step.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setManualAim, triggerOverdrive, exportRun } from '../src/engine.js';
import { configureDoctrine, DOCTRINE_IDS } from '../src/systems/doctrines.js';
import { getStageSpec } from '../src/data/expeditions.js';
import { getRematchStatus, getRematchSpec, isRematchUnlocked } from '../src/systems/rematch.js';
import { rematchReward } from '../src/data/rematch.js';
import { setGemTarget } from '../src/systems/gem-goal.js';
import { openingAdvice } from '../src/systems/opening-advice.js';
import {
  applyDoctrineLoadout, previewDoctrineLoadout, autoEquipBestGear, autoFillGemPage,
  getRematchView, settleRun,
} from '../src/systems/progression.js';
import { validateProfile, validateRun } from '../src/storage.js';
import { fight } from './doctrines-sim.mjs';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
if (!args.out || !args.data) throw Error('Supply --data=<offline profiles> and --out=<evidence folder>');
const out = resolve(args.out), data = resolve(args.data);
mkdirSync(out, { recursive: true });
const options = (k, def) => (args[k] || def).split(',');
const seeds = options('seeds', '11').map(Number);
const stages = args.stages ? args.stages.split(',').map(Number) : Array.from({ length: 20 }, (_, i) => (i + 1) * 10);
const modes = options('modes', 'base,auto,wait,manual');
const sets = options('sets', 'no,yes,full');
const lag = Number(args.lag || 1.8), speed = Number(args.speed || 3);
assert.ok(modes.every(x => ['base', 'auto', 'wait', 'manual', 'mixed', 'off', 'blind', 'left', 'right', 'hint', 'still'].includes(x)));
assert.ok(stages.every(stage => getRematchSpec(stage)));
assert.ok(sets.every(x => ['yes', 'no', 'full'].includes(x)));
assert.ok(seeds.every(x => Number.isSafeInteger(x) && x >= 0 && x <= 0xffffffff));
assert.ok([1, 2, 3].includes(speed) && Number.isFinite(lag) && lag >= 0);
const rows = [];
const read = file => JSON.parse(readFileSync(resolve(data, file), 'utf8'));
const save = () => writeFileSync(resolve(out, 'rows.json'), JSON.stringify({ seeds, stages, modes, sets, lag, speed, rows }));
const pins = { 50: 'opening_draft', 100: 'gun_volley', 150: 'crit_max_hp', 200: 'laser_pct_burn' };

function source(tag, stage) {
  const profile = tag === 'full' ? read('continuation/final/save.json').profile
    : read('updated300/restored/rebuilt-' + tag + '/S' + (stage + 1) + '-1.json');
  const checked = validateProfile(profile);
  assert.ok(checked.ok);
  const p = checked.value;
  const id = getStageSpec(stage).advice?.doctrine || 'breach';
  if (tag === 'full') {
    const expected = previewDoctrineLoadout(p, { id });
    if (!expected.applied) assert.ok(applyDoctrineLoadout(p, { id, expected }).ok);
  } else {
    assert.ok(configureDoctrine(p, { id, page: DOCTRINE_IDS.indexOf(id) }).ok);
    autoEquipBestGear(p);
    autoFillGemPage(p);
  }
  assert.ok(isRematchUnlocked(p, stage));
  return p;
}

function controller(mode, sides) {
  let entered = null, handoff = null, seen = -1;
  return state => {
    if (mode === 'base' || mode === 'auto' || mode === 'off') return;
    const r = getRematchStatus(state);
    if (!r.active) {
      if (state.manualAim?.active) setManualAim(state, false);
      if (mode !== 'mixed' && mode !== 'wait' && state.overdrive.charge >= state.overdrive.maxCharge) triggerOverdrive(state);
      return;
    }
    const a = r.active;
    if (seen !== a.index) {
      entered = state.time;
      handoff = null;
      seen = a.index;
    }
    if (state.time - entered < lag) return;
    const ready = state.overdrive.charge >= state.overdrive.maxCharge && !(state.overdrive.activeTimer > 0);
    if (mode === 'wait') {
      if (ready) triggerOverdrive(state);
      return;
    }
    if (mode === 'mixed' && ready && a.timeLeft < .9) {
      triggerOverdrive(state);
      return;
    }
    if (a.firstIndex !== null) {
      handoff ??= state.time;
      if (state.time - handoff < Math.min(lag, .35 * speed)) {
        setManualAim(state, false);
        return;
      }
    }
    // Prefer a type not taken yet, then a partial hold, then immediate use.
    if (state.tick % Math.max(1, Math.floor(.1 * speed * 60))) return;
    if (mode === 'still') {
      setManualAim(state, true, 84, 185);
      return;
    }
    if (['blind', 'left', 'right', 'hint'].includes(mode)) {
      const choice = mode === 'blind' ? (sides >> a.index & 1)
        : mode === 'hint' ? (a.suggestedIndex ?? a.offers.findIndex(x => x.ready))
          : Number(mode === 'right');
      const side = a.firstIndex === null ? choice : 1 - a.firstIndex;
      setManualAim(state, true, a.offers[side].x, a.offers[side].y);
      return;
    }
    let best = null, score = -Infinity;
    for (const offer of a.offers) {
      if (!offer.ready) continue;
      const role = offer.id === 'ammo' ? 3 : offer.id === 'repair' && state.fence.hp < state.fence.maxHp ? 5 : 2;
      const value = (r.counts[offer.id] === 0 ? 20 : 0) + offer.progress * 10 + role;
      if (value > score) {
        best = offer;
        score = value;
      }
    }
    if (best) setManualAim(state, true, best.x, best.y);
  };
}

function play(original, stage, seed, tag, mode) {
  const p = structuredClone(original);
  const rematch = mode !== 'base';
  if (pins[stage]) {
    const affixId = pins[stage];
    assert.ok(setGemTarget(p, { affixId, minRarity: stage === 50 ? 'mythic' : 'supreme' }).ok);
  }
  const forecast = getRematchView(p, stage);
  if (pins[stage]) assert.ok(forecast.reward.matched);
  let lastAt = null, oldWave = -1, misses = 0, finalState;
  const calls = [], waveTimes = {}, kind = getRematchSpec(stage).kind;
  const effect = { ammo: 0, charge: 0, cooldown: 0, skills: 0, heal: 0, blocks: 0 };
  const milestones = [];
  function observeTick(state) {
    finalState = state;
    if (state.wave.current !== oldWave) {
      oldWave = state.wave.current;
      waveTimes[oldWave] = state.time;
    }
    const rec = state.systems.rematch;
    if (!rec) return;
    if (rec.active && (!milestones.length || milestones.at(-1).wave !== rec.active.wave)) {
      milestones.push({ wave: rec.active.wave, at: +rec.active.at.toFixed(2), startUses: rec.active.startUses });
      assert.ok(validateRun(exportRun(state)).ok);
    }
    if (!rec.last || rec.last.at === lastAt) return;
    lastAt = rec.last.at;
    const event = rec.last;
    const signal = milestones.at(-1);
    if (event.effect) for (const id in effect) effect[id] += event.effect[id];
    if (event.result === 'missed') ++misses;
    calls.push({
      wave: signal.wave, id: event.id, via: event.via,
      seconds: +(event.at - signal.at).toFixed(2), effect: event.effect,
    });
  }
  const sides = (seed + stage / 10 * 7 + ['no', 'yes', 'full'].indexOf(tag) * 5) & 15;
  const r = fight(p, stage, seed, 'balanced', {
    runId: ['rematch', tag, mode, stage, seed].join('-'), guided: false, rematch, check: true, abandonAt: 280,
    control: controller(mode, sides), observeTick, overdrive: mode === 'base' || mode === 'auto',
    chooseCard(state, scores, picks) {
      if (!picks.length) return openingAdvice(state)?.index;
    },
  });
  assert.ok(validateProfile(p).ok);
  const final = getRematchStatus(finalState);
  const won = r.result === 'victory';
  const awarded = finalState.settlement?.rematch;
  if (rematch) {
    assert.ok(final && awarded, 'missing supply result ' + tag + ' ' + stage + ' ' + mode);
    assert.equal(awarded.isNew, won && final.met);
    if (awarded.isNew) {
      assert.deepEqual(awarded.reward, forecast.reward);
      assert.equal(p.gems.bag.find(g => g.id === awarded.gemId)?.affixId, forecast.reward.affixId);
      assert.equal(getRematchView(p, stage).claimed, true);
      assert.equal(getRematchView(p, stage).mastered, final.perfect);
    }
    const before = JSON.stringify(p);
    assert.equal(settleRun(p, finalState).rematch.gemId, awarded.gemId);
    assert.equal(JSON.stringify(p), before);
  } else {
    assert.equal(final, null);
    assert.equal(awarded, undefined);
  }
  const lastRoom = waveTimes[18] === undefined ? null : +(r.duration - waveTimes[18]).toFixed(2);
  return {
    stage, kind, tag, mode, seed, won, result: r.result, wave: r.wave, duration: r.duration,
    minHp: r.minHp, hp: r.hp, pauses: r.pauses, checks: r.checks + milestones.length,
    stars: r.stars, od: r.od, cards: r.cards, plan: r.plan, first: r.firstPick,
    saved: final?.saved || 0, contract: won && !!final?.met, perfect: won && !!final?.perfect,
    ...(mode === 'blind' ? { sides } : {}),
    misses, calls, effect, lastRoom, loot: rematchReward(p, stage), awarded,
  };
}

for (const tag of sets) for (const stage of stages) {
  const profile = source(tag, stage);
  for (const seed of seeds) for (const mode of modes) {
    const row = play(profile, stage, seed, tag, mode);
    rows.push(row);
    if (rows.length % 4 === 0) {
      save();
      console.log(rows.length, tag, stage, seed, mode, row.result, row.saved, row.perfect, row.duration);
    }
  }
}
save();
