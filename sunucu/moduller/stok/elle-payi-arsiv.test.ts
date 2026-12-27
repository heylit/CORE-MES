import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5337: sayımı başlamış parti arşive alınınca elle verilen payının yalnız kullanılmayanı ana işe döner; sayımda harcanan partide kalır.
describe('5337 elle verilen malzemenin payı: sayılmış parti arşive alınınca (gerçek PostgreSQL)', { timeout: 120_000 }, () => {
  const { istek, surum, kur, verildi, dagit, basla, sayimYaz, pay } = ellePayiOrtami('stok_elle_payi_arsiv');

  test('hepsi elle verilmiş işte beş parçanın ikisi sayılır, parti arşive alınır: iki parçanın malzemesi partide kalır', async () => {
    const k = await kur();
    await verildi(k, '45');
    const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
    assert.deepEqual([await pay(a, k.ham), await pay(b, k.ham)], [25, 20]);
    await basla(a);
    await sayimYaz(a, 1);
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${String(a)}/arsive-al`, { surum: await surum(a), onay: true });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await pay(a, k.ham), await pay(b, k.ham)], [10, 20]);
  });
});
