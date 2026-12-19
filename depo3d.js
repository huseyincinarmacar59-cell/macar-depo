/* Macar Depo — 3D depo görünümü (zevk için)
   Her kategori bir raf sırası, her ilaç bir koli. Azalan ilaç kırmızı, stoğu biten koli sönük.
   Raf ve koli modelleri: Kenney Furniture Kit (CC0). */
import * as THREE from "./vendor/three.js";
import { GLTFLoader, OrbitControls } from "./vendor/three.js";

// Raf modelinin ölçüleri (model biriminde): genişlik 0.4, derinlik 0.25, rafların üst yüzleri:
const RAF_KATLAR = [0.13, 0.37, 0.61, 0.85];
const RAF_SX = 2.5, RAF_SZ = 1.4;            // rafı genişlet: kat başına 5 koli sığsın
const RAF_GEN = 0.4 * RAF_SX, RAF_DER = 0.25 * RAF_SZ;
const KOLI_YUK = 0.19, KOLI_OLCEK = KOLI_YUK / 0.281, KOLI_GEN = 0.2125 * KOLI_OLCEK;
const KAT_BASI = 5, RAF_BASI = KAT_BASI * RAF_KATLAR.length;
const SIRA_ARA = 1.5, RAF_ARA = 0.06;

// Renkler temadan gelir (index.html'deki --uc-* değişkenleri); arka plan sayfanın kendi geçişli rengi
let KOYU = !!window.mdKoyu;
function renkler(k) {
  const s = getComputedStyle(document.documentElement), v = (a, y) => (s.getPropertyValue(a) || "").trim() || y;
  return {
    zemin: v("--uc-zemin", k ? "#2c2c2e" : "#ffffff"), zeminOp: parseFloat(v("--uc-zemin-op", ".5")),
    raf: v("--uc-raf", k ? "#48484a" : "#8e8e93"), koli: v("--uc-koli", k ? "#d1d1d6" : "#ffffff"),
    az: k ? 0xff4245 : 0xff383c, bos: k ? 0x3a3a3c : 0xc7c7cc,
    etiketZemin: v("--uc-etiket", k ? "rgba(44,44,46,.92)" : "rgba(255,255,255,.94)"), yazi: v("--uc-yazi", k ? "#ffffff" : "#000000")
  };
}
let RENK = renkler(KOYU);

export async function kur(kap, { ilacSec, rafSec }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  kap.appendChild(renderer.domElement);

  const sahne = new THREE.Scene();
  const kamera = new THREE.PerspectiveCamera(42, 1, 0.05, 60);
  kamera.position.set(3.2, 3.2, 4.4);

  sahne.add(new THREE.HemisphereLight(0xffffff, KOYU ? 0x1a1a1c : 0xb0b0b8, KOYU ? 1.1 : 1.5));
  const gunes = new THREE.DirectionalLight(0xffffff, 1.6);
  gunes.position.set(4, 7, 5); gunes.castShadow = true;
  gunes.shadow.mapSize.set(1024, 1024);
  Object.assign(gunes.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 25 });
  sahne.add(gunes);

  // zemin: rafların altında yuvarlak köşeli yumuşak bir taban, gölgeler üstüne düşer
  function tabanGeo(w, d) {
    const r = Math.min(0.6, w / 4, d / 4), sh = new THREE.Shape(), x = -w / 2, y = -d / 2;
    sh.moveTo(x + r, y); sh.lineTo(x + w - r, y); sh.quadraticCurveTo(x + w, y, x + w, y + r); sh.lineTo(x + w, y + d - r);
    sh.quadraticCurveTo(x + w, y + d, x + w - r, y + d); sh.lineTo(x + r, y + d); sh.quadraticCurveTo(x, y + d, x, y + d - r);
    sh.lineTo(x, y + r); sh.quadraticCurveTo(x, y, x + r, y);
    return new THREE.ShapeGeometry(sh, 6);
  }
  const zemin = new THREE.Mesh(tabanGeo(4, 3), new THREE.MeshBasicMaterial({ color: RENK.zemin, transparent: true, opacity: RENK.zeminOp }));
  zemin.rotation.x = -Math.PI / 2; zemin.receiveShadow = false; sahne.add(zemin);
  const golge = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.16 }));
  golge.rotation.x = -Math.PI / 2; golge.position.y = 0.004; golge.receiveShadow = true; sahne.add(golge);

  const kontrol = new OrbitControls(kamera, renderer.domElement);
  kontrol.enableDamping = true; kontrol.dampingFactor = 0.08;
  kontrol.maxPolarAngle = Math.PI * 0.47; kontrol.minDistance = 1; kontrol.maxDistance = 16;
  kontrol.screenSpacePanning = true;

  // modeller
  const yukleyici = new GLTFLoader();
  const yukle = (y) => new Promise((coz, red) => yukleyici.load(y, (g) => coz(g.scene), undefined, red));
  const [rafModel, koliModel] = await Promise.all([yukle("modeller/raf.glb"), yukle("modeller/koli.glb")]);
  const rafMat = new THREE.MeshStandardMaterial({ color: RENK.raf, roughness: 0.8, metalness: 0.1 });
  rafModel.traverse((o) => { if (o.isMesh) { o.material = rafMat; o.castShadow = true; o.receiveShadow = true; } });
  rafModel.scale.set(1, 1, 1);
  // modelin kendi düğüm ölçeğini (2.9) sıfırla: model birimiyle çalışacağız
  rafModel.traverse((o) => { if (o !== rafModel && o.scale) o.scale.set(1, 1, 1); });
  koliModel.traverse((o) => { if (o !== koliModel && o.scale) o.scale.set(1, 1, 1); });

  const koliMat = {
    normal: new THREE.MeshStandardMaterial({ color: RENK.koli, roughness: 0.75 }),
    az: new THREE.MeshStandardMaterial({ color: RENK.az, roughness: 0.6, emissive: KOYU ? 0x3a0a08 : 0x000000 }),
    bos: new THREE.MeshStandardMaterial({ color: RENK.bos, roughness: 0.9, transparent: true, opacity: 0.55 })
  };
  const bantMat = { normal: new THREE.MeshStandardMaterial({ color: KOYU ? 0xaeaeb2 : 0xc7c7cc }), az: new THREE.MeshStandardMaterial({ color: 0xb3261e }), bos: new THREE.MeshStandardMaterial({ color: RENK.bos, transparent: true, opacity: 0.55 }) };
  function koliYap(tur) {
    const k = koliModel.clone(true);
    let n = 0;
    k.traverse((o) => { if (o.isMesh) { o.material = n++ === 0 ? koliMat[tur] : bantMat[tur]; o.castShadow = true; } });
    k.scale.setScalar(KOLI_OLCEK);
    return k;
  }

  function etiketYap(yazi) {
    const c = document.createElement("canvas"), x = c.getContext("2d");
    const f = 64; x.font = `600 ${f}px -apple-system, system-ui, "Segoe UI", Roboto, sans-serif`;
    const w = Math.ceil(x.measureText(yazi).width) + 60; c.width = w; c.height = f + 40;
    x.font = `600 ${f}px -apple-system, system-ui, "Segoe UI", Roboto, sans-serif`;
    x.fillStyle = RENK.etiketZemin; const r = 22;
    x.beginPath(); x.roundRect ? x.roundRect(0, 0, w, c.height, r) : x.rect(0, 0, w, c.height); x.fill();
    x.fillStyle = RENK.yazi; x.textBaseline = "middle"; x.fillText(yazi, 30, c.height / 2 + 2);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
    const yuk = 0.16; s.scale.set(yuk * w / c.height, yuk, 1); s.renderOrder = 10;
    return s;
  }

  const depo = new THREE.Group(); sahne.add(depo);
  const hemi = sahne.children.find((o) => o.isHemisphereLight);
  // Tema değişince: zemin, raf, koli ve etiket renkleri yeniden
  function tema(koyu) {
    KOYU = koyu; RENK = renkler(koyu);
    zemin.material.color.set(RENK.zemin); zemin.material.opacity = RENK.zeminOp;
    if (hemi) { hemi.groundColor.set(koyu ? 0x1a1a1c : 0xb0b0b8); hemi.intensity = koyu ? 1.1 : 1.5; }
    rafMat.color.set(RENK.raf); koliMat.normal.color.set(RENK.koli); koliMat.az.color.set(RENK.az); koliMat.az.emissive.set(koyu ? 0x3a0a08 : 0x000000); koliMat.bos.color.set(RENK.bos);
    bantMat.normal.color.set(koyu ? 0xaeaeb2 : 0xc7c7cc);
    if (sonVeri) { sonImza = ""; const c = ilkCerceve; guncelle(sonVeri[0], sonVeri[1]); ilkCerceve = c; }
  }
  let sonVeri = null;
  const koliler = [], raflar = [];   // tıklama için
  let sonImza = "";

  let sonDepo = null, sonSiraSay = -1;
  function guncelle(siralar, depoId) {
    sonVeri = [siralar, depoId];
    const imza = JSON.stringify(siralar) + depoId;
    if (imza === sonImza) return; sonImza = imza;
    if (depoId !== sonDepo || siralar.length !== sonSiraSay) { sonDepo = depoId; sonSiraSay = siralar.length; ilkCerceve = true; }
    depo.traverse((o) => { if (o.isSprite) { o.material.map.dispose(); o.material.dispose(); } });
    depo.clear(); koliler.length = 0; raflar.length = 0;
    // Kategoriler yan yana ikişerli dizilir, sıralar arkaya doğru gider; kamera önden ve yukarıdan bakar.
    const SUTUN = siralar.length > 2 ? 2 : Math.max(1, siralar.length), GRUP_ARA = 0.5, SIRA_DERIN = 1.7;
    const gruplar = siralar.map((s) => {
      const rafSay = Math.max(1, Math.ceil(s.ilaclar.length / RAF_BASI));
      return { s, rafSay, gen: rafSay * (RAF_GEN + RAF_ARA) - RAF_ARA };
    });
    const satirlar = [];
    for (let n = 0; n < gruplar.length; n += SUTUN) satirlar.push(gruplar.slice(n, n + SUTUN));
    satirlar.forEach((satir, si) => {
      const z = -si * SIRA_DERIN;
      const toplam = satir.reduce((a, g) => a + g.gen, 0) + GRUP_ARA * (satir.length - 1);
      let x = -toplam / 2;
      satir.forEach((g) => {
        for (let r = 0; r < g.rafSay; r++) {
          const raf = rafModel.clone(true);
          raf.scale.set(RAF_SX, 1, RAF_SZ);
          raf.position.set(x + r * (RAF_GEN + RAF_ARA) + RAF_GEN / 2, 0, z);
          raf.traverse((o) => { if (o.isMesh) o.userData.raf = g.s.ad; });
          depo.add(raf); raflar.push(raf);
        }
        const et = etiketYap(g.s.ad + "  " + g.s.ilaclar.length);
        et.position.set(x + g.gen / 2, 1.24, z); et.userData.raf = g.s.ad; depo.add(et); raflar.push(et);
        g.s.ilaclar.forEach((il, n) => {
          const r = Math.floor(n / RAF_BASI), yer = n % RAF_BASI;
          const kat = RAF_KATLAR.length - 1 - Math.floor(yer / KAT_BASI), sutun = yer % KAT_BASI;   // üst kattan başla, göz hizası
          const rafX = x + r * (RAF_GEN + RAF_ARA);
          const adim = (RAF_GEN * 0.9) / KAT_BASI;
          const k = koliYap(il.stok <= 0 ? "bos" : il.az ? "az" : "normal");
          k.position.set(rafX + RAF_GEN * 0.05 + adim * (sutun + 0.5), RAF_KATLAR[kat] + 0.001, z);
          k.rotation.y = ((n * 37) % 9 - 4) * 0.025;
          k.userData = { id: il.id, ad: il.ad, stok: il.stok };
          k.traverse((o) => { if (o.isMesh) o.userData.koli = k; });
          depo.add(k); koliler.push(k);
        });
        x += g.gen + GRUP_ARA;
      });
    });
    if (!siralar.length && depoId) {
      const et = etiketYap("Depo boş: sol üstteki artı ile ilaç gir");
      et.position.set(0, 0.6, 0); depo.add(et);
    }
    cerceve();
  }

  let ilkCerceve = true;
  function cerceve() {
    const kutu = new THREE.Box3().setFromObject(depo);
    if (kutu.isEmpty()) return;
    const merkez = kutu.getCenter(new THREE.Vector3()), boy = kutu.getSize(new THREE.Vector3());
    gunes.position.set(merkez.x + 4, 7, merkez.z + 5); gunes.target.position.copy(merkez); gunes.target.updateMatrixWorld();
    Object.assign(gunes.shadow.camera, { left: -boy.x, right: boy.x, top: boy.z + 3, bottom: -boy.z - 3 }); gunes.shadow.camera.updateProjectionMatrix();
    zemin.geometry.dispose(); zemin.geometry = tabanGeo(boy.x + 0.9, boy.z + 0.9); zemin.position.set(merkez.x, 0.001, merkez.z);
    if (!ilkCerceve) return; ilkCerceve = false;
    // raflar ekranın üst çubukları ile alt çubuk arasına tam sığsın: uzaklığı ikiye bölerek bul
    const koseler = [];
    for (const x of [kutu.min.x - 0.2, kutu.max.x + 0.2]) for (const y of [0, kutu.max.y + 0.1]) for (const z of [kutu.min.z - 0.2, kutu.max.z + 0.2]) koseler.push(new THREE.Vector3(x, y, z));
    kontrol.target.set(merkez.x, 0.45, merkez.z);
    const yon = new THREE.Vector3(0.16, 0.72, 1).normalize();
    const sigar = (r) => {
      kamera.position.copy(kontrol.target).addScaledVector(yon, r); kamera.lookAt(kontrol.target); kamera.updateMatrixWorld();
      return koseler.every((k) => { const p = k.clone().project(kamera); return Math.abs(p.x) < 0.9 && p.y < 0.5 && p.y > -0.62; });
    };
    let a = 0.5, b = 40;
    for (let i = 0; i < 28; i++) { const m = (a + b) / 2; if (sigar(m)) b = m; else a = m; }
    kamera.position.copy(kontrol.target).addScaledVector(yon, b);
    kontrol.maxDistance = Math.max(16, b * 2);
    kontrol.update();
  }

  // dokunma: sürüklemeden kısa dokunuş = koli seç
  const ray = new THREE.Raycaster(), fare = new THREE.Vector2();
  let basla = null;
  renderer.domElement.addEventListener("pointerdown", (e) => { basla = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!basla) return;
    const d = Math.hypot(e.clientX - basla.x, e.clientY - basla.y), sure = performance.now() - basla.t; basla = null;
    if (d > 8 || sure > 500) return;
    const r = renderer.domElement.getBoundingClientRect();
    fare.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(fare, kamera);
    const vur = ray.intersectObjects([...koliler, ...raflar], true)[0];
    if (vur && vur.object.userData.koli) {
      const k = vur.object.userData.koli;
      vurgula(k);
      ilacSec(k.userData.id);
    } else if (vur && vur.object.userData.raf) rafSec(vur.object.userData.raf);
  });
  let vurguZaman = 0, vurgulu = null;
  function vurgula(k) { vurgulu = k; vurguZaman = performance.now(); }

  function boyutla() {
    const w = kap.clientWidth || window.innerWidth, h = kap.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false); kamera.aspect = w / h; kamera.updateProjectionMatrix();
  }
  window.addEventListener("resize", boyutla);
  

  let calisiyor = false;
  function dongu() {
    if (!calisiyor) return;
    requestAnimationFrame(dongu);
    kontrol.update();
    if (vurgulu) {
      const t = (performance.now() - vurguZaman) / 400;
      const s = KOLI_OLCEK * (1 + 0.18 * Math.sin(Math.min(t, 1) * Math.PI));
      vurgulu.scale.setScalar(s);
      if (t >= 1) { vurgulu.scale.setScalar(KOLI_OLCEK); vurgulu = null; }
    }
    renderer.render(sahne, kamera);
  }

  return {
    guncelle, tema,
    baslat() { if (calisiyor) return; calisiyor = true; boyutla(); dongu(); },
    durdur() { calisiyor = false; }
  };
}
