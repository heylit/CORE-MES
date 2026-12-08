import type { Db } from '#cekirdek/db.ts';

// Örnek makine terminali (4289, Risk t1-t2): adımın bir andan bu yana yazılmış parçaları makine başına (makinesiz satır null).
// Türden bağımsız toplam: sağlam, hurda, karar bekleyen ve red; düzeltme (eksi) satırları toplamı düşürür.
export interface AdimMakineSayimi { makineId: number | null; adet: number }

export const adimMakineSayimlariGetir = (db: Db, isEmriId: number, baslangic: string): Promise<AdimMakineSayimi[]> =>
  db.sorgu<AdimMakineSayimi>(
    `SELECT makine_id AS "makineId", sum(adet)::int AS adet
       FROM uretim_sayimi
      WHERE is_emri_id = $1 AND zaman >= $2::timestamptz
      GROUP BY makine_id
      ORDER BY makine_id NULLS FIRST`,
    [isEmriId, baslangic],
  );
