// Offline-Fähigkeit: erst das Netz (neue Versionen kommen sofort), sonst der Zwischenspeicher.
const CACHE = 'culina-0.8.0';
const ASSETS = ['./', './index.html', './manifest.webmanifest', './css/app.css', './js/app.js', './js/ai.js', './js/db.js', './js/images.js', './js/icons.js', './js/catalog.js', './js/books.js', './js/i18n.js', './js/exchange.js', './fonts/bricolage.woff2', './icons/icon-192.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request);
      if (res.ok) { const c = await caches.open(CACHE); c.put(e.request, res.clone()); }
      return res;
    } catch {
      return (await caches.match(e.request, { ignoreSearch: true })) || (await caches.match('./index.html'));
    }
  })());
});
