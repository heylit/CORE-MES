import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { adayMakineleriAlaniniEkle, ayniIstasyonAdayKodlari, calisilanMakineKodlari, calisilanMakinelerAlaniniEkle } from './kurallar.ts';

// 4549 D3: iş emrinin aynı istasyondaki aday makineleri pakette `tmi.adayMakineleri`dir; terminal (emirdeSeciliMakineler) bununla süzer.
describe('arkon aday makineleri alanı (4549 D3, saf)', () => {
  test('aday varsa tmi alanı eklenir, öteki tmi alanları korunur; aday yoksa gövde aynı kalır', () => {
    const govde = { id: 'tmi-1', mc: 'ORN-M1', tmi: { isEmriId: 1, kuyruk: { sira: 2 } } };
    assert.deepEqual(adayMakineleriAlaniniEkle(govde, ['ORN-M2', 'ORN-M3']), { ...govde, tmi: { isEmriId: 1, kuyruk: { sira: 2 }, adayMakineleri: ['ORN-M2', 'ORN-M3'] } });
    assert.equal(adayMakineleriAlaniniEkle(govde, []), govde);
    assert.deepEqual(adayMakineleriAlaniniEkle({ id: 'x' }, ['ORN-M2']), { id: 'x', tmi: { adayMakineleri: ['ORN-M2'] } });
  });

  test('pakete yalnız işin istasyonundaki, birincil olmayan, bilinen makineler girer', () => {
    const makineler = new Map([[1, { istasyonId: 10, kod: 'ORN-M1' }], [2, { istasyonId: 10, kod: 'ORN-M2' }], [3, { istasyonId: 20, kod: 'ORN-UZAK' }]]);
    assert.deepEqual(ayniIstasyonAdayKodlari([2, 3, 9], makineler, 10, 'ORN-M1'), ['ORN-M2']);
    assert.deepEqual(ayniIstasyonAdayKodlari([1, 2], makineler, 10, 'ORN-M1'), ['ORN-M2']);
    assert.deepEqual(ayniIstasyonAdayKodlari([2], makineler, null, 'ORN-M1'), []);
  });

  test('4693: çalışılan makineler alanı; saha ataması ya da plana dönüş yalnız açık çalışmayı bırakır, bilinmeyen makine düşer', () => {
    const makineler = new Map([[1, { kod: 'ORN-M1' }], [2, { kod: 'ORN-M2' }]]);
    const kapali = [{ makineId: 1, acik: false }, { makineId: 2, acik: false }, { makineId: 9, acik: false }];
    assert.deepEqual(calisilanMakineKodlari(kapali, makineler, false), ['ORN-M1', 'ORN-M2']);
    assert.deepEqual(calisilanMakineKodlari(kapali, makineler, true), []);
    assert.deepEqual(calisilanMakineKodlari([{ makineId: 2, acik: true }], makineler, true), ['ORN-M2']);
    const govde = { id: 'tmi-1', mc: 'ORN-M1', tmi: { isEmriId: 1 } };
    assert.deepEqual(calisilanMakinelerAlaniniEkle(govde, ['ORN-M2']), { ...govde, tmi: { isEmriId: 1, calisilanMakineler: ['ORN-M2'] } });
    assert.equal(calisilanMakinelerAlaniniEkle(govde, []), govde);
  });
});
