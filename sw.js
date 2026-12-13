const C='m10-86bce25750';
const F=['./','./fb/firebase-app-compat.js','./fb/firebase-auth-compat.js','./fb/firebase-firestore-compat.js','./manifest.webmanifest','./icon-192.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url);
 if(r.method!=='GET'||u.origin!==location.origin)return;
 if(u.pathname.includes('/fb/')){e.respondWith(caches.match(r).then(x=>x||fetch(r)));return}
 e.respondWith(fetch(r).then(x=>{if(x.ok){const c=x.clone();caches.open(C).then(k=>k.put(r.mode==='navigate'?'./':r,c))}return x})
  .catch(()=>caches.match(r.mode==='navigate'?'./':r,{ignoreSearch:true})));
});
