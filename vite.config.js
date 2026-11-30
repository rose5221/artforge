import { defineConfig } from 'vite';
// COOP/COEP 换取 SharedArrayBuffer，让模型推理的多线程 WASM 可用。
const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
export default defineConfig({
  base: process.env.BASE || '/',
  server: { headers: isolation },
  preview: { headers: isolation },
  build: { outDir: 'dist', chunkSizeWarningLimit: 4000, cssMinify: 'esbuild' },
});
