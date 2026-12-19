import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// 4620: üretim lotu = numaralı refakat partisi (lot_no dolu). Eski kartlar (lot_no boş) bu listeye girmez.
export interface UretimLotuHam {
  id: number; lotNo: string; kokLotNo: string | null; uretimEmriId: number; malzemeId: number; kaynakLotNo: string | null;
  mamulRevizyonu: string | null; adet: number | null; durum: 'acik' | 'iptal'; kayitZamani: string;
}
export const uretimLotlariListe = (db: Db, sinir: number): Promise<UretimLotuHam[]> =>
  db.sorgu(`SELECT r.id, r.lot_no AS "lotNo", k.lot_no AS "kokLotNo", r.uretim_emri_id AS "uretimEmriId", r.malzeme_id AS "malzemeId",
      p.lot_no AS "kaynakLotNo", r.mamul_revizyonu AS "mamulRevizyonu", r.adet, r.durum, ${zamanMetni('r.kayit_zamani')} AS "kayitZamani"
    FROM stok_refakat_partisi r
    LEFT JOIN stok_refakat_partisi k ON k.id = r.kok_refakat_partisi_id
    LEFT JOIN stok_parti p ON p.id = r.parti_id
    WHERE r.lot_no IS NOT NULL
    ORDER BY r.kayit_zamani DESC, r.id DESC
    LIMIT $1`, [sinir]);
