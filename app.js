/* Macar Depo — ilaç deposu stok takibi
   Telefonlar Firebase (Firestore) üzerinden canlı eşitlenir; internet yokken de çalışır. */
import {
  initializeApp, getAuth, signInAnonymously, onAuthStateChanged, signOut,
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy, limit,
  writeBatch, increment, serverTimestamp
} from "./vendor/firebase.js";

const SURUM = "1.0.0";
const firebaseConfig = {
  apiKey: "AIzaSyANp6T99lwUHCk49x4M2P5XfJA9us4mJAI",
  authDomain: "macar-stok.firebaseapp.com",
  projectId: "macar-stok",
  storageBucket: "macar-stok.firebasestorage.app",
  messagingSenderId: "103367982301",
  appId: "1:103367982301:web:7dc42a3641fc23407bef34"
};
const VARSAYILAN_KATEGORI = ["Ot İlaçları", "Mantar İlaçları", "Böcek İlaçları", "Yaprak Gübreleri", "Tohum İlaçları", "Diğer"];
const BIRIMLER = ["Adet", "Kutu", "Koli", "Litre", "Kg", "Paket"];

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
let db;
try { db = initializeFirestore(fb, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
catch (e) { db = initializeFirestore(fb, {}); }

/* ---------------- yardımcılar ---------------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const kucuk = (s) => String(s ?? "").toLocaleLowerCase("tr-TR");
const sade = (s) => kucuk(s).replace(/[çğıöşüâîû]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" }[c])).trim();
const sayiYaz = (n) => Number(n || 0).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const sayiOku = (v) => { const x = parseFloat(String(v ?? "").replace(/\s/g, "").replace(",", ".")); return isFinite(x) ? x : NaN; };
const ik = (ad) => `<svg class="ik"><use href="#i-${ad}"/></svg>`;
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } };
async function ozet(sifre) {
  const veri = new TextEncoder().encode("macar-depo|" + sifre);
  const h = await crypto.subtle.digest("SHA-256", veri);
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function zamanYaz(ts) {
  const t = ts && ts.toDate ? ts.toDate() : (ts ? new Date(ts) : null);
  if (!t) return "şimdi";
  const simdi = new Date(), fark = (simdi - t) / 1000;
  const saat = t.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  if (fark < 60) return "az önce";
  if (t.toDateString() === simdi.toDateString()) return "bugün " + saat;
  const dun = new Date(simdi); dun.setDate(dun.getDate() - 1);
  if (t.toDateString() === dun.toDateString()) return "dün " + saat;
  return t.toLocaleDateString("tr-TR", { day: "numeric", month: "short" }) + " " + saat;
}
let bildirimZaman = null;
function bildir(yazi, kotu) {
  const b = $("bildirim");
  b.textContent = yazi; b.className = "bildirim goster" + (kotu ? " kotu" : "");
  clearTimeout(bildirimZaman); bildirimZaman = setTimeout(() => { b.className = "bildirim" + (kotu ? " kotu" : ""); }, 2200);
}
function ekranGoster(ad) {
  for (const e of ["eYukleniyor", "eGiris", "eUyg"]) $(e).classList.toggle("gizli", e !== ad);
}

/* ---------------- durum ---------------- */
let ben = null;                 // { uid, ad }
let ilaclar = [];               // [{id, ad, kategori, birim, stok, altSinir}]
let hareketler = [];
let uyeler = [];
let aktifSayfa = "stok", filtre = "tumu", araMetni = "";
let dinleyiciler = [];
let bekleyenYazma = false, onbellektenMi = false;

const azMi = (i) => Number(i.altSinir) > 0 && Number(i.stok || 0) <= Number(i.altSinir);
const ilacBul = (id) => ilaclar.find((x) => x.id === id);
function kategoriler() {
  const s = new Set(VARSAYILAN_KATEGORI);
  ilaclar.forEach((i) => i.kategori && s.add(i.kategori));
  return [...s];
}

/* ---------------- giriş ---------------- */
let kuruluVar = true;
onAuthStateChanged(auth, async (k) => {
  if (!k) {
    try { await signInAnonymously(auth); } catch (e) { girisEkrani("İnternet bağlantısı gerekiyor. Bağlanınca tekrar dene."); }
    return;
  }
  // Daha önce katılmış telefon: internet olmasa da doğrudan aç
  const kayitli = ls("md_uye_" + k.uid);
  if (kayitli) { ben = { uid: k.uid, ad: kayitli }; uygulamayiAc(); return; }
  try {
    const u = await getDoc(doc(db, "uyeler", k.uid));
    if (u.exists()) { ls("md_uye_" + k.uid, u.data().ad); ben = { uid: k.uid, ad: u.data().ad }; uygulamayiAc(); return; }
  } catch (e) {}
  try { kuruluVar = (await getDoc(doc(db, "durum", "kurulum"))).exists(); } catch (e) { kuruluVar = true; }
  girisEkrani();
});

function girisEkrani(hata) {
  ekranGoster("eGiris");
  const ilk = !kuruluVar;
  $("girisBaslik").textContent = ilk ? "Depoyu kur" : "Macar Depo";
  $("girisAciklama").textContent = ilk
    ? "İlk kurulum. Adını yaz ve dükkan şifresini belirle. Diğer telefonlar bu şifreyle katılacak."
    : "Depoya katılmak için adını ve dükkan şifresini gir. Bu telefon bir kere girince hatırlanır.";
  $("gSifreEtiket").textContent = ilk ? "Dükkan şifresi belirle (en az 6 karakter)" : "Dükkan şifresi";
  $("gSifre2Alan").classList.toggle("gizli", !ilk);
  $("gBtn").textContent = ilk ? "Depoyu kur" : "Giriş yap";
  $("gAd").value = $("gAd").value || ls("md_son_ad") || "";
  $("gHata").textContent = hata || "";
}

$("gBtn").addEventListener("click", girisYap);
$("gSifre").addEventListener("keydown", (e) => { if (e.key === "Enter") ($("gSifre2Alan").classList.contains("gizli") ? girisYap() : $("gSifre2").focus()); });
$("gSifre2").addEventListener("keydown", (e) => { if (e.key === "Enter") girisYap(); });
$("gAd").addEventListener("keydown", (e) => { if (e.key === "Enter") $("gSifre").focus(); });

async function girisYap() {
  const ad = $("gAd").value.trim(), sifre = $("gSifre").value, h = $("gHata");
  if (!ad) { h.textContent = "Adını yaz."; $("gAd").focus(); return; }
  if (!sifre) { h.textContent = "Şifreyi yaz."; $("gSifre").focus(); return; }
  const k = auth.currentUser;
  if (!k) { h.textContent = "İnternet bağlantısı gerekiyor."; return; }
  const btn = $("gBtn"); btn.disabled = true; h.textContent = "";
  try {
    const anahtar = await ozet(sifre);
    if (!kuruluVar) {
      if (sifre.length < 6) throw new Error("Şifre en az 6 karakter olmalı.");
      if (sifre !== $("gSifre2").value) throw new Error("İki şifre aynı değil.");
      await setDoc(doc(db, "gizli", "giris"), { ozet: anahtar });
      await setDoc(doc(db, "durum", "kurulum"), { kuruldu: true, zaman: serverTimestamp(), kuran: ad });
    }
    await setDoc(doc(db, "uyeler", k.uid), { ad, anahtar, zaman: serverTimestamp(), cihaz: cihazAdi() });
    ls("md_uye_" + k.uid, ad); ls("md_son_ad", ad);
    ben = { uid: k.uid, ad };
    $("gSifre").value = $("gSifre2").value = "";
    uygulamayiAc();
    bildir(kuruluVar ? "Hoş geldin " + ad : "Depo kuruldu");
  } catch (e) {
    const izin = String(e && (e.code || e.message)).includes("permission");
    h.textContent = izin ? (kuruluVar ? "Şifre yanlış." : "Depo başka bir telefondan kurulmuş, sayfayı yenile.") : (e.message || "Olmadı, tekrar dene.");
    if (izin && !kuruluVar) kuruluVar = true;
  } finally { btn.disabled = false; }
}
function cihazAdi() {
  const u = navigator.userAgent;
  if (/iPhone/.test(u)) return "iPhone";
  if (/iPad|Macintosh/.test(u) && navigator.maxTouchPoints > 1) return "iPad";
  if (/Android/.test(u)) return "Android";
  if (/Windows/.test(u)) return "Bilgisayar";
  return "Cihaz";
}
// Bu telefon başka biri tarafından depodan çıkarıldıysa giriş ekranına dön
function uyelikKontrol() {
  const d = onSnapshot(doc(db, "uyeler", ben.uid), (s) => {
    if (s.metadata.fromCache) return;
    if (!s.exists()) { cikisYap("Bu telefon depodan çıkarıldı. Tekrar katılmak için şifreyi gir."); }
    else if (s.data().ad && s.data().ad !== ben.ad) { ben.ad = s.data().ad; ls("md_uye_" + ben.uid, ben.ad); }
  }, () => {});
  dinleyiciler.push(d);
}
async function cikisYap(not) {
  dinleyiciler.forEach((d) => { try { d(); } catch (e) {} }); dinleyiciler = [];
  if (ben) ls("md_uye_" + ben.uid, null);
  ben = null; ilaclar = []; hareketler = []; uyeler = []; acik = false;
  uc3dKapat(); levhaKapat();
  kuruluVar = true;
  girisEkrani(not);
}

/* ---------------- veri dinleme ---------------- */
let acik = false;
function uygulamayiAc() {
  ekranGoster("eUyg");
  if (acik) return; acik = true;
  if (!dinleyiciler.length) uyelikKontrol();
  dinleyiciler.push(onSnapshot(collection(db, "ilaclar"), { includeMetadataChanges: true }, (s) => {
    ilaclar = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.ad.localeCompare(b.ad, "tr-TR"));
    bekleyenYazma = s.metadata.hasPendingWrites; onbellektenMi = s.metadata.fromCache;
    baglantiYaz(); ciz();
  }, (e) => hataYakala(e)));
  dinleyiciler.push(onSnapshot(query(collection(db, "hareketler"), orderBy("zaman", "desc"), limit(400)), { includeMetadataChanges: true }, (s) => {
    hareketler = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    if (aktifSayfa === "gecmis") gecmisCiz();
    if (levhaIlac) ilacKartiTazele();
  }, (e) => hataYakala(e)));
  dinleyiciler.push(onSnapshot(collection(db, "uyeler"), (s) => {
    uyeler = s.docs.map((d) => ({ uid: d.id, ...d.data() }));
    if (aktifSayfa === "ayar") ayarCiz();
  }, () => {}));
  ciz();
}
function hataYakala(e) {
  if (String(e && e.code).includes("permission")) cikisYap("Bu telefonun depoya erişimi yok. Şifreyle tekrar katıl.");
}
function baglantiYaz() {
  const cevrimici = navigator.onLine && !onbellektenMi;
  $("bagNokta").className = "nokta " + (cevrimici ? "bagli" : "yok");
  $("bagYazi").textContent = !navigator.onLine ? "İnternet yok" : bekleyenYazma ? "Gönderiliyor" : cevrimici ? "Eşitlendi" : "Bağlanıyor";
}
window.addEventListener("online", baglantiYaz);
window.addEventListener("offline", baglantiYaz);

/* ---------------- sayfalar ---------------- */
document.querySelectorAll(".alt-menu button").forEach((b) => b.addEventListener("click", () => sayfaAc(b.dataset.sayfa)));
function sayfaAc(ad) {
  aktifSayfa = ad;
  document.querySelectorAll(".alt-menu button").forEach((b) => b.classList.toggle("aktif", b.dataset.sayfa === ad));
  document.querySelectorAll(".sayfa").forEach((s) => s.classList.toggle("aktif", s.id === "s-" + ad));
  $("baslik").textContent = { stok: "Stok", gecmis: "Geçmiş", depo: "Depo", ayar: "Ayarlar" }[ad];
  $("araAlan").classList.toggle("gizli", ad === "ayar" || ad === "depo");
  $("ekleBtn").classList.toggle("gizli", ad !== "stok");
  $("cipler").classList.toggle("gizli", ad !== "stok");
  $("ara").placeholder = ad === "gecmis" ? "İlaç ya da kişi ara" : "İlaç ara";
  if (ad === "depo") uc3dAc(); else uc3dKapat();
  ciz();
  $("icerik").scrollTop = 0;
}
function ciz() {
  const az = ilaclar.filter(azMi).length;
  $("azRozet").textContent = az; $("azRozet").classList.toggle("gizli", !az);
  if (aktifSayfa === "stok") stokCiz();
  else if (aktifSayfa === "gecmis") gecmisCiz();
  else if (aktifSayfa === "ayar") ayarCiz();
  else if (aktifSayfa === "depo") uc3dGuncelle();
}

$("ara").addEventListener("input", () => { araMetni = $("ara").value; $("araTemizle").classList.toggle("gizli", !araMetni); ciz(); });
$("araTemizle").addEventListener("click", () => { $("ara").value = ""; araMetni = ""; $("araTemizle").classList.add("gizli"); ciz(); $("ara").focus(); });
$("cipler").addEventListener("click", (e) => { const b = e.target.closest(".cip"); if (!b) return; filtre = b.dataset.f; ciz(); });

function eslesir(i, q) { if (!q) return true; const s = sade(q); return sade(i.ad).includes(s) || sade(i.kategori).includes(s); }

function satirHTML(i) {
  return `<button class="satir${azMi(i) ? " az" : ""}" data-ilac="${esc(i.id)}">
    <div class="orta"><div class="ad">${esc(i.ad)}</div><div class="alt-yazi">${esc(i.kategori || "Kategorisiz")}${azMi(i) ? " · azaldı" : ""}</div></div>
    <div class="sayi"><b>${sayiYaz(i.stok)}</b><small>${esc(i.birim || "Adet")}</small></div></button>`;
}

function stokCiz() {
  const az = ilaclar.filter(azMi);
  const katlar = kategoriler().filter((k) => ilaclar.some((i) => i.kategori === k));
  $("cipler").innerHTML = `<button class="cip${filtre === "tumu" ? " aktif" : ""}" data-f="tumu">Tümü ${ilaclar.length ? "(" + ilaclar.length + ")" : ""}</button>` +
    (az.length ? `<button class="cip kirmizi${filtre === "az" ? " aktif" : ""}" data-f="az">Azalan (${az.length})</button>` : "") +
    katlar.map((k) => `<button class="cip${filtre === "k:" + k ? " aktif" : ""}" data-f="k:${esc(k)}">${esc(k)}</button>`).join("");
  if (filtre === "az" && !az.length) filtre = "tumu";

  const el = $("s-stok");
  if (!ilaclar.length) {
    el.innerHTML = `<div class="bos"><b>Depo boş</b>Sağ alttaki artı ile ilk ilacı ekle.</div>`;
    return;
  }
  let liste = ilaclar.filter((i) => eslesir(i, araMetni));
  if (filtre === "az") liste = liste.filter(azMi);
  else if (filtre.startsWith("k:")) liste = liste.filter((i) => i.kategori === filtre.slice(2));
  if (!liste.length) { el.innerHTML = `<div class="bos">“${esc(araMetni)}” ile eşleşen ilaç yok.</div>`; return; }

  let h = "";
  if (filtre === "tumu" && !araMetni && az.length) {
    h += `<button class="uyari-serit" data-f="az">${ik("uyari")}${az.length} ilaç azaldı, göster</button>`;
  }
  if (filtre === "tumu" && !araMetni) {
    for (const k of kategoriler()) {
      const g = liste.filter((i) => (i.kategori || "Diğer") === k);
      if (g.length) h += `<div class="bolum">${esc(k)}</div><div class="liste">${g.map(satirHTML).join("")}</div>`;
    }
  } else {
    h += `<div class="liste" style="margin-top:12px">${liste.map(satirHTML).join("")}</div>`;
  }
  el.innerHTML = h;
}

$("icerik").addEventListener("click", (e) => {
  const s = e.target.closest("[data-ilac]"); if (s) { ilacKartiAc(s.dataset.ilac); return; }
  const f = e.target.closest(".uyari-serit"); if (f) { filtre = "az"; ciz(); }
});

/* ---------------- geçmiş ---------------- */
function hareketHTML(h) {
  const isaret = h.tur === "giris" ? "+" : h.tur === "cikis" ? "−" : "=";
  const mik = h.tur === "sayim"
    ? `${sayiYaz(h.sonraki)}<div class="alt-y">${h.sonraki - h.onceki === 0 ? "fark yok" : "fark " + (h.sonraki - h.onceki > 0 ? "+" : "") + sayiYaz(h.sonraki - h.onceki)}</div>`
    : `${isaret}${sayiYaz(h.miktar)}<div class="alt-y">${esc(h.birim || "")}</div>`;
  const turAd = { giris: "Giriş", cikis: "Çıkış", sayim: "Sayım" }[h.tur] || "";
  return `<div class="hareket" data-ilac="${esc(h.ilacId)}"><div class="tur ${h.tur}">${isaret}</div>
    <div class="orta"><div class="ust-y">${esc(h.ilacAd)}</div><div class="alt-y">${turAd} · ${esc(h.kim)} · ${zamanYaz(h.zaman)}${h.not ? " · " + esc(h.not) : ""}</div></div>
    <div class="mik">${mik}</div></div>`;
}
function gecmisCiz() {
  const q = sade(araMetni);
  const l = hareketler.filter((h) => !q || sade(h.ilacAd).includes(q) || sade(h.kim).includes(q));
  $("s-gecmis").innerHTML = l.length
    ? `<div class="liste" style="margin-top:8px">${l.slice(0, 300).map(hareketHTML).join("")}</div>`
    : `<div class="bos">${hareketler.length ? "Eşleşen hareket yok." : "<b>Henüz hareket yok</b>Giriş, çıkış ve sayımlar burada görünür."}</div>`;
}

/* ---------------- alttan açılan kart ---------------- */
let levhaIlac = null;
function levhaAc(html) {
  $("levha").innerHTML = `<div class="tutamac"></div>` + html;
  $("levha").scrollTop = 0;
  $("perde").classList.add("acik"); $("levha").classList.add("acik");
}
function levhaKapat() {
  $("perde").classList.remove("acik"); $("levha").classList.remove("acik");
  levhaIlac = null;
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
}
$("perde").addEventListener("click", levhaKapat);
// aşağı kaydırarak kapatma
(() => {
  let y0 = null;
  $("levha").addEventListener("touchstart", (e) => { if ($("levha").scrollTop <= 0) y0 = e.touches[0].clientY; }, { passive: true });
  $("levha").addEventListener("touchmove", (e) => { if (y0 !== null && e.touches[0].clientY - y0 > 90) { y0 = null; levhaKapat(); } }, { passive: true });
  $("levha").addEventListener("touchend", () => { y0 = null; });
})();

let islemTur = "cikis";
function ilacKartiAc(id, tur) {
  const i = ilacBul(id); if (!i) return;
  levhaIlac = id; islemTur = tur || "cikis";
  levhaAc(`<div id="kartIc"></div>`);
  ilacKartiTazele(true);
}
function ilacKartiTazele(ilk) {
  const i = ilacBul(levhaIlac);
  if (!i) { levhaKapat(); return; }
  const kart = $("kartIc"); if (!kart) return;
  const eskiDeger = !ilk && $("mGir") ? $("mGir").value : "";
  const son = hareketler.filter((h) => h.ilacId === i.id).slice(0, 6);
  kart.innerHTML = `
    <h2>${esc(i.ad)}</h2><div class="kat">${esc(i.kategori || "Kategorisiz")}${Number(i.altSinir) > 0 ? " · alt sınır " + sayiYaz(i.altSinir) : ""}</div>
    <div class="stok-buyuk${azMi(i) ? " az" : ""}"><b>${sayiYaz(i.stok)}</b><span>${esc(i.birim || "Adet")}${azMi(i) ? " · azaldı" : ""}</span></div>
    <div class="secici" id="turSec">
      <button data-t="giris" class="${islemTur === "giris" ? "aktif" : ""}">Giriş</button>
      <button data-t="cikis" class="${islemTur === "cikis" ? "aktif" : ""}">Çıkış</button>
      <button data-t="sayim" class="${islemTur === "sayim" ? "aktif" : ""}">Sayım</button>
    </div>
    <div class="miktar">
      <button id="mEksi" aria-label="Azalt">−</button>
      <input id="mGir" inputmode="decimal" placeholder="${islemTur === "sayim" ? "Raftaki" : "0"}" autocomplete="off">
      <button id="mArti" aria-label="Arttır">+</button>
    </div>
    <div class="hizli" id="hizli">${islemTur === "sayim" ? "" : [1, 5, 10, 20].map((n) => `<button data-n="${n}">${n}</button>`).join("")}</div>
    <div class="sonuc-yazi" id="sonucYazi"></div>
    <button class="btn" id="kaydetBtn">${{ giris: "Girişi kaydet", cikis: "Çıkışı kaydet", sayim: "Sayımı kaydet" }[islemTur]}</button>
    <div class="kucuk-btnler"><button class="btn ikinci" id="duzenleBtn">Düzenle</button><button class="btn ikinci" id="kapatBtn">Kapat</button></div>
    ${son.length ? `<div class="son-hareketler"><div class="bolum" style="margin-left:2px">Son hareketler</div><div class="liste">${son.map(hareketHTML).join("")}</div></div>` : ""}`;
  const g = $("mGir"); g.value = eskiDeger;
  const sonucYaz = () => {
    const m = sayiOku(g.value), y = $("sonucYazi");
    if (!isFinite(m) || m < 0) { y.innerHTML = islemTur === "sayim" ? "Raftaki gerçek sayıyı yaz." : ""; return; }
    const st = Number(i.stok || 0);
    if (islemTur === "sayim") { const f = m - st; y.innerHTML = f === 0 ? "Sistemdekiyle aynı." : `Sistemde ${sayiYaz(st)}, fark <b>${f > 0 ? "+" : ""}${sayiYaz(f)}</b>`; }
    else y.innerHTML = `Yeni stok: <b>${sayiYaz(islemTur === "giris" ? st + m : st - m)} ${esc(i.birim || "")}</b>`;
  };
  g.addEventListener("input", sonucYaz);
  g.addEventListener("keydown", (e) => { if (e.key === "Enter") hareketKaydet(); });
  sonucYaz();
  $("turSec").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; islemTur = b.dataset.t; ilacKartiTazele(); setTimeout(() => $("mGir").focus(), 50); };
  $("mArti").onclick = () => { g.value = sayiYaz((sayiOku(g.value) || 0) + 1).replace(/\./g, ""); sonucYaz(); };
  $("mEksi").onclick = () => { g.value = sayiYaz(Math.max(0, (sayiOku(g.value) || 0) - 1)).replace(/\./g, ""); sonucYaz(); };
  $("hizli").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; g.value = b.dataset.n; sonucYaz(); };
  $("kaydetBtn").onclick = hareketKaydet;
  $("kapatBtn").onclick = levhaKapat;
  $("duzenleBtn").onclick = () => ilacFormu(i);
  $("kartIc").querySelectorAll(".hareket").forEach((h) => h.removeAttribute("data-ilac"));
}

function hareketKaydet() {
  const i = ilacBul(levhaIlac); if (!i) return;
  const m = sayiOku($("mGir").value);
  if (!isFinite(m) || m < 0 || (islemTur !== "sayim" && m === 0)) { bildir("Adedi yaz", true); $("mGir").focus(); return; }
  const st = Number(i.stok || 0);
  if (islemTur === "cikis" && m > st && !confirm(`Stokta ${sayiYaz(st)} ${i.birim || ""} görünüyor. Yine de ${sayiYaz(m)} çıkış yapılsın mı?`)) return;
  const sonraki = islemTur === "giris" ? st + m : islemTur === "cikis" ? st - m : m;
  const b = writeBatch(db);
  b.set(doc(collection(db, "hareketler")), {
    ilacId: i.id, ilacAd: i.ad, birim: i.birim || "", tur: islemTur, miktar: m, onceki: st, sonraki,
    kim: ben.ad, uid: ben.uid, zaman: serverTimestamp()
  });
  const ref = doc(db, "ilaclar", i.id);
  if (islemTur === "sayim") b.update(ref, { stok: m, guncel: serverTimestamp(), sonSayim: serverTimestamp() });
  else b.update(ref, { stok: increment(islemTur === "giris" ? m : -m), guncel: serverTimestamp() });
  b.commit().catch((e) => bildir("Kaydedilemedi: " + (e.code || e.message), true));
  const yazi = { giris: `${sayiYaz(m)} ${i.birim || ""} giriş`, cikis: `${sayiYaz(m)} ${i.birim || ""} çıkış`, sayim: `Sayım kaydedildi` }[islemTur];
  bildir(i.ad + ": " + yazi);
  if (navigator.vibrate) navigator.vibrate(15);
  levhaKapat();
}

/* ---------------- ilaç ekle / düzenle ---------------- */
$("ekleBtn").addEventListener("click", () => ilacFormu(null));
function ilacFormu(i) {
  const yeni = !i;
  levhaIlac = null;
  const kat = i ? i.kategori : (filtre.startsWith("k:") ? filtre.slice(2) : "");
  let secKat = kat, secBirim = i ? (i.birim || "Adet") : "Kutu";
  levhaAc(`
    <h2>${yeni ? "Yeni ilaç" : "İlacı düzenle"}</h2>
    <div style="height:14px"></div>
    <label class="alan"><span>İlacın adı</span><input class="girdi" id="fAd" maxlength="60" value="${esc(i ? i.ad : araMetni)}" autocomplete="off"></label>
    <div class="alan"><span>Kategori</span><div class="birimler" id="fKat"></div>
      <input class="girdi" id="fKatYeni" placeholder="ya da yeni kategori yaz" style="margin-top:10px" maxlength="30"></div>
    <div class="alan"><span>Birim</span><div class="birimler" id="fBirim">${BIRIMLER.map((b) => `<button data-b="${b}" class="${b === secBirim ? "aktif" : ""}">${b}</button>`).join("")}</div></div>
    <div class="form-satir">
      ${yeni ? `<label class="alan"><span>Şu anki stok</span><input class="girdi" id="fStok" inputmode="decimal" placeholder="0"></label>` : ""}
      <label class="alan"><span>Uyarı sınırı</span><input class="girdi" id="fSinir" inputmode="decimal" placeholder="ör. 5" value="${i && Number(i.altSinir) > 0 ? sayiYaz(i.altSinir) : ""}"></label>
    </div>
    <div class="ayar-not" style="margin:-4px 2px 16px">Stok uyarı sınırına inince ilaç kırmızı görünür. Boş bırakılırsa uyarı yok.</div>
    <div class="hata" id="fHata"></div>
    <button class="btn" id="fKaydet">${yeni ? "İlacı ekle" : "Kaydet"}</button>
    <div class="kucuk-btnler">${yeni ? "" : `<button class="btn tehlike" id="fSil">İlacı sil</button>`}<button class="btn ikinci" id="fVazgec">Vazgeç</button></div>`);
  const katCiz = () => { $("fKat").innerHTML = kategoriler().map((k) => `<button data-k="${esc(k)}" class="${k === secKat ? "aktif" : ""}">${esc(k)}</button>`).join(""); };
  katCiz();
  $("fKat").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; secKat = b.dataset.k; $("fKatYeni").value = ""; katCiz(); };
  $("fKatYeni").oninput = () => { if ($("fKatYeni").value.trim()) { secKat = ""; katCiz(); } };
  $("fBirim").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; secBirim = b.dataset.b; $("fBirim").querySelectorAll("button").forEach((x) => x.classList.toggle("aktif", x === b)); };
  $("fVazgec").onclick = () => (i ? ilacKartiAc(i.id) : levhaKapat());
  if (!yeni) $("fSil").onclick = async () => {
    if (!confirm(`${i.ad} silinsin mi? Geçmişteki hareketleri kalır.`)) return;
    deleteDoc(doc(db, "ilaclar", i.id)).catch((e) => bildir("Silinemedi: " + (e.code || e.message), true));
    levhaKapat(); bildir(i.ad + " silindi");
  };
  $("fKaydet").onclick = () => {
    const ad = $("fAd").value.trim().replace(/\s+/g, " ");
    const kategori = $("fKatYeni").value.trim() || secKat;
    const sinir = $("fSinir").value.trim() ? sayiOku($("fSinir").value) : 0;
    const stok = yeni && $("fStok").value.trim() ? sayiOku($("fStok").value) : 0;
    const h = $("fHata");
    if (!ad) { h.textContent = "İlacın adını yaz."; return; }
    if (!kategori) { h.textContent = "Bir kategori seç ya da yaz."; return; }
    if (!isFinite(sinir) || sinir < 0 || !isFinite(stok) || stok < 0) { h.textContent = "Sayıları kontrol et."; return; }
    const ayni = ilaclar.find((x) => sade(x.ad) === sade(ad) && (!i || x.id !== i.id));
    if (ayni) { h.textContent = "Bu adla bir ilaç zaten var."; return; }
    if (yeni) {
      const ref = doc(collection(db, "ilaclar"));
      const b = writeBatch(db);
      b.set(ref, { ad, kategori, birim: secBirim, stok, altSinir: sinir, olusturan: ben.ad, zaman: serverTimestamp(), guncel: serverTimestamp() });
      if (stok > 0) b.set(doc(collection(db, "hareketler")), { ilacId: ref.id, ilacAd: ad, birim: secBirim, tur: "giris", miktar: stok, onceki: 0, sonraki: stok, kim: ben.ad, uid: ben.uid, not: "ilk kayıt", zaman: serverTimestamp() });
      b.commit().catch((e) => bildir("Kaydedilemedi: " + (e.code || e.message), true));
      levhaKapat(); bildir(ad + " eklendi");
    } else {
      updateDoc(doc(db, "ilaclar", i.id), { ad, kategori, birim: secBirim, altSinir: sinir, guncel: serverTimestamp() })
        .catch((e) => bildir("Kaydedilemedi: " + (e.code || e.message), true));
      bildir("Kaydedildi"); ilacKartiAc(i.id);
    }
  };
  if (yeni) setTimeout(() => $("fAd").focus(), 250);
}

/* ---------------- ayarlar ---------------- */
function ayarCiz() {
  const digerleri = uyeler.slice().sort((a, b) => (a.ad || "").localeCompare(b.ad || "", "tr-TR"));
  $("s-ayar").innerHTML = `
    <div class="bolum">Bu telefon</div>
    <div class="ayar-grup">
      <button class="ayar-satir" id="aAd">Adın<span class="sag">${esc(ben ? ben.ad : "")}</span></button>
    </div>
    <div class="ayar-not">Yaptığın giriş, çıkış ve sayımlar bu adla kaydedilir.</div>

    <div class="bolum">Depodaki telefonlar (${digerleri.length})</div>
    <div class="ayar-grup">${digerleri.map((u) => `<div class="ayar-satir">${esc(u.ad)}<span class="sag">${esc(u.cihaz || "")}${u.uid === (ben && ben.uid) ? " · bu telefon" : ""}</span>${u.uid === (ben && ben.uid) ? "" : `<button class="sag" style="margin-left:14px;color:var(--kirmizi)" data-cikar="${esc(u.uid)}">Çıkar</button>`}</div>`).join("") || `<div class="ayar-satir" style="color:var(--soluk)">Yükleniyor</div>`}</div>
    <div class="ayar-not">Kaybolan ya da işten ayrılan birinin telefonunu çıkar. Tekrar katılmak için dükkan şifresi gerekir.</div>

    <div class="bolum">Depo</div>
    <div class="ayar-grup">
      <button class="ayar-satir" id="aSifre">Dükkan şifresini değiştir</button>
      <button class="ayar-satir" id="aYedek">${ik("indir")}Yedek indir<span class="sag">${ilaclar.length} ilaç</span></button>
    </div>
    <div class="ayar-not">Yedek dosyası bütün ilaçları ve hareketleri içerir. Ayda bir indirip saklaman iyi olur.</div>

    <div class="ayar-grup"><button class="ayar-satir kirmizi" id="aCikis">Bu telefonda depodan çık</button></div>
    <div class="ayar-not" style="text-align:center;margin-top:24px">Macar Depo ${SURUM}</div>`;
  $("aAd").onclick = () => {
    const ad = prompt("Adın", ben.ad);
    if (!ad || !ad.trim()) return;
    ben.ad = ad.trim().slice(0, 30); ls("md_uye_" + ben.uid, ben.ad);
    updateDoc(doc(db, "uyeler", ben.uid), { ad: ben.ad }).catch(() => {});
    ayarCiz(); bildir("Adın değişti");
  };
  $("aSifre").onclick = sifreDegistir;
  $("aYedek").onclick = yedekIndir;
  $("aCikis").onclick = async () => {
    if (!confirm("Bu telefon depodan çıkarılsın mı? Tekrar girmek için şifre gerekir.")) return;
    try { await deleteDoc(doc(db, "uyeler", ben.uid)); } catch (e) {}
    await cikisYap();
  };
  $("s-ayar").querySelectorAll("[data-cikar]").forEach((b) => b.onclick = () => {
    const u = uyeler.find((x) => x.uid === b.dataset.cikar);
    if (!u || !confirm(`${u.ad} (${u.cihaz || "telefon"}) depodan çıkarılsın mı?`)) return;
    deleteDoc(doc(db, "uyeler", u.uid)).then(() => bildir(u.ad + " çıkarıldı")).catch((e) => bildir("Olmadı: " + (e.code || e.message), true));
  });
}
function sifreDegistir() {
  levhaAc(`<h2>Dükkan şifresi</h2><div class="kat">Yeni telefonlar bu şifreyle katılır. Şu an girmiş telefonlar çıkmaz.</div><div style="height:16px"></div>
    <label class="alan"><span>Yeni şifre (en az 6 karakter)</span><input class="girdi" id="yS1" type="password" autocomplete="new-password"></label>
    <label class="alan"><span>Tekrar</span><input class="girdi" id="yS2" type="password" autocomplete="new-password"></label>
    <div class="hata" id="ySHata"></div><button class="btn" id="ySKaydet">Şifreyi değiştir</button>
    <div class="kucuk-btnler"><button class="btn ikinci" id="ySVazgec">Vazgeç</button></div>`);
  $("ySVazgec").onclick = levhaKapat;
  $("ySKaydet").onclick = async () => {
    const a = $("yS1").value, b = $("yS2").value, h = $("ySHata");
    if (a.length < 6) { h.textContent = "En az 6 karakter."; return; }
    if (a !== b) { h.textContent = "İki şifre aynı değil."; return; }
    if (!navigator.onLine) { h.textContent = "Şifre değiştirmek için internet lazım."; return; }
    try { await setDoc(doc(db, "gizli", "giris"), { ozet: await ozet(a) }); levhaKapat(); bildir("Şifre değişti"); }
    catch (e) { h.textContent = "Olmadı: " + (e.code || e.message); }
  };
}
function yedekIndir() {
  const temiz = (o) => JSON.parse(JSON.stringify(o, (k, v) => (v && typeof v === "object" && typeof v.toDate === "function") ? v.toDate().toISOString() : v));
  const veri = { program: "macar-depo", surum: SURUM, tarih: new Date().toISOString(), ilaclar: temiz(ilaclar), hareketler: temiz(hareketler) };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(veri, null, 1)], { type: "application/json" }));
  a.download = "macar-depo-yedek-" + new Date().toISOString().slice(0, 10) + ".json";
  document.body.appendChild(a); a.click(); a.remove();
  bildir("Yedek indirildi");
}

/* ---------------- 3D depo (zevk için) ---------------- */
let uc = null, ucYukleniyor = null;
async function uc3dAc() {
  document.body.classList.add("uc-acik");
  $("sahne3d").classList.remove("gizli"); $("ucBilgi").classList.remove("gizli");
  $("s-depo").innerHTML = "";
  if (!uc) {
    if (!ucYukleniyor) ucYukleniyor = import("./depo3d.js").then((m) => m.kur($("sahne3d"), { ilacSec: (id) => ilacKartiAc(id) }));
    uc = await ucYukleniyor;
  }
  if (aktifSayfa !== "depo") return;
  uc.baslat(); uc3dGuncelle();
}
function uc3dKapat() {
  document.body.classList.remove("uc-acik");
  $("sahne3d").classList.add("gizli"); $("ucBilgi").classList.add("gizli");
  if (uc) uc.durdur();
}
function uc3dGuncelle() {
  if (!uc) return;
  const katlar = kategoriler().filter((k) => ilaclar.some((i) => i.kategori === k));
  uc.guncelle(katlar.map((k) => ({ ad: k, ilaclar: ilaclar.filter((i) => i.kategori === k).map((i) => ({ id: i.id, ad: i.ad, stok: Number(i.stok || 0), az: azMi(i), altSinir: Number(i.altSinir || 0) })) })));
}

// Yeni sürüm: kullanıcı bir şey yazarken değil, kart kapalıyken yenile
function yenidenYukle() {
  if ($("levha").classList.contains("acik")) { setTimeout(yenidenYukle, 3000); return; }
  bildir("Yeni sürüm yüklendi"); setTimeout(() => location.reload(), 900);
}
/* ---------------- servis çalışanı (çevrimdışı açılış + güncelleme) ---------------- */
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").then((r) => {
    r.addEventListener("updatefound", () => {
      const yeni = r.installing;
      yeni && yeni.addEventListener("statechange", () => { if (yeni.state === "installed" && navigator.serviceWorker.controller) yenidenYukle(); });
    });
  }).catch(() => {});
}
