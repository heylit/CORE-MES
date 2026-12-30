import type { Db } from '#cekirdek/db.ts';
import { CANLI_SAYIM, ISO, TARIH } from '../sorgular/ortak/sorgular.ts';

// 4318: haftalık raporun okumaları. Satır "rapor kökü" başınadır: partiye bölünmüş emrin partileri ayrı sayılmaz, hurdası köke
// toplanır (Risk h4); sağlam adet kökün kapanıştaki sağlamıdır (son adımdan). Parti yeniden bölünebilir: kökün ağacı özyinelemeli toplanır.
// 4391: dağıtım kaydı (üst kayıt, 4282) iş üretmez, satır olmaz; partilerinin her biri kendi rapor köküdür (telafi kökü kuralı, 4322 Risk
// x4). Kök: üst kayıt olmayan, üstü olmayan ya da üstü üst kayıt olan emir; ağaç üst kayda inmez. Dağıtımdan önce üst kayıtta sayılan
// hurda partilere bölünmez (uydurulmaz): satırlara girmez, haftanın hurdasına (haftaninSayimi) girer.
// Deneme işareti emrin ya da herhangi bir atasının üzerindeyse satır yoktur.
const AGAC = (kok: string): string =>
  `(WITH RECURSIVE agac(id) AS (SELECT ${kok} UNION SELECT c.id FROM uretim_emri c JOIN agac a ON c.ust_emir_id = a.id WHERE NOT c.ust_kayit) SELECT id FROM agac)`;
const RAPOR_KOKU = (e: string): string =>
  `NOT ${e}.ust_kayit AND (${e}.ust_emir_id IS NULL OR EXISTS (SELECT 1 FROM uretim_emri u WHERE u.id = ${e}.ust_emir_id AND u.ust_kayit))`;
const DENEME_DEGIL = (e: string, gizli: string): string =>
  `NOT EXISTS (WITH RECURSIVE ata(id, ust) AS (SELECT ${e}.id, ${e}.ust_emir_id UNION SELECT u.id, u.ust_emir_id FROM uretim_emri u JOIN ata a ON u.id = a.ust)
                SELECT 1 FROM ata WHERE ata.id = ANY(${gizli}))`;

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
      WHERE e.durum = 'bitti' AND ${RAPOR_KOKU('e')} AND e.bitis >= $1 AND e.bitis < $2 AND ${DENEME_DEGIL('e', '$3::int[]')}
      ORDER BY e.bitis, e.id`,
    [bas, son, [...gizli]],
  );
}

// 4924 (kullanıcı 24.12, 4712'nin yerine): haftanın hurdası biten emirlerinki değil, o hafta sayılanın tümüdür: süren, bekletilen, iptal edilen
// emir ve üst kayıt da girer. Sağlam bütün operasyonların sayımıdır (Pano'nun hurda oranıyla aynı payda). Fason adımının sayım satırı
// yoktur; dönen adet kendi defterinden eklenir. Düzeltme satırı yazıldığı haftada düşer.
export async function haftaninSayimi(db: Db, bas: Date, son: Date, gizli: readonly number[]): Promise<{ saglam: number; hurda: number }> {
  const r = await db.tek<{ saglam: number; hurda: number }>(
    `SELECT COALESCE(sum(x.saglam), 0)::int AS saglam, COALESCE(sum(x.hurda), 0)::int AS hurda
       FROM (SELECT s.emir_id, sum(s.adet) FILTER (WHERE s.tur = 'saglam') AS saglam, sum(s.adet) FILTER (WHERE s.tur = 'hurda') AS hurda
               FROM ${CANLI_SAYIM} s WHERE s.zaman >= $1 AND s.zaman < $2 GROUP BY 1
             UNION ALL
             SELECT i.uretim_emri_id, f.adet, f.hurda_adet
               FROM uretim_emirleri_fason_hareketi f JOIN uretim_emirleri_is_emri i ON i.id = f.is_emri_id
              WHERE f.yon = 'donus' AND f.zaman >= $1 AND f.zaman < $2
             UNION ALL
             SELECT i.uretim_emri_id, f.saglam_adet, f.hurda_adet
               FROM uretim_emirleri_fason_aktarimi f JOIN uretim_emirleri_is_emri i ON i.id = f.is_emri_id
              WHERE f.zaman >= $1 AND f.zaman < $2) x
       JOIN uretim_emri e ON e.id = x.emir_id
      WHERE ${DENEME_DEGIL('e', '$3::int[]')}`,
    [bas, son, [...gizli]],
  );
  return r ?? { saglam: 0, hurda: 0 };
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

export interface GelecekSatiri { id: number; emirNo: string; parca: string | null; termin: string; isEmirleri: number[]; emirler: number[] }
// Termini [basGun, sonGun] aralığında olan açık rapor kökleri ve ağacındaki partilerle birlikte bitmemiş iş emirleri (üst kaydın hiç çalışmayacak
// adımları girmez).
export function gelecek(db: Db, basGun: string, sonGun: string, gizli: readonly number[]): Promise<GelecekSatiri[]> {
  return db.sorgu<GelecekSatiri>(
    `SELECT e.id, e.emir_no AS "emirNo", NULLIF(btrim(e.parca_ad), '') AS parca, ${TARIH('e.teslim')} AS termin,
            ARRAY(SELECT i.id FROM uretim_emirleri_is_emri i JOIN uretim_emri k ON k.id = i.uretim_emri_id
              WHERE k.id IN ${AGAC('e.id')} AND k.durum <> 'iptal' AND i.durum <> 'tamam' ORDER BY i.id) AS "isEmirleri",
            ARRAY(SELECT k.id FROM uretim_emri k WHERE k.id IN ${AGAC('e.id')} AND k.durum <> 'iptal' ORDER BY k.id) AS emirler
       FROM uretim_emri e
      WHERE e.durum IN ('planli', 'basladi') AND ${RAPOR_KOKU('e')} AND e.teslim BETWEEN $1::date AND $2::date AND ${DENEME_DEGIL('e', '$3::int[]')}
      ORDER BY e.teslim, e.id`,
    [basGun, sonGun, [...gizli]],
  );
}

// 4712: verilen emirlerden kendisi ya da bir atası deneme işaretli olanlar (haftalık hedef onları raporun geri kalanı gibi saymaz).
export async function denemeEmirleri(db: Db, emirIdler: readonly number[], gizli: readonly number[]): Promise<Set<number>> {
  if (emirIdler.length === 0 || gizli.length === 0) return new Set();
  const l = await db.sorgu<{ id: number }>(`SELECT e.id FROM uretim_emri e WHERE e.id = ANY($1::int[]) AND NOT ${DENEME_DEGIL('e', '$2::int[]')}`, [[...emirIdler], [...gizli]]);
  return new Set(l.map((x) => x.id));
}
