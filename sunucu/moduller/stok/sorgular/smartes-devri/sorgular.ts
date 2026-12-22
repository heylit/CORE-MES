import type { Db } from '#cekirdek/db.ts';
import { FASON_GIDIS_DUZELTMESI, FASON_GONDERIMI } from '../uretim/sorgular.ts';

// 4679: SmartES emrinin fason önünde bekleyen parçasının açılış devri. "Bir kez" gerçeği hareketin kendisidir: fason adıma bağlı, bu
// açıklamayla yazılmış ve geri alınmamış üretim girişi. Aynı adıma bağlı başka hareket (gidiş, dönüş, elle) iz sayılmaz.
export const SMARTES_DEVRI = 'SmartES açılış devri';
const GERI_ALINMAMIS = 'NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)';

export const fasonOnuGirisiVarMi = async (db: Db, isEmriId: number): Promise<boolean> => (await db.tek(
  `SELECT 1 FROM stok_hareketi h WHERE h.is_emri_id = $1 AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND h.aciklama LIKE '${SMARTES_DEVRI}%' AND ${GERI_ALINMAMIS} LIMIT 1`,
  [isEmriId])) !== null;

// Emir açıldıktan sonra parçayı bu statüye elle getiren net miktar (Stok Merkezi: statü değiştir, sayım). emirli: emrin kendi partisinde;
// emirsiz: hiçbir emre bağlı olmayan partide (hangi emrin parçası olduğu bilinmez).
export const elleStatuNeti = async (db: Db, g: { malzemeId: number; statuId: number | null; uretimEmriId: number; acilma: string }): Promise<{ emirli: string; emirsiz: string }> =>
  (await db.tek<{ emirli: string; emirsiz: string }>(
    `SELECT COALESCE(sum(y.m) FILTER (WHERE p.uretim_emri_id = $3), 0)::text AS emirli, COALESCE(sum(y.m) FILTER (WHERE p.uretim_emri_id IS NULL), 0)::text AS emirsiz
       FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id
      CROSS JOIN LATERAL (SELECT CASE WHEN h.hedef_konum_id IS NOT NULL AND h.hedef_statu_id IS NOT DISTINCT FROM $2::int THEN h.miktar ELSE 0 END
                               - CASE WHEN h.kaynak_konum_id IS NOT NULL AND h.kaynak_statu_id IS NOT DISTINCT FROM $2::int THEN h.miktar ELSE 0 END AS m) y
      WHERE h.malzeme_id = $1 AND h.uretim_emri_id IS NULL AND h.tur IN ('transfer', 'sayim_fazla', 'sayim_eksik') AND ${GERI_ALINMAMIS}
        AND h.zaman >= $4::timestamptz`, [g.malzemeId, g.statuId, g.uretimEmriId, g.acilma]))!;

// Fason gidişlerinin stoktan firmaya taşıdığı net miktar (gidiş düzeltmesinin geri getirdiği düşülür); bağ açıklamadaki gidiş kimliğidir.
export const gidislerinTasidigi = async (db: Db, g: { uretimEmriId: number; malzemeId: number; gidisler: readonly number[] }): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(CASE WHEN h.aciklama LIKE '${FASON_GONDERIMI}%' THEN h.miktar ELSE -h.miktar END), 0)::text AS m
       FROM stok_hareketi h
      WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.tur = 'transfer' AND (h.aciklama LIKE '${FASON_GONDERIMI}%' OR h.aciklama LIKE '${FASON_GIDIS_DUZELTMESI}%')
        AND substring(h.aciklama FROM '· gidis ([0-9]+)') = ANY($3::text[]) AND ${GERI_ALINMAMIS}`, [g.uretimEmriId, g.malzemeId, g.gidisler.map(String)]))!.m;
