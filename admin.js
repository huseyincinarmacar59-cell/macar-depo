/* Deppo — Yönetim paneli
   Telefon uygulamasıyla aynı Firebase verisini kullanır. Ayrı bir yönetici şifresiyle girilir.
   Yönetici her şeyi görür ve düzeltir; hiçbir hareket kaydı silinmez, düzeltmeler yeni kayıt olarak eklenir. */
import {
  initializeApp, getAuth, signInAnonymously, onAuthStateChanged,
  initializeFirestore, collection, doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot,
  query, orderBy, limit, writeBatch, increment, serverTimestamp
} from "./vendor/firebase.js";
import { bildirimKur, kuyrugaEkle, gonder } from "./bildirim.js?v=1.8.0";

const firebaseConfig = {
  apiKey: "AIzaSyANp6T99lwUHCk49x4M2P5XfJA9us4mJAI",
  authDomain: "macar-stok.firebaseapp.com",
  projectId: "macar-stok",
  storageBucket: "macar-stok.firebasestorage.app",
  messagingSenderId: "103367982301",
  appId: "1:103367982301:web:7dc42a3641fc23407bef34"
};
const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const db = initializeFirestore(fb, {});
/* Deppo: dükkan verisi dukkanlar/<kod>/ altında. Patron (Google ile giren sahip) ?dukkan=<kod> ile her dükkanı şifresiz açar. */
const PATRON = "huseyincinarmacar59@gmail.com";
let P = "", dukkanKod = null, dukkanBilgi = null, patronMu = false;
const K = (c) => collection(db, P + c);
const D = (c, ...id) => doc(db, P + c, ...id);
const kodTemiz = (s) => String(s || "").toLocaleLowerCase("tr-TR").replace(/[çğıöşü]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" }[c])).replace(/[^a-z0-9-]/g, "");
function dukkanaGec(kod) { dukkanKod = kod; P = kod ? "dukkanlar/" + kod + "/" : ""; }

const TUR_AD = { giris: "Giriş", cikis: "Çıkış", sayim: "Sayım", aktar: "Aktar", duzeltme: "Düzeltme", geriAl: "Geri alma", yeni: "Yeni ilaç", duzenle: "Düzenleme", sil: "Silme", depo: "Depo" };
const BILGI = ["yeni", "duzenle", "sil", "depo"];   // stok değiştirmeyen bilgi kayıtları
const YETKI = [["bakis", "Sadece bakar"], ["hareket", "Giriş-çıkış"], ["sayim", "Giriş-çıkış ve sayım"], ["tam", "Tam yetki"]];
const BIRIMLER = ["Adet", "Kutu", "Koli", "Litre", "Kg", "Paket"];

/* ---------------- yardımcılar ---------------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sade = (s) => String(s ?? "").toLocaleLowerCase("tr-TR").replace(/[çğıöşüâîû]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" }[c])).replace(/\s+/g, " ").trim();
const sayiYaz = (n) => Number(n || 0).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const tlYaz = (n) => Number(n || 0).toLocaleString("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });
const sayiOku = (v) => { if (typeof v === "number") return v; const x = parseFloat(String(v ?? "").replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")); return isFinite(x) ? x : NaN; };
const ikon = (ad) => `<svg class="ikon" aria-hidden="true"><use href="#i-${ad}"/></svg>`;
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } };
const tarihOf = (ts) => (ts && ts.toDate ? ts.toDate() : ts ? new Date(ts) : null);
const tarihYaz = (t) => t ? t.toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const gunYaz = (t) => t ? t.toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" }) : "";
const trBaslik = (s) => String(s || "").toLocaleLowerCase("tr-TR").replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toLocaleUpperCase("tr-TR"));
const duzAd = (s) => (s === String(s).toLocaleUpperCase("tr-TR") ? trBaslik(s) : String(s || "")).trim();
async function ozet(sifre, tuz) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tuz + "|" + sifre));
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const dukkanOzet = (s) => ozet(s, "macar-depo");
const yoneticiOzet = (s) => ozet(s, "macar-depo-yonetici");
let bildirimZaman;
function bildir(m, hata) {
  const b = $("bildirim"); b.textContent = m; b.style.background = hata ? "var(--kirmizi)" : ""; b.style.color = hata ? "#fff" : "";
  b.classList.add("goster"); clearTimeout(bildirimZaman); bildirimZaman = setTimeout(() => b.classList.remove("goster"), 2800);
}
const hataYaz = (e) => String(e && (e.code || e.message) || e).includes("permission") ? "Yetki yok. Yönetici girişini yenile." : (e && e.message) || "Olmadı, tekrar dene.";

// Küçük pencere: bilgi, onay ya da birkaç alan
function pencere({ baslik, metin, alanlar = [], tamam = "Tamam", tehlike = false, iptal = "Vazgeç" }) {
  return new Promise((coz) => {
    const p = document.createElement("div"); p.className = "perde";
    p.innerHTML = `<div class="pencere" role="dialog" aria-modal="true" aria-label="${esc(baslik)}"><h3>${esc(baslik)}</h3>${metin ? `<p>${metin}</p>` : ""}
      ${alanlar.map((a, i) => `<div class="alan"><label for="pA${i}">${esc(a.et)}</label>${a.secenek
        ? `<select id="pA${i}">${a.secenek.map((s) => `<option value="${esc(s[0])}"${s[0] === a.deger ? " selected" : ""}>${esc(s[1])}</option>`).join("")}</select>`
        : `<input id="pA${i}" type="${a.tip || "text"}" value="${esc(a.deger ?? "")}" ${a.liste ? `list="pL${i}"` : ""} autocomplete="off">${a.liste ? `<datalist id="pL${i}">${a.liste.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>` : ""}`}</div>`).join("")}
      <p class="hata" id="pHata"></p>
      <div class="dugmeler">${iptal ? `<button class="btn" data-x="0">${esc(iptal)}</button>` : ""}<button class="btn ${tehlike ? "tehlike dolu" : "ana"}" data-x="1">${esc(tamam)}</button></div></div>`;
    document.body.appendChild(p); requestAnimationFrame(() => p.classList.add("acik"));
    const kapat = (v) => { p.classList.remove("acik"); setTimeout(() => p.remove(), 220); coz(v); };
    const deger = () => alanlar.map((a, i) => $("pA" + i).value);
    p.addEventListener("click", (e) => {
      const b = e.target.closest("[data-x]");
      if (e.target === p) kapat(null);
      else if (b) {
        if (b.dataset.x === "0") return kapat(null);
        if (alanlar.some((a, i) => a.gerekli && !$("pA" + i).value.trim())) { $("pHata").textContent = "Boş alan bırakma."; return; }
        kapat(alanlar.length ? deger() : true);
      }
    });
    p.addEventListener("keydown", (e) => { if (e.key === "Escape") kapat(null); if (e.key === "Enter" && e.target.tagName === "INPUT") p.querySelector('[data-x="1"]').click(); });
    setTimeout(() => (p.querySelector("input,select") || p.querySelector('[data-x="1"]')).focus(), 60);
  });
}

/* ---------------- veri ---------------- */
let ben = null;
let ilaclar = [], depolar = [], hareketler = [], uyeler = [], yoneticiler = [];
let hareketSiniri = Number(ls("ma_hlimit")) || 2000;
const dinleyiciler = [];
const depoBul = (id) => depolar.find((d) => d.id === id);
const depoAd = (id) => { const d = depoBul(id); return d ? duzAd(d.ad) : "Silinmiş depo"; };
const ilacBul = (id) => ilaclar.find((i) => i.id === id);
const ilkDepo = () => (depolar[0] || {}).id || null;
function depoStok(i, d) {
  if (i.stoklar && typeof i.stoklar === "object") return Number(i.stoklar[d] || 0);
  return d === ilkDepo() ? Number(i.stok || 0) : 0;
}
function stoklarTam(i) {
  if (i.stoklar && typeof i.stoklar === "object") return { ...i.stoklar };
  const s = {}; if (ilkDepo()) s[ilkDepo()] = Number(i.stok || 0); return s;
}
const toplamStok = (i) => depolar.reduce((a, d) => a + depoStok(i, d.id), 0);
let genelSinir = 0;
function sinirOf(i, d) {
  const s = i.sinirlar && typeof i.sinirlar === "object" ? i.sinirlar[d] : null;
  if (s !== null && s !== undefined) return Number(s) || 0;
  return Number(i.altSinir) > 0 ? Number(i.altSinir) : genelSinir;
}
// Azalan ya da biten: sınırı olan ilaç o depoda sınıra inmiş ya da önceden varken hiç kalmamış
const azMi = (i, d) => { const s = depoStok(i, d), n = sinirOf(i, d); return n > 0 && (s > 0 ? s <= n : !!(i.stoklar && typeof i.stoklar === "object" && d in i.stoklar)); };
// Kayıt + bildirim
function hareketYaz(b, kayit) {
  const ref = doc(K("hareketler"));
  b.set(ref, { ...kayit, kim: kim(), uid: ben.uid, zaman: serverTimestamp() });
  (b.__bildir || (b.__bildir = [])).push(ref.id);
}
async function yolla(b) {
  (b.__bildir || []).forEach((h) => kuyrugaEkle(dukkanKod, h));
  await b.commit(); gonder();
}
// Toplu işlerde tek bir özet kaydı ve tek bildirim
async function ozetKaydi(ilacAd, not, ek = {}) { const b = writeBatch(db); hareketYaz(b, { ilacId: null, ilacAd, birim: "", tur: "duzenle", not, ...ek }); await yolla(b); }
const kim = () => `${ben.ad} (yönetici)`;
const geriAlinanlar = () => new Set(hareketler.filter((h) => h.tur === "geriAl" && h.ref).map((h) => h.ref));

/* ---------------- giriş ---------------- */
onAuthStateChanged(auth, async (k) => {
  if (!k) { try { await signInAnonymously(auth); } catch (e) { girisGoster("İnternet bağlantısı gerekiyor."); } return; }
  const istenen = kodTemiz(new URLSearchParams(location.search).get("dukkan"));
  // Patron: Google hesabıyla girmiş sahip, şifresiz
  if (k.email === PATRON && k.emailVerified) {
    if (!istenen) { location.href = "patron.html"; return; }
    patronMu = true; dukkanaGec(istenen);
    ben = { uid: k.uid, ad: "macar" }; paneliAc(); return;
  }
  // Dükkan yöneticisi: bu bilgisayar daha önce girdiyse
  const kod = istenen || ls("ma_dukkan_" + k.uid);
  try {
    let bul = kod;
    if (!bul) { const kk = await getDoc(doc(db, "kullanicilar", k.uid)); if (kk.exists()) bul = kk.data().dukkan; }
    if (bul) {
      dukkanaGec(bul);
      const y = await getDoc(D("yoneticiler", k.uid));
      if (y.exists()) { ls("ma_dukkan_" + k.uid, bul); ben = { uid: k.uid, ad: y.data().ad }; paneliAc(); return; }
      dukkanaGec(null);
    }
  } catch (e) { dukkanaGec(null); }
  // Eski düzen: taşınmamış Macar Tarım yöneticisi
  try {
    const t = await getDoc(doc(db, "durum", "tasindi"));
    if (!t.exists()) {
      const y = await getDoc(doc(db, "yoneticiler", k.uid));
      if (y.exists()) { dukkanaGec(null); ben = { uid: k.uid, ad: y.data().ad }; paneliAc(); return; }
    }
  } catch (e) {}
  if (istenen) $("gKod").value = istenen;
  girisGoster();
});
function ekran(ad) { for (const e of ["eYukleniyor", "eGiris", "ePanel"]) $(e).classList.toggle("gizli", e !== ad); }
function girisGoster(hata) {
  ekran("eGiris");
  $("gBaslik").textContent = "Yönetici Girişi";
  $("gAc").textContent = "Dükkan kodu ve yönetici şifresiyle gir. Bu bilgisayar bir kere girince hatırlanır.";
  $("gKod").value = $("gKod").value || ls("ma_kod") || "";
  $("gAd").value = $("gAd").value || ls("ma_ad") || "";
  $("gHata").textContent = hata || "";
}
$("gBtn").addEventListener("click", girisYap);
["gKod", "gAd", "gSifre"].forEach((id) => $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") girisYap(); }));
async function girisYap() {
  const kod = kodTemiz($("gKod").value), ad = $("gAd").value.trim(), sifre = $("gSifre").value, h = $("gHata"), k = auth.currentUser;
  if (!kod) { h.textContent = "Dükkan kodunu yaz."; return; }
  if (!ad) { h.textContent = "Adını yaz."; return; }
  if (!sifre) { h.textContent = "Yönetici şifresini yaz."; return; }
  if (!k) { h.textContent = "İnternet bağlantısı gerekiyor."; return; }
  const btn = $("gBtn"), eski = btn.textContent; btn.disabled = true; btn.textContent = "Bekle…"; h.textContent = "";
  try {
    const d = await getDoc(doc(db, "dukkanlar", kod));
    if (!d.exists()) throw new Error("Bu kodla bir dükkan yok.");
    dukkanaGec(kod);
    try { await setDoc(D("yoneticiler", k.uid), { ad, anahtar: await yoneticiOzet(sifre), zaman: serverTimestamp() }); }
    catch (e) { dukkanaGec(null); throw new Error(String(e.code).includes("permission") ? "Yönetici şifresi yanlış." : hataYaz(e)); }
    try { await setDoc(doc(db, "kullanicilar", k.uid), { dukkan: kod, zaman: serverTimestamp() }); } catch (e) {}
    ls("ma_ad", ad); ls("ma_kod", kod); ls("ma_dukkan_" + k.uid, kod);
    ben = { uid: k.uid, ad };
    $("gSifre").value = "";
    paneliAc();
  } catch (e) {
    h.textContent = e.message || "Olmadı.";
  } finally { btn.disabled = false; btn.textContent = eski; }
}
function cikis(not) {
  dinleyiciler.splice(0).forEach((d) => { try { d(); } catch (e) {} });
  if (ben && !patronMu) ls("ma_dukkan_" + ben.uid, null);
  ben = null; acik = false; girisGoster(not);
}

/* ---------------- canlı veri ---------------- */
let acik = false;
function paneliAc() {
  ekran("ePanel");
  $("kimim").textContent = patronMu ? "macar · Deppo sahibi" : ben.ad + " · yönetici";
  if (acik) return; acik = true;
  if (dukkanKod) dinleyiciler.push(onSnapshot(doc(db, "dukkanlar", dukkanKod), (s) => {
    dukkanBilgi = s.exists() ? s.data() : null;
    const ad = (dukkanBilgi && dukkanBilgi.ad) || dukkanKod;
    $("markaAd").textContent = ad; document.title = ad + " · Deppo Yönetim";
    $("patronDon").classList.toggle("gizli", !patronMu);
  }, () => {}));
  else { $("markaAd").textContent = "Macar Tarım"; }
  const hata = (e) => { if (String(e && e.code).includes("permission")) cikis("Yönetici yetkisi kaldırılmış. Tekrar gir."); };
  if (!patronMu) dinleyiciler.push(onSnapshot(D("yoneticiler", ben.uid), (s) => { if (!s.metadata.fromCache && !s.exists()) cikis("Bu bilgisayarın yönetici girişi kapatıldı."); }, () => {}));
  dinleyiciler.push(onSnapshot(K("depolar"), (s) => {
    depolar = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.sira || 0) - (b.sira || 0) || String(a.ad).localeCompare(String(b.ad), "tr-TR"));
    ciz();
  }, hata));
  dinleyiciler.push(onSnapshot(K("ilaclar"), (s) => {
    ilaclar = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.ad).localeCompare(String(b.ad), "tr-TR"));
    ciz();
  }, hata));
  hareketDinle(); if (dukkanKod) bildirimKur(auth);
  dinleyiciler.push(onSnapshot(D("ayar", "genel"), (s) => { genelSinir = s.exists() ? Number(s.data().genelSinir) || 0 : 0; ciz(); }, () => {}));
  dinleyiciler.push(onSnapshot(K("uyeler"), (s) => { uyeler = s.docs.map((d) => ({ uid: d.id, ...d.data() })); if (["telefonlar", "ozet"].includes(bolum)) ciz(); }, hata));
  dinleyiciler.push(onSnapshot(K("yoneticiler"), (s) => { yoneticiler = s.docs.map((d) => ({ uid: d.id, ...d.data() })); if (bolum === "ayar") ciz(); }, () => {}));
  bolumAc(location.hash.slice(1) || "ozet");
}
let hareketKapat = null;
function hareketDinle() {
  if (hareketKapat) { hareketKapat(); const i = dinleyiciler.indexOf(hareketKapat); if (i >= 0) dinleyiciler.splice(i, 1); }
  hareketKapat = onSnapshot(query(K("hareketler"), orderBy("zaman", "desc"), limit(hareketSiniri)), (s) => {
    hareketler = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    ciz();
  }, () => {});
  dinleyiciler.push(hareketKapat);
}
window.addEventListener("online", () => baglanti());
window.addEventListener("offline", () => baglanti());
function baglanti() { $("baglanti").innerHTML = navigator.onLine ? `<span class="durum-nokta"></span>Canlı` : `<span class="durum-nokta kapali"></span>İnternet yok`; }

/* ---------------- gezinme ---------------- */
let bolum = "ozet";
const BOLUMLER = { ozet: ozetCiz, stok: stokCiz, hareket: hareketCiz, azalan: azalanCiz, sayim: sayimCiz, durgun: durgunCiz, depolar: depolarCiz, telefonlar: telefonlarCiz, aktar: aktarCiz, ayar: ayarCiz };
function bolumAc(ad) {
  if (!BOLUMLER[ad]) ad = "ozet";
  bolum = ad; secim.clear();
  document.querySelectorAll(".yan a").forEach((a) => a.classList.toggle("secili", a.dataset.s === ad));
  if (location.hash.slice(1) !== ad) history.replaceState(null, "", "#" + ad);
  ciz(); window.scrollTo(0, 0);
}
window.addEventListener("hashchange", () => bolumAc(location.hash.slice(1)));
let cizBekliyor = false;
function ciz() {
  if (!acik || cizBekliyor) return;
  cizBekliyor = true;
  requestAnimationFrame(() => {
    cizBekliyor = false;
    const az = ilaclar.reduce((a, i) => a + depolar.filter((d) => azMi(i, d.id)).length, 0);
    $("rAz").textContent = az; $("rAz").classList.toggle("gizli", !az);
    baglanti();
    // yazılan bir alanı bozmamak için: hücre düzenlenirken yeniden çizme
    const odak = document.activeElement;
    if (odak && odak.closest && odak.closest("#icerik") && /INPUT|SELECT/.test(odak.tagName) && odak.dataset.korunsun) { cizBekliyor = false; return; }
    BOLUMLER[bolum]();
  });
}
const ust = (baslik, ac, sag = "") => `<div class="ust"><div><h1>${baslik}</h1>${ac ? `<p class="ac">${ac}</p>` : ""}</div><div class="sag">${sag}</div></div>`;

/* ---------------- stok yazma (hepsi hareket kaydıyla) ---------------- */
// Bir ilacın bir depodaki sayısını doğrudan ayarlar ("Düzeltme" kaydı düşer)
function duzeltmeEkle(b, i, d, yeni, not) {
  const once = depoStok(i, d);
  if (yeni === once) return false;
  hareketYaz(b, { ilacId: i.id, ilacAd: i.ad, birim: i.birim || "", tur: "duzeltme", miktar: Math.abs(yeni - once), onceki: once, sonraki: yeni, depoId: d, depoAd: depoAd(d), not: not || "yönetim paneli" });
  return true;
}
function stokYaz(b, i, degisim) {
  // degisim: { depoId: yeniDeger }
  const ref = D("ilaclar", i.id);
  const s = stoklarTam(i);
  for (const [d, v] of Object.entries(degisim)) s[d] = v;
  const toplam = Object.values(s).reduce((a, x) => a + Number(x || 0), 0);
  b.update(ref, { stoklar: s, stok: toplam, guncel: serverTimestamp() });
}
async function hucreKaydet(i, d, deger) {
  const yeni = sayiOku(deger);
  if (!isFinite(yeni) || yeni < 0) { bildir("Geçerli bir sayı yaz.", true); ciz(); return; }
  const b = writeBatch(db);
  if (!duzeltmeEkle(b, i, d, yeni)) return;
  stokYaz(b, i, { [d]: yeni });
  try { await yolla(b); bildir(`${i.ad}: ${depoAd(d)} ${sayiYaz(yeni)} ${i.birim || ""} yapıldı`); } catch (e) { bildir(hataYaz(e), true); }
}
// Bir hareketi geri alır: kayıt silinmez, tersini yapan yeni bir kayıt eklenir
async function geriAl(h) {
  const i = ilacBul(h.ilacId);
  if (!i) return bildir("Bu ilaç silinmiş; hareket geri alınamaz.", true);
  if (geriAlinanlar().has(h.id)) return bildir("Bu hareket zaten geri alınmış.", true);
  const m = Number(h.miktar || 0), d = h.depoId || ilkDepo(), degisim = {};
  if (h.tur === "giris") degisim[d] = -m;
  else if (h.tur === "cikis") degisim[d] = m;
  else if (h.tur === "sayim" || h.tur === "duzeltme") degisim[d] = Number(h.onceki || 0) - Number(h.sonraki || 0);
  else if (h.tur === "aktar") { degisim[d] = m; if (h.hedefId) degisim[h.hedefId] = -m; }
  else return bildir("Bu kayıt geri alınamaz.", true);
  const aciklama = Object.entries(degisim).map(([dd, v]) => `${depoAd(dd)} ${v > 0 ? "+" : ""}${sayiYaz(v)}`).join(", ");
  const ok = await pencere({ baslik: "Hareketi geri al", metin: `<b>${esc(h.ilacAd)}</b> · ${esc(TUR_AD[h.tur])} · ${esc(h.kim || "")}<br>Stoka etkisi: ${esc(aciklama)} ${esc(i.birim || "")}.<br>Asıl kayıt silinmez; geri alma ayrı bir kayıt olarak görünür.`, tamam: "Geri Al" });
  if (!ok) return;
  const b = writeBatch(db), yeni = {};
  for (const [dd, v] of Object.entries(degisim)) yeni[dd] = depoStok(i, dd) + v;
  hareketYaz(b, { ilacId: i.id, ilacAd: i.ad, birim: i.birim || "", tur: "geriAl", ref: h.id, refTur: h.tur, miktar: m, onceki: depoStok(i, d), sonraki: yeni[d], depoId: d, depoAd: depoAd(d), hedefId: h.hedefId || null, degisim });
  stokYaz(b, i, yeni);
  try { await yolla(b); bildir("Geri alındı."); } catch (e) { bildir(hataYaz(e), true); }
}
async function partiYaz(islemler) {
  // Firestore tek seferde 500 işlem alır; 400'lük parçalara böl
  for (let k = 0; k < islemler.length; k += 400) {
    const b = writeBatch(db);
    islemler.slice(k, k + 400).forEach((f) => f(b));
    await b.commit();
  }
}

/* ---------------- GENEL BAKIŞ ---------------- */
function ozetCiz() {
  const fiyatli = ilaclar.filter((i) => Number(i.fiyat) > 0);
  const deger = (d) => ilaclar.reduce((a, i) => a + (Number(i.fiyat) || 0) * (d ? depoStok(i, d) : toplamStok(i)), 0);
  const bugun = new Date(); bugun.setHours(0, 0, 0, 0);
  const bugunH = hareketler.filter((h) => (tarihOf(h.zaman) || 0) >= bugun);
  const azSay = ilaclar.reduce((a, i) => a + depolar.filter((d) => azMi(i, d.id)).length, 0);
  const cesit = ilaclar.filter((i) => toplamStok(i) > 0).length;
  const geriA = geriAlinanlar();
  $("icerik").innerHTML = ust("Genel Bakış", `${depolar.length} depo · ${uyeler.length} telefon`) + `
    <div class="izgara dort">
      <div class="kart ozet"><div class="et">Stokta olan ilaç</div><div class="deger">${sayiYaz(cesit)}</div><div class="not">${sayiYaz(ilaclar.length)} kayıtlı ilaçtan</div></div>
      <div class="kart ozet"><div class="et">Stok değeri</div><div class="deger">${fiyatli.length ? tlYaz(deger()) : "—"}</div><div class="not">${fiyatli.length ? `${fiyatli.length} ilacın alış fiyatı girili` : "Stok Tablosu'ndan alış fiyatı gir"}</div></div>
      <div class="kart ozet"><div class="et">Azalan</div><div class="deger${azSay ? " kirmizi" : ""}">${azSay}</div><div class="not">uyarı sınırına inen ilaç-depo</div></div>
      <div class="kart ozet"><div class="et">Bugünkü hareket</div><div class="deger">${bugunH.length}</div><div class="not">${[...new Set(bugunH.map((h) => h.kim))].length} kişi</div></div>
    </div>
    <div class="kart" style="margin-top:18px"><div class="kart-bas"><h2>Depolar</h2></div>
      ${depolar.length ? `<div class="tablo-kap"><table><thead><tr><th>Depo</th><th class="n">Çeşit</th><th class="n">Azalan</th><th class="n">Stok değeri</th><th class="n">Son hareket</th></tr></thead><tbody>
      ${depolar.map((d) => { const son = hareketler.find((h) => h.depoId === d.id || h.hedefId === d.id); return `<tr><td><b>${esc(duzAd(d.ad))}</b></td><td class="n">${ilaclar.filter((i) => depoStok(i, d.id) > 0).length}</td><td class="n">${ilaclar.filter((i) => azMi(i, d.id)).length || ""}</td><td class="n">${fiyatli.length ? tlYaz(deger(d.id)) : "—"}</td><td class="n zayif">${son ? tarihYaz(tarihOf(son.zaman)) : ""}</td></tr>`; }).join("")}
      </tbody></table></div>` : `<div class="bos">Henüz depo yok. Depolar bölümünden ekle.</div>`}
    </div>
    <div class="kart"><div class="kart-bas"><h2>Son hareketler</h2><div class="sag"><a class="btn" href="#hareket">Hepsi</a></div></div>
      ${hareketTablo(hareketler.slice(0, 10), geriA, false)}
    </div>`;
}

/* ---------------- STOK TABLOSU ---------------- */
const secim = new Set();
let stokAra = "", stokKat = "", stokSadeceVar = ls("ma_sadecevar") === "1";
function stokCiz() {
  const katlar = [...new Set(ilaclar.map((i) => i.kategori || "Diğer"))].sort((a, b) => a.localeCompare(b, "tr-TR"));
  let liste = ilaclar.filter((i) => (!stokAra || sade(i.ad).includes(sade(stokAra))) && (!stokKat || (i.kategori || "Diğer") === stokKat));
  if (stokSadeceVar) liste = liste.filter((i) => toplamStok(i) > 0);
  const fiyatVar = ilaclar.some((i) => Number(i.fiyat) > 0);
  $("icerik").innerHTML = ust("Stok Tablosu", "Bir sayıya tıklayıp yeni değeri yaz, Enter'a bas. Her değişiklik “Düzeltme” olarak kaydedilir.",
    `<button class="btn ana" id="yeniIlac">${ikon("arti")}Yeni İlaç</button>`) + `
    <div class="kart">
      <div class="suzgec">
        <div class="alan"><label for="sAra">Ara</label><input id="sAra" value="${esc(stokAra)}" placeholder="İlaç adı" data-korunsun="1"></div>
        <div class="alan"><label for="sKat">Kategori</label><select id="sKat"><option value="">Hepsi</option>${katlar.map((k) => `<option${k === stokKat ? " selected" : ""}>${esc(k)}</option>`).join("")}</select></div>
        <label style="display:flex;gap:8px;align-items:center;height:32px"><input type="checkbox" id="sVar"${stokSadeceVar ? " checked" : ""}> Sadece stokta olanlar</label>
        <span class="ac" style="margin-left:auto;color:var(--yazi2)">${liste.length} ilaç</span>
      </div>
      ${secim.size ? `<div class="toplu"><b>${secim.size} ilaç seçili</b>
        <button class="btn" data-toplu="kategori">Kategori değiştir</button>
        <button class="btn" data-toplu="sinir">Uyarı sınırı</button>
        <button class="btn" data-toplu="tasi">Depolar arası taşı</button>
        <button class="btn tehlike" data-toplu="sil">${ikon("cop")}Sil</button>
        <button class="btn" data-toplu="temizle" style="margin-left:auto">Seçimi kaldır</button></div>` : ""}
      <div class="tablo-kap"><table><thead><tr>
        <th style="width:34px"><input type="checkbox" id="hepsiSec" aria-label="Hepsini seç"${liste.length && liste.every((i) => secim.has(i.id)) ? " checked" : ""}></th>
        <th>İlaç</th>${depolar.map((d) => `<th class="n">${esc(duzAd(d.ad))}</th>`).join("")}<th class="n">Toplam</th><th class="n">Uyarı</th><th class="n">Alış fiyatı</th>${fiyatVar ? `<th class="n">Değer</th>` : ""}<th></th>
      </tr></thead><tbody>
      ${liste.length ? liste.map((i) => `<tr class="${secim.has(i.id) ? "secildi" : ""}">
        <td><input type="checkbox" data-sec="${esc(i.id)}"${secim.has(i.id) ? " checked" : ""} aria-label="${esc(i.ad)} seç"></td>
        <td><b>${esc(i.ad)}</b><span class="alt">${esc(i.kategori || "")} · ${esc(i.birim || "")}</span></td>
        ${depolar.map((d) => { const s = depoStok(i, d.id); return `<td class="n"><input class="hucre-gir${azMi(i, d.id) ? " az" : s === 0 ? " sifir" : ""}" data-korunsun="1" data-ilac="${esc(i.id)}" data-depo="${esc(d.id)}" value="${sayiYaz(s)}" aria-label="${esc(i.ad)} ${esc(duzAd(d.ad))}"></td>`; }).join("")}
        <td class="n"><b>${sayiYaz(toplamStok(i))}</b></td>
        <td class="n"><input class="hucre-gir" data-korunsun="1" data-alan="altSinir" data-ilac="${esc(i.id)}" value="${i.altSinir ? sayiYaz(i.altSinir) : ""}" placeholder="—" aria-label="${esc(i.ad)} uyarı sınırı"></td>
        <td class="n"><input class="hucre-gir" data-korunsun="1" data-alan="fiyat" data-ilac="${esc(i.id)}" value="${i.fiyat ? sayiYaz(i.fiyat) : ""}" placeholder="₺" aria-label="${esc(i.ad)} alış fiyatı"></td>
        ${fiyatVar ? `<td class="n">${Number(i.fiyat) > 0 ? tlYaz(i.fiyat * toplamStok(i)) : ""}</td>` : ""}
        <td><button class="btn" data-duzenle="${esc(i.id)}">Düzenle</button></td></tr>`).join("") : `<tr><td colspan="${depolar.length + 7}" class="bos">İlaç bulunamadı.</td></tr>`}
      </tbody></table></div>
    </div>`;
  const ara = $("sAra");
  ara.oninput = () => { stokAra = ara.value; const p = ara.selectionStart; delete ara.dataset.korunsun; stokCiz(); const y = $("sAra"); y.focus(); y.setSelectionRange(p, p); };
  $("sKat").onchange = (e) => { stokKat = e.target.value; stokCiz(); };
  $("sVar").onchange = (e) => { stokSadeceVar = e.target.checked; ls("ma_sadecevar", stokSadeceVar ? "1" : "0"); stokCiz(); };
  $("yeniIlac").onclick = () => ilacPenceresi(null);
  $("hepsiSec").onchange = (e) => { liste.forEach((i) => e.target.checked ? secim.add(i.id) : secim.delete(i.id)); stokCiz(); };
  document.querySelectorAll("[data-sec]").forEach((c) => c.onchange = () => { c.checked ? secim.add(c.dataset.sec) : secim.delete(c.dataset.sec); stokCiz(); });
  document.querySelectorAll("[data-duzenle]").forEach((b) => b.onclick = () => ilacPenceresi(ilacBul(b.dataset.duzenle)));
  document.querySelectorAll("[data-toplu]").forEach((b) => b.onclick = () => topluIslem(b.dataset.toplu));
  document.querySelectorAll(".hucre-gir").forEach((g) => {
    const ilk = g.value;
    g.addEventListener("focus", () => g.select());
    g.addEventListener("keydown", (e) => { if (e.key === "Enter") g.blur(); if (e.key === "Escape") { g.value = ilk; g.blur(); } });
    g.addEventListener("blur", async () => {
      if (g.value === ilk) { setTimeout(ciz, 0); return; }
      const i = ilacBul(g.dataset.ilac); if (!i) return;
      if (g.dataset.depo) await hucreKaydet(i, g.dataset.depo, g.value);
      else {
        const v = g.value.trim() === "" ? 0 : sayiOku(g.value);
        if (!isFinite(v) || v < 0) { bildir("Geçerli bir sayı yaz.", true); g.value = ilk; return; }
        try {
          const b = writeBatch(db); b.update(D("ilaclar", i.id), { [g.dataset.alan]: v, guncel: serverTimestamp() });
          // Alış fiyatı çalışanların göreceği geçmişe ve bildirime yazılmaz
          if (g.dataset.alan === "altSinir") hareketYaz(b, { ilacId: i.id, ilacAd: i.ad, birim: "", tur: "duzenle", not: v ? `uyarı sınırı ${sayiYaz(v)} oldu` : "uyarı sınırı kaldırıldı" });
          await yolla(b); bildir("Kaydedildi.");
        } catch (e) { bildir(hataYaz(e), true); }
      }
      setTimeout(ciz, 0);
    });
  });
}
async function ilacPenceresi(i) {
  const katlar = [...new Set(["Ot İlaçları", "Mantar İlaçları", "Böcek İlaçları", "Yaprak Gübreleri", "Tohum İlaçları", "Diğer", ...ilaclar.map((x) => x.kategori).filter(Boolean)])];
  const yeni = !i;
  const v = await pencere({
    baslik: yeni ? "Yeni ilaç" : "İlacı düzenle",
    alanlar: [
      { et: "İlaç adı", deger: i ? i.ad : "", gerekli: true },
      { et: "Kategori (raf)", deger: i ? i.kategori : katlar[0], liste: katlar, gerekli: true },
      { et: "Birim", deger: i ? i.birim : "Adet", liste: BIRIMLER, gerekli: true },
      { et: "Uyarı sınırı", deger: i && i.altSinir ? String(i.altSinir) : "" },
      { et: "Alış fiyatı (₺, birim başına)", deger: i && i.fiyat ? String(i.fiyat) : "" },
      ...(yeni && depolar.length ? [{ et: "Hangi depoda", secenek: depolar.map((d) => [d.id, duzAd(d.ad)]), deger: ilkDepo() }, { et: "Şu anki stok", deger: "" }] : [])
    ],
    tamam: yeni ? "Ekle" : "Kaydet"
  });
  if (!v) return;
  const [ad, kategori, birim, sinir, fiyat, dId, stokS] = v.map((x) => String(x).trim());
  if (ilaclar.some((x) => sade(x.ad) === sade(ad) && (!i || x.id !== i.id))) return bildir("Bu adla bir ilaç zaten var.", true);
  const veri = { ad, kategori, birim, altSinir: sayiOku(sinir) > 0 ? sayiOku(sinir) : 0, fiyat: sayiOku(fiyat) > 0 ? sayiOku(fiyat) : 0, guncel: serverTimestamp() };
  try {
    if (yeni) {
      const ref = doc(K("ilaclar")), stok = sayiOku(stokS) > 0 ? sayiOku(stokS) : 0, b = writeBatch(db);
      const stoklar = {}; if (dId) stoklar[dId] = stok;
      b.set(ref, { ...veri, stok, stoklar, olusturan: kim(), zaman: serverTimestamp() });
      if (stok > 0 && dId) hareketYaz(b, { ilacId: ref.id, ilacAd: ad, birim, tur: "giris", miktar: stok, onceki: 0, sonraki: stok, depoId: dId, depoAd: depoAd(dId), not: "ilk kayıt" });
      else hareketYaz(b, { ilacId: ref.id, ilacAd: ad, birim, tur: "yeni", not: "yeni ilaç eklendi" });
      await yolla(b); bildir(`${ad} eklendi.`);
    } else {
      const ne = [], b = writeBatch(db);
      if (ad !== i.ad) ne.push(`adı değişti (eski: ${i.ad})`);
      if (kategori !== i.kategori) ne.push(`kategorisi ${kategori} oldu`);
      if (birim !== i.birim) ne.push(`birimi ${birim} oldu`);
      if (veri.altSinir !== (Number(i.altSinir) || 0)) ne.push(veri.altSinir ? `uyarı sınırı ${sayiYaz(veri.altSinir)} oldu` : "uyarı sınırı kaldırıldı");
      b.update(D("ilaclar", i.id), veri);
      if (ne.length) hareketYaz(b, { ilacId: i.id, ilacAd: ad, birim: "", tur: "duzenle", not: ne.join(", ") });
      await yolla(b); bildir("Kaydedildi.");
    }
  } catch (e) { bildir(hataYaz(e), true); }
}
async function topluIslem(ne) {
  const secili = [...secim].map(ilacBul).filter(Boolean);
  if (ne === "temizle") { secim.clear(); return stokCiz(); }
  if (!secili.length) return;
  try {
    if (ne === "kategori") {
      const katlar = [...new Set(ilaclar.map((x) => x.kategori).filter(Boolean))];
      const v = await pencere({ baslik: `${secili.length} ilacın kategorisi`, alanlar: [{ et: "Yeni kategori", deger: "", liste: katlar, gerekli: true }], tamam: "Değiştir" });
      if (!v) return;
      await partiYaz(secili.map((i) => (b) => b.update(D("ilaclar", i.id), { kategori: v[0].trim(), guncel: serverTimestamp() })));
      await ozetKaydi("Toplu düzenleme", `${secili.length} ilacın kategorisi ${v[0].trim()} oldu`);
      bildir("Kategori değişti.");
    } else if (ne === "sinir") {
      const v = await pencere({ baslik: `${secili.length} ilacın uyarı sınırı`, alanlar: [{ et: "Uyarı sınırı (0 = uyarı yok)", deger: "", gerekli: true }], tamam: "Ayarla" });
      if (!v) return; const s = sayiOku(v[0]); if (!isFinite(s) || s < 0) return bildir("Geçerli bir sayı yaz.", true);
      await partiYaz(secili.map((i) => (b) => b.update(D("ilaclar", i.id), { altSinir: s, guncel: serverTimestamp() })));
      await ozetKaydi("Uyarı sınırları", s ? `${secili.length} ilaçta ${sayiYaz(s)} oldu` : `${secili.length} ilaçta kaldırıldı`);
      bildir("Uyarı sınırı ayarlandı.");
    } else if (ne === "tasi") {
      if (depolar.length < 2) return bildir("Taşımak için en az iki depo gerekli.", true);
      const v = await pencere({ baslik: `${secili.length} ilacı taşı`, metin: "Seçilen ilaçların kaynak depodaki bütün stoğu hedef depoya aktarılır. Her ilaç için “Aktar” kaydı düşer.",
        alanlar: [{ et: "Nereden", secenek: depolar.map((d) => [d.id, duzAd(d.ad)]), deger: depolar[0].id }, { et: "Nereye", secenek: depolar.map((d) => [d.id, duzAd(d.ad)]), deger: depolar[1].id }], tamam: "Taşı" });
      if (!v) return; const [a, h] = v; if (a === h) return bildir("Kaynak ve hedef aynı.", true);
      const tasinacak = secili.filter((i) => depoStok(i, a) > 0);
      await partiYaz(tasinacak.flatMap((i) => {
        const m = depoStok(i, a);
        return [(b) => b.set(doc(K("hareketler")), { ilacId: i.id, ilacAd: i.ad, birim: i.birim || "", tur: "aktar", miktar: m, onceki: m, sonraki: 0, depoId: a, depoAd: depoAd(a), hedefId: h, hedefAd: depoAd(h), hedefOnceki: depoStok(i, h), kim: kim(), uid: ben.uid, zaman: serverTimestamp() }),
          (b) => stokYaz(b, i, { [a]: 0, [h]: depoStok(i, h) + m })];
      }));
      if (tasinacak.length) await ozetKaydi("Toplu taşıma", `${tasinacak.length} ilaç ${depoAd(a)} deposundan ${depoAd(h)} deposuna taşındı`);
      bildir(`${tasinacak.length} ilaç ${depoAd(h)} deposuna taşındı.`);
    } else if (ne === "sil") {
      const stoklu = secili.filter((i) => toplamStok(i) > 0).length;
      const v = await pencere({ baslik: `${secili.length} ilaç silinsin mi?`, metin: `${stoklu ? `<b>${stoklu} tanesinin stoğu var.</b> ` : ""}İlaçlar listeden kalkar; geçmişteki hareket kayıtları silinmez. Onaylamak için <b>SİL</b> yaz.`, alanlar: [{ et: "Onay", deger: "" }], tamam: "Sil", tehlike: true });
      if (!v) return; if (v[0].trim().toLocaleUpperCase("tr-TR") !== "SİL") return bildir("Onay yazılmadı, silinmedi.", true);
      await partiYaz(secili.map((i) => (b) => b.delete(D("ilaclar", i.id))));
      await ozetKaydi("Toplu silme", `${secili.length} ilaç silindi`, { tur: "sil" });
      secim.clear(); bildir(`${secili.length} ilaç silindi.`);
    }
  } catch (e) { bildir(hataYaz(e), true); }
}

/* ---------------- HAREKETLER ---------------- */
const hf = { ara: "", kisi: "", depo: "", tur: "", bas: "", son: "" };
function hareketTablo(liste, geriA, islemli) {
  if (!liste.length) return `<div class="bos">Kayıt yok.</div>`;
  return `<div class="tablo-kap"><table><thead><tr><th>Zaman</th><th>İlaç</th><th>İşlem</th><th class="n">Miktar</th><th>Depo</th><th class="n">Önce → Sonra</th><th>Kim</th>${islemli ? "<th></th>" : ""}</tr></thead><tbody>
    ${liste.map((h) => {
      const geri = geriA.has(h.id);
      const miktar = BILGI.includes(h.tur) ? "" : h.tur === "sayim" || h.tur === "duzeltme" ? `${h.sonraki - h.onceki > 0 ? "+" : ""}${sayiYaz(h.sonraki - h.onceki)}` : h.tur === "giris" ? `+${sayiYaz(h.miktar)}` : h.tur === "cikis" ? `−${sayiYaz(h.miktar)}` : sayiYaz(h.miktar);
      const depo = h.tur === "aktar" ? `${esc(duzAd(h.depoAd || depoAd(h.depoId)))} → ${esc(duzAd(h.hedefAd || depoAd(h.hedefId)))}` : h.tur === "geriAl" ? esc(Object.keys(h.degisim || {}).map(depoAd).join(", ")) : esc(duzAd(h.depoAd || ""));
      return `<tr${geri ? ' style="opacity:.55"' : ""}><td class="zayif" style="white-space:nowrap">${tarihYaz(tarihOf(h.zaman))}</td><td><b>${esc(h.ilacAd)}</b>${h.not && h.not !== "yönetim paneli" ? `<span class="alt">${esc(h.not)}</span>` : ""}</td>
        <td><span class="etiket e-${esc(h.tur)}">${esc(TUR_AD[h.tur] || h.tur)}</span>${h.tur === "geriAl" ? `<span class="alt">${esc(TUR_AD[h.refTur] || "")} geri alındı</span>` : ""}${geri ? `<span class="alt">geri alındı</span>` : ""}</td>
        <td class="n">${miktar} <span class="zayif">${esc(h.birim || "")}</span></td><td>${depo}</td>
        <td class="n zayif">${h.onceki != null && h.sonraki != null ? `${sayiYaz(h.onceki)} → ${sayiYaz(h.sonraki)}` : ""}</td><td>${esc(h.kim || "")}</td>
        ${islemli ? `<td>${!geri && h.tur !== "geriAl" && !BILGI.includes(h.tur) ? `<button class="btn" data-geri="${esc(h.id)}" title="Geri al">${ikon("geri")}Geri al</button>` : ""}</td>` : ""}</tr>`;
    }).join("")}</tbody></table></div>`;
}
function hareketSuz() {
  const bas = hf.bas ? new Date(hf.bas + "T00:00:00") : null, son = hf.son ? new Date(hf.son + "T23:59:59") : null;
  return hareketler.filter((h) => {
    const t = tarihOf(h.zaman);
    return (!hf.ara || sade(h.ilacAd).includes(sade(hf.ara))) && (!hf.kisi || h.kim === hf.kisi) && (!hf.tur || h.tur === hf.tur)
      && (!hf.depo || h.depoId === hf.depo || h.hedefId === hf.depo || (h.degisim && hf.depo in h.degisim)) && (!bas || (t && t >= bas)) && (!son || (t && t <= son));
  });
}
function hareketCiz() {
  const kisiler = [...new Set(hareketler.map((h) => h.kim).filter(Boolean))].sort((a, b) => a.localeCompare(b, "tr-TR"));
  const liste = hareketSuz();
  $("icerik").innerHTML = ust("Hareketler", `Son ${sayiYaz(hareketler.length)} kayıt yüklendi. Kayıtlar silinmez; yanlış bir işlem “Geri al” ile düzeltilir.`,
    `<select class="kucuk" id="hLimit" aria-label="Kaç kayıt yüklensin">${[500, 2000, 5000, 20000].map((n) => `<option value="${n}"${n === hareketSiniri ? " selected" : ""}>Son ${sayiYaz(n)} kayıt</option>`).join("")}</select>
     <button class="btn" id="hExcel">${ikon("aktar")}Excel'e aktar</button>`) + `
    <div class="kart">
      <div class="suzgec">
        <div class="alan"><label for="hAra">İlaç</label><input id="hAra" value="${esc(hf.ara)}" placeholder="Ara" data-korunsun="1"></div>
        <div class="alan"><label for="hKisi">Kim</label><select id="hKisi"><option value="">Herkes</option>${kisiler.map((k) => `<option${k === hf.kisi ? " selected" : ""}>${esc(k)}</option>`).join("")}</select></div>
        <div class="alan"><label for="hDepo">Depo</label><select id="hDepo"><option value="">Hepsi</option>${depolar.map((d) => `<option value="${esc(d.id)}"${d.id === hf.depo ? " selected" : ""}>${esc(duzAd(d.ad))}</option>`).join("")}</select></div>
        <div class="alan"><label for="hTur">İşlem</label><select id="hTur"><option value="">Hepsi</option>${Object.entries(TUR_AD).map(([k, a]) => `<option value="${k}"${k === hf.tur ? " selected" : ""}>${a}</option>`).join("")}</select></div>
        <div class="alan"><label for="hBas">Başlangıç</label><input type="date" id="hBas" value="${esc(hf.bas)}"></div>
        <div class="alan"><label for="hSon">Bitiş</label><input type="date" id="hSon" value="${esc(hf.son)}"></div>
        <span style="margin-left:auto;color:var(--yazi2)">${sayiYaz(liste.length)} kayıt</span>
      </div>
      ${hareketTablo(liste.slice(0, 1000), geriAlinanlar(), true)}
      ${liste.length > 1000 ? `<div class="bos">İlk 1000 kayıt gösteriliyor. Daralt ya da Excel'e aktar.</div>` : ""}
    </div>`;
  const ara = $("hAra");
  ara.oninput = () => { hf.ara = ara.value; const p = ara.selectionStart; delete ara.dataset.korunsun; hareketCiz(); const y = $("hAra"); y.focus(); y.setSelectionRange(p, p); };
  [["hKisi", "kisi"], ["hDepo", "depo"], ["hTur", "tur"], ["hBas", "bas"], ["hSon", "son"]].forEach(([id, k]) => $(id).onchange = (e) => { hf[k] = e.target.value; hareketCiz(); });
  $("hLimit").onchange = (e) => { hareketSiniri = Number(e.target.value); ls("ma_hlimit", hareketSiniri); hareketDinle(); };
  $("hExcel").onclick = () => excelIndir({ hareketListe: liste, sadece: "hareket" });
  document.querySelectorAll("[data-geri]").forEach((b) => b.onclick = () => geriAl(hareketler.find((h) => h.id === b.dataset.geri)));
}

/* ---------------- AZALANLAR ---------------- */
function azalanCiz() {
  const satirlar = [];
  for (const d of depolar) for (const i of ilaclar) if (azMi(i, d.id)) satirlar.push({ i, d });
  $("icerik").innerHTML = ust("Azalanlar", "Uyarı sınırına inen ve biten ilaçlar, depo depo. Depoya özel sınırlar telefondan, Azalanlar sayfasından ayarlanır. Sipariş listesi olarak Excel'e alınabilir.",
    satirlar.length ? `<button class="btn" id="azExcel">${ikon("aktar")}Sipariş listesi (Excel)</button>` : "") + `
    <div class="kart">${satirlar.length ? `<div class="tablo-kap"><table><thead><tr><th>İlaç</th><th>Depo</th><th class="n">Kalan</th><th class="n">Uyarı sınırı</th><th class="n">Toplam (bütün depolar)</th></tr></thead><tbody>
      ${satirlar.map(({ i, d }) => `<tr><td><b>${esc(i.ad)}</b><span class="alt">${esc(i.kategori || "")}</span></td><td>${esc(duzAd(d.ad))}</td><td class="n" style="color:var(--kirmizi);font-weight:600">${sayiYaz(depoStok(i, d.id))} ${esc(i.birim || "")}</td><td class="n">${sayiYaz(sinirOf(i, d.id))}</td><td class="n">${sayiYaz(toplamStok(i))}</td></tr>`).join("")}
    </tbody></table></div>` : `<div class="bos">Azalan ilaç yok.</div>`}</div>`;
  if ($("azExcel")) $("azExcel").onclick = async () => {
    const X = await xlsx();
    const ws = X.utils.json_to_sheet(satirlar.map(({ i, d }) => ({ "İlaç": i.ad, "Kategori": i.kategori || "", "Depo": duzAd(d.ad), "Kalan": depoStok(i, d.id), "Birim": i.birim || "", "Uyarı sınırı": sinirOf(i, d.id), "Bütün depolarda": toplamStok(i) })));
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, "Siparis");
    X.writeFile(wb, `Deppo Siparis ${new Date().toISOString().slice(0, 10)}.xlsx`);
  };
}

/* ---------------- SAYIM FARKLARI ---------------- */
function sayimCiz() {
  const sayimlar = hareketler.filter((h) => h.tur === "sayim");
  const farkli = sayimlar.filter((h) => Number(h.sonraki) !== Number(h.onceki));
  const kisi = {};
  sayimlar.forEach((h) => { const k = kisi[h.kim] || (kisi[h.kim] = { say: 0, fark: 0, eksik: 0, fazla: 0 }); k.say++; const f = h.sonraki - h.onceki; if (f) { k.fark++; if (f < 0) k.eksik += -f; else k.fazla += f; } });
  $("icerik").innerHTML = ust("Sayım Farkları", "Rafta sayılan ile sistemdeki sayı arasındaki farklar. Sürekli eksik çıkan ilaç ya da kişi dikkat ister.") + `
    <div class="kart"><div class="kart-bas"><h2>Kişi bazında</h2></div>
      ${Object.keys(kisi).length ? `<div class="tablo-kap"><table><thead><tr><th>Kim</th><th class="n">Sayım</th><th class="n">Farklı çıkan</th><th class="n">Toplam eksik</th><th class="n">Toplam fazla</th></tr></thead><tbody>
      ${Object.entries(kisi).sort((a, b) => b[1].fark - a[1].fark).map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td class="n">${v.say}</td><td class="n">${v.fark}</td><td class="n" style="color:var(--kirmizi)">${v.eksik ? "−" + sayiYaz(v.eksik) : ""}</td><td class="n" style="color:var(--yesil)">${v.fazla ? "+" + sayiYaz(v.fazla) : ""}</td></tr>`).join("")}
      </tbody></table></div>` : `<div class="bos">Henüz sayım yapılmamış.</div>`}</div>
    <div class="kart"><div class="kart-bas"><h2>Fark çıkan sayımlar</h2><span class="ac">${farkli.length} kayıt</span></div>${hareketTablo(farkli, geriAlinanlar(), true)}</div>`;
  document.querySelectorAll("[data-geri]").forEach((b) => b.onclick = () => geriAl(hareketler.find((h) => h.id === b.dataset.geri)));
}

/* ---------------- HAREKETSİZ ---------------- */
let durgunGun = Number(ls("ma_durgun")) || 60;
function durgunCiz() {
  const sinir = Date.now() - durgunGun * 864e5;
  const son = {};
  hareketler.forEach((h) => { if (BILGI.includes(h.tur)) return; const t = tarihOf(h.zaman); if (t && (!son[h.ilacId] || t > son[h.ilacId])) son[h.ilacId] = t; });
  const liste = ilaclar.filter((i) => toplamStok(i) > 0 && (!son[i.id] || son[i.id].getTime() < sinir)).sort((a, b) => (son[a.id] || 0) - (son[b.id] || 0));
  const enEski = hareketler.length ? tarihOf(hareketler[hareketler.length - 1].zaman) : null;
  $("icerik").innerHTML = ust("Hareketsiz İlaçlar", `Stokta olup son ${durgunGun} günde hiç giriş, çıkış ya da sayım görmemiş ilaçlar. Rafta bekleyen para.`,
    `<select class="kucuk" id="dGun" aria-label="Gün">${[30, 60, 90, 180, 365].map((n) => `<option value="${n}"${n === durgunGun ? " selected" : ""}>Son ${n} gün</option>`).join("")}</select>`) + `
    <div class="kart">${liste.length ? `<div class="tablo-kap"><table><thead><tr><th>İlaç</th><th class="n">Stok</th><th class="n">Değer</th><th>Son hareket</th></tr></thead><tbody>
      ${liste.map((i) => `<tr><td><b>${esc(i.ad)}</b><span class="alt">${esc(i.kategori || "")}</span></td><td class="n">${sayiYaz(toplamStok(i))} ${esc(i.birim || "")}</td><td class="n">${Number(i.fiyat) > 0 ? tlYaz(i.fiyat * toplamStok(i)) : ""}</td><td class="zayif">${son[i.id] ? gunYaz(son[i.id]) : `yüklenen kayıtlarda yok${enEski ? ` (${gunYaz(enEski)} öncesi)` : ""}`}</td></tr>`).join("")}
    </tbody></table></div>` : `<div class="bos">Bu sürede hareketsiz kalan ilaç yok.</div>`}</div>`;
  $("dGun").onchange = (e) => { durgunGun = Number(e.target.value); ls("ma_durgun", durgunGun); durgunCiz(); };
}

/* ---------------- DEPOLAR ---------------- */
function depolarCiz() {
  $("icerik").innerHTML = ust("Depolar", "Sıralama telefonlardaki depo seçicide de aynı görünür.", `<button class="btn ana" id="dEkle">${ikon("arti")}Depo Ekle</button>`) + `
    <div class="kart"><div class="satirlar">${depolar.length ? depolar.map((d, n) => {
      const cesit = ilaclar.filter((i) => depoStok(i, d.id) > 0).length;
      return `<div class="satir"><div class="metin"><b>${esc(duzAd(d.ad))}</b><span>${cesit} çeşit ilaç${d.olusturan ? ` · ekleyen ${esc(d.olusturan)}` : ""}</span></div>
        <button class="btn" data-yukari="${n}" ${n ? "" : "disabled"} aria-label="Yukarı">${ikon("yukari")}</button>
        <button class="btn" data-asagi="${n}" ${n < depolar.length - 1 ? "" : "disabled"} aria-label="Aşağı">${ikon("asagi")}</button>
        <button class="btn" data-adla="${esc(d.id)}">Adını değiştir</button>
        <button class="btn tehlike" data-dsil="${esc(d.id)}">${ikon("cop")}Sil</button></div>`;
    }).join("") : `<div class="bos">Henüz depo yok.</div>`}</div></div>`;
  $("dEkle").onclick = async () => {
    const v = await pencere({ baslik: "Yeni depo", alanlar: [{ et: "Deponun adı", gerekli: true }], tamam: "Ekle" });
    if (!v) return; const ad = v[0].trim();
    if (depolar.some((d) => sade(d.ad) === sade(ad))) return bildir("Bu adla bir depo var.", true);
    const ref = doc(K("depolar")), b = writeBatch(db);
    b.set(ref, { ad, sira: depolar.reduce((a, d) => Math.max(a, d.sira || 0), 0) + 1, olusturan: kim(), zaman: serverTimestamp() });
    hareketYaz(b, { ilacId: null, ilacAd: duzAd(ad), birim: "", tur: "depo", depoId: ref.id, not: "yeni depo eklendi" });
    if (!depolar.length) for (const i of ilaclar) if (!i.stoklar || typeof i.stoklar !== "object") b.update(D("ilaclar", i.id), { stoklar: { [ref.id]: Number(i.stok || 0) } });
    try { await yolla(b); bildir(`${ad} eklendi.`); } catch (e) { bildir(hataYaz(e), true); }
  };
  const tasi = async (n, yon) => {
    const a = depolar[n], b2 = depolar[n + yon]; if (!a || !b2) return;
    const b = writeBatch(db);
    // sıra numaralarını yeniden düz yaz, sonra ikisini değiştir
    depolar.forEach((d, k) => { const s = k === n ? n + yon + 1 : k === n + yon ? n + 1 : k + 1; if (d.sira !== s) b.update(D("depolar", d.id), { sira: s }); });
    try { await b.commit(); } catch (e) { bildir(hataYaz(e), true); }
  };
  document.querySelectorAll("[data-yukari]").forEach((x) => x.onclick = () => tasi(Number(x.dataset.yukari), -1));
  document.querySelectorAll("[data-asagi]").forEach((x) => x.onclick = () => tasi(Number(x.dataset.asagi), 1));
  document.querySelectorAll("[data-adla]").forEach((x) => x.onclick = async () => {
    const d = depoBul(x.dataset.adla); const v = await pencere({ baslik: "Depo adı", alanlar: [{ et: "Yeni ad", deger: d.ad, gerekli: true }], tamam: "Kaydet" });
    if (!v || v[0].trim() === d.ad) return; try { const b = writeBatch(db); b.update(D("depolar", d.id), { ad: v[0].trim() }); hareketYaz(b, { ilacId: null, ilacAd: duzAd(v[0]), birim: "", tur: "depo", depoId: d.id, not: `deponun adı değişti (eski: ${duzAd(d.ad)})` }); await yolla(b); bildir("Kaydedildi."); } catch (e) { bildir(hataYaz(e), true); }
  });
  document.querySelectorAll("[data-dsil]").forEach((x) => x.onclick = async () => {
    const d = depoBul(x.dataset.dsil), dolu = ilaclar.filter((i) => depoStok(i, d.id) !== 0);
    if (dolu.length) return pencere({ baslik: "Depo silinemez", metin: `${esc(duzAd(d.ad))} içinde ${dolu.length} ilacın stoğu var. Önce Stok Tablosu'nda seçip “Depolar arası taşı” ile boşalt.`, iptal: null });
    if (!(await pencere({ baslik: `${duzAd(d.ad)} silinsin mi?`, metin: "Depo boş. Geçmişteki hareket kayıtları kalır.", tamam: "Sil", tehlike: true }))) return;
    try {
      const b = writeBatch(db); b.delete(D("depolar", d.id));
      hareketYaz(b, { ilacId: null, ilacAd: duzAd(d.ad), birim: "", tur: "depo", depoId: d.id, not: "depo silindi" });
      ilaclar.forEach((i) => { if (i.stoklar && d.id in i.stoklar) { const s = { ...i.stoklar }; delete s[d.id]; b.update(D("ilaclar", i.id), { stoklar: s }); } });
      await yolla(b); bildir("Depo silindi.");
    } catch (e) { bildir(hataYaz(e), true); }
  });
}

/* ---------------- TELEFONLAR ---------------- */
function telefonlarCiz() {
  const sonH = {}; hareketler.forEach((h) => { if (h.uid && !sonH[h.uid]) sonH[h.uid] = tarihOf(h.zaman); });
  const liste = uyeler.slice().sort((a, b) => (a.ad || "").localeCompare(b.ad || "", "tr-TR"));
  $("icerik").innerHTML = ust("Telefonlar", "Depoya bağlı telefonlar. Yetki ve dondurma anında o telefona geçer.",
    liste.length ? `<button class="btn tehlike" id="hepsiCikar">${ikon("cop")}Bütün telefonları çıkar</button>` : "") + `
    <div class="kart">${liste.length ? `<div class="tablo-kap"><table><thead><tr><th>Ad</th><th>Cihaz</th><th>Katıldı</th><th>Son işlem</th><th>Yetki</th><th>Dondur</th><th></th></tr></thead><tbody>
      ${liste.map((u) => `<tr${u.dondur ? ' style="opacity:.6"' : ""}><td><b>${esc(u.ad)}</b></td><td>${esc(u.cihaz || "")}</td><td class="zayif">${gunYaz(tarihOf(u.zaman))}</td><td class="zayif">${sonH[u.uid] ? tarihYaz(sonH[u.uid]) : "—"}</td>
        <td><select class="kucuk" data-yetki="${esc(u.uid)}" aria-label="${esc(u.ad)} yetkisi">${YETKI.map(([k, a]) => `<option value="${k}"${(u.yetki || "tam") === k ? " selected" : ""}>${a}</option>`).join("")}</select></td>
        <td><button class="anahtar${u.dondur ? " acik" : ""}" data-dondur="${esc(u.uid)}" role="switch" aria-checked="${u.dondur ? "true" : "false"}" aria-label="${esc(u.ad)} dondur"></button></td>
        <td style="white-space:nowrap"><button class="btn" data-uad="${esc(u.uid)}">Adı</button> <button class="btn tehlike" data-ucikar="${esc(u.uid)}">Çıkar</button></td></tr>`).join("")}
    </tbody></table></div>` : `<div class="bos">Bağlı telefon yok.</div>`}</div>
    <div class="kart" style="margin-top:18px"><div class="satirlar">
      <div class="satir"><div class="metin"><b>Yetkiler</b><span>Sadece bakar: stokları görür, değiştiremez. Giriş-çıkış: giriş, çıkış ve depolar arası aktarma. Giriş-çıkış ve sayım: bunlara ek olarak sayım. Tam yetki: ilaç ve depo ekleme, silme, düzenleme dahil her şey.</span></div></div>
      <div class="satir"><div class="metin"><b>Dondurma</b><span>Telefon depodan çıkmaz ama hiçbir şey göremez ve yapamaz. Dondurma kalkınca kendiliğinden geri gelir.</span></div></div>
    </div></div>`;
  document.querySelectorAll("[data-yetki]").forEach((s) => s.onchange = async () => {
    try { await updateDoc(D("uyeler", s.dataset.yetki), { yetki: s.value }); bildir("Yetki değişti."); } catch (e) { bildir(hataYaz(e), true); }
  });
  document.querySelectorAll("[data-dondur]").forEach((b) => b.onclick = async () => {
    const u = uyeler.find((x) => x.uid === b.dataset.dondur);
    try { await updateDoc(D("uyeler", u.uid), { dondur: !u.dondur }); bildir(u.dondur ? `${u.ad} açıldı.` : `${u.ad} donduruldu.`); } catch (e) { bildir(hataYaz(e), true); }
  });
  document.querySelectorAll("[data-uad]").forEach((b) => b.onclick = async () => {
    const u = uyeler.find((x) => x.uid === b.dataset.uad);
    const v = await pencere({ baslik: "Telefonun adı", metin: "Hareketlerde bu ad görünür.", alanlar: [{ et: "Ad", deger: u.ad, gerekli: true }], tamam: "Kaydet" });
    if (!v) return; try { await updateDoc(D("uyeler", u.uid), { ad: v[0].trim() }); bildir("Kaydedildi."); } catch (e) { bildir(hataYaz(e), true); }
  });
  document.querySelectorAll("[data-ucikar]").forEach((b) => b.onclick = async () => {
    const u = uyeler.find((x) => x.uid === b.dataset.ucikar);
    if (!(await pencere({ baslik: `${u.ad} çıkarılsın mı?`, metin: "Bu telefon depodan çıkar. Tekrar katılmak için dükkan şifresi gerekir.", tamam: "Çıkar", tehlike: true }))) return;
    try { await deleteDoc(D("uyeler", u.uid)); bildir("Çıkarıldı."); } catch (e) { bildir(hataYaz(e), true); }
  });
  if ($("hepsiCikar")) $("hepsiCikar").onclick = async () => {
    const v = await pencere({ baslik: "Bütün telefonlar çıkarılsın mı?", metin: `${liste.length} telefon depodan çıkar. Hepsi dükkan şifresiyle yeniden katılmak zorunda kalır. Şifreyi de değiştirmek istersen önce Ayarlar'dan değiştir. Onaylamak için <b>ÇIKAR</b> yaz.`, alanlar: [{ et: "Onay" }], tamam: "Hepsini Çıkar", tehlike: true });
    if (!v || v[0].trim().toLocaleUpperCase("tr-TR") !== "ÇIKAR") return v && bildir("Onay yazılmadı.", true);
    try { await partiYaz(liste.map((u) => (b) => b.delete(D("uyeler", u.uid)))); bildir("Bütün telefonlar çıkarıldı."); } catch (e) { bildir(hataYaz(e), true); }
  };
}

/* ---------------- EXCEL VE YEDEK ---------------- */
let X_ = null;
const xlsx = async () => X_ || (X_ = await import("./vendor/xlsx.js"));
const BASLIKLAR = ["İlaç", "Kategori", "Birim", "Depo", "Stok", "Uyarı sınırı", "Alış fiyatı"];
async function excelIndir({ hareketListe, sadece } = {}) {
  const X = await xlsx(), wb = X.utils.book_new();
  if (sadece !== "hareket") {
    const stok = ilaclar.map((i) => {
      const r = { "İlaç": i.ad, "Kategori": i.kategori || "", "Birim": i.birim || "" };
      depolar.forEach((d) => { r[duzAd(d.ad)] = depoStok(i, d.id); });
      r["Toplam"] = toplamStok(i); r["Uyarı sınırı"] = Number(i.altSinir || 0); r["Alış fiyatı"] = Number(i.fiyat || 0); r["Değer"] = Number(i.fiyat || 0) * toplamStok(i);
      return r;
    });
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(stok), "Stok");
  }
  const hl = hareketListe || hareketler;
  X.utils.book_append_sheet(wb, X.utils.json_to_sheet(hl.map((h) => ({
    "Zaman": tarihOf(h.zaman) || "", "İlaç": h.ilacAd, "İşlem": TUR_AD[h.tur] || h.tur, "Miktar": Number(h.miktar || 0), "Birim": h.birim || "",
    "Depo": h.depoAd || depoAd(h.depoId), "Hedef depo": h.hedefAd || "", "Önce": h.onceki ?? "", "Sonra": h.sonraki ?? "", "Kim": h.kim || "", "Not": h.not || ""
  })), { cellDates: true }), "Hareketler");
  if (sadece !== "hareket") X.utils.book_append_sheet(wb, X.utils.json_to_sheet(uyeler.map((u) => ({ "Ad": u.ad, "Cihaz": u.cihaz || "", "Yetki": (YETKI.find((y) => y[0] === (u.yetki || "tam")) || [])[1], "Donduruldu": u.dondur ? "Evet" : "", "Katıldı": tarihOf(u.zaman) || "" }))), "Telefonlar");
  X.writeFile(wb, `Deppo ${sadece === "hareket" ? "Hareketler" : "Rapor"} ${new Date().toISOString().slice(0, 10)}.xlsx`);
}
function aktarCiz() {
  $("icerik").innerHTML = ust("Excel ve Yedek", "") + `
    <div class="izgara iki">
      <div class="kart"><div class="kart-bas"><h2>Excel'e aktar</h2></div><div class="satirlar">
        <div class="satir"><div class="metin"><b>Tam rapor</b><span>Stok (depo depo, değeriyle), yüklü bütün hareketler ve telefonlar; üç sayfa.</span></div><button class="btn ana" id="xRapor">${ikon("aktar")}İndir</button></div>
        <div class="satir"><div class="metin"><b>Yükleme şablonu</b><span>Excel'den toplu ilaç girmek için boş şablon.</span></div><button class="btn" id="xSablon">${ikon("aktar")}Şablon</button></div>
      </div></div>
      <div class="kart"><div class="kart-bas"><h2>Excel'den yükle</h2></div><div class="satirlar">
        <div class="satir"><div class="metin"><b>Toplu ilaç ve stok girişi</b><span>Sütunlar: ${BASLIKLAR.join(", ")}. Aynı addaki ilaç güncellenir, yoksa eklenir. Stok, satırdaki depoda o sayıya ayarlanır ve “Düzeltme” kaydı düşer.</span></div>
          <label class="btn ana" style="cursor:pointer">${ikon("yukle")}Dosya seç<input type="file" id="xDosya" accept=".xlsx,.xls,.csv" hidden></label></div>
        <div id="xOnizleme"></div>
      </div></div>
      <div class="kart"><div class="kart-bas"><h2>Yedek</h2></div><div class="satirlar">
        <div class="satir"><div class="metin"><b>Yedek indir</b><span>Depolar, ilaçlar, yüklü hareketler ve telefon listesi tek dosyada (JSON). Ayda bir indirip sakla.</span></div><button class="btn" id="yIndir">${ikon("aktar")}İndir</button></div>
        <div class="satir"><div class="metin"><b>Yedekten geri yükle</b><span>Yedekteki depolar ve ilaçlar şu anki hallerinin üstüne yazılır; yedekte olup burada olmayan hareket kayıtları eklenir. Hiçbir kayıt silinmez.</span></div>
          <label class="btn tehlike" style="cursor:pointer">${ikon("yukle")}Dosya seç<input type="file" id="yDosya" accept=".json" hidden></label></div>
      </div></div>
    </div>`;
  $("xRapor").onclick = () => excelIndir();
  $("xSablon").onclick = async () => {
    const X = await xlsx(), wb = X.utils.book_new();
    const ornek = [BASLIKLAR, ["Örnek İlaç", "Ot İlaçları", "Litre", depolar[0] ? duzAd(depolar[0].ad) : "Depo adı", 10, 3, 250]];
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(ornek), "Ilaclar"); X.writeFile(wb, "Deppo Yukleme Sablonu.xlsx");
  };
  $("xDosya").onchange = (e) => e.target.files[0] && excelOku(e.target.files[0]);
  $("yIndir").onclick = () => {
    const temiz = (a) => JSON.parse(JSON.stringify(a, (k, v) => (v && typeof v.toDate === "function" ? v.toDate().toISOString() : k === "anahtar" ? undefined : v)));
    const veri = { uygulama: "Macar Depo", surum: 2, tarih: new Date().toISOString(), depolar: temiz(depolar), ilaclar: temiz(ilaclar), hareketler: temiz(hareketler), telefonlar: temiz(uyeler) };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(veri, null, 1)], { type: "application/json" }));
    a.download = `Deppo Yedek ${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  $("yDosya").onchange = (e) => e.target.files[0] && yedekYukle(e.target.files[0]);
}
async function excelOku(dosya) {
  const X = await xlsx();
  let satirlar;
  try {
    const wb = X.read(await dosya.arrayBuffer(), { type: "array" });
    satirlar = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" });
  } catch (e) { return bildir("Dosya okunamadı.", true); }
  const al = (r, ...adlar) => { for (const k of Object.keys(r)) if (adlar.some((a) => sade(k) === sade(a))) return r[k]; return ""; };
  const plan = [], hatalar = [];
  satirlar.forEach((r, n) => {
    const ad = String(al(r, "İlaç", "Ilac", "Ad", "İlaç adı")).trim(); if (!ad) return;
    const depoYazi = String(al(r, "Depo")).trim(), stokHam = al(r, "Stok", "Adet", "Miktar");
    const d = depoYazi ? depolar.find((x) => sade(x.ad) === sade(depoYazi) || sade(duzAd(x.ad)).replace(/ depo$/, "") === sade(depoYazi).replace(/ depo$/, "")) : null;
    if (depoYazi && !d) { hatalar.push(`${n + 2}. satır: “${depoYazi}” adında depo yok`); return; }
    const stok = stokHam === "" ? null : sayiOku(stokHam);
    if (stok !== null && (!isFinite(stok) || stok < 0)) { hatalar.push(`${n + 2}. satır: stok sayı değil`); return; }
    if (stok !== null && !d && !depolar.length) { hatalar.push(`${n + 2}. satır: stok için depo gerekli`); return; }
    plan.push({ ad, kategori: String(al(r, "Kategori", "Raf")).trim(), birim: String(al(r, "Birim")).trim(), depo: d ? d.id : stok !== null ? ilkDepo() : null, stok,
      sinir: sayiOku(al(r, "Uyarı sınırı", "Uyari siniri", "Sınır")), fiyat: sayiOku(al(r, "Alış fiyatı", "Alis fiyati", "Fiyat")), var: ilaclar.find((i) => sade(i.ad) === sade(ad)) });
  });
  const yeni = plan.filter((p) => !p.var).length;
  $("xOnizleme").innerHTML = `<div style="padding:14px 18px;display:flex;flex-direction:column;gap:10px">
    <b>${plan.length} satır okundu: ${yeni} yeni ilaç, ${plan.length - yeni} güncelleme.</b>
    ${hatalar.length ? `<div style="color:var(--kirmizi)">${hatalar.slice(0, 8).map(esc).join("<br>")}${hatalar.length > 8 ? `<br>ve ${hatalar.length - 8} hata daha` : ""}</div>` : ""}
    <div class="yukleme-onizleme"><table><thead><tr><th>İlaç</th><th>Durum</th><th>Depo</th><th class="n">Stok</th></tr></thead><tbody>
      ${plan.slice(0, 200).map((p) => `<tr><td>${esc(p.ad)}</td><td>${p.var ? "güncellenecek" : "<b>eklenecek</b>"}</td><td>${p.depo ? esc(depoAd(p.depo)) : ""}</td><td class="n">${p.stok === null ? "" : sayiYaz(p.stok)}</td></tr>`).join("")}
    </tbody></table></div>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" id="xIptal">Vazgeç</button><button class="btn ana" id="xUygula" ${plan.length ? "" : "disabled"}>Uygula</button></div></div>`;
  $("xIptal").onclick = () => { $("xOnizleme").innerHTML = ""; };
  $("xUygula").onclick = async () => {
    $("xUygula").disabled = true; $("xUygula").textContent = "Yazılıyor…";
    const islemler = [];
    for (const p of plan) {
      if (p.var) {
        const i = p.var, deg = { guncel: serverTimestamp() };
        if (p.kategori) deg.kategori = p.kategori; if (p.birim) deg.birim = p.birim;
        if (isFinite(p.sinir)) deg.altSinir = p.sinir; if (isFinite(p.fiyat)) deg.fiyat = p.fiyat;
        const once = p.depo ? depoStok(i, p.depo) : 0;
        if (p.stok !== null && p.depo && p.stok !== once) {
          const s = stoklarTam(i); s[p.depo] = p.stok; deg.stoklar = s; deg.stok = Object.values(s).reduce((a, x) => a + Number(x || 0), 0);
          i.stoklar = s; // aynı dosyada aynı ilaç tekrar gelirse önceki satırın üstüne yazsın
          const kayit = { ilacId: i.id, ilacAd: i.ad, birim: i.birim || "", tur: "duzeltme", miktar: Math.abs(p.stok - once), onceki: once, sonraki: p.stok, depoId: p.depo, depoAd: depoAd(p.depo), kim: kim(), uid: ben.uid, not: "Excel'den yükleme", zaman: serverTimestamp() };
          islemler.push((b) => b.set(doc(K("hareketler")), kayit));
        }
        islemler.push((b) => b.update(D("ilaclar", i.id), deg));
      } else {
        const ref = doc(K("ilaclar")), stok = p.stok || 0, stoklar = {};
        if (p.depo) stoklar[p.depo] = stok;
        islemler.push((b) => b.set(ref, { ad: p.ad, kategori: p.kategori || "Diğer", birim: p.birim || "Adet", stok, stoklar, altSinir: isFinite(p.sinir) ? p.sinir : 0, fiyat: isFinite(p.fiyat) ? p.fiyat : 0, olusturan: kim(), zaman: serverTimestamp(), guncel: serverTimestamp() }));
        if (stok > 0) islemler.push((b) => b.set(doc(K("hareketler")), { ilacId: ref.id, ilacAd: p.ad, birim: p.birim || "Adet", tur: "giris", miktar: stok, onceki: 0, sonraki: stok, depoId: p.depo, depoAd: depoAd(p.depo), kim: kim(), uid: ben.uid, not: "Excel'den yükleme", zaman: serverTimestamp() }));
      }
    }
    try { await partiYaz(islemler); await ozetKaydi("Excel'den yükleme", `${plan.length} satır işlendi`); bildir(`${plan.length} satır işlendi.`); $("xOnizleme").innerHTML = ""; }
    catch (e) { bildir(hataYaz(e), true); $("xUygula").disabled = false; $("xUygula").textContent = "Uygula"; }
  };
}
async function yedekYukle(dosya) {
  let v;
  try { v = JSON.parse(await dosya.text()); } catch (e) { return bildir("Yedek dosyası okunamadı.", true); }
  if (!Array.isArray(v.ilaclar) || !Array.isArray(v.depolar)) return bildir("Bu bir Deppo yedeği değil.", true);
  const varH = new Set(hareketler.map((h) => h.id));
  const eksikH = (v.hareketler || []).filter((h) => h.id && !varH.has(h.id));
  const ok = await pencere({ baslik: "Yedekten geri yükle", metin: `Yedek tarihi: <b>${esc(v.tarih ? new Date(v.tarih).toLocaleString("tr-TR") : "bilinmiyor")}</b><br>${v.depolar.length} depo ve ${v.ilaclar.length} ilaç şu anki hallerinin üstüne yazılacak, ${eksikH.length} eksik hareket kaydı eklenecek. Yedekte olmayan şu anki ilaçlar silinmez. Onaylamak için <b>YÜKLE</b> yaz.`, alanlar: [{ et: "Onay" }], tamam: "Geri Yükle", tehlike: true });
  if (!ok || ok[0].trim().toLocaleUpperCase("tr-TR") !== "YÜKLE") return ok && bildir("Onay yazılmadı.", true);
  const tarihCevir = (o) => { const r = { ...o }; delete r.id; for (const k of ["zaman", "guncel", "sonSayim"]) if (typeof r[k] === "string") r[k] = new Date(r[k]); return r; };
  try {
    await partiYaz([
      ...v.depolar.map((d) => (b) => b.set(D("depolar", d.id), tarihCevir(d))),
      ...v.ilaclar.map((i) => (b) => b.set(D("ilaclar", i.id), tarihCevir(i))),
      ...eksikH.map((h) => (b) => b.set(D("hareketler", h.id), tarihCevir(h))),
      ...(Number(v.genelSinir) > 0 ? [(b) => b.set(D("ayar", "genel"), { genelSinir: Number(v.genelSinir), kim: kim(), zaman: serverTimestamp() })] : [])
    ]);
    bildir("Yedek geri yüklendi.");
  } catch (e) { bildir(hataYaz(e), true); }
}

/* ---------------- AYARLAR ---------------- */
function ayarCiz() {
  $("icerik").innerHTML = ust("Ayarlar", "") + `
    <div class="kart"><div class="kart-bas"><h2>Şifreler</h2></div><div class="satirlar">
      <div class="satir"><div class="metin"><b>Dükkan şifresi</b><span>Telefonların depoya katılırken girdiği şifre. Değiştirmek bağlı telefonları çıkarmaz; yeni katılacaklar yeni şifreyi kullanır.</span></div><button class="btn" id="aDukkan">Değiştir</button></div>
      <div class="satir"><div class="metin"><b>Yönetici şifresi</b><span>Bu panele giriş şifresi. Değiştirmek açık yönetici girişlerini kapatmaz.</span></div><button class="btn" id="aYonetici">Değiştir</button></div>
    </div></div>
    <div class="kart"><div class="kart-bas"><h2>Yönetici girişleri</h2><span class="ac">Bu paneli açmış bilgisayar ve telefonlar</span></div><div class="satirlar">
      ${yoneticiler.map((y) => `<div class="satir"><div class="metin"><b>${esc(y.ad)}${y.uid === ben.uid ? " · bu cihaz" : ""}</b><span>${gunYaz(tarihOf(y.zaman))}</span></div><button class="btn tehlike" data-ykapat="${esc(y.uid)}">${y.uid === ben.uid ? "Çıkış yap" : "Kapat"}</button></div>`).join("")}
    </div></div>
    <div class="kart"><div class="satirlar"><div class="satir"><div class="metin"><b>Telefon uygulaması</b><span>Çalışanların kullandığı uygulama</span></div><a class="btn" href="./" target="_blank" rel="noopener">Aç</a></div></div></div>`;
  const sifreSor = async (baslik, enAz) => {
    const v = await pencere({ baslik, alanlar: [{ et: `Yeni şifre (en az ${enAz} karakter)`, tip: "password", gerekli: true }, { et: "Tekrar", tip: "password", gerekli: true }], tamam: "Değiştir" });
    if (!v) return null; if (v[0].length < enAz) { bildir(`En az ${enAz} karakter olmalı.`, true); return null; }
    if (v[0] !== v[1]) { bildir("İki şifre aynı değil.", true); return null; } return v[0];
  };
  $("aDukkan").onclick = async () => { const s = await sifreSor("Dükkan şifresi", 6); if (!s) return; try { await updateDoc(D("gizli", "giris"), { ozet: await dukkanOzet(s) }); bildir("Dükkan şifresi değişti."); } catch (e) { bildir(hataYaz(e), true); } };
  $("aYonetici").onclick = async () => { const s = await sifreSor("Yönetici şifresi", 8); if (!s) return; try { await updateDoc(D("gizli", "admin"), { ozet: await yoneticiOzet(s) }); bildir("Yönetici şifresi değişti."); } catch (e) { bildir(hataYaz(e), true); } };
  document.querySelectorAll("[data-ykapat]").forEach((b) => b.onclick = async () => {
    const kendim = b.dataset.ykapat === ben.uid;
    if (!kendim && !(await pencere({ baslik: "Yönetici girişi kapatılsın mı?", metin: "O cihaz tekrar girmek için yönetici şifresine ihtiyaç duyar.", tamam: "Kapat", tehlike: true }))) return;
    try { await deleteDoc(D("yoneticiler", b.dataset.ykapat)); if (kendim) cikis("Çıkış yapıldı."); else bildir("Kapatıldı."); } catch (e) { bildir(hataYaz(e), true); }
  });
}
