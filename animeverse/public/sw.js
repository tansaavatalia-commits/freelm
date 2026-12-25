// Service worker: niente dati personali né video in cache. Solo asset statici versionati, illustrazioni e la pagina offline.
const V = "av-1", STATIC = `${V}-static`, ART = `${V}-art`;
self.addEventListener("install", (e) => e.waitUntil(caches.open(STATIC).then((c) => c.addAll(["/offline", "/icons/icon-192.png"])).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => !x.startsWith(V)).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
const trim = async (name, max) => { const c = await caches.open(name), k = await c.keys(); await Promise.all(k.slice(0, Math.max(0, k.length - max)).map((r) => c.delete(r))); };
async function cacheFirst(req, name, max) {
  const c = await caches.open(name), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) { await c.put(req, r.clone()); void trim(name, max); }
  return r;
}
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.startsWith("/_next/static/") || u.pathname.startsWith("/icons/")) e.respondWith(cacheFirst(e.request, STATIC, 200));
  else if (u.pathname.startsWith("/art/")) e.respondWith(cacheFirst(e.request, ART, 300));
  else if (e.request.mode === "navigate") e.respondWith(fetch(e.request).catch(async () => (await caches.match("/offline")) ?? Response.error()));
});
