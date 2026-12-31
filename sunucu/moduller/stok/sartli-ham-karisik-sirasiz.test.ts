import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// 5831: sırasız sayımda ürünün şartlısı, işin aldığı şartlı malzemenin adedidir: ne eksik (şart kaybolmaz) ne fazla (sağlam parça şartlı olmaz).
// sartli: 7 parçalık malzemenin şartlı kabul edilmiş adedi, kalanı sağlamdır. Beklenen: üründe [serbest, şartlı, karar bekleyen, kırmızı]. Veriler uydurmadır (ORN-).
describe('şartlı malzemeyle sırasız sayımda ürünün şartı (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = urunHesabiOrtami('stok_sartli_karisik_sirasiz');
  const HALLER = ['serbest', 'sartli', 'karar_bekliyor', 'red'] as const;
  const DIZILER: readonly (readonly [number, string, readonly number[]])[] = [
    [7, '10?2 30+2 20+3 20+1 30+3 10+3 30+2 20+3 10+2 10onay', [0, 7, 0, 0]],
    [7, '10?3 10ret 30+1 30+2 10+2 20+2 20+1 20+3 30+1 10+2 20+1 30+3', [0, 4, 0, 3]],
    [7, '20+3 10+3 30h1 30+3 20+4 10+4 30+3', [0, 6, 0, 0]],
    [7, '10+3 10-1 20+3 30+1 10+3 20+2 30+4 10+2 20+2 30+2', [0, 7, 0, 0]],
    [1, '10+1 30+1 30+3 10+3 10+3 30+2 20+2 30+1 20+5', [6, 1, 0, 0]],
    [4, '10+1 30+2 10+2 10+2 10+2 20+1 30+2 30+3 20+6', [3, 4, 0, 0]],
    [5, '10?1 10+2 10+1 30+2 30+3 10+3 30+1 20+3 20+1 20+3 30+1 10onay', [2, 5, 0, 0]],
  ];
  const urunu = async (e: Emir): Promise<number[]> => {
    const u = await t.o().vt.sorgu<{ k: KaliteDurumu; m: number }>(
      `SELECT b.kalite_durumu AS k, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.miktar <> 0 GROUP BY 1`, [e.id, t.yer.hm]);
    return HALLER.map((k) => u.find((x) => x.k === k)?.m ?? 0);
  };
  for (const lotlu of [false, true]) for (const [sartli, d, beklenen] of DIZILER) test(`${String(sartli)} şartlı: ${d} (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    const e = await t.ac(lotlu ? { lotlu: true } : {});
    await t.hamHali(e, 'sartli', sartli);
    await t.hamKalsin(e, 7 - sartli);
    await t.yurut(e, d);
    assert.deepEqual(await urunu(e), beklenen);
  });
  for (const lotlu of [false, true]) test(`kalitenin üründen kaldırdığı şart sonraki sayımda geri gelmez (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    const e = await t.ac(lotlu ? { lotlu: true } : {});
    await t.hamHali(e, 'sartli', 7);
    await t.hamKalsin(e, 0);
    await t.yurut(e, '30+3 20+7 10+7');
    assert.deepEqual(await urunu(e), [0, 3, 0, 0]);
    const { id } = await t.kisi('yonetici'), [yer] = await t.o().vt.sorgu<{ partiId: number; konumId: number }>(
      "SELECT b.parti_id::int AS \"partiId\", b.konum_id::int AS \"konumId\" FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.kalite_durumu = 'sartli' AND b.miktar > 0", [e.id, t.yer.hm]);
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: yer!.partiId, hedef: 'serbest', aciklama: 'ORN karar', satirlar: [{ konumId: yer!.konumId, statuId: null, kaliteDurumu: 'sartli', miktar: '2' }] }));
    assert.deepEqual(await urunu(e), [2, 1, 0, 0]);
    await t.yurut(e, '30+4');
    assert.deepEqual(await urunu(e), [2, 5, 0, 0]);
  });
});
