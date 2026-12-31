import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hammaddeHali, islenmemisinIsleri, uretimdeKalanlar, type EtiketHammaddesi, type HammaddeLotu } from './etiket-hammadde-kurallar.ts';

const A = 1, B = 2, C = 3, IS = 10, DIGER = 20, BASKA = 30;
type Hareket = Parameters<typeof uretimdeKalanlar>[0][number];
const ver = (emirId: number | null, partiId: number, miktar: string): Hareket => ({ emirId, partiId, hedefPartiId: partiId, miktar, uretimden: false, uretime: true });
const don = (emirId: number | null, partiId: number, miktar: string): Hareket => ({ emirId, partiId, hedefPartiId: partiId, miktar, uretimden: true, uretime: false });
const bol = (emirId: number | null, partiId: number, hedefPartiId: number, miktar: string): Hareket => ({ emirId, partiId, hedefPartiId, miktar, uretimden: true, uretime: true });
const kalan = (...h: Hareket[]) => uretimdeKalanlar(h).map((x) => [x.emirId, x.partiId, Number(x.miktar) / 1000]);

describe('5702 işe verilip dönmeyen lotlar', () => {
  test('tümü dönen lot sayılmaz, bir kısmı dönen sayılır', () => {
    assert.deepEqual(kalan(ver(IS, A, '45'), don(IS, A, '45'), ver(IS, B, '45')), [[IS, B, 45]]);
    assert.deepEqual(kalan(ver(IS, A, '45'), don(IS, A, '20'), ver(IS, B, '20')), [[IS, A, 25], [IS, B, 20]]);
  });
  test('emirsiz dönüş lotu elinde tutan tek işten düşer', () => {
    assert.deepEqual(kalan(ver(IS, A, '45'), don(null, A, '45')), []);
    assert.deepEqual(kalan(ver(DIGER, A, '10'), don(DIGER, A, '10'), ver(IS, A, '45'), don(null, A, '15')), [[IS, A, 30]]);
  });
  test('iki işteki lotun emirsiz dönüşünün sahibi belli değildir: hepsi dönmediyse ikisinde de kalır', () => {
    assert.deepEqual(kalan(ver(IS, A, '20'), ver(DIGER, A, '20'), don(null, A, '20')), [[IS, A, 20], [DIGER, A, 20]]);
    assert.deepEqual(kalan(ver(IS, A, '20'), ver(DIGER, A, '20'), ver(BASKA, B, '5'), don(null, A, '40')), [[BASKA, B, 5]]);
  });
  test('istasyonda bölünen lotun dönen yarısı üst lottan düşer', () => {
    assert.deepEqual(kalan(ver(IS, A, '45'), bol(IS, A, B, '20'), don(IS, B, '20'), bol(null, A, C, '25'), don(null, C, '25')), []);
    assert.deepEqual(kalan(ver(IS, A, '20'), ver(DIGER, A, '20'), bol(null, A, B, '40')), [[IS, B, 20], [DIGER, B, 20]]);
  });
  test('başka işin istasyonundan bu işin adıyla gelen lot verilmiş sayılır, verende de kalır; işin kendi lotunu taşıması sayıyı değiştirmez', () => {
    const tasi = (emirId: number | null, partiId: number, miktar: string) => bol(emirId, partiId, partiId, miktar);
    assert.deepEqual(kalan(ver(IS, A, '45'), tasi(IS, A, '45')), [[IS, A, 45]]);
    assert.deepEqual(kalan(ver(DIGER, A, '45'), tasi(IS, A, '20')), [[DIGER, A, 45], [IS, A, 20]]);
    assert.deepEqual(kalan(ver(IS, A, '5'), ver(DIGER, A, '45'), tasi(IS, A, '20')), [[IS, A, 25], [DIGER, A, 45]]);
    assert.deepEqual(kalan(ver(IS, A, '20'), ver(DIGER, A, '45'), tasi(IS, A, '20'), don(IS, A, '20')), [[IS, A, 20], [DIGER, A, 45]]);
    assert.deepEqual(kalan(ver(DIGER, A, '45'), tasi(IS, A, '20'), don(IS, A, '20')), [[DIGER, A, 45]]);
    assert.deepEqual(kalan(ver(DIGER, A, '45'), tasi(null, A, '20')), [[DIGER, A, 45]]);
    assert.deepEqual(kalan(don(IS, A, '5'), tasi(IS, A, '20')), [[IS, A, 15]]);
  });
  test('emirsiz veriş bir işe yazılmaz; bölünen işin geri verdiği eksi kalır', () => {
    assert.deepEqual(kalan(ver(null, A, '45')), []);
    assert.deepEqual(kalan(ver(IS, A, '45'), don(DIGER, A, '45')), [[IS, A, 45], [DIGER, A, -45]]);
  });
});

describe('5702 üretimde duran ham malzemenin işleri', () => {
  const isler = (net: [number, number][], bakiye: number, aile: [number, number][] = []) => {
    const s = islenmemisinIsleri(net.map(([emirId, m]) => ({ emirId, miktar: BigInt(m) * 1000n })), aile.map(([sorulan, id]) => ({ sorulan, id })), BigInt(bakiye) * 1000n);
    return [s.isler, s.kalaniIssiz];
  };
  test('bölünen işin ailesi tek iştir: üstün aldığını kolu işler ya da geri verir', () => {
    assert.deepEqual(isler([[IS, 45], [DIGER, -45], [BASKA, 45]], 45, [[DIGER, IS]]), [[BASKA], false]);
    assert.deepEqual(isler([[IS, 45], [DIGER, -30]], 15, [[DIGER, IS]]), [[IS], false]);
    // İki kol üst iş üzerinden akrabadır.
    assert.deepEqual(isler([[IS, 45], [DIGER, -20], [BASKA, -25]], 10, [[DIGER, IS], [BASKA, IS]]), [[], true]);
  });
  test('işlerin payından fazla duran malzemenin işi yazılı değildir', () => {
    assert.deepEqual(isler([[IS, 45]], 45), [[IS], false]);
    assert.deepEqual(isler([[IS, 45]], 55), [[IS], true]);
    assert.deepEqual(isler([], 10), [[], true]);
    assert.deepEqual(isler([[IS, 20], [DIGER, 25]], 45), [[IS, DIGER], false]);
  });
});

describe('5702 ham madde numarasının hâli', () => {
  const lot = (partiId: number): HammaddeLotu => ({ partiId, malzemeId: 1, lotNo: `LT-${partiId}`, malKabulSatirId: null, gkkyeGirdi: null, siparisSatirId: null, tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null });
  const h = (e: Partial<EtiketHammaddesi>) => hammaddeHali({ lotlar: [], lotsuz: false, altParcali: false, isiBilinmiyor: false, uretimEmriId: null, urun: false, ...e });
  test('tek numara ancak tek lot varken, lotsuz kısım yokken ve işi biliniyorken kesindir', () => {
    assert.equal(h({ lotlar: [lot(A)] }), 'tek');
    assert.equal(h({ lotlar: [lot(A)], lotsuz: true }), 'cok');
    assert.equal(h({ lotlar: [lot(A), lot(B)] }), 'cok');
    assert.equal(h({}), 'yok');
    assert.equal(h({ lotsuz: true }), 'yok');
    assert.equal(h({ lotlar: [lot(A)], isiBilinmiyor: true }), 'cok');
    assert.equal(h({ lotlar: [lot(A)], altParcali: true }), 'alt_parca');
  });
});
