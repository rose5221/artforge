// 像素工坊回归：上传 → 直接取整张素材 → 像素装置 → 预设 → 底板 → 文字 → 出图。
// 用法：npm run build && node server.mjs &，再 node tests/pixel.mjs [base]
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] || 'http://127.0.0.1:4188';
const out = '/tmp/artforge-pixel';
mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--no-first-run', '--window-size=1440,1000'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });
const errors = [];
page.on('pageerror', e => { errors.push(String(e)); console.log('  ✗ pageerror', (e.stack || String(e)).slice(0, 900)); });
page.on('console', async m => { if (m.type() === 'error') { const txt = m.text(); errors.push(txt); console.log('  ✗ console', txt.slice(0, 900)); } });
const shot = name => page.screenshot({ path: `${out}/${name}.png` });
const step = async (name, fn) => { console.log(`▸ ${name}`); const t = Date.now(); await fn(); console.log(`  ✓ ${((Date.now() - t) / 1000).toFixed(1)}s`); };
const visible = sel => page.waitForFunction(s => { const el = document.querySelector(s); return el && !el.hidden && el.offsetParent !== null; }, { timeout: 60000 }, sel);

await step('首页', async () => {
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await visible('#btn-new');
  await shot('01-home');
});

await step('上传照片，跳过自动抠图直接取整张', async () => {
  await page.click('#btn-new');
  await visible('#view-capture');
  const input = await page.$('#file-photo');
  await input.uploadFile('tests/fixtures/portrait.jpg');
  await visible('#view-cutout');
  await page.waitForFunction(() => document.getElementById('cutout-canvas').width > 0);
  await page.click('#btn-cutout-ok');
  await visible('#view-art');
  await page.waitForFunction(() => document.getElementById('art-preview').width > 0);
});

await step('像素预览与参数', async () => {
  const stats = await page.$eval('#pixel-stats', el => el.textContent);
  console.log('  ·', stats);
  const presets = await page.$$eval('#preset-strip .preset', els => els.map(e => e.textContent.trim()));
  console.log('  · 预设', presets.length, presets.slice(0, 4).join(' / '));
  await shot('02-pixel-default');
});

await step('逐个预设出图', async () => {
  const total = await page.$$eval('#preset-strip .preset', els => els.length);
  for (let i = 0; i < total; i++) {
    const cards = await page.$$('#preset-strip .preset');
    await cards[i].click();
    await new Promise(r => setTimeout(r, 500));
    const name = await page.$eval('#preset-strip .preset.on b', e => e.textContent);
    const stats = await page.$eval('#pixel-stats', el => el.textContent);
    console.log(`  · ${name} — ${stats}`);
    const el = await page.$('#art-preview');
    await el.screenshot({ path: `${out}/preset-${i}.png` });
  }
  await shot('03-pixel-presets');
});

await step('像素网格与参数折叠', async () => {
  await page.click('#btn-art-grid');
  await new Promise(r => setTimeout(r, 200));
  await shot('04-pixel-grid');
  const groups = await page.$$eval('.param-group summary', els => els.map(e => e.textContent.trim()));
  console.log('  · 参数组', groups.join(' / '));
  await page.click('#btn-art-grid');
});

await step('加入底板', async () => {
  await page.click('#btn-art-add');
  await visible('#view-bench');
  await new Promise(r => setTimeout(r, 1000));
  await shot('05-bench');
});

await step('文字：古诗词表 + 直接写', async () => {
  await page.click('#bench-tabs [data-tab="text"]');
  await page.waitForFunction(() => {
    const el = document.querySelector('#pd-status');
    return el && !el.textContent.includes('载入中');
  }, { timeout: 30000 });
  const status = await page.$eval('#pd-status', el => el.textContent);
  console.log('  ·', status);
  await page.type('#pd-input', '夜深了，城市的灯还亮着。');
  await page.click('#pd-run');
  await new Promise(r => setTimeout(r, 400));
  const mapCount = await page.$$eval('#pd-map .pd-token', els => els.length);
  console.log('  · 词块', mapCount);
  await shot('06-poem');
  await page.click('#pd-insert');
  await new Promise(r => setTimeout(r, 400));
  const textObjects = await page.evaluate(() => window.artforge.bench.canvas.getObjects().filter(o => o.af?.type === 'text').length);
  console.log('  · 画面文字对象', textObjects);
  await page.evaluate(() => { const d = document.querySelector('#text-input').closest('details'); if (d) d.open = true; });
  await page.$eval('#text-input', el => { el.value = '像素不死'; });
  await page.click('#btn-text-input-add');
  await new Promise(r => setTimeout(r, 300));
  const textObjects2 = await page.evaluate(() => window.artforge.bench.canvas.getObjects().filter(o => o.af?.type === 'text').length);
  console.log('  · 直接写后文字对象', textObjects2);
  await shot('07-text');
});

await step('出图', async () => {
  await page.click('#btn-bench-next');
  await visible('#type-actions');
  await page.click('#btn-type-next');
  await visible('#view-export');
  await page.waitForFunction(() => document.getElementById('export-preview').src.startsWith('blob:'));
  await shot('08-export');
});

await step('手机竖屏：像素与文字布局', async () => {
  const mp = await browser.newPage();
  await mp.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  mp.on('pageerror', e => { errors.push('mobile: ' + String(e)); console.log('  ✗ mobile pageerror', String(e).slice(0, 500)); });
  mp.on('console', m => { if (m.type() === 'error') { errors.push('mobile: ' + m.text()); console.log('  ✗ mobile console', m.text().slice(0, 500)); } });
  await mp.goto(base, { waitUntil: 'domcontentloaded' });
  await mp.waitForFunction(() => { const el = document.querySelector('#btn-new'); return el && !el.hidden; });
  await mp.screenshot({ path: `${out}/m01-home.png` });
  await mp.click('#btn-new');
  await mp.waitForFunction(() => !document.querySelector('#view-capture').hidden);
  const input = await mp.$('#file-photo');
  await input.uploadFile('tests/fixtures/portrait.jpg');
  await mp.waitForFunction(() => !document.querySelector('#view-cutout').hidden);
  await mp.waitForFunction(() => document.getElementById('cutout-canvas').width > 0);
  await mp.click('#btn-cutout-ok');
  await mp.waitForFunction(() => !document.querySelector('#view-art').hidden && document.getElementById('art-preview').width > 0);
  await new Promise(r => setTimeout(r, 400));
  await mp.screenshot({ path: `${out}/m02-art.png` });
  const overflow = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight }));
  console.log('  · 视口', overflow);
  await mp.click('#btn-art-grid');
  await mp.screenshot({ path: `${out}/m03-grid.png` });
  await mp.click('#btn-art-add');
  await mp.waitForFunction(() => !document.querySelector('#view-bench').hidden);
  await new Promise(r => setTimeout(r, 800));
  await mp.screenshot({ path: `${out}/m04-bench.png` });
  await mp.click('#bench-tabs [data-tab="text"]');
  await mp.waitForFunction(() => { const el = document.querySelector('#pd-status'); return el && !el.textContent.includes('载入中'); }, { timeout: 30000 });
  await mp.screenshot({ path: `${out}/m05-text.png` });
  await mp.close();
});

errors.forEach(e => console.log('ERR', e.slice(0, 300)));
await browser.close();
console.log(errors.length ? `\n✗ ${errors.length} 个错误` : '\n✓ 全流程通过');
process.exit(errors.length ? 1 : 0);
