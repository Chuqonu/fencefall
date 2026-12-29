import { ARENA } from '../shared.js';

// Moving combat HUD values can leave layout dirty. Reading the canvas
// bounding rect in every draw forces the browser to flush that work before
// submitting the scene. Cache dimensions between observer notifications.
// Positions are NOT cached for input: a page scroll can move the canvas
// without changing its content box.
export function watchCanvasBox(canvas,measure) {
  let observer=null;
  let bounds=null;
  let header=null;
  if (typeof globalThis.ResizeObserver==='function') {
    try {
      observer=new globalThis.ResizeObserver(entries=>{
        const size=entries?.[0]?.contentRect;
        if (!bounds || !size || Math.abs(size.width-bounds.width)>.25
            || Math.abs(size.height-bounds.height)>.25) bounds=null;
      });
      observer.observe(canvas);
    } catch {
      observer?.disconnect?.();
      observer=null;
    }
  }
  function read(force=false) {
    if (!observer || force || !bounds) {
      const box=measure();
      header=measureHeader(canvas,box);
      bounds=box?.width>2 && box?.height>2 ? box : null;
      return box;
    }
    return bounds;
  }
  return {
    read,
    header:()=>header,
    dirty:()=>!!observer && !bounds,
    dispose() {
      observer?.disconnect?.();
      observer=null;
      bounds=null;
    },
  };
}

// The game projects the street first, then zooms around a screen pivot
// and applies shake inside that zoom. Undo the same operations in reverse.
// A renderer switching backends may not yet have drawn its first frame.
export function unstagePoint(rawSx,rawSy,tf) {
  if (!tf) return {sx:rawSx,sy:rawSy};
  const z=Number.isFinite(tf.zoomScale) && tf.zoomScale>.5 ? tf.zoomScale : 1;
  const px=Number.isFinite(tf.pivotX) ? tf.pivotX : ARENA.width/2;
  const py=Number.isFinite(tf.pivotY) ? tf.pivotY : ARENA.height/2;
  const dx=Number.isFinite(tf.shakeX) ? tf.shakeX : 0;
  const dy=Number.isFinite(tf.shakeY) ? tf.shakeY : 0;
  return {sx:(rawSx-px)/z+px-dx, sy:(rawSy-py)/z+py-dy};
}

// Keep the entry lane clear of the fixed boss panel even during Overdrive.
// Ease in as the scout appears, then release the shot as its feet cross
// into open street. The gun stays above the lower wall meter throughout.
export function stageLens(state,zoom=1,shakeX=0,shakeY=0,pivotY=ARENA.height/2) {
  const lead=state?.preview || state?.enemies?.find?.(e=>e?.isBoss && !e.dead);
  let frame=0;
  if (lead?.approaching) frame=lead.pose?.visible ?? 0;
  else if (lead && lead.y<155) {
    const x=Math.max(0,(lead.y-24)/131);
    frame=1-x*x*(3-2*x);
  }
  const travel=8*frame;
  return {
    zoomScale:zoom>1.0005 ? zoom+frame*(Math.min(zoom,1.017)-zoom) : 1,
    pivotX:ARENA.width/2,
    pivotY:pivotY+frame*(96-pivotY),
    shakeX:Math.abs(shakeX)>.04 ? shakeX : 0,
    shakeY:travel+(Math.abs(shakeY)>.04 ? shakeY : 0),
  };
}

export function stagePoint(sx,sy,tf) {
  return {
    sx:(sx+tf.shakeX-tf.pivotX)*tf.zoomScale+tf.pivotX,
    sy:(sy+tf.shakeY-tf.pivotY)*tf.zoomScale+tf.pivotY,
  };
}

export function applyStageLens(ctx,tf) {
  if (tf.zoomScale!==1) {
    ctx.translate(tf.pivotX,tf.pivotY);
    ctx.scale(tf.zoomScale,tf.zoomScale);
    ctx.translate(-tf.pivotX,-tf.pivotY);
  }
  if (tf.shakeX || tf.shakeY) ctx.translate(tf.shakeX,tf.shakeY);
}

// The boss panel is always allocated for a whole mission. Using its maximum
// extent instead of the current label height avoids moving the target when a
// wave starts. Keep a uniform pixel aspect and anchor the view at the foot of
// the wall. The landscape shell puts the controls outside the arena.
export function headerFrame(clientW,clientH,boardTop,boardHeight,extra=0) {
  if (![clientW,clientH,boardTop,boardHeight,extra].every(Number.isFinite)
      || clientW<1 || clientH<1 || boardHeight<2
      || (clientW>=550 && clientW>=clientH*1.30)) return null;
  const top=Math.max(0,(98+Math.max(0,extra)-boardTop)*ARENA.height/boardHeight);
  if (top<31) return null;
  const scale=Math.max(.87,1-Math.max(0,top+26-91)/(ARENA.height-91));
  return {top,scale};
}

function measureHeader(canvas,box) {
  const shell=canvas?.closest?.('.shell');
  const win=canvas?.ownerDocument?.defaultView;
  if (!shell || !win || !box) return null;
  const header=shell.querySelector?.('.hud.battle-top');
  if (!header) return null;
  const pad=parseFloat(win.getComputedStyle(header).paddingTop)||5;
  return headerFrame(win.innerWidth,win.innerHeight,box.top,box.height,pad-5);
}

// Compose the layout fit outside the live zoom. The same single inverse in
// unstagePoint consequently handles the HUD, both renderers and shell input.
export function fitStageLens(live,frame) {
  if (!frame) return live;
  const k=frame.scale;
  return {
    ...live,
    zoomScale:k*live.zoomScale,
    shakeY:live.shakeY+(1-k)*(ARENA.height-live.pivotY)/(k*live.zoomScale),
    headerTop:frame.top,
    fit:k,
  };
}
