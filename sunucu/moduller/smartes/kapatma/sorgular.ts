import type { Db } from '#cekirdek/db.ts';
import type { SmartesKapatmaIslemi } from '#paylasilan/sozlesme/smartes-kapatma.ts';

/* ---------------- 5099: SmartES'te pasife alma ve silme ---------------- */

export interface Kapatma { isEmriId: number; islem: SmartesKapatmaIslemi; no: string; gerekce: string | null; isteyenId: number; basladi: Date | null; smartesId: number | null }
const ALANLAR = `is_emri_id AS "isEmriId", islem, smartes_is_emri_no AS no, gerekce, isteyen_id AS "isteyenId", basladi, smartes_id::float8 AS "smartesId"`;

// Açık isteği (gönderme, pasif, silme) olan adıma yazılmaz; yazıldıysa true.
export const kapatmaYaz = async (db: Db, k: Pick<Kapatma, 'isEmriId' | 'islem' | 'no' | 'gerekce'>, kisiId: number): Promise<boolean> => await db.tek(
  `INSERT INTO smartes_istek (is_emri_id, isteyen_id, islem, smartes_is_emri_no, gerekce) VALUES ($1, $2, $3, $4, $5)
   ON CONFLICT (is_emri_id) WHERE durum = 'bekliyor' DO NOTHING RETURNING id`, [k.isEmriId, kisiId, k.islem, k.no, k.gerekce]) !== null;

export const acikKapatmalar = (db: Db, isEmriIdleri: readonly number[] | null = null): Promise<Kapatma[]> => db.sorgu<Kapatma>(
  `SELECT ${ALANLAR} FROM smartes_istek WHERE durum = 'bekliyor' AND islem <> 'gonder' AND ($1::int[] IS NULL OR is_emri_id = ANY($1::int[])) ORDER BY id`, [isEmriIdleri]);

export const kapatmaBasladi = (db: Db, isEmriId: number, smartesId: number, zaman: Date): Promise<unknown> => db.sorgu(
  `UPDATE smartes_istek SET basladi = $3, smartes_id = $2 WHERE is_emri_id = $1 AND durum = 'bekliyor' AND islem = 'sil'`, [isEmriId, smartesId, zaman]);

export const kapatmaBitti = (db: Db, isEmriId: number, hata: string | null, zaman: Date): Promise<unknown> => db.sorgu(
  `UPDATE smartes_istek SET durum = CASE WHEN $2::text IS NULL THEN 'tamam' ELSE 'hata' END, ileti = $2, kapanma = $3
    WHERE is_emri_id = $1 AND durum = 'bekliyor' AND islem <> 'gonder'`, [isEmriId, hata, zaman]);

export interface SonKapatma { isEmriId: number; islem: SmartesKapatmaIslemi; durum: 'bekliyor' | 'tamam' | 'hata' | 'dustu'; ileti: string | null }
export const sonKapatmalar = (db: Db, isEmriIdleri: readonly number[]): Promise<SonKapatma[]> => db.sorgu<SonKapatma>(
  `SELECT DISTINCT ON (is_emri_id) is_emri_id AS "isEmriId", islem, durum, ileti FROM smartes_istek WHERE islem <> 'gonder' AND is_emri_id = ANY($1::int[]) ORDER BY is_emri_id, id DESC`, [isEmriIdleri]);

// Bu numara ya da kayıt başka bir adımın SmartES bağında mı.
export const baskasindaMi = async (db: Pick<Db, 'tek'>, k: { isEmriId: number; no: string; smartesId: number | null }): Promise<boolean> => await db.tek(
  'SELECT 1 FROM smartes_giden WHERE is_emri_id <> $1 AND (btrim(smartes_is_emri_no) = $2 OR smartes_id = $3) LIMIT 1', [k.isEmriId, k.no, k.smartesId]) !== null;

export const numaraninKapatmasi = (db: Db, no: string): Promise<Kapatma | null> => db.tek<Kapatma>(
  `SELECT ${ALANLAR} FROM smartes_istek WHERE durum = 'bekliyor' AND islem <> 'gonder' AND smartes_is_emri_no = $1 LIMIT 1`, [no]);

// Bu numara için daha önce atılmış ve silindiği görülmemiş silme çağrısının kayıt kimliği.
export const atilmisSilme = async (db: Db, k: { isEmriId: number; no: string }): Promise<number | null> => (await db.tek<{ id: number }>(
  `SELECT smartes_id::float8 AS id FROM smartes_istek WHERE is_emri_id = $1 AND smartes_is_emri_no = $2 AND islem = 'sil' AND basladi IS NOT NULL AND durum <> 'tamam' ORDER BY id DESC LIMIT 1`,
  [k.isEmriId, k.no]))?.id ?? null;

// Kişinin pasife aldığı ya da sildiği ve o zamandan beri yeniden gönderilmemiş adımlar: otomatik kipte de kendiliğinden gitmez.
export async function kapatilanlar(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, 'pasif' | 'silindi'>> {
  if (isEmriIdleri.length === 0) return new Map();
  return new Map((await db.sorgu<{ id: number; tur: 'pasif' | 'silindi' }>(
    `SELECT b.is_emri_id AS id, b.tur FROM (SELECT DISTINCT ON (is_emri_id) is_emri_id, tur, zaman FROM smartes_bag_olayi WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id, id DESC) b
      WHERE b.tur IN ('pasif', 'silindi')
        AND NOT EXISTS (SELECT 1 FROM smartes_giden g WHERE g.is_emri_id = b.is_emri_id AND (g.ozet IS NOT NULL OR g.durum <> 'hata') AND NOT (g.durum = 'kapandi' AND g.son_deneme <= b.zaman))`,
    [isEmriIdleri])).map((x) => [x.id, x.tur]));
}

// Kayıt CORE'a başka yerden eşlenmişse (eşlenip koparılmış da olsa) CORE'un açtığı iş sayılmaz.
export const eslenmisMi = async (db: Db, k: { isEmriId: number; no: string; smartesId: number | null }): Promise<boolean> => await db.tek(
  `SELECT 1 FROM smartes_bag_olayi WHERE tur = 'eslendi' AND (smartes_id = $3 OR (is_emri_id = $1 AND smartes_is_emri_no = $2)) LIMIT 1`, [k.isEmriId, k.no, k.smartesId]) !== null;

export async function hareketler(db: Db, nolar: readonly string[]): Promise<Map<string, { suren: boolean }>> {
  if (nolar.length === 0) return new Map();
  return new Map((await db.sorgu<{ no: string; suren: boolean }>(
    `SELECT no, bool_or(suren) AS suren FROM (SELECT btrim(is_emri_no) AS no, bitis IS NULL AS suren FROM smartes_is_emri_durumu WHERE btrim(is_emri_no) = ANY($1::text[])
       UNION ALL SELECT btrim(is_emri_no), false FROM smartes_durus WHERE btrim(is_emri_no) = ANY($1::text[])) x GROUP BY no`, [nolar])).map((x) => [x.no, { suren: x.suren }]));
}

// CORE'un gönderdiği kaydın SmartES'te var olabileceği ilk an. Bağı bir kez kopmuş ya da silinmiş adımda giden satırı sonradan açılmış olabilir: bilinmez.
export async function gidenAcilisi(db: Db, isEmriId: number): Promise<Date | null> {
  return (await db.tek<{ an: Date }>(
    'SELECT olusma AS an FROM smartes_giden g WHERE is_emri_id = $1 AND NOT EXISTS (SELECT 1 FROM smartes_bag_olayi b WHERE b.is_emri_id = g.is_emri_id)', [isEmriId]))?.an ?? null;
}

// Ayna okuması beklenmez. Silinen satırın durumu ve adım bağı aynada kalır (aynanın kendi silme işareti gibi).
export const aynayiPasifle = (db: Db, smartesId: number): Promise<unknown> => db.sorgu('UPDATE smartes_is_emri SET pasif = true WHERE smartes_id = $1', [smartesId]);
export const aynadanSil = (db: Db, smartesId: number): Promise<unknown> => db.sorgu('UPDATE smartes_is_emri SET silindi = true WHERE smartes_id = $1', [smartesId]);
