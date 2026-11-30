// 八种艺术装置 v2：按参考图重做的视觉语法。
// 低多边形是 PS1/N64 那种有方向光照与塑料高光的面片；早期互联网是 98 弹窗拼贴；
// 故障艺术用像素排序做「数据下坠」；蒸汽波是落日与透视网格；千禧年是铬银与全息。
// 输入带透明通道的 RGBA 像素，输出同尺寸像素。每个装置 = 参数声明 + run(px, params, rng)。
// v1 留在 styles-v1.backup.js，可对照。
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
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const stops = list => list.map(([p, c]) => [p, hex(c)]);
const range = (key, label, min, max, step, def) => ({ key, label, type: 'range', min, max, step, def });
const choice = (key, label, options, def) => ({ key, label, type: 'choice', options, def });
const toggle = (key, label, def) => ({ key, label, type: 'toggle', def });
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

function grain(out, w, h, amount, rng) {
  if (amount <= 0) return;
  for (let i = 0, n = w * h; i < n; i++) {
    const v = (rng() - 0.5) * amount * 90, j = i * 4;
    out[j] += v; out[j + 1] += v; out[j + 2] += v;
  }
}

function blank(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

// 先画背景（落日、光刃、弹窗），再把素材盖上去，最后只在素材上做叠加。
function composed(px, data, behind, front) {
  const subj = document.createElement('canvas');
  subj.width = px.w; subj.height = px.h;
  subj.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), px.w, px.h), 0, 0);
  const [, ctx] = blank(px.w, px.h);
  if (behind) behind(ctx, px);
  ctx.drawImage(subj, 0, 0);
  if (front) { ctx.globalCompositeOperation = 'source-atop'; front(ctx, px); ctx.globalCompositeOperation = 'source-over'; }
  return ctx.getImageData(0, 0, px.w, px.h);
}

const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
// PS1 的 4×4 抖动偏移表，量到 5 位色阶（psx-spx 的 GPU 文档）。
const PSX_DITHER = [[-4, 0, -3, 1], [2, -2, 3, -1], [-3, 1, -4, 0], [3, -1, 2, -2]];
function psxQuantize(data, w, h, amount) {
  if (amount <= 0) return;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = (y * w + x) * 4;
    if (!data[j + 3]) continue;
    const off = PSX_DITHER[y & 3][x & 3] * amount;
    for (let c = 0; c < 3; c++) data[j + c] = Math.max(0, Math.min(248, Math.round((data[j + c] + off) / 8) * 8));
  }
}
function bayerDither(data, w, h, levels, amount) {
  if (amount <= 0) return;
  const step = 255 / (levels - 1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = (y * w + x) * 4;
    if (!data[j + 3]) continue;
    const t = ((BAYER[y & 3][x & 3] + 0.5) / 16 - 0.5) * step * amount;
    for (let c = 0; c < 3; c++) data[j + c] = Math.round(clamp(data[j + c] + t, 0, 255) / step) * step;
  }
}

function brightestPoint(px) {
  let best = -1, bx = px.w / 2, by = px.h / 3, d = px.data;
  for (let y = 0; y < px.h; y += 3) for (let x = 0; x < px.w; x += 3) {
    const j = (y * px.w + x) * 4;
    if (d[j + 3] < 128) continue;
    const l = d[j] * 0.3 + d[j + 1] * 0.59 + d[j + 2] * 0.11;
    if (l > best) { best = l; bx = x; by = y; }
  }
  return [bx, by];
}

function hsvHue(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  const hh = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return hh * 60;
}
function rgbFromHsv(hh, s, v) {
  const c = v * s, x = c * (1 - Math.abs((hh / 60) % 2 - 1)), m = v - c;
  const [r, g, b] = hh < 60 ? [c, x, 0] : hh < 120 ? [x, c, 0] : hh < 180 ? [0, c, x] : hh < 240 ? [0, x, c] : hh < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

// ---------- 1 千禧年未来主义：铬银渐变、全息衍射、Aqua 玻璃、镜头光斑 ----------
const Y2K_MAPS = {
  chrome: stops([[0, '#28305c'], [0.2, '#7d90bd'], [0.4, '#dfe9fa'], [0.54, '#ffffff'], [0.64, '#a8b8dd'], [0.8, '#f2f6ff'], [1, '#ffffff']]),
  aqua: stops([[0, '#0d3352'], [0.24, '#3f9ad0'], [0.48, '#c4f4ff'], [0.62, '#ffffff'], [0.82, '#8fdcf8'], [1, '#ffffff']]),
  lilac: stops([[0, '#3a1f6a'], [0.22, '#8f63d0'], [0.44, '#f0dcff'], [0.58, '#ffffff'], [0.74, '#cba8f5'], [1, '#ffffff']]),
  lime: stops([[0, '#06180c'], [0.22, '#1f6b3a'], [0.46, '#c8ff9e'], [0.6, '#ffffff'], [0.78, '#7fe0a0'], [1, '#ffffff']]),
};

function runY2k(px, p) {
  const map = buildMap(Y2K_MAPS[p.palette] || Y2K_MAPS.chrome), lum = lumArray(px), out = new Uint8ClampedArray(px.data), d = px.data;
  const { w, h } = px, cx = w / 2, cy = h * 0.4;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = i * 4;
    if (!d[j + 3]) continue;
    let L = lum[i];
    if (p.bands > 0) L = Math.min(p.bands - 1, Math.floor(L * p.bands)) / (p.bands - 1);
    const g = Math.round(clamp01(L) * 255) * 3;
    let r = map[g], gg = map[g + 1], b = map[g + 2];
    if (p.holo > 0) { // 光盘衍射：色相跟着离中心的角度与亮度走
      const ang = Math.atan2(y - cy, x - cx) / (Math.PI * 2) + 0.5;
      const hue = (ang * 420 + L * 240 + p.seed * 31) % 360;
      const [hr, hg, hb] = rgbFromHsv(hue, 0.9, 1);
      const k = p.holo * (0.2 + 0.45 * Math.sin(L * Math.PI)) * 0.6;
      r += (hr - r) * k; gg += (hg - gg) * k; b += (hb - b) * k;
    }
    out[j] = r; out[j + 1] = gg; out[j + 2] = b;
  }
  if (p.gloss > 0) { // 一条斜向宽高光 + 顶部反光 + 轮廓亮边，像 2000 年的产品渲染
    const ring = outlineAlpha(px, 3), glow = outlineAlpha(px, 12);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 4, i = y * w + x;
      if (!d[j + 3]) continue;
      const t = (x * 0.62 + y * 0.78) / (w * 0.62 + h * 0.78);
      const band = Math.exp(-Math.pow((t - 0.26) / 0.075, 2)) * 0.95 + Math.exp(-Math.pow((t - 0.48) / 0.028, 2)) * 0.4;
      const top = Math.exp(-Math.pow((y - h * 0.05) / (h * 0.13), 2)) * 0.3;
      const k = (band + top) * p.gloss;
      out[j] += (255 - out[j]) * Math.min(0.9, k);
      out[j + 1] += (255 - out[j + 1]) * Math.min(0.9, k);
      out[j + 2] += (255 - out[j + 2]) * Math.min(0.9, k);
      out[j] += (240 - out[j]) * ring[i] * p.gloss * 0.9;
      out[j + 1] += (248 - out[j + 1]) * ring[i] * p.gloss * 0.9;
      out[j + 2] += (255 - out[j + 2]) * ring[i] * p.gloss * 0.9;
      out[j] += 90 * glow[i] * p.gloss; out[j + 1] += 130 * glow[i] * p.gloss; out[j + 2] += 190 * glow[i] * p.gloss;
    }
  }
  const img = composed(px, out, (ctx) => {
    if (p.scene === 'none') return;
    if (p.scene === 'violet') {
      const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#9a7bf5'); g.addColorStop(1, '#3a1e78');
      ctx.fillStyle = g;
    } else ctx.fillStyle = '#060a16';
    ctx.fillRect(0, 0, w, h);
    if (p.scene === 'grid') {
      ctx.strokeStyle = 'rgba(120,200,255,0.22)'; ctx.lineWidth = Math.max(1, w / 900);
      for (let i = 0; i <= 24; i++) { const x = (i / 24) * w; ctx.beginPath(); ctx.moveTo(w / 2, h * 0.42); ctx.lineTo(x, h); ctx.stroke(); }
      for (let i = 1, y = h * 0.42; i < 26; i++) { y += Math.pow(i / 26, 2.1) * h * 0.9; if (y > h) break; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    }
  }, (ctx) => {
    if (p.flare <= 0) return;
    const [fx, fy] = brightestPoint(px), R = Math.max(w, h) * 0.5;
    ctx.globalCompositeOperation = 'lighter';
    const lg = ctx.createLinearGradient(fx - R, fy, fx + R, fy);
    lg.addColorStop(0, 'rgba(120,200,255,0)'); lg.addColorStop(0.5, 'rgba(225,245,255,0.9)'); lg.addColorStop(1, 'rgba(120,200,255,0)');
    ctx.globalAlpha = p.flare * 0.5; ctx.fillStyle = lg;
    ctx.fillRect(fx - R, fy - Math.max(1, h / 600), R * 2, Math.max(2, h / 300));
    const s = Math.max(8, Math.min(w, h) * 0.14);
    ctx.globalAlpha = p.flare * 0.5; ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(fx, fy - s); ctx.lineTo(fx + s * 0.05, fy - s * 0.05); ctx.lineTo(fx + s, fy); ctx.lineTo(fx + s * 0.05, fy + s * 0.05);
    ctx.lineTo(fx, fy + s); ctx.lineTo(fx - s * 0.05, fy + s * 0.05); ctx.lineTo(fx - s, fy); ctx.lineTo(fx - s * 0.05, fy - s * 0.05);
    ctx.closePath(); ctx.fill();
    for (const [d, a, col] of [[0.45, 0.10, '#9fdcff'], [1.1, 0.07, '#ffd0f0'], [1.75, 0.05, '#c8ffd0']]) {
      ctx.globalAlpha = a * p.flare; ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(w - fx * 0.6, h * 0.5 + (fy - h * 0.5) * d, R * 0.07, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  });
  return img.data;
}

// ---------- 2 金属之心：深色机械、液体金属、绿色光刃 ----------
const METAL_MAPS = {
  green: stops([[0, '#000604'], [0.18, '#04211a'], [0.4, '#3d7d6c'], [0.56, '#d8fff2'], [0.7, '#7fd6bd'], [0.86, '#eafff8'], [1, '#ffffff']]),
  cyan: stops([[0, '#00070c'], [0.18, '#062a3a'], [0.4, '#3f8aa8'], [0.56, '#e8fbff'], [0.7, '#84cfe8'], [0.86, '#f2fdff'], [1, '#ffffff']]),
  violet: stops([[0, '#05020c'], [0.18, '#1d0a3a'], [0.4, '#6a4aa8'], [0.56, '#f0e6ff'], [0.7, '#a888e0'], [0.86, '#fbf6ff'], [1, '#ffffff']]),
};

function swirl(px, amount, rng) {
  if (amount <= 0) return new Uint8ClampedArray(px.data);
  const { w, h, data } = px, out = new Uint8ClampedArray(data.length);
  const cx = w / 2, cy = h * 0.45, R = Math.hypot(w, h) * 0.5, turns = amount * 1.6;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy) / R;
    const a = Math.atan2(dy, dx) + turns * (1 - Math.min(1, r)) * (0.7 + 0.6 * rng());
    const sx = Math.round(cx + Math.cos(a) * r * R), sy = Math.round(cy + Math.sin(a) * r * R);
    const s = (clamp(sy, 0, h - 1) * w + clamp(sx, 0, w - 1)) * 4, d = (y * w + x) * 4;
    out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = data[s + 3];
  }
  return out;
}

function runMetal(px, p) {
  const { w, h } = px;
  const src = swirl(px, p.liquid, makeRng(p.seed + 7));
  const map = buildMap(METAL_MAPS[p.tint] || METAL_MAPS.green);
  const lum0 = lumArray({ w, h, data: src });
  const height = blur1(lum0, w, h, Math.max(2, Math.round(Math.min(w, h) / 90)));
  const grad = sobel({ w, h, data: src });
  const out = new Uint8ClampedArray(src.length);
  const Lx = -0.52, Ly = -0.62, Lz = 0.59, ln = Math.hypot(Lx, Ly, Lz);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = i * 4;
    if (src[j + 3] < 8) continue;
    // S 形对比：压黑、提亮高光，参考图是深色机械而不是灰照片
    let l = lum0[i];
    l = clamp01((l - 0.5) * p.contrast + 0.5);
    l = l * l * (3 - 2 * l);
    const gx = (height[Math.min(h - 1, y) * w + Math.min(w - 1, x + 2)] - height[y * w + Math.max(0, x - 2)]) * p.ridge * 5;
    const gy = (height[Math.min(h - 1, y + 2) * w + x] - height[Math.max(0, y - 2) * w + x]) * p.ridge * 5;
    let nx = -gx, ny = -gy, nz = 1;
    const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
    const diff = Math.max(0, nx * Lx / ln + ny * Ly / ln + nz * Lz / ln);
    const hx = (Lx / ln + nx) / 2, hy = (Ly / ln + ny) / 2, hz = (Lz / ln + 1) / 2;
    const hl = Math.hypot(hx, hy, hz) || 1;
    const spec = Math.pow(Math.max(0, (hx * nx + hy * ny + hz * nz) / hl), 36) * p.ridge;
    const edge = clamp01(grad[i] * 2.2);
    const g = Math.round(clamp01(l * (0.5 + 0.75 * diff)) * 255) * 3;
    let r = map[g] * (0.55 + 0.6 * diff) + 255 * spec * 0.9;
    let gg = map[g + 1] * (0.55 + 0.6 * diff) + 255 * spec * 0.95;
    let b = map[g + 2] * (0.55 + 0.6 * diff) + 255 * spec;
    // 绿色边缘光：机械表面的折射亮边
    r += 40 * edge * p.ridge; gg += 120 * edge * p.ridge; b += 90 * edge * p.ridge;
    const vig = 1 - p.vignette * Math.pow(Math.hypot((x - w / 2) / (w / 2), (y - h * 0.45) / (h / 2)), 2) * 0.55;
    out[j] = r * vig; out[j + 1] = gg * vig; out[j + 2] = b * vig; out[j + 3] = src[j + 3];
  }
  const [fx0, fy0] = brightestPoint(px), R0 = Math.hypot(w, h);
  const img = composed(px, out, (ctx) => {
    if (p.scene !== 'none') {
      const g = ctx.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.42, Math.hypot(w, h) * 0.55);
      g.addColorStop(0, p.scene === 'void' ? '#0b2a24' : '#061018'); g.addColorStop(0.55, '#020608'); g.addColorStop(1, '#000');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    if (p.rays > 0) { // 光刃在素材后面，只从轮廓周围透出来
      ctx.globalCompositeOperation = 'lighter';
      const n = 26;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + 0.3, len = R0 * (0.35 + 0.65 * Math.abs(Math.sin(i * 12.9898))), wd = Math.max(1, w / 700);
        const lg = ctx.createLinearGradient(fx0, fy0, fx0 + Math.cos(a) * len, fy0 + Math.sin(a) * len);
        lg.addColorStop(0, 'rgba(180,255,230,' + (0.6 * p.rays) + ')'); lg.addColorStop(0.35, 'rgba(90,220,180,' + (0.18 * p.rays) + ')'); lg.addColorStop(1, 'rgba(30,120,110,0)');
        ctx.strokeStyle = lg; ctx.lineWidth = wd; ctx.beginPath(); ctx.moveTo(fx0, fy0); ctx.lineTo(fx0 + Math.cos(a) * len, fy0 + Math.sin(a) * len); ctx.stroke();
      }
      const core = ctx.createRadialGradient(fx0, fy0, 0, fx0, fy0, R0 * 0.1);
      core.addColorStop(0, 'rgba(235,255,248,' + (0.85 * p.rays) + ')'); core.addColorStop(1, 'rgba(200,255,240,0)');
      ctx.fillStyle = core; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
  }, (ctx) => {
    if (p.rays > 0) { // 贴在身上的边缘辉光，保持透明通道
      const glow = outlineAlpha(px, 18), [gc, gg] = blank(w, h), gi = gg.createImageData(w, h);
      for (let i = 0, j = 0; i < glow.length; i++, j += 4) {
        const k = glow[i] * p.rays * 0.75;
        if (k > 0) { gi.data[j] = 150; gi.data[j + 1] = 255; gi.data[j + 2] = 220; gi.data[j + 3] = Math.round(255 * Math.min(1, k)); }
      }
      gg.putImageData(gi, 0, 0);
      ctx.drawImage(gc, 0, 0);
    }
    if (p.flare > 0) {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = p.flare;
      const lg = ctx.createLinearGradient(0, fy0, w, fy0);
      lg.addColorStop(0, 'rgba(120,255,200,0)'); lg.addColorStop(0.5, 'rgba(220,255,240,0.75)'); lg.addColorStop(1, 'rgba(120,255,200,0)');
      ctx.fillStyle = lg; ctx.fillRect(0, fy0 - Math.max(1, h / 800), w, Math.max(2, h / 400));
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }
  });
  return img.data;
}

// ---------- 3 低多边形：面片方向光照、塑料材质、PS1 抖动 ----------
function runLowpoly(px, p, rng) {
  const { w, h, data: d } = px, N = Math.round(p.facets);
  const edge = sobel(px), relief = sobel(px);
  const pts = [], boundary = [], edges = [], thr = 0.5 * (1 - p.edge) + 0.03;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (d[i * 4 + 3] <= 128) continue;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || d[(i - 1) * 4 + 3] <= 128 || d[(i + 1) * 4 + 3] <= 128 || d[(i - w) * 4 + 3] <= 128 || d[(i + w) * 4 + 3] <= 128) boundary.push([x, y]);
    if (edge[i] > thr) edges.push([x, y]);
  }
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const r = Math.floor(rng() * (i + 1)); [a[i], a[r]] = [a[r], a[i]]; } return a; };
  shuffle(boundary); shuffle(edges);
  pts.push(...boundary.slice(0, Math.round(N * 0.34)), ...edges.slice(0, Math.round(N * 0.26)));
  let guard = 0;
  while (pts.length < N && guard++ < N * 80) {
    const x = Math.floor(rng() * w), y = Math.floor(rng() * h);
    if (d[(y * w + x) * 4 + 3] > 128) pts.push([x, y]);
  }
  pts.push([-w, -h], [2 * w, -h], [-w, 2 * h], [2 * w, 2 * h]);
  const jitter = p.jitter * 5, flat = new Float64Array(pts.length * 2);
  pts.forEach(([x, y], i) => { flat[i * 2] = x + (rng() - 0.5) * jitter; flat[i * 2 + 1] = y + (rng() - 0.5) * jitter; });
  const tri = new Delaunator(flat).triangles;
  const [, ctx] = blank(w, h);
  if (p.scene !== 'none') {
    ctx.fillStyle = p.scene === 'orange' ? '#f4610a' : p.scene === 'blue' ? '#1b3fd8' : '#efe9df';
    ctx.fillRect(0, 0, w, h);
  }
  const specK = p.material === 'plastic' ? 1 : p.material === 'flat' ? 0 : 0.12;
  const Lx = -0.4, Ly = -0.7, Lz = 0.6, ln = Math.hypot(Lx, Ly, Lz);
  const rimCol = p.material === 'mono' ? [255, 255, 255] : [150, 215, 255];
  const edgePx = (x, y) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return true;
    return d[(iy * w + ix) * 4 + 3] <= 128;
  };
  for (let t = 0; t < tri.length; t += 3) {
    const ax = flat[tri[t] * 2], ay = flat[tri[t] * 2 + 1], bx = flat[tri[t + 1] * 2], by = flat[tri[t + 1] * 2 + 1], cx = flat[tri[t + 2] * 2], cy = flat[tri[t + 2] * 2 + 1];
    const gx = (ax + bx + cx) / 3, gy = (ay + by + cy) / 3;
    const acc = [0, 0, 0, 0, 0];
    const sample = (x, y) => {
      const ix = Math.round(x), iy = Math.round(y);
      if (ix < 0 || iy < 0 || ix >= w || iy >= h) return;
      const j = (iy * w + ix) * 4;
      if (d[j + 3] > 128) { acc[0] += d[j]; acc[1] += d[j + 1]; acc[2] += d[j + 2]; acc[3] += d[j + 3]; acc[4]++; }
    };
    for (const [x, y] of [[ax, ay], [bx, by], [cx, cy], [(ax + bx) / 2, (ay + by) / 2], [(bx + cx) / 2, (by + cy) / 2], [(cx + ax) / 2, (cy + ay) / 2], [gx, gy]]) sample(x, y);
    if (acc[4] < 4 || acc[3] / acc[4] < 170) continue;
    const n = acc[4];
    let r = acc[0] / n, g = acc[1] / n, b = acc[2] / n;
    // 面的法线：用局部亮度梯度当作起伏，光照才有「塑料模型」的立体感
    const cxi = clamp(Math.round(gx), 0, w - 1), cyi = clamp(Math.round(gy), 0, h - 1);
    const nx0 = -(relief[cyi * w + Math.min(w - 1, cxi + 2)] - relief[cyi * w + Math.max(0, cxi - 2)]) * 9;
    const ny0 = -(relief[Math.min(h - 1, cyi + 2) * w + cxi] - relief[Math.max(0, cyi - 2) * w + cxi]) * 9;
    let nx = nx0, ny = ny0, nz = 1;
    const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
    const diff = Math.max(0, nx * Lx / ln + ny * Ly / ln + nz * Lz / ln);
    const hx = (Lx / ln + nx) / 2, hy = (Ly / ln + ny) / 2, hz = (Lz / ln + 1) / 2;
    const hl = Math.hypot(hx, hy, hz) || 1;
    const spec = Math.pow(Math.max(0, (hx * nx + hy * ny + hz * nz) / hl), 42) * specK;
    if (p.material === 'mono') { const l = (r * 0.3 + g * 0.59 + b * 0.11) / 255; r = g = b = 40 + l * 205; }
    if (p.material === 'clay') { const l = (r * 0.3 + g * 0.59 + b * 0.11) / 255; r = 150 + l * 90; g = 120 + l * 80; b = 105 + l * 75; }
    const k = 0.42 + p.light * 1.05 * diff;
    r = clamp(r * k + 235 * spec, 0, 255); g = clamp(g * k + 240 * spec, 0, 255); b = clamp(b * k + 250 * spec, 0, 255);
    // 轮廓上的面加一道冷色边缘光，读起来像 3D 渲染而不是拼图
    if (p.rim > 0 && (edgePx(ax, ay) || edgePx(bx, by) || edgePx(cx, cy))) {
      r += (rimCol[0] - r) * 0.55 * p.rim; g += (rimCol[1] - g) * 0.55 * p.rim; b += (rimCol[2] - b) * 0.55 * p.rim;
    }
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.closePath();
    ctx.fillStyle = 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')'; ctx.fill();
    if (p.wire) { ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = Math.max(1, w / 1200); ctx.stroke(); }
  }
  const img = ctx.getImageData(0, 0, w, h);
  if (p.dither > 0) psxQuantize(img.data, w, h, p.dither * 3);
  if (p.res > 0) {
    // 先在低分辨率帧缓冲里成画，再最近邻放大——PS1 的颗粒感
    const [, tmp] = blank(w, h);
    tmp.putImageData(img, 0, 0);
    const sh = Math.min(p.res, h), sw = Math.max(1, Math.round(w * sh / h));
    const [sc, sg] = blank(sw, sh);
    sg.imageSmoothingEnabled = false; sg.drawImage(tmp.canvas, 0, 0, sw, sh);
    ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, w, h); ctx.drawImage(sc, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  }
  return img.data;
}

// ---------- 3b 低多边形 · 生成器：边缘锚点 + 最小间距撒点 + 区域均值 ----------
// 按 bqsgwys/Low-Poly-Style-Generator 公开的流程重写（该仓库无许可证，未复制其代码）：
// 高斯去噪 → 沿边缘取锚点、其余区域按最小间距撒点 → Delaunay → 每片区域取均值或顶点均值。
function triSample(px, ax, ay, bx, by, cx, cy, mode) {
  const d = px.data, w = px.w, h = px.h;
  const denom = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (!denom) return null;
  if (mode === 'vertex') {
    const acc = [0, 0, 0, 0], pts = [[ax, ay], [bx, by], [cx, cy], [(ax + bx + cx) / 3, (ay + by + cy) / 3]];
    for (const [x, y] of pts) {
      const ix = Math.round(x), iy = Math.round(y);
      if (ix < 0 || iy < 0 || ix >= w || iy >= h) continue;
      const j = (iy * w + ix) * 4;
      if (d[j + 3] > 200) { acc[0] += d[j]; acc[1] += d[j + 1]; acc[2] += d[j + 2]; acc[3]++; }
    }
    return acc[3] >= 3 ? [acc[0] / acc[3], acc[1] / acc[3], acc[2] / acc[3]] : null;
  }
  const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxX = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
  const minY = Math.max(0, Math.floor(Math.min(ay, by, cy))), maxY = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
  const area = Math.abs(denom) / 2, step = Math.max(1, Math.round(Math.sqrt(area / 70)));
  let r = 0, g = 0, b = 0, n = 0, total = 0;
  for (let y = minY; y <= maxY; y += step) for (let x = minX; x <= maxX; x += step) {
    const a = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / denom;
    const bb = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / denom;
    const c = 1 - a - bb;
    if (a < 0 || bb < 0 || c < 0) continue;
    total++;
    const j = (y * w + x) * 4;
    if (d[j + 3] > 200) { r += d[j]; g += d[j + 1]; b += d[j + 2]; n++; }
  }
  // 面片里大部分是不透光像素才画，否则羽化边上会糊出一层纱
  if (!n || n / total < 0.55) return null;
  return [r / n, g / n, b / n];
}

function runLowpolyGen(px, p, rng) {
  const { w, h, data: d } = px;
  const edge = blur1(sobel(px), w, h, 1);
  const minD = Math.max(3, p.minDist), sparse = Math.max(1, p.sparse), gap = Math.max(1, Math.round(p.interval));
  const pts = [];
  const far = (x, y, md) => {
    const q = md * md;
    for (const pt of pts) { const dx = pt[0] - x, dy = pt[1] - y; if (dx * dx + dy * dy < q) return false; }
    return true;
  };
  // 1) 边缘锚点：按扫描间隔走，亮度梯度够大就放一个，且与已有点保持最小间距
  for (let y = 0; y < h; y += gap) for (let x = 0; x < w; x += gap) {
    const i = y * w + x;
    if (d[i * 4 + 3] <= 200 || edge[i] < p.edgeThr) continue;
    const sx = clamp(x + (rng() - 0.5) * gap * 0.8, 0, w - 1), sy = clamp(y + (rng() - 0.5) * gap * 0.8, 0, h - 1);
    if (far(sx, sy, minD)) pts.push([sx, sy]);
  }
  // 2) 轮廓：沿 alpha 边补一圈，形状才不塌
  for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
    const i = y * w + x;
    if (d[i * 4 + 3] <= 128) continue;
    if (d[(i - 1) * 4 + 3] > 128 && d[(i + 1) * 4 + 3] > 128 && d[(i - w) * 4 + 3] > 128 && d[(i + w) * 4 + 3] > 128) continue;
    if (far(x, y, minD * 0.7)) pts.push([x, y]);
  }
  // 3) 稀疏撒点：最小间距乘稀疏系数，填满三角形之间的空地
  const target = Math.round(p.points);
  let guard = 0;
  while (pts.length < target && guard++ < target * 40) {
    const x = Math.floor(rng() * w), y = Math.floor(rng() * h);
    if (d[(y * w + x) * 4 + 3] <= 200) continue;
    if (far(x, y, minD * sparse)) pts.push([x, y]);
  }
  pts.push([-w, -h], [2 * w, -h], [-w, 2 * h], [2 * w, 2 * h]);
  const flat = new Float64Array(pts.length * 2);
  pts.forEach(([x, y], i) => { flat[i * 2] = x; flat[i * 2 + 1] = y; });
  const tri = new Delaunator(flat).triangles;
  const [, ctx] = blank(w, h);
  if (p.scene !== 'none') { ctx.fillStyle = p.scene === 'paper' ? '#f2efe9' : '#101014'; ctx.fillRect(0, 0, w, h); }
  for (let t = 0; t < tri.length; t += 3) {
    const ax = flat[tri[t] * 2], ay = flat[tri[t] * 2 + 1], bx = flat[tri[t + 1] * 2], by = flat[tri[t + 1] * 2 + 1], cx = flat[tri[t + 2] * 2], cy = flat[tri[t + 2] * 2 + 1];
    const col = triSample(px, ax, ay, bx, by, cx, cy, p.colorMode);
    if (!col) continue;
    const fill = 'rgb(' + (col[0] | 0) + ',' + (col[1] | 0) + ',' + (col[2] | 0) + ')';
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = fill; ctx.lineWidth = 1; ctx.stroke(); // 补缝，避免三角形之间露白
  }
  return ctx.getImageData(0, 0, w, h).data;
}

// ---------- 4 蒸汽波：落日、透视网格、双色调、VHS ----------
const VAPO = stops([[0, '#22064a'], [0.2, '#6a1490'], [0.42, '#d42ab0'], [0.6, '#ff7ad2'], [0.78, '#9ef6ff'], [1, '#ffffff']]);

function drawSun(ctx, w, h, cx, cy, r) {
  const g = ctx.createLinearGradient(0, cy - r, 0, cy + r);
  g.addColorStop(0, '#ffe36a'); g.addColorStop(0.45, '#ff9a4d'); g.addColorStop(0.75, '#ff3f9a'); g.addColorStop(1, '#b02a9e');
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = g; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  // 横向切片：越往下缝越宽
  ctx.fillStyle = 'rgba(21,0,48,0.85)';
  for (let i = 0, y = cy + r * 0.1; y < cy + r; i++) {
    const hh = Math.max(1, r * 0.012 * i);
    ctx.fillRect(cx - r, y, r * 2, hh);
    y += hh + r * 0.09 * (1 - i / 22);
  }
  ctx.restore();
  const glow = ctx.createRadialGradient(cx, cy, r * 0.7, cx, cy, r * 2.1);
  glow.addColorStop(0, 'rgba(255,110,180,0.32)'); glow.addColorStop(1, 'rgba(255,110,180,0)');
  ctx.fillStyle = glow; ctx.fillRect(cx - r * 2.1, cy - r * 2.1, r * 4.2, r * 4.2);
  void w; void h;
}

function drawGrid(ctx, w, h, hz) {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,90,220,0.55)'; ctx.lineWidth = Math.max(1, w / 900);
  for (let i = -14; i <= 14; i++) {
    ctx.beginPath(); ctx.moveTo(w / 2 + i * w * 0.02, hz); ctx.lineTo(w / 2 + i * w * 0.28, h); ctx.stroke();
  }
  for (let i = 1, y = hz; i < 40; i++) {
    y += Math.pow(i / 40, 2.4) * h * 1.6; if (y > h) break;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  ctx.restore();
}

function runVaporwave(px, p, rng) {
  const { w, h } = px, out = new Uint8ClampedArray(px.data), d = px.data;
  const map = buildMap(VAPO), shift = Math.round(p.chroma);
  const src = new Uint8ClampedArray(d);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = (y * w + x) * 4;
    if (!src[j + 3]) continue;
    const xr = Math.min(w - 1, x + shift), xb = Math.max(0, x - shift);
    let r = src[(y * w + xr) * 4], g = src[j + 1], b = src[(y * w + xb) * 4 + 2];
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, m = Math.round(l * 255) * 3;
    r += (map[m] - r) * p.duotone; g += (map[m + 1] - g) * p.duotone; b += (map[m + 2] - b) * p.duotone;
    out[j] = r; out[j + 1] = g; out[j + 2] = b;
  }
  addBloom(out, { w, h, data: out }, 10, p.bloom, 0.55);
  const showSun = p.scene === 'sun' || p.scene === 'both';
  const showGrid = p.scene === 'grid' || p.scene === 'both';
  const img = composed(px, out, (ctx) => {
    if (p.scene === 'none') return;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#120634'); g.addColorStop(0.42, '#5a0f6e'); g.addColorStop(0.6, '#ff3a8e'); g.addColorStop(0.63, '#2a0a52'); g.addColorStop(1, '#0a0224');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const hz = h * 0.62;
    if (showSun && p.sun > 0) drawSun(ctx, w, h, w * 0.72, hz - Math.min(w, h) * 0.1, Math.min(w, h) * 0.26 * p.sun);
    if (showGrid && p.grid > 0) { ctx.globalAlpha = p.grid; drawGrid(ctx, w, h, hz); ctx.globalAlpha = 1; }
    // 山脊剪影
    ctx.fillStyle = '#0b0320'; ctx.beginPath(); ctx.moveTo(0, hz);
    for (let x = 0; x <= w; x += w / 12) ctx.lineTo(x, hz - Math.abs(Math.sin(x * 0.008 + 1.7)) * h * 0.06 - rng() * h * 0.01);
    ctx.lineTo(w, hz); ctx.closePath(); ctx.fill();
  }, null);
  scanlines(img.data, px, p.scan);
  grain(img.data, w, h, p.grain, rng);
  return img.data;
}

// ---------- 5 像素艺术：对比与饱和、有限调色板、抖动、描边 ----------
const PALETTES = {
  auto: null,
  gameboy: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'],
  pico8: ['#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8', '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa'],
  c64: ['#000000', '#ffffff', '#68372b', '#70a4b2', '#6f3d86', '#588d43', '#352879', '#b8c76f', '#6f4f25', '#433900', '#9a6759', '#444444', '#6c6c6c', '#9ad284', '#6c5eb5', '#959595'],
  nes: ['#7c7c7c', '#0000fc', '#0000bc', '#4428bc', '#940084', '#a80020', '#a81000', '#881400', '#503000', '#007800', '#006800', '#005800', '#004058', '#000000', '#bcbcbc', '#0078f8', '#0058f8', '#6844fc', '#d800cc', '#e40058', '#f83800', '#e45c10', '#ac7c00', '#00b800', '#00a800', '#00a844', '#008888', '#f8f8f8', '#3cbcfc', '#6888fc', '#9878f8', '#f878f8', '#f85898', '#f87858', '#fca044', '#f8b800', '#b8f818', '#58d854', '#58f898', '#00e8d8', '#787878', '#fcfcfc'],
  cga: ['#000000', '#55ffff', '#ff55ff', '#ffffff'],
  green: ['#071a0b', '#0f3d1a', '#2f8f3a', '#7fe06a', '#d8ffc0'],
  amber: ['#1a0d00', '#5c2f00', '#b06600', '#ffb340', '#ffe6b0'],
  mono: ['#000000', '#ffffff'],
};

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
    box.sort((a, b) => a[ch] - b[ch]);
    const mid = box.length >> 1;
    boxes.push(box.slice(0, mid), box.slice(mid));
  }
  return boxes.filter(b => b.length).map(box => [0, 1, 2].map(c => box.reduce((s, p) => s + p[c], 0) / box.length));
}

function prepSubject(px, contrast, saturate) {
  const out = new Uint8ClampedArray(px.data), d = px.data;
  for (let i = 0; i < out.length; i += 4) {
    if (!d[i + 3]) continue;
    const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    for (let c = 0; c < 3; c++) out[i + c] = clamp((l + (d[i + c] - l) * saturate - 128) * contrast + 128, 0, 255);
  }
  return { w: px.w, h: px.h, data: out };
}

function runPixel(px, p) {
  const pre = prepSubject(px, p.contrast, p.saturate);
  const { w, h, data: d } = pre, b = Math.max(1, Math.round(p.block)), ow = Math.ceil(w / b), oh = Math.ceil(h / b);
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
      const t = ((BAYER[y & 3][x & 3] + 0.5) / 16 - 0.5) * p.spread;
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
        else { push(x + dir, y, er, eg, eb, 1 / 8); push(x + 2 * dir, y, er, eg, eb, 1 / 8); push(x - dir, y + 1, er, eg, eb, 1 / 8); push(x, y + 1, er, eg, eb, 1 / 8); }
      }
    }
  } else {
    for (let i = 0; i < small.length; i += 4) if (small[i + 3]) { const c = pal[nearestIdx(pal, small[i], small[i + 1], small[i + 2])]; set(i, c[0], c[1], c[2]); }
  }
  if (p.outline) {
    const oc = hex(p.outlineColor || '#0a0a0f'), copy = new Uint8ClampedArray(small);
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

// ---------- 6 故障艺术：像素排序、数据拖影、通道错位 ----------
function pixelSort(data, w, h, vertical, lo, hi, reverse) {
  const lum = new Float32Array(w * h);
  for (let i = 0, j = 0; i < lum.length; i++, j += 4) lum[i] = 0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2];
  const lineCount = vertical ? w : h, lineLen = vertical ? h : w;
  const at = (line, k) => vertical ? (k * w + line) : (line * w + k);
  for (let line = 0; line < lineCount; line++) {
    let start = 0;
    while (start < lineLen) {
      while (start < lineLen) {
        const i = at(line, start);
        if (lum[i] >= lo && lum[i] <= hi && data[i * 4 + 3]) break;
        start++;
      }
      let end = start;
      while (end < lineLen) {
        const i = at(line, end);
        if (!(lum[i] >= lo && lum[i] <= hi && data[i * 4 + 3])) break;
        end++;
      }
      if (end - start > 2) {
        const seg = [];
        for (let k = start; k < end; k++) { const i = at(line, k); seg.push([lum[i], data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]); }
        seg.sort((a, b) => a[0] - b[0]);
        if (reverse) seg.reverse();
        for (let k = 0; k < seg.length; k++) {
          const i = at(line, start + k);
          data[i * 4] = seg[k][1]; data[i * 4 + 1] = seg[k][2]; data[i * 4 + 2] = seg[k][3];
        }
      }
      start = Math.max(end, start + 1);
    }
  }
}

function runGlitch(px, p, rng) {
  const { w, h } = px, d = new Uint8ClampedArray(px.data);
  // 1) 色阶压扁，像坏掉的压缩
  if (p.posterize > 0) {
    const lev = 5, step = 255 / (lev - 1);
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      for (let c = 0; c < 3; c++) d[i + c] += ((Math.round(d[i + c] / step) * step) - d[i + c]) * p.posterize;
    }
  }
  // 2) 像素排序：亮部被拉成下坠的色带
  if (p.sort > 0) pixelSort(d, w, h, p.sortDir === 'vertical', 255 * p.threshold, 255 * p.sortEnd, p.sortReverse);
  // 3) 数据拖影：随机色块被横向拉长
  if (p.smear > 0) {
    const rows = Math.max(2, Math.round(10 * p.smear * 3));
    for (let i = 0; i < rows; i++) {
      const y0 = Math.floor(rng() * h), hh = Math.max(2, Math.floor(h * (0.005 + rng() * 0.04))), dx = Math.floor((rng() - 0.5) * w * 0.3);
      for (let y = y0; y < Math.min(h, y0 + hh); y++) for (let x = 0; x < w; x++) {
        const sx = clamp(x - dx, 0, w - 1), s = (y * w + sx) * 4, o = (y * w + x) * 4;
        d[o] = d[s]; d[o + 1] = d[s + 1]; d[o + 2] = d[s + 2]; d[o + 3] = Math.max(d[o + 3], d[s + 3] * 0.9);
      }
    }
  }
  // 4) 通道错位，逐行抖动
  const shift = Math.round(p.split);
  if (shift) {
    const src = new Uint8ClampedArray(d);
    for (let y = 0; y < h; y++) {
      const jitter = Math.round((rng() - 0.5) * shift * 1.6);
      for (let x = 0; x < w; x++) {
        const j = (y * w + x) * 4;
        d[j] = src[(y * w + clamp(x + shift + jitter, 0, w - 1)) * 4];
        d[j + 2] = src[(y * w + clamp(x - shift + jitter, 0, w - 1)) * 4 + 2];
      }
    }
  }
  // 5) 切片与色块
  const src2 = new Uint8ClampedArray(d);
  const slices = Math.round(p.slices * p.power);
  for (let i = 0; i < slices; i++) {
    const y0 = Math.floor(rng() * h), hh = Math.max(2, Math.floor(rng() * h * 0.05)), dx = Math.round((rng() - 0.5) * 2 * p.sliceShift * p.power);
    for (let y = y0; y < Math.min(h, y0 + hh); y++) for (let x = 0; x < w; x++) {
      const sx = clamp(x - dx, 0, w - 1), s = (y * w + sx) * 4, o = (y * w + x) * 4;
      d[o] = src2[s]; d[o + 1] = src2[s + 1]; d[o + 2] = src2[s + 2]; d[o + 3] = src2[s + 3];
    }
  }
  const bs = Math.max(4, Math.round(p.block));
  const blocks = Math.round(p.blocks * p.power);
  for (let i = 0; i < blocks; i++) {
    const bw = bs * (1 + Math.floor(rng() * 5)), bh = bs * (1 + Math.floor(rng() * 4));
    const x0 = Math.floor(rng() * Math.max(1, w - bw)), y0 = Math.floor(rng() * Math.max(1, h - bh));
    const dx = Math.floor((rng() - 0.5) * w * 0.4), dy = Math.floor((rng() - 0.5) * h * 0.2);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const sx = clamp(x0 + x - dx, 0, w - 1), sy = clamp(y0 + y - dy, 0, h - 1);
      const s = (sy * w + sx) * 4, o = ((y0 + y) * w + (x0 + x)) * 4;
      d[o] = src2[s]; d[o + 1] = src2[s + 1]; d[o + 2] = src2[s + 2]; d[o + 3] = src2[s + 3];
    }
  }
  // 6) 双色调、扫描线、噪点
  if (p.duotone !== 'none') {
    const pal = p.duotone === 'red' ? [[8, 4, 10], [120, 10, 30], [255, 60, 70]] : [[2, 10, 16], [10, 120, 150], [120, 255, 255]];
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const l = clamp01((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255);
      const t = l < 0.5 ? l * 2 : (l - 0.5) * 2, a = l < 0.5 ? pal[0] : pal[1], b2 = l < 0.5 ? pal[1] : pal[2];
      for (let c = 0; c < 3; c++) d[i + c] = a[c] + (b2[c] - a[c]) * t;
    }
  }
  scanlines(d, px, p.scan);
  grain(d, w, h, p.grain, rng);
  return d;
}

// ---------- 7 弗鲁提格美学：气泡、水、玻璃高光、天空草坡 ----------
function drawBubble(ctx, x, y, r, far) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  if (far) {
    g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(0.6, 'rgba(200,245,255,0.06)'); g.addColorStop(1, 'rgba(255,255,255,0.16)');
  } else {
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.18)');
    g.addColorStop(0.62, 'rgba(170,240,255,0.10)');
    g.addColorStop(0.92, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0.85)');
  }
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  if (!far) {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = Math.max(1, r * 0.045);
    ctx.beginPath(); ctx.arc(x, y, r * 0.97, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.34, y - r * 0.4, r * 0.16, r * 0.1, -0.6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(140,255,220,0.35)'; ctx.lineWidth = Math.max(1, r * 0.03);
    ctx.beginPath(); ctx.arc(x, y, r * 0.86, 2.2, 3.4); ctx.stroke();
  }
}

function runFrutiger(px, p, rng) {
  const { w, h } = px, d = px.data, out = new Uint8ClampedArray(d.length);
  const aqua = hex('#7fd9c8');
  for (let j = 0; j < d.length; j += 4) {
    if (!d[j + 3]) continue;
    let r = d[j], g = d[j + 1], b = d[j + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = l + (r - l) * p.saturate; g = l + (g - l) * p.saturate; b = l + (b - l) * p.saturate;
    r = (r - 128) * 1.06 + 140 + (aqua[0] - 140) * p.tint * 0.25;
    g = (g - 128) * 1.06 + 146 + (aqua[1] - 146) * p.tint * 0.25;
    b = (b - 128) * 1.06 + 150 + (aqua[2] - 150) * p.tint * 0.25;
    out[j] = r; out[j + 1] = g; out[j + 2] = b; out[j + 3] = d[j + 3];
  }
  addBloom(out, { w, h, data: out }, 12, p.bloom, 0.66);
  const img = composed(px, out, (ctx) => {
    if (p.scene === 'none') return;
    const g = ctx.createLinearGradient(0, 0, 0, h * 0.8);
    g.addColorStop(0, '#39a8e0'); g.addColorStop(0.5, '#a8e6ff'); g.addColorStop(0.78, '#e8fbff'); g.addColorStop(1, '#ffffff');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    if (p.scene === 'grass') {
      const gy = h * 0.82, gg = ctx.createLinearGradient(0, gy, 0, h);
      gg.addColorStop(0, '#7ed957'); gg.addColorStop(1, '#2f8f3a');
      ctx.fillStyle = gg; ctx.fillRect(0, gy, w, h - gy);
      ctx.strokeStyle = 'rgba(20,90,30,0.35)'; ctx.lineWidth = Math.max(1, w / 900);
      for (let i = 0; i < 260; i++) { const x = rng() * w, y = gy + rng() * (h - gy), len = 6 + rng() * 18; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rng() - 0.5) * 6, y - len); ctx.stroke(); }
    }
    // 远景白云
    for (let i = 0; i < 6; i++) {
      const x = rng() * w, y = h * (0.08 + rng() * 0.28), r = Math.min(w, h) * (0.06 + rng() * 0.09);
      const cg = ctx.createRadialGradient(x, y, 0, x, y, r);
      cg.addColorStop(0, 'rgba(255,255,255,0.85)'); cg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = cg; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 一半气泡留在天空里
    for (let i = 0; i < p.bubbles * 0.5; i++) drawBubble(ctx, rng() * w, rng() * h, Math.min(w, h) * (0.012 + rng() * 0.07), rng() < 0.5);
  }, (ctx) => {
    if (p.gloss > 0) { // 玻璃薄膜：上半部一道柔光
      const lg = ctx.createLinearGradient(0, 0, 0, h);
      lg.addColorStop(0, 'rgba(255,255,255,' + (0.34 * p.gloss) + ')'); lg.addColorStop(0.42, 'rgba(255,255,255,0)');
      lg.addColorStop(0.88, 'rgba(180,255,240,0)'); lg.addColorStop(1, 'rgba(190,255,245,' + (0.22 * p.gloss) + ')');
      ctx.fillStyle = lg; ctx.fillRect(0, 0, w, h);
    }
    for (let i = 0; i < p.bubbles * 0.5; i++) drawBubble(ctx, rng() * w, rng() * h, Math.min(w, h) * (0.012 + rng() * 0.05), false);
    for (let i = 0; i < p.droplets; i++) { // 水珠
      const x = rng() * w, y = rng() * h, r = Math.min(w, h) * (0.004 + rng() * 0.01);
      const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, 0, x, y, r * 1.4);
      g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.5, 'rgba(200,245,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, r, r * 1.15, 0, 0, Math.PI * 2); ctx.fill();
    }
    // 右上角太阳
    const sx = w * 0.82, sy = h * 0.1, sr = Math.min(w, h) * 0.3;
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
    sg.addColorStop(0, 'rgba(255,255,240,0.55)'); sg.addColorStop(1, 'rgba(255,255,240,0)');
    ctx.fillStyle = sg; ctx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
  });
  return img.data;
}

// ---------- 8 早期互联网：98 弹窗、地砖、跑马灯、网页安全色 ----------
const WEBSAFE = (() => { const out = []; for (const r of [0, 51, 102, 153, 204, 255]) for (const g of [0, 51, 102, 153, 204, 255]) for (const b of [0, 51, 102, 153, 204, 255]) out.push([r, g, b]); return out; })();

function drawWin(ctx, x, y, w, h, title, body, kind) {
  const s = Math.max(0.7, Math.min(1.7, Math.min(w, h) / 900));
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 10 * s; ctx.shadowOffsetX = 3 * s; ctx.shadowOffsetY = 4 * s;
  ctx.fillStyle = '#c0c0c0'; ctx.fillRect(x, y, w, h);
  ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w, 2 * s); ctx.fillRect(x, y, 2 * s, h);
  ctx.fillStyle = '#808080'; ctx.fillRect(x, y + h - 2 * s, w, 2 * s); ctx.fillRect(x + w - 2 * s, y, 2 * s, h);
  const tb = 20 * s;
  const g = ctx.createLinearGradient(x, y, x + w, y);
  g.addColorStop(0, '#000082'); g.addColorStop(1, '#1084d0');
  ctx.fillStyle = g; ctx.fillRect(x + 3 * s, y + 3 * s, w - 6 * s, tb);
  ctx.fillStyle = '#fff'; ctx.font = 'bold ' + Math.round(11 * s) + 'px Tahoma, "MS Sans Serif", sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText(title, x + 7 * s, y + 3 * s + tb / 2 + 0.5);
  // 关闭按钮
  const bs = 15 * s, bx = x + w - bs - 4 * s, by = y + 4 * s;
  ctx.fillStyle = '#c0c0c0'; ctx.fillRect(bx, by, bs, bs - s);
  ctx.fillStyle = '#fff'; ctx.fillRect(bx, by, bs, s); ctx.fillRect(bx, by, s, bs - s);
  ctx.fillStyle = '#404040'; ctx.fillRect(bx, by + bs - 2 * s, bs, s); ctx.fillRect(bx + bs - s, by, s, bs - s);
  ctx.fillStyle = '#000'; ctx.font = 'bold ' + Math.round(10 * s) + 'px Tahoma, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('×', bx + bs / 2, by + bs / 2);
  ctx.textAlign = 'left';
  // 图标
  const iy = y + tb + 12 * s, ix = x + 12 * s, ir = 14 * s;
  if (kind === 'error') {
    ctx.fillStyle = '#e02020'; ctx.beginPath(); ctx.arc(ix + ir, iy + ir, ir, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3 * s;
    ctx.beginPath(); ctx.moveTo(ix + ir * 0.55, iy + ir * 0.55); ctx.lineTo(ix + ir * 1.45, iy + ir * 1.45);
    ctx.moveTo(ix + ir * 1.45, iy + ir * 0.55); ctx.lineTo(ix + ir * 0.55, iy + ir * 1.45); ctx.stroke();
  } else {
    ctx.fillStyle = '#f8e000'; ctx.beginPath(); ctx.moveTo(ix + ir, iy); ctx.lineTo(ix + ir * 2, iy + ir * 1.8); ctx.lineTo(ix, iy + ir * 1.8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#000'; ctx.font = 'bold ' + Math.round(15 * s) + 'px Tahoma, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('!', ix + ir, iy + ir * 1.45); ctx.textAlign = 'left';
  }
  ctx.fillStyle = '#000'; ctx.font = Math.round(12 * s) + 'px Tahoma, "MS Sans Serif", sans-serif'; ctx.textBaseline = 'top';
  String(body).split('\n').forEach((line, i) => ctx.fillText(line, ix + ir * 2 + 8 * s, iy + i * 15 * s));
  // 正文下方的凹陷分隔线与右侧滚动条，像真的窗口
  const sepY = y + h - 42 * s;
  ctx.fillStyle = '#808080'; ctx.fillRect(x + 8 * s, sepY, w - 16 * s, s);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(x + 8 * s, sepY + s, w - 16 * s, s);
  const sbx = x + w - 16 * s, sby = y + tb + 8 * s, sbh = h - tb - 58 * s;
  ctx.fillStyle = '#d8d8d8'; ctx.fillRect(sbx, sby, 12 * s, sbh);
  ctx.fillStyle = '#a0a0a0'; ctx.fillRect(sbx, sby, 12 * s, 10 * s); ctx.fillRect(sbx, sby + sbh - 10 * s, 12 * s, 10 * s);
  ctx.fillStyle = '#b8b8b8'; ctx.fillRect(sbx + 2 * s, sby + 12 * s, 8 * s, Math.min(sbh * 0.45, 40 * s));
  ctx.fillStyle = '#606060'; ctx.font = Math.round(8 * s) + 'px Tahoma, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('▲', sbx + 6 * s, sby + s); ctx.fillText('▼', sbx + 6 * s, sby + sbh - 9 * s);
  ctx.textAlign = 'left';
  // 确定 / 取消按钮
  const bw = 70 * s, bh = 20 * s, bxx = x + w - bw * 2 - 16 * s, byy = y + h - bh - 9 * s;
  ctx.fillStyle = '#c0c0c0'; ctx.fillRect(bxx, byy, bw, bh);
  ctx.fillStyle = '#fff'; ctx.fillRect(bxx, byy, bw, 2 * s); ctx.fillRect(bxx, byy, 2 * s, bh);
  ctx.fillStyle = '#404040'; ctx.fillRect(bxx, byy + bh - 2 * s, bw, 2 * s); ctx.fillRect(bxx + bw - 2 * s, byy, 2 * s, bh);
  ctx.fillStyle = '#000'; ctx.font = Math.round(11 * s) + 'px Tahoma, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('确定', bxx + bw / 2, byy + bh / 2);
  const cxx = bxx + bw + 6 * s;
  ctx.fillStyle = '#c0c0c0'; ctx.fillRect(cxx, byy, bw, bh);
  ctx.fillStyle = '#fff'; ctx.fillRect(cxx, byy, bw, 2 * s); ctx.fillRect(cxx, byy, 2 * s, bh);
  ctx.fillStyle = '#404040'; ctx.fillRect(cxx, byy + bh - 2 * s, bw, 2 * s); ctx.fillRect(cxx + bw - 2 * s, byy, 2 * s, bh);
  ctx.fillStyle = '#000'; ctx.fillText('取消', cxx + bw / 2, byy + bh / 2);
  ctx.restore();
}

function tilePattern(ctx, w, h, kind) {
  if (kind === 'none') return;
  const t = 24, [c, g] = blank(t, t);
  if (kind === 'hearts') { g.fillStyle = '#1b1bd6'; g.fillRect(0, 0, t, t); g.fillStyle = '#ff2b4a'; g.font = Math.round(t * 0.6) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('♥', t / 2, t / 2 + 1); }
  else if (kind === 'stars') { g.fillStyle = '#080830'; g.fillRect(0, 0, t, t); g.fillStyle = '#cfe0ff'; g.font = Math.round(t * 0.5) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('✦', t / 2, t / 2); }
  else { g.fillStyle = '#b8b8b8'; g.fillRect(0, 0, t, t); g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, t / 2, t / 2); g.fillRect(t / 2, t / 2, t / 2, t / 2); }
  ctx.fillStyle = ctx.createPattern(c, 'repeat'); ctx.fillRect(0, 0, w, h);
}

function runOldweb(px, p, rng) {
  const { w, h } = px, d = px.data;
  const f = 0.4 + p.quality * 0.6;
  let cur;
  { // 低分辨率取样再放大：像 1998 年的 256 色网页图
    const sw = Math.max(1, Math.round(w * f)), sh = Math.max(1, Math.round(h * f));
    const [sc, sg] = blank(sw, sh);
    sg.putImageData(new ImageData(new Uint8ClampedArray(d), w, h), 0, 0);
    const [, bg] = blank(w, h);
    bg.imageSmoothingEnabled = true; bg.imageSmoothingQuality = 'high';
    bg.drawImage(sc, 0, 0, w, h);
    cur = bg.getImageData(0, 0, w, h).data;
  }
  if (p.artifacts > 0) { // 块均值回混，JPEG 低码率
    const src = new Uint8ClampedArray(cur), blk = Math.max(6, Math.round(Math.min(w, h) / 90));
    for (let by = 0; by < h; by += blk) for (let bx = 0; bx < w; bx += blk) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = by; y < Math.min(h, by + blk); y++) for (let x = bx; x < Math.min(w, bx + blk); x++) { const j = (y * w + x) * 4; r += src[j]; g += src[j + 1]; b += src[j + 2]; n++; }
      r /= n; g /= n; b /= n;
      for (let y = by; y < Math.min(h, by + blk); y++) for (let x = bx; x < Math.min(w, bx + blk); x++) {
        const j = (y * w + x) * 4;
        cur[j] = src[j] + (r - src[j]) * p.artifacts * 0.85;
        cur[j + 1] = src[j + 1] + (g - src[j + 1]) * p.artifacts * 0.85;
        cur[j + 2] = src[j + 2] + (b - src[j + 2]) * p.artifacts * 0.85;
      }
    }
  }
  if (p.palette === 'websafe') { // 216 网页安全色 + 抖动
    if (p.dither === 'none') {
      for (let i = 0; i < cur.length; i += 4) if (cur[i + 3]) { const c = WEBSAFE[nearestIdx(WEBSAFE, cur[i], cur[i + 1], cur[i + 2])]; cur[i] = c[0]; cur[i + 1] = c[1]; cur[i + 2] = c[2]; }
    } else if (p.dither === 'bayer') {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const j = (y * w + x) * 4; if (!cur[j + 3]) continue;
        const t = ((BAYER[y & 3][x & 3] + 0.5) / 16 - 0.5) * 80;
        const c = WEBSAFE[nearestIdx(WEBSAFE, cur[j] + t, cur[j + 1] + t, cur[j + 2] + t)];
        cur[j] = c[0]; cur[j + 1] = c[1]; cur[j + 2] = c[2];
      }
    } else {
      const buf = new Float32Array(cur);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const j = (y * w + x) * 4; if (!cur[j + 3]) continue;
        const c = WEBSAFE[nearestIdx(WEBSAFE, buf[j], buf[j + 1], buf[j + 2])], er = buf[j] - c[0], eg = buf[j + 1] - c[1], eb = buf[j + 2] - c[2];
        cur[j] = c[0]; cur[j + 1] = c[1]; cur[j + 2] = c[2];
        const push = (xx, yy, k) => { if (xx < 0 || yy < 0 || xx >= w || yy >= h) return; const o = (yy * w + xx) * 4; buf[o] += er * k; buf[o + 1] += eg * k; buf[o + 2] += eb * k; };
        push(x + 1, y, 7 / 16); push(x - 1, y + 1, 3 / 16); push(x, y + 1, 5 / 16); push(x + 1, y + 1, 1 / 16);
      }
    }
  }
  if (p.interlace) for (let y = 0; y < h; y++) if (y % 2) for (let x = 0; x < w; x++) { const j = (y * w + x) * 4; cur[j] *= 0.9; cur[j + 1] *= 0.9; cur[j + 2] *= 0.9; }
  grain(cur, w, h, p.grain, rng);
  const img = composed(px, cur, (ctx) => {
    if (p.tile !== 'none') tilePattern(ctx, w, h, p.tile);
    if (p.marquee) { // 跑马灯条
      const bh = Math.max(22, h * 0.045);
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, bh);
      ctx.strokeStyle = '#303030'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, w - 2, bh - 2);
      ctx.fillStyle = '#ffe000'; ctx.font = 'bold ' + Math.round(bh * 0.55) + 'px "Courier New", monospace'; ctx.textBaseline = 'middle';
      const text = '★ Welcome to my homepage!!! ★  Best viewed in Netscape Navigator 4.0  ★  Sign my guestbook  ★';
      const tw = ctx.measureText(text).width;
      for (let x = -((p.seed * 37) % (tw + 80)); x < w; x += tw + 80) ctx.fillText(text, x, bh / 2 + 1);
      ctx.fillStyle = '#000'; ctx.fillRect(0, h - bh, w, bh);
      ctx.strokeStyle = '#303030'; ctx.strokeRect(1, h - bh + 1, w - 2, bh - 2);
      const stripe = Math.max(10, bh * 0.5);
      for (let x = 0; x < w; x += stripe * 2) { ctx.fillStyle = '#ffd800'; ctx.fillRect(x, h - bh + 3, stripe, bh - 6); ctx.fillStyle = '#000'; ctx.fillRect(x + stripe, h - bh + 3, stripe, bh - 6); }
      ctx.fillStyle = '#fff'; ctx.font = 'bold ' + Math.round(bh * 0.45) + 'px Tahoma, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('UNDER CONSTRUCTION', w / 2, h - bh / 2 + 1); ctx.textAlign = 'left';
    }
    const s = Math.min(w, h);
    const dialogs = [
      ['错误', '该程序执行了非法操作，\n即将被关闭。\n\n如有疑问，请与程序供应商联系。', 'error'],
      ['我的主页', '欢迎光临我的个人主页！\n这里有我的照片和日记。\n\n最后更新：1998/09/12', 'info'],
      ['提示', '你确定要离开这个页面吗？', 'info'],
      ['访客留言本', '感谢你的访问，\n请签下你的名字。', 'info'],
    ];
    const count = Math.min(4, Math.round(p.windows));
    const cols = [[0.04, 0.06], [0.55, 0.14], [0.08, 0.62], [0.5, 0.7]];
    for (let i = 0; i < count; i++) {
      const dw = w * (0.4 + rng() * 0.14), dh = h * (0.15 + rng() * 0.06);
      const x = clamp(w * cols[i][0] + (rng() - 0.5) * w * 0.08, 0, w - dw), y = clamp(h * cols[i][1] + (rng() - 0.5) * h * 0.05, 0, h - dh - s * 0.05);
      drawWin(ctx, x, y, dw, dh, dialogs[i][0], dialogs[i][1], dialogs[i][2]);
    }
  }, null);
  return img.data;
}

// ---------- 装置清单 ----------
export const STYLES = [
  {
    id: 'y2k', name: '千禧年未来主义', en: 'Y2K CHROME', swatch: ['#2a3f70', '#c7d6ef', '#ffffff', '#ff71ce'],
    desc: '铬银机身、全息衍射、Aqua 玻璃高光——2000 年产品渲染里的未来。',
    params: [
      choice('palette', '铬面', [['chrome', '冷铬'], ['aqua', '水蓝'], ['lilac', '淡紫'], ['lime', '荧光绿']], 'chrome'),
      range('holo', '全息衍射', 0, 1, 0.01, 0.45),
      range('gloss', '玻璃高光', 0, 1, 0.01, 0.35),
      range('flare', '镜头光斑', 0, 1, 0.01, 0.5),
      range('bands', '铬银色阶', 0, 8, 1, 5),
      choice('scene', '场景', [['none', '透明'], ['violet', '紫底'], ['grid', '紫底 + 网格']], 'none'),
      SEED,
    ], run: runY2k,
  },
  {
    id: 'metal', name: '金属之心', en: 'METAL HEART', swatch: ['#000604', '#3d7d6c', '#d8fff2'],
    desc: '液体金属、深绿光刃、镜头耀斑——1990 年代末的机械未来。',
    params: [
      choice('tint', '金属色', [['green', '幽绿'], ['cyan', '冷青'], ['violet', '暗紫']], 'green'),
      range('liquid', '液体扭动', 0, 1, 0.01, 0.18),
      range('ridge', '棱线强度', 0, 2, 0.01, 1.1),
      range('contrast', '对比', 0.6, 2.2, 0.01, 1.5),
      range('rays', '光刃', 0, 1, 0.01, 0.6),
      range('flare', '耀斑', 0, 1, 0.01, 0.5),
      range('vignette', '暗角', 0, 1, 0.01, 0.55),
      choice('scene', '场景', [['none', '透明'], ['void', '深空'], ['teal', '绿雾']], 'none'),
      SEED,
    ], run: runMetal,
  },
  {
    id: 'lowpoly', name: '低多边形', en: 'LOW POLY / PS1', swatch: ['#f4610a', '#ffd08a', '#7a3a12'],
    desc: '像 PS1 渲染：面片朝光、塑料高光、边缘冷光，再压一层抖动。',
    params: [
      range('facets', '面片数量', 80, 2400, 20, 520),
      range('light', '光照', 0, 2, 0.01, 1),
      choice('material', '材质', [['plastic', '塑料'], ['clay', '黏土'], ['mono', '单色'], ['flat', '平涂']], 'plastic'),
      range('rim', '轮廓光', 0, 1, 0.01, 0.55),
      range('dither', 'PS1 抖动', 0, 1, 0.01, 0.55),
      choice('res', '内部分辨率', [[0, '原生'], [240, '240P'], [180, '180P'], [120, '120P']], 240),
      range('edge', '边缘跟随', 0, 1, 0.01, 0.5),
      range('jitter', '顶点抖动', 0, 1, 0.01, 0.3),
      toggle('wire', '面片描线', false),
      choice('scene', '场景', [['none', '透明'], ['orange', '橙底'], ['blue', '蓝底'], ['paper', '纸白']], 'none'),
      SEED,
    ], run: runLowpoly,
  },
  {
    id: 'lowpolygen', name: '低多边形 · 生成器', en: 'LOW POLY GEN', swatch: ['#efe9df', '#7c5a44', '#2b2b2b'],
    desc: '沿边缘取锚点、按最小间距撒点、再逐片取均值——经典 Low Poly 生成器的做法。',
    params: [
      range('points', '点数目标', 600, 9000, 100, 2600),
      range('blur', '高斯去噪', 0, 12, 1, 3),
      range('edgeThr', '边缘阈值', 0.02, 0.6, 0.01, 0.12),
      range('minDist', '最小间距', 4, 40, 1, 10),
      range('sparse', '稀疏系数', 1, 5, 0.1, 2.2),
      range('interval', '扫描间隔', 2, 16, 1, 6),
      choice('colorMode', '着色', [['region', '区域均值'], ['vertex', '顶点 + 质心']], 'region'),
      choice('scene', '场景', [['none', '透明'], ['paper', '纸白'], ['dark', '墨黑']], 'none'),
      SEED,
    ], run: runLowpolyGen,
  },
  {
    id: 'vaporwave', name: '蒸汽波', en: 'VAPORWAVE', swatch: ['#150030', '#ff5ec4', '#7ef0ff'],
    desc: '落日渐变、条纹太阳、透视网格、VHS 扫描线。',
    params: [
      choice('scene', '场景', [['sun', '落日'], ['grid', '网格'], ['both', '落日 + 网格'], ['none', '透明']], 'both'),
      range('sun', '太阳大小', 0, 1.4, 0.01, 1),
      range('grid', '网格', 0, 1, 0.01, 0.8),
      range('duotone', '粉青双色', 0, 1, 0.01, 0.85),
      range('chroma', '色散', 0, 14, 1, 4),
      range('bloom', '柔光', 0, 2, 0.01, 0.9),
      range('scan', '扫描线', 0, 1, 0.01, 0.5),
      range('grain', '颗粒', 0, 1, 0.01, 0.3),
      SEED,
    ], run: runVaporwave,
  },
  {
    id: 'pixel', name: '像素艺术', en: 'PIXEL ART', swatch: ['#0f380f', '#8bac0f', '#ff004d', '#ffec27'],
    desc: '有限调色板 + 抖动 + 硬描边，90 年代游戏角色图的路子。',
    params: [
      range('block', '像素大小', 2, 28, 1, 9),
      choice('palette', '调色板', [['auto', '彩色 · 自适配'], ['green', '绿单色'], ['amber', '琥珀'], ['gameboy', 'Game Boy'], ['pico8', 'PICO-8'], ['nes', 'NES'], ['c64', 'C64'], ['cga', 'CGA'], ['mono', '黑白']], 'auto'),
      { ...range('colors', '自适配色数', 2, 32, 1, 16), show: p => p.palette === 'auto' },
      choice('dither', '抖动', [['bayer', 'Bayer 有序'], ['floyd', 'Floyd–Steinberg'], ['atkinson', 'Atkinson'], ['none', '无']], 'bayer'),
      range('contrast', '对比', 0.8, 2, 0.01, 1.35),
      range('saturate', '饱和', 0, 2, 0.01, 1.25),
      { ...range('spread', '抖动幅度', 20, 140, 1, 80), show: p => p.dither === 'bayer' },
      toggle('outline', '深色描边', true),
      toggle('hard', '硬边轮廓', true),
      SEED,
    ], run: runPixel,
  },
  {
    id: 'glitch', name: '故障艺术', en: 'GLITCH / DATAMOSH', swatch: ['#08040a', '#ff3c46', '#3cf0ff'],
    desc: '像素排序拉出下坠色带，数据拖影、通道错位、色块撕裂。',
    params: [
      range('sort', '像素排序', 0, 1, 0.01, 0.55),
      choice('sortDir', '排序方向', [['vertical', '纵向下坠'], ['horizontal', '横向拉伸']], 'vertical'),
      range('threshold', '排序起点', 0, 0.9, 0.01, 0.45),
      range('sortEnd', '排序终点', 0.3, 1, 0.01, 0.92),
      toggle('sortReverse', '反向排序', false),
      range('smear', '数据拖影', 0, 1, 0.01, 0.35),
      range('split', '通道错位', 0, 24, 1, 8),
      range('slices', '切片', 0, 40, 1, 14),
      range('sliceShift', '切片位移', 0, 120, 1, 40),
      range('blocks', '色块', 0, 60, 1, 16),
      range('block', '色块尺寸', 4, 60, 1, 18),
      range('posterize', '色阶压扁', 0, 1, 0.01, 0.5),
      choice('duotone', '双色调', [['none', '无'], ['red', '红黑'], ['cyan', '青黑']], 'none'),
      range('scan', '扫描线', 0, 1, 0.01, 0.35),
      range('grain', '噪点', 0, 1, 0.01, 0.4),
      range('power', '总强度', 0.1, 1, 0.01, 0.6),
      SEED,
    ], run: runGlitch,
  },
  {
    id: 'frutiger', name: '弗鲁提格美学', en: 'FRUTIGER AERO', swatch: ['#39a8e0', '#7fd9c8', '#ffffff', '#ffd166'],
    desc: '气泡、水珠、玻璃薄膜、饱和天光——2004 到 2013 年的乐观科技。',
    params: [
      choice('scene', '场景', [['grass', '天空 + 草坡'], ['sky', '天空'], ['none', '透明']], 'grass'),
      range('bubbles', '气泡', 0, 80, 1, 26),
      range('droplets', '水珠', 0, 80, 1, 18),
      range('gloss', '玻璃薄膜', 0, 1, 0.01, 0.55),
      range('tint', '水色', 0, 1, 0.01, 0.6),
      range('saturate', '饱和', 0, 2, 0.01, 1.35),
      range('bloom', '泛光', 0, 2, 0.01, 0.8),
      SEED,
    ], run: runFrutiger,
  },
  {
    id: 'oldweb', name: '早期互联网', en: 'WEB 1.0', swatch: ['#1b1bd6', '#c0c0c0', '#000080', '#ffe000'],
    desc: '98 弹窗、地砖背景、跑马灯、施工中——个人主页时代的拼贴。',
    params: [
      range('windows', '弹窗数量', 0, 4, 1, 3),
      choice('tile', '地砖', [['hearts', '红心蓝底'], ['stars', '星夜'], ['checker', '灰格'], ['none', '无']], 'hearts'),
      toggle('marquee', '跑马灯与施工条', true),
      range('quality', '画质', 0, 1, 0.01, 0.35),
      range('artifacts', '压缩块', 0, 1, 0.01, 0.6),
      choice('palette', '色彩', [['websafe', '216 网页安全色'], ['true', '真彩']], 'websafe'),
      choice('dither', '抖动', [['floyd', 'Floyd–Steinberg'], ['bayer', 'Bayer'], ['none', '无']], 'floyd'),
      toggle('interlace', '隔行扫描', true),
      range('grain', '噪点', 0, 1, 0.01, 0.3),
      SEED,
    ], run: runOldweb,
  },
];

export function defaults(style) {
  const p = {};
  for (const param of style.params) p[param.key] = param.def;
  p.tintA = '#ff5ec4'; p.tintB = '#7ef0ff'; p.tintMix = 0;
  return p;
}

// 统一调色：按亮度把结果映射到「主色 → 辅色」，强度为 0 时原样返回。
export function applyStyle(style, image, params) {
  const px = { w: image.width, h: image.height, data: image.data };
  const rng = makeRng(params.seed ?? 1);
  const clean = { ...params };
  delete clean.seed;
  const data = new Uint8ClampedArray(style.run(px, { ...clean, seed: params.seed ?? 1 }, rng));
  const mix = params.tintMix ?? 0;
  if (mix > 0) {
    const A = hex(params.tintA || '#ff5ec4'), B = hex(params.tintB || '#7ef0ff');
    const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      const l = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
      const t = clamp01(l);
      const x = t < 0.5 ? t * 2 : (t - 0.5) * 2, from = t < 0.5 ? A : mid, to = t < 0.5 ? mid : B;
      for (let c = 0; c < 3; c++) data[i + c] += (from[c] + (to[c] - from[c]) * x - data[i + c]) * mix;
    }
  }
  return new ImageData(data, image.width, image.height);
}
