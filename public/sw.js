/**
 * 康迹 PWA Service Worker（极简版）。
 * 应用本体是单文件离线应用，SW 只做两件事：
 * 1. 预缓存外壳资源，让已安装的 App 在弱网/断网时也能打开
 * 2. 页面导航网络优先、失败回退缓存（避免发新版后被旧缓存卡住）
 * 修改本文件后把 CACHE 版本号 +1，旧缓存会在 activate 时自动清理。
 */
const CACHE = 'kangji-pwa-v1';
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 第三方资源不接管
  if (url.pathname.startsWith('/api/')) return; // 同步接口永远走网络

  if (req.mode === 'navigate') {
    // 页面导航：网络优先，成功后刷新缓存；断网时回退缓存的外壳
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html').then((hit) => hit || caches.match('./'))),
    );
    return;
  }

  // 其他静态资源：缓存优先，未命中再取网络并写入缓存
  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
          return res;
        }),
    ),
  );
});
