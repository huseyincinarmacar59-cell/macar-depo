/* Deppo bildirimleri: telefon uygulaması ve yönetim paneli ortak kullanır.
   İşlem yapılınca kaydın numarası kuyruğa girer; internet varken sunucuya gider, sunucu abonelere yollar. */
const SUNUCU = "https://deppo-bildirim.huseyincinarmacar59.workers.dev";
const ANAHTAR = "BHCHgzn3iNeROuqqp43K1ewsStaNBJZQycs-sDwnNnPRUorsoIuCSfMd51cZhhjdOaf9AKn6jvV6AUJB0nmi3lg";
const KUYRUK = "md_bildirim_kuyruk";
const oku = () => { try { return JSON.parse(localStorage.getItem(KUYRUK)) || []; } catch (e) { return []; } };
const yaz = (l) => { try { localStorage.setItem(KUYRUK, JSON.stringify(l.slice(-50))); } catch (e) {} };
let auth = null, gidiyor = false;
export function bildirimKur(a) { auth = a; gonder(); window.addEventListener("online", () => gonder()); }
export function kuyrugaEkle(dukkan, hareket) { if (dukkan && hareket) yaz([...oku(), { d: dukkan, h: hareket, t: Date.now() }]); }
async function istek(yol, govde) {
  const jeton = await auth.currentUser.getIdToken();
  return fetch(SUNUCU + yol, { method: "POST", keepalive: true, headers: { Authorization: "Bearer " + jeton, "Content-Type": "application/json" }, body: JSON.stringify(govde) });
}
export async function gonder() {
  if (gidiyor || !auth || !auth.currentUser || !navigator.onLine) return;
  gidiyor = true;
  try {
    for (const k of oku()) {
      let bitti = Date.now() - k.t > 864e5;
      if (!bitti) {
        // 404: kayıt daha sunucuya ulaşmamış, sonra yine dene. 5xx: geçici sorun.
        const r = await istek("/islem", { dukkan: k.d, hareket: k.h });
        bitti = r.status !== 404 && r.status < 500;
      }
      if (bitti) yaz(oku().filter((x) => x.h !== k.h));
    }
  } catch (e) {} finally { gidiyor = false; }
}
export const dene = (dukkan) => istek("/dene", { dukkan }).then((r) => r.ok);

/* ---- bu telefonun aboneliği ---- */
export function destek() {
  if (window.MacarAndroid) return "apk";
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "var";
  return /iPhone|iPad/.test(navigator.userAgent) ? "ana-ekran" : "yok";
}
const ham = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const kisa = (a) => { const j = a.toJSON(); return { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }; };
export async function abonelik(iste) {
  const sw = await navigator.serviceWorker.ready;
  let a = await sw.pushManager.getSubscription();
  if (!a && iste) a = await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: ham(ANAHTAR) });
  return a ? kisa(a) : null;
}
export async function abonelikBitir() {
  try { const a = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (a) await a.unsubscribe(); } catch (e) {}
}
