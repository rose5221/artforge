#!/bin/bash
# 双击启动造物装置：没有构建过就先构建，然后开本地服务器并打开浏览器。
cd "$(dirname "$0")" || exit 1
if [ ! -d node_modules ]; then
  echo "首次启动，正在安装依赖…"
  npm install || { echo "依赖安装失败，请检查网络与 Node 版本"; read -r; exit 1; }
fi
if [ ! -f dist/index.html ]; then
  echo "首次启动，正在构建…"
  npx vite build || { echo "构建失败，请检查 Node 是否安装"; read -r; exit 1; }
fi
node scripts/fetch-model.mjs || { echo "模型还没就绪，抠图会不可用。"; }
echo "启动中… 浏览器会自动打开。关闭这个窗口即停止服务。"
OPEN_BROWSER=1 node server.mjs
