import assert from 'node:assert/strict';
import test from 'node:test';
import {createController} from '../src/boot.js';
import {createProfile} from '../src/state.js';
import {PROFILE_KEY,RUN_KEY,exportSave,loadProfile,loadRun} from '../src/storage.js';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';
import {bossEntryVisible} from '../src/boot.js';

function disk() {
  const rows=new Map();
  return {
    rows, denied:false, full:null,
    getItem(key) {
      if(this.denied) throw Error('blocked');
      return rows.get(key)??null;
    },
    setItem(key,text) {
      if(this.denied) throw Error('blocked');
      if(this.full===key) throw Object.assign(Error('disk full'),{name:'QuotaExceededError'});
      rows.set(key,String(text));
    },
    removeItem(key) { rows.delete(key); },
  };
}
const start=storage=>createController({storage,fetch:()=>assert.fail('Unexpected network')});

test('an unreadable profile is preserved until an explicit valid restore', async()=>{
  const storage=disk();
  const raw='{unfinished:v4';
  storage.setItem(PROFILE_KEY,raw);
  const game=await start(storage);
  assert.equal(game.getUI().saveIssue,'unreadableProfile');
  assert.equal(game.getUI().canRescue,true);
  assert.ok(game.act('start',{stage:1,runId:'temporary'}).ok);
  assert.ok(game.act('pause').ok);
  assert.equal(storage.getItem(PROFILE_KEY),raw);
  assert.equal(storage.getItem(RUN_KEY),null);
  assert.equal(game.act('retrySave').ok,false);
  const rescue=JSON.parse(game.act('rescueSave').text);
  assert.equal(rescue.profile,raw);
  assert.deepEqual(Object.keys(rescue).sort(),['format','profile','run']);
  const backup=game.act('exportSave');
  assert.equal(JSON.parse(backup.text).run.runId,'temporary');
  const preview=game.act('previewSave',{text:backup.text});
  assert.equal(preview.stage,0);
  assert.equal(preview.run.stage,1);
  assert.equal(storage.getItem(PROFILE_KEY),raw);
  assert.equal(game.act('importSave',{text:raw}).ok,false);
  assert.equal(storage.getItem(PROFILE_KEY),raw);
  assert.equal(game.act('importSave',{text:backup.text}).ok,true);
  assert.equal(game.getUI().saveIssue,'');
  assert.equal(loadRun(storage).runId,'temporary');
  assert.equal(game.act('rescueSave').ok,false);
});

test('an unreadable battle leaves valid campaign progress untouched while a short-lived session plays',async()=>{
  const storage=disk();
  const p=buildLegacyProfile(200,{highest:200,selected:200});
  const profile=JSON.stringify(p);
  const raw=JSON.stringify({version:4,phase:'playing',stageNumber:100000});
  storage.setItem(PROFILE_KEY,profile);
  storage.setItem(RUN_KEY,raw);
  const game=await start(storage);
  assert.equal(game.getUI().saveIssue,'unreadableRun');
  assert.equal(game.getProfile().campaign.highestCleared,200);
  assert.equal(game.act('start',{stage:201}).ok,true);
  assert.equal(storage.getItem(PROFILE_KEY),profile);
  assert.equal(storage.getItem(RUN_KEY),raw);
  assert.equal(JSON.parse(game.act('rescueSave').text).run,raw);
  const profileOnly=game.act('exportSave',{profileOnly:true});
  assert.equal(JSON.parse(profileOnly.text).run,null);
  assert.equal(JSON.parse(profileOnly.text).profile.campaign.selectedStage,201);
});

test('blocked browser storage supports export and safe retry without clobbering a newly visible slot',async()=>{
  const storage=disk();
  const p=JSON.stringify(buildLegacyProfile(35,{highest:34,selected:35}));
  storage.setItem(PROFILE_KEY,p);
  storage.denied=true;
  const game=await start(storage);
  assert.equal(game.getUI().saveIssue,'storage_unavailable');
  assert.ok(game.act('start',{stage:1,runId:'ephemeral'}).ok);
  assert.equal(JSON.parse(game.act('exportSave').text).run.runId,'ephemeral');
  storage.denied=false;
  assert.equal(game.act('retrySave').ok,false);
  assert.equal(storage.getItem(PROFILE_KEY),p);
  assert.equal(game.getUI().canRescue,true);
  const next=await start(storage);
  assert.equal(next.getProfile().campaign.selectedStage,35);
  assert.equal(next.getUI().saveIssue,'');
});

test('a quota error persists across UI actions and retry writes both profile and run',async()=>{
  for(const key of [RUN_KEY,PROFILE_KEY]) {
    const storage=disk();
    const game=await start(storage);
    storage.full=key;
    assert.ok(game.act('start',{stage:1,runId:'full'}).ok);
    assert.equal(game.getUI().saveIssue,'quota');
    assert.equal(game.act('language',{value:'en'}).ok,true);
    assert.equal(game.getUI().saveIssue,'quota');
    assert.equal(storage.getItem(RUN_KEY),null);
    storage.full=null;
    assert.equal(game.act('retrySave').ok,true);
    assert.equal(loadRun(storage)?.runId,'full');
    assert.equal(loadProfile(storage)?.language,'en');
    assert.equal(game.getUI().saveIssue,'');
  }
});

test('restore preview does not mutate the slot and a failed pair import rolls back',async()=>{
  const storage=disk();
  const game=await start(storage);
  game.act('start',{stage:1,runId:'current'});
  const before=storage.getItem(PROFILE_KEY), original=storage.getItem(RUN_KEY);
  const other=await start(disk());
  other.act('start',{stage:1,runId:'replacement'});
  other.act('language',{value:'en'});
  const raw=other.act('exportSave').text;
  assert.equal(game.act('previewSave',{text:raw}).ok,true);
  assert.equal(game.act('previewSave',{text:'[]'}).ok,false);
  assert.equal(storage.getItem(PROFILE_KEY),before);
  assert.equal(storage.getItem(RUN_KEY),original);
  storage.full=RUN_KEY;
  assert.equal(game.act('importSave',{text:raw}).reason,'quota');
  assert.equal(storage.getItem(PROFILE_KEY),before);
  assert.equal(storage.getItem(RUN_KEY),original);
  assert.equal(game.getState().runId,'current');
  storage.full=null;
  const guest=exportSave(createProfile(),null);
  assert.equal(game.act('importSave',{text:guest}).ok,true);
  assert.equal(loadRun(storage),null);
  assert.equal(game.getState(),null);
});

test('boss entry time is skippable, never changes player speed and ignores the Endless extension',async()=>{
  const game=await start(disk());
  game.act('start',{stage:1});
  game.act('speed',{value:3});
  const r=game.getState();
  r.time=10;
  r.systems.waves={approach:{spawnAt:12}};
  assert.equal(game.getUI().entryPacing,true);
  assert.equal(r.speed,3);
  game.skipEntry();
  assert.equal(game.getUI().entryPacing,false);
  assert.equal(r.speed,3);
  r.systems.waves={bossAt:10};
  assert.equal(bossEntryVisible(r),true);
  r.time=11.2;
  assert.equal(bossEntryVisible(r),false);
  r.time=10.5;
  r.endless=true;
  assert.equal(bossEntryVisible(r),false);
});
