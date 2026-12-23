import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  birlesikHal, emirListesi, emirSerisiUyumu, kalemHali, kalemUretimKaniti, ogeHali, operasyonUretimKosulu, seriEsigi, seriGrubuUyumu, seriUretimKosulu,
  uyumsuzSeriKosulu, yeniBeklenir,
} from './kapanis-kurallari.ts';
import type { KanitKalemi, KanitOgesi, SeriOzeti, UretimIzi } from './kapanis-kurallari.ts';

const YAYIN = '2026-12-10T08:00:00+03:00';
const ONCE = '2026-12-09T08:00:00+03:00';
const SONRA = '2026-12-10T05:00:00Z';
// 1 ve 2 Standart rotanın, 3 öteki rotanın revizyonu.
const rota: KanitOgesi = { tip: 'rota', yeniId: 2, rotaIdleri: new Map([[1, 10], [2, 10], [3, 11], [4, 10]]) };
const cizim: KanitOgesi = { tip: 'cizim', yeniId: 22, siralar: new Map([[21, 1], [22, 2], [20, 3]]) };
const iz = (ek: Partial<UretimIzi> = {}): UretimIzi => ({
  id: 1, emirNo: 'UE-1', malzemeNo: 7, bitti: true, acilma: ONCE, baslamaGunu: '2026-12-09', rotaRevizyonId: 2, cizimRevizyonId: 22, sonBitenBaslama: SONRA, ...ek,
});
const seri = (ek: Partial<SeriOzeti> = {}): SeriOzeti => ({ uretimEmriId: 1, sonra: true, enKucukSira: 5, enBuyukSira: 8, saglamEnBuyukSira: 8, malzemeSayaci: true, ...ek });

describe('ECO kapanış kanıtı kuralları', () => {
  test('DY-32: öğe hâli emre sabitlenen revizyondan; sonraki revizyon yeni, öteki rota ilgisiz, yazılmamış revizyon bilinmiyor', () => {
    assert.deepEqual([1, 2, 4, 3, null, 99].map((id) => ogeHali(rota, { rotaRevizyonId: id, cizimRevizyonId: null }, true)),
      ['eski', 'yeni', 'yeni', 'ilgisiz', 'bilinmiyor', 'bilinmiyor']);
    // Çizimde sıra revizyon sırasıdır, kimlik değil.
    assert.deepEqual([21, 22, 20, null, 99].map((id) => ogeHali(cizim, { rotaRevizyonId: null, cizimRevizyonId: id }, true)), ['eski', 'yeni', 'yeni', 'bilinmiyor', 'bilinmiyor']);
    assert.deepEqual([true, false].map((s) => ogeHali({ tip: 'zaman' }, iz(), s)), ['yeni', 'eski']);
    assert.equal(ogeHali({ tip: 'yayinlanmadi' }, iz(), true), 'eski');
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
    assert.equal(kalemUretimKaniti(kalem(), [iz({ rotaRevizyonId: 1 })], YAYIN), false);
    assert.equal(kalemUretimKaniti(kalem(), [iz({ rotaRevizyonId: 1 }), iz({ rotaRevizyonId: null })], YAYIN), null);
    assert.equal(kalemUretimKaniti(kalem(), [iz({ rotaRevizyonId: null }), iz()], YAYIN), true);
    // Emre sabitlenmeyen öğe: iş yayından önce başladıysa kanıt değildir (an karşılaştırması dilimden bağımsız).
    assert.deepEqual([SONRA, ONCE].map((an) => kalemUretimKaniti(kalem({ ogeler: [{ tip: 'zaman' }] }), [iz({ sonBitenBaslama: an })], YAYIN)), [true, false]);
    assert.equal(kalemUretimKaniti(kalem({ yeniParca: { malzemeId: null } }), [iz()], YAYIN), false);
    assert.deepEqual([9, 7].map((no) => kalemUretimKaniti(kalem({ yeniParca: { malzemeId: 9 } }), [iz({ malzemeNo: no })], YAYIN)), [true, false]);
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
    assert.equal(seriGrubuUyumu(seri({ malzemeSayaci: false }), 'yeni', 5, false), 'bilinmiyor');
  });

  test('DY-31 ve DY-32: koşul metinleri emri ve nedeni söyler; uyumsuz bilinmeyenden önce', () => {
    assert.deepEqual(uyumsuzSeriKosulu([]), { durum: 'tamam', ayrinti: null });
    assert.deepEqual(uyumsuzSeriKosulu([{ emirNo: 'UE-2', sonuc: 'bilinmiyor' }, { emirNo: 'UE-1', sonuc: 'uyumsuz' }]), { durum: 'eksik', ayrinti: 'Geçerliliğe uymayan seri var: UE-1.' });
    assert.equal(uyumsuzSeriKosulu([{ emirNo: 'UE-2', sonuc: 'bilinmiyor' }]).durum, 'bilinmiyor');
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
