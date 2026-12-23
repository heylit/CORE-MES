import type { Db } from '#cekirdek/db.ts';
import { ISO } from '../ortak/sorgular.ts';

// 4876: terminalin vardiya sayıları. Hatalı parça, işlendiği makinenin istasyonundadır; makinesi yazılmamış kayıtta adımın istasyonundadır.
export async function istasyonHataliAdedi(db: Db, istasyonId: number, makineIdleri: readonly number[], baslangic: string): Promise<number> {
  return (await db.tek<{ adet: number }>(
    `SELECT COALESCE(sum(h.adet), 0)::int AS adet
       FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
      WHERE h.zaman >= $3::timestamptz AND h.iptal_zamani IS NULL
        AND (h.makine_id = ANY($2::int[]) OR (h.makine_id IS NULL AND i.istasyon_id = $1))`,
    [istasyonId, [...makineIdleri], baslangic],
  ))?.adet ?? 0;
}

// Adımın vardiyadaki başı: vardiyadan önce başlamışsa vardiya başı, değilse vardiyadaki ilk hazırlık ya da çalışma kaydı; başlamamışsa satır
// yoktur. `iyi` başın öncesinde sayılan adettir; terminaldeki sayı gibi karar
// bekleyeni de içerir (adimSaglamlari ile aynı), yoksa önceki vardiyanın karar bekleyeni bu vardiyada yapılmış görünür.
export function adiminVardiyaBasi(db: Db, isEmriId: number, baslangic: string): Promise<{ baslama: string; iyi: number } | null> {
  return db.tek<{ baslama: string; iyi: number }>(
    `WITH bas AS (
       SELECT CASE WHEN min(o.zaman) < $2::timestamptz THEN $2::timestamptz ELSE min(o.zaman) END AS an
         FROM (SELECT zaman FROM uretim_olayi WHERE is_emri_id = $1 UNION ALL SELECT zaman FROM uretim_kaydi WHERE is_emri_id = $1 AND olay = 'baslat') o
     )
     SELECT ${ISO('b.an')} AS baslama, (SELECT COALESCE(sum(s.adet), 0)::int FROM uretim_sayimi s WHERE s.is_emri_id = $1 AND s.tur IN ('saglam', 'karar_bekliyor') AND s.zaman < b.an) AS iyi
       FROM bas b WHERE b.an IS NOT NULL`,
    [isEmriId, baslangic],
  );
}
