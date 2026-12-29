import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile} from '../src/state.js';
import {capacityRisk,receiptLines} from '../src/ui/supply-report.js';
import {
  claimIdlePatrol,getPatrolPendingRewards,performQuickSweep,
  GEM_BAG_LIMIT,GEAR_BAG_LIMIT,createGemItem,createGearItem,MAX_CURRENCY_AMOUNT,
} from '../src/systems/progression.js';

const at=1700000000000;
const hour=3600_000;

test('sweep warns only when its largest possible yield would overflow, with no preview roll',()=>{
  const p=createProfile('zh',{nowMs:at});
  const rng=p.metaRng;
  p.gems.bag.length=GEM_BAG_LIMIT-3;
  p.gear.bag.length=GEAR_BAG_LIMIT-2;
  assert.equal(capacityRisk(p,'sweep').risk,false);
  ++p.gear.bag.length;
  assert.deepEqual(capacityRisk(p,'sweep'),
    {gemSpace:3,gearSpace:1,gemLoss:0,gearLoss:1,variable:true,risk:true});
  assert.equal(capacityRisk(p,'chest',30).risk,false);
  ++p.gear.bag.length;
  assert.equal(capacityRisk(p,'chest',20).risk,false);
  assert.equal(capacityRisk(p,'chest',30).gearLoss,1);
  assert.equal(capacityRisk(p,'patrol',{gemCount:4,gearCount:3}).gemLoss,1);
  assert.equal(p.metaRng,rng);
});

test('at full capacity, receipt includes only credited resources and never lists a sold item twice',()=>{
  const p=createProfile('zh',{nowMs:at});
  p.campaign.highestCleared=60;
  p.commander.level=150;
  while(p.gems.bag.length<GEM_BAG_LIMIT)createGemItem(p);
  while(p.gear.bag.length<GEAR_BAG_LIMIT)createGearItem(p);
  p.currency=p.currencies.coins=MAX_CURRENCY_AMOUNT-2;
  const now=at+12*hour;
  const pending=getPatrolPendingRewards(p,now);
  const risk=capacityRisk(p,'patrol',pending);
  assert.equal(risk.gemLoss,4);
  assert.equal(risk.gearLoss,3);
  const balance={...p.currencies};
  const result=claimIdlePatrol(p,now);
  const lines=receiptLines(result.rewards);
  assert.equal(result.rewards.convertedGems,4);
  assert.equal(result.rewards.salvagedGear,3);
  assert.equal(lines.find(r=>r.key==='coins').amount,2);
  for (const {key,amount} of lines) assert.equal(amount,p.currencies[key]-balance[key],key);
  assert.equal(claimIdlePatrol(p,now).ok,false);
  const swept=performQuickSweep(p,now);
  assert.ok(swept.ok);
  assert.equal(receiptLines(swept.rewards).some(row=>['gemsAdded','gearAdded','coins'].includes(row.key)),false);
});

test('receipts tolerate missing fields, reject invalid derivatives and retain exact quantities',()=>{
  assert.deepEqual(receiptLines(),[]);
  assert.deepEqual(receiptLines({coins:Infinity,manuals:-1,gearAdded:2,blueprints:NaN,
    exp:'20',convertedGems:4,convertedCoins:100,diamonds:50,keys:2.3,gemsAdded:0}),
    [{key:'diamonds',amount:50},{key:'gearAdded',amount:2}]);
});
