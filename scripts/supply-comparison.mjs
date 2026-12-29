// Replay identical 60 Hz decisions and compare exact drops, not just DPS.
// This deterministic experiment uses no elapsed real time or storage.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {startRun,step,chooseDraft,triggerOverdrive,claimEliteRoulette,takeEvents} from '../src/engine.js';
import {setAutoSupply} from '../src/systems/auto-supply.js';
import {validateProfile} from '../src/storage.js';
import {buildLegacyProfile} from './simulation-fixtures.mjs';

const opts=Object.fromEntries(process.argv.slice(2).map(s=>s.replace(/^--/,'').split('=')));
const seeds=(opts.seeds||'11,927').split(',').map(Number);
const stages=(opts.stages||'2,40,100,200,201,260,300').split(',').map(Number);

function fight(p,stage,seed,auto) {
  const profile=structuredClone(p);
  assert.ok(setAutoSupply(profile,null,auto).ok);
  const r=startRun({profile,stage,seed,runId:'same-run'});
  const draws=[],drops=[];
  let steps=0,manual=0;
  while(!['victory','defeat'].includes(r.phase)) {
    if(++steps>36000)throw Error('Combat did not settle at stage '+stage);
    if (r.eliteRoulette) {
      manual++;
      assert.ok(!auto);
      assert.ok(claimEliteRoulette(r).ok);
    }
    if (r.phase==='draft') {
      const ids=r.draft.options.map(c=>c.id);
      const favorite=['gun_volley','gun_burst','gun_split_2','learn_thermobaric','learn_dry_ice','learn_electro_pierce'];
      const selected=favorite.find(id=>ids.includes(id))||ids[0];
      draws.push([r.wave.current,...ids,selected]);
      assert.ok(chooseDraft(r,ids.indexOf(selected)).ok);
    }
    if(r.overdrive.charge>=100 && r.phase==='playing')triggerOverdrive(r);
    const seen=r.systems.supplyRecap;
    step(r);
    if(auto&&r.systems.supplyRecap!==seen) {
      const receipt=r.systems.supplyRecap.recent.at(-1);
      drops.push([receipt.wave,...receipt.ids]);
    }
    for(const e of takeEvents(r)) {
      if(!auto && e.action==='claim_elite_roulette')drops.push([e.wave,...e.awardedCards]);
    }
  }
  return {
    manual,
    same:{stage,seed,phase:r.phase,steps,seconds:r.time,hp:r.fence.hp,kills:r.kills,damage:r.stats.damage,rng:r.rng,
      draws,drops,skills:r.learnedSkills,upgrades:r.upgrades,overdrives:r.overdrive.uses},
  };
}
const results=[];
for(const stage of stages) {
  const profile=validateProfile(buildLegacyProfile(stage,{highest:stage-1,selected:stage})).value;
  for (const seed of seeds) {
    const manual=fight(profile,stage,seed,false),auto=fight(profile,stage,seed,true);
    assert.deepEqual(auto.same,manual.same);
    assert.equal(manual.manual,auto.same.drops.length);
    const entry={...manual.same,manualStops:manual.manual,autoStops:auto.manual};
    results.push(entry);
    console.log(stage,seed,entry.phase,entry.draws.length,entry.manualStops,'->',entry.autoStops);
  }
}
if(opts.out)writeFileSync(opts.out,JSON.stringify(results,null,2));
