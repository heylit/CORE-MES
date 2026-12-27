import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KARARLAR, ROTALAR, katilanPartiOrtami } from './katilan-parti-ortak.test.ts';

describe('5206 katılan partinin hatalısı, kararın zamanı (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const { t, ADET, katilan, ayrilan, anaAdimlar, temiz, kararVer } = katilanPartiOrtami('stok_katilan_karari');

  // Kabulle hurda ayrı kararlardır: ikisi de katılmadan sonra ya da biri katılmadan önce.
  for (const once of [false, true]) test(`iki hatalı, biri kabul biri hurda; ${once ? 'kabul katılmadan önce' : 'ikisi de katıldıktan sonra'}`, async () => {
    const x = await t.kur({ adet: ADET, stok: '30', adimlar: [...ROTALAR.öncüllü] });
    await t.say(x.id, ADET, 0, 10);
    const k = await t.kolAyir(x.id, 2, 3, 50);
    await t.say(k, 3);
    const [a, b] = await t.hataliylaBitir(k, 1, 1, 1);
    if (once) await kararVer(a!, 'kabul', 1);
    await t.kalaniSay(k, once ? 2 : 1);
    if (!once) await kararVer(a!, 'kabul', 1);
    await kararVer(b!, 'hurda', 1);
    await anaAdimlar(x, 'öncüllü', 3);
    await t.say(x.id, ADET - 1);
    await temiz(x);
  });
  for (const k of KARARLAR) {
    test(`karar ana işin son sayımından sonra: ${k}; önceki adımda parça kalmaz`, async () => {
      const { x, h } = await katilan('öncüllü', 3, [1]);
      await anaAdimlar(x, 'öncüllü', 3);
      await t.basla(x.id);
      await t.sayimYaz(x.id, ADET - 2);
      await kararVer(h[0]!, k, 1);
      if (k !== 'hurda') await t.sayimYaz(x.id, 1);
      await t.bitir(x.id);
      await temiz(x);
    });
    test(`ana iş kendi parçasını saymışken karar: ${k}; ana işin ve başka işin ayrılanı eksilmez`, async () => {
      const baska = await t.kur({ adet: 2, stok: '10', adimlar: [...ROTALAR.öncüllü] });
      await t.say(baska.id, 2, 0, 10);
      const { x, h } = await katilan('öncüllü', 3, [1]);
      const baskaOnce = await ayrilan(baska);
      await t.basla(x.id, 20);
      await t.sayimYaz(x.id, 1);
      const once = await ayrilan(x);
      const kendi = (l: { e: number; m: number }[]): number => l.filter((r) => r.e === x.id).reduce((a, r) => a + r.m, 0);
      await kararVer(h[0]!, k, 1);
      // Kabulde ve rework'te hatalının parçası (5 kg) ana işe eklenir, hurdada tükenir; ana işin kendi 25 kg'ı durur.
      assert.equal(kendi(once), 25);
      assert.equal(kendi(await ayrilan(x)), k === 'hurda' ? 25 : 30);
      assert.deepEqual(await ayrilan(baska), baskaOnce);
      await t.sayimYaz(x.id, 1);
      await t.bitir(x.id);
      await t.say(x.id, 3, 0, 25);
      await t.say(x.id, ADET - (k === 'hurda' ? 1 : 0));
      await temiz(x);
    });
    test(`terminalde ve elle verilen malzemeyle: ${k}`, async () => {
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
  }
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
