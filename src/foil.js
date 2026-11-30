// 镭射箔：光就是油墨。整页共用一盏灯和一个 WebGL2 上下文，逐个元素绘制后复制到各自的 canvas；
// 不支持 WebGL2 时退到 CSS 平替，颜色仍由同一盏灯按同一套光栅方程算出。
// 做法参考 yophon/1001-pages 的 holo 页：灯离屏 300px，4 秒没动自行绕圈，按压只弯法线最多 14°。
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const Lamp = window.__lamp = { x: innerWidth * 0.72, y: innerHeight * 0.22, D: 300, px: 0, py: 0, at: -1e9 };
addEventListener('pointermove', e => { Lamp.px = e.clientX; Lamp.py = e.clientY; Lamp.at = performance.now(); }, { passive: true });
document.addEventListener('pointerout', e => { if (!e.relatedTarget && e.pointerType === 'mouse') Lamp.at = -1e9; });

const draws = [];
let dirty = true; // 视图切换、元素尺寸变化后要求至少重绘一帧
export const foilDirty = () => { dirty = true; };
const aces = x => Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));

// 波长（纳米）→ sRGB 的近似；纯光谱色落在色域外时向同亮度灰收一点，颜色不会断开。
function wavelength(lam) {
  let r = 0, g = 0, b = 0;
  if (lam < 380 || lam > 760) return [0, 0, 0];
  if (lam < 440) { r = (440 - lam) / 60; b = 1; }
  else if (lam < 490) { g = (lam - 440) / 50; b = 1; }
  else if (lam < 510) { g = 1; b = (510 - lam) / 20; }
  else if (lam < 580) { r = (lam - 510) / 70; g = 1; }
  else if (lam < 645) { r = 1; g = (645 - lam) / 65; }
  else r = 1;
  const f = lam < 420 ? 0.3 + 0.7 * (lam - 380) / 40 : lam > 645 ? 0.3 + 0.7 * (760 - lam) / 115 : 1;
  const c = [r * f, g * f, b * f], Y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return c.map(v => Math.max(0, (Y + (v - Y) * 0.66) * 0.8));
}
// λ = d × |dot(h,k)| / m；一、二、三级按 1、0.5、0.3 加权。
function grating(s) {
  const u = Math.abs(s) * 1500, a = wavelength(u), b = wavelength(u / 2), c = wavelength(u / 3), out = [0, 0, 0];
  for (let i = 0; i < 3; i++) out[i] = aces((a[i] + 0.5 * b[i] + 0.3 * c[i]) * 1.6);
  return out;
}

const GLSL = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uSize, uOrigin;
uniform vec3 uLight;
uniform float uDpr, uLite, uSeed;
uniform mat3 uRot;
float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + 1.), f.x), f.y); }
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
vec3 spec(float lam) {
  if (lam < 380. || lam > 760.) return vec3(0.);
  vec3 c = lam < 440. ? vec3((440. - lam) / 60., 0., 1.) : lam < 490. ? vec3(0., (lam - 440.) / 50., 1.) : lam < 510. ? vec3(0., 1., (510. - lam) / 20.)
          : lam < 580. ? vec3((lam - 510.) / 70., 1., 0.) : lam < 645. ? vec3(1., (645. - lam) / 65., 0.) : vec3(1., 0., 0.);
  c *= lam < 420. ? .3 + .7 * (lam - 380.) / 40. : lam > 645. ? .3 + .7 * (760. - lam) / 115. : 1.;
  float Y = dot(c, vec3(.2126, .7152, .0722));
  return max(vec3(0.), (Y + (c - Y) * .66) * .8);
}
vec3 grating(vec2 h, vec2 k, float d, float sig) { float u = abs(dot(h, k)) * d, w = dot(h, vec2(-k.y, k.x)) / sig; return (spec(u) + .5 * spec(u * .5) + .3 * spec(u / 3.)) * exp(-w * w); }
vec3 chain(float t, vec3 a, vec3 b, vec3 c, vec3 d, vec3 e) { vec3 x = t < .28 ? mix(a, b, t / .28) : t < .52 ? mix(b, c, (t - .28) / .24) : t < .76 ? mix(c, d, (t - .52) / .24) : mix(d, e, (t - .76) / .24); return x; }
void main() {
  vec2 q = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr; // 元素内的位置，CSS 像素，y 朝下
  vec2 P = uOrigin + q;
  vec3 N = uRot * vec3(0., 0., 1.), T = uRot * vec3(1., 0., 0.), B = uRot * vec3(0., 1., 0.);
  vec3 V = normalize(vec3(0., -.26, 1.)); // 人从稍高的地方往下看
  vec3 Lm = normalize(vec3(uLight.xy - P, uLight.z));
  vec3 Hs = Lm + V;
  vec2 h = vec2(dot(Hs, T), dot(Hs, B));
  vec2 k = vec2(cos(.44), sin(.44));
  float d = 1500. + 240. * (vn(q / 120. + uSeed) - .5);
  vec3 hc = grating(h, k, d, .38);
  vec3 base = uLite > .5
    ? chain(q.y / uSize.y, vec3(.705, .702, .749), vec3(.914, .910, .941), vec3(.741, .737, .784), vec3(.925, .922, .949), vec3(.714, .710, .757))
    : chain(q.y / uSize.y, vec3(.310, .306, .349), vec3(.639, .635, .686), vec3(.369, .365, .408), vec3(.678, .675, .725), vec3(.341, .337, .380));
  base *= 1. + (vn(vec2(q.x * .012, q.y * .55)) - .5) * .14; // 顺着一个方向拉过丝的银
  vec3 hl = vec3(1., .97, .93) * (exp(-dot(h, h) / .0025) * 2.4 + exp(-dot(h, h) / .05) * .3);
  vec3 col;
  if (uLite > .5) col = mix(base, 1. - 2. * (1. - base) * (1. - clamp(hc * .9 + hl * .35, 0., 1.)), .8); // 亮箔用 overlay，保住油墨字的对比
  else col = 1. - (1. - base) * (1. - clamp(hc * 1.25 + hl * .5, 0., 1.)); // 暗箔用 screen
  o = vec4(aces(col), 1.);
}`.trim() + '\n';

function rotation([rx, ry]) {
  // 按压：绕 X、Y 各弯一点（度），只改法线，不动版面
  const a = rx * Math.PI / 180, b = ry * Math.PI / 180;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  // column-major: T, B, N
  return new Float32Array([cb, 0, sb, sa * sb, ca, -sa * cb, -ca * sb, sa, ca * cb]);
}

// 按下、勾选、拖动时膜面弯一下，松手弹回；刚度 320，阻尼比 0.32，减少动态时临界阻尼。
function bindTilt(el) {
  const S = { tx: 0, ty: 0, rx: 0, ry: 0, vx: 0, vy: 0 };
  let raf = 0, last = 0;
  const K = 320, C = 2 * (REDUCED ? 1 : 0.32) * Math.sqrt(K);
  const run = now => {
    const dt = Math.max(0, Math.min(now - last, 50)) / 1000;
    last = now;
    for (let n = Math.ceil(dt / 0.004), h = dt / n, i = 0; i < n; i++) {
      S.vx += (K * (S.tx - S.rx) - C * S.vx) * h; S.rx += S.vx * h;
      S.vy += (K * (S.ty - S.ry) - C * S.vy) * h; S.ry += S.vy * h;
    }
    const idle = !S.tx && !S.ty && Math.abs(S.rx) + Math.abs(S.ry) < 0.02 && Math.abs(S.vx) + Math.abs(S.vy) < 0.2;
    el._tilt = idle ? null : [S.rx, S.ry];
    raf = idle ? 0 : requestAnimationFrame(run);
  };
  const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(run); } };
  el.addEventListener('pointerdown', e => {
    const r = el.getBoundingClientRect();
    S.ty = ((e.clientX - r.left) / r.width - 0.5) * 2 * 14;
    S.tx = -((e.clientY - r.top) / r.height - 0.5) * 2 * 14;
    kick();
  });
  const release = () => { if (S.tx || S.ty) { S.tx = S.ty = 0; kick(); } };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
}

function hexes(list) { return list.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)); }
const LIGHT = hexes(['#b4b3bf', '#e9e8f0', '#bdbcc8', '#ecebf2', '#b6b5c1']), DARK = hexes(['#4f4e59', '#a3a2af', '#5e5d68', '#adacb9', '#575661']);
const chain = (t, s) => { const i = t < .28 ? 0 : t < .52 ? 1 : t < .76 ? 2 : 3, f = [0, .28, .52, .76, 1], k = (t - f[i]) / (f[i + 1] - f[i]); return s[i].map((v, c) => v + (s[i + 1][c] - v) * k); };
const rgb = c => `rgb(${c.map(v => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055))).join(' ')})`;

// CSS 平替：同一个灯位、同一个光栅方程，只是把结果写进两枚颜色变量。
function cssFoil(el) {
  const lite = el.dataset.foil !== 'dark', r = el.getBoundingClientRect();
  if (!r.width) return;
  const px = Lamp.x - (r.left + r.width / 2), py = Lamp.y - (r.top + r.height / 2), t = Math.min(1, Math.hypot(px, py) / 900);
  const s = (px * Math.cos(0.44) + py * Math.sin(0.44)) / (Math.hypot(px, py, Lamp.D)) * (1 - t * 0.55);
  const c = grating(s), base = chain(0.5, lite ? LIGHT : DARK).map(v => v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  el.style.setProperty('--foil-a', rgb(c));
  el.style.setProperty('--foil-b', rgb(base));
  el.style.setProperty('--foil-mix', lite ? 'overlay' : 'screen');
  el.style.setProperty('--foil-k', String(0.35 + 0.65 * Math.max(c[0], c[1], c[2])));
}

export function initFoil() {
  const items = [...document.querySelectorAll('[data-foil]')];
  if (!items.length) return null;
  const probe = document.createElement('canvas');
  let gl = null, U = {}, cv = null;
  // 保留绘制缓冲：每一帧要 drawImage 复制到各元素的 canvas，复制前不能被合成器清空。
  try { gl = probe.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: true }); } catch { gl = null; }
  if (gl) {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : (console.error(gl.getShaderInfoLog(s)), null); };
    const vs = sh(gl.VERTEX_SHADER, '#version 300 es\nin vec2 a;\nvoid main() { gl_Position = vec4(a, 0., 1.); }'), fs = sh(gl.FRAGMENT_SHADER, GLSL);
    if (!vs || !fs) gl = null;
    else {
      const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog); gl.useProgram(prog);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      for (const n of ['uSize', 'uOrigin', 'uLight', 'uDpr', 'uLite', 'uSeed', 'uRot']) U[n] = gl.getUniformLocation(prog, n);
      cv = probe; // 这个探针 canvas 就是整页唯一的 GL 画布
    }
  }
  if (!gl) document.documentElement.dataset.foil = 'css';

  const els = items.map((el, i) => {
    let ctx = null;
    if (gl) {
      const c = document.createElement('canvas');
      c.className = 'foil-layer'; c.setAttribute('aria-hidden', 'true');
      el.prepend(c); ctx = c.getContext('2d');
    }
    return { el, ctx, seed: i * 1.7 + 0.4, lite: el.dataset.foil !== 'dark' };
  });
  for (const el of document.querySelectorAll('[data-tilt]')) bindTilt(el);

  let lastX = -1, lastY = -1;
  let lampEl = null;
  draws.push(() => {
    const moved = Math.abs(Lamp.x - lastX) + Math.abs(Lamp.y - lastY) > 0.05;
    const tilting = els.some(it => it.el._tilt);
    if (!moved && !tilting && !dirty && lastX >= 0) return;
    dirty = false;
    lastX = Lamp.x; lastY = Lamp.y;
    if (!lampEl) { lampEl = document.createElement('div'); lampEl.className = 'lamp'; document.body.append(lampEl); }
    lampEl.style.setProperty('--lx', Lamp.x + 'px'); lampEl.style.setProperty('--ly', Lamp.y + 'px');
    const dpr = Math.min(2, devicePixelRatio || 1);
    for (const it of els) {
      const r = it.el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (!gl) { cssFoil(it.el); continue; }
      const W = Math.round(r.width), H = Math.round(r.height);
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      if (it.el.firstChild !== it.ctx.canvas) it.el.prepend(it.ctx.canvas); // 内容变化后把箔层放回最底层
      gl.viewport(0, 0, cv.width, cv.height);
      gl.uniform2f(U.uSize, W, H); gl.uniform2f(U.uOrigin, r.left, r.top); gl.uniform3f(U.uLight, Lamp.x, Lamp.y, Lamp.D);
      gl.uniform1f(U.uDpr, dpr); gl.uniform1f(U.uLite, it.lite ? 1 : 0); gl.uniform1f(U.uSeed, it.seed);
      gl.uniformMatrix3fv(U.uRot, false, rotation(it.el._tilt || [0, 0]));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const c = it.ctx.canvas;
      if (c.width !== W * dpr || c.height !== H * dpr) { c.width = W * dpr; c.height = H * dpr; }
      it.ctx.drawImage(cv, 0, 0, c.width, c.height, 0, 0, c.width, c.height);
    }
  });
  return gl ? 'webgl' : 'css';
}

// 灯：指针就是一盏离屏 D 像素高的小灯；4 秒没动或指针离开就自行绕圈，减少动态时固定不动。
let lastT = performance.now();
requestAnimationFrame(function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.max(0, Math.min(now - lastT, 50)) / 1000;
  lastT = now;
  const live = now - Lamp.at < 4000;
  let tx, ty;
  if (live) { tx = Lamp.px; ty = Lamp.py; }
  else if (REDUCED) { tx = innerWidth * 0.72; ty = innerHeight * 0.22; }
  else { const t = now / 1000; tx = innerWidth * (0.5 + 0.42 * Math.sin(t * 0.21)); ty = innerHeight * (0.4 + 0.32 * Math.sin(t * 0.33 + 1.2)); }
  const a = 1 - Math.exp(-dt * (live ? 16 : 2.5));
  Lamp.x += (tx - Lamp.x) * a;
  Lamp.y += (ty - Lamp.y) * a;
  for (const d of draws) d();
});
