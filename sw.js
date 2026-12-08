/* Increment VERSION whenever shipping a changed shell or dependency. */
const VERSION = '1.0.0';
const PREFIX = 'folio-scan:' + self.registration.scope + ':';
const CACHE = PREFIX + VERSION;
const FILES = ['index.html', 'styles.css', 'app.js', 'manifest.json', 'vision-worker.js',
  'js/camera.js', 'js/crop.js', 'js/export.js', 'js/icons.js', 'js/imaging.js', 'js/store.js',
  'vendor/opencv.js', 'vendor/pdf-lib.min.js', 'icons/icon-192.png', 'icons/icon-512.png',
  'icons/maskable-512.png', 'icons/apple-touch.png'];
const local = file => new URL(file, self.registration.scope).href;
self.addEventListener('install', event => {
  // addAll fails the whole install when any dependency can't be cached.
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(file => new Request(local(file), {cache: 'reload'})))));
});
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (event.request.mode === 'navigate') return (await cache.match(local('index.html'))) || fetch(event.request);
    return (await cache.match(event.request)) || fetch(event.request);
  })());
});
