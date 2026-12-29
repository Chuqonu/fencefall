import test from 'node:test';
import assert from 'node:assert/strict';
import {createController} from '../src/boot.js';
import {homeCampaign} from '../src/home-campaign.js';
import {ACCOUNT_ACTIVE_KEY,accountProfileKey,accountRunKey} from '../src/account.js';
import {GIST_TOKEN_KEY} from '../src/cloud-sync.js';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';

const code='CHUQONU';
function device() {
  const data = new Map();
  const localStorage = {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
  const location={href:'https://example.test/fencefall/',reload:()=>{}};
  return {localStorage,location,navigator:{standalone:true,userAgent:'iPhone'},data};
}
test('existing iPhone Home Screen VIP starts at stage one once, retains VIP and old slot',async()=>{
  const env=device(), s=env.localStorage;
  const saved=JSON.stringify(buildLegacyProfile(200,{highest:200,selected:200}));
  s.setItem(ACCOUNT_ACTIVE_KEY,'chuqonu');
  s.setItem(accountProfileKey(code),saved);
  s.setItem(accountRunKey(code),'legacy');
  s.setItem(GIST_TOKEN_KEY,'synthetic-only');
  s.setItem(accountProfileKey('VIP888'),'other');
  const open=async()=>{const home=homeCampaign(env);return createController({home,storage:home.storage});};
  let api=await open();
  assert.equal(api.getCloudSync().sessionActive,false);
  assert.equal(api.getAccount().vip,true);
  assert.equal(api.getProfile().unlimitedDiamonds,true);
  assert.equal(api.getProfile().campaign.highestCleared,0);
  assert.equal(api.getProfile().campaign.selectedStage,1);
  assert.equal(api.getState(),null);
  assert.equal(api.getProfile().starterClaimed,false);
  api.act('claimStarterPack');
  assert.equal(api.getProfile().starterClaimed,true);
  api=await open();
  assert.equal(api.getProfile().starterClaimed,true);
  assert.equal(api.getAccount().code,code);
  assert.equal(s.getItem(accountProfileKey(code)),saved);
  assert.equal(s.getItem(accountRunKey(code)),'legacy');
  assert.equal(s.getItem(accountProfileKey('VIP888')),'other');
  assert.equal(s.getItem(GIST_TOKEN_KEY),'synthetic-only');
  assert.equal(api.switchHomeSlot(),true);
  const old=homeCampaign(env);
  assert.equal(old.storage.getItem(accountProfileKey(code)),saved);
  assert.equal(old.switchSlot(code),true);
  assert.equal((await open()).getProfile().starterClaimed,true);
});
test('desktop, Safari tab, guest and other codes keep their normal storage',()=>{
  for (const config of ['desktop','tab','guest','other','url']) {
    const env=device(),s=env.localStorage;
    s.setItem(accountProfileKey(code),'old');
    if(config!=='guest')s.setItem(ACCOUNT_ACTIVE_KEY,config==='other'?'CHUQONU888':code);
    if(config==='desktop')env.navigator.userAgent='Macintosh';
    if(config==='tab')env.navigator.standalone=false;
    if(config==='url')env.location.href+='?code=VIP888';
    const snapshot=[...env.data];
    assert.equal(homeCampaign(env),null);
    assert.deepEqual([...env.data],snapshot);
  }
});
test('a new install never treats its own first save as legacy',()=>{
  const env=device();
  assert.equal(homeCampaign(env),null);
  env.localStorage.setItem(ACCOUNT_ACTIVE_KEY,code);
  env.localStorage.setItem(accountProfileKey(code),'new');
  assert.equal(homeCampaign(env),null);
});

test('an active VIP without a local profile never pulls an old session into the new slot',async()=>{
  const env=device(), s=env.localStorage;
  s.setItem(ACCOUNT_ACTIVE_KEY,code);
  s.setItem(GIST_TOKEN_KEY,'synthetic-only');
  const home=homeCampaign(env);
  assert.equal(home.cloudMatches(code),true);
  assert.equal(home.cloudMatches('VIP888'),false);
  const api=await createController({storage:home.storage,home});
  assert.equal(api.getCloudSync().sessionActive,false);
  assert.equal(api.getAccount().vip,true);
  assert.equal(api.getProfile().campaign.selectedStage,1);
  assert.equal(api.act('claimStarterPack').ok,true);
  api.act('logoutAccount');
  api.act('loginCode',{code:'chuqonu'});
  assert.equal(api.getProfile().starterClaimed,true);
  assert.equal(api.getCloudSync().connected,false);
});
