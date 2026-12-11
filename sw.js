const CACHE_NAME = 'ams-affiliate-v13';
const ASSETS_TO_CACHE = [
  '/',
  '/agent.html',
  '/agent.css',
  '/agent.js',
  '/manifest.json',
  '/icon.svg',
  '/icon-192.png',
  '/ge-wordmark.png',
  '/ge-logo-full.png',
  '/brand-ican.png',
  '/brand-hocmai.png',
  '/brand-funix.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.all(
        ASSETS_TO_CACHE.map(url => {
          return cache.add(url).catch(err => console.warn('SW failed to cache:', url));
        })
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  // Không bao giờ cache API (dữ liệu có đăng nhập, có thể dùng chung thiết bị) — ứng dụng tự giữ cache theo tài khoản.
  if (new URL(event.request.url).pathname.startsWith('/api/')) return;

  // NETWORK FIRST for everything — always try server first, fallback to cache
  event.respondWith(
    fetch(event.request).then((networkRes) => {
      // Update cache with fresh response
      if (networkRes.status === 200) {
        const resClone = networkRes.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, resClone);
        });
      }
      return networkRes;
    }).catch(() => {
      // Offline — serve from cache
      return caches.match(event.request).then((cachedRes) => {
        if (cachedRes) return cachedRes;
        // If HTML page not in cache, return index.html as fallback
        if (event.request.headers.get('accept') && event.request.headers.get('accept').includes('text/html')) {
          return caches.match('/agent.html');
        }
      });
    })
  );
});
