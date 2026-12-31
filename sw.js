/* Deppo service worker: önce internetten en yeni sürüm, internet yoksa kayıtlı kopya */
const SURUM = "deppo-14";
const DOSYALAR = ["./", "index.html", "app.js", "depo3d.js", "vendor/firebase.js", "vendor/three.js", "modeller/raf.glb", "modeller/koli.glb",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-180.png"];
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(SURUM).then((c) => c.addAll(DOSYALAR.map((d) => new Request(d, { cache: "reload" }))))); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== SURUM && /^(macar-depo|deppo)-/.test(x)).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  if (new URL(req.url).searchParams.has("surumbak")) return;   // sürüm denetimi: doğrudan internetten
  e.respondWith(
    fetch(req, { cache: "no-cache" }).then((r) => { if (r.ok) { const k = r.clone(); caches.open(SURUM).then((c) => c.put(req, k)); } return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((x) => x || caches.match("index.html")))
  );
});
