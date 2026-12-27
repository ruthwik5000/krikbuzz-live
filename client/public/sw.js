const SHELL = 'krikbuzz-shell-v2';
const SCORECARD = 'krikbuzz-scorecard-v2';
self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(['/','/manifest.webmanifest'])));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => ![SHELL, SCORECARD].includes(key)).map(key => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method === 'GET' && url.pathname === '/api/matches/demo/scorecard') {
    event.respondWith(fetch(event.request).then(response => {
      if (response.ok) caches.open(SCORECARD).then(cache => cache.put(event.request, response.clone()));
      return response;
    }).catch(async () => (await caches.match(event.request)) || new Response(JSON.stringify({ error: 'No saved scorecard yet' }), { status: 503, headers: { 'Content-Type': 'application/json' } })));
    return;
  }
  if (event.request.method === 'GET' && url.origin === self.location.origin && url.pathname === '/') {
    event.respondWith(fetch(event.request).catch(() => caches.match('/')));
    return;
  }
  if (event.request.method === 'GET' && url.origin === self.location.origin && url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.open(SHELL).then(async cache => {
      const saved = await cache.match(event.request);
      if (saved) return saved;
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    }));
  }
});
