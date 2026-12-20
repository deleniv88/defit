/* Service worker: app shell offline, always-fresh HTML when online. Bump VERSION after each deploy if assets change. */
const VERSION="defit-v6";
const SHELL=["/","/manifest.webmanifest","/icons/icon-192.png","/icons/icon-512.png","/icons/apple-touch-icon.png"];
self.addEventListener("install",e=>{ e.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())); });
self.addEventListener("activate",e=>{ e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });
self.addEventListener("fetch",e=>{
  const r=e.request; if(r.method!=="GET") return;
  const u=new URL(r.url);
  if(u.hostname.endsWith("supabase.co")) return;                       // data: never cache
  if(r.mode==="navigate"){                                              // HTML: network first
    const key="/";
    e.respondWith(fetch(r).then(res=>{ if(res.ok){ const c=res.clone(); caches.open(VERSION).then(x=>x.put(key,c)); } return res; }).catch(()=>caches.match(key)));
    return;
  }
  if(u.origin===location.origin||u.hostname.endsWith("fonts.googleapis.com")||u.hostname.endsWith("fonts.gstatic.com")){
    e.respondWith(caches.match(r).then(hit=>{ const net=fetch(r).then(res=>{ if(res.ok||res.type==="opaque"){ const c=res.clone(); caches.open(VERSION).then(x=>x.put(r,c)); } return res; }).catch(()=>hit); return hit||net; }));
  }
});

/* Push reminders */
self.addEventListener("push",e=>{
  let d={};try{d=e.data?e.data.json():{}}catch(_){d={body:e.data&&e.data.text()}}
  e.waitUntil(self.registration.showNotification(d.title||"DeFit",{body:d.body||"",tag:d.tag||"defit",renotify:true,icon:"/icons/icon-192.png",badge:"/icons/icon-192.png",data:{url:d.url||"/"}}));
});
self.addEventListener("notificationclick",e=>{
  e.notification.close();
  const url=(e.notification.data&&e.notification.data.url)||"/";
  e.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(ws=>{for(const w of ws){if("focus" in w)return w.focus()}return clients.openWindow(url)}));
});
