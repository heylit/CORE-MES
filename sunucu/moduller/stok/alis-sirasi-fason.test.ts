// 5511: firmaya giden ve firmadan dönen parçada girdinin sırası. Adetler [serbest, bekleyen, red].
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { alisSirasiOrtami, DUZENLER } from './alis-sirasi-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { teslimYaz } from './servis/ortak.ts';

describe('5511 fasonda girdinin sırası (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = alisSirasiOrtami('stok_alis_sirasi_fason');
  const { adimaBasla, dondu, op10, op20, yurut } = t;
  const gidis = async (e: Emir, adet: number): Promise<number> =>
    (await t.istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(await t.isEmriNo(e.id, 20))}/fason-gidis`, { adet })).durum;
  // OP 10 parçasının istasyonda duranı ve firmaya çıkanı.
  const yerleri = async (): Promise<number[][]> => {
    const s = await t.o().vt.sorgu<{ yer: boolean; q: string; m: number }>(
      "SELECT k.tur = 'istasyon' AS yer, b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.statu_id = $2 GROUP BY 1, 2", [t.yer.hm, t.statu.get(10)]);
    return [true, false].map((yer) => ['serbest', 'karar_bekliyor', 'red'].map((q) => s.find((x) => x.yer === yer && x.q === q)?.m ?? 0));
  };

  for (const duzen of DUZENLER.filter((d) => d.is.ayri === undefined)) {
    test(`S24: firmaya yalnız sağlam parça gider, reddedilen istasyonda kalır (${duzen.ad})`, async () => {
      const e = await t.isAc(duzen, { fason: await t.fasonFirma() });
      await yurut(e, '10?4 10ret 10+16');
      assert.deepEqual([await gidis(e, 17), await yerleri()], [409, [[16, 0, 4], [0, 0, 0]]]);
      assert.deepEqual([await gidis(e, 16), await yerleri()], [200, [[0, 0, 4], [16, 0, 0]]]);
      await dondu(e.id, 10);
      await dondu(e.id, 6);
      assert.deepEqual([await op10(), await op20()], [[0, 0, 4], [0, 16, 0]]);
    });
    test(`S36: dönüşünün bir kısmı reddedilmiş ve bekleyen parçadan sonraki operasyon önce sağlamı alır (${duzen.ad})`, async () => {
      const e = await t.isAc(duzen, { fason: await t.fasonFirma() });
      await yurut(e, '10+16');
      assert.equal(await gidis(e, 16), 200);
      await dondu(e.id, 10);
      await dondu(e.id, 6);
      await t.girisKarari(e.id, { serbest: 10, red: 3 });
      // Sağlamı mal kabulde, kalanı karantinada duran parça sonraki operasyonun istasyonuna taşınır; kırmızısı önce.
      for (const [kaliteDurumu, adet] of [['red', 3], ['karar_bekliyor', 3], ['serbest', 10]] as const) {
        const konumId = await t.ekle('SELECT konum_id::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = $3', [t.yer.hm, t.statu.get(20), kaliteDurumu]);
        if (kaliteDurumu === 'serbest') { await t.alindi(await t.gonder(e, adet, { statuId: t.statu.get(20)!, kaliteDurumu, kaynak: { konumId } }), adet); continue; }
        // Kararsız ve kırmızı parça karantinadan elle gönderilmez (5829); yol kural gelmeden yazılmış teslimdir.
        const { id: gonderen } = await t.kisi('yonetici'), partiId = await t.ekle('SELECT parti_id::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = $3', [t.yer.hm, t.statu.get(20), kaliteDurumu]);
        const id = await t.tx((db) => teslimYaz(db, {
          no: `ORN-${randomUUID().slice(0, 8)}`, kaynakKimligi: randomUUID(), malzemeId: t.yer.hm, miktar: String(adet), partiId, statuId: t.statu.get(20)!, kaliteDurumu, kaynakKonumId: konumId, hedefKonumId: t.yer.freze.konum,
          uretimEmriId: e.id, istekId: null, aciklama: null, gonderenKisiId: gonderen, aliciKisiId: null, itirazSonu: null }));
        await t.olur(t.istek('alan', 'POST', `/stok/teslimler/${String(id)}/teslim-al`, { surum: 1, alinan: String(adet) }));
      }
      assert.deepEqual(await op20(), [10, 3, 3]);
      await adimaBasla(e, 30);
      await yurut(e, '30+9');
      assert.deepEqual([await op20(), await t.urun(e)], [[1, 3, 3], [9, 0, 0]]);
      await yurut(e, '30h2');
      assert.deepEqual([await op20(), await t.urun(e)], [[0, 2, 3], [9, 0, 0]]);
    });
  }
  test('S27: defter ve parça geçişi tutar', () => t.tutarli(false));
});
