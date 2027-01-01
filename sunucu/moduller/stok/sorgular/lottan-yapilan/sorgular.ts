import type { Db } from '#cekirdek/db.ts';
import { EMIRLI_AKIS_SQL } from '../uretim/sorgular.ts';

// 5838: lotlardan işlerin tükettiği, aynı işin aynı malzemeden tükettiğiyle birlikte; geri alınan sayılmaz. halden: operasyondan geçmiş parça
// (tükenmesi ürüne varmasıdır). eksiden: parçayı taşımadan sayan işler; lotsuz tükettikleri de lottandır.
export interface LottanSarf { emirId: number; isEmriId: number | null; malzemeId: number; halden: boolean; lottan: string; hepsi: string }
export const lottanSarflar = (db: Db, partiIdler: readonly number[], eksiden: readonly { emirId: number; malzemeId: number }[]): Promise<LottanSarf[]> => db.sorgu(
  `WITH e AS (SELECT * FROM unnest($2::int[], $3::int[]) x(emir, malzeme)),
   isler AS (SELECT DISTINCT h.uretim_emri_id AS emir, h.malzeme_id AS malzeme FROM stok_hareketi h WHERE h.parti_id = ANY($1::bigint[]) AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.uretim_emri_id IS NOT NULL
             UNION SELECT emir, malzeme FROM e)
   SELECT h.uretim_emri_id::int AS "emirId", h.is_emri_id::int AS "isEmriId", h.malzeme_id::int AS "malzemeId", h.kaynak_statu_id IS NOT NULL AS halden,
          COALESCE(sum(h.miktar) FILTER (WHERE h.parti_id = ANY($1::bigint[]) OR (h.parti_id IS NULL AND (h.uretim_emri_id, h.malzeme_id) IN (SELECT emir, malzeme FROM e))), 0)::text AS lottan, sum(h.miktar)::text AS hepsi
     FROM stok_hareketi h JOIN isler i ON i.emir = h.uretim_emri_id AND i.malzeme = h.malzeme_id
    WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
    GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`, [[...partiIdler], eksiden.map((x) => x.emirId), eksiden.map((x) => x.malzemeId)]);

// İşlerin ara operasyonlarında duran, kırmızı olmayan parça.
export const aradaDuran = async (db: Db, emirIdler: readonly number[], malzemeId: number): Promise<string> => (await db.tek<{ m: string }>(
  `SELECT COALESCE(sum(a.m), 0)::text AS m FROM (${EMIRLI_AKIS_SQL}) a WHERE a.emir = ANY($2::int[]) AND a.statu IS NOT NULL AND a.kalite <> 'red'`, [[malzemeId], [...emirIdler]]))!.m;

// İşlerin ürettiği lotlar: yapılan, bugün duran ve kullanılabilir olanı. baskaIste: ürün başka bir işte tükenmiş.
export interface IsinUrunLotu { emirId: number; malzemeId: number; partiId: number; lotNo: string | null; yapilan: string; duran: string; kullanilabilir: string; baskaIste: boolean }
export const islerinUrunLotlari = (db: Db, emirIdler: readonly number[]): Promise<IsinUrunLotu[]> => db.sorgu(
  `WITH g AS (SELECT h.uretim_emri_id AS emir, h.malzeme_id AS malzeme, h.parti_id AS parti, sum(h.miktar) AS m FROM stok_hareketi h
               WHERE h.uretim_emri_id = ANY($1::int[]) AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND NOT EXISTS (SELECT 1 FROM stok_hareketi y WHERE y.geri_alinan_id = h.id) GROUP BY 1, 2, 3),
   l AS (SELECT emir, malzeme, parti FROM g UNION SELECT p.uretim_emri_id, p.malzeme_id, p.id FROM stok_parti p WHERE p.uretim_emri_id = ANY($1::int[]))
   SELECT l.emir::int AS "emirId", l.malzeme::int AS "malzemeId", l.parti::int AS "partiId", p.lot_no AS "lotNo", COALESCE(g.m, 0)::text AS yapilan, COALESCE(b.duran, 0)::text AS duran, COALESCE(b.kullanilabilir, 0)::text AS kullanilabilir,
          EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.parti_id = l.parti AND h.malzeme_id = l.malzeme AND h.uretim_emri_id IS DISTINCT FROM l.emir AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf'
                    AND NOT EXISTS (SELECT 1 FROM stok_hareketi y WHERE y.geri_alinan_id = h.id)) AS "baskaIste"
     FROM l JOIN stok_parti p ON p.id = l.parti LEFT JOIN g USING (emir, malzeme, parti)
          LEFT JOIN LATERAL (SELECT sum(b.miktar) AS duran, sum(b.miktar) FILTER (WHERE b.kalite_durumu IN ('serbest', 'sartli')) AS kullanilabilir FROM stok_bakiye b WHERE b.parti_id = l.parti AND b.malzeme_id = l.malzeme) b ON true
    ORDER BY 1, 3`, [[...emirIdler]]);
