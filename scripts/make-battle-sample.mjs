/** Create an earned terminal snapshot from synthetic, local high-level
 * equipment. Use for browser transition tests only. All waves and settlement
 * run through the same controller as a live fight.
 */
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {parseArgs} from 'node:util';
import {createController} from '../src/boot.js';
import {advance, takeEvents} from '../src/engine.js';
import {loadProfile, loadRun, PROFILE_KEY, RUN_KEY} from '../src/storage.js';
import {previewClaims} from '../src/systems/claims.js';
import {buildLegacyProfile,scoreCard} from './simulation-fixtures.mjs';

const {values}=parseArgs({options:{
  stage:{type:'string',default:'220'},seed:{type:'string',default:'1226261160'},
  route:{type:'string',default:'guard'},trial:{type:'boolean'},
  lang:{type:'string',default:'en'},collect:{type:'boolean'},out:{type:'string'},
}});
const stage=Number(values.stage);
const trial=!!values.trial;
const profile=buildLegacyProfile(stage,{highest:stage,selected:stage,lang:values.lang,renderer:'webgl2'});
const rows=new Map([[PROFILE_KEY,JSON.stringify(profile)]]);
const memory={getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k)};
const api=await createController({storage:memory,fetch:()=>assert.fail('Unexpected network')});
const act=(key,args={})=>{
  const r=api.act(key,args);
  assert.equal(r.ok,true,key+' · '+r.reason);
  return r;
};
act('configureDoctrine',{id:values.route,page:0});
act('start',{stage,trial,seed:Number(values.seed),runId:'test-'+stage+'-'+values.seed,
  trialFocus:trial?'mastery':undefined});
act('speed',{value:3});
const state=api.getState();
let passes=0;
while (['playing','draft','roulette'].includes(state.phase)) {
  assert.ok(++passes<10000,'Fight stalled at '+state.time);
  if (state.eliteRoulette) { act('claimEliteRoulette');continue; }
  if (state.phase==='draft') {
    const scores=state.draft.options.map(card=>scoreCard(card,{}));
    act('chooseDraft',{index:scores.indexOf(Math.max(...scores))});
    continue;
  }
  if (state.overdrive.charge>=100) api.act('triggerOverdrive');
  advance(state,.1);
  takeEvents(state);
}
const paid=api.settleTerminal({immediate:true});
assert.ok(paid.ok);
if (values.collect) {
  const expected=previewClaims(api.getProfile());
  if (expected.ok) act('collectClaims',{expected});
}
assert.ok(loadProfile(memory));
assert.equal(loadRun(memory)?.runId,state.runId);
const raw=JSON.stringify({[PROFILE_KEY]:JSON.parse(rows.get(PROFILE_KEY)),[RUN_KEY]:JSON.parse(rows.get(RUN_KEY))});
console.log({stage,trial,result:state.phase,time:state.time,wall:state.fence.hp,kills:state.kills,bytes:raw.length});
writeFileSync(values.out,raw);
