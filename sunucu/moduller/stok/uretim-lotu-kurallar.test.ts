import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kalipHatasi, numaraDonemi, numaraKur } from '#paylasilan/numara.ts';
import { STOK_AYARLARI } from '#paylasilan/ayarlar/stok.ts';
import { BOS_SAYACLAR, HURDA_LOTU, KARANTINA_BEKLER, KARANTINA_SECENEGI, kaliteLotu, kaliteLotuEngeli, karantinaLotuMu, kararliKarantina, LOT_HARF_SIRASI_EN_COK, harfEki, lotDagilimi, lotNoEkli, lotBolmeSatiri, lotGonderimi, sonrakiEk, uretimLotuSecenekleri, uretimLotuTeslimEngeli } from './uretim-lotu-kurallar.ts';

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

test('4620 K/H/W sayaci kok basina ayri, harf sayacini degistirmez', () => {
  const k1 = sonrakiEk({ harf: 3, k: 0, h: 0, w: 0 }, 'karantina');
  assert.ok(k1.tamam);
  assert.equal(k1.ek, 'K1');
  const k2 = sonrakiEk(k1.sayaclar, 'karantina');
  assert.ok(k2.tamam);
  assert.equal(k2.ek, 'K2');
  const h1 = sonrakiEk(k2.sayaclar, 'hurda');
  assert.ok(h1.tamam);
  assert.equal(h1.ek, 'H1');
  const w1 = sonrakiEk(h1.sayaclar, 'rework');
  assert.ok(w1.tamam);
  assert.equal(w1.ek, 'W1');
  assert.deepEqual(w1.sayaclar, { harf: 3, k: 2, h: 1, w: 1 });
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
  assert.equal(uretimLotuSecenekleri({ ...temel, stoklu: true, yerVar: false }).teslimEt.metin, 'Lot senin yerinde değil.');
  assert.equal(uretimLotuSecenekleri({ ...temel, siradaki: null }).teslimEt.metin, 'Nereye: istasyon ya da yer okut.');
  const kapali = uretimLotuSecenekleri({ ...temel, kartAcik: false });
  assert.deepEqual([kapali.isEmri.acik, kapali.teslimEt.metin], [false, 'Kart kapalı.']);
});

test('4620 D5c -K lotu: yalnız -K<n> eki kalite kararı bekler; teslim engeli ve Okut seçenekleri nedeni yazar', () => {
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
