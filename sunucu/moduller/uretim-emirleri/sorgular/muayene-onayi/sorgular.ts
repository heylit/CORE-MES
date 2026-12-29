import type { Db } from '#cekirdek/db.ts';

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

// Onaylanmış muayeneye sonraki kısmın sağlamı eklenir; adım bitmiş kalır.
export function muayeneSaglaminaEkle(db: Db, id: number, saglam: number): Promise<unknown> {
  return db.sorgu("UPDATE uretim_emirleri_is_emri SET saglam_adet = COALESCE(saglam_adet, 0) + $2, surum = surum + 1 WHERE id = $1 AND durum = 'tamam'", [id, saglam]);
}
