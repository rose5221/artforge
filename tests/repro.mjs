// 复现：返回底板、横排文字、像素默认色、字体可用性。
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--no-first-run', '--window-size=1500,1000'] });
const page = await browser.newPage(); await page.setViewport({ width: 1500, height: 1000 });
page.on('pageerror', e => console.log('pageerror', String(e).slice(0, 300)));
page.on('console', m => { if (m.type() === 'error') console.log('console.error', m.text().slice(0, 200)); });
const vis = s => page.evaluate(x => { const el = document.querySelector(x); return el && !el.hidden; }, s);
await page.goto('http://127.0.0.1:4188', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('view-home').hidden);
await page.click('#btn-new');
await page.waitForFunction(() => !document.getElementById('view-capture').hidden);
await (await page.$('#file-photo')).uploadFile('tests/fixtures/portrait.jpg');
await page.waitForFunction(() => !document.getElementById('view-cutout').hidden && document.getElementById('cutout-canvas').width > 0, { timeout: 30000 });
await page.click('#btn-auto');
await page.waitForFunction(() => document.getElementById('cutout-progress').hidden, { timeout: 120000 });
await page.click('#btn-cutout-ok');
await page.waitForFunction(() => !document.getElementById('view-art').hidden);
await page.click('#btn-art-add');
await page.waitForFunction(() => !document.getElementById('view-bench').hidden, { timeout: 30000 });
await new Promise(r => setTimeout(r, 800));
await page.click('#btn-bench-next');
await page.waitForFunction(() => !document.getElementById('type-actions').hidden, { timeout: 20000 });
// 横排
await page.click('#text-direction [data-dir="horizontal"]');
await page.type('#text-input', '横排测试 ABC 123');
await page.click('#btn-text-input-add');
await new Promise(r => setTimeout(r, 800));
const txt = await page.evaluate(() => {
  const o = window.artforge.bench.canvas.getObjects().find(o => o.af && o.af.type === 'text');
  return o ? { text: o.text, w: o.width, h: o.height, scaleX: o.scaleX, angle: o.angle, left: o.left, top: o.top, font: o.fontFamily, lines: o.textLines?.length } : null;
});
console.log('horizontal text:', JSON.stringify(txt));
await page.screenshot({ path: '/tmp/artforge-e2e/repro-type.png' });
// 出图后返回底板
await page.click('#btn-type-skip');
await page.waitForFunction(() => !document.getElementById('view-export').hidden, { timeout: 60000 });
await page.click('#btn-export-back');
await new Promise(r => setTimeout(r, 1200));
console.log('after export-back: bench visible =', await vis('#view-bench'), ' export visible =', await vis('#view-export'));
await page.screenshot({ path: '/tmp/artforge-e2e/repro-back.png' });
// 字体可用性
const fonts = await page.evaluate(() => [...document.querySelectorAll('#text-font option')].map(o => [o.textContent, document.fonts.check('24px ' + o.value)]));
console.log('fonts:', JSON.stringify(fonts));
await browser.close();
