import test from 'node:test';
import assert from 'node:assert/strict';
import {createDefaultProfile, createRunState} from '../src/state.js';
import {applyDraftCard} from '../src/systems/hero.js';
import {getCard, isCardEligible, SKILLS} from '../src/data/skills.js';
import {exportSave, importSave, validateProfile} from '../src/storage.js';
import {chooseDraft, focusDraft, formatOption, getFocusOffer, rollEliteRoulette, claimEliteRoulette} from '../src/systems/drafts.js';
import {
  PLAN_CARDS, activePlan, blueprintPath, blocksBlueprint, createBlueprints,
  planInLobby, readBlueprints, setBlueprint,
} from '../src/systems/blueprints.js';
import {configureDoctrine} from '../src/systems/doctrines.js';
import {computeMetaStats, settleRun} from '../src/systems/progression.js';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';

function withPlan(id = 'gun_fire_bullet') {
  const p = buildLegacyProfile(150, {highest: 150, selected: 150});
  p.blueprints = createBlueprints();
  assert.equal(setBlueprint(p, {id}).ok, true);
  return p;
}

test('all combos and evolutions yield legal finite paths and honor research skips', () => {
  assert.equal(PLAN_CARDS.length, 37);
  const p = withPlan();
  for (const level of [1, 3, 6, 10, 14, 18, 26, 30, 31]) {
    const stats = computeMetaStats(p);
    stats.startSkills = [];
    stats.skillLevels = Object.fromEntries(Object.keys(SKILLS).map(id => [id, level]));
    for (const target of PLAN_CARDS) {
      const label = target.id + ' @' + level;
      const path = planInLobby(stats, target.id);
      if (level >= 14) assert.equal(path.blocked, null, label);
      if (path.blocked) {
        assert.equal(path.blocked.kind, 'level', label);
        assert.equal(path.steps.length, 0);
        continue;
      }
      assert.ok(path.steps.length >= 1 && path.steps.length <= 6, label);
      if (target.id === 'blade_storm' && level === 14) {
        assert.equal(path.steps.filter(c => c.id === 'blade_multi').length, 2);
      }
      const run = createRunState({profile:p, stage: 150, metaStats: stats, seed: 73});
      const rng = run.rng;
      for (const card of path.steps) {
        assert.equal(isCardEligible(card, run), true, label + '/' + card.id);
        assert.equal(applyDraftCard(run, card.id).ok, true, label + '/' + card.id);
      }
      assert.equal(blueprintPath(run, target.id).complete, true, label);
      assert.equal(run.rng, rng);
    }
  }
});

test('previews avoid impossible branches and warn before a slot or ammo conflict', () => {
  const p = withPlan('combo_fire_tornado');
  const m = computeMetaStats(p);
  m.skillLevels.cyclone = 14;
  const r = {upgrades:{}, metaStats:m, learnedSkills:['dry_ice', 'electro_pierce']};
  const path = blueprintPath(r,'combo_fire_tornado');
  assert.equal(path.blocked, null);
  assert.equal(blocksBlueprint(r, getCard('learn_airstrike'), path), true);
  assert.equal(blocksBlueprint(r, getCard('learn_fuel_bomb'), path), false);
  r.learnedSkills.push('fuel_bomb');
  assert.deepEqual(blueprintPath(r,'combo_fire_tornado').steps.map(c=>c.id),['learn_cyclone','combo_fire_tornado']);
  r.learnedSkills.push('armored_car');
  assert.equal(blueprintPath(r,'combo_fire_tornado').blocked.kind,'slots');
  r.upgrades.gun_split_2 = 1;
  assert.equal(blueprintPath(r,'gun_cryo_bullet').blocked.kind,'conflict');
  r.metaStats.unlockedSkills = ['thermobaric'];
  r.learnedSkills = [];
  assert.equal(blueprintPath(r,'combo_elec_cdr').blocked.kind,'commander');
});

test('a focused exchange replaces only slot 3 and cannot spend twice, bypass legality or mutate a snapshot', () => {
  const profile = withPlan();
  const run = createRunState({profile, stage:150, seed:42});
  assert.equal(setBlueprint(profile, {id:'gun_split_4'}).ok, true);
  run.phase = 'draft';
  run.draft = {options:['gun_burst','gun_volley','gun_pierce'].map(k=>formatOption(run, getCard(k)))};
  const rng = run.rng;
  const prior = structuredClone(run.draft);
  const offer = getFocusOffer(run);
  assert.equal(offer.id, 'gun_fire_bullet');
  assert.equal(focusDraft(run, {...offer,id:'gun_split_4'}).ok,false);
  assert.equal(focusDraft(run, {...offer,replaced:'gun_burst'}).ok,false);
  assert.deepEqual(run.draft, prior);
  const budget = run.rerollsLeft;
  assert.equal(focusDraft(run, offer).ok, true);
  assert.equal(run.rerollsLeft, budget-1);
  assert.deepEqual(run.draft.options.slice(0,2), prior.options.slice(0,2));
  assert.equal(run.draft.options[2].id, 'gun_fire_bullet');
  assert.equal(run.rng, rng);
  assert.equal(focusDraft(run, offer).ok, false);
  assert.equal(run.rerollsLeft, budget-1);
  assert.equal(chooseDraft(run, 2).ok, true);
  assert.equal(blueprintPath(run).complete, true);
  assert.equal(run.gun.element, 'fire');
  assert.equal(focusDraft(run, offer).ok, false);
});

test('an automatic elite drop cannot block a selected plan but a voluntary pivot is legal', () => {
  const profile = withPlan('gun_split_4');
  for (let seed=1; seed<=60; seed++) {
    const state = createRunState({profile, stage:150, seed});
    assert.equal(rollEliteRoulette(state,{rolls:5}).ok,true);
    assert.equal(claimEliteRoulette(state).ok, true);
    assert.equal(blueprintPath(state).blocked, null);
  }
  const r = createRunState({profile,stage:150,seed:4});
  assert.equal(applyDraftCard(r, 'gun_cryo_bullet').ok,true);
  assert.equal(blueprintPath(r).blocked.kind,'conflict');
});

test('locked, malformed and incomplete records never grant a build or erase previous plans', () => {
  const fresh = createDefaultProfile();
  assert.equal(setBlueprint(fresh, {id:'gun_split_4'}).reason, 'planLocked');
  const p = withPlan();
  const saved = structuredClone(p.blueprints);
  for (const id of [true,0,'gun_burst','learn_thermobaric','__proto__',{}, [], undefined]) {
    assert.equal(setBlueprint(p,{id}).ok,false);
    assert.deepEqual(p.blueprints,saved);
  }
  for (const value of [{},null,[],{...saved,targets:{xyz:null}},{...saved,mastered:{gun_split_4:151}},
    {...saved,mastered:{gun_split_4:0}},{...saved,mastered:{gun_split_4:'3'}},{...saved,mastered:{xyz:1}},
    {...saved,mastered:{constructor:5}},{...saved,coins:999}]) {
    assert.equal(readBlueprints(value,150),null);
    assert.equal(validateProfile({...p,blueprints:value}).ok,false);
  }
  assert.deepEqual(readBlueprints(undefined,150), createBlueprints());
  assert.equal(validateProfile(p).ok,true);
});

test('field victories record each build once with independent style targets, rollback and v4 export', () => {
  const p = withPlan();
  assert.equal(configureDoctrine(p,{id:'arc'}).ok,true);
  assert.equal(activePlan(p),null);
  assert.equal(setBlueprint(p,{id:'combo_ice_cdr'}).ok,true);
  assert.equal(configureDoctrine(p,{id:null}).ok,true);
  assert.equal(activePlan(p).id,'gun_fire_bullet');
  for (const [i, phase] of ['defeat','victory','victory'].entries()) {
    const r=createRunState({stage:149+i,profile:p,seed:71,runId:'practice-'+i});
    assert.equal(applyDraftCard(r, 'gun_fire_bullet').ok,true);
    r.phase=phase;
    r.wave.current=r.wave.cleared=20;
    const s=settleRun(p,r);
    assert.deepEqual(s.masteredCards, i===1?['gun_fire_bullet']:[]);
    assert.equal(typeof s.blueprints,'number');
    assert.equal(p.blueprints.mastered.gun_fire_bullet, i===0 ? undefined : 150);
  }
  const mem = new Map();
  const storage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v),removeItem:k=>mem.delete(k)};
  const restored=importSave(exportSave(p,null),storage);
  assert.equal(restored.ok,true);
  assert.deepEqual(restored.profile.blueprints,p.blueprints);
  assert.equal(setBlueprint(p,{id:null}).ok,true);
  assert.equal(activePlan(p),null);
  assert.equal(p.blueprints.targets.arc,'combo_ice_cdr');
});
