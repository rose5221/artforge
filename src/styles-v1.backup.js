// 八种艺术装置。输入带透明通道的 RGBA 像素，输出同尺寸像素。
// 每个装置 = 参数声明 + run(px, params, rng)。参数声明直接驱动界面上的滑杆与选项。
import Delaunator from 'delaunator';

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const stops = list => list.map(([p, c]) => [p, hex(c)]);
const range = (key, label, min, max, step, def) => ({ key, label, type: 'range', min, max, step, def });
const choice = (key, label, options, def) => ({ key, label, type: 'choice', options, def });
export const SEED = { key: 'seed', label: '随机种子', type: 'seed', def: 1 };

// ---------- 基础工具 ----------
function buildMap(list) {
  const map = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < list.length - 2 && t > list[k + 1][0]) k++;
    const [p0, c0] = list[k], [p1, c1] = list[k + 1];
    const f = p1 === p0 ? 0 : (t - p0) / (p1 - p0);
    for (let c = 0; c < 3; c++) map[i * 3 + c] = c0[c] + (c1[c] - c0[c]) * f;
  }
  return map;
}

function lumArray(px) {
  const out = new Float32Array(px.w * px.h), d = px.data;
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2]) / 255;
  return out;
}

export function blur1(src, w, h, radius) {
  if (radius <= 0) return Float32Array.from(src);
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length), win = radius * 2 + 1;
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = -radius; x <= radius; x++) sum += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = sum / win;
      sum += src[y * w + Math.min(w - 1, x + radius + 1)] - src[y * w + Math.max(0, x - radius)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -radius; y <= radius; y++) sum += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / win;
      sum += tmp[Math.min(h - 1, y + radius + 1) * w + x] - tmp[Math.max(0, y - radius) * w + x];
    }
  }
  return out;
}

// 预乘四通道盒式模糊（三次近似高斯），返回 [r*a, g*a, b*a, a] 浮点。
function blur4(px, radius) {
  const { w, h, data } = px, n = w * h;
  const chans = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const a = data[j + 3] / 255;
    chans[0][i] = data[j] * a; chans[1][i] = data[j + 1] * a; chans[2][i] = data[j + 2] * a; chans[3][i] = a;
  }
  for (let k = 0; k < 4; k++) {
    let c = chans[k];
    for (let it = 0; it < 3; it++) c = blur1(c, w, h, radius);
    chans[k] = c;
  }
  return chans;
}

// 外描边：模糊后的透明度减去本体，只留形状外侧的一圈。
function outlineAlpha(px, width) {
  const b = blur4(px, width), a = px.data, out = new Float32Array(px.w * px.h);
  for (let i = 0; i < out.length; i++) out[i] = clamp01((b[3][i] - a[i * 4 + 3] / 255) * 2.4);
  return out;
}

function sobel(px) {
  const { w, h } = px, l = lumArray(px), a = px.data, out = new Float32Array(w * h);
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : (a[(y * w + x) * 4 + 3] > 128 ? l[y * w + x] : 0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1) + at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
    const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
    out[y * w + x] = Math.hypot(gx, gy) * 0.5;
  }
  return out;
}

function viaCanvas(px, draw) {
  const c = document.createElement('canvas');
  c.width = px.w; c.height = px.h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.w, px.h), 0, 0);
  draw(ctx, c);
  return ctx.getImageData(0, 0, px.w, px.h).data;
}

// 高光泛光：亮部提出来模糊后叠加。
function addBloom(out, px, radius, strength, threshold = 0.6) {
  if (strength <= 0) return;
  const bright = { w: px.w, h: px.h, data: new Uint8ClampedArray(px.data.length) };
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255 * (d[i + 3] / 255);
    const k = Math.max(0, l - threshold) / (1 - threshold);
    bright.data[i] = d[i] * k; bright.data[i + 1] = d[i + 1] * k; bright.data[i + 2] = d[i + 2] * k; bright.data[i + 3] = d[i + 3] * k;
  }
  const b = blur4(bright, radius);
  for (let i = 0, j = 0; i < b[0].length; i++, j += 4) {
    out[j] += b[0][i] * strength; out[j + 1] += b[1][i] * strength; out[j + 2] += b[2][i] * strength;
  }
}

function scanlines(out, px, strength) {
  if (strength <= 0) return;
  for (let y = 0; y < px.h; y++) if (y % 3 === 2) {
    const k = 1 - strength * 0.4;
    for (let x = 0; x < px.w; x++) { const j = (y * px.w + x) * 4; out[j] *= k; out[j + 1] *= k; out[j + 2] *= k; }
  }
}

function grain(out, amount, rng) {
  if (amount <= 0) return;
  for (let i = 0; i < out.length; i += 4) {
    const n = (rng() - 0.5) * amount * 90;
    out[i] += n; out[i + 1] += n; out[i + 2] += n;
  }
}

// ---------- 1 千禧年未来主义 ----------
const Y2K_PALETTES = {
  silver: stops([[0, '#1b0b2a'], [0.3, '#7b1fa2'], [0.55, '#ff3cac'], [0.78, '#ffd6f5'], [1, '#ffffff']]),
  violet: stops([[0, '#0b0221'], [0.3, '#5417a8'], [0.55, '#8a2be2'], [0.8, '#e0b0ff'], [1, '#ffffff']]),
  ice: stops([[0, '#041c32'], [0.3, '#064663'], [0.55, '#8ad8ff'], [0.8, '#ecf2f9'], [1, '#ffffff']]),
  chrome: stops([[0, '#000000'], [0.25, '#4b0082'], [0.45, '#00e5ff'], [0.6, '#ffffff'], [0.78, '#00e5ff'], [0.9, '#000000'], [1, '#ffffff']]),
};
const NEON = { cyan: hex('#00f0ff'), pink: hex('#ff3cac'), lime: hex('#c6ff00') };

function runY2k(px, p, rng) {
  const map = buildMap(Y2K_PALETTES[p.palette]), lum = lumArray(px), out = new Uint8ClampedArray(px.data);
  const d = px.data, bands = Math.round(p.bands), mix = p.mix;
  for (let i = 0, j = 0; i < lum.length; i++, j += 4) {
    let L = lum[i];
    if (bands > 1) L = Math.min(bands - 1, Math.floor(L * bands)) / (bands - 1);
    const g = (Math.round(L * 255)) * 3;
    out[j] = d[j] + (map[g] - d[j]) * mix; out[j + 1] = d[j + 1] + (map[g + 1] - d[j + 1]) * mix; out[j + 2] = d[j + 2] + (map[g + 2] - d[j + 2]) * mix;
  }
  if (p.glare > 0) for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) {
    const t = ((x * 0.7 + y * 0.72) * 0.006 + 0.12 * Math.sin(y * 0.008 + x * 0.004)) % 1;
    const band = clamp01((t - 0.02) / 0.08) * (1 - clamp01((t - 0.16) / 0.18));
    if (band > 0) { const k = band * band * p.glare * 210, j = (y * px.w + x) * 4; out[j] += k; out[j + 1] += k; out[j + 2] += k; }
  }
  if (p.neon > 0) {
    const ring = outlineAlpha(px, 4), glow = outlineAlpha(px, 14), c = NEON[p.neonColor];
    for (let i = 0, j = 0; i < ring.length; i++, j += 4) {
      out[j] += (c[0] - out[j]) * ring[i] * p.neon + c[0] * glow[i] * p.neon * 0.35;
      out[j + 1] += (c[1] - out[j + 1]) * ring[i] * p.neon + c[1] * glow[i] * p.neon * 0.35;
      out[j + 2] += (c[2] - out[j + 2]) * ring[i] * p.neon + c[2] * glow[i] * p.neon * 0.35;
      out[j + 3] = Math.max(out[j + 3], Math.min(255, (ring[i] + glow[i]) * 255));
    }
  }
  return out;
}

// ---------- 2 金属之心 ----------
const METALS = {
  chrome: stops([[0, '#23272e'], [0.22, '#f5f8fb'], [0.48, '#5b6470'], [0.62, '#ffffff'], [0.8, '#3a4049'], [0.93, '#dfe6ee'], [1, '#ffffff']]),
  gold: stops([[0, '#4a3005'], [0.22, '#fff3b0'], [0.48, '#b8860b'], [0.62, '#fffbe0'], [0.8, '#7a5408'], [0.93, '#ffe9a0'], [1, '#ffffff']]),
  rose: stops([[0, '#4d2028'], [0.22, '#ffe3e6'], [0.48, '#c9807c'], [0.62, '#fff4f4'], [0.8, '#8a4a52'], [0.93, '#ffd9dc'], [1, '#ffffff']]),
  titanium: stops([[0, '#2a2f36'], [0.22, '#eef2f6'], [0.48, '#7e8a96'], [0.62, '#ffffff'], [0.8, '#4c545e'], [0.93, '#e6ebf0'], [1, '#ffffff']]),
  steel: stops([[0, '#0f2238'], [0.22, '#dcefff'], [0.48, '#4e7ea8'], [0.62, '#ffffff'], [0.8, '#1d3a5c'], [0.93, '#cfe6fa'], [1, '#ffffff']]),
};

function runMetal(px, p) {
  const map = buildMap(METALS[p.metal]), lum = lumArray(px);
  const height = blur1(lum, px.w, px.h, 3), out = new Uint8ClampedArray(px.data.length), d = px.data;
  const k = p.relief * 6, sharp = p.sharp, L = [-0.6, -0.6, 0.53], ln = Math.hypot(...L);
  const at = (x, y) => height[Math.min(px.h - 1, Math.max(0, y)) * px.w + Math.min(px.w - 1, Math.max(0, x))];
  for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) {
    const i = y * px.w + x, j = i * 4;
    if (d[j + 3] === 0) continue;
    let nx = -(at(x + 1, y) - at(x - 1, y)) * k, ny = -(at(x, y + 1) - at(x, y - 1)) * k, nz = 1;
    const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
    const dot = Math.max(0, nx * L[0] / ln + ny * L[1] / ln + nz * L[2] / ln);
    const rz = 2 * dot * nz - L[2] / ln, spec = Math.pow(Math.max(0, rz), 90) * sharp;
    const l = clamp01(lum[i] * (0.72 + 0.55 * dot)), g = Math.round(l * 255) * 3;
    out[j] = map[g] * (0.6 + 0.45 * dot) + 255 * spec;
    out[j + 1] = map[g + 1] * (0.6 + 0.45 * dot) + 255 * spec;
    out[j + 2] = map[g + 2] * (0.6 + 0.45 * dot) + 255 * spec;
    out[j + 3] = d[j + 3];
  }
  return out;
}

// ---------- 3 低多边形 ----------
function runLowpoly(px, p, rng) {
  const { w, h, data: d } = px, N = Math.round(p.count);
  const pts = [];
  const boundary = [], edges = [];
  const edge = sobel(px), thr = 0.5 * (1 - p.edge) + 0.03;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (d[i * 4 + 3] <= 128) continue;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || d[(i - 1) * 4 + 3] <= 128 || d[(i + 1) * 4 + 3] <= 128 || d[(i - w) * 4 + 3] <= 128 || d[(i + w) * 4 + 3] <= 128) boundary.push([x, y]);
    if (edge[i] > thr) edges.push([x, y]);
  }
  // 先洗牌再定量取样，轮廓点保留形状，边缘点保留五官与纹理。
  const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const r = Math.floor(rng() * (i + 1)); [arr[i], arr[r]] = [arr[r], arr[i]]; } return arr; };
  shuffle(boundary); shuffle(edges);
  const nB = Math.min(boundary.length, Math.round(N * 0.45)), nE = Math.min(edges.length, Math.round(N * 0.3));
  pts.push(...boundary.slice(0, nB), ...edges.slice(0, nE));
  let guard = 0;
  while (pts.length < N && guard++ < N * 60) {
    const x = Math.floor(rng() * w), y = Math.floor(rng() * h);
    if (d[(y * w + x) * 4 + 3] > 128) pts.push([x, y]);
  }
  pts.push([-w, -h], [2 * w, -h], [-w, 2 * h], [2 * w, 2 * h]);
  const jitter = p.jitter * 4;
  const flat = new Float64Array(pts.length * 2);
  pts.forEach(([x, y], i) => { flat[i * 2] = x + (rng() - 0.5) * jitter; flat[i * 2 + 1] = y + (rng() - 0.5) * jitter; });
  const tri = new Delaunator(flat).triangles;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const seam = p.seams ? hex(p.seamColor) : null;
  const sample = (x, y, acc) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return;
    const j = (iy * w + ix) * 4;
    if (d[j + 3] > 128) { acc[0] += d[j]; acc[1] += d[j + 1]; acc[2] += d[j + 2]; acc[3] += d[j + 3]; acc[4]++; }
  };
  for (let t = 0; t < tri.length; t += 3) {
    const ax = flat[tri[t] * 2], ay = flat[tri[t] * 2 + 1], bx = flat[tri[t + 1] * 2], by = flat[tri[t + 1] * 2 + 1], cx = flat[tri[t + 2] * 2], cy = flat[tri[t + 2] * 2 + 1];
    const gx = (ax + bx + cx) / 3, gy = (ay + by + cy) / 3, acc = [0, 0, 0, 0, 0];
    for (const [x, y] of [[ax, ay], [bx, by], [cx, cy], [(ax + bx) / 2, (ay + by) / 2], [(bx + cx) / 2, (by + cy) / 2], [(cx + ax) / 2, (cy + ay) / 2], [gx, gy]]) sample(x, y, acc);
    if (acc[4] < 4 || acc[3] / acc[4] < 160) continue;
    const n = acc[4], col = `rgb(${acc[0] / n | 0},${acc[1] / n | 0},${acc[2] / n | 0})`;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.closePath();
    ctx.fillStyle = col; ctx.fill();
    ctx.strokeStyle = seam ? `rgb(${seam.join(',')})` : col; ctx.lineWidth = seam ? p.seamWidth : 1; ctx.stroke();
  }
  return ctx.getImageData(0, 0, w, h).data;
}

// ---------- 4 蒸汽波 ----------
const VAPO = stops([[0, '#12004a'], [0.25, '#6a1b9a'], [0.5, '#e63fa9'], [0.72, '#ff71ce'], [0.88, '#7bdff2'], [1, '#01cdfe']]);

function runVaporwave(px, p, rng) {
  const { w, h, data: d } = px, src = new Uint8ClampedArray(d), out = new Uint8ClampedArray(d.length);
  const map = buildMap(VAPO), shift = Math.round(p.shift);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = (y * w + x) * 4;
    const xr = Math.min(w - 1, x + shift), xb = Math.max(0, x - shift);
    let r = src[(y * w + xr) * 4], g = src[j + 1], b = src[(y * w + xb) * 4 + 2];
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, m = Math.round(l * 255) * 3;
    r += (map[m] - r) * p.mix; g += (map[m + 1] - g) * p.mix; b += (map[m + 2] - b) * p.mix;
    out[j] = r; out[j + 1] = g; out[j + 2] = b; out[j + 3] = src[j + 3];
  }
  const t = { w, h, data: out };
  addBloom(out, t, 6, p.bloom, 0.55);
  scanlines(out, px, p.scan);
  grain(out, p.grain, rng);
  return out;
}

// ---------- 5 像素艺术 ----------
const PALETTES = {
  auto: null,
  gameboy: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'],
  pico8: ['#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8', '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa'],
  c64: ['#000000', '#ffffff', '#68372b', '#70a4b2', '#6f3d86', '#588d43', '#352879', '#b8c76f', '#6f4f25', '#433900', '#9a6759', '#444444', '#6c6c6c', '#9ad284', '#6c5eb5', '#959595'],
  nes: ['#7c7c7c', '#0000fc', '#0000bc', '#4428bc', '#940084', '#a80020', '#a81000', '#881400', '#503000', '#007800', '#006800', '#005800', '#004058', '#000000', '#bcbcbc', '#0078f8', '#0058f8', '#6844fc', '#d800cc', '#e40058', '#f83800', '#e45c10', '#ac7c00', '#00b800', '#00a800', '#00a844', '#008888', '#f8f8f8', '#3cbcfc', '#6888fc', '#9878f8', '#f878f8', '#f85898', '#f87858', '#fca044', '#f8b800', '#b8f818', '#58d854', '#58f898', '#00e8d8', '#787878', '#fcfcfc'],
  mono: ['#000000', '#ffffff'],
  custom: null,
};
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
const nearestIdx = (pal, r, g, b) => {
  let best = 0, bd = Infinity;
  for (let i = 0; i < pal.length; i++) {
    const d = (pal[i][0] - r) ** 2 * 0.3 + (pal[i][1] - g) ** 2 * 0.59 + (pal[i][2] - b) ** 2 * 0.11;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
};
function medianCut(pixels, count) {
  // pixels: [[r,g,b], ...]
  let boxes = [pixels];
  while (boxes.length < count) {
    boxes.sort((a, b) => b.length - a.length);
    const box = boxes.shift(), ranges = [0, 1, 2].map(c => { let lo = 255, hi = 0; for (const p of box) { lo = Math.min(lo, p[c]); hi = Math.max(hi, p[c]); } return hi - lo; });
    const ch = ranges.indexOf(Math.max(...ranges));
    box.sort((a, b) => a[ch] - b[ch]);
    const mid = box.length >> 1;
    boxes.push(box.slice(0, mid), box.slice(mid));
    if (box.length < 2) break;
  }
  return boxes.filter(b => b.length).map(box => [0, 1, 2].map(c => box.reduce((s, p) => s + p[c], 0) / box.length));
}

function runPixel(px, p, rng) {
  const { w, h, data: d } = px, b = Math.max(1, Math.round(p.block)), ow = Math.ceil(w / b), oh = Math.ceil(h / b);
  const small = new Uint8ClampedArray(ow * oh * 4);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    let r = 0, g = 0, bl = 0, a = 0, n = 0;
    for (let yy = y * b; yy < Math.min(h, (y + 1) * b); yy++) for (let xx = x * b; xx < Math.min(w, (x + 1) * b); xx++) {
      const j = (yy * w + xx) * 4, k = d[j + 3] / 255;
      r += d[j] * k; g += d[j + 1] * k; bl += d[j + 2] * k; a += d[j + 3]; n++;
    }
    const j = (y * ow + x) * 4, an = n ? a / n / 255 : 0;
    small[j] = an ? r / n / an : 0; small[j + 1] = an ? g / n / an : 0; small[j + 2] = an ? bl / n / an : 0;
    small[j + 3] = p.hard ? (an > 0.5 ? 255 : 0) : Math.round(an * 255);
  }
  const samples = [];
  for (let i = 0; i < small.length; i += 4) if (small[i + 3] > 0) samples.push([small[i], small[i + 1], small[i + 2]]);
  const list = PALETTES[p.palette] || null;
  const pal = list ? list.map(hex) : medianCut(samples.length ? samples : [[0, 0, 0]], Math.round(p.colors));
  const set = (i, r, g, bl) => { small[i] = r; small[i + 1] = g; small[i + 2] = bl; };
  if (p.dither === 'bayer') {
    for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
      const j = (y * ow + x) * 4; if (!small[j + 3]) continue;
      const t = ((BAYER[y % 4][x % 4] + 0.5) / 16 - 0.5) * p.spread;
      const c = pal[nearestIdx(pal, small[j] + t, small[j + 1] + t, small[j + 2] + t)];
      set(j, c[0], c[1], c[2]);
    }
  } else if (p.dither === 'floyd' || p.dither === 'atkinson') {
    const buf = new Float32Array(small);
    const push = (x, y, er, eg, eb, k) => { if (x < 0 || y < 0 || x >= ow || y >= oh) return; const j = (y * ow + x) * 4; buf[j] += er * k; buf[j + 1] += eg * k; buf[j + 2] += eb * k; };
    for (let y = 0; y < oh; y++) {
      const ltr = y % 2 === 0;
      for (let s = 0; s < ow; s++) {
        const x = ltr ? s : ow - 1 - s, j = (y * ow + x) * 4; if (!small[j + 3]) continue;
        const c = pal[nearestIdx(pal, buf[j], buf[j + 1], buf[j + 2])], er = buf[j] - c[0], eg = buf[j + 1] - c[1], eb = buf[j + 2] - c[2];
        set(j, c[0], c[1], c[2]);
        const dir = ltr ? 1 : -1;
        if (p.dither === 'floyd') { push(x + dir, y, er, eg, eb, 7 / 16); push(x - dir, y + 1, er, eg, eb, 3 / 16); push(x, y + 1, er, eg, eb, 5 / 16); push(x + dir, y + 1, er, eg, eb, 1 / 16); }
        else { push(x + dir, y, er, eg, eb, 1 / 8); push(x - dir, y + 1, er, eg, eb, 1 / 8); push(x, y + 1, er, eg, eb, 1 / 8); push(x + 2 * dir, y, er, eg, eb, 1 / 8); }
      }
    }
  } else {
    for (let i = 0; i < small.length; i += 4) if (small[i + 3]) { const c = pal[nearestIdx(pal, small[i], small[i + 1], small[i + 2])]; set(i, c[0], c[1], c[2]); }
  }
  if (p.outline) {
    const oc = hex(p.outlineColor || '#101014'), copy = new Uint8ClampedArray(small);
    for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
      const i = y * ow + x; if (!copy[i * 4 + 3]) continue;
      if ((x > 0 && !copy[(i - 1) * 4 + 3]) || (x < ow - 1 && !copy[(i + 1) * 4 + 3]) || (y > 0 && !copy[(i - ow) * 4 + 3]) || (y < oh - 1 && !copy[(i + ow) * 4 + 3])) set(i * 4, oc[0], oc[1], oc[2]);
    }
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (Math.min(oh - 1, y / b | 0) * ow + Math.min(ow - 1, x / b | 0)) * 4, o = (y * w + x) * 4;
    out[o] = small[s]; out[o + 1] = small[s + 1]; out[o + 2] = small[s + 2]; out[o + 3] = small[s + 3];
  }
  return out;
}

// ---------- 6 故障艺术 ----------
function runGlitch(px, p, rng) {
  const { w, h, data: d } = px;
  let cur = new Uint8ClampedArray(d);
  const shift = Math.round(p.shift);
  if (shift) {
    const out = new Uint8ClampedArray(d.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 4, xr = Math.min(w - 1, x + shift), xb = Math.max(0, x - shift);
      out[j] = cur[(y * w + xr) * 4]; out[j + 1] = cur[j + 1]; out[j + 2] = cur[(y * w + xb) * 4 + 2]; out[j + 3] = cur[j + 3];
    }
    cur = out;
  }
  const src = new Uint8ClampedArray(cur);
  const slices = Math.round(p.slices * p.power);
  for (let i = 0; i < slices; i++) {
    const y0 = Math.floor(rng() * h), hh = Math.max(2, Math.floor(rng() * h * 0.06)), dx = Math.round((rng() - 0.5) * 2 * p.sliceShift * p.power);
    for (let y = y0; y < Math.min(h, y0 + hh); y++) for (let x = 0; x < w; x++) {
      const sx = Math.max(0, Math.min(w - 1, x - dx)), s = (y * w + sx) * 4, o = (y * w + x) * 4;
      cur[o] = src[s]; cur[o + 1] = src[s + 1]; cur[o + 2] = src[s + 2]; cur[o + 3] = src[s + 3];
    }
  }
  const bs = Math.max(4, Math.round(p.block));
  const blocks = Math.round(p.blocks * p.power);
  for (let i = 0; i < blocks; i++) {
    const bw = bs * (1 + Math.floor(rng() * 4)), bh = bs * (1 + Math.floor(rng() * 4));
    const x0 = Math.floor(rng() * (w - bw)), y0 = Math.floor(rng() * (h - bh)), dx = Math.floor((rng() - 0.5) * w * 0.4), dy = Math.floor((rng() - 0.5) * h * 0.2);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const sx = Math.max(0, Math.min(w - 1, x0 + x - dx)), sy = Math.max(0, Math.min(h - 1, y0 + y - dy));
      const s = (sy * w + sx) * 4, o = ((y0 + y) * w + (x0 + x)) * 4;
      cur[o] = src[s]; cur[o + 1] = src[s + 1]; cur[o + 2] = src[s + 2]; cur[o + 3] = src[s + 3];
    }
  }
  const bars = Math.round(p.bars * p.power);
  const neon = [[255, 60, 200], [60, 240, 255], [230, 255, 40]];
  for (let i = 0; i < bars; i++) {
    const y0 = Math.floor(rng() * h), hh = Math.max(1, Math.floor(rng() * 6)), c = neon[Math.floor(rng() * 3)];
    for (let y = y0; y < Math.min(h, y0 + hh); y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4; if (!cur[o + 3]) continue;
      cur[o] = cur[o] * 0.4 + c[0] * 0.6; cur[o + 1] = cur[o + 1] * 0.4 + c[1] * 0.6; cur[o + 2] = cur[o + 2] * 0.4 + c[2] * 0.6;
    }
  }
  scanlines(cur, px, p.scan);
  return cur;
}

// ---------- 7 弗鲁提格美学 ----------
function runFrutiger(px, p, rng) {
  const { w, h, data: d } = px, out = new Uint8ClampedArray(d.length);
  const aqua = hex('#7fd9c8'), lime = hex('#b6ff5e');
  const sat = p.saturate, gl = p.gloss, top = findTop(px), spanH = findBottom(px) - top || h;
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    let r = d[j], g = d[j + 1], b = d[j + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat; // 1 = 原饱和度，>1 加强
    r += (aqua[0] - r) * p.tint * 0.35; g += (aqua[1] - g) * p.tint * 0.35; b += (aqua[2] - b) * p.tint * 0.35;
    const lift = 1 + p.tint * 0.25;
    out[j] = (r * lift - 128) * 1.08 + 128; out[j + 1] = (g * lift - 128) * 1.08 + 128; out[j + 2] = (b * lift - 128) * 1.08 + 128; out[j + 3] = d[j + 3];
  }
  addBloom(out, px, 10, p.bloom * 0.6, 0.68);
  if (gl > 0) {
    const b = blur4(px, 5);
    for (let y = 0; y < h; y++) {
      const t = clamp01(1 - (y - top) / (spanH * 0.42));
      const gg = t * t * gl * 0.3;
      for (let x = 0; x < w; x++) {
        const i = y * w + x, j = i * 4;
        if (!d[j + 3]) continue;
        const rim = clamp01(d[j + 3] / 255 * 1.4 - b[3][i]) * gl * 0.45;
        const k = gg + rim;
        out[j] += (255 - out[j]) * k; out[j + 1] += (255 - out[j + 1]) * k; out[j + 2] += (255 - out[j + 2]) * k;
      }
    }
  }
  let data = out;
  if (p.bubbles > 0) data = viaCanvas({ w, h, data: out }, (ctx) => {
    ctx.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < p.bubbles; i++) {
      const x = rng() * w, y = rng() * h, r = 6 + rng() * rng() * Math.min(w, h) * 0.09;
      const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.05, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.75)'); g.addColorStop(0.35, 'rgba(255,255,255,0.08)'); g.addColorStop(0.82, 'rgba(200,255,245,0.16)'); g.addColorStop(1, 'rgba(255,255,255,0.7)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  });
  return data;
}
function findTop(px) { for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) if (px.data[(y * px.w + x) * 4 + 3] > 8) return y; return 0; }
function findBottom(px) { for (let y = px.h - 1; y >= 0; y--) for (let x = 0; x < px.w; x++) if (px.data[(y * px.w + x) * 4 + 3] > 8) return y; return px.h; }

// ---------- 8 早期互联网美学 ----------
const WEBSAFE = (() => { const out = []; for (const r of [0, 51, 102, 153, 204, 255]) for (const g of [0, 51, 102, 153, 204, 255]) for (const b of [0, 51, 102, 153, 204, 255]) out.push([r, g, b]); return out; })();

function runOldweb(px, p, rng) {
  const f = 0.35 + p.quality * 0.6;
  let cur = viaCanvas(px, (ctx, c) => {
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(px.w * f)); small.height = Math.max(1, Math.round(px.h * f));
    const sctx = small.getContext('2d');
    sctx.drawImage(c, 0, 0, small.width, small.height);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, c.width, c.height);
  });
  const { w, h } = px;
  const q = p.artifacts;
  if (q > 0) {
    // 8×8 块均值回混，模拟 JPEG 低码率；边缘处再加振铃噪点。
    const src = new Uint8ClampedArray(cur);
    for (let by = 0; by < h; by += 8) for (let bx = 0; bx < w; bx += 8) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = by; y < Math.min(h, by + 8); y++) for (let x = bx; x < Math.min(w, bx + 8); x++) { const j = (y * w + x) * 4; r += src[j]; g += src[j + 1]; b += src[j + 2]; n++; }
      r /= n; g /= n; b /= n;
      for (let y = by; y < Math.min(h, by + 8); y++) for (let x = bx; x < Math.min(w, bx + 8); x++) {
        const j = (y * w + x) * 4;
        cur[j] = src[j] + (r - src[j]) * q; cur[j + 1] = src[j + 1] + (g - src[j + 1]) * q; cur[j + 2] = src[j + 2] + (b - src[j + 2]) * q;
      }
    }
  }
  if (p.palette === 'websafe') {
    if (p.dither === 'bayer') {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const j = (y * w + x) * 4; if (!cur[j + 3]) continue;
        const t = ((BAYER[y % 4][x % 4] + 0.5) / 16 - 0.5) * 70;
        const c = WEBSAFE[nearestIdx(WEBSAFE, cur[j] + t, cur[j + 1] + t, cur[j + 2] + t)];
        cur[j] = c[0]; cur[j + 1] = c[1]; cur[j + 2] = c[2];
      }
    } else if (p.dither !== 'none') {
      const buf = new Float32Array(cur);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const j = (y * w + x) * 4; if (!cur[j + 3]) continue;
        const c = WEBSAFE[nearestIdx(WEBSAFE, buf[j], buf[j + 1], buf[j + 2])], er = buf[j] - c[0], eg = buf[j + 1] - c[1], eb = buf[j + 2] - c[2];
        cur[j] = c[0]; cur[j + 1] = c[1]; cur[j + 2] = c[2];
        const push = (xx, yy, k) => { if (xx < 0 || yy < 0 || xx >= w || yy >= h) return; const o = (yy * w + xx) * 4; buf[o] += er * k; buf[o + 1] += eg * k; buf[o + 2] += eb * k; };
        push(x + 1, y, 7 / 16); push(x - 1, y + 1, 3 / 16); push(x, y + 1, 5 / 16); push(x + 1, y + 1, 1 / 16);
      }
    } else for (let i = 0; i < cur.length; i += 4) if (cur[i + 3]) { const c = WEBSAFE[nearestIdx(WEBSAFE, cur[i], cur[i + 1], cur[i + 2])]; cur[i] = c[0]; cur[i + 1] = c[1]; cur[i + 2] = c[2]; }
  }
  if (p.interlace) for (let y = 0; y < h; y++) if (y % 2) for (let x = 0; x < w; x++) { const j = (y * w + x) * 4; cur[j] *= 0.92; cur[j + 1] *= 0.92; cur[j + 2] *= 0.92; }
  grain(cur, p.grain, rng);
  return cur;
}

// ---------- 装置清单 ----------
export const STYLES = [
  {
    id: 'y2k', name: '千禧年未来主义', en: 'Y2K FUTURISM', swatch: ['#1b0b2a', '#ff3cac', '#00f0ff', '#ffffff'],
    desc: '银白机身、糖果粉紫、霓虹描边——2000 年的人们想象中的未来。',
    params: [
      choice('palette', '色系', [['silver', '银粉'], ['violet', '液态紫'], ['ice', '冰蓝'], ['chrome', '铬银']], 'silver'),
      range('mix', '色彩融合', 0, 1, 0.01, 0.85),
      range('bands', '色阶分层', 0, 8, 1, 0),
      range('glare', '金属眩光', 0, 1, 0.01, 0.5),
      range('neon', '霓虹描边', 0, 1, 0.01, 0.5),
      choice('neonColor', '霓虹色', [['cyan', '青'], ['pink', '粉'], ['lime', '荧光绿']], 'cyan'),
      SEED,
    ], run: runY2k,
  },
  {
    id: 'metal', name: '金属之心', en: 'CHROME HEART', swatch: ['#23272e', '#8e9aa6', '#ffffff'],
    desc: '把形体铸成一块金属，高光沿着轮廓流淌。',
    params: [
      choice('metal', '材质', [['chrome', '铬'], ['gold', '金'], ['rose', '玫瑰金'], ['titanium', '钛'], ['steel', '蓝钢']], 'chrome'),
      range('relief', '浮雕起伏', 0, 2, 0.01, 1),
      range('sharp', '镜面锐度', 0, 2, 0.01, 1),
    ], run: runMetal,
  },
  {
    id: 'lowpoly', name: '低多边形', en: 'LOW POLY', swatch: ['#5b8def', '#a56bff', '#ff6b8b'],
    desc: '把画面敲碎成几千片三角，用面代替像素。',
    params: [
      range('count', '三角数量', 80, 3000, 20, 700),
      range('edge', '边缘敏感度', 0, 1, 0.01, 0.5),
      range('jitter', '顶点抖动', 0, 1, 0.01, 0.25),
      { key: 'seams', label: '留缝', type: 'toggle', def: false },
      { key: 'seamColor', label: '缝色', type: 'color', def: '#ffffff', show: p => p.seams },
      { ...range('seamWidth', '缝宽', 0.5, 4, 0.1, 1.2), show: p => p.seams },
      SEED,
    ], run: runLowpoly,
  },
  {
    id: 'vaporwave', name: '蒸汽波', en: 'VAPORWAVE', swatch: ['#12004a', '#e63fa9', '#ff71ce', '#01cdfe'],
    desc: '粉紫青的落日渐变、色散、VHS 扫描线。',
    params: [
      range('mix', '色彩融合', 0, 1, 0.01, 0.8),
      range('shift', '色散偏移', 0, 12, 1, 4),
      range('bloom', '柔光', 0, 2, 0.01, 0.8),
      range('scan', '扫描线', 0, 1, 0.01, 0.6),
      range('grain', '颗粒', 0, 1, 0.01, 0.35),
      SEED,
    ], run: runVaporwave,
  },
  {
    id: 'pixel', name: '像素艺术', en: 'PIXEL ART', swatch: ['#0f380f', '#8bac0f', '#ff004d', '#ffec27'],
    desc: '有限调色板 + 抖动，把照片压成游戏机里的精灵。',
    params: [
      range('block', '像素大小', 2, 24, 1, 8),
      choice('palette', '调色板', [['auto', '自适配'], ['gameboy', 'Game Boy'], ['pico8', 'PICO-8'], ['c64', 'C64'], ['nes', 'NES'], ['mono', '黑白']], 'auto'),
      { ...range('colors', '自适配色数', 2, 32, 1, 12), show: p => p.palette === 'auto' },
      choice('dither', '抖动', [['none', '无'], ['bayer', 'Bayer 有序'], ['floyd', 'Floyd–Steinberg'], ['atkinson', 'Atkinson']], 'bayer'),
      { ...range('spread', '抖动幅度', 20, 120, 1, 60), show: p => p.dither === 'bayer' },
      { key: 'outline', label: '深色描边', type: 'toggle', def: true },
      { key: 'hard', label: '硬边轮廓', type: 'toggle', def: true },
      SEED,
    ], run: runPixel,
  },
  {
    id: 'glitch', name: '故障艺术', en: 'GLITCH', swatch: ['#000000', '#ff3cc8', '#3cf0ff', '#e6ff40'],
    desc: '切片错位、信号块、RGB 分离——画面像坏掉的录像带。',
    params: [
      range('power', '故障强度', 0.1, 1, 0.01, 0.7),
      range('shift', 'RGB 分离', 0, 20, 1, 8),
      range('slices', '切片数', 0, 40, 1, 14),
      range('sliceShift', '切片位移', 0, 120, 1, 40),
      range('blocks', '信号块数', 0, 60, 1, 16),
      range('block', '信号块尺寸', 4, 60, 1, 18),
      range('bars', '霓虹信号条', 0, 30, 1, 8),
      range('scan', '扫描线', 0, 1, 0.01, 0.4),
      SEED,
    ], run: runGlitch,
  },
  {
    id: 'frutiger', name: '弗鲁提格美学', en: 'FRUTIGER AERO', swatch: ['#7fd9c8', '#b6ff5e', '#ffffff', '#4fb3e8'],
    desc: '水润、玻璃光泽、气泡与青草味的科技感——2004 到 2013 年的乐观未来。',
    params: [
      range('tint', '水润色调', 0, 1, 0.01, 0.6),
      range('saturate', '饱和度', 0, 2, 0.01, 1.35),
      range('gloss', '玻璃高光', 0, 1, 0.01, 0.45),
      range('bloom', '泛光', 0, 2, 0.01, 0.5),
      range('bubbles', '气泡数量', 0, 60, 1, 14),
      SEED,
    ], run: runFrutiger,
  },
  {
    id: 'oldweb', name: '早期互联网', en: 'OLD WEB', swatch: ['#c0c0c0', '#000080', '#ffff00', '#008080'],
    desc: '216 色网页安全色、低码率、隔行扫描——1998 年的个人主页配图。',
    params: [
      range('quality', '画质', 0, 1, 0.01, 0.35),
      range('artifacts', '压缩块', 0, 1, 0.01, 0.6),
      choice('palette', '色彩', [['websafe', '216 网页安全色'], ['true', '真彩']], 'websafe'),
      choice('dither', '抖动', [['bayer', 'Bayer'], ['floyd', 'Floyd–Steinberg'], ['none', '无']], 'floyd'),
      { key: 'interlace', label: '隔行扫描', type: 'toggle', def: true },
      range('grain', '噪点', 0, 1, 0.01, 0.3),
      SEED,
    ], run: runOldweb,
  },
];

export function defaults(style) {
  const p = {};
  for (const param of style.params) p[param.key] = param.def;
  return p;
}

export function applyStyle(style, image, params) {
  const px = { w: image.width, h: image.height, data: image.data };
  const rng = makeRng(params.seed ?? 1);
  const clean = { ...params };
  delete clean.seed;
  return new ImageData(style.run(px, clean, rng), image.width, image.height);
}
