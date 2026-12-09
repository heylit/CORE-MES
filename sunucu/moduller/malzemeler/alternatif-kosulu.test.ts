import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kosulDegerlendir, kosulHatasi, type KosulAlanlari, type KosulBaglami, type KosulGirdisi } from './alternatif/kurallar.ts';

// 4280 (M1 a): alternatifin sabit koşul türleri; saf kural (ORN- örnek veri, tarih sabit).
const mamul = (no: number): KosulGirdisi => ({ tur: 'mamul', mamulNo: no, firmaId: null, operasyon: null });
const musteri = (id: number): KosulGirdisi => ({ tur: 'musteri', mamulNo: null, firmaId: id, operasyon: null });
const operasyon = (ad: string): KosulGirdisi => ({ tur: 'operasyon', mamulNo: null, firmaId: null, operasyon: ad });
const alan = (kosullar: KosulGirdisi[], ek: Partial<KosulAlanlari> = {}): KosulAlanlari => ({ kosullar, onayGerekir: false, bitis: null, ...ek });
const baglam = (ek: Partial<KosulBaglami> = {}): KosulBaglami => ({ mamulNo: 10, firmaId: 3, operasyonlar: ['Torna', 'Freze'], bugun: '2026-12-08', ...ek });

describe('Alternatif koşulu kuralı (4280-3)', () => {
  test('koşulsuz alternatif her yerde geçer; tür içinde biri yeter, türler arasında hepsi gerekir', () => {
    assert.deepEqual(kosulDegerlendir(alan([]), baglam()), { sonuc: 'gecer', nedenler: [] });
    assert.equal(kosulDegerlendir(alan([mamul(9), mamul(10)]), baglam()).sonuc, 'gecer');
    assert.equal(kosulDegerlendir(alan([mamul(10), musteri(3)]), baglam()).sonuc, 'gecer');
    assert.deepEqual(kosulDegerlendir(alan([mamul(10), musteri(4)]), baglam()), { sonuc: 'gecmez', nedenler: ['Yalnız belirli müşterilerde'] });
    assert.deepEqual(kosulDegerlendir(alan([mamul(9)]), baglam()), { sonuc: 'gecmez', nedenler: ['Yalnız belirli mamullerde'] });
    assert.deepEqual(kosulDegerlendir(alan([operasyon('Taşlama')]), baglam()), { sonuc: 'gecmez', nedenler: ['Yalnız belirli üretim adımlarında'] });
  });

  test('üretim adımı büyük-küçük harf ayırmaz (Türkçe)', () => {
    assert.equal(kosulDegerlendir(alan([operasyon('İSTASYON TORNA')]), baglam({ operasyonlar: ['istasyon torna'] })).sonuc, 'gecer');
    assert.equal(kosulDegerlendir(alan([operasyon('freze')]), baglam()).sonuc, 'gecer');
  });

  test('bilinmeyen bağlam belirsiz; kesin uymayan tür belirsizi ezer', () => {
    assert.deepEqual(kosulDegerlendir(alan([mamul(10), musteri(3)]), baglam({ firmaId: null })), { sonuc: 'belirsiz', nedenler: ['Müşteri bilinmiyor'] });
    assert.deepEqual(kosulDegerlendir(alan([mamul(10), operasyon('Torna')]), baglam({ mamulNo: null, operasyonlar: null })),
      { sonuc: 'belirsiz', nedenler: ['Mamul bilinmiyor', 'Üretim adımı bilinmiyor'] });
    assert.equal(kosulDegerlendir(alan([mamul(10), musteri(4)]), baglam({ mamulNo: null })).sonuc, 'gecmez');
    assert.equal(kosulDegerlendir(alan([musteri(4)]), baglam({ mamulNo: null })).sonuc, 'gecmez');
    assert.equal(kosulDegerlendir(alan([]), baglam({ mamulNo: null, firmaId: null, operasyonlar: null })).sonuc, 'gecer');
  });

  test('onay gerekirse geçen yerde onay ister; uymayan ya da belirsiz yerde önce o söylenir', () => {
    assert.deepEqual(kosulDegerlendir(alan([musteri(3)], { onayGerekir: true }), baglam()), { sonuc: 'onay-ister', nedenler: ['Müşteri onayı gerekir'] });
    assert.equal(kosulDegerlendir(alan([musteri(4)], { onayGerekir: true }), baglam()).sonuc, 'gecmez');
    assert.equal(kosulDegerlendir(alan([musteri(3)], { onayGerekir: true }), baglam({ firmaId: null })).sonuc, 'belirsiz');
  });

  test('bitiş günü dahil geçer, ertesi gün her yerde geçmez', () => {
    assert.equal(kosulDegerlendir(alan([], { bitis: '2026-12-08' }), baglam()).sonuc, 'gecer');
    assert.deepEqual(kosulDegerlendir(alan([mamul(10)], { bitis: '2026-12-07', onayGerekir: true }), baglam()),
      { sonuc: 'gecmez', nedenler: ['Süresi 2026-12-07 tarihinde bitti'] });
  });

  test('aynı koşul iki kez girilemez (adım adı harf ayırmaz); farklı türde aynı sayı serbest', () => {
    assert.equal(kosulHatasi([mamul(10), musteri(10), operasyon('Torna')]), null);
    assert.equal(kosulHatasi([mamul(10), mamul(10)]), 'Aynı koşul iki kez girilmiş.');
    assert.equal(kosulHatasi([operasyon('Torna'), operasyon('TORNA')]), 'Aynı koşul iki kez girilmiş.');
    assert.equal(kosulHatasi([]), null);
  });
});
