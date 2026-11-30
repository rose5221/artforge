# 造物装置 · 视觉艺术生成装置

拍下现实 → 抠出素材 → 过一道艺术装置 → 摆到底板上 → 排字出图。全部在本机浏览器里跑，照片不上传。

## 打开

**在线版（推荐，打开就能用）**：https://rose5221.github.io/artforge/

- 首次进入会下载约 88 MB 抠图模型（约 30–60 秒，之后走浏览器缓存），没有跨源隔离时自动退回单线程，抠图约 7 秒。
- iPad / iPhone 用 Safari 打开同一地址；「保存到相册」走系统分享面板。

**未签名 IPA（v1.1）**：`build/ipa/artforge-unsigned.ipa`（也在 Releases 里）。WKWebView 壳，加载上面的在线地址，带相机授权回调（WKUIDelegate）与原生「存相册」桥。签名方式：Sideloadly / AltStore / TrollStore 任选。装好后先在首页点「设备自检」，逐项确认相机、解码、导出是否可用。

**本地运行（可多线程，抠图约 2 秒）**：

- 双击 `打开造物装置.command`（首次会自动构建并下载抠图模型，约 96 MB，带 SHA-256 校验），或
- 命令行：`npm install && npm run build && npm start`，再打开 http://127.0.0.1:4188

iPad / iPhone：把整个文件夹放到能访问的机器上，用 Safari 打开同一地址即可；「保存到相册」会调起系统分享面板。

## 流程

1. **拍摄** — 摄像头实时取景，或上传照片 / 调起系统相机。
2. **抠图** — 自动抠图（ISNet，本机 WASM，约 2 秒），再用画笔保留 / 抹除、收缩、羽化手修。
3. **装置** — 九种风格，各有独立参数：
   - 千禧年未来主义：铬银渐变、全息衍射、Aqua 玻璃、镜头光斑
   - 金属之心：液体金属、深绿光刃、耀斑、暗角
   - 低多边形：PS1 面片光照、塑料高光、PSX 抖动、内部分辨率（240P/180P/120P）
   - 低多边形 · 生成器：边缘锚点 + 最小间距撒点 + Delaunay，逐片区域均值 / 顶点均值着色
   - 蒸汽波：落日、条纹太阳、透视网格、双色调、VHS
   - 像素艺术：有限调色板（绿单色 / 琥珀 / GB / PICO-8 / NES / C64 / CGA）、Bayer/Floyd/Atkinson 抖动、硬描边
   - 故障艺术：像素排序（纵向 / 横向、区间、反向）、数据拖影、通道错位、色块撕裂、双色调
   - 弗鲁提格美学：气泡、水珠、玻璃薄膜、天空与草坡
   - 早期互联网：98 弹窗、红心地砖、跑马灯、施工条、216 网页安全色
4. **底板** — 16 种程序纹理（纸、牛皮纸、大理石、网格、棋盘、条纹、波点、渐变、云雾、星空、水波、全息、颗粒、半调、显示器、纯色），任意两色 + 换种子；也可上传图片铺底。素材可拖动、缩放、旋转、翻转、调透明度、柔影 / 硬影、置顶置底、复制。
5. **排版** — 古诗装置（白话 → 逐词挑古语 → 成文）直接把字贴到画面上；也可自己写或从剪贴板粘贴。字体、字号、行距、字色、描边、字距、竖排 / 横排、对齐、投影都可调。
6. **出图** — 暂存（保留工程，回去继续拍）或产出（进排版）；出图支持标准 / 高清 ×2，保存到相册或下载 PNG。

## 目录

```
src/styles.js      九种艺术装置（像素算法）
src/textures.js    16 种程序化底板纹理
src/segment.js     自动抠图（transformers.js + ISNet）
src/cutout.js      蒙版画笔、收缩、羽化、裁剪
src/bench.js       底板工作台（fabric.js）
src/foil.js        界面镭射箔（整页一盏灯 + 一个 WebGL2 上下文 + CSS 平替）
src/poem.js        古诗装置面板（引擎在 public/poem-device/）
public/models/     自托管模型（ISNet fp16）
public/ort/        onnxruntime-web 的 WASM 运行时
public/poem-device 寄怀的古诗装置引擎与词表（原样搬入）
tests/e2e.mjs      全流程回归（puppeteer 驱动本机 Chrome）
```

## 验证

```bash
# 回归前先放一张人像到 tests/fixtures/portrait.jpg（未随仓库分发）
node tests/e2e.mjs            # 拍摄 → 抠图 → 九种装置 → 底板 → 存档 → 古诗 → 出图
node tests/skin.mjs           # 镭射箔：灯位与 WebGL / CSS 两种模式
```

截图落在 `/tmp/artforge-e2e/`。

## 说明

- 模型与运行时都放在 `public/` 下，运行时不访问任何外网；模型文件不进 git，首次启动由 `scripts/fetch-model.mjs` 下载（也可手动放到 `public/models/isnet/onnx/`）。
- 模型推理需要跨源隔离（COOP/COEP），`server.mjs` 与 Vite 开发服务器都已带上；换别的静态服务器要自行补头。
- 只对用户自己上传的照片做处理；请勿拿他人肖像做未经许可的发布。
