"""Alternate cold starts of two or more isolated builds on one machine.

Run e.g. python scripts/actors-startup.py old=../v14/dist new=dist --out /tmp/startup.
Imports the shell's actual startup probe. The only injected game input is the
one-shot PRNG sample used by the Start button, verified against the run seed.
"""
from argparse import ArgumentParser, Namespace
from contextlib import ExitStack
from hashlib import sha256
import json
import os
from pathlib import Path
import runpy
import time
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
probe = runpy.run_path(str(ROOT/'scripts/startup-bench.py'))
SEED = 14017
START = r"""
window.addEventListener('click', ev=>{
  if(!ev.target?.closest?.('[data-testid="btn-start"]'))return;
  const random = Math.random;
  Math.random = () => {
    Math.random = random;
    return 14017 / 0x100000000;
  };
},true);
"""
measure=probe['run']
measure.__globals__['INIT']=probe['INIT'].replace("mark('battleState');",
    "mark('battleState');qa.seed??=s.seed;") + START


def main(opts):
    builds={k:Path(v) for k,v in (p.split('=',1) for p in opts.builds)}
    contexts={'mobile':(375,812),'desktop':(1920,1080)}
    summary=dict(utc=time.strftime('%Y-%m-%d %H:%M:%S',time.gmtime()),
        seed=SEED,intercept=opts.intercept,warm=opts.warm,viewports=contexts,sha256={},samples=[],medians={})
    fixture=probe['synthetic'](1,'zh','webgl2')
    opts.out.parent.mkdir(parents=True,exist_ok=True)
    with ExitStack() as stack, sync_playwright() as pw:
        sites={name:stack.enter_context(probe['local_site'](dist,opts.intercept)) for name,dist in builds.items()}
        for name,site in sites.items():
            summary['sha256'][name]=sha256(site[1]['/index.html']).hexdigest()
        order=list(builds)
        for r in range(opts.rounds):
            for device in opts.devices.split(','):
                width,height=contexts[device]
                cfg=Namespace(width=width,height=height,dpr=1,desktop=device=='desktop',
                    trace=False,static=False,intercept=opts.intercept,after_warmup=opts.warm,lobby_only=False)
                for name in order:
                    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                        args=['--enable-unsafe-swiftshader','--disable-background-networking','--enable-precise-memory-info'])
                    summary['chromium']=browser.version
                    try:
                        rec=measure(browser,cfg,sites[name],fixture)
                    finally:
                        browser.close()
                    st=rec['stats']
                    assert not rec['errors'] and st['backend']=='webgl2',rec['errors']
                    assert rec['seed']==SEED,rec.get('seed')
                    rec.update(device=device,build=name,trial=r)
                    summary['samples'].append(rec)
                    key=name+'/'+device
                    rows=[s for s in summary['samples'] if s['build']==name and s['device']==device]
                    summary['medians'][key]=probe['describe'](rows)
                    opts.out.write_text(json.dumps(summary,indent=2,ensure_ascii=False))
                    print(key,r,'FCP',rec['fcp'],'press→battle',rec['pressToBattle'],'RAF',rec['fps'],
                        'DPR',st['dpr'],'target',st.get('width'),st.get('height'),'quality',st['qualityTier'],flush=True)
            order.append(order.pop(0))
        for key,row in summary['medians'].items():
            print(key,'median',row,flush=True)


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('builds',nargs='+')
    parser.add_argument('--rounds',type=int,default=3)
    parser.add_argument('--devices',default='mobile,desktop')
    parser.add_argument('--intercept',action='store_true')
    parser.add_argument('--warm',action='store_true',help='Wait for three renderer-ready frames before pressing start')
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts'/'actors-startup.json')
    main(parser.parse_args())
