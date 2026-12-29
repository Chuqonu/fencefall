"""Verify paid and targeted gem changes from scripts/doctrines-wash.mjs samples."""
import argparse
import json
import os
from pathlib import Path
import runpy
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
game=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
API=game['API']

def check(b,a):
    data=game['synthetic'](300,a.lang,a.renderer,a.input/(a.case+'.json'))
    p=data['fencefall.v1.profile']
    p['settings']['reducedMotion']=True
    out=a.out
    out.mkdir(exist_ok=True,parents=True)
    page,errors=game['context'](b,a.dist,not a.desktop,a.lang,a.renderer,data,a.width,a.height,a.static)
    page.set_default_timeout(15500)
    tid=page.get_by_test_id
    events=[]
    samples={}
    def click(key):
        target=tid(key)
        (target.click if a.desktop else target.tap)()
        events.append(key)
    def snap(name):
        page.wait_for_timeout(150)
        page.screenshot(path=out/(name+'.png'))
        bad=page.evaluate("""()=>{
          const root=document.querySelector('dialog[open]')||document.querySelector('.m-gem-detail-modal');
          const boxes=[root,...root.querySelectorAll('button,.ff-dialog-scroll,.m-detail-actions,.ff-fit-total,.ff-fit-stat,.ff-wash-paid,.ff-wash-odds > div,.ff-salvage-warning')];
          return boxes.filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+3).map(e=>[e.dataset.testid||e.className,e.scrollWidth-e.clientWidth]);
        }""")
        if bad:print(name,bad,flush=True)
        samples[name]=bad
    def current():
        return page.evaluate("""()=>{
          const p=window.__FENCEFALL_API__.getProfile();
          return {currency:p.currencies,rng:p.metaRng,gems:Object.fromEntries(p.gems.bag.map(g=>[g.id,g])),
            pages:p.gems.pages,legacy:p.gems.sockets,selected:p.campaign.selectedStage,style:p.doctrines.active};
        }""")
    def reload():
        page.reload()
        page.wait_for_function("getRenderStats().ready")
        click('btn-screen-gems')
    def original(a,b):
        assert a['legacy']==b['legacy'] and a['pages']==b['pages']
        assert a['selected']==b['selected'] and a['style']==b['style']
        assert a['gems'].keys()==b['gems'].keys()
    def close_toast():
        if tid('btn-toast-close').is_visible():click('btn-toast-close')
    try:
        click('btn-screen-gems')
        initial=current()
        if a.case=='before-undo':
            click('btn-gem-autofill')
            click('btn-gem-fit-apply')
            close_toast()
            chosen=current()
            assert chosen['pages']!=initial['pages']
            click('gem-item-gem_1')
            assert tid('btn-wash-gem-gem_1').is_disabled()
            assert tid('btn-target-wash-gem_1').is_disabled()
            snap('01-protected')
            click('btn-close-modal-gem')
            click('btn-gem-undo')
            assert current()==initial
        elif a.case=='single':
            click('gem-item-gem_2')
            click('btn-target-wash-gem_2')
            assert tid('wash-copy-count').get_attribute('data-last')=='true'
            click('target-thermo_pct_burn')
            snap('10-last')
            click('btn-target-back')
            click('btn-target-back')
            assert current()==initial
            click('btn-target-wash-gem_2')
            click('target-thermo_pct_burn')
            click('btn-target-confirm')
            now=current()
            original(initial,now)
            assert now['gems']['gem_2']['locked']
            assert now['gems']['gem_2']['affixId']=='thermo_pct_burn'
            for key,n in initial['currency'].items():
                paid=n-now['currency'][key]
                assert paid=={'washSolvent':24,'coins':45000,'manuals':768}.get(key,0),(key,paid)
            reload()
            assert now==current()
        elif a.case=='locked-pending':
            click('gem-item-gem_5')
            assert tid('btn-wash-apply-gem_5').is_disabled()
            snap('20-locked')
            click('btn-wash-unlock')
            click('btn-wash-apply-gem_5')
            snap('21-apply')
            click('btn-wash-review')
            assert current()['gems']['gem_5']['pendingWash']==initial['gems']['gem_5']['pendingWash']
            click('btn-wash-apply-gem_5')
            click('btn-wash-save')
            now=current()
            original(initial,now)
            assert now['currency']==initial['currency'] and now['rng']==initial['rng']
            assert now['gems']['gem_5']['affixId']==initial['gems']['gem_5']['pendingWash']['affixId']
            reload()
            assert current()==now
        else:
            click('gem-item-gem_5')
            click('btn-wash-gem-gem_5')
            snap('30-odds')
            rates=tid('wash-odds').evaluate("""e=>Object.fromEntries([...e.querySelectorAll('[data-option]')].map(row=>
                [row.dataset.option,Number(row.querySelector('b').dataset.chance)]))""")
            assert abs(sum(rates.values())-1)<1e-7
            assert .068<rates['opening_draft']<.07
            assert 'skill_cdr' not in rates
            events.append(dict(probabilities=rates))
            click('btn-wash-cancel')
            assert initial==current()
            click('btn-close-modal-gem')
            click('gem-page-socket-glyph-0')
            click('btn-wash-gem-gem_1')
            assert ('1、8' if a.lang=='zh' else '1, 8') in tid('wash-channels').inner_text()
            snap('31-linked')
            click('btn-wash-roll')
            paid=current()
            original(initial,paid)
            assert paid['currency']['washSolvent']==initial['currency']['washSolvent']-8
            assert paid['rng']!=initial['rng']
            assert 'pendingWash' in paid['gems']['gem_1']
            for i in [0,7]:assert tid('wash-page-'+str(i)).is_visible()
            snap('32-candidate')
            reload()
            assert paid==current()
            click('gem-page-socket-glyph-0')
            click('btn-wash-keep-gem_1')
            snap('33-keep')
            click('btn-wash-save')
            kept=current()
            assert initial['gems']==kept['gems']
            assert paid['currency']==kept['currency'] and paid['rng']==kept['rng']
            reload()
            assert kept==current()
        assert not errors and not any(samples.values()),(errors,samples)
        print('Complete',a.case,len(events),flush=True)
    except Exception as exc:
        print('Stopped',events[-3:],str(exc)[:320],errors,flush=True)
        page.screenshot(path=out/'failure.png')
        raise
    finally:
        (out/'report.json').write_text(json.dumps(dict(events=events,errors=errors,overflow=samples),
                                                     ensure_ascii=False,indent=2))
        page.context.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--dist',type=Path,default=ROOT/'dist')
    ap.add_argument('--input',type=Path,required=True)
    ap.add_argument('--case',choices=['single','duplicates','locked-pending','before-undo'],default='duplicates')
    ap.add_argument('--lang',choices=['en','zh'],default='zh')
    ap.add_argument('--width',type=int)
    ap.add_argument('--height',type=int)
    ap.add_argument('--renderer',choices=['webgl2','canvas2d'],default='canvas2d')
    ap.add_argument('--desktop',action='store_true')
    ap.add_argument('--static',action='store_true')
    a=ap.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
          args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        check(b,a)
        b.close()
