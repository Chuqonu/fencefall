import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleEnemy } from '../src/render/actor-motion.js';
import { ENEMIES } from '../src/data/enemies.js';
import { buildRig, FRONTIER_TINT } from '../src/render/rigs.js';
import { makeProfile } from '../src/render/gl/rig-batch.js';
import { admitFeedback, clusterReactions, firstDragStage, reactionText, overlaySize, placeNumber, reserveThreat } from '../src/render/combat-labels.js';

test('All species have bounded, finite, distinct articulations at three detail levels', () => {
  const silhouettes=new Set();
  const chapters=Object.keys(FRONTIER_TINT);
  for(const [kind,def] of Object.entries(ENEMIES)) {
    for(const level of [0,1,2]) {
      for(let i=0;i<=chapters.length;i++) {
        const e=sampleEnemy({...def,id:kind+'-173',kind,x:152,y:257,strideDistance:37+i*2,
          frontier:chapters[i-1],isElite:i>0&&!def.isBoss,frontierStacks:i*2},1);
        const before=JSON.stringify(e);
        const joints=[];
        buildRig(e,{segment(...values){joints.push(values)}}, level, i/6);
        assert.equal(before,JSON.stringify(e));
        assert.ok(joints.length>=10 && joints.length<=140,kind+' '+joints.length);
        for(const segment of joints) {
          const [x,y,z,r,tx,ty,tz,tr,rgb]=segment;
          assert.ok(segment.every(v=>v===undefined || Number.isFinite(v)));
          assert.ok([x,y,z,tx,ty,tz].every(n=>Math.abs(n)<120));
          assert.ok(r>=0 && tr>=0 && r<50 && tr<50);
          assert.ok(rgb>=0 && rgb<=0xffffff);
        }
        if (level===2 && !i) silhouettes.add(JSON.stringify(joints));
      }
    }
  }
  assert.equal(silhouettes.size,Object.keys(ENEMIES).length);
});

test('Indexed bevel profiles are closed two-manifolds without missing or degenerate triangles', () => {
  for (const [sides,rings] of [[4,3],[8,5],[12,7]]) {
    const {vertices,indices}=makeProfile(sides,rings);
    assert.equal(vertices.length,4*(sides*rings+2));
    const directed=new Set();
    for(let i=0;i<indices.length;i+=3) {
      for(let j=0;j<3;j++) {
        const from=indices[i+j],to=indices[i+(j+1)%3];
        assert.ok(from*4<vertices.length && to*4<vertices.length);
        assert.notEqual(from,to);
        assert.ok(!directed.has(from+':'+to));
        directed.add(from+':'+to);
      }
    }
    for(const edge of directed) assert.ok(directed.has(edge.split(':').reverse().join(':')));
    assert.equal(vertices.length/4 - directed.size/2 + indices.length/3,2);
  }
});

test('Adaptive 3D resolution leaves text at one CSS pixel or higher and limits overlapping damage labels', () => {
  const css={cssWidth:360,cssHeight:640};
  assert.deepEqual(overlaySize({...css,dpr:.72}),{width:360,height:640});
  assert.deepEqual(overlaySize({...css,dpr:2}),{width:720,height:1280});
  const labels=[];
  for(let i=0;i<80;i++) placeNumber(labels, 178+i%3, 100+i%2, 37, 13, true);
  assert.ok(labels.length>=2 && labels.length<=3);
  for(let i=0;i<100;i++) placeNumber(labels,i*17%360,i*17%520,52,14,true);
  assert.equal(labels.length,12);
  for(let i=0;i<labels.length;i++) {
    const p=labels[i];
    assert.ok(p.sx-p.w>=0 && p.sx+p.w<=360 && p.sy-p.h>60);
    for(const q of labels.slice(i+1)) {
      assert.ok(Math.abs(p.sx-q.sx)>=p.w+q.w || Math.abs(p.sy-q.sy)>=p.h+q.h);
    }
  }
});

test('Dense immunities coalesce for one second and avoid the boss face and top HUD', () => {
  const recent=[];
  for(let i=0;i<30;i++) assert.equal(admitFeedback(recent,'immune',174+i*.2,127-i*.3,i/35), i===0);
  assert.ok(admitFeedback(recent,'immune',286,128,.5));
  assert.ok(admitFeedback(recent,'immune',172,119,1.001));
  assert.ok(admitFeedback(recent,'shield_break',172,119,1.01));
  const slots=[];
  reserveThreat(slots,180,103,174,73,true);
  const immunity = placeNumber(slots,183,94,32,13,true);
  assert.ok(immunity && immunity.sy-immunity.h>=114);
  assert.ok(immunity.sx+immunity.w<140 || immunity.sx-immunity.w>220);
  for(let i=0;i<100;i++) admitFeedback(recent,'weak',155,201,2+i);
  assert.equal(recent.length,32);
});

test('Reaction bursts merge per screen region without editing the gameplay or audio events', () => {
  const entries=[];
  for(let i=0;i<42;i++) {
    entries.push(Object.freeze({type:'reaction',reaction:'shatter',x:151+i,y:210+i*.42}));
    entries.push(Object.freeze({type:'cryo_shatter',x:151+i,y:210+i*.42}));
  }
  const groups=[];
  const filtered=clusterReactions(Object.freeze(entries),groups,5);
  assert.equal(filtered.length,1);
  assert.equal(filtered[0].visualCluster.count,42);
  assert.equal(entries[0].visualCluster,undefined);
  assert.equal(reactionText(filtered[0].visualCluster,'SHATTER!','en'),'SHATTER ×42');
  assert.equal(clusterReactions([entries[0]],groups,5.68).length,0);
  assert.equal(reactionText(filtered[0].visualCluster,'碎冰!','zh'),'碎冰 ×43');
  assert.equal(clusterReactions([{...entries[0],y:470}],groups,5.72).length,1);
  assert.equal(clusterReactions([entries[0]],groups,5.93).length,1);
});

test('First-drag help belongs to the first campaign stage on both renderers', () => {
  assert.ok(firstDragStage({stageNumber:1}));
  assert.ok(firstDragStage({stageId:'stage_1'}));
  assert.equal(firstDragStage({stageNumber:260,stageId:'stage_1'}),false);
  assert.equal(firstDragStage({stageNumber:1,endless:true}),false);
});
