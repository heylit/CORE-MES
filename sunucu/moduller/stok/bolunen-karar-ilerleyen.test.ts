import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bolunenKararOrtami, KARARLAR } from './bolunen-karar-ortak.test.ts';

describe('stok: bölünen işin partisinde partiler ilerledikten sonra karar, lot akışı açık (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = bolunenKararOrtami('stok_bolunen_karar_iler', true);
  const { dagitilmis, parcalar } = t;

  for (const k of KARARLAR) test(`partilerin ikisi de ilerledikten sonra ${k}: karar kabul edilir, ürün parçadan çok olmaz`, async () => {
    const { x, parti, oteki, h } = await dagitilmis(1);
    t.kanalSec('terminal');
    await t.kalaniSay(parti, 4);
    await t.kalaniSay(oteki, 4);
    await t.karar(h[0]!, k);
    if (k !== 'hurda') await t.kalaniSay(h[0]!.kol, 1);
    const { 'ürün serbest': serbest = 0, 'ürün sartli': sartli = 0, ...artik } = await parcalar(x);
    assert.deepEqual([serbest, sartli, artik], [k === 'kabul' || k === 'rework' ? 9 : 8, k === 'sartli_kabul' ? 1 : 0, {}]);
  });
});
