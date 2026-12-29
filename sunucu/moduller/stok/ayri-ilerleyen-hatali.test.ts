import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ayriIlerleyenOrtami, DALLI, ONCULLU } from './ayri-ilerleyen-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// Araya giren kalite ve rework operasyonu, kendi dalında önündeki rota operasyonu kiminse onundur: parti onu beklemez, hedefi partinin adediyle
// büyümez; öteki daldaysa 9 parçanın hepsi için yapılır.
describe('5532: ayrı ilerleyen parti varken hatalı parça', { timeout: 280_000 }, () => {
  const t = ayriIlerleyenOrtami(hataliElleOrtami('stok_ayri_ilerleyen_hatali'));
  const { ekleri, partili } = t;
  for (const [ad, rota, katil] of [['dallı', DALLI, 25], ['öncüllü', ONCULLU, 40]] as const) for (const karar of ['rework', 'kabul'] as const) for (const kolOnce of [true, false]) {
    test(`${ad} rota, ana işin 5 parçasının hepsi hatalı, ${karar}, ${kolOnce ? 'parti' : 'ana iş'} önce: araya giren operasyonun hedefi 5`, async () => {
      const { k, kol } = await partili(rota, 20, katil);
      await t.plan(kol);
      if (rota === DALLI) await t.say(k.id, 9, 27);
      const h = await t.hataliylaKolsuz(k.id, 5);
      await t.karar(h, karar);
      assert.deepEqual([...new Set(await ekleri(k.id))], [5]);
      for (const e of kolOnce ? [kol, k.id] : [k.id, kol]) await t.hepsi(e);
      await t.temiz(k);
    });
  }
});
