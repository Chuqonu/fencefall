"""Instrument the packaged game with a temporary RAF observer and actual UI input.
Uses synthetic local saves and the offline browser context from check-browser.py.
No requests can leave the browser. The observer records, never advances the game.
"""
import argparse
import json
import os
import runpy
from pathlib import Path
from statistics import median
from time import monotonic

from playwright.sync_api import sync_playwright, TimeoutError as UiTimeout

ROOT = Path(__file__).resolve().parents[1]
campaign = runpy.run_path(str(ROOT / "scripts/play-campaign.py"))
API = campaign["API"]

# One animation observer in the temporary, fully offline Playwright context.
# Avoid layout measurements, canvas readbacks and per-frame JSON serialization.
OBSERVE = r"""archive => {
  const api=window.__FENCEFALL_API__;
  const log=window.frameProbe={times:[],checkpoint:[],stop:false};
  // Optional, bounded snapshots of this script's disposable synthetic run.
  // Keep recording separate from timings intended for performance claims.
  if(archive) log.stills={};
  const origin=performance.now();
  let previous=0,active=false,tick=0;
  function frame(at) {
    const r=api.getState();
    const running = r?.phase==='playing' && !r.eliteRoulette && !r.paused &&
      !document.hidden && !r.hiddenPaused;
    if (running) {
      const boss=r.enemies.find(e=>e.isBoss && !e.dead);
      const entry=r.systems.waves?.approach;
      const wave=r.wave.current;
      if (active) log.times.push([Math.round((at-previous)*100)/100,wave,r.enemies.length,
        r.projectiles.length,boss?2:entry?1:0,r.tick-tick]);
      if (log.times.length%45===0) log.checkpoint.push({
        elapsed:at-origin,tick:r.tick,wave,heap:performance.memory?.usedJSHeapSize,
        kind:boss?.kind??entry?.kind,hp:boss?.hp,frontier:r.systems.frontier?.rule,
        charge:boss?.frontierStacks,stats:getRenderStats(),
      });
      if(archive && boss) {
        const f=r.systems.frontier;
        const bit=f?.pulse?.bit;
        const tag=boss.y<1?'arrival':boss.frontierPriority?'charge-'+(bit??'other')
          :boss.y>72?'open':'moving';
        if(!log.stills[tag]) log.stills[tag]=JSON.parse(JSON.stringify(r));
        if(!log.stills.volley && boss.y>1 && boss.hitFlashTimer>0 && r.projectiles.length>=12) {
          log.stills.volley=JSON.parse(JSON.stringify(r));
        }
      }
      tick=r.tick;
    }
    previous=at;
    active=running;
    if (!log.stop && at-origin<450000 && log.times.length<30000) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}"""

STATUS = r"""() => {
  const api=window.__FENCEFALL_API__,r=api.getState(),f=r.systems.frontier;
  const b=r.enemies.find(e=>e.isBoss && !e.dead),preview=r.systems.waves?.approach;
  return {t:r.time,tick:r.tick,wave:r.wave.current,seed:r.seed,screen:api.getUI().screen,phase:r.phase,
    speed:r.speed,paused:r.paused,route:r.metaStats.doctrine?.id,fence:r.fence.hp,
    unitCount:r.enemies.length,kills:r.kills,charge:r.overdrive?.charge,uses:r.overdrive?.uses,
    active:r.overdrive?.activeTimer,
    cards:r.draft?.options,roulette:Boolean(r.eliteRoulette),preview,
    boss:b && {id:b.kind,y:b.y,x:b.x,phase:b.stridePhase,dx:b.strideDistance,hp:b.hp,max:b.maxHp,
      half:b.frontierFinal,alarm:b.frontierPriority,stacks:b.frontierStacks,rule:b.frontierRule},
    pulse:f?.pulse, modules:f?.modules, salvo:f?.salvo,flank:f?.flank,heat:f?.heat,interrupts:f?.interrupts,
    incoming:r.projectiles.filter(p=>p.owner==='enemy').length};
}"""


def timing(samples):
    if not samples:
        return None
    dt=sorted(row[0] for row in samples)
    total=sum(dt)
    return {"frames":len(dt),"fps":round(1000*len(dt)/max(.1,total),2),
            "medianMs":round(median(dt),2),"p95Ms":dt[int((len(dt)-1)*.95)],
            "maxEnemies":max(row[2] for row in samples),"maxProjectiles":max(row[3] for row in samples)}


def play(browser,args):
    args.out.mkdir(parents=True,exist_ok=True)
    mobile=not args.desktop
    fixture=campaign["synthetic"](args.stage,args.lang,args.renderer,None,args.trial)
    page,errors=campaign["context"](browser,args.dist,mobile,args.lang,args.renderer,fixture,
                                    args.width,args.height,args.static)
    tid=page.get_by_test_id
    start=monotonic()
    events=[]
    captures=set()
    page.set_default_timeout(20000)

    def log(name,**values):
        record={"name":name,"elapsed":round(monotonic()-start,2),**values}
        events.append(record)
        print(json.dumps(record,ensure_ascii=False),flush=True)

    def snap(name,details=None):
        if name in captures:
            return
        captures.add(name)
        page.screenshot(path=args.out/(name+'.png'))
        log(name,state=details)

    def click(testid,optional=False):
        target=tid(testid)
        try:
            if optional and args.direct:
                point=target.evaluate("""el=>{
                  const box=el.getBoundingClientRect();
                  const x=box.left+box.width*.5,y=box.top+box.height*.5;
                  return !el.disabled && el.contains(document.elementFromPoint(x,y)) ? [x,y] : null;
                }""",timeout=700)
                if point:
                    (page.touchscreen.tap if mobile else page.mouse.click)(*point)
                else:
                    log("control-covered",target=testid)
                return
            (target.tap if mobile else target.click)(timeout=850 if optional else 14000)
        except UiTimeout:
            # A draft, roulette or settlement can replace a combat control.
            if not optional:
                raise
            log("input-replaced",target=testid)

    try:
        if args.stage==201:
            click("btn-frontier-jump")
        if args.route:
            click("btn-tactics")
            click("route-"+args.route)
            if tid('mod-0-1').is_enabled():
                click('mod-0-1')
            tid("link-page").select_option("0")
            click("btn-tactics-apply")
        if args.seed is None:
            if args.trial:
                click("btn-frontier-records")
                click("btn-record-trial-"+str(args.stage))
            click("btn-trial-start" if args.trial else "btn-start")
        else:
            params=dict(seed=args.seed,stage=args.stage,trial=args.trial)
            assert page.evaluate("arg=>window.__FENCEFALL_API__.act('start',arg).ok",params)
        page.wait_for_function(API+".getUI().screen==='battle'")
        first=page.evaluate(STATUS)
        assert page.evaluate(API+".getState().stageNumber") == args.stage
        if args.route:
            assert first['route']==args.route, first
        page.evaluate(OBSERVE,args.archive_boss)
        log('start',stage=args.stage,version=browser.version,state=first)
        wave=-1
        while monotonic()-start<410:
            page.wait_for_timeout(150)
            s=page.evaluate(STATUS)
            if s['screen']=='results':
                page.wait_for_timeout(550)
                snap("90-result",s)
                break
            if s['phase'] in ('victory','defeat','abandon'):
                continue
            if s.get("cards"):
                idx=campaign['choose'](s['cards'],args.route)
                if args.chain and tid('toggle-chain').count() and tid('toggle-chain').get_attribute('aria-pressed')=='false':
                    click('toggle-chain')
                    page.locator('.ff-choice[data-chain]').first.wait_for()
                log('draft',wave=s['wave'],t=s['t'],card=s['cards'][idx]['id'])
                if mobile:
                    click('draft-choice-'+str(idx))
                else:
                    page.keyboard.press(str(idx+1))
                continue
            if s["roulette"]:
                click("btn-claim-roulette")
                continue
            if s["paused"]:
                click("btn-pause-resume")
                continue
            if s['wave']!=wave:
                wave=s['wave']
                log('wave',wave=wave,t=s['t'],alive=s['unitCount'],wall=s['fence'])
            b=s.get('boss')
            preview=s.get('preview')
            if args.capture_notices:
                if not preview and not b and s.get('active',0)>3.8:
                    snap('30-overdrive',s)
                if s['wave']==2 and not b:
                    snap('20-cleared',s)
            if preview:
                snap("70-arrival",s)
            elif b:
                if "71-spawn" not in captures:
                    snap("71-spawn",s)
                elif s.get('pulse'):
                    snap('76-device-'+str(s['pulse']['bit']),s)
                elif b.get("half"):
                    if b.get("alarm"):
                        snap("75-counter",s)
                    else:
                        snap("74-shift",s)
                elif b.get('alarm'):
                    snap("73-charging",s)
                elif b["y"]>72:
                    snap("72-in-lane",s)
            elif s["incoming"]>=3:
                snap("60-impact",s)
            elif wave==1 and s["unitCount"]>=2:
                snap("10-opening",s)
            elif wave>=9 and s["unitCount"]>=7:
                snap("40-mid",s)
            if not preview and s['charge']>=100 and (not b or b.get('alarm') or s['fence']<5000):
                if mobile and tid("btn-overdrive").is_enabled():
                    click("btn-overdrive",True)
                elif not mobile:
                    page.keyboard.press('e')
            if not b and not preview and s["speed"]<args.speed and s["t"]>2:
                if mobile:
                    click("btn-speed-cycle",True)
                else:
                    page.keyboard.press(str(args.speed))
        else:
            raise AssertionError("No settlement within the capture budget")
        assert s['phase'] in ('defeat','victory')
        assert not errors,errors
    finally:
        metrics=page.evaluate("""() => {
          const log=window.frameProbe;
          if (log) log.stop=true;
          const gl=getRenderStats().backend==='webgl2'
            ? document.querySelector('canvas.field-gl')?.getContext('webgl2') : null;
          return {log,stats:getRenderStats(),error:gl?.getError(),
            fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime};
        }""")
        stills=metrics.get('log',{}).pop('stills',{})
        for label,frame in stills.items():
            (args.out/('state-'+label+'.json')).write_text(json.dumps(frame,ensure_ascii=False))
        rows=metrics.get('log',{}).get('times',[])
        summary={"all":timing(rows), "early":timing([r for r in rows if r[1]<5]),
                 "mid":timing([r for r in rows if 8<=r[1]<=16]),
                 "arrival":timing([r for r in rows if r[4]==1]),
                 "boss":timing([r for r in rows if r[4]==2])}
        log('summary',timing=summary,fcp=metrics.get('fcp'),gl=metrics.get('error'),errors=errors)
        payload={"events":events,"metrics":metrics,"summary":summary,"stills":list(stills)}
        (args.out/'battle.json').write_text(json.dumps(payload,ensure_ascii=False,indent=2))
        page.context.close()
        assert not metrics.get("error"),metrics.get("error")


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stage',type=int,default=260)
    parser.add_argument('--seed',type=int)
    parser.add_argument('--width',type=int)
    parser.add_argument('--height',type=int)
    parser.add_argument('--speed',type=int,default=3,choices=[1,2,3])
    parser.add_argument('--lang',default='zh',choices=['en','zh'])
    parser.add_argument('--renderer',default='webgl2',choices=['webgl2','canvas2d'])
    parser.add_argument('--route',choices=['guard','arc','breach'])
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts'/'actor-battle')
    for opt in ['desktop','trial','static','chain','archive-boss','direct','capture-notices']:
        parser.add_argument('--'+opt,action='store_true')
    args=parser.parse_args()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
             args=['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking'])
        play(browser,args)
        browser.close()
