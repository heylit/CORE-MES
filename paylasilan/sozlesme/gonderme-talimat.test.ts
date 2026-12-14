import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gondermeDurumu } from './gonderme-kurallari.ts';

// 4472: "Operasyon adımı" CORE iş emri paketinde emrin talimat maddesiyle (tmi.talimat, sunucu yazar) ya da paket adımıyla karşılanır.
const paket = (e: Record<string, unknown>): Record<string, unknown> => ({ no: 'ORN-IE-1', part: 'ORN parça', rev: 'A', op: '10', target: 5, steps: [], ...e });
const adim = (e: Record<string, unknown>) => gondermeDurumu(paket(e))['gonderme-adim'];

describe('4472 gönderme: operasyon adımı talimattan da gelir', () => {
  test('iş emri paketinde talimat maddesi adım yerine geçer; parça paketinde de', () => {
    assert.equal(adim({ id: 'tmi-ie-7', tmi: { isEmriId: 7, talimat: 3 } }), true);
    assert.equal(adim({ id: 'tmi-ie-7-p2', tmi: { isEmriId: 7, talimat: 1 } }), true);
  });
  test('talimatı ve paket adımı olmayan iş emri paketi eksik; paket adımı tek başına yeter', () => {
    assert.equal(adim({ id: 'tmi-ie-7', tmi: { isEmriId: 7 } }), false);
    assert.equal(adim({ id: 'tmi-ie-7', tmi: { isEmriId: 7, talimat: 0 } }), false);
    assert.equal(adim({ id: 'tmi-ie-7', tmi: { isEmriId: 7 }, steps: [{ t: 'ORN adım' }] }), true);
  });
  test('yerel ve emir düzeyi pakette talimat alanı sayılmaz (istemci yazabilir); yalnız paket adımı', () => {
    for (const id of ['ORN-1', 'tmi-ue-7', 'tmi-ie-07', 'xtmi-ie-7']) {
      assert.equal(adim({ id, tmi: { isEmriId: 7, talimat: 3 } }), false, id);
      assert.equal(adim({ id, tmi: { talimat: 3 }, steps: [{ t: 'ORN adım' }] }), true, id);
    }
  });
  test('sayı olmayan talimat değeri sayılmaz', () => {
    for (const talimat of ['3', true, null, Number.NaN]) assert.equal(adim({ id: 'tmi-ie-7', tmi: { talimat } }), false, String(talimat));
  });
});
