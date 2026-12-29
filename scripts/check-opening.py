"""Inspect a real first hand or a capped Endless hand, then pick via UI."""
import argparse
import json
import os
import runpy
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
context=runpy.run_path(str(ROOT/'scripts/check-browser.py'))['context']
API='window.__FENCEFALL_API__'

def test(b,a):
    out=a.out
    out.mkdir(parents=True,exist_ok=True)
    slots=json.loads(a.sample.read_text())
    p=slots['fencefall.v1.profile']
    p['settings']['language']=p['language']=a.lang
    p['settings']['renderer']=a.renderer
    page,errors=context(b,a.dist,not a.desktop,a.lang,a.renderer,slots,a.width,a.height,a.static)
    page.set_default_timeout(16000)
    tid=page.get_by_test_id
    def click(k):
        target=tid(k)
        (target.click if a.desktop else target.tap)()
    def shot(k):
        page.wait_for_timeout(450)
        page.screenshot(path=out/(k+'.png'))
    try:
        click('btn-continue')
        tid('draft-choice-0').wait_for()
        shot('01-offer')
        info=tid('build-draft').evaluate("""d=>{
          const r=window.__FENCEFALL_API__.getState();
          const cards=[...d.querySelectorAll('.ff-choice')];
          const rect=e=>{const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height].map(x=>Math.round(x))};
          return {phase:r.phase,stage:r.stageNumber,endless:r.endless,drawer:rect(d),
            picked:r.upgrades,backend:getRenderStats().backend,
            hand:cards.map(c=>({id:c.dataset.cardId,lead:c.dataset.opener==='true',box:rect(c),text:c.innerText})),
            title:d.querySelector('h2').innerText,
            overflow:[...d.querySelectorAll('.ff-choice,.ff-choice-name,.ff-choice-hints,.ff-draft-guide,.ff-choice-pick')].
              filter(c=>c.clientWidth && c.scrollWidth>c.clientWidth+2).map(c=>[c.className,c.scrollWidth-c.clientWidth])};
        }""")
        assert not info['overflow'],info['overflow']
        if info['endless']:
            assert len(info['hand'])==2
            assert not tid('reroll-draft').count()
            assert '15%' in info['hand'][1]['text']
            index=1
        else:
            suggested=[k for k,c in enumerate(info['hand']) if c['lead']]
            assert len(suggested)==1
            index=suggested[0]
            assert tid('draft-guide').is_visible()
        target=info['hand'][index]['id']
        if a.expect:assert target==a.expect,(a.expect,target)
        click('draft-choice-'+str(index)+'-info')
        shot('02-details')
        assert page.evaluate(API+'.getState().upgrades')==info['picked']
        click('draft-choice-'+str(index)+'-info')
        if a.desktop:page.keyboard.press(str(index+1))
        else:click('draft-choice-'+str(index))
        page.wait_for_function('([id,n])=>window.__FENCEFALL_API__.getState().upgrades[id]>n',arg=[target,info['picked'].get(target,0)])
        info['after']=page.evaluate(API+'.getState().upgrades')
        info['errors']=errors
        assert not errors,errors
        (out/'report.json').write_text(json.dumps(info,indent=2,ensure_ascii=False))
        print('OK',info['stage'],info['title'],target,info['backend'],flush=True)
    except Exception as ex:
        print('Stopped',str(ex)[:250],errors,flush=True)
        shot('failure')
        raise
    finally:page.context.close()

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--sample',type=Path,required=True)
    p.add_argument('--expect')
    p.add_argument('--out',type=Path,default=ROOT/'artifacts/first')
    p.add_argument('--dist',type=Path,default=ROOT/'dist')
    p.add_argument('--width',type=int)
    p.add_argument('--height',type=int)
    p.add_argument('--lang',choices=['en','zh'],default='zh')
    p.add_argument('--renderer',choices=['webgl2','canvas2d'],default='canvas2d')
    p.add_argument('--desktop',action='store_true')
    p.add_argument('--static',action='store_true')
    a=p.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                              args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        test(b,a)
        b.close()
