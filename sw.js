// Offline-Fähigkeit: erst das Netz (neue Versionen kommen sofort), sonst der Zwischenspeicher.
const CACHE = 'culina-0.25.0';

const ASSETS = ['./', './index.html', './passwort.html', './js/reset.js', './manifest.webmanifest', './css/app.css', './js/boot.js', './js/app.js', './js/ai.js', './js/db.js', './js/images.js', './js/titelbild.js', './js/icons.js', './js/catalog.js', './js/books.js', './js/tracker.js', './js/barcode.js', './js/i18n.js', './js/i18n-pl.js', './js/i18n-tr.js', './js/exchange.js', './js/friends.js', './js/friends-net.js', './js/account.js', './js/account-net.js', './js/tour.js', './js/kochen.js', './js/mengen.js', './js/quelle.js', './js/firebase.js', './js/crypto.js', './js/firebase-config.js', './js/vendor/qrcode.mjs', './fonts/bricolage.woff2', './img/shelf-plank.jpg', './img/book-terracotta.jpg', './img/book-olive.jpg', './img/book-navy.jpg', './img/book-plum.jpg', './img/book-ochre.jpg', './img/book-espresso.jpg', './img/book-sage.jpg', './img/book-burgundy.jpg', './img/empty-recipes.jpg', './img/empty-shelf.jpg', './img/empty-shop.jpg', './img/empty-friends.jpg', './img/fit-water.jpg', './icons/icon-192.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Das Fenster behält die Eingabe für boot.js. Zum Host und beim
  // Offline-Nachschlagen verwenden wir nur die bereinigte Adresse.
  const shareKeys = [...url.searchParams.keys()].filter(k => k.startsWith('share-'));
  for (const key of shareKeys) url.searchParams.delete(key);
  e.respondWith((async () => {
    try {
      // no-cache: immer beim Server nachfragen (ETag, kostet kaum etwas), nie veraltete Dateien
      // aus dem Browser-Zwischenspeicher nehmen. Sonst kommen Updates bis zu 10 Minuten zu spät.
      const res = await fetch(new Request(url.href, { cache: 'no-cache', credentials: 'same-origin' }));
      if (res.ok && !url.searchParams.has('oobCode') && !shareKeys.length) { const c = await caches.open(CACHE); c.put(e.request, res.clone()); }
      return res;
    } catch {
      return (await caches.match(url.href, { ignoreSearch: true })) || (await caches.match('./index.html'));
    }
  })());
});
