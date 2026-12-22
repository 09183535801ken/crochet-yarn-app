// Keeps a full copy of the app on the device. Records are not stored here.
const V='cy-1.0.0',FILES=['./','index.html','style.css','store.js','export.js','app.js','manifest.webmanifest','vendor/jspdf.js','vendor/autotable.js','vendor/fflate.js','fonts/figtree-latin.woff2','fonts/figtree-latin-ext.woff2','fonts/oleo-latin.woff2','fonts/oleo-latin-ext.woff2','img/logo.webp','img/girl.webp','img/icon-180.png','img/icon-192.png','img/icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'}))))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('cy-')&&x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('message',e=>{if(e.data==='go')self.skipWaiting()});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
 e.respondWith(caches.open(V).then(async c=>(await c.match(e.request.mode==='navigate'?'./':e.request,{ignoreSearch:true}))||fetch(e.request)))});
