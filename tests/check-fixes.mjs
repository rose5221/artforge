import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--no-first-run'] });
const page = await browser.newPage(); await page.setViewport({ width: 1400, height: 950 });
page.on('pageerror', e => console.log('pageerror', String(e).slice(0, 200)));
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

// 字体列表 + 像素默认
const fonts = await page.$$eval('#text-font option', os => os.map(o => o.textContent));
console.log('fonts:', fonts.join(' / '));
const pixelIdx = await page.evaluate(() => [...document.querySelectorAll('#style-grid .style-card')].findIndex(x => x.textContent.includes('像素')));
await (await page.$$('#style-grid .style-card'))[pixelIdx].click();
await new Promise(r => setTimeout(r, 1200));
console.log('pixel palette =', await page.$eval('#art-params select', s => s.options[s.selectedIndex].text));
await (await page.$('#art-preview')).screenshot({ path: '/tmp/artforge-e2e/fix-pixel.png' });

// 染色
await page.evaluate(() => { const a = document.getElementById('tint-mix'); a.value = '0.8'; a.dispatchEvent(new Event('input', { bubbles: true })); });
await new Promise(r => setTimeout(r, 900));
await (await page.$('#art-preview')).screenshot({ path: '/tmp/artforge-e2e/fix-pixel-tint.png' });

// 加到底板 → 排版：横排
await page.click('#btn-art-add');
await page.waitForFunction(() => !document.getElementById('view-bench').hidden, { timeout: 30000 });
await new Promise(r => setTimeout(r, 700));
await page.click('#btn-bench-next');
await page.waitForFunction(() => !document.getElementById('type-actions').hidden, { timeout: 20000 });
await page.click('#text-direction [data-dir="horizontal"]');
console.log('direction now =', await page.$eval('#text-direction .on', e => e.dataset.dir));
await page.waitForFunction(() => /组词义对应/.test(document.getElementById('pd-status')?.textContent || ''), { timeout: 30000 });
const status = await page.$eval('#pd-status', e => e.textContent);
console.log('poem status:', status);
await page.type('#pd-input', '城市里的夜晚很安静，我想起未来和记忆。');
await page.click('#pd-run');
await page.waitForFunction(() => !document.getElementById('pd-map').hidden);
console.log('after abstract pack:', await page.$eval('#pd-status', e => e.textContent));
await page.click('#pd-insert');
await new Promise(r => setTimeout(r, 600));
const txt = await page.evaluate(() => { const o = window.artforge.bench.canvas.getObjects().find(o => o.af && o.af.type === 'text'); return o && { text: o.text.slice(0, 40), lines: o.textLines?.length, h: Math.round(o.height), w: Math.round(o.width) }; });
console.log('horizontal text object:', JSON.stringify(txt));
await page.screenshot({ path: '/tmp/artforge-e2e/fix-type.png' });

// 浏览器返回：从排版回到…上一跳
await page.goBack();
await new Promise(r => setTimeout(r, 900));
console.log('after goBack: bench =', await page.evaluate(() => !document.getElementById('view-bench').hidden), 'typeActions hidden =', await page.evaluate(() => document.getElementById('type-actions').hidden));
await browser.close();
