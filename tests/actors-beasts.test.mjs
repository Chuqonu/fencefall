import test from 'node:test';
import assert from 'node:assert/strict';
import { ENEMIES } from '../src/data/enemies.js';
import { ARENA } from '../src/shared.js';
import { buildRig } from '../src/render/rigs.js';
import { sampleEnemy } from '../src/render/actor-motion.js';

const species={hyena:4,lizard:2,frostbeast:4,mini_rusher:4};
function assemble(kind,phase,detail,attacking=false) {
  const def=ENEMIES[kind];
  const enemy=sampleEnemy({...def,id:'probe-'+kind,kind,x:180,y:attacking ? ARENA.fenceY-def.radius : 266,
    attacking,attackTimer:def.attackCooldown,attackInterval:def.attackCooldown,
    stridePhase:phase,strideDistance:0},1);
  const joints=[], feet=[];
  buildRig(enemy,{forwardScale:2.45,segment(...joint){joints.push(joint);},foot(...point){feet.push(point);}},detail);
  return {joints,feet};
}

test('Every ground species has the same contact points at near, medium and crowd detail', () => {
  for (const [kind,n] of Object.entries(species)) {
    for(let i=0;i<40;i++) {
      const phase=i/40;
      const a=assemble(kind,phase,0);
      assert.equal(a.feet.length,n);
      assert.ok(a.joints.length<=28);
      for(const d of [1,2]) {
        const b=assemble(kind,phase,d);
        assert.deepEqual(b.feet,a.feet);
        assert.ok(b.joints.length <= (d===1 ? 57 : 84));
        assert.equal(b.joints.length,assemble(kind,phase+1,d).joints.length);
      }
    }
  }
});

test('Hounds, reptiles, parasites and glacier beasts attack without skating at the wall', () => {
  for(const kind of Object.keys(species)) {
    const {feet, joints} = assemble(kind,.26,2,true);
    assert.ok(feet.every(point=>point[3]===0));
    assert.deepEqual(assemble(kind,.73,2,true).feet,feet);
    assert.notDeepEqual(assemble(kind,.26,2,false).joints,joints);
  }
});
