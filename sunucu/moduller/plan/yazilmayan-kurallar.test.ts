import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { yazilmayanSatirlari, type YazilmayanAdim } from './yazilmayan-kurallar.ts';

// 5525: yazılmayan işler köklerine toplanır; her iş tam bir kez geçer.
const adimlar = (l: [id: number, emirId: number, opNo: number, ...bekledikleri: number[]][]): Map<number, YazilmayanAdim> =>
  new Map(l.map(([id, emirId, opNo, ...bekledikleri]) => [id, { id, emirId, opNo, bekledikleri }]));

describe('yazılmayan işlerin kökü (5525)', () => {
  test('zincir tek satırdır; ortadaki kendi nedeni olan adım yeni köktür (K18, K24)', () => {
    const a = adimlar([[1, 9, 5], [2, 9, 10, 1], [3, 9, 20], [4, 9, 30, 3]]);
    assert.deepEqual(yazilmayanSatirlari(a, [1, 2, 3, 4]), [{ emirId: 9, kok: 1, bekleyenOplar: [10] }, { emirId: 9, kok: 3, bekleyenOplar: [30] }]);
  });
  test('iki dalın ikisi de kökse ortak bekleyen ilk köktedir, iki kez yazılmaz (K20)', () => {
    const a = adimlar([[1, 9, 10], [2, 9, 20], [3, 9, 30, 1, 2]]);
    assert.deepEqual(yazilmayanSatirlari(a, [1, 2, 3]), [{ emirId: 9, kok: 1, bekleyenOplar: [30] }, { emirId: 9, kok: 2, bekleyenOplar: [] }]);
  });
  test('kök başka emirdeyse her bekleyen emrin kendi satırı vardır (K26); yazılmış öncül kök olmaz', () => {
    const a = adimlar([[1, 7, 10], [2, 8, 10, 1], [3, 8, 20, 2], [4, 9, 10, 99, 1]]);
    assert.deepEqual(yazilmayanSatirlari(a, [1, 2, 3, 4]), [{ emirId: 7, kok: 1, bekleyenOplar: [] }, { emirId: 8, kok: 1, bekleyenOplar: [10, 20] }, { emirId: 9, kok: 1, bekleyenOplar: [10] }]);
  });
  test('listesi istenmeyen kök (süren öncül) yalnız bekleyeni varsa satırdır ve kendisi bekleyen sayılmaz', () => {
    const a = adimlar([[1, 9, 10], [2, 9, 20, 1], [3, 6, 10]]);
    assert.deepEqual(yazilmayanSatirlari(a, [2]), [{ emirId: 9, kok: 1, bekleyenOplar: [20] }]);
  });
  test('60 adımlık zincir ve döngü biter; döngüdeki adımlar kendi satırında, onları bekleyen döngüye girdiği adımda (K27)', () => {
    const uzun = adimlar(Array.from({ length: 60 }, (_, n) => (n === 0 ? [1, 9, 10] : [n + 1, 9, (n + 1) * 10, n])));
    const s = yazilmayanSatirlari(uzun, [...uzun.keys()].reverse());
    assert.deepEqual([s.length, s[0]!.kok, s[0]!.bekleyenOplar.length], [1, 1, 59]);
    const dongu = adimlar([[1, 9, 10, 2], [2, 9, 20, 1], [3, 9, 30, 2]]);
    assert.deepEqual(yazilmayanSatirlari(dongu, [3, 1, 2]), [{ emirId: 9, kok: 2, bekleyenOplar: [30] }, { emirId: 9, kok: 1, bekleyenOplar: [] }]);
  });
});
