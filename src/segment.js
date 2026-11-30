// 主线程只负责调度：把 ImageData 交给 Worker，拿回 Float32 蒙版；支持取消。
let worker = null;
let active = null;
let sequence = 0;

export function autoCutout(image, onStatus = () => {}, model = 'portrait') {
  if (typeof Worker === 'undefined') return Promise.reject(new Error('当前环境不支持 Web Worker'));
  if (active) active.cancel();
  if (!worker) worker = new Worker(new URL('./segment.worker.js', import.meta.url), { type: 'module' });
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker?.removeEventListener('message', handler);
      worker?.removeEventListener('error', onError);
      if (active?.id === id) active = null;
    };
    const handler = event => {
      const message = event.data;
      if (message.id !== id) return;
      if (message.type === 'status') onStatus(message.text);
      else if (message.type === 'result') { cleanup(); resolve(new Float32Array(message.mask)); }
      else if (message.type === 'error') { cleanup(); reject(new Error(message.message)); }
    };
    const onError = event => {
      cleanup();
      worker?.terminate(); worker = null;
      reject(new Error(event.message || '抠图 Worker 启动失败'));
    };
    active = {
      id,
      cancel: () => {
        cleanup();
        worker?.terminate(); worker = null;
        reject(new DOMException('cancelled', 'AbortError'));
      },
    };
    worker.addEventListener('message', handler);
    worker.addEventListener('error', onError);
    const copy = new Uint8ClampedArray(image.data);
    worker.postMessage({ id, width: image.width, height: image.height, data: copy.buffer, model }, [copy.buffer]);
  });
}

export function cancelAutoCutout() {
  active?.cancel();
}
