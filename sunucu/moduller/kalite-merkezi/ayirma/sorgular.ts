import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KmAyirmaKalani, KmAyirmaKarari, KmAyrilamamaNedeni } from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';
import type { AyirmaOlcumu } from './kurallar.ts';

export async function ayirmaEkle(db: Db, g: { olcumId: number; kisiId: number }): Promise<number> {
  return (await db.tek<{ id: number }>('INSERT INTO kalite_merkezi_ayirma (olcum_id, kisi_id) VALUES ($1, $2) RETURNING id', [g.olcumId, g.kisiId]))!.id;
}

export interface Deneme { isEmriId: number | null; makineId: number | null; gereken: number; ayrilan: number; kalan: KmAyirmaKalani[]; neden: KmAyrilamamaNedeni | null }
export const denemeEkle = (db: Db, ayirmaId: number, kisiId: number, d: Deneme): Promise<unknown> =>
  db.sorgu(
    'INSERT INTO kalite_merkezi_ayirma_denemesi (ayirma_id, is_emri_id, makine_id, gereken, ayrilan, kalan, neden, kisi_id) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)',
    [ayirmaId, d.isEmriId, d.makineId, d.gereken, d.ayrilan, JSON.stringify(d.kalan), d.neden, kisiId]);

export interface KararYazisi { ayirmaId: number; karar: KmAyirmaKarari; adet: number | null; gerekce: string | null; hataliKaydiId?: number | null; ncrKimlik?: string | null; kisiId: number }
export const kararEkle = (db: Db, g: KararYazisi): Promise<unknown> =>
  db.sorgu(
    'INSERT INTO kalite_merkezi_ayirma_karari (ayirma_id, karar, adet, gerekce, hatali_kaydi_id, ncr_kimlik, kisi_id) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [g.ayirmaId, g.karar, g.adet, g.gerekce, g.hataliKaydiId ?? null, g.ncrKimlik ?? null, g.kisiId]);

export interface TetikOlcumu {
  olcumId: number; uretimEmriId: number; balonId: number; olcumIsEmriId: number | null; olcumMakineId: number | null; olcumZamani: string;
  balonNo: number; nominal: string; alt: string | null; ust: string | null; deger: string | null; nitel: 'gecer' | 'gecmez' | null; kritik: boolean;
}
const TETIK = `o.id::int AS "olcumId", o.uretim_emri_id AS "uretimEmriId", o.balon_id AS "balonId", o.is_emri_id AS "olcumIsEmriId", o.makine_id AS "olcumMakineId",
  ${zamanMetni('o.zaman')} AS "olcumZamani", b.no AS "balonNo", b.nominal, b.alt::text AS alt, b.ust::text AS ust, o.deger::text AS deger, o.nitel, b.kritik`;
export const tetikBul = (db: Db, olcumId: number): Promise<TetikOlcumu | null> =>
  db.tek(`SELECT ${TETIK} FROM kalite_merkezi_olcum o JOIN kalite_merkezi_balon b ON b.id = o.balon_id WHERE o.id = $1`, [olcumId]);

// Ayırma, son denemesiyle: iş emri ve makine ölçümde yazılmamışsa denemede seçilmiştir. kapandi: son denemeden sonra kalite kalanı kapatmış,
// ya da ayrılacak parçası yokken sonradan sayılanın kararını vermiştir.
export interface AyirmaSatiri extends TetikOlcumu, Deneme { id: number; kisiId: number; zaman: string; kapandi: boolean }
const AYIRMA = `SELECT a.id, a.kisi_id AS "kisiId", ${zamanMetni('a.zaman')} AS zaman, ${TETIK}, d.is_emri_id AS "isEmriId", d.makine_id AS "makineId", d.gereken, d.ayrilan, d.kalan, d.neden,
         EXISTS (SELECT 1 FROM kalite_merkezi_ayirma_karari k WHERE k.ayirma_id = a.id AND k.zaman >= d.zaman AND (k.karar = 'incelendi' OR d.gereken = 0)) AS kapandi
    FROM kalite_merkezi_ayirma a JOIN kalite_merkezi_olcum o ON o.id = a.olcum_id JOIN kalite_merkezi_balon b ON b.id = o.balon_id
    JOIN LATERAL (SELECT x.* FROM kalite_merkezi_ayirma_denemesi x WHERE x.ayirma_id = a.id ORDER BY x.id DESC LIMIT 1) d ON true`;
export const ayirmaBul = (db: Db, id: number): Promise<AyirmaSatiri | null> => db.tek(`${AYIRMA} WHERE a.id = $1`, [id]);
// Açık ayrılanı olan ve kalanı ya da ayrılamayanı kapatılmamış ayırmalar.
export const isBekleyenler = (db: Db, acikIdler: readonly number[]): Promise<AyirmaSatiri[]> =>
  db.sorgu(`SELECT x.* FROM (${AYIRMA}) x WHERE x.id = ANY($1::int[]) OR ((x.neden IS NOT NULL OR jsonb_array_length(x.kalan) > 0) AND NOT x.kapandi) ORDER BY x.id`, [acikIdler]);

// Adımın ayırmaları, eskiden yeniye. Kaldırılmış balon artık ölçülmez: sayımı tutması beklenirse hiç açılmaz.
export const adiminAyirmalari = (db: Db, isEmriId: number, makineId: number | null = null): Promise<AyirmaSatiri[]> =>
  db.sorgu(
    `SELECT x.* FROM (${AYIRMA} WHERE b.aktif AND a.id IN (SELECT ayirma_id FROM kalite_merkezi_ayirma_denemesi WHERE is_emri_id = $1 AND ($2::int IS NULL OR makine_id = $2))) x
      WHERE x."isEmriId" = $1 AND ($2::int IS NULL OR x."makineId" = $2) ORDER BY x.id`, [isEmriId, makineId]);

// Aynı balon için aynı adım ve makinede açılmış bütün ayırmalar.
export const balonunAyirmalari = async (db: Db, g: { balonId: number; isEmriId: number; makineId: number }): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT a.id FROM kalite_merkezi_ayirma a JOIN kalite_merkezi_olcum o ON o.id = a.olcum_id JOIN kalite_merkezi_ayirma_denemesi d ON d.ayirma_id = a.id
      WHERE o.balon_id = $1 AND d.is_emri_id = $2 AND d.makine_id = $3 ORDER BY a.id`, [g.balonId, g.isEmriId, g.makineId])).map((x) => x.id);

export const balonOlcumleri = (db: Db, g: { balonIdleri: readonly number[]; isEmriId: number; makineId: number }): Promise<AyirmaOlcumu[]> =>
  db.sorgu(
    `SELECT o.id::int AS id, o.balon_id AS "balonId", o.is_emri_id AS "isEmriId", o.makine_id AS "makineId", ${zamanMetni('o.zaman')} AS zaman,
            CASE WHEN o.uygun THEN 'uygun' ELSE 'sinir-disi' END AS sonuc, COALESCE(c.cevap = 'yanlis-yazim', false) AS "yanlisYazim"
       FROM kalite_merkezi_olcum o LEFT JOIN kalite_merkezi_olcum_cevabi c ON c.olcum_id = o.id
      WHERE o.is_emri_id = $1 AND o.makine_id = $2 AND o.balon_id = ANY($3::int[]) ORDER BY o.zaman, o.id`, [g.isEmriId, g.makineId, g.balonIdleri]);

export interface KararSatiri { karar: KmAyirmaKarari; adet: number | null; gerekce: string | null; kisiId: number; zaman: string }
export const kararlar = (db: Db, ayirmaId: number): Promise<KararSatiri[]> =>
  db.sorgu(`SELECT karar, adet, gerekce, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman FROM kalite_merkezi_ayirma_karari WHERE ayirma_id = $1 ORDER BY id`, [ayirmaId]);
export const kaydiActiMi = async (db: Db, hataliKaydiId: number): Promise<boolean> =>
  (await db.tek('SELECT 1 AS n FROM kalite_merkezi_ayirma_karari WHERE hatali_kaydi_id = $1', [hataliKaydiId])) !== null;
