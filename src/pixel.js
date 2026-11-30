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

// OKLab：在感知均匀空间里取色 / 找最近色，比 sRGB 欧氏距离更接近人眼。
const srgbToLinear = v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const linearToSrgb = v => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
function rgbToOklab(r, g, b) {
  const R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}
function oklabToRgb(L, A, B) {
  const l = Math.pow(L + 0.3963377774 * A + 0.2158037573 * B, 3);
  const m = Math.pow(L - 0.1055613458 * A - 0.0638541728 * B, 3);
  const s = Math.pow(L - 0.0894841775 * A - 1.2914855480 * B, 3);
  return [
    Math.max(0, Math.min(255, linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s))),
    Math.max(0, Math.min(255, linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s))),
    Math.max(0, Math.min(255, linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s))),
  ];
}
const labDist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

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
  // 以下来自 Lospec 公开色表，作者见 CREDITS；色值本身是事实数据。
  sweetie16: ['#1a1c2c', '#5d275d', '#b13e53', '#ef7d57', '#ffcd75', '#a7f070', '#38b764', '#257179', '#29366f', '#3b5dc9', '#41a6f6', '#73eff7', '#f4f4f4', '#94b0c2', '#566c86', '#333c57'],
  endesga32: ['#be4a2f', '#d77643', '#ead4aa', '#e4a672', '#b86f50', '#733e39', '#3e2731', '#a22633', '#e43b44', '#f77622', '#feae34', '#fee761', '#63c74d', '#3e8948', '#265c42', '#193c3e', '#124e89', '#0099db', '#2ce8f5', '#ffffff', '#c0cbdc', '#8b9bb4', '#5a6988', '#3a4466', '#262b44', '#181425', '#ff0044', '#68386c', '#b55088', '#f6757a', '#e8b796', '#c28569'],
  resurrect64: ['#2e222f', '#3e3546', '#625565', '#966c6c', '#ab947a', '#694f62', '#7f708a', '#9babb2', '#c7dcd0', '#ffffff', '#6e2727', '#b33831', '#ea4f36', '#f57d4a', '#ae2334', '#e83b3b', '#fb6b1d', '#f79617', '#f9c22b', '#7a3045', '#9e4539', '#cd683d', '#e6904e', '#fbb954', '#4c3e24', '#676633', '#a2a947', '#d5e04b', '#fbff86', '#165a4c', '#239063', '#1ebc73', '#91db69', '#cddf6c', '#313638', '#374e4a', '#547e64', '#92a984', '#b2ba90', '#0b5e65', '#0b8a8f', '#0eaf9b', '#30e1b9', '#8ff8e2', '#323353', '#484a77', '#4d65b4', '#4d9be6', '#8fd3ff', '#45293f', '#6b3e75', '#905ea9', '#a884f3', '#eaaded', '#753c54', '#a24b6f', '#cf657f', '#ed8099', '#831c5d', '#c32454', '#f04f78', '#f68181', '#fca790', '#fdcbb0'],
  apollo: ['#172038', '#253a5e', '#3c5e8b', '#4f8fba', '#73bed3', '#a4dddb', '#19332d', '#25562e', '#468232', '#75a743', '#a8ca58', '#d0da91', '#4d2b32', '#7a4841', '#ad7757', '#c09473', '#d7b594', '#e7d5b3', '#341c27', '#602c2c', '#884b2b', '#be772b', '#de9e41', '#e8c170', '#241527', '#411d31', '#752438', '#a53030', '#cf573c', '#da863e', '#1e1d39', '#402751', '#7a367b', '#a23e8c', '#c65197', '#df84a5', '#090a14', '#10141f', '#151d28', '#202e37', '#394a50', '#577277', '#819796', '#a8b5b2', '#c7cfcc', '#ebede9'],
  nyx8: ['#08141e', '#0f2a3f', '#20394f', '#4e495f', '#816271', '#997577', '#c3a38a', '#f6d6bd'],
  slso8: ['#0d2b45', '#203c56', '#544e68', '#8d697a', '#d08159', '#ffaa5e', '#ffd4a3', '#ffecd6'],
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
const nearestLabIdx = (palLab, L, A, B) => {
  let best = 0, bd = Infinity;
  for (let i = 0; i < palLab.length; i++) {
    const d = (palLab[i][0] - L) ** 2 + (palLab[i][1] - A) ** 2 + (palLab[i][2] - B) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
};

// 中位切分 + k-means，全部在 OKLab 里做。
// 切分时按“跨度 × sqrt(像素数)”挑盒子，让大片平色先分到，而不是被零碎噪点带跑。
function extractPalette(small, count) {
  const total = small.w * small.h;
  const step = Math.max(1, Math.floor(total / 24000));
  const labs = [];
  for (let i = 0; i < total; i += step) {
    const j = i * 4;
    if (small.data[j + 3] < 8) continue;
    labs.push(rgbToOklab(small.data[j], small.data[j + 1], small.data[j + 2]));
  }
  if (!labs.length) return [[0, 0, 0], [255, 255, 255]];

  const k = clamp(Math.round(count), 2, 32);
  let boxes = [labs];
  while (boxes.length < k) {
    let bi = -1, bestScore = 0, axis = 0;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.length < 2) continue;
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const p of box) for (let c = 0; c < 3; c++) { if (p[c] < lo[c]) lo[c] = p[c]; if (p[c] > hi[c]) hi[c] = p[c]; }
      for (let c = 0; c < 3; c++) {
        const score = (hi[c] - lo[c]) * Math.sqrt(box.length);
        if (score > bestScore) { bestScore = score; bi = i; axis = c; }
      }
    }
    if (bi < 0 || bestScore < 1e-5) break;
    const box = boxes[bi].slice().sort((a, b) => a[axis] - b[axis]);
    const mid = box.length >> 1;
    boxes.splice(bi, 1, box.slice(0, mid), box.slice(mid));
  }

  let centers = boxes.map(box => {
    let L = 0, A = 0, B = 0;
    for (const p of box) { L += p[0]; A += p[1]; B += p[2]; }
    const n = box.length || 1;
    return [L / n, A / n, B / n];
  });

  // k-means 精修：只做 8 轮，手机上也不拖。
  for (let iter = 0; iter < 8; iter++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (const p of labs) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = labDist2(p, centers[c]);
        if (d < bd) { bd = d; bi = c; }
      }
      const s = sums[bi]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    let changed = false;
    centers = centers.map((c, i) => {
      const s = sums[i];
      if (!s[3]) return c;
      const next = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
      if (labDist2(next, c) > 1e-10) changed = true;
      return next;
    });
    if (!changed) break;
  }

  centers.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const c of centers) {
    const rgb = oklabToRgb(c[0], c[1], c[2]);
    if (!out.some(o => labDist2(rgbToOklab(o[0], o[1], o[2]), c) < 0.0002)) out.push(rgb);
  }
  return out.length >= 2 ? out : [[0, 0, 0], [255, 255, 255]];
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
  return extractPalette(small, clamp(n, 2, 32));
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
  const palLab = pal.map(c => rgbToOklab(c[0], c[1], c[2]));
  const cache = new Map();
  const pick = (r, g, b) => {
    r = clamp(Math.round(r), 0, 255); g = clamp(Math.round(g), 0, 255); b = clamp(Math.round(b), 0, 255);
    const key = (r << 16) | (g << 8) | b;
    let idx = cache.get(key);
    if (idx === undefined) {
      idx = nearestLabIdx(palLab, ...rgbToOklab(r, g, b));
      cache.set(key, idx);
    }
    return idx;
  };
  const set = (i, c) => { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; };

  if (p.dither === 'bayer2' || p.dither === 'bayer4' || p.dither === 'bayer8') {
    const n = p.dither === 'bayer8' ? 8 : p.dither === 'bayer4' ? 4 : 2;
    const m = bayerMatrix(n), cell = Math.max(1, Math.round(p.bayerSize)), spread = p.spread;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 4; if (!d[j + 3]) continue;
      const t = ((m[Math.floor(y / cell) % n][Math.floor(x / cell) % n] + 0.5) / (n * n) - 0.5) * spread;
      set(j, pal[pick(d[j] + t, d[j + 1] + t, d[j + 2] + t)]);
    }
    return;
  }
  if (p.dither === 'noise') {
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const t = (rng() - 0.5) * p.spread;
      set(i, pal[pick(d[i] + t, d[i + 1] + t, d[i + 2] + t)]);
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
        const c = pal[pick(buf[j], buf[j + 1], buf[j + 2])];
        const er = buf[j] - c[0], eg = buf[j + 1] - c[1], eb = buf[j + 2] - c[2];
        set(j, c);
        const dir = ltr ? 1 : -1;
        for (const [dx, dy, k] of kernel) push(x + dx * dir, y + dy, er, eg, eb, k);
      }
    }
    return;
  }
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]) set(i, pal[pick(d[i], d[i + 1], d[i + 2])]);
}

// ---------- 像素描边 / 边缘受光 ----------
function rimLight(small, pal, strength) {
  if (strength <= 0) return;
  const { w, h, data: d } = small, copy = new Uint8ClampedArray(d);
  const sorted = [...pal].sort((a, b) => lum(a[0], a[1], a[2]) - lum(b[0], b[1], b[2]));
  const sortedLab = sorted.map(c => rgbToOklab(c[0], c[1], c[2]));
  const opaque = i => copy[i + 3] > 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (!opaque(i)) continue;
    const top = y > 0 ? i - w * 4 : -1, left = x > 0 ? i - 4 : -1;
    const openTop = top < 0 || !opaque(top), openLeft = left < 0 || !opaque(left);
    if (!openTop && !openLeft) continue;
    const idx = nearestLabIdx(sortedLab, ...rgbToOklab(d[i], d[i + 1], d[i + 2]));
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
    choice('palette', '调色板', [['auto', '自动取色'], ['ramp', '单色渐变'], ['custom', '自定义色表'], ['sweetie16', 'Sweetie 16'], ['endesga32', 'Endesga 32'], ['resurrect64', 'Resurrect 64'], ['apollo', 'Apollo'], ['nyx8', 'Nyx 8'], ['slso8', 'SLSO 8'], ['gameboy', 'Game Boy'], ['pico8', 'PICO-8'], ['nes', 'NES'], ['c64', 'C64'], ['cga', 'CGA'], ['green', '绿单色'], ['amber', '琥珀'], ['ice', '冰蓝'], ['sepia', '旧照片'], ['mono', '黑白']], 'auto', { group: 'color' }),
    { ...range('colors', '自动色数', 2, 32, 1, 16, { group: 'color' }), show: p => p.palette === 'auto' || p.palette === 'ramp' },
    { ...range('rampHue', '渐变主色相', 0, 360, 1, 210, { group: 'color' }), show: p => p.palette === 'ramp' },
    { ...range('rampSat', '渐变饱和', 0, 1, 0.01, 0.65, { group: 'color' }), show: p => p.palette === 'ramp' },
    { ...range('rampShift', '明暗色相偏移', -60, 60, 1, 24, { group: 'color' }), show: p => p.palette === 'ramp' },
    { ...text('customPalette', '自定义色表', '#0c0b10, #1d2b53, #ff004d, #ffec27, #29adff, #fff1e8', { group: 'color' }), show: p => p.palette === 'custom' },
    range('contrast', '对比', 0.5, 2.5, 0.01, 1.22, { group: 'color' }),
    range('saturate', '饱和', 0, 2.5, 0.01, 1.18, { group: 'color' }),
    range('brightness', '明度', -0.4, 0.4, 0.01, 0, { group: 'color' }),
    range('gamma', '伽马', 0.5, 2, 0.01, 1, { group: 'color' }),
    // 抖动
    choice('dither', '抖动', [['none', '不抖动（干净像素）'], ['bayer2', 'Bayer 2×2'], ['bayer4', 'Bayer 4×4'], ['bayer8', 'Bayer 8×8'], ['floyd', 'Floyd–Steinberg'], ['atkinson', 'Atkinson'], ['sierra', 'Sierra'], ['burkes', 'Burkes'], ['noise', '随机噪点']], 'none', { group: 'dither' }),
    { ...range('spread', '抖动幅度', 0, 160, 1, 80, { group: 'dither' }), show: p => p.dither !== 'none' && !['floyd', 'atkinson', 'sierra', 'burkes'].includes(p.dither) },
    { ...range('bayerSize', '抖动格子', 1, 4, 1, 1, { group: 'dither' }), show: p => p.dither.startsWith('bayer') },
    { ...toggle('serpentine', '蛇形扫描', true, { group: 'dither' }), show: p => ['floyd', 'atkinson', 'sierra', 'burkes'].includes(p.dither) },
    // 描边与光
    toggle('outline', '深色描边', true, { group: 'line' }),
    { ...range('outlineWidth', '描边宽度', 1, 3, 1, 1, { group: 'line' }), show: p => p.outline },
    { ...color('outlineColor', '描边色', '#0a0a0f', { group: 'line' }), show: p => p.outline },
    { ...range('rim', '边缘受光', 0, 1, 0.01, 0.18, { group: 'line' }), show: p => p.outline },
    // 背景
    choice('bgMode', '背景', [['transparent', '透明'], ['color', '纯色']], 'transparent', { group: 'bg' }),
    { ...color('bgColor', '背景色', '#0c0b10', { group: 'bg' }), show: p => p.bgMode === 'color' },
    SEED,
  ],
};

// 预设是参数组，不是另一套代码：切换预设只改滑块，之后仍可继续手调。
export const PIXEL_PRESETS = [
  { id: 'clean', name: '干净 16 色', en: 'CLEAN 16', swatch: ['#1a1c2c', '#5d275d', '#ef7d57', '#ffcd75', '#41a6f6', '#f4f4f4'], patch: { palette: 'auto', colors: 16, block: 8, sampler: 'average', contrast: 1.22, saturate: 1.18, brightness: 0, dither: 'none', outline: true, outlineWidth: 1, rim: 0.18, posterize: 0 } },
  { id: 'sweetie', name: 'Sweetie 16', en: 'SWEETIE 16', swatch: ['#1a1c2c', '#b13e53', '#ef7d57', '#a7f070', '#41a6f6', '#f4f4f4'], patch: { palette: 'sweetie16', colors: 16, block: 6, sampler: 'average', contrast: 1.18, saturate: 1.2, brightness: 0, dither: 'none', outline: true, outlineWidth: 1, rim: 0.2 } },
  { id: 'gb', name: '游戏男孩', en: 'GAME BOY', swatch: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'], patch: { palette: 'gameboy', colors: 4, block: 8, sampler: 'average', contrast: 1.3, saturate: 1.05, brightness: 0, dither: 'bayer4', spread: 42, bayerSize: 1, outline: true, outlineWidth: 1, rim: 0.2, posterize: 0 } },
  { id: 'pico', name: 'PICO-8', en: 'PICO-8', swatch: ['#1d2b53', '#7e2553', '#ff004d', '#ffec27', '#29adff', '#00e436'], patch: { palette: 'pico8', colors: 16, block: 6, sampler: 'average', contrast: 1.22, saturate: 1.28, brightness: 0, dither: 'floyd', serpentine: true, outline: true, outlineWidth: 1, rim: 0.22 } },
  { id: 'nes', name: 'NES 精灵', en: 'NES SPRITE', swatch: ['#000000', '#f83800', '#fca044', '#3cbcfc', '#fcfcfc'], patch: { palette: 'nes', colors: 54, block: 5, sampler: 'dominant', contrast: 1.4, saturate: 1.3, brightness: 0, dither: 'atkinson', serpentine: true, outline: true, outlineWidth: 1, rim: 0.3 } },
  { id: 'c64', name: 'C64 记忆', en: 'C64 MEMORY', swatch: ['#352879', '#6c5eb5', '#b8c76f', '#9ad284', '#68372b'], patch: { palette: 'c64', colors: 16, block: 10, sampler: 'average', contrast: 1.12, saturate: 0.85, brightness: 0, dither: 'bayer4', spread: 42, bayerSize: 1, outline: true, outlineWidth: 1, rim: 0.12 } },
  { id: 'onebit', name: '1-BIT 黑白', en: '1-BIT', swatch: ['#000000', '#ffffff'], patch: { palette: 'mono', colors: 2, block: 5, sampler: 'average', contrast: 1.75, saturate: 0.2, brightness: 0, dither: 'bayer8', spread: 105, bayerSize: 1, outline: false, outlineWidth: 1, rim: 0, posterize: 0 } },
  { id: 'amber', name: '琥珀终端', en: 'AMBER CRT', swatch: ['#1a0d00', '#5c2f00', '#b06600', '#ffb340', '#ffe6b0'], patch: { palette: 'amber', colors: 5, block: 5, sampler: 'average', contrast: 1.5, saturate: 0.4, brightness: 0.02, dither: 'bayer4', spread: 58, bayerSize: 1, outline: true, outlineWidth: 1, rim: 0.18 } },
  { id: 'ice', name: '冰蓝终端', en: 'ICE CRT', swatch: ['#050b18', '#1b4f7a', '#4f9fd4', '#a8e4ff', '#f2ffff'], patch: { palette: 'ice', colors: 6, block: 7, sampler: 'average', contrast: 1.35, saturate: 0.8, brightness: 0, dither: 'bayer8', spread: 64, bayerSize: 1, outline: true, outlineWidth: 1, rim: 0.35 } },
  { id: 'modern', name: '现代高彩', en: 'MODERN HI-COLOR', swatch: ['#0b0b10', '#ff5e8a', '#ffd166', '#48d7c4', '#eaf6ff'], patch: { palette: 'auto', colors: 24, block: 4, sampler: 'average', contrast: 1.18, saturate: 1.38, brightness: 0, dither: 'none', outline: false, outlineWidth: 1, rim: 0.25 } },
  { id: 'ramp', name: '单色渐变', en: 'RAMP', swatch: ['#08141e', '#20394f', '#4f8fba', '#a8e4ff'], patch: { palette: 'ramp', colors: 8, block: 6, sampler: 'average', rampHue: 210, rampSat: 0.65, rampShift: 24, contrast: 1.2, saturate: 1.15, brightness: 0, dither: 'none', outline: true, outlineWidth: 1, rim: 0.22 } },
  { id: 'dirty', name: '脏像素', en: 'DIRTY PIXEL', swatch: ['#120d0a', '#5a3825', '#a2683f', '#d8a35c', '#f0d9a8'], patch: { palette: 'auto', colors: 8, block: 9, sampler: 'dominant', contrast: 1.6, saturate: 0.95, brightness: -0.03, dither: 'noise', spread: 110, outline: true, outlineWidth: 2, rim: 0.15, posterize: 6 } },
];

export function defaults() {
  const p = {};
  for (const param of PIXEL_STYLE.params) p[param.key] = param.def;
  p.tintA = '#ff5ec4'; p.tintB = '#7ef0ff'; p.tintMix = 0;
  return p;
}

export function applyPreset(params, preset) {
  // 预设是完整起点：从默认值重建，避免继承上一个预设的色阶/背景等隐藏参数。
  return { ...defaults(), ...preset.patch, seed: params.seed };
}
