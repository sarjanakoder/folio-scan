/* Increment VERSION whenever shipping a changed shell or dependency. */
const VERSION = '1.0.1';
const PREFIX = 'folio-scan:' + self.registration.scope + ':';
const CACHE = PREFIX + VERSION;
const FILES = ['index.html', 'styles.css', 'app.js', 'manifest.json', 'vision-worker.js',
  'camera.js', 'crop.js', 'export.js', 'icons.js', 'imaging.js', 'store.js',
  'opencv.js', 'pdf-lib.min.js', 'icon-192.png', 'icon-512.png',
  'maskable-512.png', 'apple-touch.png'];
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
