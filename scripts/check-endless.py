"""Measure loading an actual synthetic debrief and continuing to wave 21."""
import argparse
import json
import os
import time
from pathlib import Path
import runpy
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
context=runpy.run_path(str(ROOT/'scripts/check-browser.py'))['context']
API='window.__FENCEFALL_API__'

def test(browser,args,i):
    fixture=json.loads(args.slots.read_text())
    p=fixture['fencefall.v1.profile']
    r=fixture['fencefall.v1.run']
    assert r['phase']=='victory' and r.get('settlement')
    p['settings']['renderer']=args.renderer
    start=time.monotonic()
    page,errors=context(browser,args.dist,not args.desktop,p['language'],args.renderer,fixture,args.width,args.height,args.static)
    page.set_default_timeout(30000)
    def click(key):
        target=page.get_by_test_id(key)
        (target.click if args.desktop else target.tap)()
    def marker():
        return page.evaluate("""()=>{
          const a=window.__FENCEFALL_API__,s=a.getState(),p=a.getProfile();
          return {id:s.runId,endless:s.endless,stage:s.stageNumber,phase:s.phase,wave:s.wave.current,
             t:s.time,paused:s.paused,trial:s.trial,sector:!!s.systems.frontier,
             score:p.currencies,paid:p.settledRuns.length,backend:getRenderStats().backend};
        }""")
    try:
        if args.reload:
            page.reload()
            page.wait_for_function('getRenderStats().ready')
        click('btn-last-report')
        before=marker()
        assert before['backend']==args.renderer
        button=page.get_by_test_id('btn-endless')
        button.evaluate("e=>e.scrollIntoView({block:'center'})")
        page.evaluate("""()=>{
          const m=window.__endlessWatch={events:[],longTasks:[],ready:performance.now()};
          if(PerformanceObserver.supportedEntryTypes.includes('longtask')){
            new PerformanceObserver(list=>{
              for(const e of list.getEntries())m.longTasks.push([Math.round(e.startTime-m.ready),Math.round(e.duration)]);
            }).observe({type:'longtask'});
          }
          function watch(){
            const a=window.__FENCEFALL_API__,r=a.getState();
            const ms=Math.round(performance.now()-m.pressed);
            if(m.events.length<140) m.events.push([ms,a.getUI().screen,r.wave.current,r.phase,r.time]);
            if(r.wave.current>=21){
              m.wave=ms;
              requestAnimationFrame(()=>m.painted=Math.round(performance.now()-m.pressed));
            } else if(ms<30000)requestAnimationFrame(watch);
          }
          const b=document.querySelector('[data-testid=btn-endless]');
          b.addEventListener('pointerdown',()=>m.pressed=performance.now(),{capture:true,once:true});
          b.addEventListener('click',()=>{m.click=performance.now()-m.pressed;requestAnimationFrame(watch);},{once:true});
        }""")
        if args.trace:
            session=page.context.new_cdp_session(page)
            session.send('Profiler.enable')
            session.send('Profiler.start')
        click('btn-endless')
        page.wait_for_function('window.__endlessWatch.painted')
        if args.trace:
            trace=session.send('Profiler.stop')
            (args.out/f'{i}.cpuprofile').write_text(json.dumps(trace['profile']))
        stats=page.evaluate('window.__endlessWatch')
        after=marker()
        if i==0:
            page.screenshot(path=args.out/'entry.png')
        assert before['id']==after['id']==r['runId']
        assert before['score']==after['score'] and before['paid']==after['paid']
        assert after['endless'] and not after['trial'] and not after['sector']
        assert after['backend']==args.renderer and after['wave']>=21
        assert not errors,errors
        evidence=dict(before=before,after=after,stats=stats,errors=errors,elapsed=time.monotonic()-start)
        (args.out/f'watch-{i}.json').write_text(json.dumps(evidence,indent=2))
        print(i,'wave',stats['wave'],'next RAF',stats['painted'],'ms',after['backend'],flush=True)
    except Exception as e:
        print('Failed',i,str(e)[:180],errors,flush=True)
        try:
            print(marker(),page.evaluate('window.__endlessWatch?.events?.slice(-6)'),flush=True)
            page.screenshot(path=args.out/f'error-{i}.png',timeout=6000)
        except Exception as diagnostic:
            print(str(diagnostic)[:240],flush=True)
        raise
    finally:
        page.context.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--slots',type=Path,required=True)
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts/endless')
    parser.add_argument('--renderer',choices=['webgl2','canvas2d'],default='webgl2')
    parser.add_argument('--repeat',type=int,default=3)
    parser.add_argument('--width',type=int)
    parser.add_argument('--height',type=int)
    for flag in ['reload','static','desktop','trace']:
        parser.add_argument('--'+flag,action='store_true')
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                 args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        for i in range(args.repeat):
            test(b,args,i)
        b.close()
