/**
 * Vite 构建配置：常规多文件产物（JS/CSS 按需分包），首屏只加载应用代码，
 * OCR / PDF / ECharts 等重库通过动态 import 拆成独立 chunk，用到时才下载；
 * 开发模式把 /api 代理到本地同步服务（node server/index.mjs，8787 端口）。
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2018',
    cssCodeSplit: false,
    chunkSizeWarningLimit: 4000,
  },
});
