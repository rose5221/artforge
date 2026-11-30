// 像素装置：把一张抠好的照片炼成一枚像素精灵。
// 这里只做一件事——有限调色板 + 抖动 + 像素级描边，但每个环节都留出可调项。

export const makeRng = seed => {
  let s = (seed >>> 0) || 1;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const toHex = c => '#' + c.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

const range = (key, label, min, max, step, def, extra = {}) => ({ key, label, type: 'range', min, max, step, def, ...extra });
const choice = (key, label, options, def, extra = {}) => ({ key, label, type: 'choice', options, def, ...extra });
const toggle = (key, label, def, extra = {}) => ({ key, label, type: 'toggle', def, ...extra });
const color = (key, label, def, extra = {}) => ({ key, label, type: 'color', def, ...extra });
const text = (key, label, def, extra = {}) => ({ key, label, type: 'text', def, ...extra });
export const SEED = { key: 'seed', label: '随机种子', type: 'seed', def: 1, group: 'base' };

// 内置调色板都是真实机器/年代的色表，不是随手挑的颜色。
const PALETTES = {
  gameboy: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'],
  pico8: ['#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8', '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa'],
  c64: ['#000000', '#ffffff', '#68372b', '#70a4b2', '#6f3d86', '#588d43', '#352879', '#b8c76f', '#6f4f25', '#433900', '#9a6759', '#444444', '#6c6c6c', '#9ad284', '#6c5eb5', '#959595'],
  nes: ['#7c7c7c', '#0000fc', '#0000bc', '#4428bc', '#940084', '#a80020', '#a81000', '#881400', '#503000', '#007800', '#006800', '#005800', '#004058', '#000000', '#bcbcbc', '#0078f8', '#0058f8', '#6844fc', '#d800cc', '#e40058', '#f83800', '#e45c10', '#ac7c00', '#00b800', '#00a800', '#00a844', '#008888', '#f8f8f8', '#3cbcfc', '#6888fc', '#9878f8', '#f878f8', '#f85898', '#f87858', '#fca044', '#f8b800', '#b8f818', '#58d854', '#58f898', '#00e8d8', '#787878', '#fcfcfc'],
  cga: ['#000000', '#55ffff', '#ff55ff', '#ffffff'],
  green: ['#071a0b', '#0f3d1a', '#2f8f3a', '#7fe06a', '#d8ffc0'],
  amber: ['#1a0d00', '#5c2f00', '#b06600', '#ffb340', '#ffe6b0'],
  ice: ['#050b18', '#0d2440', '#1b4f7a', '#4f9fd4', '#a8e4ff', '#f2ffff'],
  sepia: ['#1b1008', '#3d2512', '#7a4a22', '#b98545', '#e8c98f', '#fff4d6'],
  mono: ['#000000', '#ffffff'],
};

// ---------- 色相 / 亮度 ----------
function hslToRgb(h, s, l) {
  if (s <= 0) { const v = Math.round(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const channel = t => {
    t = (t + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [Math.round(channel(h + 1 / 3) * 255), Math.round(channel(h) * 255), Math.round(channel(h - 1 / 3) * 255)];
}

// 单色渐变：暗部偏冷、亮部偏暖，像老像素画师手调的 ramp。
function rampPalette(n, hue, sat, shift) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const h = (((hue + shift * (0.5 - t) * 2) % 360) + 360) % 360 / 360;
    const s = sat * (0.78 + 0.22 * Math.sin(Math.PI * t));
    out.push(hslToRgb(h, clamp01(s), 0.05 + 0.9 * t));
  }
  return out;
}

// ---------- 取色 ----------
const nearestIdx = (pal, r, g, b) => {
  let best = 0, bd = Infinity;
  for (let i = 0; i < pal.length; i++) {
    const d = (pal[i][0] - r) ** 2 * 0.3 + (pal[i][1] - g) ** 2 * 0.59 + (pal[i][2] - b) ** 2 * 0.11;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
};

function medianCut(pixels, count) {
  let boxes = [pixels];
  while (boxes.length < count) {
    boxes.sort((a, b) => b.length - a.length);
    const box = boxes.shift();
    if (!box || box.length < 2) break;
    const ranges = [0, 1, 2].map(c => { let lo = 255, hi = 0; for (const p of box) { lo = Math.min(lo, p[c]); hi = Math.max(hi, p[c]); } return hi - lo; });
    const ch = ranges.indexOf(Math.max(...ranges));
    if (ranges[ch] === 0) break;
    box.sort((a, b) => a[ch] - b[ch]);
    const mid = box.length >> 1;
    boxes.push(box.slice(0, mid), box.slice(mid));
  }
  const out = [];
  for (const box of boxes) {
    if (!box.length) continue;
    const c = [0, 1, 2].map(ch => box.reduce((s, p) => s + p[ch], 0) / box.length);
    if (!out.some(o => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) + Math.abs(o[2] - c[2]) < 3)) out.push(c);
  }
  return out;
}

function parseCustomPalette(value) {
  const out = [];
  for (const part of String(value || '').split(/[\s,;]+/)) {
    const m = part.trim().match(/^#?([0-9a-f]{6})$/i);
    if (m) out.push(hex('#' + m[1]));
    if (out.length >= 32) break;
  }
  return out;
}

// ---------- 预处理：亮度、对比、饱和、色调 ----------
function prepSubject(px, p) {
  const out = new Uint8ClampedArray(px.data), d = px.data;
  const contrast = p.contrast, sat = p.saturate, bright = p.brightness * 255;
  const gamma = Math.max(0.1, p.gamma), invGamma = 1 / gamma;
  const mix = p.tintMix || 0;
  const A = hex(p.tintA || '#ff5ec4'), B = hex(p.tintB || '#7ef0ff');
  const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
  for (let i = 0; i < out.length; i += 4) {
    if (!d[i + 3]) continue;
    let r = d[i], g = d[i + 1], b = d[i + 2];
    const l = lum(r, g, b);
    r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
    r = (r - 128) * contrast + 128 + bright; g = (g - 128) * contrast + 128 + bright; b = (b - 128) * contrast + 128 + bright;
    if (mix > 0) {
      const t = clamp01(l / 255);
      const x = t < 0.5 ? t * 2 : (t - 0.5) * 2, from = t < 0.5 ? A : mid, to = t < 0.5 ? mid : B;
      r += (from[0] + (to[0] - from[0]) * x - r) * mix;
      g += (from[1] + (to[1] - from[1]) * x - g) * mix;
      b += (from[2] + (to[2] - from[2]) * x - b) * mix;
    }
    if (gamma !== 1) {
      r = 255 * Math.pow(clamp01(r / 255), invGamma);
      g = 255 * Math.pow(clamp01(g / 255), invGamma);
      b = 255 * Math.pow(clamp01(b / 255), invGamma);
    }
    if (p.posterize > 1) {
      const levels = Math.round(p.posterize);
      const step = 255 / (levels - 1);
      r = Math.round(r / step) * step; g = Math.round(g / step) * step; b = Math.round(b / step) * step;
    }
    out[i] = r; out[i + 1] = g; out[i + 2] = b;
  }
  return { w: px.w, h: px.h, data: out };
}

// ---------- 缩成像素格 ----------
function downsample(px, p) {
  const b = Math.max(2, Math.round(p.block)), { w, h, data: d } = px;
  const ow = Math.ceil(w / b), oh = Math.ceil(h / b);
  const small = new Uint8ClampedArray(ow * oh * 4);
  const hard = Boolean(p.hard), cut = clamp(p.alphaCut, 0.01, 0.99);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const x0 = x * b, y0 = y * b, x1 = Math.min(w, x0 + b), y1 = Math.min(h, y0 + b);
    const j = (y * ow + x) * 4;
    let alpha = 0, n = 0;
    let r = 0, g = 0, bl = 0;
    if (p.sampler === 'dominant') {
      const bins = new Map();
      let count = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const i = (yy * w + xx) * 4, a = d[i + 3];
        alpha += a; n++;
        if (!a) continue;
        const key = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
        const bin = bins.get(key);
        if (bin) { bin.n++; bin.r += d[i] * a; bin.g += d[i + 1] * a; bin.b += d[i + 2] * a; bin.a += a; }
        else bins.set(key, { n: 1, r: d[i] * a, g: d[i + 1] * a, b: d[i + 2] * a, a });
        count++;
      }
      if (count) {
        let best = null;
        for (const bin of bins.values()) if (!best || bin.n > best.n) best = bin;
        r = best.r / best.a; g = best.g / best.a; bl = best.b / best.a;
      }
    } else if (p.sampler === 'center') {
      const cx = Math.min(w - 1, (x0 + x1) >> 1), cy = Math.min(h - 1, (y0 + y1) >> 1);
      const i = (cy * w + cx) * 4;
      alpha = d[i + 3]; n = 1;
      if (alpha) { r = d[i]; g = d[i + 1]; bl = d[i + 2]; }
    } else {
      let weight = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const i = (yy * w + xx) * 4, a = d[i + 3];
        alpha += a; n++;
        if (!a) continue;
        const k = a / 255;
        r += d[i] * k; g += d[i + 1] * k; bl += d[i + 2] * k; weight += k;
      }
      if (weight) { r /= weight; g /= weight; bl /= weight; }
    }
    const a = n ? alpha / n / 255 : 0;
    small[j] = r; small[j + 1] = g; small[j + 2] = bl;
    small[j + 3] = hard ? (a >= cut ? 255 : 0) : Math.round(a < 0.04 ? 0 : a * 255);
  }
  return { w: ow, h: oh, data: small, b };
}

// ---------- 调色板 ----------
function paletteFor(p, small) {
  const n = Math.round(p.colors);
  if (p.palette === 'ramp') return rampPalette(n, p.rampHue, p.rampSat, p.rampShift);
  if (p.palette === 'custom') {
    const list = parseCustomPalette(p.customPalette);
    if (list.length >= 2) return list;
  }
  const fixed = PALETTES[p.palette];
  if (fixed) return fixed.map(hex);
  // 自适配：从像素格里取样，长边太大时按步长抽样，手机上也跑得动。
  const samples = [], total = small.w * small.h;
  const stride = Math.max(1, Math.floor(total / 48000));
  for (let i = 0, k = 0; i < total; i++, k++) {
    if (k % stride) continue;
    const j = i * 4;
    if (small.data[j + 3]) samples.push([small.data[j], small.data[j + 1], small.data[j + 2]]);
  }
  const pal = medianCut(samples.length ? samples : [[0, 0, 0]], clamp(n, 2, 32));
  return pal.length ? pal : [[0, 0, 0], [255, 255, 255]];
}

// ---------- 抖动 ----------
const BAYER_CACHE = new Map();
function bayerMatrix(n) {
  if (BAYER_CACHE.has(n)) return BAYER_CACHE.get(n);
  let m = [[0]];
  while (m.length < n) {
    const s = m.length, next = Array.from({ length: s * 2 }, () => new Array(s * 2));
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const v = m[y][x] * 4;
      next[y][x] = v; next[y][x + s] = v + 2; next[y + s][x] = v + 3; next[y + s][x + s] = v + 1;
    }
    m = next;
  }
  BAYER_CACHE.set(n, m);
  return m;
}

const KERNELS = {
  floyd: [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]],
  atkinson: [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]],
  sierra: [[1, 0, 5 / 32], [2, 0, 3 / 32], [-2, 1, 2 / 32], [-1, 1, 4 / 32], [0, 1, 5 / 32], [1, 1, 4 / 32], [2, 1, 2 / 32], [-1, 2, 2 / 32], [0, 2, 3 / 32], [1, 2, 2 / 32]],
  burkes: [[1, 0, 8 / 32], [2, 0, 4 / 32], [-2, 1, 2 / 32], [-1, 1, 4 / 32], [0, 1, 8 / 32], [1, 1, 4 / 32], [2, 1, 2 / 32]],
};

function quantize(small, pal, p, rng) {
  const { w, h, data: d } = small;
  const set = (i, c) => { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; };
  if (p.dither === 'bayer2' || p.dither === 'bayer4' || p.dither === 'bayer8') {
    const n = p.dither === 'bayer8' ? 8 : p.dither === 'bayer4' ? 4 : 2;
    const m = bayerMatrix(n), cell = Math.max(1, Math.round(p.bayerSize)), spread = p.spread;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 4; if (!d[j + 3]) continue;
      const t = ((m[Math.floor(y / cell) % n][Math.floor(x / cell) % n] + 0.5) / (n * n) - 0.5) * spread;
      set(j, pal[nearestIdx(pal, d[j] + t, d[j + 1] + t, d[j + 2] + t)]);
    }
    return;
  }
  if (p.dither === 'noise') {
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const t = (rng() - 0.5) * p.spread;
      set(i, pal[nearestIdx(pal, d[i] + t, d[i + 1] + t, d[i + 2] + t)]);
    }
    return;
  }
  if (KERNELS[p.dither]) {
    const kernel = KERNELS[p.dither], buf = new Float32Array(d), serp = Boolean(p.serpentine);
    const push = (x, y, er, eg, eb, k) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const j = (y * w + x) * 4;
      buf[j] += er * k; buf[j + 1] += eg * k; buf[j + 2] += eb * k;
    };
    for (let y = 0; y < h; y++) {
      const ltr = !serp || y % 2 === 0;
      for (let s = 0; s < w; s++) {
        const x = ltr ? s : w - 1 - s, j = (y * w + x) * 4;
        if (!d[j + 3]) continue;
        const c = pal[nearestIdx(pal, buf[j], buf[j + 1], buf[j + 2])];
        const er = buf[j] - c[0], eg = buf[j + 1] - c[1], eb = buf[j + 2] - c[2];
        set(j, c);
        const dir = ltr ? 1 : -1;
        for (const [dx, dy, k] of kernel) push(x + dx * dir, y + dy, er, eg, eb, k);
      }
    }
    return;
  }
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]) set(i, pal[nearestIdx(pal, d[i], d[i + 1], d[i + 2])]);
}

// ---------- 像素描边 / 边缘受光 ----------
function rimLight(small, pal, strength) {
  if (strength <= 0) return;
  const { w, h, data: d } = small, copy = new Uint8ClampedArray(d);
  const sorted = [...pal].sort((a, b) => lum(a[0], a[1], a[2]) - lum(b[0], b[1], b[2]));
  const opaque = i => copy[i + 3] > 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (!opaque(i)) continue;
    const top = y > 0 ? i - w * 4 : -1, left = x > 0 ? i - 4 : -1;
    const openTop = top < 0 || !opaque(top), openLeft = left < 0 || !opaque(left);
    if (!openTop && !openLeft) continue;
    const idx = nearestIdx(sorted, d[i], d[i + 1], d[i + 2]);
    const next = sorted[Math.min(sorted.length - 1, idx + 1)];
    const k = clamp01(strength) * (openTop && openLeft ? 0.9 : 0.55);
    d[i] += (next[0] - d[i]) * k; d[i + 1] += (next[1] - d[i + 1]) * k; d[i + 2] += (next[2] - d[i + 2]) * k;
  }
}

function outline(small, width, colorRgb) {
  const n = Math.max(1, Math.round(width));
  const { w, h } = small;
  for (let pass = 0; pass < n; pass++) {
    const d = small.data, copy = new Uint8ClampedArray(d);
    const opaque = i => copy[i + 3] > 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!opaque(i)) continue;
      if ((x > 0 && !opaque(i - 4)) || (x < w - 1 && !opaque(i + 4)) || (y > 0 && !opaque(i - w * 4)) || (y < h - 1 && !opaque(i + w * 4)))
        { d[i] = colorRgb[0]; d[i + 1] = colorRgb[1]; d[i + 2] = colorRgb[2]; }
    }
  }
}

function fillBackground(small, colorRgb) {
  const d = small.data;
  for (let i = 0; i < d.length; i += 4) if (!d[i + 3]) { d[i] = colorRgb[0]; d[i + 1] = colorRgb[1]; d[i + 2] = colorRgb[2]; d[i + 3] = 255; }
}

// ---------- 主入口 ----------
export function applyPixel(image, params) {
  const p = { ...params };
  const rng = makeRng(p.seed ?? 1);
  const pre = prepSubject({ w: image.width, h: image.height, data: image.data }, p);
  const small = downsample(pre, p);
  const pal = paletteFor(p, small);
  quantize(small, pal, p, rng);
  if (p.outline) rimLight(small, pal, p.rim);
  if (p.outline) outline(small, p.outlineWidth, hex(p.outlineColor || '#0a0a0f'));
  if (p.bgMode === 'color') fillBackground(small, hex(p.bgColor || '#0c0b10'));
  return {
    image: new ImageData(small.data, small.w, small.h),
    meta: { w: small.w, h: small.h, colors: pal.length, palette: pal.map(toHex), block: small.b, pixel: small },
  };
}


// ---------- 参数表 ----------
export const PIXEL_STYLE = {
  id: 'pixel', name: '像素艺术', en: 'PIXEL ART',
  swatch: ['#0f380f', '#8bac0f', '#ff004d', '#ffec27'],
  desc: '有限调色板、抖动、像素级描边。先把照片缩成格子，再逐格选色，最后补光与描边。',
  params: [
    // 基础
    range('block', '像素颗粒', 2, 32, 1, 9, { group: 'base' }),
    choice('sampler', '取样方式', [['average', '块内平均'], ['dominant', '块内主色'], ['center', '中心点']], 'average', { group: 'base' }),
    toggle('hard', '硬边（全有或全无）', true, { group: 'base' }),
    { ...range('alphaCut', '透明阈值', 0.05, 0.95, 0.01, 0.5, { group: 'base' }), show: p => p.hard },
    range('posterize', '色阶压扁', 0, 12, 1, 0, { group: 'base' }),
    // 颜色
    choice('palette', '调色板', [['auto', '自动取色'], ['gameboy', 'Game Boy'], ['pico8', 'PICO-8'], ['nes', 'NES'], ['c64', 'C64'], ['cga', 'CGA'], ['green', '绿单色'], ['amber', '琥珀'], ['ice', '冰蓝'], ['sepia', '旧照片'], ['mono', '黑白'], ['ramp', '单色渐变'], ['custom', '自定义色表']], 'auto', { group: 'color' }),
    { ...range('colors', '自动色数', 2, 32, 1, 16, { group: 'color' }), show: p => p.palette === 'auto' || p.palette === 'ramp' },
    { ...range('rampHue', '渐变主色相', 0, 360, 1, 210, { group: 'color' }), show: p => p.palette === 'ramp' },
    { ...range('rampSat', '渐变饱和', 0, 1, 0.01, 0.65, { group: 'color' }), show: p => p.palette === 'ramp' },
    { ...range('rampShift', '明暗色相偏移', -60, 60, 1, 24, { group: 'color' }), show: p => p.palette === 'ramp' },
    { ...text('customPalette', '自定义色表', '#0c0b10, #1d2b53, #ff004d, #ffec27, #29adff, #fff1e8', { group: 'color' }), show: p => p.palette === 'custom' },
    range('contrast', '对比', 0.5, 2.5, 0.01, 1.35, { group: 'color' }),
    range('saturate', '饱和', 0, 2.5, 0.01, 1.25, { group: 'color' }),
    range('brightness', '明度', -0.4, 0.4, 0.01, 0, { group: 'color' }),
    range('gamma', '伽马', 0.5, 2, 0.01, 1, { group: 'color' }),
    // 抖动
    choice('dither', '抖动', [['bayer2', 'Bayer 2×2'], ['bayer4', 'Bayer 4×4'], ['bayer8', 'Bayer 8×8'], ['floyd', 'Floyd–Steinberg'], ['atkinson', 'Atkinson'], ['sierra', 'Sierra'], ['burkes', 'Burkes'], ['noise', '随机噪点'], ['none', '不抖动']], 'bayer4', { group: 'dither' }),
    { ...range('spread', '抖动幅度', 0, 160, 1, 80, { group: 'dither' }), show: p => p.dither !== 'none' && !['floyd', 'atkinson', 'sierra', 'burkes'].includes(p.dither) },
    { ...range('bayerSize', '抖动格子', 1, 4, 1, 1, { group: 'dither' }), show: p => p.dither.startsWith('bayer') },
    { ...toggle('serpentine', '蛇形扫描', true, { group: 'dither' }), show: p => ['floyd', 'atkinson', 'sierra', 'burkes'].includes(p.dither) },
    // 描边与光
    toggle('outline', '深色描边', true, { group: 'line' }),
    { ...range('outlineWidth', '描边宽度', 1, 3, 1, 1, { group: 'line' }), show: p => p.outline },
    { ...color('outlineColor', '描边色', '#0a0a0f', { group: 'line' }), show: p => p.outline },
    { ...range('rim', '边缘受光', 0, 1, 0.01, 0.25, { group: 'line' }), show: p => p.outline },
    // 背景
    choice('bgMode', '背景', [['transparent', '透明'], ['color', '纯色']], 'transparent', { group: 'bg' }),
    { ...color('bgColor', '背景色', '#0c0b10', { group: 'bg' }), show: p => p.bgMode === 'color' },
    SEED,
  ],
};

// 预设是参数组，不是另一套代码：切换预设只改滑块，之后仍可继续手调。
export const PIXEL_PRESETS = [
  { id: 'gb', name: '游戏男孩', en: 'GAME BOY', swatch: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'], patch: { palette: 'gameboy', colors: 4, block: 8, sampler: 'average', contrast: 1.3, saturate: 1.05, brightness: 0, dither: 'bayer4', spread: 70, bayerSize: 1, outline: true, outlineWidth: 1, rim: 0.2, posterize: 0 } },
  { id: 'pico', name: 'PICO-8', en: 'PICO-8', swatch: ['#1d2b53', '#7e2553', '#ff004d', '#ffec27', '#29adff', '#00e436'], patch: { palette: 'pico8', colors: 16, block: 6, sampler: 'average', contrast: 1.22, saturate: 1.28, brightness: 0, dither: 'floyd', serpentine: true, outline: true, outlineWidth: 1, rim: 0.22 } },
  { id: 'nes', name: 'NES 精灵', en: 'NES SPRITE', swatch: ['#000000', '#f83800', '#fca044', '#3cbcfc', '#fcfcfc'], patch: { palette: 'nes', colors: 54, block: 5, sampler: 'dominant', contrast: 1.4, saturate: 1.3, brightness: 0, dither: 'atkinson', serpentine: true, outline: true, outlineWidth: 1, rim: 0.3 } },
  { id: 'c64', name: 'C64 记忆', en: 'C64 MEMORY', swatch: ['#352879', '#6c5eb5', '#b8c76f', '#9ad284', '#68372b'], patch: { palette: 'c64', colors: 16, block: 10, sampler: 'average', contrast: 1.12, saturate: 0.85, brightness: 0, dither: 'bayer4', spread: 62, bayerSize: 1, outline: true, outlineWidth: 1, rim: 0.12 } },
  { id: 'onebit', name: '1-BIT 黑白', en: '1-BIT', swatch: ['#000000', '#ffffff'], patch: { palette: 'mono', colors: 2, block: 5, sampler: 'average', contrast: 1.75, saturate: 0.2, brightness: 0, dither: 'bayer8', spread: 140, bayerSize: 1, outline: false, outlineWidth: 1, rim: 0, posterize: 0 } },
  { id: 'amber', name: '琥珀终端', en: 'AMBER CRT', swatch: ['#1a0d00', '#5c2f00', '#b06600', '#ffb340', '#ffe6b0'], patch: { palette: 'amber', colors: 5, block: 5, sampler: 'average', contrast: 1.5, saturate: 0.4, brightness: 0.02, dither: 'bayer4', spread: 92, bayerSize: 1, outline: true, outlineWidth: 1, rim: 0.18 } },
  { id: 'ice', name: '冰蓝终端', en: 'ICE CRT', swatch: ['#050b18', '#1b4f7a', '#4f9fd4', '#a8e4ff', '#f2ffff'], patch: { palette: 'ice', colors: 6, block: 7, sampler: 'average', contrast: 1.35, saturate: 0.8, brightness: 0, dither: 'bayer8', spread: 96, bayerSize: 1, outline: true, outlineWidth: 1, rim: 0.35 } },
  { id: 'modern', name: '现代高彩', en: 'MODERN HI-COLOR', swatch: ['#0b0b10', '#ff5e8a', '#ffd166', '#48d7c4', '#eaf6ff'], patch: { palette: 'auto', colors: 24, block: 4, sampler: 'average', contrast: 1.18, saturate: 1.38, brightness: 0, dither: 'floyd', serpentine: true, outline: false, outlineWidth: 1, rim: 0.3 } },
  { id: 'dirty', name: '脏像素', en: 'DIRTY PIXEL', swatch: ['#120d0a', '#5a3825', '#a2683f', '#d8a35c', '#f0d9a8'], patch: { palette: 'auto', colors: 8, block: 9, sampler: 'dominant', contrast: 1.6, saturate: 0.95, brightness: -0.03, dither: 'noise', spread: 130, outline: true, outlineWidth: 2, rim: 0.15, posterize: 6 } },
];

export function defaults() {
  const p = {};
  for (const param of PIXEL_STYLE.params) p[param.key] = param.def;
  p.tintA = '#ff5ec4'; p.tintB = '#7ef0ff'; p.tintMix = 0;
  return p;
}

export function applyPreset(params, preset) {
  // 预设是干净起点：染色归零，种子保留，切完还能继续手调。
  return { ...params, ...preset.patch, tintMix: 0, seed: params.seed };
}
