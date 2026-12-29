"""Round trip independent loadouts and tactic shortcuts with browser inputs."""
import argparse
import json
import os
from pathlib import Path
import runpy
from subprocess import check_output
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
parts=runpy.run_path(str(ROOT/'scripts/check-parts.py'))
context=parts['context']
SCRIPT=parts['FIXTURE'].replace("configureDoctrine(p,{id:'arc'});", """
configureDoctrine(p,{id:'guard',page:2});
configureDoctrine(p,{id:'arc',page:1});
p.blueprints.targets.arc='combo_energy_amp';
p.blueprints.targets.guard='combo_drone_blade';
""")


def run(browser,args):
    out=args.out
    out.mkdir(exist_ok=True,parents=True)
    if args.fixture:
        p=json.loads(args.fixture.read_text())['profile']
    else:
        p=json.loads(check_output(['node','--input-type=module','-e',SCRIPT],cwd=ROOT))['p']
    p['language']=p['settings']['language']=args.lang
    p['settings']['renderer']=args.renderer
    page,errors=context(browser,args.dist,not args.desktop,args.lang,args.renderer,{'fencefall.v1.profile':p},
                        args.width,args.height,args.static)
    page.set_default_timeout(16000)
    tid=page.get_by_test_id
    clicks=[]
    states={}
    widths={}
    def snap(name):
        page.wait_for_timeout(350)
        page.screenshot(path=out/(name+'.png'))
        widths[name]=page.locator('dialog[open]').last.evaluate("""d=>
          [d,...d.querySelectorAll('.ff-dialog-scroll, button, .ff-preset-slot, .ff-fit-stat')]
            .filter(e=>e.scrollWidth>e.clientWidth+2 && e.clientWidth)
            .map(e=>[e.className,e.scrollWidth-e.clientWidth])""") if page.locator('dialog[open]').count() else []
    def click(key):
        b=tid(key)
        (b.click if args.desktop else b.tap)()
        clicks.append(key)
    def dismiss():
        if tid('btn-toast-close').is_visible():
            click('btn-toast-close')
    def read(name=None):
        v=page.evaluate("""()=>{
            const p=window.__FENCEFALL_API__.getProfile(),d=p.doctrines;
            const record=Object.fromEntries(Object.keys(d.routes).map(id=>[id,d.routes[id].gear||null]));
            return {record,stage:p.campaign.highestCleared,worn:p.gear.equipped,active:d.active,plan:p.blueprints.targets[d.active],
              currency:p.currencies,page:p.gems.activePageIndex,bag:p.gear.bag.length};
          }""")
        if name:
            states[name]=v
        return v
    def save(key):
        click('btn-presets')
        click('preset-'+key)
        click('btn-preset-save')
        click('btn-preset-confirm')
        dismiss()
    def recall(key):
        click('btn-screen-menu')
        click('btn-tactics')
        click('route-'+key)
        click('btn-recall-preset')
        snap('04-tactics-recall')
        click('btn-preset-equip')
        tid('tactics').wait_for(state='detached')
        click('btn-screen-armory')
    try:
        start=read('start')
        click('btn-screen-armory')
        if args.fixture:
            assert start['active']=='guard'
            click('btn-presets')
            click('preset-breach')
            snap('01-veteran')
            price=tid('fit-power').get_attribute('data-value')
            assert int(price)>0
            click('btn-preset-equip')
            dismiss()
            current=read('breach')
            assert current['worn']==start['record']['breach'] and current['page']==0
            assert current['plan']==p['blueprints']['targets']['breach']
            click('btn-fit-undo')
            assert read('restored')==start
            dismiss()
            recall('arc')
            arc=read('arc')
            assert arc['worn']==start['record']['arc'] and arc['page']==1
            assert arc['plan']==p['blueprints']['targets']['arc']
            assert arc['currency']==start['currency']
        else:
            assert start['active']=='arc' and start['page']==1,start
            click('btn-presets')
            snap('01-empty')
            click('btn-preset-save')
            click('btn-preset-back')
            page.keyboard.press('Escape')
            assert read()==start
            save('arc')
            first=read('arc')
            assert first['record']['arc']==start['worn']
            click('btn-auto-equip')
            click('btn-fit-apply')
            dismiss()
            second=read('replaced')
            assert second['worn']!=start['worn']
            save('guard')
            two=read('two')
            assert two['record']['guard']==second['worn']
            assert two['active']=='arc'
            old=start['worn']['helmet']
            click('gear-item-'+old)
            snap('02-protected')
            assert tid('saved-part-info').is_visible()
            assert tid('btn-salvage-gear-'+old).is_disabled()
            click('btn-close-modal-part')
            click('btn-presets')
            snap('03-compare')
            click('btn-preset-equip')
            assert read()['worn']==first['worn']
            dismiss()
            click('btn-fit-undo')
            dismiss()
            assert read()==two
            recall('guard')
            active=read('guard')
            assert active['page']==2 and active['active']=='guard' and active['worn']==two['worn']
            assert active['plan']=='combo_drone_blade'
            click('btn-presets')
            click('preset-arc')
            click('btn-preset-save')
            snap('05-replace')
            click('btn-preset-back')
            assert read()==active
            click('btn-preset-remove')
            click('btn-preset-back')
            assert read()==active
            click('btn-preset-remove')
            click('btn-preset-confirm')
            dismiss()
            removed=read('deleted')
            assert removed['record']['arc'] is None
            assert removed['worn']==active['worn'] and removed['bag']==start['bag']
            assert removed['currency']==start['currency'] and removed['stage']==start['stage']
            click('gear-item-'+old)
            assert tid('btn-salvage-gear-'+old).is_enabled()
            click('btn-close-modal-part')
        final=read('last')
        page.reload()
        assert read('reloaded')==final
        click('btn-screen-armory')
        snap('06-after-reload')
        assert not errors,errors
        (out/'loadouts.json').write_text(json.dumps(dict(clicks=clicks,states=states,widths=widths,errors=errors),ensure_ascii=False,indent=2))
        print('Actions',len(clicks),'overflow',widths,flush=True)
        assert not any(widths.values())
    except Exception as e:
        print('Stopped',clicks,errors,str(e)[:420],flush=True)
        snap('failure')
        print(page.locator('body').inner_text()[-360:],flush=True)
        raise
    finally:
        page.context.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts/presets')
    parser.add_argument('--fixture',type=Path,help='Only for the synthetic three-set test profile.')
    parser.add_argument('--width',type=int)
    parser.add_argument('--height',type=int)
    parser.add_argument('--lang',choices=['zh','en'],default='zh')
    parser.add_argument('--renderer',choices=['webgl2','canvas2d'],default='canvas2d')
    parser.add_argument('--desktop',action='store_true')
    parser.add_argument('--static',action='store_true')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        run(browser,parser.parse_args())
        browser.close()
