import test from 'node:test';
import assert from 'node:assert/strict';
import { wallAimCue,drawWallAimCue } from '../src/render/aim-cue.js';

test('Aiming at a marked enemy leaves its local gauge clear and keeps the critical bonus visible',()=>{
  const firing={manualAim:{x:0,y:0,active:true}};
  assert.equal(wallAimCue(firing),false);
  const rows=[];
  const c={save(){},restore(){},fillRect(){},fillText(...args){rows.push(args);}};
  for(const extra of [{endless:true},{systems:{frontier:{rule:'tether'}}},{wave:{bossSpawned:true}}]) {
    const s={...firing,...extra};
    assert.equal(wallAimCue(s),true);
    drawWallAimCue(c,s,true,'en');
    drawWallAimCue(c,s,false,'zh');
    drawWallAimCue(c,{...s,manualAim:{active:false}},true,'en');
  }
  assert.equal(rows.length,6);
  assert.equal(rows[0][0],'CRIT +15%');
  assert.equal(rows[1][0],'+15% 暴击');
  for(const [,x,y,w] of rows) assert.ok(x>0 && x+w<140 && y>=537 && y<552);
});
