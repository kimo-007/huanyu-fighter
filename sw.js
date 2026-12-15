/* 幻羽格斗 PWA Service Worker：离线可玩 + 二次打开秒开
 *
 * 缓存策略
 *   - 页面导航（index.html）：网络优先，断网回落缓存 → 改版能及时生效，断网也能进
 *   - 静态资源（css/js/图集/字体/图标）：缓存优先 → 秒开；这些地址都带 ?v= 版本号，改版换号即自动失效
 *
 * 改版必做：① 重跑 work/make_precache.py 重新生成 precache.json
 *           ② 把下面 CACHE 的版本号 +1（否则老玩家会一直吃旧缓存）
 */
const CACHE = 'huanyu-pwa-v10';

const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

/* 逐个写入缓存：个别文件 404 也不影响整体安装 */
async function putAll(cache, urls, cacheMode) {
  await Promise.allSettled(urls.map(async (u) => {
    const req = new Request(u, { cache: cacheMode });
    if (await cache.match(req)) return;
    await cache.add(req);
  }));
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await putAll(cache, SHELL, 'reload');
    // 整套资源清单（work/make_precache.py 生成）：首访就把 UI 框、字体、图集全部收进缓存
    let listed = false;
    try {
      const res = await fetch('./precache.json', { cache: 'reload' });
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list) && list.length) { await putAll(cache, list, 'reload'); listed = true; }
      }
    } catch (err) { /* 没有清单就退回下面的 index.html 解析 */ }
    // 兜底：把 index.html 里引用的 css / js / 图标（含 ?v=）预缓存
    if (!listed) {
      try {
        const html = await (await fetch('./index.html', { cache: 'reload' })).text();
        const refs = [...html.matchAll(/(?:src|href)\s*=\s*"([^"]+)"/g)].map((m) => m[1])
          .filter((u) => u && !u.startsWith('data:') && !/^[a-z]+:/i.test(u));
        await putAll(cache, [...new Set(refs)], 'reload');
      } catch (err) { /* 预缓存失败不阻塞安装，运行时仍会按需缓存 */ }
    }
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();   // 立刻接管当前页面，首访也能开始缓存
  })());
});

/* 页面把“本次已加载的资源”发过来预热（首访时 SW 还没接管，那些请求不会被缓存） */
self.addEventListener('message', (e) => {
  const d = e.data;
  if (!d || d.type !== 'warm' || !Array.isArray(d.urls)) return;
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await putAll(cache, d.urls, 'no-cache');
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;      // 不接管跨域请求
  if (url.pathname.endsWith('/sw.js')) return;           // SW 自身不缓存

  // 页面导航：网络优先 → 失败回落缓存
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const net = await fetch(req);
        if (net && net.ok) cache.put('./index.html', net.clone());
        return net;
      } catch (err) {
        return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
      }
    })());
    return;
  }

  // 静态资源：缓存优先 → 未命中再联网并写入缓存
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    if (hit) return hit;
    try {
      const net = await fetch(req);
      if (net && net.ok) cache.put(req, net.clone());
      return net;
    } catch (err) {
      return (await cache.match(req, { ignoreSearch: true })) || Response.error();
    }
  })());
});
