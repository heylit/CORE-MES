import type { Db } from '#cekirdek/db.ts';
import { ISO, NULLU_ISO } from '../ortak/sorgular.ts';

// Hazırlık duruşu (5344): iş başlamadan önce, hazırlık sürerken duran süre. Üretim olaylarından ayrıdır; iş hazırlıktan çıkınca açık duruşu
// veritabanı kapatır (uretim_emirleri_hazirlik_durusu_kapat_adim ve _emir).
export interface HazirlikDurusuSatiri { id: number; isEmriId: number | null; durusNedeniId: number; istasyonId: number; kisiId: number; baslangic: string; bitis: string | null }

// Açık duruş varsa yeni satır yazılmaz (aynı anda iki cihaz): null döner.
export function hazirlikDurusuAc(
  db: Db, d: { emirId: number; isEmriId: number | null; istasyonId: number; makineId: number | null; durusNedeniId: number; kisiId: number; an: string },
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_hazirlik_durusu (uretim_emri_id, is_emri_id, istasyon_id, makine_id, durus_nedeni_id, kisi_id, baslangic)
     VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz)
     ON CONFLICT (uretim_emri_id, COALESCE(is_emri_id, 0)) WHERE bitis IS NULL DO NOTHING RETURNING id`,
    [d.emirId, d.isEmriId, d.istasyonId, d.makineId, d.durusNedeniId, d.kisiId, d.an],
  );
}

export function hazirlikDurusuKapat(db: Db, emirId: number, isEmriId: number | null, an: string): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE uretim_emirleri_hazirlik_durusu SET bitis = GREATEST(baslangic, $3::timestamptz)
      WHERE uretim_emri_id = $1 AND is_emri_id IS NOT DISTINCT FROM $2::int AND bitis IS NULL RETURNING id`,
    [emirId, isEmriId, an],
  );
}

export function acikHazirlikDurusu(db: Db, emirId: number, isEmriId: number | null): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    'SELECT id FROM uretim_emirleri_hazirlik_durusu WHERE uretim_emri_id = $1 AND is_emri_id IS NOT DISTINCT FROM $2::int AND bitis IS NULL', [emirId, isEmriId],
  );
}

// Adımların süren hazırlık duruşları (terminal paketi ve listeler); duruşu olmayan adım satır vermez.
export function acikHazirlikDuruslariGetir(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; durusNedeniId: number; makineId: number | null; baslangic: string }[]> {
  return db.sorgu(
    `SELECT is_emri_id AS "isEmriId", durus_nedeni_id AS "durusNedeniId", makine_id AS "makineId", ${ISO('baslangic')} AS baslangic
       FROM uretim_emirleri_hazirlik_durusu WHERE is_emri_id = ANY($1::int[]) AND bitis IS NULL`,
    [[...isEmriIdleri]],
  );
}

export function hazirlikDuruslariGetir(db: Db, isEmriIdleri: readonly number[]): Promise<HazirlikDurusuSatiri[]> {
  return db.sorgu<HazirlikDurusuSatiri>(
    `SELECT id, is_emri_id AS "isEmriId", durus_nedeni_id AS "durusNedeniId", istasyon_id AS "istasyonId", kisi_id AS "kisiId", ${ISO('baslangic')} AS baslangic, ${NULLU_ISO('bitis')} AS bitis
       FROM uretim_emirleri_hazirlik_durusu WHERE is_emri_id = ANY($1::int[]) ORDER BY baslangic, id`,
    [[...isEmriIdleri]],
  );
}
