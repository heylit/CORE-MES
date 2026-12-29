import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ayriIlerleyenOrtami, DALLI } from './ayri-ilerleyen-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

describe('5532: hatalı parçanın kolu ayrı ilerler', { timeout: 280_000 }, () => {
  const t = ayriIlerleyenOrtami(hataliElleOrtami('stok_ayri_ilerleyen_hatali_kol'));
  for (const karar of ['kabul', 'sartli_kabul', 'rework', 'hurda'] as const) for (const once of [true, false]) {
    test(`hatalı parçanın kolu ayrı ilerler, karar ${once ? 'önce' : 'sonra'}, ${karar}: öteki dal 9 yapılır, ara parça kalmaz`, async () => {
      const k = await t.isAc(DALLI);
      await t.say(k.id, 9, 10);
      const [h] = await t.hataliylaBitir(k.id, 8, 1);
      if (once) await t.karar(h!, karar);
      // Kararı kabul olan parça hemen ana işe döner, hurdanın kolu kapanır: ayrı ilerleyecek kol kalmaz.
      if (!once || karar === 'rework') await t.plan(h!.kol);
      assert.equal((await t.hedefleri(k.id))[27], 9);
      if (!once) await t.karar(h!, karar);
      await t.say(k.id, 9, 27);
      if (karar !== 'hurda') await t.hepsi(h!.kol);
      await t.hepsi(k.id);
      const son = await t.stokta(k);
      assert.deepEqual(Object.keys(son).filter((x) => !x.startsWith('ürün') && !(karar === 'hurda' && x === 'ikinci OP27')), [], JSON.stringify(son));
      assert.equal(Object.entries(son).filter(([x]) => x.startsWith('ürün')).reduce((n, [, a]) => n + a, 0), karar === 'hurda' ? 8 : 9);
    });
  }
});
