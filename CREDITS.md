# 来源与许可

## 代码依赖

| 组件 | 许可 | 用途 |
|---|---|---|
| @huggingface/transformers.js | Apache-2.0 | 在浏览器里跑 ONNX 分割模型 |
| onnxruntime-web | MIT | WASM 推理运行时（随工程自托管） |
| fabric.js | MIT | 底板画布的选中、缩放、旋转、文字 |
| idb-keyval | Apache-2.0 | 工程存档（IndexedDB） |
| vite | MIT | 构建 |

## 模型

| 模型 | 许可 | 来源 |
|---|---|---|
| ISNet（isnet-general-use, fp16） | MIT | https://huggingface.co/imgly/isnet-general-onnx |

## 借鉴的算法与设计

| 内容 | 来源 | 许可 / 性质 |
|---|---|---|
| 中位切分调色板（median cut） | Paul Heckbert, *Color Image Quantization for Frame Buffer Display* (1982) | 论文算法 |
| Bayer 有序抖动矩阵 | Bryce Bayer, *An Optimum Method for Two-Level Rendition of Continuous-Tone Pictures* (1973) | 论文算法 |
| Floyd–Steinberg / Atkinson / Sierra / Burkes 误差扩散 | 各自公开的误差扩散核 | 公开算法 |
| Game Boy / PICO-8 / NES / C64 / CGA 调色板 | 各硬件与 PICO-8 的公开色表 | 事实性色值 |
| 镭射箔的灯光与光栅写法 | yophon/1001-pages 的 holo 页 | 实现参考；颜色按 λ = d·|dot(h,k)| / m 自行计算 |

## 字体

| 字体 | 许可 | 来源 |
|---|---|---|
| 得意黑 Smiley Sans | OFL-1.1 | atelier-anchor/smiley-sans |
| 站酷快乐体 ZCOOL KuaiLe | OFL-1.1 | Google Fonts / google/fonts |
| 马善政毛笔 Ma Shan Zheng | OFL-1.1 | Google Fonts / google/fonts |

三款字体随工程自管在 `public/fonts/`，许可原文同目录。

## 内容与数据

| 内容 | 许可 | 说明 |
|---|---|---|
| 古诗装置引擎（search.js / search-worker.js） | 用户自有项目「寄怀」 | 原样搬入 `public/poem-device/` |
| 白话→古语词表（lexicon.json） | 用户自有项目「寄怀」 | 释义与说明为该项目编写 |
| 维基词典派生词条（lexicon-wiktionary.json） | CC BY-SA 4.0 | 改编自中文维基词典，经 Kaikki 提取；署名见 `public/poem-device/data/wiktionary-CC-BY-SA-4.0.txt` |
| 测试人像 tests/fixtures/portrait.jpg | Unsplash | 仅本地回归测试用 |

## 界面风格

界面按用户提供的《镭射箔 — 风格参考》实现：近黑印张、暗银面板、浅银箔按钮、按光栅方程计算的光谱，整页共用一个 WebGL2 上下文并提供 CSS 平替。
