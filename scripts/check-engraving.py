"""Exercise engraving, active presets and persistence with a local earned save.

Pass a synthetic v4 export of an old finale profile with six eligible worn
parts. Case 'starter' has no advanced tier, 'full' has 18 imprints and
'counterplay' has advanced patterns from trial counters.
"""
import argparse
import json
import os
from pathlib import Path
import runpy
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
game=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
API=game['API']

def run(b,a):
    out=a.out
    out.mkdir(parents=True,exist_ok=True)
    fixture=game['synthetic'](260,a.lang,a.renderer,a.fixture)
    page,errors=game['context'](b,a.dist,not a.desktop,a.lang,a.renderer,fixture,a.width,a.height,a.static)
    page.set_default_timeout(13500)
    actions=[]
    tid=page.get_by_test_id
    def snap(key):
        page.wait_for_timeout(430)
        page.screenshot(path=out/(key+'.png'))
        overflow=page.locator('dialog[open]').evaluate_all("""ds=>ds.flatMap(d=>[d,...d.querySelectorAll('button,.ff-dialog-scroll,.ff-engrave-change,.ff-fit-total')])
          .filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+2).map(e=>[e.className,e.scrollWidth-e.clientWidth])""")
        assert not overflow,overflow
    def click(key):
        target=tid(key)
        (target.click if a.desktop else target.tap)()
        actions.append(key)
    def current():
        return page.evaluate("""()=>{
          const p=window.__FENCEFALL_API__.getProfile();
          return {currency:p.currencies,worn:p.gear.equipped,stage:p.campaign.selectedStage,
           rng:p.metaRng,gearCount:p.gear.bag.length,
           marks:p.gear.bag.filter(i=>i.imprint).map(i=>[i.id,i.imprint.setId,i.imprint.index])};
        }""")
    try:
        click('btn-screen-armory')
        before=current()
        snap('01-armory')
        click('btn-imprint')
        tid('engraving').wait_for()
        click('imprint-pattern-tesla_grid')
        snap('02-grid')
        for k in ['pyroclast_ordnance','cryo_containment','tempest_recon','aegis_bastion','vanguard_ballistics','tesla_grid']:
            click('imprint-pattern-'+k)
            assert tid('engraving').get_attribute('data-pattern')==k
        locked=a.case=='starter'
        full=a.case=='full'
        assert tid('btn-imprint-try-4').is_disabled()==locked
        n=2 if locked else 4
        click('btn-imprint-try-'+str(n))
        selected=page.locator('.ff-engrave-part[aria-pressed="true"]')
        assert selected.count()==n
        first=selected.first.get_attribute('data-testid')
        click(first)
        assert selected.count()==n-1
        click(first)
        assert selected.count()==n
        snap('03-selection')
        click('btn-imprint-review')
        changes=tid('resonance-changes').inner_text()
        assert '×'+str(n) in changes
        if full:
            assert page.locator('.ff-resonance.is-loss').count()
        expected_power=int(tid('fit-power').get_attribute('data-value'))
        snap('04-review')
        impacts=page.locator('[data-testid^="imprint-impact-"]')
        assert impacts.count()>=1
        impacts.first.scroll_into_view_if_needed()
        snap('05-shared')
        click('btn-imprint-back')
        assert current()==before
        click('btn-imprint-review')
        click('btn-imprint-apply')
        tid('btn-imprint-undo').wait_for()
        after=current()
        assert after!=before and {**after,'marks':before['marks']}==before
        assert len(after['marks'])==len(before['marks'])+(0 if full else n)
        snap('06-applied')
        click('btn-imprint-undo')
        assert current()==before
        click('btn-imprint-try-'+str(n))
        click('btn-imprint-review')
        click('btn-imprint-apply')
        assert current()==after
        click('engraving-close')
        page.reload()
        page.wait_for_function("window.getRenderStats?.().ready === true")
        assert current()==after
        click('btn-screen-armory')
        snap('07-equipped')
        item=first[len('imprint-part-'):]
        slot=next(k for k,v in after['worn'].items() if v==item)
        click('paperdoll-slot-'+slot)
        assert page.locator('[data-testid="slot-workbench"] .ff-suspended').count()==1
        snap('08-affix')
        click('btn-close-modal-part')
        reserve=page.evaluate('''slot=>{
          const p=window.__FENCEFALL_API__.getProfile();
          return p.gear.bag.find(i=>i.slot===slot && i.id!==p.gear.equipped[slot] &&
            i.imprint?.setId!=='tesla_grid' && !i.setId)?.id;
        }''',slot)
        if reserve:
            click('gear-item-'+reserve)
            click('btn-equip-gear-'+reserve)
            tid('set-break').wait_for()
            snap('08b-break')
            click('btn-keep-tier')
            assert current()==after
            click('btn-equip-gear-'+reserve)
            click('btn-break-tier')
            assert current()['worn'][slot]==reserve
            click('btn-close-modal-part')
            if tid('btn-toast-close').is_visible():click('btn-toast-close')
            click('btn-fit-undo')
            assert current()==after
            if tid('btn-toast-close').is_visible():click('btn-toast-close')
        click('btn-imprint')
        assert not tid('btn-imprint-undo').count()
        click('imprint-pattern-off')
        click(first)
        click('btn-imprint-review')
        snap('09-restore')
        click('btn-imprint-apply')
        assert len(current()['marks'])==len(after['marks'])-1
        click('btn-imprint-undo')
        assert current()==after
        click('engraving-close')
        click('btn-screen-menu')
        click('btn-start')
        page.wait_for_function(API+'.getState().stageNumber==='+str(after['stage']))
        stats=page.evaluate(API+'.getState().metaStats')
        if locked:
            assert not stats.get('resonance',{}).get('overloadMult')
        else:
            assert stats.get('resonance',{}).get('overloadMult')==0.55,stats.get('resonance')
        assert not errors,errors
        report=dict(before=before,after=after,active=stats.get('resonance'),
                    changes=changes,expected_power=expected_power,actions=actions,errors=errors)
        (out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
        print('OK',len(actions),'actions',len(before['marks']),'->',len(after['marks']),stats.get('resonance'),flush=True)
    except Exception as ex:
        print('Stopped',actions[-5:],errors,str(ex)[:380],flush=True)
        page.screenshot(path=out/'failure.png')
        raise
    finally:
        page.context.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts/engraving')
    parser.add_argument('--fixture',type=Path,required=True)
    parser.add_argument('--case',choices=['starter','counterplay','arc','full'],default='counterplay')
    parser.add_argument('--width',type=int)
    parser.add_argument('--height',type=int)
    parser.add_argument('--lang',choices=['en','zh'],default='zh')
    parser.add_argument('--desktop',action='store_true')
    parser.add_argument('--static',action='store_true')
    parser.add_argument('--renderer',choices=['canvas2d','webgl2'],default='canvas2d')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                            args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        run(browser,parser.parse_args())
        browser.close()
