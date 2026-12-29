import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bolunenKararOrtami, KARARLAR } from './bolunen-karar-ortak.test.ts';
import { DALLI } from './gec-karar-ortak.test.ts';

describe('stok: bölünen işin partisinde karar, dallı rota ve kaliteye teslim, lot akışı açık (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = bolunenKararOrtami('stok_bolunen_karar_dalli', true);
  const { dagitilmis, kararVer, parcalar } = t;

  for (const k of KARARLAR) test(`dallı rota, birleşme operasyonundan önce dağıtılmış iş: ${k}`, async () => {
    const x = await t.isAc(DALLI, 'ret');
    for (const op of [10, 20, 25]) await t.say(x.id, op, 9);
    t.kanalSec('terminal');
    const [parti, oteki] = await t.dagit(x.id, [5, 4]);
    const [h] = await t.hataliylaBitir(parti!, 4, 1);
    await t.karar(h!, k);
    if (k === 'rework') await t.kalaniSay(h!.kol, 1);
    await t.kalaniSay(parti!, 5);
    await t.kalaniSay(oteki!, 4);
    const { 'ürün serbest': serbest = 0, 'ürün sartli': sartli = 0 } = await parcalar(x);
    assert.deepEqual([serbest, sartli], [k === 'kabul' || k === 'rework' ? 9 : 8, k === 'sartli_kabul' ? 1 : 0]);
  });

  for (const yer of ['yolda', 'karantinada'] as const) for (const k of ['kabul', 'sartli_kabul', 'hurda', 'red'] as const) test(`parça kaliteye teslim edilmiş, ${yer}: ${k} alır, istasyondakiyle aynı sonuç`, async () => {
    const vt = t.o().sahip;
    await vt.sorgu("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) SELECT 'EPI-KLT', 'Deneme kalite', min(id), 'kalite' FROM is_merkezi HAVING NOT EXISTS (SELECT 1 FROM istasyon WHERE kod = 'EPI-KLT')");
    await vt.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), 'EP-KRN', 'karantina' FROM stok_depo HAVING NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = 'EP-KRN')");
    const { x, h } = await dagitilmis(1);
    const g = await t.istek<{ teslimler: { id: number; surum: number; miktar: string }[] }>('operator', 'POST', `/stok/hatali-parcalar/${h[0]!.kayit}/kaliteye-teslim`, {});
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const [teslim] = g.govde.teslimler;
    if (yer === 'karantinada') {
      const a = await t.istek('yonetici', 'POST', `/stok/teslimler/${teslim!.id}/teslim-al`, { surum: teslim!.surum, alinan: teslim!.miktar });
      assert.equal(a.durum, 200, JSON.stringify(a.govde));
    }
    await kararVer(h[0]!, k);
    assert.deepEqual(await parcalar(x), {
      kabul: { 'OP10 serbest': 4, 'OP20 serbest': 5 },
      sartli_kabul: { 'OP10 serbest': 4, 'OP20 serbest': 4, 'OP20 sartli': 1 },
      hurda: { 'OP10 serbest': 4, 'OP20 serbest': 4 },
      red: { 'OP10 serbest': 4, 'OP10 red': 1, 'OP20 serbest': 4 },
    }[k]);
  });
});
