import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { binde, lotReddiAdedi, lotReddiDagit, lotReddindenDus, type LotReddiYeri } from './kurallar.ts';

// 4823: lot reddinin hangi satırdan ne kadar aldığı ve terminale yazılan adet. Statü 10 adımın girdisi, 20 sayılmış çıktısıdır.
describe('stok: lot reddi dağıtımı', () => {
  const yer = (malzemeId: number, statuler: LotReddiYeri['statuler'], adet: string, miktar = adet): LotReddiYeri => ({ malzemeId, statuler, adet: binde(adet), miktar: binde(miktar) });
  const satir = (malzemeId: number, statuId: number | null, miktar: string) => ({ malzemeId, statuId, miktar });
  const alinanlar = (plan: ReturnType<typeof lotReddiDagit>) => plan.map((p) => p.alinan.map((a) => [a.statuId, Number(a.alinan) / 1000]));

  test('çıktı ve girdi kendi satırından, sırayla; aranan kadar', () => {
    const plan = lotReddiDagit([yer(1, [20], '4'), yer(1, [10, null], '6')], [satir(1, 10, '2'), satir(1, 20, '9'), satir(1, null, '3'), satir(1, 10, '8'), satir(2, 10, '50')]);
    assert.deepEqual(alinanlar(plan), [[[20, 4]], [[10, 2], [null, 3], [10, 1]]]);
    assert.equal(lotReddiAdedi(plan, 1), 10_000n);
  });
  test('bir satır iki yere sayılmaz; eksi satır alınmaz', () => {
    const plan = lotReddiDagit([yer(1, null, '5'), yer(1, null, '5')], [satir(1, 10, '-3'), satir(1, 10, '7')]);
    assert.deepEqual(alinanlar(plan), [[[10, 5]], [[10, 2]]]);
  });
  test('dokunulmaz miktar en eski satırdan düşer; bitmeyen satır kalanıyla, biten hiç dönmez', () => {
    const satirlar = [satir(1, 10, '3'), satir(1, 20, '9'), satir(1, 10, '8')];
    assert.deepEqual(lotReddindenDus(satirlar, [yer(1, [10, null], '4')]).map((x) => [x.statuId, Number(x.miktar)]), [[20, 9], [10, 7]]);
    assert.deepEqual(lotReddindenDus(satirlar, [yer(1, [10], '0')]), satirlar);
    assert.deepEqual(lotReddindenDus(satirlar, [yer(1, [10], '50')]).map((x) => x.statuId), [20]);
  });
  test('birleştirmede iki girdi aynı parçanındır: adet toplanmaz, en çoğudur', () => {
    const plan = lotReddiDagit([yer(1, [10], '10', '5'), yer(2, [10], '10', '20')], [satir(1, 10, '5'), satir(2, 10, '8')]);
    assert.equal(lotReddiAdedi(plan, 0), 10_000n);
    assert.equal(lotReddiAdedi(lotReddiDagit([yer(1, [10], '10', '5'), yer(2, [10], '10', '20')], [satir(1, 10, '1'), satir(2, 10, '8')]), 0), 4_000n);
  });
  test('bulunamayan parça 0; bölünemeyen miktarın tamamı adedin tamamıdır', () => {
    assert.equal(lotReddiAdedi(lotReddiDagit([yer(1, [10], '10')], []), 0), 0n);
    assert.equal(lotReddiAdedi(lotReddiDagit([yer(1, [10], '10', '3.333')], [satir(1, 10, '3.333')]), 0), 10_000n);
    assert.equal(lotReddiAdedi([], 0), 0n);
  });
});
