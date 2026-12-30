import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { FASON_GONDERIMI, type GeriAlinacakCikis } from '../uretim/sorgular.ts';

// 5010: emre elle verilen malzemenin bölünen işe geçen payı (stok_elle_payi). Satır değişmez; geri dönüş ters satırdır (geri).
export interface EllePayiHam { kaynakEmirId: number; hedefEmirId: number; malzemeId: number; statuId: number | null; geri: boolean; miktar: string }
export const ellePaylari = (db: Db, emirIdler: readonly number[], malzemeId: number | null = null): Promise<EllePayiHam[]> => db.sorgu(
  `SELECT kaynak_emir_id AS "kaynakEmirId", hedef_emir_id AS "hedefEmirId", malzeme_id AS "malzemeId", statu_id AS "statuId", geri, sum(miktar)::text AS miktar
     FROM stok_elle_payi WHERE (kaynak_emir_id = ANY($1::int[]) OR hedef_emir_id = ANY($1::int[])) AND ($2::int IS NULL OR malzeme_id = $2)
    GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 3, 4, 5`, [[...emirIdler], malzemeId]);
export const ellePayiYaz = (
  db: Db, p: { malzemeId: number; statuId: number | null; kaynakEmirId: number; hedefEmirId: number; miktar: string; geri: boolean; neden: string; kisiId: number },
): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_elle_payi (malzeme_id, statu_id, kaynak_emir_id, hedef_emir_id, miktar, geri, neden, kisi_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [p.malzemeId, p.statuId, p.kaynakEmirId, p.hedefEmirId, p.miktar, p.geri, p.neden, p.kisiId]);
// 5022: iki iş arasında verilen nedenlerle geçen hammadde payının neti (gidiş eksi dönüş).
export const nedenliEllePayi = (db: Db, g: { kaynakEmirId: number; hedefEmirId: number; gidis: string; donus: string }): Promise<{ malzemeId: number; miktar: string }[]> => db.sorgu(
  `SELECT malzeme_id AS "malzemeId", sum(CASE WHEN geri THEN -miktar ELSE miktar END)::text AS miktar FROM stok_elle_payi
    WHERE statu_id IS NULL AND ((kaynak_emir_id = $1 AND hedef_emir_id = $2 AND NOT geri AND neden = $3) OR (kaynak_emir_id = $2 AND hedef_emir_id = $1 AND geri AND neden = $4))
    GROUP BY 1 ORDER BY 1`, [g.kaynakEmirId, g.hedefEmirId, g.gidis, g.donus]);
// 5022: emrin ayrılanında verilen nedenlerle gelen ve giden hammaddenin neti.
export const nedenliAyrilan = (db: Db, g: { uretimEmriId: number; gidis: string; donus: string }): Promise<{ malzemeId: number; miktar: string }[]> => db.sorgu(
  `SELECT malzeme_id AS "malzemeId", sum(CASE WHEN tur = 'ayir' THEN miktar ELSE -miktar END)::text AS miktar FROM stok_rezerve_kaydi
    WHERE uretim_emri_id = $1 AND statu_id IS NULL AND ((tur = 'ayir' AND neden = $2) OR (tur = 'kaldir' AND neden = $3))
    GROUP BY 1 ORDER BY 1`, [g.uretimEmriId, g.gidis, g.donus]);
// Emirlere elle verilmiş (iş emirsiz, geri alınmamış üretime sarf) ya da pay olarak geçmiş malzemeler.
export const elleMalzemeleri = (db: Db, emirIdler: readonly number[]): Promise<{ emirId: number; malzemeId: number }[]> => db.sorgu(
  `SELECT h.uretim_emri_id AS "emirId", h.malzeme_id AS "malzemeId" FROM stok_hareketi h
    WHERE h.uretim_emri_id = ANY($1::int[]) AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.is_emri_id IS NULL AND h.kaynak_statu_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
   UNION SELECT hedef_emir_id, malzeme_id FROM stok_elle_payi WHERE hedef_emir_id = ANY($1::int[]) ORDER BY 1, 2`, [[...emirIdler]]);
// Emir ve malzeme başına hammadde hâlindeki net pay: gelen eksi giden. Planlamanın "emre verilen" okumaları bunu ekler; hareket (maliyet, sarf fişi) değişmez.
export const emirlerinEllePayi = (db: Db, emirIdler: readonly number[]): Promise<{ emirId: number; malzemeId: number; miktar: string }[]> => db.sorgu(
  `SELECT x.emir AS "emirId", x.malzeme_id AS "malzemeId", sum(x.m)::text AS miktar FROM (
     SELECT hedef_emir_id AS emir, malzeme_id, miktar AS m FROM stok_elle_payi WHERE hedef_emir_id = ANY($1::int[]) AND statu_id IS NULL
     UNION ALL SELECT kaynak_emir_id, malzeme_id, -miktar FROM stok_elle_payi WHERE kaynak_emir_id = ANY($1::int[]) AND statu_id IS NULL) x
    GROUP BY 1, 2 HAVING sum(x.m) <> 0 ORDER BY 1, 2`, [[...emirIdler]]);
// Emirlere elle verilmiş, geri alınmamış hammadde çıkışları, en yeniden.
export const elleCikislari = (db: Db, emirIdler: readonly number[], malzemeId: number): Promise<(GeriAlinacakCikis & { uretimEmriId: number })[]> => db.sorgu(
  `SELECT h.id, h.uretim_emri_id AS "uretimEmriId", h.miktar::text AS miktar, h.kaynak_konum_id AS "konumId", h.parti_id AS "partiId", NULL::int AS "statuId",
          COALESCE(h.kaynak_kalite_durumu, 'serbest') AS "kaliteDurumu", h.onayli_eksi AS "onayliEksi" FROM stok_hareketi h
    WHERE h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = $2 AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.is_emri_id IS NULL AND h.kaynak_statu_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
    ORDER BY h.id DESC`, [[...emirIdler], malzemeId]);
// Emrin bu hâldeki parçası istasyondan fasona, sayılmadan (onaylı eksiyle) gönderilmiş mi?
export const gidisEksisiVarMi = async (db: Db, a: { uretimEmriId: number; malzemeId: number; konumId: number; statuId: number }): Promise<boolean> =>
  (await db.tek(
    `SELECT 1 FROM stok_hareketi h WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.kaynak_konum_id = $3 AND h.kaynak_statu_id = $4 AND h.hedef_statu_id = $4
        AND h.tur = 'transfer' AND h.onayli_eksi AND h.parti_id IS NULL AND h.aciklama LIKE '${FASON_GONDERIMI}%' LIMIT 1`, [a.uretimEmriId, a.malzemeId, a.konumId, a.statuId])) !== null;
// Üretim lotlarının kendi partisi ve bu partide hammaddeden hâle geçmiş net miktar.
export const lotlarinGecen = (db: Db, a: { refakatIdler: readonly number[]; malzemeId: number; statuId: number }): Promise<{ refakatPartisiId: number; partiId: number; gecen: string }[]> => db.sorgu(
  `SELECT r.id AS "refakatPartisiId", p.id::int AS "partiId",
          COALESCE((SELECT sum(CASE WHEN h.kaynak_statu_id IS NULL THEN h.miktar ELSE -h.miktar END) FROM stok_hareketi h
             WHERE h.malzeme_id = $2 AND h.parti_id = p.id AND h.tur = 'transfer'
               AND ((h.kaynak_statu_id IS NULL AND h.hedef_statu_id = $3) OR (h.kaynak_statu_id = $3 AND h.hedef_statu_id IS NULL))), 0)::text AS gecen
     FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id AND p.malzeme_id = $2
    WHERE r.id = ANY($1::int[]) AND r.lot_no IS NOT NULL ORDER BY r.id`, [[...a.refakatIdler], a.malzemeId, a.statuId]);
// 2522: elle verişin sayıları. Payı geri dönen parti sayılmaz; ana işin geri aldığı kendi payı da pay almak değildir.
const ELLE_CIKIS = `h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.uretim_emri_id IS NOT NULL AND h.is_emri_id IS NULL AND h.kaynak_statu_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`;
export const elleVerisSayilari = async (db: Db, acikEmirler: readonly number[], gun: number): Promise<{ zaman: string; kayit: number; is: number; acikIs: number; payAlanParti: number }> => (await db.tek<{
  zaman: string; kayit: number; is: number; acikIs: number; payAlanParti: number;
}>(
  `SELECT ${zamanMetni('now()')} AS zaman, s.*,
          (SELECT count(DISTINCT h.uretim_emri_id) FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($1::int[]) AND ${ELLE_CIKIS})::int AS "acikIs",
          (SELECT count(DISTINCT x.emir) FROM (
             SELECT y.emir FROM stok_elle_payi p CROSS JOIN LATERAL (VALUES (p.hedef_emir_id, p.miktar), (p.kaynak_emir_id, -p.miktar)) AS y (emir, m)
              WHERE (p.hedef_emir_id = ANY($1::int[]) OR p.kaynak_emir_id = ANY($1::int[])) AND y.emir = ANY($1::int[]) GROUP BY y.emir, p.malzeme_id, p.statu_id HAVING sum(y.m) > 0) x)::int AS "payAlanParti"
     FROM (SELECT count(*)::int AS kayit, (count(DISTINCT h.uretim_emri_id))::int AS "is" FROM stok_hareketi h WHERE h.zaman > now() - make_interval(days => $2) AND ${ELLE_CIKIS}) s`,
  [[...acikEmirler], gun]))!;
