// 生成 1024×1024 像素风 App 图标：16×16 网格，最近邻放大。
import puppeteer from 'puppeteer-core';
import { writeFileSync, mkdirSync } from 'node:fs';

const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1024, height: 1024 });
const dataUrl = await page.evaluate(() => {
  const S = 1024, N = 16, cell = 56, off = (S - N * cell) / 2;
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#0c0b10'; ctx.fillRect(0, 0, S, S);
  // 银箔斜光
  const g = ctx.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, '#111017'); g.addColorStop(0.38, '#26252d'); g.addColorStop(0.5, '#55545f'); g.addColorStop(0.62, '#232229'); g.addColorStop(1, '#0c0b10');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  // 16×16 像素相机
  const grid = Array.from({ length: N }, () => Array(N).fill(null));
  const put = (x, y, color) => { if (x >= 0 && y >= 0 && x < N && y < N) grid[y][x] = color; };
  const rect = (x0, y0, x1, y1, color) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, color); };
  // 机身
  rect(2, 6, 13, 12, '#e9e8f0');
  rect(2, 12, 13, 12, '#a3a2af');
  rect(2, 6, 13, 6, '#ffffff');
  // 顶部取景器
  rect(5, 4, 8, 5, '#e9e8f0');
  rect(5, 4, 8, 4, '#ffffff');
  // 闪光灯
  rect(11, 4, 12, 5, '#ff5ec4');
  // 镜头
  rect(5, 7, 10, 11, '#1d3b4a');
  rect(6, 8, 9, 10, '#7ef0ff');
  rect(6, 8, 7, 9, '#d6fbff');
  put(6, 9, '#ffffff');
  // 取景器小窗
  rect(3, 7, 4, 8, '#7ef0ff');
  put(3, 8, '#ffffff');
  // 底部装饰
  rect(3, 12, 4, 12, '#16151c');
  rect(11, 12, 12, 12, '#16151c');
  // 右上方像素火花
  put(14, 2, '#7ef0ff'); put(15, 2, '#ff5ec4'); put(14, 3, '#ff5ec4');
  // 画相机
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!grid[y][x]) continue;
    ctx.fillStyle = grid[y][x];
    ctx.fillRect(off + x * cell, off + y * cell, cell, cell);
  }
  return c.toDataURL('image/png');
});
writeFileSync('ios/Artforge/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png', Buffer.from(dataUrl.split(',')[1], 'base64'));
writeFileSync('ios/Artforge/Assets.xcassets/Contents.json', JSON.stringify({ info: { author: 'xcode', version: 1 } }, null, 2));
writeFileSync('ios/Artforge/Assets.xcassets/AppIcon.appiconset/Contents.json', JSON.stringify({
  images: [{ filename: 'AppIcon-1024.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }],
  info: { author: 'xcode', version: 1 },
}, null, 2));
await browser.close();
console.log('icon written');
