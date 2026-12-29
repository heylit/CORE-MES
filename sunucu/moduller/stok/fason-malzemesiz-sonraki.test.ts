import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { malzemesizOrtami } from './fason-malzemesiz-ortak.test.ts';

// 5480: malzemesi rotaya yazılmamış işte ikinci ya da sonraki operasyon fason olunca dönüş yazılır; parça emrin ürünü olarak bir kez girer.
describe('malzemesi yazılmamış işte sonraki fason operasyon', () => {
  const t = malzemesizOrtami('stok_fason_malzemesiz_sonraki');

  for (const kontrol of ['rota', 'karantina', 'eski'] as const) test(`OP 20 fason, ${kontrol} kontrolü: 3 ve 6 döner, OP 30 içeride biter, ürün 9`, async () => {
    await t.karantinaAc();
    const x = await t.kur({ kontrol });
    await t.sayOp(x, 10);
    await t.gidis(x, 9);
    for (const n of [3, 6]) await t.don(x, n);
    if (kontrol !== 'rota') await t.fasonKarari(x, { serbest: 9 });
    await t.tamamla(x);
    await t.sayOp(x, 30);
    assert.deepEqual([await t.urunAdedi(x), await t.durumu(x)], [9, 'bitti']);
  });
  test('fason son operasyon', async () => {
    const x = await t.kur({ fasonOp: 30 });
    for (const op of [10, 20]) await t.sayOp(x, op);
    await t.gidis(x, 9);
    await t.don(x, 9);
    assert.equal(await t.tamamla(x), 200);
    assert.deepEqual([await t.urunAdedi(x), await t.durumu(x)], [9, 'bitti']);
  });
  test('ilk operasyonu fason işin önüne operasyon eklenmiş', async () => {
    const x = await t.kur({ fasonOp: 10, adimlar: [{ op: 10 }, { op: 20 }] });
    const m = (await t.o().sahip.tek<{ m: number; t: number }>('SELECT makine_id AS m, operasyon_tipi_id AS t FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND makine_id IS NOT NULL LIMIT 1', [x.k.id]))!;
    assert.equal((await t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/ek-adim`, {
      oncekiOpNo: null, opNo: 5, tur: 'ek', ad: 'Hazırlık', operasyonTipiId: m.t, kaynak: { tur: 'makine', id: m.m }, ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, aciklama: null, surum: await t.surum(x.k.id),
    })).durum, 200);
    await t.sayOp(x, 5);
    await t.gidis(x, 9);
    await t.don(x, 9);
    assert.equal(await t.tamamla(x), 200);
    await t.sayOp(x, 20);
    assert.deepEqual([await t.urunAdedi(x), await t.durumu(x)], [9, 'bitti']);
  });
  test('malzeme fasondan sonraki operasyonda yazılı: ham madde döner, yazıldığı operasyonda bir kez düşer', async () => {
    const x = await t.kur({ stok: '45', adimlar: [{ op: 10 }, { op: 20 }, { op: 30, ham: '5' }] });
    await t.sayOp(x, 10);
    await t.gidis(x, 9);
    await t.donusYazildi(x, 9);
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.sayOp(x, 30);
    assert.deepEqual([await t.urunAdedi(x), await t.toplam(x.k.ham)], [9, 0]);
  });
  test('önceki operasyonda 2 hurda: 7 gider, 7 döner', async () => {
    const x = await t.kur();
    await t.sayOp(x, 10, 7, 2);
    await t.gidis(x, 7);
    await t.don(x, 7);
    assert.equal(await t.tamamla(x), 200);
    await t.sayOp(x, 30, 7);
    assert.equal(await t.urunAdedi(x), 7);
  });
  test('7 sağlam 2 hasarlı dönüş: ürün 7, emrin hurdası 2', async () => {
    const x = await t.kur();
    await t.sayOp(x, 10);
    await t.gidis(x, 9);
    await t.don(x, 7, { hasarAdet: 2 });
    assert.equal(await t.urunAdedi(x), 7);
    assert.equal(await t.tamamla(x), 200);
    await t.sayOp(x, 30, 7);
    assert.equal(await t.urunAdedi(x), 7);
  });
  test('gönderilenden fazla dönüş ürün açmaz', async () => {
    const x = await t.kur();
    await t.sayOp(x, 10);
    await t.gidis(x, 5);
    assert.equal((await t.donusDene(x, 7)).durum, 409);
    assert.deepEqual(await t.urunler(x), []);
    await t.don(x, 5);
    assert.equal(await t.urunAdedi(x), 5);
  });
  test('partilere dağıtılan iş: her parti kendi adedini açar', async () => {
    const x = await t.kur();
    await t.sayOp(x, 10);
    for (const [i, id] of (await t.dagit(x.k.id, [5, 4])).entries()) {
      const p = { ...x, isEmriId: await t.adimi(id, 20), k: { ...x.k, id } }, n = [5, 4][i]!;
      await t.gidis(p, n);
      await t.don(p, n);
      assert.equal(await t.tamamla(p), 200);
      await t.sayOp(p, 30, n);
    }
    assert.equal(await t.urunAdedi(x), 9);
  });
  test('karantinada 7 kabul 2 ret, sonra ikinci fason: kırmızı parça dönüşü durdurmaz', async () => {
    await t.karantinaAc();
    const sonFason = await t.fasonFirmasi();
    const x = await t.kur({ kontrol: 'karantina', sonFason });
    await t.sayOp(x, 10);
    await t.gidis(x, 9);
    await t.don(x, 9);
    await t.fasonKarari(x, { serbest: 7, red: 2 });
    await t.tamamla(x);
    const y = await t.adimda(x, 30, sonFason);
    await t.gidis(y, 7);
    await t.don(y, 7);
    assert.equal(await t.urunAdedi(x), 9, 'red parça dahil');
  });
  for (const ayniFirma of [true, false]) {
    const kurIki = async () => {
      const x = await t.ikiFason(ayniFirma);
      return { x, y: await t.adimda(x, 30, x.sonFirma) };
    };
    test(`iki fason arka arkaya, ${ayniFirma ? 'aynı firma' : 'iki firma'}: ürün 9`, async () => {
      const { x, y } = await kurIki();
      await t.sayOp(x, 10);
      await t.gidis(x, 9);
      await t.don(x, 9);
      assert.equal(await t.tamamla(x), 200);
      await t.gidis(y, 9);
      await t.don(y, 9);
      assert.equal(await t.urunAdedi(x), 9);
    });
    test(`5'i döner, sonraki fasona gider ve döner; ilk fasonun kalan 4'ü de yazılır, ${ayniFirma ? 'aynı firma' : 'iki firma'}`, async () => {
      const { x, y } = await kurIki();
      await t.sayOp(x, 10);
      await t.gidis(x, 9);
      await t.don(x, 5);
      await t.gidis(y, 5);
      await t.don(y, 5);
      await t.don(x, 4);
      assert.equal(await t.urunAdedi(x), 9);
      assert.equal(await t.tamamla(x), 200);
      await t.gidis(y, 4);
      await t.don(y, 4);
      assert.equal(await t.urunAdedi(x), 9);
    });
  }
});
