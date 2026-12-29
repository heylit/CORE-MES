import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';
import type { FasonIsi } from './elle-payi-fason-ortak.test.ts';
import { malzemesizOrtami } from './fason-malzemesiz-ortak.test.ts';

// 5480: malzemesi yazılmamış işte önceki operasyonun sayımı stoğa yazılmaz. Sayılandan fazlası onayla gönderilince istasyona eksi yazılsa kapanmazdı.
describe('malzemesi yazılmamış işte onaylı fazla gönderim ve sorulan dönüş', () => {
  const t = malzemesizOrtami('stok_fason_malzemesiz_onayli_fazla');
  const ONAY = { engelOnayi: true };
  const kabuldenAl = async (x: FasonIsi): Promise<void> => {
    const malzemeId = await t.urunNo(x), kabul = await t.konumNo('KABUL');
    const b = (await t.o().sahip.tek<{ p: number; m: string }>('SELECT parti_id::int AS p, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar > 0', [malzemeId, kabul]))!;
    const c = await t.istek('yonetici', 'POST', '/stok/tasima', { malzemeId, kaynakKonumId: kabul, partiId: b.p, hedefKonumId: x.k.konum, miktar: b.m });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  for (const [saglam, hurda] of [[7, 0], [5, 2]] as const) test(`5 sayılmış, onayla 7 gider ve döner; OP 30'da ${String(saglam)} sağlam ${String(hurda)} hurda: ürün ${String(saglam)}`, async () => {
    const x = await t.kur();
    await t.sayOp(x, 10, 5);
    assert.equal(await t.gidis(x, 7, ONAY), 7, 'stokta bulunmayan');
    assert.deepEqual(await t.urunler(x), []);
    await t.don(x, 7);
    await t.tamamla(x);
    await kabuldenAl(x);
    await t.sayOp(x, 30, saglam, hurda);
    assert.equal(await t.urunAdedi(x), saglam);
  });
  test('fason son operasyon: 5 sayılmış, onayla 7 gider ve döner; ürün 7, eksi satır yok', async () => {
    const x = await t.kur({ fasonOp: 30 });
    await t.sayOp(x, 10);
    await t.sayOp(x, 20, 5);
    await t.gidis(x, 7, ONAY);
    await t.don(x, 7);
    assert.equal(await t.tamamla(x), 200);
    assert.deepEqual((await t.urunler(x)).map(([, , m]) => m), [7]);
  });
  test("5 dönüp istasyona alınmış, onayla 4 daha gider: dönen yerinde kalır; OP 30'da 2 hurda, ürün 7", async () => {
    const x = await t.kur();
    await t.sayOp(x, 10, 5);
    await t.gidis(x, 5);
    await t.don(x, 5);
    await kabuldenAl(x);
    assert.equal(await t.gidis(x, 4, ONAY), 4, 'stokta bulunmayan');
    await t.don(x, 4);
    await t.tamamla(x);
    await kabuldenAl(x);
    await t.sayOp(x, 30, 7, 2);
    assert.equal(await t.urunAdedi(x), 7);
  });
  test("elle girilen 5 ürün sayımda 7 çıkmış: 7'si gider, dönüşte yalnız 2 açılır", async () => {
    const x = await t.kur();
    await t.sayOp(x, 10);
    await t.gir(x, x.k.konum, 5);
    const malzemeId = await t.urunNo(x), konumId = x.k.konum;
    const partiId = (await t.o().sahip.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar > 0', [malzemeId, konumId]))!.p;
    await t.tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'sayim_fazla', malzemeId, miktar: '2', kisiId: t.yonetici(), partiId, partiSecimi: 'kisi', hedefKonumId: konumId, hedefKaliteDurumu: 'serbest' }));
      await bakiyeDegistir(db, { malzemeId, konumId, partiId, statuId: null, kaliteDurumu: 'serbest', fark: 2000n });
    });
    assert.equal(await t.gidis(x, 9), 2, 'stokta bulunmayan');
    await t.don(x, 9);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test("9 ürün elle girilmiş, istasyonda 7'si kalmış: dönüş kalanı açmaz, 7'nin işleneceğini sorar; onaylanınca 7 yazılır", async () => {
    const x = await t.kur();
    await t.sayOp(x, 10);
    await t.gir(x, x.k.konum, 9);
    await t.o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 7 WHERE malzeme_id = $1 AND konum_id = $2 AND miktar > 0', [await t.urunNo(x), x.k.konum]);
    assert.equal(await t.gidis(x, 9), 2, 'stokta bulunmayan');
    const c = await t.donusDene(x, 9);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /2 adet stokta firmada görünmüyor/);
    await t.don(x, 9, { tasinmamisOnayi: 2 });
    assert.equal(await t.urunAdedi(x), 7);
  });
});
