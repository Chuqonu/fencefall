"""Exercise spare part exchanges in the offline build using synthetic career data.
Generate samples with scripts/doctrines-exchange-cases.mjs before the run.
"""
import argparse
import json
import os
import runpy
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
game=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
API=game['API']

def check(b,a,case):
    out=a.out/case
    out.mkdir(exist_ok=True,parents=True)
    index=json.loads((a.input/'index.json').read_text())
    entry=next(x for x in index if x['name']==case)
    sample=game['synthetic'](300,a.lang,a.renderer,a.input/(case+'.json'))
    sample['fencefall.v1.profile']['settings']['reducedMotion']=True
    page,errors=game['context'](b,a.dist,not a.desktop,a.lang,a.renderer,sample,a.width,a.height,a.static)
    page.set_default_timeout(14000)
    tid=page.get_by_test_id
    actions=[]
    checks={}
    metrics={}
    def click(key):
        target=tid(key)
        target.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
        (target.click if a.desktop else target.tap)()
        actions.append(key)
    def first(prefix):
        click(page.locator('dialog [data-testid^="'+prefix+'"]:enabled').first.get_attribute('data-testid'))
    def dismiss():
        if tid('btn-toast-close').is_visible():click('btn-toast-close')
    def current():
        return page.evaluate("""()=>{
          const a=window.__FENCEFALL_API__,p=a.getProfile();
          return {gear:p.gear,funds:p.currencies,doctrines:p.doctrines,blueprints:p.blueprints,
                  page:p.gems.activePageIndex,bag:p.gems.bag.length,rng:p.metaRng,warning:a.getUI().saveIssue}
        }""")
    def snap(key):
        page.wait_for_timeout(140)
        page.screenshot(path=out/(key+'.png'))
        bad=page.evaluate("""()=>{
          const root=document.querySelector('dialog[open]') || document.querySelector('[data-testid=meta-armory]') || document;
          const rows=root.querySelectorAll('.ff-dialog-scroll,button,.ff-fit-stat,.ff-expense-row,.ff-exchange-matrix,.ff-exchange-delta,.ff-exchange-name,.ff-exchange-card,.ff-exchange-attrs,.ff-exchange-cost');
          const bad=[...rows].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+4 &&
            (root.tagName==='DIALOG'|| e.className.includes('ff-exchange'))).map(e=>[e.dataset.testid||e.className,e.scrollWidth-e.clientWidth]);
          const pay=root.querySelector('[data-testid="btn-exchange-pay"]');
          if(pay) {
            const r=pay.getBoundingClientRect();
            if(r.width<44||r.height<44||r.bottom>innerHeight||r.right>innerWidth)bad.push(['pay',r.width,r.height]);
          }
          return bad;
        }""")
        if bad:print('Overflow',case,key,bad,flush=True)
        checks[key]=bad
    def reload():
        page.reload()
        page.wait_for_function('getRenderStats().ready===true')
    def stage(s):
        actual=tid('gear-exchange').get_attribute('data-step')
        assert actual==s,(actual,s)
    def pick(id):
        click('exchange-item-'+id)
        stage('out')
        first('exchange-out-')
        stage('in')
        first('exchange-in-')
        stage('review')
    def choose(part):
        if part:
            click('gear-item-gear_7')
            snap('02-detail')
            click('btn-exchange-gear_7')
        else:
            click('btn-exchange-bag')
            snap('03-list')
            click('exchange-item-gear_7')
        stage('out')
        snap('04-out')
        click('exchange-out-0')
        stage('in')
        snap('05-in')
        click('exchange-in-sub_gun_dmg')
        stage('review')
        assert tid('exchange-set-loss').is_visible()
        assert tid('exchange-right').get_attribute('data-id')=='gear_9'
        snap('06-review')
    try:
        start=time.monotonic()
        click('btn-screen-armory')
        opener=tid('btn-exchange-bag')
        opener.wait_for()
        metrics['open_s']=round(time.monotonic()-start,4)
        assert int(opener.get_attribute('data-available'))==entry['available']
        assert int(opener.get_attribute('data-ready'))==entry['ready']
        initial=current()
        assert not initial['warning']
        opener.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
        snap('01-bag')
        if case in ['choose','short']:
            choose(True)
            if case=='short':
                assert tid('btn-exchange-pay').is_disabled()
                tid('training-cost').scroll_into_view_if_needed()
                snap('07-short')
                click('gear-exchange-close')
                assert current()==initial
            else:
                assert tid('btn-exchange-pay').is_enabled()
                for id in ['exchange-left','exchange-right']:
                    box=tid(id)
                    metrics[id]=int(box.get_attribute('data-vs-worn'))
                    detail=box.locator('summary')
                    (detail.click if a.desktop else detail.tap)()
                    box.get_by_test_id('fit-power').wait_for()
                snap('07-compare')
                click('btn-exchange-partner')
                stage('donors')
                snap('08-select')
                click('exchange-partner-gear_8')
                assert tid('exchange-right').get_attribute('data-id')=='gear_8'
                click('btn-exchange-back')
                stage('in')
                click('btn-exchange-back')
                stage('out')
                click('btn-exchange-close')
                assert current()==initial
                click('btn-close-modal-part')
                choose(False)
                click('btn-exchange-pay')
                stage('complete')
                snap('09-paid')
                paid=current()
                assert paid['funds']['coins']==paid['funds']['blueprints']==paid['funds']['forgingStones']==0
                assert all(initial[k]==paid[k] for k in initial if k not in ('funds','gear'))
                assert initial['gear']['equipped']==paid['gear']['equipped']
                originals={i['id']:i for i in initial['gear']['bag']}
                changed={i['id']:i for i in paid['gear']['bag'] if i!=originals[i['id']]}
                assert sorted(changed)==['gear_7','gear_9']
                for x,y in [('gear_7','gear_9'),('gear_9','gear_7')]:
                    assert changed[x]['locked'] and changed[x]['subAffixes'][0]==originals[y]['subAffixes'][0]
                    assert changed[x]['subAffixes'][1:]==originals[x]['subAffixes'][1:]
                metrics['proof']=changed
                click('btn-exchange-undo-panel')
                dismiss()
                assert current()==initial
                click('btn-exchange-bag')
                click('exchange-item-gear_7')
                click('exchange-out-0')
                click('exchange-in-sub_gun_dmg')
                click('btn-exchange-pay')
                click('btn-exchange-close')
                assert current()==paid
                click('btn-exchange-undo-bag')
                dismiss()
                assert current()==initial
                click('btn-exchange-bag')
                click('exchange-item-gear_7')
                click('exchange-out-0')
                click('exchange-in-sub_gun_dmg')
                click('btn-exchange-pay')
                click('btn-exchange-close')
                assert current()==paid
                reload()
                click('btn-screen-armory')
                assert not tid('btn-exchange-undo-bag').count()
                assert current()==paid
                click('gear-item-gear_7')
                assert tid('btn-salvage-gear-gear_7').is_disabled()
                snap('10-reloaded')
        elif case.startswith('gate-'):
            level=int(case.split('-')[1])
            for id,req in [('gear_7',240),('gear_9',260)]:
                click('btn-exchange-bag')
                pick(id)
                assert tid('btn-exchange-pay').is_enabled()==(level>=req)
                snap('11-gate-'+str(req))
                click('gear-exchange-close')
                assert current()==initial
        elif case=='before-fit':
            click('btn-auto-equip')
            click('btn-fit-apply')
            dismiss()
            assert current()['gear']['equipped']['helmet']==entry['preferred']
            assert int(opener.get_attribute('data-available'))==0
            click('btn-exchange-bag')
            assert tid('exchange-item-gear_7').count()==0
            snap('12-protected')
            click('btn-exchange-close')
            click('btn-fit-undo')
            dismiss()
            assert current()==initial
            assert int(opener.get_attribute('data-ready'))==2
        else:
            click('btn-exchange-bag')
            stage('bag')
            if case=='after':
                assert not page.locator('[data-testid^=exchange-item-]').count()
                snap('13-after')
            else:
                if case=='single-slot-512':
                    pages=tid('exchange-list-page')
                    assert pages.locator('option').count()==85
                    pages.select_option('84')
                    assert tid('exchange-list-next').is_disabled()
                    assert page.locator('dialog [data-testid^="exchange-item-"]').count()==2
                    snap('14-last')
                elif tid('exchange-slot').count():
                    tid('exchange-slot').select_option(index=1)
                metrics['list_nodes']=page.locator('dialog *').count()
                first('exchange-item-')
                first('exchange-out-')
                first('exchange-in-')
                stage('review')
                assert tid('btn-exchange-pay').is_enabled()
                if tid('btn-exchange-partner').count():
                    click('btn-exchange-partner')
                    metrics['donor_nodes']=page.locator('dialog *').count()
                    assert page.locator('dialog [data-testid^="exchange-partner-"]').count()<=6
                    snap('15-spares')
                    first('exchange-partner-')
                    stage('review')
            click('gear-exchange-close')
            assert current()==initial
        assert not errors and not any(checks.values()),(errors,checks)
        print('Done',case,len(actions),metrics.get('list_nodes'),metrics.get('donor_nodes'),flush=True)
    except Exception as e:
        print('Failed',case,actions[-6:],str(e)[:200],errors,flush=True)
        page.screenshot(path=out/'failure.png')
        raise
    finally:
        (out/'report.json').write_text(json.dumps(dict(actions=actions,checks=checks,metrics=metrics,errors=errors),indent=2,ensure_ascii=False))
        page.context.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--input',type=Path,required=True)
    ap.add_argument('--dist',type=Path,default=ROOT/'dist')
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--cases',default='choose')
    ap.add_argument('--width',type=int)
    ap.add_argument('--height',type=int)
    ap.add_argument('--lang',choices=['en','zh'],default='zh')
    ap.add_argument('--renderer',choices=['canvas2d','webgl2'],default='canvas2d')
    ap.add_argument('--desktop',action='store_true')
    ap.add_argument('--static',action='store_true')
    a=ap.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                             args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        for case in a.cases.split(','):check(b,a,case)
        b.close()
