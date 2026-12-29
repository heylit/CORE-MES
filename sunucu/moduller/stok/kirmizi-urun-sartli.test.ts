import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

describe('5398: şartlı kabul edilmiş malzemeden yapılmış parça (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { ac, alindi, basla, emirAc, gonder, kapat, o, op10, say, sorulan, yeniFreze } = uygunsuzlukKarariOrtami('kirmizi_urun_sartli');
  const kalite = async (parti: number): Promise<Record<string, number>> => Object.fromEntries((await o().vt.sorgu<{ q: string; m: number }>(
    'SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1 HAVING sum(miktar) <> 0', [parti])).map((x) => [x.q, x.m]));
  test('uygunsuzluk kapanınca ürün şartlı kalır, serbest olmaz', async () => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 });
    await op10(e, 20);
    await alindi(await gonder(e, 20), 20);
    await basla(e.id);
    const kisi = (await o().sahip.tek<{ id: number }>('SELECT min(id) AS id FROM kisi'))!.id;
    for (const b of await o().vt.sorgu<{ konumId: number; statuId: number | null; malzemeId: number; miktar: string }>(
      `SELECT konum_id AS "konumId", statu_id AS "statuId", malzeme_id AS "malzemeId", miktar::text AS miktar FROM stok_bakiye WHERE parti_id = $1 AND kalite_durumu = 'serbest' AND miktar > 0`, [e.parti])) {
      await o().vt.tx((db) => kaliteDegistir(db, kisi, { ...b, partiId: e.parti, kaynak: 'serbest', hedef: 'sartli', miktar: BigInt(Math.round(Number(b.miktar) * 1000)), uretimEmriId: null, aciklama: 'ORN şartlı kabul' }));
    }
    await ac('orn-sartli', e.parti);
    await say(e.id, 5);
    const urun = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE uretim_emri_id = $1 AND id <> $2', [e.id, e.parti]))!.id;
    assert.deepEqual(await kalite(urun), { red: 5 });
    await kapat('orn-sartli', 'Tamir (müşteri onaylı)', (await sorulan('orn-sartli')).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })));
    assert.deepEqual([await kalite(urun), await kalite(e.parti)], [{ sartli: 5 }, { sartli: 35 }]);
  });
});
