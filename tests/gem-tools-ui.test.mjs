import assert from 'node:assert/strict';
import test from 'node:test';
import {ACTIONS,createController} from '../src/boot.js';
import {createProfile} from '../src/engine.js';
import {PROFILE_KEY,loadProfile,validateProfile} from '../src/storage.js';
import {
  createGemItem,equipGem,previewGemFit,previewGemSynthesis,previewGemRecycle,MAX_CURRENCY_AMOUNT,
} from '../src/systems/progression.js';
import {groupGems} from '../src/ui/gem-tools.js';
import {BAG_VIEW_SIZE,pageRows} from '../src/ui/bag-page.js';
import {pageName,socketName} from '../src/ui/gem-fit.js';
import {partStatChanges} from '../src/ui/loadouts.js';

async function harness(profile) {
  assert.ok(validateProfile(profile).ok);
  const rows=new Map([[PROFILE_KEY,JSON.stringify(profile)]]);
  const storage={getItem:k=>rows.get(k)??null,setItem:(k,s)=>rows.set(k,s),removeItem:k=>rows.delete(k)};
  const create=()=>createController({storage,fetch:()=>assert.fail('Unexpected network')});
  const api=await create();
  return {storage,api,profile:api.getProfile(),create};
}

test('quick-fill empty sockets, regular preview and undo use the same quoted inputs through controller and storage',async()=>{
  const p=createProfile();
  for(let i=0;i<3;i++)createGemItem(p,{affixId:'gun_volley',rarity:'rare'});
  for(const key of ['applyGemFit','restoreGemFit','applyGemSynthesis','applyGemRecycle']) assert.ok(ACTIONS.includes(key));
  const {api,profile,storage}=await harness(p);
  const expected=previewGemFit(profile,{pageIndex:0});
  assert.ok(expected.ok);
  assert.equal(expected.gemsChanged,1);
  const swapped=api.act('autoFillGemPage',{pageIndex:0,expected});
  assert.ok(swapped.ok);
  const snapshot=loadProfile(storage).gems.pages[0].sockets;
  assert.deepEqual(snapshot,expected.next);
  assert.equal(api.act('restoreGemFit',{undo:swapped.undo}).ok,true);
  assert.deepEqual(loadProfile(storage).gems.pages[0].sockets,expected.sockets);
  assert.ok(api.act('applyGemFit',{expected,pageIndex:0}).ok);
  assert.equal(api.act('applyGemFit',{expected,pageIndex:0}).ok,false);
  assert.deepEqual(loadProfile(storage).gems.pages[0].sockets,snapshot);
});

test('a stale socket swap and two synth confirms cannot spend or duplicate originals',async()=>{
  const p=createProfile();
  for(let i=0;i<42;i++)createGemItem(p,{affixId:'crit_rate',rarity:'rare'});
  const {api,profile,storage}=await harness(p);
  const quote=previewGemFit(profile);
  assert.ok(quote.ok);
  const locked=quote.changes[0].to;
  assert.ok(api.act('toggleGemLock',{gemId:locked}).ok);
  const original=structuredClone(profile.gems);
  assert.equal(api.act('applyGemFit',{expected:quote}).ok,false);
  assert.deepEqual(profile.gems,original);
  const expected=previewGemSynthesis(profile);
  assert.ok(expected.ok);
  const before=profile.gems.bag.length;
  const result=api.act('applyGemSynthesis',{expected});
  assert.ok(result.ok);
  const saved=storage.getItem(PROFILE_KEY);
  assert.equal(profile.gems.bag.length,before-expected.consumedCount+expected.retainedCount);
  assert.ok(profile.gems.bag.find(g=>g.id===locked).locked);
  assert.equal(api.act('applyGemSynthesis',{expected}).ok,false);
  assert.equal(storage.getItem(PROFILE_KEY),saved);
  assert.equal(loadProfile(storage).gems.bag.length,profile.gems.bag.length);
});

test('at the coin cap, one explicitly chosen duplicate may free space once, without touching equipped gems',async()=>{
  const p=createProfile();
  p.currency=p.currencies.coins=MAX_CURRENCY_AMOUNT;
  for(let i=0;i<12;i++)createGemItem(p,{rarity:'supreme',affixId:'crit_rate'});
  const equipped=p.gems.bag.at(-1);
  assert.ok(equipGem(p,equipped.bucket,0,equipped.id).ok);
  const {api,profile,storage,create}=await harness(p);
  const all=previewGemRecycle(profile);
  const excludeIds=all.ids.slice(1);
  const expected=previewGemRecycle(profile,{excludeIds});
  assert.equal(expected.count,1);
  assert.equal(expected.coins,0);
  assert.ok(expected.lostCoins>0);
  const request={expected,excludeIds};
  const initial=storage.getItem(PROFILE_KEY);
  assert.equal(api.act('applyGemRecycle',request).reason,'confirmRecycle');
  request.confirmed=true;
  assert.equal(api.act('applyGemRecycle',request).reason,'recycleCapped');
  assert.equal(storage.getItem(PROFILE_KEY),initial);
  request.allowLoss=true;
  assert.ok(api.act('applyGemRecycle',request).ok);
  assert.equal(profile.gems.bag.length,11);
  assert.ok(profile.gems.bag.some(g=>g.id===equipped.id));
  const fresh=await create();
  assert.equal(fresh.act('applyGemRecycle',request).ok,false);
  assert.equal(fresh.getProfile().gems.bag.length,11);
  assert.equal(fresh.getProfile().currencies.coins,MAX_CURRENCY_AMOUNT);
});

test('effective stats expose special skill effects and allow genuine decreases',()=>{
  const base={elemDmg:{},specialGems:{arcPathParalyzeAtk:.5,freezeBurnStacks:2}};
  const after={elemDmg:{},specialGems:{arcPathParalyzeAtk:.25,thermoBurnSec:2}};
  const deltas=partStatChanges({ok:true,before:base,after});
  assert.equal(deltas.length,3);
  assert.ok(deltas.every(row=>row.spec.name.en && row.spec.name.zh));
  assert.equal(deltas.find(x=>x.spec.stat==='special.arcPathParalyzeAtk').after,25);
  assert.equal(deltas.find(x=>x.spec.stat==='special.thermoBurnSec').spec.unit,'s');
  assert.equal(deltas.find(x=>x.spec.stat==='special.freezeBurnStacks').after,0);
});

test('compact rows group matching grades and effects only, retaining all IDs for the exact quote',()=>{
  const source=[
    {id:'a',rarity:'rare',affixId:'crit_rate'},
    {id:'b',rarity:'rare',affixId:'crit_dmg'},
    {id:'c',rarity:'rare',affixId:'crit_rate'},
    {id:'d',rarity:'epic',affixId:'crit_rate'},
  ];
  assert.deepEqual(groupGems(source).map(g=>g.ids),[['a','c'],['b'],['d']]);
  assert.equal(socketName('zh','glyph',0),'三角 1');
  assert.match(pageName('en',7),/8/);
  assert.match(pageName('zh',2),/3/);
});

test('paging is isolated per profile, preserves inventory and resets when switching filters',()=>{
  const list=Array.from({length:1024},(_,i)=>({id:'gem_'+i}));
  const pristine=structuredClone(list);
  let draws=0;
  const doc={
    createElement(tag) {return {tag,children:[],setAttribute(k,v){this[k]=v;},append(child){this.children.push(child);},
      addEventListener(k,fn){this[k]=fn;}};},
    createTextNode(text){return {text};},
  };
  const ctx={profile:{},doc,lang:'en',rerender:()=>{draws++;}};
  const page=pageRows(ctx,'gem',list,'all');
  assert.equal(page.rows.length,BAG_VIEW_SIZE);
  const nav=page.controls('top');
  nav.children.at(-1).click();
  assert.equal(draws,1);
  assert.equal(pageRows(ctx,'gem',list,'all').rows[0].id,'gem_'+BAG_VIEW_SIZE);
  assert.equal(pageRows({...ctx,profile:{}},'gem',list,'all').rows[0].id,'gem_0');
  assert.equal(pageRows(ctx,'gem',list,'rare').rows[0].id,'gem_0');
  assert.deepEqual(list,pristine);
});
