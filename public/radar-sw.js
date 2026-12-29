// Dedicated scope; never intercepts website navigation or library service worker requests.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{let data={};try{data=event.data?.json()||{}}catch{}const count=Number(data.count)||1;event.waitUntil(self.registration.showNotification('رادار مسار',{body:'لديك '+Math.max(1,Math.min(999,count))+' مستجدات دراسية. افتح الرادار للاطلاع.',tag:'masar-radar',data:{target:'/radar.html'}}));});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of clients){if(new URL(client.url).origin===self.location.origin&&new URL(client.url).pathname==='/radar.html')return client.focus()}return self.clients.openWindow('/radar.html')})());});
