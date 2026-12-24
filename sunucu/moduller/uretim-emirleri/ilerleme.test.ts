import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bitenUrun, emirIlerlemesi, type IlerlemeAdimi } from './kurallar.ts';

const adim = (sira: number, d: Partial<IlerlemeAdimi> = {}): IlerlemeAdimi => ({
  id: sira, sira, opNo: sira * 10, ad: `OP ${String(sira * 10)}`, dal: null, durum: 'bekliyor', saglamAdet: null, canliSaglam: null,
  ayarSuresiDk: null, birimSureDk: null, onculler: null, adetCarpani: null, ...d,
});

test('adımsız emirde ilerleme yoktur (null, sıfır uydurulmaz)', () => {
  assert.equal(emirIlerlemesi(10, []), null);
});

test('adım yüzdesi: biten 100, çalışan canlı sağlam / hedef (aşağı yuvarlanır), bekleyen 0', () => {
  const il = emirIlerlemesi(40, [
    adim(1, { durum: 'tamam', saglamAdet: 40 }),
    adim(2, { durum: 'calisiyor', canliSaglam: 13 }),
    adim(3),
  ], 'adet')!;
  assert.deepEqual(il.adimlar.map((a) => [a.opNo, a.hedef, a.yapilan, a.yuzde]), [[10, 40, 40, 100], [20, 40, 13, 32], [30, 40, 0, 0]]);
  assert.equal(il.rota, 44);
});

test('yarıda iptal olan adım (arşiv) sayılanını korur; sayımı olmayan iptal adım 0', () => {
  const il = emirIlerlemesi(10, [adim(1, { durum: 'iptal', canliSaglam: 5 }), adim(2, { durum: 'iptal' }), adim(3)], 'adet')!;
  assert.deepEqual(il.adimlar.map((a) => [a.opNo, a.yapilan, a.yuzde]), [[10, 5, 50], [20, 0, 0], [30, 0, 0]]);
});

test('biten adımın kaybı sonrakinin hedefini düşürür: 39 sağlamla çıkan OP 10 sonrası OP 20 hedefi 39 (adimAdetleri kuralı)', () => {
  const il = emirIlerlemesi(40, [adim(1, { durum: 'tamam', saglamAdet: 39 }), adim(2, { durum: 'calisiyor', canliSaglam: 39 })], 'adet')!;
  assert.deepEqual(il.adimlar.map((a) => [a.hedef, a.yuzde]), [[40, 100], [39, 100]]);
  assert.equal(il.rota, 99, 'çalışan adım bitmeden rota 100 olmaz');
});

test('son parçası hurda olan biten adım da 100 sayılır; hepsi bitince rota 100', () => {
  const il = emirIlerlemesi(5, [adim(1, { durum: 'tamam', saglamAdet: 0 }), adim(2, { durum: 'tamam', saglamAdet: 0 })])!;
  assert.deepEqual(il.adimlar.map((a) => a.yuzde), [100, 100]);
  assert.equal(il.rota, 100);
});

test('sure esası: uzun adım daha çok sayar; adet esası eşit sayar; adim esası biten adım oranı', () => {
  const adimlar = [
    adim(1, { durum: 'tamam', saglamAdet: 10, ayarSuresiDk: '0', birimSureDk: '1' }), // 10 dk
    adim(2, { ayarSuresiDk: '30', birimSureDk: '6' }), // 90 dk
  ];
  assert.equal(emirIlerlemesi(10, adimlar, 'sure')!.rota, 10);
  assert.equal(emirIlerlemesi(10, adimlar, 'adet')!.rota, 50);
  assert.equal(emirIlerlemesi(10, adimlar, 'adim')!.rota, 50);
  assert.equal(emirIlerlemesi(10, adimlar)!.esas, 'adet', '1945 b: varsayılan esas adım yüzdelerinin ortalaması');
});

test('sure esası: planlı süresi olmayan adım bilinenlerin ortalama ağırlığını alır; hiçbiri yoksa eşit ağırlık', () => {
  const karisik = emirIlerlemesi(10, [
    adim(1, { durum: 'tamam', saglamAdet: 10, birimSureDk: '2' }), // 20 dk
    adim(2, { birimSureDk: '6' }), // 60 dk
    adim(3), // süresiz: ortalama 40 dk
  ], 'sure')!;
  assert.equal(karisik.rota, 16); // 20 / 120
  const suresiz = emirIlerlemesi(10, [adim(1, { durum: 'tamam', saglamAdet: 10 }), adim(2)], 'sure')!;
  assert.equal(suresiz.rota, 50);
});

test('dal adımı çarpanla büyür: 1 mamul için 2 alt parça, 10 adetlik emirde hedef 20', () => {
  const il = emirIlerlemesi(10, [
    adim(1, { dal: 'K1', adetCarpani: 2, durum: 'calisiyor', canliSaglam: 5, onculler: [] }),
    adim(2, { onculler: [{ id: 1 }] }),
  ], 'adet')!;
  assert.deepEqual(il.adimlar.map((a) => [a.dal, a.hedef, a.yuzde]), [['K1', 20, 25], [null, 10, 0]]);
});

test('sayaç hedefi aşsa da yüzde 100 ile sınırlıdır ve çalışan adım bitmeden rota 99 kalır', () => {
  const il = emirIlerlemesi(10, [adim(1, { durum: 'calisiyor', canliSaglam: 12 })], 'adet')!;
  assert.equal(il.adimlar[0]!.yuzde, 100);
  assert.equal(il.rota, 99);
});

test('4619: bekleyen adımın yazılmış sağlamı (SmartES tabanı, geçmiş giriş) yapılana girer, durum değişmez; sayımsız bekleyen 0', () => {
  const il = emirIlerlemesi(300, [adim(1, { canliSaglam: 217 }), adim(2, { canliSaglam: 0 }), adim(3)], 'adet')!;
  assert.deepEqual(il.adimlar.map((a) => [a.opNo, a.durum, a.yapilan, a.yuzde]), [[10, 'bekliyor', 217, 72], [20, 'bekliyor', 0, 0], [30, 'bekliyor', 0, 0]]);
});

test('biten ürün (4710, 4922): son adımın çıkışıdır, o anki adımın sayacı değildir; dal ve iptal adım son adım sayılmaz', () => {
  const acik = { durum: 'basladi' as const, saglamAdet: null };
  const il = (...a: IlerlemeAdimi[]) => emirIlerlemesi(12, a);
  assert.deepEqual(bitenUrun(acik, 14, il(adim(1, { durum: 'calisiyor', canliSaglam: 14 }), adim(2))), { adet: 0, opNo: 20 });
  assert.deepEqual(bitenUrun(acik, 9, il(adim(1, { durum: 'tamam', saglamAdet: 14 }), adim(2, { durum: 'calisiyor', canliSaglam: 9 }))), { adet: 9, opNo: 20 });
  assert.deepEqual(bitenUrun(acik, 5, il(adim(1, { canliSaglam: 3 }), adim(2, { dal: 'K1', canliSaglam: 5 }), adim(3, { durum: 'iptal', canliSaglam: 1 }))), { adet: 3, opNo: 10 });
});

test('biten ürün (4990): iptal emirde boştur; biten ara adımın adedi de, sayılmamış son adımın sıfırı da yazılmaz', () => {
  const iptal = { durum: 'iptal' as const, saglamAdet: null };
  assert.deepEqual(bitenUrun(iptal, 14, emirIlerlemesi(12, [adim(1, { durum: 'tamam', saglamAdet: 14 }), adim(2, { durum: 'iptal' })])), { adet: null, opNo: null });
  assert.deepEqual(bitenUrun(iptal, null, emirIlerlemesi(12, [adim(1), adim(2)])), { adet: null, opNo: null });
  assert.deepEqual(bitenUrun(iptal, 4, null), { adet: null, opNo: null });
});

test('biten ürün: biten emirde kapanış adedi, iş emri olmayan başlamış emirde sayaç, başlamamışta bilinmez', () => {
  assert.deepEqual(bitenUrun({ durum: 'bitti', saglamAdet: 38 }, 40, emirIlerlemesi(40, [adim(1, { durum: 'tamam', saglamAdet: 40 })])), { adet: 38, opNo: null });
  assert.deepEqual(bitenUrun({ durum: 'basladi', saglamAdet: null }, 4, null), { adet: 4, opNo: null });
  assert.deepEqual(bitenUrun({ durum: 'planli', saglamAdet: null }, null, null), { adet: null, opNo: null });
});
