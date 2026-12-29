"""End-to-end, earned-resource campaign in the shipped browser build.

All gameplay and purchases use real inputs. Only read-only telemetry and
synthetic local saves are injected/retrieved. No time override or external
requests. Use --resume for a previously written test checkpoint.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import runpy
import time
from playwright.sync_api import sync_playwright,TimeoutError as UiTimeout

ROOT=Path(__file__).resolve().parents[1]
PLAY=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
API='window.__FENCEFALL_API__'
PROFILE='fencefall.v1.profile'
RUN='fencefall.v1.run'

SUMMARY="""()=>{
 const a=window.__FENCEFALL_API__,p=a.getProfile(),r=a.getState(),ui=a.getUI();
 return {
   screen:ui.screen,warning:ui.saveIssue,highest:p.campaign.highestCleared,
   selected:p.campaign.selectedStage,cmd:p.commander.level,wall:p.bastion.level,
   slots:p.gear.slotLevels,skills:p.skills,gear:p.gear.bag.length,gems:p.gems.bag.length,
   active:p.doctrines?.active,medals:Object.values(p.doctrines?.routes||{}).reduce((n,d)=>n+d.stages.length,0),
   stars:Object.values(p.campaign.stars).reduce((a,b)=>a+b,0),
   mastered:Object.keys(p.blueprints?.mastered||{}).length,frontier:p.campaign.frontierMedals?.length,
   money:p.currencies,settled:p.settledRuns?.length,renderer:getRenderStats().backend,
   storedRun:r?.runId,heap:performance.memory?.usedJSHeapSize,nodes:document.getElementsByTagName('*').length,
 };
}"""
BATTLE="""()=>{
 const a=window.__FENCEFALL_API__,r=a.getState();
 if(!r) return {screen:a.getUI().screen};
 const choices=Array.from(document.querySelectorAll('.ff-choice[data-index]'));
 return {screen:a.getUI().screen,stage:r.stageNumber,seed:r.seed,phase:r.phase,wave:r.wave.current,
  entry:a.getUI().entryPacing,paused:r.paused,hidden:r.hiddenPaused,speed:r.speed,time:r.time,
  hp:r.fence.hp,od:r.overdrive.charge,uses:r.overdrive.uses,actors:r.enemies.length,
  alive:r.enemies.filter(m=>m.hp>0).length,roulette:!!r.eliteRoulette,
  route:r.metaStats.doctrine?.id,options:r.draft?.options?.map(c=>({id:c.id,tier:c.tier,skillId:c.skillId})),
  chain:document.querySelector('[data-testid="toggle-chain"]')?.getAttribute('aria-pressed'),
  buttons:choices.map(e=>({idx:Number(e.dataset.index),tracked:e.classList.contains('is-tracked'),
   extra:[...e.querySelectorAll('.ff-chain-line')].map(i=>i.dataset.cardId)})),
  cue:document.querySelector('[data-testid="hud-frontier"]:not([hidden])')?.dataset.tone,
 };
}"""
REPORT="""()=>{
 const r=window.__FENCEFALL_API__.getState(),s=r.settlement;
 return {id:r.runId,stage:r.stageNumber,seed:r.seed,outcome:s?.result||r.phase,stars:s?.stars||0,
    wave:r.wave.current,time:r.time,hp:r.fence.hp,maxHp:r.fence.maxHp,uses:r.overdrive.uses,stats:r.stats,
    kills:r.kills,meta:{attack:r.metaStats.baseAtk,power:r.metaStats.combatPower,style:r.metaStats.doctrine?.id},
    skills:r.learnedSkills,picks:r.upgrades,score:r.skillDamage,coins:s?.coins,solvent:s?.washSolvent,
    doctrine:s?.doctrine,frontier:s?.frontier,mastered:s?.masteredCards,first:s?.isFirstClear,
    partDrops:s?.gearDrops?.length,gemDrops:s?.gemDrops?.length};
}"""

class Journey:
    def __init__(self,browser,args):
        self.args=args
        self.out=args.out
        self.out.mkdir(parents=True,exist_ok=True)
        self.started=time.monotonic()
        self.actions=[]
        self.stage=1
        self.attempt=1
        self.mobile=not args.desktop
        self.fixture=json.loads(args.resume.read_text()) if args.resume else None
        self.page,self.errors=PLAY['context'](browser,args.dist,self.mobile,args.lang,
            args.renderer,self.fixture,args.width,args.height,False)
        self.page.set_default_timeout(14000)
        self.tid=self.page.get_by_test_id
        self.digest=hashlib.sha256((args.dist/'index.html').read_bytes()).hexdigest()
        self.log('open',revision=self.digest,version=browser.version,settings={k:str(v) for k,v in vars(args).items()})

    def log(self,kind,**fields):
        record=dict(kind=kind,wall=round(time.monotonic()-self.started,3),stage=self.stage,
                    attempt=self.attempt,**fields)
        with (self.out/'journey.jsonl').open('a',encoding='utf-8') as f:
            f.write(json.dumps(record,ensure_ascii=False)+'\n')
        print(kind,self.stage,self.attempt,record['wall'],fields.get('report',{}).get('outcome',''),flush=True)

    def screen(self,name):
        self.page.wait_for_function(API+".getUI().screen==="+json.dumps(name))

    def snapshot(self,label):
        name=f"{self.stage:03d}-{self.attempt}-{label}.png"
        self.page.screenshot(path=self.out/name,timeout=10000)

    def profile(self):
        return self.page.evaluate(SUMMARY)

    def present(self,name):
        return self.tid(name).is_visible()

    def click(self,name,deadline=8500):
        button=self.tid(name)
        action=button.tap if self.mobile else button.click
        try:
            action(timeout=deadline)
        except UiTimeout:
            if deadline<2000: raise
            # Touch scroll the same container if a fixed dock covers a button.
            button.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
            action(timeout=3500)
        self.actions.append(name)

    def close_toast(self):
        if self.present('btn-toast-close'):
            try:
                self.click('btn-toast-close',1000)
            except UiTimeout:
                if self.present('btn-toast-close'):raise

    def store(self,key,archive=False):
        slot=self.page.evaluate("""([pk,rk])=>Object.fromEntries([pk,rk].filter(k=>localStorage.getItem(k))
          .map(k=>[k,JSON.parse(localStorage.getItem(k))]))""",[PROFILE,RUN])
        assert PROFILE in slot
        p=slot[PROFILE]
        assert p['campaign']['highestCleared']==self.profile()['highest']
        raw=json.dumps(slot,separators=(',',':'),ensure_ascii=False)
        dest=self.out/(key+'.json')
        temp=dest.with_suffix('.tmp')
        temp.write_text(raw)
        temp.replace(dest)
        if archive:
            (self.out/f'{self.stage:03d}-{key}.json').write_text(raw)
        return len(raw.encode())

    def setup(self):
        s=self.profile()
        self.stage=s['highest']+1
        if self.args.resume:
            assert s['selected']==self.stage or self.stage>self.args.until,s
        if not self.args.resume:
            self.snapshot('untouched')
            self.click('btn-topbar-settings')
            settings=self.page.evaluate(API+'.getProfile().settings')
            if settings.get('language')!=self.args.lang:self.click('lang-'+self.args.lang)
            if settings['sound']:self.click('settings-btn-sound')
            if not settings.get('reducedMotion'):self.click('btn-reduced-motion')
            if settings.get('renderer')!=self.args.renderer:self.click('btn-renderer-'+self.args.renderer)
            self.click('btn-screen-menu')
            if self.present('btn-claim-starter'):
                self.click('btn-claim-starter')
                self.close_toast()
        self.page.wait_for_function('getRenderStats().backend==='+json.dumps(self.args.renderer))
        self.screen('menu')
        self.log('setup',profile=self.profile(),actions=self.actions[:])
        self.actions.clear()

    def collect(self):
        if self.present('btn-collect-ready'):
            self.click('btn-collect-ready')
            self.click('btn-claim-confirm')
            self.tid('claim-review').wait_for(state='detached')
            self.close_toast()

    def train(self,item,step=5):
        button='btn-training-'+item
        if not self.present(button) or not self.tid(button).is_enabled():return
        self.click(button)
        if step!=5:self.click('train-'+str(step))
        if self.tid('btn-train-apply').is_enabled():
            self.click('btn-train-apply')
            self.close_toast()
        else:
            self.click('btn-train-cancel')

    def loadout(self):
        if not self.present('btn-tactics'):return
        self.click('btn-tactics')
        # Use the suggested tactic except when trying to recover from a loss.
        ids=['breach','arc','guard']
        suggested=self.page.locator('.ff-plan-tab').evaluate_all("""a=>{
          const suggest=a.find(b=>/推荐|Suggested/.test(b.innerText));
          return suggest?.dataset.route;
        }""")
        style=suggested or self.profile()['active'] or 'breach'
        if self.attempt>1:style=ids[(ids.index(style)+self.attempt-1)%3]
        self.click('route-'+style)
        if self.attempt>1 and self.tid('mod-0-1').is_enabled():self.click('mod-0-1')
        self.click('btn-tactics-apply')

    def invest(self):
        self.screen('menu')
        before=self.profile()
        if self.stage>1:self.loadout()
        self.click('btn-screen-armory')
        funds=self.profile()['money']
        if funds['keys']>0 or funds['diamonds']>=180:
            self.click('armory-tab-crates')
            for i in range(12):
                f=self.profile()['money']
                if f['keys']:
                    tier,size='ordinary',10 if f['keys']>=10 else 1
                elif f['diamonds']>=180:
                    tier,size='radiant',10 if f['diamonds']>=1800 else 1
                else:break
                key=f'btn-open-crate-{tier}-{size}'
                if not self.tid(key).is_enabled():break
                self.click(key)
                if self.present('crate-review'):
                    # Confirm the planned diamond spend. Keep the currency
                    # if this trip would convert gear, gems, or overflow caps.
                    if self.page.locator('[data-testid=crate-review] .ff-salvage-warning').count():
                        self.click('crate-cancel')
                        break
                    self.click('crate-confirm')
                if self.present('btn-close-crate-pull'):self.click('btn-close-crate-pull')
                self.close_toast()
            self.click('armory-tab-gear')
        if self.tid('btn-auto-equip').evaluate("e=>e.classList.contains('btn-emerald')"):
            self.click('btn-auto-equip')
            self.click('btn-fit-apply')
            self.close_toast()
        if self.stage%10==1 and self.stage>1:
            self.click('btn-salvage-lower')
            if self.present('btn-salvage-apply'):self.click('btn-salvage-apply')
            self.close_toast()
        self.click('btn-screen-gems')
        if self.stage>6 and self.stage%5==1 and self.present('btn-auto-synth-gems'):
            self.click('btn-auto-synth-gems')
            if self.present('btn-synth-apply'):
                if self.tid('btn-synth-apply').is_enabled():
                    self.click('btn-synth-apply')
                    self.click('btn-synth-done')
                else:self.click('btn-synth-cancel')
            self.close_toast()
        self.click('btn-gem-autofill')
        if self.present('btn-gem-fit-apply'):
            if self.tid('btn-gem-fit-apply').is_enabled():self.click('btn-gem-fit-apply')
            else:self.click('btn-gem-fit-cancel')
        self.close_toast()
        self.click('btn-screen-skills')
        budget=self.profile()
        target=min(31,2+round(self.stage*.26))
        for skill in ['gun','thermobaric','electro_pierce','dry_ice','cyclone','high_energy_ray']:
            if budget['skills'].get(skill,0)<target:
                self.train(skill)
        self.click('btn-screen-menu')
        if budget['wall']<budget['cmd']*.85:
            self.click('btn-open-bastion')
            self.train('wall',10 if self.stage>=20 else 5)
            self.click('btn-bastion-back')
        if min(budget['slots'].values())<budget['cmd']:
            self.click('btn-screen-armory')
            self.train('squad',150)
            self.click('btn-screen-menu')
        after=self.profile()
        assert after['selected']==self.stage,(after,self.stage)
        assert not after['warning'],after['warning']
        self.log('invest',before=before,after=after,actions=self.actions[:])
        self.actions.clear()

    def fight(self,start):
        begin=time.monotonic()
        self.click(start)
        self.screen('battle')
        taken=[]
        actor_peak=0
        waves=[]
        paused=False
        speed=0
        overload=0
        pulse=begin+40
        last_shape=None
        repeat=0
        while time.monotonic()-begin<420:
            self.page.wait_for_timeout(160)
            s=self.page.evaluate(BATTLE)
            assert s.get('stage')==self.stage,(s,self.stage)
            actor_peak=max(actor_peak,s['actors'])
            if time.monotonic()>=pulse:
                self.log('pulse',s=s,tail=self.actions[-5:],inputs=len(self.actions))
                pulse=time.monotonic()+40
            shape=(s['phase'],s['wave'],s['time'],s.get('options'),s.get('chain'),s['paused'])
            repeat=repeat+1 if shape==last_shape else 0
            last_shape=shape
            if repeat>32:
                self.log('no-progress',s=s,tail=self.actions[-12:])
                raise AssertionError('Neither time nor choices advanced')
            if s['time']>360 and s['screen']=='battle':
                self.log('stalled',s=s,enemies=self.page.evaluate(API+'.getState().enemies.slice(-5)'))
                raise AssertionError('Six minutes of game time without a settlement')
            if s['screen']=='results':
                result=self.page.evaluate(REPORT)
                assert result['outcome'] in ('victory','defeat'),result
                result.update(waves=waves,elapsed=round(time.monotonic()-begin,2),
                              choices=taken,peak=actor_peak,inputs=len(self.actions),late=overload)
                return result
            if s['phase'] in ('victory','defeat'):continue
            if s['roulette']:
                self.click('btn-claim-roulette')
                continue
            if s.get('options'):
                if s.get('chain')=='false':
                    self.click('toggle-chain')
                    self.page.locator('.ff-choice[data-chain]').first.wait_for()
                    s=self.page.evaluate(BATTLE)
                pick=PLAY['choose'](s['options'],s.get('route'))
                tracked=[b['idx'] for b in s['buttons'] if b['tracked']]
                if tracked:pick=tracked[0]
                moves=next((b['extra'] for b in s['buttons'] if b['idx']==pick),[])
                taken.append([s['options'][pick]['id'],*moves])
                self.click('draft-choice-'+str(pick))
                continue
            if s['paused'] or s['hidden']:
                self.click('btn-pause-resume')
                continue
            if not waves or s['wave']!=waves[-1][0]:
                if s['wave'] in (1,10,20):
                    self.log('wave',wave=s['wave'],seed=s['seed'],game_time=s['time'],hp=s['hp'])
                waves.append([s['wave'],round(s['time'],2),s['hp'],s['actors']])
                if self.stage in self.args.shots and s['wave'] in (3,12,20):
                    self.snapshot('w'+str(s['wave']))
            try:
                if s['speed']<3 and not s['entry']:
                    self.click('btn-speed-cycle',900)
                    speed+=1
                    assert speed<8
                elif s['od']>=100 and self.tid('btn-overdrive').is_enabled():
                    self.click('btn-overdrive',900)
                elif not paused and self.stage in self.args.shots and s['wave']==8:
                    self.click('btn-pause',900)
                    paused=True
            except UiTimeout:
                overload+=1
                if overload>12:raise
            if self.errors:raise AssertionError(self.errors[-3:])
        raise AssertionError('No settlement by 420s')

    def run(self):
        self.setup()
        if self.stage>self.args.until:return
        if not self.args.resume or self.args.reinvest:
            self.invest()
        start='btn-start'
        while self.stage<=self.args.until:
            result=self.fight(start)
            profile=self.profile()
            assert not profile['warning'],profile['warning']
            assert not self.errors,self.errors
            won=result['outcome']=='victory'
            assert profile['highest']==self.stage-int(not won),profile
            if self.stage in self.args.shots or not won:
                self.page.wait_for_timeout(400)
                self.snapshot('won' if won else 'lost')
            self.log('battle',report=result,profile=profile)
            self.actions.clear()
            self.collect()
            if not won:
                if self.attempt>=self.args.attempts:raise AssertionError('Retry budget reached')
                self.attempt+=1
            else:
                self.attempt=1
            settle=self.profile()
            larger=not won or self.stage<6 or self.stage%5==0 or self.stage==self.args.until
            size=self.store('latest',archive=won and self.stage%10==0)
            self.log('saved',size=size,profile=settle,actions=self.actions[:])
            self.actions.clear()
            if won and self.stage==self.args.until:
                self.snapshot('end')
                self.log('complete',errors=self.errors)
                return
            if won:self.stage+=1
            if larger:
                self.click('btn-results-menu')
                self.screen('menu')
                if self.stage%20==1:
                    self.page.reload()
                    self.tid('btn-start').wait_for()
                    assert self.profile()['selected']==self.stage
                    self.log('reloaded',profile=self.profile())
                if not won and self.attempt==3:
                    self.click('btn-quick-patrol')
                    if self.present('btn-quick-sweep') and self.tid('btn-quick-sweep').is_enabled():
                        self.click('btn-quick-sweep')
                        self.close_toast()
                    self.click('btn-close-modal-patrol')
                self.invest()
                start='btn-start'
            else:
                start='btn-next-stage'

    def test(self):
        try:
            self.run()
        except Exception as exc:
            self.log('interrupted',actions=self.actions[-30:],errors=self.errors[-12:],last=str(exc)[:850])
            try:
                self.log('diagnosis',profile=self.profile(),s=self.page.evaluate(BATTLE))
            except Exception as note:
                print('Stopped page',str(note)[:140],flush=True)
            try:
                self.snapshot('interrupted')
                self.store('interrupted')
                print(self.page.locator('body').inner_text()[-440:],flush=True)
            except Exception as note:
                print(str(note)[:160],flush=True)
            raise
        finally:
            self.page.context.close()

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts/journey')
    parser.add_argument('--resume',type=Path)
    parser.add_argument('--reinvest',action='store_true')
    parser.add_argument('--desktop',action='store_true')
    parser.add_argument('--renderer',choices=['canvas2d','webgl2'],default='canvas2d')
    parser.add_argument('--width',type=int)
    parser.add_argument('--height',type=int)
    parser.add_argument('--lang',choices=['en','zh'],default='zh')
    parser.add_argument('--until',type=int,default=260)
    parser.add_argument('--attempts',type=int,default=4)
    parser.add_argument('--shots',nargs='*',type=int,default=[1,5,10,35,50,66,100,150,199,200,201,210,220,230,240,250,260,261,270,280,290,300])
    args=parser.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        Journey(b,args).test()
        b.close()

if __name__=='__main__':
    main()
