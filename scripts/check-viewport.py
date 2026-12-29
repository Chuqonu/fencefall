"""Audit a local standalone game using viewport changes and trusted taps/clicks.
No profile, server or network access. All storage belongs to this test.
"""
import argparse
from pathlib import Path
import json
import runpy
import os
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
game=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
API=game['API']

LAYOUT="""()=>{
 const a=window.__FENCEFALL_API__,r=a.getState(),u=a.getUI(),w=innerWidth,h=innerHeight;
 const result={width:w,height:h,screen:u.screen,phase:r?.phase,paused:r?.paused,stage:r?.stageNumber,
   time:r?.time,backend:getRenderStats()?.backend,boxes:{},overflow:[],blocked:[],outside:[],overlap:[]};
 const visible=e=>!!e?.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 const rect=e=>{const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height].map(n=>Math.round(n))};
 const testid=s=>document.querySelector('[data-testid="'+s+'"]');
 const track=['btn-start','btn-close-modal-stages','btn-speed-cycle','btn-pause','btn-overdrive',
  'field-frame','aim-map-card','aim-map','hud-boss-banner','hud','hud-skill-bar','hud-medal','hud-frontier','hud-fence','hud-xp','hud-wave',
  'btn-pause-resume','btn-pause-restart','btn-pause-sound','btn-fight-menu','btn-replace-run','btn-keep-run',
  'hud-skill-slot-0','hud-skill-slot-4','btn-draft-reroll','draft-choice-0','draft-choice-1','draft-choice-2',
  'btn-claim-roulette','desktop-side-wing','screen-nav','btn-screen-menu','btn-screen-armory','btn-screen-gems',
  'btn-tactics','btn-auto-equip','btn-auto-synth-gems','btn-quick-patrol','btn-quick-stages','btn-gem-autofill'];
 for(const id of track) {
   const el=testid(id);
   if(!visible(el))continue;
   const [x,y,bw,bh]=rect(el);
   result.boxes[id]=[x,y,bw,bh];
   if(x< -2||x+bw>w+2||y< -2||y+bh>h+2)result.outside.push(id);
   else if(el.tagName==='BUTTON' && !el.disabled && !el.contains(document.elementFromPoint(x+bw*.5,y+bh*.5)))result.blocked.push(id);
 }
 const elements=document.querySelectorAll('.hud button,.hud-row-main,.hud-wave-meta,.boss-banner,.ff-signals,.ff-hud-cue,.overdrive-btn,'+
   '.ff-choice,.ff-draft-list,.ff-choice-title,.ff-draft-head-row,.ff-draft-drawer,.ff-draft-item,.skill-bar,.sk-slot,.m-intel-roster,'+
   '.ff-lobby-hero,.ff-lobby-cta-zone,.ff-prep-row button,.ff-deploy-cluster,.m-quick-btn,.m-starter,.m-starter-cta,.tab-btn,'+
   '.ff-pause-card,.ff-pause-card button,.ff-roulette-modal,.ff-dialog-head,.ff-dialog-foot,.m-stack,.menu-root,.bottom-nav,.topbar,'+
   '.m-lobby-modal,.ff-dialog-scroll,.m-card,.m-skill-card,.ff-supply-card,.ff-draft-guide,.ff-gem-tabs,.ff-bag-page');
 for(const e of elements)if(visible(e)&&e.clientWidth&&e.scrollWidth>e.clientWidth+3)
   result.overflow.push([e.dataset.testid||e.className,e.scrollWidth-e.clientWidth]);
 const pairs=[
   ['btn-speed-cycle','btn-overdrive'],['btn-pause','hud-boss-banner'],['btn-pause','hud-xp'],
   ['hud-skill-bar','hud-boss-banner'],['hud-skill-bar','hud-frontier'],['hud-skill-bar','btn-overdrive'],
   ['hud-skill-bar','btn-speed-cycle'],['hud-skill-bar','hud-xp'],['hud-boss-banner','hud-frontier'],
   ['field-frame','aim-map-card'],['btn-overdrive','aim-map-card'],['btn-speed-cycle','aim-map-card'],
   ['aim-map-card','hud-boss-banner'],['aim-map-card','hud-frontier'],['aim-map-card','hud-medal'],
   ['btn-overdrive','desktop-side-wing'],['btn-speed-cycle','desktop-side-wing'],['btn-start','screen-nav'],
 ];
 if(w>=550&&w>h*1.28)for(const id of ['hud-skill-bar','hud','btn-overdrive','btn-speed-cycle','hud-frontier'])
   pairs.push(['field-frame',id]);
 for(const [i,j] of pairs) {
   const b=result.boxes[i],c=result.boxes[j];if(!b||!c)continue;
   if(Math.min(b[0]+b[2],c[0]+c[2])-Math.max(b[0],c[0])>2 &&
      Math.min(b[1]+b[3],c[1]+c[3])-Math.max(b[1],c[1])>2)result.overlap.push([i,j]);
 }
 return result;
}"""

def check(browser,a):
    sizes=[tuple(map(int,x.split('x'))) for x in a.sizes.split(',')]
    fixture=game['synthetic'](a.stage,a.lang,a.renderer,a.fixture)
    if a.slots:fixture=json.loads(a.slots.read_text())
    if fixture:
        data=fixture['fencefall.v1.profile']
        data['settings']['reducedMotion']=not a.motion
        data['settings']['language']=data['language']=a.lang
        data['settings']['renderer']=a.renderer
        if a.stage==1 and not a.fixture and not a.slots:
            data['starterClaimed']=False
    out=a.out
    out.mkdir(exist_ok=True,parents=True)
    page,errors=game['context'](browser,a.dist,not a.desktop,a.lang,a.renderer,fixture,*sizes[0],a.static)
    page.set_default_timeout(9500)
    tid=page.get_by_test_id
    samples={}
    events=[]
    def snap(name,delay=230):
        page.wait_for_timeout(delay)
        sample=page.evaluate(LAYOUT)
        samples[name]=sample
        msgs=['overlap '+str(sample['overlap'])] if sample['overlap'] else []
        if sample['overflow']:msgs.append('wider '+str(sample['overflow'])[:154])
        if 'btn-start' in sample['outside'] or 'btn-start' in sample['blocked']:msgs.append('START HIDDEN')
        print(name,sample['phase'],sample['paused'],*msgs,flush=True)
        page.screenshot(path=out/(name+'.png'))
        return sample
    def rotate(tag):
        for w,h in [*sizes[1:],sizes[0]]:
            page.set_viewport_size(dict(width=w,height=h))
            snap(f'{tag}-{w}x{h}',350)
    def click(key):
        loc=tid(key)
        (loc.click if a.desktop else loc.tap)()
        events.append(key)
    def now():
        return game['state'](page)
    def aim_map():
        target=tid('aim-map')
        target.wait_for()
        page.wait_for_function('document.querySelector(".ff-map-surface").width>1')
        box=target.bounding_box()
        if not a.desktop:session=page.context.new_cdp_session(page)
        def pointer(action,x,y):
            if a.desktop:
                page.mouse.move(x,y)
                if action=='Start':page.mouse.down()
                if action=='End':page.mouse.up()
            else:session.send('Input.dispatchTouchEvent',dict(type='touch'+action,touchPoints=[] if action in ['End','Cancel'] else [dict(x=x,y=y)]))
        def point(action,u,v):
            pointer(action,box['x']+box['width']*u,box['y']+box['height']*v)
            aim=page.evaluate(API+'.getState().manualAim')
            events.append(dict(source='map',action=action,u=u,v=v,aim=aim))
            assert aim['active']==(action not in ['End','Cancel']),events[-1]
            if aim['active']:
                assert abs(aim['x']-round(u*360))<=max(4,360/box['width']),(aim,box)
                assert abs(aim['y']-round(v*512))<=max(8,512/box['height']),(aim,box)
        point('Start',.2,.35)
        point('Move',.71,.65)
        snap('03b-map',65)
        point('End',.71,.65)
        if not a.desktop:
            point('Start',.5,.85)
            point('Cancel',.5,.85)
        point('Start',.37,.72)
        page.set_viewport_size(dict(width=sizes[0][1],height=sizes[0][0]))
        page.wait_for_function('!'+API+'.getState().manualAim.active')
        pointer('End',10,10)
        assert not target.is_visible()
        page.set_viewport_size(dict(width=sizes[0][0],height=sizes[0][1]))
        page.wait_for_timeout(220)
        assert not page.evaluate(API+'.getState().manualAim.active')

    def restore():
        click('btn-continue')
        page.wait_for_function(API+".getUI().screen==='battle'")
        if tid('btn-claim-roulette').is_visible():click('btn-claim-roulette')
        tid('btn-pause-resume').wait_for()
        assert now()['paused']
        for _ in range(3):
            if now()['speed']==1:break
            click('btn-pause-speed')
        snap('11-hold')
        click('btn-pause-resume')
        page.wait_for_function(API+".getState().enemies.some(e=>e.isBoss&&e.hp>0)",timeout=16000)
        entry=snap('12-spawn',50)
        if a.aim_map:
            # A loaded renderer may already have reached an upgrade screen
            # between first sight of the boss and the screenshot.
            for _ in range(15):
                observation=page.evaluate("""()=>{
                  const r=window.__FENCEFALL_API__.getState(),s=document.querySelector('.ff-map-surface');
                  const b=s.getBoundingClientRect(),boss=r.enemies.find(e=>e.isBoss && e.hp>0);
                  return {phase:r.phase,roulette:!!r.eliteRoulette && !r.eliteRoulette.resolved,
                    live:r.phase==='playing' && !r.paused && getComputedStyle(s).visibility!=='hidden',
                    box:[b.x,b.y,b.width,b.height],boss:boss?{x:boss.x,y:boss.y}:null};
                }""")
                if observation['roulette']:click('btn-claim-roulette')
                elif observation['phase']=='draft':click('draft-choice-0')
                elif observation['live'] and observation['boss']:break
                else:page.wait_for_timeout(70)
            assert observation['live'] and observation['boss'],observation
            m=observation['box']
            boss=observation['boss']
            x=m[0]+m[2]*boss['x']/360
            y=m[1]+m[3]*min(.98,max(.03,boss['y']/512))
            if a.desktop:
                page.mouse.move(x,y)
                page.mouse.down()
            else:
                cdp=page.context.new_cdp_session(page)
                cdp.send("Input.dispatchTouchEvent",{'type':'touchStart','touchPoints':[dict(x=x,y=y)]})
            shot=page.evaluate(API+'.getState().manualAim')
            events.append(dict(bossX=boss['x'],bossY=boss['y'],aim=shot))
            assert shot['active'] and abs(shot['x']-boss['x'])<5,(boss['x'],shot)
            snap('13-fire',170)
            if a.desktop:page.mouse.up()
            else:cdp.send("Input.dispatchTouchEvent",{'type':'touchEnd','touchPoints':[]})
            assert not page.evaluate(API+'.getState().manualAim.active')
        snap('14-active',680)
        for label in ['15-alert','16-check']:
            for i in range(5):
                if now()['phase']=='draft':click('draft-choice-0')
                if now()['roulette']:click('btn-claim-roulette')
                if tid('hud-frontier').is_visible():break
                page.wait_for_timeout(210)
            if label=='16-check' and a.aim_map:
                active=page.evaluate('''()=>{
                    const s=window.__FENCEFALL_API__.getState(),e=s.enemies.find(e=>e.isBoss && e.hp>0);
                    return s.phase==='playing'&&e?{x:e.x,y:e.y,hp:e.hp}:null;
                }''')
                if active:
                    x=m[0]+m[2]*active['x']/360
                    y=m[1]+m[3]*min(.97,max(.02,active['y']/512))
                    if a.desktop:
                        page.mouse.move(x,y)
                        page.mouse.down()
                    else:cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[dict(x=x,y=y)]})
                    snap(label,200)
                    events.append(dict(follow=active,aim=page.evaluate(API+'.getState().manualAim')))
                    if a.desktop:page.mouse.up()
                    else:cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
                    assert not page.evaluate(API+'.getState().manualAim.active')
                    continue
            snap(label,250)
        if a.strict:
            for name,s in samples.items():
                if name=='11-hold' or s['phase']!='playing':continue
                assert not s['overlap'],(name,s['overlap'])
                assert not {'hud-boss-banner','aim-map-card','hud-skill-bar','btn-speed-cycle','btn-overdrive'}.intersection(s['outside']),(name,s['outside'])
    try:
        if a.slots:
            restore()
            assert not errors,errors
            return
        snap('00-first')
        rotate('01-menu')
        if a.menu:
            for name in ['armory','gems','skills','codex','menu']:
                click('btn-screen-'+name)
                rotate('02-'+name)
            click('btn-screen-menu') if not tid('btn-start').is_visible() else None
        if not a.battle:return
        click('btn-start')
        page.wait_for_function(API+".getUI().screen==='battle'&&"+API+".getState()?.time>0")
        snap('03-play',100)
        if a.aim_map:aim_map()
        if now()['phase']=='playing':
            click('btn-pause')
            snap('04-paused')
            if a.controls:
                click('btn-pause-sound')
                click('btn-pause-sound')
                click('btn-pause-restart')
                snap('04b-restart')
                click('btn-keep-run')
            click('btn-pause-resume')
        page.wait_for_function("document.querySelector('[data-testid=draft-choice-0]')",timeout=50000)
        snap('05-choice')
        if a.rotate_draft:rotate('05-choice')
        click('draft-choice-0')
        snap('06-return',100)
        if now()['phase']=='playing':
            click('btn-speed-cycle')
            if a.controls:
                box=tid('field-frame').bounding_box()
                x=box['x']+box['width']*.68
                y=box['y']+box['height']*.47
                if a.desktop:
                    page.mouse.move(x,y)
                    page.mouse.down()
                else:
                    s=page.context.new_cdp_session(page)
                    s.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[dict(x=x,y=y)]})
                aim=page.evaluate(API+'.getState().manualAim')
                events.append(dict(aim=aim))
                assert aim['active'] and aim['x']>180
                snap('07-target',80)
                if a.desktop:page.mouse.up()
                else:s.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
                assert not page.evaluate(API+'.getState().manualAim.active')
            rotate('08-play')
        if a.strict:
            for key,v in samples.items():
                if key.startswith(('00-','01-','02-menu')):
                    assert 'btn-start' in v['boxes'],key
                    assert 'btn-start' not in v['outside']+v['blocked'],(key,v)
                if key.startswith(('03-','06-','07-','08-')) and v['phase']=='playing':
                    assert not v['overlap'],(key,v)
                    assert not {'btn-overdrive','btn-pause','btn-speed-cycle','hud-skill-bar'}.intersection(v['outside']),(key,v)
        assert not errors,errors
    except Exception as ex:
        print('Stopped',events[-5:],str(ex)[:290],errors[:3],flush=True)
        snap('failed',5)
        raise
    finally:
        (out/'report.json').write_text(json.dumps(dict(samples=samples,events=events,errors=errors),
                                                    ensure_ascii=False,indent=2))
        page.context.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--dist',type=Path,default=ROOT/'dist')
    ap.add_argument('--fixture',type=Path)
    ap.add_argument('--slots',type=Path,help='Offline final-wave sample from make-battle-sample.mjs --at-wave=20')
    ap.add_argument('--stage',type=int,default=1)
    ap.add_argument('--lang',choices=['zh','en'],default='zh')
    ap.add_argument('--renderer',choices=['webgl2','canvas2d'],default='canvas2d')
    ap.add_argument('--sizes',default='844x390,568x320,667x375,932x430,390x844')
    for flag in ['desktop','static','battle','menu','motion','controls','strict','rotate-draft','aim-map']:
        ap.add_argument('--'+flag,action='store_true')
    a=ap.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        check(b,a)
        b.close()
