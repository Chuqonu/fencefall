import assert from 'node:assert/strict';
import test from 'node:test';
import {createRun,prepare} from '../src/engine.js';
import {ENEMIES} from '../src/data/enemies.js';
import {getCard,getEligibleCards,SKILLS} from '../src/data/skills.js';
import {openingAdvice,bestMatch} from '../src/systems/opening-advice.js';
import {draftHasAlternatives,generateDraft,rerollDraft,updateDrafts,chooseDraft,claimEliteRoulette} from '../src/systems/drafts.js';
import {previewChain,takeChain} from '../src/systems/draft-chain.js';
import {applyDraftCard} from '../src/systems/hero.js';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';
import {createBlueprints} from '../src/systems/blueprints.js';

const hand=(stage,ids,levels={},route='guard')=>({
  stageNumber:stage,phase:'draft',metaStats:{skillLevels:levels,doctrine:{id:route,picks:[0,0,0,0]}},
  profileSnapshot:{campaign:{highestCleared:stage-1},doctrines:{active:route},blueprints:createBlueprints()},
  draft:{options:ids.map(id=>getCard(id))},upgrades:{},learnedSkills:[],
});

test('opening guidance uses the actual offers and training instead of blindly taking the first defensive skill',()=>{
  const state=hand(143,['learn_armored_car','gun_cryo_bullet','learn_thermobaric'],{armored_car:1,gun:30,thermobaric:31});
  const original=structuredClone(state);
  const advice=openingAdvice(state);
  assert.equal(advice.id,'learn_thermobaric');
  assert.equal(advice.index,2);
  assert.ok(advice.advantage);
  assert.match(advice.reason.zh,/空/);
  assert.match(advice.reason.en,/air/);
  assert.deepEqual(state,original);
  const ground=hand(1,['learn_thermobaric','learn_armored_car','gun_dmg_amp'],{armored_car:31,gun:30,thermobaric:1});
  assert.equal(openingAdvice(ground).id,'learn_armored_car');
});

test('a personal plan, an ongoing build, an elite supply and endless mode all supersede opener tips',()=>{
  const state=hand(143,['learn_armored_car','gun_rapid_fire','learn_dry_ice'],{dry_ice:31});
  assert.ok(openingAdvice(state));
  assert.equal(openingAdvice({...state,endless:true}),null);
  assert.equal(openingAdvice({...state,phase:'playing'}),null);
  assert.equal(openingAdvice({...state,upgrades:{gun_burst:1}}),null);
  assert.equal(openingAdvice({...state,eliteRoulette:{}}),null);
  state.profileSnapshot.blueprints.targets.guard='gun_split_4';
  assert.equal(openingAdvice(state),null);
});

test('an incoming endless salvo banks a supply and XP until both lanes finish',()=>{
  const r=prepare(createRun({seed:32}));
  r.endless=true;
  r.time=100;
  r.wave.current=80;
  r.xp=r.nextDraftXp;
  r.systems.waves={endlessSignal:{wave:80,first:0,second:2,step:0,result:null}};
  r.pendingRoulettes=[{id:'banked',rolls:1,wave:80}];
  for (const step of [0,1]) {
    r.systems.waves.endlessSignal.step=step;
    assert.equal(updateDrafts(r).reason,'pacing_deferred');
    assert.equal(r.xp,r.nextDraftXp);
    assert.equal(r.pendingRoulettes.length,1);
    assert.equal(r.phase,'playing');
    r.time+=1;
  }
  r.systems.waves.endlessSignal.result='held';
  assert.ok(updateDrafts(r).ok);
  assert.equal(r.eliteRoulette.id,'banked');
  assert.equal(r.pendingRoulettes.length,0);
  assert.ok(claimEliteRoulette(r).ok);
  r.time+=3;
  assert.ok(updateDrafts(r).ok);
  assert.equal(r.phase,'draft');
  assert.equal(r.draftLevel,1);
});

test('capped hands cannot consume rerolls and Tactical Overclock chains stay on the skill side',()=>{
  const profile=buildLegacyProfile(100,{highest:100});
  const r=prepare(createRun({stage:100,profile,seed:311}));
  r.endless=true;
  for(let i=0;i<200;i++) {
    const card=getEligibleCards(r)[0];
    if (!card) break;
    assert.ok(applyDraftCard(r,card.id).ok);
  }
  r.upgrades.skill_overclock=103;
  r.pendingDrafts=2;
  r.rerollsLeft=3;
  r.phase='draft';
  r.draft={options:generateDraft(r),queuedPicks:2};
  assert.deepEqual(r.draft.options.map(c=>c.id),['gun_overclock','skill_overclock']);
  const old=structuredClone(r);
  assert.equal(draftHasAlternatives(r),false);
  assert.equal(rerollDraft(r).reason,'draftExhausted');
  assert.deepEqual(r,old);
  for(const index of [0,1]) {
    const plan=previewChain(r,index);
    assert.ok(plan);
    assert.deepEqual(plan.picks,[index,index,index]);
    assert.deepEqual(r,old);
  }
  const plan=previewChain(r,1);
  assert.ok(takeChain(r,1,plan.signature).ok);
  assert.equal(r.upgrades.skill_overclock,106);
  assert.equal(r.upgrades.gun_overclock,undefined);
});

test('a charged reroll offers at least one new card without producing duplicates',()=>{
  for (let seed=1;seed<=40;seed++) {
    const r=prepare(createRun({seed}));
    r.phase='draft';
    r.rerollsLeft=3;
    r.draft={options:generateDraft(r)};
    for(let j=0;j<3;j++) {
      const before=r.draft.options.map(c=>c.id);
      assert.ok(draftHasAlternatives(r));
      assert.ok(rerollDraft(r).ok);
      assert.ok(r.draft.options.some(c=>!before.includes(c.id)));
      assert.equal(new Set(r.draft.options.map(c=>c.id)).size,3);
    }
    assert.equal(r.rerollsLeft,0);
    assert.ok(chooseDraft(r,0).ok);
  }
});

test('a ground-only card cannot claim a flying weakness, and ballistics use net damage',()=>{
  assert.equal(bestMatch([ENEMIES.wasp],null,SKILLS.fuel_bomb,['fire']),null);
  const armored={...ENEMIES.wasp,ballisticMult:.5};
  assert.equal(bestMatch([armored],null,SKILLS.thermobaric,['fire']),null);
  const best=bestMatch([ENEMIES.wasp,ENEMIES.boss_corpse_ball],ENEMIES.boss_corpse_ball,SKILLS.thermobaric,['fire']);
  assert.equal(best.percent,50);
  assert.equal(best.boss,true);
  assert.equal(best.def,ENEMIES.boss_corpse_ball);
});
