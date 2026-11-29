// Offline support: same-origin GETs are served network-first and cached, so the app opens without
// connection after a first visit. On a weak network the cached copy is used after 4 s.
// API calls to other hosts (Claude, Open Food Facts, recipe reader) are never cached.
const CACHE = "nabooru-v1";
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(["./", "./index.html", "./manifest.webmanifest"]))); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

// a new page lists its main code files: drop the cached main files it no longer uses
async function prune(html) {
  const keep = new Set(html.match(/assets\/index-[\w-]+\.(?:js|css)/g) || []);
  if (!keep.size) return;
  const c = await caches.open(CACHE);
  for (const req of await c.keys()) {
    const m = new URL(req.url).pathname.match(/assets\/index-[\w-]+\.(?:js|css)$/);
    if (m && !keep.has(m[0])) await c.delete(req);
  }
}
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  const net = fetch(req).then(async res => {
    // an old code file removed by an update: serve the copy kept in the cache if there is one
    if (!res.ok) return (await caches.match(req)) || res;
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy));
      if (req.mode === "navigate") res.clone().text().then(prune).catch(() => {});
    }
    return res;
  });
  const cached = () => caches.match(req).then(r => r || (req.mode === "navigate" ? caches.match("./index.html") : undefined));
  const slow = new Promise(r => setTimeout(r, 4000)).then(cached);
  e.respondWith(Promise.race([net.catch(cached), slow.then(r => r || net)]).then(r => r || net).catch(() => cached()));
});
