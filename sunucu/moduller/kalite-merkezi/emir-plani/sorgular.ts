import type { Db } from '#cekirdek/db.ts';

export interface EmirPlaniSatiri {
  id: number; uretimEmriId: number; isEmriId: number | null; opNo: number; operasyonId: number | null; kurallar: unknown; surum: number; guncelleyenId: number; guncellendi: Date;
}
const SUTUNLAR = `id, uretim_emri_id AS "uretimEmriId", is_emri_id AS "isEmriId", op_no AS "opNo", operasyon_id AS "operasyonId", kurallar, surum,
  guncelleyen_id AS "guncelleyenId", guncellendi`;

export const adimPlanlari = (db: Db, isEmriIdleri: readonly number[]): Promise<EmirPlaniSatiri[]> =>
  db.sorgu(`SELECT ${SUTUNLAR} FROM kalite_merkezi_emir_plani WHERE is_emri_id = ANY($1::int[])`, [isEmriIdleri]);

// Adımı silinmiş ama kuralı duran planlar, yeniden eskiye; emir verilmezse hepsi.
export const bostaPlanlar = (db: Db, uretimEmriId: number | null = null): Promise<EmirPlaniSatiri[]> =>
  db.sorgu(
    `SELECT ${SUTUNLAR} FROM kalite_merkezi_emir_plani WHERE is_emri_id IS NULL AND kurallar IS NOT NULL AND ($1::int IS NULL OR uretim_emri_id = $1) ORDER BY id DESC`,
    [uretimEmriId],
  );

export const planEkle = (
  db: Db, g: { uretimEmriId: number; isEmriId: number; opNo: number; operasyonId: number | null; kurallar: unknown; kisiId: number },
): Promise<{ surum: number } | null> =>
  db.tek(
    `INSERT INTO kalite_merkezi_emir_plani (uretim_emri_id, is_emri_id, op_no, operasyon_id, kurallar, guncelleyen_id) VALUES ($1, $2, $3, $4, $5::jsonb, $6)
     ON CONFLICT (is_emri_id) DO NOTHING RETURNING surum`,
    [g.uretimEmriId, g.isEmriId, g.opNo, g.operasyonId, JSON.stringify(g.kurallar), g.kisiId],
  );

// kurallar null: parçanın planına dönüldü. Adımı silinmiş plan yazılınca bugünkü adımına bağlanır.
export const planGuncelle = (db: Db, g: { id: number; surum: number; isEmriId: number; kurallar: unknown; kisiId: number }): Promise<{ surum: number } | null> =>
  db.tek(
    `UPDATE kalite_merkezi_emir_plani SET kurallar = $3::jsonb, is_emri_id = $4, surum = surum + 1, guncelleyen_id = $5, guncellendi = now()
      WHERE id = $1 AND surum = $2 RETURNING surum`,
    [g.id, g.surum, g.kurallar === null ? null : JSON.stringify(g.kurallar), g.isEmriId, g.kisiId],
  );
