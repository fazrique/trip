// Trip planner service worker: cache the app shell so it opens offline; network first for everything else.
const CACHE = "trip-v37";
const SHELL = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== "trip-tiles").map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (u.hostname === "tile.openstreetmap.org") { e.respondWith(caches.open("trip-tiles").then(c => c.match(e.request.url)).then(m => m || fetch(e.request))); return; }   // saved offline map first
  if (u.origin !== location.origin) return;   // never cache the sync/AI API
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request).then(m => m || caches.match("./index.html"))));
});
// Push alerts from the sync server: meet points, nudges
self.addEventListener("push", e => { let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Trip", { body: d.body || "", icon: "./icon-192.png", badge: "./icon-192.png", tag: d.tag || "trip", renotify: true, data: { url: d.url || "./" } })); });
self.addEventListener("notificationclick", e => { e.notification.close(); const url = new URL(e.notification.data?.url || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => { const c = cs.find(w => w.url.startsWith(self.registration.scope)); if (c) { c.navigate(url); return c.focus(); } return self.clients.openWindow(url); })); });
