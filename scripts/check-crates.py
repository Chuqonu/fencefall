"""Offline browser checks of crate spend, room warnings, and the real receipt.
Fixtures are portable game exports. The result is inspected through the UI and
the saved local wallet, without substituting a fake roll or a remote profile.
"""
import argparse
import json
import os
from pathlib import Path
import runpy
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
context=runpy.run_path(str(ROOT/'scripts/check-browser.py'))['context']
SLOT='fencefall.v1.profile'
API='window.__FENCEFALL_API__'
def run(browser,args):
    out=args.out
    out.mkdir(exist_ok=True,parents=True)
    if args.starter=='new':
        from subprocess import check_output
        code="import {createProfile} from './src/engine.js';console.log(JSON.stringify(createProfile('zh')))"
        p=json.loads(check_output(['node','--input-type=module','-e',code],cwd=ROOT))
    else:
        data=json.loads(args.fixture.read_text())
        p=data.get('profile') or data[SLOT]
        if args.starter:p['starterClaimed']=False
    p['language']=p['settings']['language']=args.lang
    p['settings']['renderer']=args.renderer
    page,errors=context(browser,args.dist,not args.desktop,args.lang,args.renderer,{SLOT:p},args.width,args.height)
    page.set_default_timeout(13000)
    tid=page.get_by_test_id
    log={'actions':[],'errors':errors,'checks':{}}
    def snap(name):
        page.screenshot(path=out/(name+'.png'))
        log['checks'][name]=page.evaluate("""()=>{
          const items=document.querySelectorAll('.m-crate-item, .m-crate-bonus, .ff-crate-terms, .ff-crate-actual, dialog[open] button, .ff-crate-label');
          return Array.from(items).filter(e=>e.clientWidth>0&&e.scrollWidth>e.clientWidth+3).map(e=>[e.dataset.testid||e.className,e.scrollWidth-e.clientWidth]);
        }""")
    def press(testid):
        el=tid(testid)
        el.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
        (el.click if args.desktop else el.tap)()
        log['actions'].append(testid)
    def data_now():
        return page.evaluate("""()=>{
          const a=window.__FENCEFALL_API__,p=a.getProfile();
          return {money:p.currencies,n:p.totalCratesOpened||0,pity:p.cratePity,
                  gems:p.gems.bag.length,gear:p.gear.bag.length,selected:p.gear.equipped,
                  sockets:p.gems.pages[p.gems.activePageIndex||0]?.sockets,starter:p.starterClaimed===true,warning:a.getUI().saveIssue||''};
        }""")
    trigger='btn-open-crate-'+args.tier+'-'+str(args.count)
    try:
        original=data_now()
        log['before']=original
        assert not original['warning']
        if args.starter:
            press('btn-claim-starter')
            if args.starter in ['full','capped']:
                tid('starter-review').wait_for()
                snap('01-welcome-review')
                assert data_now()==original
                press('starter-cancel')
                assert data_now()==original
                press('btn-claim-starter')
                if args.tidy:
                    press('starter-room')
                    tid('gem-bag-section').wait_for()
                    snap('02-bag')
                    assert data_now()==original
                    return
                press('starter-continue')
            tid('meta-flash').wait_for()
            snap('02-welcome-receipt')
            log['receipt']=tid('meta-flash').inner_text()
            final=data_now()
            log['after']=final
            assert final['starter'] and not final['warning'] and not tid('btn-claim-starter').count()
            print('Welcome',args.starter,log['receipt'],flush=True)
            if args.starter=='new':
                assert final['money']['coins']-original['money']['coins']==500 and final['gems']==1
                assert final['sockets']!=original['sockets']
                press('btn-toast-open-crates')
                tid('btn-open-crate-ordinary-1').wait_for()
                snap('03-welcome-link')
            elif args.starter=='stored':
                assert final['sockets']==original['sockets'] and final['gems']==original['gems']+1
                press('starter-view-gem')
                tid('gem-bag-section').wait_for()
                snap('03-stored')
            else:
                assert final['sockets']==original['sockets']
                assert final['gems']==original['gems']
                if args.starter=='full':assert final['money']['coins']-original['money']['coins']>500
                if args.starter=='capped':assert final['money']['coins']==original['money']['coins']
            page.reload()
            page.wait_for_function("getRenderStats()?.ready")
            assert data_now()==final and not tid('btn-claim-starter').count()
            assert not errors and not any(log['checks'].values())
            return
        press('btn-screen-armory')
        press('armory-tab-crates')
        tid(trigger).evaluate("e=>e.scrollIntoView({block:'center'})")
        snap('01-prices')
        if args.insufficient:
            assert tid(trigger).is_disabled() and data_now()==original
            return
        press(trigger)
        if args.risk:
            tid('crate-review').wait_for()
            snap('02-review')
            assert data_now()==original
            press('crate-cancel')
            assert data_now()==original
            press(trigger)
            if args.tidy:
                press('crate-room-'+args.tidy)
                page.wait_for_timeout(240)
                snap('03-room')
                assert data_now()==original and not tid('crate-review').count()
                return
            press('crate-confirm')
        tid('crate-pull-results').wait_for()
        page.wait_for_timeout(870)
        snap('04-receipt')
        final=data_now()
        log['after']=final
        delta={k:n-original['money'].get(k,0) for k,n in final['money'].items()}
        log['delta']=delta
        print('Opened',args.tier,args.count,delta,flush=True)
        assert final['n']==original['n']+args.count
        assert not final['warning']
        buttons=page.locator('[data-testid^="btn-crate-equip-"]')
        log['receipt']=tid('crate-pull-results').inner_text()
        log['actionsShown']=buttons.count()
        if args.baseline:
            assert buttons.count()>=args.count
            assert final['gems']==original['gems'] and final['gear']==original['gear']
            buttons.first.tap() if not args.desktop else buttons.first.click()
            log['message']=page.evaluate(API+'.getUI().message')
            print('Attempts',buttons.count(),log['message'],flush=True)
            snap('05-unavailable')
            assert log['message'] in ['gemNotFound','itemNotFound']
        else:
            summary=tid('crate-actual')
            assert summary.is_visible()
            gains=final['gems']-original['gems']+final['gear']-original['gear']
            assert buttons.count()==gains,(buttons.count(),gains)
            for k in ['coins','forgingStones','washSolvent','manuals']:
                val=delta[k]
                if val>0:
                    chip=tid('crate-net-'+k)
                    assert int(chip.get_attribute('data-amount'))==val
            paid=[k for k in ['keys','diamonds'] if delta[k]<0]
            assert len(paid)==1
            assert int(summary.get_attribute('data-spent'))==-delta[paid[0]]
            assert summary.get_attribute('data-currency')==paid[0]
            assert not any(log['checks'].values()),log['checks']
            if tid('crate-processed').count():
                if not tid('crate-processed').evaluate('e=>e.parentNode.open'):
                    press('crate-processed')
                tid('crate-processed').evaluate("e=>e.scrollIntoView({block:'start'})")
                page.wait_for_timeout(700)
                snap('05-details')
                gone=page.locator('.ff-crate-processed')
                assert gone.locator('button').count()==0
                assert gone.locator('.ff-crate-label').count()>=1
            if args.swap:
                def replay(kind,dialog,cancel,ok,field,name):
                    button=page.locator('[data-testid^="btn-crate-equip-'+kind+'-"]').first
                    key=button.get_attribute('data-testid')
                    press(key)
                    tid(dialog).wait_for()
                    snap('06-'+name)
                    assert data_now()==final
                    press(cancel)
                    assert data_now()==final
                    press(key)
                    press(ok)
                    assert data_now()[field]!=final[field]
                    assert data_now()['money']==final['money']
                replay('gear','set-break','btn-keep-tier','btn-break-tier','selected','part')
                press('btn-fit-undo')
                assert data_now()==final
                replay('gem','socket-review','socket-keep','socket-approve','sockets','gem')
                press('btn-screen-gems')
                press('btn-gem-undo')
                assert data_now()==final
                snap('07-restored')
            assert not any(log['checks'].values()),log['checks']
        page.reload()
        page.wait_for_function("getRenderStats()?.ready")
        assert data_now()==final
        assert not errors
        print('Reload passed',flush=True)
    except Exception as e:
        print('Stopped',log['actions'],str(e)[:290],errors,flush=True)
        snap('failure')
        raise
    finally:
        (out/'report.json').write_text(json.dumps(log,ensure_ascii=False,indent=2))
        page.context.close()
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--fixture',type=Path)
    parser.add_argument('--starter',choices=['new','full','stored','capped'])
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--lang',choices=['en','zh'],default='zh')
    parser.add_argument('--tier',choices=['radiant','ordinary'],default='radiant')
    parser.add_argument('--count',choices=[1,10],type=int,default=10)
    parser.add_argument('--renderer',choices=['webgl2','canvas2d'],default='canvas2d')
    parser.add_argument('--width',type=int,default=375)
    parser.add_argument('--height',type=int,default=812)
    parser.add_argument('--tidy',choices=['gear','gems'])
    for k in ['risk','baseline','desktop','insufficient','swap']:
        parser.add_argument('--'+k,action='store_true')
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--disable-background-networking','--enable-unsafe-swiftshader'])
        run(b,parser.parse_args())
        b.close()
