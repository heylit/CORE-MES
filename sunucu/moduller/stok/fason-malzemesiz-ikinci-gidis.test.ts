import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { FasonIsi } from './elle-payi-fason-ortak.test.ts';
import { malzemesizOrtami } from './fason-malzemesiz-ortak.test.ts';

// 5480: fasondan dönüp önceki operasyonun istasyonuna alınan parça, kalan adet gönderilirken aynı operasyona yeniden gitmez.
describe('malzemesi yazılmamış işte parça parça fason gönderimi', () => {
  const t = malzemesizOrtami('stok_fason_malzemesiz_ikinci_gidis');
  const istasyona = async (x: FasonIsi): Promise<void> => {
    const malzemeId = await t.urunNo(x);
    const kabuller = await t.o().sahip.sorgu<{ konum: number; parti: number; miktar: string }>(
      "SELECT konum_id AS konum, parti_id::int AS parti, miktar::text AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0 AND kalite_durumu = 'serbest' AND konum_id = (SELECT id FROM stok_konum WHERE kod = 'KABUL')", [malzemeId]);
    assert.ok(kabuller.length > 0);
    for (const b of kabuller) {
      const c = await t.istek('yonetici', 'POST', '/stok/tasima', { malzemeId, kaynakKonumId: b.konum, partiId: b.parti, hedefKonumId: x.k.konum, miktar: b.miktar });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
  };
  const istasyonda = async (x: FasonIsi): Promise<number> =>
    (await t.o().sahip.tek<{ m: number }>("SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND kalite_durumu = 'serbest'", [await t.urunNo(x), x.k.konum]))!.m;
  const dorduDonmus = async (x: FasonIsi, elle = 0): Promise<FasonIsi> => {
    await t.sayOp(x, 10);
    if (elle > 0) await t.gir(x, x.k.konum, elle);
    await t.gidis(x, 4);
    await t.don(x, 4);
    await istasyona(x);
    return x;
  };

  test('4 döndü ve istasyona alındı, 5 daha gidip döner: ürün 9', async () => {
    const x = await dorduDonmus(await t.kur());
    await t.gidis(x, 5);
    assert.equal(await istasyonda(x), 4);
    await t.don(x, 5);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test("4 dönenin 2'si OP 30'da hurda, 5 daha gidip döner ve sayılır: ürün 7", async () => {
    const x = await dorduDonmus(await t.kur());
    await t.gidis(x, 5);
    await t.basla(x.k.id, 30);
    await t.sayimYaz(x.k.id, 1);
    await t.sayimYaz(x.k.id, 2, 'hurda');
    await t.don(x, 5);
    await t.tamamla(x);
    await istasyona(x);
    await t.sayimYaz(x.k.id, 5);
    await t.bitir(x.k.id);
    assert.equal(await t.urunAdedi(x), 7);
  });
  test("ürünün 5'i elle girilmiş: 4'ü ilk, kalan 1'i ikinci gönderimle gider, dönen 4 yerinde kalır", async () => {
    const x = await t.kur();
    await dorduDonmus(x, 5);
    assert.equal(await istasyonda(x), 5);
    assert.equal(await t.gidis(x, 5), 4, 'stokta bulunmayan');
    assert.equal(await istasyonda(x), 4);
    await t.don(x, 5);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test('azaltılan gönderimin istasyona dönen parçası yeniden gider', async () => {
    const x = await t.kur();
    await t.sayOp(x, 10);
    await t.gir(x, x.k.konum, 9);
    await t.gidis(x, 5);
    const c = await t.gidisDuzelt(x, 3);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await t.gidis(x, 6), 0, 'stokta bulunmayan');
    await t.don(x, 9);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test('dönmüş 1 parça aynı fasona yeniden gönderilir: stoktan gider, yenisi açılmaz', async () => {
    const x = await t.kur();
    await t.sayOp(x, 10, 10);
    await t.gidis(x, 9);
    await t.don(x, 9);
    await istasyona(x);
    assert.equal(await t.gidis(x, 1), 0, 'stokta bulunmayan');
    await t.don(x, 1);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test("ilk fasondan dönen 5 ikinci fasona gider ve istasyona döner; ilk fasonun kalan 4'ü gönderilince yerinde kalır", async () => {
    const x = await t.ikiFason(false), y = await t.adimda(x, 30, x.sonFirma);
    await t.sayOp(x, 10);
    await t.gidis(x, 5);
    await t.don(x, 5);
    assert.equal(await t.gidis(y, 5), 0, 'stokta bulunmayan');
    await t.don(y, 5);
    await istasyona(x);
    await t.gidis(x, 4);
    assert.equal(await istasyonda(x), 5);
    await t.don(x, 4);
    assert.equal(await t.gidis(y, 4), 0, 'stokta bulunmayan');
    assert.equal(await istasyonda(x), 5);
    await t.don(y, 4);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test("dönen 4'ün 2'si reddedilmiş: kalan 5 yine gider ve döner", async () => {
    await t.karantinaAc();
    const x = await t.kur({ kontrol: 'karantina' });
    await t.sayOp(x, 10);
    await t.gidis(x, 4);
    await t.don(x, 4);
    await t.fasonKarari(x, { serbest: 2, red: 2 });
    await t.gidis(x, 5);
    await t.don(x, 5);
    await t.fasonKarari(x, { serbest: 5 });
    assert.equal(await t.urunAdedi(x), 9, 'red parça dahil');
  });
});
