import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kalipHatasi, numaraDonemi, numaraKur } from '#paylasilan/numara.ts';
import { STOK_AYARLARI } from '#paylasilan/ayarlar/stok.ts';
import { artikLotlar, BIRLESMIS_LOT, bolunenSayildiMi, calisilanLotEngeli, hataliLotAdaylari, parcaninMalzemeleri, HATALI_LOTLA_CALISILMAZ, birlesmeEngeli, birlesmeSoyMiktari, birlesmeUstu, islenmisLotMetni, type BirlesecekLot, REWORK_ADIMI_BELIRSIZ, REWORK_ANA_LOT_YOK, reworkAyriSurer, type ReworkKatilimi, BOS_SAYACLAR, HURDA_LOTU, KARANTINA_BEKLER, KARANTINA_SECENEGI, kaliteLotu, kaliteLotuEngeli, karantinaLotuMu, kararliKarantina, LOT_HARF_SIRASI_EN_COK, harfEki, lotDagilimi, lotNoEkli, lotBolmeSatiri, lotGonderimi, sonrakiEk, uretimLotuSecenekleri, uretimLotuTeslimEngeli , devirUyarisi, type DevirAdimi, type DevredilecekLot, hedefDevirEngeli, LOT_EMRI_ACIK, lotDevirEngeli, hurdaLotuMu, numaraDegismezNedeni } from './uretim-lotu-kurallar.ts';

test('4620 harf eki: I, O, K, H, W atlanir; 21 harften sonra AA, AB', () => {
  const tek = Array.from({ length: 21 }, (_, i) => harfEki(i + 1));
  assert.equal(tek.join(''), 'ABCDEFGJLMNPQRSTUVXYZ');
  for (const yasak of ['I', 'O', 'K', 'H', 'W']) assert.ok(!tek.includes(yasak), `${yasak} ek olmaz`);
  assert.equal(harfEki(22), 'AA');
  assert.equal(harfEki(23), 'AB');
  assert.equal(harfEki(42), 'AZ');
  assert.equal(harfEki(43), 'BA');
  assert.equal(harfEki(LOT_HARF_SIRASI_EN_COK), 'ZZ');
  assert.equal(new Set(Array.from({ length: LOT_HARF_SIRASI_EN_COK }, (_, i) => harfEki(i + 1))).size, LOT_HARF_SIRASI_EN_COK, 'ekler tekil');
});

test('4620 harf eki sinir disi null', () => {
  for (const s of [0, -1, 1.5, LOT_HARF_SIRASI_EN_COK + 1]) assert.equal(harfEki(s), null);
});

test('4620 ek uzamaz: -C bolununce -D ve -E (kok sayacindan)', () => {
  let s = BOS_SAYACLAR;
  const ekler: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    const r = sonrakiEk(s, i % 2 === 0 ? 'bolme' : 'birlesme');
    assert.ok(r.tamam);
    ekler.push(r.ek);
    s = r.sayaclar;
  }
  assert.deepEqual(ekler, ['A', 'B', 'C', 'D', 'E']);
  assert.equal(lotNoEkli('UL-2600123', ekler[2]!), 'UL-2600123-C');
});

test('4694 hatali lotu -H, sonra -H02; eski -K hurdasi -H<n>, rework -W<n>; sayaclar kok basina, harf sayaci degismez', () => {
  let s = { harf: 3, k: 2, h: 0, w: 0 };
  const ekler: string[] = [];
  for (const tur of ['karantina', 'karantina', 'hurda', 'karantina', 'rework', 'karantina'] as const) {
    const r = sonrakiEk(s, tur);
    assert.ok(r.tamam);
    ekler.push(r.ek);
    s = r.sayaclar;
  }
  assert.deepEqual(ekler, ['H', 'H02', 'H3', 'H04', 'W1', 'H05']);
  assert.deepEqual(s, { harf: 3, k: 2, h: 5, w: 1 });
  const onuncu = sonrakiEk({ harf: 0, k: 0, h: 9, w: 0 }, 'karantina');
  assert.ok(onuncu.tamam);
  assert.equal(onuncu.ek, 'H010', 'bastaki sifir eski hurda lotundan (-H10) ayirir');
  assert.equal(new Set(ekler).size, ekler.length);
});

test('4694 numara degismezlik nedenleri: rework, yolda, ayrilmis, hazirlik, eksi; engelsizde degisir', () => {
  const d = { rework: false, yoldaki: null, ayrilan: false, hazirlikta: false, eksi: false };
  assert.equal(numaraDegismezNedeni(d), null);
  assert.deepEqual([
    numaraDegismezNedeni({ ...d, rework: true }), numaraDegismezNedeni({ ...d, yoldaki: 'TR-1' }), numaraDegismezNedeni({ ...d, ayrilan: true }),
    numaraDegismezNedeni({ ...d, hazirlikta: true }), numaraDegismezNedeni({ ...d, eksi: true }),
  ], ['rework lotu numarasını korur', 'lot yolda (TR-1)', 'lotun bir kısmı teslim için ayrılmış', 'lot hazırlık yerinde', 'lotun eksiye düşmüş stoğu var']);
});

test('4620 harfler bitince bolme reddedilir', () => {
  const r = sonrakiEk({ ...BOS_SAYACLAR, harf: LOT_HARF_SIRASI_EN_COK }, 'bolme');
  assert.equal(r.tamam, false);
});

test('4620 kok numara kalibi gecerli ve yila gore UL-<yy><5 hane>', () => {
  const kalip = STOK_AYARLARI['stok.uretim-lotu-no'].varsayilan;
  assert.equal(kalipHatasi(kalip, []), null);
  assert.equal(numaraDonemi(kalip), 'yil', 'sayac yila gore sifirlanir (V3)');
  assert.equal(numaraKur(kalip, { yil: 2026, ay: 12, sira: 123 }), 'UL-2600123');
});

test('4620 D2 hazirlikta dogum: cok emirli listede parca toplami karsilanana esit, adimi asmaz, ayni emir ayni adimda tek lot', () => {
  const adimlar = [
    { adimId: 1, malzemeId: 7, partiId: 11, toplanan: 3000n },
    { adimId: 2, malzemeId: 7, partiId: 12, toplanan: 5000n },
    { adimId: 3, malzemeId: 8, partiId: 21, toplanan: 2000n },
  ];
  const istekler = [
    { istekId: 100, malzemeId: 7, uretimEmriId: 501, karsilanan: 2000n },
    { istekId: 101, malzemeId: 7, uretimEmriId: 502, karsilanan: 4000n },
    { istekId: 102, malzemeId: 7, uretimEmriId: 501, karsilanan: 2000n },
    { istekId: 103, malzemeId: 8, uretimEmriId: 502, karsilanan: 1500n },
  ];
  const p = lotDagilimi(adimlar, istekler);
  const ozet = p.map((x) => `${x.adimId}:${x.uretimEmriId}:${x.miktar}`);
  // 501 adim 1'den 2; 502 adim 1'den 1, adim 2'den 3; 501'in ikinci istegi adim 2'den 2 (ayri adim, ayri lot); 502 malzeme 8'den 1.5.
  assert.deepEqual(ozet, ['1:501:2000', '1:502:1000', '2:502:3000', '2:501:2000', '3:502:1500']);
  for (const a of adimlar) assert.ok(p.filter((x) => x.adimId === a.adimId).reduce((t, x) => t + x.miktar, 0n) <= a.toplanan, 'adim asilmaz');
  assert.equal(p.reduce((t, x) => t + x.miktar, 0n), istekler.reduce((t, x) => t + x.karsilanan, 0n), 'toplam karsilanana esit');
  assert.equal(new Set(p.map((x) => `${x.adimId}:${x.uretimEmriId}`)).size, p.length, '(adim, emir) tekil');
  // Ayni emrin ayni adimdan iki istegi tek lotta birlesir.
  const birlesik = lotDagilimi([{ adimId: 9, malzemeId: 7, partiId: null, toplanan: 5000n }],
    [{ istekId: 1, malzemeId: 7, uretimEmriId: 600, karsilanan: 1000n }, { istekId: 2, malzemeId: 7, uretimEmriId: 600, karsilanan: 2000n }]);
  assert.deepEqual(birlesik, [{ adimId: 9, malzemeId: 7, partiId: null, uretimEmriId: 600, miktar: 3000n }]);
});

test('4620 D4 lot teslim engeli: iptal, malzeme, emir, stoksuz lot ve başka parti 400; yoldaki lot 409', () => {
  const l = { durum: 'acik' as const, malzemeId: 7, uretimEmriId: 600, lotPartisi: 90, yoldaki: null };
  const g = { malzemeId: 7, partiId: undefined, uretimEmriId: undefined };
  assert.equal(uretimLotuTeslimEngeli(l, g), null);
  assert.equal(uretimLotuTeslimEngeli(l, { ...g, partiId: 90, uretimEmriId: 600 }), null);
  const red = (x: Parameters<typeof uretimLotuTeslimEngeli>[0], y: Parameters<typeof uretimLotuTeslimEngeli>[1]) => uretimLotuTeslimEngeli(x, y)?.cakisma;
  assert.equal(red({ ...l, durum: 'iptal' }, g), false);
  assert.equal(red(l, { ...g, malzemeId: 8 }), false);
  assert.equal(red(l, { ...g, uretimEmriId: 601 }), false);
  assert.equal(red({ ...l, lotPartisi: null }, g), false);
  assert.equal(red(l, { ...g, partiId: 91 }), false, 'kaynak LT ya da başka parti');
  assert.deepEqual(uretimLotuTeslimEngeli({ ...l, yoldaki: { no: 'TS-1' } }, g), { ileti: 'Lot yolda (TS-1); önce alınsın ya da geri çekilsin.', cakisma: true });
});

test('4620 D4/D5 lot gönderimi: tek satırda bütünü geçer, azı bölünür; başka durumda ya da başka yerde pay, sıfır ve fazlası nedenle reddedilir', () => {
  const satir = { konumId: 1, statuId: null, kaliteDurumu: 'serbest', miktar: 4000n };
  const g = { konumId: 1, statuId: null, kaliteDurumu: 'serbest', miktar: 4000n };
  const neden = (ek: string) => `Lotun tamamı gönderilir (4).${ek} Kısmi teslim yalnız lot tek yerde ve tek durumdayken bölünerek yapılır.`;
  assert.deepEqual(lotGonderimi([satir, { ...satir, konumId: 2, miktar: 0n }], g), { tur: 'tamami' }, 'boş satır sayılmaz');
  assert.deepEqual(lotGonderimi([satir], { ...g, miktar: 3000n }), { tur: 'bolme' });
  assert.deepEqual(lotGonderimi([satir], { ...g, miktar: 0n }), { tur: 'red', ileti: neden('') });
  assert.deepEqual(lotGonderimi([satir], { ...g, miktar: 5000n }), { tur: 'red', ileti: neden('') });
  assert.deepEqual(lotGonderimi([{ ...satir, miktar: 3000n }, { ...satir, kaliteDurumu: 'karar_bekliyor', miktar: 1000n }], { ...g, miktar: 3000n }),
    { tur: 'red', ileti: neden(' Lotun bir kısmı bu yerde başka durumda (statü ya da kalite).') });
  assert.deepEqual(lotGonderimi([{ ...satir, miktar: 3000n }, { ...satir, konumId: 2, miktar: 1000n }], { ...g, miktar: 4000n }),
    { tur: 'red', ileti: neden(' Lotun bir kısmı başka yerde.') }, 'toplam tutsa da satır tutmuyor');
  assert.deepEqual(lotGonderimi([{ ...satir, miktar: 3000n }, { ...satir, konumId: 2, miktar: 1000n }], { ...g, miktar: 1000n }).tur, 'red', 'karışık lot bölünmez');
  const kalan = [{ ...satir, miktar: 3000n }, { ...satir, konumId: 2, statuId: 7, miktar: 1000n }];
  assert.deepEqual(lotGonderimi(kalan, { ...g, miktar: 3000n }), { tur: 'bolme' }, 'öteki yerde kalanı olan hammadde satırının bütünü gider (5576)');
  assert.equal(lotGonderimi(kalan, { ...g, miktar: 2000n }).tur, 'red', 'kalanın bir kısmı gitmez');
  assert.equal(lotGonderimi([...kalan, { ...satir, kaliteDurumu: 'sartli', miktar: 1000n }], { ...g, miktar: 3000n }).tur, 'red', 'aynı yerde başka kalitesi varken gitmez');
  assert.equal(lotGonderimi([{ ...satir, statuId: 7 }, { ...satir, konumId: 2 }], { ...g, statuId: 7 }).tur, 'red', 'işlenmiş parça bölünmeden gitmez');
  assert.deepEqual(lotGonderimi([{ ...satir, statuId: 7 }], { ...g, statuId: 7, miktar: 1000n }), { tur: 'bolme' }, 'statülü tek satır bölünür');
});

test('4620 D5 elle bölme satırı: tek dolu satır ve sıfır ile tamamı arasındaki miktar; boş, karışık, sıfır ve tamamı nedenle', () => {
  const satir = { konumId: 1, statuId: 3, kaliteDurumu: 'serbest', miktar: 10000n };
  assert.deepEqual(lotBolmeSatiri([satir, { ...satir, konumId: 2, miktar: 0n }], 3000n), { satir });
  assert.deepEqual(lotBolmeSatiri([], 1000n), { ileti: 'Lotun stoğu yok; bölünecek miktar yok.' });
  assert.deepEqual(lotBolmeSatiri([satir, { ...satir, konumId: 2, miktar: 1000n }], 1000n), { ileti: 'Lotun bir kısmı başka yerde. Lot yalnız tek yerde ve tek durumdayken bölünür.' });
  assert.deepEqual(lotBolmeSatiri([satir, { ...satir, kaliteDurumu: 'karar_bekliyor', miktar: 1000n }], 1000n),
    { ileti: 'Lotun bir kısmı bu yerde başka durumda (statü ya da kalite). Lot yalnız tek yerde ve tek durumdayken bölünür.' });
  assert.deepEqual(lotBolmeSatiri([satir], 0n), { ileti: 'Bölme lotun tamamından (10) az ve sıfırdan büyük olur.' });
  assert.deepEqual(lotBolmeSatiri([satir], 10000n), { ileti: 'Bölme lotun tamamından (10) az ve sıfırdan büyük olur.' });
});

test('4620 D4b Okut seçenekleri: yolda, depoda, istasyonda, stoksuz ve kapalı kart; önerilen ana eylemdir', () => {
  const temel = { kartAcik: true, gelen: null, yoldaki: null, yerVar: true, stoklu: true, istasyonda: false, baslamis: false, siradaki: 'ORN Freze', anaEylem: 'teslim-et' as const };
  const depoda = uretimLotuSecenekleri(temel);
  assert.deepEqual(depoda, {
    isEmri: { acik: false, metin: 'Lot bir istasyonunda değil; önce istasyona teslim edilir.' }, teslimEt: { acik: true, metin: 'Sıradaki: ORN Freze' },
    teslimAl: { acik: false, metin: 'Bu yere yolda değil.' }, onerilen: 'teslim-et',
  });
  const bana = uretimLotuSecenekleri({ ...temel, yerVar: false, gelen: { hedef: 'ORN Freze', miktar: '4' }, yoldaki: { hedef: 'ORN Freze' }, anaEylem: 'teslim-al' });
  assert.deepEqual([bana.teslimAl, bana.teslimEt.acik, bana.isEmri.metin, bana.onerilen], [{ acik: true, metin: 'ORN Freze için yolda · 4' }, false, 'Lot yolda; önce teslim alınsın.', 'teslim-al']);
  const baskasina = uretimLotuSecenekleri({ ...temel, yerVar: false, yoldaki: { hedef: 'ORN Torna' } });
  assert.deepEqual([baskasina.teslimAl, baskasina.teslimEt.metin], [{ acik: false, metin: 'Lot ORN Torna için yolda.' }, 'Lot yolda; önce teslim alınsın.']);
  const istasyonda = uretimLotuSecenekleri({ ...temel, istasyonda: true, baslamis: true, anaEylem: 'ise-git' });
  assert.deepEqual([istasyonda.isEmri, istasyonda.teslimEt.acik, istasyonda.onerilen], [{ acik: true, metin: 'İşe geç' }, true, 'is-emri']);
  assert.equal(uretimLotuSecenekleri({ ...temel, istasyonda: true, anaEylem: 'isi-ac' }).isEmri.metin, 'İşi aç');
  const stoksuz = uretimLotuSecenekleri({ ...temel, yerVar: false, stoklu: false });
  assert.deepEqual([stoksuz.teslimEt.metin, stoksuz.isEmri.metin], ['Lotun stoğu yok.', 'Lotun stoğu yok.']);
  const islendi = uretimLotuSecenekleri({ ...temel, yerVar: false, stoklu: false, islendi: islenmisLotMetni({ opNo: 20, ad: 'Freze' }) });
  assert.deepEqual([islendi.teslimEt.metin, islendi.isEmri.metin], ['Bu malzeme işlendi; sıradaki adım OP 20 Freze.', 'Bu malzeme işlendi; sıradaki adım OP 20 Freze.']);
  assert.equal(islenmisLotMetni(null), 'Bu malzeme işlendi; emrin adımları bitti.');
  assert.equal(uretimLotuSecenekleri({ ...temel, stoklu: true, yerVar: false }).teslimEt.metin, 'Lot senin yerinde değil.');
  assert.equal(uretimLotuSecenekleri({ ...temel, siradaki: null }).teslimEt.metin, 'Nereye: istasyon ya da yer okut.');
  const kapali = uretimLotuSecenekleri({ ...temel, kartAcik: false });
  assert.deepEqual([kapali.isEmri.acik, kapali.teslimEt.metin], [false, 'Kart kapalı.']);
});

test('4620 D5c hatalı lotu: yalnız -H, -H0<n> ve eski -K<n> eki kalite kararı bekler; teslim engeli ve Okut seçenekleri nedeni yazar', () => {
  assert.deepEqual(['UL-2600001-H', 'UL-2600001-H02', 'UL-2600001-H010', 'UL-2600001-H10'].map((x) => [karantinaLotuMu(x), hurdaLotuMu(x)]),
    [[true, false], [true, false], [true, false], [false, true]]);
  assert.deepEqual(['UL-2600001-K1', 'UL-2600001-K12', 'UL-2600001', 'UL-2600001-A', 'UL-2600001-H1', 'UL-2600001-W1', null].map(karantinaLotuMu),
    [true, true, false, false, false, false, false]);
  const l = { durum: 'acik' as const, malzemeId: 7, uretimEmriId: 600, lotPartisi: null, yoldaki: null, uretimLotNo: 'UL-2600001-K1' };
  assert.deepEqual(uretimLotuTeslimEngeli(l, { malzemeId: 7, partiId: undefined, uretimEmriId: undefined }), { ileti: KARANTINA_BEKLER, cakisma: false });
  const temel = { kartAcik: true, gelen: null, yoldaki: null, yerVar: true, stoklu: true, istasyonda: true, baslamis: false, siradaki: null, anaEylem: 'isi-ac' as const };
  const k = uretimLotuSecenekleri({ ...temel, kaliteEngeli: KARANTINA_SECENEGI });
  assert.deepEqual([k.isEmri, k.teslimEt], [{ acik: false, metin: KARANTINA_SECENEGI }, { acik: false, metin: KARANTINA_SECENEGI }]);
  assert.equal(uretimLotuSecenekleri(temel).isEmri.acik, true);
});

test('4620 D5d kalite eki lotları: -K kararsız kalitede, kararlı kapandı; -H hurda; -W rework (engelsiz); engel ve Okut seçeneği nedenli', () => {
  assert.deepEqual([
    kaliteLotu('UL-2600001-K1', null), kaliteLotu('UL-2600001-K1', 'kabul'), kaliteLotu('UL-2600001-H1', null), kaliteLotu('UL-2600001-W2', null), kaliteLotu('UL-2600001-A', null), kaliteLotu(null, null),
  ], ['kalitede', 'kapandi', 'hurda', 'rework', null, null]);
  assert.deepEqual([null, 'hurda', 'rework', 'kabul'].map((k) => kaliteLotu('UL-2600001-H', k)), ['kalitede', 'hurda', 'kapandi', 'kapandi'], 'hurdada -H kendisi hurda lotu');
  assert.equal(kaliteLotuEngeli('UL-2600001-H02', 'hurda')?.ileti, HURDA_LOTU);
  assert.deepEqual(kaliteLotuEngeli('UL-2600001-K1', 'sartli_kabul')?.ileti, 'Lot kalite kararıyla kapandı (şartlı kabul); teslim edilmez, bölünmez.');
  assert.deepEqual([kaliteLotuEngeli('UL-2600001-H1', null)?.ileti, kaliteLotuEngeli('UL-2600001-W1', null)], [HURDA_LOTU, null]);
  const l = { durum: 'acik' as const, malzemeId: 7, uretimEmriId: 600, lotPartisi: 5, yoldaki: null };
  const g = { malzemeId: 7, partiId: undefined, uretimEmriId: undefined };
  assert.deepEqual([
    uretimLotuTeslimEngeli({ ...l, uretimLotNo: 'UL-2600001-K1', kaliteKarari: 'red' }, g)?.ileti, uretimLotuTeslimEngeli({ ...l, uretimLotNo: 'UL-2600001-H1' }, g)?.ileti,
    uretimLotuTeslimEngeli({ ...l, uretimLotNo: 'UL-2600001-W1' }, g),
  ], [kararliKarantina('red'), HURDA_LOTU, null]);
  const temel = { kartAcik: true, gelen: null, yoldaki: null, yerVar: true, stoklu: true, istasyonda: true, baslamis: false, siradaki: null, anaEylem: 'isi-ac' as const };
  const k = uretimLotuSecenekleri({ ...temel, kaliteEngeli: kaliteLotuEngeli('UL-2600001-H1', null)?.kisa ?? null });
  assert.deepEqual([k.isEmri, k.teslimEt], [{ acik: false, metin: 'Hurda lotu.' }, { acik: false, metin: 'Hurda lotu.' }]);
  assert.equal(uretimLotuSecenekleri({ ...temel, kaliteEngeli: kaliteLotuEngeli('UL-2600001-W1', null)?.kisa ?? null }).isEmri.acik, true);
});

test('4620 D6 birleşme koşulları (T9, madde 2 a): ilk tutmayan koşul lot no ile döner; farklı kök yalnız aynı listeden ve hazırlık dışında', () => {
  const satir = (konumId = 5, statuId: number | null = 7, kaliteDurumu = 'serbest', miktar = 3000n) => ({ konumId, statuId, kaliteDurumu, miktar });
  const lot = (id: number, d: Partial<BirlesecekLot> = {}): BirlesecekLot => ({
    id, lotNo: `UL-2600001-${String.fromCharCode(64 + id)}`, uretimEmriId: 1, malzemeId: 10, kaynakPartiId: 20, rotaRevizyonuId: 30, mamulRevizyonu: 'A',
    atlananAdimlar: [], durum: 'acik', birlesti: false, kaliteKarari: null, yoldaki: null, kokId: 1, toplamaId: 40, hazirlikta: false,
    stok: [{ malzemeId: 10, satirlar: [satir()] }], ...d,
  });
  assert.equal(birlesmeEngeli([lot(1), lot(2), lot(3)]), null);
  const m = (l: BirlesecekLot[]) => birlesmeEngeli(l)?.ileti;
  assert.match(m([lot(1)])!, /en az iki/);
  assert.match(m(Array.from({ length: 21 }, (_, i) => lot(i + 1)))!, /en çok 20/);
  assert.match(m([lot(1), lot(1)])!, /iki kez/);
  assert.equal(m([lot(1), lot(2, { durum: 'iptal' })]), 'UL-2600001-B: malzeme kartı iptal edilmiş.');
  assert.deepEqual(birlesmeEngeli([lot(1), lot(2, { birlesti: true })])?.cakisma, true);
  assert.equal(m([lot(1), lot(2, { lotNo: 'UL-2600001-K1' })]), `UL-2600001-K1: ${KARANTINA_BEKLER}`);
  assert.equal(m([lot(1), lot(2, { lotNo: 'UL-2600001-H1' })]), `UL-2600001-H1: ${HURDA_LOTU}`);
  assert.equal(m([lot(1), lot(2, { lotNo: 'UL-2600001-W1' })]), 'UL-2600001-W1: Rework lotu birleştirilmez.');
  assert.deepEqual(birlesmeEngeli([lot(1), lot(2, { yoldaki: 'TS-1' })]), { ileti: 'UL-2600001-B: lot yolda (TS-1); önce alınsın ya da geri çekilsin.', cakisma: true });
  assert.match(m([lot(1), lot(2, { stok: [{ malzemeId: 10, satirlar: [satir(5, 7, 'serbest', 0n)] }] })])!, /B: lotun stoğu yok/);
  assert.match(m([lot(1), lot(2, { stok: [{ malzemeId: 10, satirlar: [satir(), satir(6)] }] })])!, /B: lot birden çok yerde/);
  assert.match(m([lot(1), lot(2, { uretimEmriId: 2 })])!, /B: başka emrin/);
  assert.match(m([lot(1), lot(2, { kaynakPartiId: 21 })])!, /B: malzeme ya da malzeme lotu \(döküm\)/);
  assert.match(m([lot(1), lot(2, { malzemeId: 11 })])!, /B: malzeme ya da malzeme lotu/);
  assert.match(m([lot(1), lot(2, { rotaRevizyonuId: 31 })])!, /B: rota ya da mamul revizyonu/);
  assert.match(m([lot(1), lot(2, { mamulRevizyonu: 'B' })])!, /B: rota ya da mamul revizyonu/);
  assert.match(m([lot(1), lot(2, { atlananAdimlar: [3] })])!, /B: rota ya da mamul revizyonu/);
  assert.match(m([lot(1), lot(2, { stok: [{ malzemeId: 10, satirlar: [satir()] }, { malzemeId: 12, satirlar: [satir()] }] })])!, /B: lotlardaki malzemeler farklı/);
  for (const s of [satir(6), satir(5, 8), satir(5, null), satir(5, 7, 'karar_bekliyor')]) {
    assert.match(m([lot(1), lot(2, { stok: [{ malzemeId: 10, satirlar: [s] }] })])!, /B: yer, son operasyon \(statü\) ya da kalite durumu farklı/);
  }
  // Farklı kök: aynı listede ve hazırlık dışında birleşir; farklı liste ya da hazırlıkta durur (Risk D6 soru 1).
  assert.equal(birlesmeEngeli([lot(1), lot(2, { kokId: 2 })]), null);
  assert.equal(m([lot(1), lot(2, { kokId: 2, toplamaId: 41 })]), 'Lotlar farklı hazırlık listelerinden doğdu; birleşmez.');
  assert.equal(m([lot(1), lot(2, { kokId: 2, hazirlikta: true })]), 'UL-2600001-B: lot hazırlık yerinde; önce teslim edilsin.');
  assert.equal(birlesmeEngeli([lot(1, { hazirlikta: true }), lot(2, { hazirlikta: true })]), null, 'aynı kökte hazırlıkta da birleşir');
});

test('4620 D7c2b -W ana lota katılır: katılmış kol ya da aynı emir, aynı son adım, belirsiz değil; ana lot seçilmeli; -K ve -H aynen', () => {
  const satir = { konumId: 5, statuId: 7, kaliteDurumu: 'serbest', miktar: 3000n };
  const lot = (id: number, d: Partial<BirlesecekLot> = {}): BirlesecekLot => ({
    id, lotNo: `UL-2600001-${String.fromCharCode(64 + id)}`, uretimEmriId: 1, malzemeId: 10, kaynakPartiId: 20, rotaRevizyonuId: 30, mamulRevizyonu: 'A',
    atlananAdimlar: [], durum: 'acik', birlesti: false, kaliteKarari: null, yoldaki: null, kokId: 1, toplamaId: 40, hazirlikta: false,
    stok: [{ malzemeId: 10, satirlar: [satir] }], ...d,
  });
  const w = (id: number, d: Partial<BirlesecekLot> = {}) => lot(id, { lotNo: `UL-2600001-W${String(id)}`, uretimEmriId: 2, ...d });
  const adim = (opNo: number | null, belirsiz = false) => ({ opNo, belirsiz });
  const katilim = (adimlar: [number, { opNo: number | null; belirsiz: boolean }][], katilan = [2]): ReworkKatilimi => ({ katilanEmirler: new Set(katilan), sonAdimlar: new Map(adimlar) });
  const ayni = katilim([[1, adim(10)], [3, adim(10)]]);
  assert.equal(birlesmeEngeli([lot(1), w(3)], ayni), null, 'katılmış kolun -W\'si');
  assert.equal(birlesmeEngeli([lot(1), w(3, { uretimEmriId: 1 })], katilim([[1, adim(10)], [3, adim(10)]], [])), null, 'kök yolu: -W ana emirde');
  assert.equal(birlesmeEngeli([lot(1), w(3)])?.ileti, 'UL-2600001-W3: Rework lotu birleştirilmez.', 'katılım bilgisi yoksa bugünkü engel');
  assert.match(birlesmeEngeli([lot(1), w(3)], katilim([[1, adim(10)], [3, adim(10)]], []))!.ileti, /W3: başka emrin lotu/, 'katılmamış kol');
  assert.match(birlesmeEngeli([lot(1), w(3, { uretimEmriId: 9 })], ayni)!.ileti, /W3: başka emrin lotu/, 'yabancı emir');
  assert.match(birlesmeEngeli([lot(1), lot(2, { uretimEmriId: 2 }), w(3)], katilim([[1, adim(10)], [2, adim(10)], [3, adim(10)]]))!.ileti, /B: başka emrin lotu/, 'kolun -W dışı lotu katılmaz');
  assert.deepEqual(birlesmeEngeli([lot(1), w(3)], katilim([[1, adim(20)], [3, adim(10)]])), { ileti: reworkAyriSurer(20), cakisma: true });
  assert.deepEqual(birlesmeEngeli([lot(1), w(3)], katilim([[1, adim(10)], [3, adim(null)]])), { ileti: reworkAyriSurer(10), cakisma: true }, '-W adımı yapmadı');
  assert.deepEqual(birlesmeEngeli([lot(1), w(3)], katilim([[1, adim(null, true)], [3, adim(10)]])), { ileti: REWORK_ADIMI_BELIRSIZ, cakisma: true });
  assert.equal(birlesmeEngeli([w(3), w(4)], katilim([[3, adim(10)], [4, adim(10)]]))?.ileti, REWORK_ANA_LOT_YOK);
  assert.equal(birlesmeEngeli([lot(1), lot(2, { lotNo: 'UL-2600001-K1' }), w(3)], ayni)?.ileti, `UL-2600001-K1: ${KARANTINA_BEKLER}`);
  assert.equal(birlesmeEngeli([lot(1), lot(2, { lotNo: 'UL-2600001-H1' }), w(3)], ayni)?.ileti, `UL-2600001-H1: ${HURDA_LOTU}`);
  assert.match(birlesmeEngeli([lot(1), w(3, { stok: [{ malzemeId: 10, satirlar: [{ ...satir, statuId: 8 }] }] })], ayni)!.ileti, /W3: yer, son operasyon/, 'T9 engelleri -W için aynen');
  assert.equal(birlesmeUstu([w(3), lot(5), lot(4)]).id, 4, 'yeni lotun üstü ana emrin en küçük lotu');
  assert.equal(birlesmeUstu([lot(2), lot(1)]).id, 1);
});

test('4620 D6 soy miktarı kart malzemesindendir; orada stok yoksa ilk stoklu malzemeden (Risk D6 soru 2); birleşen kart teslim edilmez', () => {
  const b = (miktar: bigint) => ({ konumId: 1, statuId: null, kaliteDurumu: 'serbest', miktar });
  assert.equal(birlesmeSoyMiktari({ malzemeId: 10, stok: [{ malzemeId: 12, satirlar: [b(5000n)] }, { malzemeId: 10, satirlar: [b(3000n)] }] }), 3000n);
  assert.equal(birlesmeSoyMiktari({ malzemeId: 10, stok: [{ malzemeId: 10, satirlar: [b(0n)] }, { malzemeId: 12, satirlar: [b(2000n)] }] }), 2000n);
  const lot = { durum: 'acik' as const, malzemeId: 1, uretimEmriId: 2, lotPartisi: 3, yoldaki: null, uretimLotNo: 'UL-2600001-A', kaliteKarari: null };
  assert.equal(uretimLotuTeslimEngeli({ ...lot, birlestigiRefakatPartisiId: 9 }, { malzemeId: 1, partiId: 3, uretimEmriId: 2 })?.ileti, BIRLESMIS_LOT);
  assert.equal(uretimLotuTeslimEngeli({ ...lot, birlestigiRefakatPartisiId: null }, { malzemeId: 1, partiId: 3, uretimEmriId: 2 }), null);
});

test('4620 D7d3 lota ait devir engeli (T6): ilk tutmayan koşul lot no ile döner; kalite, yolda, rezerve, emir açık, son adım cakisma', () => {
  const satir = (x: Partial<{ konumId: number; statuId: number | null; kaliteDurumu: string; miktar: bigint }> = {}) => ({ konumId: 5, statuId: 20, kaliteDurumu: 'serbest', miktar: 6000n, ...x });
  const lot = (x: Partial<DevredilecekLot> = {}): DevredilecekLot => ({
    lotNo: 'UL-2600001-A', durum: 'acik', birlesti: false, kaliteKarari: null, yoldaki: null, rezerveli: false, emirAcik: false, urunMalzemeNo: 7,
    rotaRevizyonuId: 3, mamulRevizyonu: 'B', stok: [{ malzemeId: 9, satirlar: [satir()] }], ...x,
  });
  const adim = { opNo: 20, belirsiz: false };
  const e = (l: DevredilecekLot, a: DevirAdimi = adim, sonrasiVar = true) => lotDevirEngeli(l, a, sonrasiVar);
  assert.equal(e(lot()), null);
  assert.equal(e(lot(), { opNo: null, belirsiz: false }), null, 'hic adim bitirmemis lot kalan adimlarin hepsinden baslar');
  const tablo: [DevredilecekLot, RegExp, boolean][] = [
    [lot({ durum: 'iptal' }), /iptal/, false],
    [lot({ birlesti: true }), /birleşti ya da devredildi/, true],
    [lot({ lotNo: 'UL-2600001-K1' }), /kalite eki/, false],
    [lot({ lotNo: 'UL-2600001-H1' }), /kalite eki/, false],
    [lot({ lotNo: 'UL-2600001-W1' }), /kalite eki/, false],
    [lot({ yoldaki: 'TS-1' }), /yolda \(TS-1\)/, true],
    [lot({ stok: [{ malzemeId: 9, satirlar: [satir({ miktar: 0n })] }] }), /stoğu yok/, false],
    [lot({ stok: [{ malzemeId: 9, satirlar: [satir(), satir({ konumId: 6 })] }] }), /birden çok yerde/, false],
    [lot({ stok: [{ malzemeId: 9, satirlar: [satir()] }, { malzemeId: 10, satirlar: [satir({ konumId: 6 })] }] }), /birden çok yerde/, false],
    [lot({ stok: [{ malzemeId: 9, satirlar: [satir({ kaliteDurumu: 'karar_bekliyor' })] }] }), /serbest değil \(karar bekliyor\)/, true],
    [lot({ stok: [{ malzemeId: 9, satirlar: [satir({ kaliteDurumu: 'sartli' })] }] }), /serbest değil \(şartlı\)/, true],
    [lot({ stok: [{ malzemeId: 9, satirlar: [satir({ kaliteDurumu: 'red' })] }] }), /serbest değil \(red\)/, true],
    [lot({ rezerveli: true }), /teslim için ayrılmış/, true],
    [lot({ emirAcik: null }), /emri bulunamadı/, false],
    [lot({ emirAcik: true }), new RegExp(LOT_EMRI_ACIK.slice(0, 20)), true],
  ];
  for (const [l, ileti, cakisma] of tablo) {
    const r = e(l);
    assert.ok(r !== null && ileti.test(r.ileti) && r.ileti.startsWith(l.lotNo), `${l.lotNo}: ${JSON.stringify(r)}`);
    assert.equal(r.cakisma, cakisma, r.ileti);
  }
  assert.match(e(lot(), { opNo: null, belirsiz: true })?.ileti ?? '', /belirsiz/);
  assert.match(e(lot(), { opNo: 30, belirsiz: false }, false)?.ileti ?? '', /son adımı \(OP30\) bitirmiş/);
  assert.equal(e(lot(), { opNo: 40, belirsiz: false }), null, 'numarası en büyük operasyonun ardından adım gelebilir');
});

test('4620 D7d3 hedef devir engeli: açık değil, başka ürün 400, rev null eşit sayılmaz, rev farkı 409 (Risk koşul 2)', () => {
  const l: DevredilecekLot = {
    lotNo: 'UL-2600001-A', durum: 'acik', birlesti: false, kaliteKarari: null, yoldaki: null, rezerveli: false, emirAcik: false, urunMalzemeNo: 7,
    rotaRevizyonuId: 3, mamulRevizyonu: 'B', stok: [],
  };
  const h = { acik: true, urunMalzemeNo: 7, rotaRevizyonuId: 3, mamulRevizyonu: 'B' };
  assert.equal(hedefDevirEngeli(l, h, null), null);
  assert.deepEqual(hedefDevirEngeli(l, { ...h, acik: false }, null), { ileti: 'Hedef emir açık değil (bitti ya da iptal); lot bağlanmaz.', cakisma: true });
  assert.equal(hedefDevirEngeli(l, { ...h, urunMalzemeNo: 8 }, null)?.cakisma, false);
  assert.equal(hedefDevirEngeli({ ...l, urunMalzemeNo: null }, { ...h, urunMalzemeNo: null }, null)?.cakisma, false, 'bilinmeyen ürün eşit değil');
  assert.match(hedefDevirEngeli({ ...l, rotaRevizyonuId: null }, { ...h, rotaRevizyonuId: null }, null)?.ileti ?? '', /rota revizyonu bilinmiyor/);
  assert.match(hedefDevirEngeli(l, { ...h, rotaRevizyonuId: 4 }, null)?.ileti ?? '', /rota revizyonu emrinkinden farklı/);
  assert.match(hedefDevirEngeli({ ...l, mamulRevizyonu: null }, { ...h, mamulRevizyonu: null }, null)?.ileti ?? '', /mamul revizyonu bilinmiyor/);
  assert.match(hedefDevirEngeli(l, { ...h, mamulRevizyonu: 'C' }, null)?.ileti ?? '', /mamul revizyonu \(B\) emrinkinden \(C\) farklı/);
  const hal = { beklemiyor: null, ayniNumara: true }, farkli = { ...h, rotaRevizyonuId: 4 };
  assert.equal(hedefDevirEngeli(l, farkli, hal), null, 'hâli bekleyen iş, revizyonu başka da olsa alır');
  assert.match(hedefDevirEngeli(l, farkli, { ...hal, ayniNumara: false })?.ileti ?? '', /operasyonun numarası bu işte farklı/);
  assert.match(hedefDevirEngeli(l, h, { ...hal, ayniNumara: false })?.ileti ?? '', /operasyonun numarası bu işte farklı/, 'aynı revizyonda da numara farklı olabilir');
  assert.match(hedefDevirEngeli(l, h, { beklemiyor: 'beklemiyor.', ayniNumara: true })?.ileti ?? '', /beklemiyor/);
  assert.match(hedefDevirEngeli(l, { ...farkli, mamulRevizyonu: 'C' }, hal)?.ileti ?? '', /mamul revizyonu/);
});

test('4620 D7d3 devir uyarısı: fazla adet sayıyla, ayrım kayması her zaman, eksik pay malzeme adıyla', () => {
  assert.equal(devirUyarisi({ lotAdedi: 6, emirAdedi: 10, emirLotAdedi: 0, eksikPay: [] }), 'Emrin hammadde ayrımı lotun bitirdiği adımlar kadar lotun statüsüne kaydı.');
  assert.match(devirUyarisi({ lotAdedi: 6, emirAdedi: 10, emirLotAdedi: 6, eksikPay: [] }), /^Lot 6 adet, emrin lotsuz kalanı 4; fazla 2 adet emirde artar\./);
  assert.match(devirUyarisi({ lotAdedi: 6, emirAdedi: 10, emirLotAdedi: 12, eksikPay: [{ ad: 'ORN çubuk', miktar: 1500n }] }), /kalanı 0; fazla 6 adet.*ORN çubuk 1\.5 düşülemedi/);
  assert.match(devirUyarisi({ lotAdedi: null, emirAdedi: 10, emirLotAdedi: 0, eksikPay: [] }), /adedi bilinmiyor/);
});

test('4752 çalışılan lot: hatalı lotu karar beklerken, hurdada, redde ve reworkte engellidir; kabul edilen parçanın lotu, -W ve sağlam lot geçer', () => {
  const e = (lotNo: string | null, karar: string | null) => calisilanLotEngeli(lotNo, karar);
  assert.deepEqual([e('UL-2600001-H', null), e('UL-2600001-H02', 'hurda'), e('UL-2600001-H', 'red'), e('UL-2600001-K1', 'rework'), e('UL-2600001-H1', null)],
    ['karar bekliyor', 'hurda', 'red', 'rework', 'hurda'].map(HATALI_LOTLA_CALISILMAZ));
  assert.deepEqual([e('UL-2600001-H', 'kabul'), e('UL-2600001-K1', 'sartli_kabul'), e('UL-2600001-W1', null), e('UL-2600001-A', null), e('UL-2600001', null), e(null, null)], [null, null, null, null, null, null]);
});

test('4919 bölünen parça adımda sayıldı mı: işlenmiş çıktı evet, önceki adımın çıktısı hayır, ayırt edilemeyen null', () => {
  const [onceki, buAdim] = [{ malzemeId: 1, statuId: 10, kendisi: false, gecmis: false }, { malzemeId: 1, statuId: 20, kendisi: true, gecmis: true }];
  const sayildi = (statuId: number | null, islenmemis = false, c = [onceki, buAdim]) => bolunenSayildiMi(c, { malzemeId: 1, statuId, islenmemis });
  assert.deepEqual([sayildi(20), sayildi(10), sayildi(30)], [true, false, false]);
  assert.equal(sayildi(20, true), null, 'işlenmemiş malzeme çıktıyla aynı hâlde');
  assert.equal(sayildi(20, false, [{ ...onceki, statuId: 20 }, buAdim]), null, 'önceki adımın çıktısı da aynı hâlde');
});

test('hatalı parçanın lot adayları: partinin kendi lotu varken üst işin yalnız sayılmış lotu aday kalır', () => {
  const l = (lotNo: string, kendi: boolean, sayildi = false, malzemeId = 1) => ({ lotNo, kendi, sayildi, malzemeId });
  const adaylar = (...x: ReturnType<typeof l>[]) => [...hataliLotAdaylari(new Map(x.map((y, i) => [i + 1, y])), new Set([1])).values()];
  assert.deepEqual(adaylar(l('ORN-A', false), l('ORN-B', true)), ['ORN-B']);
  assert.deepEqual(adaylar(l('ORN-A', false, true), l('ORN-B', true)), ['ORN-A', 'ORN-B']);
  assert.deepEqual(adaylar(l('ORN-A', false), l('ORN-C', false)), ['ORN-A', 'ORN-C']);
  assert.deepEqual(adaylar(l('ORN-B', true), l('ORN-D', true)), ['ORN-B', 'ORN-D']);
  // 5604: başka malzemenin lotu aday değildir; malzeme bilinmiyorsa süzülmez.
  assert.deepEqual(adaylar(l('ORN-A', true), l('ORN-Y', true, true, 2)), ['ORN-A']);
  assert.deepEqual(adaylar(l('ORN-Y', true, true, 2)), []);
  assert.deepEqual([...hataliLotAdaylari(new Map([[1, l('ORN-Y', true, true, 2)]]), new Set()).values()], ['ORN-Y']);
});

test('yuvarlama artığı kalan lot aday değildir; bir parçaya yeten ya da tek başına duran lot adaydır (5770)', () => {
  const pay = (...x: bigint[]) => x.map((miktar) => ({ malzemeId: 1, statuId: 20, miktar })), duran = [{ id: 1, miktar: '1.334' }, { id: 2, miktar: '0.003' }, { id: 3, miktar: '0.004' }];
  assert.deepEqual([...artikLotlar(duran, pay(1334n), 1)], [2]);
  assert.deepEqual([...artikLotlar(duran, pay(2n), 1)], [], 'parça 2 gram: 3 gram bir parçadır');
  assert.deepEqual([...artikLotlar(duran, pay(6n), 3)], [], 'üç parçanın payı 6 gram');
  assert.deepEqual([...artikLotlar(duran, [], 1)], [], 'payı bilinmeyen adım');
  const l = (lotNo: string, kendi: boolean) => ({ lotNo, kendi, sayildi: false, malzemeId: 1 }), m = new Map([[1, l('ORN-A', false)], [2, l('ORN-B', true)]]);
  assert.deepEqual([[2], [1, 2], []].map((x) => [...hataliLotAdaylari(m, new Set([1]), new Set(x)).values()]), [['ORN-A'], ['ORN-B'], ['ORN-B']]);
});

test('hatalı parçanın malzemesi: ilerleyen malzeme, yoksa kendi dalınınki; yerine geçen kartlar aynı malzemedir (5604)', () => {
  const m = (...x: Parameters<typeof parcaninMalzemeleri>) => [...parcaninMalzemeleri(...x)].sort((a, b) => a - b);
  const ikame = (anaMalzemeNo: number, alternatifMalzemeNo: number) => ({ anaMalzemeNo, alternatifMalzemeNo });
  assert.deepEqual([m([1, 2], 1, []), m([2], 1, []), m([2, 3], null, []), m([], 1, [ikame(1, 4)])], [[1], [2], [2, 3], []]);
  assert.deepEqual([m([4], 4, [ikame(1, 4)]), m([1], 1, [ikame(4, 5), ikame(1, 4)]), m([2], 1, [ikame(1, 4)])], [[1, 4], [1, 4, 5], [2]]);
});
