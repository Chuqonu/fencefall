import test from 'node:test';
import assert from 'node:assert/strict';
import {createController,ACTIONS} from '../src/boot.js';
import {PROFILE_KEY,loadProfile} from '../src/storage.js';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';
import {getImprintView,previewImprint,applyImprint,createGearItem,computeMetaStats} from '../src/systems/progression.js';
import {suggestImprint} from '../src/ui/engraving.js';
import {partStatChanges} from '../src/ui/loadouts.js';
import {PATTERN_ART,lostTiers,projectSwap} from '../src/ui/gear-sets.js';

function setup(highest=300) {
  return buildLegacyProfile(200,{highest,selected:200,nowMs:1700000000000});
}
const gun='vanguard_ballistics';
const arc='tesla_grid';
const wall='aegis_bastion';

function mark(p,id,n) {
  const itemIds=suggestImprint(getImprintView(p),null,id,n);
  const expected=previewImprint(p,{setId:id,itemIds});
  assert.equal(expected.ok,true,expected.reason);
  const result=applyImprint(p,{setId:id,itemIds,expected});
  assert.equal(result.ok,true,result.reason);
  return result;
}

test('all six patterns have distinct art and can preview each unlocked tier without touching RNG or inventory',()=>{
  const p=setup();
  const old=structuredClone(p);
  const v=getImprintView(p);
  assert.equal(new Set(v.patterns.map(k=>PATTERN_ART[k.id]?.icon).filter(Boolean)).size,6);
  for (const pattern of v.patterns) {
    for (const tier of [2,4]) {
      const itemIds=suggestImprint(v,'arc',pattern.id,tier);
      assert.equal(itemIds.length,tier);
      assert.equal(new Set(itemIds).size,tier);
      assert.deepEqual(itemIds,suggestImprint(v,'arc',pattern.id,tier));
      const quote=previewImprint(p,{setId:pattern.id,itemIds});
      assert.ok(quote.ok,quote.reason);
      assert.equal(quote.activeAfter.at(-1).tier,tier);
    }
  }
  assert.deepEqual(p,old);
});

test('a locked tier, insufficient free parts and a full inventory never suggest an invalid action',()=>{
  const p=setup(200);
  let view=getImprintView(p);
  assert.equal(suggestImprint(view,'breach',gun,2).length,2);
  assert.deepEqual(suggestImprint(view,'breach',gun,4),[]);
  assert.deepEqual(suggestImprint(view,'breach',wall,2),[]);
  assert.deepEqual(suggestImprint(view,'breach','__proto__',2),[]);
  assert.deepEqual(suggestImprint(view,'breach',gun,0),[]);
  assert.deepEqual(suggestImprint({...view,used:view.limit},'breach',gun,2),[]);
  for (const item of p.gear.bag) item.locked=true;
  view=getImprintView(p);
  assert.deepEqual(suggestImprint(view,'breach',gun,2),[]);
});

test('suggestions preserve saved parts and existing bonuses, even at the imprint limit',()=>{
  const p=setup();
  const view=getImprintView(p);
  view.parts.slice(0,4).forEach(item=>item.routes=['arc']);
  assert.deepEqual(suggestImprint(view,'breach',gun,2),view.parts.slice(4).map(part=>part.itemId));
  const pair=mark(p,gun,2);
  const oldIds=pair.undo.itemIds;
  const quartet=mark(p,wall,4);
  assert.ok(!quartet.undo.itemIds.some(id=>oldIds.includes(id)));
  const full=getImprintView(p);
  full.used=full.limit;
  const itemIds=suggestImprint(full,'arc',arc,4);
  assert.equal(itemIds.length,4);
  assert.ok(!itemIds.some(id=>oldIds.includes(id)));
  const protectWall=suggestImprint(full,'guard',arc,4);
  assert.ok(oldIds.every(x=>protectWall.includes(x)));
  const q=previewImprint(p,{setId:arc,itemIds});
  assert.deepEqual(lostTiers(q.activeBefore,q.activeAfter).map(e=>[e.setId,e.tier]),[[wall,2],[wall,4]]);
  assert.equal(q.nextUsed,q.used);
  assert.ok(q.activeAfter.some(s=>s.setId===gun && s.tier===2));
});

test('set previews include real cooldown, resistance and piercing stats and respect caps',()=>{
  const p=setup();
  const before=computeMetaStats(p);
  const q=mark(p,arc,4).undo;
  const after=computeMetaStats(p);
  const changes=partStatChanges(q);
  for (const k of ['cdr','ignoreResistChance']) {
    const row=changes.find(r=>r.spec.stat===k);
    if (after[k]!==before[k]) {
      assert.ok(row);
      assert.equal(row.before,Math.round(before[k]*10000)/100);
      assert.equal(row.after,Math.round(after[k]*10000)/100);
    } else assert.equal(row,undefined);
  }
  const v=mark(setup(),gun,4).undo;
  assert.ok(partStatChanges(v).some(c=>c.spec.stat==='gunPierceBonus' && c.after-c.before===1));
});

test('single-slot changes display exactly the tier lost and do not mutate gear',()=>{
  const p=setup();
  const q=mark(p,arc,4).undo;
  const slot=q.changes[0].slot;
  const reserve=createGearItem(p,{slot,rarity:'supreme'});
  const before=structuredClone(p.gear);
  const effects=projectSwap(p,[{slot,to:reserve.id}]);
  assert.deepEqual(lostTiers(effects.activeBefore,effects.activeAfter).map(e=>e.tier),[4]);
  assert.deepEqual(p.gear,before);
});

test('controller persists marks, isolates paused combat, rejects stale confirmation, and undoes exact parts after restart',async()=>{
  const data=new Map([[PROFILE_KEY,JSON.stringify(setup())]]);
  const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
  const api=await createController({storage,fetch:()=>assert.fail('No network')});
  assert.ok(ACTIONS.includes('applyImprint')&&ACTIONS.includes('restoreImprint'));
  assert.ok(api.act('start',{seed:497,stage:1}).ok);
  api.act('pause');
  const stats=structuredClone(api.getState().metaStats);
  const p=api.getProfile();
  const itemIds=suggestImprint(getImprintView(p),null,arc,4);
  const expected=previewImprint(p,{setId:arc,itemIds});
  const result=api.act('applyImprint',{itemIds,setId:arc,expected});
  assert.equal(result.ok,true,result.reason);
  assert.deepEqual(api.getState().metaStats,stats);
  assert.equal(getImprintView(loadProfile(storage)).used,4);
  const stale=api.act('applyImprint',{itemIds,setId:wall,expected});
  assert.equal(stale.reason,'staleGear');
  assert.deepEqual(api.getState().metaStats,stats);
  assert.ok(api.act('restart',{seed:498}).ok);
  assert.equal(api.getState().metaStats.resonance.overloadMult,0.55);
  assert.ok(api.act('restoreImprint',{undo:result.undo}).ok);
  assert.equal(api.getState().metaStats.resonance.overloadMult,0.55);
  assert.equal(getImprintView(loadProfile(storage)).used,0);
  assert.equal(api.act('restoreImprint',{undo:result.undo}).ok,false);
});
