"""Use real keyboard, mouse, or touch input against a synthetic W65/W80 snapshot.
Only the two v1 slots in the given JSON are loaded. No network and no clock changes.
"""
import argparse
import json
import os
from pathlib import Path
import runpy
import time
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
context=runpy.run_path(str(ROOT/'scripts/check-browser.py'))['context']
API="window.__FENCEFALL_API__"
SIGNAL=API+".getState().systems.waves.endlessSignal"
ARROWS=['ArrowLeft','ArrowUp','ArrowRight']
def run(b,a):
    fixture=json.loads(a.sample.read_text())
    out=a.out
    out.mkdir(parents=True,exist_ok=True)
    p=fixture['fencefall.v1.profile']
    p['settings']['renderer']=a.renderer
    p['settings']['language']=p['language']=a.lang
    src=fixture['fencefall.v1.run']
    target=src['systems']['waves']['endlessSignal']
    mobile=a.input=='touch'
    page,errors=context(b,a.dist,mobile,a.lang,a.renderer,fixture,a.width,a.height,a.static)
    page.set_default_timeout(18000)
    tid=page.get_by_test_id
    click=lambda name:(tid(name).tap if mobile else tid(name).click)()
    key=page.keyboard
    logs=[]
    started=time.monotonic()
    cdp=page.context.new_cdp_session(page) if mobile else None
    def state(label):
        r=page.evaluate("""()=>{
          const a=window.__FENCEFALL_API__,s=a.getState(),d=s.systems.waves.endlessSignal;
          return {now:Math.round(performance.now()),screen:a.getUI().screen,phase:s.phase,paused:s.paused,wave:s.wave.current,speed:s.speed,
            backend:getRenderStats().backend,target:d,aim:s.manualAim,hp:s.fence.hp,
            roulette:!!s.eliteRoulette&&!s.eliteRoulette.resolved,
            alert:document.querySelector('[data-testid=salvo-announcement]')?.textContent,
            hud:document.querySelector('[data-testid=hud-frontier]')?.innerText};
        }""")
        logs.append(dict(label=label,wall=round(time.monotonic()-started,3),**r))
        return r
    def snap(label):
        page.screenshot(path=out/(label+'.png'))
    def aim(i):
        x=box['x']+box['width']*[0.25,0.50,0.75][i]
        y=box['y']+box['height']*.53
        if mobile:
            cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":x,"y":y}]})
        elif a.input=='keys':
            key.down(ARROWS[i])
        else:
            page.mouse.move(x,y)
            page.mouse.down()
    def release(i):
        if mobile:
            cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
        elif a.input=='keys':key.up(ARROWS[i])
        else:page.mouse.up()
    def decide(st):
        for _ in range(10):
            if st['roulette']:
                tid('btn-claim-roulette').wait_for()
                if a.input=='keys':key.press('Enter')
                else:click('btn-claim-roulette')
            elif st['phase']=='draft':
                tid('draft-choice-0').wait_for()
                if a.input=='keys':key.press('1')
                else:click('draft-choice-0')
            else:return st
            st=state('decision')
        raise AssertionError('Too many consecutive decisions')
    try:
        click('btn-continue')
        page.wait_for_function(API+".getUI().screen==='battle'")
        if src.get('eliteRoulette') and not src['eliteRoulette'].get('resolved'):
            tid('btn-claim-roulette').wait_for()
            key.press('ArrowLeft')
            assert not state('blocked-roulette')['aim']['active']
            click('btn-claim-roulette')
        tid('btn-pause-resume').wait_for()
        st=state('restored')
        assert st['paused'] and st['wave']==target['wave'] and not st['aim']['active']
        assert st['target']==target,st['target']
        snap('01-paused')
        for _ in range(3):
            if state('speed')['speed']==a.speed:break
            click('btn-pause-speed')
        assert state('prepared')['speed']==a.speed
        box=tid('aim-map' if a.map else 'field-canvas').bounding_box()
        if a.map:assert box and a.input in ('touch','mouse','hybrid')
        if a.direct:
            # Capture on the page so control-channel latency cannot move the
            # observation point to the next wave. Send only real key events.
            assert a.input=='keys'
            page.evaluate('''()=>{
              const api=window.__FENCEFALL_API__,stamp=performance.now(),buffer=[];
              const log=(event)=>{
                const s=api.getState(), d=s.systems.waves.endlessSignal;
                buffer.push({ms:Math.round(performance.now()-stamp),event,wave:s.wave.current,
                  t:s.time,phase:s.phase,active:s.manualAim.active,x:s.manualAim.x,
                  step:d?.step,held:d?.held,result:d?.result,elapsed:d?.elapsed});
              };
              window.__lanes=buffer;
              const tick=()=>{
                const s=api.getState(),d=s.systems.waves.endlessSignal;
                if (!d || d.result || buffer.length>2000) {log('end');return}
                log('raf');requestAnimationFrame(tick);
              };
              document.addEventListener('keydown',e=>log(e.code));
              requestAnimationFrame(tick);
            }''')
            key.press('p')
            pressed=[]
            lanes=[target['first'],target['second']]
            step=0
            for _ in range(8):
                code=ARROWS[lanes[step]]
                key.down(code)
                pressed.append(code)
                check=page.wait_for_function('''prev=>{
                  const s=window.__FENCEFALL_API__.getState(),d=s.systems.waves.endlessSignal;
                  if(!d || d.result) return 'end';
                  if(s.phase==='draft' && document.querySelector('[data-testid=draft-choice-0]'))return 'draft'+d.step;
                  if(s.eliteRoulette && !s.eliteRoulette.resolved && document.querySelector('[data-testid=btn-claim-roulette]'))return 'loot'+d.step;
                  return d.step>prev?'change':false;
                }''',arg=step)
                event=check.json_value()
                if event=='end':break
                if event=='change':
                    step+=1
                    continue
                for k in set(pressed):key.up(k)
                pressed.clear()
                step=int(event[-1])
                key.press('Enter' if event.startswith('loot') else '1')
            for k in set(pressed):key.up(k)
            samples=page.evaluate('window.__lanes')
            (out/'timeline.json').write_text(json.dumps(samples,indent=2))
            state('after-fast')
            assert any(x.get('result')=='held' for x in samples),samples[-2:]
            assert not errors,errors
            print('OK trusted arrow keys',a.speed,'x',target['wave'],a.renderer,samples[-1],flush=True)
            return
        if a.input=='keys':key.press('p')
        else:click('btn-pause-resume')
        page.wait_for_function("!"+API+".getState().paused")
        ready=decide(state('running'))
        if a.pause:
            wrong=ARROWS[(target['first']+1)%3]
            key.down(wrong)
            assert state('wrong-key')['aim']['active']
            key.press('p')
            page.wait_for_function(API+".getState().paused")
            paused=state('pause')
            assert not paused['aim']['active']
            key.up(wrong)
            key.press('p')
            page.wait_for_function("!"+API+".getState().paused")
            key.down(wrong)
            page.evaluate("window.dispatchEvent(new Event('blur'))")
            assert not state('simulated-blur')['aim']['active']
            key.up(wrong)
        if a.speed==1:
            page.wait_for_timeout(140)
            decide(state('warning'))
            snap('02-target')
        for i,lane in enumerate([n for n in [target['first'],target['second']] if n is not None]):
            for retry in range(6):
                live=decide(state('lane-'+str(i)))
                assert live.get('target') and not live['target']['result'],live
                if a.input=='hybrid':
                    held=ARROWS[(lane+1)%3]
                    key.down(held)
                aim(lane)
                if a.input=='hybrid':
                    key.up(held)
                    key.press('ArrowUp')
                current=state('aim-'+str(i))
                if not (current['roulette'] or current['phase']=='draft' or current['target']['result']):
                    assert current['aim']['active'],current
                    assert min(2,int(current['aim']['x']//120))==lane,current
                if a.speed==1:
                    page.wait_for_timeout(160)
                    snap('03-hold-'+str(i)+'-'+str(retry))
                page.wait_for_function("i=>{const r="+API+".getState(),d=r.systems.waves.endlessSignal;"
                   "return d?.result || d?.step>i || r.phase==='draft' || (r.eliteRoulette&&!r.eliteRoulette.resolved)}",arg=i)
                release(lane)
                step=state('after-'+str(i))
                assert not step['aim']['active']
                assert step.get('target') and step['target']['result'] in (None,'held'),step
                if step['target']['step']>i or step['target']['result']=='held':break
            else:raise AssertionError('Repeated interruption')
        end=state('intercept')
        assert end['target']['result']=='held'
        if a.speed==1:page.wait_for_timeout(140)
        snap('04-intercepted')
        assert not errors,errors
        print('OK',a.input,end['wave'],end['backend'],round(end['target']['elapsed'],3),flush=True)
    except Exception as ex:
        print('Stopped',str(ex)[:200],logs[-1:] if logs else [],errors,flush=True)
        snap('failure')
        raise
    finally:
        (out/'report.json').write_text(json.dumps(dict(logs=logs,errors=errors),indent=2,ensure_ascii=False))
        page.context.close()

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--dist',type=Path,default=ROOT/'dist')
    p.add_argument('--sample',type=Path,required=True)
    p.add_argument('--out',type=Path,default=ROOT/'artifacts/lanes')
    p.add_argument('--input',choices=['keys','mouse','touch','hybrid'],default='keys')
    p.add_argument('--speed',type=int,choices=[1,2,3],default=1)
    p.add_argument('--pause',action='store_true')
    p.add_argument('--map',action='store_true',help='Aim on the landscape map rather than on the field')
    p.add_argument('--direct',action='store_true',help='Keyboard with per-frame trace and minimal round trips')
    p.add_argument('--lang',choices=['zh','en'],default='zh')
    p.add_argument('--width',type=int)
    p.add_argument('--height',type=int)
    p.add_argument('--static',action='store_true')
    p.add_argument('--renderer',choices=['webgl2','canvas2d'],default='canvas2d')
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                             args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        run(b,p.parse_args())
        b.close()
