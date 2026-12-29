import assert from 'node:assert/strict';
import test from 'node:test';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';
import {createController} from '../src/boot.js';
import {applyWallDamage} from '../src/systems/combat.js';
import {createGearItem, previewAutoEquipGear} from '../src/systems/progression.js';
import {wallReport} from '../src/ui/debrief.js';
import {partStatChanges} from '../src/ui/loadouts.js';
import {PROFILE_KEY, loadRun, loadProfile} from '../src/storage.js';

async function session() {
  const profile=buildLegacyProfile(5,{highest:5,selected:5});
  const data=new Map([[PROFILE_KEY,JSON.stringify(profile)]]);
  const store={
    getItem:k=>data.get(k)??null,
    setItem:(k,v)=>data.set(k,String(v)),
    removeItem:k=>data.delete(k),
  };
  const controller=await createController({storage:store,fetch:()=>assert.fail('Unexpected network')});
  const start=controller.act('start',{seed:539,stage:5});
  assert.equal(start.ok,true);
  return {game:controller,state:controller.getState(),p:controller.getProfile(),store};
}

test('wall review excludes blocks and overkill, ranks real HP loss and survives reload',async()=>{
  const {game,state,store}=await session();
  state.fence.flatDr=0;
  state.fence.pctDr=0;
  state.fence.immunityHits=1;
  const hit=(n,opt)=>applyWallDamage(state,n,null,opt);
  assert.equal(hit(120,{isMelee:true}),0);
  assert.deepEqual(wallReport(state).rows,[]);
  state.fence.shieldTimer=0;
  const ranged=hit(250,{isRanged:true});
  const melee=hit(90,{isMelee:true});
  const burn=hit(19,{source:'burn'});
  const splash=hit(12,{source:'blast'});
  assert.ok(splash>0);
  const report=wallReport(state);
  assert.equal(report.total,ranged+melee+burn+splash);
  assert.equal(report.rows[0].key,'ranged');
  assert.equal(report.rows[0].amount,ranged);
  assert.equal(game.act('pause').ok,true);
  const restored=loadRun(store);
  assert.ok(restored);
  assert.deepEqual(wallReport(restored),report);
  state.fence.hp=12;
  hit(10000,{isMelee:true});
  assert.equal(wallReport(state).total,report.total+12);
  assert.equal(wallReport(state).percent,0);
});

test('legacy wall damage is marked partial and a two-star wall is never shown as full',async()=>{
  const {state}=await session();
  state.stats.fenceDamage=277;
  delete state.stats.wallLoss;
  state.fence.immunityHits=0;
  applyWallDamage(state,60,null,{isMelee:true});
  assert.equal(wallReport(state).partial,true);
  assert.equal(wallReport({fence:{hp:9989,maxHp:10000}}).percent,99.8);
  assert.equal(wallReport({fence:{hp:4999,maxHp:10000}}).percent,49.9);
  assert.equal(wallReport({fence:{hp:0,maxHp:0}}),null);
  assert.equal(wallReport({fence:state.fence,stats:{wallLoss:{melee:Infinity,burn:-1,ranged:'100'}}}).total,0);
});

test('approved equipment quote matches the next round exactly, not a paused snapshot',async()=>{
  const {game,state,p,store}=await session();
  game.act('pause');
  const worn={...p.gear.equipped};
  const oldAttack=state.metaStats.baseAtk;
  const slot='helmet';
  const better=createGearItem(p,{slot,rarity:'supreme',rng:()=>.35});
  const expected=previewAutoEquipGear(p,{slots:[slot]});
  assert.ok(expected.ok);
  assert.ok(partStatChanges(expected).some(c=>c.spec.stat==='baseAtk' && c.after>c.before));
  assert.equal(game.act('autoEquipBestGear',{slots:['boots'],expected}).ok,false);
  assert.deepEqual(p.gear.equipped,worn);
  const result=game.act('autoEquipBestGear',{slots:[slot],expected});
  assert.ok(result.ok);
  assert.equal(loadProfile(store).gear.equipped[slot],better.id);
  assert.equal(game.getState().metaStats.baseAtk,oldAttack);
  assert.ok(game.act('restart').ok);
  assert.equal(game.getState().metaStats.baseAtk,expected.after.baseAtk);
  assert.equal(game.getState().metaStats.combatPower,expected.after.combatPower);
  assert.ok(game.act('restoreAutoEquipGear',{undo:result.undo}).ok);
  assert.deepEqual(loadProfile(store).gear.equipped,worn);
  assert.equal(game.act('restoreAutoEquipGear',{undo:result.undo}).reason,'staleGear');
  assert.ok(game.act('restart').ok);
  assert.equal(game.getState().metaStats.baseAtk,oldAttack);
});
