/* Deppo — ilaç deposu stok takibi
   Arayüz Apple Human Interface Guidelines'a göre: büyük başlık, gruplu listeler,
   alttan açılan sayfalar (Vazgeç / Kaydet), sekme çubuğu, sistem renkleri ve sistem fontu.
   Telefonlar Firebase (Firestore) üzerinden canlı eşitlenir; internet yokken de çalışır. */
import {
  initializeApp, getAuth, signInAnonymously, onAuthStateChanged,
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy, limit,
  writeBatch, increment, serverTimestamp
} from "./vendor/firebase.js";
import { bildirimKur, kuyrugaEkle, gonder, dene, destek, abonelik, abonelikBitir } from "./bildirim.js?v=1.8.0";

const SURUM = "1.8.0";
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
const TEMALAR = [["sade", "Sade", "#f2f2f7", "#8e8e93"], ["mor", "Mor", "#9a7bf0", "#e57bbf"], ["pembe", "Pembe", "#f08bbf", "#ffb07a"], ["okyanus", "Okyanus", "#4fb3e8", "#4ad6c0"],
  ["orman", "Orman", "#6cc98f", "#c7d66a"], ["gunbatimi", "Gün Batımı", "#ffb067", "#e2508a"], ["gece", "Gece", "#3b2f7a", "#6a2f63"]];
const TUR_AD = { giris: "Giriş", cikis: "Çıkış", sayim: "Sayım", aktar: "Aktar", duzeltme: "Düzeltme", geriAl: "Geri Alındı", yeni: "Yeni İlaç", duzenle: "Düzenleme", sil: "Silindi", depo: "Depo" };
// Stok değiştirmeyen bilgi kayıtları: ne yapıldığı "not" alanında yazar
const BILGI = ["yeni", "duzenle", "sil", "depo"];

const fb = initializeApp(firebaseConfig);
/* Deppo: her dükkanın verisi dukkanlar/<kod>/ altında. Taşınmamış eski Macar Tarım verisi kökte (P = ""). */
let P = "", dukkanKod = null, dukkanBilgi = null;
const K = (c) => collection(db, P + c);
const D = (c, ...id) => doc(db, P + c, ...id);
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
const sem = (ad, sinif) => `<svg class="sem${sinif ? " " + sinif : ""}" aria-hidden="true"><use href="#s-${ad}"/></svg>`;
const OK = `<svg class="sem ok" viewBox="0 0 8 14" aria-hidden="true"><use href="#s-ok"/></svg>`;
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } };
const titresim = () => { if (navigator.vibrate) navigator.vibrate(10); };
// Liquid Glass: Chrome (Android/bilgisayar) camda kırılmayı destekler; iPhone Safari desteklemez
if (window.chrome && !/iPhone|iPad/.test(navigator.userAgent)) document.documentElement.classList.add("kirilma");
// Bölümlü kontrollerde seçili olanın altında kayan cam damla
const damlaYer = {};
function damlalar(kok) {
  (kok || document).querySelectorAll(".bolumlu").forEach((b, n) => {
    const sec = b.querySelector("button.secili"); if (!sec || !b.offsetWidth) return;
    const anahtar = b.dataset.anahtar || b.id || "b" + n;
    let d = b.querySelector(":scope > .damla");
    if (!d) { d = document.createElement("div"); d.className = "damla"; b.prepend(d); }
    const hedef = { x: sec.offsetLeft, w: sec.offsetWidth }, once = damlaYer[anahtar];
    if (once && !d.style.width) { d.style.transition = "none"; d.style.width = once.w + "px"; d.style.transform = `translateX(${once.x}px)`; void d.offsetWidth; d.style.transition = ""; }
    d.style.width = hedef.w + "px"; d.style.transform = `translateX(${hedef.x}px)`;
    damlaYer[anahtar] = hedef;
  });
}
window.addEventListener("resize", () => damlalar());
async function ozet(sifre) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("macar-depo|" + sifre));
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const tarihOf = (ts) => (ts && ts.toDate ? ts.toDate() : ts ? new Date(ts) : new Date());
const saatYaz = (t) => t.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
function gunBasligi(t) {
  const bugun = new Date(); const dun = new Date(); dun.setDate(dun.getDate() - 1);
  if (t.toDateString() === bugun.toDateString()) return "Bugün";
  if (t.toDateString() === dun.toDateString()) return "Dün";
  return t.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" });
}
function ekranGoster(ad) { for (const e of ["eYukleniyor", "eGiris", "eUyg"]) $(e).classList.toggle("gizli", e !== ad); }

/* ---------------- durum ---------------- */
let ben = null;
let ilaclar = [], hareketler = [], uyeler = [], depolar = [];
let genelSinir = 0, abone = null;
let aktifSayfa = "ana", aktifDepo = ls("md_depo"), aktifKat = null, filtre = "tumu", araMetni = "";
let dinleyiciler = [];
let bekleyenYazma = false, onbellektenMi = true;
/* Fiziksel depolar: her ilacın her depodaki sayısı i.stoklar[depoId] içinde, i.stok hepsinin toplamı.
   Depolar eklenmeden önce girilmiş stok (stoklar alanı yok) ilk depoya aittir. */
const depoBul = (id) => depolar.find((d) => d.id === id);
const ilkDepo = () => depolar[0] ? depolar[0].id : null;
const depoAd = (id) => { const d = depoBul(id); return d ? duzAd(d.ad) : "Silinmiş depo"; };
function depoStok(i, d) {
  if (i.stoklar && typeof i.stoklar === "object") return Number(i.stoklar[d] || 0);
  return d === ilkDepo() ? Number(i.stok || 0) : 0;
}
function stoklarTam(i) {
  if (i.stoklar && typeof i.stoklar === "object") return { ...i.stoklar };
  const s = {}; if (ilkDepo()) s[ilkDepo()] = Number(i.stok || 0); return s;
}
// Uyarı sınırı: önce o deponun kendi sınırı, yoksa ilacın sınırı, o da yoksa dükkanın genel sınırı. 0 = uyarı yok.
function sinirOf(i, d) {
  const s = i.sinirlar && typeof i.sinirlar === "object" ? i.sinirlar[d] : null;
  if (s !== null && s !== undefined) return Number(s) || 0;
  return Number(i.altSinir) > 0 ? Number(i.altSinir) : genelSinir;
}
// Azalan: o depoda var (0'dan büyük) ve uyarı sınırına inmiş
const azMi = (i, d) => { const s = depoStok(i, d), n = sinirOf(i, d); return n > 0 && s > 0 && s <= n; };
// Biten: o depoda önceden vardı, sınırı var ve şimdi hiç yok
const bittiMi = (i, d) => !!(i.stoklar && typeof i.stoklar === "object" && d in i.stoklar) && depoStok(i, d) <= 0 && sinirOf(i, d) > 0;
/* Kayıt + bildirim. hareketYaz kaydı gruba ekler, yolla grubu gönderir ve bildirimleri çıkarır. */
function hareketYaz(b, kayit) {
  const ref = doc(K("hareketler"));
  b.set(ref, { ...kayit, kim: ben.ad, uid: ben.uid, zaman: serverTimestamp() });
  (b.__bildir || (b.__bildir = [])).push(ref.id);
}
function yolla(b, hataBas = "Kaydedilemedi: ") {
  (b.__bildir || []).forEach((h) => kuyrugaEkle(dukkanKod, h));
  return b.commit().then(() => { gonder(); }).catch((e) => alert(hataBas + (e.code || e.message)));
}
// Depo adı gösterimi: büyük harfle yazılmışsa düzelt, seçicide tekrar eden "Depo" kelimesini at
const trBaslik = (s) => String(s || "").toLocaleLowerCase("tr-TR").replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toLocaleUpperCase("tr-TR"));
const duzAd = (s) => (s === String(s).toLocaleUpperCase("tr-TR") ? trBaslik(s) : String(s || "")).trim();
const kisaAd = (s) => { const k = duzAd(s).replace(/(^|\s)depo(su)?(\s|$)/gi, " ").replace(/\s+/g, " ").trim(); return k || duzAd(s); };
// Yetki (yönetici panelinden verilir): bakis = sadece bakar, hareket = giriş/çıkış/aktar, sayim = + sayım, tam = her şey
const yetkim = () => (ben && ben.yetki) || "tam";
const tamYetki = () => yetkim() === "tam";
const islemYapar = () => yetkim() !== "bakis";
const varsayilanDepo = () => depoBul(aktifDepo) ? aktifDepo : ilkDepo();
const ilacBul = (id) => ilaclar.find((x) => x.id === id);
function kategoriler() {
  const s = new Set(VARSAYILAN_KATEGORI);
  ilaclar.forEach((i) => i.kategori && s.add(i.kategori));
  return [...s];
}

/* ---------------- giriş ----------------
   1) Bu telefon bir dükkana kayıtlı mı (kullanicilar/<uid>) -> o dükkanı aç
   2) Değilse ve eski Macar Tarım verisi henüz taşınmadıysa, eski üyeyse eski düzende aç
   3) Hiçbiri değilse: dükkan kodu, ad ve şifreyle giriş */
const kodTemiz = (s) => String(s || "").toLocaleLowerCase("tr-TR").replace(/[çğıöşü]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" }[c])).replace(/[^a-z0-9-]/g, "");
function dukkanaGec(kod) { dukkanKod = kod; P = kod ? "dukkanlar/" + kod + "/" : ""; }
onAuthStateChanged(auth, async (k) => {
  if (!k) {
    try { await signInAnonymously(auth); } catch (e) { girisEkrani("İnternet bağlantısı gerekiyor. Bağlanınca yeniden aç."); }
    return;
  }
  // Hızlı açılış: bu telefon daha önce bir dükkana girdi
  const kayitliKod = ls("md_dukkan_" + k.uid), kayitli = ls("md_uye_" + k.uid);
  if (kayitliKod && kayitli) { dukkanaGec(kayitliKod); ben = { uid: k.uid, ad: kayitli }; uygulamayiAc(); return; }
  try {
    const kk = await getDoc(doc(db, "kullanicilar", k.uid));
    if (kk.exists() && kk.data().dukkan) {
      const kod = kk.data().dukkan; dukkanaGec(kod);
      const u = await getDoc(D("uyeler", k.uid));
      if (u.exists()) {
        ls("md_dukkan_" + k.uid, kod); ls("md_uye_" + k.uid, u.data().ad);
        ben = { uid: k.uid, ad: u.data().ad }; uygulamayiAc(); return;
      }
      dukkanaGec(null);
    }
  } catch (e) {}
  // Eski düzen (taşınmadan önceki Macar Tarım telefonları)
  let tasinma = null;
  try { const t = await getDoc(doc(db, "durum", "tasindi")); tasinma = t.exists() ? t.data() : null; } catch (e) {}
  if (!tasinma || tasinma.durum !== "bitti") {
    if (kayitli) { dukkanaGec(null); ben = { uid: k.uid, ad: kayitli }; uygulamayiAc(); return; }
    try {
      const u = await getDoc(doc(db, "uyeler", k.uid));
      if (u.exists()) { dukkanaGec(null); ls("md_uye_" + k.uid, u.data().ad); ben = { uid: k.uid, ad: u.data().ad }; uygulamayiAc(); return; }
    } catch (e) {}
  }
  girisEkrani();
});

function girisEkrani(hata) {
  ekranGoster("eGiris");
  $("girisBaslik").textContent = "Deppo";
  $("girisAciklama").textContent = "Dükkan kodunu, adını ve dükkan şifresini gir. Bu telefon bir kere girince hatırlanır.";
  $("gSifre").placeholder = "Dükkan şifresi";
  $("gSifre2Alan").classList.add("gizli");
  $("gNot").textContent = "Dükkan kodunu ve şifreyi dükkan sahibinden al.";
  $("gBtn").textContent = "Giriş Yap";
  $("gKod").value = $("gKod").value || ls("md_son_kod") || "";
  $("gAd").value = $("gAd").value || ls("md_son_ad") || "";
  $("gHata").textContent = hata || "";
}
$("gBtn").addEventListener("click", girisYap);
$("gKod").addEventListener("keydown", (e) => { if (e.key === "Enter") $("gAd").focus(); });
$("gAd").addEventListener("keydown", (e) => { if (e.key === "Enter") $("gSifre").focus(); });
$("gSifre").addEventListener("keydown", (e) => { if (e.key === "Enter") girisYap(); });

async function girisYap() {
  const kod = kodTemiz($("gKod").value), ad = $("gAd").value.trim(), sifre = $("gSifre").value, h = $("gHata");
  if (!kod) { h.textContent = "Dükkan kodunu yaz."; $("gKod").focus(); return; }
  if (!ad) { h.textContent = "Adını yaz."; $("gAd").focus(); return; }
  if (!sifre) { h.textContent = "Şifreyi yaz."; $("gSifre").focus(); return; }
  const k = auth.currentUser;
  if (!k) { h.textContent = "İnternet bağlantısı gerekiyor."; return; }
  const btn = $("gBtn"), eski = btn.textContent;
  btn.disabled = true; btn.textContent = "Giriş yapılıyor…"; h.textContent = "";
  try {
    let d;
    try { d = await getDoc(doc(db, "dukkanlar", kod)); } catch (e) { throw new Error("İnternet bağlantısını kontrol et."); }
    if (!d.exists()) throw new Error("Bu kodla bir dükkan yok. Kodu kontrol et.");
    if (!dukkanAcikMi(d.data())) throw new Error("Bu dükkanın aboneliği kapalı. Dükkan sahibiyle konuş.");
    dukkanaGec(kod);
    const anahtar = await ozet(sifre);
    try { await setDoc(D("uyeler", k.uid), { ad, anahtar, zaman: serverTimestamp(), cihaz: cihazAdi() }); }
    catch (e) { dukkanaGec(null); throw new Error(String(e && e.code).includes("permission") ? "Şifre yanlış." : "Olmadı, tekrar dene."); }
    await setDoc(doc(db, "kullanicilar", k.uid), { dukkan: kod, zaman: serverTimestamp() });
    ls("md_dukkan_" + k.uid, kod); ls("md_uye_" + k.uid, ad); ls("md_son_ad", ad); ls("md_son_kod", kod);
    ben = { uid: k.uid, ad };
    $("gSifre").value = "";
    uygulamayiAc();
  } catch (e) {
    h.textContent = e.message || "Olmadı, tekrar dene.";
  } finally { btn.disabled = false; btn.textContent = eski; }
}
// Abonelik: kapatılmamış ve bitiş tarihi geçmemiş
function dukkanAcikMi(v) {
  if (!v) return true;
  if (v.aktif === false) return false;
  if (v.bitis && v.bitis.toDate && v.bitis.toDate() < new Date()) return false;
  return true;
}
let kilitli = false;
function dukkanDinle() {
  if (!dukkanKod) {
    // Eski düzen: Deppo'ya taşınma bitince uygulamayı yeniden aç
    dinleyiciler.push(onSnapshot(doc(db, "durum", "tasindi"), (s) => {
      if (s.exists() && s.data().durum === "bitti") location.reload();
    }, () => {}));
    return;
  }
  dinleyiciler.push(onSnapshot(doc(db, "dukkanlar", dukkanKod), (s) => {
    if (!s.exists()) return;
    dukkanBilgi = s.data();
    const once = kilitli; kilitli = !dukkanAcikMi(dukkanBilgi);
    $("kilitNot").classList.toggle("gizli", !kilitli);
    sakaGoster();
    if (once && !kilitli) location.reload();
    document.title = (dukkanBilgi.ad || "Deppo") + " · Deppo";
    if (aktifSayfa === "ana") { $("buyukBaslik").textContent = sayfaBasligi(); ciz(); }
    if (aktifSayfa === "ayar") ayarCiz();
  }, () => {}));
}
function cihazAdi() {
  const u = navigator.userAgent;
  if (/iPhone/.test(u)) return "iPhone";
  if (/iPad|Macintosh/.test(u) && navigator.maxTouchPoints > 1) return "iPad";
  if (/Android/.test(u)) return "Android";
  if (/Windows/.test(u)) return "Bilgisayar";
  return "Cihaz";
}
/* Geçici dükkan şakası: yalnızca kendi dükkanımızda, 31 Aralık 2026'da kayıtlı cihazlarda, cihaz başına tek sefer.
   Şaka olduğunu hemen söyler. Kamera açılmaz, izin istenmez, hiçbir şey kaydedilmez ya da gönderilmez. */
function sakaGoster() {
  if (!ben || !ben.sakaUygun || ben.dondur || kilitli || ls("md_saka2") || $("sakaNot")) return;
  if (dukkanKod && !(dukkanBilgi && (dukkanBilgi.tasindi === true || dukkanKod.startsWith("macar")))) return;
  const d = document.createElement("div"); d.className = "don-not"; d.id = "sakaNot";
  d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", "Deppo");
  const dugme = "flex:1;min-height:48px;border:0;border-radius:14px;font:inherit;font-weight:600;color:inherit;background:color-mix(in srgb,currentColor 10%,transparent)";
  d.innerHTML = `<div class="kutu" aria-live="polite"><p class="t-title3">Deppo kameranı kullanmak istiyor</p><p class="ikinci">Depo içi takip için gereklidir.</p>
    <div style="display:flex;gap:10px;margin-top:10px"><button style="${dugme}">İzin Verme</button><button style="${dugme}">İzin Ver</button></div></div>`;
  d.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    d.querySelector(".kutu").innerHTML = `<p class="t-title3">Şaka yaptık</p><p class="ikinci">Kamera falan açılmadı.</p>
      <div style="display:flex;margin-top:10px"><button style="${dugme}">Tamam</button></div>`;
    const k = d.querySelector("button"); k.addEventListener("click", () => { ls("md_saka2", "1"); d.remove(); }); k.focus();
  }));
  document.body.appendChild(d);
}
function uyelikKontrol() {
  dinleyiciler.push(onSnapshot(D("uyeler", ben.uid), (s) => {
    if (s.metadata.fromCache) return;
    if (!s.exists()) { cikisYap("Bu telefon depodan çıkarıldı. Tekrar katılmak için şifreyi gir."); return; }
    const v = s.data();
    if (v.ad && v.ad !== ben.ad) { ben.ad = v.ad; ls("md_uye_" + ben.uid, ben.ad); }
    const eskiYetki = ben.yetki, eskiDon = ben.dondur;
    ben.yetki = v.yetki || "tam"; ben.dondur = v.dondur === true;
    $("donNot").classList.toggle("gizli", !ben.dondur);
    ben.sakaUygun = !(v.zaman && v.zaman.toDate) || v.zaman.toDate().getTime() < Date.parse("2026-12-31T14:05:00+03:00");
    sakaGoster();
    if (eskiDon && !ben.dondur) location.reload();
    if (eskiYetki !== ben.yetki) { sayfaAc(aktifSayfa, aktifKat, true); if (levhaIlac) ilacSayfasiTazele(); }
  }, () => {}));
}
let acik = false;
function cikisYap(not) {
  dinleyiciler.forEach((d) => { try { d(); } catch (e) {} }); dinleyiciler = [];
  if (ben) { ls("md_uye_" + ben.uid, null); ls("md_dukkan_" + ben.uid, null); }
  if (ben && dukkanKod) { try { deleteDoc(doc(db, "kullanicilar", ben.uid)); } catch (e) {} }
  dukkanaGec(null); dukkanBilgi = null; kilitli = false;
  ben = null; ilaclar = []; hareketler = []; uyeler = []; depolar = []; acik = false;
  anaKapat(); levhaKapat(true);
  girisEkrani(not);
}

/* ---------------- veri ---------------- */
function uygulamayiAc() {
  ekranGoster("eUyg");
  if (acik) return; acik = true;
  dukkanDinle();
  uyelikKontrol();
  dinleyiciler.push(onSnapshot(K("ilaclar"), { includeMetadataChanges: true }, (s) => {
    ilaclar = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.ad.localeCompare(b.ad, "tr-TR"));
    bekleyenYazma = s.metadata.hasPendingWrites; onbellektenMi = s.metadata.fromCache;
    ciz();
    if (levhaIlac) ilacSayfasiTazele();
  }, hataYakala));
  hareketDinle();
  dinleyiciler.push(onSnapshot(K("depolar"), (s) => {
    depolar = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }))
      .sort((a, b) => (a.sira || 0) - (b.sira || 0) || String(a.ad).localeCompare(String(b.ad), "tr-TR"));
    if (!depoBul(aktifDepo)) aktifDepo = ilkDepo();
    ciz();
    if (levhaIlac) ilacSayfasiTazele();
  }, () => {}));
  dinleyiciler.push(onSnapshot(K("uyeler"), (s) => {
    uyeler = s.docs.map((d) => ({ uid: d.id, ...d.data() }));
    if (aktifSayfa === "ayar") ayarCiz();
  }, () => {}));
  dinleyiciler.push(onSnapshot(D("ayar", "genel"), (s) => {
    const n = s.exists() ? Number(s.data().genelSinir) || 0 : 0;
    if (n !== genelSinir) { genelSinir = n; ciz(); }
  }, () => {}));
  if (dukkanKod) {
    dinleyiciler.push(onSnapshot(D("aboneler", ben.uid), (s) => { abone = s.exists() ? s.data() : null; if (aktifSayfa === "ayar") ayarCiz(); }, () => {}));
    bildirimKur(auth); aboneTazele();
  }
  sayfaAc("ana", null, true);
}
let hareketSiniri = 400, hareketKapat = null;
function hareketDinle() {
  if (hareketKapat) { hareketKapat(); dinleyiciler = dinleyiciler.filter((x) => x !== hareketKapat); }
  hareketKapat = onSnapshot(query(K("hareketler"), orderBy("zaman", "desc"), limit(hareketSiniri)), { includeMetadataChanges: true }, (s) => {
    hareketler = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    if (aktifSayfa === "gecmis") gecmisCiz();
    if (levhaIlac) ilacSayfasiTazele();
  }, hataYakala);
  dinleyiciler.push(hareketKapat);
}
let hataBakiliyor = false;
async function hataYakala(e) {
  if ((ben && ben.dondur) || kilitli || hataBakiliyor) return;
  if (!String(e && e.code).includes("permission")) return;
  hataBakiliyor = true;
  // Abonelik bittiyse çıkış yapma, kilit ekranını göster
  if (dukkanKod) {
    try {
      const s = await getDoc(doc(db, "dukkanlar", dukkanKod));
      if (s.exists() && !dukkanAcikMi(s.data())) { dukkanBilgi = s.data(); kilitli = true; $("kilitNot").classList.remove("gizli"); hataBakiliyor = false; return; }
    } catch (x) {}
  }
  hataBakiliyor = false;
  if (ben && ben.dondur) return;
  cikisYap("Bu telefonun depoya erişimi yok. Şifreyle tekrar katıl.");
}
function durumNotu() {
  if (!navigator.onLine) return "İnternet yok. Yaptıkların bu telefonda saklanıyor, bağlantı gelince gönderilecek.";
  if (bekleyenYazma) return "Değişiklikler gönderiliyor…";
  if (onbellektenMi) return "Bağlanıyor…";
  return "Bütün telefonlarla eşitlendi.";
}
window.addEventListener("online", () => ciz());
window.addEventListener("offline", () => ciz());

/* ---------------- gezinme ----------------
   Ana sayfa: seçili deponun 3D içi (raflar = kategoriler, koliler = ilaçlar).
   Rafa dokununca o rafın 2D listesi, koliye dokununca ilacın işlem sayfası açılır.
   Üstte arama, altta Azalanlar / Geçmiş / Ayarlar. */
function sayfaBasligi() {
  if (aktifSayfa === "raf") return aktifKat || "";
  return { ara: "Ara", azalan: "Azalanlar", gecmis: "Geçmiş", ayar: "Ayarlar", ana: (dukkanBilgi && dukkanBilgi.ad) || (dukkanKod ? "Deppo" : "Macar Tarım") }[aktifSayfa];
}
function sayfaAc(ad, kat, gecmiseYazma) {
  const onceki = aktifSayfa;
  aktifSayfa = ad; aktifKat = ad === "raf" ? kat : null;
  if (ad !== onceki || ad === "raf") { araMetni = ""; filtre = "tumu"; }
  document.body.classList.toggle("anada", ad === "ana");
  $("kucukBaslik").classList.toggle("cam", ad === "ana");
  for (const s of ["stok", "gecmis", "ayar"]) $("s-" + s).classList.toggle("gizli", s !== (ad === "gecmis" || ad === "ayar" ? ad : "stok"));
  $("buyukBaslik").textContent = sayfaBasligi(); $("kucukBaslik").textContent = sayfaBasligi();
  if (ad === "raf") $("buyukBaslik").textContent = aktifKat;
  if (ad === "ana") {
    $("navSol").innerHTML = depolar.length && tamYetki() ? `<button class="cubuk-btn yuvarlak cam cam-bas" id="ekleBtn" aria-label="İlaç Ekle">${sem("arti")}</button>` : "";
    $("navSag").innerHTML = `<button class="cubuk-btn yuvarlak cam cam-bas" id="araBtn" aria-label="Ara">${sem("ara")}</button>`;
    if ($("ekleBtn")) $("ekleBtn").onclick = () => ilacFormu(null);
    $("araBtn").onclick = () => sayfaAc("ara");
  } else {
    $("navSol").innerHTML = `<button class="cubuk-btn yazi geri cam cam-bas" id="geriBtn">${sem("geri")}Depo</button>`;
    $("geriBtn").onclick = () => history.state && history.state.md ? history.back() : sayfaAc("ana");
    $("navSag").innerHTML = ad === "raf" && tamYetki() ? `<button class="cubuk-btn yuvarlak cam cam-bas" id="ekleBtn" aria-label="İlaç Ekle">${sem("arti")}</button>` : "";
    if (ad === "raf" && $("ekleBtn")) $("ekleBtn").onclick = () => ilacFormu(null);
  }
  if (!gecmiseYazma && ad !== "ana") history.pushState({ md: ad, kat: kat || null }, "");
  if (ad === "ana") anaAc(); else anaKapat();
  window.scrollTo(0, 0); navGuncelle();
  ciz();
  if (ad === "ara") setTimeout(() => $("ara") && $("ara").focus(), 60);
}
window.addEventListener("popstate", (e) => {
  if (!ben) return;
  if ($("levha").classList.contains("acik")) levhaKapat(true);
  const s = e.state;
  if (s && s.md) sayfaAc(s.md, s.kat, true); else sayfaAc("ana", null, true);
});
function depoSec(id) { aktifDepo = id; ls("md_depo", id); ciz(); }
function navGuncelle() { $("nav").classList.toggle("dolu", aktifSayfa === "ana" || window.scrollY > 38); }
window.addEventListener("scroll", navGuncelle, { passive: true });

function ciz() {
  const azSay = depolar.reduce((a, d) => a + ilaclar.filter((i) => azMi(i, d.id) || bittiMi(i, d.id)).length, 0);
  $("azRozet").textContent = azSay; $("azRozet").classList.toggle("gizli", !azSay);
  if (aktifSayfa === "raf") rafCiz();
  else if (aktifSayfa === "ara") araCiz();
  else if (aktifSayfa === "azalan") azalanCiz();
  else if (aktifSayfa === "gecmis") gecmisCiz();
  else if (aktifSayfa === "ayar") ayarCiz();
  else anaGuncelle();
}
document.querySelectorAll(".alt-cubuk button").forEach((b) => b.addEventListener("click", () => sayfaAc(b.dataset.sayfa)));

/* ---------------- arama alanı (listenin üstünde) ---------------- */
function aramaHTML(yer) {
  return `<div class="arama">${sem("ara")}<input id="ara" type="search" placeholder="${yer}" value="${esc(araMetni)}" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" aria-label="${yer}">
    <button class="temizle${araMetni ? "" : " gizli"}" id="araTemizle" aria-label="Aramayı temizle"><svg class="sem" style="width:17px;height:17px"><use href="#s-temizle"/></svg></button></div>`;
}
function aramaBagla(yeniden) {
  const g = $("ara");
  g.oninput = () => { araMetni = g.value; yeniden(); };
  $("araTemizle").onclick = () => { araMetni = ""; yeniden(); $("ara").focus(); };
}
function odakKoru(fn) {
  const odak = document.activeElement && document.activeElement.id === "ara";
  fn();
  if (odak) { const g = $("ara"); g.focus(); const n = g.value.length; try { g.setSelectionRange(n, n); } catch (e) {} }
}

/* ---------------- 2D listeler (stoğu 0 olanlar görünmez) ---------------- */
const eslesir = (i, q) => !q || sade(i.ad).includes(sade(q)) || sade(i.kategori).includes(sade(q));
const alfabetik = (a, b) => a.ad.localeCompare(b.ad, "tr-TR");
function depodakiler(d) { return ilaclar.filter((i) => depoStok(i, d) > 0).sort(alfabetik); }
function ilacHucre(i, d) {
  const az = azMi(i, d) || (aktifSayfa === "azalan" && bittiMi(i, d));
  return `<button class="hucre${az ? " az" : ""}" data-ilac="${esc(i.id)}" data-depo="${esc(d)}">
    <span class="metin"><span class="ana">${esc(i.ad)}</span>${az ? `<span class="alt">Uyarı sınırı ${sayiYaz(sinirOf(i, d))}</span>` : ""}</span>
    <span class="deger">${az ? sem("uyari", "uyari-sem") : ""}${sayiYaz(depoStok(i, d))} ${esc(i.birim || "")}</span>${OK}</button>`;
}
// Raf sayfası: seçili depodaki bir kategorinin ilaçları, alfabetik
function rafCiz() {
  odakKoru(() => {
    const el = $("s-stok");
    const icerik = depodakiler(aktifDepo).filter((i) => (i.kategori || "Diğer") === aktifKat);
    const liste = icerik.filter((i) => eslesir(i, araMetni));
    let h = `<div class="t-subhead ikinci depo-ozet">${esc(depoAd(aktifDepo))} · ${icerik.length} çeşit ilaç</div>`;
    h += aramaHTML("Bu rafta ara");
    if (!icerik.length) h += `<div class="bos"><span class="t-title3">Raf boş</span>Sağ üstteki artı ile ilaç gir.</div>`;
    else if (!liste.length) h += `<div class="bos">“${esc(araMetni)}” için sonuç yok.</div>`;
    else h += `<div class="grup">${liste.map((i) => ilacHucre(i, aktifDepo)).join("")}</div>`;
    h += `<div class="durum-notu">${esc(durumNotu())}</div>`;
    el.innerHTML = h; aramaBagla(rafCiz);
  });
}
// Arama: bütün depolarda; hangi depoda kaç tane ve hangi rafta
function araCiz() {
  odakKoru(() => {
    const el = $("s-stok");
    let h = aramaHTML("İlaç adı yaz");
    const q = araMetni.trim();
    const liste = ilaclar.filter((i) => Number(i.stok || 0) > 0 && depolar.some((d) => depoStok(i, d.id) > 0) && eslesir(i, q)).sort(alfabetik);
    if (!q) h += `<div class="bos">Hangi ilacı arıyorsun? Hangi depoda, hangi rafta ve kaç tane olduğu çıkar.</div>`;
    else if (!liste.length) h += `<div class="bos">“${esc(q)}” stokta yok.</div>`;
    else h += `<div class="grup">${liste.slice(0, 60).map((i) => {
      const yer = depolar.filter((d) => depoStok(i, d.id) > 0).map((d) => `${duzAd(d.ad)} ${sayiYaz(depoStok(i, d.id))}`).join(" · ");
      return `<button class="hucre" data-ilac="${esc(i.id)}"><span class="metin"><span class="ana">${esc(i.ad)}</span><span class="alt">${esc(yer)} · ${esc(i.kategori || "")} rafı</span></span><span class="deger">${sayiYaz(i.stok)} ${esc(i.birim || "")}</span>${OK}</button>`;
    }).join("")}</div>`;
    el.innerHTML = h; aramaBagla(araCiz);
  });
}
// Azalanlar: sipariş listesi, depo depo
function azalanCiz() {
  const bolum = (ad, l, d) => l.length ? `<div class="bolum-basi">${esc(ad)}</div><div class="grup">${l.map((i) => ilacHucre(i, d)).join("")}</div>` : "";
  let biten = "", az = "";
  for (const d of depolar) {
    biten += bolum(duzAd(d.ad) + " · Bitenler", ilaclar.filter((i) => bittiMi(i, d.id)).sort(alfabetik), d.id);
    az += bolum(duzAd(d.ad), depodakiler(d.id).filter((i) => azMi(i, d.id)), d.id);
  }
  let h = tamYetki() && depolar.length ? `<div class="grup"><button class="hucre" id="sinirBtn"><span class="metin"><span class="ana">Sınırları Ayarla</span></span>${OK}</button></div>` : "";
  h += biten + az || "";
  if (!biten && !az) h += `<div class="bos"><span class="t-title3">Azalan ilaç yok</span>Bir ilacın stoğu uyarı sınırına inince burada çıkar.</div>`;
  $("s-stok").innerHTML = h + `<div class="durum-notu">${esc(durumNotu())}</div>`;
  if ($("sinirBtn")) $("sinirBtn").onclick = () => sinirSayfasi();
}
/* Sınırları Ayarla: genel sınır ve seçili depodaki her ilacın kendi sınırı, tek listede */
let sinirDepo = null, sinirAra = "";
function sinirSayfasi() {
  sinirDepo = varsayilanDepo(); sinirAra = ""; levhaIlac = null;
  const deg = {}; let genel = null;   // deg[depo][ilac] = yazılan metin
  levhaAc({ sol: `<button class="cubuk-btn yazi" id="uVazgec">Vazgeç</button>`, orta: "Uyarı Sınırları", sag: `<button class="cubuk-btn kalin" id="uKaydet" disabled>Kaydet</button>` }, `
    <div class="grup" style="margin-top:8px"><label class="hucre"><span class="etiket">Genel sınır</span><input id="uGenel" inputmode="decimal" placeholder="Yok" value="${genelSinir ? sayiYaz(genelSinir) : ""}"></label></div>
    <div class="bolum-sonu">Kendi sınırı olmayan bütün ilaçlar için geçerli.</div>
    <div class="bolum-basi">İlaç Sınırları</div>
    <div class="grup"><label class="hucre"><span class="etiket">Depo</span><select id="uDepo">${depolar.map((d) => `<option value="${esc(d.id)}"${d.id === sinirDepo ? " selected" : ""}>${esc(duzAd(d.ad))}</option>`).join("")}</select>${OK}</label>
    <label class="hucre"><span class="etiket">Ara</span><input id="uAra" type="search" placeholder="İlaç adı" autocomplete="off"></label></div>
    <div class="bolum-sonu">Soldaki sayı o depodaki stok. Boş bırakırsan gri yazan sınır geçerli olur, 0 yazarsan uyarı vermez.</div>
    <div class="grup" id="uListe" style="margin-top:10px"></div>
    <div class="bolum-sonu" id="uHata" style="color:var(--red)"></div>`);
  const kirli = () => { levhaKirli = genel !== null || Object.values(deg).some((x) => Object.keys(x).length); $("uKaydet").disabled = !levhaKirli; };
  const liste = () => {
    const d = sinirDepo, l = ilaclar.filter((i) => (depoStok(i, d) > 0 || (i.stoklar && d in i.stoklar)) && (!sinirAra || sade(i.ad).includes(sade(sinirAra)))).sort(alfabetik);
    $("uListe").innerHTML = l.length ? l.map((i) => {
      const k = i.sinirlar && i.sinirlar[d] != null ? sayiYaz(i.sinirlar[d]) : "";
      const v = deg[d] && i.id in deg[d] ? deg[d][i.id] : k;
      const yedek = Number(i.altSinir) > 0 ? Number(i.altSinir) : genelSinir;
      return `<label class="hucre"><span class="metin"><span class="ana">${esc(i.ad)}</span><span class="alt">${sayiYaz(depoStok(i, d))} ${esc(i.birim || "")}</span></span><input data-sinir="${esc(i.id)}" data-ilk="${esc(k)}" inputmode="decimal" style="flex:0 0 84px" placeholder="${yedek ? sayiYaz(yedek) : "Yok"}" value="${esc(v)}" aria-label="${esc(i.ad)} uyarı sınırı"></label>`;
    }).join("") : `<div class="hucre"><span class="metin ikinci">${sinirAra ? "Bulunamadı" : "Bu depoda ilaç yok"}</span></div>`;
  };
  liste();
  $("uListe").addEventListener("input", (e) => {
    const g = e.target.closest("[data-sinir]"); if (!g) return;
    const k = deg[sinirDepo] || (deg[sinirDepo] = {});
    if (g.value.trim() === g.dataset.ilk) delete k[g.dataset.sinir]; else k[g.dataset.sinir] = g.value.trim();
    kirli();
  });
  $("uGenel").oninput = (e) => { const v = e.target.value.trim(); genel = v === (genelSinir ? sayiYaz(genelSinir) : "") ? null : v; kirli(); };
  $("uDepo").onchange = (e) => { sinirDepo = e.target.value; liste(); };
  $("uAra").oninput = (e) => { sinirAra = e.target.value.trim(); liste(); };
  $("uVazgec").onclick = () => levhaKapat();
  $("uKaydet").onclick = () => {
    const sayi = (v) => v === "" ? null : sayiOku(v);
    const bozuk = (v) => v !== "" && !(sayiOku(v) >= 0);
    if ((genel !== null && bozuk(genel)) || Object.values(deg).some((x) => Object.values(x).some(bozuk))) { $("uHata").textContent = "Sayıları kontrol et."; return; }
    const ilacDeg = {}; let b = writeBatch(db), n = 0;
    for (const [d, x] of Object.entries(deg)) {
      const k = Object.keys(x).filter(ilacBul); if (!k.length) continue;
      k.forEach((id) => { (ilacDeg[id] || (ilacDeg[id] = { ...(ilacBul(id).sinirlar || {}) }))[d] = sayi(x[id]); });
      const tek = k.length === 1 ? ilacBul(k[0]) : null;
      hareketYaz(b, { ilacId: tek ? tek.id : null, ilacAd: tek ? tek.ad : "Uyarı sınırları", birim: "", tur: "duzenle", depoId: d, depoAd: depoAd(d),
        not: tek ? (sayi(x[k[0]]) === null ? "depo sınırı kaldırıldı" : sayi(x[k[0]]) === 0 ? "bu depoda uyarı kapatıldı" : `uyarı sınırı ${sayiYaz(sayi(x[k[0]]))} oldu`) : `${k.length} ilaçta değişti` });
    }
    if (genel !== null) {
      const g = sayi(genel) || 0;
      b.set(D("ayar", "genel"), { genelSinir: g, kim: ben.ad, zaman: serverTimestamp() });
      hareketYaz(b, { ilacId: null, ilacAd: "Genel uyarı sınırı", birim: "", tur: "duzenle", not: g ? `${sayiYaz(g)} oldu` : "kaldırıldı" });
    }
    for (const [id, s] of Object.entries(ilacDeg)) {
      for (const d in s) if (s[d] === null) delete s[d];
      b.update(D("ilaclar", id), { sinirlar: s, guncel: serverTimestamp() });
      if (++n % 400 === 0) { yolla(b); b = writeBatch(db); }
    }
    yolla(b); titresim(); levhaKapat(true);
  };
}
$("icerik").addEventListener("click", (e) => {
  const s = e.target.closest("[data-ilac]"); if (!s) return;
  ilacSayfasi(s.dataset.ilac, null, s.dataset.depo || null);
});

/* ---------------- geçmiş ---------------- */
const trBas = (s) => { s = String(s || ""); return s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1); };
let gecmisDepo = "";
// Aktarma iki depoya da aittir; geri almada etkilenen depolar sayılır
const depoyaAit = (h, d) => h.depoId === d || h.hedefId === d || !!(h.degisim && d in h.degisim);
function hareketHucre(h, ilacIcinde) {
  const t = tarihOf(h.zaman);
  if (BILGI.includes(h.tur)) {
    const yer = `${esc(h.kim)} · ${ilacIcinde ? gunBasligi(t) + " " : ""}${saatYaz(t)}${h.depoAd ? " · " + esc(duzAd(h.depoAd)) : ""}`, var_ = !ilacIcinde && h.ilacId && ilacBul(h.ilacId);
    return `<${var_ ? "button" : "div"} class="hucre"${var_ ? ` data-ilac="${esc(h.ilacId)}"` : ""}><span class="metin"><span class="ana">${ilacIcinde ? esc(trBas(h.not || TUR_AD[h.tur])) : esc(h.ilacAd)}</span><span class="alt sarili">${ilacIcinde ? "" : esc(trBas(h.not || TUR_AD[h.tur])) + "<br>"}${yer}</span></span>${var_ ? OK : ""}</${var_ ? "button" : "div"}>`;
  }
  const deger = h.tur === "sayim" || h.tur === "duzeltme" ? sayiYaz(h.sonraki) : h.tur === "geriAl" ? "Geri"  : h.tur === "aktar" ? sayiYaz(h.miktar) : `${h.tur === "giris" ? "+" : "−"}${sayiYaz(h.miktar)}`;
  const fark = (h.tur === "geriAl" ? ` · ${esc(TUR_AD[h.refTur] || "")} geri alındı` : "") + (h.tur === "sayim" || h.tur === "duzeltme" ? ` · fark ${h.sonraki - h.onceki > 0 ? "+" : ""}${sayiYaz(h.sonraki - h.onceki)}` : "")
    + (h.tur === "aktar" ? ` · ${esc(h.depoAd || "")} → ${esc(h.hedefAd || "")}` : h.depoAd ? ` · ${esc(h.depoAd)}` : "");
  const ana = ilacIcinde ? TUR_AD[h.tur] : esc(h.ilacAd);
  const alt = ilacIcinde ? `${esc(h.kim)} · ${gunBasligi(t)} ${saatYaz(t)}${fark}` : `${TUR_AD[h.tur] || ""} · ${esc(h.kim)} · ${saatYaz(t)}${fark}`;
  const etiket = ilacIcinde ? "div" : "button";
  return `<${etiket} class="hucre"${ilacIcinde ? "" : ` data-ilac="${esc(h.ilacId)}"`}>
    <span class="metin"><span class="ana">${ana}</span><span class="alt">${alt}</span></span>
    <span class="deger">${deger} ${esc(h.birim || "")}</span>${ilacIcinde ? "" : OK}</${etiket}>`;
}
function gecmisCiz() {
  odakKoru(() => {
    const el = $("s-gecmis");
    const q = sade(araMetni);
    if (gecmisDepo && !depoBul(gecmisDepo)) gecmisDepo = "";
    const l = hareketler.filter((h) => (!gecmisDepo || depoyaAit(h, gecmisDepo)) && (!q || sade(h.ilacAd).includes(q) || sade(h.kim).includes(q)));
    let h = depolar.length > 1 ? `<div class="bolumlu kaydir" id="gDepoSec" data-anahtar="gecmis">${[["", "Tümü"], ...depolar.map((d) => [d.id, kisaAd(d.ad)])].map(([k, a]) => `<button class="${k === gecmisDepo ? "secili" : ""}" data-gdepo="${esc(k)}">${esc(a)}</button>`).join("")}</div>` : "";
    h += aramaHTML("İlaç ya da kişi ara");
    if (!l.length) h += `<div class="bos">${hareketler.length ? (gecmisDepo && !q ? "Yüklenen kayıtlarda bu deponun hareketi yok." : "Eşleşen hareket yok.") : `<span class="t-title3">Henüz hareket yok</span>Giriş, çıkış ve sayımlar burada görünür.`}</div>`;
    else {
      let gun = "", grup = [];
      const bitir = () => { if (grup.length) h += `<div class="bolum-basi">${esc(gun)}</div><div class="grup">${grup.join("")}</div>`; grup = []; };
      for (const x of l.slice(0, Math.max(300, hareketSiniri))) {
        const g = gunBasligi(tarihOf(x.zaman));
        if (g !== gun) { bitir(); gun = g; }
        grup.push(hareketHucre(x));
      }
      bitir();
    }
    if (hareketler.length >= hareketSiniri) h += `<div class="grup" style="margin-top:18px"><button class="hucre vurgu" id="gDaha">Daha Eskileri Göster</button></div>`;
    const kay = $("gDepoSec") ? $("gDepoSec").scrollLeft : 0;
    el.innerHTML = h;
    if ($("gDaha")) $("gDaha").onclick = () => { hareketSiniri += 400; hareketDinle(); };
    if ($("gDepoSec")) {
      $("gDepoSec").scrollLeft = kay;
      $("gDepoSec").onclick = (e) => { const b = e.target.closest("[data-gdepo]"); if (!b) return; gecmisDepo = b.dataset.gdepo; gecmisCiz(); const s = $("gDepoSec").querySelector(".secili"); $("gDepoSec").scrollLeft = s.offsetLeft - ($("gDepoSec").clientWidth - s.offsetWidth) / 2; };
      damlalar(el);
    }
    aramaBagla(gecmisCiz);
  });
}

/* ---------------- sayfa (sheet) ---------------- */
let levhaIlac = null, levhaKirli = false;
function levhaAc({ sol, orta, sag }, govde) {
  const l = $("levha");
  l.innerHTML = `<div class="tutamac"></div>
    <div class="levha-cubuk"><div>${sol || ""}</div><div class="orta">${esc(orta || "")}</div><div>${sag || ""}</div></div>
    <div class="levha-govde" id="levhaGovde">${govde}</div>`;
  $("karartma").classList.add("acik"); l.classList.add("acik");
  document.body.style.overflow = "hidden";
  levhaKirli = false;
}
function levhaKapat(zorla) {
  if (zorla !== true && levhaKirli && !confirm("Değişiklikler kaydedilmedi. Vazgeçilsin mi?")) return false;
  $("karartma").classList.remove("acik"); $("levha").classList.remove("acik");
  document.body.style.overflow = "";
  levhaIlac = null; levhaKirli = false;
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  return true;
}
$("karartma").addEventListener("click", () => levhaKapat());
// Aşağı kaydırarak kapatma
(() => {
  const l = $("levha"); let y0 = null, dy = 0;
  l.addEventListener("touchstart", (e) => {
    const g = $("levhaGovde");
    if (e.target.closest(".levha-cubuk, .tutamac") || (g && g.scrollTop <= 0 && !e.target.closest("input,select"))) { y0 = e.touches[0].clientY; dy = 0; }
  }, { passive: true });
  l.addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (dy > 4) { l.classList.add("surukle"); l.style.transform = `translateY(${dy}px)`; }
  }, { passive: true });
  l.addEventListener("touchend", () => {
    if (y0 === null) return;
    l.classList.remove("surukle"); l.style.transform = "";
    if (dy > 110) levhaKapat();
    y0 = null; dy = 0;
  });
})();

/* ---------------- ilaç sayfası: giriş / çıkış / sayım ---------------- */
let islemTur = "cikis", islemDepo = null, hedefDepo = null;
function ilacSayfasi(id, tur, depo) {
  const i = ilacBul(id); if (!i) return;
  levhaIlac = id; islemTur = tur || "cikis"; islemDepo = depoBul(depo) ? depo : varsayilanDepo(); hedefDepo = null;
  levhaAc({
    sol: `<button class="cubuk-btn yazi" id="lVazgec">Vazgeç</button>`,
    orta: i.ad,
    sag: `<button class="cubuk-btn kalin" id="lKaydet" disabled>Kaydet</button>`
  }, `<div id="ilacIc"></div>`);
  $("lVazgec").onclick = () => levhaKapat();
  $("lKaydet").onclick = hareketKaydet;
  ilacSayfasiTazele(true);
}
function ilacSayfasiTazele(ilk) {
  const i = ilacBul(levhaIlac);
  if (!i) { levhaKapat(true); return; }
  const kap = $("ilacIc"); if (!kap) return;
  const eski = !ilk && $("mGir") ? $("mGir").value : "";
  const odakta = !ilk && document.activeElement && document.activeElement.id === "mGir";
  const son = hareketler.filter((h) => h.ilacId === i.id).slice(0, 8);
  if (!depolar.length) {
    kap.innerHTML = `<div class="ozet"><div class="sayi">${sayiYaz(i.stok)} ${esc(i.birim || "")}</div><div class="t-subhead ikinci">${esc(i.kategori || "")}</div></div>
      <div class="bos">Giriş, çıkış ve sayım yapmak için önce depolarını ekle.</div>
      <div class="grup" style="${tamYetki() ? "" : "display:none"}"><button class="hucre" id="lDepoEkle"><span class="metin"><span class="ana">Depo Ekle</span></span>${OK}</button>
      <button class="hucre" id="duzenleBtn"><span class="metin"><span class="ana">Bilgileri Düzenle</span></span>${OK}</button></div>`;
    $("lDepoEkle").onclick = () => depoFormu(null);
    if ($("duzenleBtn")) $("duzenleBtn").onclick = () => ilacFormu(i);
    $("lKaydet").disabled = true;
    return;
  }
  if (!depoBul(islemDepo)) islemDepo = varsayilanDepo();
  if (islemTur === "aktar" && depolar.length < 2) islemTur = "cikis";
  if (!depoBul(hedefDepo) || hedefDepo === islemDepo) hedefDepo = (depolar.find((d) => d.id !== islemDepo) || {}).id || null;
  const turler = ["giris", "cikis", ...(yetkim() === "hareket" ? [] : ["sayim"]), ...(depolar.length > 1 ? ["aktar"] : [])];
  if (!turler.includes(islemTur)) islemTur = "cikis";
  kap.innerHTML = `
    <div class="ozet"><div class="sayi">${sayiYaz(i.stok)} ${esc(i.birim || "")}</div>
      <div class="t-subhead ikinci">Bütün depolarda · ${esc(i.kategori || "")}</div></div>
    <div class="bolum-basi">Depolarda</div>
    <div class="grup">${depolar.filter((d) => depoStok(i, d.id) > 0).length ? "" : `<div class="hucre"><span class="metin ikinci">Hiçbir depoda yok</span></div>`}${depolar.filter((d) => depoStok(i, d.id) > 0).map((d) => {
      const s = depoStok(i, d.id), a = azMi(i, d.id);
      return `<div class="hucre${a ? " az" : ""}"><span class="metin"><span class="ana">${esc(duzAd(d.ad))}</span></span><span class="deger">${a ? sem("uyari", "uyari-sem") : ""}${sayiYaz(s)} ${esc(i.birim || "")}</span></div>`;
    }).join("")}</div>
    ${islemYapar() ? `<div class="bolum-basi">İşlem</div>
    <div class="bolumlu" role="tablist" id="turSec">
      ${turler.map((t) => `<button role="tab" data-t="${t}" class="${islemTur === t ? "secili" : ""}">${TUR_AD[t]}</button>`).join("")}
    </div>
    <div class="grup">
      <label class="hucre"><span class="etiket">${islemTur === "aktar" ? "Nereden" : "Depo"}</span><select id="islemDepoSec">${depolar.map((d) => `<option value="${esc(d.id)}"${d.id === islemDepo ? " selected" : ""}>${esc(duzAd(d.ad))} (${sayiYaz(depoStok(i, d.id))})</option>`).join("")}</select>${OK}</label>
      ${islemTur === "aktar" ? `<label class="hucre"><span class="etiket">Nereye</span><select id="hedefDepoSec">${depolar.filter((d) => d.id !== islemDepo).map((d) => `<option value="${esc(d.id)}"${d.id === hedefDepo ? " selected" : ""}>${esc(duzAd(d.ad))} (${sayiYaz(depoStok(i, d.id))})</option>`).join("")}</select>${OK}</label>` : ""}
    </div>
    <div class="bolum-basi">${islemTur === "sayim" ? "Raftaki Sayı" : "Miktar"}</div>
    <div class="grup"><div class="hucre miktar-hucre">
      <input id="mGir" inputmode="decimal" placeholder="0" autocomplete="off" aria-label="Miktar">
      <span class="ikinci t-subhead">${esc(i.birim || "")}</span>
      <div class="adimlayici"><button id="mEksi" aria-label="Azalt">${sem("eksi")}</button><button id="mArti" aria-label="Arttır">${sem("arti")}</button></div>
    </div></div>
    <div class="bolum-sonu" id="sonucYazi"></div>
    ${islemTur === "sayim" ? "" : `<div class="hizli">${[1, 5, 10, 20].map((n) => `<button data-n="${n}">${n}</button>`).join("")}</div>`}` : `<div class="bolum-sonu">Bu telefon sadece bakabilir. İşlem yetkisini yönetici verir.</div>`}
    ${tamYetki() ? `<div class="bolum-basi">İlaç</div>
    <div class="grup"><button class="hucre" id="duzenleBtn"><span class="metin"><span class="ana">Bilgileri Düzenle</span></span>${OK}</button></div>` : ""}
    ${son.length ? `<div class="bolum-basi">Son Hareketler</div><div class="grup">${son.map((h) => hareketHucre(h, true)).join("")}</div>` : ""}`;
  if ($("duzenleBtn")) $("duzenleBtn").onclick = () => ilacFormu(i);
  if (!islemYapar()) { $("lKaydet").disabled = true; return; }
  const g = $("mGir"); g.value = eski;
  const guncelle = () => {
    const m = sayiOku(g.value), y = $("sonucYazi"), st = depoStok(i, islemDepo);
    const gecerli = isFinite(m) && m >= 0 && (islemTur === "sayim" || m > 0);
    $("lKaydet").disabled = !gecerli;
    levhaKirli = !!g.value;
    const dAd = depoAd(islemDepo);
    if (!gecerli) { y.textContent = islemTur === "sayim" ? `${dAd} rafında saydığın gerçek sayıyı yaz.` : ""; return; }
    if (islemTur === "sayim") { const f = m - st; y.textContent = f === 0 ? `${dAd}: sistemdeki sayıyla aynı.` : `${dAd} sistemde ${sayiYaz(st)}. Fark ${f > 0 ? "+" : ""}${sayiYaz(f)}.`; }
    else if (islemTur === "aktar") y.textContent = `${dAd} ${sayiYaz(st - m)}, ${depoAd(hedefDepo)} ${sayiYaz(depoStok(i, hedefDepo) + m)} ${i.birim || ""} olacak.`;
    else y.textContent = `${dAd} yeni stok ${sayiYaz(islemTur === "giris" ? st + m : st - m)} ${i.birim || ""}.`;
  };
  g.addEventListener("input", guncelle);
  g.addEventListener("keydown", (e) => { if (e.key === "Enter" && !$("lKaydet").disabled) hareketKaydet(); });
  guncelle();
  if (odakta) g.focus();
  damlalar(kap);
  $("turSec").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; islemTur = b.dataset.t; ilacSayfasiTazele(); };
  $("islemDepoSec").onchange = (e) => { islemDepo = e.target.value; ilacSayfasiTazele(); };
  if ($("hedefDepoSec")) $("hedefDepoSec").onchange = (e) => { hedefDepo = e.target.value; guncelle(); };
  const adim = (d) => { const v = Math.max(0, (sayiOku(g.value) || 0) + d); g.value = String(v).replace(".", ","); guncelle(); titresim(); };
  $("mArti").onclick = () => adim(1);
  $("mEksi").onclick = () => adim(-1);
  const hz = kap.querySelector(".hizli"); if (hz) hz.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; g.value = b.dataset.n; guncelle(); };
  if ($("duzenleBtn")) $("duzenleBtn").onclick = () => ilacFormu(i);
}
function hareketKaydet() {
  const i = ilacBul(levhaIlac); if (!i) return;
  const m = sayiOku($("mGir").value);
  if (!isFinite(m) || m < 0 || (islemTur !== "sayim" && m === 0)) return;
  const d = islemDepo; if (!depoBul(d)) return;
  const aktar = islemTur === "aktar";
  if (aktar && (!depoBul(hedefDepo) || hedefDepo === d)) return;
  const st = depoStok(i, d);
  if ((islemTur === "cikis" || aktar) && m > st && !confirm(`${depoAd(d)} deposunda ${sayiYaz(st)} ${i.birim || ""} görünüyor. Yine de ${sayiYaz(m)} ${aktar ? "aktarılsın" : "çıkış yapılsın"} mı?`)) return;
  const sonraki = islemTur === "giris" ? st + m : islemTur === "sayim" ? m : st - m;
  const b = writeBatch(db);
  const kayit = { ilacId: i.id, ilacAd: i.ad, birim: i.birim || "", tur: islemTur, miktar: m, onceki: st, sonraki, depoId: d, depoAd: depoAd(d) };
  if (aktar) Object.assign(kayit, { hedefId: hedefDepo, hedefAd: depoAd(hedefDepo), hedefOnceki: depoStok(i, hedefDepo) });
  hareketYaz(b, kayit);
  const ref = D("ilaclar", i.id);
  const deg = { guncel: serverTimestamp() };
  if (!i.stoklar || typeof i.stoklar !== "object") {
    // Eski kayıt: depolara bölünmemiş stok önce ilk depoya yazılır, sonra işlem uygulanır
    const s = stoklarTam(i);
    s[d] = sonraki;
    if (aktar) s[hedefDepo] = Number(s[hedefDepo] || 0) + m;
    deg.stoklar = s;
    deg.stok = Object.values(s).reduce((a, x) => a + Number(x || 0), 0);
  } else if (islemTur === "sayim") {
    deg["stoklar." + d] = m; deg.stok = increment(m - st);
  } else if (aktar) {
    deg["stoklar." + d] = increment(-m); deg["stoklar." + hedefDepo] = increment(m);
  } else {
    const f = islemTur === "giris" ? m : -m;
    deg["stoklar." + d] = increment(f); deg.stok = increment(f);
  }
  if (islemTur === "sayim") deg.sonSayim = serverTimestamp();
  b.update(ref, deg);
  yolla(b);
  titresim();
  levhaKapat(true);
}

/* ---------------- ilaç ekle / düzenle (form sayfası) ---------------- */
function ilacFormu(i) {
  const yeni = !i;
  levhaIlac = null;
  const katlar = kategoriler();
  const kat = i ? i.kategori : (aktifKat || katlar[0]);
  levhaAc({
    sol: `<button class="cubuk-btn yazi" id="fVazgec">Vazgeç</button>`,
    orta: yeni ? "Yeni İlaç" : "İlacı Düzenle",
    sag: `<button class="cubuk-btn kalin" id="fKaydet" disabled>${yeni ? "Ekle" : "Kaydet"}</button>`
  }, `
    <div class="grup" style="margin-top:8px">
      <label class="hucre"><input id="fAd" maxlength="60" placeholder="İlacın adı" style="text-align:left" value="${esc(i ? i.ad : araMetni)}" autocomplete="off"></label>
    </div>
    <div class="grup gizli" id="fVarGrup" style="margin-top:10px"><button class="hucre vurgu" id="fVar"></button></div>
    <div class="bolum-basi">Bilgiler</div>
    <div class="grup">
      <label class="hucre"><span class="etiket">Kategori</span><select id="fKat">${katlar.map((k) => `<option${k === kat ? " selected" : ""}>${esc(k)}</option>`).join("")}<option value="__yeni">Yeni kategori…</option></select>${OK}</label>
      <label class="hucre gizli" id="fKatYeniSatir"><span class="etiket">Yeni kategori</span><input id="fKatYeni" maxlength="30" placeholder="ör. Kükürtler"></label>
      <label class="hucre"><span class="etiket">Birim</span><select id="fBirim">${BIRIMLER.map((b) => `<option${b === (i ? i.birim : "Kutu") ? " selected" : ""}>${b}</option>`).join("")}</select>${OK}</label>
      ${yeni && depolar.length ? `<label class="hucre"><span class="etiket">Hangi depoda</span><select id="fDepo">${depolar.map((d) => `<option value="${esc(d.id)}"${d.id === varsayilanDepo() ? " selected" : ""}>${esc(duzAd(d.ad))}</option>`).join("")}</select>${OK}</label>
      <label class="hucre"><span class="etiket">Şu anki stok</span><input id="fStok" inputmode="decimal" placeholder="0"></label>` : ""}
      <label class="hucre"><span class="etiket">Uyarı sınırı</span><input id="fSinir" inputmode="decimal" placeholder="Yok" value="${i && Number(i.altSinir) > 0 ? sayiYaz(i.altSinir) : ""}"></label>
    </div>
    <div class="bolum-sonu">${yeni && !depolar.length ? "Stok girmek için önce Ayarlar'dan depolarını ekle. " : ""}Bir depodaki stok uyarı sınırına inince ilaç o depoda kırmızı görünür. Her depoya ayrı sınır koymak için Azalanlar, Sınırları Ayarla.</div>
    <div class="bolum-sonu" id="fHata" style="color:var(--red)"></div>
    ${yeni ? "" : `<div class="grup" style="margin-top:28px"><button class="hucre yikici" id="fSil">İlacı Sil</button></div>`}`);
  const ad = $("fAd"), katSec = $("fKat");
  const kontrol = () => {
    $("fKaydet").disabled = !(ad.value.trim() && (katSec.value !== "__yeni" || $("fKatYeni").value.trim()));
    levhaKirli = true;
    if (yeni) {
      const var_ = ad.value.trim() && ilaclar.find((x) => sade(x.ad) === sade(ad.value));
      $("fVarGrup").classList.toggle("gizli", !var_);
      if (var_) { const dId = $("fDepo") ? $("fDepo").value : varsayilanDepo(); $("fVar").textContent = `${var_.ad} kayıtlı. ${depoAd(dId)} deposuna giriş yap`; $("fVar").onclick = () => { levhaKapat(true); ilacSayfasi(var_.id, "giris", dId); }; }
    }
  };
  ["fAd", "fKatYeni", "fSinir", "fStok"].forEach((x) => $(x) && $(x).addEventListener("input", kontrol));
  katSec.onchange = () => { $("fKatYeniSatir").classList.toggle("gizli", katSec.value !== "__yeni"); if (katSec.value === "__yeni") $("fKatYeni").focus(); kontrol(); };
  $("fBirim").onchange = kontrol;
  $("fKaydet").disabled = !ad.value.trim();
  $("fVazgec").onclick = () => { if (levhaKapat() && i) ilacSayfasi(i.id); };
  if (!yeni) $("fSil").onclick = () => {
    if (!confirm(`${i.ad} silinsin mi? Bu işlem geri alınamaz. Geçmişteki hareketleri kalır.`)) return;
    const b = writeBatch(db); b.delete(D("ilaclar", i.id));
    hareketYaz(b, { ilacId: i.id, ilacAd: i.ad, birim: "", tur: "sil", not: "ilaç silindi" });
    yolla(b, "Silinemedi: ");
    levhaKapat(true);
  };
  $("fKaydet").onclick = () => {
    const adV = ad.value.trim().replace(/\s+/g, " ");
    const kategori = katSec.value === "__yeni" ? $("fKatYeni").value.trim() : katSec.value;
    const sinir = $("fSinir").value.trim() ? sayiOku($("fSinir").value) : 0;
    const stok = yeni && $("fStok") && $("fStok").value.trim() ? sayiOku($("fStok").value) : 0;
    const fDepo = yeni && $("fDepo") ? $("fDepo").value : null;
    const birim = $("fBirim").value, h = $("fHata");
    if (!isFinite(sinir) || sinir < 0 || !isFinite(stok) || stok < 0) { h.textContent = "Sayıları kontrol et."; return; }
    if (ilaclar.find((x) => sade(x.ad) === sade(adV) && (!i || x.id !== i.id))) { h.textContent = "Bu adla bir ilaç zaten var."; return; }
    if (yeni) {
      const ref = doc(K("ilaclar"));
      const b = writeBatch(db);
      const stoklar = {}; if (fDepo) stoklar[fDepo] = stok;
      b.set(ref, { ad: adV, kategori, birim, stok, stoklar, altSinir: sinir, olusturan: ben.ad, zaman: serverTimestamp(), guncel: serverTimestamp() });
      if (stok > 0 && fDepo) hareketYaz(b, { ilacId: ref.id, ilacAd: adV, birim, tur: "giris", miktar: stok, onceki: 0, sonraki: stok, depoId: fDepo, depoAd: depoAd(fDepo), not: "ilk kayıt" });
      else hareketYaz(b, { ilacId: ref.id, ilacAd: adV, birim, tur: "yeni", not: "yeni ilaç eklendi" });
      yolla(b);
      levhaKapat(true);
    } else {
      const ne = [];
      if (adV !== i.ad) ne.push(`adı değişti (eski: ${i.ad})`);
      if (kategori !== i.kategori) ne.push(`kategorisi ${kategori} oldu`);
      if (birim !== i.birim) ne.push(`birimi ${birim} oldu`);
      if (sinir !== (Number(i.altSinir) || 0)) ne.push(sinir ? `uyarı sınırı ${sayiYaz(sinir)} oldu` : "uyarı sınırı kaldırıldı");
      if (ne.length) {
        const b = writeBatch(db); b.update(D("ilaclar", i.id), { ad: adV, kategori, birim, altSinir: sinir, guncel: serverTimestamp() });
        hareketYaz(b, { ilacId: i.id, ilacAd: adV, birim: "", tur: "duzenle", not: ne.join(", ") });
        yolla(b);
      }
      levhaKapat(true); ilacSayfasi(i.id);
    }
    titresim();
  };
  if (yeni && !ad.value) setTimeout(() => ad.focus(), 350);
}

/* ---------------- ayarlar ---------------- */
function ayarCiz() {
  const liste = uyeler.slice().sort((a, b) => (a.ad || "").localeCompare(b.ad || "", "tr-TR"));
  $("s-ayar").innerHTML = `
    <div class="bolum-basi">Görünüm</div>
    <div class="grup" style="padding:10px 12px">
      <div class="bolumlu ayar-bolumlu" id="gorSec">${[["oto", "Otomatik"], ["acik", "Açık"], ["koyu", "Koyu"]].map(([k, a]) => `<button class="${window.mdTema().gorunum === k ? "secili" : ""}" data-gor="${k}">${a}</button>`).join("")}</div>
    </div>
    <div class="bolum-basi">Tema</div>
    <div class="grup"><div class="temalar">${TEMALAR.map(([k, a, r1, r2]) => `<button class="cam-bas${window.mdTema().tema === k ? " secili" : ""}" data-tema-sec="${k}"><i style="background:linear-gradient(135deg,${r1},${r2})"></i>${a}</button>`).join("")}</div></div>
    <div class="bolum-sonu">Tema sadece bu telefonda değişir.</div>

    <div class="bolum-basi">Bu Telefon</div>
    <div class="grup"><button class="hucre girintili" id="aAd"><span class="ikon-kutu">${sem("kisi")}</span><span class="metin"><span class="ana">Adın</span></span><span class="deger">${esc(ben ? ben.ad : "")}</span>${OK}</button></div>
    <div class="bolum-sonu">Giriş, çıkış ve sayımlar bu adla kaydedilir.</div>

    ${bildirimBolumu()}

    <div class="bolum-basi">Depodaki Telefonlar</div>
    <div class="grup">${liste.length ? liste.map((u) => `<div class="hucre girintili"><span class="ikon-kutu">${sem("telefon")}</span><span class="metin"><span class="ana">${esc(u.ad)}</span><span class="alt">${esc(u.cihaz || "")}${u.uid === (ben && ben.uid) ? " · bu telefon" : ""}</span></span>${u.uid === (ben && ben.uid) || !tamYetki() ? "" : `<button class="cubuk-btn yazi" style="color:var(--red)" data-cikar="${esc(u.uid)}">Çıkar</button>`}</div>`).join("") : `<div class="hucre"><span class="metin ikinci">Yükleniyor…</span></div>`}</div>
    <div class="bolum-sonu">Kaybolan ya da işten ayrılan birinin telefonunu çıkar. Tekrar katılmak için dükkan şifresi gerekir.</div>

    ${tamYetki() ? `<div class="bolum-basi">Depolar</div>
    <div class="grup">${depolar.map((d) => `<button class="hucre girintili" data-depo-duz="${esc(d.id)}"><span class="ikon-kutu">${sem("depo-dolu")}</span><span class="metin"><span class="ana">${esc(duzAd(d.ad))}</span></span><span class="deger">${ilaclar.filter((i) => depoStok(i, d.id) > 0).length} ilaç</span>${OK}</button>`).join("")}
      <button class="hucre girintili" id="aDepoEkle"><span class="ikon-kutu">${sem("arti")}</span><span class="metin"><span class="ana" style="color:var(--tint)">Depo Ekle</span></span></button></div>
    <div class="bolum-sonu">${depolar.length ? "Adını değiştirmek için depoya dokun. İçinde ilaç olan depo silinmez, önce stoğu başka depoya aktar." : "İlk eklediğin depoya şu an kayıtlı bütün stok yazılır, hiçbir kayıt silinmez."}</div>` : ""}

    <div class="bolum-basi">Dükkan</div>
    <div class="grup">
      ${tamYetki() ? `<button class="hucre girintili" id="aSifre"><span class="ikon-kutu">${sem("kilit")}</span><span class="metin"><span class="ana">Dükkan Şifresi</span></span>${OK}</button>` : ""}
      <button class="hucre girintili" id="aYedek"><span class="ikon-kutu">${sem("indir")}</span><span class="metin"><span class="ana">Yedek İndir</span></span><span class="deger">${ilaclar.length} ilaç</span></button>
    </div>
    <div class="bolum-sonu">Yedek dosyası bütün ilaçları ve hareketleri içerir. Ayda bir indirip sakla.</div>

    <div class="grup" style="margin-top:28px"><button class="hucre yikici" id="aCikis">Bu Telefonda Depodan Çık</button></div>
    <div class="durum-notu">${esc((dukkanBilgi && dukkanBilgi.ad) || "")}${dukkanKod ? " · kod: " + esc(dukkanKod) : ""}<br>Deppo ${SURUM}<br>${esc(durumNotu())}</div>`;
  $("aAd").onclick = adDegistir;
  bildirimBagla();
  damlalar($("s-ayar"));
  $("s-ayar").querySelectorAll("[data-gor]").forEach((b) => b.onclick = () => { ls("md_gorunum", b.dataset.gor); window.mdTemaUygula(b.dataset.gor); ayarCiz(); });
  $("s-ayar").querySelectorAll("[data-tema-sec]").forEach((b) => b.onclick = () => { ls("md_tema", b.dataset.temaSec); window.mdTemaUygula(null, b.dataset.temaSec); ayarCiz(); titresim(); });
  if ($("aSifre")) $("aSifre").onclick = sifreDegistir;
  $("aYedek").onclick = yedekIndir;
  if ($("aDepoEkle")) $("aDepoEkle").onclick = () => depoFormu(null);
  $("s-ayar").querySelectorAll("[data-depo-duz]").forEach((b) => b.onclick = () => depoFormu(depoBul(b.dataset.depoDuz)));
  $("aCikis").onclick = async () => {
    if (!confirm("Bu telefon depodan çıkarılsın mı? Tekrar girmek için şifre gerekir.")) return;
    if (abone) { try { await deleteDoc(D("aboneler", ben.uid)); } catch (e) {} await abonelikBitir(); }
    try { await deleteDoc(D("uyeler", ben.uid)); } catch (e) {}
    cikisYap();
  };
  $("s-ayar").querySelectorAll("[data-cikar]").forEach((b) => b.onclick = () => {
    const u = uyeler.find((x) => x.uid === b.dataset.cikar);
    if (!u || !confirm(`${u.ad} (${u.cihaz || "telefon"}) depodan çıkarılsın mı?`)) return;
    deleteDoc(D("uyeler", u.uid)).catch((e) => alert("Olmadı: " + (e.code || e.message)));
  });
}
/* ---------------- bildirimler ---------------- */
let aboneMesgul = false, aboneHata = "";
const izinVar = () => "Notification" in window && Notification.permission === "granted";
const aboneAcik = () => !!(abone && izinVar());
function bildirimBolumu() {
  if (!dukkanKod) return "";
  const d = destek(), anahtar = (k, a, alt) => `<button class="hucre" role="switch" aria-checked="${abone && abone[k] !== false}" data-abone="${k}"><span class="metin"><span class="ana">${a}</span><span class="alt sarili">${alt}</span></span><i class="acma${abone && abone[k] !== false ? " acik" : ""}"></i></button>`;
  let h = `<div class="bolum-basi">Bildirimler</div>`, not = "Uygulama kapalıyken de gelir.";
  if (d === "apk") return h + `<div class="grup"><div class="hucre"><span class="metin ikinci sarili">Yüklediğin uygulama dosyası bildirim almıyor. Bildirim için Deppo'yu Chrome'da açıp menüden "Ana ekrana ekle" ya da "Uygulamayı yükle" de.</span></div></div>`;
  if (d === "ana-ekran") return h + `<div class="grup"><div class="hucre"><span class="metin ikinci sarili">Bildirim için Deppo'yu Safari'de Paylaş, Ana Ekrana Ekle ile ekle ve ana ekrandan aç. iOS 16.4 ya da üstü gerekir.</span></div></div>`;
  if (d === "yok") return h + `<div class="grup"><div class="hucre"><span class="metin ikinci sarili">Bu tarayıcı bildirim desteklemiyor.</span></div></div>`;
  if (Notification.permission === "denied") return h + `<div class="grup"><div class="hucre"><span class="metin ikinci sarili">Bildirim izni kapalı. Telefonun Ayarlar'ından Deppo'ya bildirim izni ver, sonra uygulamayı yeniden aç.</span></div></div>`;
  if (!aboneAcik()) h += `<div class="grup"><button class="hucre vurgu" id="aBildirim"${aboneMesgul ? " disabled" : ""}>${aboneMesgul ? "Açılıyor…" : "Bildirimleri Aç"}</button></div>`;
  else {
    h += `<div class="grup">${anahtar("azalan", "Azalan ilaçlar", "Stok uyarı sınırına inince")}${anahtar("islem", "Depo işlemleri", "Başkasının giriş, çıkış, sayım ve düzenlemeleri")}
      <button class="hucre vurgu" id="aDene">Deneme Bildirimi Gönder</button></div>`;
  }
  return h + `<div class="bolum-sonu"${aboneHata ? ` style="color:var(--red)"` : ""}>${esc(aboneHata || not)}</div>`;
}
function bildirimBagla() {
  if ($("aBildirim")) $("aBildirim").onclick = bildirimAc;
  if ($("aDene")) $("aDene").onclick = async () => {
    $("aDene").disabled = true; aboneHata = "";
    try { if (!(await dene(dukkanKod))) throw 0; } catch (e) { aboneHata = "Deneme gönderilemedi. İnterneti kontrol edip tekrar dene."; }
    ayarCiz();
  };
  $("s-ayar").querySelectorAll("[data-abone]").forEach((b) => b.onclick = () => {
    const k = b.dataset.abone; titresim();
    updateDoc(D("aboneler", ben.uid), { [k]: abone[k] === false }).catch(() => {});
  });
}
async function bildirimAc() {
  aboneHata = "";
  // iPhone: izin sorusu doğrudan dokunuşla istenmeli, önüne bekleme koyma
  const izin = await Notification.requestPermission();
  if (izin !== "granted") { aboneHata = "İzin verilmedi."; ayarCiz(); return; }
  aboneMesgul = true; ayarCiz();
  try {
    const a = await abonelik(true);
    await setDoc(D("aboneler", ben.uid), { ...a, azalan: abone ? abone.azalan !== false : true, islem: abone ? abone.islem !== false : true, zaman: serverTimestamp() });
    dene(dukkanKod).catch(() => {});
  } catch (e) { aboneHata = "Açılamadı, tekrar dene."; }
  aboneMesgul = false; ayarCiz();
}
// Telefon aboneliği yenilediyse (adres değişir) kaydı güncelle
async function aboneTazele() {
  if (destek() !== "var" || !izinVar()) return;
  try {
    const s = await getDoc(D("aboneler", ben.uid)); if (!s.exists()) return;
    const a = await abonelik(true);
    if (a && a.endpoint !== s.data().endpoint) await updateDoc(D("aboneler", ben.uid), a);
  } catch (e) {}
}
// Bildirime dokununca ilgili ilaç açılır
function bildirimdenAc(id, deneme = 0) {
  if (!ben || !ilaclar.length) { if (deneme < 20) setTimeout(() => bildirimdenAc(id, deneme + 1), 400); return; }
  if (ilacBul(id) && !(levhaKirli && $("levha").classList.contains("acik"))) ilacSayfasi(id);
}
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.ilac) bildirimdenAc(e.data.ilac); });
{ const u = new URLSearchParams(location.search).get("ilac"); if (u) { history.replaceState(null, "", "./"); bildirimdenAc(u); } }
function depoFormu(d) {
  const yeni = !d;
  levhaAc({ sol: `<button class="cubuk-btn yazi" id="dVazgec">Vazgeç</button>`, orta: yeni ? "Yeni Depo" : "Depo", sag: `<button class="cubuk-btn kalin" id="dKaydet" disabled>${yeni ? "Ekle" : "Kaydet"}</button>` }, `
    <div class="grup" style="margin-top:8px"><label class="hucre"><input id="dAd" maxlength="24" style="text-align:left" placeholder="Deponun adı" value="${esc(d ? d.ad : "")}" autocomplete="off"></label></div>
    <div class="bolum-sonu">${yeni && !depolar.length ? "Şu an kayıtlı bütün stok bu depoya yazılır. Sonra ikinci depoyu ekleyip aktarabilirsin." : "Depolar Stok sekmesinin üstünde sırayla görünür."}</div>
    <div class="bolum-sonu" id="dHata" style="color:var(--red)"></div>
    ${yeni ? "" : `<div class="grup" style="margin-top:28px"><button class="hucre yikici" id="dSil">Depoyu Sil</button></div>`}`);
  const g = $("dAd");
  g.oninput = () => { $("dKaydet").disabled = !g.value.trim(); levhaKirli = true; };
  $("dVazgec").onclick = () => levhaKapat();
  $("dKaydet").onclick = () => {
    const ad = g.value.trim().replace(/\s+/g, " ");
    if (!ad) return;
    if (depolar.find((x) => sade(x.ad) === sade(ad) && (!d || x.id !== d.id))) { $("dHata").textContent = "Bu adla bir depo zaten var."; return; }
    if (d) { if (ad !== d.ad) { const b = writeBatch(db); b.update(D("depolar", d.id), { ad }); hareketYaz(b, { ilacId: null, ilacAd: duzAd(ad), birim: "", tur: "depo", depoId: d.id, not: `deponun adı değişti (eski: ${duzAd(d.ad)})` }); yolla(b); } levhaKapat(true); return; }
    const ref = doc(K("depolar"));
    const b = writeBatch(db);
    b.set(ref, { ad, sira: depolar.reduce((a, x) => Math.max(a, x.sira || 0), 0) + 1, olusturan: ben.ad, zaman: serverTimestamp() });
    hareketYaz(b, { ilacId: null, ilacAd: duzAd(ad), birim: "", tur: "depo", depoId: ref.id, not: "yeni depo eklendi" });
    if (!depolar.length) { aktifDepo = ref.id; ls("md_depo", ref.id); }
    if (!depolar.length) {
      // İlk depo: depolara bölünmemiş bütün stok buraya yazılır (kayıt silinmez)
      for (const i of ilaclar) if (!i.stoklar || typeof i.stoklar !== "object") b.update(D("ilaclar", i.id), { stoklar: { [ref.id]: Number(i.stok || 0) } });
    }
    yolla(b);
    titresim(); levhaKapat(true);
  };
  if (!yeni) $("dSil").onclick = () => {
    const dolu = ilaclar.filter((i) => depoStok(i, d.id) !== 0);
    if (dolu.length) { $("dHata").textContent = `${d.ad} içinde ${dolu.length} ilacın stoğu var. Önce başka depoya aktar ya da sayımla sıfırla.`; return; }
    if (depolar.length === 1 && ilaclar.length) { $("dHata").textContent = "Son depo silinemez."; return; }
    if (!confirm(`${d.ad} silinsin mi? Geçmişteki hareketleri kalır.`)) return;
    const b = writeBatch(db); b.delete(D("depolar", d.id));
    hareketYaz(b, { ilacId: null, ilacAd: duzAd(d.ad), birim: "", tur: "depo", depoId: d.id, not: "depo silindi" }); yolla(b, "Silinemedi: ");
    if (aktifDepo === d.id) { aktifDepo = (depolar.find((x) => x.id !== d.id) || {}).id || null; ls("md_depo", aktifDepo); }
    levhaKapat(true);
  };
  setTimeout(() => g.focus(), 350);
}
function adDegistir() {
  levhaAc({ sol: `<button class="cubuk-btn yazi" id="nVazgec">Vazgeç</button>`, orta: "Adın", sag: `<button class="cubuk-btn kalin" id="nKaydet">Kaydet</button>` },
    `<div class="grup" style="margin-top:8px"><label class="hucre"><input id="nAd" maxlength="30" style="text-align:left" value="${esc(ben.ad)}"></label></div>`);
  $("nVazgec").onclick = () => levhaKapat(true);
  $("nKaydet").onclick = () => {
    const ad = $("nAd").value.trim().slice(0, 30); if (!ad) return;
    ben.ad = ad; ls("md_uye_" + ben.uid, ad);
    updateDoc(D("uyeler", ben.uid), { ad }).catch(() => {});
    levhaKapat(true); ayarCiz();
  };
  setTimeout(() => $("nAd").focus(), 350);
}
function sifreDegistir() {
  levhaAc({ sol: `<button class="cubuk-btn yazi" id="sVazgec">Vazgeç</button>`, orta: "Dükkan Şifresi", sag: `<button class="cubuk-btn kalin" id="sKaydet" disabled>Kaydet</button>` }, `
    <div class="grup" style="margin-top:8px">
      <label class="hucre"><span class="etiket">Yeni</span><input id="yS1" type="password" autocomplete="new-password" placeholder="En az 6 karakter"></label>
      <label class="hucre"><span class="etiket">Tekrar</span><input id="yS2" type="password" autocomplete="new-password" placeholder="Şifreyi tekrar yaz"></label>
    </div>
    <div class="bolum-sonu">Yeni telefonlar bu şifreyle katılır. Şu an girmiş telefonlar çıkmaz.</div>
    <div class="bolum-sonu" id="ySHata" style="color:var(--red)"></div>`);
  const k = () => { $("sKaydet").disabled = $("yS1").value.length < 6 || $("yS1").value !== $("yS2").value; levhaKirli = !!$("yS1").value; };
  $("yS1").oninput = k; $("yS2").oninput = k;
  $("sVazgec").onclick = () => levhaKapat();
  $("sKaydet").onclick = async () => {
    if (!navigator.onLine) { $("ySHata").textContent = "Şifre değiştirmek için internet lazım."; return; }
    try { await setDoc(D("gizli", "giris"), { ozet: await ozet($("yS1").value) }); levhaKapat(true); }
    catch (e) { $("ySHata").textContent = "Olmadı: " + (e.code || e.message); }
  };
  setTimeout(() => $("yS1").focus(), 350);
}
function yedekIndir() {
  const temiz = (o) => JSON.parse(JSON.stringify(o, (k, v) => (v && typeof v === "object" && typeof v.toDate === "function") ? v.toDate().toISOString() : v));
  const veri = { program: "macar-depo", surum: SURUM, tarih: new Date().toISOString(), depolar: temiz(depolar), ilaclar: temiz(ilaclar), hareketler: temiz(hareketler) };
  const ad = "macar-depo-yedek-" + new Date().toISOString().slice(0, 10) + ".json";
  const metin = JSON.stringify(veri, null, 1);
  if (window.MacarAndroid && MacarAndroid.kaydet) { MacarAndroid.kaydet(ad, metin); return; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([metin], { type: "application/json" }));
  a.download = ad;
  document.body.appendChild(a); a.click(); a.remove();
}

/* ---------------- ana sayfa: 3D depo içi ---------------- */
let uc = null, ucYukleniyor = null;
async function anaAc() {
  $("sahne3d").classList.remove("gizli");
  anaGuncelle();
  if (!uc) {
    if (!ucYukleniyor) ucYukleniyor = import("./depo3d.js?v=1.5.0").then((m) => m.kur($("sahne3d"), { ilacSec: (id) => ilacSayfasi(id, null, aktifDepo), rafSec: (k) => sayfaAc("raf", k) }));
    try { uc = await ucYukleniyor; } catch (e) { ucYukleniyor = null; $("anaNot").textContent = "3D depo yüklenemedi. İnterneti kontrol edip yeniden aç."; return; }
  }
  if (aktifSayfa !== "ana") return;
  uc.baslat(); anaGuncelle();
}
window.mdTemaDegisti = (koyu) => { if (uc && uc.tema) uc.tema(koyu); requestAnimationFrame(() => damlalar()); };
function anaKapat() {
  $("sahne3d").classList.add("gizli");
  if (uc) uc.durdur();
}
function anaGuncelle() {
  // depo seçici
  const sec = $("depoSecici");
  if (!depolar.length) {
    sec.innerHTML = "";
    $("anaNot").classList.remove("sondu");
    $("anaNot").innerHTML = `<button class="dolu-btn" id="ilkDepoBtn" style="max-width:260px;margin:0 auto">İlk Depoyu Ekle</button>`;
    $("ilkDepoBtn").onclick = () => depoFormu(null);
    $("navSol").innerHTML = "";
  } else {
    if (!depoBul(aktifDepo)) aktifDepo = ilkDepo();
    sec.innerHTML = depolar.length <= 8
      ? `<div class="bolumlu cam" data-anahtar="depo">${depolar.map((d) => `<button class="${d.id === aktifDepo ? "secili" : ""}" data-depo-sec="${esc(d.id)}">${esc(kisaAd(d.ad))}</button>`).join("")}</div>`
      : `<div class="grup"><label class="hucre"><span class="etiket">Depo</span><select id="depoSecim">${depolar.map((d) => `<option value="${esc(d.id)}"${d.id === aktifDepo ? " selected" : ""}>${esc(duzAd(d.ad))}</option>`).join("")}</select>${OK}</label></div>`;
    sec.querySelectorAll("[data-depo-sec]").forEach((b) => b.onclick = () => depoSec(b.dataset.depoSec));
    requestAnimationFrame(() => { damlalar(sec); const s = sec.querySelector(".secili"); const b = sec.querySelector(".bolumlu"); if (s && b) b.scrollLeft = s.offsetLeft - (b.clientWidth - s.offsetWidth) / 2; });
    // başlık: seçili depo ve içindeki ilaç sayısı
    const say = depodakiler(aktifDepo).length;
    $("kucukBaslik").innerHTML = `<span class="ust-ad">${esc(duzAd(depoAd(aktifDepo)))}</span><span class="ust-alt">${dukkanBilgi && dukkanBilgi.ad ? esc(dukkanBilgi.ad) + " · " : ""}${say ? say + " çeşit ilaç" : "Boş"}</span>`;
    if ($("depoSecim")) $("depoSecim").onchange = (e) => depoSec(e.target.value);
    // ipucu: ilk açılışta bir kere görünür, sonra kaybolur
    const not_ = $("anaNot");
    if (!ls("md_ipucu")) {
      if (!not_.dataset.gosterildi) { not_.dataset.gosterildi = "1"; not_.classList.remove("sondu"); not_.textContent = "Rafa dokun: liste. Koliye dokun: giriş, çıkış, sayım."; setTimeout(() => { not_.classList.add("sondu"); ls("md_ipucu", "1"); }, 6000); }
    } else { not_.textContent = ""; }
    if (!$("ekleBtn") && tamYetki()) { $("navSol").innerHTML = `<button class="cubuk-btn yuvarlak cam cam-bas" id="ekleBtn" aria-label="İlaç Ekle">${sem("arti")}</button>`; $("ekleBtn").onclick = () => ilacFormu(null); }
  }
  if (!uc || !depoBul(aktifDepo)) { if (uc) uc.guncelle([], null); return; }
  const icerik = depodakiler(aktifDepo);
  const katlar = [...new Set(icerik.map((i) => i.kategori || "Diğer"))].sort((a, b) => a.localeCompare(b, "tr-TR"));
  uc.guncelle(katlar.map((k) => ({ ad: k, ilaclar: icerik.filter((i) => (i.kategori || "Diğer") === k).map((i) => ({ id: i.id, ad: i.ad, stok: depoStok(i, aktifDepo), az: azMi(i, aktifDepo) })) })), aktifDepo);
}

/* ---------------- servis çalışanı ---------------- */
function yenidenYukle() {
  const o = document.activeElement;
  if ($("levha").classList.contains("acik") || $("sakaNot") || (o && /^(INPUT|TEXTAREA|SELECT)$/.test(o.tagName))) { setTimeout(yenidenYukle, 3000); return; }
  location.reload();
}
// iPhone uygulamayı arka planda tutar: öne her gelişinde yayındaki sürüme bak, yeniyse yenile
let sonBakis = 0;
async function surumBak() {
  if (document.visibilityState !== "visible" || Date.now() - sonBakis < 15000) return;
  sonBakis = Date.now();
  try {
    const r = await fetch("index.html?surumbak=" + Date.now(), { cache: "no-store" });
    const m = r.ok && (await r.text()).match(/app\.js\?v=([\d.]+)/);
    if (!m || m[1] === SURUM || sessionStorage.getItem("md_yenilendi") === m[1]) return;
    sessionStorage.setItem("md_yenilendi", m[1]);   // aynı sürüm için bir kere dene, döngüye girme
    yenidenYukle();
  } catch (e) {}
}
document.addEventListener("visibilitychange", surumBak);
window.addEventListener("pageshow", surumBak);
window.addEventListener("online", surumBak);
setTimeout(surumBak, 4000);
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").then((r) => {
    r.addEventListener("updatefound", () => {
      const y = r.installing;
      y && y.addEventListener("statechange", () => { if (y.state === "installed" && navigator.serviceWorker.controller) yenidenYukle(); });
    });
  }).catch(() => {});
}
