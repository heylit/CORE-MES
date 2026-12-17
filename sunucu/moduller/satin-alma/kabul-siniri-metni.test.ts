import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kabulSiniriMetni } from './kurallar.ts';

// 4590: GKK formundaki kabul sınırı satırı; daraltma yoksa boş (ekran "kartın sınırı" yazar), yalnız aynı öteki alanları ezer.
test('kabul sınırı metni: varsayılan boş, yalnız aynı tek başına, daraltmalar sırayla', () => {
  assert.equal(kabulSiniriMetni(null), null);
  assert.equal(kabulSiniriMetni({ yalnizAyni: false, sartliKabul: false, kaliteler: null, durumlar: null, payMm: null }), null);
  assert.equal(kabulSiniriMetni({ yalnizAyni: true, sartliKabul: true, kaliteler: ['ORN-K1'], durumlar: null, payMm: 2 }), 'Yalnız aynı kart (muadil yok)');
  assert.equal(kabulSiniriMetni({ yalnizAyni: false, sartliKabul: true, kaliteler: ['ORN-K2', 'ORN-K1'], durumlar: ['QT'], payMm: 2.5 }),
    'kalite ORN-K1, ORN-K2 · durum QT · ölçü payı en çok +2,5 mm · şartlı muadil kabul');
});
