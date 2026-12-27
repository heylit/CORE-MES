import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KARARLAR, ROTALAR, katilanPartiOrtami } from './katilan-parti-ortak.test.ts';

describe('5206 katılan partinin hatalısı, kararın kanalı, arşiv ve aynı anda sayım (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const { t, ADET, katilan, ayrilan, anaAdimlar, temiz, kararVer } = katilanPartiOrtami('stok_katilan_kanal');

  for (const k of KARARLAR) test(`terminalde ve elle verilen malzemeyle: ${k}`, async () => {
    t.kanalSec('terminal');
    try {
      for (const elle of [undefined, '10', '30']) {
        const { x, h } = await katilan('öncüllü', 3, [1], elle);
        await kararVer(h[0]!, k, 1);
        await anaAdimlar(x, 'öncüllü', 3);
        await t.say(x.id, ADET - (k === 'hurda' ? 1 : 0));
        await temiz(x);
      }
    } finally { t.kanalSec('ret'); }
  });
  // Arşive alınan parti işe katılmamıştır; durumu katılanınkiyle aynıdır, sonuç bugünkü gibi kalır.
  for (const k of ['kabul', 'hurda'] as const) test(`parti hatalısı beklerken arşive alınır, sonra ${k}: ana işin adından yalnız o parça çıkar`, async () => {
    const x = await t.kur({ adet: ADET, stok: '30', adimlar: [...ROTALAR.öncüllü] });
    await t.say(x.id, ADET, 0, 10);
    const p = await t.kolAyir(x.id, 2, 3, 50);
    const [h] = await t.hataliylaBitir(p, 2, 1);
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(p)}/arsive-al`, { surum: await t.surum(p), onay: true });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await ayrilan(x), [{ e: x.id, m: 25 }]);
    await assert.rejects(t.karar(h!, 'rework'), /Arşivdeki emirde rework/u);
    await t.karar(h!, k);
    assert.deepEqual((await ayrilan(x)).filter((r) => r.e === x.id), [{ e: x.id, m: 20 }]);
    assert.ok(Object.values(await t.stok(x.ham)).every((m) => m >= 0), JSON.stringify(await t.stok(x.ham)));
    t.uyarilar.splice(0);
  });
  test('karar ile ana işin sayımı aynı anda: kilitlenmez, parça bir kez düşer', async () => {
    for (let i = 0; i < 4; i += 1) for (const k of ['kabul', 'hurda'] as const) {
      const { x, h } = await katilan('öncüllü', 3, [1]);
      await t.basla(x.id, 20);
      const s = await Promise.allSettled([t.karar(h[0]!, k), t.sayimYaz(x.id, 1)]);
      for (const r of s) if (r.status === 'rejected') throw r.reason;
      await t.sayimYaz(x.id, 1);
      await t.bitir(x.id);
      await t.say(x.id, 3, 0, 25);
      await t.say(x.id, ADET - (k === 'hurda' ? 1 : 0));
      await temiz(x);
    }
  });
});
