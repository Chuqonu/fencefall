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
      if(archive && r.systems.frontier?.rule==='salvage') {
        const f=r.systems.frontier,m=f.magnet;
        const tag=f.flash?(f.flash.detonated?'blast':'lost'):m?.reversing?'flip':
          f.scraps?.some(e=>e.hold>.01)?'hold':m?'pull':f.scraps?.length?'idle':null;
        if (tag && !log.stills['iron-'+tag]) log.stills['iron-'+tag]=JSON.parse(JSON.stringify(r));
        if (m?.boss&&!log.stills['iron-boss'])log.stills['iron-boss']=JSON.parse(JSON.stringify(r));
      }
      if(archive && r.systems.frontier?.rule==='fortress') {
        const f=r.systems.frontier,t=f.train,sw=f.turnout;
        const tag=sw?(sw.choice?'selected':sw.hold>0?'press':'switch'):f.railFlash?'brake':
          t?.wings.some(w=>w.hold>0)?'hold':t?.action||null;
        if (tag && !log.stills['train-'+tag])log.stills['train-'+tag]=JSON.parse(JSON.stringify(r));
        if (t&&boss&&!log.stills['train-boss'])log.stills['train-boss']=JSON.parse(JSON.stringify(r));
      }
      if(archive && r.systems.frontier?.rule==='airlift') {
        const {pod:p,burst:b}=r.systems.frontier;
        const tag=b?(b.armed?'blast':'supply'):!p?null:p.phase==='lift'?'lift':
          p.until-r.time<.48?'locked':p.guided?'guided':p.armed?'armed':p.jam>0?'capture':'drop';
        if(tag && !log.stills['pod-'+tag])log.stills['pod-'+tag]=JSON.parse(JSON.stringify(r));
        if(p && boss && !log.stills['queen-'+p.phase])log.stills['queen-'+p.phase]=JSON.parse(JSON.stringify(r));
      }
      if(archive && r.systems.frontier?.rule==='sluice') {
        const f=r.systems.frontier,m=f.mine,fresh=m && m.y<107;
        const tag=f.splash?(f.splash.ok?'caught':'lost'):!m?null:fresh?'launch':m.locked?'lock':
          m.reverseAt>0 && r.time>m.reverseAt && r.time<m.reverseAt+.82?'surge':
          m.reverseAt>r.time && m.reverseAt<r.time+1.2?'warning':m.y>255?'late':m.input===m.side?'aim':'drift';
        if(tag && !log.stills['mine-'+tag])log.stills['mine-'+tag]=JSON.parse(JSON.stringify(r));
        if(m && boss && !log.stills['mine-boss'])log.stills['mine-boss']=JSON.parse(JSON.stringify(r));
      }
      if(archive && r.systems.frontier?.rule==='refraction') {
        const f=r.systems.frontier,l=f.lens;
        const tag=f.rays?.length ? (f.rays.length>1?'double':'fired') : !l ? null :
          l.echo?'echo':!r.enemies.some(e=>e.id===l.id&&e.hp>0&&!e.dead)?'free':
          l.strong?'strong':l.chargeAt?'charge':'dormant';
        if (tag && !log.stills['prism-'+tag]) log.stills['prism-'+tag]=JSON.parse(JSON.stringify(r));
      }
      if(archive && r.systems.frontier?.rule==='rescue') {
        const f=r.systems.frontier,t=f.truck;
        if (t) {
          const tag=t.status==='lost'?'lost':t.status==='safe'?'safe':f.hook?
            (f.hook.crab?'crab':'hook'):f.hazard?'collision':t.flashTimer>0?'hit':
            t.repairTimer>0?'repair':t.y<180?'far':t.y>415?'near':'moving';
          const key='escort-'+tag;
          if(!log.stills[key]) log.stills[key]=JSON.parse(JSON.stringify(r));
          if(f.hook && r.manualAim?.active && !log.stills[key+'-aim']) {
            log.stills[key+'-aim']=JSON.parse(JSON.stringify(r));
          }
        }
      }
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

STATUS = r"""watch => {
  const api=window.__FENCEFALL_API__,r=api.getState(),f=r.systems.frontier;
  const b=r.enemies.find(e=>e.isBoss && !e.dead),preview=r.systems.waves?.approach;
  let objective=null;
  if(watch && ['rescue','refraction','sluice','airlift','salvage','fortress'].includes(f?.rule)) {
    let id=f.mine?.id || f.hook?.id || f.hazard?.id || (f.lens?.chargeAt?f.lens.targetId:f.lens?.id);
    let e=f.mine?{x:f.mine.side>0?288:72,y:300}:id && r.enemies.find(a=>a.id===id && a.hp>0 && !a.dead);
    let height=0;
    if(f.pod) {
      const p=f.pod;
      const lift=p.phase==='lift';
      id=p.id+'-'+(lift?'lift':p.armed?'guide':'take');
      if(lift) {
        if(f.podCount%2) e=r.enemies.find(a=>a.id===p.carrierId&&a.hp>0&&!a.dead);
      } else if(p.until-r.time>.48) {
        if(p.armed) {
          const live=r.enemies.filter(a=>a.hp>0&&!a.dead&&a.y>0&&!a.burrowed);
          const score=a=>live.filter(b=>Math.hypot(b.x-a.x,b.y-a.y)<p.blastRadius).length;
          const target=live.sort((a,b)=>score(b)-score(a))[0];
          e=target?{x:target.x,y:Math.min(470,target.y+24)}:{x:p.targetX,y:p.targetY};
        } else {
          e=p;
          height=7.41+((p.queen?17.62:14.22)-7.41)*(p.until-r.time)/(p.until-p.at);
        }
      }
    }
    let operation=null;
    if(f.rule==='salvage') {
      const pieces=f.scraps||[];
      const linked=p=>pieces.filter(v=>Math.hypot(p.x-v.x,p.y-v.y)<=106).length;
      const first=pieces.slice().sort((a,b)=>linked(b)-linked(a))[0];
      if(first && (linked(first)>=2||f.magnet?.until-r.time<1.8)) {
        id=first.id;
        operation='scrap';
        e=first;height=4.74;
      }
    }
    if(f.rule==='fortress') {
      const t=f.train,sw=f.turnout;
      if(sw&&!sw.choice) {
        operation='switch';
        e={x:(sw.wave/5)%2?72:288,y:286};id='lever-'+sw.wave;
      } else if(t) {
        const wing=t.wings.find(w=>w.status==='linked'&&w.role===t.action)
          || t.wings.find(w=>w.status==='linked');
        const car=r.enemies.find(a=>a.id===wing?.id),engine=r.enemies.find(a=>a.id===t.id);
        if(car && engine && car.y>0 && engine.y>0) {
          operation='coupling';id=car.id;
          e={x:(car.x+engine.x)*.5,y:(car.y+engine.y)*.5};height=7.4;
        }
      }
    }
    const cv=document.querySelector('[data-testid=field-canvas]');
    let aim=null;
    if(e && cv && e.y>=0) {
      const box=cv.getBoundingClientRect(),scale=Math.min(box.width/360,box.height/640);
      const t=cv.__ffCameraTransform||{},z=t.zoomScale??1,px=t.pivotX??180,py=t.pivotY??320;
      const u=e.y/512/(2.75-1.75*e.y/512);
      const sx=180+(e.x-180)*(68+128*u)/180,sy=102+428*u-height*(.38+.68*u)*.85;
      const x=box.x+box.width/2+((sx+(t.shakeX||0)-px)*z+px-180)*scale;
      const y=box.y+box.height/2+((sy+(t.shakeY||0)-py)*z+py-320)*scale;
      if(document.elementFromPoint(x,y)?.tagName==='CANVAS') aim={x,y,world:[e.x,e.y],id};
    }
    objective={kind:f.rule,truck:f.truck,hook:f.hook,hazard:f.hazard,aim,braces:f.braces,
      operation,sw:f.turnout,car:f.train?.action,lever:f.preparedStops,
      stop:f.manualStops,gun:f.gunStops,ram:f.ramStops,both:f.doubleBreaks,uncouple:f.railFlash,
      scraps:f.scraps?.length,magnet:f.magnet,burstSize:f.flash?.points?.length,
      recovered:f.ironGranted,linked:f.linkedBursts,triples:f.manualTriples,
      pod:f.pod,burst:f.burst,landed:f.podHits,cluster:f.podClusters,guided:f.podGuided,shields:f.podShields,
      mine:f.mine,splash:f.splash,nets:f.interrupts,backwash:f.backwashes,steered:f.steered,shocks:f.shocks,
      lens:f.lens,rays:f.rays?.length,reflected:f.reflectedHits,boosted:f.boostedBursts,multi:f.multiBursts,
      lost:f.lost,delivered:f.delivered,repairs:f.repaired,detached:f.activeCuts};
  }
  return {objective,t:r.time,tick:r.tick,wave:r.wave.current,seed:r.seed,screen:api.getUI().screen,phase:r.phase,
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


def mission_key(obj):
    if not obj:
        return None
    if obj.get('operation'):
        return obj['operation']
    if obj.get('mine'):
        return 'east' if obj['mine']['side']>0 else 'west'
    if obj.get('pod'):
        p=obj['pod']
        if p['phase']=='lift':
            return 'carrier'
        return 'guide' if p['armed'] else 'takeover'
    if obj.get('rays'):
        return 'ray'
    if obj.get('lens'):
        return 'echo' if obj['lens'].get('echo') else 'crystal'
    if obj.get('hook'):
        return 'crab' if obj['hook'].get('crab') else 'hook'
    if obj.get('truck'):
        return 'collision' if obj.get('hazard') else obj['truck']['status']
    return None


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
    objective_ids=set()
    cdp=page.context.new_cdp_session(page) if args.watch_mission and mobile else None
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
            if args.direct and (optional or testid.startswith('draft-choice-') or testid=='btn-claim-roulette'):
                # Resolve the live hit point once. When software compositing is
                # saturated, Playwright's post-tap navigation wait can exceed the
                # whole turn even though a draft was already consumed.
                point=target.evaluate("""el=>{
                  const box=el.getBoundingClientRect();
                  const x=box.left+box.width*.5,y=box.top+box.height*.5;
                  return !el.disabled && el.contains(document.elementFromPoint(x,y)) ? [x,y] : null;
                }""",timeout=700 if optional else 14000)
                if point:
                    (page.touchscreen.tap if mobile else page.mouse.click)(*point)
                elif optional:
                    log("control-covered",target=testid)
                else:
                    (target.tap if mobile else target.click)(timeout=20000)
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
        first=page.evaluate(STATUS,args.watch_mission)
        assert page.evaluate(API+".getState().stageNumber") == args.stage
        if args.route:
            assert first['route']==args.route, first
        page.evaluate(OBSERVE,args.archive_boss)
        log('start',stage=args.stage,version=browser.version,state=first)
        wave=-1
        while monotonic()-start<410:
            page.wait_for_timeout(150)
            s=page.evaluate(STATUS,args.watch_mission)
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
            obj=s.get('objective')
            if obj and (obj.get('sw') or {}).get('choice'):
                snap('53-selected',s)
            if obj and obj.get('uncouple'):
                snap('54-unhook',s)
            if obj and obj.get('magnet'):
                snap('53-magnet',s)
            if obj and obj.get('splash'):
                snap('54-'+('catch' if obj['splash']['ok'] else 'escape'),s)
            if obj and obj.get('burst'):
                snap('54-'+('blast' if obj['burst']['armed'] else 'supply'),s)
            key=mission_key(obj)
            if key:
                vehicle=obj.get('truck') or {}
                mine=obj.get('mine')
                pod=obj.get('pod')
                point=obj.get('aim')
                if point and (mine or point['id'] not in objective_ids) and not preview:
                    objective_ids.add(point['id'])
                    x,y=point['x'],point['y']
                    if mobile:
                        cdp.send("Input.dispatchTouchEvent",dict(type="touchStart",touchPoints=[dict(x=x,y=y)]))
                    else:
                        page.mouse.move(x,y)
                        page.mouse.down()
                    try:
                        aim=page.evaluate(API+'.getState().manualAim')
                        log('aim',key=key,target=point,actual=aim,t=s['t'])
                        snap('52-'+key,s)
                        if key in ('switch','coupling','scrap'):
                            try:
                                page.wait_for_function('''([id,key,t])=>{
                                  const r=window.__FENCEFALL_API__.getState();
                                  const f=r.systems.frontier;
                                  return !f||r.time>t+1.21||r.phase!=='playing'||r.paused||
                                    r.eliteRoulette||r.draft||(key==='switch'&&(!f.turnout||f.turnout.choice))||
                                    (key==='scrap'&&!f.scraps.some(a=>a.id===id))||
                                    (key==='coupling'&&!f.train?.wings.some(a=>a.id===id&&a.status==='linked'));
                                }''',arg=[point['id'],key,s['t']],timeout=8000)
                            except UiTimeout:
                                log('input_timeout',target=point)
                        elif pod:
                            try:
                                page.wait_for_function('''([id,key,t])=>{
                                  const r=window.__FENCEFALL_API__.getState();
                                  const p=r.systems.frontier?.pod;
                                  return !p||p.id!==id||r.time>t+1.17||r.phase!=='playing'||r.paused||
                                    r.eliteRoulette||r.draft||(key==='takeover'&&p.armed)||
                                    (key==='carrier'&&p.phase!=='lift');
                                }''',arg=[pod['id'],key,s['t']],timeout=6000)
                            except UiTimeout:
                                log('input_timeout',target=point)
                        elif mine:
                            # Keep a real finger down through an approaching wave.
                            # A draft, roulette or entry interrupts the gesture.
                            try:
                                page.wait_for_function('''id=>{
                                  const r=window.__FENCEFALL_API__.getState();
                                  return r.phase!=='playing'||r.paused||r.eliteRoulette||r.draft||
                                    r.systems.waves?.approach||r.systems.frontier?.mine?.id!==id;
                                }''',arg=point['id'],timeout=12000)
                            except UiTimeout:
                                log('input_timeout',target=point)
                        else:
                            page.wait_for_timeout(260)
                    finally:
                        if mobile:cdp.send("Input.dispatchTouchEvent",dict(type="touchEnd",touchPoints=[]))
                        else:page.mouse.up()
                    continue
                if key in ('safe','lost','hook','crab','collision','ray','echo','crystal','carrier','guide','takeover'):
                    snap('50-'+key,s)
                if vehicle.get('repairTimer',0)>0:
                    snap('54-repair',s)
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
            use_boost=not b or b.get('alarm') or s['fence']<5000
            if obj:
                truck=obj.get('truck')
                lens=obj.get('lens')
                use_boost=obj.get('hook') or obj.get('hazard') or (truck and 0<truck['hp']<truck['maxHp']) or (lens and not lens.get('strong'))
            if not preview and s['charge']>=100 and use_boost:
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
    for opt in ['desktop','trial','static','chain','archive-boss','direct','capture-notices','watch-mission']:
        parser.add_argument('--'+opt,action='store_true')
    args=parser.parse_args()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
             args=['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking'])
        play(browser,args)
        browser.close()
