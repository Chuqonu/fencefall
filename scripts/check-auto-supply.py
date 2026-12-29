"""Real-time, offline elite drops. Confirm the existing reveal, resume it,
review later automatic loot, and switch the preference back off in combat.
"""
import argparse
import json
import os
from pathlib import Path
import runpy
import time
from playwright.sync_api import sync_playwright, TimeoutError as UiTimeout
ROOT=Path(__file__).resolve().parents[1]
game=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
API=game['API']
def check(b,a):
    data=game['synthetic'](a.stage,a.lang,a.renderer,a.fixture)
    if data:data['fencefall.v1.profile']['settings']['reducedMotion']=True
    page,errors=game['context'](b,a.dist,not a.desktop,a.lang,a.renderer,data,a.width,a.height,a.static)
    tid=page.get_by_test_id
    page.set_default_timeout(13000)
    out=a.out
    out.mkdir(exist_ok=True,parents=True)
    actions=[]
    receipts=[]
    overflows={}
    result=None
    def click(name,timeout=8500):
        button=tid(name)
        if timeout>1000:button.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
        (button.click if a.desktop else button.tap)(timeout=timeout)
        actions.append(name)
    def snap(name):
        page.screenshot(path=out/(name+'.png'))
        problems=page.evaluate("""()=>{
          const q=['.ff-auto-next','.ff-roulette-claim-btn','.ff-roulette-modal','.ff-pause-card','.ff-auto-report','.ff-auto-notice'];
          const check=[...document.querySelectorAll(q.join(','))].filter(e=>e.clientWidth);
          const bad=check.filter(e=>e.scrollWidth>e.clientWidth+3 ||
            e.getBoundingClientRect().right>innerWidth+3||e.getBoundingClientRect().left< -3)
            .map(e=>[e.className,e.scrollWidth,e.clientWidth]);
          for(const e of check.filter(x=>x.classList.contains('ff-roulette-claim-btn'))) {
            const rect=e.getBoundingClientRect();
            if(rect.bottom>innerHeight+2||rect.top<0||rect.height<44)bad.push(['claim',rect.top,rect.bottom,rect.height]);
          }
          const pop=document.querySelector('.ff-auto-notice:not([hidden])');
          if(pop){
            const r=pop.getBoundingClientRect();
            for(const other of document.querySelectorAll('.is-thumb-speed,.overdrive-btn,.ff-map-surface,.skill-bar,.hud-row-main')) {
              const t=other.getBoundingClientRect();
              if(t.width&&t.height&&r.right>t.left&&r.left<t.right&&r.bottom>t.top&&r.top<t.bottom)bad.push(['overlap',other.className]);
            }
          }
          return bad;
        }""")
        if problems:print('Overflow',name,problems,flush=True)
        overflows[name]=problems
    def sample():
        return page.evaluate("""()=>{
          const a=window.__FENCEFALL_API__,p=a.getProfile(),r=a.getState();
          return {screen:a.getUI().screen,phase:r?.phase,warning:a.getUI().saveIssue,auto:p.settings.autoSupply||false,
            time:r?.time,id:r?.runId,saved:r?.systems?.supplyRecap??null,roll:r?.eliteRoulette?.awardedCards??null,
            upgrades:r?.upgrades,rng:r?.rng,wave:r?.wave?.current,paused:r?.paused,seed:r?.seed};
        }""")
    def reload():
        page.reload()
        page.wait_for_function('getRenderStats().ready===true')
        click('btn-continue')
        assert sample()['screen']=='battle'
    def assert_equal(before,after):
        assert all(before[k]==after[k] for k in ('auto','id','time','saved','roll','upgrades','rng','phase','wave')), (before,after)
        assert not after['warning']
    try:
        first=a.stage==1
        click('btn-topbar-settings')
        if first:
            assert not tid('settings-btn-supply').count()
        else:
            assert tid('settings-btn-supply').get_attribute('aria-pressed')=='false'
            click('settings-btn-supply')
            assert sample()['auto']
            snap('00-enabled')
            click('settings-btn-supply')
            assert not sample()['auto']
        click('btn-screen-menu')
        click('btn-start')
        page.wait_for_function(API+".getUI().screen==='battle'")
        started=time.monotonic()
        manually=0
        auto=0
        paused=False
        posted=False
        while time.monotonic()-started<360:
            page.wait_for_timeout(90)
            s=game['state'](page)
            if s['screen']=='results':
                result=sample()
                print('Battle',result['seed'],result['phase'],manually,auto,flush=True)
                assert not result['warning']
                if not first:
                    assert auto>=1 and manually>=1 and paused and posted
                    info=tid('meta-results').get_by_test_id('supply-report')
                    info.locator('summary').click()
                    info.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
                    snap('09-loot')
                    assert result['saved']['boxes']==auto
                    page.reload()
                    page.wait_for_function('getRenderStats().ready===true')
                    assert sample()['auto']==a.keep
                break
            if s['phase'] in ['victory','defeat']:continue
            if s['roulette']:
                manually+=1
                if first:
                    assert not tid('btn-supply-next').count()
                    if manually==1:snap('01-first')
                elif manually==1:
                    before=sample()
                    assert before['roll'] and not before['auto']
                    snap('01-off')
                    click('btn-supply-next')
                    page.wait_for_function(API+'.getProfile().settings.autoSupply===true')
                    before['auto']=True
                    assert_equal(before,sample())
                    snap('02-on')
                    reload()
                    assert_equal(before,sample())
                    assert sample()['paused']
                    snap('03-reloaded')
                    click('btn-claim-roulette')
                    tid('btn-pause-resume').wait_for()
                    assert not sample()['roll'] and sample()['paused']
                    assert tid('btn-pause-supply').get_attribute('aria-pressed')=='true'
                    click('btn-pause-resume')
                    print('Manual',before['roll'],before['seed'],flush=True)
                    continue
                else:
                    assert not sample()['auto']
                click('btn-claim-roulette')
                continue
            if s['cards']:
                i=game['choose'](s['cards'],'breach')
                if a.desktop:page.keyboard.press(str(i+1))
                else:click('draft-choice-'+str(i))
                continue
            if s['paused']:
                click('btn-pause-resume')
                continue
            if s['phase']!='playing':continue
            live=sample()
            if live['saved'] and live['saved']['boxes']>auto:
                auto=live['saved']['boxes']
                receipts.append(live)
                print('Auto',auto,live['saved']['cards'],live['wave'],flush=True)
                if not posted and tid('hud-auto-drop').is_visible():
                    snap('04-live')
                    posted=True
            if not paused and auto and posted and tid('btn-pause').is_enabled():
                try:
                    if a.desktop:
                        page.keyboard.press('KeyP')
                        actions.append('KeyP')
                    else:click('btn-pause',680)
                except UiTimeout:continue
                if not sample()['paused']:continue
                paused=True
                before=sample()
                box=tid('pause-modal').get_by_test_id('supply-report')
                box.locator('summary').click()
                box.scroll_into_view_if_needed()
                snap('05-pause')
                click('btn-pause-supply')
                assert not sample()['auto']
                if a.keep:click('btn-pause-supply')
                before['auto']=a.keep
                assert_equal(before,sample())
                reload()
                assert_equal(before,sample())
                snap('06-auto-restored')
                click('btn-pause-resume')
                continue
            try:
                if s['speed']<3 and not s['entry']:
                    if a.desktop:page.keyboard.press('3')
                    else:click('btn-speed-cycle',700)
                elif s['overdrive']>=100 and tid('btn-overdrive').is_enabled():
                    if a.desktop:page.keyboard.press('e')
                    else:click('btn-overdrive',680)
            except UiTimeout:continue
        assert result and manually>=1
        assert not errors and not any(overflows.values()),(errors,overflows)
        print('Complete',a.stage,manually,auto,len(actions),flush=True)
    except Exception as e:
        print('Stopped',actions[-7:],str(e)[:195],errors,flush=True)
        page.screenshot(path=out/'failure.png')
        raise
    finally:
        (out/'report.json').write_text(json.dumps(dict(result=result,errors=errors,actions=actions,autos=receipts,overflow=overflows),
                                                          ensure_ascii=False,indent=2))
        page.context.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--stage',type=int,default=40)
    ap.add_argument('--fixture')
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--dist',type=Path,default=ROOT/'dist')
    ap.add_argument('--lang',choices=['en','zh'],default='zh')
    ap.add_argument('--width',type=int)
    ap.add_argument('--height',type=int)
    ap.add_argument('--renderer',choices=['canvas2d','webgl2'],default='canvas2d')
    ap.add_argument('--desktop',action='store_true')
    ap.add_argument('--keep',action='store_true')
    ap.add_argument('--static',action='store_true')
    a=ap.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                             args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        check(b,a)
        b.close()
