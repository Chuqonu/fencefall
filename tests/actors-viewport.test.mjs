import test from 'node:test';
import assert from 'node:assert/strict';
import { watchCanvasBox } from '../src/render/viewport.js';

test('Dimensions reuse the observed layout. Pointer and explicit viewport changes measure immediately', t => {
  const saved=globalThis.ResizeObserver;
  t.after(()=>{if(saved)globalThis.ResizeObserver=saved;else delete globalThis.ResizeObserver;});
  const canvas={width:324,height:576};
  let calls=0,closes=0,resize;
  globalThis.ResizeObserver=class {
    constructor(fn){resize=fn;}
    observe(node){assert.equal(node,canvas);}
    disconnect(){closes++;}
  };
  const box={left:8,top:12,width:360,height:640};
  const watcher=watchCanvasBox(canvas,()=>{calls++;return {...box};});
  const notify=()=>resize([{contentRect:box}]);
  for(let i=0;i<60;i++) {
    watcher.read();
    notify();
    assert.equal(watcher.dirty(),false);
  }
  assert.equal(calls,1);
  box.top=14;
  assert.equal(watcher.read(true).top,14);
  assert.equal(calls,2);
  box.height=720;notify();
  assert.equal(watcher.dirty(),true);
  assert.equal(watcher.read().height,720);
  assert.equal(calls,3);
  watcher.dispose();watcher.dispose();
  assert.equal(closes,1);
});

test('An unsupported observer does not trap the renderer at an obsolete size', t => {
  const saved=globalThis.ResizeObserver;
  t.after(()=>{if(saved)globalThis.ResizeObserver=saved;else delete globalThis.ResizeObserver;});
  globalThis.ResizeObserver=class { observe(){throw Error('unsupported');} };
  const box={width:1,height:0};
  const watcher=watchCanvasBox({},()=>({...box}));
  assert.equal(watcher.read().height,0);
  Object.assign(box,{width:320,height:500});
  assert.equal(watcher.read().height,500);
  box.height=640;
  assert.equal(watcher.read().height,640);
  assert.equal(watcher.dirty(),false);
  watcher.dispose();
});
