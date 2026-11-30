// 造物装置：拍摄 → 抠图 → 艺术装置 → 底板 → 排版 → 出图
import { PIXEL_STYLE, PIXEL_PRESETS, defaults, applyPixel, applyPreset } from './pixel.js';
import { uid } from './uid.js';
import { TEXTURES, renderTexture } from './textures.js';
import { createMask, paintLine, shiftEdge, featherMask, compose, trimTransparent, fitImage } from './cutout.js';
import { autoCutout } from './segment.js';
import { mountPoemDevice } from './poem.js';
import { createBench } from './bench.js';
import { listProjects, saveProject, deleteProject } from './store.js';
import { initFoil, foilDirty } from './foil.js';

const $ = id => document.getElementById(id);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const ORDER = ['capture', 'cutout', 'art', 'bench', 'type', 'export'];
// 真正能判断字体在不在：用同一段字分别按目标字体与三个兜底字体量宽度，宽度全等就说明没装上。
function fontAvailable(family) {
  const ctx = document.createElement('canvas').getContext('2d');
  const text = '字体测试 AgQ 0123 汉字';
  const measure = f => { ctx.font = '72px ' + f; return ctx.measureText(text).width; };
  const base = ['monospace', 'serif', 'sans-serif'].map(measure);
  const w = measure(family);
  // 苹方/宋体本身就是系统默认的 sans/serif，会和其中一种同宽；至少与两种不同才算真的有这个字体。
  return base.filter(b => Math.abs(b - w) > 0.5).length >= 2;
}
const BUNDLED_FONTS = [['"Smiley Sans"', '得意黑'], ['"ZCOOL KuaiLe"', '站酷快乐体'], ['"Ma Shan Zheng"', '马善政毛笔']];
const SYSTEM_FONTS = [
  ['"Kaiti SC","STKaiti","KaiTi",serif', '楷体'], ['"Songti SC","STSong","SimSun",serif', '宋体'],
  ['"PingFang SC","Hiragino Sans GB",sans-serif', '苹方黑体'], ['"Yuanti SC","STYuanti",sans-serif', '圆体'], ['"Libian SC","STLibian",serif', '隶变'],
  ['"Baoli SC","STBaoli",serif', '报隶'], ['"Xingkai SC","STXingkai",serif', '行楷'], ['"Hiragino Mincho ProN","Yu Mincho",serif', '明朝体'],
  ['"Helvetica Neue",Impact,sans-serif', 'Impact'], ['"Arial Black",sans-serif', 'Arial Black'], ['Georgia,"Times New Roman",serif', 'Georgia'],
  ['"Courier New",monospace', '等宽打字机'], ['"Comic Sans MS","Chalkboard SE",cursive', '手写体'], ['Papyrus', 'Papyrus'],
];
export const FONTS = [...BUNDLED_FONTS, ...SYSTEM_FONTS.filter(([value]) => fontAvailable(value))];

const state = {
  brush: { mode: 'restore', size: 48, hard: 0.6 },
  style: PIXEL_STYLE, params: defaults(), artImage: null, pixelResult: null, pixelCanvas: null, originalCanvas: null,
  grid: false, preset: null, openGroups: {}, comparing: false,
  bench: null, benchMode: 'bench', dirty: false, exportBlob: null, poem: null, poemLoading: null, step: 'home', facing: 'environment',
};

let toastTimer;
function toast(message) { clearTimeout(toastTimer); const t = $('toast'); t.textContent = message; t.classList.add('show'); toastTimer = setTimeout(() => t.classList.remove('show'), 2800); }
function busy(text) { $('busy-text').textContent = text; $('busy').hidden = false; }
function idle() { $('busy').hidden = true; }

function setStep(step, historyMode = 'push') {
  if ((state.step === 'bench' || state.step === 'type') && state.step !== step && state.dirty) saveSilently();
  if (step !== state.step && historyMode !== 'none') {
    try { historyMode === 'replace' ? history.replaceState({ step }, '') : history.pushState({ step }, ''); } catch { /* file:// 下可能不允许 */ }
  }
  state.step = step;
  const view = step === 'type' ? 'bench' : step;
  $$('.view').forEach(v => { v.hidden = v.id !== 'view-' + view; });
  const idx = ORDER.indexOf(step);
  $$('#steps li').forEach((li, i) => { li.classList.toggle('now', i === idx); li.classList.toggle('done', i < idx); });
  $('project-tag').textContent = state.project ? `${state.project.name} · ${state.project.materials.length} 件素材` : '';
  foilDirty();
  if (step !== 'capture') stopCam();
}

// ---------- 首页 ----------
async function renderHome() {
  const list = await listProjects(), box = $('project-list');
  $('archive-count').textContent = list.length ? `${list.length} 个工程` : '';
  box.replaceChildren();
  if (!list.length) { const e = document.createElement('p'); e.className = 'empty'; e.textContent = '还没有存档。从左边新建一个工程开始。'; box.append(e); return; }
  for (const entry of list) {
    const el = document.createElement('div');
    el.className = 'project';
    el.innerHTML = `${entry.thumb ? `<img src="${entry.thumb}" alt="">` : '<div class="ph"></div>'}
      <div class="meta"><b>${esc(entry.name)}</b><span>${new Date(entry.updatedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${entry.count} 件素材</span><button class="del">删除存档</button></div>`;
    el.addEventListener('click', () => openProject(entry.id));
    el.querySelector('.del').addEventListener('click', e => { e.stopPropagation(); removeProject(entry); });
    box.append(el);
  }
}
const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

async function openProject(id) {
  const entry = (await listProjects()).find(e => e.id === id);
  if (!entry) return;
  state.project = entry.project;
  state.project.items ||= [];
  state.project.materials ||= [];
  await enterBench('bench');
}
async function removeProject(entry) {
  if (!confirm(`删除存档「${entry.name}」？删除后无法恢复。`)) return;
  await deleteProject(entry.id);
  toast('已删除存档');
  renderHome();
}
$('btn-new').addEventListener('click', () => {
  const [w, h] = $('new-ratio').value.split('x').map(Number);
  const d = new Date();
  state.project = { id: uid(), name: $('new-name').value.trim() || `作品 ${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`,
    canvas: { w, h }, background: { type: 'texture', texture: 'paper', colorA: '#f6f1e7', colorB: '#6b7280', seed: 7 }, materials: [], items: [], createdAt: new Date().toISOString() };
  state.dirty = false;
  setStep('capture');
});
$('btn-home').addEventListener('click', async () => { await renderHome(); setStep('home'); });

// ---------- 拍摄 ----------
let stream = null;
function stopCam() { if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } $('cam').srcObject = null; $('cam-empty').hidden = false; $('btn-shutter').disabled = true; }
async function startCam() {
  stopCam();
  if (!navigator.mediaDevices?.getUserMedia) {
    toast('这个内置浏览器没有摄像头接口，请用「上传照片」或「调起相机」');
    return;
  }
  const video = $('cam');
  const open = async constraints => {
    const s = await navigator.mediaDevices.getUserMedia(constraints);
    video.srcObject = s;
    video.classList.toggle('front', state.facing === 'user');
    await video.play();
    if (video.readyState < 1) await new Promise(r => video.addEventListener('loadedmetadata', r, { once: true }));
    return s;
  };
  try {
    stream = await open({ video: { facingMode: { ideal: state.facing }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch (first) {
    try { stream = await open({ video: true, audio: false }); }
    catch (error) {
      const why = error.name === 'NotAllowedError' ? '相机权限被拒绝，请到系统设置里允许' : error.name === 'NotFoundError' ? '没有找到摄像头' : error.message;
      toast(`镜头未能开启：${why}。可改用「上传照片」或「调起相机」`);
      return;
    }
  }
  $('cam-empty').hidden = true; $('btn-shutter').disabled = false;
}
$('btn-cam-start').addEventListener('click', startCam);
$('cam-facing').addEventListener('change', e => { state.facing = e.target.value; if (stream) startCam(); });
$('btn-shutter').addEventListener('click', () => {
  const video = $('cam');
  if (!video.videoWidth || !video.videoHeight) { toast('画面还没准备好，稍等一下再拍'); return; }
  const c = document.createElement('canvas');
  c.width = video.videoWidth; c.height = video.videoHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (state.facing === 'user') { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, 0, 0);
  acceptPhoto(fitImage(ctx.getImageData(0, 0, c.width, c.height), 1400));
});
async function fileToImage(file) {
  // 不用 createImageBitmap：iOS 的 WKWebView 对 File/HEIC 支持不稳，容易把 web 进程弄崩。
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('这张照片解不开（可能是 HEIC 或文件损坏），换一张试试'));
      img.src = url;
    });
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('这张照片没有可用的画面');
    const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h);
  } finally {
    URL.revokeObjectURL(url);
  }
}
const onFile = async (input, fn) => { const f = input.files?.[0]; input.value = ''; if (!f) return; try { await fn(await fileToImage(f)); } catch (e) { toast('这张图读不出来：' + (e.message || e)); } };
$('file-photo').addEventListener('change', e => onFile(e.target, acceptPhoto));
$('file-capture').addEventListener('change', e => onFile(e.target, acceptPhoto));
function acceptPhoto(image) {
  state.photo = image;
  const c = document.createElement('canvas');
  c.width = image.width; c.height = image.height;
  c.getContext('2d').putImageData(image, 0, 0);
  state.photoCanvas = c;
  state.mask = null; state.autoMask = null; state.undo = [];
  const scan = $('scan');
  scan.hidden = false; stopCam();
  setTimeout(() => { scan.hidden = true; setStep('cutout'); renderCutout(); }, 1100);
}
$('btn-capture-back').addEventListener('click', async () => { await renderHome(); setStep('home'); });

// ---------- 抠图 ----------
let compCanvas = null;
function renderCutout() {
  const c = $('cutout-canvas'), ctx = c.getContext('2d'), im = state.photo;
  if (!im) return;
  if (c.width !== im.width) { c.width = im.width; c.height = im.height; }
  ctx.clearRect(0, 0, c.width, c.height);
  if (!state.mask) { ctx.drawImage(state.photoCanvas, 0, 0); return; }
  ctx.globalAlpha = 0.3; ctx.drawImage(state.photoCanvas, 0, 0); ctx.globalAlpha = 1;
  compCanvas ||= document.createElement('canvas');
  if (compCanvas.width !== im.width) { compCanvas.width = im.width; compCanvas.height = im.height; }
  compCanvas.getContext('2d').putImageData(compose(im, state.mask), 0, 0);
  ctx.drawImage(compCanvas, 0, 0);
}
const pushUndo = () => { state.undo.push(state.mask ? state.mask.slice() : null); if (state.undo.length > 12) state.undo.shift(); };

$('btn-auto').addEventListener('click', async () => {
  const box = $('cutout-progress'), text = $('cutout-progress-text');
  box.hidden = false; $('btn-auto').disabled = true;
  try {
    const mask = await autoCutout(state.photo, m => { text.textContent = m; });
    pushUndo(); state.mask = mask; state.autoMask = mask.slice();
    renderCutout();
  } catch (error) { console.error(error.stack || error); toast('自动抠图失败：' + (error.message || error)); }
  box.hidden = true; $('btn-auto').disabled = false;
});
$$('#brush-mode button').forEach(b => b.addEventListener('click', () => { state.brush.mode = b.dataset.mode; $$('#brush-mode button').forEach(x => x.classList.toggle('on', x === b)); }));
$('brush-size').addEventListener('input', e => { state.brush.size = +e.target.value; $('brush-size-v').textContent = e.target.value; });
$('brush-hard').addEventListener('input', e => { state.brush.hard = +e.target.value; });
for (const [id, fn] of [['brush-edge', shiftEdge], ['brush-feather', featherMask]]) {
  $(id).addEventListener('pointerdown', () => { state.maskBase = state.mask.slice(); });
  $(id).addEventListener('input', e => { if (!state.mask || !state.maskBase) return; pushUndo(); state.mask = fn(state.maskBase.slice(), state.photo.width, state.photo.height, +e.target.value); renderCutout(); });
}
$('btn-mask-undo').addEventListener('click', () => { if (state.undo.length) { state.mask = state.undo.pop(); renderCutout(); } });
$('btn-mask-all').addEventListener('click', () => { pushUndo(); state.mask = createMask(state.photo.width, state.photo.height, 1); renderCutout(); });
$('btn-mask-none').addEventListener('click', () => { pushUndo(); state.mask = createMask(state.photo.width, state.photo.height, 0); renderCutout(); });
$('btn-mask-reset').addEventListener('click', () => { if (state.autoMask) { pushUndo(); state.mask = state.autoMask.slice(); renderCutout(); } else toast('还没有跑过自动抠图'); });

(() => {
  const c = $('cutout-canvas');
  let down = false, last = null;
  const pos = e => { const r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * c.width / r.width, y: (e.clientY - r.top) * c.height / r.height }; };
  const paint = e => {
    const p = pos(e);
    paintLine(state.mask, c.width, c.height, last.x, last.y, p.x, p.y, state.brush.size, state.brush.mode === 'restore' ? 1 : 0, state.brush.hard);
    last = p; renderCutout();
  };
  c.addEventListener('pointerdown', e => {
    if (!state.mask) state.mask = createMask(c.width, c.height, state.brush.mode === 'restore' ? 0 : 1);
    pushUndo(); down = true; c.setPointerCapture(e.pointerId);
    last = pos(e); paint(e);
  });
  c.addEventListener('pointermove', e => { if (down) paint(e); });
  c.addEventListener('pointerup', () => { down = false; });
  c.addEventListener('pointercancel', () => { down = false; });
})();
$('btn-cutout-back').addEventListener('click', () => setStep('capture'));
$('btn-cutout-ok').addEventListener('click', () => {
  const mask = state.mask || createMask(state.photo.width, state.photo.height, 1);
  state.cutout = trimTransparent(compose(state.photo, mask));
  state.params = defaults();
  state.preset = null;
  state.originalCanvas = null; state.pixelCanvas = null; state.pixelResult = null;
  setStep('art'); renderPresets(); syncTint(); renderParams(); renderArt();
});

// ---------- 像素装置 ----------
const ART_GROUPS = [
  ['base', '像素', true],
  ['color', '颜色', true],
  ['dither', '抖动', false],
  ['line', '描边与光', false],
  ['bg', '背景', false],
];

function renderPresets() {
  const strip = $('preset-strip');
  strip.replaceChildren(...PIXEL_PRESETS.map(preset => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'preset' + (state.preset === preset.id ? ' on' : '');
    b.innerHTML = `<span class="bars">${preset.swatch.map(c => `<i style="background:${c}"></i>`).join('')}</span><b>${preset.name}</b><small>${preset.en}</small>`;
    b.addEventListener('click', () => {
      state.preset = preset.id;
      state.params = applyPreset(state.params, preset);
      renderPresets(); syncTint(); renderParams(); renderArt();
    });
    return b;
  }));
  const current = PIXEL_PRESETS.find(p => p.id === state.preset);
  $('art-name').textContent = current ? current.name : '自由参数';
}
function syncTint() {
  $('tint-a').value = state.params.tintA || '#ff5ec4';
  $('tint-b').value = state.params.tintB || '#7ef0ff';
  $('tint-mix').value = state.params.tintMix ?? 0;
  $('tint-v').textContent = Math.round((state.params.tintMix ?? 0) * 100) + '%';
}

function paramField(p) {
  const wrap = document.createElement('label');
  wrap.className = 'field';
  if (p.type === 'choice') {
    wrap.innerHTML = `<span>${p.label}</span><select>${p.options.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select>`;
    const sel = wrap.querySelector('select'); sel.value = state.params[p.key];
    sel.addEventListener('change', () => { state.params[p.key] = sel.value; state.preset = null; renderPresets(); renderParams(); renderArt(); });
  } else if (p.type === 'toggle') {
    wrap.className = 'row';
    wrap.innerHTML = `<input type="checkbox" ${state.params[p.key] ? 'checked' : ''} style="width:auto"><span>${p.label}</span>`;
    wrap.querySelector('input').addEventListener('change', e => { state.params[p.key] = e.target.checked; state.preset = null; renderPresets(); renderParams(); renderArt(); });
  } else if (p.type === 'color') {
    wrap.innerHTML = `<span>${p.label}</span><input type="color" value="${state.params[p.key]}">`;
    wrap.querySelector('input').addEventListener('input', e => { state.params[p.key] = e.target.value; state.preset = null; renderPresets(); renderArt(); });
  } else if (p.type === 'text') {
    wrap.innerHTML = `<span>${p.label}</span><input type="text" spellcheck="false" value="${String(state.params[p.key] ?? '').replace(/"/g, '&quot;')}">`;
    const input = wrap.querySelector('input');
    input.addEventListener('input', () => { state.params[p.key] = input.value; state.preset = null; renderPresets(); scheduleArt(); });
  } else {
    const value = +state.params[p.key];
    wrap.innerHTML = `<span>${p.label} <b>${value.toFixed(2).replace(/\.?0+$/, '')}</b></span><input type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${value}">`;
    const input = wrap.querySelector('input'), val = wrap.querySelector('b');
    input.addEventListener('input', () => { state.params[p.key] = +input.value; state.preset = null; val.textContent = (+input.value).toFixed(2).replace(/\.?0+$/, ''); scheduleArt(); });
  }
  return wrap;
}

function renderParams() {
  const box = $('art-params');
  const groups = new Map();
  for (const p of PIXEL_STYLE.params) {
    if (p.show && !p.show(state.params)) continue;
    if (!groups.has(p.group)) groups.set(p.group, []);
    groups.get(p.group).push(p);
  }
  const compact = matchMedia('(max-width: 640px)').matches;
  box.replaceChildren(...ART_GROUPS.filter(([id]) => groups.has(id)).map(([id, title, open]) => {
    const details = document.createElement('details');
    details.className = 'param-group';
    details.open = state.openGroups[id] ?? (compact ? id === 'base' : open);
    details.addEventListener('toggle', () => { state.openGroups[id] = details.open; });
    const summary = document.createElement('summary');
    summary.innerHTML = `<span>${title}</span>`;
    const body = document.createElement('div');
    body.className = 'param-body';
    body.append(...groups.get(id).filter(p => p.type !== 'seed').map(paramField));
    if (id === 'base') {
      const seed = groups.get(id).find(p => p.type === 'seed') || PIXEL_STYLE.params.find(p => p.type === 'seed');
      if (seed) {
        const row = document.createElement('div');
        row.className = 'row seed-row';
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'btn small';
        const label = () => `换一组随机（当前 ${state.params.seed}）`;
        btn.textContent = label();
        btn.addEventListener('click', () => { state.params.seed = (state.params.seed % 999) + 1; btn.textContent = label(); renderArt(); });
        row.append(btn);
        body.append(row);
      }
    }
    details.append(summary, body);
    return details;
  }));
}

let artTimer;
function scheduleArt() { clearTimeout(artTimer); artTimer = setTimeout(renderArt, 90); }

function fitArtCanvas() {
  const c = $('art-preview'), stage = c.parentElement;
  if (!c.width || !c.height) return;
  const aw = Math.max(40, stage.clientWidth - 24), ah = Math.max(40, stage.clientHeight - 24);
  const k = Math.min(aw / c.width, ah / c.height);
  // 桌面放大时取整数倍，像素块大小一致；手机上优先填满预览区。
  const scale = matchMedia('(max-width: 640px)').matches ? k : (k >= 1 ? Math.floor(k) : k);
  c.style.width = Math.max(1, Math.round(c.width * scale)) + 'px';
  c.style.height = Math.max(1, Math.round(c.height * scale)) + 'px';
  syncGrid();
}

function syncGrid() {
  const c = $('art-preview'), grid = $('pixel-grid');
  grid.hidden = !state.grid;
  if (!state.grid) return;
  grid.style.width = c.style.width; grid.style.height = c.style.height;
  grid.style.setProperty('--cols', c.width);
  grid.style.setProperty('--rows', c.height);
}

function showPixelCanvas(canvas) {
  const c = $('art-preview');
  if (c.width !== canvas.width || c.height !== canvas.height) { c.width = canvas.width; c.height = canvas.height; }
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, 0, 0);
  fitArtCanvas();
}

function renderArt(showOriginal = false) {
  if (!state.cutout) return;
  if (showOriginal) {
    if (!state.originalCanvas) {
      const src = document.createElement('canvas');
      src.width = state.cutout.width; src.height = state.cutout.height;
      src.getContext('2d').putImageData(state.cutout, 0, 0);
      state.originalCanvas = src;
    }
    state.pixelResult = null;
    $('pixel-stats').textContent = `${state.cutout.width} × ${state.cutout.height} px · 原图`;
    showPixelCanvas(state.originalCanvas);
    return;
  }
  const started = performance.now();
  const result = applyPixel(state.cutout, state.params);
  state.pixelResult = result;
  if (!state.pixelCanvas) state.pixelCanvas = document.createElement('canvas');
  if (state.pixelCanvas.width !== result.image.width) { state.pixelCanvas.width = result.image.width; state.pixelCanvas.height = result.image.height; }
  const pctx = state.pixelCanvas.getContext('2d');
  pctx.putImageData(result.image, 0, 0);
  showPixelCanvas(state.pixelCanvas);
  const ms = Math.round(performance.now() - started);
  $('pixel-stats').textContent = `${result.meta.w} × ${result.meta.h} px · ${result.meta.colors} 色 · 颗粒 ${result.meta.block}${ms > 140 ? ` · ${ms} ms` : ''}`;
  $('pixel-palette').replaceChildren(...result.meta.palette.map(c => {
    const i = document.createElement('i');
    i.style.background = c; i.title = c;
    return i;
  }));
  state.artImage = result.image;
}

(function wireArtStage() {
  const stage = $('art-preview').parentElement;
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => fitArtCanvas()).observe(stage);
  addEventListener('resize', fitArtCanvas);
})();
$('btn-art-grid').addEventListener('click', () => {
  state.grid = !state.grid;
  $('btn-art-grid').classList.toggle('on', state.grid);
  syncGrid();
});
(() => {
  const b = $('btn-art-compare');
  const showOriginal = () => { if (!state.comparing) { state.comparing = true; renderArt(true); } };
  const showPixel = () => { if (state.comparing) { state.comparing = false; renderArt(false); } };
  b.addEventListener('pointerdown', showOriginal);
  b.addEventListener('pointerup', showPixel);
  b.addEventListener('pointerleave', showPixel);
  b.addEventListener('pointercancel', showPixel);
})();
$('btn-art-reroll').addEventListener('click', () => { state.params.seed = (state.params.seed % 999) + 1; renderParams(); renderArt(); });
$('tint-a').addEventListener('input', e => { state.params.tintA = e.target.value; state.preset = null; renderPresets(); scheduleArt(); });
$('tint-b').addEventListener('input', e => { state.params.tintB = e.target.value; state.preset = null; renderPresets(); scheduleArt(); });
$('tint-mix').addEventListener('input', e => { state.params.tintMix = +e.target.value; state.preset = null; $('tint-v').textContent = Math.round(e.target.value * 100) + '%'; renderPresets(); scheduleArt(); });
$('btn-art-rephoto').addEventListener('click', () => setStep('capture'));
async function savePixelPng() {
  if (!state.pixelCanvas) return;
  const src = state.pixelCanvas;
  const k = Math.max(1, Math.min(16, Math.round(1024 / Math.max(src.width, src.height))));
  const c = document.createElement('canvas');
  c.width = src.width * k; c.height = src.height * k;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  if (!blob) { toast('像素图没能生成'); return; }
  const name = `${state.project?.name || '像素'} · ${src.width}×${src.height}.png`;
  const native = window.webkit?.messageHandlers?.saveImage;
  if (native) {
    toast('正在存像素图…');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    window.__nativeSaved = ok => toast(ok ? '像素图已存入相册' : '未能存入相册，请检查相册权限');
    native.postMessage({ data: btoa(bin), name });
    return;
  }
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
$('btn-art-save').addEventListener('click', savePixelPng);

function pixelMaterialCanvas(target = 1280) {
  const src = state.pixelCanvas;
  const k = Math.max(1, Math.min(16, Math.floor(target / Math.max(src.width, src.height))));
  const c = document.createElement('canvas');
  c.width = src.width * k; c.height = src.height * k;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
$('btn-art-add').addEventListener('click', async () => {
  if (!state.pixelCanvas) return;
  const material = { id: uid(), name: `像素 ${state.project.materials.length + 1}`, styleId: 'pixel', params: { ...state.params }, art: pixelMaterialCanvas().toDataURL('image/png') };
  state.project.materials.push(material);
  await enterBench('bench', async () => { await state.bench.addMaterial(material); });
  renderMaterials(); switchTab('items'); toast('已加入底板，可拖动、缩放、旋转');
});

// ---------- 底板工作台 ----------
async function enterBench(mode, after, historyMode = 'push') {
  if (!state.bench) {
    state.bench = createBench($('bench'), state.project, { onSelect: onBenchSelect, onChange: () => { state.dirty = true; } });
    await state.bench.load();
    renderMaterials(); syncBackgroundUI();
  }
  if (after) await after();
  state.benchMode = mode;
  setStep(mode, historyMode);
  state.bench.fit();
  $('bench-actions').hidden = mode !== 'bench';
  $('type-actions').hidden = mode !== 'type';
  if (mode === 'type') { switchTab('text'); ensurePoem(); }
}
function switchTab(name) {
  $$('#bench-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  $$('.panel .pane').forEach(p => { p.hidden = p.dataset.pane !== name; });
  $('view-bench').classList.toggle('text-mode', name === 'text');
  const scroll = document.querySelector('#view-bench .panel-scroll');
  if (scroll) scroll.scrollTop = 0;
  if (name === 'text') { ensureFont($('text-font').value); ensurePoem(); }
}
$$('#bench-tabs button').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

function syncBackgroundUI() {
  const bg = state.project.background;
  $('bg-type').value = bg.type;
  $('bg-texture').hidden = bg.type !== 'texture';
  $('bg-image').hidden = bg.type !== 'image';
  $('bg-color-a').value = bg.colorA || '#f6f1e7';
  $('bg-color-b').value = bg.colorB || '#6b7280';
  const tex = TEXTURES.find(t => t.id === bg.texture) || TEXTURES[0];
  $('bg-color-b-field').hidden = tex.colors < 2;
  $$('#bg-textures .swatch').forEach(s => s.classList.toggle('on', s.dataset.id === bg.texture));
}
let bgTimer;
function applyBackground() { clearTimeout(bgTimer); bgTimer = setTimeout(async () => { await state.bench?.setBackground(state.project.background); state.dirty = true; }, 60); }
(() => {
  const box = $('bg-textures');
  box.replaceChildren(...TEXTURES.map(t => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'swatch'; b.dataset.id = t.id; b.title = t.name;
    b.innerHTML = `<img alt="${t.name}"><span>${t.name}</span>`;
    b.addEventListener('click', () => {
      Object.assign(state.project.background, { type: 'texture', texture: t.id, colorA: t.def[0], colorB: t.def[1] || t.def[0], seed: Math.floor(Math.random() * 999) + 1 });
      syncBackgroundUI(); applyBackground();
    });
    return b;
  }));
  renderTextureThumbs();
})();
async function renderTextureThumbs() {
  for (const t of TEXTURES) {
    const img = document.querySelector(`#bg-textures .swatch[data-id="${t.id}"] img`);
    img.src = renderTexture(t.id, 120, 120, { colorA: t.def[0], colorB: t.def[1] || t.def[0], seed: 3 }).toDataURL('image/jpeg', 0.85);
  }
}
$('bg-type').addEventListener('change', e => {
  if (e.target.value === 'image') { if (!state.project.background.image) { state.project.background.image = null; } }
  state.project.background.type = e.target.value;
  syncBackgroundUI(); applyBackground();
  if (e.target.value === 'image' && !state.project.background.image) $('file-bg').click();
});
$('bg-color-a').addEventListener('input', e => { state.project.background.colorA = e.target.value; applyBackground(); });
$('bg-color-b').addEventListener('input', e => { state.project.background.colorB = e.target.value; applyBackground(); });
$('bg-reroll').addEventListener('click', () => { state.project.background.seed = Math.floor(Math.random() * 999) + 1; applyBackground(); });
$('file-bg').addEventListener('change', e => {
  const f = e.target.files?.[0]; e.target.value = '';
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 2400 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      state.project.background = { type: 'image', image: c.toDataURL('image/jpeg', 0.9) };
      applyBackground();
    };
    im.src = reader.result;
  };
  reader.readAsDataURL(f);
});

function renderMaterials() {
  const box = $('material-list');
  box.replaceChildren(...state.project.materials.map(m => {
    const el = document.createElement('div');
    el.className = 'material'; el.title = '点一下再放一份到底板';
    el.innerHTML = `<img src="${m.art}" alt=""><span>${esc(m.name)}</span>`;
    el.addEventListener('click', () => state.bench.addMaterial(m));
    return el;
  }));
  $('project-tag').textContent = `${state.project.name} · ${state.project.materials.length} 件素材`;
}
function onBenchSelect(obj) {
  // 停在「底板」页签时点中素材，自动切到素材页签，让工具条露出来。
  if (obj && $('#bench-tabs .on')?.dataset.tab === 'board') switchTab('items');
  $('sel-tools').hidden = !obj;
  $('sel-hint').hidden = Boolean(obj);
  if (!obj) return;
  $('sel-opacity').value = obj.opacity; $('sel-opacity-v').textContent = Math.round(obj.opacity * 100) + '%';
  const s = obj.shadow;
  $$('#sel-shadow button').forEach(b => b.classList.toggle('on', !s ? b.dataset.shadow === 'none' : s.blur === 0 ? b.dataset.shadow === 'hard' : b.dataset.shadow === 'soft'));
}
$$('#sel-tools [data-act]').forEach(b => b.addEventListener('click', () => state.bench?.act(b.dataset.act)));
$('sel-opacity').addEventListener('input', e => { $('sel-opacity-v').textContent = e.target.value * 100 + '%'; state.bench?.setOpacity(+e.target.value); });
$$('#sel-shadow button').forEach(b => b.addEventListener('click', () => { $$('#sel-shadow button').forEach(x => x.classList.toggle('on', x === b)); state.bench?.setShadow(b.dataset.shadow); }));

async function ensurePoem() {
  if (state.poem) return state.poem;
  if (state.poemLoading) return state.poemLoading;
  state.poemLoading = (async () => {
    try {
      state.poem = await mountPoemDevice($('poem-device'), { onInsert: insertText });
    } catch (error) {
      console.error(error);
      state.poem = null;
      toast('古诗词表没载入，可以直接在下面写文字');
    } finally { state.poemLoading = null; }
    return state.poem;
  })();
  return state.poemLoading;
}

const loadedFonts = new Set();
function ensureFont(family) {
  if (!family || loadedFonts.has(family)) return;
  loadedFonts.add(family);
  // 三款中文包合计 8 MB 左右；只拉当前选中的那款，选中别的再补。
  document.fonts.load('24px ' + family).catch(() => {});
}
const seg = (id, key, def) => {
  const read = () => $(id).querySelector('.on')?.dataset[key] ?? def;
  $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; $$('#' + id + ' button').forEach(x => x.classList.toggle('on', x === b)); applyTextStyleToSelection(); });
  return read;
};
const textDirection = seg('text-direction', 'dir', 'vertical'), textAlign = seg('text-align', 'align', 'left'), textShadow = seg('text-shadow', 'shadow', 'none');
function textSpec(text) {
  const spec = { text, vertical: textDirection() === 'vertical', font: $('text-font').value, size: +$('text-size').value, color: $('text-color').value, line: +$('text-line').value,
    spacing: +$('text-spacing').value, align: textAlign(), stroke: $('text-stroke').value, strokeW: +$('text-stroke-w').value,
    shadow: textShadow() === 'soft' ? { color: 'rgba(0,0,0,0.45)', blur: 18, offsetX: 4, offsetY: 8 } : null };
  return spec;
}
function insertText(text) { if (!text.trim()) { toast('先写点什么'); return; } state.bench.addText(textSpec(text)); toast('字已放到画面上，拖动可以挪位置'); }
function applyTextStyleToSelection() {
  const o = state.bench?.selected();
  if (o?.af?.type === 'text') state.bench.applyTextStyle(textSpec(o.af.text));
}
for (const id of ['text-size', 'text-line', 'text-spacing', 'text-stroke-w']) $(id).addEventListener('input', () => { if ($('text-size') === $(id)) $('text-size-v').textContent = $('text-size').value; if ($('text-stroke-w') === $(id)) $('text-stroke-v').textContent = $('text-stroke-w').value; applyTextStyleToSelection(); });
for (const id of ['text-font', 'text-color', 'text-stroke']) $(id).addEventListener('input', () => { if (id === 'text-font') ensureFont($('text-font').value); applyTextStyleToSelection(); });
$('text-font').replaceChildren(...FONTS.map(([v, n]) => { const o = document.createElement('option'); o.value = v; o.textContent = n; return o; }));
$('text-font').value = FONTS[1][0];
$('btn-text-input-add').addEventListener('click', () => insertText($('text-input').value));
$('btn-clipboard').addEventListener('click', async () => {
  try { const t = await navigator.clipboard.readText(); if (t) { $('text-input').value = t; insertText(t); } else toast('剪贴板里没有文字'); }
  catch { toast('读不到剪贴板，请直接粘贴到输入框'); }
});

async function saveSilently() {
  if (!state.project || !state.bench) return;
  state.project.items = state.bench.collect();
  await saveProject(state.project, state.bench.thumbnail());
  state.dirty = false;
}
$('btn-bench-save').addEventListener('click', async () => { await saveSilently(); toast('已暂存。回去接着拍，素材会继续积累'); state.photo = null; state.cutout = null; setStep('capture'); });
$('btn-bench-next').addEventListener('click', () => enterBench('type'));
$('btn-type-back').addEventListener('click', () => enterBench('bench', null, 'replace'));
$('btn-type-skip').addEventListener('click', async () => { await saveSilently(); await makeExport(); });
$('btn-type-next').addEventListener('click', async () => { await saveSilently(); await makeExport(); });

// ---------- 出图 ----------
async function makeExport() {
  busy('正在出图');
  try {
    const { w, h } = state.project.canvas;
    $('export-size-1').textContent = `${w} × ${h} px`;
    $('export-size-2').textContent = `${w * 2} × ${h * 2} px`;
    state.exportBlob = await state.bench.toBlob(+$('export-scale').value);
    $('export-preview').src = URL.createObjectURL(state.exportBlob);
    setStep('export');
  } catch (e) { toast('出图失败：' + (e.message || e)); }
  idle();
}
$('export-scale').addEventListener('change', async () => { await makeExport(); });
$('btn-download').addEventListener('click', () => { if (!state.exportBlob) return; const a = document.createElement('a'); a.href = URL.createObjectURL(state.exportBlob); a.download = `${state.project.name}.png`; a.click(); });
$('btn-save-album').addEventListener('click', async () => {
  if (!state.exportBlob) return;
  // 装在 iOS 壳里时走原生相册写入（网页里的分享面板存图不稳定）
  const native = window.webkit?.messageHandlers?.saveImage;
  if (native) {
    toast('正在存入相册…');
    const bytes = new Uint8Array(await state.exportBlob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    window.__nativeSaved = ok => toast(ok ? '已存入相册' : '未能存入相册，请检查相册权限');
    native.postMessage({ data: btoa(bin), name: `${state.project.name}.png` });
    return;
  }
  const file = new File([state.exportBlob], `${state.project.name}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: state.project.name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  $('btn-download').click();
});
$('btn-export-back').addEventListener('click', () => enterBench('bench', null, 'replace'));
$('btn-export-home').addEventListener('click', async () => { await renderHome(); setStep('home'); });

// ---------- 启动 ----------
(async () => {
  initFoil();
  if (new URLSearchParams(location.search).has('selftest')) runSelfTest();
  renderPresets();
  renderParams();
  await renderHome();
  setStep('home');
  addEventListener('popstate', e => {
    const step = e.state?.step;
    if (!step || step === state.step) return;
    if (step === 'home') { renderHome(); setStep('home', 'none'); return; }
    if (step === 'bench' || step === 'type') { enterBench(step, null, 'none').catch(() => setStep('home', 'none')); return; }
    setStep(step, 'none');
  });
})();
// 调试钩子：控制台里可以看 window.artforge
window.artforge = state;
window.artforge.fileToImage = fileToImage;

// 设备自检：在 iOS 壳里打开 ?selftest=1，把结果直接印在页面上。
async function runSelfTest() {
  const lines = [];
  const panel = document.createElement('pre');
  panel.id = 'selftest';
  panel.style.cssText = 'position:fixed;inset:12px 12px auto 12px;z-index:9999;margin:0;padding:16px;background:#0c0b10;color:#ececf2;border:1px solid #c9c8d4;border-radius:12px;font:13px/1.7 ui-monospace,Menlo,monospace;white-space:pre-wrap;max-height:78vh;overflow:auto';
  document.body.append(panel);
  const render = () => { panel.textContent = '设备自检\n' + lines.join('\n') + '\n\nUA: ' + navigator.userAgent; };
  const add = (name, ok, extra = '') => { lines.push(`${ok ? '✓' : '✗'} ${name}${extra ? ' · ' + extra : ''}`); render(); };
  render();

  add('安全上下文', location.protocol === 'https:' || location.hostname === '127.0.0.1', location.origin);
  add('跨源隔离', Boolean(self.crossOriginIsolated), self.crossOriginIsolated ? '多线程 WASM 可用' : '退回单线程');
  add('navigator.mediaDevices', Boolean(navigator.mediaDevices), typeof navigator.mediaDevices?.getUserMedia);
  add('createImageBitmap', typeof createImageBitmap === 'function');
  add('WebGL2', Boolean(document.createElement('canvas').getContext('webgl2')));
  add('canvas.toBlob', typeof HTMLCanvasElement.prototype.toBlob === 'function');

  try {
    const src = document.createElement('canvas');
    src.width = 320; src.height = 240;
    const g = src.getContext('2d');
    g.fillStyle = '#c33'; g.fillRect(0, 0, 320, 240);
    g.fillStyle = '#fff'; g.font = '28px system-ui'; g.fillText('SELFTEST', 60, 130);
    const blob = await new Promise(r => src.toBlob(r, 'image/jpeg', 0.9));
    add('canvas.toBlob 出图', Boolean(blob), blob ? Math.round(blob.size / 1024) + ' KB' : '');
    const file = new File([blob], 'selftest.jpg', { type: 'image/jpeg' });
    const img = await fileToImage(file);
    add('fileToImage 解码', img.width === 320 && img.height === 240, `${img.width}×${img.height}`);
    const out = document.createElement('canvas');
    out.width = 64; out.height = 64;
    out.getContext('2d').drawImage(src, 0, 0, 64, 64);
    const png = await new Promise(r => out.toBlob(r, 'image/png'));
    add('PNG 导出', Boolean(png), png ? Math.round(png.size / 1024) + ' KB' : '');
  } catch (error) {
    add('解码 / 导出', false, error.message);
  }

  // 包内静态资源：古诗词表、抠图模型（HEAD 只看大小，不下载 88 MB）
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}poem-device/data/lexicon.json`, { cache: 'no-store' });
    const list = await r.json();
    add('古诗词表', r.ok && Array.isArray(list), `${r.status} · ${Array.isArray(list) ? list.length : 0} 组`);
  } catch (error) {
    add('古诗词表', false, error.message);
  }
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}models/isnet/onnx/model_fp16.onnx`, { method: 'HEAD' });
    const mb = Math.round((+(r.headers.get('content-length') || 0)) / 1048576);
    add('抠图模型文件', r.ok && mb > 50, `${r.status} · ${mb} MB`);
  } catch (error) {
    add('抠图模型文件', false, error.message);
  }

  // 本地存档：IndexedDB + localStorage
  try {
    const ok = await new Promise((resolve, reject) => {
      const req = indexedDB.open('artforge-selftest', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put('ok', 'k');
          tx.oncomplete = () => {
            const get = db.transaction('kv', 'readonly').objectStore('kv').get('k');
            get.onsuccess = () => { const good = get.result === 'ok'; db.close(); indexedDB.deleteDatabase('artforge-selftest'); resolve(good); };
            get.onerror = () => reject(get.error);
          };
          tx.onerror = () => reject(tx.error);
        } catch (error) { reject(error); }
      };
    });
    add('IndexedDB', ok);
  } catch (error) {
    add('IndexedDB', false, error.message);
  }
  try {
    localStorage.setItem('artforge-selftest', '1');
    add('localStorage', localStorage.getItem('artforge-selftest') === '1');
    localStorage.removeItem('artforge-selftest');
  } catch (error) {
    add('localStorage', false, error.message);
  }

  // 像素引擎：不经过相机，直接喂一张渐变图
  try {
    const c = document.createElement('canvas');
    c.width = 48; c.height = 48;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 48, 48);
    grad.addColorStop(0, '#e33'); grad.addColorStop(1, '#36c');
    g.fillStyle = grad; g.fillRect(0, 0, 48, 48);
    const result = applyPixel(g.getImageData(0, 0, 48, 48), defaults());
    add('像素引擎', result.meta.w > 0 && result.meta.colors > 0, `${result.meta.w}×${result.meta.h} · ${result.meta.colors} 色`);
  } catch (error) {
    add('像素引擎', false, error.message);
  }

  // 相机接口（模拟器没有摄像头，NotFound 也算接口正常）
  if (navigator.mediaDevices?.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stream.getTracks().forEach(t => t.stop());
      add('摄像头', true, '已获取视频流');
    } catch (error) {
      add('摄像头接口', ['NotFoundError', 'NotAllowedError', 'NotReadableError', 'OverconstrainedError'].includes(error.name), error.name);
    }
  } else add('摄像头接口', false, '缺少 getUserMedia');

  // 慢测试：真正加载 ISNet 跑一次推理
  if (new URLSearchParams(location.search).get('selftest') === 'model') {
    lines.push('… 正在加载抠图模型并推理');
    render();
    const index = lines.length - 1;
    try {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#c9a98a'; g.fillRect(0, 0, 256, 256);
      g.fillStyle = '#d43a2f'; g.beginPath(); g.arc(128, 128, 82, 0, Math.PI * 2); g.fill();
      const mask = await autoCutout(g.getImageData(0, 0, 256, 256), msg => { lines[index] = '… ' + msg; render(); });
      const foreground = mask.reduce((sum, value) => sum + (value > 0.5 ? 1 : 0), 0);
      lines.splice(index, 1);
      add('抠图模型推理', mask.length === 256 * 256 && foreground > 0, `${foreground} px 前景`);
    } catch (error) {
      lines.splice(index, 1);
      add('抠图模型推理', false, error.message);
    }
  }
  render();
}
