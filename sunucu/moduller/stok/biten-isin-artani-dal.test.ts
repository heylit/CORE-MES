import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirDurumlari } from '../uretim-emirleri/disari.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5219: biten-isin-artani.test.ts'in dallı ve elle malzemeli işi. Veriler uydurmadır.
describe('stok: biten işin artanı, dallı ve elle malzemeli iş (gerçek PostgreSQL)', { timeout: 120_000 }, () => {
  const t = fasonOrtami('stok_biten_artan_dal');
  const { o, adimi, dagit, donusYazildi, gidis, isKur, say } = t;
  // Dal A: OP 10, sonra OP 15 (ikinci partide fasonda); dal B: OP 20; ikisi OP 30'da birleşir. Parça başına 5 kg.
  const dalli = async (hazirla: (x: FasonIsi) => Promise<unknown>) => {
    const x = await isKur({ kontrol: 'rota', fasonOp: 15, stok: '90', adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 15, dal: 'A', oncul: [10] }, { op: 20, dal: 'B', oncul: [], ham: '5' }, { op: 30, oncul: [15, 20] }] });
    await hazirla(x);
    await say(x.k.id, 9, 0, 10);
    const [p1, p2] = await dagit(x.k.id, [5, 4]) as [number, number];
    await say(p1, 1, 0, 20);
    await say(p2, 4, 0, 20);
    await o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, termin_gun = NULL, fason_firmasiz = false, ayar_suresi_dk = 1, birim_sure_dk = 1, makine_id = (SELECT makine_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20),
        istasyon_id = (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20) WHERE uretim_emri_id = $1 AND op_no = 15`, [p1]);
    return { x, p1, y: { ...x, isEmriId: await adimi(p2, 15) } };
  };
  const satirlar = async (x: FasonIsi) => (await o().sahip.sorgu<{ y: string; h: number; l: boolean; m: number }>(
    `SELECT CASE WHEN k.firma_id IS NOT NULL THEN 'firma' ELSE k.tur END AS y, split_part(s.kaynak_adim, '-o', 2)::int AS h, b.parti_id IS NOT NULL AS l, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
       JOIN recete_rota_statu s ON s.id = b.statu_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3 ORDER BY 2, 1, 3 DESC`, [x.k.ham])).map((r) => [r.h, r.y, r.l ? 'lot' : 'lotsuz', r.m]);
  for (const donusler of [[6], [3, 3]]) test(`kabul 11: dallı işte dalın artanı aynı dalın eksisini kapatır, öteki dalın parçası durur (dönüş ${donusler.join(' + ')})`, async () => {
    const { x, p1, y } = await dalli((i) => o().sahip.sorgu(
      `WITH p AS (INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, 'ORN-LOT-' || $1::int) RETURNING id) UPDATE stok_bakiye SET parti_id = (SELECT id FROM p) WHERE malzeme_id = $1`, [i.k.ham, t.yonetici()]));
    assert.equal(await gidis(y, 6, { engelOnayi: true }), 0);
    for (const n of donusler) await donusYazildi(y, n);
    assert.deepEqual(await satirlar(x), [[10, 'istasyon', 'lot', 25], [10, 'istasyon', 'lotsuz', -10], [10, 'kabul', 'lotsuz', 10], [15, 'kabul', 'lot', 20], [20, 'istasyon', 'lot', 25]]);
    await say(p1, 1, 0, 15);
    await say(p1, 1, 0, 30);
    assert.deepEqual([(await emirDurumlari(o().vt, [p1])).get(p1), await satirlar(x)], ['bitti', [[10, 'istasyon', 'lot', 10], [10, 'kabul', 'lot', 10], [15, 'kabul', 'lot', 20], [20, 'istasyon', 'lot', 20]]]);
  });
  test('kabul 11: malzemesi elle verilmiş işte bitiş yazılır, stokta olmayan artan eksiyi kapatmaz', async () => {
    const { x, p1, y } = await dalli((i) => t.verildi(i.k, '90'));
    assert.equal(await gidis(y, 6, { engelOnayi: true }), 0);
    await donusYazildi(y, 6);
    assert.deepEqual(await satirlar(x), [[10, 'istasyon', 'lotsuz', -10], [10, 'kabul', 'lotsuz', 10], [15, 'kabul', 'lotsuz', 20]]);
    await say(p1, 1, 0, 15);
    await say(p1, 1, 0, 30);
    assert.deepEqual([(await emirDurumlari(o().vt, [p1])).get(p1), await satirlar(x)], ['bitti', [[10, 'istasyon', 'lotsuz', -10], [10, 'kabul', 'lotsuz', 10], [15, 'kabul', 'lotsuz', 20]]]);
  });
});
