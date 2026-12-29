"""Pin an affix, follow real chapter medal instructions and inspect the payout.
Use synthetic exported profiles from scripts/doctrines-sources.mjs; no remote data.
"""
import argparse
import json
import os
import runpy
import time
from pathlib import Path
from playwright.sync_api import sync_playwright, TimeoutError as UiTimeout

ROOT=Path(__file__).resolve().parents[1]
game=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
journey=runpy.run_path(str(ROOT/'scripts/journey.py'))
API=game['API']

def check(b,a):
    sample=json.loads(a.resume.read_text()) if a.resume else game['synthetic'](200,a.lang,a.renderer,a.fixture)
    p=sample['fencefall.v1.profile']
    if not a.resume:p['settings']['reducedMotion']=True
    out=a.out
    out.mkdir(exist_ok=True,parents=True)
    page,errors=game['context'](b,a.dist,not a.desktop,a.lang,a.renderer,sample,a.width,a.height,a.static)
    page.set_default_timeout(13000)
    tid=page.get_by_test_id
    actions=[]
    played=[]
    overflows={}
    def click(key,timeout=9500):
        el=tid(key)
        tap=el.click if a.desktop else el.tap
        try:tap(timeout=timeout)
        except UiTimeout:
            if timeout<2000:raise
            el.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
            tap(timeout=3200)
        actions.append(key)
    def snap(name):
        page.wait_for_timeout(180)
        page.screenshot(path=out/(name+'.png'))
        bad=page.evaluate("""()=>[...document.querySelectorAll('dialog[open],dialog[open] button,.ff-dialog-scroll,.ff-source-route,.ff-source-picker,.ff-source-path,.ff-gem-goal')]
          .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+3)
          .map(e=>[e.dataset.testid||e.className,e.scrollWidth-e.clientWidth])""")
        if bad:print('overflow',name,bad)
        overflows[name]=bad
    def data():
        return page.evaluate("""()=>{
          const a=window.__FENCEFALL_API__,p=a.getProfile(),g=p.blueprints.gemTarget;
          return {screen:a.getUI().screen,stage:p.campaign.selectedStage,route:p.doctrines.active,
            page:p.gems.activePageIndex,target:g||null,inventory:p.gems.bag.length,rng:p.metaRng,
            matches:g?p.gems.bag.filter(t=>t.affixId===g.affixId&&t.rarity==='supreme').map(t=>t.id):[],
            levels:p.campaign.highestCleared,medals:p.doctrines.routes.breach.stages,currencies:p.currencies,
            warning:a.getUI().saveIssue};
        }""")
    def record(name):
        d=data()
        assert not d['warning'],d
        slots=page.evaluate("()=>Object.fromEntries(['fencefall.v1.profile','fencefall.v1.run'].filter(n=>localStorage.getItem(n)).map(n=>[n,JSON.parse(localStorage.getItem(n))]))")
        (out/(name+'.json')).write_text(json.dumps(slots,ensure_ascii=False))
        return d
    def select(affix):
        tid('source-affix').select_option(affix)
        tid('source-grade').select_option('supreme')
        tid('source-summary').wait_for()
    def dismiss():
        if tid('btn-toast-close').is_visible():click('btn-toast-close')
    def reload():
        page.reload()
        page.wait_for_function('getRenderStats().ready===true')
    def inspect_prize(gem_id,return_to_campaign=False):
        initial=data()
        if return_to_campaign:
            click('btn-result-front')
            assert data()['screen']=='menu' and data()['stage']==initial['levels']+1
            snap('23-front')
            return
        click('btn-find-gem-result')
        assert tid('btn-source-item').get_attribute('data-gem')==gem_id
        snap('21-reward-guide')
        click('btn-source-item')
        tid('gem-detail-modal').wait_for()
        assert tid('btn-lock-gem-'+gem_id).count()==1
        after=data()
        assert after['screen']=='gems'
        assert all(initial[k]==after[k] for k in initial if k!='screen')
        snap('22-item')
        click('btn-close-modal-gem')
    def fight(stage,trial=False):
        start=time.monotonic()
        click('btn-trial-start' if trial else 'btn-start')
        page.wait_for_function(API+".getUI().screen==='battle'")
        picks=[]
        set_target=stage!=155
        used=set()
        failures=0
        while time.monotonic()-start<340:
            page.wait_for_timeout(120)
            s=page.evaluate(journey['BATTLE'])
            assert s['stage']==stage,(stage,s)
            if s['screen']=='results':
                result=page.evaluate(journey['REPORT'])
                result.update(elapsed=round(time.monotonic()-start,3),choices=picks,
                              trial=page.evaluate(API+'.getState().settlement?.trial??null'))
                return result
            if s['phase'] in ('victory','defeat'):continue
            if s['roulette'] or s['options']:failures=0
            if s['roulette']:
                click('btn-claim-roulette')
                continue
            if s['options']:
                opts=s['options']
                equipped=page.evaluate(API+'.getState().upgrades')
                order=[i for i,c in enumerate(opts) if c['id'].startswith('gun_') and not equipped.get(c['id'])]
                pick=order[0] if order else game['choose'](opts,'breach')
                picks.append(opts[pick]['id'])
                click('draft-choice-'+str(pick))
                continue
            if s['paused']:click('btn-pause-resume');continue
            try:
                if not set_target:
                    if not tid('target-mode-priority').is_visible():click('hud-skill-slot-0',950)
                    click('target-mode-priority',950)
                    set_target=page.evaluate(API+".getState().hero.targeting==='priority'")
                    if tid('unit-close').is_visible():click('unit-close',950)
                    continue
                if s['speed']<3 and not s['entry']:click('btn-speed-cycle',950)
                elif s['od']>=100 and tid('btn-overdrive').is_enabled():
                    if stage not in [154,160] or (s['wave']%5==0 and s['wave'] not in used):
                        click('btn-overdrive',950)
                        used.add(s['wave'])
                failures=0
            except UiTimeout:
                # A draft or supply drop legitimately disables the button
                # between reading the HUD and touching the battlefield.
                latest=page.evaluate(journey['BATTLE'])
                if latest.get('phase')!='playing' or latest.get('roulette') or latest.get('options'):
                    failures=0
                    continue
                failures+=1
                if failures>5:raise
        raise AssertionError('Did not finish S'+str(stage))
    try:
        if a.resume and (data()['target'] or {}).get('affixId')==a.affix:
            pinned=data()
            assert pinned['target']['affixId']==a.affix
            assert pinned['screen']=='menu'
            snap('04-resumed')
        else:
            click('btn-screen-gems')
            original=data()
            click('btn-find-gem-bag')
            select(a.affix)
            snap('01-sources')
            assert data()==original
            if a.workshop:
                button=tid('btn-source-refit')
                gem=button.get_attribute('data-gem')
                if a.workshop=='spare':assert gem=='gem_3'
                elif a.workshop=='last':assert gem=='gem_2'
                click('btn-source-refit')
                assert data()==original
                snap('02-review')
                assert tid('wash-copy-count').get_attribute('data-last')==('true' if a.workshop=='last' else 'false')
                click('btn-target-back')
                click('btn-target-back')
                assert data()==original
                click('btn-find-gem-bag')
                select(a.affix)
            click('btn-source-track')
            dismiss()
            pinned=data()
            assert pinned['target']['affixId']==a.affix
            assert pinned['target']['minRarity']=='supreme'
            assert all(pinned[k]==original[k] for k in ['currencies','medals','page','rng','route','stage','inventory'])
            snap('03-pinned')
            reload()
            assert data()['target']==pinned['target']
            tid('btn-find-gem-lobby').scroll_into_view_if_needed()
            snap('04-lobby')
        if a.trial:
            stage=210 if a.trial=='win' else 250
            route=None if a.trial=='win' else 'breach'
            click('btn-find-gem-lobby')
            if a.trial=='withMedal':
                page.locator('.ff-more-sources summary').click() if a.desktop else page.locator('.ff-more-sources summary').tap()
            is_trial=a.trial!='medalFirst'
            selector='[data-stage="'+str(stage)+'"][data-route="'+str(route or 'standard')+'"][data-trial="'+str(is_trial).lower()+'"]'
            step=page.locator('dialog[open] button'+selector)
            step.wait_for()
            step.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
            snap('06-trial-path')
            click(step.get_attribute('data-testid'))
            assert data()['route']==pinned['route'] and data()['page']==pinned['page']
            assert data()['stage']==stage and data()['screen']=='menu'
            if route!=pinned['route']:
                click('btn-tactics-apply' if route else 'btn-source-stop')
            assert data()['route']==route
            if is_trial:
                tid('trial-gem-pin').wait_for()
                tid('trial-gem-pin').scroll_into_view_if_needed()
            else:
                assert not tid('trial-brief').count()
                tid('btn-start').wait_for()
            snap('07-prize-ready')
            if a.fight:
                result=fight(stage,is_trial)
                played.append(result)
                snap('08-trial-result')
                after=record('latest')
                print('Resolved',stage,result['outcome'],result.get('trial'),result.get('doctrine'),flush=True)
                assert result['outcome']=='victory'
                if is_trial:
                    assert result['trial']['isNew'] and result['trial']['gemId'] in after['matches']
                    assert result['trial']['affixId']==a.affix and len(after['matches'])>=pinned['target']['count']
                    assert tid('btn-find-gem-result').get_attribute('class').endswith('is-met')
                    if a.trial=='afterMedal':
                        assert result['doctrine']['isNew'] is False and not result['doctrine']['gemId']
                        assert after['medals']==pinned['medals']
                        text=tid('debrief-tactics').inner_text()
                        assert ('已有勋章' if a.lang=='zh' else 'Already earned') in text,text
                    else:assert result['doctrine'] is None or result['doctrine']['isNew']
                    inspect_prize(result['trial']['gemId'],a.return_front)
                else:
                    assert not result['trial'] and result['doctrine']['isNew']
                    click('btn-find-gem-result')
                    tid('source-go-trial').wait_for()
                    assert int(tid('source-go-trial').get_attribute('data-stage'))==stage
                    click('source-go-trial')
                    tid('trial-gem-pin').wait_for()
                    snap('09-trial-open')
                reload()
                assert data()['matches']==after['matches']
            elif is_trial:click('trial-brief-close')
        elif a.fight:
            path=[152,153,154,155,151] if a.affix=='gun_pierce' else [156,157,158,159,160]
            for n,stage in enumerate(path):
                if a.resume and stage in pinned['medals']:continue
                for attempt in range(1,4):
                    where='lobby' if data()['screen']=='menu' else 'result'
                    click('btn-find-gem-'+where)
                    planned='source-go-plan' if n<len(path)-1 else 'source-go-now'
                    if tid('source-go-now').is_visible():planned='source-go-now'
                    actual=int(tid(planned).get_attribute('data-stage'))
                    assert actual==stage,(n,actual,stage)
                    snap(f'10-s{stage}-step{n+1}')
                    current=data()
                    click(planned)
                    ready=data()
                    assert ready['route']==current['route'] and ready['page']==current['page']
                    assert ready['stage']==stage and ready['screen']=='menu'
                    if ready['route']!='breach':
                        assert tid('tactics').get_attribute('data-route')=='breach'
                        snap('11-check-tactic')
                        click('btn-tactics-apply')
                    assert data()['route']=='breach'
                    print('Preparing S',stage,attempt,flush=True)
                    battle=fight(stage)
                    snap(f'12-s{stage}-a{attempt}')
                    after=record('latest')
                    played.append(battle)
                    print(stage,battle['outcome'],battle['stars'],str(battle.get('doctrine'))[:230],flush=True)
                    if stage in after['medals']:break
                else:raise AssertionError('Medal not obtained at '+str(stage))
            final=record('win')
            assert len(final['matches'])>=pinned['target']['count']
            prize=played[-1]['doctrine']
            assert prize['isNew'] and prize['affixId']==a.affix and prize['gemRarity']=='supreme'
            assert prize['chapterMedals']==(5 if a.affix=='gun_pierce' else 10)
            assert prize['gemId'] in final['matches']
            assert 'is-met' in tid('btn-find-gem-result').get_attribute('class')
            tid('btn-find-gem-result').scroll_into_view_if_needed()
            snap('20-earned')
            inspect_prize(prize['gemId'],a.return_front)
            reload()
            assert data()['matches']==final['matches']
        click('btn-find-gem-lobby')
        assert tid('source-affix').input_value()==a.affix
        click('btn-source-clear')
        assert data()['target'] is None
        reload()
        assert not tid('btn-find-gem-lobby').count()
        assert not errors and not any(overflows.values()),(errors,overflows)
        print('Done',a.affix,len(actions),len(played),flush=True)
    except Exception as ex:
        print('Stopped',actions[-7:],str(ex)[:210],errors,flush=True)
        page.screenshot(path=out/'failure.png')
        raise
    finally:
        (out/'report.json').write_text(json.dumps(dict(actions=actions,played=played,
                errors=errors,overflow=overflows),ensure_ascii=False,indent=2))
        page.context.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--dist',type=Path,default=ROOT/'dist')
    source=ap.add_mutually_exclusive_group(required=True)
    source.add_argument('--fixture',type=Path)
    source.add_argument('--resume',type=Path)
    ap.add_argument('--affix',default='gun_pierce')
    ap.add_argument('--lang',choices=['zh','en'],default='zh')
    ap.add_argument('--renderer',choices=['webgl2','canvas2d'],default='canvas2d')
    ap.add_argument('--width',type=int)
    ap.add_argument('--height',type=int)
    ap.add_argument('--desktop',action='store_true')
    ap.add_argument('--static',action='store_true')
    ap.add_argument('--fight',action='store_true')
    ap.add_argument('--return-front',action='store_true')
    ap.add_argument('--trial',choices=['win','medalFirst','withMedal','afterMedal'])
    ap.add_argument('--workshop',choices=['last','spare'])
    a=ap.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        check(b,a)
        b.close()
