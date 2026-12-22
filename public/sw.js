// Talon's service worker: the app opens without a connection, and opens fast.
// Pages come from the network first, so a fix reaches people at once; the
// stored copy is only for when there is no network. Never the API, never other sites.
const CACHE = "talon-v2", MOST = 160; // Files kept: about two versions of the app.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })())
);
/** Each version brings new files under new names, so the oldest are let go. */
const keep = async (cache, request, response) => {
  await cache.put(request, response);
  const kept = await cache.keys();
  for (const old of kept.slice(0, Math.max(0, kept.length - MOST))) await cache.delete(old);
};
self.addEventListener("fetch", (event) => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/") || url.pathname === "/apk") return;
  if (url.pathname.startsWith("/_next/static/") || /\.(png|woff2?)$|^\/coins\//.test(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(async (cache) => {
      const kept = await cache.match(request);
      if (kept) return kept;
      const response = await fetch(request);
      if (response.ok) await keep(cache, request, response.clone());
      return response;
    }));
  } else if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(async (response) => {
      if (response.ok) await keep(await caches.open(CACHE), request, response.clone());
      return response;
    }).catch(async () => (await caches.match(request)) || (await caches.match("/")) || Response.error()));
  }
});
