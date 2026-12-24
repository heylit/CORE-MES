import type { Db } from '#cekirdek/db.ts';

// 5010: emre elle verilen malzemenin bölünen işe geçen payı (stok_elle_payi). Satır değişmez; geri dönüş ters satırdır (geri).
export interface EllePayiHam { kaynakEmirId: number; hedefEmirId: number; malzemeId: number; statuId: number | null; geri: boolean; miktar: string }
export const ellePaylari = (db: Db, emirIdler: readonly number[], malzemeId: number | null = null): Promise<EllePayiHam[]> => db.sorgu(
  `SELECT kaynak_emir_id AS "kaynakEmirId", hedef_emir_id AS "hedefEmirId", malzeme_id AS "malzemeId", statu_id AS "statuId", geri, sum(miktar)::text AS miktar
     FROM stok_elle_payi WHERE (kaynak_emir_id = ANY($1::int[]) OR hedef_emir_id = ANY($1::int[])) AND ($2::int IS NULL OR malzeme_id = $2)
    GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 3, 4, 5`, [[...emirIdler], malzemeId]);
export const ellePayiYaz = (
  db: Db, p: { malzemeId: number; statuId: number | null; kaynakEmirId: number; hedefEmirId: number; miktar: string; geri: boolean; neden: string; kisiId: number },
): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_elle_payi (malzeme_id, statu_id, kaynak_emir_id, hedef_emir_id, miktar, geri, neden, kisi_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [p.malzemeId, p.statuId, p.kaynakEmirId, p.hedefEmirId, p.miktar, p.geri, p.neden, p.kisiId]);
// Emirlere elle verilmiş (iş emirsiz, geri alınmamış üretime sarf) ya da pay olarak geçmiş malzemeler.
export const elleMalzemeleri = (db: Db, emirIdler: readonly number[]): Promise<{ emirId: number; malzemeId: number }[]> => db.sorgu(
  `SELECT h.uretim_emri_id AS "emirId", h.malzeme_id AS "malzemeId" FROM stok_hareketi h
    WHERE h.uretim_emri_id = ANY($1::int[]) AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.is_emri_id IS NULL AND h.kaynak_statu_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
   UNION SELECT hedef_emir_id, malzeme_id FROM stok_elle_payi WHERE hedef_emir_id = ANY($1::int[]) ORDER BY 1, 2`, [[...emirIdler]]);
// Emir ve malzeme başına hammadde hâlindeki net pay: gelen eksi giden. Planlamanın "emre verilen" okumaları bunu ekler; hareket (maliyet, sarf fişi) değişmez.
export const emirlerinEllePayi = (db: Db, emirIdler: readonly number[]): Promise<{ emirId: number; malzemeId: number; miktar: string }[]> => db.sorgu(
  `SELECT x.emir AS "emirId", x.malzeme_id AS "malzemeId", sum(x.m)::text AS miktar FROM (
     SELECT hedef_emir_id AS emir, malzeme_id, miktar AS m FROM stok_elle_payi WHERE hedef_emir_id = ANY($1::int[]) AND statu_id IS NULL
     UNION ALL SELECT kaynak_emir_id, malzeme_id, -miktar FROM stok_elle_payi WHERE kaynak_emir_id = ANY($1::int[]) AND statu_id IS NULL) x
    GROUP BY 1, 2 HAVING sum(x.m) <> 0 ORDER BY 1, 2`, [[...emirIdler]]);
