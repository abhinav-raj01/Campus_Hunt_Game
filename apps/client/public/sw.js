// Minimal service worker: app shell works offline; model and wasm are cached once, then served from cache.
const SHELL = "campus-shell-v1",
  HEAVY = "campus-heavy-v1";
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(["./", "icon.svg"]).catch(() => {})));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) =>
        Promise.all(ks.filter((k) => ![SHELL, HEAVY].includes(k)).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const req = e.request,
    url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/"))
    return;
  const heavy = /\/(models|mediapipe)\//.test(url.pathname);
  e.respondWith(
    (async () => {
      const cache = await caches.open(heavy ? HEAVY : SHELL);
      const hit = await cache.match(req);
      if (heavy && hit) return hit; // cache-first for the big files
      try {
        const res = await fetch(req);
        const ct = res.headers.get("content-type") || "";
        if (res.ok && !(heavy && ct.includes("text/html"))) cache.put(req, res.clone());
        return res;
      } catch {
        return hit || (req.mode === "navigate" ? cache.match("./") : Response.error());
      }
    })(),
  );
});
