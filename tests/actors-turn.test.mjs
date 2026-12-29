import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleEnemy, createActorSampler } from '../src/render/actor-motion.js';
import { buildRig } from '../src/render/rigs.js';
import { rigHeading } from '../src/render/gl/rig-batch.js';
import { STEP } from '../src/shared.js';

function near(value, target, epsilon=1e-8) {
  assert.ok(Math.abs(value-target) <= epsilon, `${value} vs ${target}`);
}

test('Heading interpolation uses the same sub-frame fraction as feet and aim at 90 and 120 Hz', () => {
  for (const hz of [90,120]) {
    const sample = createActorSampler();
    const e = { id:'cross-212',kind:'shield',x:162,y:328,speed:34 };
    const state = { phase:'playing',enemies:[e],time:0 };
    for(let i=0;i<hz;i++) {
      const f = i / hz / STEP;
      const tick=Math.floor(f);
      const a=f-tick;
      Object.assign(e,{ prevX:120+tick*.2, x:120+(tick+1)*.2,
        prevY:300+tick*.5, y:300+(tick+1)*.5,
        prevFacingX:-.60+tick*.02, facingX:-.60+(tick+1)*.02,
        prevStrideDistance:tick*.54, strideDistance:(tick+1)*.54 });
      Object.assign(state,{ tick, time:tick*STEP, accumulator:a*STEP });
      const x=sample(state).enemies[0];
      near(x.pose.travelX,-.6+f*.02);
      near(Math.hypot(x.pose.travelX,x.pose.travelY),1);
      near(x.x,120+f*.2);
      near(x.y,300+f*.5);
      near(x.pose.stride,.54*f);
      state.paused=true;
      state.accumulator=0;
      assert.deepEqual(sample(state).enemies[0].pose,x.pose);
      state.paused=false;
    }
  }
});

test('Projected turns preserve world-space sole contact on both diagonals', () => {
  for (const x of [-.78,-.4,0,.36,.75]) for(const slope of [1.6,2.9,4.7]) {
    const y = Math.sqrt(1-x*x);
    const size = 1.23;
    let planted;
    for(let i=0;i<14;i++) {
      const distance=i*.5;
      const e=sampleEnemy({kind:'walker',x:180+x*distance,y:250+y*distance,
        facingX:x,stridePhase:0,strideDistance:distance,radius:12,speed:30},1);
      const {cos,sin,forwardScale}=rigHeading(e.pose,slope,size);
      near(Math.hypot(cos,sin),1);
      const feet=[];
      buildRig(e,{
        forwardScale, segment(){},
        foot(px,pz,w,lift) {
          feet.push({x:e.x+(px*cos+pz*sin)*size,z:e.y*slope+(pz*cos-px*sin)*size,lift});
        },
      },2);
      assert.equal(feet.length,2);
      planted ||= feet[0];
      near(feet[0].x,planted.x);
      near(feet[0].z,planted.z);
      near(feet[0].lift,0);
    }
  }
});

test('Malformed, frozen and pre-frontier headings remain finite without a backward turn', () => {
  const e={kind:'hyena',speed:24,x:123,y:340,prevY:343,facingX:.41,prevFacingX:-.7};
  const held=sampleEnemy(e,.2);
  near(held.pose.travelX,.41);
  const legacy=sampleEnemy({...e,facingX:NaN,prevFacingX:Infinity,driftVelocity:-12},1);
  near(legacy.pose.travelX,-1/Math.sqrt(5));
  const frozen=sampleEnemy({...e,prevY:340,prevFacingX:.41,statuses:{freeze:{remaining:1}}},0);
  near(frozen.pose.travelX,.41);
  for(const bad of [-1000,-1,1,1000,NaN,Infinity,null,{}]) {
    const pose=sampleEnemy({...e,facingX:bad},.25).pose;
    near(Math.hypot(pose.travelX,pose.travelY),1);
    assert.ok(Object.values(rigHeading(pose,2.9,1.1)).every(Number.isFinite));
  }
});
