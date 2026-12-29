import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import { ayriIlerleyenOrtami, BEKLER, bOnde } from './ayri-ilerleyen-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// Öteki dal ana işte bütün parça için yapılır; orada ayrılan 9 parçanın ek operasyonları da öyledir.
describe('5532: ayrı ilerleyen parti varken öteki dalın bütün parçası hatalı', { timeout: 280_000 }, () => {
  const t = ayriIlerleyenOrtami(hataliElleOrtami('stok_ayri_ilerleyen_oteki_dal'));
  for (const [ad, rota] of [['birleşme dalsız', bOnde(null)], ['birleşme A dalında', bOnde('A')], ['birleşme B dalında', bOnde('B')], ['malzemenin dalı adsız', bOnde(null, null)]] as const) {
    for (const karar of ['rework', 'kabul'] as const) test(`B dalından bölünür, ${ad}, öteki dalda 9 parçanın hepsi hatalı, ${karar}: ek operasyon 9 yapılır, parti bekler`, async () => {
      const { k, kol } = await t.partili(rota, 12, 30);
      await t.makineVer(k.id);
      const isEmri = (await t.adimlari(k.id)).find((a) => a.op === 15)!.id;
      await t.tx((db) => emirBaslat(db, t.kim('operator'), k.id, undefined, undefined, isEmri));
      const h = await t.hatali(k.id, 9);
      await t.karar(h, karar);
      await t.plan(kol);
      await t.makineVer(k.id, true);
      assert.deepEqual([...new Set(await t.ekleri(k.id))], [9]);
      await t.say(kol, 4, 12);
      await assert.rejects(t.say(kol, 4, 30), BEKLER);
      await t.hepsi(k.id);
      await t.hepsi(kol);
      await t.temiz(k);
    });
  }
});
