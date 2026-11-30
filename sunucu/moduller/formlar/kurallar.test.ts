import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sablonIcerigiSemasi } from '#paylasilan/sozlesme/formlar.ts';
import { cevapHatalari, doldurmaReddi, olcumSonucu, onayReddi, puanOrtalamasi, sablonHatalari, sayiOku, yazmaReddi } from './kurallar.ts';

const icerik = sablonIcerigiSemasi.parse({ ogeler: [
  { anahtar: 'tedarikci', baslik: 'Tedarikçi', tur: 'bagli-alan', kaynak: 'firma', zorunlu: true },
  { anahtar: 'miktar', baslik: 'Miktar', tur: 'alan', tip: 'sayi', birim: 'adet' },
  { anahtar: 'sonuc', baslik: 'Sonuç', tur: 'alan', tip: 'secim', secenekler: ['Kabul', 'Şartlı kabul', 'Red'], zorunlu: true },
  { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız', 'ORN-Etiket doğru'] },
  { anahtar: 'olcum', baslik: 'Ölçüm', tur: 'tablo', sutunlar: [{ ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Alt', tur: 'alt-tolerans' }, { ad: 'Üst', tur: 'ust-tolerans' }, { ad: 'Ölçülen', tur: 'olculen' }] },
] });

describe('formlar kuralları', () => {
  test('sayı okuma virgülü kabul eder, boşta null verir', () => {
    assert.equal(sayiOku('40,04'), 40.04);
    assert.equal(sayiOku(' '), null);
    assert.equal(sayiOku('abc'), null);
  });

  test('tolerans dışı ölçüm RED, sınırdaki KABUL', () => {
    assert.equal(olcumSonucu('40', '-0,1', '+0,1', '40,04'), 'KABUL');
    assert.equal(olcumSonucu('40', '-0,1', '+0,1', '39,86'), 'RED');
    assert.equal(olcumSonucu('40', '-0,1', '+0,1', '39,9'), 'KABUL');
    assert.equal(olcumSonucu('3000', '0', '5', '3006'), 'RED');
    assert.equal(olcumSonucu('95', '-5', null, '96'), 'KABUL');
    assert.equal(olcumSonucu('40', null, null, '41'), null);
    assert.equal(olcumSonucu('40', '-0,1', '0,1', null), null);
  });

  test('puan ortalaması ağırlıklı, eksik puanda null', () => {
    assert.equal(puanOrtalamasi([2, 1], [5, 2]), 4);
    assert.equal(puanOrtalamasi([2, 1], [5, null]), null);
  });

  test('taslakta yalnız biçim, onayda zorunlular ve olumsuz madde açıklaması', () => {
    const cevaplar = { kontrol: { maddeler: [{ cevap: 'uygun' as const, aciklama: null }, { cevap: 'uygun-degil' as const, aciklama: null }] } };
    assert.deepEqual(cevapHatalari(icerik, cevaplar, false), []);
    const tam = cevapHatalari(icerik, cevaplar, true).map((h) => h.mesaj);
    assert.ok(tam.includes('Tedarikçi zorunlu.'));
    assert.ok(tam.includes('Sonuç zorunlu.'));
    assert.ok(tam.some((m) => m.includes('açıklama zorunlu')));
  });

  test('şablonda olmayan öğe, yanlış tür, listede olmayan seçenek ve sayı olmayan değer reddedilir', () => {
    const h = cevapHatalari(icerik, { yok: { deger: 'x' }, tedarikci: { deger: 'x' }, sonuc: { deger: 'Belki' }, miktar: { deger: 'on iki' } }, false).map((x) => x.anahtar);
    assert.deepEqual(h.sort(), ['miktar', 'sonuc', 'tedarikci', 'yok']);
  });

  test('onaylanan ve onay bekleyen kayıt yazılmaz; yalnız hazırlayan yazar', () => {
    assert.match(yazmaReddi('onaylandi', 1, 1) ?? '', /değiştirilemez/);
    assert.match(yazmaReddi('onay-bekliyor', 1, 1) ?? '', /geri gönderilmeli/);
    assert.match(yazmaReddi('taslak', 1, 2) ?? '', /hazırlayan/);
    assert.equal(yazmaReddi('geri-gonderildi', 1, 1), null);
  });

  test('kendi formunu onaylayamaz; şablonun rol listesi daraltır', () => {
    assert.match(onayReddi('onay-bekliyor', 1, 1, [10], []) ?? '', /Kendi/);
    assert.match(onayReddi('onay-bekliyor', 1, 2, [11], [10]) ?? '', /yetkiniz/);
    assert.equal(onayReddi('onay-bekliyor', 1, 2, [10], [10]), null);
    assert.equal(onayReddi('onay-bekliyor', 1, 2, [11], []), null);
    assert.match(onayReddi('taslak', 1, 2, [10], []) ?? '', /beklemiyor/);
  });

  test('yalnız yayındaki şablon doldurulur', () => {
    assert.match(doldurmaReddi('taslak', [10], []) ?? '', /yayındaki/);
    assert.match(doldurmaReddi('yayinda', [11], [10]) ?? '', /yetkiniz/);
    assert.equal(doldurmaReddi('yayinda', [11], []), null);
  });

  test('şablon: tekrarlanan anahtar ve eksik ölçüm sütunu', () => {
    assert.deepEqual(sablonHatalari(icerik), []);
    const bozuk = sablonIcerigiSemasi.parse({ ogeler: [
      { anahtar: 'a', baslik: 'A', tur: 'alan', tip: 'secim' },
      { anahtar: 'a', baslik: 'Ölçüm', tur: 'tablo', sutunlar: [{ ad: 'Ölçülen', tur: 'olculen' }] },
    ] });
    assert.equal(sablonHatalari(bozuk).length, 3);
  });
});
