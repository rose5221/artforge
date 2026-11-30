// 灯光下的界面截图：首页，灯分别放在箔面旁、按钮上、远处。
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--no-first-run', '--window-size=1500,1000'] });
const page = await browser.newPage(); await page.setViewport({ width: 1500, height: 1000 });
page.on('pageerror', e => console.log('pageerror', String(e).slice(0, 200)));
await page.goto('http://127.0.0.1:4188', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !document.getElementById('view-home').hidden, { timeout: 20000 });
const lamp = async (sel, fx, fy, name, dx = 0, dy = 0) => {
  await page.evaluate((sel, fx, fy, dx, dy) => { const r = document.querySelector(sel).getBoundingClientRect(); const L = window.__lamp; L.x = L.px = r.left + r.width * fx + dx; L.y = L.py = r.top + r.height * fy + dy; L.at = performance.now(); }, sel, fx, fy, dx, dy);
  await new Promise(r => setTimeout(r, 600));
  await page.screenshot({ path: `/tmp/artforge-e2e/${name}.png` });
};
console.log(await page.evaluate(() => document.documentElement.dataset.foil || 'webgl'));
await lamp('.foil-face', 0.5, 0.5, 'skin-1-face', 0, 0);
const probe = await page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('[data-foil]')) {
    if (!el.querySelector('.foil-layer')) { out.push([el.id || el.className, 'css']); continue; }
    const c = el.querySelector('.foil-layer'), g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data;
    let nz = 0; for (let i = 0; i < d.length; i += 4) if (d[i] || d[i + 1] || d[i + 2]) nz++;
    out.push([el.id || el.className, c.width, c.height, nz, d[0], d[1], d[2]]);
  }
  return out;
});
console.log(JSON.stringify(probe));
await lamp('#btn-new', 0.2, 0.5, 'skin-2-button', 230, 0);
await lamp('.foil-face', 0.5, 0.5, 'skin-3-away', 1400, 900);
await browser.close();
