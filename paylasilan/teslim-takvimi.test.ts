import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TAKVIM_TERMINI_TAKVIMDEN, TAKVIM_TOPLAMI_TUTMUYOR, siparistenOnceSatirlar, takvimReddi, takvimTermini, takvimToplamiTutar } from './teslim-takvimi.ts';

// 4323 D1: teslim takvimi kuralları (sunucu ve form ortak).
const T = [{ adet: '30', termin: '2027-01-20' }, { adet: '60', termin: '2027-01-10' }];

describe('teslim takvimi (4323)', () => {
  test('kalem termini en geç takvim günüdür (sıra önemsiz); boş takvimde null', () => {
    assert.equal(takvimTermini(T), '2027-01-20');
    assert.equal(takvimTermini([]), null);
  });

  test('toplam: kalem miktarına eşit; ondalıkta kayan nokta yok', () => {
    assert.equal(takvimToplamiTutar('90', T), true);
    assert.equal(takvimToplamiTutar('91', T), false);
    assert.equal(takvimToplamiTutar('0.3', [{ adet: '0.1', termin: '2027-01-01' }, { adet: '0.2', termin: '2027-01-02' }]), true);
  });

  test('takvimReddi: boş takvim serbest; toplam tutmazsa ret; kalem termini yalnız boş ya da en geç gün', () => {
    assert.equal(takvimReddi('5', [], '2027-03-01'), null);
    assert.equal(takvimReddi('91', T, null), TAKVIM_TOPLAMI_TUTMUYOR);
    assert.equal(takvimReddi('90', T, null), null);
    assert.equal(takvimReddi('90', T, '2027-01-20'), null);
    assert.equal(takvimReddi('90', T, '2027-01-10'), TAKVIM_TERMINI_TAKVIMDEN);
  });

  test('sipariş tarihinden önceki satırlar uyarılır (aynı gün uyarılmaz)', () => {
    assert.deepEqual(siparistenOnceSatirlar('2027-01-10', T), []);
    assert.deepEqual(siparistenOnceSatirlar('2027-01-11', T), [1]);
  });
});
