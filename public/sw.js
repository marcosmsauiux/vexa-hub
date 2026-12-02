const CACHE='vexa-hub-v0180-vexa';
const SHELL=['/','/vexa/vexa.css','/vexa/vexa-api.js','/vexa/vexa.js','/vexa/fonts/inter-latin-400-normal.woff2','/vexa/fonts/inter-latin-500-normal.woff2','/vexa/fonts/inter-latin-600-normal.woff2','/vexa/fonts/inter-latin-700-normal.woff2','/vexa/fonts/inter-latin-800-normal.woff2','/manifest.webmanifest','/icons/icon-192.png','/icons/icon-512.png'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{event.waitUntil(Promise.all([caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))),self.clients.claim()]));});
self.addEventListener('fetch',event=>{
  const req=event.request; const url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;
  if(req.mode==='navigate'){
    event.respondWith(fetch(req).then(r=>{const copy=r.clone();const key='/';caches.open(CACHE).then(c=>c.put(key,copy));return r;}).catch(()=>caches.match('/')));return;
  }
  event.respondWith(caches.match(req).then(hit=>hit||fetch(req).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(req,copy));}return r;})));
});
self.addEventListener('push',event=>{
  let payload={};
  try{payload=event.data?.json()||{};}catch{payload={body:event.data?.text()||''};}
  const title=payload.title||'VEXA HUB';
  const options={body:payload.body||'',icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',tag:payload.tag||undefined,renotify:Boolean(payload.tag),data:payload.data||{url:'/'}};
  event.waitUntil(self.registration.showNotification(title,options));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL(event.notification?.data?.url||'/',self.location.origin).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(clients=>{
    for(const client of clients){if('focus'in client){client.navigate?.(target);return client.focus();}}
    return self.clients.openWindow?self.clients.openWindow(target):undefined;
  }));
});
