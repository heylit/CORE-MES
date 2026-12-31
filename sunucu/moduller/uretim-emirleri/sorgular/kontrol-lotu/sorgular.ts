import type { Db } from '#cekirdek/db.ts';

export interface KontrolLotuSatiri { isEmriId: number; no: number; adet: number }
export const acikKontrolLotlari = (db: Db, isEmriIdleri: readonly number[]): Promise<(KontrolLotuSatiri & { uretimEmriId: number })[]> =>
  isEmriIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT l.is_emri_id AS "isEmriId", i.uretim_emri_id AS "uretimEmriId", l.lot_no AS no, l.adet
       FROM uretim_emirleri_kontrol_lotu l JOIN uretim_emirleri_is_emri i ON i.id = l.is_emri_id
      WHERE l.is_emri_id = ANY($1::int[]) AND l.kapandi IS NULL ORDER BY l.is_emri_id, l.lot_no`, [[...isEmriIdleri]]);

// Kapanmış lotlar dahil: numara yeniden kullanılmaz.
export const kontrolLotuNolari = async (db: Db, isEmriId: number): Promise<number[]> =>
  (await db.sorgu<{ no: number }>('SELECT lot_no AS no FROM uretim_emirleri_kontrol_lotu WHERE is_emri_id = $1', [isEmriId])).map((x) => x.no);

export const kontrolLotuAc = (db: Db, y: KontrolLotuSatiri & { kisiId: number }): Promise<unknown> =>
  db.sorgu('INSERT INTO uretim_emirleri_kontrol_lotu (is_emri_id, lot_no, adet, acan_id) VALUES ($1, $2, $3, $4)', [y.isEmriId, y.no, y.adet, y.kisiId]);

// Adedi biten lot kapanır.
export const kontrolLotuAdediYaz = (db: Db, y: KontrolLotuSatiri): Promise<unknown> => db.sorgu(
  `UPDATE uretim_emirleri_kontrol_lotu SET adet = $3::int, kapandi = CASE WHEN $3::int = 0 THEN now() END
    WHERE is_emri_id = $1 AND lot_no = $2 AND kapandi IS NULL`, [y.isEmriId, y.no, y.adet]);

export const kontrolLotlariniKapat = (db: Db, isEmriId: number): Promise<unknown> =>
  db.sorgu('UPDATE uretim_emirleri_kontrol_lotu SET kapandi = now() WHERE is_emri_id = $1 AND kapandi IS NULL', [isEmriId]);

export const kontrolLotuHatalilari = (db: Db, isEmriIdleri: readonly number[]): Promise<KontrolLotuSatiri[]> =>
  isEmriIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT is_emri_id AS "isEmriId", kontrol_lotu_no AS no, sum(adet)::int AS adet FROM uretim_emirleri_hatali_kaydi
      WHERE is_emri_id = ANY($1::int[]) AND kontrol_lotu_no IS NOT NULL AND iptal_zamani IS NULL GROUP BY is_emri_id, kontrol_lotu_no`, [[...isEmriIdleri]]);

// Operasyonda sayım ya da hatalı kaydı hiç yazılmış mı; toplamı sıfırlanmış sayım ve iptal edilmiş hatalı kaydı da kayıttır.
export const adimKaydiVarMi = async (db: Db, isEmriId: number): Promise<boolean> =>
  (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM uretim_sayimi WHERE is_emri_id = $1)
         OR EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi WHERE is_emri_id = $1) AS var`, [isEmriId]))?.var === true;
