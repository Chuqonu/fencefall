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
