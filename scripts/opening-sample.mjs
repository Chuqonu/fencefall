/** Capture a legal decision through real combat frames, including a pause
 * that could already contain an earned elite reward when loading a snapshot. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {createProfile,exportRun,prepare,startRun,step,takeEvents} from '../src/engine.js';
import {loadRun,PROFILE_KEY,RUN_KEY,validateRun,validateProfile} from '../src/storage.js';
import {claimEliteRoulette} from '../src/systems/drafts.js';
import {openingAdvice} from '../src/systems/opening-advice.js';

const {values:a}=parseArgs({options:{
  from:{type:'string'},stage:{type:'string'},seed:{type:'string',default:'42'},out:{type:'string'},
}});
const input=a.from?JSON.parse(readFileSync(a.from,'utf8')):createProfile();
const p=input[PROFILE_KEY]||input.profile||input;
const stage=Number(a.stage||p.campaign.selectedStage);
assert.ok(validateProfile(p).ok);
const saved=input[RUN_KEY]||input.run;
const r=saved?prepare(loadRun({getItem:key=>key===RUN_KEY?JSON.stringify(saved):null}))
  :startRun({stage,profile:p,seed:Number(a.seed),runId:'hand-'+stage+'-'+a.seed});
r.paused=false;
r.hiddenPaused=false;
r.userPaused=false;
for (let n=0;n<5400 && r.phase!=='draft';n++) {
  if (r.eliteRoulette) assert.ok(claimEliteRoulette(r).ok);
  step(r);
  takeEvents(r);
}
assert.equal(r.phase,'draft');
const slot=exportRun(r);
const checked=validateRun(slot);
assert.ok(checked.ok,checked.reason);
const sample={[PROFILE_KEY]:p,[RUN_KEY]:slot};
writeFileSync(a.out,JSON.stringify(sample));
console.log('stage',r.stageNumber,'wave',r.wave.current,'options',r.draft.options.map(c=>c.id),'opener',openingAdvice(r)?.id||'none');
