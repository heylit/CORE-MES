import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bolunebilenler, enEskiden, kirmizisiDusulenler, kirmiziylaPaylar, type LotSatiri, partiPaylari, secimTutuyor } from './bolunen-lot-kurallar.ts';

describe('partiPaylari', () => {
  const p = (kalan: number, adet: number) => ({ kalan: BigInt(kalan), adet });
  const pay = (bosta: number, partiler: { kalan: bigint; adet: number }[], hepsi: boolean, tam = false) => partiPaylari(BigInt(bosta), partiler, { hepsi, parca: tam ? { miktar: 1000n, adet: 1 } : null }).map(Number);
  test('boşta parça yetiyorsa her parti ihtiyacını alır, artan işte kalır', () => { assert.deepEqual(pay(45000, [p(20000, 4)], false), [20000]); });
  test('bütünüyle dağıtılan işte artan da partilerindir', () => { assert.deepEqual(pay(54000, [p(25000, 5), p(20000, 4)], true), [30000, 24000]); });
  test('yetmeyen parça ihtiyaca göre bölünür, toplam boşta olandır', () => {
    const c = pay(10000, [p(25000, 5), p(20000, 4)], true);
    assert.equal(c[0]! + c[1]!, 10000);
    assert.ok(c[0]! > c[1]!);
  });
  test('5627: yetmeyen parçanın küsuratı sondan başa birer binde dağılır, kimse kalanını aşmaz', () => {
    assert.deepEqual(pay(35000, [p(20000, 4), p(15000, 3), p(10000, 2)], true), [15555, 11667, 7778]);
    assert.deepEqual(pay(34999, [p(15000, 3), p(10000, 2), p(10000, 2)], true), [14999, 10000, 10000]);
    assert.deepEqual(pay(3, [p(5000, 1), p(0, 1), p(5000, 1)], false), [1, 0, 2]);
    assert.deepEqual(pay(3, [p(5000, 1), p(5000, 1), p(0, 1)], false), [1, 2, 0]);
  });
  test('payını almış partiye bütün dağıtılmış işte artan adediyle bölünür, kısmi bölmede verilmez', () => {
    assert.deepEqual(pay(9000, [p(0, 5), p(0, 4)], true), [5000, 4000]);
    assert.deepEqual(pay(9000, [p(-3000, 4)], false), [0]);
  });
  test('boşta parça yoksa pay yok', () => { assert.deepEqual(pay(0, [p(5, 1)], true), [0]); assert.deepEqual(pay(-5, [p(5, 1)], true), [0]); });
  test('tam birimde pay kesirsizdir', () => {
    const c = pay(8000, [p(5000, 5), p(4000, 4)], true, true);
    assert.deepEqual(c.map((x) => x % 1000), [0, 0]);
    assert.equal(c[0]! + c[1]!, 8000);
  });
  test('yetmeyen parçada son parti payından çok almaz', () => { assert.deepEqual(pay(10000, [p(5000, 5), p(5000, 5), p(1000, 1)], true, true), [5000, 4000, 1000]); });
  // 9 ürünün parçası 3 kg: bir parça 0,333 kg'dır, 7 parça 2,333 kg yazar.
  test('işlenmiş parça kiloyla tutulsa da bütün parçalarla bölünür', () => {
    const kilo = (bosta: number, ...kalan: [number, number][]) => partiPaylari(BigInt(bosta), kalan.map(([k, a]) => p(k, a)), { hepsi: true, parca: { miktar: 1667n, adet: 5 } }).map(Number);
    assert.deepEqual(kilo(2333, [1667, 5], [1333, 4]), [1000, 1333]);
    assert.deepEqual(kilo(667, [667, 5], [0, 4]), [667, 0]);
    assert.deepEqual(kilo(3000, [1667, 5], [1333, 4]), [1667, 1333]);
  });
});

describe('kirmiziylaPaylar: reddedilmiş lot bölünmüştür', () => {
  const pay = (bosta: number, kirmizi: number, kalanlar: number[], kabul: { parti: number; adet: number } | null = null, hepsi = false) =>
    kirmiziylaPaylar(BigInt(bosta) * 5000n, kalanlar.map((k) => ({ kalan: BigInt(k) * 5000n, adet: k })), { hepsi, parca: { miktar: 5000n, adet: 1 }, kirmizi: BigInt(kirmizi) * 5000n, kabul }).map((n) => Number(n) / 5000);
  test('ana iş kabul edince kararı verilmemiş partiye bir şey geçmez', () => { assert.deepEqual(pay(5, 3, [3]), [0]); assert.deepEqual(pay(1, 7, [3, 4]), [0, 0]); });
  test('kabul eden parti payını alır, ötekinin payı kırmızıda bekler', () => {
    assert.deepEqual(pay(4, 4, [3, 4], { parti: 1, adet: 4 }), [0, 4]);
    assert.deepEqual(pay(5, 3, [5, 3], { parti: 0, adet: 5 }, true), [5, 0]);
  });
  test('kabul edilen, edenin payından çoksa artanı ötekilerindir', () => { assert.deepEqual(pay(5, 0, [3, 2], { parti: 0, adet: 5 }, true), [3, 2]); });
  test('kırmızı partilerin payından azsa aradaki fark ayrılır', () => { assert.deepEqual(pay(7, 1, [3]), [2]); });
  test('kırmızı yoksa partiPaylari ile aynıdır', () => { assert.deepEqual(pay(8, 0, [3]), [3]); assert.deepEqual(pay(9, 0, [5, 4], null, true), [5, 4]); });
});

test('iş yeniden bölünürken önceki partinin eksiği önce karar bekleyen kırmızıdan düşer; yeni partininki düşmez', () => {
  const kalan = (kirmizi: bigint, ...p: [bigint, boolean][]) => kirmizisiDusulenler(p.map(([k, eski]) => ({ kalan: k, eski })), kirmizi).map((x) => x.kalan);
  assert.deepEqual(kalan(5n, [5n, true], [1n, false]), [0n, 1n]);
  assert.deepEqual(kalan(4n, [3n, true], [2n, true], [1n, false]), [0n, 1n, 1n]);
  assert.deepEqual(kalan(0n, [5n, true]), [5n]);
  assert.deepEqual(kalan(5n, [-2n, true], [3n, true]), [-2n, 0n]);
});

describe('bolunebilenler', () => {
  const satir = (g: Partial<LotSatiri>): LotSatiri => ({ lotId: 1, malzemeId: 1, partiId: 1, konumId: 1, statuId: null, kalite: 'serbest', miktar: 9n, yolda: 0n, hazirlikta: false, ...g });
  const bosta = (...x: Partial<LotSatiri>[]) => bolunebilenler(x.map(satir)).map((s) => [s.konumId, Number(s.bosta)]);
  test('yoldaki kadarı bekler', () => { assert.deepEqual(bosta({ yolda: 4n }), [[1, 5]]); assert.deepEqual(bosta({ yolda: 9n }), []); });
  test('hazırlıktaki ve kararı bekleyen satır bölünmez, şartlı bölünür', () => {
    assert.deepEqual(bosta({ hazirlikta: true }, { konumId: 2, kalite: 'karar_bekliyor' }, { konumId: 3, kalite: 'sartli' }), [[3, 9]]);
  });
  test('aynı yer ve hâldeki eksinin karşılığı bekler; başka yerdeki eksi etkilemez', () => {
    assert.deepEqual(bosta({}, { partiId: 2, miktar: -4n }), [[1, 5]]);
    assert.deepEqual(bosta({}, { konumId: 2, miktar: -4n }), [[1, 9]]);
    assert.deepEqual(bosta({ miktar: 3n }, { partiId: 3, miktar: 3n }, { partiId: 2, miktar: -4n }), [[1, 2]]);
  });
});

test('seçim yapılmayınca partiler sırayla en eski satırdan alır; yetmeyen pay eksik kalır', () => {
  assert.deepEqual(enEskiden([20n, 25n], [25n, 20n]), [[20n, 5n], [0n, 20n]]);
  assert.deepEqual(enEskiden([10n], [4n, 9n]), [[4n], [6n]]);
  assert.deepEqual(enEskiden([], [4n]), [[]]);
});

test('lot seçimi: her partinin toplamı payı kadardır, lottan istenen iki yerdeki boşunu aşmaz, yabancı parti ve sıfır adet tutmaz', () => {
  const satirlar = [{ lotId: 1, bosta: 6n }, { lotId: 1, bosta: 4n }, { lotId: 2, bosta: 5n }], paylar = [{ emirId: 7, pay: 9n }, { emirId: 8, pay: 6n }];
  const s = (emirId: number, lotId: number, miktar: bigint) => ({ emirId, lotId, malzemeId: 3, statuId: null, miktar });
  const haller: [boolean, ReturnType<typeof s>[]][] = [
    [true, [s(7, 1, 4n), s(7, 2, 5n), s(8, 1, 6n)]],
    [true, [s(7, 1, 4n), s(7, 1, 5n), s(8, 1, 1n), s(8, 2, 5n)]],
    [false, [s(7, 1, 9n), s(8, 2, 6n)]],
    [false, [s(7, 1, 9n)]],
    [false, [s(7, 1, 9n), s(8, 1, 1n), s(8, 2, 4n)]],
    [false, [s(7, 1, 9n), s(8, 1, 1n), s(8, 2, 5n), s(9, 2, 1n)]],
    [false, [s(7, 1, 9n), s(8, 1, 1n), s(8, 2, 5n), s(8, 3, 0n)]],
    [false, [s(7, 1, 9n), s(8, 1, 1n), s(8, 2, 4n), s(8, 3, 1n)]],
  ];
  assert.deepEqual(haller.map(([, x]) => secimTutuyor(satirlar, paylar, x)), haller.map(([b]) => b));
});
