import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile} from '../src/engine.js';
import {computeMetaStats,createGemItem,equipGem,restoreGemFit,previewSupplyCrate} from '../src/systems/progression.js';
import {singleSocketQuote} from '../src/systems/doctrines-gems.js';
import {confirmSpend,crateNotice} from '../src/ui/crate-review.js';

const quote=(p,g,index=0)=>singleSocketQuote(p,g.id,index,computeMetaStats);

test('direct drops preview the actual socket, both before/after stats and a reversible change confined to this page',()=>{
  const p=createProfile('en');
  const from=createGemItem(p,{affixId:'gun_volley',rarity:'supreme'});
  const to=createGemItem(p,{affixId:'instakill',rarity:'legendary'});
  assert.equal(from.bucket,to.bucket);
  p.gems.activePageIndex=1;
  assert.ok(equipGem(p,from.bucket,0,from.id,0).ok);
  assert.ok(equipGem(p,from.bucket,0,from.id,1).ok);
  const initial=structuredClone(p);
  const q=quote(p,to);
  assert.ok(q.ok&&q.canUndo);
  assert.equal(q.activePageIndex,1);
  assert.deepEqual(p,initial);
  assert.equal(q.changes[0].from,from.id);
  assert.equal(q.changes[0].to,to.id);
  assert.equal(q.before.gunVolleyBonus,q.after.gunVolleyBonus+1);
  assert.ok(q.after.instakillChance>q.before.instakillChance);
  assert.ok(equipGem(p,to.bucket,0,to.id).ok);
  assert.deepEqual(p.gems.pages[0],initial.gems.pages[0]);
  assert.deepEqual(computeMetaStats(p),q.after);
  const result=restoreGemFit(p,{undo:q});
  assert.ok(result.ok);
  assert.equal(result.powerGain,-q.powerGain);
  assert.deepEqual(p.gems,initial.gems);
  assert.equal(restoreGemFit(p,{undo:q}).ok,false);
});

test('empty-slot and penalty stones can be undone without replacing a locked or pending gem',()=>{
  const p=createProfile();
  const gem=createGemItem(p,{rarity:'rare',affixId:'gun_volley'});
  const other=createGemItem(p,{rarity:'legendary',affixId:'instakill'});
  const fresh=quote(p,gem);
  assert.ok(fresh.fillOnly&&fresh.canUndo);
  assert.ok(equipGem(p,gem.bucket,0,gem.id).ok);
  assert.ok(!quote(p,gem,1).ok);
  for(const index of [-1,3,.1,undefined,Infinity]) {
    assert.ok(!singleSocketQuote(p,other.id,index,computeMetaStats).ok);
  }
  gem.locked=true;
  assert.ok(!quote(p,other).ok);
  gem.locked=false;
  gem.pendingWash={affixId:other.affixId};
  assert.ok(!quote(p,other).ok);
  delete gem.pendingWash;
  assert.ok(restoreGemFit(p,{undo:fresh}).ok);
  assert.equal(p.gems.pages[0].sockets[gem.bucket][0],null);
});

test('a stale swap cannot silently displace a newly picked stone or spend a resource',()=>{
  const p=createProfile();
  const a=createGemItem(p,{rarity:'epic',affixId:'gun_volley'});
  const b=createGemItem(p,{rarity:'mythic',affixId:'crit_max_hp'});
  const c=createGemItem(p,{rarity:'supreme',affixId:'hit_max_hp'});
  assert.ok(equipGem(p,a.bucket,0,a.id).ok);
  const known=quote(p,b);
  assert.ok(equipGem(p,c.bucket,0,c.id).ok);
  const before=structuredClone(p);
  assert.notDeepEqual(known,quote(p,b));
  assert.equal(restoreGemFit(p,{undo:known}).reason,'staleGems');
  assert.deepEqual(p,before);
});

test('credit notes separate certain gem conversions, possible salvage, and resource caps in both languages',()=>{
  const p=createProfile();
  p.currencies.diamonds=1900;
  p.currencies.keys=30;
  p.unlimitedDiamonds=false;
  const q=previewSupplyCrate(p,'radiant',10);
  assert.ok(q.ok);
  assert.equal(confirmSpend(q),false);
  assert.deepEqual(crateNotice(q,'zh'),[]);
  p.currencies.keys=29;
  const paid=previewSupplyCrate(p,'radiant',10);
  assert.equal(paid.paidWith,'diamonds');
  assert.equal(confirmSpend(paid),true);
  assert.equal(confirmSpend({...paid,actualCost:0,unlimited:true}),false);
  const risk={...q,atRisk:true,convertedGems:8,gemFree:2,gearFree:3,maxSalvagedGear:7,capRisk:['coins','forgingStones']};
  assert.equal(confirmSpend(risk),true);
  assert.equal(confirmSpend({...q,capRisk:['manuals']}),true);
  for(const lang of ['zh','en']){
    const lines=crateNotice(risk,lang);
    assert.equal(lines.length,3);
    assert.match(lines[0],/8/);
    assert.match(lines[1],lang==='zh'?/最多 7/:/Up to 7/);
    assert.match(lines[2],lang==='zh'?/金币、锻造石/:/Coins, Forge Stones/);
  }
});
