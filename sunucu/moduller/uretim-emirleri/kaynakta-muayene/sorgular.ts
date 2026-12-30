import type { Db } from '#cekirdek/db.ts';
import { ISO } from '../sorgular/ortak/sorgular.ts';

// 5526: kaynağında muayenenin kararları, geri almaları ve randevuları. Üç tablo da yalnız ekler.
export interface MuayeneKararYazisi {
  isEmriId: number; kararNo: number; saglam: number; red: number; muayeneEden: string; kurulus: string | null; muayeneTarihi: string;
  aciklama: string | null; hataliKaydiId: number | null; kisiId: number; an: string;
}
export function kararYaz(db: Db, k: MuayeneKararYazisi): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO uretim_emirleri_muayene_onayi (is_emri_id, karar_no, saglam, red, muayene_eden, kurulus, muayene_tarihi, aciklama, hatali_kaydi_id, kisi_id, zaman)
     VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10, $11::timestamptz)`,
    [k.isEmriId, k.kararNo, k.saglam, k.red, k.muayeneEden, k.kurulus, k.muayeneTarihi, k.aciklama, k.hataliKaydiId, k.kisiId, k.an]);
}

export interface MuayeneKararKaydi {
  id: number; isEmriId: number; kararNo: number; saglam: number; red: number; muayeneEden: string | null; kurulus: string | null; muayeneTarihi: string | null;
  aciklama: string | null; hataliKaydiId: number | null; kisiId: number; zaman: string; geriNeden: string | null; geriKisiId: number | null; geriZaman: string | null;
}
const KARAR = `o.id, o.is_emri_id AS "isEmriId", o.karar_no AS "kararNo", o.saglam, o.red, o.muayene_eden AS "muayeneEden", o.kurulus,
  o.muayene_tarihi::text AS "muayeneTarihi", o.aciklama, o.hatali_kaydi_id AS "hataliKaydiId", o.kisi_id AS "kisiId", ${ISO('o.zaman')} AS zaman,
  g.neden AS "geriNeden", g.kisi_id AS "geriKisiId", ${ISO('g.zaman')} AS "geriZaman"`;
const KARAR_KAYNAGI = 'uretim_emirleri_muayene_onayi o LEFT JOIN uretim_emirleri_muayene_geri_alma g ON g.onay_id = o.id';

export const kararlar = (db: Db, isEmriIdleri: readonly number[]): Promise<MuayeneKararKaydi[]> => (isEmriIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT ${KARAR} FROM ${KARAR_KAYNAGI} WHERE o.is_emri_id = ANY($1::int[]) AND o.karar_no IS NOT NULL ORDER BY o.is_emri_id, o.karar_no`, [[...isEmriIdleri]]));

export const gununKararlari = (db: Db, bas: string, son: string): Promise<MuayeneKararKaydi[]> => db.sorgu(
  `SELECT ${KARAR} FROM ${KARAR_KAYNAGI} WHERE o.karar_no IS NOT NULL AND o.zaman >= $1::timestamptz AND o.zaman < $2::timestamptz ORDER BY o.zaman DESC, o.id DESC LIMIT 1000`, [bas, son]);

export const geriAlmaYaz = (db: Db, g: { onayId: number; neden: string; kisiId: number; an: string }): Promise<unknown> => db.sorgu(
  'INSERT INTO uretim_emirleri_muayene_geri_alma (onay_id, neden, kisi_id, zaman) VALUES ($1, $2, $3, $4::timestamptz)', [g.onayId, g.neden, g.kisiId, g.an]);

// Kararın sağlam sayımının üretim lotu: geri alma aynı lottan düşer. Sayım kararla aynı anda, aynı kişiyle yazılır.
export const kararinLotu = async (db: Db, k: { isEmriId: number; zaman: string; kisiId: number; saglam: number }): Promise<number | null> => (await db.tek<{ id: number | null }>(
  `SELECT refakat_partisi_id AS id FROM uretim_sayimi
    WHERE is_emri_id = $1 AND zaman = $2::timestamptz AND kisi_id = $3 AND adet = $4 AND tur = 'saglam' AND NOT duzeltme ORDER BY id DESC LIMIT 1`,
  [k.isEmriId, k.zaman, k.kisiId, k.saglam]))?.id ?? null;

export interface RandevuKaydi {
  isEmriId: number; sira: number; hal: 'acik' | 'iptal' | 'kapandi'; cagri: string | null; an: string | null; gelecek: string | null; aciklama: string | null; kisiId: number; zaman: string;
}
export const randevular = (db: Db, isEmriIdleri: readonly number[]): Promise<RandevuKaydi[]> => (isEmriIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT is_emri_id AS "isEmriId", sira, hal, cagri::text AS cagri, ${ISO('an')} AS an, gelecek, aciklama, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman
     FROM uretim_emirleri_muayene_randevusu WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id, sira`, [[...isEmriIdleri]]));
export const randevuYaz = (db: Db, r: Omit<RandevuKaydi, 'zaman'>): Promise<unknown> => db.sorgu(
  `INSERT INTO uretim_emirleri_muayene_randevusu (is_emri_id, sira, hal, cagri, an, gelecek, aciklama, kisi_id) VALUES ($1, $2, $3, $4::date, $5::timestamptz, $6, $7, $8)`,
  [r.isEmriId, r.sira, r.hal, r.cagri, r.an, r.gelecek, r.aciklama, r.kisiId]);

// Açık emirlerin bitmemiş, tanımlı muayene adımları. Firmadaki ilk kararla biter, parçası bitene kadar burada durur; bittiğini çağıran süzer.
// Hatalı parçanın kararı beklenen işte muayene edilecek parça yoktur: parça hurda da olabilir. Karar yeniden işle olunca listeye girer.
export const acikMuayeneler = (db: Db): Promise<{ id: number; uretimEmriId: number }[]> => db.sorgu(
  `SELECT i.id, i.uretim_emri_id AS "uretimEmriId" FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
    WHERE i.muayene_yeri IS NOT NULL AND NOT e.arsiv AND NOT e.ust_kayit AND e.durum IN ('planli', 'basladi') AND (i.durum IN ('bekliyor', 'calisiyor') OR (i.muayene_yeri = 'firmada' AND i.durum = 'tamam'))
      AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri k JOIN uretim_emirleri_hatali_kaydi h ON h.kalite_is_emri_id = k.id
                       WHERE k.uretim_emri_id = i.uretim_emri_id AND k.sira < i.sira AND h.karar IS NULL AND h.iptal_zamani IS NULL)
    ORDER BY i.uretim_emri_id, i.sira`);
export const adimlarinEmirleri = (db: Db, isEmriIdleri: readonly number[]): Promise<{ id: number; uretimEmriId: number }[]> => (isEmriIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
  'SELECT id, uretim_emri_id AS "uretimEmriId" FROM uretim_emirleri_is_emri WHERE id = ANY($1::int[])', [[...isEmriIdleri]]));
