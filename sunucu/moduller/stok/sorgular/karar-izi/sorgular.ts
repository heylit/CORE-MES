import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { KALITE_KARARI } from '../../red-paylari-kurallar.ts';
import { EMIRLI_AKIS_SQL } from '../uretim/sorgular.ts';

type Yer = { malzemeId: number; statuId: number | null; konumId: number; partiId: number | null };
// İlk parça kararının geri alınmamış stok hareketleri: iş, yer ve karar başına.
export interface KararHareketi extends Yer { uretimEmriId: number; hedef: KaliteDurumu; zaman: string }
export const kararHareketleri = (db: Db, gun: number): Promise<KararHareketi[]> => db.sorgu(
  `SELECT h.malzeme_id AS "malzemeId", h.kaynak_statu_id AS "statuId", h.kaynak_konum_id AS "konumId", h.parti_id AS "partiId", h.uretim_emri_id AS "uretimEmriId",
          h.hedef_kalite_durumu AS hedef, ${zamanMetni('max(h.zaman)')} AS zaman
     FROM stok_hareketi h
    WHERE h.kaynak_kalite_durumu = 'karar_bekliyor' AND h.aciklama LIKE 'Kalite kararı: %' AND h.uretim_emri_id IS NOT NULL AND h.zaman > now() - make_interval(days => $1)
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
    GROUP BY 1, 2, 3, 4, 5, 6 ORDER BY max(h.zaman) DESC, 5`, [gun]);
// Kararın yazdığı kaliteyi sonradan elle değiştirenler: parçaya bakılmış ve kaydı düzeltilmiştir. Uygunsuzluk sürerken verilen onay parçayı aynı
// işlemde kırmızıya geri verir; o hareket kararındır, düzeltme değildir.
export const kararDuzeltmeleri = (db: Db, malzemeIdler: readonly number[], gun: number): Promise<(Yer & { kaliteDurumu: KaliteDurumu; zaman: string; miktar: string })[]> => db.sorgu(
  `SELECT h.malzeme_id AS "malzemeId", h.kaynak_statu_id AS "statuId", h.kaynak_konum_id AS "konumId", h.parti_id AS "partiId", h.kaynak_kalite_durumu AS "kaliteDurumu", ${zamanMetni('h.zaman')} AS zaman, h.miktar::text AS miktar
     FROM stok_hareketi h
    WHERE h.malzeme_id = ANY($1::int[]) AND h.kaynak_kalite_durumu IN ('serbest', 'red') AND h.hedef_kalite_durumu IN ('serbest', 'red')
      AND h.hedef_kalite_durumu <> h.kaynak_kalite_durumu AND h.zaman > now() - make_interval(days => $2) AND h.geri_alinan_id IS NULL AND COALESCE(h.aciklama, '') NOT LIKE '${KALITE_KARARI}: %'
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [[...malzemeIdler], gun]);
// Malzemelerin karar bekleyen satırlarında işlerin neti. Yola çıkan parça gönderenin satırında durur, burada da düşülmez.
export const kararNetleri = (db: Db, malzemeIdler: readonly number[]): Promise<(Yer & { uretimEmriId: number; net: string })[]> => db.sorgu(
  `SELECT a.malzeme AS "malzemeId", a.statu AS "statuId", a.konum AS "konumId", a.parti AS "partiId", a.emir AS "uretimEmriId", sum(a.m)::text AS net
     FROM (${EMIRLI_AKIS_SQL}) a WHERE a.kalite = 'karar_bekliyor' AND a.id IS NOT NULL GROUP BY 1, 2, 3, 4, 5 HAVING sum(a.m) <> 0`, [[...malzemeIdler]]);
export const kararYerleri = (db: Db, malzemeIdler: readonly number[]): Promise<(Yer & { kaliteDurumu: KaliteDurumu; miktar: string; konumKod: string; lotNo: string | null })[]> => db.sorgu(
  `SELECT b.malzeme_id AS "malzemeId", b.statu_id AS "statuId", b.konum_id AS "konumId", b.parti_id AS "partiId", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar, k.kod AS "konumKod", p.lot_no AS "lotNo"
     FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
    WHERE b.malzeme_id = ANY($1::int[])`, [[...malzemeIdler]]);
