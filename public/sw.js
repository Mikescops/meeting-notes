// 1. Adds the COOP/COEP headers a static host can't set, so speech recognition can use several threads.
// 2. Keeps a copy of the page's own files, so it opens offline. Models are cached by the page itself.
const CACHE = "shell-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET" || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    let res;
    try { res = await fetch(r); if (res.ok && !r.url.includes("/engine/")) c.put(r, res.clone()); }
    catch (err) { res = await c.match(r, { ignoreSearch: true }); if (!res) throw err; }
    const h = new Headers(res.headers);
    h.set("Cross-Origin-Opener-Policy", "same-origin");
    h.set("Cross-Origin-Embedder-Policy", "require-corp");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  })());
});
