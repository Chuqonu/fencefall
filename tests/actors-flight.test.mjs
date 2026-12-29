import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleEnemy } from '../src/render/actor-motion.js';
import { buildRig } from '../src/render/rigs.js';

function frame(kind,phase,detail,attack=false) {
  const e=sampleEnemy({id:'flight-57',kind,layer:'air',x:180,y:265,facingX:.47,
    stridePhase:phase,attacking:attack,attackInterval:1.2,attackTimer:1.2,
    isBoss:kind==='boss_wasp_queen'},1);
  const joints=[];
  buildRig(e,{segment(...seg){joints.push(seg)}},detail,0);
  return joints;
}

test('Flight surfaces and attack poses are finite, periodic and anchored through a full beat', () => {
  for (const kind of ['wasp','crow','boss_wasp_queen']) {
    for (const detail of [0,1,2]) for (const attack of [false,true]) {
      const start=frame(kind,0,detail,attack);
      assert.deepEqual(frame(kind,1,detail,attack),start);
      for(let i=0;i<32;i++) {
        const parts=frame(kind,i/32,detail,attack);
        assert.equal(parts.length,start.length);
        const spread=parts.filter(p=>p[10]===1.125 || p[10]===1.0625);
        if (kind==='crow') {
          assert.ok(spread.length>=9);
          assert.ok(spread.every(p=>p[13]===8));
        } else {
          assert.equal(spread.length,4);
          assert.ok(spread.every(p=>p[13]===9));
          assert.equal(parts.filter(p=>p[10]===1.1875).length,kind==='wasp'?4:6);
        }
        for(const p of parts) {
          const [x,y,z,r,tx,ty,tz,tr]=p;
          assert.ok(p.every(v=>v==null || Number.isFinite(v)));
          assert.ok(r>0 && tr>0);
          assert.ok(Math.hypot(x-tx,y-ty,z-tz)>.02);
          assert.ok(Math.abs(x)<54 && Math.abs(tx)<54);
        }
      }
    }
  }
});

test('Hornet sting curls under the body on attack, while queen and worker keep distinct profiles', () => {
  const worker=frame('wasp',0,2);
  const queen=frame('boss_wasp_queen',0,2);
  assert.ok(queen.length>worker.length);
  const sting=parts=>parts.find(p=>p[8]===0xb2f646 && p[7]===.06);
  const calm=sting(worker);
  const attack=sting(frame('wasp',0,2,true));
  assert.ok(attack[5]<calm[5]-6);
  assert.ok(attack[6]>calm[6]+6);
});
