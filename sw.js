const V='listo-v23';
const FILES=['./','index.html','style.css','app.js','questions.json','manifest.webmanifest?v=8','icon-chrono.svg','icon-chrono-192.png','icon-chrono-512.png','online.js','peerjs.min.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  // réseau d'abord (pour recevoir les nouvelles questions), cache en secours hors ligne
  e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{const c=r.clone();caches.open(V).then(x=>x.put(e.request,c));return r}).catch(()=>caches.match(e.request)));
});
