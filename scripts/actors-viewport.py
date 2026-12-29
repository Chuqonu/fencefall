"""Verify observer-driven resize and live pointer coordinates on both local renderers."""
from pathlib import Path
import argparse
import os
import json
import runpy
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
REVIEW=runpy.run_path(str(Path(__file__).with_name('actors-review.py')))
ORIGIN=REVIEW['ORIGIN']

PROBE=r"""async ({frames})=>{
  const cv=document.querySelector('#game');
  const hud=document.querySelector('#overlay');
  const read=cv.getBoundingClientRect.bind(cv);
  let count=0;
  cv.getBoundingClientRect=()=>{count++;return read();};
  setScene('close');
  const next=()=>new Promise(requestAnimationFrame);
  async function resize(w,h,left,top) {
    for (const el of [cv,hud]) {
      Object.assign(el.style,{width:w+'px',height:h+'px',left:left+'px',top:top+'px'});
    }
    await next();await next();
    const dirty=!!r.needsRedraw?.();
    const start=count;
    draw();await next();
    return {dirty,reads:count-start,width:cv.width,height:cv.height,
      overlay:[hud.width,hud.height],expected:[w,h]};
  }
  function point() {
    const rect=read();
    const scale=Math.min(cv.width/360,cv.height/640);
    const w=Math.round(360*scale),h=Math.round(640*scale);
    const sx=241,sy=272;
    const tf=cv.__ffCameraTransform;
    const screenX=tf?(sx+tf.shakeX-tf.pivotX)*tf.zoomScale+tf.pivotX:sx;
    const screenY=tf?(sy+tf.shakeY-tf.pivotY)*tf.zoomScale+tf.pivotY:sy;
    const px=Math.round((cv.width-w)/2)+screenX*w/360;
    const py=Math.round((cv.height-h)/2)+screenY*h/640;
    const start=count;
    const p=r.pointFromClient(rect.left+rect.width*px/cv.width,rect.top+rect.height*py/cv.height);
    if(!(Math.hypot(p.sx-sx,p.sy-sy)<.2)) throw Error('Pointer shifted '+JSON.stringify(p));
    return {reads:count-start,...p,tf};
  }
  const mobile=await resize(352,626,9,12);
  let p1=point();
  const start=count;
  for(let i=0;i<frames;i++) {
    await next();
    s.time+=1/60;s.tick++;
    document.body.style.setProperty('--score',i);
    draw();
  }
  const stable=count-start;
  cv.style.left='23px';cv.style.top='42px';
  const p2=point();
  const rotated=await resize(690,380,0,0);
  const p3=point();
  const desktop=await resize(420,740,70,24);
  const p4=point();
  const pointers=[p1,p2,p3,p4];
  if (cv.__ffCameraTransform?.pivotY) {
    setScene('entry');
    s.overdrive.activeTimer=3;
    // Give the live spring a real interval after resetting the run.
    await next();
    for (const sec of [1.96,2,2.2]) {
      updateAt(sec);draw();await next();
      const p=point();
      if (!(p.tf.zoomScale>1 && p.tf.zoomScale<1.018 && p.tf.pivotY<=98))
        throw Error('Missing entry lens '+JSON.stringify(p));
      pointers.push(p);
    }
    r.render(s,{cameraMode:'battle',reducedMotion:true});
    const p=point();
    if (p.tf.zoomScale!==1 || p.tf.shakeX || p.tf.shakeY) throw Error('Motion remained active');
    pointers.push(p);
  }
  r.destroy?.();
  return {stable,mobile,rotated,desktop,pointers};
}"""

BLOOM=r"""async ()=>{
  const {createGLContext}=await import('/src/render/gl/context.js');
  const {createPostProcessor}=await import('/src/render/gl/postprocess.js');
  const canvas=document.createElement('canvas');
  const bundle=createGLContext(canvas);
  const gl=bundle.gl;
  const post=createPostProcessor(gl,321,571,false,{bloomPasses:2});
  const dims=()=>post.bloomTargets.map(t=>[t.width,t.height]);
  const count=()=>post.bloomTargets.length;
  const pass=passes=>{
    post.beginScene();
    const draws=post.endScene({bloomPasses:passes});
    if(draws!==(passes?passes*2:1)||post.lastBloomPasses!==passes) throw Error('Invalid pass count');
    const error=gl.getError();
    if(error) throw Error('WebGL error '+error);
    return {passes,draws,dims:dims()};
  };
  const frames=[pass(2)];
  if(count()!==2) throw Error('Unexpected initial bloom work');
  const first=post.bloomTargets.slice();
  frames.push(pass(4));
  if(count()!==4 || !first.every((t,i)=>post.bloomTargets[i]===t)) throw Error('Missing resources after promotion');
  post.resize(472,760);
  frames.push(pass(1),pass(0),pass(4));
  const shift=bundle.caps.isSoftwareRenderer?2:1;
  if(!dims().every(([w,h],i)=>w===(472>>(shift+i)) && h===(760>>(shift+i)))) throw Error('Stale targets after resize');
  post.dispose();post.dispose();
  if(count() || post.endScene({bloomPasses:2})) throw Error('FBO resources leaked');
  bundle.dispose();
  return frames;
}"""


HEADER=r"""async ({pad,top,board,sec})=>{
  document.body.className='shell';
  const marker=document.querySelector('.battle-top') || document.body.appendChild(document.createElement('div'));
  Object.assign(marker.style,{position:'absolute',display:innerWidth>=550&&innerWidth>=1.3*innerHeight?'none':'block',height:(98+pad)+'px',boxSizing:'border-box',
    width:'100%',paddingTop:(5+pad)+'px',background:'#111920',color:'white',textAlign:'center',zIndex:99});
  marker.className='hud battle-top';
  marker.textContent='98 px header plus simulated inset '+pad;
  const cv=document.querySelector('#game');
  for(const el of document.querySelectorAll('canvas')) {
    Object.assign(el.style,{width:board*9/16+'px',height:board+'px',top:top+'px',left:(innerWidth-board*9/16)*.5+'px'});
  }
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  r.resize();
  setScene('entry'); s.overdrive.activeTimer=3;
  updateAt(sec);draw();
  const rect=cv.getBoundingClientRect();
  const tf=cv.__ffCameraTransform;
  const {stagePoint}=await import('/src/render/viewport.js');
  const batch=[];
  for(const [x,y] of [[60,124],[282,78],[182,510],[201,178]]) {
    const p=stagePoint(x,y,tf);
    const scale=Math.min(cv.width/360,cv.height/640);
    const w=Math.round(360*scale),h=Math.round(640*scale);
    const px=(Math.round((cv.width-w)/2)+p.sx*w/360)/cv.width;
    const py=(Math.round((cv.height-h)/2)+p.sy*h/640)/cv.height;
    const sample=r.pointFromClient(rect.left+px*rect.width,rect.top+py*rect.height);
    const error=Math.hypot(x-sample.sx,y-sample.sy);
    if (!(error<.2)) throw Error('Input drift '+error);
    batch.push({x,y,error});
  }
  return {tf,batch,board,top,pad,sec};
}"""


def frames_with_header(page,backend,args):
    # Synthetic labels isolate projection from CSS changes. For actual HUD
    # and touch use actors-battle.py and the packaged game.
    records={}
    for name,w,h,top,board,pad in [('short',320,568,0,568,0),('notch',390,844,75,694,58),
                                  ('tall',375,812,73,666,0),('landscape',844,390,0,390,0)]:
        page.set_viewport_size(dict(width=w,height=h))
        row=page.evaluate(HEADER,dict(top=top,board=board,pad=pad,sec=2.1))
        assert bool(row['tf'].get('headerTop'))==(name in ('short','notch')),row
        records[name]=row
        page.screenshot(path=args.out/(backend+'-'+name+'.png'))
    return records


def run(args):
    args.out.mkdir(parents=True,exist_ok=True)
    results={}
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking'])
        for backend in ['2d','gl']:
            ctx=browser.new_context(viewport={'width':760,'height':830},offline=True,service_workers='block')
            page=ctx.new_page()
            errors=[]
            page.on('pageerror',lambda e: errors.append(str(e)))
            page.on('console',lambda m: errors.append(m.text[:500]) if m.type=='error' or 'WebGL: INVALID' in m.text else None)
            def intercept(route):
                url=route.request.url
                if url==ORIGIN:
                    return route.fulfill(body=REVIEW['HTML'],content_type='text/html')
                path=(args.root/url[len(ORIGIN):]).resolve()
                if url.startswith(ORIGIN+'src/') and path.is_relative_to(args.root.resolve()) and path.is_file() and path.suffix=='.js':
                    return route.fulfill(path=path,content_type='application/javascript')
                errors.append('Unexpected resource '+url[:120])
                route.abort()
            page.route('**/*',intercept)
            page.goto(ORIGIN)
            setup=page.evaluate(REVIEW['SETUP'],dict(backend=backend,seed=14017,stage=1,size=15,portrait=False,facing=0,sampled=True))
            headers=frames_with_header(page,backend,args) if args.headers else {}
            if args.headers:
                page.evaluate("""()=>{document.body.className='';document.querySelector('.battle-top').remove()}""")
                page.set_viewport_size(dict(width=760,height=830))
            result=page.evaluate(PROBE,dict(frames=args.frames))
            result['headers']=headers
            if backend=='gl' and not args.allow_reads:
                result['bloom']=page.evaluate(BLOOM)
            print(backend,result,flush=True)
            assert not errors,errors
            for scene in ['mobile','rotated','desktop']:
                rec=result[scene]
                width,height=rec['overlay'] if backend=='gl' else [rec['width'],rec['height']]
                assert [width,height]==rec['expected'],rec
                if not args.allow_reads:
                    assert rec['dirty'] and rec['reads']==1,rec
            if not args.allow_reads:
                assert result['stable']==0 and len(result['pointers'])==8,result
                assert all(point['reads']==1 for point in result['pointers']),result
            results[backend]={'initial':setup,'probe':result}
            ctx.close()
        (args.out/'viewport.json').write_text(json.dumps(dict(version=browser.version,frames=args.frames,**results),indent=2))
        browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=ROOT)
    parser.add_argument('--out',type=Path,default=ROOT/'artifacts'/'viewport')
    parser.add_argument('--frames',type=int,default=12)
    parser.add_argument('--headers',action='store_true',help='Also verify short boards with simulated HUD insets')
    parser.add_argument('--allow-reads',action='store_true',help='Record a pre-observer baseline')
    run(parser.parse_args())
