// 首次启动时把抠图模型下到 public/models/isnet/onnx/。也可离线：把文件放到该路径即跳过。
import { createWriteStream } from 'node:fs';
import { mkdir, stat, rename, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(root, 'public/models/isnet/onnx/model_fp16.onnx');
const URLS = [
  'https://huggingface.co/imgly/isnet-general-onnx/resolve/main/onnx/model_fp16.onnx',
  'https://hf-mirror.com/imgly/isnet-general-onnx/resolve/main/onnx/model_fp16.onnx',
];
const SHA = 'd39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402';

const exists = async p => stat(p).then(s => s.size > 1e8).catch(() => false);
if (await exists(target)) { console.log('模型已就绪。'); process.exit(0); }
await mkdir(dirname(target), { recursive: true });

for (const url of URLS) {
  const tmp = target + '.part';
  try {
    console.log('下载模型：' + url);
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
    const total = Number(res.headers.get('content-length') || 0);
    let got = 0, last = Date.now();
    const hash = createHash('sha256');
    const out = createWriteStream(tmp);
    for await (const chunk of res.body) {
      hash.update(chunk); out.write(chunk); got += chunk.length;
      if (Date.now() - last > 1500) { last = Date.now(); process.stdout.write(`\r  ${(got / 1048576).toFixed(1)}${total ? '/' + (total / 1048576).toFixed(1) : ''} MB`); }
    }
    await new Promise(r => out.end(r));
    process.stdout.write('\n');
    if (hash.digest('hex') !== SHA) throw new Error('校验失败，文件不完整');
    await rename(tmp, target);
    console.log('模型下载完成并通过校验。');
    process.exit(0);
  } catch (error) {
    await unlink(tmp).catch(() => {});
    console.log('  ' + error.message);
  }
}
console.error('模型未能下载。请手动把 model_fp16.onnx 放到 public/models/isnet/onnx/，或重试。');
process.exit(1);
