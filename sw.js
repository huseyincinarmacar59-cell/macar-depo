/* Deppo service worker: önce internetten en yeni sürüm, internet yoksa kayıtlı kopya */
const SURUM = "deppo-15";
const DOSYALAR = ["./", "index.html", "app.js", "bildirim.js", "depo3d.js", "vendor/firebase.js", "vendor/three.js", "modeller/raf.glb", "modeller/koli.glb",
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

/* ---- bildirimler ---- */
self.addEventListener("push", (e) => {
  let v = {}; try { v = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(v.baslik || "Deppo", { body: v.metin || "", tag: v.etiket || undefined, icon: "icons/icon-192.png", lang: "tr", data: { ilac: v.ilac || null } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const ilac = e.notification.data && e.notification.data.ilac;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((l) => {
    const c = l.find((x) => { const y = new URL(x.url).pathname; return y.startsWith(new URL(self.registration.scope).pathname) && !/admin|patron/.test(y); });
    if (c) return c.focus().then((w) => { if (ilac) (w || c).postMessage({ ilac }); });
    return self.clients.openWindow(ilac ? "./?ilac=" + encodeURIComponent(ilac) : "./");
  }));
});
