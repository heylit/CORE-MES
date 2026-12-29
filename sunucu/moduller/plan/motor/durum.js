// @ts-check
/* ---------- Planın tam girdisi: çerçevenin st ayarları tek yerde (66 a, Y1b) ----------
   Planlama sayfasının stOf'u ve sunucu (plan-girdisi.ts) aynı st'yi bu dosyadaki stTamKur ile kurar: gecikme bedeli ve ağırlıklar,
   plan TL ayarları, malzeme terminleri, plan dengesi, olay uyumu, 1650 kararları, erken sevk, yıllık hedef, montaj, ayar önde ve
   sayfanın şimdisi. Kurallar çerçevenin parçalarından taşındı (zr, zu, zv, zw, zy, zz-karar-1650, zz3, zz9, zz12, zz15, zz31); sayfanın
   ekranları aynı işlevleri çağırır. Çalışmayı (S) parametre alır; varsayılan parametre çerçevede açık çalışmadır (cerceveS), sunucuda
   çağıran verir. */
function cerceveS() { return typeof S !== 'undefined' && S ? S : null; }
const cerceveD = () => { const s = cerceveS(); return s ? s.D : null; };

/* ---- gecikmenin bedeli (zr-agirlik) ----
   815 (699/3 a): plana yalnız emrin önceliği girer. Kip her zaman 'oncelik'tir (kayıttaki eski 'bedel' de): sıra ve ağırlık siparişin
   önceliğinden (girdi.js oncSinifi), tutar, ceza, müşteri sınıfı ve elle çarpan sıraya girmez; bedel hesabı yalnız gösterimdedir. */
const AG0 = { kip: 'oncelik', taban: 10, fin: 0.13, tavan: CEZA_TAVANI_VARSAYILAN, kar: 0.3, sinif: { A: 1.5, B: 1, C: 0.7 }, bil: { ceza: 1, fin: 1, kar: 1, sinif: 1, elle: 1 }, esik: { y: 1.5, d: 0.6 } };
const ELLE_ONC = { 1: 2, 2: 1, 3: 0.5 };
const AG_MUSTERI0 = [
  { id: 'MU-1', ad: 'Müşteri 1', sinif: 'A', cezaOran: 0.3, cezaTavan: 10 },
  { id: 'MU-2', ad: 'Müşteri 2', sinif: 'B', cezaOran: 0.2, cezaTavan: 10 },
  { id: 'MU-3', ad: 'Müşteri 3', sinif: 'B', cezaOran: null, cezaTavan: null },
  { id: 'MU-4', ad: 'Müşteri 4', sinif: 'C', cezaOran: 0.1, cezaTavan: 5 },
];
/* 72 a: uydurma müşteri ve sınıf yalnız TMI dışındaki denemede atanır (çerçeve açar). TMI'de ve sunucuda atanmaz, önceki kayıttan kalan
   uydurma müşteriler (kimliği ve adı AG_MUSTERI0'daki gibi) silinir, onlara bağlı siparişin müşterisi boşalır: ceza ve sınıf bilinmez,
   bedel tabandan gelir. Müşterinin sahibi müşteri-tedarikçi modülüdür. */
var AG_UYDURMA = false;
function agUydurmaTemizle(D) {
  const uy = new Set(AG_MUSTERI0.filter(u => (D.musteriler || []).some(m => m.id === u.id && m.ad === u.ad)).map(u => u.id));
  D.musteriler = (D.musteriler || []).filter(m => !uy.has(m.id));
  if (uy.size) for (const s of D.siparisler || []) if (uy.has(s.musteri)) delete s.musteri;
}
function agHazirla(D) {
  if (!D) return;
  if (AG_UYDURMA && !D.musteriler) {
    D.musteriler = clone(AG_MUSTERI0);
    D.siparisler.forEach((s, i) => { if (s.musteri === undefined) s.musteri = AG_MUSTERI0[i % AG_MUSTERI0.length].id; });
  }
  if (!AG_UYDURMA) agUydurmaTemizle(D);
  /* öncelik artık ağırlıktan çıkar; eski elle sınıf bir kez elle çarpana taşınır, karşılaştırma için onc0 saklanır.
     onc0 taşıyan sipariş taşınmıştır: önceliği artık bedelden hesaplanan sınıftır, ikinci kez elle çarpana çevrilirse ağırlığı kayar */
  if (!D.agGoc) {
    for (const s of D.siparisler) { if (s.onc0 != null) continue; s.onc0 = s.oncelik; if (s.elle == null && s.oncelik !== 2 && ELLE_ONC[s.oncelik]) { s.elle = ELLE_ONC[s.oncelik]; s.elleGerekce = 'eski öncelik sınıfından'; s.elleKim = 'geçiş'; } delete s.elleOnc; }
    D.agGoc = 1;
  }
  agOncYaz(D);
}
function agAyar(D = cerceveD()) { const a = (D && D.planAgirlik) || {}; return { ...AG0, ...a, kip: AG0.kip, sinif: { ...AG0.sinif, ...(a.sinif || {}) }, bil: { ...AG0.bil, ...(a.bil || {}) }, esik: { ...AG0.esik, ...(a.esik || {}) } }; }
function agElle(s) { return s.elle != null ? +s.elle : 1; }
/* katkı payı = tutar − malzeme − işleme − ayar − fason, siparişin bütün adımlarıyla (1379 a). Kalan adımın işleme ve ayarı son plandaki
   tezgâh seçimiyle, saat ücretinden hesaplanır (operatör payı yok sayılır); biten adım plana girmez, maliyeti engine.js
   bitenAdimMaliyeti'nden. Fiyatı bilinmeyen bir kalem varsa katkı bilinmez. Motor dosyasındaki kâr hesabının aynısı, veriden okunur.
   S0: çalışma (son planı ve biten adımları oradan) */
function agKatki(s, D = cerceveD(), S0 = cerceveS()) {
  if (s.gelir == null || !S0 || !S0.plan) return null;
  let t = 0; const A = D.ayarlar || {};
  for (const r of (s.malzeme || [])) { const m = (D.malzemeler || []).find(x => x.kod === r.kod); if (!m || m.birimFiyat == null) return null; t += m.birimFiyat * r.miktar * s.adet; }
  const b = bitenAdimMaliyeti(D, S0.bitti, s); if (b.miss.length) return null; t += b.mc + b.sc + b.fc;
  const ops = Object.values(S0.plan.ops).filter(r => r.job === s.id); if (!ops.length) return null;
  for (const r of ops) {
    /* 4362: dış kontrol gün beklemesidir, satın alınmaz: katkıya kalem olmaz (teklif.js gibi) */
    if (r.fas) { const f = (D.fasoncular || []).find(x => '@' + x.id === r.m); if (r.m === '@' + FASON_DIS_KONTROL || r.m === '@' + FASON_BEKLEME || satinAlinmazHatMi(f)) continue;
      if (!f || f.fiyat == null) return null; t += f.fiyat * s.adet; continue; }
    const m = D.tezgahlar.find(x => x.id === r.m); if (!m || m.ucret == null) return null;
    t += r.run * m.ucret + r.su * (m.ucret + (+A.ayarciUcret || 0));
  }
  return +s.gelir - t;
}
/* saf hesap: siparişin bir saat gecikmesinin bedeli ve bileşenleri. Bölünen siparişin parçasında (35 b) tutardan gelen bileşenler zaten
   oranlıdır (parçanın geliri); siparişe ait olanlar (girilen ceza, taban bedel) adet payıyla sayılır. Katkı payı çalışmanın verisinden (S0.D). */
function agBedel(D, s, A = agAyar(D), S0 = cerceveS()) {
  const pay = isPayi(s);
  const mu = (D.musteriler || []).find(m => m.id === s.musteri) || null;
  const tutar = s.gelir == null ? null : +s.gelir;
  const oran = s.cezaOran != null ? +s.cezaOran : mu && mu.cezaOran != null ? +mu.cezaOran : null;
  const ceza = s.cezaGun != null ? +s.cezaGun / 24 * pay : tutar != null && oran != null ? tutar * oran / 100 / 24 : null;
  const fin = tutar != null ? tutar * A.fin / 100 / 24 : 0;
  const B = A.bil; const kat = agKatki(s, S0 && S0.D, S0); const kr = kat == null ? null : Math.max(0, kat) * A.kar / 100 / 24;
  const sc = B.sinif && mu ? (A.sinif[mu.sinif] ?? 1) : 1; const el = B.elle ? agElle(s) : 1;
  const eksik = []; if (tutar == null) eksik.push('tutar'); if (B.ceza && ceza == null) eksik.push('ceza oranı'); if (!mu) eksik.push('müşteri'); if (B.kar && kat == null) eksik.push('maliyet');
  const temel = B.ceza ? (ceza == null ? A.taban * pay : ceza) : 0; const finK = B.fin ? fin : 0; const krK = B.kar ? (kr || 0) : 0;
  let ham = temel + finK + krK; const bos = ham <= 0; if (bos) ham = A.taban * pay;
  const tavanO = s.cezaTavan != null ? +s.cezaTavan : mu && mu.cezaTavan != null ? +mu.cezaTavan : A.tavan;
  const tavanTL = B.ceza && s.cezaGun == null && tutar != null && ceza != null ? tutar * tavanO / 100 : null;
  return { b: ham * sc * el, ceza: B.ceza ? ceza : null, temel, fin: finK, kr: B.kar ? kr : null, kat, sc, el, sinif: mu ? mu.sinif : null, mu, eksik, taban: (B.ceza && ceza == null) || bos, tutar, oran, tavanO, tavanTL, sonra: ham * sc * el };
}
const agOrtanca = l => { const a = l.slice().sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
/* otomatik öncelik: ortanca bedelin 1,5 katı ve üstü Yüksek, 0,6 katı ve altı Düşük; eşikler ağırlık ayarında */
function agOncHesap(D, A = agAyar(D)) {
  const l = D.siparisler.filter(s => !s.havuz && !s.iptal).map(s => [s, agBedel(D, s, A).b]); const ort = agOrtanca(l.map(x => x[1])) || 1;
  return { l, ort, sinif: b => b >= A.esik.y * ort ? 1 : b <= A.esik.d * ort ? 3 : 2 };
}
function agOncYaz(D) { const A = agAyar(D); if (A.kip !== 'bedel') return; const h = agOncHesap(D, A); for (const [s, b] of h.l) s.oncelik = h.sinif(b); }
/* motor bağlantısı: her siparişe kendi anahtarı; ağırlık ortanca bedele göre ölçeklenir (ortanca sipariş eski "Normal" ×2 kadar sayılır),
   motorun kendi ceza raporu da aynı bedeli kullansın diye cezaGun bedel × 24 yazılır */
const AG_BIRIM = 5;
/* kiyasEski: eski öncelik sınıflarıyla karşılaştırma (sayfanın ağırlık kıyası) */
/** @param {MotorDurumu} [st] @param {any} [S] @param {any} [kiyasEski] */
function agUygula(st, S, kiyasEski) {
  const A = agAyar(st.D);
  if (A.kip !== 'bedel') { if (kiyasEski) for (const s of st.D.siparisler) if (s.onc0 != null) s.oncelik = s.onc0; return st; }
  /* ağırlık bedelin kendisidir (1 birim = AG_BIRIM TL/sa): sipariş eklenip çıkınca ötekilerin ağırlığı kaymaz. Önceki planda ceza tavanını
     aşmış siparişin bir saat daha gecikmesi yalnız tavan sonrası bedel kadar pahalıdır; motor bunu o siparişin ağırlığı olarak görür. */
  const P = S.plan && S.plan.J ? S.plan.J : {};
  for (const s of st.D.siparisler) { const x = agBedel(st.D, s, A, S); const T = P[s.id] ? P[s.id].T : 0;
    const asti = x.ceza > 0 && x.tavanTL != null && T > x.tavanTL / x.ceza; const be = asti ? x.sonra : x.b;
    /* parçanın bedeli payını içerir: motor bir daha payla çarpmasın */
    const k = 'b:' + s.id; PW[k] = Math.max(0.05, be / AG_BIRIM); s.oncelik = k; s.cezaGun = be * 24; s.pay = 1; }
  return st;
}

/* ---- motora bağlanan plan TL ayarları (zu-yan-sayfalar) ----
   Operatör ücreti girilince tezgâh saat maliyetine operatör payıyla eklenir; fire payı malzeme ihtiyacını büyütür; fason taşıma adet fiyatına eklenir.
   Ağırlıklar ve amaç işçiye st içinde gider: işçi motoru kendi PW sözlüğüyle başlar, sipariş ağırlıklarını oradan alamaz. */
var TL_AMAC = { ac: false, birim: 5, risk: 0.25 };
const YM0 = { amac: 'tl', risk: 0.25, karHedef: 25, mesaiCarpan: 1.5, operatorUcret: null, genelGider: null };
/* bekleme maliyeti yalnız finansmandır (212 a): alan ve elleçleme genel giderde, bozulma riski hurda payında; hesap bu bileşenleri taşır ama kapalı tutar.
   Finansman oranı ayrı değildir: Öncelik ve ağırlıktaki günlük oran kullanılır. Ödeme vadesi terminde başlar (1650 kararı 3 b). */
const WIP0 = { ac: true, vadeBas: 'termin', alanAc: false, ellAc: false, alfaAc: false, alan: 12.5, loj: 450, alfa: 0.05, esik: 8, paletM2: 2, paletAdet: 50, tasimaSa: 0.25 };
function wipAyar(D = cerceveD()) { return { ...WIP0, ...((D && D.planTL && D.planTL.wip) || {}), alanAc: false, ellAc: false, alfaAc: false }; }
function ymAyar(D = cerceveD()) { return { ...YM0, ...((D && D.planTL) || {}) }; }
/** @param {MotorDurumu} [st] @param {any} [S] */
function ymUygula(st, S) {
  const D = st.D; const Y = ymAyar(S.D);
  if (Y.operatorUcret != null) for (const m of D.tezgahlar) if (m.ucret != null) m.ucret = +m.ucret + +Y.operatorUcret * (m.opMaliyet != null ? m.opMaliyet : m.opOran == null ? 1 : +m.opOran);
  const mats = Object.fromEntries((D.malzemeler || []).map(m => [m.kod, m]));
  for (const s of D.siparisler) for (const r of s.malzeme || []) { const m = mats[r.kod]; if (m && m.fire > 0) r.miktar = +r.miktar * (1 + m.fire / 100); }
  for (const f of D.fasoncular || []) if (f.tasima > 0 && f.fiyat != null) f.fiyat = +f.fiyat + +f.tasima;
  { const w = wipAyar(S.D); st.wipP = { ...w, fin: agAyar(S.D).fin }; }
  st.PWek = {}; for (const s of D.siparisler) if (PW[s.oncelik] != null) st.PWek[s.oncelik] = PW[s.oncelik];
  // Amaç motor ayarından w.amac ile gelir (kart 811); D.planTL.amac girdi birleşmesinde düştüğü için kaydınkine bakılmaz.
  const amac = S.w && (S.w.amac === 'tl' || S.w.amac === 'sirali') ? S.w.amac : null;
  st.tlAmac = { ac: (amac === null ? Y.amac === 'tl' : amac === 'tl') && agAyar(S.D).kip === 'bedel', birim: AG_BIRIM, risk: +Y.risk || 0 };
  Object.assign(TL_AMAC, st.tlAmac);
  return st;
}

/* ---- malzeme terminleri (zv-termin) ---- */
const TM0 = { katMal: 1, katFas: 1, ekMal: 0, ekFas: 0, esik: 7 };
const tmAyar = (D = cerceveD()) => ({ ...TM0, ...((D && D.terminAyar) || {}) });
/* plan saatinin duvar saati yazımı ('GGGG-AA-GG SS:DD') */
const tmTarihYaz = (D, t) => new Date(baseMs(D) + t * 3600000).toISOString().slice(0, 16).replace('T', ' ');
/* kullanıcı 13:17: varsayılan termin malzemeye ve fason firmasına göre değişir; malzeme ya da fasoncu kendi katsayısını taşırsa genel katsayının yerine o kullanılır */
const tmKat = (x, k, genel) => x && x[k] != null && isFinite(+x[k]) ? +x[k] : genel;
function tmSureMal(D, kod, q, A) { const m = (D.malzemeler || []).find(x => x.kod === kod); if (!m || m.tedarikGun == null) return null; return (+m.tedarikGun * tmKat(m, 'terminKat', A.katMal) + tmKat(m, 'terminEk', A.ekMal) * q / 100) * 24; }
/* 533 a: Satın Alma'dan girilen tedarik termini kesinleşen gelişti (günün 08:00'i), geç kalırsa katı kipte iş bekler.
   554 a: termini girilmemiş malzeme olması gereken tarihte gelmiş sayılır (tb), işi kaydırmaz; malzemede katsayılı tahmin ve eşik kuralı yoktur. */
const tmSaTermin = (D, kod) => { const m = (D.malzemeler || []).find(x => x.kod === kod); return m && typeof m.saTermin === 'string' ? m.saTermin + ' 08:00' : null; };
/* malzemenin ihtiyaç günü son plandan: onu kullanan ilk işin başlangıcı; plan yoksa bilinmez */
function tmIhtiyac(D, p) {
  const out = {}, ilk = {}; if (!p || !p.ops) return { kod: out, is: ilk };
  for (const id in p.ops) { const r = p.ops[id]; if (r.done || !isFinite(r.S)) continue; if (ilk[r.job] == null || r.S < ilk[r.job]) ilk[r.job] = r.S; }
  /* 1473 a: adımı belli satırda ihtiyaç günü o adımın başlangıcıdır; adım bitmiş ya da planda yoksa satır ihtiyaç doğurmaz */
  const adimBas = id => { const r = p.ops[id]; return r && !r.done && isFinite(r.S) ? r.S : null; };
  for (const s of D.siparisler) { if (s.havuz || s.iptal) continue;
    for (const r of s.malzeme || []) { const t = r.adim != null ? adimBas(s.id + '.' + r.adim) : ilk[s.id]; if (t == null) continue; out[r.kod] = Math.min(out[r.kod] ?? Infinity, t); } }
  return { kod: out, is: ilk };
}
/* tahmini gelişin tabanı (483/2): plan gününün ilk vardiyasının başı; o gün vardiya yoksa (tatil dahil) sonraki ilk çalışma gününün.
   İki hafta içinde vardiya yoksa 07:00 (planın başlangıç saati). Malzeme planı ekranı aynı tanımla sayar (malzeme kurallar.ts ilkVardiyaBasi). */
function tmTaban(D) {
  const sec = donemSecici(D);
  const tatil = new Set((D.tatiller || []).map(s => Math.floor(parseT(D, s) / 24)));
  for (let d = 0; d < 14; d++) { if (tatil.has(d)) continue; const y = sec(d) || D;
    const vs = Object.fromEntries((y.vardiyalar || []).map(v => [v.id, hm(v.bas)]));
    const bas = ((y.calismaGunleri || {})[wdOf(D, d)] || []).map(id => vs[id]).filter(x => x != null && isFinite(x));
    if (bas.length) return d * 24 + Math.min(...bas); }
  return 7;
}
/* olması gereken geliş: malzemeyi isteyen ilk işin başlangıcından giriş muayenesi kadar önce (sunucu kurallar.ts gerekenTarihler ile aynı tanım);
   son planda isteyen iş yoksa taban */
function tmGereken(D, kod, ih, bas) { const h = ih[kod]; if (h == null) return bas; const m = (D.malzemeler || []).find(x => x.kod === kod); return h - (m ? +m.muayeneGun || 0 : 0) * 24; }
/* plana giden veri: tarihsiz satın alma Satın Alma termininden ya da olması gereken tarihten (tb), siparişi verilmemiş eksik aynı kuralla bir satırla girer.
   Fasonda dönüş katsayıyla tahmin edilir; eşik kadar gün içinde çıkan terminsiz fason uyarılır. */
/** @param {MotorDurumu} [st] @param {any} [S] */
function tmUygula(st, S) {
  const D = st.D, A = tmAyar(S.D), now = st.now, sinir = now + A.esik * 24, bas = tmTaban(S.D); const ih = tmIhtiyac(D, S.plan); const uy = [];
  D.satinalma = (D.satinalma || []).map((p, i) => ({ ...p, src: i }));
  for (const p of D.satinalma) { if (parseT(D, p.gelis) != null) continue;
    const sat = tmSaTermin(D, p.kod); if (sat) { p.gelis = sat; p.tm = 'sa-termin'; continue; }
    p.gelis = tmTarihYaz(S.D, tmGereken(D, p.kod, ih.kod, bas)); p.tm = 'termin-bekleniyor'; p.tb = 1; }
  st.tmEk = { bas, ih: ih.kod };
  tmEksikYaz(st);
  for (const id in (S.plan && S.plan.ops) || {}) { const r = S.plan.ops[id]; if (!r.fas || r.done || r.S > sinir || r.S < now - 1e-9) continue; if ((D.fasonTermin || {})[id]) continue;
    uy.push({ t: 'Termin yok', j: r.job, fason: id, txt: `${id}: fason ${fmtDT(D, r.S)} çıkıyor, dönüş termini girilmedi; dönüş katsayıyla tahmin edildi.` }); }
  st.tmP = { katFas: A.katFas, ekFas: A.ekFas }; st.tmUyari = uy; st.ggP = +ymAyar(S.D).genelGider || 0;
  return st;
}
/* siparişi verilmemiş eksik: planın siparişlerinin ihtiyacı eksi stok ve satın alma. Biten sipariş girdiden sonra düşer (bitenUygula), o zaman
   satırlar yeniden yazılır (483/1): tahmini miktar biten siparişi saymaz. */
/** @param {MotorDurumu} [st] */
function tmEksikYaz(st) {
  const D = st.D, E = st.tmEk; if (!E) return st;
  D.satinalma = (D.satinalma || []).filter(p => p.tm !== 'siparis-yok');
  const bitti = st.bitti || {}, kolDisi = st.kolDisi || {};
  const ihtiyac = {}; for (const s of D.siparisler || []) { if (s.havuz || s.iptal) continue; for (const r of s.malzeme || []) { if (r.adim != null && (bitti[s.id + '.' + r.adim] || kolDisi[s.id + '.' + r.adim] === 2) || cikanMalzeme(st, s.id, r)) continue; ihtiyac[r.kod] = (ihtiyac[r.kod] || 0) + matBirim(st, s.id, r) * s.adet; } }
  /* B-2483-67: sunucunun eksiği (girdi.js tmiMrpEksikleri) varsa o kullanılır: başlamış emrin verilen sarfı, fire ve yarı mamul orada sayılır;
     brüt hesap (sarfı bilmez, malzemeyi iki kez düşer) yalnız sunucu sayısı yokken kalır. Sunucunun hesaplayamadığı (null) malzemeye satır yazılmaz. */
  const sunucu = (D.malzemeler || []).filter(m => m.mrpEksik !== undefined);
  for (const m of sunucu) if (!(m.kod in ihtiyac)) ihtiyac[m.kod] = 0;
  for (const kod in ihtiyac) { const m = (D.malzemeler || []).find(x => x.kod === kod);
    if (m && m.mrpEksik === null) continue;
    const eks = m && m.mrpEksik !== undefined ? m.mrpEksik : ihtiyac[kod] - ((m ? +m.stok || 0 : 0) + D.satinalma.filter(p => p.kod === kod).reduce((a, p) => a + (+p.miktar || 0), 0));
    if (eks <= 1e-6) continue;
    const sat = tmSaTermin(D, kod);
    D.satinalma.push({ kod, miktar: eks, gelis: sat || tmTarihYaz(D, tmGereken(D, kod, E.ih, E.bas)), tedarikci: (m && m.tedarikci) || '', src: null, tm: 'siparis-yok', ...(sat ? { saTermin: 1 } : { tb: 1 }) }); }
  return st;
}

/* ---- plan dengesi (zw-denge) ---- */
const pdDenge = (D = cerceveD()) => { const v = D && D.planDenge; return v == null || !isFinite(+v) ? 50 : Math.max(0, Math.min(100, +v)); };
/* termin ucu 100 kata kadar çıkar: bedel modelinde bir saatlik gecikme bir ek mesai vardiyasından çok ucuzdur, kapasite ancak büyük çarpanla satın alınır */
const pdKat = d => d <= 50 ? Math.pow(100, (50 - d) / 50) : Math.pow(10, (50 - d) / 50);

/* ---- yıllık plan ayarı (zz9-yillik): yoksa varsayılan çalışmaya yazılır ---- */
function ylAyar(D = cerceveD()) {
  return (D.yillik = D.yillik || { tahmin: 'gecmis', buyume: 10, elle: {}, mesaiMaks: 15, gecTL: 0.43, stokTL: 3.9, yatirim: true, teslimAy: 3, hedef: null });
}

/* ---- montaj (zz12-montaj) ---- */
const mtKok = id => String(id).split('/')[0];
/** @param {MotorDurumu} [st] */
function mtStUygula(st) {
  const B = {};
  for (const s of st.D.siparisler) if (s.ust) { const k = mtKok(s.id); B[k] = { ust: s.ust, adim: s.ustAdim, birim: +s.birim || 1, derin: 0 }; }
  /* 4498 D2: derinlik bağ zincirinin uzunluğudur (düğümde "-Y" sayısıyla aynı; ayrı alt emirde kimlikte "-Y" yok). Döngülü zincirde bağ
     kurulmaz (Risk U3): döngüdeki her bağ silinir, emir kendi terminiyle bağımsız kalır. */
  const derin = (k, g = new Set()) => { if (!B[k]) return 0; if (g.has(k)) return -1; g.add(k); const d = derin(mtKok(B[k].ust), g); return d < 0 ? -1 : d + 1; };
  const dongu = new Set(Object.keys(B).filter(k => derin(k) < 0));
  for (const k of dongu) delete B[k];
  for (const k of Object.keys(B)) B[k].derin = derin(k);
  for (const s of st.D.siparisler) if (B[mtKok(s.id)]) s.termin = null;
  if (Object.keys(B).length) st.montaj = B;
  return st;
}

/* ---- 1650 kararları (zz-karar-1650) ----
   1 a: bekleme maliyeti yalnız finansman; 3 b: ödeme vadesi terminde başlar; 4 c: geliş tarihi belli olan malzeme sert kısıttır, tedariki
   olmayan ya da gelişi yalnız tahmin edilen malzemede iş başlar (karma); 5 b: genel gider plan amacına girmez. Eski kayıtlarda varsayılanlar
   bir kez yeni kararlara taşınır; yalnız bellekte, işareti çalışmadadır ve ilk kayıtla yazılır. Dönen: taşındı mı. */
function karar1650Goc(S) {
  if (!S || !S.D || S.karar1650) return false;
  if (S.w.mat === 'uyari') S.w.mat = 'karma'; const w = S.D.planTL && S.D.planTL.wip; if (w && w.vadeBas === 'bitis') w.vadeBas = 'termin'; if (S.D.planDenge == null) S.D.planDenge = 25; S.karar1650 = 1;
  return true;
}

/* Çalışmanın (S) tam st'si; sıra çerçevedeki sarmalayıcıların sırasıdır. Ağırlık hazırlığı çalışmanın verisine yazar (müşteri, öncelik),
   yıllık ayar da yoksa yazılır. o.kiyasEski: sayfanın ağırlık kıyası. */
function stTamKur(S, ek = [], gevset = true, o = {}) {
  agHazirla(S.D);
  const st = stKur(S, ek, gevset);
  agUygula(st, S, !!o.kiyasEski);
  ymUygula(st, S);
  tmUygula(st, S);
  st.tlAmac.kT = pdKat(pdDenge(S.D)); Object.assign(TL_AMAC, st.tlAmac);
  st.tlAmac.chgTL = 0; Object.assign(TL_AMAC, st.tlAmac);
  st.ggP = 0; if (S.param.tezgahTL === false) st.w.tezgahEski = true; st.w.matKarma = st.w.mat === 'karma'; if (st.w.matKarma) st.w.mat = 'sert';
  if (st.wipP) { const e = {}; for (const s of st.D.siparisler) if (s.erkenSevk) e[s.id] = 1; st.wipP.erken = e; }
  { const A = ylAyar(S.D); const h = A.hedef;
    if (h && h.hedef && h.hedef.length) { const isler = {}, asil = new Map(st.D.urunler.map(u => [u.id, u.asil || u.id])); for (const s of st.D.siparisler) { const f = h.aile[asil.get(s.urun) || s.urun]; if (f) isler[s.id] = [f, +s.adet || 0]; } st.yHedef = { hedef: h.hedef, isler }; } }
  mtStUygula(st);
  st.ayariOneAl = (S.param || {}).ayariOneAl === 'acik';
  return simdiUygula(st, S);
}
