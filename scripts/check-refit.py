"""Verify budget, levels and next-stage stats using offline browser controls."""
import argparse
import json
import os
from pathlib import Path
import runpy
from subprocess import check_output
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
context=runpy.run_path(str(ROOT/'scripts/check-browser.py'))['context']
API='window.__FENCEFALL_API__'
JOBS=['balanced','gun','wall','research']
def run(b,args):
    fixture=json.loads(args.slots.read_text())
    profile=fixture['fencefall.v1.profile']
    stage=profile['campaign']['selectedStage']
    profile['settings']['language']=profile['language']=args.lang
    profile['settings']['renderer']=args.renderer
    out=args.out
    out.mkdir(parents=True,exist_ok=True)
    page,errors=context(b,args.dist,not args.desktop,args.lang,args.renderer,fixture,args.width,args.height,args.static)
    page.set_default_timeout(11000)
    tid=page.get_by_test_id
    actions=[]
    samples={}
    def snap(key):
        page.wait_for_timeout(250)
        page.screenshot(path=out/(key+'.png'))
        overflow=page.locator('dialog[open]').evaluate_all("""ds=>ds.flatMap(d=>[d,...d.querySelectorAll('button,.ff-dialog-scroll,.ff-expense-row,.ff-refit-item')])
          .filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+2).map(e=>[e.className,e.scrollWidth-e.clientWidth])""")
        assert not overflow,overflow
    def click(key):
        target=tid(key)
        (target.click if args.desktop else target.tap)()
        actions.append(key)
    def current():
        return page.evaluate("""()=>{
          const a=window.__FENCEFALL_API__,p=a.getProfile(),r=a.getState();
          return {currency:p.currencies,slots:p.gear.slotLevels,skills:p.skills,wall:p.bastion.level,
            worn:p.gear.equipped,commander:p.commander.level,stage:p.campaign.selectedStage,
            gemPage:p.gems.activePageIndex,attack:r.metaStats.baseAtk,hp:r.metaStats.wallMaxHp};
        }""")
    def preview():
        return page.locator('dialog[open] [data-cost]').evaluate_all("""a=>Object.fromEntries(
          a.map(e=>[e.dataset.cost,Number(e.querySelector('strong').dataset.amount)]))""")
    try:
        click('btn-last-report')
        before=current()
        snap('01-report')
        click('btn-results-armory-quick')
        tid('refit-plan').wait_for()
        for key in JOBS:
            click('refit-'+key)
            for share in [25,100,50]:
                click('refit-'+str(share))
                costs=preview()
                samples[key+str(share)]=costs
                assert costs.get('coins',0)<=before['currency']['coins']*share/100
                assert current()==before
            if key=='research':snap('02-research')
        click('btn-refit-cancel')
        assert current()==before
        click('btn-results-armory-quick')
        click('refit-wall')
        click('refit-100')
        snap('03-wall')
        costs=preview()
        assert costs['coins']>0
        click('btn-refit-apply')
        tid('refit-plan').wait_for(state='detached')
        after=current()
        assert all(after['currency'][k]==n-costs.get(k,0) for k,n in before['currency'].items())
        assert after['worn']==before['worn'] and after['gemPage']==before['gemPage']
        assert after['wall']>before['wall']
        assert after['hp']==before['hp']
        if tid('btn-toast-close').is_visible():click('btn-toast-close')
        page.reload()
        assert current()==after
        click('btn-screen-armory')
        snap('04-armory')
        click('btn-refit')
        tid('refit-plan').wait_for()
        click('btn-refit-cancel')
        click('btn-screen-menu')
        click('btn-start')
        page.wait_for_function(API+'.getState().stageNumber==='+str(stage))
        active=current()
        assert active['hp']>before['hp']
        assert not errors,errors
        report=dict(before=before,after=after,active=active,samples=samples,actions=actions,errors=errors)
        (out/'report.json').write_text(json.dumps(report,indent=2,ensure_ascii=False))
        print('OK',len(actions),'actions',costs,'wall',before['hp'],active['hp'],flush=True)
    except Exception as ex:
        print('Stopped',actions,errors,str(ex)[:240],flush=True)
        page.screenshot(path=out/'failure.png')
        raise
    finally:
        page.context.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts/refit')
    parser.add_argument('--slots',type=Path,required=True,help='Synthetic paid victory, e.g. journey.py --until 20')
    parser.add_argument('--width',type=int)
    parser.add_argument('--height',type=int)
    parser.add_argument('--lang',choices=['en','zh'],default='zh')
    parser.add_argument('--desktop',action='store_true')
    parser.add_argument('--static',action='store_true')
    parser.add_argument('--renderer',choices=['canvas2d','webgl2'],default='canvas2d')
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                            args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        run(b,parser.parse_args())
        b.close()
