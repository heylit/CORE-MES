import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  birlesikHal, emirListesi, emirSerisiUyumu, eskideKalis, gecirilmedi, kalemHali, kalemUretimKaniti, ogeHali, operasyonUretimKosulu, seriEsigi, seriGrubuUyumu,
  seriIsiSonraMi, seriUretimKosulu, sonUrunHali, uretilenBilesenler, uyumsuzSeriKosulu, yeniBeklenir,
} from './kapanis-kurallari.ts';
import type { KanitKalemi, KanitOgesi, SeriOzeti, UretimIzi } from './kapanis-kurallari.ts';

const YAYIN = '2026-12-10T08:00:00+03:00';
const ONCE = '2026-12-09T08:00:00+03:00';
const SONRA = '2026-12-10T05:00:00Z';
// 1, 2 ve 4 Standart rotanın, 3 öteki rotanın revizyonu; 2 yayınla birlikte yürürlüğe girdi, 4 hiç girmedi.
const rota: KanitOgesi = { tip: 'rota', yeniId: 2, rotaIdleri: new Map([[1, 10], [2, 10], [3, 11], [4, 10]]), yururluk: new Map([[1, ONCE], [2, YAYIN], [4, null]]) };
const cizim: KanitOgesi = { tip: 'cizim', yeniId: 22, siralar: new Map([[21, 1], [22, 2], [20, 3]]), yayin: new Map([[21, ONCE], [22, ONCE], [20, SONRA]]) };
const iz = (ek: Partial<UretimIzi> = {}): UretimIzi => ({
  id: 1, emirNo: 'UE-1', malzemeNo: 7, bitti: true, acik: false, ustKayit: false, rotasiDegisir: true, acilma: ONCE, baslamaGunu: '2026-12-09', rotaRevizyonId: 2, cizimRevizyonId: 22, sonBitenBaslama: SONRA, yarimKaldi: false, ...ek,
});
const seri = (ek: Partial<SeriOzeti> = {}): SeriOzeti => ({ uretimEmriId: 1, sonra: true, enKucukSira: 5, enBuyukSira: 8, saglamEnBuyukSira: 8, malzemeSayaci: true, ...ek });

describe('ECO kapanış kanıtı kuralları', () => {
  test('DY-32: öğe hâli emre sabitlenen revizyondan; sonraki revizyon yeni, öteki rota ilgisiz, yazılmamış revizyon bilinmiyor', () => {
    assert.deepEqual([1, 2, 4, 3, null, 99].map((id) => ogeHali(rota, iz({ rotaRevizyonId: id, cizimRevizyonId: null }), true)),
      ['eski', 'yeni', 'yeni', 'ilgisiz', 'bilinmiyor', 'bilinmiyor']);
    // Çizimde sıra revizyon sırasıdır, kimlik değil.
    assert.deepEqual([21, 22, 20, null, 99].map((id) => ogeHali(cizim, iz({ rotaRevizyonId: null, cizimRevizyonId: id }), true)), ['eski', 'yeni', 'yeni', 'bilinmiyor', 'bilinmiyor']);
    // Yeni çizim yayındayken açılan emrin işi yayından önce de olsa yenidir. Biten iş yoksa revizyon yeter.
    assert.deepEqual([rota, cizim].map((o) => [true, null].map((s) => ogeHali(o, iz(), s))), [['yeni', 'yeni'], ['yeni', 'yeni']]);
    assert.equal(ogeHali(cizim, iz({ sonBitenBaslama: ONCE }), false), 'yeni');
    // Çizimsiz açılan emre revizyon işi bittikten sonra yazılmışsa iş eskidir.
    const d8 = '2026-12-08T08:00:00+03:00';
    assert.deepEqual([d8, ONCE].map((is) => ogeHali(cizim, iz({ acilma: d8, sonBitenBaslama: is }), false)), ['eski', 'bilinmiyor']);
    assert.deepEqual([true, false, null].map((s) => ogeHali({ tip: 'zaman' }, iz(), s)), ['yeni', 'eski', 'bilinmiyor']);
    assert.equal(ogeHali({ tip: 'yayinlanmadi' }, iz(), true), 'eski');
  });

  test('DY-32: yeni rotalı emrin yayından önceki işi: rota yürürlükteyken açılan yeni, rotadan önce yapılmış iş eski, arada geçirilmiş olabilecek iş bilinmiyor', () => {
    const [d8, d9, d12] = ['2026-12-08T08:00:00+03:00', '2026-12-09T08:00:00+03:00', '2026-12-09T12:00:00+03:00'];
    const hal = (yururluk: string | null, acilma: string, is: string | null) =>
      ogeHali({ tip: 'rota', yeniId: 2, rotaIdleri: new Map([[1, 10], [2, 10]]), yururluk: new Map([[2, yururluk]]) }, iz({ acilma, sonBitenBaslama: is }), false);
    assert.deepEqual([hal(d9, d9, d12), hal(d9, d8, d8), hal(d9, d8, d12), hal(null, d8, d8), hal(d9, d8, null)], ['yeni', 'eski', 'bilinmiyor', 'bilinmiyor', 'bilinmiyor']);
  });

  test('DY-32: emir bütün öğelerde yeniyse yeni; eski bilinmeyenden, bilinmeyen yeniden baskın', () => {
    assert.equal(birlesikHal(['yeni', 'eski', 'bilinmiyor']), 'eski');
    assert.equal(birlesikHal(['yeni', 'bilinmiyor']), 'bilinmiyor');
    assert.equal(birlesikHal(['yeni', 'ilgisiz']), 'yeni');
    assert.equal(birlesikHal(['ilgisiz']), 'ilgisiz');
    assert.equal(birlesikHal([]), 'ilgisiz');
    assert.equal(kalemHali([rota, cizim], iz({ cizimRevizyonId: 21 }), true), 'eski');
    assert.deepEqual([true, false].map((s) => kalemHali([], iz(), s)), ['yeni', 'eski'], 'öğesi yazılmamış kalemde ölçü yayın anı');
  });

  test('DY-32: kalem kanıtı sağlamla biten iş ister; başka parçanın emri sayılmaz; yeni parça numarasında kart ve üretimi', () => {
    const kalem = (ek: Partial<KanitKalemi> = {}): KanitKalemi => ({ kalemId: 1, malzemeId: 7, yeniParca: null, ogeler: [rota], ...ek });
    assert.equal(kalemUretimKaniti(kalem(), [iz()], YAYIN), true);
    assert.equal(kalemUretimKaniti(kalem(), [iz({ sonBitenBaslama: null })], YAYIN), false);
    assert.equal(kalemUretimKaniti(kalem(), [iz({ malzemeNo: 8 })], YAYIN), false);
    assert.equal(kalemUretimKaniti(kalem(), [iz({ ustKayit: true })], YAYIN), false, 'dağıtılmış ana emrin üretimi partilerindendir');
    assert.equal(kalemUretimKaniti(kalem(), [iz({ rotaRevizyonId: 1 })], YAYIN), false);
    assert.equal(kalemUretimKaniti(kalem(), [iz({ rotaRevizyonId: 1 }), iz({ rotaRevizyonId: null })], YAYIN), null);
    assert.equal(kalemUretimKaniti(kalem(), [iz({ rotaRevizyonId: null }), iz()], YAYIN), true);
    // Emre sabitlenmeyen öğe: iş yayından önce başladıysa kanıt değildir (an karşılaştırması dilimden bağımsız).
    assert.deepEqual([SONRA, ONCE].map((an) => kalemUretimKaniti(kalem({ ogeler: [{ tip: 'zaman' }] }), [iz({ sonBitenBaslama: an })], YAYIN)), [true, false]);
    assert.equal(kalemUretimKaniti(kalem({ yeniParca: { malzemeId: null } }), [iz()], YAYIN), false);
    assert.deepEqual([9, 7].map((no) => kalemUretimKaniti(kalem({ yeniParca: { malzemeId: 9 } }), [iz({ malzemeNo: no })], YAYIN)), [true, false]);
  });

  // 7 bileşen, 5 son ürün.
  test('DY-31: son ürünün hâli üretilmiş bileşenden; hiç üretilmemiş ya da iptal bileşen emri sayılmaz, hiç kalmazsa bilinmiyor', () => {
    const kalem: KanitKalemi = { kalemId: 1, malzemeId: 7, yeniParca: null, ogeler: [rota] };
    const urun = iz({ id: 9, malzemeNo: 5, rotaRevizyonId: 30 });
    const hal = (bilesenler: UretimIzi[], k = kalem) => sonUrunHali([k], urun, bilesenler, true, YAYIN);
    const uretimsiz = { sonBitenBaslama: null };
    assert.deepEqual([hal([]), hal([iz(uretimsiz)]), hal([iz(), iz({ rotaRevizyonId: 1, ...uretimsiz })]), hal([iz({ rotaRevizyonId: 1 }), iz(uretimsiz)]), hal([iz(), iz({ rotaRevizyonId: 1 })])],
      ['bilinmiyor', 'bilinmiyor', 'yeni', 'eski', 'eski']);
    const yeniNo: KanitKalemi = { ...kalem, yeniParca: { malzemeId: 8 } };
    assert.deepEqual([hal([iz({ malzemeNo: 8 })], yeniNo), hal([iz({ malzemeNo: 8, ...uretimsiz })], yeniNo), hal([iz(), iz({ malzemeNo: 8 })], yeniNo)], ['yeni', 'bilinmiyor', 'eski']);
    // Yarım kalmış bileşen emrinden bitmiş parça çıkmamıştır.
    assert.deepEqual([hal([iz(), iz({ rotaRevizyonId: 1, yarimKaldi: true })]), hal([iz({ yarimKaldi: true })])], ['yeni', 'bilinmiyor']);
  });

  test('DY-31: emre sabitlenmeyen öğede ölçü işin anıdır, markalamanın değil; biten adım yoksa bilinmiyor', () => {
    const nc: KanitKalemi = { kalemId: 1, malzemeId: 7, yeniParca: null, ogeler: [{ tip: 'zaman' }] };
    const urun = iz({ id: 9, malzemeNo: 5 });
    assert.deepEqual([SONRA, ONCE].map((an) => sonUrunHali([nc], urun, [iz({ sonBitenBaslama: an })], true, YAYIN)), ['yeni', 'eski'], 'bileşende bileşenin işi');
    const kendi = { ...nc, malzemeId: 5 };
    assert.deepEqual([SONRA, ONCE, null].map((an) => sonUrunHali([kendi], { ...urun, sonBitenBaslama: an }, [], true, YAYIN)), ['yeni', 'eski', 'bilinmiyor'], 'son üründe kendi işi');
    assert.deepEqual([true, false].map((sonra) => seriIsiSonraMi(sonra, iz(), YAYIN)), [true, false], 'yayından önce markalanan seri eskidir');
  });

  test('DY-31: "kalanları geçir" kararlı emir hâlâ eskideyse satır yapılabilecek işi söyler: rota geçirilir; çizim ve bölünmüş emrin rotası değişmez', () => {
    const karar = (kod: 'kalanlari_gecir' | 'yeniden_olustur') => ({ kod, verilme: SONRA });
    const eskiRota = iz({ rotaRevizyonId: 1 });
    assert.deepEqual([
      gecirilmedi(karar('kalanlari_gecir'), [rota], eskiRota), gecirilmedi(karar('kalanlari_gecir'), [rota], { ...eskiRota, rotasiDegisir: false }),
      gecirilmedi(karar('kalanlari_gecir'), [rota, cizim], { ...eskiRota, cizimRevizyonId: 21 }), gecirilmedi(karar('kalanlari_gecir'), [rota, cizim], iz()),
      gecirilmedi(karar('yeniden_olustur'), [rota], eskiRota), gecirilmedi(undefined, [rota], eskiRota), gecirilmedi(karar('kalanlari_gecir'), [{ tip: 'zaman' }], iz()),
    ], ['gecirilebilir', 'gecirilemez', 'gecirilemez', null, null, null, null]);
    const satir = (g: 'gecirilebilir' | 'gecirilemez') => uyumsuzSeriKosulu([{ emirNo: 'UE-1', sonuc: 'uyumsuz', gecirilmedi: g }, { emirNo: 'UE-2', sonuc: 'uyumsuz' }]).ayrinti;
    assert.equal(satir('gecirilebilir'),
      'Geçerliliğe uymayan seri var: UE-1, UE-2. Kararı "yeni revizyona geçir" olan emrin rotası hâlâ eski (UE-1); emre yenisini geçirin.');
    assert.equal(satir('gecirilemez'),
      'Geçerliliğe uymayan seri var: UE-1, UE-2. Kararı "yeni revizyona geçir" olan emrin revizyonu artık değiştirilemez (UE-1); kalan adedi yeni emirle üretin, eski revizyonlu seri hurdaya ayrılmadan koşul tamamlanmaz.');
  });

  test('DY-29: uymayan serinin bütün emirleri eski revizyonda kilitliyse koşul aşılabilir; rotası geçirilebilen emir varken aşılmaz', () => {
    const eskiRota = iz({ rotaRevizyonId: 1 });
    assert.deepEqual([
      eskideKalis([rota], eskiRota), eskideKalis([rota], { ...eskiRota, rotasiDegisir: false }), eskideKalis([rota, cizim], iz({ cizimRevizyonId: 21 })),
      eskideKalis([rota, cizim], iz()), eskideKalis([{ tip: 'zaman' }], iz({ sonBitenBaslama: ONCE })),
    ], ['gecirilebilir', 'gecirilemez', 'gecirilemez', null, null]);
    const kosul = (...kilitliler: boolean[]) => uyumsuzSeriKosulu(kilitliler.map((kilitli, i) => ({ emirNo: `UE-${i}`, sonuc: 'uyumsuz', kilitli }))).asilabilir;
    assert.deepEqual([kosul(true, true), kosul(true, false)], [true, false]);
    assert.deepEqual([[null], [false], [true]].map((k) => operasyonUretimKosulu(k).asilabilir ?? false), [true, false, false], 'henüz olmamış üretim beklenir');
    const grup = (hal: 'eski' | 'bilinmiyor') => ({ ozet: seri(), hal, bitti: true });
    assert.deepEqual([seriUretimKosulu([grup('bilinmiyor')], 5).asilabilir, seriUretimKosulu([grup('eski')], 5).asilabilir ?? false], [true, false]);
  });

  test('DY-29: revizyonu bilinmeyen serinin emri sürüyorsa aşılmaz; üretilmemiş bileşen emri son üründe sayılmaz', () => {
    assert.deepEqual(uretilenBilesenler([iz(), iz({ id: 2, sonBitenBaslama: null }), iz({ id: 3, yarimKaldi: true })]).map((b) => b.id), [1]);
    const satir = (sonuc: 'uyumsuz' | 'bilinmiyor' | 'uyumlu', suruyor: boolean) => ({ emirNo: 'UE-1', sonuc, kilitli: true, suruyor });
    assert.deepEqual([
      uyumsuzSeriKosulu([satir('bilinmiyor', false)]), uyumsuzSeriKosulu([satir('bilinmiyor', false), satir('bilinmiyor', true)]),
      uyumsuzSeriKosulu([satir('uyumsuz', false), satir('bilinmiyor', true)]), uyumsuzSeriKosulu([satir('uyumsuz', false), satir('bilinmiyor', false)]),
    ].map((k) => k.asilabilir), [true, false, false, true]);
    const grup = (suruyor: boolean, hal: 'eski' | 'bilinmiyor' = 'bilinmiyor') => ({ ozet: seri(), hal, bitti: false, suruyor });
    assert.deepEqual([[grup(false)], [grup(false), grup(true)], [grup(false), grup(true, 'eski')]].map((g) => seriUretimKosulu(g, 5).asilabilir), [true, false, true]);
  });

  test('DY-31: yeni revizyon ne zaman beklenir: karar verilmişse karardan, yoksa tarih başlama gününden, tüm açılıştan; bekleyen kararda beklenmez', () => {
    const tum = { tur: 'tum' } as const;
    const tarih = { tur: 'tarih', tarih: '2026-12-15' } as const;
    const karar = (kod: 'eskiyle_tamamla' | 'eskiyle_tamamla_sapma' | 'kalanlari_gecir' | 'yeniden_olustur' | 'islem_yok') => ({ kod, verilme: SONRA });
    assert.deepEqual([ONCE, SONRA].map((acilma) => yeniBeklenir(tum, iz({ acilma }), undefined, false, YAYIN)), [false, true]);
    assert.deepEqual(['2026-12-14', '2026-12-15', null].map((baslamaGunu) => yeniBeklenir(tarih, iz({ baslamaGunu }), undefined, false, YAYIN)), [false, true, false]);
    assert.deepEqual((['eskiyle_tamamla', 'eskiyle_tamamla_sapma', 'islem_yok', 'kalanlari_gecir', 'yeniden_olustur'] as const).map((k) => yeniBeklenir(tum, iz(), karar(k), false, YAYIN)),
      [false, false, false, true, true]);
    assert.equal(yeniBeklenir(tum, iz({ acilma: SONRA }), undefined, true, YAYIN), false);
    assert.deepEqual([seriEsigi(undefined, YAYIN), seriEsigi(karar('kalanlari_gecir'), YAYIN)], [YAYIN, SONRA]);
  });

  test('DY-31: tarih ve tüm geçerliliğinde eşikten sonraki eski seri uyumsuz, bilinmeyeni bilinmiyor; önceki ve beklenmeyen uyumlu', () => {
    assert.deepEqual((['eski', 'bilinmiyor', 'yeni', 'ilgisiz'] as const).map((h) => emirSerisiUyumu(seri(), h, true)), ['uyumsuz', 'bilinmiyor', 'uyumlu', 'uyumlu']);
    assert.equal(emirSerisiUyumu(seri({ sonra: false }), 'eski', true), 'uyumlu');
    assert.equal(emirSerisiUyumu(seri(), 'eski', false), 'uyumlu');
  });

  test('DY-31: seri geçerliliğinde DY-16 emrin iki ucuna uygulanır; sapma kabul; emir başına sayaç bilinmiyor', () => {
    assert.equal(seriGrubuUyumu(seri(), 'eski', 9, false), 'uyumlu');
    assert.equal(seriGrubuUyumu(seri(), 'eski', 8, false), 'uyumsuz');
    assert.equal(seriGrubuUyumu(seri(), 'yeni', 5, false), 'uyumlu');
    assert.equal(seriGrubuUyumu(seri(), 'yeni', 6, false), 'uyumsuz');
    assert.equal(seriGrubuUyumu(seri(), 'eski', 8, true), 'uyumlu');
    assert.equal(seriGrubuUyumu(seri(), 'ilgisiz', 8, false), 'uyumlu');
    assert.equal(seriGrubuUyumu(seri(), 'bilinmiyor', 8, false), 'bilinmiyor');
    assert.deepEqual([false, true].map((sonra) => seriGrubuUyumu(seri({ sonra }), 'bilinmiyor', 9, false)), ['uyumlu', 'bilinmiyor'], 'yayından önceki, sınırın altındaki seri eskidir');
    assert.deepEqual([9, 8].map((ilk) => seriGrubuUyumu(seri({ sonra: false }), 'yeni', ilk, false)), ['uyumlu', 'uyumsuz'], 'rota yayından önce yürürlüğe girmişse erken seri sorun değildir');
    assert.equal(seriGrubuUyumu(seri({ malzemeSayaci: false }), 'yeni', 5, false), 'bilinmiyor');
  });

  test('DY-31 ve DY-32: koşul metinleri emri ve nedeni söyler; uyumsuz bilinmeyenden önce', () => {
    assert.deepEqual(uyumsuzSeriKosulu([]), { durum: 'tamam', ayrinti: null });
    assert.deepEqual(uyumsuzSeriKosulu([{ emirNo: 'UE-2', sonuc: 'bilinmiyor' }, { emirNo: 'UE-1', sonuc: 'uyumsuz' }]), {
      durum: 'eksik', ayrinti: 'Geçerliliğe uymayan seri var: UE-1.', asilabilir: false, kayit: 'Geçerliliğe uymayan seri: UE-1; Hangi revizyonla yapıldığı bilinmeyen seri: UE-2',
    });
    assert.deepEqual(uyumsuzSeriKosulu([{ emirNo: 'UE-2', sonuc: 'bilinmiyor' }]), {
      durum: 'bilinmiyor', ayrinti: 'Hangi revizyonla yapıldığı bilinmeyen seri var: UE-2.', asilabilir: true, kayit: 'Hangi revizyonla yapıldığı bilinmeyen seri: UE-2',
    });
    assert.equal(emirListesi(['UE-4', 'UE-1', 'UE-2', 'UE-1', 'UE-3', 'UE-5']), 'UE-1, UE-2, UE-3 ve 2 emir daha');
    const grup = (hal: 'yeni' | 'eski' | 'bilinmiyor', bitti: boolean, ek: Partial<SeriOzeti> = {}) => ({ ozet: seri(ek), hal, bitti });
    assert.equal(seriUretimKosulu([grup('yeni', true)], 8).durum, 'tamam');
    assert.equal(seriUretimKosulu([grup('yeni', true)], 9).durum, 'eksik', 'sınırın altı kanıt değil');
    assert.equal(seriUretimKosulu([grup('yeni', false)], 8).ayrinti, 'Yeni revizyonlu serinin üretim emri bitmedi.');
    assert.equal(seriUretimKosulu([grup('yeni', true, { saglamEnBuyukSira: null })], 5).durum, 'eksik', 'sağlam seri yok');
    assert.equal(seriUretimKosulu([grup('eski', true)], 5).durum, 'eksik');
    assert.equal(seriUretimKosulu([grup('bilinmiyor', true)], 5).durum, 'bilinmiyor');
    assert.deepEqual([[false, true], [false, null], [false], []].map((k) => operasyonUretimKosulu(k).durum), ['tamam', 'bilinmiyor', 'eksik', 'eksik']);
  });
});
