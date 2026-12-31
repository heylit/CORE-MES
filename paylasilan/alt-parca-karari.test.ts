import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kalemAltParcaKarari, type AltParcaDugumu } from './alt-parca-karari.ts';

// 5666: alt parça stoktan mı bu emirde mi; onay penceresi ile sunucu aynı kuralı kullanır.
const d = (dugum: string, malzemeNo: number, oran: number, ek: Partial<AltParcaDugumu> = {}): AltParcaDugumu =>
  ({ dugum, ustDugum: dugum.split('.').slice(0, -1).join('.'), katman: dugum.split('.').length - 1, malzemeNo, oran, engel: null, ...ek });

describe('kalemAltParcaKarari', () => {
  test('serbest stok gerekeni karşılıyorsa stoktan, bir eksikse tamamı bu emirde; kalan stok sonraki kaleme geçer', () => {
    const serbest = new Map([[1, 14], [2, 6]]);
    const k = kalemAltParcaKarari([d('0.1', 1, 1), d('0.2', 2, 1)], 7, serbest, new Map());
    assert.deepEqual(k.parcalar.map((x) => [x.malzemeNo, x.gereken, x.secim, x.eksik]), [[1, 7, 'stok', 0], [2, 7, 'uret', 0]]);
    assert.deepEqual([k.cokKatmanli, k.stoktanDugumler, [...serbest]], [true, ['0.1'], [[1, 7], [2, 6]]]);
  });
  test('hepsi stoktansa emir tek katmanlıdır', () => {
    assert.equal(kalemAltParcaKarari([d('0.1', 1, 2)], 7, new Map([[1, 14]]), new Map()).cokKatmanli, false);
  });
  test('kişinin seçimi önce gelir, yetmeyen adet eksik yazılır', () => {
    const k = kalemAltParcaKarari([d('0.1', 1, 1), d('0.2', 2, 1)], 7, new Map([[1, 7], [2, 3]]), new Map([[1, 'uret'], [2, 'stok']]));
    assert.deepEqual(k.parcalar.map((x) => [x.secim, x.eksik]), [['uret', 0], ['stok', 4]]);
  });
  test('stoktan alınan parçanın altı sorulmaz', () => {
    const l = [d('0.1', 1, 1), d('0.1.1', 2, 3)];
    assert.deepEqual(kalemAltParcaKarari(l, 5, new Map([[1, 5]]), new Map()).parcalar.map((x) => [x.malzemeNo, x.gereken]), [[1, 5], [2, 0]]);
    assert.deepEqual(kalemAltParcaKarari(l, 5, new Map(), new Map()).parcalar.map((x) => [x.malzemeNo, x.gereken]), [[1, 5], [2, 15]]);
  });
  test('emre giremeyen parça üretilecekse emir tek katmanlı kalır, stoktansa engel sayılmaz', () => {
    const l = [d('0.1', 1, 1), d('0.2', 2, 1, { dugum: null, ustDugum: '0', engel: 'rotası yürürlükte değil' })];
    const k = kalemAltParcaKarari(l, 5, new Map(), new Map());
    assert.deepEqual([k.cokKatmanli, k.engeller.map((x) => x.malzemeNo)], [false, [2]]);
    const s = kalemAltParcaKarari(l, 5, new Map([[2, 5]]), new Map());
    assert.deepEqual([s.cokKatmanli, s.engeller], [true, []]);
  });
  test('emir tek katmanlı kalınca üretilmeyecek parça ürünün kendi ihtiyacı kadar eksik yazar, altındaki parça beklenmez', () => {
    const serbest = new Map([[1, 5], [2, 4]]);
    const l = [d('0.1', 1, 1), d('0.1.1', 3, 2), d('0.2', 2, 1, { dugum: null, ustDugum: '0', engel: 'rotası yürürlükte değil' })];
    const k = kalemAltParcaKarari(l, 12, serbest, new Map());
    assert.deepEqual(k.parcalar.map((x) => [x.malzemeNo, x.uretilmez, x.eksik]), [[1, true, 7], [2, true, 8], [3, true, 0]]);
    assert.deepEqual([...serbest], [[1, -7], [2, -8]]);
  });
});
