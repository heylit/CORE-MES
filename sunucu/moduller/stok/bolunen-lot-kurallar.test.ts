import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bolunebilenler, type LotSatiri, partiPaylari } from './bolunen-lot-kurallar.ts';

describe('partiPaylari', () => {
  const p = (kalan: number, adet: number) => ({ kalan: BigInt(kalan), adet });
  const pay = (bosta: number, partiler: { kalan: bigint; adet: number }[], hepsi: boolean, tam = false) => partiPaylari(BigInt(bosta), partiler, { hepsi, tam }).map(Number);
  test('boşta parça yetiyorsa her parti ihtiyacını alır, artan işte kalır', () => { assert.deepEqual(pay(45000, [p(20000, 4)], false), [20000]); });
  test('bütünüyle dağıtılan işte artan da partilerindir', () => { assert.deepEqual(pay(54000, [p(25000, 5), p(20000, 4)], true), [30000, 24000]); });
  test('yetmeyen parça ihtiyaca göre bölünür, toplam boşta olandır', () => {
    const c = pay(10000, [p(25000, 5), p(20000, 4)], true);
    assert.equal(c[0]! + c[1]!, 10000);
    assert.ok(c[0]! > c[1]!);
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
