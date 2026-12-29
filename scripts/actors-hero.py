"""Offline turntable for the original Gatling turret and a controlled WebGL sweep.
The timed pass draws only the hero and pad. Full-game timings use actors-battle.py.
"""
from pathlib import Path
import argparse
import os
import json
import statistics
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
ORIGIN='http://localhost/'

LOAD=r"""async () => {
  const names=['state','render/gatling-assets','render/camera3d','render/gl/context',
    'render/gl/textures-pbr','render/gl/actors3d','render/gl/postprocess','render/gl/math3d','render/gl/vfx3d'];
  const [{createRun},{getGatlingBattleSprites},{CAMERA_3D,getBiomeLighting},{createGLContext},
   {createActorAtlasCache},{createActors3D},{createPostProcessor},{buildBattleCamera3D},{collectDynamicLights}]
    =await Promise.all(names.map(n=>import('/src/'+n+'.js')));
  const start=performance.now();
  while (getGatlingBattleSprites().rev<2 && performance.now()-start<2500) await new Promise(requestAnimationFrame);
  const cv=document.querySelector('canvas');
  const {gl,useHalfFloat,caps}=createGLContext(cv);
  if (!gl) throw Error('Missing WebGL 2');
  const cam=buildBattleCamera3D(CAMERA_3D,360/640);
  const s=createRun({stage:1,seed:14017,runId:'plinth'});
  const lighting=getBiomeLighting(s,false);
  const lights=collectDynamicLights(s,0,{lighting,maxLights:10});
  const atlas=createActorAtlasCache(gl,{maxEntries:240});
  const actors=createActors3D(gl,atlas);
  const post=createPostProcessor(gl,cv.width,cv.height,useHalfFloat);
  function drawHero({angle,volley,spin,speed,recoil,overdrive,element='physical',reload=false}) {
    s.gun.element=element;
    s.gun.reloadTime=2;
    s.gun.reloadTimer=reload?1:0;
    s.overdrive.activeTimer=overdrive?2:0;
    atlas.beginFrame?.();
    actors.renderDefenders(cam,s,0,lights,{lighting,reduced:false,aimAngle:angle,
      volleyCount:volley,barrelAngle:spin,spinSpeed:speed,recoil});
    atlas.endFrame?.();
  }
  window.heroSnapshot = params => {
    post.beginScene([.016,.024,.042,1]);
    drawHero(params);
    post.endScene({bloomPasses:2,time:0,exposure:lighting.exposure,chromaticAberration:0});
    if (gl.getError()) throw Error('GL snapshot error');
    return atlas.stats();
  };
  window.sampleSweep = async ({length,reset}) => {
    if (reset) atlas.clear();
    const frames=[], submit=[];
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,360,640);
    for(let i=0;i<length;i++) {
      const t=i/length;
      const config={
        angle:-Math.PI*.5+Math.sin(t*Math.PI*4)*1.12,
        volley:3,spin:(i%6+.15)*Math.PI/30,speed:22,recoil:Math.sin(t*Math.PI*6)**2,
        overdrive:false
      };
      const now=await new Promise(requestAnimationFrame);
      const start=performance.now();
      gl.clearColor(.012,.018,.026,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      drawHero(config);
      frames.push(now);submit.push(performance.now()-start);
    }
    await new Promise(requestAnimationFrame);
    return {stats:atlas.stats(),heap:performance.memory?.usedJSHeapSize,gl:gl.getError(),submit,
      raf:frames.slice(1).map((v,i)=>v-frames[i]),fps:1000*(length-1)/(frames.at(-1)-frames[0])};
  };
  window.stressAtlas = async () => {
    const frames = [];
    for (let i = 0; i < 80; i++) {
      await new Promise(requestAnimationFrame);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      drawHero({angle:-1+Math.sin(i*.4),volley:i%6+1,spin:i*.181,speed:i%3*14,
        recoil:Math.sin(i*.23)**2,overdrive:i%5===0,element:['physical','fire','ice','electric'][i%4]});
      const stats=atlas.stats();
      if (stats.bytes > stats.maxBytes || gl.getError()) throw Error('Unsafe atlas at '+i);
      if (!(i%10) || i===79) frames.push(stats);
    }
    atlas.clear();
    return {frames,after:atlas.stats()};
  };
  return {software:caps.isSoftwareRenderer,rev:getGatlingBattleSprites().rev,stage:s.stageNumber};
}"""


def run(args):
    args.out.mkdir(parents=True,exist_ok=True)
    errors=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking'])
        ctx=browser.new_context(viewport={'width':720,'height':1280},offline=True,service_workers='block')
        page=ctx.new_page()
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('console',lambda m: errors.append(m.text[:500]) if m.type=='error' else None)
        def intercept(route):
            url=route.request.url
            if url==ORIGIN:
                html='<!doctype html><body style="margin:0"><canvas width="720" height="1280"></canvas></body>'
                return route.fulfill(body=html,content_type='text/html')
            path=(args.root/url[len(ORIGIN):]).resolve()
            if url.startswith(ORIGIN+'src/') and path.is_relative_to(args.root.resolve()) and path.is_file() and path.suffix=='.js':
                return route.fulfill(path=path,content_type='application/javascript')
            errors.append('Unexpected resource '+url[:120])
            route.abort()
        page.route('**/*',intercept)
        page.goto(ORIGIN)
        data=page.evaluate(LOAD)
        data['version']=browser.version
        print(data,flush=True)
        for title,angle,count,spin,speed,dmg,boost,element,reload in [
            ('axis',-1.570796,1,0,6,0,False,'physical',False),
            ('left',-2.48,3,.18,20,0,False,'physical',False),
            ('right',-.47,3,.35,20,0,False,'physical',False),
            ('reload',-2.48,3,.18,20,0,False,'physical',True),
            ('max',-.92,6,.11,30,.8,True,'electric',False),
            ('ice',-1.25,3,.44,22,.4,False,'ice',False),
        ]:
            params=dict(angle=angle,volley=count,spin=spin,speed=speed,recoil=dmg,
                        overdrive=boost,element=element,reload=reload)
            page.evaluate('p=>heroSnapshot(p)',params)
            page.screenshot(clip={'x':180,'y':970,'width':360,'height':310},path=args.out/(title+'.png'))
        if args.frames:
            for label in ['cold','warm']:
                rec=page.evaluate('p=>sampleSweep(p)',dict(length=args.frames,reset=label=='cold'))
                assert rec['gl']==0,rec
                rec['submitMedian']=statistics.median(rec['submit'])
                rec['submit95']=sorted(rec['submit'])[int((args.frames-1)*.95)]
                data[label]=rec
                print(label,round(rec['fps'],2),round(rec['submitMedian'],2),round(rec['submit95'],2),rec['stats'],flush=True)
        if args.stress:
            stress=page.evaluate('()=>stressAtlas()')
            assert stress['after']['count']==0 and stress['after']['bytes']==0
            assert stress['after']['evictions']>0
            data['stress']=stress
            print('stress',stress['frames'][-1],flush=True)
        assert not errors, errors
        (args.out/'hero.json').write_text(json.dumps(data,indent=2))
        browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=ROOT)
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts'/'hero')
    parser.add_argument('--frames',type=int,default=72)
    parser.add_argument('--stress',action='store_true')
    run(parser.parse_args())
