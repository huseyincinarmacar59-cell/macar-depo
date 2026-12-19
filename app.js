/* Macar Depo — ilaç deposu stok takibi
   Arayüz Apple Human Interface Guidelines'a göre: büyük başlık, gruplu listeler,
   alttan açılan sayfalar (Vazgeç / Kaydet), sekme çubuğu, sistem renkleri ve sistem fontu.
   Telefonlar Firebase (Firestore) üzerinden canlı eşitlenir; internet yokken de çalışır. */
import {
  initializeApp, getAuth, signInAnonymously, onAuthStateChanged,
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy, limit,
  writeBatch, increment, serverTimestamp
} from "./vendor/firebase.js";

const SURUM = "1.2.0";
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
const TUR_AD = { giris: "Giriş", cikis: "Çıkış", sayim: "Sayım", aktar: "Aktar" };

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
const sem = (ad, sinif) => `<svg class="sem${sinif ? " " + sinif : ""}" aria-hidden="true"><use href="#s-${ad}"/></svg>`;
const OK = `<svg class="sem ok" viewBox="0 0 8 14" aria-hidden="true"><use href="#s-ok"/></svg>`;
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } };
const titresim = () => { if (navigator.vibrate) navigator.vibrate(10); };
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
let aktifSayfa = "stok", filtre = "tumu", araMetni = "";
let dinleyiciler = [];
let bekleyenYazma = false, onbellektenMi = true;
/* Fiziksel depolar: her ilacın her depodaki sayısı i.stoklar[depoId] içinde, i.stok hepsinin toplamı.
   Depolar eklenmeden önce girilmiş stok (stoklar alanı yok) ilk depoya aittir. */
let secDepo = ls("md_depo") || "toplam";
const depoBul = (id) => depolar.find((d) => d.id === id);
const ilkDepo = () => depolar[0] ? depolar[0].id : null;
const depoAd = (id) => { const d = depoBul(id); return d ? d.ad : "Silinmiş depo"; };
function depoStok(i, d) {
  if (i.stoklar && typeof i.stoklar === "object") return Number(i.stoklar[d] || 0);
  return d === ilkDepo() ? Number(i.stok || 0) : 0;
}
const depodaVar = (i, d) => (i.stoklar && typeof i.stoklar === "object") ? (d in i.stoklar) : d === ilkDepo();
function gorunenStok(i) { return secDepo === "toplam" || !depoBul(secDepo) ? Number(i.stok || 0) : depoStok(i, secDepo); }
function stoklarTam(i) {
  if (i.stoklar && typeof i.stoklar === "object") return { ...i.stoklar };
  const s = {}; if (ilkDepo()) s[ilkDepo()] = Number(i.stok || 0); return s;
}
const toplamMi = () => secDepo === "toplam" || !depoBul(secDepo);
const azMi = (i) => Number(i.altSinir) > 0 && (toplamMi() || depodaVar(i, secDepo)) && gorunenStok(i) <= Number(i.altSinir);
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
    try { await signInAnonymously(auth); } catch (e) { girisEkrani("İnternet bağlantısı gerekiyor. Bağlanınca yeniden aç."); }
    return;
  }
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
  $("girisBaslik").textContent = ilk ? "Depoyu Kur" : "Macar Depo";
  $("girisAciklama").textContent = ilk
    ? "Adını yaz ve dükkan şifresini belirle. Diğer telefonlar bu şifreyle katılacak."
    : "Adını ve dükkan şifresini gir. Bu telefon bir kere girince hatırlanır.";
  $("gSifre").placeholder = ilk ? "En az 6 karakter" : "Dükkan şifresi";
  $("gSifre2Alan").classList.toggle("gizli", !ilk);
  $("gNot").textContent = ilk ? "Şifreyi unutma; yeni telefonlar sadece bu şifreyle katılabilir." : "";
  $("gBtn").textContent = ilk ? "Depoyu Kur" : "Giriş Yap";
  $("gAd").value = $("gAd").value || ls("md_son_ad") || "";
  $("gHata").textContent = hata || "";
}
$("gBtn").addEventListener("click", girisYap);
$("gAd").addEventListener("keydown", (e) => { if (e.key === "Enter") $("gSifre").focus(); });
$("gSifre").addEventListener("keydown", (e) => { if (e.key === "Enter") ($("gSifre2Alan").classList.contains("gizli") ? girisYap() : $("gSifre2").focus()); });
$("gSifre2").addEventListener("keydown", (e) => { if (e.key === "Enter") girisYap(); });

async function girisYap() {
  const ad = $("gAd").value.trim(), sifre = $("gSifre").value, h = $("gHata");
  if (!ad) { h.textContent = "Adını yaz."; $("gAd").focus(); return; }
  if (!sifre) { h.textContent = "Şifreyi yaz."; $("gSifre").focus(); return; }
  const k = auth.currentUser;
  if (!k) { h.textContent = "İnternet bağlantısı gerekiyor."; return; }
  const btn = $("gBtn"), eski = btn.textContent;
  btn.disabled = true; btn.textContent = kuruluVar ? "Giriş yapılıyor…" : "Kuruluyor…"; h.textContent = "";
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
  } catch (e) {
    const izin = String(e && (e.code || e.message)).includes("permission");
    h.textContent = izin ? (kuruluVar ? "Şifre yanlış." : "Depo başka bir telefondan kurulmuş. Sayfayı yenileyip şifreyle gir.") : (e.message || "Olmadı, tekrar dene.");
    if (izin && !kuruluVar) kuruluVar = true;
  } finally { btn.disabled = false; btn.textContent = eski; }
}
function cihazAdi() {
  const u = navigator.userAgent;
  if (/iPhone/.test(u)) return "iPhone";
  if (/iPad|Macintosh/.test(u) && navigator.maxTouchPoints > 1) return "iPad";
  if (/Android/.test(u)) return "Android";
  if (/Windows/.test(u)) return "Bilgisayar";
  return "Cihaz";
}
function uyelikKontrol() {
  dinleyiciler.push(onSnapshot(doc(db, "uyeler", ben.uid), (s) => {
    if (s.metadata.fromCache) return;
    if (!s.exists()) cikisYap("Bu telefon depodan çıkarıldı. Tekrar katılmak için şifreyi gir.");
    else if (s.data().ad && s.data().ad !== ben.ad) { ben.ad = s.data().ad; ls("md_uye_" + ben.uid, ben.ad); }
  }, () => {}));
}
let acik = false;
function cikisYap(not) {
  dinleyiciler.forEach((d) => { try { d(); } catch (e) {} }); dinleyiciler = [];
  if (ben) ls("md_uye_" + ben.uid, null);
  ben = null; ilaclar = []; hareketler = []; uyeler = []; depolar = []; acik = false;
  uc3dKapat(); levhaKapat(true);
  kuruluVar = true;
  girisEkrani(not);
}

/* ---------------- veri ---------------- */
function uygulamayiAc() {
  ekranGoster("eUyg");
  if (acik) return; acik = true;
  uyelikKontrol();
  dinleyiciler.push(onSnapshot(collection(db, "ilaclar"), { includeMetadataChanges: true }, (s) => {
    ilaclar = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.ad.localeCompare(b.ad, "tr-TR"));
    bekleyenYazma = s.metadata.hasPendingWrites; onbellektenMi = s.metadata.fromCache;
    ciz();
    if (levhaIlac) ilacSayfasiTazele();
  }, hataYakala));
  dinleyiciler.push(onSnapshot(query(collection(db, "hareketler"), orderBy("zaman", "desc"), limit(400)), { includeMetadataChanges: true }, (s) => {
    hareketler = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    if (aktifSayfa === "gecmis") gecmisCiz();
    if (levhaIlac) ilacSayfasiTazele();
  }, hataYakala));
  dinleyiciler.push(onSnapshot(collection(db, "depolar"), (s) => {
    depolar = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }))
      .sort((a, b) => (a.sira || 0) - (b.sira || 0) || String(a.ad).localeCompare(String(b.ad), "tr-TR"));
    if (secDepo !== "toplam" && !depoBul(secDepo) && depolar.length) secDepo = depolar.length > 1 ? "toplam" : depolar[0].id;
    ciz();
    if (levhaIlac) ilacSayfasiTazele();
  }, () => {}));
  dinleyiciler.push(onSnapshot(collection(db, "uyeler"), (s) => {
    uyeler = s.docs.map((d) => ({ uid: d.id, ...d.data() }));
    if (aktifSayfa === "ayar") ayarCiz();
  }, () => {}));
  sayfaAc("stok");
}
function hataYakala(e) {
  if (String(e && e.code).includes("permission")) cikisYap("Bu telefonun depoya erişimi yok. Şifreyle tekrar katıl.");
}
function durumNotu() {
  if (!navigator.onLine) return "İnternet yok. Yaptıkların bu telefonda saklanıyor, bağlantı gelince gönderilecek.";
  if (bekleyenYazma) return "Değişiklikler gönderiliyor…";
  if (onbellektenMi) return "Bağlanıyor…";
  return "Bütün telefonlarla eşitlendi.";
}
window.addEventListener("online", () => ciz());
window.addEventListener("offline", () => ciz());

/* ---------------- gezinme ---------------- */
const BASLIK = { stok: "Stok", gecmis: "Geçmiş", depo: "Depo", ayar: "Ayarlar" };
document.querySelectorAll(".sekmeler button").forEach((b) => b.addEventListener("click", () => {
  if (aktifSayfa === b.dataset.sayfa) window.scrollTo({ top: 0, behavior: "smooth" }); else sayfaAc(b.dataset.sayfa);
}));
function sayfaAc(ad) {
  aktifSayfa = ad;
  document.querySelectorAll(".sekmeler button").forEach((b) => { b.classList.toggle("secili", b.dataset.sayfa === ad); b.setAttribute("aria-selected", b.dataset.sayfa === ad); });
  for (const s of ["stok", "gecmis", "depo", "ayar"]) $("s-" + s).classList.toggle("gizli", s !== ad);
  $("buyukBaslik").textContent = BASLIK[ad]; $("kucukBaslik").textContent = BASLIK[ad];
  navSagCiz();
  araMetni = "";
  if (ad === "depo") uc3dAc(); else uc3dKapat();
  window.scrollTo(0, 0); navGuncelle();
  ciz();
}
function navSagCiz() {
  const ad = aktifSayfa;
  if (ad === "stok") { $("navSag").innerHTML = `<button class="cubuk-btn" id="ekleBtn" aria-label="İlaç Ekle">${sem("arti")}</button>`; $("ekleBtn").onclick = () => ilacFormu(null); }
  else if (ad === "depo" && depolar.length) {
    $("navSag").innerHTML = `<select class="nav-secim" id="ucDepoSec" aria-label="Depo seç">${depoSecenekleri(true)}</select>`;
    $("ucDepoSec").onchange = (e) => depoSec(e.target.value);
  } else $("navSag").innerHTML = "";
}
function depoSecenekleri(toplamDa) {
  return (toplamDa ? `<option value="toplam"${toplamMi() ? " selected" : ""}>Toplam</option>` : "") +
    depolar.map((d) => `<option value="${esc(d.id)}"${secDepo === d.id ? " selected" : ""}>${esc(d.ad)}</option>`).join("");
}
function depoSec(id) { secDepo = id; ls("md_depo", id); ciz(); }
function navGuncelle() { $("nav").classList.toggle("dolu", window.scrollY > 38 || aktifSayfa === "depo"); }
window.addEventListener("scroll", navGuncelle, { passive: true });

function ciz() {
  const az = ilaclar.filter(azMi).length;
  $("azRozet").textContent = az; $("azRozet").classList.toggle("gizli", !az);
  if (aktifSayfa === "stok") stokCiz();
  else if (aktifSayfa === "gecmis") gecmisCiz();
  else if (aktifSayfa === "ayar") ayarCiz();
  else if (aktifSayfa === "depo") { navSagCiz(); uc3dGuncelle(); }
}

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

/* ---------------- depo seçici ---------------- */
function depoSeciciHTML() {
  if (!depolar.length) return `<div class="grup" style="margin-bottom:12px"><button class="hucre" id="ilkDepoBtn"><span class="metin"><span class="ana">Depolarını ekle</span><span class="alt">Her depoda kaç tane olduğunu ayrı görmek için</span></span>${OK}</button></div>`;
  const secenek = [...depolar.map((d) => ({ id: d.id, ad: d.ad })), { id: "toplam", ad: "Toplam" }];
  if (secenek.length <= 4) return `<div class="bolumlu depo-sec" role="tablist">${secenek.map((s) => `<button role="tab" data-depo="${esc(s.id)}" class="${(s.id === "toplam" ? toplamMi() : secDepo === s.id) ? "secili" : ""}">${esc(s.ad)}</button>`).join("")}</div>`;
  return `<div class="grup" style="margin-bottom:12px"><label class="hucre"><span class="etiket">Depo</span><select id="depoSecim">${depoSecenekleri(true)}</select>${OK}</label></div>`;
}
function depoSeciciBagla(el) {
  el.querySelectorAll("[data-depo]").forEach((b) => b.onclick = () => depoSec(b.dataset.depo));
  const s = $("depoSecim"); if (s) s.onchange = () => depoSec(s.value);
  const ilk = $("ilkDepoBtn"); if (ilk) ilk.onclick = () => depoFormu(null);
}

/* ---------------- stok ---------------- */
const eslesir = (i, q) => !q || sade(i.ad).includes(sade(q)) || sade(i.kategori).includes(sade(q));
function ilacHucre(i) {
  const az = azMi(i);
  return `<button class="hucre${az ? " az" : ""}" data-ilac="${esc(i.id)}">
    <span class="metin"><span class="ana">${esc(i.ad)}</span>${az ? `<span class="alt">Uyarı sınırı ${sayiYaz(i.altSinir)}</span>` : ""}</span>
    <span class="deger">${az ? sem("uyari", "uyari-sem") : ""}${sayiYaz(gorunenStok(i))} ${esc(i.birim || "")}</span>${OK}</button>`;
}
function stokCiz() {
  odakKoru(() => {
    const el = $("s-stok");
    const az = ilaclar.filter(azMi);
    if (filtre === "az" && !az.length) filtre = "tumu";
    let h = depoSeciciHTML() + aramaHTML("İlaç ara");
    h += `<div class="bolumlu" role="tablist">
        <button role="tab" class="${filtre === "tumu" ? "secili" : ""}" data-f="tumu">Tümü</button>
        <button role="tab" class="${filtre === "az" ? "secili" : ""}" data-f="az">Azalan${az.length ? " (" + az.length + ")" : ""}</button></div>`;
    if (!ilaclar.length) {
      h += `<div class="bos"><span class="t-title3">Henüz ilaç yok</span>Sağ üstteki artı ile ilk ilacı ekle.</div>`;
    } else {
      let liste = ilaclar.filter((i) => eslesir(i, araMetni));
      if (filtre === "az") liste = liste.filter(azMi);
      if (!liste.length) h += `<div class="bos">${filtre === "az" ? "Azalan ilaç yok." : `“${esc(araMetni)}” için sonuç yok.`}</div>`;
      else for (const k of kategoriler()) {
        const g = liste.filter((i) => (i.kategori || "Diğer") === k);
        if (g.length) h += `<div class="bolum-basi">${esc(k)}</div><div class="grup">${g.map(ilacHucre).join("")}</div>`;
      }
    }
    h += `<div class="durum-notu">${esc(durumNotu())}</div>`;
    el.innerHTML = h;
    aramaBagla(stokCiz);
    el.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { filtre = b.dataset.f; stokCiz(); });
    depoSeciciBagla(el);
  });
}
$("icerik").addEventListener("click", (e) => { const s = e.target.closest("[data-ilac]"); if (s) ilacSayfasi(s.dataset.ilac); });

/* ---------------- geçmiş ---------------- */
function hareketHucre(h, ilacIcinde) {
  const t = tarihOf(h.zaman);
  const deger = h.tur === "sayim" ? sayiYaz(h.sonraki) : h.tur === "aktar" ? sayiYaz(h.miktar) : `${h.tur === "giris" ? "+" : "−"}${sayiYaz(h.miktar)}`;
  const fark = (h.tur === "sayim" ? ` · fark ${h.sonraki - h.onceki > 0 ? "+" : ""}${sayiYaz(h.sonraki - h.onceki)}` : "")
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
    const l = hareketler.filter((h) => !q || sade(h.ilacAd).includes(q) || sade(h.kim).includes(q));
    let h = aramaHTML("İlaç ya da kişi ara");
    if (!l.length) h += `<div class="bos">${hareketler.length ? "Eşleşen hareket yok." : `<span class="t-title3">Henüz hareket yok</span>Giriş, çıkış ve sayımlar burada görünür.`}</div>`;
    else {
      let gun = "", grup = [];
      const bitir = () => { if (grup.length) h += `<div class="bolum-basi">${esc(gun)}</div><div class="grup">${grup.join("")}</div>`; grup = []; };
      for (const x of l.slice(0, 300)) {
        const g = gunBasligi(tarihOf(x.zaman));
        if (g !== gun) { bitir(); gun = g; }
        grup.push(hareketHucre(x));
      }
      bitir();
    }
    el.innerHTML = h;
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
function ilacSayfasi(id, tur) {
  const i = ilacBul(id); if (!i) return;
  levhaIlac = id; islemTur = tur || "cikis"; islemDepo = toplamMi() ? ilkDepo() : secDepo; hedefDepo = null;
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
      <div class="grup"><button class="hucre" id="lDepoEkle"><span class="metin"><span class="ana">Depo Ekle</span></span>${OK}</button>
      <button class="hucre" id="duzenleBtn"><span class="metin"><span class="ana">Bilgileri Düzenle</span></span>${OK}</button></div>`;
    $("lDepoEkle").onclick = () => depoFormu(null);
    $("duzenleBtn").onclick = () => ilacFormu(i);
    $("lKaydet").disabled = true;
    return;
  }
  if (!depoBul(islemDepo)) islemDepo = toplamMi() ? ilkDepo() : secDepo;
  if (islemTur === "aktar" && depolar.length < 2) islemTur = "cikis";
  if (!depoBul(hedefDepo) || hedefDepo === islemDepo) hedefDepo = (depolar.find((d) => d.id !== islemDepo) || {}).id || null;
  const az = Number(i.altSinir) > 0 && depoStok(i, islemDepo) <= Number(i.altSinir) && depodaVar(i, islemDepo);
  const turler = depolar.length > 1 ? ["giris", "cikis", "sayim", "aktar"] : ["giris", "cikis", "sayim"];
  kap.innerHTML = `
    <div class="ozet"><div class="sayi">${sayiYaz(i.stok)} ${esc(i.birim || "")}</div>
      <div class="t-subhead ikinci">Bütün depolarda · ${esc(i.kategori || "")}</div></div>
    <div class="bolum-basi">Depolarda</div>
    <div class="grup">${depolar.map((d) => {
      const s = depoStok(i, d.id), a = Number(i.altSinir) > 0 && depodaVar(i, d.id) && s <= Number(i.altSinir);
      return `<div class="hucre${a ? " az" : ""}"><span class="metin"><span class="ana">${esc(d.ad)}</span></span><span class="deger">${a ? sem("uyari", "uyari-sem") : ""}${sayiYaz(s)} ${esc(i.birim || "")}</span></div>`;
    }).join("")}</div>
    <div class="bolum-basi">İşlem</div>
    <div class="bolumlu" role="tablist" id="turSec">
      ${turler.map((t) => `<button role="tab" data-t="${t}" class="${islemTur === t ? "secili" : ""}">${TUR_AD[t]}</button>`).join("")}
    </div>
    <div class="grup">
      <label class="hucre"><span class="etiket">${islemTur === "aktar" ? "Nereden" : "Depo"}</span><select id="islemDepoSec">${depolar.map((d) => `<option value="${esc(d.id)}"${d.id === islemDepo ? " selected" : ""}>${esc(d.ad)} (${sayiYaz(depoStok(i, d.id))})</option>`).join("")}</select>${OK}</label>
      ${islemTur === "aktar" ? `<label class="hucre"><span class="etiket">Nereye</span><select id="hedefDepoSec">${depolar.filter((d) => d.id !== islemDepo).map((d) => `<option value="${esc(d.id)}"${d.id === hedefDepo ? " selected" : ""}>${esc(d.ad)} (${sayiYaz(depoStok(i, d.id))})</option>`).join("")}</select>${OK}</label>` : ""}
    </div>
    <div class="bolum-basi">${islemTur === "sayim" ? "Raftaki Sayı" : "Miktar"}</div>
    <div class="grup"><div class="hucre miktar-hucre">
      <input id="mGir" inputmode="decimal" placeholder="0" autocomplete="off" aria-label="Miktar">
      <span class="ikinci t-subhead">${esc(i.birim || "")}</span>
      <div class="adimlayici"><button id="mEksi" aria-label="Azalt">${sem("eksi")}</button><button id="mArti" aria-label="Arttır">${sem("arti")}</button></div>
    </div></div>
    <div class="bolum-sonu" id="sonucYazi"></div>
    ${islemTur === "sayim" ? "" : `<div class="hizli">${[1, 5, 10, 20].map((n) => `<button data-n="${n}">${n}</button>`).join("")}</div>`}
    <div class="bolum-basi">İlaç</div>
    <div class="grup"><button class="hucre" id="duzenleBtn"><span class="metin"><span class="ana">Bilgileri Düzenle</span></span>${OK}</button></div>
    ${son.length ? `<div class="bolum-basi">Son Hareketler</div><div class="grup">${son.map((h) => hareketHucre(h, true)).join("")}</div>` : ""}`;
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
  $("turSec").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; islemTur = b.dataset.t; ilacSayfasiTazele(); };
  $("islemDepoSec").onchange = (e) => { islemDepo = e.target.value; ilacSayfasiTazele(); };
  if ($("hedefDepoSec")) $("hedefDepoSec").onchange = (e) => { hedefDepo = e.target.value; guncelle(); };
  const adim = (d) => { const v = Math.max(0, (sayiOku(g.value) || 0) + d); g.value = String(v).replace(".", ","); guncelle(); titresim(); };
  $("mArti").onclick = () => adim(1);
  $("mEksi").onclick = () => adim(-1);
  const hz = kap.querySelector(".hizli"); if (hz) hz.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; g.value = b.dataset.n; guncelle(); };
  $("duzenleBtn").onclick = () => ilacFormu(i);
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
  const kayit = { ilacId: i.id, ilacAd: i.ad, birim: i.birim || "", tur: islemTur, miktar: m, onceki: st, sonraki, depoId: d, depoAd: depoAd(d), kim: ben.ad, uid: ben.uid, zaman: serverTimestamp() };
  if (aktar) Object.assign(kayit, { hedefId: hedefDepo, hedefAd: depoAd(hedefDepo), hedefOnceki: depoStok(i, hedefDepo) });
  b.set(doc(collection(db, "hareketler")), kayit);
  const ref = doc(db, "ilaclar", i.id);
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
  b.commit().catch((e) => alert("Kaydedilemedi: " + (e.code || e.message)));
  titresim();
  levhaKapat(true);
}

/* ---------------- ilaç ekle / düzenle (form sayfası) ---------------- */
function ilacFormu(i) {
  const yeni = !i;
  levhaIlac = null;
  const katlar = kategoriler();
  const kat = i ? i.kategori : katlar[0];
  levhaAc({
    sol: `<button class="cubuk-btn yazi" id="fVazgec">Vazgeç</button>`,
    orta: yeni ? "Yeni İlaç" : "İlacı Düzenle",
    sag: `<button class="cubuk-btn kalin" id="fKaydet" disabled>${yeni ? "Ekle" : "Kaydet"}</button>`
  }, `
    <div class="grup" style="margin-top:8px">
      <label class="hucre"><input id="fAd" maxlength="60" placeholder="İlacın adı" style="text-align:left" value="${esc(i ? i.ad : araMetni)}" autocomplete="off"></label>
    </div>
    <div class="bolum-basi">Bilgiler</div>
    <div class="grup">
      <label class="hucre"><span class="etiket">Kategori</span><select id="fKat">${katlar.map((k) => `<option${k === kat ? " selected" : ""}>${esc(k)}</option>`).join("")}<option value="__yeni">Yeni kategori…</option></select>${OK}</label>
      <label class="hucre gizli" id="fKatYeniSatir"><span class="etiket">Yeni kategori</span><input id="fKatYeni" maxlength="30" placeholder="ör. Kükürtler"></label>
      <label class="hucre"><span class="etiket">Birim</span><select id="fBirim">${BIRIMLER.map((b) => `<option${b === (i ? i.birim : "Kutu") ? " selected" : ""}>${b}</option>`).join("")}</select>${OK}</label>
      ${yeni && depolar.length ? `<label class="hucre"><span class="etiket">Hangi depoda</span><select id="fDepo">${depolar.map((d) => `<option value="${esc(d.id)}"${d.id === (toplamMi() ? ilkDepo() : secDepo) ? " selected" : ""}>${esc(d.ad)}</option>`).join("")}</select>${OK}</label>
      <label class="hucre"><span class="etiket">Şu anki stok</span><input id="fStok" inputmode="decimal" placeholder="0"></label>` : ""}
      <label class="hucre"><span class="etiket">Uyarı sınırı</span><input id="fSinir" inputmode="decimal" placeholder="Yok" value="${i && Number(i.altSinir) > 0 ? sayiYaz(i.altSinir) : ""}"></label>
    </div>
    <div class="bolum-sonu">${yeni && !depolar.length ? "Stok girmek için önce Ayarlar'dan depolarını ekle. " : ""}Bir depodaki stok uyarı sınırına inince ilaç o depoda kırmızı görünür.</div>
    <div class="bolum-sonu" id="fHata" style="color:var(--red)"></div>
    ${yeni ? "" : `<div class="grup" style="margin-top:28px"><button class="hucre yikici" id="fSil">İlacı Sil</button></div>`}`);
  const ad = $("fAd"), katSec = $("fKat");
  const kontrol = () => {
    $("fKaydet").disabled = !(ad.value.trim() && (katSec.value !== "__yeni" || $("fKatYeni").value.trim()));
    levhaKirli = true;
  };
  ["fAd", "fKatYeni", "fSinir", "fStok"].forEach((x) => $(x) && $(x).addEventListener("input", kontrol));
  katSec.onchange = () => { $("fKatYeniSatir").classList.toggle("gizli", katSec.value !== "__yeni"); if (katSec.value === "__yeni") $("fKatYeni").focus(); kontrol(); };
  $("fBirim").onchange = kontrol;
  $("fKaydet").disabled = !ad.value.trim();
  $("fVazgec").onclick = () => { if (levhaKapat() && i) ilacSayfasi(i.id); };
  if (!yeni) $("fSil").onclick = () => {
    if (!confirm(`${i.ad} silinsin mi? Bu işlem geri alınamaz. Geçmişteki hareketleri kalır.`)) return;
    deleteDoc(doc(db, "ilaclar", i.id)).catch((e) => alert("Silinemedi: " + (e.code || e.message)));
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
      const ref = doc(collection(db, "ilaclar"));
      const b = writeBatch(db);
      const stoklar = {}; if (fDepo) stoklar[fDepo] = stok;
      b.set(ref, { ad: adV, kategori, birim, stok, stoklar, altSinir: sinir, olusturan: ben.ad, zaman: serverTimestamp(), guncel: serverTimestamp() });
      if (stok > 0 && fDepo) b.set(doc(collection(db, "hareketler")), { ilacId: ref.id, ilacAd: adV, birim, tur: "giris", miktar: stok, onceki: 0, sonraki: stok, depoId: fDepo, depoAd: depoAd(fDepo), kim: ben.ad, uid: ben.uid, not: "ilk kayıt", zaman: serverTimestamp() });
      b.commit().catch((e) => alert("Kaydedilemedi: " + (e.code || e.message)));
      levhaKapat(true);
    } else {
      updateDoc(doc(db, "ilaclar", i.id), { ad: adV, kategori, birim, altSinir: sinir, guncel: serverTimestamp() }).catch((e) => alert("Kaydedilemedi: " + (e.code || e.message)));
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
    <div class="bolum-basi">Bu Telefon</div>
    <div class="grup"><button class="hucre girintili" id="aAd"><span class="ikon-kutu">${sem("kisi")}</span><span class="metin"><span class="ana">Adın</span></span><span class="deger">${esc(ben ? ben.ad : "")}</span>${OK}</button></div>
    <div class="bolum-sonu">Giriş, çıkış ve sayımlar bu adla kaydedilir.</div>

    <div class="bolum-basi">Depodaki Telefonlar</div>
    <div class="grup">${liste.length ? liste.map((u) => `<div class="hucre girintili"><span class="ikon-kutu">${sem("telefon")}</span><span class="metin"><span class="ana">${esc(u.ad)}</span><span class="alt">${esc(u.cihaz || "")}${u.uid === (ben && ben.uid) ? " · bu telefon" : ""}</span></span>${u.uid === (ben && ben.uid) ? "" : `<button class="cubuk-btn yazi" style="color:var(--red)" data-cikar="${esc(u.uid)}">Çıkar</button>`}</div>`).join("") : `<div class="hucre"><span class="metin ikinci">Yükleniyor…</span></div>`}</div>
    <div class="bolum-sonu">Kaybolan ya da işten ayrılan birinin telefonunu çıkar. Tekrar katılmak için dükkan şifresi gerekir.</div>

    <div class="bolum-basi">Depolar</div>
    <div class="grup">${depolar.map((d) => `<button class="hucre girintili" data-depo-duz="${esc(d.id)}"><span class="ikon-kutu">${sem("depo-dolu")}</span><span class="metin"><span class="ana">${esc(d.ad)}</span></span><span class="deger">${ilaclar.filter((i) => depoStok(i, d.id) > 0).length} ilaç</span>${OK}</button>`).join("")}
      <button class="hucre girintili" id="aDepoEkle"><span class="ikon-kutu">${sem("arti")}</span><span class="metin"><span class="ana" style="color:var(--tint)">Depo Ekle</span></span></button></div>
    <div class="bolum-sonu">${depolar.length ? "Adını değiştirmek için depoya dokun. İçinde ilaç olan depo silinmez, önce stoğu başka depoya aktar." : "İlk eklediğin depoya şu an kayıtlı bütün stok yazılır, hiçbir kayıt silinmez."}</div>

    <div class="bolum-basi">Dükkan</div>
    <div class="grup">
      <button class="hucre girintili" id="aSifre"><span class="ikon-kutu">${sem("kilit")}</span><span class="metin"><span class="ana">Dükkan Şifresi</span></span>${OK}</button>
      <button class="hucre girintili" id="aYedek"><span class="ikon-kutu">${sem("indir")}</span><span class="metin"><span class="ana">Yedek İndir</span></span><span class="deger">${ilaclar.length} ilaç</span></button>
    </div>
    <div class="bolum-sonu">Yedek dosyası bütün ilaçları ve hareketleri içerir. Ayda bir indirip sakla.</div>

    <div class="grup" style="margin-top:28px"><button class="hucre yikici" id="aCikis">Bu Telefonda Depodan Çık</button></div>
    <div class="durum-notu">Macar Depo ${SURUM}<br>${esc(durumNotu())}</div>`;
  $("aAd").onclick = adDegistir;
  $("aSifre").onclick = sifreDegistir;
  $("aYedek").onclick = yedekIndir;
  $("aDepoEkle").onclick = () => depoFormu(null);
  $("s-ayar").querySelectorAll("[data-depo-duz]").forEach((b) => b.onclick = () => depoFormu(depoBul(b.dataset.depoDuz)));
  $("aCikis").onclick = async () => {
    if (!confirm("Bu telefon depodan çıkarılsın mı? Tekrar girmek için şifre gerekir.")) return;
    try { await deleteDoc(doc(db, "uyeler", ben.uid)); } catch (e) {}
    cikisYap();
  };
  $("s-ayar").querySelectorAll("[data-cikar]").forEach((b) => b.onclick = () => {
    const u = uyeler.find((x) => x.uid === b.dataset.cikar);
    if (!u || !confirm(`${u.ad} (${u.cihaz || "telefon"}) depodan çıkarılsın mı?`)) return;
    deleteDoc(doc(db, "uyeler", u.uid)).catch((e) => alert("Olmadı: " + (e.code || e.message)));
  });
}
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
    if (d) { updateDoc(doc(db, "depolar", d.id), { ad }).catch((e) => alert("Kaydedilemedi: " + (e.code || e.message))); levhaKapat(true); return; }
    const ref = doc(collection(db, "depolar"));
    const b = writeBatch(db);
    b.set(ref, { ad, sira: depolar.reduce((a, x) => Math.max(a, x.sira || 0), 0) + 1, olusturan: ben.ad, zaman: serverTimestamp() });
    if (!depolar.length) {
      // İlk depo: depolara bölünmemiş bütün stok buraya yazılır (kayıt silinmez)
      for (const i of ilaclar) if (!i.stoklar || typeof i.stoklar !== "object") b.update(doc(db, "ilaclar", i.id), { stoklar: { [ref.id]: Number(i.stok || 0) } });
      secDepo = ref.id; ls("md_depo", ref.id);
    }
    b.commit().catch((e) => alert("Kaydedilemedi: " + (e.code || e.message)));
    titresim(); levhaKapat(true);
  };
  if (!yeni) $("dSil").onclick = () => {
    const dolu = ilaclar.filter((i) => depoStok(i, d.id) !== 0);
    if (dolu.length) { $("dHata").textContent = `${d.ad} içinde ${dolu.length} ilacın stoğu var. Önce başka depoya aktar ya da sayımla sıfırla.`; return; }
    if (depolar.length === 1 && ilaclar.length) { $("dHata").textContent = "Son depo silinemez."; return; }
    if (!confirm(`${d.ad} silinsin mi? Geçmişteki hareketleri kalır.`)) return;
    deleteDoc(doc(db, "depolar", d.id)).catch((e) => alert("Silinemedi: " + (e.code || e.message)));
    if (secDepo === d.id) { secDepo = "toplam"; ls("md_depo", "toplam"); }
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
    updateDoc(doc(db, "uyeler", ben.uid), { ad }).catch(() => {});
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
    try { await setDoc(doc(db, "gizli", "giris"), { ozet: await ozet($("yS1").value) }); levhaKapat(true); }
    catch (e) { $("ySHata").textContent = "Olmadı: " + (e.code || e.message); }
  };
  setTimeout(() => $("yS1").focus(), 350);
}
function yedekIndir() {
  const temiz = (o) => JSON.parse(JSON.stringify(o, (k, v) => (v && typeof v === "object" && typeof v.toDate === "function") ? v.toDate().toISOString() : v));
  const veri = { program: "macar-depo", surum: SURUM, tarih: new Date().toISOString(), depolar: temiz(depolar), ilaclar: temiz(ilaclar), hareketler: temiz(hareketler) };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(veri, null, 1)], { type: "application/json" }));
  a.download = "macar-depo-yedek-" + new Date().toISOString().slice(0, 10) + ".json";
  document.body.appendChild(a); a.click(); a.remove();
}

/* ---------------- 3D depo ---------------- */
let uc = null, ucYukleniyor = null;
async function uc3dAc() {
  document.body.classList.add("uc-acik");
  $("sahne3d").classList.remove("gizli");
  if (!uc) {
    if (!ucYukleniyor) ucYukleniyor = import("./depo3d.js?v=1.2.0").then((m) => m.kur($("sahne3d"), { ilacSec: (id) => ilacSayfasi(id) }));
    uc = await ucYukleniyor;
  }
  if (aktifSayfa !== "depo") return;
  uc.baslat(); uc3dGuncelle();
}
function uc3dKapat() {
  document.body.classList.remove("uc-acik");
  $("sahne3d").classList.add("gizli");
  if (uc) uc.durdur();
}
function uc3dGuncelle() {
  if (!uc) return;
  const katlar = kategoriler().filter((k) => ilaclar.some((i) => i.kategori === k && (toplamMi() || depodaVar(i, secDepo))));
  uc.guncelle(katlar.map((k) => ({ ad: k, ilaclar: ilaclar.filter((i) => i.kategori === k && (toplamMi() || depodaVar(i, secDepo))).map((i) => ({ id: i.id, ad: i.ad, stok: gorunenStok(i), az: azMi(i), altSinir: Number(i.altSinir || 0) })) })));
}

/* ---------------- servis çalışanı ---------------- */
function yenidenYukle() {
  if ($("levha").classList.contains("acik")) { setTimeout(yenidenYukle, 3000); return; }
  location.reload();
}
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").then((r) => {
    r.addEventListener("updatefound", () => {
      const y = r.installing;
      y && y.addEventListener("statechange", () => { if (y.state === "installed" && navigator.serviceWorker.controller) yenidenYukle(); });
    });
  }).catch(() => {});
}
