import type { Db } from '#cekirdek/db.ts';
import { ISO } from '../ortak/sorgular.ts';

// 5529: kaynağında muayenenin onayları; sağlamların toplamı adımın kendi sağlamıdır, red yalnız burada durur.
export function muayeneOnayiYaz(db: Db, o: { isEmriId: number; saglam: number; red: number; kisiId: number; an: string }): Promise<unknown> {
  return db.sorgu(
    'INSERT INTO uretim_emirleri_muayene_onayi (is_emri_id, saglam, red, kisi_id, zaman) VALUES ($1, $2, $3, $4, $5::timestamptz)',
    [o.isEmriId, o.saglam, o.red, o.kisiId, o.an]);
}

// Onayı tabloda olmayan adım haritada yoktur (5529'dan önce onaylanan).
export async function muayeneRedleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number>> {
  if (isEmriIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ id: number; red: number }>(
    `SELECT is_emri_id AS id, sum(o.red)::int AS red FROM uretim_emirleri_muayene_onayi o
      WHERE o.is_emri_id = ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_muayene_geri_alma g WHERE g.onay_id = o.id) GROUP BY o.is_emri_id`, [[...isEmriIdleri]]);
  return new Map(r.map((x) => [x.id, x.red]));
}

// Muayenenin geçerli kararları ve ret parçanın uygunsuzluğu kapanınca serbest kalan adetler. saglam: adımın sağlamına giren; firmada: serbest
// kaldığında firmada duran.
export interface MuayeneOnayOlayi { isEmriId: number; tur: 'karar' | 'kabul' | 'yeniden'; saglam: number; red: number; firmada: number; zaman: string }
const GERI_ALINMAMIS = 'NOT EXISTS (SELECT 1 FROM uretim_emirleri_muayene_geri_alma g WHERE g.onay_id = o.id)';
export const muayeneOnayOlaylari = (db: Db, isEmriIdleri: readonly number[]): Promise<MuayeneOnayOlayi[]> => (isEmriIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT o.is_emri_id AS "isEmriId", 'karar' AS tur, o.saglam, o.red, 0 AS firmada, ${ISO('o.zaman')} AS zaman FROM uretim_emirleri_muayene_onayi o
    WHERE o.is_emri_id = ANY($1::int[]) AND ${GERI_ALINMAMIS}
   UNION ALL
   SELECT o.is_emri_id, x.tur, CASE x.tur WHEN 'kabul' THEN x.adet ELSE 0 END, 0, x.firmada, ${ISO('x.zaman')}
     FROM uretim_emirleri_muayene_serbest x JOIN uretim_emirleri_muayene_onayi o ON o.id = x.onay_id WHERE o.is_emri_id = ANY($1::int[]) AND ${GERI_ALINMAMIS}`, [[...isEmriIdleri]]));
export const muayeneSerbestYaz = (db: Db, g: { onayId: number; tur: 'kabul' | 'yeniden'; adet: number; firmada: number; kisiId: number; an: string }): Promise<unknown> => db.sorgu(
  'INSERT INTO uretim_emirleri_muayene_serbest (onay_id, tur, adet, firmada, kisi_id, zaman) VALUES ($1, $2, $3, $4, $5, $6::timestamptz)', [g.onayId, g.tur, g.adet, g.firmada, g.kisiId, g.an]);
export const muayeneSerbestiVarMi = async (db: Db, onayId: number): Promise<boolean> =>
  (await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM uretim_emirleri_muayene_serbest WHERE onay_id = $1) AS var', [onayId]))?.var === true;

// Onaylanmış muayeneye sonraki kısmın sağlamı eklenir; adım bitmiş kalır.
export function muayeneSaglaminaEkle(db: Db, id: number, saglam: number): Promise<unknown> {
  return db.sorgu("UPDATE uretim_emirleri_is_emri SET saglam_adet = COALESCE(saglam_adet, 0) + $2, surum = surum + 1 WHERE id = $1 AND durum = 'tamam'", [id, saglam]);
}

// Hiç geçerli kararı kalmayan muayene yeniden karar bekler.
export function muayeneyiBekletir(db: Db, id: number): Promise<unknown> {
  return db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL, bitis = NULL, saglam_adet = NULL, surum = surum + 1 WHERE id = $1 AND durum = 'tamam'", [id]);
}
