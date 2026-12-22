// ทำให้ติดตั้งเว็บเป็นแอปได้ และมีหน้าบอกเมื่อเน็ตหลุด
// ไม่เก็บหน้าเว็บหรือข้อมูลบัญชีไว้ในเครื่อง ทุกครั้งที่เปิดจึงได้ของล่าสุดเสมอ
const CACHE = "rta-offline-1";
const FILES = ["/offline.html", "/icons/icon-192.png"];
self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const path = new URL(e.request.url).pathname;
  if (e.request.mode === "navigate" && path === "/") e.respondWith(fetch(e.request).catch(() => caches.match("/offline.html")));
  else if (path === "/icons/icon-192.png") e.respondWith(fetch(e.request).catch(() => caches.match(path)));
});
