import test from 'node:test';
import assert from 'node:assert/strict';
import {createDefaultProfile, createRunState} from '../src/state.js';
import {advance, enterEndless} from '../src/engine.js';
import {configureDoctrine} from '../src/systems/doctrines.js';
import {createBlueprints, setBlueprint} from '../src/systems/blueprints.js';
import {updateDrafts, chooseDraft, draftXpCost} from '../src/systems/drafts.js';
import {chainSize, previewChain, setChainMode, takeChain} from '../src/systems/draft-chain.js';
import {validateProfile} from '../src/storage.js';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';

function ready(seed=1) {
  const p=buildLegacyProfile(100,{highest:100,selected:100});
  p.blueprints=createBlueprints();
  configureDoctrine(p,{id:['guard','breach','arc'][seed%3]});
  setBlueprint(p,{id:['gun_split_4','gun_fire_bullet','combo_ice_cdr'][seed%3]});
  const r=createRunState({profile:p,stage:100,seed});
  r.openingDraftPending=0;
  r.time=8;
  r.xp=draftXpCost(1)+draftXpCost(2)+draftXpCost(3);
  assert.equal(updateDrafts(r).ok,true);
  assert.equal(r.pendingDrafts,2);
  return {p,r};
}

test('all three displayed sets equal their individual choices including RNG, next queue and combat state', () => {
  for(let seed=11;seed<41;seed++) {
    const {r} = ready(seed);
    const untouched=structuredClone(r);
    assert.equal(chainSize(r),3);
    for(let i=0;i<3;i++) {
      const preview=previewChain(r,i);
      assert.equal(preview.cards.length,3);
      assert.deepEqual(r,untouched,'a preview consumed random numbers or changed the build');
      const single=structuredClone(r);
      for (const [n,j] of preview.picks.entries()) {
        assert.equal(single.draft.options[j].id,preview.cards[n].id);
        assert.equal(chooseDraft(single,j).ok,true);
      }
      const group=structuredClone(r);
      assert.equal(takeChain(group,i,'old').ok,false);
      assert.deepEqual(group,r);
      const result=takeChain(group,i,preview.signature);
      assert.equal(result.ok,true);
      assert.deepEqual(result.chain,preview.cards.map(c=>c.id));
      assert.equal(group.phase,'playing');
      assert.deepEqual(group,single);
      assert.equal(takeChain(group,i,preview.signature).ok,false);
      advance(group,.1);advance(single,.1);
      assert.deepEqual(group,single);
    }
  }
});

test('chain is opt-in after stage five and absent on old saves, with no permanently automatic picks', () => {
  const fresh=createDefaultProfile();
  const run=createRunState({profile:fresh});
  run.xp=200;
  updateDrafts(run);
  assert.equal(chainSize(run),1);
  assert.equal(setChainMode(fresh,run,true).ok,false);
  const {p,r}=ready();
  delete p.blueprints.chain;
  assert.equal(validateProfile(p).value.blueprints.chain,false);
  assert.equal(setChainMode(p,r,1).ok,false);
  assert.equal(setChainMode(p,r,true).ok,true);
  assert.equal(validateProfile(p).value.blueprints.chain,true);
  assert.equal(r.phase,'draft');
  assert.equal(chooseDraft(r,0).ok,true);
  assert.equal(chainSize(r),2);
  assert.equal(setChainMode(p,r,false).ok,true);
  assert.equal(validateProfile(p).value.blueprints.chain,false);
  p.blueprints.chain='yes';
  assert.equal(validateProfile(p).ok,false);
});

test('the gap between independent prompts banks XP, preserves queued rewards and releases in an emergency', () => {
  const r=createRunState({seed:42});
  r.time=3.2;
  r.xp=r.nextDraftXp;
  assert.equal(updateDrafts(r).ok,true);
  assert.equal(chooseDraft(r,0).ok,true);
  r.xp=r.nextDraftXp;
  r.time=4.6;
  assert.equal(updateDrafts(r).reason,'pacing_deferred');
  assert.equal(r.xp,r.nextDraftXp);
  r.time=6.2;
  assert.equal(updateDrafts(r).ok,true);
  chooseDraft(r,0);
  r.pendingRoulettes=[{id:'late-chest',rolls:5,wave:5}];
  r.time=6.4;
  assert.equal(updateDrafts(r).ok,false);
  assert.equal(r.pendingRoulettes.length,1);
  r.fence.hp=1;
  r.fence.flashTimer=.1;
  assert.equal(updateDrafts(r).ok,true);
  assert.equal(r.eliteRoulette.rolls,5);
  assert.equal(r.pendingRoulettes.length,0);
});

test('arrival and imminent salvos stay readable without losing a level or a supply', () => {
  const r=createRunState({stage:260});
  r.time=90;
  r.systems.waves={approach:{spawnAt:92}};
  r.xp=r.nextDraftXp;
  assert.equal(updateDrafts(r).reason,'pacing_deferred');
  r.systems.waves={bossAt:92};
  r.time=93.3;
  assert.equal(updateDrafts(r).reason,'pacing_deferred');
  r.time=94;
  r.systems.frontier={salvo:{until:95.5}};
  assert.equal(updateDrafts(r).reason,'pacing_deferred');
  r.time=95.6;
  assert.equal(updateDrafts(r).ok,true);
  assert.equal(r.draftLevel,1);
  r.trial=true;
  r.phase='victory';r.draft=null;
  assert.equal(enterEndless(r).ok,true);
  assert.equal(r.trial,false);
  assert.equal(r.systems.frontier,undefined);
});
