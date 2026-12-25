// Shows notifications, and lets the app open when the phone has no signal.
const CACHE = 'appaied-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/room/')) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(url.pathname, copy))); }
    return r;
  }).catch(async () => (await caches.match(url.pathname)) || Response.error()));
});
self.addEventListener('push', e => {
  let news = { title: 'AppAIed', body: 'Something needs you.' };
  try { news = e.data.json(); } catch { /* The plain words above still help. */ }
  e.waitUntil(self.registration.showNotification(String(news.title), { body: String(news.body), icon: '/icon-192.png', tag: String(news.title) + String(news.body) }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(all => {
    if (!all[0]) return self.clients.openWindow('/');
    all[0].postMessage('inbox');
    return all[0].focus();
  }));
});
