import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CORE_FAZLA, farkSecimi, GECMIS_OKUNUYOR, SAYIM_ESKI, sayimFarki } from './devreye-alma-kurallar.ts';

describe('devreye alma: sayım farkı (4760)', () => {
  const g = { smartes: 130, core: 100, bekleyen: 12, gecmisBitti: true, gecmisHata: null, sayimGuncel: true };
  test('fark SmartES eksi CORE eksi bekleyendir', () => {
    assert.deepEqual(sayimFarki(g), { fark: 18, engel: null });
    assert.deepEqual(sayimFarki({ ...g, smartes: null }), { fark: null, engel: null }, 'SmartES satırı olmayan adım');
  });
  test('yazılamayan farkın nedeni; geçmiş okuması hatası kendi metniyle, eski okuma eksi farktan önce söylenir', () => {
    assert.deepEqual(sayimFarki({ ...g, gecmisBitti: false }), { fark: 18, engel: GECMIS_OKUNUYOR });
    assert.deepEqual(sayimFarki({ ...g, gecmisBitti: false, gecmisHata: 'ORN hata' }), { fark: 18, engel: 'ORN hata' });
    assert.deepEqual(sayimFarki({ ...g, sayimGuncel: false }), { fark: 18, engel: SAYIM_ESKI });
    assert.deepEqual(sayimFarki({ ...g, smartes: 90 }), { fark: -22, engel: CORE_FAZLA });
    assert.deepEqual(sayimFarki({ ...g, smartes: 112, gecmisBitti: false }), { fark: 0, engel: null }, 'farkı olmayan adım engelli görünmez');
  });
  test('seçim metni: boş hiçbiri, tekrarlanan adım geçersiz', () => {
    assert.deepEqual(farkSecimi(''), new Map());
    assert.deepEqual(farkSecimi('7:10,8:3'), new Map([[7, 10], [8, 3]]));
    assert.equal(farkSecimi('7:10,7:3'), null);
  });
});
