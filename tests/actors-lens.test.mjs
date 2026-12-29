import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMERA_3D, projectPoint } from '../src/render/camera3d.js';
import { stageLens, stagePoint, unstagePoint } from '../src/render/viewport.js';
import { applyBattleLens } from '../src/render/gl/lens.js';
import { buildBattleCamera3D, project3DToScreen, worldTo3D } from '../src/render/gl/math3d.js';
import { computeHero3DAnchors } from '../src/render/gl/actors3d.js';

const NEAR=1e-3;
const aspects=[.48,.5625,.71,1.56];
const arrival=y=>({enemies:[{isBoss:true,y}]});

test('The entry shot holds the crest below the boss panel and releases gradually', () => {
  const initial=stageLens({preview:{approaching:true,pose:{visible:0}}},1.11);
  assert.deepEqual(initial,stageLens({},1.11));
  const settled=stageLens({preview:{approaching:true,pose:{visible:1}}},1.11);
  assert.deepEqual(settled,stageLens(arrival(-16),1.11));
  const head=stagePoint(180,85,settled);
  const feet=stagePoint(180,598,settled);
  assert.ok(head.sy>=92 && feet.sy<616);
  let old=settled;
  for(let y=-15;y<=160;y++) {
    const tf=stageLens(arrival(y),1.11);
    assert.ok(tf.zoomScale>=old.zoomScale && tf.zoomScale-old.zoomScale<.002);
    assert.ok(tf.shakeY<=old.shakeY && old.shakeY-tf.shakeY<.1);
    assert.ok(tf.pivotY>=old.pivotY && tf.pivotY-old.pivotY<3);
    old=tf;
  }
  assert.deepEqual(old,initial);
  assert.deepEqual(stageLens({enemies:[{isBoss:true,dead:true,y:0}]},1.11),initial);
});

test('Hardware projection and software sampling agree with the HUD and the pointer at each aspect', () => {
  for(const aspect of aspects) {
    for(const tf of [stageLens(null,1,2,-3),stageLens(arrival(6),1.11,4,1),
      stageLens(arrival(98),1.1,3.5,-4,195),stageLens({},1.06,-2,4,360)]) {
      const live=buildBattleCamera3D(CAMERA_3D,aspect);
      const cached=buildBattleCamera3D(CAMERA_3D,aspect);
      const {normX,normY,normW,normH}=live.arenaViewport;
      const dx=u=>u*normW/360+normX;
      const dy=v=>1-(v*normH/640+normY);
      assert.equal(applyBattleLens(live,tf,false),null);
      const sampler=applyBattleLens(cached,tf,true);
      assert.equal(cached.stageLens,undefined);
      for(const x of [0,60,182,311,360]) for(const y of [-16,0,75,330,480,512,536,560,606]) {
        const p=projectPoint(x,y,0);
        const hud=stagePoint(p.sx,p.sy,tf);
        const q=worldTo3D(x,y,0,CAMERA_3D);
        const scene=project3DToScreen(q.x,q.y,q.z,live.viewProj,360,640);
        const sx=(scene.sx-360*normX)/normW;
        const sy=(scene.sy-640*normY)/normH;
        assert.ok(Math.hypot(sx-hud.sx,sy-hud.sy)<NEAR);
        const raw=unstagePoint(sx,sy,tf);
        assert.ok(Math.hypot(raw.sx-p.sx,raw.sy-p.sy)<NEAR);
        const u=(dx(hud.sx)-.5)*sampler.scale+.5+sampler.x;
        const v=(dy(hud.sy)-.5)*sampler.scale+.5+sampler.y;
        assert.ok(Math.abs(u-dx(p.sx))<1e-7 && Math.abs(v-dy(p.sy))<1e-7);
      }
    }
  }
});

test('Optical staging keeps the muzzle and plinth on the same point of the deck', () => {
  for(const aspect of aspects) {
    const neutral=buildBattleCamera3D(CAMERA_3D,aspect);
    const live=buildBattleCamera3D(CAMERA_3D,aspect);
    const anchor=[0,0,0],muzzle=[0,0,0];
    const nextAnchor=[0,0,0],nextMuzzle=[0,0,0];
    applyBattleLens(live,stageLens(arrival(88),1.086,-5.5,4.1),false);
    for(const angle of [-2.6,-1.71,-1.1,-.5]) {
      computeHero3DAnchors(anchor,muzzle,{},neutral,angle,.6,.1);
      computeHero3DAnchors(nextAnchor,nextMuzzle,{},live,angle,.6,.1);
      for(let i=0;i<3;i++) {
        assert.ok(Math.abs(anchor[i]-nextAnchor[i])<.008);
        assert.ok(Math.abs(muzzle[i]-nextMuzzle[i])<.008);
      }
    }
  }
});
