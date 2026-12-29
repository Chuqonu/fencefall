"""Offline patrol, sweep and chest interactions. Input from doctrines-inventory.mjs only."""
from pathlib import Path
import os
import runpy
import json
import argparse
import time
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
game=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
KEY='fencefall.v1.profile'
API=game['API']

def check(b,a):
    fixture=game['synthetic'](210,a.lang,a.renderer,a.fixture)
    p=fixture[KEY]
    p['settings']['reducedMotion']=True
    full=len(p['gems']['bag'])==1024
    p['patrol']['lastClaimMs']=int(time.time()*1000)-int(a.hours*3600000)
    p['patrol'].pop('carry',None)
    p['patrol']['lastSweepDay']='2020-01-01'
    p['patrol']['sweepsToday']=0
    out=a.out
    out.mkdir(exist_ok=True,parents=True)
    page,errors=game['context'](b,a.dist,not a.desktop,a.lang,a.renderer,fixture,a.width,a.height,a.static)
    page.set_default_timeout(14500)
    tid=page.get_by_test_id
    events=[]
    samples=[]
    overflow={}
    def tap(locator):
        (locator.click if a.desktop else locator.tap)()
    def click(key):
        tap(tid(key))
        events.append(key)
    def snap(name):
        page.wait_for_timeout(160)
        page.screenshot(path=out/(name+'.png'))
        bad=page.evaluate("""()=>[...document.querySelectorAll(
           '.m-patrol-card,.ff-supply-lines,.ff-supply-lines span,.ff-supply-card,.ff-supply-drops .btn,'+
           '.ff-patrol-drops > div,.ff-patrol-pending,.m-patrol-card button,dialog[open] .btn'
        )].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2)
          .map(e=>[e.className||e.dataset.testid||e.tagName,e.clientWidth,e.scrollWidth])""")
        overflow[name]=bad
        if bad: print(name,'overflow',bad,flush=True)
    def state():
        return page.evaluate("""()=>{
          const p=window.__FENCEFALL_API__.getProfile();
          return {wallet:p.currencies,parts:p.gear.bag.length,gems:p.gems.bag.length,random:p.metaRng,
            lv:p.commander.level,xp:p.commander.exp,patrol:p.patrol,
            equipped:Object.values(p.gear.equipped||{}),sockets:p.gems.pages.map(g=>g.sockets),
            chests:Object.keys(p.campaign.claimedChapterChests)};
        }""")
    def reload():
        page.reload()
        page.wait_for_function("window.getRenderStats?.().ready===true")
    def check_receipt(before):
        tid('supply-receipt').wait_for()
        now=state()
        entries=tid('supply-receipt').evaluate("""e=>Object.fromEntries([...e.querySelectorAll('[data-reward]')]
            .map(el=>[el.dataset.reward,Number(el.dataset.amount)]))""")
        assert before['random']!=now['random']
        for name,n in before['wallet'].items():
            assert now['wallet'][name]-n==entries.get(name,0),(name,now['wallet'][name]-n,entries)
        assert before['sockets']==now['sockets'] and before['equipped']==now['equipped']
        assert now['gems']-before['gems']==entries.get('gemsAdded',0)
        assert now['parts']-before['parts']==entries.get('gearAdded',0)
        if before['lv']==now['lv']: assert now['xp']-before['xp']==entries.get('exp',0)
        samples.append(dict(entries=entries,text=tid('supply-receipt').inner_text()))
        if full:assert tid('supply-converted').is_visible()
        return now
    def claim(key):
        before=state()
        click(key)
        if full:
            assert tid('supply-space').is_visible()
            assert before==state()
            click('btn-space-accept')
        return check_receipt(before)
    def inspect(gem):
        tap(page.locator('.ff-supply-drops summary'))
        if not gem:
            row=page.locator('[data-testid^="supply-view-gear_"]').first
        else:
            row=page.locator('[data-testid^="supply-view-gem_"]').first
        row.scroll_into_view_if_needed()
        snap('gems' if gem else 'parts')
        before=state()
        click(row.get_attribute('data-testid'))
        tid('gem-detail-modal' if gem else 'slot-workbench').wait_for()
        assert before==state()
        snap('gem-view' if gem else 'part-view')
        click('btn-screen-menu') if not page.locator('.m-detail-modal.is-modal-open').count() else reload()
    try:
        click('btn-quick-patrol')
        snap('01-patrol')
        before=state()
        for key,cycle in [('gem',180),('gear',240)]:
            row=page.locator('[data-drop='+key+']')
            minutes=int(a.hours*60)
            assert int(row.get_attribute('data-count'))==minutes//cycle
            assert int(row.get_attribute('data-minutes'))==minutes%cycle
        if full:
            click('btn-claim-patrol')
            if before['wallet']['coins']==10**15:assert tid('supply-wallet-full').is_visible()
            snap('02-risk')
            click('supply-space-close')
            assert before==state()
            click('btn-claim-patrol')
            click('btn-space-tidy')
            tid('gem-page-board').wait_for()
            assert before==state()
            click('btn-screen-menu')
            click('btn-quick-patrol')
        current=claim('btn-claim-patrol')
        if a.hours%3:assert current['patrol']['carry']['cycleMs']>=a.hours*3600000
        snap('03-earned')
        tap(tid('patrol-details').locator('summary'))
        for key,cycle in [('gem',180),('gear',240)]:
            row=page.locator('[data-drop='+key+']')
            assert int(row.get_attribute('data-count'))==0
            assert int(row.get_attribute('data-minutes'))==int(a.hours*60)%cycle
        snap('03b-retained')
        tap(tid('patrol-details').locator('summary'))
        if not full:
            inspect(True)
            assert state()==current
            click('btn-quick-patrol')
        for i in range(3):
            old=current
            current=claim('btn-quick-sweep')
            assert current['patrol']['sweepsToday']==i+1
            assert old['patrol']['lastClaimMs']==current['patrol']['lastClaimMs']
            assert old['patrol'].get('carry')==current['patrol'].get('carry')
        assert tid('btn-quick-sweep').is_disabled()
        snap('04-sweep')
        if not full:inspect(False)
        else:reload()
        assert state()==current
        click('btn-quick-patrol')
        assert tid('btn-quick-sweep').is_disabled()
        click('btn-close-modal-patrol')
        if a.chest:
            click('btn-quick-chests')
            key='btn-star-chest-'+str((p['campaign']['selectedStage']-1)//10)+'-30'
            current=claim(key)
            assert tid(key).is_disabled()
            snap('05-chest')
            reload()
            click('btn-quick-chests')
            assert tid(key).is_disabled()
            assert state()==current
        print('Verified pay and persistence',len(samples),'receipts and',len(events),'actions',flush=True)
        assert not errors,errors
        assert not any(overflow.values()),overflow
    except Exception as ex:
        print('Failed',events[-4:],str(ex)[:280],errors,flush=True)
        page.screenshot(path=out/'failure.png')
        raise
    finally:
        (out/'report.json').write_text(json.dumps(dict(events=events,samples=samples,overflow=overflow,errors=errors),
                                                    ensure_ascii=False,indent=2))
        page.context.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--dist',type=Path,default=ROOT/'dist')
    ap.add_argument('--fixture',type=Path,required=True)
    ap.add_argument('--lang',choices=['zh','en'],default='zh')
    ap.add_argument('--renderer',choices=['webgl2','canvas2d'],default='canvas2d')
    ap.add_argument('--hours',type=float,default=12)
    ap.add_argument('--width',type=int)
    ap.add_argument('--height',type=int)
    ap.add_argument('--desktop',action='store_true')
    ap.add_argument('--static',action='store_true')
    ap.add_argument('--chest',action='store_true')
    a=ap.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        check(b,a)
        b.close()
