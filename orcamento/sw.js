/* Cache para abrir sem internet. Mude a versão quando publicar arquivos novos. */
const C = 'orc-v3';
const F = ['./', './index.html', './app.css', './app.js', './manifest.webmanifest', './icon-192.png', './seed.js', '../fb/firebase-app-compat.js', '../fb/firebase-auth-compat.js', '../fb/firebase-firestore-compat.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(F)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  // rede primeiro (pega a versão nova), cache se estiver sem internet
  e.respondWith(fetch(r).then(x => { if (x.ok) { const c = x.clone(); caches.open(C).then(k => k.put(r, c)); } return x; })
    .catch(() => caches.match(r, {ignoreSearch: true}).then(x => x || (r.mode === 'navigate' ? caches.match('./') : undefined))));
});
