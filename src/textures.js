// 底板纹理：全部程序生成，任意颜色、可换种子重掷。renderTexture 返回一张 canvas。
const hexRgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;

function hash(x, y, seed) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1013904223);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const fade = t => t * t * (3 - 2 * t);
function vnoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = fade(x - xi), yf = fade(y - yi);
  const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed), c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed);
  return (a + (b - a) * xf) * (1 - yf) + (c + (d - c) * xf) * yf;
}
function fbm(x, y, seed, oct = 4) {
  let v = 0, amp = 0.5, f = 1, sum = 0;
  for (let i = 0; i < oct; i++) { v += vnoise(x * f, y * f, seed + i * 17) * amp; sum += amp; amp *= 0.5; f *= 2; }
  return v / sum;
}

// 每张纹理 = 一句描述 + 两种默认色。colors 表示用几个颜色。
export const TEXTURES = [
  { id: 'solid', name: '纯色', colors: 1, def: ['#f4efe6'] },
  { id: 'paper', name: '细纹纸', colors: 1, def: ['#f6f1e7'] },
  { id: 'kraft', name: '牛皮纸', colors: 1, def: ['#c9a878'] },
  { id: 'marble', name: '大理石', colors: 2, def: ['#f2f0ec', '#6b7280'] },
  { id: 'grid', name: '网格', colors: 2, def: ['#12004a', '#ff71ce'] },
  { id: 'checker', name: '棋盘格', colors: 2, def: ['#f8f4ec', '#1a1a1a'] },
  { id: 'stripes', name: '条纹', colors: 2, def: ['#ffd6f5', '#ff3cac'] },
  { id: 'dots', name: '波点', colors: 2, def: ['#fdf6e3', '#c1a4e0'] },
  { id: 'gradient', name: '渐变', colors: 2, def: ['#ff71ce', '#01cdfe'] },
  { id: 'clouds', name: '云雾', colors: 2, def: ['#bfe9ff', '#ffffff'] },
  { id: 'stars', name: '星空', colors: 1, def: ['#0b0221'] },
  { id: 'waves', name: '水波', colors: 2, def: ['#0e5a7a', '#bff3ff'] },
  { id: 'holo', name: '全息镭射', colors: 2, def: ['#c6f0ff', '#ffb7ef'] },
  { id: 'grain', name: '胶片颗粒', colors: 1, def: ['#2b2b2b'] },
  { id: 'halftone', name: '半调网点', colors: 2, def: ['#ffffff', '#1d3bff'] },
  { id: 'scan', name: '显示器', colors: 1, def: ['#041c32'] },
];

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// 平滑类纹理按 1/4 分辨率算噪波再放大，省时间；颗粒类全分辨率逐像素。
const SMOOTH = new Set(['marble', 'clouds', 'waves', 'holo']);

export function renderTexture(id, w, h, { colorA, colorB, seed = 1 } = {}) {
  const def = TEXTURES.find(t => t.id === id) || TEXTURES[0];
  const key = def.id;
  const A = hexRgb(colorA || def.def[0]), B = hexRgb(colorB || def.def[1] || def.def[0]);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const scale = SMOOTH.has(key) ? 0.25 : 1;
  const cw = Math.ceil(w * scale), ch = Math.ceil(h * scale);
  const img = ctx.createImageData(cw, ch), d = img.data, r = rng(seed * 7919 + 13);
  const put = (i, col) => { d[i] = clamp(col[0]); d[i + 1] = clamp(col[1]); d[i + 2] = clamp(col[2]); d[i + 3] = 255; };

  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = (y * cw + x) * 4;
    let col = A;
    switch (key) {
      case 'paper': {
        const g = (hash(x, y, seed) - 0.5) * 26, m = (fbm(x / 90, y / 90, seed, 3) - 0.5) * 16;
        col = [A[0] + g + m, A[1] + g + m, A[2] + g + m]; break;
      }
      case 'kraft': {
        const g = (hash(x, y, seed) - 0.5) * 30, m = (fbm(x / 70, y / 70, seed, 4) - 0.5) * 44;
        const k = 1 - Math.pow(fbm(x / 9, y / 9, seed + 5, 2), 3) * 0.25;
        col = [(A[0] + g + m) * k, (A[1] + g + m) * k, (A[2] + g + m) * k]; break;
      }
      case 'marble': {
        const n = fbm(x / 40, y / 40, seed, 5);
        const vein = Math.pow(1 - Math.abs(Math.sin(x * 0.045 + y * 0.02 + n * 9)), 14);
        col = mix(A, B, Math.min(1, vein + Math.pow(fbm(x / 120, y / 120, seed + 3, 3), 2) * 0.12)); break;
      }
      case 'clouds': {
        const t = fbm(x / 110, y / 110, seed, 5);
        col = mix(A, B, Math.min(1, Math.max(0, (t - 0.32) / 0.4))); break;
      }
      case 'waves': {
        const n1 = fbm(x / 60, y / 60, seed, 3), n2 = fbm(x / 60 + 9, y / 60 + 7, seed + 4, 3);
        const v = Math.pow(0.5 + 0.5 * Math.sin(x * 0.05 + n1 * 6 + Math.sin(y * 0.06 + n2 * 5) * 2.2), 2.4);
        col = mix(A, B, v); break;
      }
      case 'holo': {
        const n = fbm(x / 80, y / 80, seed, 4);
        const t = 0.5 + 0.5 * Math.sin((x * 0.7 + y * 0.4) * 0.012 + n * 3.2);
        col = mix(mix(A, B, t), [255, 255, 255], Math.pow(t, 6) * 0.5); break;
      }
      case 'grain': {
        const g = (hash(x, y, seed) - 0.5) * 90, m = (fbm(x / 140, y / 140, seed, 3) - 0.5) * 30;
        col = [A[0] + g + m, A[1] + g + m, A[2] + g + m]; break;
      }
      case 'scan': {
        const k = (y % 4 === 3 ? 0.78 : 1) * (0.85 + 0.15 * (1 - y / ch));
        col = [A[0] * k, A[1] * k, A[2] * k]; break;
      }
      default: col = A;
    }
    put(i, col);
  }
  if (id === 'stars') {
    for (let i = 0; i < cw * ch / 1400; i++) {
      const x = Math.floor(r() * cw), y = Math.floor(r() * ch), b = 120 + r() * 135, big = r() < 0.05;
      const j = (y * cw + x) * 4; put(j, [b, b, Math.min(255, b + 20)]);
      if (big && x > 1 && y > 1 && x < cw - 2 && y < ch - 2) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(j + (dy * cw + dx) * 4, [b * 0.7, b * 0.7, b * 0.8]);
    }
  }
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  // 先画到一个低分辨率画布再放大（平滑类）
  if (scale !== 1) {
    const small = document.createElement('canvas');
    small.width = cw; small.height = ch;
    small.getContext('2d').putImageData(img, 0, 0);
    ctx.drawImage(small, 0, 0, w, h);
  } else ctx.putImageData(img, 0, 0);

  // 图案类直接用矢量绘制
  const cell = Math.max(24, Math.round(Math.min(w, h) / 14));
  const css = col => `rgb(${col.map(v => Math.round(clamp(v)))})`;
  if (id === 'grid') {
    ctx.fillStyle = css(A); ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = css(B); ctx.lineWidth = Math.max(1, cell / 24);
    for (let x = 0; x <= w; x += cell) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += cell) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  }
  if (id === 'checker') { ctx.fillStyle = css(A); ctx.fillRect(0, 0, w, h); ctx.fillStyle = css(B); for (let y = 0, j = 0; y < h; y += cell, j++) for (let x = 0, i = 0; x < w; x += cell, i++) if ((i + j) % 2 === 0) ctx.fillRect(x, y, cell, cell); }
  if (id === 'stripes') { ctx.fillStyle = css(A); ctx.fillRect(0, 0, w, h); ctx.fillStyle = css(B); for (let x = -h; x < w + h; x += cell * 2) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + cell, 0); ctx.lineTo(x + cell + h, h); ctx.lineTo(x + h, h); ctx.closePath(); ctx.fill(); } }
  if (id === 'dots') { ctx.fillStyle = css(A); ctx.fillRect(0, 0, w, h); ctx.fillStyle = css(B); for (let y = 0, j = 0; y <= h + cell; y += cell, j++) for (let x = (j % 2) * cell / 2; x <= w + cell; x += cell) { ctx.beginPath(); ctx.arc(x, y, cell * 0.28, 0, Math.PI * 2); ctx.fill(); } }
  if (id === 'gradient') {
    const g = ctx.createLinearGradient(0, 0, w * 0.35, h); g.addColorStop(0, css(A)); g.addColorStop(1, css(B));
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
  if (id === 'halftone') {
    ctx.fillStyle = css(A); ctx.fillRect(0, 0, w, h); ctx.fillStyle = css(B);
    const s = Math.max(8, Math.round(Math.min(w, h) / 90));
    for (let y = 0; y <= h + s; y += s) for (let x = 0; x <= w + s; x += s) {
      const t = fbm(x / (s * 9), y / (s * 9), seed, 4);
      ctx.beginPath(); ctx.arc(x, y, s * 0.72 * Math.min(1, Math.max(0, (t - 0.25) / 0.5)), 0, Math.PI * 2); ctx.fill();
    }
  }
  return c;
}
