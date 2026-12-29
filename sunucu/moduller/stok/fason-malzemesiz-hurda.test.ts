import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import type { FasonIsi } from './elle-payi-fason-ortak.test.ts';
import { malzemesizOrtami } from './fason-malzemesiz-ortak.test.ts';

// 5480: fasondan önce ayrılan parça hiç stoğa girmemiştir; hurdası dönen üründen düşmez. Döndükten sonraki hurda bir kez düşer.
describe('malzemesi yazılmamış fason işinde hurda', () => {
  const t = malzemesizOrtami('stok_fason_malzemesiz_hurda');
  // OP 10'da 7 sağlam sayılır, ötekiler henüz sayılmamıştır.
  const yediSay = async (): Promise<FasonIsi> => {
    const x = await t.kur();
    await t.basla(x.k.id);
    await t.sayimYaz(x.k.id, 6);
    return x;
  };
  const yediDon = async (x: FasonIsi): Promise<void> => {
    await t.gidis(x, 7);
    await t.don(x, 7);
  };
  for (const once of [true, false]) test(`OP 10'da ayrılan 2 parçanın hurda kararı dönüşten ${once ? 'önce' : 'sonra'}: dönen 7 ürün durur`, async () => {
    const x = await yediSay();
    const h = await t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(x.k.id)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 2 });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await t.bitir(x.k.id);
    const karar = (): Promise<unknown> => t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar: 'hurda', not: 'ORN not', ncrKimlik: null }));
    if (once) await karar();
    await yediDon(x);
    if (!once) await karar();
    assert.equal(await t.urunAdedi(x), 7);
    await t.tamamla(x);
    await t.sayOp(x, 30, 7);
    assert.equal(await t.urunAdedi(x), 7);
  });
  test("OP 10'un hurdası dönüşten sonra sayılır ve geri alınır: dönen 7 ürün durur", async () => {
    const x = await yediSay();
    await yediDon(x);
    for (const n of [2, -1]) {
      await t.sayimYaz(x.k.id, n, 'hurda');
      assert.equal(await t.urunAdedi(x), 7);
    }
  });
  for (const sonra of [false, true]) test(`OP 30'da ${sonra ? 'sağlamdan sonra' : 'önce'} 2 hurda: 7 ürün kalır; 1'i geri alınınca 8`, async () => {
    const x = await t.kur();
    await t.sayOp(x, 10);
    await t.gidis(x, 9);
    await t.don(x, 9);
    await t.tamamla(x);
    await t.basla(x.k.id, 30);
    if (sonra) await t.sayimYaz(x.k.id, 6);
    await t.sayimYaz(x.k.id, 2, 'hurda');
    if (!sonra) await t.sayimYaz(x.k.id, 6);
    assert.equal(await t.urunAdedi(x), 7);
    await t.sayimYaz(x.k.id, -1, 'hurda');
    assert.equal(await t.urunAdedi(x), 8);
    await t.sayimYaz(x.k.id, 1);
    assert.equal(await t.urunAdedi(x), 8);
  });
  for (const [karar, sonuc] of [['kabul', 9], ['rework', 7]] as const) test(`OP 10'da ayrılan 2 parçanın kararı ${karar}: dönen 7 ürün durur, iş ${String(sonuc)} ürünle sürer`, async () => {
    const x = await yediSay();
    const h = await t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(x.k.id)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 2 });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await yediDon(x);
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar, not: 'ORN not', ncrKimlik: null }));
    assert.equal(await t.urunAdedi(x), 7);
    if (karar === 'rework') return;
    await t.gidis(x, 2);
    await t.don(x, 2);
    assert.equal(await t.urunAdedi(x), sonuc);
  });
});
