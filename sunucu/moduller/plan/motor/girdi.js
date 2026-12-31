// @ts-check
/* ---------- Plan girdisi: Reçete ve Rota kaydından motorun durumuna (st) ----------
   Planlama çerçevesi ve sunucu (plan-girdisi.ts) aynı kodla kurar: aynı kayıt, aynı çalışma ve aynı kaynak okuması aynı st'yi verir.
   Bu dosya sayfa nesnesi (pencere, depo, ekran) kullanmaz; çalışmayı (S) parametre alır. Duvar saati çerçevede tarayıcının saatidir,
   sunucuda GIRDI_SAAT_DILIMI tanımlanır (tesisin saat dilimi). Çerçevenin kendi akışı (kayıt okuma, yazma, çizim) zz27 ve zz31'dedir. */
const GUNLER = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
const RR_WC = 'w-atolye';
const RR_GUN = { paz: 0, pzt: 1, sal: 2, car: 3, per: 4, cum: 5, cmt: 6 };
const RR_GUN_SIRA = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
/* D'nin bu dizileri çerçeve kayıtlarına dağılır; kalan üst düzey alanlar st.plan'da durur */
const RR_DAGILAN = ['urunler', 'malzemeler', 'tezgahlar', 'personel', 'siparisler'];
const rrKopya = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
/* Nesne anahtarlarının sırası değer farkı sayılmaz: çalışma PostgreSQL'de jsonb durur ve jsonb anahtarları kendi sırasına dizer. Sıraya bakan
   karşılaştırma yazılıp okunan veriyi her okumada değişmiş sayar; veri sürümü boşuna artar, plan bayatlar. Dizilerin sırası anlamlıdır. */
const rrDuzle = x => Array.isArray(x) ? x.map(rrDuzle)
  : x !== null && typeof x === 'object' ? Object.keys(x).sort().reduce((o, k) => { o[k] = rrDuzle(x[k]); return o; }, {}) : x;
const rrEsit = (a, b) => JSON.stringify(rrDuzle(a)) === JSON.stringify(rrDuzle(b));
const rrTarih = s => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s)) ? s.slice(0, 10) : '';
const rrSaat = s => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) ? s.slice(11, 16) : '';
/* 1401 a: termin günün sonudur; sunucuyla tek tanım (plan/kurallar.ts TERMIN_SAATI, plan-girdisi testi aynılığını denetler) */
const TERMIN_SAATI = '23:59';
const rrSayi = x => x == null || x === '' || !isFinite(+x) ? null : +x;
const rrSeq = (o, i) => /^\d+$/.test(String(o.k)) ? +o.k : (i + 1) * 10;
/* 1476-D: çok katmanlı emrin alt düğümü motorda ayrı siparişdir ve tüketen üst adıma montaj bağıyla bağlanır (durum.js mtStUygula,
   kancalar.js montajUygula). Kimlik kök emrin kimliği ve düğüm yoludur ("0.1.2" -> "<emir>-Y1-Y2"; "-Y" sayısı derinliktir). */
const dugumSipId = (o, yol) => String(o.id) + String(yol).split('.').slice(1).map(n => '-Y' + n).join('');
/* 1952: kişinin el tezgâhının kimliği; sunucu motoru (emirler.js kisiTezgahi) ve çözücü (plan-cozucusu.ts) aynı öneki okur */
const KISI_TEZGAH_ONEKI = 'kisi-';
/* B-2500-2: kişi tezgâhına (insan kapasiteli istasyon) yerleşen iş motorda yerleşmiştir ama canlı planın makine kuyruğuna yazılmaz; plan
   özeti onları ayrı sayar (ozet.kisiTezgahIsleri), ekran "bütün işler yerleşti" demez */
function kisiTezgahIsleriOf(plan) {
  return Object.values((plan && plan.ops) || {}).filter(r => r && !r.fas && String(r.m).startsWith(KISI_TEZGAH_ONEKI)).map(r => r.id).sort();
}
/* 4300: kişinin el tezgâhı yetkin olduğu her insanlı istasyonda ayrıdır (iş o istasyonun iş merkezi ve kişinin vardiyası açıkken dizilir).
   En küçük kimlikli istasyondaki tezgâh eski kimliği (kisi-<kişi>) taşır: kayıtlı planlar ve tek istasyonlu kişi değişmez; öteki istasyonlar
   kisi-<kişi>-<istasyon>. Çözücü plan/girdi/kaynaklar-kurallar.ts kisiTezgahiCoz. */
const kisiTezgahKimligi = (id, g, ilk) => KISI_TEZGAH_ONEKI + id + (g == null || g === ilk ? '' : '-' + g);
const rotaOpNo = a => a.opNo > 0 ? a.opNo : a.seq;
/* Bitmemiş adımların emirdeki yerleri, siparişin kimliği ve ürününün rotasındaki yeriyle: kök adım opYer'de (anahtar "emir|root|rotadaki
   sıra"), çok katmanlı emrin alt düğüm adımı düğümün adım listesinde (yer; onu yazmayan kayıtta yalnız fasonId ve terminGun) durur. Biten adım
   yerinden sayılmaz. Düğüm adımı ürününün rotasında kaynakOpNo ile bulunur; bulunamayan adım listeye girmez. k rotaları verir (rotaAdimlari).
   biten: bitmiş adımların işlendiği yer (opBitenYer, bitenYer); plana girmez, yalnız maliyeti oradan sayılır (engine.js bitenAdimMaliyeti). */
const emirAdimYerleri = (k, emirler, biten = false) => {
  const l = [], urun = new Map();
  for (const o of (emirler && emirler.orders) || []) {
    urun.set(String(o.id), o.itemId);
    for (const d of o.dugumler || []) for (const x of d.adimlar || []) {
      const y = biten ? x.bitenYer : x.durum === 'tamam' ? null : x.yer || (x.fasonId != null ? x : null), i = y ? rotaAdimlari(k, d.itemId).findIndex(t => rotaOpNo(t) === x.kaynakOpNo) : -1;
      if (i >= 0) l.push({ sid: dugumSipId(o, d.dugum), itemId: d.itemId, i, y });
    }
  }
  for (const [anahtar, y] of Object.entries((emirler && (biten ? emirler.opBitenYer : emirler.opYer)) || {})) {
    const [sid, , sira] = anahtar.split('|');
    if (y) l.push({ sid, itemId: urun.get(sid), i: +sira - 1, y });
  }
  return l;
};
const rotaAdimlari = (st, id) => ((((st && st.routes) || {})[id] || {}).steps || []).slice().sort((p, q) => p.seq - q.seq);

/* rota adımının çerçevedeki karşılığı: istasyon = ilk makinenin grubu, alternatif = öteki gruplar, süre = grubun ilk makinesi */
/* fason adım çerçevede istasyonsuz, fasonId'li adımdır; termin günü fasoncunun süresidir */
function rrAdimYerli(o, grupOf, opId, fasonGun) {
  if (o.fason) return { opId, stationId: null, machineId: null, fasonId: o.fason, terminGun: fasonGun ? fasonGun(o.fason) : null, setup: 0, proc: 0, chg: null, cycle: 0, alts: [], altTimes: {},
    dep: o.ortusebilir ? 'ortulu' : 'bagimli', depQty: +o.transfer > 0 ? +o.transfer : 1, minLot: +o.minParti > 0 ? +o.minParti : 0, split: 'tek' };
  const tz = o.tezgahlar || [];
  const gruplar = [...new Set(tz.map(t => grupOf(t.id)).filter(Boolean))];
  const ilk = g => tz.find(t => grupOf(t.id) === g) || {};
  const g1 = gruplar[0] || '', t1 = ilk(g1);
  const altTimes = {}; for (const g of gruplar.slice(1)) { const t = ilk(g); altTimes[g] = { setup: +t.ayar || 0, cycle: +t.cevrim || 0 }; }
  const cyc = +t1.cevrim || 0;
  return { opId, stationId: g1, setup: +t1.ayar || 0, proc: cyc, chg: null, cycle: cyc, alts: gruplar.slice(1), altTimes,
    dep: o.ortusebilir ? 'ortulu' : 'bagimli', depQty: +o.transfer > 0 ? +o.transfer : 1, minLot: +o.minParti > 0 ? +o.minParti : 0,
    split: tz.filter(t => grupOf(t.id) === g1).length > 1 ? 'bol' : 'tek' };
}
const RR_ADIM_SURE = ['stationId', 'setup', 'cycle', 'alts', 'altTimes'];

/* 5185: rotada seçilen makine ve adımın makine adayları (kendi süreleriyle). Adımda metin olarak durur: seçim değişince adayları yeniden kurulur. */
function rrMakineSecimi(s) {
  const l = (s.digerAdaylar || []).filter(x => x.tur === 'makine' && (rrSayi(x.proc) !== null || rrSayi(x.chg) !== null)).map(x => [String(x.id), +x.setup || 0, +x.cycle || 0]);
  return s.machineId == null && !l.length ? undefined : JSON.stringify([s.machineId == null ? null : String(s.machineId), l]);
}
/* Seçilen makine istasyonundaki tek adaydır: istasyonun öteki makineleri yalnız elle seçilir (yalnizElle), motor işi oraya kendiliğinden koymaz.
   Rotada yazılı aday makine kendi süresiyle adaydır. Emir adımı başka istasyona aldıysa o istasyonun bütün makineleri adaydır. */
function makineSecimiUygula(tz, s, grupOf) {
  const secim = rrMakineSecimi(s); if (secim === undefined) return tz;
  const [secili, l] = JSON.parse(secim), sure = new Map(l.map(([id, ayar, cevrim]) => [id, { ayar, cevrim }]));
  const grup = secili === null ? null : String(grupOf(secili) || s.stationId);
  const sonuc = tz.map(t => { const id = String(t.id), y = sure.get(id); sure.delete(id);
    const z = Object.assign({}, t, id === secili ? null : y); delete z.yalnizElle;
    return grup !== null && id !== secili && !y && String(grupOf(id)) === grup ? Object.assign(z, { yalnizElle: true }) : z; });
  for (const [id, y] of sure) if (grupOf(id)) sonuc.push(Object.assign({ id }, y));
  return sonuc;
}
/* plan kopyasındaki anahtar sırasıyla kurar; yerli alan değişmişse onun değeri, değişmemişse asıl değer yazılır */
function rrKur(asil, yeni) {
  const o = {};
  for (const k of Object.keys(asil || {})) { if (k in yeni) { if (yeni[k] !== undefined) o[k] = yeni[k]; } else o[k] = asil[k]; }
  for (const k of Object.keys(yeni)) if (!(k in o) && yeni[k] !== undefined && !(asil && k in asil)) o[k] = yeni[k];
  return o;
}
/* 815 (699/3 a): emrin önceliği (1-4; 195 a: 1 ve 2 Yüksek, 3 Normal, 4 Düşük) motorun sınıfına (1-3) çevrilir; önceliği olmayan 0. */
function oncSinifi(p) { p = +p; return p === 1 || p === 2 ? 1 : p === 3 ? 2 : p === 4 ? 3 : 0; }
function rrCevir(st) {
  const P = rrKopya(st.plan || {});
  const items = st.items || [], item = id => items.find(x => x.id === id);
  const urunMu = it => it && (it.type === 'mamul' || it.type === 'yari');
  const grupOf = id => { const m = (st.machines || []).find(x => x.id === id); return m ? m.stationId : kisiGrubu.get(id) || ''; };
  const opAd = id => { const d = (st.opdefs || []).find(x => x.id === id); return d ? d.name : ''; };
  const ilkVardiya = (st.cal && st.cal.shifts && st.cal.shifts[0] && st.cal.shifts[0].start) || '08:00';
  /* 650 a: tezgâhın haftası istasyonunun iş merkezinden (gün adı -> vardiyalar); merkez haftaları okunmadıysa yok, tezgâh atölyenin takvimiyle */
  const merkezHaftasi = m => {
    const s = (st.stations || []).find(x => x.id === m.stationId), w = s && st.merkezHaftalari && st.merkezHaftalari[s.wcId];
    return w ? Object.fromEntries(RR_GUN_SIRA.map(g => [g, (w[RR_GUN[g]] || []).slice()])) : undefined;
  };
  /* makineler önce: adımların makine listesi grubu buradan bulur */
  const tezgahlar = (st.machines || []).map(m => {
    const a = m.plan || null; const y = {};
    if (!a || a.id !== m.id) y.id = m.id;
    if (!a || a.ad !== m.name) y.ad = m.name;
    if (!a || a.grup !== m.stationId) y.grup = m.stationId;
    /* 1786 (PLN-7): ekran tezgâhı ve grubunu kimlikle değil kodu ve istasyon adıyla yazar; kimlik anahtar olarak kalır */
    const ist = (st.stations || []).find(x => x.id === m.stationId);
    const kod = m.code || undefined, grupKod = (ist && ist.code) || undefined, grupAd = (ist && ist.name) || undefined;
    if (!a || a.kod !== kod) y.kod = kod;
    if (!a || a.grupKod !== grupKod) y.grupKod = grupKod;
    if (!a || a.grupAd !== grupAd) y.grupAd = grupAd;
    /* 69 a: istasyonun maliyeti okunamazsa (satır yok, yetki yok) saat ücreti boştur; motor o tezgâhın tutarını bilinmez sayar, sıfır uydurulmaz */
    if (!a) { const s = (st.stations || []).find(x => x.id === m.stationId) || {}; const vl = ((st.cal && st.cal.shifts) || []).map(x => x.id); Object.assign(y, { ucret: rrSayi(s.cost), ucretIst: rrSayi(s.cost), verim: istasyonVerimi(s), verimIst: istasyonVerimi(s), vardiyalar: vl, vardiyalarIst: vl.slice(), opOran: 0 }); }
    const hafta = merkezHaftasi(m);
    if (!rrEsit(a && a.hafta, hafta)) y.hafta = hafta;
    return rrKur(a, y);
  });
  /* 1952 (1953 a, 1954 a, 1957 a, 1959 a): insanlı istasyonun (kapasite kaynağı "insan", 1891 A b) tezgâhları kişilerdir; makineleri adıma
     aday olmaz (sunucu motorunun kuralı, plan/servis.ts kaynaklariOku). O istasyonda bugün yetkin ve vardiyası olan her aktif kişiye bir el
     tezgâhı kurulur; kimlik motorun öneki (emirler.js kisiTezgahi, plan-cozucusu.ts) ile aynıdır. Kişi birden çok insanlı istasyonda
     yetkinse her birinde ayrı tezgâhı vardır (4300). Tezgâh istasyonun iş merkezinin haftasında ve kişinin vardiyasında çalışır; atama
     yüzdesi kapasiteyi kesmez. Kişi bütün el tezgâhlarında aynı anda tek iş yapar (4840, engine.js kisiTezgahlariniBagla). Personel kısıtı
     açıkken baktığı makinedeki işi de sayılır; kapalıyken sayılmaz, Kokpit uyarısı söyler (4302). */
  const insanli = new Set((st.insanliIstasyonlar || []).filter(id => (st.stations || []).some(x => x.id === id)));
  const elGruplari = p => (p.skills || []).filter(g => insanli.has(g)).sort((x, y) => (+x - +y) || (x < y ? -1 : x > y ? 1 : 0));
  const donemli = new Set(st.donemVardiyalilari || []);
  const elKisileri = (st.people || []).filter(p => (p.shiftId || donemli.has(p.id)) && elGruplari(p).length > 0);
  const elKisisi = new Set(elKisileri.map(p => p.id));
  const kisiGrubu = new Map();
  const elTezgahi = (p, g) => kisiTezgahKimligi(p.id, g, elGruplari(p)[0]);
  for (const p of elKisileri) for (const grup of elGruplari(p)) {
    const ist = (st.stations || []).find(x => x.id === grup) || {};
    const id = elTezgahi(p, grup), a = (p.tezgahPlanlari && p.tezgahPlanlari[id]) || null; const y = {};
    kisiGrubu.set(id, grup);
    if (!a || a.id !== id) y.id = id;
    if (!a || a.ad !== p.name) y.ad = p.name;
    if (!a || a.grup !== grup) y.grup = grup;
    const grupKod = ist.code || undefined, grupAd = ist.name || undefined;
    if (!a || a.grupKod !== grupKod) y.grupKod = grupKod;
    if (!a || a.grupAd !== grupAd) y.grupAd = grupAd;
    if (!a) Object.assign(y, { ucret: rrSayi(ist.cost), ucretIst: rrSayi(ist.cost), verim: istasyonVerimi(ist), verimIst: istasyonVerimi(ist), opOran: 1 });
    const kendi = p.shiftId ? [p.shiftId] : [];
    if (!a || !rrEsit(a.vardiyalar, kendi)) y.vardiyalar = kendi;
    const hafta = merkezHaftasi({ stationId: grup });
    if (!rrEsit(a && a.hafta, hafta)) y.hafta = hafta;
    tezgahlar.push(rrKur(a, y));
  }
  const elKisisiOf = new Map(elKisileri.map(p => [p.id, p]));
  /* 1952 (1955 a): paralel bölünen adımda insanlı istasyonun aktif ekibinin en az iki üyesinin tezgâhı varsa adaylar yalnız ekiptir;
     yoksa istasyonun bütün kişileri. Bölünmeyen adımın adayları değişmez. */
  const ekip = st.ekipUyeleri || {};
  const elAdaylari = (g, bol) => {
    const b = grupMak(g); if (!bol) return b;
    const e = new Set((ekip[g] || []).flatMap(id => elKisisiOf.has(id) ? [elTezgahi(elKisisiOf.get(id), g)] : [])), be = b.filter(id => e.has(id));
    return be.length >= 2 ? be : b;
  };
  const grupMak = g => insanli.has(g)
    ? elKisileri.filter(p => elGruplari(p).includes(g)).map(p => elTezgahi(p, g))
    : tezgahlar.filter(m => m.grup === g && !kisiGrubu.has(m.id)).map(m => m.id);
  const adimFasonu = s => s.kontrolDisi && !s.stationId && !s.fasonId ? FASON_DIS_KONTROL : (s.fasonId || s.fason) && !s.stationId ? (s.fasonId || '~belirsiz') : null;
  /* Adımın yeri: aday tezgâhları (ayar ve çevrimleriyle) ve fason hattı. o0 adımın önceki hâli, ref onun okunuşu; yalnız değişen alanlar döner. */
  const adimYeriKur = (s, o0, ref) => {
    const z = {};
    /* 1952: insanlı istasyonda adayların kümesi kişilerin yetkinliği ve vardiyasıyla değişir (istasyon insanlıya dönünce makineler düşer);
       küme değişince adım yeniden kurulur, kalan kişinin süresi korunur. */
    const elDegisti = !!o0 && [s.stationId, ...(s.alts || [])].filter(g => insanli.has(g)).some(g => {
      const b = elAdaylari(g, s.split === 'bol'), v = (o0.tezgahlar || []).map(t => String(t.id)).filter(id => grupOf(id) === g || b.includes(id) || (id.startsWith(KISI_TEZGAH_ONEKI) && !kisiGrubu.has(id)));
      return !rrEsit(b.slice().sort(), v.slice().sort());
    });
    const makineSecimi = rrMakineSecimi(s);
    if (!o0 || elDegisti || o0.makineSecimi !== makineSecimi || RR_ADIM_SURE.some(f => !rrEsit(ref[f], s[f]))) {
      /* 1737 c: işlem süresi girilmemiş aday plana girmez; boş süre 0 okunursa iş o tezgâhta sıfır sürede bitiyor görünürdü. Ana istasyon da
         alternatif gibi süresizse aday değildir (2701); emirde süre varsa emirler.js emirYerleriniEkle onu ekler. Sunucu kaynağı çevrimi
         işlem + değişim diye kurar (rrKaynagiCevir), boş işlem orada 0 olur; süre işlem ve değişimden okunur, ikisi de yoksa çevrimden.
         Ayar süresi boşsa 0'dır (rota onayındaki gibi). Veri sağlığı boş süreyi ayrıca listeler. */
      const anaSureli = rrSayi(s.proc) !== null || rrSayi(s.chg) !== null || (s.proc === undefined && rrSayi(s.cycle) !== null);
      const izin = [...(anaSureli ? [s.stationId] : []), ...(s.alts || []).filter(g => rrSayi(((s.altTimes || {})[g] || {}).cycle) !== null)].filter(Boolean);
      const eski = (o0 && o0.tezgahlar) || [];
      const sure = g => g === s.stationId ? { ayar: +s.setup || 0, cevrim: +s.cycle || 0 } : { ayar: +((s.altTimes || {})[g] || {}).setup || 0, cevrim: +((s.altTimes || {})[g] || {}).cycle || 0 };
      const degisti = g => !ref || (g === s.stationId ? (ref.stationId !== g || ref.setup !== s.setup || ref.cycle !== s.cycle) : !rrEsit(ref.altTimes[g], (s.altTimes || {})[g]));
      const tz = [];
      for (const g of izin) {
        if (insanli.has(g)) {
          const sakla = new Map(eski.map(t => [String(t.id), t]));
          tz.push(...elAdaylari(g, s.split === 'bol').map(id => sakla.has(id) ? (degisti(g) ? Object.assign({}, sakla.get(id), sure(g)) : sakla.get(id)) : Object.assign({ id }, sure(g))));
          continue;
        }
        const varolan = eski.filter(t => grupOf(t.id) === g);
        if (varolan.length && !degisti(g)) tz.push(...varolan);
        else if (varolan.length) tz.push(...varolan.map(t => Object.assign({}, t, sure(g))));
        else tz.push(...grupMak(g).map(id => Object.assign({ id }, sure(g))));
      }
      z.tezgahlar = insanli.has(s.stationId) ? tz : makineSecimiUygula(tz, s, grupOf);
      if (makineSecimi !== undefined || (o0 && 'makineSecimi' in o0)) z.makineSecimi = makineSecimi;
    }
    /* 3355 a: firması seçilmemiş fason adım (rotada kaynak türü fason, fasonId boş) motorun belirsiz fason hattına gider (engine.js
       FASON_BELIRSIZ); süresi adımın termin günüdür, yoksa motor ayarının fason süresi */
    /* 4362: dış kontrol adımı (kaynaksız, süresiz) motorda fason gibi gün beklemesidir: kendi hattında (FASON_DIS_KONTROL), süresi termin
       günü, yoksa motor ayarının fason süresi. Rotanın fason alanı değişmez (Reçete ve Rota ekranı onu fason diye gösterir). */
    const sFason = adimFasonu(s);
    if (!o0 || (ref.fasonId || null) !== sFason) { if (sFason) z.fason = sFason; else if (o0 && 'fason' in o0) z.fason = undefined; }
    /* 4381 a: firmalı fasonun süresi de adımındır (termin günü, yoksa motor ayarının fason süresi; engine.js compile) */
    /* 4477: dönüşü GKK'ya giren fasonun kontrol beklemesi (gün) fason süresine eklenir; termin boşsa motor varsayılanı kalır */
    const sKontrolGun = sFason && sFason !== FASON_DIS_KONTROL && s.donusKontrolu !== 'adet_hasar' && +s.kontrolBeklemeGun > 0 ? +s.kontrolBeklemeGun : 0;
    const sFasonGun = sFason && +s.terminGun > 0 ? +s.terminGun + sKontrolGun : undefined;
    if (sFasonGun !== undefined || (o0 && 'fasonGun' in o0)) z.fasonGun = sFasonGun;
    return z;
  };
  /* Emrin adımı (a: rotadaki adım, adim: ürünün motor adımı, y: emirdeki yeri) rotadakinden ayrıysa değişen alanlar, değilse null.
     İçeride: emrin istasyonu ilk aday olur, rotadaki öteki istasyonlar kendi süreleriyle aday kalır (1567 a); boş süre rotanınkidir;
     istasyonu ya da tezgâhı olmayan yer rotadaki gibi kalır. */
  const emirAdimFarki = (a, adim, y) => {
    if (!a || !y) return null;
    const sayi = x => x == null || x === '' || !isFinite(+x) ? null : +x, ayri = (p, q) => Math.abs((p || 0) - (q || 0)) > 1e-6;
    const ref = rrAdimYerli(adim, grupOf, a.opId), disarida = { stationId: null, alts: [], altTimes: {}, setup: 0, proc: 0, chg: null, cycle: 0 };
    const gun = +y.terminGun > 0 ? +y.terminGun : +y.tahminGun > 0 ? +y.tahminGun : null;
    let yeni = null;
    if (y.fasonId != null) {
      if (!adim.fason || String(a.fasonId) !== String(y.fasonId) || (gun !== null && gun !== +a.terminGun)) yeni = Object.assign({}, a, disarida, { fason: true, fasonId: String(y.fasonId), kontrolDisi: false, terminGun: gun ?? a.terminGun });
    } else if (y.kontrolDisi) {
      if (adim.fason !== FASON_DIS_KONTROL || (gun !== null && gun !== +a.terminGun)) yeni = Object.assign({}, a, disarida, { fason: false, fasonId: null, kontrolDisi: true, terminGun: gun ?? a.terminGun });
    } else if ((adim.fason || a.stationId != null) && (y.stationId ?? a.stationId) != null) {
      const rotada = adim.fason ? null : String(a.stationId), ist = String(y.stationId ?? a.stationId);
      const rotaCevrim = sayi(a.proc) === null && sayi(a.chg) === null ? null : sayi(a.cycle), ayar = sayi(y.setup) ?? sayi(a.setup) ?? 0, cevrim = sayi(y.cycle) ?? rotaCevrim;
      if (cevrim !== null && (rotada !== ist || ayri(ayar, sayi(a.setup)) || rotaCevrim === null || ayri(cevrim, rotaCevrim)) && elAdaylari(ist, a.split === 'bol').length) {
        const oteki = rotada === null ? [] : [...(rotada !== ist && rotaCevrim !== null ? [rotada] : []), ...(a.alts || []).filter(g => String(g) !== ist)];
        const kapali = rotada !== ist && a.machineId != null && !grupOf(a.machineId); /* 5185: makinesi planda olmayan seçim yeni istasyonu bağlamaz */
        yeni = Object.assign({}, a, kapali ? { machineId: null } : null, { stationId: ist, fason: false, fasonId: null, kontrolDisi: false, setup: ayar, proc: cevrim, chg: null, cycle: cevrim, alts: oteki,
          altTimes: Object.assign({}, a.altTimes, rotada === null ? {} : { [rotada]: { setup: a.setup, cycle: rotaCevrim } }) });
      }
    }
    const z = yeni ? adimYeriKur(yeni, adim, ref) : {};
    const bekleme = y.bekleme === undefined ? null : Math.max(0, sayi(y.bekleme) ?? 0) / 60;
    if (bekleme !== null && ayri(bekleme, +adim.bekleme)) z.bekleme = bekleme || null;
    for (const f of Object.keys(z)) if (z[f] === undefined) z[f] = null;
    return Object.keys(z).length ? z : null;
  };
  const urunler = [];
  /* 1473 a: ürünün rota adımı sırası (seq) -> motorun adım anahtarı (k); siparişin malzeme satırı tükettiği adımı bu anahtarla taşır */
  const adimAnahtari = {};
  for (const it of items.filter(urunMu)) {
    const a = it.plan || null; const y = {};
    if (!a || a.id !== it.id) y.id = it.id;
    if (!a || a.ad !== it.name) y.ad = it.name;
    /* 5528: eski revizyondan açılmış emrin rota kaydı; asil ürünün kendisidir (emir-rotasi-kurallar.ts) */
    if (it.asil) y.asil = it.asil;
    const r = st.routes && st.routes[it.id];
    const steps = r ? (r.steps || []).slice().sort((p, q) => p.seq - q.seq) : [];
    const kHarita = {};
    /* 982 a: bağ rotanın bağımlılık türündendir (Reçete ve Rota'nın akışıyla aynı): bekleyen öncülün bitişini, akışlı (ortulu) devrini
       bekler, bağımsız beklemez. Bağımsız adımdan sonraki adım hem onu hem ondan önceki ana adımı bekler. Anahtar önceki adımın kayıttaki
       k'sidir (aşağıda kHarita ile yenisine çevrilir). */
    let onde = [];
    /* 1248 a: adımın çözülmüş öncül listesi (Reçete ve Rota; dal ya da birleştirme olan rotada) varsa bağ ondandır, her öncül kendi
       türüyle; boş liste dalın ilk adımıdır, hiçbir şeyi beklemez. Liste yoksa (null) bugünkü kural. */
    const refOf = q => { const x = steps.find(t => t.seq === q); return x ? (x.plan ? x.plan.k : String(x.seq)) : null; };
    const bagOf = (s, i) => {
      if (Array.isArray(s.onculler)) {
        onde = [s.plan ? s.plan.k : String(s.seq)];
        return s.onculler.flatMap(o => { const r = refOf(o.seq); return r === null ? [] : [[r, o.tur === 'akisli' ? 'o' : 'b']]; });
      }
      const dep = i === 0 ? 'bagimli' : s.dep || 'bagimli', son = onde[onde.length - 1];
      const bag = dep === 'bagimsiz' ? [] : onde.map(r => [r, r === son && dep === 'ortulu' ? 'o' : 'b']);
      const ref = s.plan ? s.plan.k : String(s.seq);
      onde = dep === 'bagimsiz' ? [...onde, ref] : [ref];
      return bag;
    };
    const rota = steps.map((s, i) => {
      const o0 = s.plan || null; const z = {};
      const k = o0 && rrSeq(o0, ((a && a.rota) || []).findIndex(x => x.k === o0.k)) === s.seq ? o0.k : String(s.seq);
      if (o0) kHarita[o0.k] = k;
      if (!o0 || o0.k !== k) z.k = k;
      const ad = opAd(s.opId) || (o0 && o0.ad) || ('OP ' + s.seq); if (!o0 || o0.ad !== ad) z.ad = ad;
      const ref = o0 ? rrAdimYerli(o0, grupOf, s.opId) : null;
      Object.assign(z, adimYeriKur(s, o0, ref));
      if (!o0 || ref.dep !== s.dep) { if (s.dep === 'ortulu') z.ortusebilir = true; else if (o0 && 'ortusebilir' in o0) z.ortusebilir = false; }
      /* 982 a: akışlı adımın devir adedi rotadandır (1 de); yoksa motor adedin dörtte birini devreder */
      if (!o0 || ref.depQty !== s.depQty || (s.dep === 'ortulu' && !('transfer' in o0))) { if (+s.depQty > 1 || s.dep === 'ortulu' || (o0 && 'transfer' in o0)) z.transfer = Math.max(1, +s.depQty || 1); }
      /* 1310 a: rotada ayarı işaretsiz adımda hazırlık sayılır, ayarcı aranmaz (engine ayarciIster); alanı olmayan eski kayıt ayarlıdır */
      if (s.ayarli === false) { if (!o0 || o0.ayarci !== false) z.ayarci = false; } else if (o0 && 'ayarci' in o0) z.ayarci = undefined;
      /* 2513 a: hazırlığın (setup) ayarcı isteyen kısmı rotadaki ayar dakikasıdır (engine ayarciBitis); girilmemişse alan yoktur */
      const ayarDk = s.ayarli === false ? null : rrSayi(s.ayarDk);
      if (ayarDk !== null) { if (!o0 || o0.ayarDk !== ayarDk) z.ayarDk = ayarDk; } else if (o0 && 'ayarDk' in o0) z.ayarDk = undefined;
      /* 4366 a: rotadaki çevrimde parça (3814 a); motor süreyi çevrim başına sayar (engine sureAdedi). Fason adımda tezgâh çevrimi yoktur. */
      const kCevrim = !adimFasonu(s) && Number.isInteger(+s.cevrimdeParca) && +s.cevrimdeParca > 1 ? +s.cevrimdeParca : null;
      if (kCevrim !== null) { if (!o0 || o0.cevrimde !== kCevrim) z.cevrimde = kCevrim; } else if (o0 && 'cevrimde' in o0) z.cevrimde = undefined;
      /* 4366 a: adımdan sonraki bekleme (rota beklemeDk, dakika) motorda saattir; engine compile adımın ardına bekleme işlemi kurar */
      const bkDk = rrSayi(s.beklemeDk), bkSaat = bkDk !== null && bkDk > 0 ? bkDk / 60 : null;
      if (bkSaat !== null) { if (!o0 || o0.bekleme !== bkSaat) z.bekleme = bkSaat; } else if (o0 && 'bekleme' in o0) z.bekleme = undefined;
      /* 1952: rotadaki "paralel böl" (Reçete ve Rota split 'bol') motorun bölme işaretidir (engine compile) */
      if (s.split === 'bol') { if (!o0 || !o0.bol) z.bol = true; } else if (o0 && 'bol' in o0) z.bol = undefined;
      if (!o0 || ref.minLot !== s.minLot) { if (+s.minLot > 0 || (o0 && 'minParti' in o0)) z.minParti = +s.minLot; }
      const bag = bagOf(s, i).map(([r, t]) => { const e = ((o0 && o0.bag) || []).find(([q]) => q === r); return e ? [r, t, ...e.slice(2)] : [r, t]; });
      if (!o0 || !rrEsit(o0.bag || [], bag)) z.bag = bag;
      if (!o0) z.aile = '';
      /* 5557: operasyonun revizyonlar arası kimliği; rota değişince çalışmanın elle ayarları bununla eşlenir (rotaCevir) */
      if (s.operasyonId != null) { if (!o0 || o0.opKimlik !== s.operasyonId) z.opKimlik = s.operasyonId; } else if (o0 && 'opKimlik' in o0) z.opKimlik = undefined;
      /* 5528: aynı operasyonun ürünün yürürlükteki rotasındaki anahtarı (süre öğrenmesi ve "süre değişti" olayı) ve bu revizyondaki numarası (ekranda düğüm adımını bulmak için) */
      if (it.asil) z.opNo = rotaOpNo(s);
      if (it.asil && s.asilSeq != null) z.asilK = (adimAnahtari[it.asil] || {})[s.asilSeq] ?? String(s.asilSeq);
      return rrKur(o0, z);
    });
    adimAnahtari[it.id] = Object.fromEntries(steps.map((s, i) => [s.seq, rota[i].k]));
    for (const o of rota) if (Array.isArray(o.bag)) { const yeni = o.bag.filter(([k]) => k in kHarita || rota.some(x => x.k === k)).map(([k, t, ...e]) => [kHarita[k] || k, t, ...e]); if (!rrEsit(yeni, o.bag)) o.bag = yeni; }
    if (!a || 'rota' in a || rota.length) y.rota = (a && rrEsit(a.rota, rota)) ? a.rota : rota;
    const bil = [];
    for (const s of steps) { const k = rota[steps.indexOf(s)].k; for (const x of s.ins || []) if (!x.tmiSiparis && urunMu(item(x.itemId))) bil.push({ urun: x.itemId, miktar: x.qty, adim: k }); }
    const anah = b => b.urun + '|' + b.miktar + '|' + b.adim;
    const asilB = (a && a.bilesenler) || [];
    if (rrEsit(asilB.map(anah).sort(), bil.map(anah).sort())) { if (a && 'bilesenler' in a) y.bilesenler = a.bilesenler; }
    else y.bilesenler = bil.map(b => asilB.find(x => anah(x) === anah(b)) || b);
    urunler.push(rrKur(a, y));
  }
  const malzemeler = items.filter(it => it.type === 'ham').map(it => {
    const a = it.plan || null; const y = {};
    if (!a || a.kod !== it.id) y.kod = it.id;
    if (!a || a.ad !== it.name) y.ad = it.name;
    if (!a || (a.birim || '') !== it.unit) y.birim = it.unit;
    /* 1459 a: stok satırı olmayan malzemenin stoku bilinmez (null); 0 sayılmaz. Motor dağıtımda 0 gibi kullanır ve uyarır (engine evaluate) */
    const stok = it.stock == null || it.stock === '' || !isFinite(+it.stock) ? null : +it.stock + (+it.disarida || 0); /* 4889: işlerin fasondaki malzemesi serbest değildir, arzdır */
    if (!a || (a.stok ?? null) !== stok) y.stok = stok;
    if (!a || (+a.birimFiyat || 0) !== it.cost) y.birimFiyat = +it.cost || 0;
    if (!a) Object.assign(y, { tedarikGun: 0, muayeneGun: 0 });
    return rrKur(a, y);
  });
  const personel = (st.people || []).map(p => {
    const a = p.plan || null; const y = {};
    if (!a || a.id !== p.id) y.id = p.id;
    if (!a || a.ad !== p.name) y.ad = p.name;
    if (!a || a.vardiya !== p.shiftId) y.vardiya = p.shiftId;
    if (!a || !rrEsit(a.gruplar || [], p.skills || [])) y.gruplar = (p.skills || []).slice();
    /* 563 c, 563 2 a: baktığı makineler ve aynı anda en çok tezgâh istasyonlardan gelir; sayfada değiştirilmez */
    const makineler = [...(p.machines || []), ...(elKisisi.has(p.id) ? elGruplari(p).map(g => elTezgahi(p, g)) : [])];
    if (!a || !rrEsit(a.makineler || [], makineler)) y.makineler = makineler;
    if (!a || (a.enCok ?? null) !== (p.maxMachines ?? null)) y.enCok = p.maxMachines ?? null;
    /* 2513 a: ayarcılık her okumada kişinin rolündendir; ilk kurulumda kalan eski değer ayarcı sayısını bozmasın */
    if (!a || a.ayar !== (p.role === 'Ayarcı')) y.ayar = p.role === 'Ayarcı';
    return rrKur(a, y);
  });
  const bas = rrTarih(P.meta && P.meta.baslangic);
  const siparisler = (st.orders || []).map(o => {
    const a = o.plan || null; const y = {};
    if (!a || a.id !== o.id) y.id = o.id;
    if (!a || a.urun !== o.itemId) y.urun = o.itemId;
    if (!a || a.adet !== o.qty) y.adet = +o.qty;
    /* teslim yoksa termin de yoktur (kural 5): uydurma tarih yazılmaz. Termin saati her zaman TERMIN_SAATI: kayıtta başka saat kalmışsa düzelir */
    const due = rrTarih(o.due) || null;
    if (!a || (rrTarih(a.termin) || null) !== due || (due && rrSaat(a.termin) !== TERMIN_SAATI)) y.termin = due ? due + ' ' + TERMIN_SAATI : null;
    if (!a || (rrTarih(a.serbest) || bas) !== o.start) y.serbest = o.start && o.start !== bas ? o.start + ' ' + (o.serbestSaat || rrSaat(a && a.serbest) || ilkVardiya) : (a ? a.serbest : null);
    else if (o.serbestSaat && a.serbest && rrSaat(a.serbest) !== o.serbestSaat) y.serbest = o.start !== bas ? o.start + ' ' + o.serbestSaat : null;
    if (!a || a.oncelik !== oncSinifi(o.priority)) y.oncelik = oncSinifi(o.priority);
    if (!a || !!a.havuz !== (o.status === 'taslak')) { if (o.status === 'taslak') y.havuz = true; else if (a && 'havuz' in a) y.havuz = false; }
    /* 1892 b: iptal edilen emir çalışmada "iptal" işaretiyle kalır (sayfa gösterir, hesaba katmaz); işaret değişince plan eskir */
    if (!a || !!a.iptal !== (o.status === 'iptal')) { if (o.status === 'iptal') y.iptal = true; else if (a && 'iptal' in a) y.iptal = false; }
    if (!a || (a.ad || '') !== (o.note || '')) y.ad = o.note || o.no || o.id;
    if (!a) Object.assign(y, { gelir: null, cezaGun: null });
    /* 1473 a: siparişin malzemesi rotanın bütün adımlarının hammaddesidir (yalnız ilk adımınki değil); her satır tükettiği adımın anahtarını
       (adim) taşır, motor malzemeyi o adımın başlangıcında bekler. Rota değişince kayıttaki liste de yenilenir. */
    { const r = st.routes && st.routes[o.itemId], ak = adimAnahtari[o.itemId] || {};
      const mal = (r ? (r.steps || []).slice().sort((p, q) => p.seq - q.seq) : []).flatMap(s => (s.ins || [])
        .filter(x => (item(x.itemId) || {}).type === 'ham').map(x => ({ kod: x.itemId, miktar: x.qty, adim: ak[s.seq] ?? String(s.seq) })));
      if (!a || !rrEsit(a.malzeme || [], mal)) y.malzeme = mal; }
    return rrKur(a, y);
  });
  /* 1476-D: alt düğüm emrin patlatmasında donmuş rotasıyla dizilir (5528; kaydı emir-rotasi-kurallar.ts bağlar).
     Adedi kök adedi x kök başına adet; termini yoktur, motor tüketen üst adımın başlangıcından geriye kurar. Tüketen adım bulunamazsa
     bağ uydurulmaz, düğüm emrin terminiyle bağımsız iş olur. Ürünü, rotası ya da çarpanı okunamayan düğüm plana girmez (adımları yerleşmez).
     Gelir ve ceza yalnız kök emrindir. dugumBiten: düğümün biten adımları (tmiBitenler); dugumBekleKalan: bitenlerin kalan beklemesi (4375 a). */
  const dugumSiparisleri = [];
  for (const o of st.orders || []) for (const d of o.dugumler || []) {
    const steps = rotaAdimlari(st, d.itemId), ak = adimAnahtari[d.itemId];
    if (!urunMu(item(d.itemId)) || !steps.length || !ak || !(+d.carpan > 0)) continue;
    const kOf = (id, adimlar, op) => { const x = adimlar.find(t => rotaOpNo(t) === op); return x && adimAnahtari[id] ? adimAnahtari[id][x.seq] ?? null : null; };
    const ustUrun = d.ust === '0' ? o.itemId : ((o.dugumler.find(x => x.dugum === d.ust) || {}).itemId);
    const ustAdim = d.ustOpNo == null || ustUrun == null ? null : kOf(ustUrun, rotaAdimlari(st, ustUrun), d.ustOpNo);
    const ana = siparisler.find(x => String(x.id) === String(o.id)) || {};
    const biten = (d.adimlar || []).filter(x => x.durum === 'tamam').map(x => kOf(d.itemId, steps, x.kaynakOpNo)).filter(k => k != null);
    /* 4375 a: biten düğüm adımının kalan beklemesi (saat; sunucu kök adımdaki gibi hesaplar) */
    const bekleKalan = Object.fromEntries((d.adimlar || []).filter(x => x.durum === 'tamam' && +x.beklemeKalanSaat > 0).map(x => [kOf(d.itemId, steps, x.kaynakOpNo), +x.beklemeKalanSaat]).filter(x => x[0] != null));
    const firma = Object.fromEntries((d.adimlar || []).filter(x => x.fasonSiparis && x.fasonSiparis.tarih).map(x => [kOf(d.itemId, steps, x.kaynakOpNo), x.fasonSiparis.tarih]).filter(x => x[0] != null));
    /* 3383: düğüm adımının fason firması kökteki gibi emrin adımından, yoksa açık siparişin firmasından (engine.js fasonFirmasi sırası) */
    const firmaKim = Object.fromEntries((d.adimlar || []).map(x => [kOf(d.itemId, steps, x.kaynakOpNo), [x.fasonId, (x.fasonSiparis || {}).firmaId].filter(f => f != null && f !== '').map(String)])
      .filter(x => x[0] != null && x[1].length));
    const mal = steps.flatMap(t => (t.ins || []).filter(x => (item(x.itemId) || {}).type === 'ham').map(x => ({ kod: x.itemId, miktar: x.qty, adim: ak[t.seq] ?? String(t.seq) })));
    const bagli = ustAdim != null && +d.birim > 0;
    /* sayfanın eklediği alanlar (ağırlık, elle öncelik) önceki kopyada (d.plan) kalır; sunucunun alanları her okumada yeniden yazılır */
    dugumSiparisleri.push(rrKur(d.plan || null, {
      id: dugumSipId(o, d.dugum), urun: d.itemId, adet: +o.qty * +d.carpan, termin: bagli ? null : ana.termin ?? null, serbest: ana.serbest ?? null,
      oncelik: ana.oncelik ?? oncSinifi(o.priority), havuz: ana.havuz ? true : undefined, iptal: ana.iptal ? true : undefined, ad: (ana.ad || o.no || o.id) + ' ' + d.dugum,
      gelir: null, cezaGun: null, malzeme: mal, dugum: d.dugum,
      ust: bagli ? (d.ust === '0' ? String(o.id) : dugumSipId(o, d.ust)) : undefined, ustAdim: bagli ? String(ustAdim) : undefined, birim: bagli ? +d.birim : undefined,
      dugumBiten: biten.length ? biten : undefined,
      dugumBekleKalan: Object.keys(bekleKalan).length ? bekleKalan : undefined,
      dugumFirma: Object.keys(firma).length ? firma : undefined,
      dugumFirmaKim: Object.keys(firmaKim).length ? firmaKim : undefined,
    }));
  }
  siparisler.push(...dugumSiparisleri);
  /* Emirde yeri değişen adım (fasona alınan, dış kontrole alınan, istasyonu, süresi ya da beklemesi değişen) reçetedeki yerinde planlanmaz:
     fark siparişin adimYeri'nde (adım anahtarı -> tezgahlar, fason, fasonGun, bekleme; null = yok) durur, engine.js emirAdimi onu ürünün
     adımının üstüne koyar. Kural canlı planı dizen çözümünkidir (emirler.js emirFasonlariniEkle ve emirYerleriniEkle); ürün değişmez.
     Emir okunamadıysa alan çalışmadaki gibi kalır. */
  if (st.opYer) {
    const fark = {}, sipOf = new Map(siparisler.map(s => [String(s.id), s])), urunOf = new Map(urunler.map(u => [u.id, u]));
    for (const { sid, i, y } of [...emirAdimYerleri(st, st), ...emirAdimYerleri(st, st, true)]) {
      const s = sipOf.get(sid), u = s && urunOf.get(s.urun), adim = u && (u.rota || [])[i];
      const z = adim && emirAdimFarki(rotaAdimlari(st, s.urun)[i], adim, y);
      if (z) (fark[sid] = fark[sid] || {})[adim.k] = z;
    }
    for (const s of siparisler) { if (fark[String(s.id)]) s.adimYeri = fark[String(s.id)]; else delete s.adimYeri; }
  }
  /* 4498 D2: 4309 alt emri (ayrı açılan parça emri) çıktısını tüketen adıma düğümdeki montaj bağıyla bağlanır: termini yoktur, tüketen
     adımın başlangıcından geriye kurulur (mtStUygula). Tüketen emir planda yoksa, adım tüketenin rotasında bulunamazsa
     ya da birim geçersizse bağ uydurulmaz, emir kendi terminiyle bağımsız kalır. Biten alt emir beklenecek iş taşımaz; iptal ya da biten emir bağlanmaz. */
  for (const o of st.orders || []) {
    const s = siparisler.find(x => String(x.id) === String(o.id)); if (!s) continue;
    const b = o.besleme, ustO = b ? (st.orders || []).find(x => String(x.id) === String(b.ust)) : null;
    const ustUrun = !ustO ? null : b.ustDugum === '0' ? ustO.itemId : ((ustO.dugumler || []).find(x => x.dugum === b.ustDugum) || {}).itemId;
    const ak = ustUrun == null ? null : adimAnahtari[ustUrun];
    const adim = !ak ? null : rotaAdimlari(st, ustUrun).find(t => rotaOpNo(t) === b.ustOpNo);
    const ustAdim = adim ? ak[adim.seq] ?? null : null;
    const ustId = !ustO ? null : b.ustDugum === '0' ? String(ustO.id) : dugumSipId(ustO, b.ustDugum);
    const bagli = ustAdim != null && +b.birim > 0 && o.status !== 'iptal' && o.status !== 'tamam' && ustO.status !== 'iptal' && ustO.status !== 'tamam' && siparisler.some(x => String(x.id) === ustId);
    s.ust = bagli ? ustId : undefined; s.ustAdim = bagli ? String(ustAdim) : undefined; s.birim = bagli ? +b.birim : undefined;
    if (!bagli) { delete s.ust; delete s.ustAdim; delete s.birim; }
  }
  /* takvim: vardiya, çalışma günü ve tatil değişmemişse asıl kayıt */
  /* 168 b: vardiyanın molaları (Vardiya modülü) motora geçer; motor molada tezgâhı çalıştırmaz */
  const vref = (P.vardiyalar || []).map(v => ({ id: v.id, start: v.bas, end: v.bit, molalar: v.molalar || [] }));
  const vrr = ((st.cal && st.cal.shifts) || []).map(v => ({ id: v.id, start: v.start, end: v.end, molalar: (v.breaks || []).map(b => ({ bas: b.start, bit: b.end })) }));
  if (!rrEsit(vref, vrr)) P.vardiyalar = vrr.map(v => Object.assign({}, (P.vardiyalar || []).find(x => x.id === v.id) || {}, { id: v.id, bas: v.start, bit: v.end, molalar: v.molalar }));
  const wc = (st.wcs || []).find(w => w.id === RR_WC) || (st.wcs || [])[0];
  if (wc && wc.week) {
    const cg0 = P.calismaGunleri || {}; const cg = {};
    for (const g of [...Object.keys(cg0), ...RR_GUN_SIRA.filter(g => !(g in cg0))]) cg[g] = (wc.week[RR_GUN[g]] || []).slice();
    if (!rrEsit(Object.keys(cg0).map(g => [g, cg0[g]]), Object.keys(cg0).map(g => [g, cg[g]])) || RR_GUN_SIRA.some(g => !(g in cg0) && cg[g].length)) P.calismaGunleri = cg;
  }
  if (st.cal && Array.isArray(st.cal.holidays) && !rrEsit(P.tatiller || [], st.cal.holidays)) P.tatiller = st.cal.holidays.slice();
  const dag = { urunler, malzemeler, tezgahlar, personel, siparisler };
  const D = {}; const sira = P._sira || [...Object.keys(P), ...RR_DAGILAN];
  for (const k of sira) { if (k === '_sira') continue; if (k in dag) D[k] = dag[k]; else if (k in P) D[k] = P[k]; }
  for (const k of Object.keys(P)) if (k !== '_sira' && !(k in D)) D[k] = P[k];
  for (const k of RR_DAGILAN) if (!(k in D)) D[k] = dag[k];
  return D;
}

const TMI_BOS_KAYIT = { items: [], routes: {}, machines: [], stations: [], opdefs: [], orders: [], people: [] };
/* An -> tesis duvar saati 'GGGG-AA-GG SS:DD'; okunamazsa null. */
function duvarSaati(an) {
  const d = new Date(an); if (isNaN(d.getTime())) return null; const p = n => String(n).padStart(2, '0');
  if (typeof GIRDI_SAAT_DILIMI !== 'string') return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  const k = {}; for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: GIRDI_SAAT_DILIMI, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d)) k[x.type] = x.value;
  return `${k.year}-${k.month}-${k.day} ${k.hour}:${k.minute}`;
}
/* Kayda planlama sayfası hiç yazmadıysa (yeni kurulum, ya da kaydı yalnız Reçete ve Rota yazdı) planın başlangıcı ve takvimi yoktur,
   açılış durur. Plan bugünden başlar; takvim boş kalır (vardiya ve çalışma günü uydurulmaz, sayfa kapasite yok der). İlk değişiklikle
   kayda yazılır; bunlarsız saklanmış çalışma da açılışta onarılır. */
function tmiTabanKur(D, bugun = duvarSaati(Date.now()).slice(0, 10)) {
  if (!D.meta) D.meta = { ad: 'Reçete ve Rota kaydı', baslangic: bugun };
  if (!Array.isArray(D.vardiyalar)) D.vardiyalar = [];
  if (!D.calismaGunleri || typeof D.calismaGunleri !== 'object') D.calismaGunleri = {};
  if (!Array.isArray(D.tatiller)) D.tatiller = [];
}

/* Tezgâh, istasyon, kişi ve takvimin sahibi İstasyonlar, Kişiler ve Vardiya'dır; sunucu bunları ana kayda yazmaz (bagliDilimleriAyikla),
   Reçete ve Rota çerçevesi kaynak okumasından birleştirir (kaynakUygula). Bu sayfa da aynı okumayla kaydı tamamlar; biçim o çerçevenin
   kaydıyla aynıdır, rrDenemeyeCevir değişmeden okur. Pasif kaynak plana girmez. Sayfanın tek takvimi vardır: çalışma günü aktif iş
   merkezlerinin haftalarının birleşimidir. D: açık çalışma; tezgâh ve kişinin motor ayarları (plan alt nesnesi) aynı kimlikte korunur.
   Okunamayan dilim (yetki yok) kayıttaki gibi kalır; maliyet satırı yoksa null, sıfır uydurulmaz. */
/* 2601 a: tezgâhın saat ücreti Finans'ın istasyon saat maliyetidir; elle girilmiş ücret de ezilir (proje maliyetiyle tek tanım). Finans'ta satır
   yoksa ücret bilinmez (null). Maliyet hiç okunamadıysa (yetki yok) son ücret kalır: okuyamayan kullanıcının açılışı ücreti silmesin. */
function ucretIzle(a, maliyet, okundu) {
  if (!okundu) return;
  a.ucret = maliyet; a.ucretIst = maliyet;
}
/* B-2483-15: verim ve tezgâhın vardiya listesi de ücret gibi izlenir (ucretIzle kuralı): verimIst / vardiyalarIst istasyondan ve takvimden
   alınan son değerdir; tezgâhtaki değer ona eşitse elle değiştirilmemiştir ve yenisini alır, farklıysa elle girilmiştir ve korunur. İşareti
   olmayan eski kayıt güncel değere eşitse izlemeye girer. Okunamayan dilimde son değer kalır. */
function verimIzle(a, verim) {
  if (verim == null) return;
  const izler = a.verimIst !== undefined ? a.verim === a.verimIst : a.verim === verim;
  if (izler) { a.verim = verim; a.verimIst = verim; }
}
function vardiyaIzle(a, vardiyalar) {
  if (vardiyalar == null) return;
  const izler = a.vardiyalarIst !== undefined ? rrEsit(a.vardiyalar, a.vardiyalarIst) : rrEsit(a.vardiyalar, vardiyalar);
  if (izler) { a.vardiyalar = vardiyalar.slice(); a.vardiyalarIst = vardiyalar.slice(); }
}
const istasyonVerimi = s => (s && +s.eff > 0 ? +s.eff : 100) / 100;
function tmiKaynakIle(st, kaynak, D) {
  const d = kaynak.durum, ek = kaynak.ek || {}, tk = ek.takvim || null;
  const o = Object.assign({}, st);
  const eski = (dizi, id) => { const x = D && (D[dizi] || []).find(y => String(y.id) === id); return x ? rrKopya(x) : null; };
  const maliyet = (tur, id) => { const g = d.maliyet && d.maliyet[tur] && d.maliyet[tur][id]; return g && g.paraBirimi === 'TRY' ? Number(g.birimMaliyet) : null; };
  if (d.cal) {
    o.cal = Object.assign({}, st.cal || {}, {
      shifts: d.cal.shifts.map(v => ({ id: v.id, name: v.name, start: v.start, end: v.end, breaks: v.breaks.map((b, i) => ({ id: v.id + '~' + i, name: 'Mola', start: b.start, end: b.end })) })),
      holidays: d.cal.holidays.slice(),
    });
  }
  if (Array.isArray(d.wcs)) {
    const merkezler = d.wcs.filter(w => w.aktif !== false);
    const sira = id => ((d.cal && d.cal.shifts) || []).findIndex(v => v.id === id);
    let week = null;
    if (tk) {
      week = {};
      for (let g = 0; g < 7; g++) {
        const v = new Set(); for (const w of merkezler) for (const id of ((tk.hafta[w.id] || {})[g] || [])) if (sira(id) >= 0) v.add(id);
        week[g] = [...v].sort((a, b) => sira(a) - sira(b));
      }
    }
    o.wcs = [{ id: RR_WC, code: '', name: 'Atölye', week }, ...merkezler.map(w => ({ id: w.id, code: w.code, name: w.name, week: null }))];
    /* 650 a: tezgâh kendi iş merkezinin haftasıyla çalışır (rrCevir tezgâha yazar); atölyenin tek takvimi sayfanın gün görünümüdür */
    if (tk) o.merkezHaftalari = Object.fromEntries(merkezler.map(w => [w.id, Object.fromEntries(Array.from({ length: 7 }, (_, g) =>
      [g, ((tk.hafta[w.id] || {})[g] || []).filter(id => sira(id) >= 0).sort((a, b) => sira(a) - sira(b))]))]));
  }
  const istasyonlar = Array.isArray(d.stations) ? d.stations.filter(x => x.aktif !== false) : null;
  if (istasyonlar) o.stations = istasyonlar.map(x => ({ id: x.id, code: x.code, name: x.name, wcId: x.wcId, cost: maliyet('istasyon', x.id), eff: x.eff, opPer: x.opPer, count: x.count }));
  if (Array.isArray(d.machines) && istasyonlar) {
    const ist = new Set(istasyonlar.map(x => x.id));
    o.machines = d.machines.filter(m => m.aktif !== false && ist.has(m.stationId)).map(m => {
      const y = { id: m.id, code: m.code, name: m.name, stationId: m.stationId, status: m.status, note: (ek.makineNotu && ek.makineNotu[m.id]) || '' };
      const a = eski('tezgahlar', m.id);
      if (a) { y.plan = a; ucretIzle(a, maliyet('istasyon', m.stationId), !!d.maliyet); verimIzle(a, istasyonVerimi(istasyonlar.find(x => x.id === m.stationId))); if (d.cal) vardiyaIzle(a, d.cal.shifts.map(v => v.id)); }
      return y;
    });
  }
  if (Array.isArray(d.people)) {
    o.people = d.people.filter(k => k.active !== false).map(k => {
      const y = { id: k.id, name: k.name, code: k.code || '', role: (ek.kisiGorevi && ek.kisiGorevi[k.id]) || '', wcId: k.wcId || '', stationId: k.stationId || '',
        shiftId: (tk && tk.kisiVardiyasi[k.id]) || '', cost: maliyet('kisi', k.id), skills: k.skills.slice(), active: true,
        machines: (k.machines || []).slice(), maxMachines: k.maxMachines ?? null };
      const a = eski('personel', k.id); if (a) y.plan = a;
      /* 4300: kişinin bütün el tezgâhları (kisi-<kişi> ve kisi-<kişi>-<istasyon>) */
      const on = kisiTezgahKimligi(k.id), tl = ((D && D.tezgahlar) || []).filter(x => String(x.id) === on || String(x.id).startsWith(on + '-')).map(x => rrKopya(x));
      for (const t of tl) { ucretIzle(t, maliyet('istasyon', String(t.grup)), !!d.maliyet); if (istasyonlar) verimIzle(t, istasyonVerimi(istasyonlar.find(x => x.id === String(t.grup)))); }
      if (tl.length) y.tezgahPlanlari = Object.fromEntries(tl.map(t => [String(t.id), t]));
      return y;
    });
  }
  /* 4931: ileri dönemde vardiyası olan kişinin el tezgâhı bugünden kurulur; bugün vardiyası yoksa o güne dek kapalıdır. */
  if (tk) o.donemVardiyalilari = [...new Set((tk.donemler || []).flatMap(y => Object.keys(y.kisiVardiyasi || {})))];
  if (Array.isArray(ek.insanliIstasyonlar)) o.insanliIstasyonlar = ek.insanliIstasyonlar.map(String);
  if (ek.ekipUyeleri && typeof ek.ekipUyeleri === 'object') o.ekipUyeleri = ek.ekipUyeleri;
  return o;
}
/* Fason firmanın sahibi Müşteri ve Tedarikçi'dir; durum okuması aktif fason firmaları verir (fasonFirms). Motor fason adımı yalnız
   fasoncular listesindeki firmaya yerleştirir; liste boşken her fason adımı yerleşmez. 4381 a: dönüş süresi firmanın değil adımındır (termin
   günü, yoksa motor ayarının fason süresi; engine.js compile); firma kaydı süre taşımaz, eski kayıttaki süre kopyalanmaz. Çıkış günleri
   takvimin çalışma günleridir; aynı anda iş sınırı yoktur (firmanın kapasitesi bilinmez). Sayfada değiştirilen kapasite ve çıkış ayarı aynı
   kimlikte korunur; ad sahibinden gelir. */
function tmiFasoncular(st, firmalar, D, onceki) {
  const cg = D.calismaGunleri || {};
  const gunler = GUNLER.filter(g => (cg[g] || []).length);
  const eski = id => ((onceki && onceki.fasoncular) || D.fasoncular || []).find(f => String(f.id) === id) || null;
  return firmalar.map(f => {
    const a = eski(String(f.id));
    const y = { id: String(f.id), ad: f.name, kapasite: null, cikisGunleri: gunler.length ? gunler : GUNLER.slice(0, 5), cikisSaat: 16 };
    if (!a) return y;
    const { sureGun: _eskiSure, ...kalan } = rrKopya(a);
    return Object.assign({}, y, kalan, { id: y.id, ad: y.ad });
  }).concat([fasonBelirsizKaydi(), disKontrolKaydi(), beklemeKaydi()]);
}
/* 3355 a: firması belirlenmemiş fason adımların hattı; ekranlar hattın adını fasoncu listesinden okur. Süresi motor ayarındandır (engine.js
   fasonBelirsizi her derlemede yazar); burada yalnız ad ve kimlik. */
const fasonBelirsizKaydi = () => ({ id: '~belirsiz', ad: 'Firma belirlenmedi', sureGun: 7 });
/* 4362: dış kontrol adımlarının hattı (fason gibi gün beklemesi; firması yoktur). Süresi engine.js disKontrolHatti'ndandır. */
const disKontrolKaydi = () => ({ id: FASON_DIS_KONTROL, ad: FASON_DIS_KONTROL_AD, sureGun: 7, disKontrol: true });
/* 4366 a: adımdan sonraki beklemelerin hattı (satın alınmaz; süresi işlemin kendisindedir, engine.js FASON_BEKLEME). */
const beklemeKaydi = () => ({ id: FASON_BEKLEME, ad: FASON_BEKLEME_AD, sureGun: 0, satinAlinmaz: true });
/* Gerçek an -> planın saat ekseni (başlangıç günü 00:00'dan saat); okunamazsa null. */
function tmiSaat(D, an) {
  if (an == null) return null; const s = duvarSaati(an); return s == null ? null : parseT(D, s);
}
function tmiIslemler(st, D) {
  const opOf = {};
  for (const o of (st && st.orders) || []) {
    const u = (D.urunler || []).find(x => x.id === o.itemId); if (!u) continue;
    const adimlar = (((st.routes || {})[o.itemId] || {}).steps || []).slice().sort((p, q) => p.seq - q.seq);
    adimlar.forEach((a, i) => { const k = u.rota[i] && u.rota[i].k; if (k != null) opOf[`${o.no}|${a.opNo > 0 ? a.opNo : a.seq}`] = `${o.id}.${k}`; });
    /* 1476-D: alt düğüm adımı emirdeki numarasıyla ("emir no|1010") düğüm siparişinin, rotadaki numarası (kaynakOpNo) olan adımına */
    for (const d of o.dugumler || []) {
      const sid = dugumSipId(o, d.dugum), du = (D.urunler || []).find(x => x.id === d.itemId);
      if (!du || !(D.siparisler || []).some(s => String(s.id) === sid)) continue;
      const da = rotaAdimlari(st, d.itemId);
      for (const x of d.adimlar || []) { const i = da.findIndex(t => rotaOpNo(t) === x.kaynakOpNo); const k = i < 0 ? null : du.rota[i] && du.rota[i].k; if (k != null) opOf[`${o.no}|${x.opNo}`] = `${sid}.${k}`; }
    }
  }
  return opOf;
}
/* Adımın işleyeceği adet (24 a): tek kaynak uretim-emirleri (durum.adimAdetleri, yalnız emir adedinden farklı olan). Motor D.opAdet'i okur. */
function tmiAdimAdetleri(durum, st, D) {
  const a = durum && durum.adimAdetleri && typeof durum.adimAdetleri === 'object' ? durum.adimAdetleri : null; if (!a) return undefined;
  const opOf = tmiIslemler(st, D); const y = {};
  for (const [k, n] of Object.entries(a)) if (opOf[k]) y[opOf[k]] = n;
  return y;
}
/* 4376 a: basamaklar artan en az adetle [adet, numune | null]; bozuk ya da sırasız liste düşer (motor oranla sayar). */
function numuneBasamaklari(l) {
  if (!Array.isArray(l) || l.length === 0) return undefined;
  const y = []; let once = -1;
  for (const x of l) {
    if (!Array.isArray(x) || x.length !== 2 || !Number.isInteger(x[0]) || x[0] <= once || !(x[1] === null || (Number.isInteger(x[1]) && x[1] >= 0))) return undefined;
    y.push([x[0], x[1]]); once = x[0];
  }
  return y;
}
/* 4367: AQL lot kuralı olan kalite adımının numunesi (Kalite Merkezi; sunucu ek.numuneAdetleri, "emir no|OP" -> { n, N, siddet, seviye,
   kr, mj, mn, basamaklar }). D.opNumune işlem kimliğiyle: motor süreyi numune başına sayar (lot olan adet tablodan, devir partisi oranla;
   engine.js numuneAdedi), Kokpit numuneyi ve sıkılığı gösterir. Sayısı bozuk satır yazılmaz; okunamayan (null) alana dokunulmaz, kuralı kalkan adım düşer. */
function tmiNumuneler(ek, st, D) {
  const a = ek && ek.numuneAdetleri && typeof ek.numuneAdetleri === 'object' ? ek.numuneAdetleri : null; if (!a) return undefined;
  const opOf = tmiIslemler(st, D); const y = {};
  for (const [k, x] of Object.entries(a)) {
    if (!opOf[k] || !x || typeof x.n !== 'number' || typeof x.N !== 'number' || !isFinite(x.n) || !(x.N > 0)) continue;
    const r = { n: x.n, N: x.N };
    for (const f of ['siddet', 'seviye', 'kr', 'mj', 'mn', 'kaynak']) if (typeof x[f] === 'string') r[f] = x[f];
    const b = numuneBasamaklari(x.basamaklar); if (b) r.basamaklar = b;
    y[opOf[k]] = r;
  }
  return y;
}
/* 5682: kontrol lotlarına bölünmüş kalite adımı (sunucu ek.lotluAdimlar, "emir no|OP") planda ayrıca bölünmez. Lotlu adım hiç yoksa alan yazılmaz;
   çalışmada kalmışsa boşaltılır. */
function tmiLotluAdimlar(ek, st, D, D0) {
  if (!ek || !Array.isArray(ek.lotluAdimlar)) return undefined;
  const opOf = ek.lotluAdimlar.length ? tmiIslemler(st, D) : {};
  const y = Object.fromEntries(ek.lotluAdimlar.filter(k => opOf[k]).map(k => [opOf[k], 1]));
  return Object.keys(y).length || Object.keys((D0 && D0.opLotlu) || {}).length ? y : undefined;
}
/* 3257 a: siparişteki teslim günü o günün sabahı dönüş sayılır (uretim-emirleri FASON_DONUS_SAATI_MS ile aynı saat) */
const FASON_DONUS_SAATI = '08:00';
/* 3512: adım ortasından bölünen parti (kol: { n, m }) rotanın yalnız n+1..m-1 yerlerini işler: n'ye kadar olan adımları üst emir partinin
   adediyle birlikte yapmıştır ya da yapacaktır, m'den sonrasını da (parti orada üst emre katılır). Katılmayan kolda m adım sayısı + 1'dir.
   Aralık rotaya uymuyorsa emir bütün rotasıyla kalır. Dönen: yer (1'den) kolun içinde mi; kol değilse null. */
function kolAraligi(kol, adimSayisi) {
  const n = kol ? +kol.n : NaN, m = kol ? +kol.m : NaN;
  return Number.isInteger(n) && Number.isInteger(m) && n >= 0 && m - n >= 2 && m <= adimSayisi + 1 ? yer => yer > n && yer < m : null;
}
/* Biten iş (inceleme 1): biten ve iptal emir plana girmez; biten adım motorda st.bitti ile düşer (ardılı onu beklemez). Kaynak sunucunun iş
   emri durumu (durum.emirler) ya da kayıttaki kopyası: { orders: [{ id, status }], opStatus: { "emir|root|sıra": durum } }. Sıra adımın
   rotadaki yeridir (1'den, seq sırasıyla; iş emirleri rotadan bu sırayla açılır). Bütün adımı biten emir de düşer. k: rotalar. */
function tmiBitenler(emirler, D, k = null) {
  const y = { siparis: {}, adim: {}, firma: {}, firmaKim: {}, ust: {}, kol: {}, kolDisi: {}, bekleKalan: {}, kontrolGecen: {}, fasonGidis: {}, matOran: {}, kolSahibi: {} };
  if (!emirler || typeof emirler !== 'object') return y;
  for (const o of emirler.orders || []) if (o && (o.status === 'tamam' || o.status === 'iptal')) y.siparis[String(o.id)] = 1;
  /* 3511: bölünen emrin yeni partisi üst emrine bağlıdır (parentId); üst emrin adımına bildirilen bekleme partiye bu bağla geçer (ustBeklemesiUygula) */
  for (const o of emirler.orders || []) if (o && o.parentId != null && o.parentId !== '') y.ust[String(o.id)] = String(o.parentId);
  const durum = emirler.opStatus || {};
  const yer = emirler.opYer || {};
  /* 4366 a: bitmiş adımın adımdan sonraki beklemesinden kalan (saat; sunucu emir diliminden, opBekleme): motor ardılı bu kadar bekletir */
  const bekleKalan = emirler.opBekleme || {};
  const urun = Object.fromEntries(((D && D.urunler) || []).map(u => [u.id, u]));
  /* 3512: kolun işlemediği adım plana girmez ama bitmiş de değildir: st.kolDisi'nde durur (1: sahibi daha yapmadı, 2: sahibi bitirdi ya da
     kapandı; malzemesi o zaman tüketilmiştir). Adımın sahibi, o yeri kendi işleyen en yakın üst emirdir (kolun kolunda bir üstü atlar). */
  const kollar = Object.fromEntries((emirler.orders || []).filter(o => o && o.kol && y.ust[String(o.id)] != null).map(o => [String(o.id), o.kol]));
  const aralik = {};
  for (const s of (D && D.siparisler) || []) if (!s.dugum && kollar[s.id]) { const a = kolAraligi(kollar[s.id], ((urun[s.urun] || {}).rota || []).length); if (a) aralik[s.id] = a; }
  const sahip = (id, yr) => { const g = new Set([id]); let p = y.ust[id]; while (aralik[p] && !aralik[p](yr) && y.ust[p] != null && !g.has(y.ust[p])) { g.add(p); p = y.ust[p]; } return p; };
  for (const s of (D && D.siparisler) || []) {
    const rota = (urun[s.urun] || {}).rota || [];
    if (s.dugum && y.siparis[String(s.id).split('-Y')[0]]) y.siparis[s.id] = 1;
    if (y.siparis[s.id] || !rota.length) continue;
    const kolda = aralik[s.id] || null, tamam = (a, i) => durum[`${s.id}|root|${i + 1}`] === 'tamam';
    const biten = s.dugum ? rota.filter(a => (s.dugumBiten || []).includes(a.k)) : rota.filter((a, i) => kolda ? kolda(i + 1) && tamam(a, i) : tamam(a, i));
    const disinda = kolda ? rota.filter((a, i) => !kolda(i + 1)) : [];
    /* 5788: rotası bitmiş emrin rota dışı işi (ek, tamir, yeniden işleme) açıksa sipariş kalır, adımları bitmiş sayılır; iş siparişin rotasına girer */
    /* 5798: alt parçanın bitmiş işinin beklemesi sürüyorsa siparişi kalır; düşerse montajın bağı kopar, üst parça beklemeden başlar */
    /* Ardında bitmiş iş olan bekleme geçilmiştir; siparişin ucu sayılmaz */
    const gecildi = k => biten.some(a => (a.bag || []).some(([q]) => String(q) === String(k)));
    const kalir = s.dugum ? Object.entries(s.dugumBekleKalan || {}).some(([k, h]) => +h > 0 && !gecildi(k)) : !!(emirler.ekIsli || {})[s.id];
    if (biten.length + disinda.length === rota.length && !kalir) y.siparis[s.id] = 1;
    else {
      for (const a of biten) y.adim[`${s.id}.${a.k}`] = 1;
      /* 4375 a: kolda yalnız kolun kendi aralığında biten adım (y.adim) sayılır; anahtar opStatus gibi kolun kaymış sırasıdır. Düğümde kalan
         düğüm siparişinin dugumBekleKalan'ındadır (adım anahtarı -> saat) */
      if (!s.dugum) rota.forEach((a, i) => { const h = +bekleKalan[`${s.id}|root|${i + 1}`]; if (h > 0 && y.adim[`${s.id}.${a.k}`]) y.bekleKalan[`${s.id}.${a.k}`] = h; });
      else for (const [k, h] of Object.entries(s.dugumBekleKalan || {})) if (+h > 0 && y.adim[`${s.id}.${k}`] && !gecildi(k)) y.bekleKalan[`${s.id}.${k}`] = +h;
      if (kolda) {
        const n = +kollar[s.id].n, m = +kollar[s.id].m;
        /* kol üst emrine ayrıldığı ve katıldığı adımla bağlanır (kancalar.js kolBagiUygula) */
        y.kol[s.id] = { once: n >= 1 ? rota[n - 1].k : null, onceUst: n >= 1 ? sahip(s.id, n) : null, sonra: m <= rota.length ? rota[m - 1].k : null, sonraUst: m <= rota.length ? sahip(s.id, m) : null };
        rota.forEach((a, i) => { if (kolda(i + 1)) return; const u = sahip(s.id, i + 1); y.kolSahibi[`${s.id}.${a.k}`] = u; y.kolDisi[`${s.id}.${a.k}`] = y.siparis[u] || durum[`${u}|root|${i + 1}`] === 'tamam' ? 2 : 1; });
      }
    }
    /* 3330 a: bitmemiş fason adımın açık satın alma siparişindeki firma tarihi (kök: opYer, düğüm: dugumFirma); o gün FASON_DONUS_SAATI'nde döner */
    rota.forEach((a, i) => { const t = s.dugum ? (s.dugumFirma || {})[a.k] : ((yer[`${s.id}|root|${i + 1}`] || {}).fasonSiparis || {}).tarih; if (t && !y.adim[`${s.id}.${a.k}`]) y.firma[`${s.id}.${a.k}`] = t + ' ' + FASON_DONUS_SAATI; });
    /* 3355 a: rotada firması olmayan ya da fason listesinde olmayan adımın firması emrin adımından, yoksa açık fason siparişinin firmasından
       (engine.js fasonFirmasi sırasıyla bakar); kök adım opYer'den, düğüm adımı dugumFirmaKim'den (3383) */
    rota.forEach((a, i) => {
      const x = s.dugum ? null : yer[`${s.id}|root|${i + 1}`] || {};
      const l = x ? [x.fasonId, (x.fasonSiparis || {}).firmaId].filter(f => f != null && f !== '').map(String) : (s.dugumFirmaKim || {})[a.k] || [];
      if (l.length && !y.adim[`${s.id}.${a.k}`]) y.firmaKim[`${s.id}.${a.k}`] = l;
    });
  }
  /* 4362: dış kontrolde geçen gün her okumada değişir; siparişin adım yeri farkına (D) yazılsa plan her sabah eskirdi */
  const sip = Object.fromEntries(((D && D.siparisler) || []).map(s => [String(s.id), s]));
  for (const { sid, i, y: x } of emirAdimYerleri(k, emirler)) {
    const a = x.kontrolDisi && x.fasonId == null && +x.gecenGun > 0 && sip[sid] && ((urun[sip[sid].urun] || {}).rota || [])[i];
    if (a) y.kontrolGecen[`${sid}.${a.k}`] = +x.gecenGun;
    /* 5186: gönderilmiş fasonun gidişi; engine.js tFason yeni çıkış beklemez, süreyi gidişten sayar */
    const g = x.gidis != null && D ? tmiSaat(D, x.gidis) : null, f = g != null && sip[sid] && ((urun[sip[sid].urun] || {}).rota || [])[i];
    if (f) y.fasonGidis[`${sid}.${f.k}`] = g;
  }
  y.matOran = malzemeOranlari(emirler.malzemeKalan, D, y);
  return y;
}
/* 5195: işe verilmiş malzeme (sunucu emir diliminden, malzemeKalan: emir -> [{ kod, dugum, opNo, kalan }]; yalnız verilmişi olan emir ve malzeme).
   Dönen: "sipariş.adım|kod" -> satırın verilmemiş payı (0-1). Emrin op numarası rotanınkiyle aynı olmayabilir: malzemenin adımları iki tarafta
   sırayla eşlenir; sayı tutmuyorsa (eski rotadan açılmış emir) kalan, planda duran adımların hepsine aynı oranla yazılır. Verileni her sayımda
   değiştiği için siparişe (D) yazılmaz: plan her sayımda eskirdi. */
/** @param {Record<string, { kod: string, dugum: string | null, opNo: number, kalan: number }[]> | null | undefined} kalanlar @param {any} D @param {any} y */
function malzemeOranlari(kalanlar, D, y) {
  const oranlar = {}; if (!kalanlar) return oranlar;
  const isler = {};
  for (const [emir, l] of Object.entries(kalanlar)) for (const x of l) { const id = dugumSipId({ id: emir }, x.dugum || '0'); (isler[id] = isler[id] || []).push(x); }
  /* Kolun işlemediği, sahibi henüz bitirmediği adımın malzemesini sahibi bütün parçalar için çeker: brütü sahibininkine eklenir, oranı onunkidir */
  const kollu = {};
  for (const s of (D && D.siparisler) || []) for (const r of s.malzeme || []) if (r.adim != null && y.kolDisi[s.id + '.' + r.adim] === 1) {
    const u = `${y.kolSahibi[s.id + '.' + r.adim]}.${r.adim}|${r.kod}`; (kollu[u] = kollu[u] || []).push({ a: `${s.id}.${r.adim}|${r.kod}`, b: (+r.miktar || 0) * s.adet });
  }
  for (const s of (D && D.siparisler) || []) {
    const l = isler[s.id]; if (!l || y.siparis[s.id] || !(+s.adet > 0)) continue;
    for (const kod of new Set(l.map(x => x.kod))) {
      const emirde = l.filter(x => x.kod === kod).sort((a, b) => a.opNo - b.opNo), brut = new Map();
      for (const r of s.malzeme || []) if (r.kod === kod && r.adim != null && !(y.kolDisi[s.id + '.' + r.adim])) brut.set(r.adim, (brut.get(r.adim) || 0) + (+r.miktar || 0) * s.adet);
      for (const [adim, b] of brut) brut.set(adim, b + (kollu[`${s.id}.${adim}|${kod}`] || []).reduce((t, x) => t + x.b, 0));
      const yaz = (adim, kalan, b) => { const o = b > 0 ? Math.min(1, Math.max(0, kalan / b)) : 1; if (o < 1) for (const a of [`${s.id}.${adim}|${kod}`, ...(kollu[`${s.id}.${adim}|${kod}`] || []).map(x => x.a)]) oranlar[a] = o; };
      if (emirde.length === brut.size) { [...brut].forEach(([adim, b], i) => yaz(adim, emirde[i].kalan, b)); continue; }
      const acik = [...brut].filter(([adim]) => !y.adim[s.id + '.' + adim]), kalan = emirde.reduce((a, x) => a + x.kalan, 0), top = acik.reduce((a, [, b]) => a + b, 0);
      for (const [adim] of acik) yaz(adim, kalan, top);
    }
  }
  return oranlar;
}
/* Planın girdisinden biten işi düşürür (st yerinde değişir); biten yoksa st olduğu gibi kalır. Biten siparişin malzemesi tahmini eksik
   satırından da düşer (tmEksikYaz). */
/* 3330 a: firma tarihi çalışmanın verisine (D, kayda giden) yazılmaz; her kurulumda sunucunun okumasından st'ye gelir (kanca tFason okur).
   Tarihi olan adım için "dönüş termini girilmedi" uyarısı düşer. */
function firmaTarihiYaz(st, firma) {
  if (!firma || !Object.keys(firma).length) return;
  st.fasonSiparis = Object.assign({}, st.fasonSiparis, firma);
  st.tmUyari = (st.tmUyari || []).filter(u => !(u.fason && firma[u.fason]));
}
function bitenUygula(st, b) {
  if (!b || !st || !st.D) return st;
  firmaTarihiYaz(st, b.firma);
  if (b.firmaKim && Object.keys(b.firmaKim).length) st.fasonFirma = Object.assign({}, st.fasonFirma, b.firmaKim);
  if (Object.keys(b.siparis).length) { st.D.siparisler = (st.D.siparisler || []).filter(s => !b.siparis[s.id]); tmEksikYaz(st); }
  /* 1473 a: biten adımın malzemesi tüketilmiştir; siparişi verilmemiş eksik onsuz yeniden yazılır */
  const kolVar = !!b.kolDisi && Object.keys(b.kolDisi).length > 0;
  if (Object.keys(b.adim).length) st.bitti = Object.assign({}, st.bitti || {}, b.adim);
  if (b.bekleKalan && Object.keys(b.bekleKalan).length) st.bekleKalan = Object.assign({}, st.bekleKalan || {}, b.bekleKalan);
  if (b.kontrolGecen && Object.keys(b.kontrolGecen).length) st.kontrolGecen = b.kontrolGecen;
  if (b.fasonGidis && Object.keys(b.fasonGidis).length) st.fasonGidis = b.fasonGidis;
  if (kolVar) { st.kol = b.kol; st.kolDisi = b.kolDisi; }
  const verilen = !!b.matOran && Object.keys(b.matOran).length > 0;
  if (verilen) st.matOran = b.matOran;
  if (Object.keys(b.adim).length || kolVar || verilen) tmEksikYaz(st);
  if (b.ust && st.adimBekle && Object.keys(b.ust).length) ustBeklemesiUygula(st, b);
  return st;
}
/* 3511: emir Üretim Emirleri'nde bölününce yeni parti ayrı kimlikle açılır; adıma bildirilen bekleme üst emrin adım kimliğinde kalır.
   Beklemenin nedeni (malzeme yok, kişi yok) adıma aittir: partinin aynı adımı da o andan önce başlayamaz. Partinin kendi geçerli beklemesi
   varsa o geçer; en yakın üst emrin kaydı okunur. Üst emrin adımı bittiyse ya da üst emir kapandıysa neden kalkmıştır, bekleme geçmez
   (başlamış adımın kaydını stKur zaten saymaz). Partinin biten ya da işlemediği (kol dışı) adımına bekleme yazılmaz. Ek süre bildirildiği
   emirde kalır: hangi partide harcanacağı bilinmez. */
function ustBeklemesiUygula(st, b) {
  const kendi = Object.assign({}, st.adimBekle), idler = Object.keys(kendi);
  for (const s of st.D.siparisler || []) {
    /* "Partiyi böl" ölçümünün partisi ('emir/1') bölünen emrin üst bağını taşır. */
    const kok = String(s.id).split('/')[0], gorulen = new Set([kok]);
    for (let p = b.ust[kok]; p != null && !gorulen.has(p); p = b.ust[p]) {
      gorulen.add(p);
      if (b.siparis[p]) continue;
      for (const id of idler) {
        if (!id.startsWith(p + '.') || b.adim[id]) continue;
        const hedef = s.id + '.' + id.slice(p.length + 1);
        if (st.adimBekle[hedef] || b.adim[hedef] || (b.kolDisi && b.kolDisi[hedef]) || (st.gercek[hedef] && st.gercek[hedef].S != null)) continue;
        beklemeKoy(st, hedef, kendi[id].kadar);
      }
    }
  }
}
/* Bekleme kilitli saatten sonra bitiyorsa kilit bu hesapta uygulanmaz (kayıttaki kilit durur; motor uyarı yazar): kilit beklemeyi
   sessizce ezmesin. */
function beklemeKoy(st, id, k) {
  (st.adimBekle = st.adimBekle || {})[id] = { kadar: k };
  const lk = st.locks && st.locks[id];
  if (lk && isFinite(+lk.S) && k > +lk.S + 1e-9) { delete st.locks[id]; (st.beklemeKilit = st.beklemeKilit || []).push(id); }
}
/* Başlamış adımlar (391 a): kalanın tek kaynağı sunucudur (durum.calisanAdimlar, anahtar "emir no|OP no"). Anahtar planın işlem kimliğine
   (sipariş.adım) kayıttaki emir ve rota adımından çevrilir; karşılığı olmayan adım (rotasız emir, emirde değişen adım) gelmez. Saatler
   terminalin gerçek saatleridir: sayfanın "şimdi"si (stOf now) planın başlangıç günü 07:00'de sabit kalır, ona bağlanan kalan gerçek
   kullanımda yanlış bitiş verirdi. Kalan sunucunun sayım anından (yoksa başlamadan) yürür (motor kalanBitis ile aynı anlam).
   Dönen: işlem kimliği -> { m, S, kalan (saat, verimli), sayim, n (sağlam), A (adım adedi), gecmis (5616) }. */
function kalanKaydi(c, saat, now) {
  const S = saat(c.baslangic) ?? now, sayim = saat(c.sayimAni), g = c.gecmisCalisma;
  return { S, kalan: Math.max(0, +c.kalanVerimliDk || 0) / 60, sayim: sayim == null ? S : Math.max(S, sayim),
    /* 5616: sayım bugünden önceyse tezgâhın o günden bugüne kadarki çalışması (motor kalanBitis) */
    ...(g ? { gecmis: { bugun: saat(g.bugun), araliklar: g.araliklar.map(x => [saat(x.baslangic), saat(x.bitis)]) } } : {}) };
}
function tmiCalisanlar(durum, st, D, now) {
  const liste = durum && Array.isArray(durum.calisanAdimlar) ? durum.calisanAdimlar : null; if (!liste) return null;
  const opOf = tmiIslemler(st, D);
  const saat = an => tmiSaat(D, an);
  const y = {};
  for (const c of liste) {
    const id = opOf[c.anahtar]; if (!id) continue;
    /* 3681: bölünmüş adımın pay ilerlemesi (tezgâh -> payın sayımı; kişi payı kisi-<id>); sunucu çözücüsü bağlı değilse yoktur */
    const paylar = Array.isArray(c.paylar) && c.paylar.length ? Object.fromEntries(c.paylar.map(p => [p.kisiId != null ? 'kisi-' + p.kisiId : String(p.makineId), Math.max(0, +p.sayilan || 0)])) : null;
    y[id] = { m: c.makineId, ...kalanKaydi(c, saat, now), n: c.saglam, A: c.adet, sayimAni: c.sayimAni, ...(paylar ? { paylar } : {}) };
  }
  return y;
}
/* Ürün, malzeme, rota ve emrin sahibi Malzemeler, Rota ve Üretim Emirleri'dir. Reçete ve Rota çerçevesi bunları kayda yazmaz (kayıtta
   bağlanmadan önceki yerel emirler kalır, kart #1185); planlama sayfası da sunucu çözücüsü de kaynak okumasındaki güncel dilimleri kaydın
   üstüne koyar (13.1: sonradan açılan emir plana girer). Okunamayan dilim (yetki yok) kayıttaki gibi kalır. Biten ve iptal edilen emir
   (iptal işaretiyle, 1892 b) çalışmada kalır, motorun girdisinden düşer (tmiBitenler). Tezgâh, ürün ve emrin motor ayarları (plan alt nesnesi) önce açık çalışmadan (planlama sayfasının düzenlediği), yoksa
   kayıttan alınır. */
function sunucuKaydi(kayit, durum, D0, bugun) {
  const k = rrKopya(kayit && kayit.items ? kayit : TMI_BOS_KAYIT);
  const d = durum || {};
  const urun0 = id => ((D0 && D0.urunler) || []).find(u => String(u.id) === id) || null;
  /* 5528: eski rotalı emrin kaydı (asil) motor ayarını (ağırlık, aile, aparat) her okumada ürünün kendisinden alır: ayar yalnız ürüne yazılır.
     Adımın ayarı aynı operasyonun adımındandır; anahtarı ve bağları kaydın kendi rotasına çevrilir. */
  const asilOf = new Map((Array.isArray(d.items) ? d.items : []).flatMap(s => (s.asil ? [[s.id, s.asil]] : [])));
  const kayittaki = (id, s) => ((((kayit && kayit.routes) || {})[id] || {}).steps || []).find(s) || null;
  const asilAdimAyari = (id, adimlar, s) => {
    const seq = s.asilSeq; if (seq == null) return undefined;
    const u = urun0(id), p = (u && (u.rota || []).find((x, j) => rrSeq(x, j) === seq)) || (kayittaki(id, x => x.seq === seq) || {}).plan; if (!p) return undefined;
    const bag = (p.bag || []).flatMap(([q, ...e]) => { const t = adimlar.find(x => x.asilSeq != null && String(x.asilSeq) === String(q)); return t ? [[String(t.seq), ...e]] : []; });
    return Object.assign({}, p, { k: String(s.seq) }, p.bag ? { bag } : {});
  };
  const maliyet = id => { const g = d.maliyet && d.maliyet.malzeme && d.maliyet.malzeme[id]; return g && g.paraBirimi === 'TRY' ? Number(g.birimMaliyet) : null; };
  if (Array.isArray(d.items)) {
    const eski = new Map((k.items || []).map(x => [String(x.id), x]));
    k.items = d.items.map(s => {
      const kendi = s.asil || s.id, o = eski.get(kendi) || {};
      const plan = urun0(kendi) || o.plan;
      return Object.assign({}, o, s.asil ? { asil: s.asil } : {}, { id: s.id, code: s.code, name: s.name, type: s.type, unit: s.unit || '', cost: maliyet(kendi), stock: s.stock == null ? null : s.stock, disarida: s.disarida }, plan ? { plan } : {});
    });
  }
  if (Array.isArray(d.opdefs)) k.opdefs = d.opdefs.map(s => ({ id: s.id, code: s.code, name: s.name }));
  if (d.routes && Array.isArray(d.routeRevs)) {
    k.routes = Object.assign({}, k.routes || {});
    for (const id of new Set(d.routeRevs.map(r => r.itemId))) {
      const r = d.routes[id]; if (!r) { delete k.routes[id]; continue; }
      const u = urun0(id);
      const steps = (r.steps || []).slice().sort((p, q) => p.seq - q.seq).map(s => {
        /* çerçevenin süre kuralı (sureNormalle): çevrim işlem + değişim; işlem yoksa birim süre */
        const sayi = v => typeof v === 'number' && isFinite(v) && v >= 0 ? v : null;
        const proc = s.proc === undefined ? (sayi(s.cycle) || 0) : sayi(s.proc), chg = s.proc === undefined ? null : sayi(s.chg);
        const plan = asilOf.has(id) ? asilAdimAyari(asilOf.get(id), r.steps || [], s)
          : (u && (u.rota || []).find((x, j) => rrSeq(x, j) === s.seq)) || (kayittaki(id, x => x.id === s.id) || {}).plan;
        return Object.assign({}, s, { proc, chg, cycle: (proc || 0) + (chg || 0), depQty: s.depQty > 0 ? s.depQty : 1, minLot: s.minLot || 0, alts: (s.alts || []).slice(), altTimes: Object.assign({}, s.altTimes || {}), ins: (s.ins || []).map(x => ({ itemId: x.itemId, qty: x.qty })) }, plan ? { plan } : {});
      });
      k.routes[id] = { base: (k.routes[id] && k.routes[id].base) || 1, steps };
    }
  }
  const e = d.emirler;
  if (e && Array.isArray(e.orders)) {
    /* başlangıcı olmayan emir bugünden başlar; teslimi olmayanın termini yoktur (kural 5): bugüne bitmiş sayılıp "gecikiyor" görünmez */
    const sip0 = id => ((D0 && D0.siparisler) || []).find(s => String(s.id) === id) || null;
    const eskiEmir = new Map((k.orders || []).map(x => [String(x.id), x]));
    /* 4361: partilere dağıtılmış ana emir (üst kayıt) ve adedi olmayan emir plana girmez: üretimi partilerdedir, adımları tezgâh tutmasın */
    k.orders = e.orders.filter(x => x.ustKayit !== true && +x.qty > 0).map(x => {
      const plan = sip0(x.id) || (eskiEmir.get(x.id) || {}).plan;
      /* 678 a: başlangıcı olmayan emir bugünün başından serbesttir; ilk vardiyanın saati (kayıtta takvim yokken 08:00) beklenmez */
      return Object.assign({ id: x.id, no: x.no, itemId: x.itemId, qty: x.qty, start: x.start || bugun, due: x.due || null, priority: x.priority, status: x.status, note: x.note || '', sunucu: true }, x.start ? {} : { serbestSaat: '00:00' }, plan ? { plan } : {},
        /* 1476-D: düğüm siparişinin motor ayarı da (sayfanın düzenlediği) açık çalışmadan, aynı kimlikle korunur */
        Array.isArray(x.dugumler) && x.dugumler.length ? { dugumler: x.dugumler.map(d => { const p = sip0(dugumSipId(x, d.dugum)); return p ? Object.assign({}, d, { plan: p }) : d; }) } : {},
        /* 4498 D2: 4309 alt emrinin tüketen adımı (montaj bağı) */
        x.besleme ? { besleme: x.besleme } : {});
    });
    k.opYer = e.opYer || {}; k.opBitenYer = e.opBitenYer || {};
  }
  return k;
}

/* Kayıttan çalışma verisi (D): kaynak okuması varsa tezgâh, kişi, takvim, fason firma ve adım adedi ondan; yoksa kayıttaki gibi.
   D0 açık çalışmanın verisidir: başlangıç ve motor ayarları (plan alt nesnesi) aynı kimlikte korunur. */
function tmiCevir(st, kaynak, D0, bugun) {
  const k = kaynak && kaynak.durum ? kaynak : null;
  /* rota ve emir no'su sunucunun kaydındandır: kayıttaki emirler bağlanmadan önceki yerel emirler olabilir, "emir no|OP" eşlenmez */
  const sk = k ? sunucuKaydi(st, k.durum, D0, bugun || duvarSaati(Date.now()).slice(0, 10)) : st;
  const D = rrCevir(k ? tmiKaynakIle(sk, k, D0) : st);
  if (!D.meta && D0 && D0.meta) D.meta = rrKopya(D0.meta);
  tmiTabanKur(D, bugun);
  const firmalar = k && k.durum.fasonFirms;
  if (Array.isArray(firmalar)) D.fasoncular = tmiFasoncular(sk, firmalar, D, D0);
  const adet = tmiAdimAdetleri(k && k.durum, sk, D); if (adet) D.opAdet = adet;
  const numune = tmiNumuneler(k && k.ek, sk, D); if (numune) D.opNumune = numune;
  const lotlu = tmiLotluAdimlar(k && k.ek, sk, D, D0); if (lotlu) D.opLotlu = lotlu;
  if (k && Array.isArray(k.durum.stations)) tmiOperatorOrani(D.tezgahlar, k.durum.stations);
  const kp = k && k.ek && k.ek.kapasite;
  if (kp && Array.isArray(kp.kisiler)) D.devamsizlik = tmiDevamsizlik(D0 ? D0.devamsizlik : D.devamsizlik, kp.kisiler);
  const sa = k && k.ek && k.ek.acikSiparisler;
  if (Array.isArray(sa)) { const y = tmiSatinalma(D0 ? D0.satinalma : D.satinalma, sa); if (y) D.satinalma = y; }
  if (Array.isArray(D.malzemeler)) tmiTerminler(D.malzemeler, k && k.ek ? k.ek.tedarikTerminleri : null, D0 ? D0.malzemeler : null);
  if (k && k.ek && 'malzemeFiyatlari' in k.ek && Array.isArray(D.malzemeler)) tmiFiyatlar(D.malzemeler, k.ek.malzemeFiyatlari);
  if (k && k.ek && 'siparisBedelleri' in k.ek && Array.isArray(D.siparisler)) tmiSiparisBedelleri(D.siparisler, k.ek.siparisBedelleri);
  if (k && k.ek && 'mrpEksikleri' in k.ek && Array.isArray(D.malzemeler)) tmiMrpEksikleri(D.malzemeler, k.ek.mrpEksikleri);
  const ik = k && k.ek && k.ek.ikincil;
  if (ik && Array.isArray(ik.kaynaklar)) D.ikincilKaynaklar = tmiIkincilKaynaklar(ik.kaynaklar);
  if (ik && ik.istekler && typeof ik.istekler === 'object') D.opKaynak = tmiOpKaynak(ik.istekler, sk, D);
  if (k) tmiDonemler(D, k);
  return D;
}
/* 4931: vardiya düzeninin ileri dönemleri ve dünü (ek.takvim.donemler, dunkuDuzen), motorun okuduğu biçimde (engine.js donemSecici). Tezgâhın
   haftası iş merkezinin o dönemdeki haftası, kendi listesi atölyeyi izliyorsa dönemin bütün vardiyaları, elle daraltıldıysa kendisidir. Değişiklik
   yoksa alan yazılmaz. Okunamayan dilimde (yetki yok) alan çalışmadaki gibi kalır (kaynakBirlestir). */
function donemlerOkunur(kaynak) {
  const d = kaynak.durum, tk = kaynak.ek && kaynak.ek.takvim;
  return !!tk && Array.isArray(d.wcs) && Array.isArray(d.stations) && Array.isArray(d.machines) && Array.isArray(d.people);
}
function tmiDonemler(D, kaynak) {
  if (!donemlerOkunur(kaynak)) return;
  delete D.donemler; delete D.dunkuDuzen;
  const tk = kaynak.ek.takvim, merkezler = kaynak.durum.wcs.filter(w => w.aktif !== false).map(w => String(w.id));
  const merkezi = new Map(kaynak.durum.stations.map(s => [String(s.id), String(s.wcId)]));
  const kur = y => {
    const vardiyalar = y.vardiyalar.map(v => ({ id: v.id, bas: v.start, bit: v.end, molalar: (v.breaks || []).map(b => ({ bas: b.start, bit: b.end })) })), sira = new Map(vardiyalar.map((v, i) => [v.id, i]));
    const sirali = l => [...new Set(l)].filter(id => sira.has(id)).sort((a, b) => sira.get(a) - sira.get(b));
    const haftasi = m => Object.fromEntries(RR_GUN_SIRA.map(g => [g, sirali(((y.hafta || {})[m] || {})[RR_GUN[g]] || [])]));
    const hafta = new Map(merkezler.map(m => [m, haftasi(m)]));
    const vardiyasi = p => (y.kisiVardiyasi || {})[p] || '';
    const kendi = t => { const k = /^kisi-([^-]+)/.exec(String(t.id)); return k ? (vardiyasi(k[1]) ? [vardiyasi(k[1])] : []) : t.vardiyalar && rrEsit(t.vardiyalar, t.vardiyalarIst) ? vardiyalar.map(v => v.id) : t.vardiyalar; };
    return {
      ilkGun: y.ilkGun, vardiyalar, calismaGunleri: Object.fromEntries(RR_GUN_SIRA.map(g => [g, sirali(merkezler.flatMap(m => hafta.get(m)[g]))])),
      tezgahlar: Object.fromEntries((D.tezgahlar || []).map(t => { const h = hafta.get(merkezi.get(String(t.grup))), v = kendi(t); return [t.id, { ...(h ? { hafta: h } : {}), ...(v ? { vardiyalar: v } : {}) }]; })),
      personel: Object.fromEntries((D.personel || []).map(p => [p.id, vardiyasi(p.id)])),
    };
  };
  if (Array.isArray(tk.donemler) && tk.donemler.length) D.donemler = tk.donemler.map(kur);
  if (tk.dunkuDuzen) D.dunkuDuzen = kur(tk.dunkuDuzen);
}
/* Kaydın düzenini bugüne ilerletir (kopya): ilk günü gelen dönem bugünün düzeni olur, değişim günü bugünse eski düzen dünün düzenidir, günü geçen
   dün düşer. Yalnız karşılaştırma içindir: düzen günü gelince değişen kayıt planı eskitmez, çünkü plan o günü zaten yeni düzenle hesaplamıştır. */
function duzenIlerlet(D0, bugun) {
  const D = rrKopya(D0), gelen = (D.donemler || []).filter(y => y.ilkGun <= bugun).pop();
  if (D.dunkuDuzen && gunFarki(D.dunkuDuzen.ilkGun, bugun) !== 1) delete D.dunkuDuzen;
  if (!gelen) return D;
  const kalan = D.donemler.filter(y => y.ilkGun > bugun), dun = gunFarki(gelen.ilkGun, bugun) !== 0 ? null
    : D.donemler.filter(y => y.ilkGun < bugun).pop() || { vardiyalar: D.vardiyalar, calismaGunleri: D.calismaGunleri,
      tezgahlar: Object.fromEntries((D.tezgahlar || []).map(t => [t.id, { ...(t.hafta ? { hafta: t.hafta } : {}), ...(t.vardiyalar ? { vardiyalar: t.vardiyalar } : {}) }])),
      personel: Object.fromEntries((D.personel || []).map(p => [p.id, p.vardiya || ''])) };
  const vardiyalari = l => l.map(({ id, bas, bit, molalar }) => ({ id, bas, bit, molalar: molalar || [] }));
  if (dun) D.dunkuDuzen = { ...dun, vardiyalar: vardiyalari(dun.vardiyalar || []), ilkGun: new Date(Date.parse(bugun) - 86400000).toISOString().slice(0, 10) };
  delete D.donemler; if (kalan.length) D.donemler = kalan;
  D.vardiyalar = gelen.vardiyalar.map(v => Object.assign({}, (D.vardiyalar || []).find(x => x.id === v.id) || {}, v));
  D.calismaGunleri = gelen.calismaGunleri;
  for (const t of D.tezgahlar || []) {
    const y = (gelen.tezgahlar || {})[t.id]; if (!y) continue;
    if (t.vardiyalarIst !== undefined && rrEsit(t.vardiyalar, t.vardiyalarIst)) t.vardiyalarIst = gelen.vardiyalar.map(v => v.id);
    if (y.hafta) t.hafta = y.hafta; else delete t.hafta;
    if (y.vardiyalar) t.vardiyalar = y.vardiyalar; else delete t.vardiyalar;
  }
  for (const p of D.personel || []) p.vardiya = kisiVardiyasi(gelen, p);
  /* bugün ve sonrasında vardiyası kalmayan kişinin el tezgâhı kaynakta artık kurulmaz; kapalı tezgâhın düşmesi plan için değişiklik değildir */
  const biten = new Set((D.tezgahlar || []).filter(t => String(t.id).startsWith(KISI_TEZGAH_ONEKI) && [t, ...kalan.map(y => tezgahDuzeni(y, t))].every(y => y.vardiyalar && !y.vardiyalar.length)).map(t => t.id));
  if (biten.size) {
    D.tezgahlar = D.tezgahlar.filter(t => !biten.has(t.id));
    for (const y of [...kalan, ...(D.dunkuDuzen ? [D.dunkuDuzen] : [])]) for (const id of biten) if (y.tezgahlar) delete y.tezgahlar[id];
    for (const p of D.personel || []) if (p.makineler) p.makineler = p.makineler.filter(id => !biten.has(id));
    for (const u of D.urunler || []) for (const r of u.rota || []) if (r.tezgahlar) r.tezgahlar = r.tezgahlar.filter(t => !biten.has(t.id));
  }
  return D;
}
/* 3199 (A + D): ikincil kaynağın tek kaynağı sunucudur (plan/girdi/ikincil.ts). Kesinti anı motorun duvar saatine çevrilir (parseT okur).
   Okunamayan dilim (yetki yok: null) alanı yazmaz; açık çalışmadaki gibi kalır (kaynakBirlestir). */
function tmiIkincilKaynaklar(l) {
  return l.map(k => Object.assign({}, k, { kesintiler: (k.kesintiler || []).map(x => ({ neden: x.neden, bas: duvarSaati(x.bas), bit: duvarSaati(x.bit), adet: x.adet })).filter(x => x.bas && x.bit) }));
}
/* Adımın isteği "emir no|OP no" anahtarıyla gelir, planın işlem kimliğine (sipariş.adım) adım adedi gibi çevrilir (tmiIslemler). */
function tmiOpKaynak(istekler, st, D) {
  const opOf = tmiIslemler(st, D); const y = {};
  for (const [k, l] of Object.entries(istekler)) if (opOf[k] && Array.isArray(l) && l.length) y[opOf[k]] = l.map(x => ({ kart: String(x.kart), adet: +x.adet || 1, asama: x.asama === 'isleme' ? 'isleme' : 'ayar_isleme', ...(x.tur === 'aparat' || x.tur === 'takim' || x.tur === 'olcu' ? { tur: x.tur } : {}) }));
  return y;
}
/* B-2483-67: siparişi verilmemiş eksik malzemenin tek kuralı sunucudadır (plan/mrp-kurallar.ts: emrin brüt kopyası, adım ve bileşen firesi,
   verilen sarf düşülür). Kaynak okuması malzeme başına eksiği verirse (mrpEksikleri [{ kod, eksik }]; eksik null = hesaplanamadı) malzemede
   mrpEksik olarak durur ve motor (durum.js tmEksikYaz) kendi brüt hesabı yerine onu kullanır. Listede olmayan malzemenin eksiği 0'dır;
   okunamadıysa (null) alan yazılmaz, motor kendi hesabıyla sürer. */
function tmiMrpEksikleri(malzemeler, l) {
  for (const m of malzemeler) delete m.mrpEksik;
  if (!Array.isArray(l)) return;
  const E = new Map(l.map(x => [String(x.kod), x.eksik == null || !isFinite(+x.eksik) ? null : Math.max(0, +x.eksik)]));
  for (const m of malzemeler) m.mrpEksik = E.has(m.kod) ? E.get(m.kod) : 0;
}
/* 1280 a, 1329: ham malzemenin birim fiyatı Finans'ta girilen birim maliyettir (4675), yoksa Satın Alma'nın alış ortalaması, yoksa kg fiyatından tahmini (fiyatTahmini), yoksa null
   (bilinmez; sıfır sayılmaz). kgRef Satın Alma'nın geçerli kg fiyatı ve tarihidir, yalnız başvuru. Her okumada yeniden kurulur; okunamadıysa
   (null: maliyeti görmeyen) önceki kayıttaki fiyat da taşınmaz, alanlar boştur. Alanı hiç taşımayan ek (fiyatı okumayan eski çağıran)
   malzemenin kaynaktan gelen fiyatını değiştirmez. */
function tmiFiyatlar(malzemeler, l) {
  const F = new Map((Array.isArray(l) ? l : []).map(x => [String(x.kod), x]));
  for (const m of malzemeler) {
    delete m.fiyatTahmini; delete m.kgRef;
    const x = F.get(m.kod), kg = x && x.kg;
    const kesin = !x ? null : x.finansFiyati != null ? x.finansFiyati : x.alisFiyati != null ? x.alisFiyati : null;
    const tahmini = kesin != null ? null : kg && kg.tlBirimFiyati != null ? kg.tlBirimFiyati : null;
    m.birimFiyat = kesin != null ? kesin : tahmini;
    if (tahmini != null) m.fiyatTahmini = true;
    if (kg) m.kgRef = { kalite: kg.kaliteKodu, form: kg.form, tarih: kg.gecerlilik, tlKg: kg.tlKgFiyati, kgFiyati: kg.kgFiyati, paraBirimi: kg.paraBirimi };
  }
}
/* 1460 a, 1461 a: emrin geliri (TL) ve gecikme cezası (günlük oran ve tavan, tutarın yüzdesi) siparişindendir; sayfada elle girilen gelir
   ve günlük TL ceza (cezaGun) bunlara yer verir. l emir kimliğinden değerlere: listedeki emrin değeri yazılır (bilinmeyen null), listede
   olmayan sipariş (sayfanın kendi denemesi) dokunulmaz. l null ise emirler okunamamıştır: önceki kayıttaki değer taşınmaz, alanlar boştur.
   Alanı hiç taşımayan ek (eski çağıran) dokunmaz. */
function tmiSiparisBedelleri(siparisler, l) {
  const sayi = v => (v == null || !isFinite(+v) ? null : +v);
  for (const s of siparisler) {
    if (l && !Object.prototype.hasOwnProperty.call(l, s.id)) continue;
    const x = l ? l[s.id] : null;
    s.gelir = sayi(x && x.gelir); s.cezaOran = sayi(x && x.cezaOran); s.cezaTavan = sayi(x && x.cezaTavan); s.cezaGun = null;
  }
}
/* 561 1 b: TMI'de tezgâhın operatör oranı istasyonun plan ayarıdır (çalışan bir makinenin istediği operatör; "bir operatör en çok N
   tezgâh" 1/N yazar). Planlamada girilmez: kaynak okundukça istasyonunkiyle yazılır; istasyonu okunmayan tezgâhta oran 1 sayılır. */
function tmiOperatorOrani(tezgahlar, istasyonlar) {
  const O = new Map(istasyonlar.map(x => [String(x.id), x.opPer]));
  /* 1952: kişinin el tezgâhının operatörü yalnız kişinin kendisidir; istasyonun operatör oranı ona uygulanmaz */
  for (const m of tezgahlar || []) { const v = O.get(String(m.grup)); m.opOran = String(m.id).startsWith(KISI_TEZGAH_ONEKI) ? 1 : v == null || !isFinite(+v) ? 1 : +v; }
}
/* 533 a: Satın Alma'nın tedarik termini malzemede durur (saTermin 'GGGG-AA-GG' ya da null; saSurum yazma ucunun sürümü). Okunamadıysa
   (null) açık çalışmadaki değer kalır; satırı olmayan malzemede alan yoktur (termin bekleniyor). */
function tmiTerminler(malzemeler, l, eski) {
  const T = Array.isArray(l) ? new Map(l.map(x => [String(x.kod), x])) : null;
  const E = new Map((eski || []).map(m => [m.kod, m]));
  for (const m of malzemeler) {
    delete m.saTermin; delete m.saSurum; delete m.saAciklama;
    const x = T ? T.get(m.kod) : E.get(m.kod);
    if (!x) continue;
    const termin = T ? x.termin : x.saTermin, surum = T ? x.surum : x.saSurum, aciklama = T ? x.aciklama : x.saAciklama;
    if (surum == null) continue;
    Object.assign(m, { saTermin: termin || null, saSurum: surum }, aciklama ? { saAciklama: aciklama } : {});
  }
}
/* 525 1 a: satın almanın açık siparişi (kalan miktar, beklenen teslim) motorda satın alma satırıdır. Sunucudan gelen satır işaretlidir ve
   her okumada yeniden kurulur; planlamacının sayfada verdiği sipariş satırı kalır. Teslim günü yoksa geliş boştur: durum.js tmUygula
   termini olmayan satır gibi tahmin eder. Sunucu satırı hiç yoksa ve gelmediyse alan değişmez (null). kim: gelişin Satın Alma'daki kararlı
   anahtarı (3369); plan kaydı siparişi bununla anar, tedarikçi adı çalışmaya yazılmaz. */
function tmiSatinalma(eski, l) {
  const elle = (eski || []).filter(p => !p.sunucu);
  if (!l.length && elle.length === (eski || []).length) return null;
  return [...elle, ...l.map(x => ({ kod: String(x.kod), miktar: +x.miktar, gelis: x.tarih ? x.tarih + ' 08:00' : null, tedarikci: '', no: x.siparisNo, sunucu: true, ...(x.satir != null ? { kim: x.satir } : {}) }))];
}
/* 13.4: kişinin onaylı izni (İK, Vardiya'nın kişi takvimiyle; /recete-rota/kapasite izinli günleri) motorda devamsızlıktır. Sunucudan
   gelen gün işaretlidir ve her okumada yeniden kurulur; planlamacının elle girdiği devamsızlık kalır. */
function tmiDevamsizlik(eski, kisiler) {
  const elle = (eski || []).filter(d => !d.sunucu);
  const elleGun = new Set(elle.map(d => (d.personel || d.kisi) + '@' + d.gun));
  const yeni = [];
  for (const p of kisiler) for (const gun of p.izinli || []) if (!elleGun.has(p.id + '@' + gun)) yeni.push({ personel: String(p.id), gun, sunucu: true });
  return [...elle, ...yeni];
}

/* ürünler de: rota adımının tezgâh listesi makinelerden kurulur (rrCevir grupMak), makine gelince adımlar yeniden kurulmalı. Malzeme ve
   sipariş kaynak okumasındaki sunucu kayıtlarındandır (sunucuKaydi). */
const TMI_KAYNAK_ALANLARI = ['tezgahlar', 'personel', 'vardiyalar', 'calismaGunleri', 'tatiller', 'urunler', 'malzemeler', 'siparisler', 'fasoncular', 'opAdet', 'opNumune', 'opLotlu', 'devamsizlik', 'satinalma', 'ikincilKaynaklar', 'opKaynak'];
/* Değeri olmayınca alanı hiç yazılmayan kaynak alanları (4931): kaynak okunduysa eksik alan 'yok' demektir, çalışmadakini siler. */
const TMI_DONEM_ALANLARI = ['donemler', 'dunkuDuzen'];
/* Kaynaklar açık çalışmaya (D0) yalnız bu alanlarla girer: kaydın geri kalanı ve kaydedilmemiş plan ayarları olduğu gibi kalır. Dönen: değişen alanlar. */
function kaynakBirlestir(D0, kayit, kaynak, bugun) {
  const D = tmiCevir(kayit && kayit.items ? kayit : TMI_BOS_KAYIT, kaynak, D0, bugun);
  /* sipariş önceliği sayfada ağırlıktan hesaplanır (durum.js agHazirla, her st kurulumunda S.D'ye yazar): iki taraf aynı hesaptan
     geçmeden karşılaştırılırsa sunucunun önceliği her açılışta değişmiş görünür, sayfa ortak kayda yazar (aynı anda açana çakışma) */
  let D0k = D0;
  if (typeof agHazirla === 'function' && Array.isArray(D.siparisler)) {
    agHazirla(Object.assign({}, D0, ...TMI_KAYNAK_ALANLARI.filter(a => D[a] !== undefined).map(a => ({ [a]: D[a] }))));
    D0k = rrKopya(D0); agHazirla(D0k);
  }
  /* Okuyanın göremediği dilim (yetki yok: null) boş liste sayılırsa tezgâh ve kişinin plan ayarları (verim, vardiya, ...) ve adımların tezgâh
     süreleri açık çalışmadan silinir, sayfa kaydedince kalıcı olur. O dilimden kurulan alan çalışmadaki gibi kalır; görebilen açınca yenilenir. */
  const d = (kaynak && kaynak.durum) || {};
  const kayittaVar = k => !!kayit && Array.isArray(kayit[k]) && kayit[k].length > 0;
  const okunamayan = new Set([
    ...(Array.isArray(d.machines) && Array.isArray(d.stations) || kayittaVar('machines') ? [] : ['tezgahlar', 'urunler']),
    ...(Array.isArray(d.people) || kayittaVar('people') ? [] : ['personel']),
  ].filter(a => Array.isArray(D0[a])));
  /* B-2499-1: malzemenin saSurum'u Satın Alma termin satırının yazma sürümüdür, plan girdisi değil: plan her kayıtta termin satırı açıp
     sürümü artırdığı için kaynak değişikliği sayılırsa her "Planı kur"dan sonra plan güncel değil görünür. Karşılaştırmada dışarıda kalır;
     ekran termin yazarken güncel sürümü ister, alan yine yenilenir. B-2500-4: terminsiz satır (saTermin null) ile satırın olmaması motor için
     aynıdır (durum.js tmSaTermin yalnız metni okur); ilk termin satırı açılınca "boş → boş" farkı sayılmaz. */
  const surumsuz = (a, v) => a === 'urunler' ? kimliksizUrunler(v) : a === 'siparisler' && bedelsiz && Array.isArray(v) ? v.map(x => { if (!x || typeof x !== 'object') return x; const r = Object.assign({}, x); for (const f of BEDEL_ALANLARI) delete r[f]; return r; }) : a === 'malzemeler' && Array.isArray(v) ? v.map(m => { if (!m || typeof m !== 'object') return m; const { saSurum, ...r } = m; if (r.saTermin == null) delete r.saTermin; if (fiyatsiz) for (const f of FIYAT_ALANLARI) delete r[f]; return r; }) : v;
  /* Siparis bedelini goremeyen okuyucuda kaynak bedeli null verir, kayitta ise fiyat goren kisinin yazdigi deger kalir (yazma onu korur):
     karsilastirmada bedel alanlari sayilmazsa her acilis plani "degisti" diye eskitir ve veri surumunu artirir. */
  const bedelsiz = kaynak && kaynak.ek && kaynak.ek.siparisBedeliGizli === true;
  /* Malzeme fiyatını göremeyen okuyucuda da aynıdır: fiyat listesi null gelir, kayıttaki fiyat fiyat görenin yazdığıdır. */
  const fiyatsiz = kaynak && kaynak.ek && kaynak.ek.malzemeFiyatlari === null;
  const FIYAT_ALANLARI = ['birimFiyat', 'fiyatTahmini', 'kgRef'];
  const BEDEL_ALANLARI = ['gelir', 'cezaOran', 'cezaTavan', 'cezaGun'];
  /* 5557: ürünü okunamayan siparişin rotası da çalışmadaki kalır; yeni rota kaydına bağlansa ürünü bulunmaz, ayarları sonradan eşlenemezdi */
  if (okunamayan.has('urunler') && Array.isArray(D.siparisler)) {
    const eski = new Map((D0k.siparisler || []).map(x => [String(x.id), x]));
    D.siparisler = D.siparisler.map(x => { const e = eski.get(String(x.id)); return e && e.urun !== x.urun ? rrKopya(e) : x; });
  }
  const uygun = TMI_KAYNAK_ALANLARI.filter(a => D[a] !== undefined && !okunamayan.has(a) && !rrEsit(D[a], D0k[a]));
  if (donemlerOkunur(kaynak) && !okunamayan.size) uygun.push(...TMI_DONEM_ALANLARI.filter(a => !rrEsit(D[a] ?? null, D0k[a] ?? null)));
  const D0i = D0k.donemler || D0k.dunkuDuzen ? duzenIlerlet(D0k, bugun || duvarSaati(Date.now()).slice(0, 10)) : D0k;
  const alanlar = uygun.filter(a => !rrEsit(surumsuz(a, D[a]) ?? null, surumsuz(a, D0i[a]) ?? null));
  for (const a of uygun) if (D[a] === undefined) delete D0[a]; else D0[a] = D[a];
  if (alanlar.length) tmiTabanKur(D0, bugun);
  return alanlar;
}
/* Sayım yalnız o adımın çubuğunu günceller, başka iş yerinden oynamaz (prototip zz34); plan eskimez. Planlamacının elle girdiği gerçekleşen
   sunucunun başlamış dediği adımda sunucununkiyle değişir; sunucunun artık başlamış demediği adımın sunucu kaydı silinir. y: tmiCalisanlar,
   cx: çalışmanın derlenmiş hâli (tezgâh pencereleri). S.gercek ve S.plan yerinde güncellenir. */
/* 3681 (Risk S1, N1): bölünmüş adımda sunucunun kalanı adımın bütünüdür; kayıtlı plandaki çalışan payın bitişi derlemedeki gibi payın kalan adedine
   oranlanır (payKalani). Dönen: oranlı gerçekleşen kayıt ve payların yeni sayılan/kalanı (kayıtlı planın pay alanları buna göre yenilenir). */
/** @param {any} S @param {string} id @param {any} o @param {any} yeni @param {string} m @returns {{yeni:any,paylar:any[]|null}} */
function bolunmusKalan(S, id, o, yeni, m) {
  const kayit = S.elleBol && S.elleBol[id];
  if (!o || !(o.parca > 0) || o.bolToplam == null || !Array.isArray(kayit)) return { yeni, paylar: null };
  const r = /** @type {any} */ (elleBolCoz(kayit, o.bolToplam, kayit.map(x => ({ id: x.m })), { S: yeni.S, m, n: yeni.n, paylar: yeni.paylar }, String));
  const ep = r && r.paylar && r.paylar[0]; if (!ep) return { yeni, paylar: null };
  return { yeni: yeni.kalan == null || !isFinite(+yeni.kalan) ? yeni : { ...yeni, kalan: payKalani(yeni.kalan, o.bolToplam, yeni.n, ep.kalan) }, paylar: r.paylar };
}
/* Kayıtlı plandaki payların (id, id~2...) sayılan ve kalanı tezgâh eşlemesiyle yenilenir; canlıya pay adedi sayılan + kalan gider. */
/** @param {any} ops @param {string} id @param {any[]} paylar */
function payKayitlariniYenile(ops, id, paylar) {
  const yeni = { ...ops };
  for (const k of Object.keys(ops)) {
    if (k !== id && !k.startsWith(id + '~')) continue;
    const r = ops[k]; if (!r || !r.pay) continue;
    const ep = paylar.find(x => String(x.m) === String(r.m)); if (!ep) continue;
    const { sayilan, ...pay } = r.pay;
    yeni[k] = { ...r, pay: { ...pay, kalan: ep.kalan, ...(ep.sayilan > 0 ? { sayilan: ep.sayilan } : {}) } };
  }
  return yeni;
}
/** @param {any} [S] @param {any} [y] @param {Derleme} [cx] */
function calisanBirlestir(S, y, cx) {
  const g = clone(S.gercek || {}); let degisti = false; const yeniSapma = [];
  for (const id of Object.keys(g)) if (g[id] && g[id].sunucu && !y[id]) { delete g[id]; degisti = true; }
  for (const [id, a] of Object.entries(y)) {
    const r = S.plan && S.plan.ops[id]; const m = a.m && cx && cx.M[a.m] ? a.m : r ? r.m : a.m;
    /* 878 a: makinesi planda olmayan (pasif, kapsam dışı ya da tanımsız) çalışan adım plana girmez; motor onu tezgâhsız yerleştiremez.
       Ekran onu "çalışıyor, planda yok" diye gösterir (487/2 b). */
    if (cx && !cx.M[m]) { if (g[id]) { delete g[id]; degisti = true; } continue; }
    const yeni = { ...a, m, sunucu: 1, planC: g[id] && g[id].planC != null ? g[id].planC : r ? r.C : null };
    if (rrEsit(g[id], yeni)) continue;
    g[id] = yeni; degisti = true;
    const M = cx && cx.M[m]; if (!r || !M) continue;
    const o = cx.byId[id]; const c = o && (o.c.find(x => x.m === m) || o.c[0]);
    /* 3681 (Risk S1): bölünmüş adımda sunucunun kalanı adımın bütünüdür; kayıtlı plandaki çalışan payın bitişi derlemedeki gibi payın kalan adedine oranlanır (payKalani) */
    const bk = bolunmusKalan(S, id, o, yeni, m);
    const C = kalanBitis(M, bk.yeni);
    /* 4869: tezgâhının vardiyası tanımsızsa kalanın bitişi yoktur; plandaki yeri olduğu gibi kalır, yeniden dizmede nedeniyle yerleşmez */
    if (C != null && !isFinite(C)) continue;
    const Su = Math.min(adv(M.sw, yeni.S, (c && c.su) || 0), C);
    const ops0 = bk.paylar ? payKayitlariniYenile(S.plan.ops, id, bk.paylar) : S.plan.ops;
    S.plan = { ...S.plan, ops: { ...ops0, [id]: { ...ops0[id], m, S: yeni.S, Su, C, lot1: Math.min(C, Math.max(Su, r.lot1 || Su)), act: 1, pin: 1, adetN: yeni.n } } };
    yeniSapma.push(id);
  }
  if (degisti) S.gercek = g;
  return { degisti, yeniSapma };
}

const vardiyaKimlikleri = D => [...new Set(duzenleri(D).flatMap(y => (y.vardiyalar || []).map(v => v.id)))];
/* Kısıt gevşetmeleri motoru değiştirmez; veriyi değiştirir. Böylece "bu kısıt olmasaydı" sorusu aynı motorla ölçülür. */
const GEVSEK = {
  /* 3414: çalışma günü kapatılınca her gün, fabrikanın herhangi bir gününde çalışılan bütün vardiyalarla açık sayılır */
  calismaGunu: st => { for (const y of duzenleri(st.D)) { const cg = y.calismaGunleri || {}; const hepsi = [...new Set(Object.values(cg).flat())]; y.calismaGunleri = Object.fromEntries(GUNLER.map(g => [g, hepsi.slice()])); } },
  /* 3414: rota sırası kapatılınca adımlar birbirini beklemez (yalnız deneme; kisitlar.js rota) */
  rota: st => { for (const u of st.D.urunler) for (const o of u.rota) o.bag = []; },
  /* 3920: kişinin el tezgâhı (kisi-) kişinin kendi vardiyasıdır (3601); kısıt yalnız makine tezgâhının vardiya listesini kaldırır, yoksa kişi
     hiç vardiyada görünmezdi */
  tvardiya: st => { for (const m of st.D.tezgahlar) if (!String(m.id).startsWith('kisi-')) { delete m.vardiyalar; for (const y of duzenleri(st.D)) if (y !== st.D && y.tezgahlar && y.tezgahlar[m.id]) delete y.tezgahlar[m.id].vardiyalar; } },
  tatil: st => { st.D.tatiller = []; },
  ariza: st => { st.down = []; },
  tampon: st => { st.w.tampon = false; },
  /* oran yalnız kapasiteden düşer; operatör ücreti (durum.js ymUygula) asıl oranla sayılır */
  personel: st => { for (const m of st.D.tezgahlar) { m.opMaliyet = m.opOran == null ? 1 : +m.opOran; m.opOran = 0; } },
  yetkin: st => { const g = [...new Set(st.D.tezgahlar.map(m => m.grup))]; for (const p of st.D.personel) { p.gruplar = g.slice(); delete p.makineler; delete p.enCok; } },
  devam: st => { st.D.devamsizlik = []; },
  ayarci: st => { for (const id of vardiyaKimlikleri(st.D)) for (let i = 0; i < 40; i++) st.D.personel.push({ id: `~A${id}${i}`, ad: 'sanal ayarcı', vardiya: id, gruplar: [], ayar: true }); },
  /* 3199: ikincil kaynak (aparat, özel takım) aynı kısıttır; gevşeyince plan onu yalnız izler (İzle), ömür yine sayılır.
     Çalışmanın kapali listesi bu anahtarları artık okumaz (kaynakKipleri); yalnız "bu kısıt olmasaydı" ek listesi kullanır. */
  aparat: st => { for (const a of st.D.aparatlar || []) a.adet = 999; for (const k of st.D.ikincilKaynaklar || []) if (k.tur !== 'olcu_aleti') k.kisit = 'izle'; },
  /* ölçü aleti ikincil kaynağın ayrı anahtarıdır: kapanınca plan aleti yalnız izler */
  kalibrasyon: st => { for (const k of st.D.ikincilKaynaklar || []) if (k.tur === 'olcu_aleti') k.kisit = 'izle'; },
  program: st => { st.D.ayarlar.programSaat = 0; },
  fai: st => { for (const u of st.D.urunler) for (const o of u.rota) o.fai = false; },
  serbest: st => { for (const s of st.D.siparisler) s.serbest = null; },
  tasima: st => { st.D.ayarlar.tasimaSaat = 0; },
  fasonGun: st => { for (const f of st.D.fasoncular || []) f.cikisGunleri = GUNLER.slice(); },
  fasonKap: st => { for (const f of st.D.fasoncular || []) f.kapasite = 999; },
  ayar: st => {
    const adimlar = [...st.D.urunler.flatMap(u => u.rota), ...st.D.siparisler.flatMap(s => Object.values(s.adimYeri || {}))];
    for (const o of adimlar) for (const t of o.tezgahlar || []) t.ayar = 0;
    st.D.ayarMatrisi = [];
  },
  malzeme: st => { st.w.mat = 'uyari'; },
};
/* 3652: kaynak türü başına kısıt kipi. acik: sert kısıt; uyari: plan sınırlamaz, kullanım sayılır, aşım uyarılır (izle); kapali: kaynak hiç kurulmaz,
   adımların isteği sayılmaz, veri denetimi de yazmaz. Çalışmanın kisitKipi alanı { aparat, olcu, takim }; eksik tür acik, ancak eski kapali listesinde
   aparat (aparat ve özel takım) ya da kalibrasyon (ölçü aleti) varsa uyari. */
const KAYNAK_KIPLERI = ['acik', 'uyari', 'kapali'];
function kaynakKipleri(S, eskiKapali) {
  const kk = S.kisitKipi && typeof S.kisitKipi === 'object' ? S.kisitKipi : {};
  const kip = (tur, eski) => (KAYNAK_KIPLERI.includes(kk[tur]) ? kk[tur] : eski ? 'uyari' : 'acik');
  const eskiAparat = eskiKapali.includes('aparat');
  return { aparat: kip('aparat', eskiAparat), takim: kip('takim', eskiAparat), olcu: kip('olcu', eskiKapali.includes('kalibrasyon')) };
}
const KAYNAK_TURU = { aparat: 'aparat', ozel_takim: 'takim', olcu_aleti: 'olcu' };
function kaynakKipiUygula(st, kipler) {
  if (!kipler) return;
  const D = st.D;
  if (kipler.aparat !== 'acik') for (const a of D.aparatlar || []) a.adet = 999;
  const turu = k => KAYNAK_TURU[k.tur] || 'aparat';
  for (const k of D.ikincilKaynaklar || []) if (kipler[turu(k)] === 'uyari') k.kisit = 'izle';
  const kapaliTur = t => kipler[t] === 'kapali';
  if (!Object.values(kipler).includes('kapali')) return;
  const kalan = (D.ikincilKaynaklar || []).filter(k => !kapaliTur(turu(k)));
  const kartTuru = new Map((D.ikincilKaynaklar || []).map(k => [k.kart, turu(k)]));
  D.ikincilKaynaklar = kalan;
  /* istek türünü kendisi söyler; söylemeyen (eski ek) isteğin türü kartının kaynak satırındandır, satırsız kart aparattır */
  const istekTuru = x => x.tur || kartTuru.get(x.kart) || 'aparat';
  for (const id of Object.keys(D.opKaynak || {})) {
    const l = D.opKaynak[id].filter(x => !kapaliTur(istekTuru(x)));
    if (l.length) D.opKaynak[id] = l; else delete D.opKaynak[id];
  }
}
/* 561 2 a: personel kısıtı (operatör oranı) kullanıcı Kısıtlar sayfasından açana kadar kapalıdır. kisitSurum 2 olan çalışmada
   kapali listesi kullanıcının kararıdır; daha eski çalışmada listeye personel eklenir. */
const KISIT_SURUM = 2;
function kapaliKisitlar(S) {
  const k = Array.isArray(S.kapali) ? S.kapali : [];
  return (+S.kisitSurum || 0) >= KISIT_SURUM || k.includes('personel') ? k.slice() : [...k, 'personel'];
}
/* 776 b: kural motor ayarındandır (sunucu çalışmaya yazar, motor-ayari-kurallar.ts); tanınmayan ya da eski kayıttaki değer ATCS'ye düşer */
const MOTOR_KURALI = new Set(['atcs', 'oncelik', 'edd', 'cr', 'spt', 'fifo']);
/* 4730: hedefi 0 olan işlemin hazırlığı yapılmaz: tezgâhı tutmaz, ardılını bekletmez (süresi 0 yer alır, sunucu onu plana yazmaz). */
function hedefsizAyarsiz(st) {
  const a = st.D.opAdet || {};
  for (const id in a) if (a[id] != null && +a[id] === 0) st.ayarsiz = Object.assign({}, st.ayarsiz, { [id]: 1 });
}
function stKur(S, ek = [], gevset = true) {
  const D = clone(S.D);
  D.ayarlar = D.ayarlar || {};
  /* havuzdaki sipariş plana henüz alınmamıştır, iptal edilen emir plana girmez (1892 b); motor ikisini de görmez */
  D.siparisler = D.siparisler.filter(s => !s.havuz && !s.iptal);
  const st = {
    D, now: 7, down: S.down.map((d, i) => ({ ...d, id: 'd' + i })), ekMesai: clone(S.ekMesai), eksik: [],
    locks: clone(S.locks), pref: {}, boost: {}, gercek: clone(S.gercek || {}), sapma: {}, saGecik: {}, ogren: clone(S.ogren || {}),
    w: { ...clone(W0), rule: MOTOR_KURALI.has(S.w.rule) ? S.w.rule : W0.rule, famK: +S.w.famK, mat: S.w.mat, dondurma: +S.w.dondurma || 0, tampon: !!S.param.tampon, tamponZ: +S.param.tamponZ, acilPay: +S.param.acilPay, mesaiHafta: +(S.param.mesaiHafta ?? W0.mesaiHafta),
      /* 1477 a: motor ölçeği (sistem ayarı); yoksa motor varsayılanı (engine olcekKur) */
      ufukGun: S.w.ufukGun ?? null, dilimDk: S.w.dilimDk ?? null,
      /* 3355 a: firması ya da süresi belli olmayan fason adımın dönüş süresi (gün), motor ayarından */
      fasonGun: +S.w.fasonGun > 0 ? +S.w.fasonGun : null,
      /* 1952 (1958 a): rotada "paralel böl" adımı motor kendisi böler; çalışmanın bölme ayarı "kapali" değilse, en çok bolmeMaks paya */
      bol: (S.param && S.param.bolmeKip) !== 'kapali', bolMaks: +((S.param && S.param.bolmeMaks) ?? 3),
      /* 3282 1c: planın yönü (emrin yönü D.siparisler[].yon onu ezer) ve geriye planlamanın termin tamponu (gün) */
      yon: S.w.yon === 'geri' ? 'geri' : 'ileri', geriTampon: +((S.param && S.param.geriTamponGun) ?? 0) || 0 },
  };
  /* 3282 1c: emir başına yön çalışmanın ağırlığında durur (w.yonEmir); sipariş listesi sunucudan yeniden kurulsa da kaybolmaz */
  const yonEmir = S.w && S.w.yonEmir && typeof S.w.yonEmir === 'object' ? S.w.yonEmir : {};
  for (const s of D.siparisler) if (yonEmir[s.id] === 'geri' || yonEmir[s.id] === 'ileri') s.yon = yonEmir[s.id];
  /* 4211 (karar 2 a): planlamacının elle verdiği plan sırası (w.sira: emir kimlikleri baştan sona). Motor sıradaki yeri dağıtımda kuralın
     önüne koyar (engine prio); listede olmayan emir kuralla arkadan gelir. Bitmiş ya da kalkmış emrin satırı etkisizdir. */
  // Prototipsiz harita ve hasOwn: emir kimliği 'constructor' ya da '__proto__' olsa da yer yalnız elle sıradan gelir.
  st.sira = Object.create(null);
  if (S.w && Array.isArray(S.w.sira)) S.w.sira.forEach((id, i) => { if (typeof id === 'string' && !Object.hasOwn(st.sira, id)) st.sira[id] = i; });
  /* 4818: istasyonda elle verilen sıra (w.istSira: tezgâh -> iş kimlikleri baştan sona). İş tek tezgâhın listesindedir; ikinci satırı okunmaz.
     Tezgâhında emir sırasından ve kuraldan önce gelir, iş o tezgâha bağlanır (engine istYeri, istasyonSirasi). */
  st.istYer = Object.create(null);
  const istSira = S.w && S.w.istSira && typeof S.w.istSira === 'object' && !Array.isArray(S.w.istSira) ? S.w.istSira : {};
  for (const m of Object.keys(istSira)) if (Array.isArray(istSira[m])) istSira[m].forEach((id, i) => { if (typeof id === 'string' && !Object.hasOwn(st.istYer, id)) st.istYer[id] = { m, n: i }; });
  /* 3335-3b: adıma bildirilen ek süre de çalışmanın ağırlığında durur (w.adimEk: işlem -> { ekSaat, bitis0 }). Başlamamış adımda koşu
     süresine eklenir (derleme), çalışan adımda hedef bitiştir (kalanBitis). */
  /* 3414-6 a: planlamacının durdurup kalanını taşıdığı süren adım (w.durdurulan: işlem -> 1). Gerçekleşen yeri plana sabit girmez; kalan adet
     (adım adedi eksi sayılan sağlam; sayım bilinmiyorsa adedin tamamı) kilitlendiği yere dizilir, ayarı yeniden sayılır. Yapılan kısım
     geçmişte kalır. Adım artık sürmüyorsa, bittiyse ya da kalanı yoksa kayıt etkisizdir.
     3793 (5a): sahada hâlâ süren adım (sunucunun çalışan adımı) işaretli olsa da sunucudaki gibi yerinde ve son sayımdan kalan süreyle kalır;
     işaret operatör sahada durdurunca ya da duraklatınca etkilenir (sunucu motoru da işareti okumaz, emirler.js). */
  const durdurulan = S.w && S.w.durdurulan && typeof S.w.durdurulan === 'object' ? S.w.durdurulan : {};
  for (const id in durdurulan) {
    /* sahada süren: sunucu kaydı, başlamış ve bitişsiz (tasima.ts, taslak-kurallar.ts sahadaSurer ile aynı koşul; 3803 N4) */
    const a = st.gercek[id]; if (!a || a.C != null || (a.sunucu && a.S != null)) continue;
    const kalan = isFinite(+a.A) && isFinite(+a.n) && a.A != null && a.n != null ? Math.max(0, +a.A - +a.n) : null;
    if (kalan === 0) continue;
    delete st.gercek[id];
    if (kalan != null) D.opAdet = Object.assign({}, D.opAdet, { [id]: kalan });
  }
  hedefsizAyarsiz(st);
  /* 5388: plandan çıkarılan emirler (emir -> birlikte çıktığı en üstteki emir) ve onların başlamış adımları (durdurulan dahil; engine.js cikarildiMi) */
  const disarida = cikarmaOku(S), cikan = D.siparisler.filter(s => disarida(String(s.id)));
  if (cikan.length) {
    st.cikarilan = Object.fromEntries(cikan.map(s => [String(s.id), cikarmaAilesi(S, String(s.id), disarida)]));
    st.cikanKalan = Object.fromEntries(Object.entries(S.gercek || {}).filter(([, a]) => a && a.S != null).map(([id]) => [id.split('~')[0], 1]));
  }
  /* 3488 c: planlamacının elle bölmesi (çalışmanın elleBol'u: işlem -> [{ adet, m }]); motor derlemede payları ondan kurar (engine elleBolCoz) */
  if (S.elleBol && typeof S.elleBol === 'object' && !Array.isArray(S.elleBol) && Object.keys(S.elleBol).length) st.elleBol = clone(S.elleBol);
  const adimEk = S.w && S.w.adimEk && typeof S.w.adimEk === 'object' ? S.w.adimEk : {};
  if (Object.keys(adimEk).length) { st.adimEk = clone(adimEk); for (const id in adimEk) if (st.gercek[id]) st.gercek[id].ek = clone(adimEk[id]); }
  /* 3335-3c: adıma bildirilen bekleme (w.adimBekle: işlem -> { kadar, neden }): işlem o andan önce başlayamaz. Başlamış ya da bitmiş
     adımın kaydı etkisizdir (gerçekleşen yer sabittir). */
  const adimBekle = S.w && S.w.adimBekle && typeof S.w.adimBekle === 'object' ? S.w.adimBekle : {};
  /* st.now burada henüz başlangıç değeridir (gerçek saat simdiUygula ile sonra konur); geçmişte kalan kayıt çalışmanın saatiyle süzülür */
  const beklemeSimdi = S.simdi != null && isFinite(+S.simdi) && +S.simdi >= 0 ? +S.simdi : st.now;
  for (const id in adimBekle) {
    const k = +(adimBekle[id] && adimBekle[id].kadar);
    if (!isFinite(k) || k <= beklemeSimdi || (st.gercek[id] && st.gercek[id].S != null)) continue;
    beklemeKoy(st, id, k);
  }
  /* 3652: aparat, ölçü aleti ve takım kısıtı tür başına üç kiptir (kisitKipi); kapali listesindeki aparat ve kalibrasyon yalnız eski kayıttır,
     kisitKipi'nde karşılığı yoksa Uyarı okunur. "Bu kısıt olmasaydı" sorusunun ek listesi (ek) eskisi gibi GEVSEK'ten geçer. */
  const eskiKapali = gevset ? kapaliKisitlar(S) : [];
  const kapali = new Set([...eskiKapali.filter(k => k !== 'aparat' && k !== 'kalibrasyon'), ...ek]);
  for (const k of kapali) if (GEVSEK[k]) GEVSEK[k](st);
  kaynakKipiUygula(st, gevset ? kaynakKipleri(S, eskiKapali) : null);
  /* 4744: ek adım bir iştir, arıza değil: arıza kısıtı kapalıyken de tezgâhı tutar ve ardılını bekletir. */
  for (const e of S.ekAdimlar || []) {
    if (cikanEkAdim(st, e)) continue;
    st.down.push({ id: 'ek-' + e.anahtar, m: e.m, from: e.from, to: e.to, neden: 'ek adım' });
    for (const id of e.ardil || []) {
      const b = st.adimBekle && st.adimBekle[id];
      if (!(st.gercek[id] && st.gercek[id].S != null) && !(b && +b.kadar >= e.to)) beklemeKoy(st, id, e.to);
    }
  }
  /* Soru 159 b: vardiyası olan ayarcı yoksa ayarcı sınırı uygulanmaz (yoksa ayarlı hiçbir adım yerleşmez); motor bunu uyarıyla söyler */
  if (!kapali.has('ayarci') && ayarciYok(D)) { GEVSEK.ayarci(st); st.ayarciYok = true; }
  eskiKisiYerleri(st);
  for (const ev of S.olaylar || []) applyEvent(st, ev);
  return st;
}
/* 4300: kayıtlı çalışmada (ve taslaktan yazılan yerde) kişi yeri eski kimlikle (kisi-<kişi>) durabilir; adım kişinin başka istasyonundaysa
   adayları kisi-<kişi>-<istasyon>'dur. Kilit, tezgâh isteği, elle bölme payı ve çalışan payı adımın adaylarındaki aynı kişinin tek tezgâhına
   çevrilir; aday yoksa ya da birden çoksa kayıt olduğu gibi kalır (motor bugünkü gibi davranır). */
function eskiKisiYerleri(st) {
  const D = st.D, urun = new Map((D.urunler || []).map(u => [u.id, u])), sip = new Map((D.siparisler || []).map(s => [String(s.id), s]));
  const eski = m => typeof m === 'string' && /^kisi-[^-]+$/.test(m);
  const cevir = (id, m) => {
    if (!eski(m)) return m;
    const n = id.lastIndexOf('.'), s = sip.get(id.slice(0, n)), u = s && urun.get(s.urun), k = id.slice(n + 1);
    const yer = s && s.adimYeri && s.adimYeri[k], r = yer && 'tezgahlar' in yer ? yer : u && (u.rota || []).find(x => String(x.k) === k);
    const c = r ? (r.tezgahlar || []).map(t => String(t.id)) : [];
    if (!c.length || c.includes(m)) return m;
    const x = c.filter(t => t.startsWith(m + '-'));
    return x.length === 1 ? x[0] : m;
  };
  for (const t of [st.locks, st.pref]) for (const id in t || {}) {
    const y = t[id];
    if (y && typeof y === 'object') { const m = cevir(id, y.m); if (m !== y.m) t[id] = Object.assign({}, y, { m }); }
    else if (typeof y === 'string') t[id] = cevir(id, y);
  }
  for (const id in st.elleBol || {}) if (Array.isArray(st.elleBol[id])) st.elleBol[id] = st.elleBol[id].map(p => p && eski(p.m) ? Object.assign({}, p, { m: cevir(id, p.m) }) : p);
  for (const id in st.gercek || {}) {
    const g = st.gercek[id], p = g && g.paylar; if (!p || typeof p !== 'object') continue;
    const y = {}; for (const m in p) y[cevir(id, m)] = p[m];
    g.paylar = y;
  }
}
/* 5388 (kullanıcı kararı a): planlamacının plandan çıkardığı emir (w.cikarilan: emir -> 'disarida' | 'iceride') kendisi geri koyana kadar
   dağıtıma girmez. Emrin hâli kendi işaretinden, yoksa en yakın işaretli üst emrinden okunur; üst bağı bölünen partide sunucunun emir
   kaydından (cikarmaEki.ust), alt emirde siparişin ust'undan, düğümde kimliktendir. Kural sayfayla ve taslak komutlarıyla aynıdır
   (paylasilan/plan-cikarilan.ts; motor modül ithal edemediği için burada, plandan-cikar.test.ts eşitliği denetler). */
/** @param {any} S @returns {(id: string) => string | null} */
function cikarmaUstu(S) {
  const ust = (S.cikarmaEki && S.cikarmaEki.ust) || {}, sip = new Map(((S.D && S.D.siparisler) || []).map(s => [String(s.id), s]));
  return id => { if (id.includes('/')) return id.split('/')[0]; const s = sip.get(id); return Object.hasOwn(ust, id) ? String(ust[id]) : s && s.ust != null && s.ust !== '' ? String(s.ust) : id.includes('-Y') ? id.split('-Y')[0] : null; };
}
/** @param {any} S @param {(id: string) => string | null} [hazirUst] @returns {(id: string) => boolean} */
function cikarmaOku(S, hazirUst) {
  const c = S.w && S.w.cikarilan;
  if (!c || typeof c !== 'object' || Array.isArray(c) || !Object.keys(c).length) return () => false;
  const ustu = hazirUst || cikarmaUstu(S);
  return id => {
    const gorulen = new Set();
    for (let x = id; x != null && !gorulen.has(x); x = ustu(x)) { gorulen.add(x); const h = Object.hasOwn(c, x) ? c[x] : null; if (h === 'disarida') return true; if (h === 'iceride') return false; }
    return false;
  };
}
/** @param {any} S @param {string} id @param {(id: string) => boolean} disarida */
function cikarmaAilesi(S, id, disarida) {
  const ustu = cikarmaUstu(S), gorulen = new Set([id]);
  let kok = id;
  for (let x = ustu(id); x != null && !gorulen.has(x) && disarida(x); x = ustu(x)) { gorulen.add(x); kok = x; }
  return kok;
}
/* Çıkarma işaretinin okuma eki ve tazelenmesi. Ek saklanmaz (motor-ayari-kurallar.ts), her okumada yeniden kurulur: ust, açık emirlerin üst
   zinciri; katilan, kolun parçalarını bekleyen üst emir; yerinde, başladığı S.gercek'ten görülmeyen ama yerinde kalan adımlar (kilidi duran
   biten adım, gönderilmiş fason). Biten, iptal
   edilen ya da listeden kalkan emrin işareti düşer (yeniden açılırsa işaretsiz başlar); ondan okunan açık alt emirlerin hâli kendilerine yazılır. */
/** @param {any} S @param {any} b */
function cikarmaTazele(S, b) {
  const ust = {}, katilan = {}, yerinde = {}, acik = (S.D.siparisler || []).filter(s => !s.iptal && !b.siparis[s.id]).map(s => String(s.id));
  for (const id of acik) for (let x = id; b.ust[x] != null && ust[x] == null; x = b.ust[x]) ust[x] = b.ust[x];
  for (const id of acik) if (b.kol[id] && b.kol[id].sonraUst != null) katilan[id] = b.kol[id].sonraUst;
  for (const id in S.locks || {}) if (b.adim[id.split('~')[0]]) yerinde[id.split('~')[0]] = 1;
  for (const id in b.fasonGidis || {}) yerinde[id] = 1;
  delete S.cikarmaEki;
  const c = S.w && S.w.cikarilan, once = cikarmaOku({ ...S, cikarmaEki: { ust } }), acikta = new Set(acik);
  if (Object.keys(ust).length || Object.keys(yerinde).length) S.cikarmaEki = { ust, katilan, yerinde };
  if (!c || typeof c !== 'object' || !Object.keys(c).some(id => !acikta.has(id))) return;
  const eski = new Map(acik.map(id => [id, once(id)]));
  S.w = { ...S.w, cikarilan: Object.fromEntries(Object.entries(c).filter(([id]) => acikta.has(id))) };
  const ustu = cikarmaUstu(S), derin = id => { let n = 0; for (let x = ust[id]; x != null && n < 100; x = ust[x]) n++; return n; };
  for (const id of acik.slice().sort((x, y) => derin(x) - derin(y))) if (cikarmaOku(S, ustu)(id) !== eski.get(id)) S.w.cikarilan[id] = eski.get(id) ? 'disarida' : 'iceride';
  if (!Object.keys(S.w.cikarilan).length) delete S.w.cikarilan;
}
/** @param {any} st @param {any} e */
const cikanEkAdim = (st, e) => !e.suruyor && !!st.cikarilan && Object.hasOwn(st.cikarilan, String(e.sip));
function ayarciYok(D) {
  return duzenleri(D).every(y => { const v = new Set((y.vardiyalar || []).map(x => x.id)); return !(D.personel || []).some(p => p.ayar && v.has(kisiVardiyasi(y === D ? null : y, p))); });
}
/* 31 a: sayfanın "şimdi"si yeniden planlamada gerçek saate geçer (S.simdi). Gerçek saat yoksa başlangıç günü 07:00'dir; 741 a: gerçek
   saat 07:00'den önce de geçerlidir (gece önceki günün vardiyasının devamıdır, iş takvimdeki vardiyayla yerleşir). */
function simdiUygula(st, S) { if (S && S.simdi != null && isFinite(+S.simdi) && +S.simdi >= 0) st.now = +S.simdi; return st; }
/* 36 a: motorun ufku başlangıçtan HDAYS gündür; başlangıç sabit kalırsa ufuk biter. Kayıtlı bütün plan saatleri başlangıç günü 00:00'dan
   sayıdır: başlangıç g gün ileri alınınca her saat 24g, her gün sırası g azalır. Tarih metinleri (termin, tatil) ve gerçek anlar (canlı
   yerleşim) olduğu gibi kalır. Geçmişte kalan plan işi düşmez (taban planda olmayan iş yeniden yerleşirdi), eksi saatte tamamlanmış sayılır;
   yalnız yeni günden önce bitmiş arıza ve fazla mesai düşer. Gece vardiyası ertesi güne taştığı için önceki günün mesaisi kalır. */
const BASLANGIC_ESIGI = 7;
const kaydirSayi = (x, k, h) => { if (x && typeof x[k] === 'number') x[k] -= h; };
const kaydirAlan = (x, alanlar, h) => { if (x) for (const k of alanlar) kaydirSayi(x, k, h); };
function gunFarki(a, b) {
  const t = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof s === 'string' ? s : ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
  const f = Math.round((t(b) - t(a)) / 86400000); return isFinite(f) ? f : null;
}
function planKaydir(p, h) {
  if (!p || typeof p !== 'object') return;
  for (const r of Object.values(p.ops || {})) kaydirAlan(r, ['S', 'Su', 'C', 'lot1'], h);
  for (const j of Object.values(p.J || {})) kaydirSayi(j, 'C', h);
  kaydirSayi(p.ozet, 'Cmax', h); kaydirSayi(p.oncekiOzet, 'Cmax', h);
  for (const k in p.lbC || {}) kaydirSayi(p.lbC, k, h);
}
/* nabız ve sabit referansın kısa kayıtları: işlem [tezgâh, başlangıç], sipariş [bitiş, gecikme] */
function kisaKaydir(l, i, h) { for (const k in l || {}) if (Array.isArray(l[k]) && typeof l[k][i] === 'number') l[k][i] -= h; }
const OLAY_SAATI = { ariza: 'bas', acil: 'termin' };
const OLAY_GUNU = { eksik: 'gun', mesai: 'gun' };
/* x: çalışma ya da senaryo (her biri kendi D'siyle). Dönen: kayan gün; başlangıç yoksa ya da yeni gün ileride değilse 0, hiçbir şey değişmez. */
function durumKaydir(x, yeni) {
  const g = x && x.D && x.D.meta ? gunFarki(x.D.meta.baslangic, yeni) : null; if (!(g > 0)) return 0;
  const h = g * 24;
  x.D.meta.baslangic = yeni;
  for (const s of x.D.siparisler || []) kaydirAlan(s, ['termin', 'serbest'], h);
  for (const s of x.D.satinalma || []) kaydirSayi(s, 'gelis', h);
  if (Array.isArray(x.down)) { for (const d of x.down) kaydirAlan(d, ['from', 'to'], h); x.down = x.down.filter(d => !(typeof d.to === 'number' && d.to <= 0)); }
  if (Array.isArray(x.ekAdimlar)) for (const e of x.ekAdimlar) kaydirAlan(e, ['from', 'to'], h);
  if (Array.isArray(x.ekMesai)) { for (const e of x.ekMesai) kaydirSayi(e, 'gun', g); x.ekMesai = x.ekMesai.filter(e => !(typeof e.gun === 'number' && e.gun < -1)); }
  for (const l of Object.values(x.locks || {})) kaydirSayi(l, 'S', h);
  for (const b of x.bekleyen || []) for (const y of Object.values((b && b.kayan) || {})) kaydirSayi(y, 'S', h);
  for (const e of Object.values((x.w && x.w.adimEk) || {})) kaydirSayi(e, 'bitis0', h);
  for (const e of Object.values((x.w && x.w.adimBekle) || {})) kaydirSayi(e, 'kadar', h);
  for (const a of Object.values(x.gercek || {})) { kaydirAlan(a, ['S', 'C', 'sayim'], h); if (a && a.gecmis) a.gecmis = { bugun: a.gecmis.bugun - h, araliklar: a.gecmis.araliklar.map(([b, c]) => [b - h, c - h]) }; }
  for (const ev of x.olaylar || []) { if (OLAY_SAATI[ev.tip]) kaydirSayi(ev, OLAY_SAATI[ev.tip], h); if (OLAY_GUNU[ev.tip]) kaydirSayi(ev, OLAY_GUNU[ev.tip], g); }
  planKaydir(x.plan, h);
  /* senaryo planın özetini ve sipariş bitişlerini ayrıca da tutar */
  planKaydir({ J: x.J, ozet: x.ozet }, h);
  return g;
}
/* Çalışmanın başlangıcı yeni güne (GGGG-AA-GG) alınır; senaryolar kendi başlangıçlarından kayar. Dönen: çalışmanın kayan günü. */
function baslangicKaydir(S, yeni) {
  const g = durumKaydir(S, yeni); if (!g) return 0;
  const h = g * 24;
  for (const s of S.senaryolar || []) durumKaydir(s, yeni);
  for (const n of [S.nbSabit, ...(S.nabiz || [])]) if (n) { kaydirSayi(n.o, 'cmax', h); kisaKaydir(n.ops, 1, h); kisaKaydir(n.J, 0, h); }
  for (const l of Object.values(S.sevkIz || {})) for (const k of l || []) kaydirAlan(k, ['C', 'due'], h);
  for (const k of S.paGecmis || []) kaydirSayi(k.ozet, 'Cmax', h);
  kaydirSayi(S, 'simdi', h);
  return g;
}
/* Gerçek gün başlangıçtan BASLANGIC_ESIGI gün ya da daha ilerideyse başlangıç o güne alınır (eşik her gün kaydırıp bütün kaydı yeniden
   yazmamak için). an: gerçek an (ms). Dönen: kayan gün, kaymadıysa 0. */
function baslangicTazele(S, an) {
  const s = duvarSaati(an); if (!s || !S || !S.D || !S.D.meta) return 0;
  const bugun = s.slice(0, 10), g = gunFarki(S.D.meta.baslangic, bugun);
  return g != null && g >= BASLANGIC_ESIGI ? baslangicKaydir(S, bugun) : 0;
}
/* 651 a: arızadaki ya da bakımdaki makine (kaynak okumasının makine durumu) kendiliğinden bir duruş satırı alır: şimdiden tezgâhın
   şimdiki (yoksa sıradaki) vardiyasının sonuna. Satır S.down'dadır ve oto işaretlidir; planlamacı onu silebilir ya da değiştirebilir.
   S.arizaOto o duruş için satırın açıldığını tutar: silinen satır makine yeniden çalışana kadar geri gelmez. Makine çalışır olunca
   açık oto satırı şimdide kapanır (henüz başlamamışsa düşer). makineler: durum.machines, cx: çalışmanın derlenmiş hâli. Dönen: değişti mi. */
const ARIZA_OTO_NEDEN = { ariza: 'arıza', bakim: 'bakım' };
/** @param {Derleme} [cx] @param {any} [m] @param {any} [now] */
function otoVardiyaSonu(cx, m, now) {
  const M = cx.M[m]; if (!M) return null;
  let en = null;
  const sec = donemSecici(cx.D);
  for (let d = Math.floor(now / 24) - 1; d <= Math.floor(now / 24) + 7; d++) for (const v of (sec(d) || cx.D).vardiyalar || []) {
    const a = d * 24 + hm(v.bas); let b = d * 24 + hm(v.bit); if (b <= a) b += 24;
    if (b <= now || !M.sw.some(([x, y]) => x < b && y > a)) continue;
    const k = [a > now ? 1 : 0, a > now ? a : b];
    if (!en || k[0] < en.k[0] || (k[0] === en.k[0] && k[1] < en.k[1])) en = { k, b };
  }
  return en ? en.b : null;
}
/* derleme yalnız arızadaki makine ya da açık oto duruş varken yapılır (stTamKur çalışmaya ilk kurulum ayarlarını yazar) */
const otoArizaGerekli = (S, makineler) => Array.isArray(makineler) && (makineler.some(x => ARIZA_OTO_NEDEN[x.status]) || Object.keys(S.arizaOto || {}).length > 0);
/** @param {any} [S] @param {any} [makineler] @param {Derleme} [cx] */
function otoArizaUygula(S, makineler, cx) {
  if (!Array.isArray(makineler) || !cx) return false;
  const now = cx.st.now; let degisti = false;
  const oto = Object.assign({}, S.arizaOto || {});
  for (const x of makineler) {
    const m = String(x.id);
    if (ARIZA_OTO_NEDEN[x.status]) {
      if (oto[m] || !cx.M[m]) continue;
      const to = otoVardiyaSonu(cx, m, now);
      S.down = [...(S.down || []), { m, from: now, to: to == null ? now + 8 : to, neden: ARIZA_OTO_NEDEN[x.status], oto: 1 }].sort((a, b) => a.from - b.from);
      oto[m] = x.status; degisti = true;
    } else if (oto[m]) {
      S.down = (S.down || []).filter(d => !(d.oto && d.m === m && d.from >= now)).map(d => d.oto && d.m === m && d.to > now ? { ...d, to: now } : d);
      delete oto[m]; degisti = true;
    }
  }
  if (degisti) S.arizaOto = oto;
  return degisti;
}
/* 2319 (S10): Arkon'un periyodik bakımı (kaynak okumasının ek.bakimlar; aralığı bakim/kurallar.ts tesis duvar saatiyle kurar) tezgâhın
   duruş satırı olur. Satır S.down'dadır, oto ve bakım anahtarı taşır; planlamacı silebilir ya da değiştirebilir. S.bakimOto açılan anahtarları
   tutar: silinen satır geri gelmez. Listede artık olmayan anahtarın (bakım yapıldı ya da Arkon planı değişti) başlamamış satırı düşer,
   başlamışsa şimdide kapanır. bakimlar null ya da dizi değilse okunmamıştır, dokunulmaz. Dönen: değişti mi.
   Vardiya'nın planlı duruşu (ek.planliDuruslar, anahtarı "vd:" ile başlar) aynı yoldan duruş satırı olur: canlıya alma çalışma takvimini
   planlı duruş düşülmüş okur, motor görmezse işi duruşun içine koyar ve canlıya alma reddeder. İki liste ayrı okunur; her çağrı yalnız
   kendi türünün anahtarlarını ekler ve düşürür (biri okunamadıysa ötekinin satırları silinmesin). */
const DURUS_ONEKI = 'vd:';
/** @param {any} [S] @param {any} [bakimlar] @param {number} [now] @param {boolean} [durus] */
function otoBakimUygula(S, bakimlar, now, durus) {
  if (!Array.isArray(bakimlar) || !S || !S.D || now == null) return false;
  const bizim = a => a.startsWith(DURUS_ONEKI) === !!durus;
  const oto = Object.assign({}, S.bakimOto || {}); const gecerli = new Set(); let down = (S.down || []).slice(); let degisti = false;
  for (const b of bakimlar) {
    if (!b || typeof b.anahtar !== 'string' || !bizim(b.anahtar)) continue;
    const from = parseT(S.D, b.bas), to = parseT(S.D, b.bit);
    if (from == null || to == null || !(to > from)) continue;
    gecerli.add(b.anahtar);
    if (oto[b.anahtar]) continue;
    down.push(durus ? { m: String(b.m), from, to, neden: 'planlı duruş', baslik: String(b.baslik || ''), oto: 1, bakim: b.anahtar }
      : { m: String(b.m), from, to, neden: 'bakım', oto: 1, bakim: b.anahtar });
    oto[b.anahtar] = 1; degisti = true;
  }
  for (const a of Object.keys(oto)) {
    if (!bizim(a) || gecerli.has(a)) continue;
    delete oto[a]; degisti = true;
    down = down.filter(d => !(d.bakim === a && d.from >= now)).map(d => (d.bakim === a && d.to > now ? { ...d, to: now } : d));
  }
  if (!degisti) return false;
  S.down = down.sort((a, b) => a.from - b.from); S.bakimOto = oto;
  return true;
}
/* 4744: emre sonradan eklenen adım (rework, tamir, ek; kaynak okumasının ek.ekAdimlar'ı) ürünün rotasında yoktur, motor onu iş olarak bilmez. Yeri
   S.ekAdimlar'da durur: tezgâhı kapatır, onu bekleyen iş bitişinden önce başlamaz (stKur). Yeri her okumada yeniden kurulur: sahada çalışan
   başladığı yerde ve sunucunun kalanıyla; canlıda kilitli ya da başlangıcı ileride olan canlıdaki yerinde; öteki, öncülünün planlanan bitişinden ve
   tezgâhta süren işten sonraki ilk açık saatte. Saatin yürümesi planı eskitmez; yeni eklenen ya da tezgâhı, süresi değişen adım eskitir.
   ekler null ya da dizi değilse okunmamıştır, dokunulmaz. cx: S.ekAdimlar'sız derleme. Dönen: plan eskidi mi. */
const ekAdimKimligi = e => [e.anahtar, e.m, e.sureDk].join('|');
/** @param {any} S @param {any[]} ekler @param {any[] | null} calisanlar @param {Record<string, string>} opOf @param {Derleme} cx @param {number} now @param {any[]} eski */
function ekAdimUygula(S, ekler, calisanlar, opOf, cx, now, eski) {
  const satirlar = [], P = (S.plan && S.plan.ops) || {};
  const calisan = new Map((Array.isArray(calisanlar) ? calisanlar : []).map(c => [c.anahtar, c]));
  const suren = m => Math.max(now, ...Object.entries(S.gercek || {}).filter(([, a]) => a && String(a.m) === m && a.S != null && a.C == null).map(([id]) => (P[id] ? +P[id].C : now)));
  const bitisi = a => { const e = satirlar.find(x => x.anahtar === a), r = P[opOf[a]]; return e ? e.to : r && isFinite(+r.C) ? +r.C : now; };
  /* 5388: ek adım emriyle birlikte plandan çıkar; sahada süreni kalır */
  const isEmri = new Map(Object.entries(opOf).map(([a, id]) => [a.slice(0, a.lastIndexOf('|')), id.slice(0, id.lastIndexOf('.')).split('-Y')[0]]));
  const sahibi = e => { const komsu = [...(e.ardillar || []), ...(e.onculler || [])].map(a => opOf[a]).find(Boolean), sip = komsu ? komsu.slice(0, komsu.lastIndexOf('.')) : isEmri.get(e.anahtar.slice(0, e.anahtar.lastIndexOf('|')));
    return { ...(sip ? { sip } : {}), ...(calisan.has(e.anahtar) ? { suruyor: 1 } : {}) }; };
  const koy = (e, from, to) => { if (isFinite(from) && isFinite(to) && to > from) satirlar.push({ anahtar: e.anahtar, m: e.m, sureDk: e.sureDk, from, to, baslik: e.baslik, ardil: (e.ardillar || []).map(a => opOf[a]).filter(Boolean), ...sahibi(e) }); };
  const sabit = e => {
    const c = calisan.get(e.anahtar), M = cx.M[e.m];
    if (c) { const a = kalanKaydi(c, an => tmiSaat(S.D, an), now); return { from: Math.min(a.S, now), to: kalanBitis(M, a) }; }
    if (!e.yer) return null;
    const from = tmiSaat(S.D, e.yer.baslangic), to = tmiSaat(S.D, e.yer.bitis);
    return from != null && to != null && to > now && (e.yer.kilitli || from >= now) ? { from, to } : null;
  };
  const gecerli = ekler.filter(e => e && cx.M[e.m]), sabitler = new Map(gecerli.map(e => [e, sabit(e)]));
  for (const [e, y] of sabitler) if (y) koy(e, y.from, y.to);
  for (const e of gecerli) {
    if (sabitler.get(e)) continue;
    const W = cx.M[e.m].sw; let t = Math.max(suren(e.m), ...(e.onculler || []).map(bitisi));
    for (let i = 0; i <= satirlar.length; i++) {
      const w = W.find(x => x[1] > t + 1e-9); if (!w) break;
      t = Math.max(t, w[0]);
      const C = adv(W, t, e.sureDk / 60), engel = satirlar.find(x => x.m === e.m && x.from < C - 1e-9 && x.to > t + 1e-9);
      if (!engel) { koy(e, t, C); break; }
      t = engel.to;
    }
  }
  S.ekAdimlar = satirlar.sort((a, b) => a.from - b.from);
  const bilinen = new Set((Array.isArray(eski) ? eski : []).map(ekAdimKimligi));
  return satirlar.some(e => !bilinen.has(ekAdimKimligi(e)));
}
/* ---------- Rota değişince elle ayarlar (5557) ----------
   Çalışmanın iş anahtarı sipariş.k'dır, k rota sırasından gelir: "Rotayı güncelle"den sonra aynı anahtar başka operasyondur. Kayıttaki rota
   ile kaynağın verdiği yeni rota operasyon kimliğiyle eşlenir ve anahtar tutan bütün alanlar tek geçişte çevrilir. Kayıt her okumada eski
   rota ve eski anahtarla birlikte geldiği için sonuç kararlıdır; yazılınca ikisi birlikte yenilenir. */
/** @param {any} l */
const kimliksizUrunler = l => Array.isArray(l) ? l.map(u => !u || !Array.isArray(u.rota) ? u : Object.assign({}, u, { rota: u.rota.map((/** @type {any} */ o) => { const { opKimlik, ...x } = o; return x; }) })) : l;
/* Sipariş -> rotası [{ k, op, ad }]. Bir adımının bile kimliği bilinmeyen ya da kimliği tekrarlayan rota eşlenmez (yok sayılır). */
/** @param {any} D @returns {Map<string,{k:string,op:string,ad:string}[]>} */
function siparisRotalari(D) {
  const rotalar = new Map(((D && D.urunler) || []).map((/** @type {any} */ u) => {
    const l = (u.rota || []).map((/** @type {any} */ o) => ({ k: String(o.k), op: o.opKimlik == null ? '' : String(o.opKimlik), ad: ((o.opNo != null ? o.opNo : o.k) + ' ' + (o.ad || '')).trim() }));
    return [String(u.id), l.length && l.every((/** @type {any} */ x) => x.op) && new Set(l.map((/** @type {any} */ x) => x.op)).size === l.length ? l : null];
  }));
  const y = new Map();
  for (const s of (D && D.siparisler) || []) { const l = rotalar.get(String(s.urun)); if (l) y.set(String(s.id), l); }
  return y;
}
/* anahtar -> yeni anahtar, rotadan çıkan operasyonda null. Beklemesinin (engine compile: sipariş.b<k>) anahtarı da taşınır. Kayıttaki rotada
   olmayan ama yeni rotada olan anahtar da null'dur: önceki rotalardan kalmış kayıt yeni operasyona yapışmasın. */
/** @param {Map<string,{k:string,op:string,ad:string}[]>} eski @param {Map<string,{k:string,op:string,ad:string}[]>} yeni */
function rotaHaritasi(eski, yeni) {
  const harita = new Map(), cikan = new Map();
  for (const [e, l] of eski) {
    const y = yeni.get(e); if (!y) continue;
    const kOf = new Map(y.map(x => [x.op, x.k])), eskiK = new Set(l.map(x => x.k));
    if (l.length === y.length && l.every(x => kOf.get(x.op) === x.k)) continue;
    const yaz = (/** @type {string} */ a, /** @type {string|null} */ b) => { harita.set(e + '.' + a, b === null ? null : e + '.' + b); harita.set(e + '.b' + a, b === null ? null : e + '.b' + b); };
    for (const x of l) { const k = kOf.get(x.op) ?? null; yaz(x.k, k); if (k === null) cikan.set(e + '.' + x.k, { emir: e, ad: x.ad }); }
    for (const x of y) if (!eskiK.has(x.k)) yaz(x.k, null);
  }
  return { harita, cikan };
}
/* İş anahtarı tutan alanlar, tek liste. anahtar: nesnenin anahtarları; degerler: nesnenin değerlerindeki listeler. */
/** @type {Record<string,'anahtar'|'degerler'|'olaylar'>} */
const IS_ANAHTARLI = { locks: 'anahtar', pref: 'anahtar', elleBol: 'anahtar', gercek: 'anahtar', 'w.adimEk': 'anahtar', 'w.adimBekle': 'anahtar', 'w.durdurulan': 'anahtar', 'w.istSira': 'degerler',
  'D.fasonTermin': 'anahtar', 'D.fasonRef': 'anahtar', 'D.fasonKarar': 'anahtar', olaylar: 'olaylar' };
/** @param {any} S @param {Map<string,any>} eski @param {any} emirler @returns {boolean} */
function rotaCevir(S, eski, emirler) {
  const { harita, cikan } = rotaHaritasi(eski, siparisRotalari(S.D)); if (!harita.size) return false;
  const nesneMi = (/** @type {any} */ x) => !!x && typeof x === 'object' && !Array.isArray(x);
  /* bölünmüş adımın payı (~n) aynı payda kalır */
  const cev = (/** @type {string} */ id) => { const i = id.indexOf('~'), a = i < 0 ? id : id.slice(0, i); if (!harita.has(a)) return id; const y = harita.get(a); return y === null ? null : y + (i < 0 ? '' : id.slice(i)); };
  const anahtarCevir = (/** @type {any} */ x) => {
    if (!nesneMi(x)) return x;
    return Object.fromEntries(Object.entries(x).flatMap(([id, v]) => { const y = cev(id); return y === null ? [] : [[y, v]]; }));
  };
  const listeCevir = (/** @type {any} */ l) => Array.isArray(l) ? l.flatMap(id => { const y = typeof id === 'string' ? cev(id) : id; return y === null ? [] : [y]; }) : l;
  /** @param {string} yol @param {any} x @returns {any} */
  const alanCevir = (yol, x) => {
    const tur = IS_ANAHTARLI[yol];
    if (tur === 'anahtar') return anahtarCevir(x);
    if (tur === 'degerler') return nesneMi(x) ? Object.fromEntries(Object.entries(x).flatMap(([m, l]) => { const y = listeCevir(l); return Array.isArray(l) && l.length && !y.length ? [] : [[m, y]]; })) : x;
    if (tur === 'olaylar') return Array.isArray(x) ? x.flatMap(ev => { if (!ev || ev.tip !== 'sureOp') return [ev]; const id = cev(String(ev.id)); return id === null ? [] : [Object.assign({}, ev, { id })]; }) : x;
    if ((yol === 'w' || yol === 'D') && nesneMi(x)) return Object.assign({}, x, Object.fromEntries(Object.keys(x).filter(k => IS_ANAHTARLI[yol + '.' + k]).map(k => [k, alanCevir(yol + '.' + k, x[k])])));
    return x;
  };
  /* Kişinin kaldırılan ayarı değişiklik izine yazılır; sunucunun yeniden kurduğu gerçekleşen sayılmaz */
  const AYAR_ADI = { locks: 'kilidi', pref: 'tezgâh seçimi', elleBol: 'elle bölmesi', 'w.adimEk': 'uzaması', 'w.adimBekle': 'beklemesi', 'w.durdurulan': 'durdurması', 'w.istSira': 'istasyon sırası', 'D.fasonTermin': 'fasondan geliş günü', 'D.fasonKarar': 'fason kararı' };
  const dusen = new Map();
  for (const [yol, ad] of Object.entries(AYAR_ADI)) {
    const x = yol.split('.').reduce((/** @type {any} */ o, k) => (o ? o[k] : undefined), S);
    for (const id of nesneMi(x) ? (IS_ANAHTARLI[yol] === 'degerler' ? Object.values(x).flat() : Object.keys(x)) : []) {
      const a = String(id).split('~')[0]; if (!cikan.has(a) || (yol === 'locks' && x[id] && x[id].gecici)) continue;
      dusen.set(a, (dusen.get(a) || new Set()).add(ad));
    }
  }
  for (const alan of ['locks', 'pref', 'elleBol', 'gercek', 'w', 'olaylar']) if (S[alan] !== undefined) S[alan] = alanCevir(alan, S[alan]);
  S.D = alanCevir('D', S.D);
  if (S.plan && nesneMi(S.plan.ops)) {
    const P = S.plan, bag = (/** @type {any} */ x, /** @type {string} */ k) => { if (nesneMi(x) && typeof x[k] === 'string') { const y = cev(x[k]); if (y === null) delete x[k]; else x[k] = y; } };
    P.ops = anahtarCevir(P.ops);
    for (const [id, r] of Object.entries(P.ops)) if (r) { r.id = id; bag(r.why, 'r'); bag(r.pay, 'asil'); }
    for (const k of ['failNeden', 'bolme']) if (P[k]) P[k] = anahtarCevir(P[k]);
    for (const n of Object.values(P.failNeden || {})) bag(n, 'oncul');
    if (Array.isArray(P.fail)) P.fail = listeCevir(P.fail);
    /* uyarının metni işi anahtarıyla anar; rotası değişen emrin uyarısı yeni planla birlikte yeniden yazılır */
    if (Array.isArray(P.warn)) P.warn = P.warn.filter((/** @type {any} */ w) => !w || typeof w.id !== 'string' || !harita.has(w.id.split('~')[0]));
  }
  /* Bekleyen değişikliğin geri yamaları da eski anahtarlıdır; çevrilmezse reddetmek bütün ayarları eski anahtara döndürür. Yaması bütünüyle
     çıkan operasyona ait satır reddedilemez (geri null, sayfanın "yalnız uygulanabilir" satırı). */
  if (Array.isArray(S.bekleyen)) S.bekleyen = S.bekleyen.map((/** @type {any} */ b) => {
    if (!nesneMi(b)) return b;
    const y = Object.assign({}, b); if (b.kayan) y.kayan = anahtarCevir(b.kayan);
    if (Array.isArray(b.geri)) {
      const l = b.geri.flatMap((/** @type {any} */ g) => {
        if (!g || !Array.isArray(g.yol)) return [g];
        const yol = g.yol.join('.');
        if (g.id != null && IS_ANAHTARLI[yol] === 'anahtar') { const id = cev(String(g.id)); return id === null ? [] : [Object.assign({}, g, { id })]; }
        return ['once' in g ? Object.assign({}, g, { once: alanCevir(g.id == null ? yol : yol + '.' + g.id, g.once) }) : g];
      });
      y.geri = b.geri.length && !l.length ? null : l;
    }
    return y;
  });
  if (dusen.size) {
    const noOf = new Map((((emirler && emirler.orders) || [])).map((/** @type {any} */ o) => [String(o.id), o.no])), adOf = new Map((S.D.siparisler || []).map((/** @type {any} */ s) => [String(s.id), s.ad]));
    S.iz = [...[...dusen].map(([a, adlar]) => { const c = cikan.get(a); return { t: Date.now(), kim: '', rol: '', sayfa: 'Rota', ne: 'Rota güncellendi', ayrinti: `${noOf.get(c.emir) || adOf.get(c.emir) || c.emir} OP ${c.ad} rotadan çıktı; kaldırılan ayarı: ${[...adlar].join(', ')}` }; }), ...(S.iz || [])];
  }
  return true;
}
/* Çalışmanın açılışı, çerçevenin sırasıyla: kayıttan yükleme (zz31 yukle), kayıt çalışmadan sonra değiştiyse yeniden çeviri (zz27 rrCek,
   ilk çizimde), eski kayıtta 1650 kararlarının taşınması (zz-karar-1650, çizimden sonra), kaynak okuması (zz31 kaynakUygula) ve başlamış adımlar (zz31 calisanUygula);
   st sayfanın stOf'uyla aynı yoldan (durum.js stTamKur). calisma: ortak çalışma kaydı (S), kayit: Reçete ve Rota
   kaydı, kaynak: { durum, ek } (çerçevenin kaynakOku cevabı) ya da null. Girdiler değişmez. Dönen: { S, st }; çalışma yoksa null. */
function girdiKur(calisma, kayit, kaynak, bugun) {
  if (!calisma || !calisma.D) return null;
  const S = clone(calisma); tmiTabanKur(S.D, bugun);
  const kayittakiRota = siparisRotalari(S.D), ilkSurum = S.dataVer;
  const k = kayit && kayit.items ? kayit : null;
  /* veri değişince plan eskir (S.dataVer), çerçevedeki gibi (zz27 rrCek, zz31 kaynakUygula); başlamış adım planı eskitmez. Kayıt okunmuş
     sayılır (rrSavedAt): sayfa çalışmayı yazınca aynı kayıt yeniden çevrilip planı her açılışta yeniden eskitmez. */
  if (k && S.rrSavedAt != null && (k.savedAt || 0) !== S.rrSavedAt) {
    const D = tmiCevir(k, null, S.D, bugun); S.rrSavedAt = k.savedAt || 0;
    const ayni = rrEsit(Object.assign({}, D, { urunler: kimliksizUrunler(D.urunler) }), Object.assign({}, S.D, { urunler: kimliksizUrunler(S.D.urunler) }));
    if (!ayni) { S.D = D; S.dataVer = (+S.dataVer || 0) + 1; }
  }
  karar1650Goc(S);
  const kn = kaynak && kaynak.durum ? kaynak : null;
  /* biten iş motorun girdisinden düşer, sayfanın stOf'u gibi (zz31): sunucunun iş emri durumu, okunamadıysa kayıttaki kopyası */
  const bitenler = () => tmiBitenler((kn && kn.durum.emirler) || k, S.D, kn ? kn.durum : k);
  const stBitenle = (b = bitenler()) => bitenUygula(stTamKur(S), b);
  if (kn && kaynakBirlestir(S.D, k, kn, bugun).length) S.dataVer = (+S.dataVer || 0) + 1;
  /* Adımları aynı içerikte iki operasyon yer değiştirince kaynak farkı görünmez; plan yine de eskir */
  if (rotaCevir(S, kayittakiRota, kn ? kn.durum.emirler : k) && S.dataVer === ilkSurum) S.dataVer = (+S.dataVer || 0) + 1;
  if (kn) {
    if (otoArizaGerekli(S, kn.durum.machines) && otoArizaUygula(S, kn.durum.machines, compile(stBitenle()))) S.dataVer = (+S.dataVer || 0) + 1;
    if (kn.ek && otoBakimUygula(S, kn.ek.bakimlar, parseT(S.D, duvarSaati(Date.now())))) S.dataVer = (+S.dataVer || 0) + 1;
    if (kn.ek && otoBakimUygula(S, kn.ek.planliDuruslar, parseT(S.D, duvarSaati(Date.now())), true)) S.dataVer = (+S.dataVer || 0) + 1;
    if (Array.isArray(kn.durum.calisanAdimlar)) {
      const cx = compile(stBitenle());
      /* çerçevede tmiCalisanlar sunucunun emirleriyle sarılıdır (zz40 sunucuyla); burada aynı kayıt doğrudan verilir */
      const y = tmiCalisanlar(kn.durum, sunucuKaydi(k, kn.durum, S.D, bugun), S.D, cx.st.now); if (y) calisanBirlestir(S, y, cx);
    }
    if (kn.ek && Array.isArray(kn.ek.ekAdimlar)) {
      const eski = S.ekAdimlar; S.ekAdimlar = [];
      if (kn.ek.ekAdimlar.length && ekAdimUygula(S, kn.ek.ekAdimlar, kn.durum.calisanAdimlar, tmiIslemler(sunucuKaydi(k, kn.durum, S.D, bugun), S.D), compile(stBitenle()), tmiSaat(S.D, Date.now()), eski)) S.dataVer = (+S.dataVer || 0) + 1;
    }
  }
  const b = bitenler();
  if (kn && kn.durum.emirler && Array.isArray(kn.durum.emirler.orders)) cikarmaTazele(S, b);
  return { S, st: stBitenle(b) };
}

/* 657 a: kayıt yoksa yeni Planlama sayfası boş çalışmayı sunucuya kurdurur. Değerler çerçevenin yeniCalisma'sıyla aynıdır (a-durum.js ve
   zz31-tmi.betik): veri Reçete ve Rota kaydından (kayıt yoksa boş kayıttan), kayıt okunmuş sayılır, 1650 kararının varsayılanı konur. */
/* 3414-4 b: yeni çalışma kapatılabilen bütün kısıtlar kapalı başlar; planlamacı Kokpit Ayarlar'dan tek tek açar. Var olan çalışmanın
   listesi kendi kararıdır, değişmez. Arıza payı ve termin tamponu kısıt listesinde değil param.tampon'dadır; o da kapalı başlar.
   Rota sırası ve çalışma günü açık başlar: onlarsız plan atölyede uygulanamaz, kapatmak yalnız deneme içindir. */
const YENI_CALISMA_KAPALI = Object.keys(GEVSEK).filter(k => k !== 'tampon' && k !== 'rota' && k !== 'calismaGunu');
const BOS_KAYIT = { items: [], routes: {}, machines: [], stations: [], opdefs: [], orders: [], people: [] };
function yeniCalismaKur(kayit, kaynak, bugun) {
  const k = kayit && kayit.items ? kayit : null;
  const D = tmiCevir(k || BOS_KAYIT, kaynak && kaynak.durum ? kaynak : null, null, bugun);
  if (D.planDenge == null) D.planDenge = 25;
  tmiTabanKur(D, bugun);
  return {
    surum: 2, setId: 'tmi', D, down: [], ekMesai: [], locks: {}, pref: {},
    w: { dondurma: 0, famK: 0.3, mat: 'karma', sure: 10 },
    param: { tampon: false, tamponZ: 1.28, acilPay: 0.05, maxChg: 15, chgTL: 50, bolmeKip: 'otomatik', bolmeMin: 5, bolmeMaks: 3, bolmeEsik: 1000 }, kapali: YENI_CALISMA_KAPALI.slice(), kisitSurum: 2, bedel: null,
    olaylar: [], plan: null, dataVer: 1, senaryolar: [], canli: null, canliSurum: 0, tabanSurum: 0, iz: [], rrSavedAt: k && k.savedAt ? k.savedAt : 0,
  };
}
