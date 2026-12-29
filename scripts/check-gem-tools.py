"""Exercise only local UI controls against synthetic progression inventories.

Use the exports from scripts/doctrines-inventory.mjs or a synthetic late
career. This opens a new offline Chromium context and never reads user data.
"""
import argparse
import copy
import json
import os
from pathlib import Path
import runpy
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
game=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
API=game['API']

def check(b,a):
    data=game['synthetic'](300,a.lang,a.renderer,a.fixture)
    p=data['fencefall.v1.profile']
    p['settings']['reducedMotion']=True
    pinned=set()
    if a.pin:
        assert a.case in ['capped','mixed']
        pinned={g['id'] for g in p['gems']['bag'] if g['affixId']=='crit_rate'}
        p['blueprints']['gemTarget']=dict(affixId='crit_rate',minRarity='common',count=min(1024,len(pinned)+1))
    if a.case=='legacy':
        pages=p['gems']['pages']
        for i in range(3,8):
            extra=copy.deepcopy(pages[(i-1)%3])
            extra['id']='page_'+str(i+1)
            pages.append(extra)
        p['gems']['activePageIndex']=7
    out=a.out
    out.mkdir(parents=True,exist_ok=True)
    page,errors=game['context'](b,a.dist,not a.desktop,a.lang,a.renderer,data,a.width,a.height,a.static)
    page.set_default_timeout(20000)
    tid=page.get_by_test_id
    actions=[]
    samples={}
    def click(key):
        loc=tid(key)
        (loc.click if a.desktop else loc.tap)()
        actions.append(key)
    def close_notice():
        if tid('btn-toast-close').is_visible():click('btn-toast-close')
    def snapshot(name):
        page.wait_for_timeout(150)
        page.screenshot(path=out/(name+'.png'))
        issues=page.evaluate("""()=>{
          const pop=document.querySelector('dialog[open]');
          const root=pop||document.querySelector('[data-testid=meta-gems]');
          const outOfView=[...root.querySelectorAll('.gp-bucket-card,.gp-socket,.gp-head-card,.gp-cat-pill')]
            .filter(e=>e.clientWidth && (e.getBoundingClientRect().right>innerWidth+.5||e.getBoundingClientRect().left<-.5))
            .map(e=>[e.dataset.testid||e.className,'outside']);
          const query=pop?'button,.ff-dialog-scroll,.ff-gem-swap,.ff-fit-total,.ff-gem-row,.ff-recycle-row,.ff-fit-stat':
             '.gp-bucket-card,.gp-socket-grid,.gp-bag-toolbar,.gp-cat-pills,.gp-head-card,.gp-preset-btn,.ff-bag-page,.gp-page-actions,.gp-cat-pill';
          return [...(root?.querySelectorAll(query)||[])].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+3)
            .map(e=>[e.dataset.testid||e.className,e.scrollWidth-e.clientWidth]).concat(outOfView);
        }""")
        if issues:print('overflow',name,issues,flush=True)
        samples.setdefault('overflow',{})[name]=issues
    def current():
        return page.evaluate("""()=>{
          const a=window.__FENCEFALL_API__,p=a.getProfile();
          const g=p.gems, ids=g.bag.map(item=>item.id);
          const all=g.pages.map(page=>page.sockets);
          const keep=new Set([...all.flatMap(pg=>Object.values(pg).flat()).filter(Boolean),
            ...Object.values(g.sockets||{}).flat().filter(Boolean),
            ...g.bag.filter(x=>x.locked||x.pendingWash).map(x=>x.id)]);
          return {page:g.activePageIndex,route:p.doctrines.active,inventory:g.bag.length,parts:p.gear.bag.length,
            rng:p.metaRng,balance:p.currencies.coins,pages:all,ids,keep:[...keep],
            unique:new Set(ids).size,stage:p.campaign.selectedStage,latest:g.nextGemId};
        }""")
    def summary(v):
        return {key:val for key,val in v.items() if key not in ['keep','ids','pages']}
    def reload():
        page.reload()
        page.wait_for_function("window.getRenderStats?.().ready===true")
    def read_metric(key,name):
        return int(tid(key).get_attribute('data-'+name))
    def verify_synth(before,apply=True):
        click('btn-auto-synth-gems')
        tid('gem-synthesis').wait_for()
        snapshot('30-cascade')
        assert current()==before
        count=lambda:read_metric('synth-summary','consumed')
        admitted=count()
        assert admitted>0
        if a.pin:
            assert tid('btn-synth-goal').get_attribute('aria-pressed')=='true'
            click('btn-synth-goal')
            loss=read_metric('synth-goal-loss','used')
            assert 0<loss<len(pinned)
            snapshot('35-tracked-spend')
            click('btn-synth-goal')
            assert count()==admitted and tid('synth-goal-loss').count()==0
            samples['goalSynth']=dict(reserved=len(pinned),avoided=loss)
        tid('synth-scope').select_option('mark')
        assert count()<=admitted
        tid('synth-scope').select_option('all')
        assert count()==admitted
        click('btn-synth-protect')
        assert tid('btn-synth-protect').get_attribute('aria-pressed')=='false'
        click('btn-synth-protect')
        assert count()==admitted
        tid('synth-materials').locator('summary').click()
        keeper=page.locator('dialog [data-testid^="synth-keep-"]').first
        keeper.scroll_into_view_if_needed()
        snapshot('31-materials')
        click(keeper.get_attribute('data-testid'))
        assert tid('btn-synth-unpin').is_visible()
        assert current()==before
        click('btn-synth-unpin')
        click('btn-synth-cancel')
        assert current()==before
        if not apply:return
        click('btn-auto-synth-gems')
        consumed=count()
        kept=read_metric('synth-summary','kept')
        click('btn-synth-apply')
        tid('synth-result').wait_for()
        after=current()
        assert before['inventory']-after['inventory']==consumed-kept
        if a.pin:assert pinned<=set(after['ids'])
        assert len(set(before['ids'])-set(after['ids']))==consumed
        assert len(set(after['ids'])-set(before['ids']))==kept
        assert after['unique']==after['inventory']
        assert set(before['keep'])<=set(after['ids'])
        assert before['pages']==after['pages'] and before['balance']==after['balance']
        assert before['rng']!=after['rng']
        snapshot('32-yield')
        click('btn-synth-done')
        samples['synth']=dict(consumed=consumed,kept=kept,after=summary(after))
        return after
    try:
        if a.case=='swap':
            click('btn-tactics')
            click('route-breach')
            tid('link-page').select_option('0')
            click('btn-tactics-apply')
            assert current()['route']=='breach'
            close_notice()
        click('btn-screen-gems')
        tid('gem-page-board').wait_for()
        before=current()
        assert before['inventory']==len(p['gems']['bag'])
        samples['before']=summary(before)
        snapshot('01-board')
        if a.case in ['swap','volley']:
            if a.case=='swap':
                assert before['page']==0
                assert tid('btn-gem-capped').is_visible()
                click('btn-gem-capped')
                assert tid('gem-page-stats').is_visible()
                snapshot('02-caps')
                click('btn-close-modal-gem-stats')
            click('btn-gem-autofill')
            tid('gem-fit').wait_for()
            assert current()==before
            if a.case=='swap':
                assert tid('gem-unused').is_visible()
                assert '2 → 0' in tid('gem-unused').inner_text()
            else:
                assert tid('gem-volley-tip').is_visible()
            snapshot('03-fit')
            click('gem-fit-fill')
            assert current()==before
            snapshot('04-empty')
            click('gem-fit-all')
            click('btn-gem-fit-cancel')
            assert current()==before
            click('btn-gem-autofill')
            moves=page.locator('[data-testid="gem-proposals"] [data-socket]').count()
            assert moves
            if a.case=='volley':assert moves==1
            click('btn-gem-fit-apply')
            after=current()
            assert before['pages'][after['page']]!=after['pages'][after['page']]
            assert all(old==after['pages'][i] for i,old in enumerate(before['pages']) if i!=after['page'])
            assert before['ids']==after['ids'] and before['rng']==after['rng']
            close_notice()
            snapshot('05-applied')
            click('btn-gem-undo')
            close_notice()
            assert current()==before
            click('btn-gem-autofill')
            click('btn-gem-fit-apply')
            close_notice()
            assert current()==after
            samples['fit']=dict(moves=moves,after=summary(after))
            if a.case=='swap':
                synthesized=verify_synth(after)
                click('btn-gem-undo')
                close_notice()
                final=current()
                assert final['ids']==synthesized['ids'] and final['pages']==before['pages']
                assert set(before['keep'])<=set(final['ids'])
                reload()
                assert current()==final
            else:
                click('btn-screen-menu')
                click('btn-start')
                page.wait_for_function(API+".getUI().screen==='battle'")
                stats=page.evaluate(API+'.getState().metaStats')
                assert stats['gunVolleyBonus']==1
                samples['battle']=dict(volley=stats['gunVolleyBonus'],gun=stats['gunDmgPct'])
        elif a.case=='legacy':
            assert len(before['pages'])==8 and before['page']==7
            assert tid('btn-gem-page-7').get_attribute('aria-selected')=='true'
            for i in [1,4,6,0,7]:
                click('btn-gem-page-'+str(i))
                actual=current()
                assert actual['page']==i and actual['pages']==before['pages']
                expected=sum(bool(x) for bucket in actual['pages'][i].values() for x in bucket)
                assert str(expected)+'/18' in tid('gem-page-count').inner_text()
            snapshot('40-extended')
            reload()
            assert current()['page']==7
        else:
            if a.case=='mixed':
                cap=tid('gem-capacity')
                cap.scroll_into_view_if_needed()
                snapshot('10-bag')
                assert tid('gem-bag-grid').locator(':scope>button').count()==24
                first=tid('gem-bag-grid').locator('button').first.get_attribute('data-testid')
                click('gem-bag-top-next')
                assert tid('gem-bag-grid').locator('button').first.get_attribute('data-testid')!=first
                menu=tid('gem-bag-top-select')
                options=menu.locator('option').count()
                assert options>1
                menu.select_option(str(options-1))
                assert not tid('gem-bag-top-next').is_enabled()
                tid('gem-effect-filter').select_option('pending')
                assert page.locator('.m-gem-tile.is-washing').count()>0
                snapshot('11-pending')
                tid('gem-effect-filter').select_option('all')
                assert current()==before
                click('btn-auto-synth-gems')
                click('btn-synth-cancel')
            click('btn-recycle-gems')
            tid('gem-recycle').wait_for()
            assert read_metric('recycle-count','count')==0
            assert tid('btn-recycle-review').is_disabled()
            if a.pin:
                assert tid('btn-recycle-goal').get_attribute('aria-pressed')=='true'
                if a.case=='capped':assert not tid('recycle-pick-1').count()
                snapshot('17-tracked')
                click('btn-recycle-goal')
                click('recycle-pick-all')
                click('btn-recycle-review')
                loss=read_metric('recycle-goal-loss','used')
                assert loss>0
                if a.case=='capped':assert loss==1019
                snapshot('18-tracked-review')
                click('btn-recycle-back')
                click('btn-recycle-goal')
                assert read_metric('recycle-count','count')==0
                if a.case=='capped':click('btn-recycle-goal')
                samples['goalRecycle']=dict(reserved=len(pinned),previewLoss=loss)
            click('recycle-pick-10')
            assert read_metric('recycle-count','count')==10
            plus=page.locator('dialog [data-testid^="recycle-more-"]:enabled').first
            click(plus.get_attribute('data-testid'))
            assert read_metric('recycle-count','count')==11
            click('recycle-pick-all')
            selected=read_metric('recycle-count','count')
            if a.case=='capped':assert selected==1019
            snapshot('20-selection')
            click('btn-recycle-review')
            snapshot('21-check')
            assert current()==before
            if a.case=='capped':
                assert tid('btn-recycle-apply').is_disabled()
                click('btn-recycle-loss')
                assert tid('btn-recycle-apply').is_enabled()
                click('btn-recycle-loss')
            click('btn-recycle-back')
            click('recycle-pick-1')
            assert read_metric('recycle-count','count')==1
            payout=read_metric('recycle-count','coins')
            click('btn-recycle-review')
            if a.case=='capped':
                assert tid('btn-recycle-apply').is_disabled()
                click('btn-recycle-loss')
            snapshot('22-one')
            click('btn-recycle-apply')
            close_notice()
            after=current()
            assert after['inventory']==before['inventory']-1
            if a.pin and a.case=='mixed':assert pinned<=set(after['ids'])
            if a.pin and a.case=='capped':assert len(pinned-set(after['ids']))==1
            assert after['balance']-before['balance']==payout
            assert set(before['keep'])<=set(after['ids'])
            assert after['rng']==before['rng'] and after['pages']==before['pages']
            samples['recycle']=dict(available=selected,count=1,coins=payout,after=summary(after))
            if a.case=='mixed':after=verify_synth(after)
            reload()
            assert current()==after
        assert not errors,errors
        print('actions',a.case,len(actions),samples.get('recycle',{}).get('count'),samples.get('synth',{}).get('kept'),flush=True)
    except Exception as ex:
        print('Stopped',actions[-8:],errors,str(ex)[:380],flush=True)
        page.screenshot(path=out/'failure.png')
        raise
    finally:
        (out/'report.json').write_text(json.dumps(dict(samples=samples,actions=actions,errors=errors),indent=2,ensure_ascii=False))
        page.context.close()
    assert not any(samples['overflow'].values()),samples['overflow']

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--dist',type=Path,default=ROOT/'dist')
    ap.add_argument('--fixture',type=Path,required=True)
    ap.add_argument('--out',type=Path,default=ROOT/'artifacts/gems')
    ap.add_argument('--case',choices=['mixed','capped','swap','volley','legacy'],required=True)
    ap.add_argument('--width',type=int)
    ap.add_argument('--height',type=int)
    ap.add_argument('--lang',choices=['zh','en'],default='zh')
    ap.add_argument('--desktop',action='store_true')
    ap.add_argument('--pin',action='store_true')
    ap.add_argument('--static',action='store_true')
    ap.add_argument('--renderer',choices=['canvas2d','webgl2'],default='canvas2d')
    a=ap.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                             args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        check(b,a)
        b.close()
