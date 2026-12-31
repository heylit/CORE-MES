import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { takilanOrtami, YERLER } from './takilan-malzeme-ortak.test.ts';

describe('stok: hatalı parçaya takılan malzeme, kararlar (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = takilanOrtami('stok_takilan');
  const { halMi, kur, sayilan } = t;
  const BEKLER = { 'A karar_bekliyor': 2, 'B karar_bekliyor': 2 }, KIRMIZI = { 'A red': 2, 'B red': 2 };
  for (const y of YERLER) {
    test(`${y.rota.ad} iş: ret`, async () => {
      const x = await kur(y), h = await t.ayir(x);
      await halMi(x, { ...sayilan(y, 7), ...BEKLER });
      await t.bitir(x.id);
      await t.kararVer(h, 'red');
      await halMi(x, { ...sayilan(y, 7), ...KIRMIZI });
      await t.kalaniSay(x.id, 7);
      await halMi(x, { 'ürün serbest': 7, ...KIRMIZI });
      t.temiz();
    });
    for (const k of ['kabul', 'sartli_kabul', 'rework', 'hurda'] as const) test(`${y.rota.ad} iş: ${k}`, async () => {
      const x = await kur(y), b = await t.lotlar(x, x.ikinci), h = await t.ayir(x);
      assert.deepEqual(await t.lotlar(x, x.ikinci), b, 'takılanın lotunun numarası değişmez');
      await t.bitir(x.id);
      await t.kararVer(h, k);
      if (k === 'hurda') await halMi(x, sayilan(y, 7));
      if (k === 'rework') { await t.defterTutar(x); await t.kalaniSay(h.kol, 2); }
      await t.kalaniSay(x.id, k === 'hurda' ? 7 : 9);
      await halMi(x, k === 'sartli_kabul' ? { 'ürün serbest': 7, 'ürün sartli': 2 } : { 'ürün serbest': k === 'hurda' ? 7 : 9 });
      t.temiz();
    });
    test(`${y.rota.ad} iş: hatalı kaydı iptal edilir, ikisi kendi partisine döner`, async () => {
      const x = await kur(y), once = [await t.satirlar(x.ham), await t.satirlar(x.ikinci)], h = await t.ayir(x);
      const c = await t.istek('operator', 'POST', `/uretim-emirleri/${x.id}/hatali-kayitlari/${h.kayit}/iptal`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const lotsuz = (l: Awaited<ReturnType<typeof t.satirlar>>) => l.map(({ parti, kalite, m }) => ({ parti, kalite, m }));
      assert.deepEqual(lotsuz(await t.satirlar(x.ikinci)), lotsuz(once[1]!));
      assert.deepEqual((await t.satirlar(x.ham)).reduce((n, r) => n + r.m, 0), once[0]!.reduce((n, r) => n + r.m, 0));
      await t.sayimYaz(x.id, 2);
      await t.bitir(x.id);
      await t.kalaniSay(x.id, 9);
      await halMi(x, { 'ürün serbest': 9 });
    });
    test(`${y.rota.ad} iş: üç parçaya ayrı ayrı karar, her birinde takılan bir`, async () => {
      const x = await kur(y, 6), h = await t.ayir(x, 3);
      await t.bitir(x.id);
      const { kalan } = await t.kararVer(h, 'red', { adet: 1, beklenenAdet: 3 });
      await halMi(x, { ...sayilan(y, 6), 'A red': 1, 'B red': 1, 'A karar_bekliyor': 2, 'B karar_bekliyor': 2 });
      const iki = await t.kararVer({ ...h, kayit: kalan!.kayitId }, 'kabul', { adet: 1, beklenenAdet: 2 });
      const ara = await t.hal(x);
      assert.deepEqual([ara['A karar_bekliyor'], ara['B karar_bekliyor'], ara['B red']], [1, 1, 1], JSON.stringify(ara));
      await t.kararVer({ ...h, kayit: iki.kalan!.kayitId }, 'hurda', { adet: 1, beklenenAdet: 1 });
      await t.kalaniSay(x.id, 7);
      await halMi(x, { 'ürün serbest': 7, 'A red': 1, 'B red': 1 });
    });
    test(`${y.rota.ad} iş: art arda iki ayırma, biri ret biri kabul`, async () => {
      const x = await kur(y, 6), a = await t.ayir(x, 1), b = await t.ayir(x, 2);
      await halMi(x, { ...sayilan(y, 6), 'A karar_bekliyor': 3, 'B karar_bekliyor': 3 });
      await t.bitir(x.id);
      await t.kararVer(b, 'red');
      await t.kararVer(a, 'kabul');
      await t.kalaniSay(x.id, 7);
      await halMi(x, { 'ürün serbest': 7, ...KIRMIZI });
    });
    for (const k of ['red', 'kabul'] as const) test(`${y.rota.ad} iş: partinin hepsi hatalı, ${k}`, async () => {
      const x = await kur(y, 0), h = await t.hataliylaKolsuz(x.id, 9);
      await halMi(x, { 'A karar_bekliyor': 9, 'B karar_bekliyor': 9 });
      await t.kararVer(h, k);
      if (k === 'kabul') { if (h.kol !== x.id) await t.kalaniSay(h.kol, 9); await t.kalaniSay(x.id, 9); }
      await halMi(x, k === 'red' ? { 'A red': 9, 'B red': 9 } : { 'ürün serbest': 9 });
    });
  }
});
