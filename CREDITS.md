# 来源与许可

## 代码依赖

| 组件 | 许可 | 用途 |
|---|---|---|
| @huggingface/transformers.js | Apache-2.0 | 在浏览器 / Worker 里跑 ONNX 抠图模型 |
| onnxruntime-web | MIT | WASM 推理运行时（随工程自托管） |
| fabric.js | MIT | 底板画布的选中、缩放、旋转、阴影 |
| idb-keyval | Apache-2.0 | 工程存档（IndexedDB） |
| vite | MIT | 构建 |

## 模型

| 模型 | 许可 | 来源 |
|---|---|---|
| MODNet（portrait matting, fp16） | Apache-2.0 | https://github.com/ZHKKKe/MODNet · https://huggingface.co/Xenova/modnet |
| ISNet（isnet-general-use, fp16） | MIT | https://huggingface.co/imgly/isnet-general-onnx |

## 借鉴的算法与设计

| 内容 | 来源 | 许可 / 性质 |
|---|---|---|
| 中位切分调色板（median cut） | Paul Heckbert, *Color Image Quantization for Frame Buffer Display* (1982) | 论文算法 |
| k-means 调色板精修 | 经典 Lloyd / MacQueen k-means | 公开算法 |
| OKLab 感知色彩空间 | Björn Ottosson, *A perceptual color space for image processing* (2020) | 公开色空间 |
| Bayer 有序抖动矩阵 | Bryce Bayer, *An Optimum Method for Two-Level Rendition of Continuous-Tone Pictures* (1973) | 论文算法 |
| Floyd–Steinberg / Atkinson / Sierra / Burkes 误差扩散 | 各自公开的误差扩散核 | 公开算法 |
| 引导滤波（guided filter） | Kaiming He, Jian Sun, Xiaoou Tang, *Guided Image Filtering* (2010) | 论文算法 |
| 连通域清理背景碎块 | 经典 two-pass / flood-fill 连通域标号 | 公开算法 |
| Game Boy / PICO-8 / NES / C64 / CGA 调色板 | 各硬件与 PICO-8 的公开色表 | 事实性色值 |
| Sweetie 16 / Endesga 32 / Resurrect 64 / Apollo / Nyx 8 / SLSO 8 | Lospec 色表，作者分别为 GrafxKid / ENDESGA / Kerrie Lake / AdamCYounis / Javier Guerrero / Luis Miguel Maldonado | 公开色表，已署名 |
| 镭射箔的灯光光栅写法 | yophon/1001-pages 的 holo 页 | 实现参考；颜色按 λ = d·|dot(h,k)| / m 自行计算 |

## 内容与数据

| 内容 | 许可 | 说明 |
|---|---|---|
| 测试人像 tests/fixtures/portrait.jpg | Unsplash | 仅本地回归测试用，不随仓库分发 |
| App 图标 | 本项目原创 | `scripts/make-icon.mjs` 生成的 16×16 像素相机 |

## 界面风格

界面按用户提供的《镭射箔 — 风格参考》实现：近黑印张、暗银面板、浅银箔按钮、按光栅方程计算的光谱，整页共用一个 WebGL2 上下文并提供 CSS 平替。
