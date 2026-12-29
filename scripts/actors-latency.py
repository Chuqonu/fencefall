"""One offline playthrough measuring browser input separately from automation waits.
Use only local disposable saves. No renderer hook is installed unless --trace-gl is
requested. A wall-time budget caps the run. No retries or background task.
RAF measures active animation callbacks only. submittedHz counts changed
render submissions between callbacks when the renderer exposes a counter.
Neither measures hardware presentation or scan-out.
"""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import runpy
from statistics import median
from time import monotonic
from playwright.sync_api import sync_playwright, TimeoutError as UiTimeout

ROOT=Path(__file__).resolve().parents[1]
play=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
API='window.__FENCEFALL_API__'
SETUP=r"""traceGL=>{
  const api=window.__FENCEFALL_API__;
  const q=window.ffInputReport={frames:[],inputs:[],stats:[],tasks:[],loaf:[],events:[],gl:[],
    supported:PerformanceObserver.supportedEntryTypes,done:false,at:performance.now(),traceGL};
  const ms=x=>Math.round(x*100)/100;
  const active=s=>!!s && s.phase==='playing'&&!s.paused&&!s.hiddenPaused&&!s.eliteRoulette;
  const observers=[];
  const observe=(type,list,fn,options={})=>{
    if(!q.supported.includes(type))return;
    const obs=new PerformanceObserver(entries=>{
      for(const x of entries.getEntries()) if(list.length<2600)list.push(fn(x));
    });
    obs.observe({type,...options});observers.push(obs);
  };
  observe('longtask',q.tasks,a=>[ms(a.startTime),ms(a.duration)]);
  observe('long-animation-frame',q.loaf,a=>[ms(a.startTime),ms(a.duration),ms(a.blockingDuration),
    ms(a.renderStart-a.startTime),a.scripts?.reduce((m,c)=>Math.max(m,c.duration),0)]);
  observe('event',q.events,a=>[a.name,ms(a.startTime),ms(a.processingStart-a.startTime),
    ms(a.processingEnd-a.processingStart),ms(a.duration),a.interactionId],{durationThreshold:16});
  const sample=()=> {
    const r=api.getState(),m=r?.manualAim;
    return [r?.phase,r?.tick,!!m?.active,m?.x,m?.y,!!r?.eliteRoulette];
  };
  for(const kind of ['pointerdown','pointerup','keydown','pointermove']) {
    window.addEventListener(kind,e=>{
      if(q.done||!e.isTrusted||q.inputs.length>=720)return;
      const at=performance.now(),s=api.getState();
      const entry={kind,at:ms(at),delay:ms(at-e.timeStamp),target:e.target?.tagName,
        wave:s?.wave.current,active:active(s),before:sample(),key:e.key};
      q.inputs.push(entry);
      requestAnimationFrame(()=>{
        entry.raf=ms(performance.now()-at);
        entry.next=sample();
        requestAnimationFrame(()=>{entry.raf2=ms(performance.now()-at);});
      });
    },true);
  }
  if(traceGL){
    const proto=WebGL2RenderingContext.prototype;
    for(const key of ['drawElementsInstanced','drawArraysInstanced','drawArrays','drawElements',
        'linkProgram','getProgramParameter','getUniformLocation','useProgram','bufferSubData','bufferData','texImage2D','texSubImage2D','copyTexSubImage2D',
        'blitFramebuffer','getError','getParameter','finish','flush','clientWaitSync','fenceSync','readPixels']){
      const fn=proto[key];
      proto[key]=function(...args){
        const start=performance.now();
        const answer=fn.apply(this,args);
        const dt=performance.now()-start;
        if(dt>2&&q.gl.length<1600)q.gl.push([key,ms(start),ms(dt)]);
        return answer;
      };
    }
  }
  let prev=null,tick=0,lastSubmission=0;
  function frame(ts) {
    if(q.done||q.frames.length>=10000||performance.now()-q.at>520000)return;
    const now=performance.now(),s=api.getState();
    if(active(s)){
      const info=getRenderStats();
      const submitted=info.submittedFrames;
      if(prev!=null) q.frames.push([ms(now),ms(now-prev),ms(now-ts),s.tick-tick,s.wave.current,
        s.enemies.length,s.projectiles.length,s.effects?.length,s.speed,s.hazards?.length,
        submitted==null?null:submitted!==lastSubmission]);
      lastSubmission=submitted;
      if(q.frames.length%18===1){
        q.stats.push({at:ms(now),frame:q.frames.length,wave:s.wave.current,
          fps:info.fps,ms:info.frameMs,dpr:info.dpr,scene:[info.sceneWidth,info.sceneHeight],
          actors:info.actors,calls:info.drawCalls,tier:info.qualityTier,lights:info.lights,
          particles:info.particles,joints:info.skeletons,submitted,
          heap:performance.memory?.usedJSHeapSize});
      }
      prev=now;tick=s.tick;
    }else prev=null;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.ffEndInput=()=>{
    q.done=true;
    for(const o of observers)o.disconnect();
    q.end=performance.now();q.endStats=getRenderStats();
    const canvas=document.querySelector('canvas.field-gl');
    if(q.endStats.backend==='webgl2')q.glError=canvas?.getContext('webgl2')?.getError();
    return q;
  };
}"""

READ=r"""()=>{
  const at=performance.now(),api=window.__FENCEFALL_API__,r=api.getState();
  if(!r)return {screen:api.getUI().screen};
  const f=r.systems.frontier,m=f?.mine;
  let net=null;
  if(m){
    const canvas=document.querySelector('canvas.field:not(.field-gl)');
    const box=canvas.getBoundingClientRect(),scale=Math.min(box.width/360,box.height/640);
    const tf=canvas.__ffCameraTransform||{},px=tf.pivotX??180,py=tf.pivotY??320,z=tf.zoomScale??1;
    const u=300/512,t=u/(2.75-1.75*u),sx=180+m.side*108*(68+128*t)/180,sy=102+428*t;
    const x=box.x+box.width/2+((sx+(tf.shakeX||0)-px)*z+px-180)*scale;
    const y=box.y+box.height/2+((sy+(tf.shakeY||0)-py)*z+py-320)*scale;
    net={id:m.id,x,y,held:m.held,age:r.time-m.at,remaining:m.until-r.time,side:m.side,
         clear:document.elementFromPoint(x,y)?.tagName==='CANVAS'};
  }
  return {at,jsMs:performance.now()-at,net,screen:api.getUI().screen,phase:r.phase,paused:r.paused,
    wave:r.wave.current,speed:r.speed,time:r.time,kills:r.kills,wall:r.fence.hp,aim:r.manualAim?.active,
    caught:f?.interrupts,steered:f?.steered,miss:f?.volleys,cards:r.draft?.options,roulette:!!r.eliteRoulette};
}"""

def distribution(data):
    values=sorted(float(v) for v in data if isinstance(v,(float,int)))
    if not values:
        return {'count':0}
    def percentile(p):
        at=(len(values)-1)*p
        lo=int(at)
        hi=min(lo+1,len(values)-1)
        return round(values[lo]+(values[hi]-values[lo])*(at-lo),2)
    return dict(count=len(values),median=round(median(values),2),p95=percentile(.95),
                p99=percentile(.99),maximum=round(max(values),2))


def summary(q,wire):
    dt=[x[1] for x in q['frames']]
    tracked=[x for x in q['frames'] if x[10] is not None]
    elapsed=sum(x[1] for x in tracked)
    result={'rafMs':distribution(dt),'callbackLag':distribution([x[2] for x in q['frames']]),
        'rafHz':round(1000*len(dt)/sum(dt),2) if sum(dt)>0 else 0,
        'submittedHz':round(1000*sum(x[10] for x in tracked)/elapsed,2) if elapsed>0 else None,
        'longTasks':distribution([x[1] for x in q['tasks']]),
        'longFrames':distribution([x[1] for x in q['loaf']]),
        'longFrameLargestScript':distribution([x[4] for x in q['loaf']]),
        'renderCallMs':distribution([x['ms'] for x in q['stats']]),
        'maxEnemies':max([0]+[x[5] for x in q['frames']]),
        'maxProjectiles':max([0]+[x[6] for x in q['frames']]),
        'wire':{},'inPage':{},'glCalls':{},
    }
    for key in sorted({x['op'] for x in wire}):
        result['wire'][key]=distribution([x['ms'] for x in wire if x['op']==key])
    for kind,active in [('pointerdown',True),('pointermove',True),('keydown',False),('keydown',True)]:
        entries=[x for x in q['inputs'] if x.get('kind')==kind and x['active']==active]
        key=kind+('-active' if active else '-dialog')
        result['inPage'][key]={k:distribution([x.get(k) for x in entries]) for k in ['delay','raf','raf2']}
    for key in sorted({row[0] for row in q['gl']}):
        result['glCalls'][key]=distribution([row[2] for row in q['gl'] if row[0]==key])
    return result


def run(browser,args):
    root=args.out
    root.mkdir(exist_ok=True,parents=True)
    launched=datetime.now(timezone.utc).isoformat()
    load_at_start=os.getloadavg()
    save=play['synthetic'](args.stage,args.lang,args.renderer,args.fixture,True)
    page,errors=play['context'](browser,args.dist,args.mobile,args.lang,args.renderer,save,
        args.width,args.height,False)
    page.set_default_timeout(24000)
    if args.route:
        for control in ['btn-tactics','route-'+args.route,'btn-tactics-apply']:
            page.get_by_test_id(control).click()
    page.evaluate(SETUP,args.trace_gl)
    start=monotonic()
    wire=[];timedOut=[];shot=False;s={};held=None;previousWave=0
    cdp=page.context.new_cdp_session(page) if args.mobile else None

    def timed(op,fn):
        at=monotonic()
        try:
            return fn()
        finally:
            item=dict(op=op,at=round((at-start)*1000,2),ms=round((monotonic()-at)*1000,2),
                      wave=s.get('wave'),t=s.get('time'))
            if item['ms']>600:print('slow',item,flush=True)
            wire.append(item)
    def release():
        nonlocal held
        if not held:return
        if cdp:timed('up',lambda:cdp.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[])))
        else:timed('up',page.mouse.up)
        held=None
    def press(target):
        nonlocal held
        x=target['x'];y=target['y']
        if cdp:
            timed('down',lambda:cdp.send('Input.dispatchTouchEvent',
                dict(type='touchStart',touchPoints=[dict(x=x,y=y)])))
        else:
            timed('move',lambda:page.mouse.move(x,y))
            timed('down',page.mouse.down)
        held=target['id']
    def tap(control):
        el=page.get_by_test_id(control)
        point=timed('locate',lambda:el.evaluate("""el=>{
          const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
          return el.contains(document.elementFromPoint(x,y)) && !el.disabled?[x,y]:null;
        }"""))
        if point:
            timed('dialog',lambda:(page.touchscreen.tap if args.mobile else page.mouse.click)(*point))
    try:
        ok=timed('start',lambda:page.evaluate("arg=>window.__FENCEFALL_API__.act('start',arg).ok",
              dict(stage=args.stage,seed=args.seed,trial=True,trialFocus='mastery')))
        assert ok
        assert page.evaluate(API+'.getState().stageNumber')==args.stage
        assert page.evaluate('getRenderStats().backend')==args.renderer
        while monotonic()-start<args.budget:
            timed('poll',lambda:page.wait_for_timeout(args.poll_ms))
            s=timed('read',lambda:page.evaluate(READ))
            wire[-1].update(probeAt=s.get('at'),probeMs=s.get('jsMs'),after=s.get('time'))
            if s.get('screen')=='results' or s.get('phase') in ('victory','defeat','abandon'):
                break
            if not s.get('phase'):continue
            if s['wave']!=previousWave:
                previousWave=s['wave']
                print('wave',s['wave'],round(s['time'],2),s['kills'],s.get('caught'),flush=True)
            if s['wave']>args.through:break
            n=s['net']
            if held and (not n or n['id']!=held or s['phase']!='playing' or s['roulette'] or s['paused']):
                release()
            if s['cards']:
                i=play['choose'](s['cards'],args.route)
                if args.mobile:tap('draft-choice-'+str(i))
                else:timed('choose',lambda:page.keyboard.press(str(i+1)))
                continue
            if s['roulette']:
                tap('btn-claim-roulette');continue
            if s['paused']:
                timed('resume',lambda:page.keyboard.press('p'));continue
            if s['speed']<3 and s['time']>2:
                if args.mobile:tap('btn-speed-cycle')
                else:timed('speed',lambda:page.keyboard.press('3'))
            if n and n['clear'] and n['age']/s['speed']>=.20 and (held!=n['id'] or not s['aim']):
                release();press(n)
            if not shot and args.picture_at and s['wave']>=args.picture_at:
                shot=True
                try:
                    timed('screenshot',lambda:page.screenshot(path=root/'action.png',timeout=8000))
                except UiTimeout as ex:
                    timedOut.append(str(ex))
        release()
    finally:
        log=page.evaluate('window.ffEndInput()')
        stats=summary(log,wire)
        data=dict(tag=args.tag,launched=launched,version=browser.version,width=args.width,height=args.height,renderer=args.renderer,
          seed=args.seed,stage=args.stage,mobile=args.mobile,duration=round(monotonic()-start,3),
          traceGl=args.trace_gl,loadStart=load_at_start,load=os.getloadavg(),final=s,errors=errors,timeouts=timedOut,
          summary=stats,wire=wire,browser=log)
        (root/'latency.json').write_text(json.dumps(data,indent=1))
        print(json.dumps({k:stats[k] for k in ['rafHz','submittedHz','rafMs','maxEnemies','maxProjectiles']}),
          'wave',s.get('wave'),'errors',errors,'timeouts',len(timedOut),flush=True)
        page.context.close()
    assert not errors and log.get('glError') in (None,0)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--fixture',type=Path)
    parser.add_argument('--tag',default='')
    parser.add_argument('--renderer',choices=['webgl2','canvas2d'],default='webgl2')
    parser.add_argument('--stage',type=int,default=330)
    parser.add_argument('--seed',type=int,default=3988195207)
    parser.add_argument('--width',type=int,default=1148)
    parser.add_argument('--height',type=int,default=720)
    parser.add_argument('--mobile',action='store_true')
    parser.add_argument('--trace-gl',action='store_true')
    parser.add_argument('--lang',choices=['zh','en'],default='en')
    parser.add_argument('--route',choices=['guard','breach','arc'],default='guard')
    parser.add_argument('--through',type=int,default=20)
    parser.add_argument('--poll-ms',type=int,default=110)
    parser.add_argument('--picture-at',type=int)
    parser.add_argument('--budget',type=float,default=390)
    args=parser.parse_args()
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
          args=['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking'])
        run(browser,args)
        browser.close()
