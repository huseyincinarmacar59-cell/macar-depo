/* Deppo — sahibin paneli
   Google hesabıyla girilir (yalnızca Deppo'nun sahibi). Bütün dükkanları görür, şifresiz açar,
   yeni dükkan açar, abonelik süresini uzatır ya da dükkanı kilitler.
   Eski Macar Tarım verisini Deppo'ya KOPYALAR: eski kayıtların hiçbiri silinmez. */
import {
  initializeApp, getAuth, onAuthStateChanged, signOut, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  initializeFirestore, collection, doc, getDoc, getDocs, setDoc, updateDoc, onSnapshot, writeBatch, serverTimestamp, Timestamp
} from "./vendor/firebase.js";

const firebaseConfig = {
  apiKey: "AIzaSyANp6T99lwUHCk49x4M2P5XfJA9us4mJAI",
  authDomain: "macar-stok.firebaseapp.com",
  projectId: "macar-stok",
  storageBucket: "macar-stok.firebasestorage.app",
  messagingSenderId: "103367982301",
  appId: "1:103367982301:web:7dc42a3641fc23407bef34"
};
const PATRON = "huseyincinarmacar59@gmail.com";
const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const db = initializeFirestore(fb, {});

/* ---------------- yardımcılar ---------------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ikon = (ad) => `<svg class="ikon" aria-hidden="true"><use href="#i-${ad}"/></svg>`;
const kodTemiz = (s) => String(s || "").toLocaleLowerCase("tr-TR").replace(/[çğıöşü]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" }[c])).replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "");
const gunYaz = (t) => t ? t.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }) : "";
const tarihOf = (ts) => (ts && ts.toDate ? ts.toDate() : null);
async function ozet(sifre, tuz) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tuz + "|" + sifre));
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const dukkanOzet = (s) => ozet(s, "macar-depo");
const yoneticiOzet = (s) => ozet(s, "macar-depo-yonetici");
let bildirimZaman;
function bildir(m, hata) {
  const b = $("bildirim"); b.textContent = m; b.style.background = hata ? "var(--kirmizi)" : ""; b.style.color = hata ? "#fff" : "";
  b.classList.add("goster"); clearTimeout(bildirimZaman); bildirimZaman = setTimeout(() => b.classList.remove("goster"), 3200);
}
const hataYaz = (e) => String(e && (e.code || e.message) || e).includes("permission") ? "Yetki yok. Google girişini kontrol et." : (e && e.message) || "Olmadı, tekrar dene.";
function pencere({ baslik, metin, alanlar = [], tamam = "Tamam", tehlike = false, iptal = "Vazgeç", kontrol }) {
  return new Promise((coz) => {
    const p = document.createElement("div"); p.className = "perde";
    p.innerHTML = `<div class="pencere" role="dialog" aria-modal="true" aria-label="${esc(baslik)}"><h3>${esc(baslik)}</h3>${metin ? `<p>${metin}</p>` : ""}
      ${alanlar.map((a, i) => `<div class="alan" id="pK${i}"><label for="pA${i}">${esc(a.et)}</label>${a.secenek
        ? `<select id="pA${i}">${a.secenek.map((s) => `<option value="${esc(s[0])}"${s[0] === a.deger ? " selected" : ""}>${esc(s[1])}</option>`).join("")}</select>`
        : `<input id="pA${i}" type="${a.tip || "text"}" value="${esc(a.deger ?? "")}" placeholder="${esc(a.ipucu || "")}" autocomplete="off">`}</div>`).join("")}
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
        const v = alanlar.length ? deger() : true;
        const sorun = kontrol ? kontrol(v) : "";
        if (sorun) { $("pHata").textContent = sorun; return; }
        kapat(v);
      }
    });
    p.addEventListener("keydown", (e) => { if (e.key === "Escape") kapat(null); if (e.key === "Enter" && e.target.tagName === "INPUT") p.querySelector('[data-x="1"]').click(); });
    p.__alan = (i) => $("pA" + i);
    setTimeout(() => (p.querySelector("input,select") || p.querySelector('[data-x="1"]')).focus(), 60);
    if (pencere.acilinca) { pencere.acilinca(p); pencere.acilinca = null; }
  });
}
function ekran(ad) { for (const e of ["eYukleniyor", "eGiris", "ePanel"]) $(e).classList.toggle("gizli", e !== ad); }

/* ---------------- giriş: yalnızca Deppo'nun sahibi ---------------- */
getRedirectResult(auth).catch(() => {});
onAuthStateChanged(auth, (k) => {
  if (k && k.email === PATRON && k.emailVerified) { panelAc(k); return; }
  ekran("eGiris");
  $("gHata").textContent = k && k.email ? `${k.email} bu panele giremez. Deppo sahibinin hesabıyla gir.` : "";
});
$("gGoogle").onclick = async () => {
  const s = new GoogleAuthProvider(); s.setCustomParameters({ prompt: "select_account", login_hint: PATRON });
  $("gHata").textContent = "";
  try { await signInWithPopup(auth, s); }
  catch (e) {
    if (String(e.code).includes("popup")) { try { await signInWithRedirect(auth, s); } catch (x) { $("gHata").textContent = x.message; } }
    else if (!String(e.code).includes("cancelled")) $("gHata").textContent = String(e.code).includes("unauthorized-domain") ? "Bu adres Firebase'de izinli değil." : (e.message || "Olmadı.");
  }
};
$("cikisBtn").onclick = async () => { await signOut(auth); location.reload(); };

/* ---------------- veri ---------------- */
let dukkanlar = [], telefonSay = {}, tasinma = undefined, acik = false;
function panelAc(k) {
  ekran("ePanel");
  $("kimim").textContent = k.email;
  if (acik) return; acik = true;
  onSnapshot(collection(db, "dukkanlar"), (s) => {
    dukkanlar = s.docs.map((d) => ({ kod: d.id, ...d.data() })).sort((a, b) => String(a.ad).localeCompare(String(b.ad), "tr-TR"));
    ciz(); telefonlariSay();
  }, (e) => { $("icerik").innerHTML = `<div class="kart"><div class="bos">Dükkanlar okunamadı: ${esc(hataYaz(e))}</div></div>`; });
  onSnapshot(doc(db, "durum", "tasindi"), (s) => { tasinma = s.exists() ? s.data() : null; ciz(); }, () => { tasinma = null; ciz(); });
}
let sayiliyor = false;
async function telefonlariSay() {
  if (sayiliyor) return; sayiliyor = true;
  for (const d of dukkanlar) {
    try { telefonSay[d.kod] = (await getDocs(collection(db, "dukkanlar", d.kod, "uyeler"))).size; } catch (e) {}
  }
  sayiliyor = false; ciz();
}
function durumOf(d) {
  if (d.aktif === false) return ["kapali", "Kilitli"];
  const b = tarihOf(d.bitis);
  if (!b) return ["acik", "Açık"];
  const kalan = Math.ceil((b - new Date()) / 864e5);
  if (kalan < 0) return ["kapali", "Süresi doldu"];
  if (kalan <= 7) return ["yakin", kalan === 0 ? "Bugün bitiyor" : kalan + " gün kaldı"];
  return ["acik", "Açık"];
}

/* ---------------- çizim ---------------- */
function ciz() {
  if (!acik) return;
  const say = (t) => dukkanlar.filter((d) => durumOf(d)[0] === t).length;
  let h = `<div class="ust"><div><h1>Dükkanlar</h1><p class="ac">Her dükkanın deposunu şifresiz açarsın. Süresi biten dükkanın telefonları kilitlenir.</p></div>
    <div class="sag"><button class="btn ana" id="yeniBtn">${ikon("arti")}Yeni Dükkan</button></div></div>
    <div class="izgara dort">
      <div class="kart ozet"><div class="et">Toplam dükkan</div><div class="deger">${dukkanlar.length}</div></div>
      <div class="kart ozet"><div class="et">Açık</div><div class="deger">${say("acik")}</div></div>
      <div class="kart ozet"><div class="et">7 gün içinde bitecek</div><div class="deger">${say("yakin")}</div></div>
      <div class="kart ozet"><div class="et">Kilitli ya da süresi dolmuş</div><div class="deger${say("kapali") ? " kirmizi" : ""}">${say("kapali")}</div></div>
    </div>`;
  if (tasinma !== undefined && (!tasinma || tasinma.durum !== "bitti")) h += tasimaKarti();
  h += `<div class="kart"><div class="kart-bas"><h2>Bütün dükkanlar</h2></div>`;
  if (!dukkanlar.length) h += `<div class="bos">Henüz dükkan yok. "Yeni Dükkan" ile ilkini aç.</div>`;
  else h += `<div class="tablo-kap"><table><thead><tr><th>Dükkan</th><th>Kod</th><th>Durum</th><th>Bitiş</th><th class="n">Telefon</th><th></th></tr></thead><tbody>
    ${dukkanlar.map((d) => {
      const [s, yazi] = durumOf(d);
      return `<tr><td><b>${esc(d.ad)}</b>${d.yetkili ? `<span class="alt">${esc(d.yetkili)}${d.telefon ? " · " + esc(d.telefon) : ""}</span>` : ""}</td>
        <td class="zayif">${esc(d.kod)}</td><td><span class="durum ${s}">${esc(yazi)}</span></td>
        <td>${d.bitis ? esc(gunYaz(tarihOf(d.bitis))) : `<span class="zayif">Süresiz</span>`}</td>
        <td class="n">${telefonSay[d.kod] ?? ""}</td>
        <td><div class="islemler">
          <a class="btn ana" href="admin.html?dukkan=${encodeURIComponent(d.kod)}" target="_blank" rel="noopener">${ikon("depo")}Depoyu Aç</a>
          <button class="btn" data-sure="${esc(d.kod)}">Süre</button>
          <button class="btn" data-sifre="${esc(d.kod)}">Şifreler</button>
          <button class="btn" data-bilgi="${esc(d.kod)}">Bilgiler</button>
          <button class="btn ${d.aktif === false ? "" : "tehlike"}" data-kilit="${esc(d.kod)}">${d.aktif === false ? "Kilidi Aç" : "Kilitle"}</button>
        </div></td></tr>`;
    }).join("")}</tbody></table></div>`;
  h += `</div>`;
  $("icerik").innerHTML = h;
  $("yeniBtn").onclick = yeniDukkan;
  if ($("tasiBtn")) $("tasiBtn").onclick = tasi;
  const bul = (kod) => dukkanlar.find((d) => d.kod === kod);
  $("icerik").querySelectorAll("[data-sure]").forEach((b) => b.onclick = () => sureUzat(bul(b.dataset.sure)));
  $("icerik").querySelectorAll("[data-sifre]").forEach((b) => b.onclick = () => sifreler(bul(b.dataset.sifre)));
  $("icerik").querySelectorAll("[data-bilgi]").forEach((b) => b.onclick = () => bilgiler(bul(b.dataset.bilgi)));
  $("icerik").querySelectorAll("[data-kilit]").forEach((b) => b.onclick = () => kilit(bul(b.dataset.kilit)));
}

/* ---------------- süre ---------------- */
const SURELER = [["14g", "14 gün deneme"], ["1a", "1 ay"], ["3a", "3 ay"], ["6a", "6 ay"], ["1y", "1 yıl"], ["suresiz", "Süresiz"], ["tarih", "Tarih seç"]];
function sureHesapla(secim, tarih, mevcut) {
  if (secim === "suresiz") return null;
  if (secim === "tarih") { const t = new Date(tarih + "T23:59:00"); return isNaN(t) ? undefined : Timestamp.fromDate(t); }
  // Süre bitmemişse bitişin üstüne, bitmişse bugünden eklenir
  const bas = mevcut && mevcut > new Date() ? new Date(mevcut) : new Date();
  if (secim === "14g") bas.setDate(bas.getDate() + 14);
  else if (secim.endsWith("a")) bas.setMonth(bas.getMonth() + Number(secim.slice(0, -1)));
  else if (secim === "1y") bas.setFullYear(bas.getFullYear() + 1);
  bas.setHours(23, 59, 0, 0);
  return Timestamp.fromDate(bas);
}
function tarihAlaniBagla(secimNo, tarihNo) {
  pencere.acilinca = (p) => {
    const sec = p.__alan(secimNo), kutu = p.querySelector("#pK" + tarihNo);
    const guncelle = () => kutu.classList.toggle("gizli", sec.value !== "tarih");
    sec.addEventListener("change", guncelle); guncelle();
  };
}
async function sureUzat(d) {
  const mevcut = tarihOf(d.bitis);
  tarihAlaniBagla(0, 1);
  const v = await pencere({
    baslik: d.ad + " · Abonelik",
    metin: mevcut ? `Şu anki bitiş: <b>${esc(gunYaz(mevcut))}</b>. Süre bitmemişse ekleme bitiş tarihinin üstüne yapılır.` : "Bu dükkan şu an süresiz.",
    alanlar: [{ et: "Ekle", secenek: SURELER.filter((s) => s[0] !== "14g"), deger: "1a" }, { et: "Bitiş tarihi", tip: "date" }],
    tamam: "Kaydet",
    kontrol: (v) => v[0] === "tarih" && !v[1] ? "Tarihi seç." : ""
  });
  if (!v) return;
  const bitis = sureHesapla(v[0], v[1], mevcut);
  try {
    await updateDoc(doc(db, "dukkanlar", d.kod), { bitis, aktif: true, guncel: serverTimestamp() });
    bildir(bitis ? `${d.ad}: ${gunYaz(bitis.toDate())} tarihine kadar açık.` : `${d.ad}: süresiz açık.`);
  } catch (e) { bildir(hataYaz(e), true); }
}
async function kilit(d) {
  const kilitle = d.aktif !== false;
  const v = await pencere({
    baslik: kilitle ? d.ad + " kilitlensin mi?" : d.ad + " kilidi açılsın mı?",
    metin: kilitle ? "Dükkanın bütün telefonlarında \"Abonelik sona erdi\" yazar, kimse işlem yapamaz. Veriler silinmez." : "Telefonlar kendiliğinden geri açılır.",
    tamam: kilitle ? "Kilitle" : "Kilidi Aç", tehlike: kilitle
  });
  if (!v) return;
  try { await updateDoc(doc(db, "dukkanlar", d.kod), { aktif: !kilitle, guncel: serverTimestamp() }); bildir(kilitle ? "Kilitlendi." : "Kilit açıldı."); }
  catch (e) { bildir(hataYaz(e), true); }
}

/* ---------------- dükkan açma ---------------- */
async function yeniDukkan() {
  pencere.acilinca = (p) => {
    const ad = p.__alan(0), kod = p.__alan(1); let elle = false;
    kod.addEventListener("input", () => { elle = true; });
    ad.addEventListener("input", () => { if (!elle) kod.value = kodTemiz(ad.value).slice(0, 20); });
    const sec = p.__alan(6), kutu = p.querySelector("#pK7");
    const g = () => kutu.classList.toggle("gizli", sec.value !== "tarih"); sec.addEventListener("change", g); g();
  };
  const v = await pencere({
    baslik: "Yeni Dükkan",
    metin: "Dükkan kodunu ve dükkan şifresini dükkana verirsin; çalışanlar telefondan bunlarla girer. Yönetici şifresi dükkan sahibinin paneli içindir.",
    alanlar: [
      { et: "Dükkan adı", gerekli: true, ipucu: "ör. Yılmaz Tarım" },
      { et: "Dükkan kodu (küçük harf, boşluksuz)", gerekli: true, ipucu: "ör. yilmaz" },
      { et: "Yetkili kişi", ipucu: "ör. Ahmet Yılmaz" },
      { et: "Telefon", tip: "tel", ipucu: "05xx xxx xx xx" },
      { et: "Dükkan şifresi (en az 6 karakter)", gerekli: true },
      { et: "Yönetici şifresi (en az 8 karakter)", gerekli: true },
      { et: "İlk süre", secenek: SURELER, deger: "14g" },
      { et: "Bitiş tarihi", tip: "date" }
    ],
    tamam: "Dükkanı Aç",
    kontrol: (v) => {
      const k = kodTemiz(v[1]);
      if (k.length < 3 || k.length > 20) return "Dükkan kodu 3 ile 20 karakter arası olmalı.";
      if (dukkanlar.some((d) => d.kod === k)) return "Bu kod başka bir dükkanda var.";
      if (v[4].length < 6) return "Dükkan şifresi en az 6 karakter olmalı.";
      if (v[5].length < 8) return "Yönetici şifresi en az 8 karakter olmalı.";
      if (v[4] === v[5]) return "Dükkan şifresi ile yönetici şifresi farklı olsun.";
      if (v[6] === "tarih" && !v[7]) return "Bitiş tarihini seç.";
      return "";
    }
  });
  if (!v) return;
  const kod = kodTemiz(v[1]);
  try {
    if ((await getDoc(doc(db, "dukkanlar", kod))).exists()) return bildir("Bu kod başka bir dükkanda var.", true);
    await setDoc(doc(db, "dukkanlar", kod), {
      ad: v[0].trim(), yetkili: v[2].trim(), telefon: v[3].trim(), aktif: true,
      bitis: sureHesapla(v[6], v[7], null), zaman: serverTimestamp()
    });
    await setDoc(doc(db, "dukkanlar", kod, "gizli", "giris"), { ozet: await dukkanOzet(v[4]) });
    await setDoc(doc(db, "dukkanlar", kod, "gizli", "admin"), { ozet: await yoneticiOzet(v[5]) });
    await pencere({
      baslik: "Dükkan açıldı",
      metin: `Bunları dükkana ver:<br><br>Uygulama: <b>huseyincinarmacar59-cell.github.io/macar-depo</b><br>Dükkan kodu: <b>${esc(kod)}</b><br>Dükkan şifresi: <b>${esc(v[4])}</b><br><br>Yönetim paneli: <b>…/macar-depo/admin.html</b><br>Yönetici şifresi: <b>${esc(v[5])}</b><br><br>Şifreleri bu pencereden sonra göremezsin, sadece yenisini koyabilirsin.`,
      tamam: "Tamam", iptal: ""
    });
  } catch (e) { bildir(hataYaz(e), true); }
}
async function sifreler(d) {
  const v = await pencere({
    baslik: d.ad + " · Şifreler",
    metin: "Değiştirmek istediğini yaz, boş bıraktığın aynı kalır. Telefonlarda girişli olanlar çıkmaz.",
    alanlar: [{ et: "Yeni dükkan şifresi (en az 6)" }, { et: "Yeni yönetici şifresi (en az 8)" }],
    tamam: "Kaydet",
    kontrol: (v) => {
      if (!v[0] && !v[1]) return "En az birini yaz.";
      if (v[0] && v[0].length < 6) return "Dükkan şifresi en az 6 karakter olmalı.";
      if (v[1] && v[1].length < 8) return "Yönetici şifresi en az 8 karakter olmalı.";
      return "";
    }
  });
  if (!v) return;
  try {
    if (v[0]) await setDoc(doc(db, "dukkanlar", d.kod, "gizli", "giris"), { ozet: await dukkanOzet(v[0]) });
    if (v[1]) await setDoc(doc(db, "dukkanlar", d.kod, "gizli", "admin"), { ozet: await yoneticiOzet(v[1]) });
    bildir("Şifreler kaydedildi.");
  } catch (e) { bildir(hataYaz(e), true); }
}
async function bilgiler(d) {
  const v = await pencere({
    baslik: d.ad + " · Bilgiler",
    metin: `Dükkan kodu değişmez: <b>${esc(d.kod)}</b>`,
    alanlar: [{ et: "Dükkan adı", deger: d.ad, gerekli: true }, { et: "Yetkili kişi", deger: d.yetkili || "" }, { et: "Telefon", tip: "tel", deger: d.telefon || "" }],
    tamam: "Kaydet"
  });
  if (!v) return;
  try { await updateDoc(doc(db, "dukkanlar", d.kod), { ad: v[0].trim(), yetkili: v[1].trim(), telefon: v[2].trim(), guncel: serverTimestamp() }); bildir("Kaydedildi."); }
  catch (e) { bildir(hataYaz(e), true); }
}

/* ---------------- Macar Tarım verisini Deppo'ya taşıma ----------------
   Kopyalar, silmez. Eski kayıtlar kökte olduğu gibi kalır; taşıma başlayınca
   yalnızca yazmaya kapanır (kurallar). Aynı numaralarla kopyalandığı için tekrar
   çalıştırmak bir şeyi çoğaltmaz. */
let kokSay = null;
function tasimaKarti() {
  if (!kokSay) { kokSayilariAl(); }
  const yarim = tasinma && tasinma.durum === "basladi";
  const s = kokSay;
  return `<div class="kart tasima" style="margin-top:18px"><div class="kart-bas"><h2>Macar Tarım verisini Deppo'ya taşı</h2><div class="sag"><span class="etiket">${yarim ? "Yarıda kaldı" : "Bir kerelik"}</span></div></div>
    <div class="govde">
      <p>${yarim ? "Taşıma yarıda kalmış. Tekrar başlat; aynı kayıtlar üstüne yazılır, hiçbir şey çoğalmaz ya da silinmez." : "Macar Tarım'ın şimdiki deposu eski düzende duruyor. Taşıyınca kendi kodlu bir dükkan olur. Hiçbir kayıt silinmez: eski veri olduğu yerde, sadece okunur halde kalır."}</p>
      <p>${s ? `Taşınacak: <b>${s.depolar}</b> depo, <b>${s.ilaclar}</b> ilaç, <b>${s.hareketler}</b> hareket, <b>${s.uyeler}</b> telefon, <b>${s.yoneticiler}</b> yönetici girişi.` : "Kayıtlar sayılıyor…"}</p>
      <p>Telefonlar kendiliğinden yeni düzene geçer, kimsenin yeniden şifre girmesi gerekmez. Dükkanda işlem yapılmayan bir zamanda başlat; taşıma bir iki dakika sürer.</p>
      <div class="ilerleme gizli" id="tasiIlerleme"><i id="tasiCubuk"></i></div>
      <p id="tasiDurum" class="gizli"></p>
      <div><button class="btn ana" id="tasiBtn"${s ? "" : " disabled"}>${yarim ? "Taşımayı Tekrar Başlat" : "Taşımayı Başlat"}</button></div>
    </div></div>`;
}
async function kokSayilariAl() {
  kokSay = null;
  try {
    const say = {};
    for (const c of ["depolar", "ilaclar", "hareketler", "uyeler", "yoneticiler"]) say[c] = (await getDocs(collection(db, c))).size;
    kokSay = say; ciz();
  } catch (e) { bildir("Eski kayıtlar okunamadı: " + hataYaz(e), true); }
}
async function tasi() {
  const varsayilanKod = "macar";
  const mevcutHedef = tasinma && tasinma.hedef;
  let girisVar = false, adminVar = false;
  try { girisVar = (await getDoc(doc(db, "gizli", "giris"))).exists(); adminVar = (await getDoc(doc(db, "gizli", "admin"))).exists(); }
  catch (e) { return bildir(hataYaz(e), true); }
  const alanlar = [
    { et: "Dükkan adı", deger: "Macar Tarım", gerekli: true },
    { et: "Dükkan kodu", deger: mevcutHedef || varsayilanKod, gerekli: true }
  ];
  if (!girisVar) alanlar.push({ et: "Dükkan şifresi (eski düzende yok, yenisini koy)", gerekli: true });
  if (!adminVar) alanlar.push({ et: "Yönetici şifresi (en az 8)", gerekli: true });
  const v = await pencere({
    baslik: "Taşımayı başlat",
    metin: "Çalışanlar telefonlarda aynı dükkan şifresiyle devam eder. Dükkanın süresi olmaz, istersen sonra koyarsın.",
    alanlar, tamam: "Taşı",
    kontrol: (v) => {
      const k = kodTemiz(v[1]);
      if (k.length < 3 || k.length > 20) return "Dükkan kodu 3 ile 20 karakter arası olmalı.";
      if (dukkanlar.some((d) => d.kod === k) && k !== mevcutHedef) return "Bu kod başka bir dükkanda var.";
      let i = 2;
      if (!girisVar && v[i++].length < 6) return "Dükkan şifresi en az 6 karakter olmalı.";
      if (!adminVar && v[i].length < 8) return "Yönetici şifresi en az 8 karakter olmalı.";
      return "";
    }
  });
  if (!v) return;
  const kod = kodTemiz(v[1]), ad = v[0].trim();
  let i = 2; const yeniGiris = !girisVar ? v[i++] : null, yeniAdmin = !adminVar ? v[i] : null;
  const btn = $("tasiBtn"); btn.disabled = true;
  $("tasiIlerleme").classList.remove("gizli"); $("tasiDurum").classList.remove("gizli");
  const durum = (m, oran) => { if ($("tasiDurum")) $("tasiDurum").textContent = m; if (oran != null && $("tasiCubuk")) $("tasiCubuk").style.width = Math.round(oran * 100) + "%"; };
  try {
    // 1) Eski düzeni yazmaya kapat (silme yok)
    durum("Eski depo yazmaya kapatılıyor…", 0.02);
    await setDoc(doc(db, "durum", "tasindi"), { durum: "basladi", hedef: kod, zaman: serverTimestamp() });
    await new Promise((r) => setTimeout(r, 1500));
    // 2) Eski kayıtları oku
    durum("Eski kayıtlar okunuyor…", 0.06);
    const oku = async (c) => (await getDocs(collection(db, c))).docs;
    const kaynak = {};
    for (const c of ["depolar", "ilaclar", "hareketler", "uyeler", "yoneticiler"]) kaynak[c] = await oku(c);
    const gGiris = await getDoc(doc(db, "gizli", "giris")), gAdmin = await getDoc(doc(db, "gizli", "admin"));
    // 3) Dükkanı oluştur
    durum("Dükkan oluşturuluyor…", 0.1);
    const eski = await getDoc(doc(db, "dukkanlar", kod));
    await setDoc(doc(db, "dukkanlar", kod), {
      ad, aktif: true, bitis: eski.exists() ? (eski.data().bitis ?? null) : null,
      tasindi: true, zaman: eski.exists() && eski.data().zaman ? eski.data().zaman : serverTimestamp()
    }, { merge: true });
    await setDoc(doc(db, "dukkanlar", kod, "gizli", "giris"), { ozet: gGiris.exists() ? gGiris.data().ozet : await dukkanOzet(yeniGiris) });
    await setDoc(doc(db, "dukkanlar", kod, "gizli", "admin"), { ozet: gAdmin.exists() ? gAdmin.data().ozet : await yoneticiOzet(yeniAdmin) });
    // 4) Kayıtları aynı numaralarla kopyala
    const isler = [];
    for (const c of ["depolar", "ilaclar", "hareketler", "uyeler", "yoneticiler"]) for (const d of kaynak[c]) isler.push([doc(db, "dukkanlar", kod, c, d.id), d.data()]);
    const kimler = new Set([...kaynak.uyeler, ...kaynak.yoneticiler].map((d) => d.id));
    for (const uid of kimler) isler.push([doc(db, "kullanicilar", uid), { dukkan: kod, zaman: serverTimestamp() }]);
    for (let n = 0; n < isler.length; n += 400) {
      const b = writeBatch(db);
      for (const [ref, veri] of isler.slice(n, n + 400)) b.set(ref, veri);
      await b.commit();
      durum(`Kopyalanıyor: ${Math.min(n + 400, isler.length)} / ${isler.length}`, 0.12 + 0.78 * Math.min(1, (n + 400) / isler.length));
    }
    // 5) Say ve karşılaştır
    durum("Kontrol ediliyor…", 0.94);
    const fark = [];
    for (const c of ["depolar", "ilaclar", "hareketler", "uyeler", "yoneticiler"]) {
      const yeni = (await getDocs(collection(db, "dukkanlar", kod, c))).size;
      if (yeni < kaynak[c].length) fark.push(`${c}: ${kaynak[c].length} yerine ${yeni}`);
    }
    if (fark.length) throw new Error("Sayılar tutmadı (" + fark.join(", ") + "). Tekrar başlat.");
    // 6) Bitti: telefonlar kendiliğinden yeni düzene geçer
    const sayilar = Object.fromEntries(Object.entries(kaynak).map(([c, l]) => [c, l.length]));
    await setDoc(doc(db, "durum", "tasindi"), { durum: "bitti", hedef: kod, sayilar, zaman: serverTimestamp() });
    durum("Taşındı. Eski kayıtlar silinmedi, olduğu yerde duruyor.", 1);
    bildir(`${ad} Deppo'ya taşındı: ${sayilar.ilaclar} ilaç, ${sayilar.hareketler} hareket.`);
  } catch (e) {
    durum("Olmadı: " + hataYaz(e) + " Eski veri yerinde, tekrar başlatabilirsin.", null);
    bildir(hataYaz(e), true); if ($("tasiBtn")) $("tasiBtn").disabled = false;
  }
}
