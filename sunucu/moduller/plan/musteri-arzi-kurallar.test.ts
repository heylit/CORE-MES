import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bizimArz, musteriPayiniDus, musterinin } from './musteri-arzi-kurallar.ts';

describe('plan: müşterinin lotu yalnız kendi işlerine düşer (saf)', () => {
  const g = { arzlar: [{ malzemeId: 1, firmaId: 7, miktar: 60 }, { malzemeId: 1, firmaId: 8, miktar: 5 }, { malzemeId: 2, firmaId: 7, miktar: 9 }], musteriler: new Map([[10, 7], [11, 7], [12, 8]]) };
  const dus = (l: [number, number][]) => musteriPayiniDus(1, l.map(([emirId, miktar]) => ({ emirId, miktar })), g).map((x) => x.miktar);
  test('verilen sırayla düşer; başka müşterinin ve müşterisi bilinmeyen işin satırı değişmez', () => {
    assert.deepEqual(dus([[10, 40], [13, 40], [12, 40], [11, 40]]), [0, 40, 35, 20]);
  });
  test('girdinin satırları değişmez, müşteri malı olmayan kart olduğu gibi döner', () => {
    const l = [{ emirId: 10, miktar: 4 }];
    musteriPayiniDus(1, l, g);
    assert.deepEqual([l, musteriPayiniDus(3, l, g), musteriPayiniDus(1, l, undefined)], [[{ emirId: 10, miktar: 4 }], l, l]);
  });
  test('bizim arz: toplamdan bütün müşterilerin payı düşer', () => {
    assert.deepEqual([musterinin(g, 1), bizimArz(1, 100, g), bizimArz(3, 100, g), bizimArz(1, 100, undefined)], [65, 35, 100, 100]);
  });
});
