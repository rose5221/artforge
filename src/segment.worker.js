// 抠图推理放在 Worker 里：模型加载和 88 MB 推理不阻塞主线程，取消时直接 terminate。
import { AutoModel, AutoProcessor, RawImage, env } from '@huggingface/transformers';

const base = import.meta.env.BASE_URL;
env.allowLocalModels = true;
env.useBrowserCache = false;
env.localModelPath = `${base}models/`;
env.remoteHost = `${base}models/`;
env.backends.onnx.wasm.wasmPaths = `${base}ort/`;
if (!self.crossOriginIsolated) {
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
}

const sessions = new Map();

async function getSession(kind) {
  if (sessions.has(kind)) return sessions.get(kind);
  // 只保留一个模型，手机上不把 ISNet 和 MODNet 同时压在内存里。
  for (const key of [...sessions.keys()]) if (key !== kind) sessions.delete(key);
  const model = kind === 'portrait'
    ? await AutoModel.from_pretrained('modnet', { device: 'wasm', dtype: 'fp16' })
    : await AutoModel.from_pretrained('isnet', { device: 'wasm', dtype: 'fp16' });
  const processor = await AutoProcessor.from_pretrained(kind === 'portrait' ? 'modnet' : 'isnet');
  const session = { model, processor, kind };
  sessions.set(kind, session);
  return session;
}

self.onmessage = async event => {
  const { id, width, height, data, model: kind = 'portrait' } = event.data;
  const post = (message, transfer = []) => self.postMessage({ id, ...message }, transfer);
  try {
    post({ type: 'status', text: kind === 'portrait' ? '正在唤醒人像模型' : '正在唤醒通用模型' });
    const session = await getSession(kind);
    post({ type: 'status', text: kind === 'portrait' ? '正在识别人像与发丝' : '正在识别主体' });
    const raw = new RawImage(new Uint8ClampedArray(data), width, height, 4).rgb();
    const { pixel_values } = await session.processor(raw);
    const out = await session.model({ input: pixel_values });
    const tensor = kind === 'portrait'
      ? (out.output || out[Object.keys(out)[0]])
      : (Array.isArray(out) ? out[0] : Object.values(out)[0]);
    post({ type: 'status', text: '正在合成蒙版' });
    const dims = tensor.dims, sh = dims[dims.length - 2], sw = dims[dims.length - 1], src = tensor.data;
    const mask = new Float32Array(width * height);
    const sx = sw / width, sy = sh / height;
    for (let y = 0; y < height; y++) {
      const fy = Math.max(0, Math.min(sh - 1, (y + 0.5) * sy - 0.5)), y0 = Math.floor(fy), y1 = Math.min(sh - 1, y0 + 1), wy = fy - y0;
      for (let x = 0; x < width; x++) {
        const fx = Math.max(0, Math.min(sw - 1, (x + 0.5) * sx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(sw - 1, x0 + 1), wx = fx - x0;
        const a = src[y0 * sw + x0] * (1 - wx) + src[y0 * sw + x1] * wx;
        const b = src[y1 * sw + x0] * (1 - wx) + src[y1 * sw + x1] * wx;
        mask[y * width + x] = Math.min(1, Math.max(0, a * (1 - wy) + b * wy));
      }
    }
    post({ type: 'result', mask: mask.buffer }, [mask.buffer]);
  } catch (error) {
    post({ type: 'error', message: error?.message || String(error) });
  }
};
