import type { Db } from '#cekirdek/db.ts';

// 4322 a (Risk x4): telafinin kaynağı kök emirdir. Kök: emirden yukarı, üstü dağıtım kaydı (ust_kayit) olmayan sürece çıkılır;
// dağıtım kaydının partisi kendi başına kaynaktır (kayıt üretmez), hatalı kolu ise kolun açıldığı emre çıkar.
export async function telafiKoku(db: Db, emirId: number): Promise<number | null> {
  const r = await db.tek<{ id: number }>(
    `WITH RECURSIVE yol AS (
       SELECT e.id, e.ust_emir_id, 0 AS derinlik FROM uretim_emri e WHERE e.id = $1
       UNION ALL
       SELECT u.id, u.ust_emir_id, y.derinlik + 1 FROM yol y JOIN uretim_emri u ON u.id = y.ust_emir_id WHERE NOT u.ust_kayit AND y.derinlik < 50
     )
     SELECT id FROM yol ORDER BY derinlik DESC LIMIT 1`, [emirId]);
  return r?.id ?? null;
}

export interface TelafiSayimi { hurda: number; red: number; onceki: number }
// Kökün ve kollarının (kökten aşağı, dağıtım kaydı olmayan alt emirler) kararlı hurda ve red adedi; kökün iptal olmayan telafileri.
export async function telafiSayimi(db: Db, kokId: number): Promise<TelafiSayimi> {
  const r = await db.tek<TelafiSayimi>(
    `WITH RECURSIVE agac AS (
       SELECT id FROM uretim_emri WHERE id = $1
       UNION
       SELECT a.id FROM uretim_emri a JOIN agac ON a.ust_emir_id = agac.id WHERE NOT a.ust_kayit
     )
     SELECT COALESCE(sum(h.adet) FILTER (WHERE h.karar = 'hurda'), 0)::int AS hurda,
            COALESCE(sum(h.adet) FILTER (WHERE h.karar = 'red'), 0)::int AS red,
            (SELECT COALESCE(sum(t.adet), 0)::int FROM uretim_emri t WHERE t.telafi_kaynak_emir_id = $1 AND t.durum <> 'iptal') AS onceki
       FROM uretim_emirleri_hatali_kaydi h WHERE h.uretim_emri_id IN (SELECT id FROM agac) AND h.iptal_zamani IS NULL`, [kokId]);
  return r ?? { hurda: 0, red: 0, onceki: 0 };
}

export interface TelafiEmriSatiri { id: number; emirNo: string; adet: number; durum: string }
export function kokunTelafileri(db: Db, kokId: number): Promise<TelafiEmriSatiri[]> {
  return db.sorgu<TelafiEmriSatiri>(
    `SELECT id, emir_no AS "emirNo", adet, durum FROM uretim_emri WHERE telafi_kaynak_emir_id = $1 ORDER BY id`, [kokId]);
}
