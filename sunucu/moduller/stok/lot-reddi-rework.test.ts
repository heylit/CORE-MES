import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { lotReddiOrtami } from './lot-reddi-ortak.test.ts';

// 4823: üretim lotu akışı kapalıyken parça satın alma lotundadır (partinin emri yok); emrin payı hareketlerindendir. Veriler uydurmadır (ORN-).
describe('stok: kalite istasyonunun lot reddi ve hatalı ayrılan parça (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { basla, bitir, depo, emir, gider, gonder, hatali, karar, ret, reworkBitir, reworkSay, satirlar, say, yeniHm } = lotReddiOrtami('stok_lot_reddi_rework');

  test('rework: parça reddi kalkarak döner, yeniden sayılınca ürün serbesttir', async () => {
    for (const son of [undefined, true] as const) {
      await yeniHm();
      const e = await emir(10, son ? { son } : {});
      await basla(e);
      assert.equal(await ret(e, 10), '10');
      const kol = { ...e, id: (await karar(await hatali(e, 4), 'rework')).kayit.hedefEmir.id };
      assert.equal(await satirlar(e.kal), 'hm/10/red=6 hm/10/serbest=4');
      await say(e, 6);
      await bitir(e);
      await reworkBitir(e, kol.id, 4);
      assert.equal(await satirlar(e.kal), son ? 'urun/-/red=6 urun/-/serbest=4' : 'hm/20/red=6 hm/20/serbest=4');
    }
  });

  test('hatalı ayrılmış parçaya lot kararı dokunmaz: karar beklerken ve reworkte; başka emir gönderir, rework sağlam biter', async () => {
    for (const reworkte of [true, false]) for (const adet of [10, 6]) {
      await yeniHm();
      const x = await emir(10);
      const z = await emir(3);
      await basla(x);
      const kayit = await hatali(x, 4);
      let kol = reworkte ? (await karar(kayit, 'rework')).kayit.hedefEmir.id : 0;
      assert.equal(await ret(x, adet), '6', `reworkte ${String(reworkte)}, ret ${String(adet)}`);
      assert.equal(await satirlar(x.kal), 'hm/10/red=6 hm/10/serbest=4');
      assert.equal((await gonder(z, 4, x.kal, depo, { partiId: x.parti })).durum, 400, 'kolun 4 parçası başkasına açılmaz');
      await gider(z, 3);
      if (!reworkte) kol = (await karar(kayit, 'rework')).kayit.hedefEmir.id;
      await say(x, 6);
      await bitir(x);
      await reworkBitir(x, kol, 4);
      assert.equal(await satirlar(x.kal), 'hm/20/red=6 hm/20/serbest=4');
    }
  });

  test('bölünmüş işte iki lot: rework payı ayrı durur, öteki lotun parçası red olmaz; kolun aldığı parça ikinci kez ayrılmaz', async () => {
    // Birinci lot 10 (4'ü reworkte, kalanı 6), ikinci lot 10. Çağıran birinci lot için 6 verir.
    await yeniHm();
    const x = await emir(20);
    await basla(x);
    await karar(await hatali(x, 4), 'rework');
    assert.equal(await ret(x, 6), '6');
    assert.equal(await satirlar(x.kal), 'hm/10/red=6 hm/10/serbest=14');
    assert.equal(await ret(x, 10), '10', 'ikinci lotun tamamı redde geçer');
    assert.equal(await satirlar(x.kal), 'hm/10/red=16 hm/10/serbest=4');
    // Rework bitip kol kendi 4 parçasını aldıktan sonra ret: kalan 6'nın hepsi emrindir.
    await yeniHm();
    const y = await emir(10);
    await basla(y);
    const kol = (await karar(await hatali(y, 4), 'rework')).kayit.hedefEmir.id;
    await reworkSay(y, kol, 4);
    assert.equal(await satirlar(y.kal), 'hm/10/serbest=6 hm/20/serbest=4');
    assert.equal(await ret(y, 10), '6');
    assert.equal(await satirlar(y.kal), 'hm/10/red=6 hm/20/serbest=4');
    // Kol üste katıldıktan sonra da öyledir.
    await yeniHm();
    const k = await emir(10);
    await basla(k);
    await reworkBitir(k, (await karar(await hatali(k, 4), 'rework')).kayit.hedefEmir.id, 4);
    assert.equal(await ret(k, 10), '6');
    // Rework kolunda biri yine hatalı çıkar: kolun kolunun aldığı da sayılır.
    await yeniHm();
    const z = await emir(10);
    await basla(z);
    const w = { ...z, id: (await karar(await hatali(z, 4), 'rework')).kayit.hedefEmir.id };
    await reworkSay(z, w.id, 4, 0);
    const w2 = (await karar(await hatali(w, 1), 'rework')).kayit.hedefEmir.id;
    await say(w, 3);
    await reworkSay(z, w2, 1);
    assert.equal(await satirlar(z.kal), 'hm/10/serbest=6 hm/20/serbest=4');
    assert.equal(await ret(z, 10), '6');
  });
});
