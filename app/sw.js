// Service worker template. vite.config.ts fills in the build version and app shell list at build
// time and emits it as /sw.js; the dev server never registers it.
//
//   app shell (html, hashed js/css, icons)   precached per build, served from cache
//   city data (/data/*.json)                 cached per build on first use, served from cache
//   basemap style and tile index             network first, cache when offline
//   tiles, fonts, sprites, Commons photos,   cache first, oldest entries trimmed past a cap
//   walking routes

const VERSION = "__VERSION__";
const SHELL = __SHELL__;
const SHELL_CACHE = `shell-${VERSION}`;
const DATA_CACHE = `data-${VERSION}`;
const MAP_CACHE = "map";
const PHOTO_CACHE = "photos";
const CAPS = { [MAP_CACHE]: 1000, [PHOTO_CACHE]: 400 };
const KEEP = new Set([SHELL_CACHE, DATA_CACHE, MAP_CACHE, PHOTO_CACHE]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Where a request is kept and how it is served; null leaves it to the network. */
function route(req) {
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    // Only app pages get the app; a link straight to a file (a photo credit, a data file) gets the file.
    if (req.mode === "navigate" && (url.pathname === "/index.html" || !/\.\w+$/.test(url.pathname))) return { cache: SHELL_CACHE, serve: appPage };
    if (url.pathname.startsWith("/data/")) return { cache: DATA_CACHE, serve: cacheFirst };
    return { cache: SHELL_CACHE, serve: shell };
  }
  if (url.host === "tiles.openfreemap.org") {
    // The style and tile index name the current tile set, so they stay fresh while online.
    const fresh = url.pathname.startsWith("/styles/") || !/\.(pbf|png|json)$/.test(url.pathname);
    return { cache: MAP_CACHE, serve: fresh ? networkFirst : cacheFirst };
  }
  if (url.host === "upload.wikimedia.org") return { cache: PHOTO_CACHE, serve: cacheFirst };
  // Street routes for a trip's walks: the same stops give the same route, so keep them for offline.
  if (url.host === "routing.openstreetmap.de") return { cache: MAP_CACHE, serve: cacheFirst };
  return null;
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const r = route(event.request);
  if (r) event.respondWith(r.serve(r.cache, event.request));
});

// The first visit fetched the city files and the first map view before this worker took control;
// the page hands their URLs over so a second launch works offline. Most come from the HTTP cache.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "keep" || !Array.isArray(event.data.urls)) return;
  const kept = event.data.urls.map((u) => {
    const req = new Request(u);
    const r = route(req);
    if (!r || r.serve === shell || r.serve === appPage) return null;
    return caches.open(r.cache).then((c) => c.match(req, { ignoreVary: true }).then((hit) => hit || c.add(req).catch(() => {})));
  });
  event.waitUntil(Promise.all(kept));
});

async function appPage(name, req) {
  return (await caches.match("/index.html", { cacheName: name, ignoreVary: true })) || fetch(req);
}

async function shell(name, req) {
  return (await caches.match(req, { cacheName: name, ignoreVary: true })) || fetch(req);
}

async function cacheFirst(name, req) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    await cache.put(req, res.clone());
    trimSoon(name);
  }
  return res;
}

/** Fresh from the network, but a saved copy wins after `patience` ms, so a weak hotel or train
 *  connection never holds the whole map on a style request. The late response still refreshes the cache. */
async function networkFirst(name, req, patience = 2500) {
  const cache = await caches.open(name);
  const network = fetch(req).then(async (res) => {
    if (res.ok) await cache.put(req, res.clone());
    return res;
  });
  const hit = await cache.match(req, { ignoreVary: true });
  if (!hit) return network;
  const late = new Promise((ok) => setTimeout(() => ok(hit), patience));
  return Promise.race([network.catch(() => hit), late]);
}

const trimming = new Set();
function trimSoon(name) {
  const cap = CAPS[name];
  if (!cap || trimming.has(name)) return;
  trimming.add(name);
  setTimeout(async () => {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - cap)).map((k) => cache.delete(k)));
    trimming.delete(name);
  }, 5000);
}
