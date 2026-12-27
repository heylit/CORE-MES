import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kayitIziKur, kayitIziKisileri, kayitOnaylariKur } from './kayit-izi.ts';

const adlar = new Map([[1, 'ORN Açan'], [2, 'ORN Düzenleyen']]);
const ACILIS = '2026-12-01T09:00:00+03:00';
const SONRA = '2026-12-02T10:30:00+03:00';

describe('kayıt izi (5047)', () => {
  test('açan ve düzenleyen adı ve zamanıyla gelir', () => {
    assert.deepEqual(kayitIziKur({ acanId: 1, acilis: ACILIS, duzenleyenId: 2, duzenleme: SONRA }, adlar), {
      acan: { ad: 'ORN Açan', zaman: ACILIS }, duzenleyen: { ad: 'ORN Düzenleyen', zaman: SONRA },
    });
  });

  test('açılıştan sonra değişmeyen kayıtta düzenleyen yoktur; açılışta doldurulmuş alan da düzenleme sayılmaz', () => {
    assert.equal(kayitIziKur({ acanId: 1, acilis: ACILIS, duzenleyenId: null, duzenleme: null }, adlar).duzenleyen, null);
    assert.equal(kayitIziKur({ acanId: 1, acilis: ACILIS, duzenleyenId: 1, duzenleme: ACILIS }, adlar).duzenleyen, null);
    assert.equal(kayitIziKur({ acanId: 1, acilis: ACILIS, duzenleyenId: null, duzenleme: ACILIS }, adlar).duzenleyen, null);
  });

  test('açan sonradan kendi düzenlerse düzenleyen odur', () => {
    assert.deepEqual(kayitIziKur({ acanId: 1, acilis: ACILIS, duzenleyenId: 1, duzenleme: SONRA }, adlar).duzenleyen, { ad: 'ORN Açan', zaman: SONRA });
  });

  test('bilinmeyen kişi uydurulmaz: ad null kalır, zaman durur', () => {
    assert.deepEqual(kayitIziKur({ acanId: null, acilis: ACILIS, duzenleyenId: 99, duzenleme: SONRA }, adlar), {
      acan: { ad: null, zaman: ACILIS }, duzenleyen: { ad: null, zaman: SONRA },
    });
    assert.deepEqual(kayitIziKur({ acanId: null, acilis: null, duzenleyenId: null, duzenleme: null }, adlar), {
      acan: { ad: null, zaman: null }, duzenleyen: null,
    });
  });

  test('ad okuması için kişi kimlikleri boş değer taşımaz', () => {
    assert.deepEqual(kayitIziKisileri({ acanId: 1, acilis: null, duzenleyenId: null, duzenleme: null }), [1]);
  });
});

describe('kaydın onayları (5047)', () => {
  const VEKALETLER = new Map([[7, { verenAdi: 'ORN Asıl' }]]);

  test('yeniden eskiye dizilir; aynı kişinin iki onayı da durur, vekalet kendi satırında yazar', () => {
    assert.deepEqual(kayitOnaylariKur([
      { kisiId: 1, zaman: ACILIS, ne: 'Birinci onay' }, { kisiId: 1, zaman: SONRA, vekaletId: 7 },
    ], adlar, VEKALETLER), [
      { ad: 'ORN Açan', zaman: SONRA, vekaleten: 'ORN Asıl', ne: null }, { ad: 'ORN Açan', zaman: ACILIS, vekaleten: null, ne: 'Birinci onay' },
    ]);
  });

  test('aynı andaki onaylarda sonra yazılan öndedir', () => {
    assert.deepEqual(kayitOnaylariKur([{ kisiId: 1, zaman: SONRA }, { kisiId: 2, zaman: SONRA }], adlar, VEKALETLER).map((x) => x.ad), ['ORN Düzenleyen', 'ORN Açan']);
  });

  test('kişisi olmayan ya da bilinmeyen onay yazılmaz, ad uydurulmaz', () => {
    assert.deepEqual(kayitOnaylariKur([{ kisiId: 99, zaman: SONRA }], adlar, VEKALETLER), []);
  });
});
