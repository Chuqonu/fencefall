"""Matched offline WebGL scenes, alternating snapshot order.
Use --queries only for diagnostics. It adds per-draw GPU queries and a
program-label hook in the intercepted ESM response, never in the game.
"""
import argparse
import json
import os
import runpy
import statistics
from datetime import datetime, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE=Path(__file__).resolve().parent
REVIEW=runpy.run_path(str(HERE/'actors-review.py'))
ORIGIN=REVIEW['ORIGIN']

CONFIG=r"""async ({quality,queries})=>{
  const cv=document.getElementById('game'),gl=cv.getContext('webgl2');
  const {recordFrameTime,setQualityTier}=await import('/src/render/gl/context.js');
  if (quality!=='auto') {
    setQualityTier(cv,quality,gl);
    // Reproduce sustained low-tier pixel allocation without waiting for
    // separate performance runs on every snapshot. RAF data below is real.
    if (quality==='lite') for(let i=0;i<128;i++) recordFrameTime(cv,74,gl);
  }
  if(!queries)return;
  const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if(!ext) throw Error('No elapsed-time extension');
  let name;
  const apply=gl.useProgram.bind(gl);
  gl.useProgram=program=>{name=window.meterLabels.get(program);apply(program);};
  window.countPasses=false;
  window.passQueries=[];
  for(const method of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','blitFramebuffer']){
    const fn=gl[method].bind(gl);
    gl[method]=(...args)=>{
      if(!window.countPasses)return fn(...args);
      const label=method==='blitFramebuffer'?'blit':name||method;
      const q=gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT,q);
      fn(...args);
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      window.passQueries.push({q,label,frame:window.passFrame});
    };
  }
  window.checkPasses=async()=>{
    window.countPasses=false;
    let n=0;
    while(!window.passQueries.every(({q})=>gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE))){
      if(++n>120)throw Error('GPU queries did not complete');
      await new Promise(requestAnimationFrame);
    }
    const out=[];
    const disjoint=!!gl.getParameter(ext.GPU_DISJOINT_EXT);
    for(const {q,label,frame} of window.passQueries) {
      const ms=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;
      gl.deleteQuery(q);
      if(!out[frame])out[frame]={};
      out[frame][label]=(out[frame][label]||0)+ms;
    }
    window.passQueries.length=0;
    if(disjoint)throw Error('Timestamp discontinuity');
    return out;
  };
}"""

RUN=r"""async ({name,warm,frames,recorded,queries})=>{
  if(recorded) window.s=recorded;
  else setScene(name);
  const gl=document.getElementById('game').getContext('webgl2');
  const ts=[],cpu=[];
  for(let i=0;i<warm+frames;i++) {
    const at=await new Promise(requestAnimationFrame);
    if(!recorded){
      s.time=12+i/60;s.tick=720+i;
      for(const e of s.enemies) {
        e.strideDistance=e.originStride+i*e.speed/60;
        e.prevStrideDistance=e.strideDistance-e.speed/60;
        e.y=e.originY+Math.sin(i/42)*8;
        e.prevY=e.originY+Math.sin((i-1)/42)*8;
      }
    }
    if(queries) {
      window.countPasses=i>=warm;
      window.passFrame=i-warm;
    }
    const begin=performance.now();
    draw();
    if(i>=warm){cpu.push(performance.now()-begin);ts.push(at);}
  }
  const dt=ts.slice(1).map((t,i)=>t-ts[i]);
  const passes=queries?await checkPasses():null;
  const error=gl.getError();
  if(error)throw Error('WebGL error '+error);
  const stats=r.getStats();
  if(stats.skeletons?.dropped)throw Error('Incomplete models');
  return {dt,cpu,passes,stats,frameCount:ts.length,actors:s.enemies.length,
    camera:document.getElementById('game').__ffCameraTransform,
    recordedTick:recorded?s.tick:null,heap:performance.memory?.usedJSHeapSize};
}"""

def session(browser,args,root,label,order):
    path=root.resolve()
    ctx=browser.new_context(viewport={'width':args.width,'height':round(args.width*16/9)},
        device_scale_factor=1,offline=True,service_workers='block')
    page=ctx.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text[:500]) if m.type=='error' or 'WebGL: INVALID' in m.text else None)
    def intercept(route):
        url=route.request.url
        if url==ORIGIN:
            return route.fulfill(body=REVIEW['HTML'],content_type='text/html')
        target=(path/url[len(ORIGIN):]).resolve()
        if url.startswith(ORIGIN+'src/') and target.is_relative_to(path) and target.is_file() and target.suffix=='.js':
            if args.queries and url.endswith('/src/render/gl/context.js'):
                source=target.read_text().replace('gl.linkProgram(program);',
                    'gl.linkProgram(program);window.meterLabels.set(program,label);')
                return route.fulfill(body=source,content_type='application/javascript')
            return route.fulfill(path=target,content_type='application/javascript')
        errors.append('Unexpected resource '+url[:120])
        route.abort()
    page.route('**/*',intercept)
    page.goto(ORIGIN)
    if args.queries:page.evaluate('window.meterLabels=new WeakMap()')
    page.evaluate(REVIEW['SETUP'],dict(backend='gl',seed=args.seed,stage=args.stage,size=args.crowd,
        portrait=False,facing=0,sampled=True))
    page.evaluate(CONFIG,dict(quality=args.quality,queries=args.queries))
    rows={}
    for name in args.scenes.split(','):
        if not name.replace('-','').isalnum():raise ValueError('Invalid scene name')
        saved=None
        if args.recorded:
            archive=args.recorded/('state-'+name+'.json')
            if archive.is_file():
                saved=json.loads(archive.read_text())
                assert saved['stageNumber']==args.stage and saved['seed']==args.seed
        row=page.evaluate(RUN,dict(name=name,recorded=saved,warm=args.warm,frames=args.frames,queries=args.queries))
        stats=row['stats']
        assert stats['backend']=='webgl2' and stats['hudDpr']>=1
        assert args.quality=='auto' or stats['qualityTier']==args.quality
        row['fps']=1000/statistics.mean(row['dt'])
        row['p95']=sorted(row['dt'])[int(.95*(len(row['dt'])-1))]
        row['submission']=statistics.median(row['cpu'])
        rows[name]=row
        print(order,label,name,stats['width'],stats['height'],'fps',round(row['fps'],2),
            'p95',round(row['p95'],2),'submit',round(row['submission'],2),flush=True)
        if args.queries:
            passes=row['passes']
            costs={k:round(statistics.median([r.get(k,0) for r in passes]),3)
                for k in set().union(*(r.keys() for r in passes))}
            print('query-ms',dict(sorted(costs.items(),key=lambda item:-item[1])),flush=True)
        if args.capture and order==0:
            page.screenshot(path=args.out/(label+'-'+name+'.png'))
        assert not errors,errors
    page.evaluate('()=>r.destroy()')
    ctx.close()
    return rows


def run(args):
    args.out.mkdir(parents=True,exist_ok=True)
    entries=[]
    for spec in args.roots:
        label,folder=spec.split('=',1)
        if not label.replace('-','').isalnum():raise ValueError('Invalid snapshot name')
        entries.append((label,Path(folder)))
    results=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking'])
        record=dict(started=datetime.now(timezone.utc).isoformat(),chromium=browser.version,
            seed=args.seed,stage=args.stage,width=args.width,quality=args.quality,
            queries=args.queries,frames=args.frames,warm=args.warm,crowd=args.crowd,results=results)
        for i in range(args.rounds):
            turn=i//2 % len(entries)
            order=entries[turn:]+entries[:turn]
            for label,folder in (order[::-1] if i%2 else order):
                print(datetime.now(timezone.utc).isoformat(),label,'round',i,flush=True)
                rows=session(browser,args,folder,label,i)
                results.append(dict(label=label,order=i,scenes=rows))
                record['latest']=datetime.now(timezone.utc).isoformat()
                (args.out/'runs.json').write_text(json.dumps(record,indent=2))
        browser.close()
    summary={}
    for label,_ in entries:
        batches=[r['scenes'] for r in results if r['label']==label]
        scenes=summary[label]={}
        for name in batches[0]:
            rows=[batch[name] for batch in batches]
            stats=rows[0]['stats']
            dims=[stats.get('sceneWidth',stats['width']),stats.get('sceneHeight',stats['height'])]
            intervals=[ms for row in rows for ms in row['dt']]
            submission=[ms for row in rows for ms in row['cpu']]
            scenes[name]=dict(scene=dims,output=[stats['width'],stats['height']],hudDpr=stats['hudDpr'],
                actors=rows[0]['actors'],recordedTick=rows[0]['recordedTick'],samples=len(intervals),
                fps=round(1000/statistics.mean(intervals),2),p50=round(statistics.median(intervals),1),
                p95=round(sorted(intervals)[int(.95*(len(intervals)-1))],1),submit=round(statistics.median(submission),2))
        print(label,{k:v['fps'] for k,v in scenes.items()},flush=True)
    (args.out/'summary.json').write_text(json.dumps(summary,indent=2))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('roots',nargs='+',help='name=folder for each isolated source tree')
    parser.add_argument('--out',type=Path,default=HERE.parent/'artifacts'/'detail')
    parser.add_argument('--recorded',type=Path)
    parser.add_argument('--width',type=int,default=375)
    parser.add_argument('--stage',type=int,default=300)
    parser.add_argument('--seed',type=int,default=14017)
    parser.add_argument('--scenes',default='empty,close,crowd')
    parser.add_argument('--frames',type=int,default=30)
    parser.add_argument('--warm',type=int,default=10)
    parser.add_argument('--rounds',type=int,default=2)
    parser.add_argument('--crowd',type=int,default=90)
    parser.add_argument('--quality',default='lite',choices=['auto','lite','balanced'])
    parser.add_argument('--capture',action='store_true')
    parser.add_argument('--queries',action='store_true')
    run(parser.parse_args())
