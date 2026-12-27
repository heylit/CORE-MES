import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { donenParcaOrtami } from './donen-parca-ortak.test.ts';
import type { Emir } from './sartli-fason-ortak.test.ts';

// 5235: hatalı ayrılan dönen parçanın kararı ya da rework kolunun sayımı hurda olunca parça stoktan bir kez düşer. Veriler uydurmadır (ORN-).
for (const bolum of [0, 1]) describe(`stok: hurda kararı verilen dönen parça stoktan düşer, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const { baslat, say, kapat, stokta, toplam, kabulKonumu, hurda, hatali, karar, kolBaslat, kolAdimi, fire, hazir, denge } = donenParcaOrtami(`stok_donen_hurda_karar_${bolum}`);

  for (const teslimli of [false, true]) for (const once of [true, false]) {
    const ad = `8 sağlam 2 hatalı, parça ${teslimli ? 'istasyonda' : 'kabulde'}, hatalı ${once ? 'önce' : 'sonra'}`;
    const kur = async (): Promise<{ e: Emir; h: { kayit: number; kol: number } }> => {
      const e = await hazir(teslimli);
      await baslat(e);
      if (!once) await say(e, 8);
      const h = await hatali(e.id, 2);
      if (once) await say(e, 8);
      return { e, h };
    };
    test(`5: ${ad}; ikisi hurda 8, kabul 10`, async () => {
      for (const [k, beklenen] of [['hurda', 8], ['kabul', 10]] as const) {
        const { e, h } = await kur();
        await karar(h, k);
        assert.equal(await toplam(e), beklenen, k);
      }
      await denge();
    });
    test(`5: ${ad}; biri hurda, öteki beklerken 9; öteki rework, sağlam sayılınca 9`, async () => {
      const { e, h } = await kur();
      await karar(h, 'hurda', { adet: 1, beklenenAdet: 2 });
      assert.equal(await toplam(e), 9);
      await karar(h, 'rework', { beklenenAdet: 1 });
      assert.equal(await toplam(e), 9);
      await kolAdimi(h.kol, e, 1);
      await kolAdimi(h.kol, e, 1);
      assert.equal(await toplam(e), 9);
      await denge();
    });
    for (const adim of [1, 2]) test(`5: ${ad}; rework kolunun ${adim === 1 ? 'tekrar adımında' : 'son adımında'} 1 hurda bir kez düşer`, async () => {
      const { e, h } = await kur();
      await karar(h, 'rework');
      if (adim === 2) await kolAdimi(h.kol, e, 2);
      const k = await kolBaslat(h.kol, e);
      await hurda(k, 1);
      assert.equal(await toplam(e), 9);
      await say(k, 1);
      await kapat(k);
      if (adim === 1) await kolAdimi(h.kol, e, 1);
      assert.equal(await toplam(e), 9);
      await denge();
    });
  }
  for (const teslimli of [false, true]) test(`5: hatalı ayrılan ve hurda olan parçadan sonra sayılan sağlam yeni ürün yazmaz (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    const h = await hatali(e.id, 2);
    await karar(h, 'hurda');
    assert.equal(await toplam(e), 8);
    await say(e, 8);
    assert.deepEqual(await stokta(e), { istasyon: 8 });
    await denge();
  });
  for (const teslimli of [false, true]) test(`5: rework kolunda ikinci kez hatalı ayrılan parça hurda olunca bir kez düşer (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    await say(e, 8);
    const h = await hatali(e.id, 2);
    await karar(h, 'rework');
    await kolAdimi(h.kol, e, 2);
    const k = await kolBaslat(h.kol, e);
    const h2 = await hatali(k.id, 1);
    await karar(h2, 'hurda');
    assert.equal(await toplam(e), 9);
    await say(k, 1);
    await kapat(k);
    assert.equal(await toplam(e), 9);
    await denge();
  });
  test('10: hatalı ayrılan parça karardan önce elle fire ile düşülmüşse hurda kararı onu bir daha düşmez', async () => {
    const e = await hazir();
    await baslat(e);
    const h = await hatali(e.id, 2);
    await fire(e, await kabulKonumu(), 2);
    await karar(h, 'hurda');
    assert.equal(await toplam(e), 8);
    await say(e, 8);
    assert.deepEqual(await stokta(e), { istasyon: 8 });
    await denge();
  });

  for (let tur = 1; tur <= 5; tur += 1) {
    test(`9: aynı işte aynı anda iki hurda; hurda ile hurda kararı (${String(tur)})`, async () => {
      const e = await hazir();
      await baslat(e);
      await say(e, 5);
      await Promise.all([hurda(e, 1), hurda(e, 1)]);
      assert.equal(await toplam(e), 8);
      const h = await hatali(e.id, 2);
      await Promise.all([hurda(e, 1), karar(h, 'hurda')]);
      assert.equal(await toplam(e), 5);
      await denge();
    });
  }

  test('5: fazla sayımdan sonra kararı hurda olan parça, sağlam ya da hurda azaltılınca düşer', async () => {
    for (const once of ['saglam', 'hurda'] as const) {
      const e = await hazir();
      await baslat(e);
      await hurda(e, 6);
      await say(e, 3);
      const h = await hatali(e.id, 1);
      await hurda(e, 1);
      await karar(h, 'hurda');
      assert.equal(await toplam(e), 3);
      await say(e, -1, once);
      assert.equal(await toplam(e), once === 'saglam' ? 2 : 3);
      await say(e, -1, once === 'saglam' ? 'hurda' : 'saglam');
      assert.deepEqual(await stokta(e), { istasyon: 2, kabul: 1 });
      await denge();
    }
  });
  test('5: fazla sayımdan sonra kararı hurda olan parça, ayrıldığı adım düzeltilmeden sonraki adımın düzeltmesiyle düşmez', async () => {
    const e = await hazir(false, true);
    await baslat(e);
    await say(e, 9);
    const h = await hatali(e.id, 1);
    await say(e, 1);
    await kapat(e);
    await baslat(e);
    await say(e, 5);
    await karar(h, 'hurda');
    assert.equal(await toplam(e), 10);
    await say(e, -1);
    assert.equal(await toplam(e), 10);
    await denge();
  });
});
