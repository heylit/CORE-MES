import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import type { FasonIsi } from './elle-payi-fason-ortak.test.ts';
import { malzemesizOrtami } from './fason-malzemesiz-ortak.test.ts';

// 5480: malzemesi yazılmamış işin ürünü art arda iki fasona, partilere ve yeniden işlemeye giderken bir kez sayılır.
describe('malzemesi yazılmamış işte ürün, bölünen ve yeniden işlenen parçayla birlikte bir kez sayılır', { timeout: 300_000 }, () => {
  const t = malzemesizOrtami('stok_fason_malzemesiz_aile');
  const yerde = async (x: FasonIsi, kod: string): Promise<number> => (await t.urunler(x)).filter(([k]) => k === kod).reduce((n, r) => n + r[2], 0);
  const kolu = (x: FasonIsi, id: number, isEmriId: number): FasonIsi => ({ ...x, k: { ...x.k, id }, isEmriId });

  for (const ayniFirma of [false, true]) test(`${ayniFirma ? 'aynı firma' : 'iki firma'}: 5'i iki fasondan geçerken elle girilen ürünün kalan 4'ü ilk fasona gider`, async () => {
    const x = await t.ikiFason(ayniFirma), op30 = await t.adimda(x, 30, x.sonFirma);
    await t.sayOp(x, 10);
    await t.gir(x, x.k.konum, 9);
    await t.gidis(x, 5);
    await t.don(x, 5);
    assert.equal(await t.gidis(op30, 5), 0, 'stokta bulunmayan');
    assert.equal(await t.gidis(x, 4), 0, 'stokta bulunmayan');
    await t.don(x, 4);
    assert.equal(await t.gidis(op30, 4), 0, 'stokta bulunmayan');
    await t.don(op30, 9);
    assert.equal(await t.urunAdedi(x), 9);
  });

  for (const girilen of [9, 0]) describe(`partilere dağıtılmış iş, ürün ${girilen === 0 ? 'girilmemiş' : 'elle girilmiş'}`, () => {
    const kur = async () => {
      const x = await t.ikiFason(false);
      await t.sayOp(x, 10);
      if (girilen > 0) await t.gir(x, x.k.konum, girilen);
      const [a, b] = await t.dagit(x.k.id, [5, 4]);
      const parti = async (id: number) => ({ op20: kolu(x, id, await t.adimi(id, 20)), op30: { ...kolu(x, id, await t.adimi(id, 30)), firma: x.sonFirma } });
      return { x, a: await parti(a!), b: await parti(b!) };
    };
    test('iki parti iki fasondan da geçer: ürün 9', async () => {
      const { x, a, b } = await kur();
      for (const [p, n] of [[a, 5], [b, 4]] as const) { assert.equal(await t.gidis(p.op20, n), girilen === 0 ? n : 0); await t.don(p.op20, n); }
      for (const [p, n] of [[a, 5], [b, 4]] as const) { assert.equal(await t.gidis(p.op30, n), 0, 'stokta bulunmayan'); await t.don(p.op30, n); }
      assert.deepEqual([await yerde(x, 'KABUL'), await t.urunAdedi(x)], [9, 9]);
    });
    test('ikinci fasona 3 gider döner, kalan 2 gider: dönen 3 yerinde kalır', async () => {
      const { x, a } = await kur();
      await t.gidis(a.op20, 5); await t.don(a.op20, 5);
      await t.gidis(a.op30, 3); await t.don(a.op30, 3);
      assert.equal(await t.gidis(a.op30, 2), 0, 'stokta bulunmayan');
      assert.equal(await yerde(x, 'KABUL'), 3);
    });
    test('ilk fasondan 4 dönmüşken ikinciye 3 gider döner, onayla 2 daha: yalnız dönmüş 1 gider', async () => {
      const { x, a } = await kur();
      await t.gidis(a.op20, 4); await t.don(a.op20, 4);
      await t.gidis(a.op30, 3); await t.don(a.op30, 3);
      const kalan = await t.gidis(a.op30, 2, { engelOnayi: true });
      assert.deepEqual([kalan, await yerde(x, 'KABUL')], [1, 3]);
    });
  });

  for (const ilkFason of [true, false]) for (const once of [0, 5]) {
    test(`${ilkFason ? 'fasondan dönen' : 'elle girilen'} 9'un 2'si hatalı ayrılır (${String(once)} sayılmışken), fasonda yeniden işlenir: ürün 9`, async () => {
      const x: FasonIsi = await t.kur(ilkFason ? {} : { adimlar: [{ op: 10 }, { op: 20 }, { op: 30 }, { op: 40 }], fasonOp: 40 });
      await t.sayOp(x, 10);
      if (ilkFason) { await t.gidis(x, 9); await t.don(x, 9); await t.tamamla(x); } else { await t.sayOp(x, 20); await t.gir(x, x.k.konum, 9); }
      await t.basla(x.k.id, 30);
      if (once > 0) await t.sayimYaz(x.k.id, once - 1);
      const h = await t.istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(x.k.id)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 2 });
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      const kol = h.govde.hedefEmir.id;
      await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar: 'rework', not: 'ORN', ncrKimlik: null }));
      const adim = (await t.o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND tur = 'rework' ORDER BY sira LIMIT 1", [kol]))!.id;
      const tip = (await t.o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'EP-T'"))!.id;
      const fasona = await t.istek('planlama', 'POST', `/adimli-emirler/${String(kol)}/is-emirleri/${String(adim)}/rework-adimi`, { ad: 'ORN', operasyonTipiId: tip, surum: await t.surum(kol), kaynak: { tur: 'fason', id: x.firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 });
      assert.equal(fasona.durum, 200, JSON.stringify(fasona.govde));
      const y = kolu(x, kol, adim);
      await t.gidis(y, 2);
      // Elle girilen ürün istasyondadır: dönüş yerini söyler, kişi firmanın yerine taşır.
      const ilk = await t.donusDene(y, 2);
      if (ilk.durum !== 200) {
        const [, adet, yer] = /(\d+) adedini Stok Merkezi'nden (\S+) konumuna/.exec(ilk.govde.mesaj ?? '') ?? [];
        assert.equal(adet, '2', JSON.stringify(ilk.govde));
        const malzemeId = await t.urunNo(x);
        const satir = (await t.o().sahip.tek<{ k: number; p: number }>('SELECT konum_id AS k, parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND miktar >= 2 ORDER BY miktar DESC LIMIT 1', [malzemeId]))!;
        const c = await t.istek('yonetici', 'POST', '/stok/tasima', { malzemeId, kaynakKonumId: satir.k, partiId: satir.p, hedefKonumId: await t.konumNo(yer!), miktar: adet });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        await t.don(y, 2);
      }
      assert.equal(await t.urunAdedi(x), 9);
    });
  }

  for (const once of ['ana iş', 'parti'] as const) test(`firmadaki 9'un 3'ü artık partiye ayrılmaz; önceden ayrılmışsa partinin gidişi de yazılır; önce ${once} döner: ürün 9'u aşmaz`, async () => {
    const x = await t.kur();
    await t.sayOp(x, 10);
    await t.gidis(x, 9);
    await assert.rejects(t.kolAyir(x.k.id, 2, 3), /9 adet fasona gönderildi/);
    const kol = await t.eskiKolAyir(x, 3);
    const y = kolu(x, kol, await t.adimi(kol, 20));
    await t.gidis(y, 3);
    const donusler: [FasonIsi, number][] = once === 'parti' ? [[y, 3], [x, 9]] : [[x, 9], [y, 3]];
    assert.equal((await t.donusDene(...donusler[0]!)).durum, 200);
    assert.equal((await t.donusDene(...donusler[1]!)).durum, 400);
    if (once === 'parti') await t.don(x, 6);
    assert.equal(await t.urunAdedi(x), 9);
  });
});
