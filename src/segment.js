// 自动抠图：ISNet（MIT，88MB fp16）经 transformers.js 在本机 WASM 推理，模型与运行时都自托管。
import { AutoModel, AutoProcessor, RawImage, env } from '@huggingface/transformers';

env.allowLocalModels = true;
env.useBrowserCache = false;
const base = import.meta.env.BASE_URL;
env.localModelPath = `${base}models/`;
env.remoteHost = `${base}models/`; // 兜底：任何找不到的文件都只在本机找，不出外网
env.backends.onnx.wasm.wasmPaths = `${base}ort/`;
// 托管环境拿不到 COOP/COEP 时退回单线程，慢一些但能跑。
if (!self.crossOriginIsolated) { env.backends.onnx.wasm.numThreads = 1; env.backends.onnx.wasm.proxy = false; }

let session = null;

export async function autoCutout(image, onStatus = () => {}) {
  onStatus('正在唤醒抠图模型');
  if (!session) {
    const model = await AutoModel.from_pretrained('isnet', { device: 'wasm', dtype: 'fp16' });
    const processor = await AutoProcessor.from_pretrained('isnet');
    session = { model, processor };
  }
  onStatus('正在识别主体');
  const raw = new RawImage(new Uint8ClampedArray(image.data), image.width, image.height, 4).rgb();
  const { pixel_values } = await session.processor(raw);
  const out = await session.model({ input: pixel_values });
  const tensor = Array.isArray(out) ? out[0] : Object.values(out)[0];
  onStatus('正在合成蒙版');
  const [, , sh, sw] = tensor.dims, src = tensor.data;
  const { width: w, height: h } = image, mask = new Float32Array(w * h);
  const sx = sw / w, sy = sh / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(sh - 1, (y + 0.5) * sy - 0.5)), y0 = Math.floor(fy), y1 = Math.min(sh - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(sw - 1, (x + 0.5) * sx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(sw - 1, x0 + 1), wx = fx - x0;
      const a = src[y0 * sw + x0] * (1 - wx) + src[y0 * sw + x1] * wx, b = src[y1 * sw + x0] * (1 - wx) + src[y1 * sw + x1] * wx;
      mask[y * w + x] = Math.min(1, Math.max(0, a * (1 - wy) + b * wy));
    }
  }
  return mask;
}
