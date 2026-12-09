import type { Db } from '#cekirdek/db.ts';
import { ISO, TARIH } from '../sorgular/ortak/sorgular.ts';

// 4318: haftalık raporun okumaları. Emir kök emir başınadır (Risk h4): partiye bölünmüş emrin partileri ayrı sayılmaz, hurdası kök
// emre toplanır; sağlam adet kök emrin kapanıştaki sağlamıdır (son adımdan). Deneme işaretli kök emir partileriyle raporda yoktur.
// Parti yeniden bölünebilir (partinin partisi): kök emrin ağacı özyinelemeli toplanır.
const AGAC = (kok: string): string =>
  `(WITH RECURSIVE agac(id) AS (SELECT ${kok} UNION SELECT c.id FROM uretim_emri c JOIN agac a ON c.ust_emir_id = a.id) SELECT id FROM agac)`;

export interface TamamlananSatiri {
  id: number; emirNo: string; parca: string | null; adet: number; saglam: number | null; hurda: number; termin: string | null; bitis: string;
}
// Pencere [bas, son) tesis saatinin gün başlarıdır; iptal ve yeniden açılan (bitişi boşalan) emir gelmez.
export function tamamlananlar(db: Db, bas: Date, son: Date, gizli: readonly number[]): Promise<TamamlananSatiri[]> {
  return db.sorgu<TamamlananSatiri>(
    `SELECT e.id, e.emir_no AS "emirNo", NULLIF(btrim(e.parca_ad), '') AS parca, e.adet,
            e.saglam_adet AS saglam,
            (SELECT COALESCE(sum(s.adet), 0)::int FROM uretim_sayimi s
              WHERE s.tur = 'hurda' AND s.emir_id IN ${AGAC('e.id')}) AS hurda,
            ${TARIH('e.teslim')} AS termin, ${ISO('e.bitis')} AS bitis
       FROM uretim_emri e
      WHERE e.durum = 'bitti' AND e.ust_emir_id IS NULL AND e.bitis >= $1 AND e.bitis < $2 AND NOT (e.id = ANY($3::int[]))
      ORDER BY e.bitis, e.id`,
    [bas, son, [...gizli]],
  );
}

// Pencerede biten adımlar (iş emri), istasyon başına; istasyonsuz adım null istasyonla gelir. Deneme süzgeci adımın emrinin kök emrine
// bakar (deneme kök emrin partileri de sayılmaz).
export function bitenAdimlar(db: Db, bas: Date, son: Date, gizli: readonly number[]): Promise<{ istasyonId: number | null; adim: number }[]> {
  return db.sorgu<{ istasyonId: number | null; adim: number }>(
    `WITH RECURSIVE biten AS (
       SELECT i.istasyon_id, i.uretim_emri_id FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
        WHERE i.durum = 'tamam' AND i.bitis >= $1 AND i.bitis < $2 AND e.durum <> 'iptal'
     ), yukari(emir_id, id, ust) AS (
       SELECT u.id, u.id, u.ust_emir_id FROM uretim_emri u WHERE u.id IN (SELECT uretim_emri_id FROM biten)
       UNION SELECT y.emir_id, u.id, u.ust_emir_id FROM yukari y JOIN uretim_emri u ON u.id = y.ust
     )
     SELECT b.istasyon_id AS "istasyonId", count(*)::int AS adim
       FROM biten b JOIN yukari k ON k.emir_id = b.uretim_emri_id AND k.ust IS NULL
      WHERE NOT (k.id = ANY($3::int[]))
      GROUP BY 1 ORDER BY 2 DESC, 1`,
    [bas, son, [...gizli]],
  );
}

export interface GelecekSatiri { id: number; emirNo: string; parca: string | null; termin: string; kalanAdim: number }
// Termini [basGun, sonGun] aralığında olan açık kök emirler; kalan adım kök emrin ve bütün partilerinin bitmemiş iş emirleri.
export function gelecek(db: Db, basGun: string, sonGun: string, gizli: readonly number[]): Promise<GelecekSatiri[]> {
  return db.sorgu<GelecekSatiri>(
    `SELECT e.id, e.emir_no AS "emirNo", NULLIF(btrim(e.parca_ad), '') AS parca, ${TARIH('e.teslim')} AS termin,
            (SELECT count(*)::int FROM uretim_emirleri_is_emri i JOIN uretim_emri k ON k.id = i.uretim_emri_id
              WHERE k.id IN ${AGAC('e.id')} AND k.durum <> 'iptal' AND i.durum <> 'tamam') AS "kalanAdim"
       FROM uretim_emri e
      WHERE e.durum IN ('planli', 'basladi') AND e.ust_emir_id IS NULL AND e.teslim BETWEEN $1::date AND $2::date AND NOT (e.id = ANY($3::int[]))
      ORDER BY e.teslim, e.id`,
    [basGun, sonGun, [...gizli]],
  );
}
