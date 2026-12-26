import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// 5202: işe bağlı hareketlerin malzeme ve hâl başına net etkisi. Geri alma aslının tersidir, onun türüyle sayılır. Konumu ya da kalitesi değişen
// ama hâli değişmeyen taşıma netleşir. elle: işin adımı yazılmadan verilen hammadde; sayımın hareketi değildir. Ürünün sevki ve
// numunesi üretimden sonradır, burada yoktur. fasonRed: firmada reddedilmiş parça işlenmeden dönmüş. elleGeri: elle verilen geri alınmış ya da azaltılmış.
export interface NetHareketHam { emirId: number; malzemeId: number; statuId: number | null; net: string; elle: string; aciklamalar: string[] | null; fasonRed: boolean; elleGeri: boolean }
export const emirlerinNetHareketi = (db: Db, emirIdleri: readonly number[]): Promise<NetHareketHam[]> => db.sorgu(
  `WITH h AS (
     SELECT h.id, COALESCE(h.uretim_emri_id, a.uretim_emri_id) AS emir, h.malzeme_id, h.miktar, h.kaynak_konum_id, h.hedef_konum_id, h.kaynak_statu_id, h.hedef_statu_id, h.kaynak_kalite_durumu = 'red' AS red, a.id IS NOT NULL AS geri,
            COALESCE(a.tur, h.tur) AS tur, COALESCE(a.cikis_nedeni, h.cikis_nedeni) AS neden, COALESCE(a.is_emri_id, h.is_emri_id) AS adim, COALESCE(a.aciklama, h.aciklama) AS aciklama
       FROM stok_hareketi h LEFT JOIN stok_hareketi a ON a.id = h.geri_alinan_id
      WHERE h.uretim_emri_id = ANY($1::int[]) OR a.uretim_emri_id = ANY($1::int[])),
   e AS (SELECT *, tur = 'cikis' AND neden = 'uretime_sarf' AND adim IS NULL AND COALESCE(kaynak_statu_id, hedef_statu_id) IS NULL AS elle FROM h WHERE tur <> 'cikis' OR neden IN ('uretime_sarf', 'fire')),
   y AS (
     SELECT emir, malzeme_id, hedef_statu_id AS statu, miktar AS m, elle, aciklama, red, geri, kaynak_statu_id IS DISTINCT FROM hedef_statu_id OR kaynak_konum_id IS NULL AS degisen FROM e WHERE hedef_konum_id IS NOT NULL
     UNION ALL SELECT emir, malzeme_id, kaynak_statu_id, -miktar, elle, aciklama, red, geri, kaynak_statu_id IS DISTINCT FROM hedef_statu_id OR hedef_konum_id IS NULL FROM e WHERE kaynak_konum_id IS NOT NULL)
   SELECT emir AS "emirId", malzeme_id AS "malzemeId", statu AS "statuId", COALESCE(sum(m) FILTER (WHERE NOT elle), 0)::text AS net, COALESCE(-sum(m) FILTER (WHERE elle), 0)::text AS elle,
          array_agg(DISTINCT split_part(COALESCE(aciklama, ''), ' · ', 1)) FILTER (WHERE degisen AND NOT elle) AS aciklamalar,
          COALESCE(bool_or(red AND NOT degisen AND aciklama LIKE 'Fason dönüşü%'), false) AS "fasonRed",
          COALESCE(bool_or(elle AND geri), false) AS "elleGeri"
     FROM y GROUP BY 1, 2, 3`, [[...emirIdleri]]);
// Gece günü eşik saatinde değişir (İstanbul): eşikten önce koşan tur bir önceki geceninkidir.
export const geceGunu = async (db: Db, saat: number): Promise<{ gun: string; zaman: string }> => (await db.tek<{ gun: string; zaman: string }>(
  `SELECT to_char((now() AT TIME ZONE 'Europe/Istanbul') - make_interval(hours => $1), 'YYYY-MM-DD') AS gun, ${zamanMetni('now()')} AS zaman`, [saat]))!;
// Sayım düzeltmesi işe bağlı değildir: ailenin o malzemedeki son hareketinden sonra, o hâldeki hareketinin geçtiği konumda yazılan düzeltmeler.
// Aynı hammaddenin işin hiç uğramadığı bir konumda sayılması bu işin farkını kapatmaz.
export const sonradanSayilanHaller = (db: Db, emirIdleri: readonly number[], malzemeIdler: readonly number[]): Promise<{ malzemeId: number; statuId: number | null }[]> => db.sorgu(
  `WITH i AS (SELECT id, malzeme_id, kaynak_konum_id, kaynak_statu_id, hedef_konum_id, hedef_statu_id FROM stok_hareketi WHERE uretim_emri_id = ANY($1::int[]) AND malzeme_id = ANY($2::int[])),
   son AS (SELECT malzeme_id, max(id) AS id FROM i GROUP BY 1),
   yer AS (SELECT malzeme_id, kaynak_konum_id AS konum, kaynak_statu_id AS statu FROM i WHERE kaynak_konum_id IS NOT NULL
           UNION SELECT malzeme_id, hedef_konum_id, hedef_statu_id FROM i WHERE hedef_konum_id IS NOT NULL)
   SELECT DISTINCT s.malzeme_id AS "malzemeId", yer.statu AS "statuId"
     FROM stok_hareketi s JOIN son ON son.malzeme_id = s.malzeme_id AND s.id > son.id
     JOIN yer ON yer.malzeme_id = s.malzeme_id AND yer.konum = COALESCE(s.kaynak_konum_id, s.hedef_konum_id) AND yer.statu IS NOT DISTINCT FROM COALESCE(s.kaynak_statu_id, s.hedef_statu_id)
    WHERE s.tur IN ('sayim_fazla', 'sayim_eksik') AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = s.id)`, [[...emirIdleri], [...malzemeIdler]]);
