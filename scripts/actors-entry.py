"""Trace the first combat frame in an isolated, packaged game.
The browser hook only observes calls. The seed and local server come from the
same start-button probe as actors-startup.py. Do not use this instrumented
run as a frame-rate benchmark.
"""
from argparse import ArgumentParser, Namespace
from pathlib import Path
import json
import os
import runpy

from playwright.sync_api import sync_playwright

HERE=Path(__file__).resolve().parent
START=runpy.run_path(str(HERE/'actors-startup.py'))
measure=START['measure']
probe=START['probe']
SEED=START['SEED']
SIZES={'phone':(375,812),'tablet':(820,1180),'rotated':(844,390),'desktop':(1440,900)}

TRACE=r"""
(() => {
  const qa=window.__startupMeasurements;
  const log=qa.calls=[];
  const stamp=()=>Math.round(performance.now()*10)/10;
  const mark=(event,fields)=>{if(log.length<1000) log.push({at:stamp(),event,...fields});};
  let active=true,draws=0,frames=0,scrollChecked=false;
  const role=()=>document.querySelector('.shell')?.className;
  const c=HTMLCanvasElement.prototype;
  const get=c.getContext;
  c.getContext=function(kind,...args){
    const at=stamp();
    const result=get.call(this,kind,...args);
    if(active && kind==='webgl2') mark('context',{role:role(),start:at,ok:!!result});
    return result;
  };
  const rect=c.getBoundingClientRect;
  c.getBoundingClientRect=function(){
    const at=stamp(),box=rect.call(this);
    if(active && this.isConnected && this.className.includes('field')) {
      mark('box',{role:role(),start:at,w:box.width,h:box.height,
        kind:this.className,screen:window.__FENCEFALL_API__?.getUI()?.screen});
    }
    return box;
  };
  function timed(proto,key,threshold) {
    const fn=proto[key];
    proto[key]=function(...args){
      if(!active)return fn.apply(this,args);
      const at=stamp();
      const result=fn.apply(this,args);
      const dt=stamp()-at;
      if(dt>=threshold) {
        const fields={start:at,ms:Math.round(dt*10)/10};
        if(key==='getImageData'){fields.w=args[2];fields.h=args[3];}
        if(key==='linkProgram'||key==='getProgramParameter'){
          if(!labels.has(args[0]))labels.set(args[0],++programs);
          fields.program=labels.get(args[0]);
        }
        mark(key,fields);
      }
      return result;
    };
  }
  const labels=new WeakMap();
  const pending=[];
  const recorded=qa.passTimes=[];
  let programs=0,program,ext,context;
  for(const kind of [CanvasRenderingContext2D,window.OffscreenCanvasRenderingContext2D]) {
    if(!kind)continue;
    timed(kind.prototype,'getImageData',1);
    timed(kind.prototype,'drawImage',2);
  }
  const gl=WebGL2RenderingContext.prototype;
  for(const key of ['linkProgram','getProgramParameter','createTexture','texImage2D','viewport',
     'texSubImage2D','checkFramebufferStatus','getParameter','getUniformLocation','bufferData','getError']) {
    timed(gl,key,key==='linkProgram'||key==='getProgramParameter'?0:2);
  }
  if(qa.timePasses) {
    const use=gl.useProgram;
    gl.useProgram=function(value) {
      if(!context) {
        context=this;
        ext=this.getExtension('EXT_disjoint_timer_query_webgl2');qa.ext=!!ext;
      }
      program=labels.get(value);
      return use.call(this,value);
    };
  }
  for(const key of ['drawElementsInstanced','drawArraysInstanced','drawArrays']) {
    const fn=gl[key];
    gl[key]=function(...args){
      if(!active)return fn.apply(this,args);
      let q=null;
      if(ext && draws<36) {
        q=this.createQuery();
        this.beginQuery(ext.TIME_ELAPSED_EXT,q);
      }
      const at=stamp(),result=fn.apply(this,args);
      if(q) {
        this.endQuery(ext.TIME_ELAPSED_EXT);
        pending.push({q,program,at});
      }
      if (draws++<46 || stamp()-at>=2) mark(key,{start:at,width:this.drawingBufferWidth,height:this.drawingBufferHeight});
      return result;
    };
  }
  const observer=new MutationObserver(entries=>{
    for(const {target,oldValue} of entries){
      if(target.matches?.('.shell'))mark('layout',{oldValue,role:role()});
    }
  });
  observer.observe(document,{subtree:true,attributes:true,attributeOldValue:true,attributeFilter:['class']});
  for(const event of ['pointerdown','click']) addEventListener(event,()=>mark(event,{role:role()}),{once:true,capture:true});
  function frame() {
    if (pending.length) {
      const disjoint=context.getParameter(ext.GPU_DISJOINT_EXT);
      while (pending.length && context.getQueryParameter(pending[0].q,context.QUERY_RESULT_AVAILABLE)) {
        const {q,program,at}=pending.shift();
        const ms=context.getQueryParameter(q,context.QUERY_RESULT)/1e6;
        recorded.push({at,program,ms,disjoint});
        context.deleteQuery(q);
      }
    }
    if(!scrollChecked && innerHeight<500) {
      const start=document.querySelector('[data-testid="btn-start"]');
      if(start) {
        scrollChecked=true;
        const b=start.getBoundingClientRect();
        if(b.bottom>innerHeight){
          mark('scroll',{y:b.y,bottom:b.bottom});
          start.scrollIntoView({block:'center',behavior:'instant'});
        }
      }
    }
    const api=window.__FENCEFALL_API__,s=api?.getState?.();
    const stats=window.getRenderStats?.();
    mark('frame',{screen:api?.getUI()?.screen,role:role(),tick:s?.tick,
      mode:stats?.menuCameraMode,width:stats?.width,height:stats?.height,
      cssWidth:stats?.cssWidth,cssHeight:stats?.cssHeight,sceneWidth:stats?.sceneWidth,
      sceneHeight:stats?.sceneHeight,env:stats?.environment,programs,draws});
    if(++frames<500 && (!qa.battleNext || stamp()-qa.battleNext<260))requestAnimationFrame(frame);
    else {active=false;observer.disconnect();}
  }
  requestAnimationFrame(frame);
})();"""
measure.__globals__['INIT']+=TRACE

def run(args):
    args.out.mkdir(parents=True,exist_ok=True)
    if args.queries:
        measure.__globals__['INIT']=measure.__globals__['INIT'].replace(
            'const log=qa.calls=[];', 'qa.timePasses=true;const log=qa.calls=[];')
    if args.plain:
        # Exercise the browser's supported fallback without touching game code.
        measure.__globals__['INIT']+='Object.defineProperty(document,"startViewTransition",{value:undefined});'
    with probe['local_site'](args.dist,args.intercept) as site, sync_playwright() as pw:
        for phase in args.phases.split(','):
            if phase not in ['immediate','warm']:raise ValueError('Unknown launch phase')
            for name in args.views.split(','):
                width,height=SIZES[name]
                options=Namespace(width=width,height=height,dpr=1,desktop=name=='desktop',
                    trace=args.cpu,static=False,intercept=args.intercept,after_warmup=phase=='warm',lobby_only=False,
                    out=args.out/(phase+'-'+name+'.json'))
                browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                    args=['--enable-unsafe-swiftshader','--disable-background-networking']+(['--use-angle=swiftshader'] if args.queries else []))
                try:
                    row=measure(browser,options,site,None)
                    row.update(chromium=browser.version,phase=phase,device=name,plain=args.plain)
                    assert row.get('seed')==SEED and not row['errors'],row.get('errors')
                    assert row['stats']['backend']=='webgl2',row['stats']
                    if args.queries:
                        if not row['passTimes'] or any(p['disjoint'] for p in row['passTimes']):
                            (args.out/'query-failure.json').write_text(json.dumps(row,indent=2))
                            raise RuntimeError(('Missing or invalid GPU timing support',row.get('ext'),len(row['passTimes'])))
                finally:
                    browser.close()
                boxes=[]
                for ev in row['calls']:
                    if ev['event']!='box':continue
                    b=[ev.get('screen'),ev.get('role'),round(ev['w']),round(ev['h'])]
                    if not boxes or boxes[-1]!=b:boxes.append(b)
                print(name,phase,row['pressToBattle'],boxes,flush=True)
                (args.out/(phase+'-'+name+'.json')).write_text(json.dumps(row,indent=2,ensure_ascii=False))

if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=HERE.parent/'dist')
    parser.add_argument('--out',type=Path,default=HERE.parent/'artifacts'/'actors-entry')
    parser.add_argument('--views',default=','.join(SIZES))
    parser.add_argument('--phases',default='immediate,warm')
    parser.add_argument('--intercept',action='store_true')
    parser.add_argument('--plain',action='store_true',help='Run without document.startViewTransition')
    parser.add_argument('--queries',action='store_true',help='Collect optional first-draw timer query diagnostics')
    parser.add_argument('--cpu',action='store_true',help='Record a local CPU profile in the isolated page')
    run(parser.parse_args())
