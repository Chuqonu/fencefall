"""Play old-city supply missions in a clean offline browser. The only
initial state is an exported synthetic profile or the previous browser run.
Use scripts/rematch-fixtures.mjs to generate the --fixture samples.
"""
import argparse
import json
import os
from pathlib import Path
import runpy
import time
from subprocess import check_output
from playwright.sync_api import sync_playwright, TimeoutError as UiTimeout
ROOT=Path(__file__).resolve().parents[1]
game=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
report=runpy.run_path(str(ROOT/'scripts/journey.py'))['REPORT']
API=game['API']
PROFILE='fencefall.v1.profile'
RUN='fencefall.v1.run'
OBSERVE="""()=>{
 const a=window.__FENCEFALL_API__,r=a.getState(),f=r?.systems?.rematch;
 const vis=document.querySelector('[data-testid=supply-signals]');
 return {now:Math.round(performance.now()),screen:a.getUI().screen,warning:a.getUI().saveIssue,seed:r?.seed,
   stage:r?.stageNumber,id:r?.runId,phase:r?.phase,backend:getRenderStats().backend,
   time:r?.time,paused:r?.paused,wave:r?.wave.current,aim:r?.manualAim,rematch:f||null,
   active:f?.active||null,drawn:!!(vis&&vis.clientWidth),hp:r?.fence.hp,
   card:r?.draft?.options,speed:r?.speed,entry:a.getUI().entryPacing,charge:r?.overdrive?.charge,
   drops:!!r?.eliteRoulette,route:r?.metaStats?.doctrine?.id||'breach',
   cue:document.querySelector('[data-testid=hud-frontier]')?.innerText,
   alert:document.querySelector('[data-testid=salvo-announcement]')?.textContent};
}"""

def run(b,a):
    raw=json.loads(a.fixture.read_text())
    if raw.get('format')=='fencefall-save':
        fixture={PROFILE:raw['profile']}
        if raw.get('run'):fixture[RUN]=raw['run']
    else:fixture=raw
    p=fixture[PROFILE]
    p['settings']['renderer']=a.renderer
    p['language']=p['settings']['language']=a.lang
    mobile=a.input=='touch'
    out=a.out
    out.mkdir(exist_ok=True,parents=True)
    page,errors=game['context'](b,a.dist,mobile,a.lang,a.renderer,fixture,a.width,a.height,a.static)
    page.set_default_timeout(15500)
    cdp=page.context.new_cdp_session(page) if mobile else None
    tid=page.get_by_test_id
    key=page.keyboard
    reads=[]
    actions=[]
    checks={}
    game_result=None
    projection=json.loads(check_output(['node','--input-type=module','-e',
        "import {projectPoint} from './src/render/camera3d.js';console.log(JSON.stringify([projectPoint(0,360),projectPoint(360,360)]))"],cwd=ROOT))
    def click(name,timeout=9800):
        el=tid(name)
        if timeout>2000:el.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
        (el.tap if mobile else el.click)(timeout=timeout)
        actions.append(name)
    def snap(name):
        page.screenshot(path=out/(name+'.png'))
        issues=page.evaluate("""()=>{
          const root=document.querySelector('dialog[open]');
          if(!root)return [];
          return [root,...root.querySelectorAll('.ff-dialog-scroll,button,.ff-mission-item,.ff-mission-waves')].filter(
            e=>e.clientWidth&&e.scrollWidth>e.clientWidth+3).map(e=>[e.dataset.testid||e.className,e.scrollWidth-e.clientWidth]);
        }""")
        checks[name]=issues
        if issues:print('Overflow',name,issues,flush=True)
    def store(name):
        data=page.evaluate("""()=>Object.fromEntries(['fencefall.v1.profile','fencefall.v1.run'].map(n=>[n,JSON.parse(localStorage.getItem(n))]))""")
        (out/(name+'.json')).write_text(json.dumps(data,ensure_ascii=False))
    def state(label=''):
        s=page.evaluate(OBSERVE)
        assert not s.get('warning'),s.get('warning')
        if label:reads.append(dict(label=label,**s))
        return s
    def aim(i,active,moving=False):
        point=active['tags'][i]
        if a.input=='keys':
            key.down(['ArrowLeft','ArrowRight'][i])
            return
        if a.map:
            box=tid('aim-map').bounding_box()
            assert box
            x=box['x']+box['width']*point['x']/360
            y=box['y']+box['height']*.60
        else:
            x,y=page.evaluate("""p=>{
              const field=document.querySelector('[data-testid=field-canvas]'),tf=field.__ffCameraTransform;
              const rect=field.getBoundingClientRect();
              let sx=p[0],sy=p[1];
              if(tf){sx=(sx+tf.shakeX-tf.pivotX)*tf.zoomScale+tf.pivotX;
                     sy=(sy+tf.shakeY-tf.pivotY)*tf.zoomScale+tf.pivotY;}
              const k=Math.min(rect.width/360,rect.height/640);
              return [rect.left+rect.width/2+(sx-180)*k,rect.top+rect.height/2+(sy-320)*k];
            }""",[projection[0]['sx']+point['x']/360*(projection[1]['sx']-projection[0]['sx']),projection[0]['sy']])
        if mobile:
            cdp.send('Input.dispatchTouchEvent',{'type':'touchMove' if moving else 'touchStart','touchPoints':[{'x':x,'y':y}]})
        else:
            page.mouse.move(x,y)
            if not moving:page.mouse.down()
    def release(i):
        if a.input=='keys':key.up(['ArrowLeft','ArrowRight'][i])
        elif mobile:cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        else:page.mouse.up()
    def before():
        return page.evaluate("""()=>{
          const p=window.__FENCEFALL_API__.getProfile(),c=p.campaign;
          return {highest:c.highestCleared,selected:c.selectedStage,credits:c.rematches||{},gems:p.gems.bag.length,
                    settlements:p.settledRuns.length,route:p.doctrines.active,pin:p.blueprints.gemTarget,coins:p.currencies.coins};
        }""")
    def saved_result():
        return page.evaluate(API+'.getState().settlement.rematch')
    def reload():
        page.reload()
        page.wait_for_function('getRenderStats().ready===true')
    def turn(n,key_name):
        el=tid(key_name)
        if a.input=='keys':key.press('3' if n else 'e')
        elif el.is_enabled():click(key_name,860)
    try:
        original=before()
        snap('00-lobby')
        if a.source=='resume':
            click('btn-continue')
            page.wait_for_function(API+".getUI().screen==='battle'")
            tid('btn-pause-resume').wait_for()
            frozen=state('resume')
            assert frozen['paused'] and not frozen['aim']['active']
            assert frozen['rematch']==fixture[RUN]['systems']['rematch']
            snap('03-pause')
            click('btn-pause-resume')
        else:
            if a.source=='trial':
                click('btn-frontier-records')
                click('btn-record-trial-'+str(a.stage))
                tid('trial-brief').wait_for()
                assert tid('btn-trial-start').is_disabled()
                snap('02-trial')
                click('trial-accept-coins')
                assert tid('btn-trial-start').is_enabled()
                click('trial-accept-coins')
                assert tid('btn-trial-start').is_disabled()
                click('trial-make-room')
                tid('gem-bag-section').wait_for()
                snap('03-make-room')
                assert before()==original and not errors and not any(checks.values()),(errors,checks)
                return
            if a.source=='board':
                click('btn-mission-board')
                click('mission-page-'+str((a.stage-1)//40))
                snap('01-board')
                click('mission-stage-'+str(a.stage))
            elif a.source=='gem':
                click('btn-find-gem-lobby')
                tid('source-go-mission').scroll_into_view_if_needed()
                snap('01-goal')
                click('source-go-mission')
            elif a.source=='map':
                click('btn-quick-stages')
                click('btn-mission-map')
            tid('rematch-brief').wait_for()
            snap('02-brief')
            assert before()==original
            if a.full:
                assert tid('btn-mission-start').is_disabled()
                click('mission-accept-coins')
                assert tid('btn-mission-start').is_enabled()
                click('mission-accept-coins')
                assert tid('btn-mission-start').is_disabled()
                if a.tidy:
                    click('mission-make-room')
                    tid('gem-bag-section').wait_for()
                    snap('03-make-room')
                    assert before()==original and not errors
                    return
                click('mission-accept-coins')
            if a.preview:
                click('rematch-brief-close')
                assert before()==original
                assert not errors and not any(checks.values()),(errors,checks)
                return
            click('btn-mission-start')
            page.wait_for_function(API+".getUI().screen==='battle'")
        s=state('begin')
        assert s['stage']==a.stage and s['rematch'] and s['backend']==a.renderer
        completed=len(s['rematch']['picks'])
        steps=0
        seen=set()
        restored=False
        started=time.monotonic()
        while time.monotonic()-started<480:
            page.wait_for_timeout(55 if s.get('active') else 135)
            s=state()
            if s['screen']=='results':
                game_result=page.evaluate(report)
                r=saved_result()
                game_result['rematch']=r
                game_result['elapsed']=round(time.monotonic()-started,2)
                final=before()
                print('Finished',a.stage,game_result['outcome'],r,flush=True)
                page.wait_for_timeout(850)
                snap('90-result')
                store('result')
                assert r['stage']==a.stage and original['highest']==final['highest']
                assert final['settlements']==original['settlements']+1
                assert tid('mission-result').is_visible() and not tid('btn-next-stage').count()
                if a.boost:
                    picks=state('boosted')['rematch']['picks']
                    assert all(p['index']<0 or p['via']=='overdrive' for p in picks)
                if a.ignore:assert not r['met'] and not r['isNew'] and r['saved']==0
                elif a.expected=='new':
                    assert r['isNew'] and r['saved']>=3
                    if a.source=='gem':
                        assert r['reward']['matched'] and r['reward']['affixId']==original['pin']['affixId']
                        assert 'is-met' in tid('btn-find-gem-result').get_attribute('class')
                elif a.expected=='repeat':
                    assert r['achieved'] and not r['isNew'] and not r['gemId']
                if a.full:assert r['convertedCoins']>0 and r['gemId'] is None
                if a.perfect:assert r['perfect']
                if a.endless:
                    click('btn-endless')
                    page.wait_for_function(API+'.getState().wave.current>=21')
                    end=state('endless')
                    assert not end['rematch'] and not end['drawn']
                    assert before()==final
                    snap('91-endless')
                elif a.inspect and r['gemId']:
                    click('btn-mission-inspect')
                    tid('btn-lock-gem-'+r['gemId']).wait_for()
                    snap('91-inspect')
                reload()
                assert before()==final
                break
            if s['phase'] in ('victory','defeat'):continue
            if s.get('drops'):
                click('btn-claim-roulette')
                continue
            if s.get('card'):
                idx=game['choose'](s['card'],s['route'])
                if a.input=='keys':key.press(str(idx+1))
                else:click('draft-choice-'+str(idx))
                continue
            if s['paused']:
                click('btn-pause-resume')
                continue
            active=s.get('active')
            if active and s['drawn']:
                wave=active['wave']
                if wave not in seen:
                    state('signal')
                    seen.add(wave)
                    snap('10-signal-'+str(wave))
                    s=state()
                    active=s['active']
                    if not active:continue
                if a.ignore:continue
                if a.boost:
                    if s.get('charge',0)<100:continue
                    try:turn(False,'btn-overdrive')
                    except UiTimeout:pass
                    continue
                if a.restore and not restored and active['firstIndex'] is not None:
                    if mobile:click('btn-pause')
                    else:key.press('p')
                    tid('btn-pause-resume').wait_for()
                    frozen=state('linked')
                    snap('25-linked-pause')
                    assert frozen['active']['firstIndex'] is not None
                    store('linked')
                    reload()
                    click('btn-continue')
                    tid('btn-pause-resume').wait_for()
                    assert state('linked-load')['rematch']==frozen['rematch']
                    restored=True
                    click('btn-pause-resume')
                    continue
                first=active['firstIndex']
                i=0 if first is None else 1-first
                if 40<a.stage<=80:i=int((s['time']-active['at'])/1.8)%2
                if a.collect and first is None and active.get('ids'):
                    collected={p.get('id') for p in s['rematch']['picks']}
                    missing=[n for n,item in enumerate(active['ids']) if item not in collected]
                    if len(missing)==1:i=missing[0]
                aim(i,active)
                try:
                    now=state('hold')
                    if a.track and 80<a.stage<=120 and a.input!='keys':
                        for _ in range(20):
                            page.wait_for_timeout(54)
                            pos=state().get('active')
                            if not pos or pos['wave']!=wave:break
                            aim(i,pos,True)
                    if now['active'] and now['active']['firstIndex']==first:
                        page.wait_for_function("""first=>{
                          const a=window.__FENCEFALL_API__.getState().systems?.rematch?.active;
                          return !a||a.firstIndex!==first;
                        }""",arg=first,timeout=1150)
                except UiTimeout:pass
                finally:release(i)
                latest=state('release')
                print('Hold',wave,i,s['time'],now['aim'],latest['rematch']['picks'][-1:] if latest['rematch'] else [],flush=True)
                steps+=1
                if not latest['active'] and str(wave) not in seen:
                    seen.add(str(wave))
                    snap('30-picked-'+str(wave))
                if a.quick and latest['rematch'] and len(latest['rematch']['picks'])>completed:
                    assert latest['rematch']['picks'][-1]['via'] in ('overdrive','aim')
                    if a.restore:assert restored
                    break
                continue
            if a.fast and not s['entry'] and s['speed']<3:
                try:turn(True,'btn-speed-cycle')
                except UiTimeout:pass
            elif not a.boost and not a.ignore and s.get('charge',0)>=100:
                try:turn(False,'btn-overdrive')
                except UiTimeout:pass
        assert a.quick or game_result
        assert not errors and not any(checks.values()),(errors,checks)
        print('Done',a.stage,len(actions),steps,flush=True)
    except Exception as e:
        print('Stopped',actions[-6:],str(e)[:245],errors,flush=True)
        page.screenshot(path=out/'failure.png')
        raise
    finally:
        (out/'report.json').write_text(json.dumps(dict(result=game_result,states=reads,actions=actions,checks=checks,
                                                              errors=errors),ensure_ascii=False,indent=2))
        page.context.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--fixture',required=True,type=Path)
    ap.add_argument('--out',required=True,type=Path)
    ap.add_argument('--dist',type=Path,default=ROOT/'dist')
    ap.add_argument('--stage',type=int,required=True)
    ap.add_argument('--source',choices=['board','map','resume','gem','trial'],default='board')
    ap.add_argument('--expected',choices=['new','repeat','observe'],default='new')
    ap.add_argument('--input',choices=['touch','keys','mouse'],default='touch')
    ap.add_argument('--lang',choices=['en','zh'],default='zh')
    ap.add_argument('--renderer',choices=['canvas2d','webgl2'],default='canvas2d')
    ap.add_argument('--width',type=int,default=375)
    ap.add_argument('--height',type=int,default=812)
    for flag in ['collect','track','full','tidy','fast','boost','map','ignore','restore','quick','preview','inspect','endless','perfect','static']:
        ap.add_argument('--'+flag,action='store_true')
    a=ap.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                             args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        run(b,a)
        b.close()
