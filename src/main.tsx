/**
 * 应用入口：把根组件挂载到 index.html 的 #root 节点上。
 * 渲染链路：index.html → main.tsx → App.tsx（状态中枢）→ 各页面组件。
 * StrictMode 是 React 的开发辅助模式，会双调用组件函数来提前暴露副作用问题。
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

// PWA：生产环境注册 Service Worker（安装后离线兜底），失败静默忽略
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
