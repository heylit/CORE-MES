import type { Db } from '#cekirdek/db.ts';
import { ISO } from '../ortak/sorgular.ts';

// Hatalı parça, işlendiği makinenin istasyonundadır; makinesi yazılmamış kayıtta adımın istasyonundadır.
const ISTASYONUN_HATALISI = '(h.makine_id = ANY($2::int[]) OR (h.makine_id IS NULL AND i.istasyon_id = $1))';

// 4876: terminalin vardiya sayıları.
export async function istasyonHataliAdedi(db: Db, istasyonId: number, makineIdleri: readonly number[], baslangic: string): Promise<number> {
  return (await db.tek<{ adet: number }>(
    `SELECT COALESCE(sum(h.adet), 0)::int AS adet
       FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
      WHERE h.zaman >= $3::timestamptz AND h.iptal_zamani IS NULL
        AND ${ISTASYONUN_HATALISI}`,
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

// 4870: istasyonda seçilen nedenlerin kayıt sayısı. Geri alınan hatalı kaydı girmez; duruşta düzeltilmiş neden sayılır.
export interface NedenKaydi { neden_id: number; kayit: number }
export function istasyonHataliNedenSayilari(db: Db, istasyonId: number, makineIdleri: readonly number[], gun: number): Promise<NedenKaydi[]> {
  return db.sorgu<NedenKaydi>(
    `SELECT h.hurda_nedeni_id AS neden_id, count(*)::int AS kayit
       FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
      WHERE h.zaman >= now() - make_interval(days => $3) AND h.iptal_zamani IS NULL AND ${ISTASYONUN_HATALISI}
      GROUP BY 1 ORDER BY kayit DESC, 1`,
    [istasyonId, [...makineIdleri], gun],
  );
}
// SmartES'in başlattığı işin duruş nedenini operatör terminalde seçmemiştir; sıklığa girmez. Adıma da yazılmış pay duruşu olayıyla sayılır.
export function istasyonDurusNedenSayilari(db: Db, istasyonId: number, gun: number): Promise<NedenKaydi[]> {
  return db.sorgu<NedenKaydi>(
    `SELECT d.durus_nedeni_id AS neden_id, count(*)::int AS kayit
       FROM (
     SELECT o.durus_nedeni_id
       FROM uretim_olayi_gecerli o
      WHERE o.istasyon_id = $1 AND o.olay = 'durdur' AND o.durus_nedeni_id IS NOT NULL AND o.zaman >= now() - make_interval(days => $2)
        AND (SELECT k.baslatan_kaynak FROM uretim_kaydi k WHERE k.emir_id = o.emir_id AND k.is_emri_id IS NOT DISTINCT FROM o.is_emri_id AND k.olay = 'baslat'
               AND k.zaman <= o.zaman ORDER BY k.zaman DESC, k.id DESC LIMIT 1) IS DISTINCT FROM 'smartes'
      UNION ALL
     SELECT h.durus_nedeni_id FROM uretim_emirleri_hazirlik_durusu h WHERE h.istasyon_id = $1 AND h.baslangic >= now() - make_interval(days => $2)
      UNION ALL
     SELECT p.durus_nedeni_id FROM uretim_emirleri_pay_durusu p WHERE p.istasyon_id = $1 AND p.olay_id IS NULL AND p.baslangic >= now() - make_interval(days => $2)) d
      GROUP BY 1 ORDER BY kayit DESC, 1`,
    [istasyonId, gun],
  );
}
