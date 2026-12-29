"""Compare the on-demand GPU atlas for wave 21 hardware in one offline WebGL session.
Numbers are JS submission and a one-pixel synchronous GPU readback, not frame rate.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import argparse
import os
import json
import statistics

ROOT=Path(__file__).resolve().parents[1]
ORIGIN='http://localhost/'

SETUP=r"""async args => {
  const names=['state','render/gatling-assets','render/camera3d','render/gl/context',
    'render/gl/textures-pbr','render/gl/actors3d','render/gl/postprocess','render/gl/math3d','render/gl/vfx3d',
    'render/gl/world3d'];
  const [{createRun},{getGatlingBattleSprites},{CAMERA_3D,getBiomeLighting},{createGLContext},
   {createActorAtlasCache,createBiomePBRCache},{createActors3D},{createPostProcessor},{buildBattleCamera3D},
   {collectDynamicLights},{createWorld3D}]=await Promise.all(names.map(n=>import('/src/'+n+'.js')));
  const start=performance.now();
  while(getGatlingBattleSprites().rev<2&&performance.now()-start<5000) await new Promise(requestAnimationFrame);
  const cv=document.querySelector('canvas');
  const {gl,useHalfFloat,caps}=createGLContext(cv);
  if(!gl||getGatlingBattleSprites().rev<2) throw Error('Missing WebGL or Gatling sprites');
  const s=createRun({stage:args.stage,seed:14017,runId:'cold-hardware'});
  s.time=12;s.tick=720;
  s.hazards=[];
  for(const y of [194,475]) {
    const add=(kind,x,height=0)=>s.hazards.push({kind,x,y:y-height,id:'h'+s.hazards.length,time:2});
    add('drone',55,14);add('repair_drone',120,14);
    add('ice_storm',198);add('frag_mine',150);add('frag_mine',90);
    add('heavy_tank',276,4);
  }
  s.projectiles=['thermobaric','interceptor_missile','air_blade','glacier'].map((kind,i)=>({
    kind,x:61+i*78,y:306,vx:32,vy:-330,id:'p'+i,life:2,
  }));
  const cam=buildBattleCamera3D(CAMERA_3D,360/640);
  const lighting=getBiomeLighting(s,false);
  const lights=collectDynamicLights(s,0,{lighting,maxLights:10});
  const params={lighting,reduced:false,aimAngle:-1.92,volleyCount:3,barrelAngle:.2,spinSpeed:20,recoil:0};
  const spec={
    reference:{assetSizePx:256,heroSizePx:256},
    optimized:{},
    detail:{assetSizePx:256,heroSizePx:384},
    compact:{assetSizePx:96,heroSizePx:192},
  };
  const drain=()=>{
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
    if(gl.getError())throw Error('Unexpected GL error');
  };
  window.sample=async mode=>{
    await new Promise(requestAnimationFrame);
    const atlas=createActorAtlasCache(gl,spec[mode]);
    const records=[];
    function take(id,fn) {
      const start=performance.now();
      const item=fn();
      records.push({id,size:item.width,bytes:item.bytes,ms:performance.now()-start});
    }
    drain();
    const a=performance.now();
    take('mine0',()=>atlas.getMineSprite({armedPhase:0}));
    take('mine1',()=>atlas.getMineSprite({armedPhase:1}));
    take('base',()=>atlas.getHeroSprite({heroLayer:'base'}));
    take('barrel',()=>atlas.getHeroSprite({heroLayer:'assembly',volleyCount:3,spinSpeed:20}));
    for(let i=0;i<4;i++)take('drone'+i,()=>atlas.getDroneSprite({rotorPhase:i}));
    take('interceptor',()=>atlas.getHazardPropSprite('interceptor_missile',0));
    take('cryo',()=>atlas.getHazardPropSprite('cryo_pylon',1));
    const submitted=performance.now()-a;
    drain();
    const synced=performance.now()-a;
    const stats=atlas.stats();
    atlas.dispose();
    if(stats.count!==10||stats.bytes>stats.maxBytes)throw Error('Bad atlas');
    return {mode,submitted,synced,stats,records};
  };
  window.snapshot=mode=>{
    const atlas=createActorAtlasCache(gl,spec[mode]);
    const pbr=createBiomePBRCache(gl,1,{texSize:512});
    const world=createWorld3D(gl,pbr);
    const actors=createActors3D(gl,atlas);
    const post=createPostProcessor(gl,cv.width,cv.height,useHalfFloat);
    post.beginScene();
    atlas.beginFrame();
    world.renderBackdrop(cam,s,0,lights,params);
    actors.renderGroundHardware(cam,s,0,lights,params);
    world.renderRampart(cam,s,0,lights,params);
    actors.renderDefenders(cam,s,0,lights,params);
    actors.renderAerialHardware(cam,s,0,lights,params);
    atlas.endFrame();
    post.endScene({bloomPasses:2,time:0,exposure:lighting.exposure,chromaticAberration:0});
    if(gl.getError())throw Error('Snapshot error');
    const stats=atlas.stats();
    actors.dispose();atlas.dispose();world.dispose();pbr.dispose();post.dispose();
    return stats;
  };
  return {software:caps.isSoftwareRenderer,stage:s.stageNumber,seed:14017};
}"""


def run(args):
    args.out.mkdir(parents=True,exist_ok=True)
    errors=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking'])
        w=args.width
        h=round(w*640/360)
        # Isolated, offline and synthetic. No account cookies.
        ctx=browser.new_context(viewport={'width':w,'height':h},offline=True,service_workers='block')
        page=ctx.new_page()
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('console',lambda m: errors.append(m.text[:500]) if m.type=='error' or 'WebGL: INVALID' in m.text else None)
        def intercept(route):
            url=route.request.url
            if url==ORIGIN:
                html=f'<!doctype html><body style="margin:0"><canvas width="{w}" height="{h}"></canvas></body>'
                return route.fulfill(body=html,content_type='text/html')
            path=(args.root/url[len(ORIGIN):]).resolve()
            if url.startswith(ORIGIN+'src/') and path.is_relative_to(args.root.resolve()) and path.is_file() and path.suffix=='.js':
                return route.fulfill(path=path,content_type='application/javascript')
            errors.append('Unexpected resource '+url[:120])
            route.abort()
        page.route('**/*',intercept)
        page.goto(ORIGIN)
        report=page.evaluate(SETUP,{'stage':args.stage})
        report.update(version=browser.version,size=[w,h],fresh=args.fresh,measurements=[],scenes={})
        modes=args.modes.split(',')
        for i in range(args.pairs):
            for mode in (modes[::-1] if i%2 else modes):
                if args.fresh and report['measurements']:
                    page.reload()
                    page.evaluate(SETUP,{'stage':args.stage})
                data=page.evaluate('mode=>sample(mode)',mode)
                report['measurements'].append(data)
                print(mode,round(data['submitted'],2),round(data['synced'],2),
                      data['stats']['bytes'],data['stats']['scratchBytes'],flush=True)
        for mode in modes:
            group=[row for row in report['measurements'] if row['mode']==mode]
            if group:
                print(mode,'median',
                    *(round(statistics.median(row[key] for row in group),2) for key in ['submitted','synced']),flush=True)
            if not args.no_capture:
                report['scenes'][mode]=page.evaluate('mode=>snapshot(mode)',mode)
                page.screenshot(path=args.out/(mode+'.png'))
        assert not errors,errors
        (args.out/'hardware.json').write_text(json.dumps(report,indent=2))
        browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=ROOT)
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts'/'hardware')
    parser.add_argument('--width',type=int,default=324)
    parser.add_argument('--pairs',type=int,default=4)
    parser.add_argument('--stage',type=int,default=200)
    parser.add_argument('--modes',default='reference,optimized')
    parser.add_argument('--fresh',action='store_true',help='Reload the ESM page before each cold atlas')
    parser.add_argument('--no-capture',action='store_true')
    run(parser.parse_args())
