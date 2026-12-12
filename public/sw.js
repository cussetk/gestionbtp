/*
 * Service worker — V1 « consultation hors-ligne ».
 *  - Fichiers de l'application (JS/CSS/icônes) : en cache, chargement instantané.
 *  - Pages : réseau d'abord ; sans réseau, dernière version consultée, sinon page « hors ligne ».
 *  - Les enregistrements (POST) ne passent jamais par le cache.
 * Le cache est vidé à la déconnexion (données clients sur le téléphone).
 */
// v3 : le manifeste n'est plus mis en cache (sinon l'ancien restait servi et l'installation échouait).
const VERSION = "v3";
/** Fichiers gardés au plus (les anciennes versions de l'application s'accumulent sinon). */
const STATIC_MAX = 300;
const STATIC_CACHE = `static-${VERSION}`;
const PAGES_CACHE = `pages-${VERSION}`;
const OFFLINE_URL = "/hors-ligne";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll([OFFLINE_URL, "/icon-192.png", "/icon-512.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.endsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "clear-cache") {
    event.waitUntil(caches.delete(PAGES_CACHE));
  }
});

async function trim(cache) {
  // Seuls les fichiers versionnés de Next.js sont élagués (la page hors ligne et les icônes restent).
  const keys = (await cache.keys()).filter((k) => new URL(k.url).pathname.startsWith("/_next/static/"));
  if (keys.length > STATIC_MAX) await Promise.all(keys.slice(0, keys.length - STATIC_MAX).map((k) => cache.delete(k)));
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Fichiers versionnés de Next.js : immuables → cache d'abord.
  if (url.pathname.startsWith("/_next/static/") || /\.(png|ico|svg)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(STATIC_CACHE).then((c) => c.put(req, copy).then(() => trim(c)));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Pages HTML : réseau d'abord, repli sur la dernière version vue.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && res.type === "basic") {
            const copy = res.clone();
            caches.open(PAGES_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(req)) || (await caches.match(OFFLINE_URL))),
    );
  }
});
