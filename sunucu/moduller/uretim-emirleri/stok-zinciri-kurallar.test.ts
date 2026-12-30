import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mirasOnculleri, stokZinciri, type ZincirAdimSatiri } from './stok-zinciri-kurallar.ts';

// 5019: bölünen işin zinciri üst işte yapılmış dallarla tamamlanır. Üst iş 1 (OP 10 dal A, OP 20 dal B, OP 30 birleşme), bölünen iş 2.
const satir = (x: Partial<ZincirAdimSatiri> & Pick<ZincirAdimSatiri, 'emirId' | 'id' | 'sira' | 'opNo'>): ZincirAdimSatiri => ({
  kokEmirId: 2, derinlik: x.emirId === 2 ? 0 : 1, bolunmeSira: x.emirId === 2 ? null : 3, birlesmeOpNo: null, kardes: false,
  operasyonTipiId: 7, dal: null, adetCarpani: null, kontrolDisi: false, hatali: false, kabul: false, onculler: [], girdiler: [], hataliAdimId: null, ...x,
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
  test('üst işin kendi hatalı parçasının adımları (öncülsüz kalite, rework, tekrar) kolun zincirine girmez', () => {
    const ust = [
      satir({ emirId: 1, id: 11, sira: 1, opNo: 10, dal: 'A' }), satir({ emirId: 1, id: 12, sira: 2, opNo: 20, dal: 'A', onculler: [11] }),
      satir({ emirId: 1, id: 13, sira: 3, opNo: 21, dal: 'A', hatali: true, hataliAdimId: 12 }), satir({ emirId: 1, id: 14, sira: 4, opNo: 22, dal: 'A', hatali: true, onculler: [13] }),
      satir({ emirId: 1, id: 15, sira: 5, opNo: 23, dal: 'A', hataliAdimId: 12, onculler: [14] }), satir({ emirId: 1, id: 16, sira: 6, opNo: 30, dal: 'A', onculler: [15] }),
      satir({ emirId: 1, id: 17, sira: 7, opNo: 40, dal: 'B' }), satir({ emirId: 1, id: 18, sira: 8, opNo: 60, onculler: [16, 17] }),
    ].map((x) => ({ ...x, bolunmeSira: 1, birlesmeOpNo: 60 }));
    const kol = [satir({ emirId: 2, id: 21, sira: 1, opNo: 10, dal: 'A' }), satir({ emirId: 2, id: 22, sira: 2, opNo: 20, dal: 'A', onculler: [21] }), satir({ emirId: 2, id: 23, sira: 3, opNo: 30, dal: 'A', onculler: [22] })];
    assert.deepEqual(oncul([...ust, ...kol], 30), [20]);
    assert.deepEqual(mirasOnculleri([...ust, ...kol], 23), []);
  });
  test('doğrusal iş ve öncül satırı olmayan eski iş değişmez', () => {
    const eski = [satir({ emirId: 2, id: 21, sira: 1, opNo: 10, onculler: null }), satir({ emirId: 2, id: 22, sira: 2, opNo: 20, onculler: null })];
    assert.deepEqual(stokZinciri(eski).map((x) => [x.opNo, x.onculOpNolari, x.miras]), [[10, null, undefined], [20, null, undefined]]);
  });
  // 5066: kol açılmadan ayrılan parça. Kalite adımı bağımsızdır (öncülü yok), rework onu, tekrar rework'ü bekler; birleşme sonuncuyu.
  const kolsuz = (sira: number, id: number, op: number, x: Partial<ZincirAdimSatiri>) => satir({ emirId: 2, id, sira, opNo: op, dal: 'A', ...x });
  const ONCE = [kolsuz(1, 11, 10, {}), kolsuz(2, 12, 20, { onculler: [11] }), kolsuz(3, 13, 21, { hatali: true, hataliAdimId: 12 })];
  const SON = (sira: number, o: number) => [satir({ emirId: 2, id: 30, sira, opNo: 40, dal: 'B' }), satir({ emirId: 2, id: 31, sira: sira + 1, opNo: 60, onculler: [o, 30] })];
  test('5066: kabul edilen parça birleşmeye hatalı adımdan gelir', () => {
    assert.deepEqual(oncul([...ONCE, ...SON(4, 13)], 60), [20, 40]);
  });
  test('5066: tekrar adımı hatalı adımın yerine geçer, onun öncülünden gelir; tekrarın tekrarı da', () => {
    const tekrar = [...ONCE, kolsuz(4, 14, 22, { hatali: true, onculler: [13] }), kolsuz(5, 15, 23, { hataliAdimId: 12, onculler: [14] })];
    assert.deepEqual([oncul([...tekrar, ...SON(6, 15)], 23), oncul([...tekrar, ...SON(6, 15)], 60)], [[10], [23, 40]]);
    assert.deepEqual([stokZinciri(tekrar).map((x) => x.opNo), stokZinciri(tekrar, 12).map((x) => x.opNo)], [[10, 21, 22, 23], [10, 20, 21, 22, 23]]);
    const yine = [...tekrar, kolsuz(6, 16, 24, { hatali: true, hataliAdimId: 15 }), kolsuz(7, 17, 25, { hatali: true, onculler: [16] }), kolsuz(8, 18, 26, { hataliAdimId: 15, onculler: [17] })];
    assert.deepEqual([oncul([...yine, ...SON(9, 18)], 26), oncul([...yine, ...SON(9, 18)], 60)], [[10], [26, 40]]);
  });
  test('5601: tekrar adımı partiye kopyalanmışsa sonraki adım yalnız ona bağlıdır; yerine geçtiği hatalı adım ikinci öncül olmaz', () => {
    const ust = [
      satir({ emirId: 1, id: 11, sira: 1, opNo: 10, dal: 'A' }), satir({ emirId: 1, id: 12, sira: 2, opNo: 30, dal: 'A', hatali: true, hataliAdimId: 11 }),
      satir({ emirId: 1, id: 13, sira: 3, opNo: 31, dal: 'A', hatali: true, onculler: [12] }), satir({ emirId: 1, id: 14, sira: 4, opNo: 32, dal: 'A', hataliAdimId: 11, onculler: [13] }),
      satir({ emirId: 1, id: 15, sira: 5, opNo: 50, dal: 'A', onculler: [14] }),
    ];
    const parti = (n: number): ZincirAdimSatiri[] => [
      satir({ emirId: 2, id: 21, sira: 1, opNo: 31, dal: 'A', hatali: true, asilId: 13 }), satir({ emirId: 2, id: 22, sira: 2, opNo: 32, dal: 'A', hataliAdimId: 11, asilId: 14, onculler: [21] }),
      satir({ emirId: 2, id: 23, sira: 3, opNo: 50, dal: 'A', onculler: [22] }),
    ].slice(n);
    // Dağıtma rework'ten önce ve sonra (rework adımı üst işte kalır).
    for (const [n, bolunmeSira] of [[0, 3], [1, 4]] as const) assert.deepEqual(oncul([...ust.map((x) => ({ ...x, bolunmeSira })), ...parti(n)], 50), [32]);
    // Parti yeniden dağıtılır: kural her katta geçerlidir.
    for (const [n, bolunmeSira] of [[0, 3], [1, 4]] as const) {
      const alt = parti(n).map((x) => ({ ...x, emirId: 3, id: x.id + 10, onculler: x.onculler!.map((o) => o + 10) }));
      const orta = parti(n).map((x) => ({ ...x, derinlik: 1, bolunmeSira: 1 + n }));
      assert.deepEqual(oncul([...ust.map((x) => ({ ...x, derinlik: 2, bolunmeSira })), ...orta, ...alt], 50), [32]);
    }
  });
});
