import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun, exportRun, prepare} from '../src/engine.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {applyPercentDot, applyStatus, updateStatuses} from '../src/systems/status.js';
import {validateRun, exportSave, importSave} from '../src/storage.js';
import {STEP} from '../src/shared.js';

function encounter() {
  const profile=createProfile();
  const s=prepare(createRun({profile,seed:11,runId:'gem-timing'}));
  const enemy=spawnEnemy(s,'walker',{x:180,y:310,hp:10000,exactStats:true});
  const tally={};
  const charge=(state,e,amount,info)=>{
    assert.ok(Number.isFinite(amount)&&amount>0);
    assert.equal(info.isDot,true);
    tally[info.skillId]=(tally[info.skillId]||0)+amount;
  };
  return {s,enemy,tally,charge};
}
function after(s,frames,charge) {
  for(let i=0;i<frames;i++)updateStatuses(s,STEP,charge);
}
const shock={sourceKey:'elec_pct',pctPerSec:.025,damageType:'electric',duration:5,skillId:'electro_pierce'};
const laser={sourceKey:'laser_pct',pctPerSec:.005,damageType:'energy',duration:1.5,skillId:'guided_laser'};
const fire={type:'burn',dps:60,duration:1.8,skillId:'fuel_bomb'};
const wind={sourceKey:'wind_pct',pctPerSec:.04,damageType:'wind',duration:3,skillId:'cyclone'};
const thermo={sourceKey:'thermo_pct',pctPerSec:.02,damageType:'fire',duration:2,skillId:'thermobaric'};
const checks=(tally,expected)=>{
  for(const [id,value] of Object.entries(expected)) {
    assert.ok(Math.abs(tally[id]-value)<1e-7,id+' got '+tally[id]+' instead of '+value);
  }
};

test('four gem procs and a flame each pay only for their own active time, at every tick offset',()=>{
  for(let n=0;n<60;n++) {
    const {s,enemy,tally,charge}=encounter();
    assert.ok(applyPercentDot(s,enemy,shock));
    after(s,n,charge);
    assert.ok(applyPercentDot(s,enemy,laser));
    assert.ok(applyStatus(s,enemy,fire).ok);
    assert.ok(applyPercentDot(s,enemy,wind));
    assert.ok(applyPercentDot(s,enemy,thermo));
    after(s,325,charge);
    checks(tally,{electro_pierce:1250,guided_laser:75,fuel_bomb:108,cyclone:1200,thermobaric:400});
    assert.equal(enemy.statuses.burn,null);
  }
});

test('same-source refresh preserves elapsed time, cannot double count, and survives a mid-tick round trip',()=>{
  const {s,enemy,tally,charge}=encounter();
  applyPercentDot(s,enemy,shock);
  after(s,18,charge);
  applyPercentDot(s,enemy,laser);
  applyStatus(s,enemy,fire);
  after(s,7,charge);
  applyPercentDot(s,enemy,laser);
  applyStatus(s,enemy,fire);
  applyPercentDot(s,enemy,laser);
  const snapshot=exportRun(s);
  const store=new Map();
  const imported=importSave(exportSave(s.profileSnapshot,snapshot),{
    getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k),
  });
  assert.equal(imported.ok,true,imported.reason);
  const restored=prepare(imported.run);
  restored.paused=false;
  restored.hiddenPaused=false;
  const baseline=structuredClone(restored.enemies[0].statuses);
  restored.paused=true;
  after(restored,200,charge);
  assert.deepEqual(restored.enemies[0].statuses,baseline);
  restored.paused=false;
  after(restored,340,charge);
  checks(tally,{electro_pierce:1250,guided_laser:50*(1.5+7/60),fuel_bomb:60*(1.8+7/60)});
});

test('action saves written before separate clocks keep their in-flight flame and shock on reload',()=>{
  const {s,enemy,tally,charge}=encounter();
  applyPercentDot(s,enemy,shock);
  applyStatus(s,enemy,fire);
  after(s,17,charge);
  const b=enemy.statuses.burn;
  delete b.dpsRemaining;
  delete b.dpsElapsed;
  delete b.pctSources.elec_pct.tickTimer;
  const parsed=validateRun(exportRun(s));
  assert.equal(parsed.ok,true,parsed.reason);
  const restored=prepare(parsed.value);
  restored.paused=false;
  restored.hiddenPaused=false;
  after(restored,310,charge);
  checks(tally,{electro_pierce:1250,fuel_bomb:108});
});

test('attaching a percent effect does not steal, renew or replace an unrelated flame',()=>{
  const {s,enemy,tally,charge}=encounter();
  applyStatus(s,enemy,fire);
  after(s,90,charge);
  applyPercentDot(s,enemy,thermo);
  after(s,27,charge);
  assert.equal(enemy.statuses.burn.dps,0);
  assert.ok(enemy.statuses.burn.fireRemaining>0);
  after(s,132,charge);
  checks(tally,{fuel_bomb:108,thermobaric:400});
  assert.equal(enemy.statuses.burn,null);
});

test('new partial tick cursors cannot be negative, nonnumeric or longer than the time between payments',()=>{
  const {s,enemy,charge}=encounter();
  applyPercentDot(s,enemy,shock);
  applyStatus(s,enemy,fire);
  after(s,14,charge);
  for(const invalid of [-1,0.5001,'0.1',null,Infinity,{},[]]) {
    for(const change of [
      b=>b.dpsElapsed=invalid,
      b=>b.pctSources.elec_pct.tickTimer=invalid,
      b=>b.dpsRemaining=invalid===0.5001?25:invalid,
    ]) {
      const raw=exportRun(s);
      change(raw.enemies[0].statuses.find(a=>a.type==='burn'));
      assert.equal(validateRun(raw).ok,false);
    }
  }
});

test('a stronger proc or a new stack cannot backdate damage to the start of a shared pulse',()=>{
  const {s,enemy,tally,charge}=encounter();
  applyPercentDot(s,enemy,shock);
  applyStatus(s,enemy,fire);
  applyStatus(s,enemy,{type:'frostbite',stacks:1,duration:3,frostburnDps:12,skillId:'dry_ice'});
  after(s,15,charge);
  applyPercentDot(s,enemy,{...shock,pctPerSec:.05});
  applyStatus(s,enemy,{...fire,dps:120});
  applyStatus(s,enemy,{type:'frostbite',stacks:2,duration:3,frostburnDps:12,skillId:'dry_ice'});
  after(s,15,charge);
  checks(tally,{electro_pierce:187.5,fuel_bomb:45,dry_ice:12});
});

test('fractional frostburn expires without damage beyond its final fraction of a frame',()=>{
  const {s,enemy,tally,charge}=encounter();
  applyStatus(s,enemy,{type:'frostbite',stacks:2,duration:.777,frostburnDps:10,skillId:'dry_ice'});
  after(s,45,charge);
  const raw=exportRun(s);
  const cursor=raw.enemies[0].statuses.find(a=>a.type==='frostbite');
  assert.ok(cursor.dpsElapsed>0&&cursor.dpsElapsed<.5);
  assert.equal(validateRun(raw).ok,true);
  cursor.dpsElapsed=1;
  assert.equal(validateRun(raw).ok,false);
  after(s,5,charge);
  checks(tally,{dry_ice:15.54});
});
