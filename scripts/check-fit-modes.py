"""Spend-free comparison of safe vs tactic fitting. No online requests."""
from pathlib import Path
from subprocess import check_output
import os
import runpy
import json
import argparse
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
game=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
KEY='fencefall.v1.profile'

def sample(kind):
    code="""
import {createProfile} from './src/state.js';
import {GEAR_SLOTS} from './src/shared.js';
import {validateProfile} from './src/storage.js';
import {configureDoctrine} from './src/systems/doctrines.js';
import {createGearItem,equipGearItem,previewAutoEquipGear} from './src/systems/progression.js';
const p=createProfile('zh',{nowMs:1700000000000});
p.commander.level=10;
p.campaign.highestCleared=60;
if(!configureDoctrine(p,{id:'arc'}).ok)throw Error('doctrine');
const make=(slot,rarity='supreme')=>createGearItem(p,{slot,rarity});
const gun='vanguard_ballistics',wall='aegis_bastion';
if(KIND==='set') {
  for(const [idx,slot] of GEAR_SLOTS.entries()) {
    p.gear.bag.find(item=>item.id===p.gear.equipped[slot]).setId=idx<4?gun:wall;
    make(slot);
  }
  make('helmet','epic').setId=wall;
  make('pants','epic').setId=gun;
} else {
  const now=make('helmet');
  now.subAffixes=[{id:'sub_flat_atk',stat:'baseAtk',value:180}];
  equipGearItem(p,now.id);
  make('helmet').subAffixes=[{id:'sub_elem_ice',stat:'elem_ice',value:.30}];
  if(KIND==='paired')make('armor').subAffixes=[{id:'sub_flat_atk',stat:'baseAtk',value:180}];
}
if(!validateProfile(p).ok)throw Error('archive');
const safe=previewAutoEquipGear(p);
const route=previewAutoEquipGear(p,{mode:'route'});
console.log(JSON.stringify({p,safe,route}));
""".replace('KIND',json.dumps(kind))
    return json.loads(check_output(['node','--input-type=module','-e',code],cwd=ROOT))

def check(b,a):
    q=sample(a.case)
    p=q['p']
    p['settings']['language']=p['language']=a.lang
    p['settings']['renderer']=a.renderer
    p['settings']['reducedMotion']=True
    out=a.out
    out.mkdir(exist_ok=True,parents=True)
    page,errors=game['context'](b,a.dist,not a.desktop,a.lang,a.renderer,{KEY:p},a.width,a.height,a.static)
    page.set_default_timeout(10500)
    tid=page.get_by_test_id
    actions=[]
    samples={}
    def click(key):
        loc=tid(key)
        (loc.click if a.desktop else loc.tap)()
        actions.append(key)
    def snap(name):
        page.wait_for_timeout(140)
        page.screenshot(path=out/(name+'.png'))
        overflow=page.evaluate("""()=>[...document.querySelectorAll('dialog[open],dialog[open] button,.ff-dialog-scroll,.ff-fit-total,.ff-fit-stat,.ff-swap-row,.ff-swap-head')]
          .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2)
          .map(e=>[e.className,e.clientWidth,e.scrollWidth])""")
        samples[name]=overflow
        if overflow:print('overflow',name,overflow)
    def state():
        return page.evaluate("""()=>{
          const p=window.__FENCEFALL_API__.getProfile();
          return {funds:p.currencies,route:p.doctrines.active,gear:p.gear,random:p.metaRng,selected:p.campaign.selectedStage};
        }""")
    def dismiss():
        if tid('btn-toast-close').is_visible():click('btn-toast-close')
    def power():
        return int(tid('fit-power').get_attribute('data-value'))
    def verify(mode,undo=True):
        after=state()
        expected=before['gear']['equipped'].copy()
        for row in q[mode]['replacements']:expected[row['slot']]=row['to']
        assert after['gear']['equipped']==expected
        assert after['gear']['bag']==before['gear']['bag']
        assert after['funds']==before['funds'] and after['random']==before['random']
        if undo:
            dismiss()
            click('btn-fit-undo')
            assert state()==before
            dismiss()
            click('btn-auto-equip')
    try:
        click('btn-screen-armory')
        before=state()
        click('btn-auto-equip')
        assert tid('fit-preview').get_attribute('data-fit-mode')=='safe'
        snap('01-default')
        if a.case=='trade':
            assert not q['safe']['ok'] and tid('btn-fit-apply').is_disabled()
        else:
            assert power()==q['safe']['powerGain']
            assert power()>0
            if a.case=='set':
                assert not page.locator('.ff-resonance.is-loss').count()
            part='fit-part-'+('pants' if a.case=='set' else 'armor')
            click(part)
            assert tid('btn-fit-reset').is_visible() and tid('btn-fit-apply').is_disabled()
            assert state()==before
            if a.case=='set':assert page.locator('.ff-resonance.is-loss').count()
            if a.case=='paired':assert power()<0
            snap('02-blocked')
            click('btn-fit-route')
            assert power()==q['route']['powerGain']
            click('btn-fit-safe')
            assert tid(part).get_attribute('aria-pressed')=='false'
            assert tid('btn-fit-reset').is_visible()
            click('btn-fit-reset')
            assert tid(part).get_attribute('aria-pressed')=='true'
            assert power()==q['safe']['powerGain']
            click('btn-fit-apply')
            verify('safe')
            if a.case=='paired':
                click(part)
        click('btn-fit-route')
        assert tid('fit-preview').get_attribute('data-fit-mode')=='route'
        assert power()==q['route']['powerGain']
        if a.case=='trade':assert power()<0
        if a.case=='set':assert page.locator('.ff-resonance.is-loss').count()>=2
        snap('03-trade')
        assert state()==before
        click('btn-fit-cancel')
        assert state()==before
        click('btn-auto-equip')
        if a.case=='paired':click('fit-part-armor')
        click('btn-fit-route')
        click('btn-fit-apply')
        verify('route')
        if a.case=='trade':click('btn-fit-route')
        click('btn-fit-apply')
        final='route' if a.case=='trade' else 'safe'
        verify(final,False)
        page.reload()
        page.wait_for_function('window.getRenderStats?.().ready===true')
        verify(final,False)
        assert not errors and not any(samples.values()),(errors,samples)
        print(a.case,len(actions),q['safe']['powerGain'],q['route']['powerGain'],flush=True)
    except Exception as ex:
        print('Stopped',actions[-4:],str(ex)[:260],errors,flush=True)
        page.screenshot(path=out/'failure.png')
        raise
    finally:
        (out/'report.json').write_text(json.dumps(dict(actions=actions,safe=q['safe'],route=q['route'],
            errors=errors,samples=samples),ensure_ascii=False,indent=2))
        page.context.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--dist',type=Path,default=ROOT/'dist')
    ap.add_argument('--case',choices=['trade','paired','set'],default='set')
    ap.add_argument('--lang',choices=['zh','en'],default='zh')
    ap.add_argument('--renderer',choices=['webgl2','canvas2d'],default='canvas2d')
    ap.add_argument('--width',type=int)
    ap.add_argument('--height',type=int)
    ap.add_argument('--desktop',action='store_true')
    ap.add_argument('--static',action='store_true')
    a=ap.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        check(b,a)
        b.close()
