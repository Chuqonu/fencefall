"""Send a last shot at the previous overdrive coordinates as the debrief opens.

Input comes from Chromium's mouse/touch dispatch. No event synthesis or manual
DOM click. Use make-battle-sample.mjs --near --stage=20 for the fixture.
"""
import argparse
import json
import os
from pathlib import Path
import runpy
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
context=runpy.run_path(str(ROOT/'scripts/check-browser.py'))['context']
API='window.__FENCEFALL_API__'
PROBE="""()=>{
 const p=window.__cross={events:[]};
 const check=()=>{
   if (!p.results && document.querySelector('[data-testid=meta-results]')) {
     p.results=performance.now();
     const cover=document.querySelector('[data-testid=transition-guard]');
     if(!cover || cover.hidden) p.released=p.results;
     const watch=()=>{
       if(cover && !cover.hidden)requestAnimationFrame(watch);
       else p.released=performance.now();
     };
     if(cover && !cover.hidden) requestAnimationFrame(watch);
   }
 };
 new MutationObserver(check).observe(document.body,{childList:true,subtree:true});
 for(const type of ['pointerdown','pointerup','click']){
   document.addEventListener(type,e=>p.events.push({
     type,ms:Math.round(performance.now()-(p.results||performance.now())),
     target:e.target.closest('[data-testid]')?.getAttribute('data-testid'),timeStamp:e.timeStamp
   }),true);
 }
}"""

def test(browser,args,mobile,i):
    fixture=json.loads(args.slots.read_text())
    expected=fixture['fencefall.v1.run']['stageNumber']+1
    pref=fixture['fencefall.v1.profile']['settings']
    pref['renderer']=args.renderer
    pref['reducedMotion']=not args.motion
    width,height=(375,812) if mobile else (1366,840)
    page,errors=context(browser,args.dist,mobile,'zh',args.renderer,fixture,width,height)
    tid=page.get_by_test_id
    click=lambda name:(tid(name).tap if mobile else tid(name).click)()
    page.set_default_timeout(10000)
    prefix=('touch-' if mobile else 'mouse-')+str(i)
    try:
        click('btn-continue')
        page.wait_for_function(API+".getUI().screen==='battle'")
        button=tid('btn-overdrive')
        button.wait_for()
        geom=button.bounding_box()
        x,y=geom['x']+geom['width']/2,geom['y']+geom['height']/2
        page.evaluate(PROBE)
        if tid('btn-pause-resume').is_visible():
            click('btn-pause-resume')
        page.wait_for_function("window.__cross.results")
        if args.delay:page.wait_for_timeout(args.delay)
        if mobile:page.touchscreen.tap(x,y)
        else:page.mouse.click(x,y)
        page.wait_for_timeout(350)
        current=page.evaluate(API+'.getUI().screen')
        probe=page.evaluate('window.__cross')
        probe.update(errors=errors,current=current,geom=geom,input=prefix)
        if i==0:page.screenshot(path=args.out/(prefix+'.png'))
        print(prefix,current,[(ev['target'],ev['ms']) for ev in probe['events'] if ev['type']=='click'],flush=True)
        if current=='results':
            click('btn-next-stage')
            page.wait_for_function(API+".getState().stageNumber==="+str(expected))
            probe['next']=page.evaluate(API+'.getState().stageNumber')
        (args.out/(prefix+'.json')).write_text(json.dumps(probe,indent=2,ensure_ascii=False))
        assert not errors,errors
        if not args.baseline:assert current=='results',probe
        return probe
    except Exception as e:
        print(str(e)[:350],errors,flush=True)
        page.screenshot(path=args.out/(prefix+'-failure.png'))
        raise
    finally:
        page.context.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts/cross-input')
    parser.add_argument('--slots',type=Path,required=True)
    parser.add_argument('--renderer',choices=['canvas2d','webgl2'],default='canvas2d')
    parser.add_argument('--repeat',type=int,default=2)
    parser.add_argument('--delay',type=int,default=0)
    parser.add_argument('--baseline',action='store_true')
    parser.add_argument('--motion',action='store_true')
    args=parser.parse_args()
    args.out.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                            args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        for mobile in [True,False]:
            for i in range(args.repeat):test(b,args,mobile,i)
        b.close()
