import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { birlesikBitis, emrinPlanBitisi, type EmirBitisi } from './emir-bitisi-kurallar.ts';

const e = (g: Partial<EmirBitisi> & { bitti?: boolean }) => ({ bitis: null, enAz: null, eksikAdim: 0, donusBilinmiyor: false, bitti: false, ...g });

describe('plan: emrin planlanan bitişi (saf kural, 5657)', () => {
  test('bitiş, bütün işler yerleşince en geç iş ya da sondaki dönüştür', () => {
    assert.deepEqual(emrinPlanBitisi([1, 2], new Map([[1, 50], [2, 30], [9, 900]]), undefined), { bitis: 50, enAz: 50, eksikAdim: 0, donusBilinmiyor: false });
    assert.equal(emrinPlanBitisi([1], new Map([[1, 50]]), 80).bitis, 80);
    assert.deepEqual(emrinPlanBitisi([], new Map(), 80), { bitis: 80, enAz: 80, eksikAdim: 0, donusBilinmiyor: false });
  });
  test('yerleşmeyen iş ve bilinmeyen dönüş bitişi boşaltır, nedeni ve yerleşenlerin en geçi kalır', () => {
    assert.deepEqual(emrinPlanBitisi([1, 2, 3], new Map([[1, 50]]), undefined), { bitis: null, enAz: 50, eksikAdim: 2, donusBilinmiyor: false });
    assert.deepEqual(emrinPlanBitisi([1], new Map([[1, 50]]), null), { bitis: null, enAz: 50, eksikAdim: 0, donusBilinmiyor: true });
    assert.deepEqual(emrinPlanBitisi([1], new Map(), 70), { bitis: null, enAz: 70, eksikAdim: 1, donusBilinmiyor: false });
  });
  test('birlikte bitiş: açıkların en geçi; açık kalmadıysa bitenlerin', () => {
    assert.equal(birlesikBitis([e({ bitis: 5, enAz: 5 }), e({ bitis: 9, enAz: 9 }), e({ bitis: 99, enAz: 99, bitti: true })]).bitis, 9);
    assert.deepEqual(birlesikBitis([e({ bitis: 5, enAz: 5 }), e({ enAz: 7, eksikAdim: 2, donusBilinmiyor: true })]), { bitis: null, enAz: 7, eksikAdim: 2, donusBilinmiyor: true });
    assert.equal(birlesikBitis([e({ bitis: 5, enAz: 5, bitti: true }), e({ bitti: true })]).bitis, 5);
    assert.equal(birlesikBitis([]).bitis, null);
  });
});
