import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu, KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { HATALI_PAYI_DEGIL_SQL } from '../ortak/sorgular.ts';
import { ARTAN_DEVRI_AKISI_SQL } from '../uretim/sorgular.ts';

// 4877 D3c: emrin bir parçasının durduğu her satır. emrinPartisi: satırın lotu emrindir, bakiyenin tamamı onundur; ortak lotta emrin payı
// hareketlerinin netidir (aynı bölünmenin öteki emirlerinin fazladan aldığı düşülmüş). numunede: oraya numune diye götürülmüş parça.
// Hatalı parçanın -H'deki payı burada yoktur: önceki adımın hâlinde karar bekler, ölçümle ayrılan parça sanılırdı.
export interface EmrinParcaSatiri {
  konumId: number; konumTur: KonumTuru; konumAd: string; istasyonId: number | null; partiId: number | null; kaliteDurumu: KaliteDurumu;
  emrinPartisi: boolean; bakiye: string; yolda: string; net: string; emrinYoldasi: string; numunede: string;
}
export const emrinParcaSatirlari = (
  db: Db, g: { malzemeId: number; statuId: number | null; emirler: readonly number[]; aile: readonly { emirId: number; birimId: number }[] },
): Promise<EmrinParcaSatiri[]> =>
  db.sorgu(
    `WITH akis AS (
       SELECT h.uretim_emri_id AS emir, h.hedef_konum_id AS konum, COALESCE(h.hedef_parti_id, h.parti_id) AS parti, COALESCE(h.hedef_kalite_durumu, 'serbest') AS kalite, h.miktar AS m
         FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($3::int[] || $4::int[]) AND h.malzeme_id = $1 AND h.hedef_konum_id IS NOT NULL AND h.hedef_statu_id IS NOT DISTINCT FROM $2
       UNION ALL
       SELECT h.uretim_emri_id, h.kaynak_konum_id, h.parti_id, COALESCE(h.kaynak_kalite_durumu, 'serbest'), -h.miktar
         FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($3::int[] || $4::int[]) AND h.malzeme_id = $1 AND h.kaynak_konum_id IS NOT NULL AND h.kaynak_statu_id IS NOT DISTINCT FROM $2
       UNION ALL
       SELECT d.emir, d.konum, d.parti, d.kalite, d.m FROM ${ARTAN_DEVRI_AKISI_SQL} d
        WHERE d.emir = ANY($3::int[] || $4::int[]) AND d.malzeme = $1 AND d.statu IS NOT DISTINCT FROM $2),
     birim AS (
       SELECT CASE WHEN a.emir = ANY($3::int[]) THEN NULL ELSE x.birim END AS birim, a.konum, a.parti, a.kalite, sum(a.m) AS m
         FROM akis a LEFT JOIN unnest($4::int[], $5::int[]) AS x(emir, birim) ON x.emir = a.emir GROUP BY 1, a.konum, a.parti, a.kalite),
     net AS (
       SELECT konum, parti, kalite, sum(CASE WHEN birim IS NULL THEN m ELSE LEAST(m, 0) END) AS m FROM birim GROUP BY konum, parti, kalite)
     SELECT b.konum_id AS "konumId", k.tur AS "konumTur", COALESCE(k.ad, k.kod) AS "konumAd", k.istasyon_id AS "istasyonId", b.parti_id::int AS "partiId", b.kalite_durumu AS "kaliteDurumu",
            COALESCE(p.uretim_emri_id = ANY($3::int[]), false) AS "emrinPartisi", b.miktar::text AS bakiye, COALESCE(y.hepsi, 0)::text AS yolda,
            COALESCE(n.m, 0)::text AS net, COALESCE(y.emrin, 0)::text AS "emrinYoldasi", COALESCE(u.m, 0)::text AS numunede
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
       LEFT JOIN net n ON n.konum = b.konum_id AND n.parti IS NOT DISTINCT FROM b.parti_id AND n.kalite = b.kalite_durumu
       LEFT JOIN LATERAL (
         SELECT sum(t.miktar) AS hepsi, sum(t.miktar) FILTER (WHERE t.uretim_emri_id = ANY($3::int[])) AS emrin FROM stok_teslim t
          WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id AND t.parti_id IS NOT DISTINCT FROM b.parti_id
            AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu) y ON true
       LEFT JOIN LATERAL (
         SELECT sum(t.miktar) AS m FROM stok_teslim t
          WHERE t.durum = 'teslim' AND t.kaynak_kimligi LIKE 'numune:%' AND t.hedef_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
            AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.uretim_emri_id = ANY($3::int[])) u ON true
      WHERE b.malzeme_id = $1 AND b.statu_id IS NOT DISTINCT FROM $2 AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')} AND (p.uretim_emri_id = ANY($3::int[]) OR n.m > 0)
      ORDER BY (k.tur = 'istasyon') DESC, b.ilk_giris, b.id`,
    [g.malzemeId, g.statuId, [...g.emirler], g.aile.map((a) => a.emirId), g.aile.map((a) => a.birimId)]);

// Emrin bu parçasından sevk edilmiş, geri alınmamış miktar.
export const emrinSevkEdileni = async (db: Db, g: { malzemeId: number; statuId: number | null; emirler: readonly number[] }): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(h.miktar), 0)::text AS m FROM stok_hareketi h
      WHERE h.uretim_emri_id = ANY($3::int[]) AND h.malzeme_id = $1 AND h.kaynak_statu_id IS NOT DISTINCT FROM $2 AND h.tur = 'cikis' AND h.cikis_nedeni = 'sevk'
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [g.malzemeId, g.statuId, [...g.emirler]]))!.m;
