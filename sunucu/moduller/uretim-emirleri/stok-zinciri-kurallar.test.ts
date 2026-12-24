import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mirasOnculleri, stokZinciri, type ZincirAdimSatiri } from './stok-zinciri-kurallar.ts';

// 5019: bölünen işin zinciri üst işte yapılmış dallarla tamamlanır. Üst iş 1 (OP 10 dal A, OP 20 dal B, OP 30 birleşme), bölünen iş 2.
const satir = (x: Partial<ZincirAdimSatiri> & Pick<ZincirAdimSatiri, 'emirId' | 'id' | 'sira' | 'opNo'>): ZincirAdimSatiri => ({
  kokEmirId: 2, derinlik: x.emirId === 2 ? 0 : 1, bolunmeSira: x.emirId === 2 ? null : 3, birlesmeOpNo: null, kardes: false,
  operasyonTipiId: 7, dal: null, adetCarpani: null, kontrolDisi: false, hatali: false, kabul: false, onculler: [], girdiler: [], ...x,
});
const UST = [satir({ emirId: 1, id: 11, sira: 1, opNo: 10, dal: 'A' }), satir({ emirId: 1, id: 12, sira: 2, opNo: 20, dal: 'B' }), satir({ emirId: 1, id: 13, sira: 3, opNo: 30, onculler: [11, 12] })];
const oncul = (satirlar: ZincirAdimSatiri[], op: number) => stokZinciri(satirlar).find((x) => x.opNo === op)?.onculOpNolari;

describe('stok zinciri', () => {
  test('bölünen işin birleşme adımı, üst işte yapılmış iki dalı öncül alır', () => {
    const z = [...UST, satir({ emirId: 2, id: 23, sira: 3, opNo: 30 })];
    assert.deepEqual(oncul(z, 30), [10, 20]);
    assert.deepEqual(mirasOnculleri(z, 23), [{ isEmriId: 11, uretimEmriId: 1 }, { isEmriId: 12, uretimEmriId: 1 }]);
    assert.deepEqual(stokZinciri(z).filter((x) => x.miras !== undefined).map((x) => x.opNo), [10, 20]);
  });
  test('H3: bölmeden sonra rotası değişen adım (op numarası ya da işlemi farklı) üst işteki adıma bağlanmaz', () => {
    for (const fark of [{ opNo: 35 }, { operasyonTipiId: 8 }]) {
      const z = [...UST, satir({ emirId: 2, id: 23, sira: 3, opNo: 30, ...fark })];
      assert.deepEqual(oncul(z, fark.opNo ?? 30), []);
      assert.deepEqual(mirasOnculleri(z, 23), []);
    }
  });
  test('H3: üst işte aynı numaralı adım kalmamışsa zincir bölünen işinkidir', () => {
    const z = [...UST.slice(0, 2), satir({ emirId: 2, id: 23, sira: 3, opNo: 30 })];
    assert.deepEqual(oncul(z, 30), []);
  });
  test('K12: dalın sonundaki dış kontrol üst işte kaldıysa parça ondan önceki adımın hâlindedir', () => {
    const ust = [UST[0]!, satir({ emirId: 1, id: 14, sira: 2, opNo: 15, dal: 'A', kontrolDisi: true, onculler: [11] }), { ...UST[1]!, sira: 3 }, { ...UST[2]!, sira: 4, onculler: [12, 14] }]
      .map((x) => ({ ...x, bolunmeSira: 4 }));
    assert.deepEqual(oncul([...ust, satir({ emirId: 2, id: 23, sira: 4, opNo: 30 })], 30), [10, 20]);
  });
  test('doğrusal iş ve öncül satırı olmayan eski iş değişmez', () => {
    const eski = [satir({ emirId: 2, id: 21, sira: 1, opNo: 10, onculler: null }), satir({ emirId: 2, id: 22, sira: 2, opNo: 20, onculler: null })];
    assert.deepEqual(stokZinciri(eski).map((x) => [x.opNo, x.onculOpNolari, x.miras]), [[10, null, undefined], [20, null, undefined]]);
  });
});
