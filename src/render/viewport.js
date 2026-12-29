import { ARENA } from '../shared.js';

// Moving combat HUD values can leave layout dirty. Reading the canvas
// bounding rect in every draw forces the browser to flush that work before
// submitting the scene. Cache dimensions between observer notifications.
// Positions are NOT cached for input: a page scroll can move the canvas
// without changing its content box.
export function watchCanvasBox(canvas,measure) {
  let observer=null;
  let bounds=null;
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
      bounds=box?.width>2 && box?.height>2 ? box : null;
      return box;
    }
    return bounds;
  }
  return {
    read,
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
