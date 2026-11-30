# 造物装置 · 像素工坊

拍下现实 → 抠出素材 → 压成像素 → 摆到底板上 → 出图。只有一台像素装置，所有参数都围绕像素画本身。全部在本机浏览器里跑，照片不上传。

## 打开

**在线版（推荐，打开就能用）**：https://rose5221.github.io/artforge/

- 人像抠图用 MODNet（约 12 MB），首次进入下载很快；切到「通用物体」才加载 ISNet（约 84 MB）。没有跨源隔离时自动退回单线程。
- iPad / iPhone 用 Safari 打开同一地址；「保存到相册」走系统分享面板。
- 手机上预览固定在屏幕上半，参数面板在下面独立滚动；首页、底板、出图都按竖屏重排过。

**完整离线未签名 IPA（v1.5，113 MB）**：`build/ipa-v15/artforge-offline-unsigned.ipa`（也在 Releases 里）。网页本体、MODNet + ISNet 两个抠图模型、onnxruntime WASM、程序纹理全部打进 App；App 内起一个只监听 `127.0.0.1` 的静态服务器，WKWebView 从 `http://127.0.0.1:41888/` 加载，不依赖外网。带相机授权回调（WKUIDelegate）、原生「存相册」桥、App 图标。签名方式：Sideloadly / AltStore / TrollStore 任选。装好后可用启动参数 `-selftest` / `-modeltest` 跑自检（或网址加 `?selftest=1`）。v1.2 / v1.3 的 28 KB 壳只加载线上地址，且没有 Scene 生命周期，iOS 27 会启动即退，已被 v1.5 取代。

**本地运行**：

- 双击 `打开造物装置.command`（首次会自动构建并下载抠图模型，带 SHA-256 校验），或
- 命令行：`npm install && npm run build && npm start`，再打开 http://127.0.0.1:4188

iPad / iPhone：本机和手机在同一 Wi-Fi 时，用 `HOST=0.0.0.0 PORT=4189 node server.mjs` 起服务，手机 Safari 打开 `http://<电脑局域网 IP>:4189`。HTTP 下相机接口不可用，用「上传照片 / 调起相机」即可。

## 流程

1. **拍摄** — 摄像头实时取景，或上传照片 / 调起系统相机。
2. **抠图** — 进入后自动抠图，可选手「人像 / 通用物体」；后台 Worker 推理，可取消。自动蒙版再做引导滤波贴边、背景碎块清理，最后用画笔保留 / 抹除、收缩、羽化手修。
3. **像素** — 一台像素装置，十二个预设 + 全套手调参数：
   - **预设**：干净 16 色、Sweetie 16、游戏男孩、PICO-8、NES 精灵、C64 记忆、1-BIT 黑白、琥珀终端、冰蓝终端、现代高彩、单色渐变、脏像素。预设从默认值重建，不会继承上一个预设的隐藏参数。
   - **像素格**：颗粒大小 2–32、块内平均 / 块内主色 / 中心点取样、硬边与透明阈值、色阶压扁。
   - **调色板**：OKLab 里做加权中位切分 + k-means 自动取色；Sweetie 16 / Endesga 32 / Resurrect 64 / Apollo / Nyx 8 / SLSO 8 / Game Boy / PICO-8 / NES / C64 / CGA / 绿单色 / 琥珀 / 冰蓝 / 旧照片 / 黑白；单色渐变（主色相 + 明暗色相偏移）；自定义十六进制色表；自动色数 2–32。
   - **抖动**：默认不抖动（干净像素）；另有 Bayer 2×2 / 4×4 / 8×8（可调抖动格子）、Floyd–Steinberg、Atkinson、Sierra、Burkes、随机噪点；误差扩散支持蛇形扫描。
   - **描边与光**：1–3 像素深色描边、描边色、边缘受光（从调色板里取更亮一阶，不引入脏色）。
   - **背景**：透明 PNG，或铺一层纯色。
   - **预览**：像素网格、原图对比、`宽 × 高 px · 色数 · 颗粒` 实时读数、单独「存像素图」。
4. **底板** — 16 种程序纹理（纸、牛皮纸、大理石、网格、棋盘、条纹、波点、渐变、云雾、星空、水波、全息、颗粒、半调、显示器、纯色），任意两色 + 换种子；也可上传图片铺底。素材可拖动、缩放、旋转、翻转、调透明度、柔影 / 硬影、置顶置底、复制。素材放大最近邻，不糊。
5. **出图** — 暂存（保留工程，回去继续拍）或直接出图；支持标准 / 高清 ×2，保存到相册或下载 PNG。

## 像素引擎

`src/pixel.js` 是一条单向流水线：

```
预处理（明度 / 对比 / 饱和 / 伽马 / 色阶 / 染色）
  → 缩成像素格（平均 / 主色 / 中心，按 alpha 加权）
  → 调色板（内置 / OKLab k-means 自动 / 单色 ramp / 自定义）
  → 抖动（有序 / 误差扩散 / 噪点，默认关闭）
  → 边缘受光（调色板内提亮）
  → 描边（剪影外扩 1–3 px）
  → 背景（透明或纯色）
```

颜色匹配和调色板提取都在 OKLab 里做，避免 sRGB 欧氏距离把深色和红色挤在一起。输出是一张真正的低分辨率像素图（例如 `100 × 150 px`）；加到底板时按整数倍最近邻放大，导出 PNG 保留硬边。

## 抠图架构

- **人像**：MODNet fp16（Apache-2.0，12 MB），专做头发和半透明边缘；**通用**：ISNet fp16（MIT，84 MB），适合物体、宠物、商品。
- 推理在 `src/segment.worker.js` 里跑，主线程不卡；取消时直接 terminate Worker。
- 蒙版后处理：`refineMask` 用原图亮度做引导滤波，把边缘贴回发丝；`cleanMask` 用连通域去掉与主体不相连的背景碎块；两者强度可调。
- 画笔、撤销、边缘收缩 / 羽化、按住看原图都在主线程完成。

## 目录

```
src/pixel.js          像素装置：OKLab 调色板、抖动、描边、预设
src/textures.js       16 种程序化底板纹理
src/segment.js        抠图调度（Worker + 取消）
src/segment.worker.js MODNet / ISNet 推理
src/cutout.js         蒙版画笔、收缩、羽化、引导滤波、连通域清理
src/bench.js          底板工作台（fabric.js，素材关闭插值）
src/foil.js           界面镭射箔（整页一盏灯 + 一个 WebGL2 上下文 + CSS 平替）
src/uid.js            iOS 15 的 UUID 兜底
public/models/        自托管模型（modnet / isnet fp16）
public/ort/           onnxruntime-web 的 WASM 运行时
ios/Artforge/         WKWebView 壳 + SceneDelegate + LocalServer + AppIcon
tests/e2e.mjs         全流程回归（含人像自动抠图）
tests/pixel.mjs       像素流程 + 手机竖屏回归（不跑模型）
tests/pages.mjs       子路径部署回归（GitHub Pages /artforge/）
tests/stability.mjs   人像/通用切换、背景图↔纹理、历史回退
tests/skin.mjs        镭射箔灯位回归
```

## 验证

```bash
# 回归前先放一张人像到 tests/fixtures/portrait.jpg（未随仓库分发）
npm run build && node server.mjs &     # 本机预览
node tests/e2e.mjs                     # 拍摄 → 抠图 → 12 预设 → 底板 → 存档 → 出图
node tests/pixel.mjs                   # 像素预设 + 参数 + 网格 + 手机竖屏
node tests/stability.mjs               # 模型切换 + 背景恢复 + 历史回退
node tests/skin.mjs                    # 镭射箔：灯位与 WebGL / CSS 两种模式

# 子路径：模拟 GitHub Pages
BASE=/artforge/ npm run build
mkdir -p /tmp/artforge-pages && ln -sf "$PWD/dist" /tmp/artforge-pages/artforge
(cd /tmp/artforge-pages && python3 -m http.server 4191 --bind 127.0.0.1 &)
node tests/pages.mjs http://127.0.0.1:4191/artforge/

# 离线 IPA 自检（模拟器）：包内服务器、双模型、存储、像素引擎、摄像头
xcrun simctl launch booted com.rose5221.artforge -selftest
xcrun simctl launch booted com.rose5221.artforge -modeltest
```

截图落在 `/tmp/artforge-e2e/` 与 `/tmp/artforge-pixel/`。

## 说明

- 模型与运行时都放在 `public/` 下，运行时不访问任何外网；模型文件由 `scripts/fetch-model.mjs` 下载（也可手动放到 `public/models/`）。
- 模型推理需要跨源隔离（COOP/COEP），`server.mjs` 与 Vite 开发服务器都已带上；换别的静态服务器要自行补头。
- 只对用户自己上传的照片做处理；请勿拿他人肖像做未经许可的发布。
