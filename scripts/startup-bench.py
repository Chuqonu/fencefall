"""Time the actual shipped game in isolated Chromium contexts.

Examples
  python scripts/startup-bench.py --repeat 5 --out artifacts/phone.json
  python scripts/startup-bench.py --desktop --static --out artifacts/static.json
  python scripts/startup-bench.py --dist ../baseline/dist --profile 200 --out old.json

Only local files are served, on an ephemeral loopback socket while this process
is running. In --intercept mode the browser is offline and routes the same files
through Playwright instead. These are browser measurements, not hardware claims.
"""
import argparse
from contextlib import contextmanager
import hashlib
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import json
import os
from pathlib import Path
import runpy
import statistics
import threading
import time
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
synthetic=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))['synthetic']

INIT="""(() => {
  const qa = window.__startupMeasurements = {
    init:performance.now(),longTasks:[],frames:[],frameStart:[],events:[],
  };
  const now=()=>Math.round(performance.now()*10)/10;
  const mark=(key)=>qa[key]??=now();
  for (const key of ['DOMContentLoaded','load','pointerdown','click']) {
    window.addEventListener(key,()=>mark(key),{once:true,capture:true});
  }
  if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
    new PerformanceObserver(list=>{
      for (const e of list.getEntries())qa.longTasks.push([Math.round(e.startTime),Math.round(e.duration)]);
    }).observe({type:'longtask',buffered:true});
  }
  if (PerformanceObserver.supportedEntryTypes.includes('event')) {
    new PerformanceObserver(list=>{
      for (const e of list.getEntries())if(e.interactionId)
        qa.events.push([e.name, Math.round(e.startTime), Math.round(e.processingStart-e.startTime),e.duration]);
    }).observe({type:'event',buffered:true,durationThreshold:16});
  }
  const mo = new MutationObserver(()=>{
    if (!document.querySelector('[data-testid="btn-start"]')) return;
    mark('buttonMounted');
    mo.disconnect();
  });
  mo.observe(document,{childList:true,subtree:true});
  let readyFrames=0, battleFrames=0;
  function update(ts) {
    const game=window.__FENCEFALL_API__, s=game?.getState?.();
    const stats=window.getRenderStats?.();
    if(game)mark('controller');
    if(!qa.center) {
      const button=document.querySelector('[data-testid="btn-start"]');
      if(button && !button.disabled && game) {
        const rect=button.getBoundingClientRect(), x=rect.left+rect.width/2,y=rect.top+rect.height/2;
        if(rect.height>0 && rect.width>0 && button.contains(document.elementFromPoint(x,y))) {
          mark('hitReady');
          qa.center={x,y};
          qa.nodesAtHit=document.getElementsByTagName('*').length;
        }
      }
    }
    if(stats?.ready) {
      mark('renderer');
      if(++readyFrames===3) mark('readyThird');
    }
    if(game?.getUI?.().screen==='battle' && s) {
      mark('battleState');
      if(s.tick>0 && document.querySelector('.shell.is-battle') && stats?.ready &&
        (stats.backend==='canvas2d'||(stats.drawCalls>0 && (!stats.menuCameraMode||stats.menuCameraMode==='battle')))) {
        mark('battleDraw');
        if(++battleFrames===2) mark('battleNext');
        if(s.phase==='playing' && !s.paused && !s.eliteRoulette) {
          qa.frames.push(Math.round(ts*10)/10);
          qa.frameStart.push(now());
        }
      }
    }
    if(qa.frames.length<100)requestAnimationFrame(update);
  }
  requestAnimationFrame(update);
})();"""

@contextmanager
def local_site(dist,intercept):
    base=dist.resolve()
    assets={('/'+str(p.relative_to(base))):p.read_bytes() for p in base.rglob('*') if p.is_file()}
    if intercept:
        yield 'http://localhost',assets
        return
    class Files(BaseHTTPRequestHandler):
        def do_GET(self):
            path=self.path.split('?')[0]
            buf=assets.get(path)
            if buf is None:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type",mime(path))
            self.send_header("Content-Length",str(len(buf)))
            self.send_header("Cache-Control","no-store")
            self.end_headers()
            self.wfile.write(buf)
        def log_message(self,*args): pass
    server=ThreadingHTTPServer(('127.0.0.1',0),Files)
    thread=threading.Thread(target=server.serve_forever,daemon=True)
    thread.start()
    try:
        yield 'http://127.0.0.1:'+str(server.server_port),assets
    finally:
        server.shutdown()
        server.server_close()
        thread.join()

def mime(path):
    return {'.css':'text/css','.html':'text/html; charset=utf-8','.js':'text/javascript',
            '.png':'image/png','.webmanifest':'application/manifest+json',
            '.json':'application/json'}.get(Path(path).suffix,'application/octet-stream')

def run(browser,args,site,fixture):
    base,assets=site
    files=[]
    errors=[]
    c=browser.new_context(viewport={'width':args.width,'height':args.height},
        has_touch=not args.desktop,is_mobile=not args.desktop,device_scale_factor=args.dpr,
        locale='zh-CN',offline=args.intercept,service_workers='block')
    page=c.new_page()
    def intercept(r):
        path=r.request.url[len(base):].split('?')[0]
        if not r.request.url.startswith(base+'/') or path not in assets:
            errors.append('Blocked request '+r.request.url[:90])
            r.abort()
            return
        files.append(path)
        if args.intercept:
            r.fulfill(body=assets[path],content_type=mime(path))
        else:
            r.continue_()
    def note(msg):
        if msg.type=='error' or (msg.type=='warning' and 'fencefall' in msg.text.lower()):
            errors.append(msg.text[:320])
    page.on('console',note)
    page.on('pageerror',lambda e:errors.append(str(e)[:300]))
    page.route('**/*',intercept)
    if fixture:
        page.add_init_script('for (const [k,v] of Object.entries('+json.dumps(fixture)+'))localStorage.setItem(k,JSON.stringify(v));')
    page.add_init_script(INIT)
    profiler=None
    if args.trace:
        profiler=c.new_cdp_session(page)
        profiler.send('Profiler.enable')
        profiler.send('Profiler.start')
    page.set_default_timeout(25000)
    path='/static/index.html' if args.static else '/index.html'
    try:
        page.goto(base+path,wait_until='commit')
        page.wait_for_function("window.__startupMeasurements?.center && performance.getEntriesByName('first-contentful-paint').length")
        if args.after_warmup:
            page.wait_for_function('window.__startupMeasurements.readyThird')
        center=page.evaluate('window.__startupMeasurements.center')
        if not args.lobby_only:
            if args.desktop: page.mouse.click(**center)
            else: page.touchscreen.tap(**center)
            page.wait_for_function("""() => {
              const s=window.__startupMeasurements;
              return s.battleNext && (s.frames.length>=40 || performance.now()-s.battleNext>=2200);
            }""")
        else:
            page.wait_for_function("window.__startupMeasurements.readyThird")
        metrics=page.evaluate("""() => {
          const m=window.__startupMeasurements;
          const nav=performance.getEntriesByType('navigation')[0];
          return {...m,paint:Object.fromEntries(performance.getEntriesByType('paint').map(e=>[e.name,e.startTime])),
            responseEnd:nav.responseEnd,parseEnd:nav.domInteractive,transfer:nav.transferSize,
            heap:performance.memory?.usedJSHeapSize,stats:getRenderStats(),gameTime:window.__FENCEFALL_API__.getState()?.time};
        }""")
        frames=metrics['frames']
        gaps=[round(b-a,2) for a,b in zip(frames,frames[1:])]
        enough=len(frames)>=10 and sum(gaps)>=500
        metrics['fps']=round(1000*len(gaps)/sum(gaps),2) if enough else None
        metrics['p95']=sorted(gaps)[int(.95*(len(gaps)-1))] if enough else None
        metrics['fcp']=metrics['paint']['first-contentful-paint']
        metrics['effective']=max(metrics['fcp'],metrics['hitReady'])
        if 'battleNext' in metrics:
            metrics['pressToBattle']=round(metrics['battleNext']-metrics['pointerdown'],1)
        if profiler:
            profile=profiler.send('Profiler.stop')['profile']
            args.out.with_suffix('.cpuprofile').write_text(json.dumps(profile))
        metrics.update(requests=files,errors=errors)
        return metrics
    except Exception as failure:
        print('Aborted',str(failure)[:350],errors,flush=True)
        raise
    finally:
        c.close()

def describe(rows):
    keys=['responseEnd','parseEnd','buttonMounted','hitReady','fcp','effective','renderer',
          'pointerdown','battleState','battleDraw','battleNext','pressToBattle','fps','p95','heap']
    return {k:round(statistics.median(x[k] for x in rows if x.get(k)!=None),2)
            for k in keys if any(x.get(k)!=None for x in rows)}

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts/startup.json')
    parser.add_argument('--repeat',type=int,default=4)
    for flag in ['desktop','intercept','static','after-warmup','lobby-only','cold','trace']:
        parser.add_argument('--'+flag,action='store_true')
    parser.add_argument('--width',type=int)
    parser.add_argument('--height',type=int)
    parser.add_argument('--dpr',type=float,default=1)
    parser.add_argument('--profile',type=int,default=1)
    parser.add_argument('--renderer',choices=['webgl2','canvas2d'],default='webgl2')
    args=parser.parse_args()
    args.width=args.width or (1366 if args.desktop else 375)
    args.height=args.height or (840 if args.desktop else 812)
    args.out.parent.mkdir(parents=True,exist_ok=True)
    fixture=synthetic(args.profile,'zh',args.renderer)
    rows=[]
    with local_site(args.dist,args.intercept) as site,sync_playwright() as p:
        options=['--enable-unsafe-swiftshader','--disable-background-networking','--enable-precise-memory-info']
        def start():
            return p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=options)
        browser=start()
        summary=dict(utc=time.strftime('%Y-%m-%d %H:%M:%S',time.gmtime()),
          chromium=browser.version,flags=options,viewport=[args.width,args.height],dpr=args.dpr,
          touch=not args.desktop,static=args.static,intercept=args.intercept,profile=args.profile,
          freshBrowserEachRun=args.cold,waitForRenderer=args.after_warmup,requested=args.renderer,
          sha256=hashlib.sha256(site[1]['/index.html']).hexdigest(),samples=rows)
        try:
            for i in range(args.repeat):
                if args.cold and i:
                    browser.close()
                    browser=start()
                sample=run(browser,args,site,fixture)
                rows.append(sample)
                summary['median']=describe(rows)
                summary['effectiveUnderOneSecond']=sum(x['effective']<1000 for x in rows)
                args.out.write_text(json.dumps(summary,indent=2,ensure_ascii=False))
                print(i+1,describe([sample]),sample['stats']['backend'],sample['errors'][:1],flush=True)
        finally:
            browser.close()
