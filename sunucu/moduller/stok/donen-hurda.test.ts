import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { donenParcaOrtami } from './donen-parca-ortak.test.ts';

// 5235: girdisiz rotada fasondan dönen parça hurda sayılınca stoktan düşer. Veriler uydurmadır (ORN-).
for (const bolum of [0, 1]) describe(`stok: hurda sayılan dönen parça stoktan düşer, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const { teslimEt, rafa, tekFason, bolunmus, donmus, sonIstasyon, istasyona, baslat, say, kapat, sayKapat, stokta, toplam, kabulKonumu, yolla, hurda, hazir, denge, oda } = donenParcaOrtami(`stok_donen_hurda_${bolum}`);

  for (const model of ['rota', 'karantina'] as const) for (const teslimli of [false, true]) for (const once of [true, false]) {
    test(`1 (${model}): 1 hurda 9 sağlam, parça ${teslimli ? 'istasyonda' : 'kabulde'}, hurda ${once ? 'önce' : 'sonra'}`, async () => {
      const e = await tekFason(model);
      await donmus(e, 10, model);
      if (teslimli) await istasyona(e, 10);
      await baslat(e);
      if (once) { assert.equal(await hurda(e, 1), null); assert.equal(await toplam(e), 9); }
      await say(e, 9);
      if (!once) assert.equal(await hurda(e, 1), null);
      assert.deepEqual(await stokta(e), { istasyon: 9 });
      await denge();
      await kapat(e);
      assert.deepEqual(await stokta(e), { istasyon: 9 });
    });
  }

  for (const once of [true, false]) for (const teslimli of [false, true]) test(`2: fasondan ${once ? 'önce' : 'sonra'} bölünen 6 ve 4'ün 1'i hurda, parça ${teslimli ? 'istasyonda' : 'kabulde'}`, async () => {
    const e = await tekFason('rota');
    if (!once) await donmus(e, 10, 'rota');
    const [a, b] = await bolunmus(e, [6, 4]);
    for (const k of [a!, b!]) { if (once) await donmus(k, k.adet, 'rota'); if (teslimli) await istasyona(k, k.adet); }
    await baslat(b!);
    await say(b!, 3);
    assert.equal(await hurda(b!, 1), null);
    assert.equal(await toplam(e), 9);
    await kapat(b!);
    await sayKapat(a!, 6);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });

  for (const yer of ['raf', 'başka istasyon']) test(`3: parça ${yer === 'raf' ? 'rafta' : 'başka istasyonda'}yken hurda sayılır, geri alınınca oraya döner`, async () => {
    const e = await hazir();
    if (yer === 'raf') await rafa(e, await oda(), 10); else await teslimEt(e, { istasyonId: e.ist.id }, 10);
    await baslat(e);
    const ilk = await stokta(e);
    assert.equal(await hurda(e, 1), null);
    assert.equal(await toplam(e), 9);
    await hurda(e, -1);
    assert.deepEqual(await stokta(e), ilk);
    await hurda(e, 1);
    await say(e, 9);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });

  for (const teslimli of [false, true]) test(`4: hurda geri alınıp sağlam sayılır; sağlam azaltılıp hurda yazılır (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    await hurda(e, 2);
    assert.equal(await toplam(e), 8);
    await hurda(e, -1);
    assert.equal(await toplam(e), 9);
    await hurda(e, -1);
    await say(e, 10);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await say(e, -1);
    await hurda(e, 1);
    assert.equal(await toplam(e), 9);
    await say(e, -1);
    await hurda(e, 1);
    assert.equal(await toplam(e), 8);
    await denge();
  });

  for (const teslimli of [false, true]) test(`4: bütün parçalar sayıldıktan sonra önce hurda, sonra sağlamın düzeltmesi girilir (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    await say(e, 10);
    await hurda(e, 1);
    assert.equal(await toplam(e), 10);
    await say(e, -1);
    assert.equal(await toplam(e), 9);
    await say(e, -1);
    assert.equal(await toplam(e), 9);
    await say(e, 1);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });

  test('4: 10 sağlamdan sonra iki hurda; sağlam birer birer azaldıkça hurdalar birer birer düşer', async () => {
    const e = await hazir();
    await baslat(e);
    await say(e, 10);
    await hurda(e, 2);
    for (const beklenen of [9, 8, 8]) {
      await say(e, -1);
      assert.equal(await toplam(e), beklenen);
    }
    await denge();
  });

  for (const teslimli of [false, true]) test(`6: fasondan sonra iki iç adım (${teslimli ? 'ilk istasyonda' : 'kabulde'})`, async () => {
    const op = teslimli ? await tekFason('rota', true) : await hazir(false, true);
    if (teslimli) { await donmus(op, 10, 'rota'); await istasyona(op, 10); }
    await baslat(op);
    await say(op, 9);
    await hurda(op, 1);
    assert.equal(await toplam(op), 9);
    await kapat(op);
    await baslat(op);
    await say(op, 8);
    await hurda(op, 1);
    assert.equal(await toplam(op), 8);
    await kapat(op);
    assert.equal(await toplam(op), 8);
    await denge();
  });
  test('6: ilk iç adımda bütün parçalar sayıldıktan sonraki fazla hurda parça düşürmez', async () => {
    const e = await hazir(false, true);
    await baslat(e);
    await say(e, 10);
    await hurda(e, 1);
    assert.equal(await toplam(e), 10);
    await kapat(e);
    await sayKapat(e, 10);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await denge();
  });
  test('6: ilk iç adımda önce hurda, sonra sağlamın düzeltmesi: son adım 9 sayar, stok 9', async () => {
    const e = await hazir(false, true);
    await baslat(e);
    await say(e, 10);
    await hurda(e, 1);
    await say(e, -1);
    assert.equal(await toplam(e), 9);
    await kapat(e);
    await sayKapat(e, 9);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });

  test('4: hurdanın yerine fazladan sağlam sayılmışken hurda geri alınır: fazladan yazılan ürün kalkar', async () => {
    const e = await hazir();
    await baslat(e);
    await hurda(e, 2);
    await say(e, 10);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await hurda(e, -2);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await say(e, -10);
    assert.deepEqual(await stokta(e), { kabul: 10 });
    await denge();
  });

  test('7: hepsi hurda olunca stokta parça kalmaz, geri alınınca hepsi döner', async () => {
    const e = await hazir();
    await baslat(e);
    await hurda(e, 10);
    assert.deepEqual(await stokta(e), {});
    await hurda(e, -10);
    assert.deepEqual(await stokta(e), { kabul: 10 });
    await denge();
  });
  for (const teslimli of [false, true]) test(`8: bütün parçalar sağlam sayıldıktan sonraki hurda on birinci parçadır (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    await say(e, 10);
    assert.equal(await hurda(e, 1), null);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await hurda(e, -1);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await denge();
  });
  test('8: biten 6 rafa kalkmışken hurda sayılan, sayılmamış parçadan düşer', async () => {
    const e = await hazir();
    const raf = await oda();
    await baslat(e);
    await say(e, 6);
    await (await yolla(e, (await sonIstasyon(e)).konum, { konumId: raf }, 6))();
    await rafa(e, raf, 4);
    await hurda(e, 1);
    await say(e, 3);
    assert.deepEqual(await stokta(e), { istasyon: 3, oda: 6 });
    assert.equal(await hurda(e, 1), null);
    assert.equal(await toplam(e), 9);
    await denge();
  });

  test('8: biten 6 rafta, sayılmamış 4 yoldayken hurda rafa kalkmış bitmişten düşmez, uyarır', async () => {
    const e = await hazir();
    await baslat(e);
    await say(e, 6);
    await (await yolla(e, (await sonIstasyon(e)).konum, { konumId: await oda() }, 6))();
    const al = await yolla(e, await kabulKonumu(), { istasyonId: (await sonIstasyon(e)).istasyon }, 4);
    assert.match(await hurda(e, 1) ?? '', /1 parça yolda/);
    await al();
    assert.deepEqual(await stokta(e), { oda: 6, istasyon: 4 });
    await hurda(e, -1);
    await hurda(e, 1);
    assert.deepEqual(await stokta(e), { oda: 6, istasyon: 3 });
    await denge();
  });
});
