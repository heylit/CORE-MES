import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bagsizSatirlar, miktarOnaylandi, olagandisiMiktarlar } from './olagandisi-miktar-kurallar.ts';

const satir = (miktar: string, malzemeId = 1) => ({ malzemeId, miktar });
const olcu = (...l: [number, string][]) => new Map(l);

describe('siparişsiz kabulde olağan dışı miktar (4927)', () => {
  test('en büyük kabulün 10 katını aşan sorulur; tam 10 kat ve ilk kabul sorulmaz', () => {
    assert.deepEqual(olagandisiMiktarlar([satir('500')], olcu([1, '50'])), []);
    assert.deepEqual(olagandisiMiktarlar([satir('500.001')], olcu([1, '50'])), [{ malzemeId: 1, miktar: '500.001', enBuyuk: '50' }]);
    assert.deepEqual(olagandisiMiktarlar([satir('1000000')], olcu()), []);
  });
  test('satır satır bakılır: 100 er 6 satır sorulmaz, 40 ve 1.000.000 da büyük satır sorulur; malzemeler ayrı', () => {
    assert.deepEqual(olagandisiMiktarlar(Array.from({ length: 6 }, () => satir('100')), olcu([1, '50'])), []);
    assert.deepEqual(olagandisiMiktarlar([satir('40'), satir('1000000'), satir('7', 2), satir('90', 3)], olcu([1, '50'], [2, '1'], [3, '8'])),
      [{ malzemeId: 1, miktar: '1000000', enBuyuk: '50' }, { malzemeId: 3, miktar: '90', enBuyuk: '8' }]);
  });
  test('düzeltmede önceki belgede yazılı miktar yeniden sorulmaz, büyüyen sorulur', () => {
    assert.deepEqual(olagandisiMiktarlar([satir('900')], olcu([1, '50']), [satir('900')]), []);
    assert.equal(olagandisiMiktarlar([satir('901')], olcu([1, '50']), [satir('900')]).length, 1);
    assert.equal(olagandisiMiktarlar([satir('900')], olcu([1, '50']), [satir('900', 2)]).length, 1);
  });
  test('siparişe, fason çıkışına, fason işine ya da sevk kalemine bağlı satır ölçülmez', () => {
    const bagsiz: { malzemeId: number; siparisSatirId?: number; fason?: object; fasonIsi?: object; sevkKalemiId?: number } = { malzemeId: 1 };
    assert.deepEqual(bagsizSatirlar([{ ...bagsiz, siparisSatirId: 3 }, { ...bagsiz, fason: {} }, bagsiz, { ...bagsiz, fasonIsi: {} }, { ...bagsiz, sevkKalemiId: 4 }]), [bagsiz]);
  });
  test('sevkine bağlı iade ölçülmez (sınırı sevkin kalanıdır), sevki bulunamayan iade ölçülür', () => {
    const sevksiz = { malzemeId: 1, iade: { sevkHareketId: null } };
    assert.deepEqual(bagsizSatirlar([{ malzemeId: 1, iade: { sevkHareketId: 7 } }, sevksiz]), [sevksiz]);
  });
  test('onay görülen miktara kadardır ve her malzeme için ayrıdır', () => {
    const s = [{ malzemeId: 1, miktar: '900.000', enBuyuk: '50' }, { malzemeId: 2, miktar: '20.000', enBuyuk: '1' }];
    const [bir, iki] = [{ malzemeId: 1, miktar: '900.000' }, { malzemeId: 2, miktar: '20.000' }];
    assert.equal(miktarOnaylandi(s, [bir, iki]), true);
    assert.equal(miktarOnaylandi(s, [bir]), false);
    assert.equal(miktarOnaylandi(s, [{ ...bir, miktar: '899.999' }, iki]), false);
    assert.equal(miktarOnaylandi([], []), true);
  });
});
