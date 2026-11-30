// 稳定性回归：人像/通用模型切换、背景图↔纹理、历史回退、存档。
import puppeteer from 'puppeteer-core';
const base = process.argv[2] || 'http://127.0.0.1:4188';
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push('PAGEERR ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text().slice(0, 300)); });
const click = sel => page.evaluate(s => document.querySelector(s).click(), sel);
const waitIdle = () => page.waitForFunction(() => document.getElementById('cutout-progress').hidden && !document.getElementById('btn-auto').disabled, { timeout: 180000 });
const visible = sel => page.waitForFunction(s => { const el = document.querySelector(s); return el && !el.hidden; }, {}, sel);

await page.goto(base, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#btn-new');
await page.waitForFunction(() => Boolean(window.artforge));
await new Promise(r => setTimeout(r, 300));
await click('#btn-new');
await visible('#view-capture');
await (await page.$('#file-photo')).uploadFile('tests/fixtures/portrait.jpg');
await visible('#view-cutout');
await page.waitForFunction(() => document.getElementById('cutout-canvas').width > 0);
await waitIdle();
let info = await page.evaluate(() => ({ model: window.artforge.cutoutModel, mask: window.artforge.autoMaskRaw?.length || 0 }));
console.log('portrait:', info);

await click('#cutout-model [data-model="general"]');
await click('#btn-auto');
await waitIdle();
info = await page.evaluate(() => ({ model: window.artforge.cutoutModel, mask: window.artforge.autoMaskRaw?.length || 0 }));
console.log('general:', info);

await click('#btn-cutout-ok');
await visible('#view-art');
await click('#btn-art-add');
await visible('#view-bench');
await new Promise(r => setTimeout(r, 800));

// 背景图 → 纹理
await click('#bench-tabs [data-tab="board"]');
await page.select('#bg-type', 'image');
await (await page.$('#file-bg')).uploadFile('tests/fixtures/portrait.jpg');
await new Promise(r => setTimeout(r, 1200));
await page.select('#bg-type', 'texture');
await new Promise(r => setTimeout(r, 1200));
info = await page.evaluate(() => ({ bg: window.artforge.project.background.type, texture: window.artforge.project.background.texture, colorA: window.artforge.project.background.colorA }));
console.log('bg restored:', info);

// 历史回退：从底板回到像素，再前进
await page.goBack();
await new Promise(r => setTimeout(r, 800));
console.log('back view:', await page.evaluate(() => [...document.querySelectorAll('.view')].find(v => !v.hidden)?.id || 'none'));
await page.goForward();
await new Promise(r => setTimeout(r, 800));
console.log('forward view:', await page.evaluate(() => [...document.querySelectorAll('.view')].find(v => !v.hidden)?.id || 'none'));

console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();
process.exit(errors.length ? 1 : 0);
