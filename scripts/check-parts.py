"""Offline smoke for part comparisons, reversible fitting and salvage."""
import argparse
import json
import os
from pathlib import Path
from subprocess import check_output
import runpy
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
context=runpy.run_path(str(ROOT/'scripts/check-browser.py'))['context']
FIXTURE="""
import {buildLegacyProfile} from './scripts/simulation-fixtures.mjs';
import {createGearItem,previewAutoEquipGear,previewSalvageAllLowerGear} from './src/systems/progression.js';
import {configureDoctrine} from './src/systems/doctrines.js';
import {validateProfile} from './src/storage.js';
const p=buildLegacyProfile(20,{highest:20,selected:20});
configureDoctrine(p,{id:'arc'});
let seed=112233;
const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const slots=Object.keys(p.gear.equipped);
for(const slot of slots.slice(0,4)) createGearItem(p,{slot,rarity:'supreme',rng});
const locked=createGearItem(p,{slot:'helmet',rarity:'common',rng});
locked.locked=true;
for(let i=0;i<15;i++) createGearItem(p,{slot:slots[i%6],rarity:i%2?'fine':'common',rng});
const fit=previewAutoEquipGear(p);
const salvage=previewSalvageAllLowerGear(p);
if(!validateProfile(p).ok || !fit.ok || fit.gearChanged!==4 || !salvage.count) throw Error('Bad sample');
console.log(JSON.stringify({p,locked:locked.id,fit,slots,spares:salvage.salvagedIds}));
"""

def test(browser,args):
    out=args.out
    out.mkdir(exist_ok=True,parents=True)
    fixture=json.loads(check_output(['node','--input-type=module','-e',FIXTURE],cwd=ROOT))
    p=fixture['p']
    p['settings']['language']=p['language']=args.lang
    p['settings']['renderer']=args.renderer
    page,errors=context(browser,args.dist,not args.desktop,args.lang,args.renderer,
                        {'fencefall.v1.profile':p},args.width,args.height,args.static)
    page.set_default_timeout(13000)
    tid=page.get_by_test_id
    clicked=[]
    checks={}
    def snap(name):
        page.wait_for_timeout(330)
        page.screenshot(path=out/(name+'.png'))
        overflow=page.locator('dialog[open]').evaluate_all(
            "els=>els.flatMap(d=>[d,...d.querySelectorAll('.ff-dialog-scroll, button')]).filter(e=>e.scrollWidth>e.clientWidth+3&&e.clientWidth).map(e=>[e.className,e.scrollWidth-e.clientWidth])")
        checks[name]=overflow
    def click(name):
        b=tid(name)
        (b.click if args.desktop else b.tap)()
        clicked.append(name)
    def dismiss():
        if tid('btn-toast-close').is_visible():
            click('btn-toast-close')
    def data():
        return page.evaluate("""()=>{
          const p=window.__FENCEFALL_API__.getProfile();
          return {funds:p.currencies,worn:p.gear.equipped,bag:p.gear.bag.map(g=>g.id),
            style:p.doctrines.active,level:p.commander.level,page:p.gems.activePageIndex};
        }""")
    try:
        click('btn-screen-armory')
        initial=data()
        assert initial['style']=='arc'
        snap('01-bag')
        click('btn-auto-equip')
        snap('02-fit')
        fit=fixture['fit']
        assert int(tid('fit-power').get_attribute('data-value'))==fit['powerGain']
        assert data()==initial
        click('btn-fit-cancel')
        assert data()==initial
        click('btn-auto-equip')
        click('btn-fit-apply')
        tid('btn-fit-undo').wait_for()
        every=data()
        assert all(every['worn'][r['slot']]==r['to'] for r in fit['replacements'])
        assert every['bag']==initial['bag'] and every['funds']==initial['funds']
        dismiss()
        click('btn-fit-undo')
        assert data()==initial
        dismiss()
        click('btn-auto-equip')
        for row in fit['replacements']:
            click('fit-part-'+row['slot'])
        assert tid('btn-fit-apply').is_disabled()
        for row in fit['replacements'][:2]:
            click('fit-part-'+row['slot'])
        snap('03-two')
        click('btn-fit-apply')
        dismiss()
        after=data()
        snap('04-applied')
        expected=initial['worn'].copy()
        for row in fit['replacements'][:2]:
            expected[row['slot']]=row['to']
        assert after['worn']==expected
        click('btn-salvage-lower')
        snap('05-salvage')
        for row in fit['replacements'][:2]:
            assert not tid('spare-'+row['from']).count()
        click('btn-salvage-cancel')
        assert data()==after
        click('btn-salvage-lower')
        excluded=fixture['spares'][0]
        click('spare-'+excluded)
        click('spares-next')
        click('spares-prev')
        assert tid('spare-'+excluded).get_attribute('aria-pressed')=='true'
        snap('06-keep')
        amounts=tid('salvage-yield').locator('[data-amount]').evaluate_all("els=>els.map(e=>Number(e.dataset.amount))")
        click('btn-salvage-apply')
        dismiss()
        sold=data()
        removed=sorted(set(after['bag'])-set(sold['bag']))
        assert excluded in sold['bag'] and fixture['locked'] in sold['bag']
        assert len(removed)==len(fixture['spares'])-1
        assert sold['worn']==after['worn']
        for name,delta in zip(['forgingStones','coins'],amounts,strict=True):
            assert sold['funds'][name]-after['funds'][name]==delta
        click('btn-fit-undo')
        assert data()['worn']==initial['worn']
        dismiss()
        click('gear-item-'+excluded)
        click('btn-salvage-gear-'+excluded)
        snap('07-single')
        click('btn-salvage-cancel')
        assert excluded in data()['bag']
        click('btn-salvage-gear-'+excluded)
        click('btn-salvage-apply')
        assert excluded not in data()['bag']
        dismiss()
        final=data()
        page.reload()
        click('btn-screen-armory')
        assert data()==final
        assert not errors,errors
        print('Actions',len(clicked),'parts salvaged',len(removed)+1,'overflow',checks,flush=True)
        (out/'report.json').write_text(json.dumps(dict(actions=clicked,sizes=checks,
            before=initial,fitted=after,after=final,salvageReturn=amounts,errors=errors),ensure_ascii=False,indent=2))
        assert not any(checks.values()),checks
    except Exception as e:
        print(str(e)[:280],errors,clicked,flush=True)
        snap('failed')
        print(page.locator('body').inner_text()[-360:],flush=True)
        raise
    finally:
        page.context.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts/parts')
    parser.add_argument('--width',type=int)
    parser.add_argument('--height',type=int)
    parser.add_argument('--lang',choices=['zh','en'],default='zh')
    parser.add_argument('--desktop',action='store_true')
    parser.add_argument('--static',action='store_true')
    parser.add_argument('--renderer',choices=['canvas2d','webgl2'],default='canvas2d')
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                             args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        test(b,parser.parse_args())
        b.close()
