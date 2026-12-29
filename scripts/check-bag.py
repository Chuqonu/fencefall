"""Open large earned/synthetic gear and gem bags in a clean offline context.
Count real DOM and time a button-to-next-paint proxy. No network or GPU claims.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
import argparse
import runpy
import json

ROOT=Path(__file__).resolve().parents[1]
game=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))

def test(b,a):
    fixture=game['synthetic'](300,a.lang,'canvas2d',a.fixture)
    p=fixture['fencefall.v1.profile']
    p['settings']['reducedMotion']=True
    screen='gems'
    out=a.out
    out.mkdir(parents=True,exist_ok=True)
    page,errors=game['context'](b,a.dist,not a.desktop,a.lang,'canvas2d',fixture,a.width,a.height,a.static)
    tid=page.get_by_test_id
    click=lambda key:(tid(key).click if a.desktop else tid(key).tap)()
    page.set_default_timeout(24000)
    results=[]
    page.evaluate("""()=>{
      const history=window.__bagPerf=[];
      document.addEventListener('click',e=>{
        const target=e.target.closest('[data-testid^=btn-screen-]');
        if(!target) return;
        const t=performance.now();
        const screen=target.dataset.testid.slice(11);
        const whenFrame=()=>{
          const m=document.querySelector('[data-testid="meta-'+screen+'"]');
          if(!m) {if (performance.now()-t<22000) requestAnimationFrame(whenFrame);return}
          const mounted=Math.round(performance.now()-t);
          requestAnimationFrame(()=>{
            const frame=Math.round(performance.now()-t);
            const grid=m.querySelector('[data-testid$="-bag-grid"]');
            history.push({screen,mounted,frame,nodes:m.querySelectorAll('*').length,children:grid?.childElementCount,
                          items:screen==='armory'?window.__FENCEFALL_API__.getProfile().gear.bag.length:
                            window.__FENCEFALL_API__.getProfile().gems.bag.length});
          });
        };
        requestAnimationFrame(whenFrame);
      },true);
    }""")
    try:
        for n in range(a.repeat):
            for screen in ['gems','armory']:
                click('btn-screen-'+screen)
                page.wait_for_function('n=>window.__bagPerf.length>n',arg=len(results))
                entry=page.evaluate('window.__bagPerf.at(-1)')
                print(entry,flush=True)
                assert entry['screen']==screen
                results.append(entry)
                if not n:
                    page.wait_for_timeout(280)
                    page.screenshot(path=out/(screen+'.png'))
        assert not errors,errors
        (out/'report.json').write_text(json.dumps(dict(results=results,errors=errors),indent=2,ensure_ascii=False))
    except Exception as ex:
        print('Stopped',screen,str(ex)[:240],errors,flush=True)
        page.screenshot(path=out/'failure.png')
        raise
    finally:page.context.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--dist',type=Path,default=ROOT/'dist')
    ap.add_argument('--fixture',type=Path,required=True)
    ap.add_argument('--out',type=Path,default=ROOT/'artifacts/bag')
    ap.add_argument('--repeat',type=int,default=2)
    ap.add_argument('--width',type=int)
    ap.add_argument('--height',type=int)
    ap.add_argument('--lang',choices=['zh','en'],default='zh')
    ap.add_argument('--desktop',action='store_true')
    ap.add_argument('--static',action='store_true')
    a=ap.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                             args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        test(b,a)
        b.close()
