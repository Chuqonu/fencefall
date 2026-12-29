"""Measure WebGL scene submission and test chapter jobs with no network.
Direct ESM figures exclude navigation and the lobby. Use startup-bench.py
for the shipped shell and actors-battle.py for active gameplay measurements.
"""
import argparse
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'http://localhost/'
HTML = '''<!doctype html><meta charset="utf-8"><style>
body{margin:0;overflow:hidden;background:#0d1014}
canvas{position:absolute;inset:0;width:100%;height:100%}
</style><body><canvas id="game"></canvas><canvas id="overlay"></canvas></body>'''

SETUP = r"""async ({mode, seed, stage, drain}) => {
  const [{createRun}, {createWebGL2BattleRenderer}, {getGatlingBattleSprites}] =
    await Promise.all(['state','render/gl/index','render/gatling-assets'].map(f=>import('/src/'+f+'.js')));
  const cv=document.querySelector('#game'), hud=document.querySelector('#overlay');
  const started=performance.now();
  while (getGatlingBattleSprites().rev<2 && performance.now()-started<2500) await new Promise(requestAnimationFrame);

  const created = URL.createObjectURL.bind(URL), revoked = URL.revokeObjectURL.bind(URL);
  const live=new Set();
  const audit=window.jobs={urls:0,revoked:0,created:0,stopped:0,blocked:0};
  URL.createObjectURL = blob => {
    const url=created(blob);
    if (blob.type==='text/javascript') { live.add(url);audit.urls++; }
    return url;
  };
  URL.revokeObjectURL = url => {
    if (live.delete(url)) audit.revoked++;
    revoked(url);
  };
  if (mode==='missing') window.Worker=undefined;
  else window.Worker=class extends Worker {
    constructor(url,opts) {
      if (mode==='blocked') {
        audit.blocked++;
        throw new DOMException('Blocked by synthetic WebView policy', 'SecurityError');
      }
      super(url,opts);
      audit.created++;
    }
    terminate() {audit.stopped++; super.terminate();}
  };
  let s;
  window.selectStage = n => {
    s=createRun({seed,stage:n,runId:'materials-'+n+'-'+seed});
    s.time=12;
    s.tick=720;
    s.wave.current=9;
  };
  selectStage(stage);
  const ui={lang:'zh',cameraMode:'battle',reducedMotion:true};
  const t0=performance.now();
  const r=window.r=createWebGL2BattleRenderer(cv,hud);
  if (!r?.isReady()) throw Error('WebGL2 unavailable');
  const t1=performance.now();
  window.draw=()=>r.render(s,ui);
  const gl=window.gl=cv.getContext('webgl2');
  draw();
  const t2=performance.now();
  const stats=r.getStats();
  if (drain) gl.readPixels(6,6,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  const t3=performance.now();
  if (gl.getError()) throw Error('GL first draw failed');
  window.suspended=()=>{r.suspend();return {stats:r.getStats().biomes,dirty:r.needsRedraw()};};
  window.paintReady=()=>{
    const dirty=r.needsRedraw?.();
    const t=performance.now();
    draw();
    const submit=performance.now()-t;
    return {dirty,after:r.needsRedraw?.(),submit,stats:r.getStats(),error:gl.getError()};
  };
  window.restore=async()=>{
    const ext=gl.getExtension('WEBGL_lose_context');
    if (!ext) throw Error('Context loss extension unavailable');
    const once = type => new Promise(resolve=>cv.addEventListener(type,()=>resolve(),{once:true}));
    const lost=once('webglcontextlost');
    ext.loseContext();
    await lost;
    const readyLost=r.isReady();
    const during=r.getStats().biomes;
    gl.getError();
    await new Promise(requestAnimationFrame);
    const restored=once('webglcontextrestored');
    ext.restoreContext();
    await restored;
    const pre=r.getStats().biomes;
    draw();
    return {readyLost,during,pre,readyRestored:r.isReady(),error:gl.getError()};
  };
  if (mode==='resume') {
    const {dirty,stats:sleeping}=suspended();
    if (!dirty || sleeping.pending) throw Error('Material job did not suspend');
    draw();
    if (!r.getStats().biomes.pending) throw Error('Material job did not restart');
    selectStage(240);draw();
    selectStage(stage);draw();
  }
  return {mode,stage,seed,stats,drain,assets:getGatlingBattleSprites().rev,
    create:t1-t0,submit:t2-t1,drainMs:t3-t2,first:t2-t0,width:cv.width,height:cv.height};
}"""


def run(browser,args,mode,index):
    case=args.out/(mode+'-'+str(index))
    case.mkdir(parents=True,exist_ok=True)
    errors=[]
    ctx=browser.new_context(viewport={'width':args.width,'height':round(args.width*16/9)},
                            device_scale_factor=1,offline=True,service_workers='block')
    page=ctx.new_page()
    page.on('pageerror',lambda err: errors.append(str(err)))
    page.on('console',lambda m: errors.append(m.text[:800]) if m.type=='error' or 'WebGL: INVALID' in m.text else None)

    def intercept(route):
        url=route.request.url
        if url==ORIGIN:
            return route.fulfill(body=HTML,content_type='text/html')
        path=(args.root/url[len(ORIGIN):]).resolve()
        if url.startswith(ORIGIN+'src/') and path.is_relative_to(args.root.resolve()) and path.is_file() and path.suffix=='.js':
            return route.fulfill(path=path,content_type='application/javascript')
        errors.append('Unexpected resource '+url[:120])
        route.abort()

    page.route('**/*',intercept)
    page.goto(ORIGIN)
    stages=[int(n) for n in args.stages.split(',')]
    report=page.evaluate(SETUP,dict(mode=mode,seed=args.seed,stage=stages[0],drain=args.drain))
    report['chromium']=browser.version
    report['stages']=[]
    print(mode,index,'create, submit, total (ms)',*[round(report[k],1) for k in ['create','submit','first']],flush=True)
    if mode=='restore':
        rec=page.evaluate('()=>restore()')
        report['restore']=rec
        assert rec['readyRestored'] and not rec['readyLost'] and not rec['during']['pending'] and rec['error']==0, rec
    for i,n in enumerate(stages):
        if i:
            page.evaluate('n=>{selectStage(n);draw()}',n)
        if not args.no_capture:
            page.screenshot(path=case/(str(n)+'-first.png'))
        if mode!='baseline':
            page.wait_for_function('!r.getStats().biomes.pending',timeout=60000)
        rec=page.evaluate('()=>paintReady()')
        rec['stage']=n
        report['stages'].append(rec)
        assert rec['error']==0,rec
        if not args.no_capture:
            page.screenshot(path=case/(str(n)+'-final.png'))
        if mode!='baseline':
            b=rec['stats']['biomes']
            assert b['size']==b['target'] and b['size']>=256 and not rec['after'],rec
            assert b['peakBytes']<=b['maxBytes'],b
            if i==0:
                assert rec['dirty'],rec
            if mode in ('blocked','missing'):
                assert b['mode']=='slices' and b['fallback'],b
            else:
                assert b['mode']=='worker' and not b['fallback'],b
            print('  stage',n,'size',b['size'],'mode',b['mode'],'ms',b['lastBakeMs'],'MB',round(b['bytes']/1048576,2),flush=True)
    report['jobs']=page.evaluate('()=>{r.dispose();return jobs;}')
    info=report['jobs']
    assert info['urls']==info['revoked'] and info['created']==info['stopped'],info
    if mode=='blocked':
        assert info['blocked']>0
    assert not errors, errors
    (case/'measures.json').write_text(json.dumps(report,indent=2))
    ctx.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=ROOT)
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts'/'materials')
    parser.add_argument('--stages',default='1')
    parser.add_argument('--modes',default='worker,blocked,resume,restore')
    parser.add_argument('--repeat',type=int,default=1)
    parser.add_argument('--seed',type=int,default=14017)
    parser.add_argument('--width',type=int,default=360)
    parser.add_argument('--no-capture',action='store_true')
    parser.add_argument('--drain',action='store_true',help='Also time a synchronous GPU readback after the first draw')
    args=parser.parse_args()
    with sync_playwright() as p:
        for i in range(args.repeat):
            for mode in args.modes.split(','):
                browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                    args=['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking'])
                run(browser,args,mode,i)
                browser.close()
