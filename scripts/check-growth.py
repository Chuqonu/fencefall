"""Exercise all paid actions using clicks/taps on a synthetic save. No network."""
import argparse
import json
import os
from pathlib import Path
from subprocess import check_output
import runpy
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
context=runpy.run_path(str(ROOT/"scripts/check-browser.py"))["context"]
API="window.__FENCEFALL_API__"
FIXTURE="""
import {buildLegacyProfile} from './scripts/simulation-fixtures.mjs';
import {createGemItem,getTargetWashOptions} from './src/systems/progression.js';
import {configureDoctrine} from './src/systems/doctrines.js';
import {validateProfile} from './src/storage.js';
const p=buildLegacyProfile(35,{highest:203,selected:35});
Object.assign(p.currencies,{coins:1300000,manuals:10000,wallMats:8000,blueprints:25000,washSolvent:160});
p.currency=p.currencies.coins;
for (const [i,slot] of Object.keys(p.gear.slotLevels).entries())p.gear.slotLevels[slot]=10+i;
p.skills.gun=11;
p.bastion.level=8;
configureDoctrine(p,{id:'breach'});
p.doctrines.routes.breach.stages=[1,2,3,4,5,201,202,203];
const gem=createGemItem(p,{rarity:'supreme',affixId:'crit_rate'});
const valid=validateProfile(p);
if(!valid.ok) throw Error(valid.reason);
const offer=getTargetWashOptions(p,gem.id).options.find(x=>x.affixId==='gun_pierce');
console.log(JSON.stringify({p,gemId:gem.id,offer}));
"""

def audit(browser,args):
    seed=json.loads(check_output(["node","--input-type=module","-e",FIXTURE],cwd=ROOT))
    p=seed['p']
    p["language"]=p["settings"]["language"]=args.lang
    p["settings"]["renderer"]=args.renderer
    page,errors=context(browser,args.dist,not args.desktop,args.lang,args.renderer,
                        {'fencefall.v1.profile':p},args.width,args.height,args.static)
    tid=page.get_by_test_id
    page.set_default_timeout(18000)
    report=[]
    out=args.out
    out.mkdir(parents=True,exist_ok=True)
    def snap(name):
        page.wait_for_timeout(350)
        page.screenshot(path=out/(name+".png"))
    def click(k):
        target=tid(k)
        (target.click if args.desktop else target.tap)()
    def snapshot():
        return page.evaluate("""() => {
          const p=window.__FENCEFALL_API__.getProfile();
          return {slots:p.gear.slotLevels,wall:p.bastion.level,gun:p.skills.gun,
            funds:p.currencies,gem:p.gems.bag.at(-1),route:p.doctrines.active,stage:p.campaign.selectedStage};
        }""")
    def costs():
        return page.locator('dialog[open] [data-cost]').evaluate_all("""els=>Object.fromEntries(
          els.map(el=>[el.dataset.cost,Number(el.querySelector('strong').dataset.amount)]))""")
    def check(pre,details):
        post=snapshot()
        assert details
        for key,amount in pre['funds'].items():
            assert post['funds'][key]==amount-details.get(key,0), (key,pre,post,details)
        return post
    def pay(key,name):
        old=snapshot()
        fee=costs()
        assert fee['coins']>0
        click(key)
        page.locator('dialog[open]').last.wait_for(state='detached')
        after=check(old,fee)
        report.append(dict(action=name,before=old,after=after,cost=fee))
        print(name,fee,flush=True)
        if tid('btn-toast-close').count() and tid('btn-toast-close').is_visible():
            click('btn-toast-close')
        return after
    try:
        initial=snapshot()
        assert initial['route']=='breach' and initial['stage']==35
        click('btn-screen-armory')
        snap('01-parts')
        click('btn-training-squad')
        click('train-150')
        snap('02-all-max-preview')
        click('btn-train-cancel')
        assert snapshot()==initial
        click('btn-training-squad')
        click('train-5')
        snap('03-all-preview')
        result=pay('btn-train-apply','squad')
        assert all(v==initial['slots'][k]+5 for k,v in result['slots'].items())
        click('paperdoll-slot-helmet')
        click('btn-training-helmet')
        click('train-10')
        snap('04-optics')
        single=pay('btn-train-apply','helmet')
        assert single['slots']['helmet']==result['slots']['helmet']+10
        click('btn-close-modal-part')
        click('btn-screen-skills')
        snap('05-skills')
        click('btn-training-gun')
        snap('06-gun-preview')
        result=pay('btn-train-apply','gun')
        assert result['gun']==initial['gun']+5
        click('btn-screen-menu')
        click('btn-open-bastion')
        click('btn-training-wall')
        click('train-10')
        snap('07-wall-preview')
        result=pay('btn-train-apply','wall')
        assert result['wall']==initial['wall']+10
        click('btn-bastion-back')
        click('btn-screen-gems')
        click('gem-item-'+seed['gemId'])
        snap('08-gem')
        click('btn-target-wash-'+seed['gemId'])
        snap('09-targets')
        click('target-gun_pierce')
        snap('10-refit-review')
        assert costs()==seed['offer']['cost']
        click('btn-target-back')
        assert snapshot()==result
        click('target-gun_pierce')
        updated=pay('btn-target-confirm','refit')
        assert updated['gem']['locked'] and updated['gem']['affixId']=='gun_pierce'
        assert updated['gem']['rarity']==initial['gem']['rarity']=='supreme'
        assert updated['gem']['value']==seed['offer']['value']
        snap('11-locked')
        assert tid('btn-target-wash-'+seed['gemId']).is_disabled()
        before=snapshot()
        page.reload()
        page.wait_for_function("window.getRenderStats?.().ready")
        assert snapshot()==before
        snap('12-loaded')
        click('btn-start')
        page.wait_for_function(API+".getState()?.time>0")
        run=page.evaluate(API+".getState().metaStats")
        assert run['skillLevels']['gun']==updated['gun']
        report.append(dict(action="battle",renderer=page.evaluate('getRenderStats()'),attack=run['baseAtk'],hp=run['wallMaxHp']))
        assert not errors, errors
    except Exception as exc:
        print("Failed",exc,errors,flush=True)
        try:
            print(page.locator('body').inner_text(timeout=2200)[-600:],flush=True)
            snap('failure')
        except Exception as diag:
            print("Unable to capture diagnostics",str(diag)[:250],flush=True)
        raise
    finally:
        (out/'growth.json').write_text(json.dumps(dict(actions=report,errors=errors),indent=2,ensure_ascii=False))
        page.context.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts/growth')
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--renderer',choices=['webgl2','canvas2d'],default='canvas2d')
    parser.add_argument('--desktop',action='store_true')
    parser.add_argument('--static',action='store_true')
    parser.add_argument('--width',type=int)
    parser.add_argument('--height',type=int)
    parser.add_argument('--lang',choices=['zh','en'],default='zh')
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        audit(browser,parser.parse_args())
        browser.close()
