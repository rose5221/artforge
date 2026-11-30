// 全流程验证：驱动本机 Chrome 走一遍 拍摄 → 抠图 → 像素装置 → 底板 → 暂存 → 古诗 → 出图。
// 用法：先 `npm run build && node server.mjs &`，再 `node tests/e2e.mjs`。截图落在 /tmp/artforge-e2e/。
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] || 'http://127.0.0.1:4188';
const out = '/tmp/artforge-e2e';
mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--no-first-run', '--window-size=1500,1000'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1500, height: 1000 });
const errors = [];
page.on('pageerror', e => { errors.push(String(e)); console.log('  ✗ pageerror', (e.stack || String(e)).slice(0, 700)); });
page.on('console', async m => { if (m.type() === 'error') { const txt = m.text(); errors.push(txt); console.log('  ✗ console', txt.slice(0, 700)); } });
const shot = name => page.screenshot({ path: `${out}/${name}.png` });
const step = async (name, fn) => { console.log(`▸ ${name}`); const t = Date.now(); await fn(); console.log(`  ✓ ${((Date.now() - t) / 1000).toFixed(1)}s`); };
const visible = sel => page.waitForFunction(s => { const el = document.querySelector(s); return el && !el.hidden && el.offsetParent !== null; }, { timeout: 60000 }, sel);

await step('打开首页，新建工程', async () => {
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await visible('#btn-new');
  await page.type('#new-name', '验证工程');
  await page.click('#btn-new');
  await visible('#view-capture');
});

await step('上传照片 → 扫描 → 进入抠图', async () => {
  const input = await page.$('#file-photo');
  await input.uploadFile('tests/fixtures/portrait.jpg');
  await visible('#view-cutout');
  await page.waitForFunction(() => document.getElementById('cutout-canvas').width > 0);
});

await step('自动抠图（ISNet / WASM）', async () => {
  await page.click('#btn-auto');
  await visible('#cutout-progress');
  await page.waitForFunction(() => document.getElementById('cutout-progress').hidden, { timeout: 120000 });
  await shot('01-cutout-auto');
});

await step('手动画笔：抹掉一块再撤销', async () => {
  const box = await (await page.$('#cutout-canvas')).boundingBox();
  await page.click('#brush-mode [data-mode="erase"]');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6, { steps: 8 });
  await page.mouse.up();
  await shot('02-cutout-erased');
  await page.click('#btn-mask-undo');
});

await step('确认素材，进入像素装置', async () => {
  await page.click('#btn-cutout-ok');
  await visible('#view-art');
  await page.waitForFunction(() => document.getElementById('art-preview').width > 0);
  const stats = await page.$eval('#pixel-stats', el => el.textContent);
  console.log('  ·', stats);
});

await step('九个像素预设逐个出图', async () => {
  const total = await page.$$eval('#preset-strip .preset', els => els.length);
  console.log(`  · 共 ${total} 个预设`);
  for (let i = 0; i < total; i++) {
    const cards = await page.$$('#preset-strip .preset');
    await cards[i].click();
    await page.waitForFunction(n => document.querySelectorAll('#preset-strip .preset')[n].classList.contains('on') && document.getElementById('art-preview').width > 0, {}, i);
    await new Promise(r => setTimeout(r, 500));
    const name = await page.$eval('#preset-strip .preset.on b', e => e.textContent);
    const stats = await page.$eval('#pixel-stats', el => el.textContent);
    console.log(`  · ${name} — ${stats}`);
    const el = await page.$('#art-preview');
    await el.screenshot({ path: `${out}/preset-${i}.png` });
  }
  await shot('03-pixel-presets');
});

await step('像素网格与参数组', async () => {
  await page.click('#btn-art-grid');
  await new Promise(r => setTimeout(r, 300));
  await shot('04-pixel-grid');
  await page.click('#btn-art-grid');
  const groups = await page.$$eval('.param-group summary', els => els.map(e => e.textContent.trim()));
  console.log('  · 参数组', groups.join(' / '));
});

await step('加入底板', async () => {
  await page.click('#btn-art-add');
  await visible('#view-bench');
  await new Promise(r => setTimeout(r, 1200));
  await shot('05-bench');
});

await step('换底板：大理石 / 网格 / 全息镭射', async () => {
  await page.click('#bench-tabs [data-tab="board"]');
  for (const id of ['marble', 'grid', 'holo']) {
    await page.click(`#bg-textures .swatch[data-id="${id}"]`);
    await new Promise(r => setTimeout(r, 1200));
    await shot(`06-bench-bg-${id}`);
  }
  await page.click('#bg-textures .swatch[data-id="paper"]');
  await new Promise(r => setTimeout(r, 800));
});

await step('选中素材：复制、翻转、置顶、硬影', async () => {
  await page.click('#bench-tabs [data-tab="items"]');
  const box = await (await page.$('#bench')).boundingBox();
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await visible('#sel-tools');
  await page.click('[data-act="copy"]');
  await page.click('[data-act="flip"]');
  await page.click('[data-act="front"]');
  await page.click('#sel-shadow [data-shadow="hard"]');
  await new Promise(r => setTimeout(r, 600));
  await shot('07-bench-copied');
});

await step('暂存并继续拍 → 首页出现存档', async () => {
  await page.click('#btn-bench-save');
  await visible('#view-capture');
  await page.click('#btn-capture-back');
  await visible('#view-home');
  await page.waitForFunction(() => document.querySelectorAll('.project').length === 1, { timeout: 10000 });
  await shot('08-home-archive');
});

await step('重新打开存档，产出 → 排版', async () => {
  await page.click('.project');
  await visible('#view-bench');
  await new Promise(r => setTimeout(r, 1200));
  await page.click('#btn-bench-next');
  await visible('#type-actions');
});

await step('古诗装置：白话换字并放到画面', async () => {
  await page.waitForFunction(() => /组词义对应|未能载入/.test(document.getElementById('pd-status')?.textContent || ''), { timeout: 30000 });
  await page.type('#pd-input', '今天我很累，只想一个人安静地待着。');
  await page.click('#pd-run');
  await visible('#pd-map');
  await page.click('.pd-token');
  await visible('#pd-cards');
  await page.click('.pd-card .pd-choice');
  await shot('09-poem-device');
  await page.click('#pd-insert');
  await new Promise(r => setTimeout(r, 800));
  await shot('10-type');
});

await step('出图', async () => {
  await page.click('#btn-type-next');
  await visible('#view-export');
  await page.waitForFunction(() => { const im = document.getElementById('export-preview'); return im.src.startsWith('blob:') && im.naturalWidth > 0; }, { timeout: 60000 });
  await shot('11-export');
  const size = await page.$eval('#export-preview', im => `${im.naturalWidth}×${im.naturalHeight}`);
  console.log(`  · 出图尺寸 ${size}`);
});

console.log(errors.length ? `\n✗ 共 ${errors.length} 条页面错误` : '\n✓ 全流程无页面错误');
await browser.close();
process.exit(errors.length ? 1 : 0);
