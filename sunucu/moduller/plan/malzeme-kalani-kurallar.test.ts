import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kalanIhtiyac } from './malzeme-kalani-kurallar.ts';

// 5195: işin verilmemiş malzemesi. Veriler uydurmadır.
describe('plan: işin verilmemiş malzemesi', () => {
  const i = (malzemeNo: number, opNo: number, brut: string) => ({ malzemeNo, opNo, brut });
  const l = (...x: Parameters<typeof kalanIhtiyac>) => kalanIhtiyac(...x).map((s) => [s.malzemeNo, s.opNo, s.kalan]);

  test('verilen düşer; hiç verilmeyende kalan brüttür, tamamı verilmişte 0 satır kalır, fazlası eksiye inmez', () => {
    assert.deepEqual(l([i(1, 10, '100')], new Map()), [[1, 10, 100]]);
    assert.deepEqual(l([i(1, 10, '100')], new Map([[1, 40]])), [[1, 10, 60]]);
    assert.deepEqual(l([i(1, 10, '100')], new Map([[1, 100]])), [[1, 10, 0]]);
    assert.deepEqual(l([i(1, 10, '10'), i(2, 10, '5')], new Map([[1, 12]])), [[1, 10, 0], [2, 10, 5]]);
    assert.deepEqual(l([i(1, 10, '10')], new Map([[1, -3]])), [[1, 10, 10]]);
  });

  test('aynı malzemeyi iki adım isterse verilen op sırasıyla dolar, bir kez düşer; aynı adımın satırları toplanır', () => {
    const iki = [i(1, 30, '4'), i(1, 10, '6'), i(1, 10, '2')];
    assert.deepEqual(l(iki, new Map([[1, 9]])), [[1, 10, 0], [1, 30, 3]]);
    assert.deepEqual(l(iki, new Map([[1, 3]])), [[1, 10, 5], [1, 30, 4]]);
  });

  test('yukarı yuvarlanmış verilen, dört haneli adımların hepsini kapatır; artık kalmaz', () => {
    const uc = [i(1, 10, '0.3335'), i(1, 20, '0.3335'), i(1, 30, '0.3335')];
    assert.deepEqual(l(uc, new Map([[1, 1.001]])).map((x) => x[2]), [0, 0, 0]);
    assert.deepEqual(l([i(1, 10, '0.1'), i(1, 20, '0.2')], new Map([[1, 0.3]])).map((x) => x[2]), [0, 0]);
  });
});
