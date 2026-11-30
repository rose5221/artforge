# 造物装置 · 像素工坊

拍下现实 → 抠出素材 → 压成像素 → 摆到底板上 → 排字出图。只有一台像素装置，所有参数都围绕像素画本身。全部在本机浏览器里跑，照片不上传。

## 打开

**在线版（推荐，打开就能用）**：https://rose5221.github.io/artforge/

- 首次进入会下载约 88 MB 抠图模型（约 30–60 秒，之后走浏览器缓存），没有跨源隔离时自动退回单线程，抠图约 7 秒。
- iPad / iPhone 用 Safari 打开同一地址；「保存到相册」走系统分享面板。
- 手机上预览固定在屏幕上半，参数面板在下面独立滚动；首页、底板、文字页都按竖屏重排过。

**完整离线未签名 IPA（v1.4，107 MB）**：`build/ipa-full/artforge-offline-unsigned.ipa`（也在 Releases 里）。网页本体、88 MB 抠图模型、onnxruntime WASM、字体、古诗词表全部打进 App；App 内起一个只监听 `127.0.0.1` 的静态服务器，WKWebView 从 `http://127.0.0.1:41888/` 加载，不依赖外网。带相机授权回调（WKUIDelegate）与原生「存相册」桥。签名方式：Sideloadly / AltStore / TrollStore 任选。装好后先在首页点「设备自检」，真机排查可用启动参数 `-selftest` / `-modeltest`。v1.2 / v1.3 的 28 KB 壳只加载线上地址，已被 v1.4 取代；v1.4 改用标准 Scene 生命周期，兼容 iOS 27。

**本地运行（可多线程，抠图约 2 秒）**：

- 双击 `打开造物装置.command`（首次会自动构建并下载抠图模型，约 96 MB，带 SHA-256 校验），或
- 命令行：`npm install && npm run build && npm start`，再打开 http://127.0.0.1:4188

iPad / iPhone：本机和手机在同一 Wi-Fi 时，用 `HOST=0.0.0.0 PORT=4189 node server.mjs` 起服务，手机 Safari 打开 `http://<电脑局域网 IP>:4189`；「保存到相册」会调起系统分享面板。HTTP 下相机接口不可用，用「上传照片 / 调起相机」即可。

## 流程

1. **拍摄** — 摄像头实时取景，或上传照片 / 调起系统相机。
2. **抠图** — 自动抠图（ISNet，本机 WASM，约 2 秒），再用画笔保留 / 抹除、收缩、羽化手修。
3. **像素** — 一台像素装置，九个预设 + 全套手调参数：
   - **预设**：游戏男孩、PICO-8、NES 精灵、C64 记忆、1-BIT 黑白、琥珀终端、冰蓝终端、现代高彩、脏像素。预设只改滑块，切完还能继续手调。
   - **像素格**：颗粒大小 2–32、块内平均 / 块内主色 / 中心点取样、硬边与透明阈值、色阶压扁。
   - **调色板**：自动取色（median cut）、Game Boy / PICO-8 / NES / C64 / CGA / 绿单色 / 琥珀 / 冰蓝 / 旧照片 / 黑白、单色渐变（主色相 + 明暗色相偏移）、自定义十六进制色表；自动色数 2–32。
   - **抖动**：Bayer 2×2 / 4×4 / 8×8（可调抖动格子）、Floyd–Steinberg、Atkinson、Sierra、Burkes、随机噪点、不抖动；误差扩散支持蛇形扫描。
   - **描边与光**：1–3 像素深色描边、描边色、边缘受光（从调色板里取更亮一阶，不引入脏色）。
   - **背景**：透明 PNG，或铺一层纯色。
   - **预览**：像素网格、原图对比、`宽 × 高 px · 色数 · 颗粒` 实时读数。
4. **底板** — 16 种程序纹理（纸、牛皮纸、大理石、网格、棋盘、条纹、波点、渐变、云雾、星空、水波、全息、颗粒、半调、显示器、纯色），任意两色 + 换种子；也可上传图片铺底。素材可拖动、缩放、旋转、翻转、调透明度、柔影 / 硬影、置顶置底、复制。素材放大走最近邻，不糊。
5. **排版** — 古诗装置（白话 → 逐词挑古语 → 成文）直接把字贴到画面上；也可自己写或从剪贴板粘贴。字体、字号、行距、字色、描边、字距、竖排 / 横排、对齐、投影都可调。
6. **出图** — 暂存（保留工程，回去继续拍）或产出（进排版）；出图支持标准 / 高清 ×2，保存到相册或下载 PNG。

## 像素引擎

`src/pixel.js` 是一条单向流水线：

```
预处理（曝光 / 对比 / 饱和 / 伽马 / 色阶 / 染色）
  → 缩成像素格（平均 / 主色 / 中心，按 alpha 加权）
  → 调色板（内置 / 自动 median cut / 单色 ramp / 自定义）
  → 抖动（有序 / 误差扩散 / 噪点）
  → 边缘受光（调色板内提亮）
  → 描边（剪影外扩 1–3 px）
  → 背景（透明或纯色）
```

输出是一张真正的低分辨率像素图（例如 `100 × 150 px`），字数、色数都能在预览角标里看到；加到底板时按整数倍最近邻放大，导出 PNG 保留硬边。

## 目录

```
src/pixel.js       像素装置：调色板、抖动、描边、预设
src/textures.js    16 种程序化底板纹理
src/segment.js     自动抠图（transformers.js + ISNet）
src/cutout.js      蒙版画笔、收缩、羽化、裁剪
src/bench.js       底板工作台（fabric.js，素材关闭插值）
src/foil.js        界面镭射箔（整页一盏灯 + 一个 WebGL2 上下文 + CSS 平替）
src/poem.js        古诗装置面板（引擎在 public/poem-device/）
public/models/     自托管模型（ISNet fp16）
public/ort/        onnxruntime-web 的 WASM 运行时
public/poem-device 寄怀的古诗装置引擎与词表（原样搬入）
tests/e2e.mjs      全流程回归（含自动抠图）
tests/pixel.mjs    像素流程 + 手机竖屏回归（不跑模型，约 10 秒）
tests/pages.mjs    子路径部署回归（GitHub Pages /artforge/）
tests/skin.mjs     镭射箔灯位回归
ios/Artforge/       WKWebView 壳 + SceneDelegate.swift + LocalServer.swift（包内 127.0.0.1 静态服务器）
```

## 验证

```bash
# 回归前先放一张人像到 tests/fixtures/portrait.jpg（未随仓库分发）
npm run build && node server.mjs &     # 本机预览
node tests/e2e.mjs                     # 拍摄 → 抠图 → 九个预设 → 底板 → 存档 → 古诗 → 出图
node tests/pixel.mjs                   # 像素预设 + 参数 + 网格 + 文字 + 手机竖屏
node tests/skin.mjs                    # 镭射箔：灯位与 WebGL / CSS 两种模式

# 子路径：模拟 GitHub Pages
BASE=/artforge/ npm run build
mkdir -p /tmp/artforge-pages && ln -sf "$PWD/dist" /tmp/artforge-pages/artforge
(cd /tmp/artforge-pages && python3 -m http.server 4191 --bind 127.0.0.1 &)
node tests/pages.mjs http://127.0.0.1:4191/artforge/

# 离线 IPA 自检（模拟器）：包内服务器、模型、存储、像素引擎、摄像头
xcrun simctl launch booted com.rose5221.artforge -selftest
xcrun simctl launch booted com.rose5221.artforge -modeltest
```

截图落在 `/tmp/artforge-e2e/` 与 `/tmp/artforge-pixel/`。

## 说明

- 模型与运行时都放在 `public/` 下，运行时不访问任何外网；模型文件不进 git，首次启动由 `scripts/fetch-model.mjs` 下载（也可手动放到 `public/models/isnet/onnx/`）。
- 模型推理需要跨源隔离（COOP/COEP），`server.mjs` 与 Vite 开发服务器都已带上；换别的静态服务器要自行补头。
- 古诗装置的数据和引擎按 `import.meta.env.BASE_URL` 取，部署到子路径（`/artforge/`）不会 404；三款中文大字体只在进入排版页时才加载。
- 只对用户自己上传的照片做处理；请勿拿他人肖像做未经许可的发布。
