/**
 * One in-flight chapter. A worker transfers each layer as soon as it is
 * usable, so the three GPU uploads are spread over the bake. Embedded views
 * that disable blob workers use the exact same loops in short frame slices.
 */
export function beginMaterialJob({ source, layers, rig, size, accept, status, allowWorker = true }) {
  let worker = null;
  let frame = null;
  let url = null;
  let stopped = false;

  function dropWorker() {
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      worker = null;
    }
    if (url) {
      URL.revokeObjectURL(url);
      url = null;
    }
  }

  function stop() {
    stopped = true;
    dropWorker();
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  }

  function onLayer(layer) {
    if (stopped) return;
    accept(layer);
    if (layer.name === 'facade') stop();
  }

  function useFrameSlices(reason) {
    if (stopped || frame !== null) return;
    dropWorker();
    status('slices', reason);
    const iterator = layers(rig, size);
    const slice = () => {
      frame = null;
      if (stopped) return;
      const start = performance.now();
      do {
        const next = iterator.next();
        if (next.done) { stop(); return; }
        if (next.value) {
          onLayer(next.value);
          break;
        }
      } while (performance.now() - start < 4);
      if (!stopped) frame = requestAnimationFrame(slice);
    };
    frame = requestAnimationFrame(slice);
  }

  if (allowWorker && typeof Worker === 'function' && typeof Blob === 'function'
      && typeof globalThis.URL?.createObjectURL === 'function') {
    try {
      url = URL.createObjectURL(new Blob([source()], { type: 'text/javascript' }));
      worker = new Worker(url, { name: 'Fencefall Materials' });
      worker.onmessage = event => {
        if (worker === event.target) onLayer(event.data);
      };
      worker.onerror = event => {
        // A webview can reject an object URL after the constructor succeeded.
        event.preventDefault();
        useFrameSlices(event.message || 'worker blocked');
      };
      worker.onmessageerror = () => useFrameSlices('texture transfer failed');
      worker.postMessage({ rig, size });
      status('worker', '');
    } catch (error) {
      useFrameSlices(String(error?.message || error));
    }
  } else {
    useFrameSlices(allowWorker ? 'worker unavailable' : '');
  }
  return stop;
}
