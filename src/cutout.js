// 抠图手修工具：蒙版是 0..1 的浮点透明度，画笔改蒙版，最后与原图合成。

// 两次一维滑动平均，蒙版收边 / 羽化共用。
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

export function createMask(w, h, fill = 0) {
  return new Float32Array(w * h).fill(fill);
}

// 两点之间画一条软边笔触。value=0 抹除，=1 恢复。
export function paintLine(mask, w, h, x0, y0, x1, y1, size, value, hardness = 0.6) {
  const r = Math.max(1, size / 2), soft = Math.max(0.001, 1 - hardness);
  const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy || 1;
  const minX = Math.max(0, Math.floor(Math.min(x0, x1) - r)), maxX = Math.min(w - 1, Math.ceil(Math.max(x0, x1) + r));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1) - r)), maxY = Math.min(h - 1, Math.ceil(Math.max(y0, y1) + r));
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const t = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / len2));
    const dist = Math.hypot(x - (x0 + dx * t), y - (y0 + dy * t));
    if (dist > r) continue;
    const edge = dist < r * (1 - soft) ? 1 : 1 - (dist - r * (1 - soft)) / (r * soft);
    const k = edge * edge * (3 - 2 * edge);
    const i = y * w + x;
    mask[i] = value > 0.5 ? Math.max(mask[i], k * value) : Math.min(mask[i], 1 - k);
  }
}

// 收边 / 扩边：amount>0 扩张，<0 收缩。
export function shiftEdge(mask, w, h, amount) {
  if (!amount) return mask;
  const r = Math.abs(amount), b = blur1(mask, w, h, Math.max(1, Math.round(r)));
  const thr = amount > 0 ? 0.5 - r * 0.04 : 0.5 + r * 0.04;
  for (let i = 0; i < mask.length; i++) {
    const t = Math.min(1, Math.max(0, (b[i] - thr) * 12 + 0.5));
    mask[i] = amount > 0 ? Math.max(mask[i], t) : Math.min(mask[i], t);
  }
  return mask;
}

export function featherMask(mask, w, h, radius) {
  if (radius <= 0) return mask;
  const b = blur1(mask, w, h, Math.round(radius));
  for (let i = 0; i < mask.length; i++) mask[i] = Math.min(1, Math.max(0, b[i]));
  return mask;
}

export function compose(imageData, mask) {
  const out = new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
  const d = out.data;
  for (let i = 0, j = 3; i < mask.length; i++, j += 4) d[j] = Math.round(d[j] * mask[i]);
  return out;
}

export function maskToCanvas(mask, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const img = new ImageData(w, h);
  for (let i = 0, j = 0; i < mask.length; i++, j += 4) { const v = Math.round(mask[i] * 255); img.data[j] = v; img.data[j + 1] = v; img.data[j + 2] = v; img.data[j + 3] = 255; }
  c.getContext('2d').putImageData(img, 0, 0);
  return c;
}

export function trimTransparent(image) {
  // 裁掉四周全透明的边，让素材贴着内容。
  const { width: w, height: h, data: d } = image;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 4) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  if (maxX < 0) return image;
  const cw = maxX - minX + 1, ch = maxY - minY + 1, out = new ImageData(cw, ch);
  for (let y = 0; y < ch; y++) out.data.set(d.subarray(((y + minY) * w + minX) * 4, ((y + minY) * w + minX + cw) * 4), y * cw * 4);
  return out;
}

// 把任意图片缩到最长边不超过 max，供装置处理。
export function fitImage(source, max) {
  const scale = Math.min(1, max / Math.max(source.width, source.height));
  if (scale === 1) return new ImageData(new Uint8ClampedArray(source.data), source.width, source.height);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(source.width * scale)); c.height = Math.max(1, Math.round(source.height * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return ctx.getImageData(0, 0, c.width, c.height);
}

// 引导滤波：用原图亮度做 guide，把模型蒙版在发丝/轮廓附近重新贴合。
// 只改 0.01–0.99 的过渡带，实心区域和全透明区域保持不动。
export function refineMask(image, mask, strength = 0.6, radius = 4, eps = 0.004) {
  const { width: w, height: h, data } = image;
  const n = w * h;
  if (strength <= 0 || !n) return mask.slice();
  const I = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    I[i] = (0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2]) / 255;
  }
  const boxMean = src => {
    const integral = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        row += src[y * w + x];
        integral[(y + 1) * (w + 1) + (x + 1)] = integral[y * (w + 1) + (x + 1)] + row;
      }
    }
    const out = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - radius), y1 = Math.min(h, y + radius + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - radius), x1 = Math.min(w, x + radius + 1);
        const sum = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1]
          - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
        out[y * w + x] = sum / ((x1 - x0) * (y1 - y0));
      }
    }
    return out;
  };
  const meanI = boxMean(I), meanP = boxMean(mask);
  const IP = new Float32Array(n), II = new Float32Array(n);
  for (let i = 0; i < n; i++) { IP[i] = I[i] * mask[i]; II[i] = I[i] * I[i]; }
  const meanIP = boxMean(IP), meanII = boxMean(II);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const variance = Math.max(0, meanII[i] - meanI[i] * meanI[i]);
    a[i] = (meanIP[i] - meanI[i] * meanP[i]) / (variance + eps);
    b[i] = meanP[i] - a[i] * meanI[i];
  }
  const meanA = boxMean(a), meanB = boxMean(b);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const q = Math.min(1, Math.max(0, meanA[i] * I[i] + meanB[i]));
    out[i] = mask[i] + (q - mask[i]) * strength;
  }
  return out;
}

// 去掉与主体不相连的背景碎块：只保留最大连通域，以及足够大的次连通域。
// 阈值按最大主体的面积比例算，避免把人手里的小道具一刀切掉。
export function cleanMask(mask, w, h, minRatio = 0.004, minPixels = 96) {
  const n = w * h;
  const stack = new Int32Array(n);
  const flood = (startIndex, seen, collect) => {
    let top = 0, size = 0;
    const pixels = collect ? [] : null;
    stack[top++] = startIndex; seen[startIndex] = 1;
    while (top) {
      const p = stack[--top]; size++;
      if (pixels) pixels.push(p);
      const x = p % w, y = (p / w) | 0;
      if (x > 0 && !seen[p - 1] && mask[p - 1] > 0.5) { seen[p - 1] = 1; stack[top++] = p - 1; }
      if (x + 1 < w && !seen[p + 1] && mask[p + 1] > 0.5) { seen[p + 1] = 1; stack[top++] = p + 1; }
      if (y > 0 && !seen[p - w] && mask[p - w] > 0.5) { seen[p - w] = 1; stack[top++] = p - w; }
      if (y + 1 < h && !seen[p + w] && mask[p + w] > 0.5) { seen[p + w] = 1; stack[top++] = p + w; }
    }
    return { size, pixels };
  };
  let largest = 0;
  const seen = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (seen[i] || mask[i] <= 0.5) continue;
    const { size } = flood(i, seen, false);
    if (size > largest) largest = size;
  }
  const threshold = Math.max(minPixels, largest * minRatio);
  seen.fill(0);
  for (let i = 0; i < n; i++) {
    if (seen[i] || mask[i] <= 0.5) continue;
    const { size, pixels } = flood(i, seen, true);
    if (size < threshold) for (const p of pixels) mask[p] = 0;
  }
  return mask;
}
