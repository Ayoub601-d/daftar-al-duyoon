const CACHE_NAME = "daftar-al-duyoon-v13";
const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
const ASSETS = [
  "./",
  "./index.html",
  "./shop.html",
  "./subscription.html",
  "./styles.css?v=11",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./js/app.js?v=13",
  "./js/firebase-config.js?v=10",
  "./js/subscription.js?v=10",
  "./js/shop.js?v=13",
  "./js/i18n.js?v=1",
  FB + "firebase-app.js",
  FB + "firebase-auth.js",
  FB + "firebase-firestore.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(ASSETS.map((u) => cache.add(u).catch(() => null)))
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function cacheable(url) {
  if (url.origin === location.origin) return true;
  if (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) return true;
  return /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // لا نلمس POST ولا طلبات Firebase/Firestore/Auth الحيّة ولا الدومينات الأخرى
  if (req.method !== "GET" || !cacheable(url)) return;
  event.respondWith(
    fetch(req, url.origin === location.origin ? { cache: "no-cache" } : undefined)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("./index.html")))
  );
});
