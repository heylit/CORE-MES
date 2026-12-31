import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// 5831: ham maddesi sağlam, bir operasyonda takılan ikinci malzemesi şartlı işte sırasız sayım. Ara parçaya şart yazılmaz: yazılsaydı reddedilen parça sonraki
// sayımda onun yerine kullanılabilir ürün olurdu. sartli: 7 ikinci malzemenin şartlı adedi. Beklenen: üründe [serbest, şartlı, bekleyen, kırmızı]. Veriler uydurmadır (ORN-).
describe('şartlı ikinci malzemeyle sırasız sayımda ret ve şart (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = urunHesabiOrtami('stok_sartli_yan_sirasiz');
  const DIZILER: readonly (readonly [number, number, string, readonly number[]])[] = [
    [10, 7, '20+1 10?3 10+1 20+4 30+3 10ret 10+3 20+2 30+4', [0, 4, 0, 3]],
    [10, 7, '20+1 10?3 10+1 20+1 20+3 30+3 10ret 10+3 20+2 30+4', [0, 4, 0, 3]],
    [20, 7, '20+3 30+3 10+3 20+4 10+4 30+4', [0, 7, 0, 0]],
  ];
  const ikinciMalzeme = async (emirId: number, op: number): Promise<number> => {
    const { id } = (await t.o().sahip.tek<{ id: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       SELECT gen_random_uuid()::text, tur, onek, (SELECT max(sira_no) + 1 FROM malzeme_katalog_karti k WHERE k.onek = m.onek), onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id
         FROM malzeme_katalog_karti m WHERE no = $1 RETURNING no::int AS id`, [t.yer.hm]))!;
    await t.o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $3', [emirId, id, op]);
    return id;
  };
  const getir = async (uretimEmriId: number, malzemeId: number, adet: number, kaliteDurumu: KaliteDurumu): Promise<void> => {
    if (adet === 0) return;
    const miktar = String(adet);
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar, konumId: t.yer.depo.konum }] }));
    const { id: partiId } = (await t.o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]))!, { id: kisi } = await t.kisi('yonetici');
    if (kaliteDurumu !== 'serbest') await t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId, hedef: kaliteDurumu, aciklama: 'ORN' }));
    const { teslim } = await t.olur<{ teslim: { id: number; surum: number } }>(t.istek('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId, miktar, statuId: null, partiId, kaliteDurumu, kaynak: { konumId: t.yer.depo.konum }, hedef: { istasyonId: t.yer.freze.id }, uretimEmriId, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    }));
    await t.olur(t.istek('alan', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: miktar }));
  };
  for (const lotlu of [false, true]) for (const [op, sartli, d, beklenen] of DIZILER) test(`OP ${String(op)}'da ${String(sartli)} şartlı: ${d} (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    const e = await t.ac(lotlu ? { lotlu: true } : {}), yan = await ikinciMalzeme(e.id, op);
    await getir(e.id, yan, sartli, 'sartli');
    await getir(e.id, yan, 7 - sartli, 'serbest');
    await t.yurut(e, d);
    const u = await t.o().vt.sorgu<{ k: KaliteDurumu; m: number }>(
      `SELECT b.kalite_durumu AS k, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> ALL($2::int[]) AND b.miktar <> 0 GROUP BY 1`, [e.id, [t.yer.hm, yan]]);
    assert.deepEqual((['serbest', 'sartli', 'karar_bekliyor', 'red'] as const).map((k) => u.find((x) => x.k === k)?.m ?? 0), beklenen);
  });
});
