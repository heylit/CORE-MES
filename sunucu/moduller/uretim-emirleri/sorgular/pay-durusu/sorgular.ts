import type { Db } from '#cekirdek/db.ts';

// Bölünmüş adımda duran makinenin (kişiye verilen payda kişinin) duruşu (5445). Adım çalışmaktan çıkınca ve emir kapanınca açık duruşu
// veritabanı kapatır (uretim_emirleri_pay_durusu_kapat_adim ve _emir).
export interface PayDurusuYeri { makineId: number | null; kisiId: number }
export type AcikPayDurusu = PayDurusuYeri & { id: number; isEmriId: number; olayId: number | null };

export function payDurusuAc(
  db: Db, d: PayDurusuYeri & { emirId: number; isEmriId: number; istasyonId: number; durusNedeniId: number; an: string; olayId: number | null },
): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO uretim_emirleri_pay_durusu (uretim_emri_id, is_emri_id, istasyon_id, makine_id, durus_nedeni_id, kisi_id, baslangic, olay_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8)
     ON CONFLICT (is_emri_id, COALESCE(makine_id, 0), (CASE WHEN makine_id IS NULL THEN kisi_id ELSE 0 END)) WHERE bitis IS NULL DO NOTHING`,
    [d.emirId, d.isEmriId, d.istasyonId, d.makineId, d.durusNedeniId, d.kisiId, d.an, d.olayId],
  );
}

// Verilen makinelerin ve makinesiz çalışan kişilerin açık duruşları biter.
export function payDuruslariniKapat(db: Db, isEmriId: number, yer: { makineIdleri: readonly number[]; kisiIdleri: readonly number[] }, an: string): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emirleri_pay_durusu SET bitis = GREATEST(baslangic, $4::timestamptz)
      WHERE is_emri_id = $1 AND bitis IS NULL AND (makine_id = ANY($2::int[]) OR (makine_id IS NULL AND kisi_id = ANY($3::int[])))`,
    [isEmriId, [...yer.makineIdleri], [...yer.kisiIdleri], an],
  );
}

export const acikPayDuruslari = (db: Db, isEmriIdleri: readonly number[]): Promise<AcikPayDurusu[]> =>
  db.sorgu<AcikPayDurusu>(
    'SELECT id, is_emri_id AS "isEmriId", makine_id AS "makineId", kisi_id AS "kisiId", olay_id AS "olayId" FROM uretim_emirleri_pay_durusu WHERE is_emri_id = ANY($1::int[]) AND bitis IS NULL ORDER BY id',
    [[...isEmriIdleri]],
  );
