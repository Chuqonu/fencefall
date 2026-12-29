"""Offline UI checks for live saves, transfer preview, storage denial and retry."""
import argparse
import json
from pathlib import Path
import runpy
import os
import time
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
play=runpy.run_path(str(ROOT/'scripts/play-campaign.py'))
API='window.__FENCEFALL_API__'
PROFILE='fencefall.v1.profile'
RUN='fencefall.v1.run'

def test(b,args):
    out=args.out
    out.mkdir(exist_ok=True,parents=True)
    start=time.monotonic()
    actions=[]
    times=[]
    def stamp(name):
        times.append((name,round(time.monotonic()-start,3)))
        print(*times[-1],flush=True)
    mobile=not args.desktop
    def snap(name):
        page.wait_for_timeout(350)
        page.screenshot(path=out/(name+'.png'))
    def click(key):
        loc=tid(key)
        (loc.tap if mobile else loc.click)()
        actions.append(key)
        stamp(key)
    def check(expr):
        return page.wait_for_function(API+expr)
    def current():
        return page.evaluate("""() => {
          const a=window.__FENCEFALL_API__,p=a.getProfile(),r=a.getState();
          return {screen:a.getUI().screen,stage:p.campaign.selectedStage,highest:p.campaign.highestCleared,
            language:p.language,warning:a.getUI().saveIssue,id:r?.runId,paused:r?.paused,time:r?.time,phase:r?.phase};
        }""")
    def load(fixture):
        return play['context'](b,args.dist,mobile,args.lang,args.renderer,fixture,args.width,args.height,args.static)
    fixture=play['synthetic'](35,args.lang,args.renderer)
    page,errors=load(fixture)
    page.set_default_timeout(26000)
    tid=page.get_by_test_id
    try:
        click('btn-start')
        check('.getState()?.time>.2')
        stamp('started')
        while current()['phase']=='draft':
            click('draft-choice-0')
        if mobile:
            click('btn-pause')
        else:
            page.keyboard.press('KeyP')
            actions.append('KeyP')
        check('.getState().paused')
        before=current()
        snap('01-paused')
        assert current()['time']==before['time']
        tid('btn-pause-resume').wait_for()
        assert tid('btn-pause-resume').evaluate('el=>el===document.activeElement')
        click('btn-pause-restart')
        tid('btn-keep-run').wait_for()
        assert tid('btn-keep-run').evaluate('el=>el===document.activeElement')
        page.keyboard.press('Escape')
        tid('replace-run').wait_for(state='detached')
        assert current()['paused'] and current()['id']==before['id']
        assert tid('btn-pause-restart').evaluate('el=>el===document.activeElement')
        click('btn-fight-menu')
        click('btn-start')
        snap('02-replace')
        click('btn-keep-run')
        assert before['id']==current()['id']
        page.reload()
        check(".getUI().screen==='menu'")
        tid('btn-continue').wait_for()
        assert current()['time']==before['time']
        click('btn-topbar-settings')
        snap('03-settings')
        assert tid('settings-btn-sound').evaluate('el=>el.getBoundingClientRect().bottom<innerHeight')
        assert not tid('account-drawer').count()
        with page.expect_download() as save:
            click('btn-download-save')
        data=Path(save.value.path()).read_bytes()
        saved=json.loads(data)
        assert saved['run']['runId']==before['id']
        assert saved['run']['time']==before['time']
        assert saved['profile']['campaign']['highestCleared']==34
        click('btn-export')
        assert json.loads(tid('export-text').input_value())==saved
        tid('import-text').fill('{broken')
        click('btn-import')
        assert current()['id']==before['id']
        assert not tid('restore-preview').count()
        info=dict(name='fencefall-backup.json',mimeType='application/json',buffer=data)
        tid('save-file').set_input_files(info)
        tid('restore-preview').wait_for()
        snap('04-restore-review')
        click('btn-import-cancel')
        assert current()['id']==before['id']
        page.evaluate("""() => {
          const set=Storage.prototype.setItem;
          Storage.prototype.setItem=function(key,value) {
            if (key==='fencefall.v1.profile' && !window.writable)
              throw new DOMException('Full','QuotaExceededError');
            return set.call(this,key,value);
          };
        }""")
        click('lang-en' if args.lang=='zh' else 'lang-zh')
        tid('storage-warning').wait_for()
        assert current()['warning']=='quota'
        tid('storage-warning').scroll_into_view_if_needed()
        snap('05-quota')
        click('btn-save-current')
        assert json.loads(tid('emergency-text').input_value())['run']['runId']==before['id']
        click('emergency-backup-close')
        page.evaluate('window.writable=true')
        click('btn-retry-save')
        assert current()['warning']==''
        assert json.loads(page.evaluate("localStorage.getItem('fencefall.v1.profile')"))['language']!=args.lang
        tid('save-file').set_input_files(info)
        click('btn-import-confirm')
        check(".getUI().screen==='battle'")
        check('.getState().paused')
        restored=current()
        assert restored['id']==before['id'] and restored['language']==args.lang
        assert restored['time']==before['time']
        snap('06-restored')
        click('btn-pause-resume')
        check('.getState().time>'+str(before['time']+.12))
        page.keyboard.press('Escape')
        check('.getState().paused')
        click('btn-pause-restart')
        snap('06b-restart')
        click('btn-replace-run')
        check('.getState()?.runId!=='+json.dumps(before['id']))
        restarted=current()
        assert restarted['stage']==before['stage'] and restarted['highest']==before['highest']
        assert page.evaluate('getRenderStats().backend')==args.renderer
        assert not errors,errors
        page.context.close()
        raw={'version':4,'damaged':True}
        invalid=play['synthetic'](35,args.lang,args.renderer)
        invalid[RUN]=raw
        page,more=load(invalid)
        tid=page.get_by_test_id
        page.set_default_timeout(26000)
        assert current()['warning']=='unreadableRun'
        snap('07-originals-protected')
        click('btn-save-original')
        rescue=json.loads(tid('emergency-text').input_value())
        assert json.loads(rescue['run'])==raw
        assert json.loads(rescue['profile'])['campaign']['highestCleared']==34
        click('emergency-backup-close')
        click('btn-topbar-settings')
        tid('import-text').fill(data.decode())
        click('btn-import')
        click('btn-import-confirm')
        check(".getUI().screen==='battle'")
        assert current()['warning']=='' and current()['id']==before['id']
        assert not more,more
        print('Verified',len(actions),'UI actions, backup bytes',len(data),flush=True)
        evidence=dict(mobile=mobile,lang=args.lang,before=before,restored=restored,bytes=len(data),times=times,
                      rescue=current(),restarted=restarted,errors=errors+more,actions=actions)
        (out/'save-check.json').write_text(json.dumps(evidence,indent=2,ensure_ascii=False))
    except Exception as exc:
        print('Failed',str(exc)[:620],actions,errors,flush=True)
        try:
            print(current(),page.locator('body').inner_text(timeout=1500)[-450:],flush=True)
            snap('failure')
        except Exception as e:
            print(str(e)[:180],flush=True)
        raise
    finally:
        page.context.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts/offline')
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--width',type=int)
    parser.add_argument('--height',type=int)
    parser.add_argument('--desktop',action='store_true')
    parser.add_argument('--static',action='store_true')
    parser.add_argument('--lang',choices=['zh','en'],default='zh')
    parser.add_argument('--renderer',choices=['webgl2','canvas2d'],default='canvas2d')
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--disable-background-networking'])
        test(browser,parser.parse_args())
        browser.close()
