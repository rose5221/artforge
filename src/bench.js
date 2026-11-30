// 底板工作台：fabric.js 负责选中、拖动、缩放、旋转、文字编辑；这里只管「工程数据 ↔ 画布对象」的来回。
import * as fabric from 'fabric';
import { renderTexture } from './textures.js';

export const SHADOWS = {
  none: null,
  soft: { color: 'rgba(0,0,0,0.35)', blur: 36, offsetX: 10, offsetY: 26 },
  hard: { color: 'rgba(0,0,0,0.78)', blur: 0, offsetX: 16, offsetY: 16 },
};
const uid = () => crypto.randomUUID();
const round = v => Math.round(v * 1000) / 1000;

export function createBench(canvasEl, project, hooks = {}) {
  const holder = canvasEl.parentElement; // 先取：fabric 随后会把 canvas 包进自己的容器
  const canvas = new fabric.Canvas(canvasEl, { preserveObjectStacking: true, uniformScaling: true, selection: false, stopContextMenu: true, imageSmoothingEnabled: false });
  let background = null, placed = 0;

  const emitSelect = target => hooks.onSelect?.(target?.af ? target : null);
  canvas.on('selection:created', e => emitSelect(e.selected?.[0]));
  canvas.on('selection:updated', e => emitSelect(e.selected?.[0]));
  canvas.on('selection:cleared', () => emitSelect(null));
  canvas.on('object:modified', () => hooks.onChange?.());
  canvas.on('text:changed', () => hooks.onChange?.());

  function fit() {
    // 面板切换时舞台可能被挤到极小，这种瞬间不适配，避免算出离谱的缩放。
    if (holder.clientWidth < 160 || holder.clientHeight < 160) return;
    const { w, h } = project.canvas, dw = holder.clientWidth - 20, dh = holder.clientHeight - 20;
    const zoom = Math.max(0.02, Math.min(dw / w, dh / h));
    canvas.setDimensions({ width: Math.round(w * zoom), height: Math.round(h * zoom) });
    canvas.setZoom(zoom);
    canvas.calcOffset();
    canvas.requestRenderAll();
  }
  const ro = new ResizeObserver(fit);
  ro.observe(holder);
  fit();

  async function setBackground(spec) {
    if (background) { canvas.remove(background); background = null; }
    if (!spec) { canvas.backgroundColor = '#f4efe6'; canvas.requestRenderAll(); return; }
    let url;
    if (spec.type === 'image' && spec.image) url = await cover(spec.image, project.canvas.w, project.canvas.h);
    else if (spec.type === 'texture') url = renderTexture(spec.texture, project.canvas.w, project.canvas.h, spec).toDataURL('image/png');
    if (!url) { canvas.backgroundColor = spec?.colorA || '#f4efe6'; canvas.requestRenderAll(); return; }
    const img = await fabric.FabricImage.fromURL(url);
    img.set({ left: 0, top: 0, originX: 'left', originY: 'top', scaleX: project.canvas.w / img.width, scaleY: project.canvas.h / img.height, selectable: false, evented: false });
    img.afRole = 'background';
    background = img;
    canvas.insertAt(0, img);
    canvas.requestRenderAll();
  }

  function cover(url, w, h) {
    return new Promise(resolve => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const s = Math.max(w / im.width, h / im.height), ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(im, (w - im.width * s) / 2, (h - im.height * s) / 2, im.width * s, im.height * s);
        resolve(c.toDataURL('image/jpeg', 0.92));
      };
      im.onerror = () => resolve(null);
      im.src = url;
    });
  }

  // 一句长诗横排时会比底板还宽：按比例缩到画布内，不裁字。
  function fitText(t) {
    const maxW = project.canvas.w * 0.9, maxH = project.canvas.h * 0.82;
    // getScaledWidth 已经含缩放；旧写法拿未缩放宽度算，反复改字号会把字越缩越小。
    const k = Math.min(1, maxW / Math.max(1, t.getScaledWidth()), maxH / Math.max(1, t.getScaledHeight()));
    if (k < 1) t.set({ scaleX: t.scaleX * k, scaleY: t.scaleY * k });
  }

  function applyTransform(obj, item) {
    // 新建的规格里可以没有变换字段，统一给默认值，避免 undefined 算成 NaN。
    obj.set({ left: item.left ?? obj.left, top: item.top ?? obj.top, originX: 'left', originY: 'top', scaleX: item.scaleX ?? 1, scaleY: item.scaleY ?? 1, angle: item.angle ?? 0, flipX: Boolean(item.flipX), opacity: item.opacity ?? 1 });
    if (item.shadow) obj.shadow = new fabric.Shadow({ color: item.shadow.color, blur: item.shadow.blur, offsetX: item.shadow.offsetX, offsetY: item.shadow.offsetY });
    else obj.shadow = null;
  }

  function makeText(item) {
    const display = item.vertical ? [...item.text].join('\n') : item.text;
    const t = new fabric.IText(display, {
      left: item.left, top: item.top, originX: 'left', originY: 'top',
      fontFamily: item.font, fontSize: item.size, fill: item.color, lineHeight: item.line, charSpacing: item.spacing, textAlign: item.align ?? 'left',
      strokeWidth: item.strokeW, stroke: item.strokeW > 0 ? item.stroke : '', paintFirst: 'stroke',
    });
    t.af = { type: 'text', id: item.id, text: item.text, vertical: item.vertical, font: item.font, size: item.size, color: item.color, line: item.line, spacing: item.spacing, align: item.align ?? 'left', stroke: item.stroke, strokeW: item.strokeW };
    applyTransform(t, item);
    return t;
  }

  async function makeImage(material, item = {}) {
    const img = await fabric.FabricImage.fromURL(material.art);
    img.imageSmoothing = false; // 像素素材放大时保持硬边，不进插值
    img.af = { type: 'image', id: item.id || uid(), materialId: material.id };
    if (item.scaleX != null) applyTransform(img, item);
    else {
      const maxSide = Math.max(project.canvas.w, project.canvas.h) * 0.55, s = Math.min(1, maxSide / Math.max(img.width, img.height));
      const n = placed++ % 5;
      img.set({ left: (project.canvas.w - img.width * s) / 2 + (n - 2) * 40, top: (project.canvas.h - img.height * s) / 2 + (n % 3 - 1) * 40, originX: 'left', originY: 'top', scaleX: s, scaleY: s });
    }
    return img;
  }

  const api = {
    canvas, fit, setBackground,
    async load() {
      canvas.clear();
      background = null;
      await setBackground(project.background);
      for (const item of project.items) {
        let obj = null;
        if (item.type === 'text') obj = makeText(item);
        else { const m = project.materials.find(x => x.id === item.materialId); if (m) obj = await makeImage(m, item); }
        if (obj) canvas.add(obj);
      }
      canvas.requestRenderAll();
    },
    async addMaterial(material) {
      const img = await makeImage(material);
      canvas.add(img);
      canvas.setActiveObject(img);
      canvas.requestRenderAll();
      hooks.onChange?.();
      return img;
    },
    addText(spec) {
      const t = makeText({ ...spec, id: uid(), left: project.canvas.w * 0.5 - spec.size * 1.5, top: project.canvas.h * 0.12 });
      fitText(t);
      t.set({ left: Math.max(project.canvas.w * 0.06, (project.canvas.w - t.width * t.scaleX) / 2) });
      canvas.add(t);
      canvas.setActiveObject(t);
      canvas.requestRenderAll();
      hooks.onChange?.();
      return t;
    },
    selected() { return canvas.getActiveObject(); },
    act(name) {
      const obj = canvas.getActiveObject();
      if (!obj) return;
      if (name === 'front') canvas.bringObjectToFront(obj);
      if (name === 'back') canvas.sendObjectToBack(obj);
      if (name === 'flip') obj.set('flipX', !obj.flipX);
      if (name === 'delete') { canvas.remove(obj); canvas.discardActiveObject(); }
      if (name === 'copy') {
        obj.clone().then(copy => { copy.af = { ...obj.af, id: uid() }; copy.set({ left: obj.left + 40, top: obj.top + 40 }); canvas.add(copy); canvas.setActiveObject(copy); canvas.requestRenderAll(); hooks.onChange?.(); });
      }
      if (background) canvas.moveObjectTo(background, 0);
      canvas.requestRenderAll();
      hooks.onChange?.();
      emitSelect(name === 'delete' ? null : canvas.getActiveObject());
    },
    setOpacity(v) { const o = canvas.getActiveObject(); if (o) { o.set('opacity', v); canvas.requestRenderAll(); hooks.onChange?.(); } },
    setShadow(name) {
      const o = canvas.getActiveObject();
      if (!o) return;
      o.shadow = SHADOWS[name] ? new fabric.Shadow({ ...SHADOWS[name] }) : null;
      canvas.requestRenderAll(); hooks.onChange?.();
    },
    applyTextStyle(patch) {
      const o = canvas.getActiveObject();
      if (!o || o.af?.type !== 'text') return false;
      const item = { ...o.af, ...patch, left: o.left, top: o.top, scaleX: o.scaleX, scaleY: o.scaleY, angle: o.angle, flipX: o.flipX, opacity: o.opacity, shadow: o.shadow ? { color: o.shadow.color, blur: o.shadow.blur, offsetX: o.shadow.offsetX, offsetY: o.shadow.offsetY } : null };
      canvas.remove(o);
      const t = makeText(item);
      fitText(t);
      canvas.add(t); canvas.setActiveObject(t); canvas.requestRenderAll();
      hooks.onChange?.();
      return true;
    },
    collect() {
      return canvas.getObjects().filter(o => o.af).map(o => ({
        ...o.af, left: round(o.left), top: round(o.top), scaleX: round(o.scaleX), scaleY: round(o.scaleY), angle: round(o.angle), flipX: Boolean(o.flipX), opacity: o.opacity,
        shadow: o.shadow ? { color: o.shadow.color, blur: o.shadow.blur, offsetX: o.shadow.offsetX, offsetY: o.shadow.offsetY } : null,
      }));
    },
    thumbnail() {
      canvas.discardActiveObject();
      const el = canvas.toCanvasElement(360 / project.canvas.w);
      return el.toDataURL('image/jpeg', 0.8);
    },
    toBlob(scale = 1) {
      canvas.discardActiveObject();
      canvas.requestRenderAll();
      // 画布的显示尺寸是取整过的，先按倍率渲染，再落到精确的目标尺寸上。
      const el = canvas.toCanvasElement((project.canvas.w * scale) / canvas.getWidth());
      const out = document.createElement('canvas');
      out.width = Math.round(project.canvas.w * scale); out.height = Math.round(project.canvas.h * scale);
      out.getContext('2d').drawImage(el, 0, 0, out.width, out.height);
      return new Promise(resolve => out.toBlob(resolve, 'image/png'));
    },
    destroy() { ro.disconnect(); canvas.dispose(); },
  };
  return api;
}
