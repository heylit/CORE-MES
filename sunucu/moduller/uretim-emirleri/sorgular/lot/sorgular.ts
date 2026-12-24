import type { Db } from '#cekirdek/db.ts';

// 4620 D7a: üretim lotunun (stok refakat partisi) sağlam sayımı artıda kalan adımları; lot başına rota sırası en büyük olan.
// Emir dizini için emirler de verilir (sayım satırı emre göre dizinlidir).
export interface LotSonAdimiHam { refakatPartisiId: number; isEmriId: number; sira: number; opNo: number; ad: string }
export const lotlarinSonAdimi = (db: Db, emirler: readonly number[], refakatIdler: readonly number[]): Promise<LotSonAdimiHam[]> =>
  db.sorgu(`SELECT DISTINCT ON (s.refakat_partisi_id) s.refakat_partisi_id AS "refakatPartisiId", i.id AS "isEmriId", i.sira, i.op_no AS "opNo", i.ad
      FROM (SELECT refakat_partisi_id, is_emri_id FROM uretim_sayimi
             WHERE emir_id = ANY($1::int[]) AND refakat_partisi_id = ANY($2::int[]) AND tur = 'saglam' AND is_emri_id IS NOT NULL
             GROUP BY refakat_partisi_id, is_emri_id HAVING sum(adet) > 0) s
      JOIN uretim_emirleri_is_emri i ON i.id = s.is_emri_id
     ORDER BY s.refakat_partisi_id, i.sira DESC, i.op_no DESC`, [emirler, refakatIdler]);
// Adımda lotlara yazılmış sağlam (5020).
export const adimdakiLotSayimlari = (db: Db, emirler: readonly number[], opNo: number): Promise<{ refakatPartisiId: number; saglam: number }[]> =>
  db.sorgu(`SELECT s.refakat_partisi_id AS "refakatPartisiId", sum(s.adet)::int AS saglam FROM uretim_sayimi s JOIN uretim_emirleri_is_emri i ON i.id = s.is_emri_id
     WHERE s.emir_id = ANY($1::int[]) AND i.op_no = $2 AND s.tur = 'saglam' AND s.refakat_partisi_id IS NOT NULL
     GROUP BY 1 HAVING sum(s.adet) > 0 ORDER BY 1`, [emirler, opNo]);
