/* Deppo bildirim sunucusu (Cloudflare Worker, KV bağı: KV)
   Telefon bir işlem yapınca yalnızca kaydın numarasını gönderir. Sunucu kaydı, gönderen telefonun
   kendi Firebase girişiyle okur (kurallar geçerli), metni kendisi yazar ve dükkanın abonelerine yollar.
   Sunucuda dükkan verisi tutulmaz; KV'de yalnızca bildirim imza anahtarı durur. */
const KOK = "https://firestore.googleapis.com/v1/projects/macar-stok/databases/(default)/documents/";
const IZINLI = "https://huseyincinarmacar59-cell.github.io";
const ILETISIM = IZINLI + "/macar-depo/";
const SUNUCULAR = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
const te = new TextEncoder();
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const birlestir = (...l) => { const r = new Uint8Array(l.reduce((a, x) => a + x.length, 0)); let o = 0; for (const x of l) { r.set(x, o); o += x.length; } return r; };
const sayi = (n) => Number(n || 0).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const duzAd = (s) => { s = String(s || ""); return (s === s.toLocaleUpperCase("tr-TR") ? s.toLocaleLowerCase("tr-TR").replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toLocaleUpperCase("tr-TR")) : s).trim(); };

/* ---- Firestore (REST) ---- */
function coz(v) {
  if (!v) return null;
  if ("mapValue" in v) return alanlar(v.mapValue);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(coz);
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("nullValue" in v) return null;
  return Object.values(v)[0];
}
const alanlar = (d) => Object.fromEntries(Object.entries((d && d.fields) || {}).map(([k, v]) => [k, coz(v)]));
async function oku(yol, jeton) {
  const r = await fetch(KOK + yol, { headers: { Authorization: "Bearer " + jeton } });
  if (!r.ok) throw Object.assign(new Error("firestore"), { kod: r.status });
  return r.json();
}

/* ---- imza anahtarı: ilk çalışmada bir kere üretilir ---- */
let vapid = null;
async function anahtar(env) {
  if (vapid) return vapid;
  let k = await env.KV.get("vapid", "json");
  if (!k) {
    const c = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    k = { jwk: await crypto.subtle.exportKey("jwk", c.privateKey), acik: b64(await crypto.subtle.exportKey("raw", c.publicKey)) };
    await env.KV.put("vapid", JSON.stringify(k));
  }
  vapid = { acik: k.acik, gizli: await crypto.subtle.importKey("jwk", k.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]) };
  return vapid;
}
async function vapidBaslik(v, endpoint) {
  const g = b64(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))) + "." +
    b64(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: ILETISIM })));
  return `vapid t=${g}.${b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, v.gizli, te.encode(g)))}, k=${v.acik}`;
}
/* ---- Web Push şifreleme (RFC 8291, aes128gcm) ---- */
async function hkdf(tuz, ikm, info, n) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: tuz, info }, k, n * 8));
}
async function sifrele(metin, p256dh, auth) {
  const ua = unb64(p256dh), gizliAuth = unb64(auth);
  const cift = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const acik = new Uint8Array(await crypto.subtle.exportKey("raw", cift.publicKey));
  const uaK = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ortak = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaK }, cift.privateKey, 256));
  const ikm = await hkdf(gizliAuth, ortak, birlestir(te.encode("WebPush: info\0"), ua, acik), 32);
  const tuz = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(tuz, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(tuz, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const govde = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, birlestir(te.encode(metin), new Uint8Array([2]))));
  return birlestir(tuz, new Uint8Array([0, 0, 16, 0, acik.length]), acik, govde);
}
async function yolla(v, a, yuk) {
  const r = await fetch(a.endpoint, {
    method: "POST", body: await sifrele(JSON.stringify(yuk), a.p256dh, a.auth),
    headers: { Authorization: await vapidBaslik(v, a.endpoint), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high" }
  });
  return r.status;
}

/* ---- metinler ---- */
function islemMetni(h) {
  const m = `${sayi(h.miktar)} ${h.birim || ""}`.trim(), d = duzAd(h.depoAd), kim = h.kim || "Biri";
  switch (h.tur) {
    case "giris": return [`${h.ilacAd}: ${m} girdi`, `${d} · ${kim} · yeni stok ${sayi(h.sonraki)}`];
    case "cikis": return [`${h.ilacAd}: ${m} çıktı`, `${d} · ${kim} · kalan ${sayi(h.sonraki)}`];
    case "sayim": return [`${h.ilacAd} sayıldı: ${sayi(h.sonraki)} ${h.birim || ""}`.trim(), `${d} · ${kim} · önce ${sayi(h.onceki)}`];
    case "duzeltme": return [`${h.ilacAd} düzeltildi: ${sayi(h.sonraki)} ${h.birim || ""}`.trim(), `${d} · ${kim} · önce ${sayi(h.onceki)}`];
    case "aktar": return [`${h.ilacAd}: ${m} aktarıldı`, `${d} → ${duzAd(h.hedefAd)} · ${kim}`];
    case "geriAl": return [`${h.ilacAd}: işlem geri alındı`, kim];
    case "yeni": case "duzenle": case "sil": case "depo": return [`${h.ilacAd}: ${h.not || "düzenlendi"}`, `${h.depoAd ? d + " · " : ""}${kim}`];
  }
  return null;
}
function sinirOf(ilac, genel, d) {
  if (ilac.sinirlar && ilac.sinirlar[d] != null) return Number(ilac.sinirlar[d]) || 0;
  return Number(ilac.altSinir) > 0 ? Number(ilac.altSinir) : Number(genel) || 0;
}
function azalma(h, ilac, genel) {
  let d = h.depoId, once = Number(h.onceki), sonra = Number(h.sonraki), ad = h.depoAd;
  if (h.tur === "geriAl" && h.degisim) {
    // geri alınan işlemde azalan depo (aktarmada hedef depo olabilir)
    const e = Object.entries(h.degisim).find(([, v]) => Number(v) < 0); if (!e) return null;
    if (e[0] !== d) { d = e[0]; sonra = Number((ilac.stoklar || {})[d] || 0); once = sonra - Number(e[1]); ad = null; }
  } else if (!["cikis", "sayim", "duzeltme", "aktar"].includes(h.tur)) return null;
  const s = sinirOf(ilac, genel, d);
  if (!(s > 0) || !(once > s) || !(sonra <= s)) return null;
  const yer = ad ? duzAd(ad) + ": " : "";
  return sonra <= 0 ? [`${h.ilacAd} bitti`, `${yer}stokta kalmadı. ${h.kim || ""}`.trim()]
    : [`${h.ilacAd} azaldı`, `${yer}${sayi(sonra)} ${h.birim || ""} kaldı, sınır ${sayi(s)}. ${h.kim || ""}`.trim()];
}

export default {
  async fetch(req, env) {
    const cors = { "Access-Control-Allow-Origin": IZINLI, "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Max-Age": "86400", Vary: "Origin" };
    const cevap = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const yol = new URL(req.url).pathname;
    if (req.method === "GET" && yol === "/anahtar") return cevap({ anahtar: (await anahtar(env)).acik });
    if (req.method !== "POST" || (yol !== "/islem" && yol !== "/dene")) return cevap({ hata: "yok" }, 404);
    const jeton = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
    let g, uid;
    try { g = await req.json(); uid = JSON.parse(new TextDecoder().decode(unb64(jeton.split(".")[1]))).user_id; } catch (e) { return cevap({ hata: "istek" }, 400); }
    if (!uid || !/^[a-z0-9-]{3,24}$/.test(g.dukkan || "")) return cevap({ hata: "istek" }, 400);
    const dk = `dukkanlar/${g.dukkan}/`;
    try {
      const v = await anahtar(env);
      if (yol === "/dene") {
        // Yalnızca isteyenin kendi telefonuna deneme bildirimi
        const a = alanlar(await oku(dk + "aboneler/" + encodeURIComponent(uid), jeton));
        if (!SUNUCULAR.test(a.endpoint || "")) return cevap({ hata: "abone" }, 400);
        const s = await yolla(v, a, { baslik: "Bildirimler açık", metin: "Azalan ilaçlar ve depo işlemleri buraya gelecek.", etiket: "dene" });
        return cevap({ durum: s }, s < 300 ? 200 : 502);
      }
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(g.hareket || "")) return cevap({ hata: "istek" }, 400);
      const h = alanlar(await oku(dk + "hareketler/" + g.hareket, jeton));
      if (h.uid !== uid) return cevap({ hata: "sahip" }, 403);
      if (Date.now() - Date.parse(h.zaman) > 864e5) return cevap({ gonderildi: 0, eski: true });
      const yoksaBos = (p) => p.catch((e) => { if (e.kod === 404) return {}; throw e; });
      const [ilacB, genelB, aboneB, uyeB] = await Promise.all([
        h.ilacId ? yoksaBos(oku(dk + "ilaclar/" + encodeURIComponent(h.ilacId), jeton)) : {},
        yoksaBos(oku(dk + "ayar/genel", jeton)), oku(dk + "aboneler?pageSize=40", jeton), oku(dk + "uyeler?pageSize=300", jeton)
      ]);
      const kimlik = (d) => d.name.split("/").pop();
      const uyeler = new Map((uyeB.documents || []).map((d) => [kimlik(d), alanlar(d)]));
      const islem = islemMetni(h), az = azalma(h, alanlar(ilacB), alanlar(genelB).genelSinir);
      const isler = [];
      for (const d of aboneB.documents || []) {
        const id = kimlik(d), a = alanlar(d), u = uyeler.get(id);
        if (!u || u.dondur === true || !SUNUCULAR.test(a.endpoint || "")) continue;
        const m = az && a.azalan !== false ? az : islem && a.islem !== false && id !== uid ? islem : null;
        if (!m) continue;
        isler.push(yolla(v, a, { baslik: m[0], metin: m[1], etiket: g.hareket, ilac: h.ilacId || null }).catch(() => 0).then(async (s) => {
          // Telefon aboneliği bitmişse kaydını temizle (yetki yoksa sessizce geç)
          if (s === 404 || s === 410) await fetch(KOK + dk + "aboneler/" + encodeURIComponent(id), { method: "DELETE", headers: { Authorization: "Bearer " + jeton } }).catch(() => {});
          return s;
        }));
      }
      const s = await Promise.all(isler);
      return cevap({ gonderildi: s.filter((x) => x >= 200 && x < 300).length, toplam: s.length });
    } catch (e) { return cevap({ hata: "okuma" }, e.kod === 404 ? 404 : e.kod === 401 || e.kod === 403 ? 403 : 502); }
  }
};
