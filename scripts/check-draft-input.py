"""Verify the boundary where a speed key could choose a card in the same frame.
The first probe is a DOM event timed by MutationObserver. The follow-up key
uses real browser keyboard input. No game API is used to change the state.
"""
import argparse
from pathlib import Path
import json
import os
import runpy
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
game=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
ap=argparse.ArgumentParser(description=__doc__)
ap.add_argument('--dist',type=Path,default=ROOT/'dist')
ap.add_argument('--out',type=Path,required=True)
ap.add_argument('--renderer',default='canvas2d',choices=['canvas2d','webgl2'])
ap.add_argument('--lang',default='en',choices=['en','zh'])
ap.add_argument('--baseline',action='store_true')
args=ap.parse_args()
args.out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
        args=['--enable-unsafe-swiftshader','--disable-background-networking'])
    fixture=game['synthetic'](10,args.lang,args.renderer)
    page,errors=game['context'](b,args.dist,False,args.lang,args.renderer,fixture,1148,720,False)
    page.evaluate("""()=>{
      const observer=new MutationObserver(()=>{
        const r=window.__FENCEFALL_API__.getState();
        if(r?.phase!=='draft'||!document.querySelector('[data-testid=draft-choice-1]'))return;
        observer.disconnect();
        const d=r.draft,t=performance.now();
        const guard=!document.querySelector('[data-testid=transition-guard]').hidden;
        const names=d.options.map(o=>o.id);
        const prev=r.speed;
        document.dispatchEvent(new KeyboardEvent('keydown',{code:'Digit2',key:'2',cancelable:true,bubbles:true}));
        window.probe={names,guard,prev,after:r.speed,consumed:r.draft!==d,phase:r.phase,dt:performance.now()-t};
      });
      observer.observe(document.body,{subtree:true,childList:true});
    }""")
    page.get_by_test_id('btn-start').click()
    page.wait_for_function('window.probe!=null',timeout=35000)
    first=page.evaluate('window.probe')
    page.screenshot(path=args.out/'01-boundary.png')
    data={'boundary':first,'errors':errors}
    try:
        print(first,flush=True)
        assert first['guard']
        assert first['consumed']==args.baseline
        if not args.baseline:
            page.wait_for_function("document.querySelector('[data-testid=transition-guard]').hidden")
            assert game['state'](page)['phase']=='draft'
            page.keyboard.press('2')
            page.wait_for_function("""()=>{
              const r=window.__FENCEFALL_API__.getState();
              return !!r.upgrades[window.probe.names[1]]||r.learnedSkills.includes(window.probe.names[1].replace('learn_',''));
            }""",timeout=4500)
            second=game['state'](page)
            data['afterDecision']=second
            assert first['prev']==first['after']==second['speed']
            if second['phase']=='playing':
                page.keyboard.press('3')
                third=game['state'](page)
                data['afterSpeed']=third
                assert third['speed']==3
            page.screenshot(path=args.out/'02-confirmed.png')
        assert not errors
    finally:
        (args.out/'report.json').write_text(json.dumps(data,indent=2))
        page.context.close()
        b.close()
