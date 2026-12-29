import test from 'node:test';
import assert from 'node:assert/strict';
import {mapAimPoint,createAimMap} from '../src/ui/aim-map.js';
import {setManualAim} from '../src/engine.js';

test('thumb map clamps captured drags at the four world edges and preserves center and zero coordinates',()=>{
  const box={left:381.5,top:95.5,width:176,height:120};
  for (const [x,y,wx,wy] of [[381.5,95.5,0,0],[999,99,360,15],[349,216,0,512],[469.5,155.5,180,256]]) {
    const a=mapAimPoint(box,x,y);
    assert.deepEqual(a,{x:wx,y:wy});
    const state={};
    setManualAim(state,true,a.x,a.y);
    assert.deepEqual(state.manualAim,{active:true,x:wx,y:wy});
  }
  assert.equal(mapAimPoint(null,0,0),null);
  assert.equal(mapAimPoint({...box,width:0},1,1),null);
  assert.equal(mapAimPoint({...box,top:NaN},0,0),null);
  assert.equal(mapAimPoint(box,Infinity,4),null);
});

function stub() {
  const f={count:0,draw:[],circles:[]};
  const ctx={
    setTransform(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},closePath(){},
    fillRect(...args){f.draw.push([this.fillStyle,...args]);},
    arc(x,y){f.circles.push([x,y]);},
  };
  const doc={defaultView:{devicePixelRatio:4},createElement(tag){
    const e={
      clientWidth:0,clientHeight:0,
      kids:[],tag,
      classList:{toggle(){}},append(child){this.kids.push(child);},
      setAttribute(key,v){this[key]=v;},
      getContext(mode){assert.equal(mode,'2d');++f.count;return ctx;},
    };
    return e;
  }};
  return {f,map:createAimMap(doc)};
}
test('no canvas context or enemy scan when hidden, suspended, or during choices, then a bounded surface after rotation',()=>{
  const {f,map}=stub();
  const s={runId:'map',phase:'playing',get enemies(){throw Error('hidden map read enemies');}};
  map.update(s,'en',4);
  map.update(s,'en',80);
  assert.equal(f.count,0);
  Object.assign(map.surface,{clientWidth:200,clientHeight:128});
  map.resize();
  for(const blocked of [{paused:true},{hiddenPaused:true},{phase:'draft'},{eliteRoulette:{resolved:false}}]) {
    map.update(Object.assign(Object.create(s),blocked),'en',160);
    assert.equal(f.count,0);
  }
  map.update({phase:'playing',runId:'map',enemies:[]},'en',300);
  assert.equal(f.count,1);
  assert.equal(map.surface.width,400);
  assert.equal(map.surface.height,256);
  const paints=f.draw.length;
  map.update(s,'en',305);
  assert.equal(f.draw.length,paints);
  Object.assign(map.surface,{clientWidth:0,clientHeight:0});
  map.resize();
  map.update(s,'en',600);
  map.update(s,'en',700);
  assert.equal(f.draw.length,paints);
});

test('live map never reveals buried or off-field targets and shares warning lanes with the actual battlefield',()=>{
  const {map,f}=stub();
  Object.assign(map.surface,{clientWidth:180,clientHeight:128});
  const state={phase:'playing',runId:'salvo',endless:true,wave:{current:80},enemies:[
    {hp:1,x:200,y:120,frontierPriority:true},
    {hp:1,x:200,y:120,isBoss:true,burrowed:true},
    {hp:1,x:200,y:-2,isBoss:true},{hp:0,x:250,y:20,frontierPriority:true},
    {hp:1,x:25,y:64,layer:'air'},{hp:1,x:NaN,y:30,isBoss:true},
  ],manualAim:{active:true,x:240,y:256},systems:{waves:{endlessSignal:{
    wave:80,step:1,first:0,second:2,held:.4,duration:8.4,elapsed:3,result:null,
  }}}};
  const before=structuredClone(state);
  map.update(state,'zh',160);
  assert.deepEqual(state,before);
  assert.deepEqual(f.draw.filter(x=>x[0]==='#fcbe48'),[['#fcbe48',96,26,8,8]]);
  assert.deepEqual(f.draw.find(x=>x[0]==='#5e2629'),['#5e2629',120,0,60,128]);
  assert.deepEqual(f.draw.find(x=>x[0]==='#ffae65'),['#ffae65',120,124,30,4]);
  assert.deepEqual(f.circles,[[120,64]]);
});
