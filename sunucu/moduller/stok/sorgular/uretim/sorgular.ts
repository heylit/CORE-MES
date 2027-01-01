import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KaliteDurumu, KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { ALT_IS_SONRA_SAYDI, MALZEMENIN_KARARINI_BEKLER, MALZEMESI_REDDEDILMIS, SARTLI_GELDI } from '../../gecen-karar-kurallar.ts';
import { EKSI_KAPANDI, MALZEME_YERI_TURLERI, RAFA_HEDEF_TURLERI, type AlanGecisi, type EksiOlayi, type FasonKaynakYerleri, type HamOlayi, type SevkBakiyesi } from '../../kurallar.ts';
import { KUSURLU_GECIS } from '../../red-paylari-kurallar.ts';
import { FASON_GKK_ACIKLAMASI, FASON_NCR_KALIBI } from '../fason-gkk/sorgular.ts';
import { AYRILAN_REDDI } from '../../red-paylari-kurallar.ts';
import { AYRILMIS_SQL, HATALI_PAYI_DEGIL_SQL, HATALI_PAYI_SQL, HATALI_TESLIMI_DEGIL_SQL, KULLANILABILIR_SQL, TAKIM_YERI_SQL, devreyeFisiSql } from '../ortak/sorgular.ts';

// ---- Üretim sayımının stoğa yansıması (kart #1289) ----------------------------------------------------------------------------
// İstasyon konumunda emrin partisindeki bakiyeler (satırı kilitlemez; değişim bakiyeyi kendisi kilitler) ve her satırdan yoldaki
// teslime ayrılan miktar. Yoldaki teslim bakiyeyi kaynakta bırakır; ayrılan kısım düzeltmeyle düşülemez.
// Emrin parçası kalite durumuyla taşınır: karar bekleyen ve red parça da üretimde ilerler (135).
// 4335: emirler dizisi emri ve üste birleşmiş kollarını verir (kolun partisindeki parça üstte sürer).
export const istasyondakiEmirBakiyeleri = (db: Db, konumId: number, malzemeId: number, emirler: number | readonly number[]): Promise<{ partiId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; ayrilan: string }[]> =>
  db.sorgu(
    `SELECT b.parti_id AS "partiId", b.statu_id AS "statuId", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar,
            COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                        AND t.parti_id = b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0)::text AS ayrilan
       FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.konum_id = $1 AND b.malzeme_id = $2 AND p.uretim_emri_id = ANY($3::int[]) AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')}
      ORDER BY b.ilk_giris, b.parti_id`, [konumId, malzemeId, [emirler].flat()]);
// 4298 (D4, Risk k1/k2): emrin hareketleriyle kabul konumlarına (konum verilirse yalnız o konuma) net giren (giren eksi çıkan) kullanılabilir
// parça, konum, parti, statü ve kalite başına. Geri alınan hareket ve geri alma satırı sayılmaz. Hareketin emri esastır: aynı kabulde aynı
// kart ve statüdeki başka emrin parçası (emir partili olmayan tedarikçi partisi dahil) buraya girmez. statuId verilmezse bütün statüler.
// 5229: kol, üst işin adıyla duran parçayı alıp kendi adıyla geri getirebilir. Girişinden fazla çıkan üst işindi; sonra giren ona sayılmaz.
export const emrinKabuldekiNeti = (
  db: Db, malzemeId: number, emirler: readonly number[], secim: { statuId?: number | null; konumId?: number } = {},
): Promise<{ konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }[]> =>
  db.sorgu(
    `WITH h AS (
       SELECT h.id::numeric AS id, h.hedef_konum_id AS konum, COALESCE(h.hedef_parti_id, h.parti_id) AS parti, h.hedef_statu_id AS statu, h.hedef_kalite_durumu AS kalite, h.miktar AS m
         FROM stok_hareketi h JOIN stok_konum k ON k.id = h.hedef_konum_id
        WHERE h.uretim_emri_id = ANY($2::int[]) AND h.malzeme_id = $1 AND (CASE WHEN $5::int IS NULL THEN k.tur = 'kabul' ELSE k.id = $5 END)
          AND h.geri_alinan_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
       UNION ALL
       SELECT h.id, h.kaynak_konum_id, h.parti_id, h.kaynak_statu_id, h.kaynak_kalite_durumu, -h.miktar
         FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id
        WHERE h.uretim_emri_id = ANY($2::int[]) AND h.malzeme_id = $1 AND (CASE WHEN $5::int IS NULL THEN k.tur = 'kabul' ELSE k.id = $5 END)
          AND h.geri_alinan_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
       UNION ALL
       SELECT d.id, d.konum, d.parti, d.statu, d.kalite, d.m
         FROM ${ARTAN_DEVRI_AKISI_SQL} d JOIN stok_konum k ON k.id = d.konum
        WHERE d.emir = ANY($2::int[]) AND d.malzeme = $1 AND (CASE WHEN $5::int IS NULL THEN k.tur = 'kabul' ELSE k.id = $5 END)
     ), y AS (SELECT h.*, sum(m) OVER (PARTITION BY konum, parti, statu, kalite ORDER BY id) AS yuruyen FROM h)
     SELECT konum AS "konumId", parti AS "partiId", statu AS "statuId", kalite AS "kaliteDurumu", (sum(m) - LEAST(min(yuruyen), 0))::text AS miktar
       FROM y WHERE kalite IN ('serbest', 'sartli') AND ($3::boolean OR statu IS NOT DISTINCT FROM $4::int)
      GROUP BY 1, 2, 3, 4 HAVING sum(m) > LEAST(min(yuruyen), 0) ORDER BY 1, 2`,
    [malzemeId, emirler, secim.statuId === undefined, secim.statuId ?? null, secim.konumId ?? null]);
// 3871 a: emrin partisinden kabul konumunda kullanılabilir (serbest, şartlı) parça; girdisiz rotada fason dönüşü GKK'dan buraya düşer.
// En eski önce; yoldaki teslime ayrılan ayrıca döner.
export const kabuldekiEmirBakiyeleri = (db: Db, malzemeId: number, emirler: readonly number[]): Promise<{ konumId: number; partiId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; ayrilan: string }[]> =>
  db.sorgu(
    `SELECT b.konum_id AS "konumId", b.parti_id AS "partiId", b.statu_id AS "statuId", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar,
            COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                        AND t.parti_id = b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0)::text AS ayrilan
       FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id
      WHERE k.tur = 'kabul' AND b.malzeme_id = $1 AND p.uretim_emri_id = ANY($2::int[]) AND b.miktar > 0 AND b.kalite_durumu IN ('serbest', 'sartli')
      ORDER BY b.ilk_giris, b.parti_id`, [malzemeId, emirler]);
// 3888 a: emrin partisinden karantina konumunda GKK kararı bekleyen miktar (fason dönüşü yalnız karantinaya girer); yoksa 0. İstasyonda
// ilk parça kararı bekleyen sayım bu değildir.
export const emrinKararBekleyeni = async (db: Db, malzemeId: number, emirler: readonly number[]): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id
      WHERE k.tur = 'karantina' AND b.malzeme_id = $1 AND p.uretim_emri_id = ANY($2::int[]) AND b.miktar > 0 AND b.kalite_durumu = 'karar_bekliyor' AND ${HATALI_PAYI_DEGIL_SQL('b')}`, [malzemeId, emirler]))?.m ?? '0';
// 3982: emrin firma konumlarında (yolda, fason) duran ve karantinada GKK kararı bekleyen parçası, malzeme başına (binde metin). Emrin
// partisindeki parça bakiyeden okunur; girdili emirde fasona giden yarı parça tedarikçi partisindedir (partide emir yok), o kısım emre
// yazılmış hareketlerin net toplamıdır (giren eksi çıkan, eksi sıfıra kırpılır). İkisi ayrık: hareket tarafı emir partisini saymaz.
export const emirlerinFasonParcalari = (db: Db, emirIdleri: readonly number[]): Promise<{ uretimEmriId: number; malzemeId: number; firmada: string; kararBekliyor: string }[]> =>
  db.sorgu(
    `SELECT e.id AS "uretimEmriId", x.* FROM unnest($1::int[]) AS e(id) CROSS JOIN LATERAL (
     WITH partili AS (
       SELECT b.malzeme_id AS m,
              COALESCE(sum(b.miktar) FILTER (WHERE k.firma_yeri), 0) AS firmada,
              COALESCE(sum(b.miktar) FILTER (WHERE k.tur = 'karantina' AND b.kalite_durumu = 'karar_bekliyor'), 0) AS bekleyen
         FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id
        WHERE p.uretim_emri_id = e.id AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')}
        GROUP BY b.malzeme_id),
     yari AS (
       SELECT h.malzeme_id AS m,
              GREATEST(COALESCE(sum(h.miktar) FILTER (WHERE hk.firma_yeri), 0) - COALESCE(sum(h.miktar) FILTER (WHERE kk.firma_yeri), 0), 0) AS firmada,
              GREATEST(COALESCE(sum(h.miktar) FILTER (WHERE hk.tur = 'karantina' AND h.hedef_kalite_durumu = 'karar_bekliyor'), 0)
                     - COALESCE(sum(h.miktar) FILTER (WHERE kk.tur = 'karantina' AND h.kaynak_kalite_durumu = 'karar_bekliyor'), 0), 0) AS bekleyen
         FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id
              LEFT JOIN stok_konum hk ON hk.id = h.hedef_konum_id LEFT JOIN stok_konum kk ON kk.id = h.kaynak_konum_id
        WHERE h.uretim_emri_id = e.id AND p.uretim_emri_id IS DISTINCT FROM e.id
        GROUP BY h.malzeme_id),
     hepsi AS (SELECT * FROM partili UNION ALL SELECT * FROM yari)
     SELECT m AS "malzemeId", sum(firmada)::text AS firmada, sum(bekleyen)::text AS "kararBekliyor"
       FROM hepsi GROUP BY m HAVING sum(firmada) > 0 OR sum(bekleyen) > 0 ORDER BY m) x`, [emirIdleri]);
// 3888 a: son adımın kabulden aldığı ve geri taşıdığı fason dönüşü hareketlerinin açıklama ekleri (sayım açıklamasının sonunda).
export const DONEN_ALINDI = ' · fason dönüşü alındı';
export const DONEN_GERI = ' · fason dönüşü geri';
// 3888 a: kabul konumunda anahtar (konum, parti, statü, kalite) başına son adımın alabileceği fason dönüşü: GKK kararının ya da uygunsuzluk
// kapanışının (4825) kabule bıraktığı, eksi son adımın aldığı ve lotuna kavuşan (4748), artı geri taşıdığı. Kabuldeki başka parça (iade,
// elle giriş) burada yoktur, alınmaz.
export const alinabilirDonenler = (db: Db, malzemeId: number, emirler: readonly number[]): Promise<{ konumId: number; partiId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }[]> =>
  db.sorgu(
    `WITH h AS (
       SELECT h.hedef_konum_id AS konum, COALESCE(h.hedef_parti_id, h.parti_id) AS parti, h.hedef_statu_id AS statu, h.hedef_kalite_durumu AS kalite, h.miktar AS m
         FROM stok_hareketi h JOIN stok_konum k ON k.id = h.hedef_konum_id
        WHERE h.uretim_emri_id = ANY($2::int[]) AND h.malzeme_id = $1 AND h.tur = 'transfer' AND k.tur = 'kabul' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
          AND (h.aciklama LIKE '${FASON_GKK_ACIKLAMASI}%' OR h.aciklama LIKE '%${DONEN_GERI}' OR h.aciklama ~ '${FASON_NCR_KALIBI}')
       UNION ALL
       SELECT h.kaynak_konum_id, h.parti_id, h.kaynak_statu_id, h.kaynak_kalite_durumu, -h.miktar
         FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id
        WHERE h.uretim_emri_id = ANY($2::int[]) AND h.malzeme_id = $1 AND h.tur = 'transfer' AND k.tur = 'kabul' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
          AND (h.aciklama LIKE '%${DONEN_ALINDI}' OR h.aciklama LIKE '${FASON_GKK_ACIKLAMASI}%')
     )
     SELECT konum AS "konumId", parti AS "partiId", statu AS "statuId", kalite AS "kaliteDurumu", sum(m)::text AS miktar
       FROM h WHERE kalite IN ('serbest', 'sartli') GROUP BY 1, 2, 3, 4 HAVING sum(m) > 0`, [malzemeId, emirler]);
// 3888 a: son adımın kabulden alıp henüz geri taşımadığı fason dönüşü, kabuldeki anahtarıyla (en son alınan önce). İstasyonda yerinde çevrilen
// (statü, kalite) aynı açıklamayı taşır ama taşınmış değildir, girmez.
export const alinmisDonenler = (db: Db, malzemeId: number, emirler: readonly number[]): Promise<{ konumId: number; partiId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }[]> =>
  db.sorgu(
    `WITH h AS (
       SELECT h.kaynak_konum_id AS konum, h.parti_id AS parti, h.kaynak_statu_id AS statu, h.kaynak_kalite_durumu AS kalite, h.miktar AS m, h.id
         FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($2::int[]) AND h.malzeme_id = $1 AND h.tur = 'transfer' AND h.kaynak_konum_id <> h.hedef_konum_id AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AND h.aciklama LIKE '%${DONEN_ALINDI}'
       UNION ALL
       SELECT h.hedef_konum_id, COALESCE(h.hedef_parti_id, h.parti_id), h.hedef_statu_id, h.hedef_kalite_durumu, -h.miktar, NULL
         FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($2::int[]) AND h.malzeme_id = $1 AND h.tur = 'transfer' AND h.kaynak_konum_id <> h.hedef_konum_id AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AND h.aciklama LIKE '%${DONEN_GERI}'
     )
     SELECT konum AS "konumId", parti AS "partiId", statu AS "statuId", kalite AS "kaliteDurumu", sum(m)::text AS miktar
       FROM h GROUP BY 1, 2, 3, 4 HAVING sum(m) > 0 ORDER BY max(id) DESC NULLS LAST`, [malzemeId, emirler]);
// 5420: emirlerin bu istasyonda bir hâle (statü ve kalite) çevirdiği (ileri) ve o hâlden çıkardığı parça, eskiden yeniye; statuId ve kalite öteki
// uçtur. alinan: fason dönüşüyle başka yerden alınırken çevrildi ya da oraya geri taşınırken çıktı.
export const istasyondakiCevirmeler = async (
  db: Db, a: { malzemeId: number; konumId: number; statuId: number | null; kalite: KaliteDurumu; partiId: number; emirler: readonly number[] },
): Promise<{ ileri: boolean; alinan: boolean; statuId: number | null; kalite: KaliteDurumu; miktar: string }[]> => db.sorgu(
  `SELECT x.ileri, COALESCE(h.aciklama LIKE '%${DONEN_ALINDI}' OR h.aciklama LIKE '%${DONEN_GERI}', false) AS alinan, h.miktar::text AS miktar,
          CASE WHEN x.ileri THEN h.kaynak_statu_id ELSE h.hedef_statu_id END AS "statuId", CASE WHEN x.ileri THEN h.kaynak_kalite_durumu ELSE h.hedef_kalite_durumu END AS kalite
     FROM stok_hareketi h CROSS JOIN LATERAL (SELECT h.hedef_statu_id IS NOT DISTINCT FROM $3::int AND h.hedef_kalite_durumu = $4 AS ileri,
                                                     h.kaynak_statu_id IS NOT DISTINCT FROM $3::int AND h.kaynak_kalite_durumu = $4 AS geri) x
    WHERE h.malzeme_id = $1 AND h.kaynak_konum_id = $2 AND h.hedef_konum_id = $2 AND h.parti_id = ANY($5::int[]) AND h.uretim_emri_id = ANY($6::int[]) AND h.tur = 'transfer'
      AND x.ileri <> x.geri AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
    ORDER BY h.id`, [a.malzemeId, a.konumId, a.statuId, a.kalite, await eskiPartileriyle(db, a.partiId), a.emirler]);
// 5231, 5578: emirlerin ürününün istasyona gelen ve oradan giden taşımaları ile firmaya gidişi ve dönüşü, eskiden yeniye. Son adımın sayımının ve geri
// almasının taşıdığı girmez. op dönüşün, gidisId gidişin fason kaydıdır.
export const istasyonVeFasonYolu = (db: Db, malzemeId: number, konumId: number, emirler: readonly number[]): Promise<{
  kaynakId: number; hedefId: number; miktar: string; yon: 'tasima' | 'gidis' | 'donus'; op: number | null; gidisId: number | null;
}[]> => db.sorgu(
  `SELECT h.kaynak_konum_id AS "kaynakId", h.hedef_konum_id AS "hedefId", h.miktar::text AS miktar, x.yon,
          CASE x.yon WHEN 'donus' THEN substring(h.aciklama FROM ' · OP ([0-9]+)$')::int END AS op, CASE x.yon WHEN 'gidis' THEN substring(h.aciklama FROM '· gidis ([0-9]+)$')::int END AS "gidisId"
     FROM stok_hareketi h JOIN stok_konum hk ON hk.id = h.hedef_konum_id JOIN stok_konum kk ON kk.id = h.kaynak_konum_id
     CROSS JOIN LATERAL (SELECT CASE WHEN hk.firma_yeri THEN 'gidis' WHEN kk.firma_yeri THEN 'donus' ELSE 'tasima' END AS yon) x
    WHERE h.malzeme_id = $1 AND h.uretim_emri_id = ANY($3::int[]) AND h.tur = 'transfer' AND h.kaynak_konum_id <> h.hedef_konum_id
      AND ($2 IN (h.kaynak_konum_id, h.hedef_konum_id) OR hk.firma_yeri <> kk.firma_yeri) AND NOT (hk.firma_yeri AND kk.firma_yeri)
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      AND (h.aciklama IS NULL OR (h.aciklama NOT LIKE '%${DONEN_ALINDI}' AND h.aciklama NOT LIKE '%${DONEN_GERI}'))
    ORDER BY h.id`, [malzemeId, konumId, emirler]);
// 5231: emir başına ürünün işletmedeki akışı: elle üretim girişi (girilen) ile firmaya giden ve dönen. eldeki: girilen ve dönenden kalan, usttenAlinan
// ile birlikte; firmada açılan ürün işletmeye dönüşle girer, girişte sayılmaz. usttenAlinan: emrin firmaya kendi elindekinden fazla gönderdiği, bölünen işte üst işin parçasıdır.
export const donenAkislari = (db: Db, malzemeId: number, emirler: readonly number[]): Promise<{ uretimEmriId: number; girilen: string; eldeki: string; usttenAlinan: string; dondu: boolean }[]> =>
  db.sorgu(
    `WITH h AS (
       SELECT h.id, h.uretim_emri_id AS emir, h.tur = 'giris' AS giris, h.miktar,
              CASE WHEN h.tur = 'giris' AND hk.firma_yeri THEN 0 WHEN h.tur = 'giris' OR kk.firma_yeri THEN h.miktar ELSE -h.miktar END AS m
         FROM stok_hareketi h LEFT JOIN stok_konum kk ON kk.id = h.kaynak_konum_id LEFT JOIN stok_konum hk ON hk.id = h.hedef_konum_id
        WHERE h.malzeme_id = $1 AND h.uretim_emri_id = ANY($2::int[]) AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
          AND ((h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND COALESCE(h.aciklama, '') NOT LIKE '${URETIM_SAYIMI}%')
            OR (h.tur = 'transfer' AND COALESCE(kk.firma_yeri, false) <> COALESCE(hk.firma_yeri, false)))
     ), y AS (SELECT h.*, sum(m) OVER (PARTITION BY emir ORDER BY id) AS yuruyen FROM h)
     SELECT emir AS "uretimEmriId", COALESCE(sum(miktar) FILTER (WHERE giris), 0)::text AS girilen, (sum(m) - LEAST(min(yuruyen), 0))::text AS eldeki,
            (-LEAST(min(yuruyen), 0))::text AS "usttenAlinan", bool_or(NOT giris AND m > 0) AS dondu
       FROM y GROUP BY emir`, [malzemeId, emirler]);
// 5235: emirlerin ürününün işletmeden fire çıkışları. sayim: hurda sayımınınki; elle: sağlam ya da şartlı parçanın elle çıkışı; diger: reddedilen parçanınki.
// Firmada hasarlı çıkan parça işletmeye dönmemiştir, girmez. konumId verilirse yalnız o konumdan çıkanlar.
export interface UrunFiresi { uretimEmriId: number; isEmriId: number | null; tur: 'sayim' | 'elle' | 'diger'; miktar: string }
export const urunFireleri = (db: Db, malzemeId: number, emirler: readonly number[], konumId: number | null = null): Promise<UrunFiresi[]> =>
  db.sorgu(
    `SELECT h.uretim_emri_id AS "uretimEmriId", h.is_emri_id AS "isEmriId",
            CASE WHEN h.aciklama LIKE '${HURDA_ACIKLAMASI}%' THEN 'sayim' WHEN h.is_emri_id IS NULL AND COALESCE(h.kaynak_kalite_durumu, 'serbest') IN ('serbest', 'sartli') THEN 'elle' ELSE 'diger' END AS tur,
            sum(h.miktar)::text AS miktar
       FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id
      WHERE h.malzeme_id = $1 AND h.uretim_emri_id = ANY($2::int[]) AND h.tur = 'cikis' AND h.cikis_nedeni = 'fire' AND NOT k.firma_yeri
        AND ($3::int IS NULL OR h.kaynak_konum_id = $3)
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      GROUP BY 1, 2, 3`, [malzemeId, emirler, konumId]);
// 5231: emirlerin sayımının yeni ürün olarak yazdığı, geri alınmamış girişi.
export const sayimGirisleri = async (db: Db, malzemeId: number, emirler: readonly number[]): Promise<string> => (await db.tek<{ m: string }>(
  `SELECT COALESCE(sum(h.miktar), 0)::text AS m FROM stok_hareketi h
    WHERE h.malzeme_id = $1 AND h.uretim_emri_id = ANY($2::int[]) AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND h.aciklama LIKE '${URETIM_SAYIMI}%'
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [malzemeId, emirler]))!.m;
// 5533: aynı girişlerin toplamı ve şartlı kabul edilmiş parçadan gelen kadarı; kararını beklerken girmiş olan dahil.
export interface GirisKaliteleri { toplam: string; sartli: string }
// 5761: girişi serbest yazılmış ürünün şartını sonradan eksinin kapanışı yazar (5744); o girişin şartlı ürünle geri alınanı düşülür.
export const sayimGirisKaliteleri = async (db: Db, malzemeId: number, emirler: readonly number[]): Promise<GirisKaliteleri> => (await db.tek<GirisKaliteleri>(
  `SELECT g.toplam::text AS toplam, (CASE WHEN k.kapanan > 0 THEN GREATEST(g.sartli + k.kapanan - k.donen, 0) ELSE g.sartli END)::text AS sartli
     FROM (SELECT COALESCE(sum(h.miktar), 0) AS toplam, COALESCE(sum(h.miktar) FILTER (WHERE h.hedef_kalite_durumu = 'sartli' OR h.aciklama LIKE $3), 0) AS sartli FROM stok_hareketi h
            WHERE h.malzeme_id = $1 AND h.uretim_emri_id = ANY($2::int[]) AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND h.aciklama LIKE '${URETIM_SAYIMI}%'
              AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)) g,
          (SELECT COALESCE(sum(h.miktar) FILTER (WHERE h.tur = 'transfer' AND h.kaynak_kalite_durumu = 'serbest' AND h.hedef_kalite_durumu = 'sartli' AND h.aciklama LIKE '%${EKSI_KAPANDI}%'), 0) AS kapanan,
                  COALESCE(sum(h.miktar) FILTER (WHERE h.tur = 'geri_alma' AND h.kaynak_kalite_durumu = 'sartli' AND o.tur = 'giris' AND o.giris_kaynagi = 'uretim' AND o.hedef_kalite_durumu IS DISTINCT FROM 'sartli' AND o.aciklama NOT LIKE $3), 0) AS donen
             FROM stok_hareketi h LEFT JOIN stok_hareketi o ON o.id = h.geri_alinan_id WHERE h.malzeme_id = $1 AND h.uretim_emri_id = ANY($2::int[])) k`,
  [malzemeId, emirler, `%${SARTLI_GELDI}%`]))!;
// 5538: işin, kararını bekleyen parçaya giren ve ondan çıkan hareketleri, eskiden yeniye.
export const bekleyenHareketleri = (db: Db, malzemeId: number, emirler: readonly number[]): Promise<{
  nStatu: number | null; nKalite: KaliteDurumu | null; hStatu: number | null; hKalite: KaliteDurumu | null; miktar: string; sartliGeldi: boolean; giris: boolean;
}[]> => db.sorgu(
  `SELECT h.kaynak_statu_id AS "nStatu", CASE WHEN h.kaynak_konum_id IS NOT NULL THEN COALESCE(h.kaynak_kalite_durumu, 'serbest') END AS "nKalite",
          h.hedef_statu_id AS "hStatu", CASE WHEN h.hedef_konum_id IS NOT NULL THEN COALESCE(h.hedef_kalite_durumu, 'serbest') END AS "hKalite", h.miktar::text AS miktar,
          h.tur = 'giris' AS giris, ((h.tur = 'giris' OR (h.tur = 'transfer' AND h.kaynak_kalite_durumu = 'serbest' AND h.parti_id IS NULL)) AND h.aciklama LIKE $3) OR COALESCE(g.tur = 'giris' AND g.aciklama LIKE $3, false) AS "sartliGeldi"
     FROM stok_hareketi h LEFT JOIN stok_hareketi g ON g.id = h.geri_alinan_id
    WHERE h.malzeme_id = $1 AND h.uretim_emri_id = ANY($2::int[]) AND 'karar_bekliyor' IN (h.kaynak_kalite_durumu, h.hedef_kalite_durumu)
    ORDER BY h.id`, [malzemeId, emirler, `%${SARTLI_GELDI}%`]);
// 5255: aynı girişler satır satır, son yazılan önce.
export interface SayimGirisi { id: number; uretimEmriId: number; miktar: string; konumId: number; partiId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; aciklama: string }
export const sayimGirisSatirlari = (db: Db, malzemeId: number, emirler: readonly number[]): Promise<SayimGirisi[]> => db.sorgu(
  `SELECT h.id::int AS id, h.uretim_emri_id AS "uretimEmriId", h.miktar::text AS miktar, h.hedef_konum_id AS "konumId", h.parti_id::int AS "partiId", h.hedef_statu_id AS "statuId",
          COALESCE(h.hedef_kalite_durumu, 'serbest') AS "kaliteDurumu", h.aciklama FROM stok_hareketi h
    WHERE h.malzeme_id = $1 AND h.uretim_emri_id = ANY($2::int[]) AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND h.aciklama LIKE '${URETIM_SAYIMI}%' AND h.parti_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) ORDER BY h.id DESC`, [malzemeId, emirler]);
// 5771: ilk parça reddinin ya da eksi kapanışının kırmızıya aldığı ürün (kırmızıdan çıkan düşülür); reddi bilinen parçasından önce sayılıp kırmızı giren ürün; bu lotun aynı redle
// kırmızı olmuş parçası (lotsuzken reddedilip eksi kapanırken lotuna kavuşan dahil); ürünün reddini kendi sarfıyla açıklayan parça (kararını beklerken ya da kırmızıyken sarf edilmiş).
export const retteKirmizi = async (db: Db, y: { urun: number; emirler: readonly number[]; malzemeId: number; statuId: number | null; partiId: number; isEmriId: number }): Promise<{ urun: string; giren: string; lotta: string; sarf: string }> =>
  (await db.tek<{ urun: string; giren: string; lotta: string; sarf: string }>(
    `WITH h AS (SELECT * FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($2::int[]) AND h.malzeme_id IN ($1, $3) AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id))
     SELECT (SELECT COALESCE(sum(CASE WHEN hedef_kalite_durumu = 'red' THEN miktar ELSE -miktar END), 0) FROM h WHERE malzeme_id = $1 AND tur = 'transfer'
               AND ((hedef_kalite_durumu = 'red' AND kaynak_kalite_durumu <> 'red' AND (aciklama LIKE 'Kalite kararı: ret%' OR aciklama LIKE '%${EKSI_KAPANDI}%')) OR (kaynak_kalite_durumu = 'red' AND hedef_kalite_durumu <> 'red')))::text AS urun,
            (SELECT COALESCE(sum(miktar), 0) FROM h WHERE malzeme_id = $1 AND tur = 'giris' AND giris_kaynagi = 'uretim' AND hedef_kalite_durumu = 'red' AND aciklama LIKE '${URETIM_SAYIMI}%')::text AS giren,
            (SELECT COALESCE(sum(miktar) FILTER (WHERE parti_id = $5 AND aciklama LIKE 'Kalite kararı: ret%'), 0)
                  + LEAST(COALESCE(sum(miktar) FILTER (WHERE parti_id IS NULL AND aciklama LIKE 'Kalite kararı: ret%'), 0), COALESCE(sum(miktar) FILTER (WHERE parti_id = $5 AND aciklama LIKE '%${EKSI_KAPANDI}%'), 0))
               FROM h WHERE malzeme_id = $3 AND tur = 'transfer' AND hedef_kalite_durumu = 'red' AND kaynak_kalite_durumu <> 'red')::text AS lotta,
            (SELECT COALESCE(sum(miktar), 0) FROM h WHERE malzeme_id = $3 AND kaynak_statu_id IS NOT DISTINCT FROM $4 AND is_emri_id = $6 AND tur = 'cikis' AND cikis_nedeni = 'uretime_sarf' AND parti_id IS NOT NULL
               AND kaynak_kalite_durumu IN ('karar_bekliyor', 'red'))::text AS sarf`,
    [y.urun, y.emirler, y.malzemeId, y.statuId, y.partiId, y.isEmriId]))!;
// Operasyonun, öteki malzemelerinin (öteki dalın parçası dahil) kırmızısından düştüğü.
export const oburKirmiziSarflar = (db: Db, isEmriId: number, y: { malzemeId: number; statuId: number | null }): Promise<{ malzemeId: number; statuId: number | null; miktar: string }[]> => db.sorgu(
  `SELECT h.malzeme_id AS "malzemeId", h.kaynak_statu_id AS "statuId", sum(h.miktar)::text AS miktar FROM stok_hareketi h
    WHERE h.is_emri_id = $1 AND (h.malzeme_id <> $2 OR h.kaynak_statu_id IS DISTINCT FROM $3::int) AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.kaynak_kalite_durumu = 'red'
      AND h.parti_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
    GROUP BY h.malzeme_id, h.kaynak_statu_id`, [isEmriId, y.malzemeId, y.statuId]);
export const sayimGirisliPartiler = async (db: Db, malzemeId: number, emirler: readonly number[]): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `SELECT DISTINCT h.parti_id::int AS id FROM stok_hareketi h
    WHERE h.malzeme_id = $1 AND h.uretim_emri_id = ANY($2::int[]) AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND h.aciklama LIKE '${URETIM_SAYIMI}%'
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [malzemeId, emirler])).map((x) => x.id);
export const konumFirmasi = async (db: Db, konumId: number): Promise<number | null> =>
  (await db.tek<{ f: number | null }>('SELECT firma_id AS f FROM stok_konum WHERE id = $1', [konumId]))?.f ?? null;
// Konumdaki parça fabrikada değil firmada mı: firmanın konumu ya da firması seçilmemiş fasonun konumu.
export const firmaYeriMi = async (db: Db, konumId: number): Promise<boolean> =>
  (await db.tek<{ f: boolean }>('SELECT firma_yeri AS f FROM stok_konum WHERE id = $1', [konumId]))?.f === true;
// Konumda bir malzemenin tek statüdeki, verilen kalitelerdeki bakiyeleri (kaliteler verilen sırayla, içinde en eski önce), partinin emriyle.
// Yolda teslime ayrılan ayrıca döner.
export const konumdakiParcaBakiyeleri = (
  db: Db, konumId: number, malzemeId: number, statuId: number | null, kaliteler: readonly KaliteDurumu[],
): Promise<{ partiId: number | null; partiEmriId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; ayrilan: string }[]> =>
  db.sorgu(
    `SELECT b.parti_id AS "partiId", p.uretim_emri_id AS "partiEmriId", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar,
            COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                        AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0)::text AS ayrilan
       FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.konum_id = $1 AND b.malzeme_id = $2 AND b.statu_id IS NOT DISTINCT FROM $3 AND b.kalite_durumu = ANY($4::text[]) AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')}
      ORDER BY array_position($4::text[], b.kalite_durumu), b.ilk_giris, b.id`, [konumId, malzemeId, statuId, [...kaliteler]]);
// 5464: ham maddenin kullanılabilir kalitedeki satırları, yeri ve lotuyla (en eski giriş önce); ayrilan: yoldaki teslime ve sepetlere verilen.
export interface HammaddeBakiyesi {
  id: number; konumId: number; konumKod: string; konumTur: string; partiId: number | null; uretimEmriId: number | null; lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null;
  kaliteDurumu: KaliteDurumu; miktar: string; ayrilan: string; ilkGiris: string; sonKullanma: string | null;
}
export const hammaddeBakiyeleri = (db: Db, malzemeId: number): Promise<HammaddeBakiyesi[]> =>
  db.sorgu(
    `SELECT b.id, b.konum_id AS "konumId", k.kod AS "konumKod", k.tur AS "konumTur", b.parti_id::int AS "partiId", p.uretim_emri_id AS "uretimEmriId", p.lot_no AS "lotNo",
            p.tedarikci_parti_no AS "tedarikciPartiNo", p.dokum_no AS "dokumNo", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar, ${zamanMetni('b.ilk_giris')} AS "ilkGiris", sk.son_kullanma AS "sonKullanma",
            (COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                         AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NULL AND t.kalite_durumu = b.kalite_durumu), 0)
             + CASE WHEN b.kalite_durumu <> 'serbest' THEN 0 ELSE COALESCE((SELECT sum(s.miktar) FROM stok_sepet_satiri s WHERE s.kaynak_konum_id = b.konum_id AND s.malzeme_id = b.malzeme_id
                         AND s.parti_id IS NOT DISTINCT FROM b.parti_id), 0) END)::text AS ayrilan
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_parti_son_kullanma sk ON sk.parti_id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND b.miktar > 0 AND b.${KULLANILABILIR_SQL} AND ${HATALI_PAYI_DEGIL_SQL('b')}
      ORDER BY b.ilk_giris, b.id`, [malzemeId]);
// 4657 D4 (Risk k4): fason gidişinin istasyonda bulamadığı parçanın aranacağı depo konumları: emrin kendi partisinde, aynı statüde, verilen
// kalitede ve yoldaki teslime ayrılmamış bakiye taşıyan raf ve zemin konumları (en eski giriş önce). Partisiz ve başka emrin partisi girmez.
// 4685: deponun kendi istasyonu (tipi "depo") da depodur. Bakılacak yerleri çağıran verir (FasonKaynakYerleri).
export const emrinDepodakiKonumlari = async (
  db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number, yerler: FasonKaynakYerleri, kaliteDurumu: KaliteDurumu,
): Promise<number[]> =>
  (await db.sorgu<{ k: number }>(
    `SELECT b.konum_id AS k
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.statu_id IS NOT DISTINCT FROM $2 AND p.uretim_emri_id = $3 AND b.kalite_durumu = $6 AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')}
        AND (k.tur = ANY($4::text[]) OR (k.tur = 'istasyon' AND k.istasyon_id = ANY($5::int[])) OR k.id = ANY($7::int[]))
      GROUP BY b.konum_id ORDER BY min(b.ilk_giris), b.konum_id`, [malzemeId, statuId, uretimEmriId, yerler.turler, yerler.istasyonlar, kaliteDurumu, yerler.konumlar])).map((x) => x.k);
// 4985: bitmiş işten artan parçanın onayla iş değiştirmesi, aynı satırda eski işten çıkış ve yeni işe giriş olarak. Hareket yazılmadığından
// işin yerdeki netini toplayan her okuma bunu da ekler. id: devirden önceki son hareketin arkası; aynı yere yazılan devirler kendi sırasıyla.
export const ARTAN_DEVRI_AKISI_SQL = `(
         SELECT v.son_hareket_id + v.id::numeric / 10000000000 AS id, v.malzeme_id AS malzeme, y.emir, v.konum_id AS konum, v.parti_id AS parti, v.statu_id AS statu, v.kalite_durumu AS kalite, y.m
           FROM stok_artan_devri v CROSS JOIN LATERAL (VALUES (v.eski_emir_id, -v.miktar), (v.yeni_emir_id, v.miktar)) AS y(emir, m))`;
// 4685: malzemenin emirli hareketleriyle yerlere giren eksi çıkan, emrin yoldaki teslimi düşülmüş ($1 malzemeler). Geri alma satırı emrini ve
// ters yönünü taşıdığından kendiliğinden düşer. Satın alma lotundaki parçanın emri yalnız hareketlerinden bilinir. tasima (4980): parça hâli
// değişmeden başka yerden gelmiştir; geri alınan taşıma eksi satırıyla. tuketim (5048): işin eksiye düşebileceği çıkış; başka yere onaylı eksisiz taşıma
// ve artan devri duran parçayı alır, eksi doğurmaz; yerinde ayırma (hatalı, karar bekleyen) harcamadır. borc (5283): onaylı eksi çıkış.
export const EMIRLI_AKIS_SQL = `
       SELECT h.id, h.malzeme_id AS malzeme, h.uretim_emri_id AS emir, h.hedef_konum_id AS konum, COALESCE(h.hedef_parti_id, h.parti_id) AS parti, h.hedef_statu_id AS statu,
              COALESCE(h.hedef_kalite_durumu, 'serbest') AS kalite, h.miktar AS m,
              h.tur = 'transfer' AND h.kaynak_konum_id <> h.hedef_konum_id AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id AS tasima, false AS tuketim, false AS borc
         FROM stok_hareketi h WHERE h.malzeme_id = ANY($1::int[]) AND h.uretim_emri_id IS NOT NULL AND h.hedef_konum_id IS NOT NULL
       UNION ALL
       SELECT h.id, h.malzeme_id, h.uretim_emri_id, h.kaynak_konum_id, h.parti_id, h.kaynak_statu_id, COALESCE(h.kaynak_kalite_durumu, 'serbest'), -h.miktar,
              h.tur = 'geri_alma' AND h.kaynak_konum_id <> h.hedef_konum_id AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id,
              h.onayli_eksi OR h.tur <> 'transfer' OR h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id OR h.kaynak_konum_id = h.hedef_konum_id, h.onayli_eksi
         FROM stok_hareketi h WHERE h.malzeme_id = ANY($1::int[]) AND h.uretim_emri_id IS NOT NULL AND h.kaynak_konum_id IS NOT NULL
       UNION ALL
       SELECT NULL, t.malzeme_id, t.uretim_emri_id, t.kaynak_konum_id, t.parti_id, t.statu_id, t.kalite_durumu, -t.miktar, false, false, false
         FROM stok_teslim t WHERE t.malzeme_id = ANY($1::int[]) AND t.durum = 'yolda' AND t.uretim_emri_id IS NOT NULL
       UNION ALL
       SELECT d.id, d.malzeme, d.emir, d.konum, d.parti, d.statu, d.kalite, d.m, false, false, false FROM ${ARTAN_DEVRI_AKISI_SQL} d WHERE d.malzeme = ANY($1::int[])`;
// 5235: emirlerin yerdeki neti, lot başına, hâl ve kalite ayırmadan (yoldaki düşülmüş); getirdiğinden fazlasını çıkaran emir eksi döner.
export const emirlerinYerdekiNetleri = (db: Db, malzemeId: number, konumId: number, emirler: readonly number[]): Promise<{ partiId: number; uretimEmriId: number; net: string }[]> =>
  db.sorgu(
    `SELECT a.parti::int AS "partiId", a.emir AS "uretimEmriId", sum(a.m)::text AS net FROM (${EMIRLI_AKIS_SQL}) a
      WHERE a.konum = $2 AND a.emir = ANY($3::int[]) AND a.parti IS NOT NULL GROUP BY 1, 2 HAVING sum(a.m) <> 0 ORDER BY 1, 2`, [[malzemeId], konumId, emirler]);
// 5487: işlerin yerde kırmızı bıraktığı ham madde, parti başına: sayımı azaltılan işin reddedilmiş parçasından döner. Yerinde kırmızıya alınanın yalnız
// parçanın kararıyla alınanı sayılır (kararBasligi); emri yazılı olsa da lotun kendi kararı (uygunsuzluk, lot reddi) ve kırmızı taşınan düşülür. Net bütün
// işlerindir, eksi olabilir: birinin bıraktığını öteki harcadıysa lotun sonradan kırmızıya alınanı onun yerine geçmez.
export const islerinKirmiziBiraktigi = (db: Db, malzemeId: number, konumId: number, kararBasligi: string): Promise<{ partiId: number | null; miktar: string }[]> =>
  db.sorgu(
    `SELECT x.parti::int AS "partiId", sum(x.m)::text AS miktar
       FROM (SELECT a.parti, a.m FROM (${EMIRLI_AKIS_SQL}) a WHERE a.konum = $2 AND a.statu IS NULL AND a.kalite = 'red'
             UNION ALL
             SELECT COALESCE(h.hedef_parti_id, h.parti_id), -h.miktar FROM stok_hareketi h
              WHERE h.malzeme_id = ANY($1::int[]) AND h.uretim_emri_id IS NOT NULL AND h.tur = 'transfer' AND h.hedef_konum_id = $2
                AND h.kaynak_statu_id IS NULL AND h.hedef_statu_id IS NULL AND h.hedef_kalite_durumu = 'red'
                AND starts_with(h.aciklama, $3) IS NOT TRUE) x
      GROUP BY 1`, [[malzemeId], konumId, kararBasligi]);
// 4866: malzemelerin istasyonlarda duran hâlsiz satırları, kalite kalite (yoldaki düşülmüş), ilk giren önce.
export const istasyonHamSatirlari = (
  db: Db, malzemeIdler: readonly number[],
): Promise<{ malzemeId: number; konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; partiEmriId: number | null; serbest: string }[]> =>
  db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", b.konum_id AS "konumId", b.parti_id AS "partiId", b.kalite_durumu AS "kaliteDurumu", p.uretim_emri_id AS "partiEmriId",
            (b.miktar - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                                  AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NULL AND t.kalite_durumu = b.kalite_durumu), 0))::text AS serbest
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = ANY($1::int[]) AND b.statu_id IS NULL AND b.miktar > 0 AND k.tur = 'istasyon'
      ORDER BY b.ilk_giris, b.id`, [malzemeIdler]);
// 4866: emirlerin bu satırlara getirdiği eksi harcadığı (yoldaki düşülmüş); eksiye düşmüş emir de gelir. giden (5283): iş buraya getirmiş,
// buradan da taşımış ya da getirdiğinden çoğunu harcamıştır; neti sıfır da olsa (lot orada duruyorsa) gelir, çünkü sonradan getirdiği yine onundur.
export const istasyonHamNetleri = (
  db: Db, malzemeIdler: readonly number[],
): Promise<{ malzemeId: number; konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; uretimEmriId: number; net: string; giden: boolean }[]> =>
  db.sorgu(
    `SELECT n.*, n.toplam::text AS net FROM (
       SELECT a.malzeme AS "malzemeId", a.konum AS "konumId", a.parti AS "partiId", a.kalite AS "kaliteDurumu", a.emir AS "uretimEmriId", sum(a.m) AS toplam,
              bool_or(a.m > 0) AND bool_or(a.m < 0 AND (NOT a.tuketim OR (a.yuruyen < 0 AND NOT a.borc))) AS giden
         FROM (SELECT a.*, sum(a.m) OVER (PARTITION BY a.malzeme, a.konum, a.parti, a.kalite, a.emir ORDER BY a.id) AS yuruyen
                 FROM (${EMIRLI_AKIS_SQL}) a JOIN stok_konum k ON k.id = a.konum WHERE a.statu IS NULL AND k.tur = 'istasyon') a
        GROUP BY 1, 2, 3, 4, 5) n
      WHERE n.toplam <> 0 OR (n.giden AND (n."malzemeId", n."konumId", COALESCE(n."partiId", 0)) IN (
        SELECT b.malzeme_id, b.konum_id, COALESCE(b.parti_id, 0) FROM stok_bakiye b WHERE b.malzeme_id = ANY($1::int[]) AND b.statu_id IS NULL AND b.miktar > 0))
      ORDER BY 1, 2, 3, 4, 5`, [malzemeIdler]);
// 5283: istasyondaki lotun hammadde satırlarına giren ve çıkanlar, yazıldıkları sırayla (kimlik bakiye kilidi altında verilir; zaman işlemin
// başladığı andır, kilit bekleyen işlemde yanıltır). Teslim, gönderildiği anda çıkmıştır (yoldaki de çıkandır).
// Geri alınan hareket ve geri alması yazılmaz. Lotun yerindeki kalite değişimi çıkış değildir: işsizse yazılmaz, işin adıylaysa payı taşınır.
const KALITE_DEGISIMI = (h: string): string => `(${h}.kaynak_konum_id IS NOT DISTINCT FROM ${h}.hedef_konum_id AND ${h}.kaynak_statu_id IS NOT DISTINCT FROM ${h}.hedef_statu_id
  AND COALESCE(${h}.hedef_parti_id, ${h}.parti_id) IS NOT DISTINCT FROM ${h}.parti_id)`;
export const istasyonHamOlaylari = (
  db: Db, yerler: readonly { malzemeId: number; konumId: number; partiId: number | null }[],
): Promise<{ malzemeId: number; konumId: number; partiId: number | null; uretimEmriId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; tur: HamOlayi['tur']; sarf: boolean; oteki: number | null }[]> => (yerler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `WITH y AS (SELECT * FROM unnest($1::int[], $2::int[], $3::int[]) AS y(malzeme, konum, parti)),
        h AS MATERIALIZED (SELECT * FROM stok_hareketi h WHERE h.malzeme_id = ANY($1::int[]) AND (h.kaynak_konum_id = ANY($2::int[]) OR h.hedef_konum_id = ANY($2::int[]))
          AND h.tur <> 'geri_alma' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
          AND NOT (h.uretim_emri_id IS NULL AND ${KALITE_DEGISIMI('h')})),
        t AS MATERIALIZED (SELECT t.hareket_id, t.gonderim FROM stok_teslim t WHERE t.durum = 'teslim' AND t.malzeme_id = ANY($1::int[]) AND t.kaynak_konum_id = ANY($2::int[])),
        o AS (
          SELECT h.id, h.zaman, h.malzeme_id AS malzeme, h.hedef_konum_id AS konum, COALESCE(h.hedef_parti_id, h.parti_id) AS parti, h.uretim_emri_id AS emir,
                 COALESCE(h.hedef_kalite_durumu, 'serbest') AS kalite, h.miktar AS m,
                 CASE WHEN ${KALITE_DEGISIMI('h')} THEN 'degisen' WHEN h.tur = 'sayim_fazla' THEN 'fazla' WHEN h.kaynak_statu_id IS NOT NULL THEN 'donen' ELSE 'gelen' END AS tur, h.kaynak_statu_id IS NOT NULL AS sarf, h.kaynak_konum_id AS oteki, false AS teslimle
            FROM h WHERE h.hedef_konum_id IS NOT NULL AND h.hedef_statu_id IS NULL
          UNION ALL
          SELECT h.id, COALESCE(t.gonderim, h.zaman), h.malzeme_id, h.kaynak_konum_id, h.parti_id, h.uretim_emri_id, COALESCE(h.kaynak_kalite_durumu, 'serbest'), -h.miktar,
                 CASE WHEN ${KALITE_DEGISIMI('h')} THEN 'degisen' WHEN h.tur = 'sayim_eksik' THEN 'eksik' WHEN h.uretim_emri_id IS NOT NULL AND h.onayli_eksi THEN 'borc' ELSE 'giden' END,
                 h.hedef_statu_id IS NOT NULL OR h.cikis_nedeni IS NOT DISTINCT FROM 'uretime_sarf', h.hedef_konum_id, t.gonderim IS NOT NULL
            FROM h LEFT JOIN t ON t.hareket_id = h.id WHERE h.kaynak_konum_id IS NOT NULL AND h.kaynak_statu_id IS NULL
          UNION ALL
          SELECT NULL, t.gonderim, t.malzeme_id, t.kaynak_konum_id, t.parti_id, t.uretim_emri_id, t.kalite_durumu, -t.miktar, 'giden', false, t.hedef_konum_id, true
            FROM stok_teslim t WHERE t.durum = 'yolda' AND t.malzeme_id = ANY($1::int[]) AND t.kaynak_konum_id = ANY($2::int[]) AND t.statu_id IS NULL),
        s AS (SELECT o.*, CASE WHEN o.teslimle THEN COALESCE(max(o.id) FILTER (WHERE NOT o.teslimle) OVER (PARTITION BY o.malzeme, o.konum, o.parti ORDER BY o.zaman), 0) ELSE o.id END AS sira FROM o)
   SELECT o.malzeme AS "malzemeId", o.konum AS "konumId", o.parti AS "partiId", o.emir AS "uretimEmriId", o.kalite AS "kaliteDurumu", o.m::text AS miktar, o.tur, o.sarf, k.id AS oteki
     FROM s o LEFT JOIN stok_konum k ON k.id = o.oteki AND k.tur = 'istasyon' JOIN y ON y.malzeme = o.malzeme AND y.konum = o.konum AND COALESCE(y.parti, 0) = COALESCE(o.parti, 0) ORDER BY o.sira, o.teslimle, o.zaman, o.id`,
  [yerler.map((x) => x.malzemeId), yerler.map((x) => x.konumId), yerler.map((x) => x.partiId)]));
// 4866: emirlerin harcadığı hammadde: sarf edilen ve bir adımın hâline çevrilen, geri alınanı düşülmüş. Hurda sayılmaz: yerine yeni malzeme gerekir.
export const emirlerinHamTuketimi = (db: Db, malzemeIdler: readonly number[], emirIdler: readonly number[]): Promise<{ malzemeId: number; uretimEmriId: number; miktar: string }[]> =>
  db.sorgu(
    `SELECT h.malzeme_id AS "malzemeId", h.uretim_emri_id AS "uretimEmriId",
            sum(CASE WHEN h.kaynak_konum_id IS NOT NULL AND h.kaynak_statu_id IS NULL THEN h.miktar ELSE -h.miktar END)::text AS miktar
       FROM stok_hareketi h LEFT JOIN stok_hareketi g ON g.id = h.geri_alinan_id
      WHERE h.malzeme_id = ANY($1::int[]) AND h.uretim_emri_id = ANY($2::int[])
        AND ((h.kaynak_konum_id IS NOT NULL AND h.hedef_konum_id IS NOT NULL AND (h.kaynak_statu_id IS NULL) <> (h.hedef_statu_id IS NULL))
             OR (h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.kaynak_statu_id IS NULL)
             OR (h.tur = 'geri_alma' AND h.kaynak_konum_id IS NULL AND h.hedef_statu_id IS NULL AND g.cikis_nedeni = 'uretime_sarf'))
      GROUP BY 1, 2`, [malzemeIdler, emirIdler]);
// 4866: emrin adıyla istasyona yola çıkmış hammadde ve emrin orada açık hammadde eksisi (teslim alınmadan sayılmış; sıfır ya da artı).
export const emrinGelecekHammaddesi = async (db: Db, a: { malzemeId: number; konumId: number; uretimEmriId: number }): Promise<{ yolda: string; eksi: string }> => (await db.tek<{ yolda: string; eksi: string }>(
  `SELECT COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.uretim_emri_id = $3 AND t.malzeme_id = ANY($1::int[]) AND t.hedef_konum_id = $2 AND t.statu_id IS NULL AND ${HATALI_TESLIMI_DEGIL_SQL('t')}), 0)::text AS yolda,
          GREATEST(-COALESCE((SELECT sum(a.m) FROM (${EMIRLI_AKIS_SQL}) a WHERE a.konum = $2 AND a.emir = $3 AND a.parti IS NULL AND a.statu IS NULL), 0), 0)::text AS eksi`,
  [[a.malzemeId], a.konumId, a.uretimEmriId]))!;
// Bir bakiye satırında emirlerin neti (ilk hareketi eski olan önce); kalite null ise bütün kalitelerin toplamı. Eksisi olan kol da gelir (4980).
export const yerdekiEmirNetleri = (
  db: Db, b: { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu | null },
): Promise<{ uretimEmriId: number; net: string }[]> =>
  db.sorgu(
    `SELECT a.emir AS "uretimEmriId", sum(a.m)::text AS net FROM (${EMIRLI_AKIS_SQL}) a
      WHERE a.konum = $2 AND a.parti IS NOT DISTINCT FROM $3 AND a.statu IS NOT DISTINCT FROM $4 AND ($5::text IS NULL OR a.kalite = $5)
      GROUP BY a.emir HAVING sum(a.m) <> 0 ORDER BY min(a.id), a.emir`, [[b.malzemeId], b.konumId, b.partiId, b.statuId, b.kaliteDurumu]);
// 4823: emirlerin statülü ayrılanından düşülecek pay: kullanılamayan (red, karar bekleyen) parçası, malzeme ve statü başına, bütün konumlarda.
// Emrin partisinde partinin kendisi. Emirsiz partide emrin o partideki kullanılamayan neti; kaliteyi emirsiz bir hareket değiştirdiyse (parti
// kararı) net serbestte kalır, o zaman emrin partideki netinin kullanılabilir kalanı aşan kısmı. Partinin kullanılamayanını aşmaz. Emri yazılmadan
// çıkan kullanılamayan parça (iade) ayrılanı düşürmediğinden burada durmaya devam eder.
export interface EmirKullanilamayani { malzemeId: number; statuId: number; uretimEmriId: number; miktar: string }
const KULLANILAMAYAN_SQL = `WITH k AS (
       SELECT y.malzeme, y.statu, y.parti, p.uretim_emri_id AS emir, sum(y.acik) AS acik, sum(y.kapali) AS kapali FROM (
         SELECT b.malzeme_id AS malzeme, b.statu_id AS statu, b.parti_id AS parti, CASE WHEN b.${KULLANILABILIR_SQL} THEN b.miktar ELSE 0 END AS acik,
                CASE WHEN b.${KULLANILABILIR_SQL} THEN 0 ELSE b.miktar END AS kapali
           FROM stok_bakiye b WHERE b.malzeme_id = ANY($1::int[]) AND b.statu_id IS NOT NULL AND b.miktar > 0
         UNION ALL
         SELECT h.malzeme_id, h.kaynak_statu_id, h.parti_id, 0, h.miktar FROM stok_hareketi h
          WHERE h.malzeme_id = ANY($1::int[]) AND h.tur = 'cikis' AND h.uretim_emri_id IS NULL AND h.kaynak_statu_id IS NOT NULL
            AND h.kaynak_kalite_durumu IN ('red', 'karar_bekliyor') AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)) y
         LEFT JOIN stok_parti p ON p.id = y.parti
        GROUP BY 1, 2, 3, 4 HAVING sum(y.kapali) > 0),
     n AS (
       SELECT g.*, sum(GREATEST(g.kapali, 0)) OVER (PARTITION BY g.malzeme, g.statu, g.parti) AS yazili FROM (
       SELECT a.emir, a.malzeme, a.statu, a.parti, sum(a.m) AS hepsi, COALESCE(sum(a.m) FILTER (WHERE a.kalite IN ('red', 'karar_bekliyor')), 0) AS kapali
         FROM (${EMIRLI_AKIS_SQL}) a
        WHERE (SELECT count(*) FROM k WHERE k.emir IS NULL) > 0 AND a.id IS NOT NULL AND a.statu IS NOT NULL GROUP BY 1, 2, 3, 4) g),
     x AS (
       SELECT k.malzeme, k.statu, k.parti, k.emir, k.kapali, k.kapali AS m FROM k WHERE k.emir IS NOT NULL AND ($2::int[] IS NULL OR k.emir = ANY($2::int[]))
       UNION ALL
       SELECT k.malzeme, k.statu, k.parti, n.emir, k.kapali, LEAST(k.kapali, GREATEST(n.kapali, LEAST(n.hepsi - k.acik, k.kapali - n.yazili + GREATEST(n.kapali, 0))))
         FROM k JOIN n ON n.malzeme = k.malzeme AND n.statu = k.statu AND n.parti IS NOT DISTINCT FROM k.parti WHERE k.emir IS NULL AND ($2::int[] IS NULL OR n.emir = ANY($2::int[])))`;
// emirler null: malzemelerin bütün emirleri.
export const emirlerinKullanilamayani = (db: Db, malzemeIdler: readonly number[], emirler: readonly number[] | null): Promise<EmirKullanilamayani[]> =>
  db.sorgu(
    `${KULLANILAMAYAN_SQL}
     SELECT x.malzeme AS "malzemeId", x.statu AS "statuId", x.emir AS "uretimEmriId", sum(x.m)::text AS miktar FROM x
      WHERE x.m > 0 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [malzemeIdler, emirler]);
// 5349: hatalı parçanın -H lotunda duran statülü payı, kayıt başına. uretimEmriId: payın partisinin emri (kullanılamayan ona yazılır).
export const hataliPaylari = (db: Db, malzemeIdler: readonly number[]): Promise<(EmirKullanilamayani & { kayitId: number })[]> =>
  db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", b.statu_id AS "statuId", p.uretim_emri_id AS "uretimEmriId", r.hatali_kaydi_id::int AS "kayitId", sum(b.miktar)::text AS miktar
       FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id = ANY($1::int[]) AND b.statu_id IS NOT NULL AND b.miktar > 0 AND b.kalite_durumu = 'karar_bekliyor' AND r.hatali_kaydi_id IS NOT NULL
        AND p.uretim_emri_id IS NOT NULL
      GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`, [malzemeIdler]);
// 5116: emirlerin birlikte kullanılamayanı. Emirsiz hareketle red olan partide emirlerin tek tek tahmini aynı parçayı iki kez sayabilir; partide durandan
// çok olamaz.
export const birlikteKullanilamayan = async (db: Db, malzemeId: number, statuId: number, emirler: readonly number[]): Promise<string> => (await db.tek<{ miktar: string }>(
  `${KULLANILAMAYAN_SQL}
   SELECT COALESCE(sum(z.m), 0)::text AS miktar FROM (SELECT LEAST(max(x.kapali), sum(x.m)) AS m FROM x WHERE x.m > 0 AND x.statu = $3 GROUP BY x.parti) z`, [[malzemeId], emirler, statuId]))!.miktar;
// 5137: malzemelerin statülü red ya da karar bekleyen parçasının durduğu yerler. Kararı bekleyen hatalı parça bulunduğu yeri red yeri yapmaz (5349).
export const kullanilamayanYerler = (db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; statuId: number; konumId: number }[]> =>
  db.sorgu(`SELECT DISTINCT b.malzeme_id AS "malzemeId", b.statu_id AS "statuId", b.konum_id AS "konumId" FROM stok_bakiye b
             WHERE b.malzeme_id = ANY($1::int[]) AND b.statu_id IS NOT NULL AND b.miktar > 0 AND NOT b.${KULLANILABILIR_SQL}
               AND NOT (b.kalite_durumu = 'karar_bekliyor' AND ${HATALI_PAYI_SQL('b.parti_id')})`, [malzemeIdler]);
// Emrin verilen yerlerde, verilen kalitedeki payı, konum ve parti başına (en eski giriş önce). Pay net kadardır, üst işten alınan düşmez (5229,
// emrinKabuldekiNeti); bakiyeyi ve yoldaki teslimlere ayrılanı çağıran düşer.
export const emrinDepodakiPaylari = (
  db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number, yerler: FasonKaynakYerleri, kaliteDurumu: KaliteDurumu,
): Promise<{ konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; ayrilan: string; pay: string }[]> =>
  db.sorgu(
    `WITH net AS (
       SELECT y.konum, y.parti, sum(y.m) - LEAST(min(y.yuruyen), 0) AS m
         FROM (SELECT a.konum, a.parti, a.m, sum(a.m) OVER (PARTITION BY a.konum, a.parti ORDER BY a.id) AS yuruyen FROM (${EMIRLI_AKIS_SQL}) a
                WHERE a.emir = $3 AND a.statu IS NOT DISTINCT FROM $2 AND a.kalite = $6) y
        GROUP BY y.konum, y.parti HAVING sum(y.m) > LEAST(min(y.yuruyen), 0))
     SELECT b.konum_id AS "konumId", b.parti_id AS "partiId", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar, n.m::text AS pay,
            COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                        AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0)::text AS ayrilan
       FROM net n JOIN stok_konum k ON k.id = n.konum
       JOIN stok_bakiye b ON b.konum_id = n.konum AND b.malzeme_id = ANY($1::int[]) AND b.parti_id IS NOT DISTINCT FROM n.parti AND b.statu_id IS NOT DISTINCT FROM $2
                         AND b.kalite_durumu = $6 AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')}
      WHERE k.tur = ANY($4::text[]) OR (k.tur = 'istasyon' AND k.istasyon_id = ANY($5::int[])) OR k.id = ANY($7::int[])
      ORDER BY b.ilk_giris, b.id`, [[malzemeId], statuId, uretimEmriId, yerler.turler, yerler.istasyonlar, kaliteDurumu, yerler.konumlar]);
// 4700: emirlerin statülü serbest satırlardaki parçası, satırın anahtarıyla: `net` emrin orada duran (yoldaki teslimi dahil) parçası,
// `yolda` emrin oradan yola çıkardığı, `gelen` başka yerden aynı hâlde getirdiği (4980).
export interface EmirSatirNeti { malzemeId: number; konumId: number; partiId: number | null; statuId: number; uretimEmriId: number; net: string; yolda: string; gelen: string }
export const emirlerinSatirNetleri = (db: Db, malzemeIdler: readonly number[], emirIdler: readonly number[], kaliteler: readonly KaliteDurumu[] = ['serbest']): Promise<EmirSatirNeti[]> =>
  db.sorgu(
    `SELECT a.malzeme AS "malzemeId", a.konum AS "konumId", a.parti AS "partiId", a.statu AS "statuId", a.emir AS "uretimEmriId",
            COALESCE(sum(a.m) FILTER (WHERE a.id IS NOT NULL), 0)::text AS net, COALESCE(-sum(a.m) FILTER (WHERE a.id IS NULL), 0)::text AS yolda,
            COALESCE(sum(a.m) FILTER (WHERE a.tasima), 0)::text AS gelen
       FROM (${EMIRLI_AKIS_SQL}) a
      WHERE a.emir = ANY($2::int[]) AND a.statu IS NOT NULL AND a.kalite = ANY($3::text[])
      GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 3, 4, 5`, [malzemeIdler, emirIdler, [...kaliteler]]);
// 5252: işin, teslim yola çıktıktan sonra kaynaktaki lotsuz satırdan saydığı (sarf, hurda ve ürüne çevirme). Geri alınan ve başka teslimle yerine
// dönmüş olan düşülür: bir sayım iki teslimi karşılamaz.
export const yoldaykenSayilan = async (db: Db, t: { id: number; emirler: readonly number[]; malzemeId: number; statuId: number | null; konumId: number }): Promise<string> => (await db.tek<{ miktar: string }>(
  `SELECT GREATEST(COALESCE(sum(CASE WHEN h.kaynak_konum_id = $5::int AND h.kaynak_statu_id IS NOT DISTINCT FROM $4::int THEN h.miktar ELSE -h.miktar END), 0), 0)::text AS miktar
     FROM stok_hareketi h JOIN stok_teslim t ON t.id = $1
    WHERE h.uretim_emri_id = ANY($2::int[]) AND h.malzeme_id = $3 AND h.parti_id IS NULL AND h.zaman > t.gonderim
      AND ((h.kaynak_konum_id = $5::int AND h.kaynak_statu_id IS NOT DISTINCT FROM $4::int AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = 'serbest'
            AND ((h.tur = 'cikis' AND h.cikis_nedeni IN ('uretime_sarf', 'fire') AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id))
              OR (h.tur = 'transfer' AND h.hedef_statu_id IS DISTINCT FROM h.kaynak_statu_id)))
        OR (h.tur = 'transfer' AND h.hedef_konum_id = $5::int AND h.hedef_statu_id IS NOT DISTINCT FROM $4::int
            AND (h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id OR h.aciklama LIKE '%${EKSI_KAPANDI}%')))`,
  [t.id, [...t.emirler], t.malzemeId, t.statuId, t.konumId]))!.miktar;
// 5226: üst emrin, kol ayrıldıktan sonra kendi adıyla başka yerden getirdiği serbest parçanın satırları. yeni: o andan sonra satırdaki artışı. Teslim,
// gönderildiği andadır: kol ayrılırken yoldaki parça önceden gitmiştir. emir: üst emir ya da ona katılmış kol.
export const ayrilmadanSonraGelenler = (
  db: Db, malzemeIdler: readonly number[], ciftler: readonly { ust: number; emir: number; kol: number; ayrilma: string }[],
): Promise<{ ust: number; kol: number; malzemeId: number; statuId: number; konumId: number; partiId: number | null; yeni: string }[]> =>
  ciftler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `WITH c AS (SELECT * FROM unnest($2::int[], $3::int[], $4::int[], $5::timestamptz[]) AS c(ust, emir, kol, ayrilma)),
     t AS MATERIALIZED (SELECT t.hareket_id, t.gonderim FROM stok_teslim t WHERE t.durum = 'teslim' AND t.uretim_emri_id = ANY($3::int[])),
     a AS (SELECT x.*, COALESCE(t.gonderim, h.zaman) AS zaman FROM (${EMIRLI_AKIS_SQL}) x JOIN stok_hareketi h ON h.id = trunc(x.id)::bigint
             LEFT JOIN t ON t.hareket_id = h.id WHERE x.emir IN (SELECT c.emir FROM c) AND x.statu IS NOT NULL AND x.kalite = 'serbest')
     SELECT c.ust, c.kol, a.malzeme AS "malzemeId", a.statu AS "statuId", a.konum AS "konumId", a.parti AS "partiId", sum(a.m)::text AS yeni
       FROM c JOIN a ON a.emir = c.emir AND a.zaman > c.ayrilma
      GROUP BY 1, 2, 3, 4, 5, 6 HAVING bool_or(a.tasima AND a.m > 0) AND sum(a.m) > 0`,
    [[...malzemeIdler], ciftler.map((c) => c.ust), ciftler.map((c) => c.emir), ciftler.map((c) => c.kol), ciftler.map((c) => c.ayrilma)]);
// 5220: emirlerin aynı hâlde başka yerden getirdiği serbest parçanın satırları. yeni: verilen satıra son getirişinden sonra o satırdaki artışı.
export const emrinGetirdigiYerler = (db: Db, a: { emirler: readonly number[]; malzemeId: number; statuId: number; konumId: number; partiId: number | null }): Promise<{ konumId: number; partiId: number | null; yeni: string }[]> =>
  db.sorgu(
    `WITH a AS (SELECT x.* FROM (${EMIRLI_AKIS_SQL}) x WHERE x.emir = ANY($2::int[]) AND x.statu = $3 AND x.kalite = 'serbest' AND x.id IS NOT NULL)
     SELECT a.konum AS "konumId", a.parti AS "partiId",
            COALESCE(sum(a.m) FILTER (WHERE a.id > (SELECT max(h.id) FROM a h WHERE h.tasima AND h.m > 0 AND h.konum = $4 AND h.parti IS NOT DISTINCT FROM $5::int)), 0)::text AS yeni
       FROM a GROUP BY 1, 2 HAVING bool_or(a.tasima AND a.m > 0)`, [[a.malzemeId], [...a.emirler], a.statuId, a.konumId, a.partiId]);
// 4748 D1b: verilen emirlerin dışındakilerin tek satırdaki (serbest) parçası, oradan yola çıkardığı düşülmüş.
export const satirdakiOtekiNetler = (db: Db, a: { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; emirler: readonly number[] }): Promise<{ uretimEmriId: number; net: string }[]> =>
  db.sorgu(
    `SELECT a.emir AS "uretimEmriId", sum(a.m)::text AS net FROM (${EMIRLI_AKIS_SQL}) a
      WHERE a.konum = $2 AND a.parti IS NOT DISTINCT FROM $3::int AND a.statu IS NOT DISTINCT FROM $4::int AND a.kalite = 'serbest' AND a.emir <> ALL($5::int[])
      GROUP BY a.emir HAVING sum(a.m) <> 0 ORDER BY a.emir`, [[a.malzemeId], a.konumId, a.partiId, a.statuId, [...a.emirler]]);
// 5109: red ya da karar bekleyen satırlarda duran emirlerin o kalitedeki ve serbest ile şartlıdaki neti; satırın kendi bakiyesi (redBakiye) ve serbest
// ile şartlı bakiyesi (acikBakiye). Hepsinden yola çıkan düşülmüştür. Kaliteye ilk giren önce. Emri yazan hareket yoksa satır tek kayıtla, emirsiz
// gelir. Bakiye netlerle aynı okumadadır: arada sayan işin parçası sahipsiz görünmesin.
export interface RedSatiriNeti { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; redBakiye: string; acikBakiye: string; uretimEmriId: number | null; red: string; acik: string }
const DURAN_SQL = (kalite: (sutun: string) => string): string =>
  `(COALESCE((SELECT sum(b.miktar) FROM stok_bakiye b WHERE b.malzeme_id = ANY($1::int[]) AND b.statu_id = $2 AND b.konum_id = y.konum AND b.parti_id IS NOT DISTINCT FROM y.parti AND ${kalite('b.kalite_durumu')}), 0)
             - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.malzeme_id = ANY($1::int[]) AND t.statu_id = $2 AND t.kaynak_konum_id = y.konum AND t.parti_id IS NOT DISTINCT FROM y.parti
                            AND ${kalite('t.kalite_durumu')}), 0))::text`;
const ACIK_KALITE_SQL = (sutun: string): string => `${sutun} IN ('serbest', 'sartli')`;
export const redSatiriNetleri = (db: Db, malzemeId: number, statuId: number, yerler: readonly { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu }[]): Promise<RedSatiriNeti[]> =>
  db.sorgu(
    `SELECT y.konum AS "konumId", y.parti::int AS "partiId", y.kalite AS "kaliteDurumu", ${DURAN_SQL((k) => `${k} = y.kalite`)} AS "redBakiye", ${DURAN_SQL(ACIK_KALITE_SQL)} AS "acikBakiye",
            n.emir AS "uretimEmriId", COALESCE(n.red, 0)::text AS red, COALESCE(n.acik, 0)::text AS acik
       FROM unnest($3::int[], $4::bigint[], $5::text[]) AS y(konum, parti, kalite)
       LEFT JOIN LATERAL (
         SELECT a.emir, COALESCE(sum(a.m) FILTER (WHERE a.kalite = y.kalite), 0) AS red, COALESCE(sum(a.m) FILTER (WHERE ${ACIK_KALITE_SQL('a.kalite')}), 0) AS acik,
                min(a.id) FILTER (WHERE a.kalite = y.kalite AND a.m > 0) AS ilk
           FROM (${EMIRLI_AKIS_SQL}) a WHERE a.statu = $2 AND a.konum = y.konum AND a.parti IS NOT DISTINCT FROM y.parti GROUP BY a.emir) n ON true
      ORDER BY 1, 2, 3, n.ilk NULLS LAST, n.emir`,
    [[malzemeId], statuId, yerler.map((y) => y.konumId), yerler.map((y) => y.partiId), yerler.map((y) => y.kaliteDurumu)]);
// 4822, 4975: en az bir emrin eksiye düştüğü lotsuz serbest satırlar, satırdaki bütün emirlerin netiyle (kapanmış emrinki de orada durur). Bakiye
// satırı yoksa 0'dır: birinin parçası ötekinin eksisini tam örtmüştür. Yola çıkan parça alınana kadar satırdadır. halsiz: hammadde satırları da.
// tuketilen: emrin satırdan harcadığı; iş yazılmadan gelmiş parçayı taşıyan ya da onayla veren işin eksi neti bunu aşar, aşan kısım eksi değildir (5048).
export interface LotsuzNet { malzemeId: number; konumId: number; konumKod: string; statuId: number | null; bakiye: string; uretimEmriId: number; net: string; tuketilen: string }
export const eksiliLotsuzNetler = (db: Db, malzemeIdler: readonly number[], halsiz: boolean): Promise<LotsuzNet[]> =>
  db.sorgu(
    `SELECT n.malzeme AS "malzemeId", n.konum AS "konumId", k.kod AS "konumKod", n.statu AS "statuId", COALESCE(b.miktar, 0)::text AS bakiye, n.emir AS "uretimEmriId", n.net::text AS net,
            n.tuketilen::text AS tuketilen
       FROM (SELECT a.malzeme, a.konum, a.statu, a.emir, sum(a.m) AS net, COALESCE(sum(-a.m) FILTER (WHERE a.tuketim), 0) AS tuketilen, bool_or(sum(a.m) < 0) OVER (PARTITION BY a.malzeme, a.konum, a.statu) AS eksili
               FROM (${EMIRLI_AKIS_SQL}) a
              WHERE a.id IS NOT NULL AND a.parti IS NULL AND a.kalite = 'serbest' AND (a.statu IS NOT NULL OR $2)
              GROUP BY a.malzeme, a.konum, a.statu, a.emir) n
       JOIN stok_konum k ON k.id = n.konum
       LEFT JOIN stok_bakiye b ON b.malzeme_id = n.malzeme AND b.konum_id = n.konum AND b.parti_id IS NULL AND b.statu_id IS NOT DISTINCT FROM n.statu AND b.kalite_durumu = 'serbest'
      WHERE n.eksili AND n.net <> 0 ORDER BY 1, 2, 4, 6`, [malzemeIdler, halsiz]);
// 5812: eksi bakiye satırları, yerleriyle.
export interface EksiSatiri { id: number; malzemeId: number; konumId: number; konumKod: string; konumTur: string; istasyonId: number | null; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }
export const eksiSatirlari = (db: Db): Promise<EksiSatiri[]> => db.sorgu(
  `SELECT b.id, b.malzeme_id AS "malzemeId", b.konum_id AS "konumId", k.kod AS "konumKod", k.tur AS "konumTur", k.istasyon_id AS "istasyonId", b.parti_id::int AS "partiId", b.statu_id AS "statuId",
          b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar
     FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.miktar < 0 ORDER BY b.id`);
// 5812: yoldaki ham madde (hâlsiz), nereden nereye ve kimin adıyla; hatalı parça teslimi ham madde getirmez.
export interface YoldakiHam { malzemeId: number; kaynakKonumId: number; hedefKonumId: number; partiId: number | null; uretimEmriId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }
export const yoldakiHamlar = (db: Db, malzemeIdler: readonly number[]): Promise<YoldakiHam[]> => malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT t.malzeme_id AS "malzemeId", t.kaynak_konum_id AS "kaynakKonumId", t.hedef_konum_id AS "hedefKonumId", t.parti_id::int AS "partiId", t.uretim_emri_id AS "uretimEmriId", t.kalite_durumu AS "kaliteDurumu",
          sum(t.miktar)::text AS miktar
     FROM stok_teslim t WHERE t.durum = 'yolda' AND t.statu_id IS NULL AND t.malzeme_id = ANY($1::int[]) AND ${HATALI_TESLIMI_DEGIL_SQL('t')} GROUP BY 1, 2, 3, 4, 5, 6`, [[...malzemeIdler]]);
// 5048: emirlerin lotsuz satırdan parçası sayılmadan onayla firmaya gönderdiğinin hâlâ açık kısmı. Satıra sonradan giren (geç sayım, depodan ya da
// firmadan dönen, sahipsiz) önce açığı kapatır, fazlası sonraki gidişe sayılmaz: hareketler sırayla toplanır, toplam sıfırın altına inmez.
// getiren: bu emrin adıyla başka yerden gelen parça da açığı kapatır, saydığı kapatmaz (5628).
export const onayliFazlaGiden = async (db: Db, a: { malzemeId: number; konumId: number; statuId: number; emirler: readonly number[]; getiren?: number }): Promise<string> => (await db.tek<{ m: string }>(
  `SELECT GREATEST(COALESCE(max(x.sondan), 0), 0)::text AS m FROM (
     SELECT sum(CASE WHEN h.hedef_konum_id = $2 AND h.hedef_statu_id = $3 THEN -h.miktar ELSE h.miktar END) OVER (ORDER BY h.id DESC) AS sondan
       FROM stok_hareketi h LEFT JOIN stok_konum k ON k.id = h.hedef_konum_id
      WHERE h.malzeme_id = $1 AND (h.uretim_emri_id = ANY($4::int[]) OR h.uretim_emri_id IS NULL OR (h.uretim_emri_id = $5::int AND h.hedef_konum_id = $2 AND h.kaynak_statu_id = h.hedef_statu_id))
        AND ((h.hedef_konum_id = $2 AND h.hedef_statu_id = $3 AND COALESCE(h.hedef_parti_id, h.parti_id) IS NULL AND COALESCE(h.hedef_kalite_durumu, 'serbest') = 'serbest'
              AND (h.kaynak_konum_id, h.kaynak_statu_id) IS DISTINCT FROM (h.hedef_konum_id, h.hedef_statu_id))
          OR (h.kaynak_konum_id = $2 AND h.kaynak_statu_id = $3 AND h.parti_id IS NULL AND h.onayli_eksi AND h.tur = 'transfer' AND k.firma_yeri))) x`,
  [a.malzemeId, a.konumId, a.statuId, [...a.emirler], a.getiren ?? null]))!.m;
// 4919: lotsuz serbest satırlardan yola çıkıp alınmamış parça, emriyle (emirsizde null).
export const lotsuzYoldakiler = (
  db: Db, yerler: readonly { malzemeId: number; konumId: number; statuId: number | null }[],
): Promise<{ malzemeId: number; konumId: number; statuId: number | null; uretimEmriId: number | null; net: string }[]> =>
  db.sorgu(
    `SELECT t.malzeme_id AS "malzemeId", t.kaynak_konum_id AS "konumId", t.statu_id AS "statuId", t.uretim_emri_id AS "uretimEmriId", sum(t.miktar)::text AS net
       FROM unnest($1::int[], $2::int[], $3::int[]) AS y(malzeme, konum, statu)
       JOIN stok_teslim t ON t.malzeme_id = y.malzeme AND t.kaynak_konum_id = y.konum AND t.statu_id IS NOT DISTINCT FROM y.statu
      WHERE t.durum = 'yolda' AND t.parti_id IS NULL AND t.kalite_durumu = 'serbest' GROUP BY 1, 2, 3, 4`,
    [yerler.map((y) => y.malzemeId), yerler.map((y) => y.konumId), yerler.map((y) => y.statuId)]);
// 4975: verilen yerlerin lotsuz serbest dışındaki satırları, satırdaki emirlerin parçasıyla. Emrin kendi partisi bütünüyle onundur.
export const yerlerinOtekiSatirlari = (
  db: Db, malzemeIdler: readonly number[], yerler: readonly { malzemeId: number; konumId: number; statuId: number | null }[],
): Promise<{ satirId: number; malzemeId: number; konumId: number; statuId: number | null; bakiye: string; uretimEmriId: number | null; net: string | null }[]> =>
  db.sorgu(
    `SELECT b.id AS "satirId", b.malzeme_id AS "malzemeId", b.konum_id AS "konumId", b.statu_id AS "statuId", b.miktar::text AS bakiye,
            COALESCE(p.uretim_emri_id, n.emir) AS "uretimEmriId", CASE WHEN p.uretim_emri_id IS NULL THEN n.net ELSE b.miktar END::text AS net
       FROM unnest($2::int[], $3::int[], $4::int[]) AS y(malzeme, konum, statu)
       JOIN stok_bakiye b ON b.malzeme_id = y.malzeme AND b.konum_id = y.konum AND b.statu_id IS NOT DISTINCT FROM y.statu AND b.miktar > 0
       LEFT JOIN stok_parti p ON p.id = b.parti_id
       LEFT JOIN (SELECT a.malzeme, a.konum, a.statu, a.parti, a.kalite, a.emir, sum(a.m) AS net FROM (${EMIRLI_AKIS_SQL}) a
                   WHERE a.id IS NOT NULL AND a.konum = ANY($3::int[]) GROUP BY 1, 2, 3, 4, 5, 6) n
         ON p.uretim_emri_id IS NULL AND n.malzeme = b.malzeme_id AND n.konum = b.konum_id AND n.statu IS NOT DISTINCT FROM b.statu_id
            AND n.parti IS NOT DISTINCT FROM b.parti_id AND n.kalite = b.kalite_durumu
      WHERE NOT (b.parti_id IS NULL AND b.kalite_durumu = 'serbest') ORDER BY b.id, 6`,
    [malzemeIdler, yerler.map((y) => y.malzemeId), yerler.map((y) => y.konumId), yerler.map((y) => y.statuId)]);
// 4746: emirlerin parçaları durdukları yerde (firmadaki, istasyondaki, raftaki; hurda alanı hariç). Emrin partisindeki parça bakiyeden,
// emirsiz partideki (satın alma lotu ya da partisiz) parça emre yazılmış hareketlerin netinden okunur ve bakiyeyi aşmaz. yolda: oradan
// çıkmış, alınmamış teslim; hedefi ayrıca yazılır.
export interface EmirParcaYeri {
  uretimEmriId: number; malzemeId: number; statuId: number | null; kalite: KaliteDurumu; konumId: number; konumTur: KonumTuru; firmada: boolean;
  yer: string; miktar: string; yolda: string; hedef: string | null;
  bakiyeId: number; partiId: number | null; lotNo: string | null; istasyonId: number | null; konumaGelis: string | null; emirsizLot: boolean;
  // Hatalı parçanın -H lotundaki payı: durduğu yer gösterilir, sıradaki adıma gidecek parça değildir.
  hataliPayi: boolean;
}
// Emirsiz lottaki statülü şartlı satır net sıfırken de gelir: payını çağıran `sartliPaylari`ndan yazar (4835).
export const emirlerinParcaYerleri = (db: Db, emirIdler: readonly number[]): Promise<EmirParcaYeri[]> =>
  emirIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `WITH akis AS (
       SELECT h.uretim_emri_id AS emir, h.malzeme_id AS malzeme, h.hedef_konum_id AS konum, COALESCE(h.hedef_parti_id, h.parti_id) AS parti, h.hedef_statu_id AS statu,
              COALESCE(h.hedef_kalite_durumu, 'serbest') AS kalite, h.miktar AS m
         FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($1::int[]) AND h.hedef_konum_id IS NOT NULL
       UNION ALL
       SELECT h.uretim_emri_id, h.malzeme_id, h.kaynak_konum_id, h.parti_id, h.kaynak_statu_id, COALESCE(h.kaynak_kalite_durumu, 'serbest'), -h.miktar
         FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($1::int[]) AND h.kaynak_konum_id IS NOT NULL
       UNION ALL
       SELECT d.emir, d.malzeme, d.konum, d.parti, d.statu, d.kalite, d.m FROM ${ARTAN_DEVRI_AKISI_SQL} d WHERE d.emir = ANY($1::int[])),
     satir AS (
       SELECT p.uretim_emri_id AS emir, b.malzeme_id AS malzeme, b.konum_id AS konum, b.parti_id AS parti, b.statu_id AS statu, b.kalite_durumu AS kalite, b.miktar, b.ilk_giris, false AS net,
              b.id, b.konuma_gelis
         FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id WHERE p.uretim_emri_id = ANY($1::int[]) AND b.miktar > 0
       UNION ALL
       SELECT n.emir, n.malzeme, n.konum, n.parti, n.statu, n.kalite, LEAST(n.m, b.miktar), b.ilk_giris, true, b.id, b.konuma_gelis
         FROM (SELECT a.emir, a.malzeme, a.konum, a.parti, a.statu, a.kalite, sum(a.m) AS m FROM akis a LEFT JOIN stok_parti p ON p.id = a.parti
                WHERE p.uretim_emri_id IS NULL GROUP BY 1, 2, 3, 4, 5, 6 HAVING sum(a.m) > 0 OR (a.kalite = 'sartli' AND a.statu IS NOT NULL)) n
         JOIN stok_bakiye b ON b.malzeme_id = n.malzeme AND b.konum_id = n.konum AND b.parti_id IS NOT DISTINCT FROM n.parti AND b.statu_id IS NOT DISTINCT FROM n.statu
                           AND b.kalite_durumu = n.kalite AND b.miktar > 0)
     SELECT s.emir AS "uretimEmriId", s.malzeme AS "malzemeId", s.statu AS "statuId", s.kalite, s.konum AS "konumId", k.tur AS "konumTur", k.firma_yeri AS firmada,
            COALESCE(k.ad, k.kod) AS yer, s.miktar::text AS miktar, COALESCE(t.yolda, 0)::text AS yolda, t.hedef, s.net AS "emirsizLot", s.kalite IN ('red', 'karar_bekliyor') AND ${HATALI_PAYI_SQL('s.parti')} AS "hataliPayi",
            s.id::int AS "bakiyeId", s.parti::int AS "partiId", p.lot_no AS "lotNo", k.istasyon_id AS "istasyonId", ${zamanMetni('s.konuma_gelis')} AS "konumaGelis"
       FROM satir s JOIN stok_konum k ON k.id = s.konum LEFT JOIN stok_parti p ON p.id = s.parti
       LEFT JOIN LATERAL (
         SELECT sum(x.miktar) AS yolda, string_agg(DISTINCT COALESCE(h.ad, h.kod), ', ') AS hedef FROM stok_teslim x JOIN stok_konum h ON h.id = x.hedef_konum_id
          WHERE x.durum = 'yolda' AND x.kaynak_konum_id = s.konum AND x.malzeme_id = s.malzeme AND x.parti_id IS NOT DISTINCT FROM s.parti
            AND x.statu_id IS NOT DISTINCT FROM s.statu AND x.kalite_durumu = s.kalite AND (NOT s.net OR x.uretim_emri_id = s.emir)) t ON true
      WHERE k.tur NOT IN ('hurda', ${TAKIM_YERI_SQL}) ORDER BY s.emir, s.ilk_giris, s.konum, s.statu NULLS FIRST`, [[...new Set(emirIdler)]]);
// 4835: emirsiz partideki statülü şartlı parçanın hareketleri, satırın anahtarıyla ve yazılış sırasıyla; emri yazılmamış olan da gelir. Geri
// alınan hareket ile geri alması birlikte çıkarılır. Yoldaki teslim en sondadır: önce emirliler.
export interface SartliHareketHam { malzemeId: number; konumId: number; partiId: number | null; statuId: number; uretimEmriId: number | null; miktar: string; yolda: boolean }
export const sartliHareketler = (db: Db, malzemeIdler: readonly number[]): Promise<SartliHareketHam[]> =>
  db.sorgu(
    `SELECT a.malzeme AS "malzemeId", a.konum AS "konumId", a.parti AS "partiId", a.statu AS "statuId", a.emir AS "uretimEmriId", a.m::text AS miktar, a.id IS NULL AS yolda FROM (
       SELECT h.id, h.malzeme_id AS malzeme, h.uretim_emri_id AS emir, y.konum, y.parti, y.statu, y.m
         FROM stok_hareketi h CROSS JOIN LATERAL (VALUES (h.kaynak_konum_id, h.parti_id, h.kaynak_statu_id, h.kaynak_kalite_durumu, -h.miktar),
              (h.hedef_konum_id, COALESCE(h.hedef_parti_id, h.parti_id), h.hedef_statu_id, h.hedef_kalite_durumu, h.miktar)) AS y(konum, parti, statu, kalite, m)
        WHERE h.malzeme_id = ANY($1::int[]) AND (h.kaynak_kalite_durumu = 'sartli' OR h.hedef_kalite_durumu = 'sartli') AND h.geri_alinan_id IS NULL
          AND y.konum IS NOT NULL AND y.kalite = 'sartli' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
       UNION ALL
       SELECT NULL, t.malzeme_id, t.uretim_emri_id, t.kaynak_konum_id, t.parti_id, t.statu_id, -t.miktar
         FROM stok_teslim t WHERE t.malzeme_id = ANY($1::int[]) AND t.durum = 'yolda' AND t.kalite_durumu = 'sartli'
       UNION ALL
       SELECT d.id, d.malzeme, d.emir, d.konum, d.parti, d.statu, d.m FROM ${ARTAN_DEVRI_AKISI_SQL} d WHERE d.malzeme = ANY($1::int[]) AND d.kalite = 'sartli') a
       LEFT JOIN stok_parti p ON p.id = a.parti
      WHERE a.statu IS NOT NULL AND p.uretim_emri_id IS NULL
      ORDER BY a.id NULLS LAST, a.emir NULLS LAST, a.m`, [malzemeIdler]);
// 4703: partinin her satırında emirlerin neti (yoldaki teslimi düşülmüş) ve oradan yola çıkardığı, satırın anahtarıyla.
export interface PartiEmirNeti { konumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; uretimEmriId: number; net: string; yolda: string }
export const partininEmirNetleri = (db: Db, malzemeId: number, partiId: number): Promise<PartiEmirNeti[]> =>
  db.sorgu(
    `SELECT a.konum AS "konumId", a.statu AS "statuId", a.kalite AS "kaliteDurumu", a.emir AS "uretimEmriId", sum(a.m)::text AS net,
            COALESCE(-sum(a.m) FILTER (WHERE a.id IS NULL), 0)::text AS yolda
       FROM (${EMIRLI_AKIS_SQL}) a WHERE a.parti = $2 GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`, [[malzemeId], partiId]);
// Bu konumda emrin partisinde önceki statülerden hedef statüye net dönüşüm (geri dönüşler düşülmüş); düzeltme önce bunları geri çevirir.
export const netStatuDonusumleri = (db: Db, konumId: number, malzemeId: number, emirler: number | readonly number[], hedefStatuId: number | null): Promise<{ partiId: number; oncekiStatuId: number | null; miktar: string }[]> =>
  db.sorgu(
    `SELECT h.parti_id AS "partiId", CASE WHEN h.hedef_statu_id IS NOT DISTINCT FROM $4 THEN h.kaynak_statu_id ELSE h.hedef_statu_id END AS "oncekiStatuId",
            sum(CASE WHEN h.hedef_statu_id IS NOT DISTINCT FROM $4 THEN h.miktar ELSE -h.miktar END)::text AS miktar
       FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id
      WHERE h.tur = 'transfer' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AND h.kaynak_konum_id = $1 AND h.hedef_konum_id = $1 AND h.malzeme_id = $2 AND p.uretim_emri_id = ANY($3::int[])
        AND (h.hedef_statu_id IS NOT DISTINCT FROM $4) <> (h.kaynak_statu_id IS NOT DISTINCT FROM $4)
      GROUP BY 1, 2 HAVING sum(CASE WHEN h.hedef_statu_id IS NOT DISTINCT FROM $4 THEN h.miktar ELSE -h.miktar END) > 0
      ORDER BY 1, 2 NULLS FIRST`, [konumId, malzemeId, [emirler].flat(), hedefStatuId]);
// 4707: firmalara bağlı yerlerdeki (yolda, fason) bütün bakiye tek sorguda. Emir partisindeki parçanın emri partidedir; girdili emirde
// giden yarı parça tedarikçi partisindedir, emri yalnız hareketlerinden bilinir (netler, en eskiden). Net bakiyeyi aşabilir: kural kırpar.
export interface FirmadakiStok {
  firmaId: number | null; yer: 'yolda' | 'fason'; malzemeId: number; miktar: string; uretimEmriId: number | null; netler: { uretimEmriId: number; net: string }[];
}
export const firmalardakiStok = (db: Db): Promise<FirmadakiStok[]> =>
  db.sorgu(
    `WITH b AS (
       SELECT k.id AS konum, k.firma_id, k.tur, b.malzeme_id AS malzeme, b.parti_id AS parti, p.uretim_emri_id AS emir, sum(b.miktar) AS m
         FROM stok_konum k JOIN stok_bakiye b ON b.konum_id = k.id LEFT JOIN stok_parti p ON p.id = b.parti_id
        WHERE k.firma_yeri AND k.tur IN ('yolda', 'fason') AND b.miktar > 0
        GROUP BY k.id, k.firma_id, k.tur, b.malzeme_id, b.parti_id, p.uretim_emri_id),
     emirsiz AS (SELECT DISTINCT konum FROM b WHERE emir IS NULL),
     akis AS (
       SELECT h.id, h.hedef_konum_id AS konum, h.malzeme_id AS malzeme, COALESCE(h.hedef_parti_id, h.parti_id) AS parti, h.uretim_emri_id AS emir, h.miktar AS m
         FROM stok_hareketi h WHERE h.hedef_konum_id IN (SELECT konum FROM emirsiz) AND h.uretim_emri_id IS NOT NULL
       UNION ALL
       SELECT h.id, h.kaynak_konum_id, h.malzeme_id, h.parti_id, h.uretim_emri_id, -h.miktar
         FROM stok_hareketi h WHERE h.kaynak_konum_id IN (SELECT konum FROM emirsiz) AND h.uretim_emri_id IS NOT NULL),
     net AS (SELECT konum, malzeme, parti, emir, sum(m) AS m, min(id) AS ilk FROM akis GROUP BY 1, 2, 3, 4 HAVING sum(m) > 0)
     SELECT b.firma_id AS "firmaId", b.tur AS yer, b.malzeme AS "malzemeId", b.m::text AS miktar, b.emir AS "uretimEmriId",
            COALESCE(json_agg(json_build_object('uretimEmriId', n.emir, 'net', n.m::text) ORDER BY n.ilk, n.emir) FILTER (WHERE n.emir IS NOT NULL), '[]'::json) AS netler
       FROM b LEFT JOIN net n ON b.emir IS NULL AND n.konum = b.konum AND n.malzeme = b.malzeme AND n.parti IS NOT DISTINCT FROM b.parti
      GROUP BY b.konum, b.firma_id, b.tur, b.malzeme, b.parti, b.emir, b.m
      ORDER BY b.firma_id, b.tur, b.malzeme, b.parti`);
// Emrin bu konumdan teslim edilen miktarı: yoldaki gönderilen, alınan alınan kadar sayılır; red ve iptal sayılmaz.
export const konumdanTeslimEdilen = async (db: Db, konumId: number, uretimEmriId: number): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(CASE WHEN t.durum = 'teslim' THEN t.alinan ELSE t.miktar END), 0)::text AS m
       FROM stok_teslim t JOIN stok_parti p ON p.id = t.parti_id
      WHERE t.kaynak_konum_id = $1 AND p.uretim_emri_id = $2 AND t.durum IN ('yolda', 'teslim') AND ${HATALI_TESLIMI_DEGIL_SQL('t')}`, [konumId, uretimEmriId]))!.m;
// 4694 b: birleşen ya da numarası değişen lotun stoğu yeni partidedir, o ana kadarki hareketi eski partidedir. Partinin kendisi ve lotunun
// birleşme soyundaki aynı malzemenin eski partileri; $1 parti.
const ESKI_PARTILERIYLE = `WITH RECURSIVE soy(lot) AS (
       SELECT refakat_partisi_id FROM stok_parti WHERE id = $1 AND refakat_partisi_id IS NOT NULL
       UNION SELECT s.ust_refakat_partisi_id FROM soy JOIN stok_uretim_lotu_soyu s ON s.alt_refakat_partisi_id = soy.lot AND s.tur = 'birlesme'),
     partiler(id) AS (
       SELECT $1::bigint UNION SELECT e.id FROM stok_parti e JOIN soy ON soy.lot = e.refakat_partisi_id
        WHERE e.malzeme_id = (SELECT malzeme_id FROM stok_parti WHERE id = $1))`;
export const eskiPartileriyle = async (db: Db, partiId: number): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(`${ESKI_PARTILERIYLE} SELECT id::int FROM partiler ORDER BY id`, [partiId])).map((p) => p.id);
// Canlı sayımın yazdığı giriş açıklamasıyla ayrılır.
export const HURDA_ACIKLAMASI = 'Hurda sayımı';
export const URETIM_SAYIMI = 'Üretim sayımı · emir ';
// Bölünen lotun parçası üst lotun girişinden doğmuştur. ust: üst lotun (numarası değiştiyse yenisinin de) girişi; partinin kendi girişlerinden sonra gelir.
// Konumda emrin partisine (ve lotunun eski partilerine) yazılmış, geri alınmamış üretim girişleri. Düzeltme önce sayımın kendi girişlerinden,
// en yeniden eskiye geri alır: elle girilen parça sayım girişine dönerse devreye alma onu bir daha önerirdi. Devreye almanın girişi sayımın değildir: yalnız devreye almanın kendisi geri alınınca döner (4760).
export interface UretimGirisi { id: number; miktar: string; partiId: number; ust: boolean; sayim: boolean; kaliteDurumu: KaliteDurumu; aciklama: string | null }
export const geriAlinmamisUretimGirisleri = (db: Db, konumId: number, partiId: number, statuId: number | null): Promise<UretimGirisi[]> =>
  db.sorgu(
    `WITH RECURSIVE soy(lot, ust) AS (
       SELECT refakat_partisi_id, false FROM stok_parti WHERE id = $1 AND refakat_partisi_id IS NOT NULL
       UNION SELECT y.lot, y.ust FROM soy CROSS JOIN LATERAL (
         SELECT s.ust_refakat_partisi_id AS lot, soy.ust OR s.tur = 'bolme' AS ust FROM stok_uretim_lotu_soyu s WHERE s.alt_refakat_partisi_id = soy.lot AND s.tur IN ('birlesme', 'bolme')
         UNION ALL SELECT s.alt_refakat_partisi_id, true FROM stok_uretim_lotu_soyu s WHERE soy.ust AND s.ust_refakat_partisi_id = soy.lot AND s.tur = 'birlesme') y),
     partiler(id, ust) AS (
       SELECT x.id, bool_and(x.ust) FROM (
         SELECT $1::bigint AS id, false AS ust UNION ALL SELECT e.id, soy.ust FROM stok_parti e JOIN soy ON soy.lot = e.refakat_partisi_id
          WHERE e.malzeme_id = (SELECT malzeme_id FROM stok_parti WHERE id = $1)) x GROUP BY x.id)
     SELECT h.id, h.miktar::text AS miktar, h.parti_id::int AS "partiId", p.ust, COALESCE(h.aciklama, '') LIKE '${URETIM_SAYIMI}%' AS sayim, h.hedef_kalite_durumu AS "kaliteDurumu", h.aciklama
       FROM stok_hareketi h JOIN partiler p ON p.id = h.parti_id
      WHERE h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND h.hedef_konum_id = $2 AND h.hedef_statu_id IS NOT DISTINCT FROM $3
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AND NOT ${devreyeFisiSql('h')}
      ORDER BY p.ust, sayim DESC, h.id DESC`, [partiId, konumId, statuId]);

// ---- Fason firma konumları (kart #1310) ---------------------------------------------------------------------------------
// Firmanın "Yolda" ve fason konumu firmadan kendiliğinden açılır; eşzamanlı ikinci açılış satır döndürmez, çağıran okur.
export const firmaKonumu = async (db: Db, firmaId: number, tur: 'yolda' | 'fason'): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT id FROM stok_konum WHERE firma_id = $1 AND tur = $2', [firmaId, tur]))?.id ?? null;
export const firmaFasonKonumlari = async (db: Db, firmaIdler: readonly number[]): Promise<Map<number, number>> => (firmaIdler.length === 0 ? new Map()
  : new Map((await db.sorgu<{ firmaId: number; id: number }>("SELECT firma_id AS \"firmaId\", id FROM stok_konum WHERE firma_id = ANY($1::int[]) AND tur = 'fason'", [[...firmaIdler]])).map((x) => [x.firmaId, x.id])));
export const firmaKonumuAc = async (db: Db, k: { depoId: number; kod: string; ad: string; firmaId: number; tur: 'yolda' | 'fason' }): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `INSERT INTO stok_konum (depo_id, kod, tur, ad, firma_id)
     SELECT $1, $2, $3, $4, $5 WHERE NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = $2)
     ON CONFLICT ON CONSTRAINT stok_konum_firma_tek DO NOTHING RETURNING id`, [k.depoId, k.kod, k.tur, k.ad, k.firmaId]))?.id ?? null;
// Firması seçilmemiş fasona giden parçanın tek konumu; ilk gerektiğinde açılır.
export const firmasizFasonKonumu = async (db: Db): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT id FROM stok_konum WHERE firmasiz_fason'))?.id ?? null;
export const firmasizFasonKonumuAc = async (db: Db, k: { depoId: number; kod: string; ad: string }): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `INSERT INTO stok_konum (depo_id, kod, tur, ad, firmasiz_fason)
     SELECT $1, $2, 'fason', $3, true WHERE NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = $2)
     ON CONFLICT (firmasiz_fason) WHERE firmasiz_fason DO NOTHING RETURNING id`, [k.depoId, k.kod, k.ad]))?.id ?? null;
// Firma konumlarında (yolda ve fason) bakiyesi kalan emirler: fason işi kapanmış emrin kalanı "eksik" uyarısıdır.
export const firmadakiEmirler = (db: Db): Promise<{ uretimEmriId: number }[]> =>
  db.sorgu(`SELECT DISTINCT p.uretim_emri_id AS "uretimEmriId"
              FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
             WHERE k.firma_yeri AND b.miktar > 0 AND p.uretim_emri_id IS NOT NULL`);

// ---- Ürün sevki (235 a) ----------------------------------------------------------------------------------------------------
// Emrin ürününün sevk edilebilecek bakiyeleri: firmaya bağlı (yolda, fason) ve hurda konumları dışında her yer. Önce sevkiyat
// alanı, sonra statüsüz (son hâl), sonra en eski giriş. Karantina ve karar bekleyen de döner: kural reddi ve iletiyi seçer.
const EMIR_SEVK_ALANLARI = `b.konum_id AS "konumId", k.tur AS "konumTuru", b.parti_id AS "partiId", b.statu_id AS "statuId", b.kalite_durumu AS "kaliteDurumu",
            b.miktar::text AS miktar, p.uretim_emri_id AS "uretimEmriId",
            COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                        AND t.parti_id = b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0)::text AS ayrilan`;
const EMIR_SEVK_YERI = `b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')} AND NOT k.firma_yeri AND k.tur NOT IN ('hurda', ${TAKIM_YERI_SQL})`;
const EMIR_SEVK_SIRASI = `(k.tur = 'sevkiyat') DESC, (b.statu_id IS NULL) DESC, b.ilk_giris, b.parti_id, b.konum_id`;
export const emrinSevkBakiyeleri = (db: Db, malzemeId: number, uretimEmriId: number): Promise<(SevkBakiyesi & { uretimEmriId: number })[]> =>
  db.sorgu(
    `SELECT ${EMIR_SEVK_ALANLARI}
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $1 AND p.uretim_emri_id = $2 AND ${EMIR_SEVK_YERI}
      ORDER BY ${EMIR_SEVK_SIRASI}`, [malzemeId, uretimEmriId]);
// Aynı bakiyelerin birçok emir için tek okuması, lot numarasıyla (koli etiketi).
export const emirlerinSevkBakiyeleri = (db: Db, emirler: readonly { uretimEmriId: number; malzemeId: number }[]): Promise<(SevkBakiyesi & { uretimEmriId: number; lotNo: string })[]> =>
  db.sorgu(
    `SELECT ${EMIR_SEVK_ALANLARI}, p.lot_no AS "lotNo"
       FROM unnest($1::int[], $2::int[]) AS x (emir_id, malzeme_id)
       JOIN stok_parti p ON p.uretim_emri_id = x.emir_id JOIN stok_bakiye b ON b.parti_id = p.id AND b.malzeme_id = x.malzeme_id JOIN stok_konum k ON k.id = b.konum_id
      WHERE ${EMIR_SEVK_YERI}
      ORDER BY ${EMIR_SEVK_SIRASI}`, [emirler.map((e) => e.uretimEmriId), emirler.map((e) => e.malzemeId)]);
// Geri alınmamış sevk hareketlerinin (yola çıkış, teslim, depo çıkışı) lotları; sevk, hareketin açıklamasından bulunur.
export const sevkHareketiLotlari = (db: Db, uretimEmriIdleri: readonly number[], aciklamalar: readonly string[], ek: string): Promise<{ uretimEmriId: number; aciklama: string; lotNo: string }[]> => db.sorgu(
  `SELECT DISTINCT x.emir_id AS "uretimEmriId", x.aciklama, p.lot_no AS "lotNo"
     FROM unnest($1::int[], $2::text[]) AS x (emir_id, aciklama)
     JOIN stok_hareketi h ON h.uretim_emri_id = x.emir_id AND h.aciklama IN (x.aciklama, x.aciklama || $3) AND h.tur IN ('transfer', 'cikis')
     JOIN stok_parti p ON p.id = h.parti_id
    WHERE NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
    ORDER BY p.lot_no`, [uretimEmriIdleri, aciklamalar, ek]);
// Emirlerin partilerinin durduğu parça hâlleri, firma yerleri dahil: yoldaki sevkin teslimi ve geri alınması da bu hâllerin satırlarına yazar.
export const emirlerinSevkHalleri = (db: Db, emirIdler: readonly number[]): Promise<{ malzemeId: number; statuId: number | null }[]> => db.sorgu(
  `SELECT DISTINCT b.malzeme_id AS "malzemeId", b.statu_id AS "statuId" FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = ANY($1::int[])`, [emirIdler]);
// 3429-3 F4b: satış siparişi kaleminin ("Stoktan", "Satın al") sevk edilebilecek bakiyeleri: malzemenin son hâldeki (statüsüz) her
// bakiyesi (partisiz dahil), emirsiz parti (alım, sayım) önce. Ürünü sevk bekleyen emrin partisini çağıran ayıklar (Risk K1). Konum sırası emrin sevkiyle aynıdır.
export const malzemeninSevkBakiyeleri = (db: Db, malzemeId: number): Promise<(SevkBakiyesi & { uretimEmriId: number | null })[]> =>
  db.sorgu(
    `SELECT b.konum_id AS "konumId", k.tur AS "konumTuru", b.parti_id AS "partiId", b.statu_id AS "statuId", b.kalite_durumu AS "kaliteDurumu",
            b.miktar::text AS miktar, p.uretim_emri_id AS "uretimEmriId",
            COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                        AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0)::text AS ayrilan
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')} AND NOT k.firma_yeri AND k.tur NOT IN ('hurda', ${TAKIM_YERI_SQL})
      ORDER BY (p.uretim_emri_id IS NULL) DESC, (k.tur = 'sevkiyat') DESC, b.ilk_giris, b.parti_id, b.konum_id`, [malzemeId]);
// 5031: işlerin bu karttan duran parçası, her hâlde ve kalitede; müşteri sevkinin baktığı yerler. depoda: raf gibi kalıcı yer ya da deponun istasyonu.
export const emirlerinDuranParcalari = (db: Db, malzemeId: number, emirIdler: readonly number[], depoIstasyonlari: readonly number[]): Promise<(SevkBakiyesi & { uretimEmriId: number; depoda: boolean })[]> =>
  db.sorgu(
    `SELECT b.konum_id AS "konumId", k.tur AS "konumTuru", b.parti_id AS "partiId", b.statu_id AS "statuId", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar,
            p.uretim_emri_id AS "uretimEmriId", (k.tur = ANY($3::text[]) OR (k.tur = 'istasyon' AND k.istasyon_id = ANY($4::int[]))) AS depoda,
            COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                        AND t.parti_id = b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0)::text AS ayrilan
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $1 AND p.uretim_emri_id = ANY($2::int[]) AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')} AND NOT k.firma_yeri AND k.tur NOT IN ('hurda', ${TAKIM_YERI_SQL})
      ORDER BY b.ilk_giris, b.id`, [malzemeId, emirIdler, [...RAFA_HEDEF_TURLERI], depoIstasyonlari]);
// Sevkiyat alanlarının iş adıyla yazılmış giriş ve çıkışları, hareket sırasıyla. notlu: fasona gidecek parçanın taşıması; kapali: taşımanın
// adımı artık açık fason değil (kapanmış, içeriye alınmış, rotadan silinmiş). nereden ve nereye yalnız sevkiyat alanıysa doludur. Müşteri
// sevki sayılmaz: alandaki fason parçası müşteriye çıkmaz.
export const alanGecisleri = (db: Db, malzemeId: number, emirIdler: readonly number[], acikAdimlar: readonly number[], not: string, sevkAciklamasi: string): Promise<AlanGecisi[]> =>
  db.sorgu(
    `WITH notlu AS (
       SELECT t.hareket_id, t.uretim_emri_id AS emir, t.statu_id AS statu, CASE WHEN n.tur = 'sevkiyat' THEN n.id END AS nereden, k.id AS nereye, COALESCE(t.alinan, t.miktar) AS m,
              (t.is_emri_id IS NULL OR NOT t.is_emri_id = ANY($3::int[])) AS kapali
         FROM stok_teslim t JOIN stok_konum k ON k.id = t.hedef_konum_id JOIN stok_konum n ON n.id = t.kaynak_konum_id
        WHERE t.malzeme_id = $1 AND t.uretim_emri_id = ANY($2::int[]) AND t.durum = 'teslim' AND k.tur = 'sevkiyat' AND strpos(t.aciklama, $4) > 0)
     SELECT emir AS "uretimEmriId", statu AS "statuId", nereden, nereye, m::text AS miktar, notlu, kapali FROM (
       SELECT COALESCE(hareket_id, 0) AS sira, emir, statu, nereden, nereye, m, true AS notlu, kapali FROM notlu
       UNION ALL
       SELECT h.id, COALESCE(h.uretim_emri_id, p.uretim_emri_id), h.kaynak_statu_id, k.id, CASE WHEN v.tur = 'sevkiyat' THEN v.id END, h.miktar, false, false
         FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id JOIN stok_konum v ON v.id = h.hedef_konum_id LEFT JOIN stok_parti p ON p.id = h.parti_id
        WHERE h.malzeme_id = $1 AND COALESCE(h.uretim_emri_id, p.uretim_emri_id) = ANY($2::int[]) AND h.tur = 'transfer' AND k.tur = 'sevkiyat' AND strpos(COALESCE(h.aciklama, ''), $5) <> 1
          AND NOT EXISTS (SELECT 1 FROM stok_hareketi x WHERE x.geri_alinan_id = h.id) AND NOT EXISTS (SELECT 1 FROM notlu n WHERE n.hareket_id = h.id)) y
      ORDER BY sira`, [malzemeId, emirIdler, acikAdimlar, not, sevkAciklamasi]);
// Konuma gelmiş parçanın işleri (emirsiz yazılan harekette lotunun işi), malzeme başına; bugün orada bakiyesi olan malzemeler.
export const konumaGelenEmirler = (db: Db, konumId: number): Promise<{ malzemeId: number; uretimEmriId: number }[]> =>
  db.sorgu(
    `SELECT DISTINCT h.malzeme_id AS "malzemeId", COALESCE(h.uretim_emri_id, p.uretim_emri_id) AS "uretimEmriId" FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id
      WHERE h.hedef_konum_id = $1 AND COALESCE(h.uretim_emri_id, p.uretim_emri_id) IS NOT NULL
        AND EXISTS (SELECT 1 FROM stok_bakiye b WHERE b.konum_id = $1 AND b.malzeme_id = h.malzeme_id AND b.miktar > 0) ORDER BY 1, 2`, [konumId]);
// İşlerin partisinden kalıcı çıkmış, geri alınmamış son hâl parçası (binde değil, stok birimi): müşteriye giden (Yolda'sına geçen çıkmış sayılır,
// oradan teslimin kendi çıkışı ikinci kez sayılmaz), hurda, sarf, iade ve sayım eksiği. Fason firmasındaki kayıp burada sayılmaz.
export const emirlerdenCikan = async (db: Db, malzemeId: number, emirIdler: readonly number[], yolaAciklamasi: string): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(h.miktar), 0)::text AS m FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id JOIN stok_konum k ON k.id = h.kaynak_konum_id
       LEFT JOIN stok_konum v ON v.id = h.hedef_konum_id
      WHERE h.malzeme_id = $1 AND p.uretim_emri_id = ANY($2::int[]) AND h.kaynak_statu_id IS NULL AND NOT k.firma_yeri AND k.tur <> 'hurda'
        AND (h.tur IN ('cikis', 'sayim_eksik') OR (h.tur = 'transfer' AND (v.tur = 'hurda' OR h.aciklama LIKE $3 || '%')))
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [malzemeId, emirIdler, yolaAciklamasi]))!.m;
// Emirsiz sevkin (satış siparişi kalemi) geri alınmamış hareketleri, en yeniden.
export const geriAlinmamisEmirsizSevkHareketleri = async (db: Db, malzemeId: number, aciklama: string, ek: string): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT h.id FROM stok_hareketi h
      WHERE h.uretim_emri_id IS NULL AND h.malzeme_id = $1 AND h.aciklama IN ($2, $2 || $3) AND h.tur = 'cikis'
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      ORDER BY h.id DESC`, [malzemeId, aciklama, ek])).map((r) => r.id);
// 4731: emirsiz fason gönderiminin geri alınmamış taşıması; yoksa null.
export const geriAlinmamisFasonGonderimi = async (db: Db, malzemeId: number, aciklama: string): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `SELECT h.id FROM stok_hareketi h
      WHERE h.uretim_emri_id IS NULL AND h.malzeme_id = $1 AND h.aciklama = $2 AND h.tur = 'transfer'
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      ORDER BY h.id DESC LIMIT 1`, [malzemeId, aciklama]))?.id ?? null;
// Sevkin geri alınmamış çıkışlarının toplam adedi (4726); hareketi yoksa null.
export const geriAlinmamisSevkAdedi = async (db: Db, uretimEmriId: number, aciklama: string, ek: string): Promise<string | null> =>
  (await db.tek<{ adet: string | null }>(
    `SELECT sum(h.miktar)::text AS adet FROM stok_hareketi h
      WHERE h.uretim_emri_id = $1 AND h.aciklama IN ($2, $2 || $3) AND h.tur = 'cikis'
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [uretimEmriId, aciklama, ek]))?.adet ?? null;
// Aynı toplamın birçok sevk için tek okuması: açıklama -> adet; hareketi olmayan sevk gelmez.
export const geriAlinmamisSevkAdetleri = (db: Db, uretimEmriIdleri: readonly number[], aciklamalar: readonly string[], ek: string): Promise<{ aciklama: string; adet: string }[]> => db.sorgu(
  `SELECT x.aciklama, sum(h.miktar)::text AS adet
     FROM unnest($1::int[], $2::text[]) AS x (emir_id, aciklama)
     JOIN stok_hareketi h ON h.uretim_emri_id = x.emir_id AND h.aciklama IN (x.aciklama, x.aciklama || $3) AND h.tur = 'cikis'
    WHERE NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
    GROUP BY x.aciklama`, [uretimEmriIdleri, aciklamalar, ek]);
// Sevkin geri alınmamış hareketleri (en yeniden): iş kimliği hareketin açıklamasındadır (red parçada ekiyle), geri alma bunlardan yazılır.
export const geriAlinmamisSevkHareketleri = async (db: Db, uretimEmriId: number, aciklama: string, ek: string): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT h.id FROM stok_hareketi h
      WHERE h.uretim_emri_id = $1 AND h.aciklama IN ($2, $2 || $3) AND h.tur IN ('transfer', 'cikis')
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      ORDER BY h.id DESC`, [uretimEmriId, aciklama, ek])).map((r) => r.id);

// ---- Terminal üretim girişinin girdi tarafı ------------------------------------------------------------------------------
// 5830: işi besleyen alt işlerin, sayılan istasyonun dışında duran bitmiş parçası. Hatalı ayrılmış ve hurdaya çıkmış parça işlenmiş olamaz.
export const besleyeninDuranlari = (db: Db, malzemeId: number, besleyenler: readonly number[], haricKonumId: number): Promise<{ konumId: number; partiId: number; kaliteDurumu: KaliteDurumu; serbest: string }[]> => db.sorgu(
  `SELECT b.konum_id AS "konumId", b.parti_id AS "partiId", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS serbest
     FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND b.miktar > 0 AND p.uretim_emri_id = ANY($2::int[]) AND b.konum_id <> $3 AND k.tur <> 'hurda' AND ${HATALI_PAYI_DEGIL_SQL('b')}`,
  [malzemeId, [...besleyenler], haricKonumId]);
// Adımın girdisi önce istasyondan, sonra en eski girişten alınır. Statüsüz girdi depo konumlarından (başka istasyon, üretim çıkışı,
// fason, hurda ve yolda hariç; çıkış önerisiyle aynı); statülü girdi önceki adımın çıktısıdır, başka istasyonda, üretim çıkışında
// ya da (fasondan döndüyse) mal kabulde olabilir. Taşınan parça (önceki adımın çıktısı) statüsüz de olsa istasyonda, üretim çıkışında ya da depoda olabilir. Yoldaki teslime
// ayrılan miktar alınmaz.
// Kart #1413 (kullanıcı kararları K2 "Hayır", K3 "Uyarıyla izin"): başka emrin partisi hiç düşülmez; statülü girdi yalnız bu istasyonda
// (teslim edilmiş) ya da fasondan dönüp mal kabulde (#1407) aranır; statüsüz girdi önce istasyonda, yetmezse depoda. Başka istasyon yalnız "bulunduğu yer" gösteriminde listelenir.
// tumKalite: istasyondaki karar bekleyen ve red parça da girdidir (135, 138 a); depodaki yalnız serbest alınır.
// 3942: kabuldeki emre bağlı olmayan partinin (tedarikçi partisi ya da partisiz) parçası, emrin fason GKK kararıyla aynı partiyle o kabule
// girdiyse bu emrindir.
// 4685: digerIstasyonlar okuması ("parça nerede") adım statüsündeki parçayı depodaki kalıcı yerinde de gösterir; tüketim onu depodan almaz.
const DEPO_YERI_SQL = RAFA_HEDEF_TURLERI.map((t) => `'${t}'`).join(', ');
const DONEN_SQL = (emir: string, kollar = "'{}'::int[]"): string =>
  `(k.tur = 'kabul' AND p.uretim_emri_id IS NULL AND EXISTS (SELECT 1 FROM stok_hareketi h WHERE (h.uretim_emri_id = ${emir} OR h.uretim_emri_id = ANY(${kollar})) AND h.malzeme_id = b.malzeme_id
     AND h.hedef_konum_id = b.konum_id AND h.parti_id IS NOT DISTINCT FROM b.parti_id AND h.hedef_statu_id IS NOT DISTINCT FROM b.statu_id AND h.tur = 'transfer' AND h.aciklama LIKE '${FASON_GKK_ACIKLAMASI}%'
     AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)))`;
export const uretimGirdiKaynaklari = (
  db: Db, malzemeId: number, statuId: number | null, istasyonKonumId: number, uretimEmriId: number | null, digerIstasyonlar = false, tumKalite = false,
  kollar: readonly number[] = [], besleyenler: readonly number[] = [],
): Promise<{ konumId: number; partiId: number | null; partiEmriId: number | null; donen: boolean; kaliteDurumu: KaliteDurumu; serbest: string }[]> =>
  db.sorgu(
    `SELECT b.konum_id AS "konumId", b.parti_id AS "partiId", p.uretim_emri_id AS "partiEmriId", ${DONEN_SQL('$5::int', '$7::int[]')} AS donen, b.kalite_durumu AS "kaliteDurumu",
            (b.miktar - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                                  AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0))::text AS serbest
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.statu_id IS NOT DISTINCT FROM $2 AND (b.kalite_durumu = 'serbest' OR ($6 AND b.konum_id = $3)) AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')}
        AND ($5::int IS NULL OR p.uretim_emri_id IS NULL OR p.uretim_emri_id = $5 OR p.uretim_emri_id = ANY($7::int[])
             OR p.uretim_emri_id = ANY($8::int[]))
        AND (b.konum_id = $3 OR ($2::int IS NULL AND k.tur NOT IN ('istasyon', 'uretim_cikisi', 'fason', 'yolda', ${AYRILMIS_SQL}))
             OR ($2::int IS NOT NULL AND k.tur = 'kabul') OR ($4 AND k.tur IN ('istasyon', 'uretim_cikisi'))
             OR ($4 AND $2::int IS NOT NULL AND k.tur IN (${DEPO_YERI_SQL})))
      ORDER BY (b.konum_id = $3) DESC, (p.uretim_emri_id IS NOT NULL AND (p.uretim_emri_id = $5 OR p.uretim_emri_id = ANY($7::int[]))) DESC, b.ilk_giris, (b.kalite_durumu = 'red'), b.id`,
    [malzemeId, statuId, istasyonKonumId, digerIstasyonlar, uretimEmriId, tumKalite, kollar, besleyenler]);
// 4620 D7c: kolda kalite kararının üst lot kartı; yalnız kartın partileri, istasyonda, her kalitede (hurda payı gibi). Emir süzgeci yok:
// çağıran kartı denetler (sayimKarti ustLotu).
export const kartPartiKaynaklari = (db: Db, malzemeId: number, statuId: number | null, konumId: number, partiler: readonly number[]):
Promise<{ konumId: number; partiId: number | null; partiEmriId: number | null; donen: boolean; kaliteDurumu: KaliteDurumu; serbest: string }[]> =>
  partiler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.konum_id AS "konumId", b.parti_id AS "partiId", p.uretim_emri_id AS "partiEmriId", false AS donen, b.kalite_durumu AS "kaliteDurumu",
            (b.miktar - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                                  AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0))::text AS serbest
       FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.statu_id IS NOT DISTINCT FROM $2 AND b.konum_id = $3 AND b.parti_id = ANY($4::bigint[]) AND b.miktar > 0
      ORDER BY b.ilk_giris, (b.kalite_durumu = 'red'), b.id`, [malzemeId, statuId, konumId, [...partiler]]);
// Gözde bir partinin (lotsuzda lotsuz bakiyenin) red ve karar bekleyen toplamı, her statüde (16.1: eksi onayı kaliteyi aşmaz).
export const gozdekiKullanilamazKalite = (db: Db, malzemeId: number, konumId: number, partiId: number | null): Promise<{ kaliteDurumu: KaliteDurumu; miktar: string }[]> =>
  db.sorgu(
    `SELECT kalite_durumu AS "kaliteDurumu", sum(miktar)::text AS miktar FROM stok_bakiye
      WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id IS NOT DISTINCT FROM $3 AND kalite_durumu IN ('red', 'karar_bekliyor') AND miktar > 0
      GROUP BY kalite_durumu ORDER BY kalite_durumu`, [malzemeId, konumId, partiId]);
// İstasyonun konumu, yalnız konumda serbest olmayan (red, karar bekleyen) bakiye varsa (135 uyarısının ön denetimi): sayım yolunda her satırda
// koşar; konumu olan ama kalite bekleyen parçası olmayan istasyonda emir ve adım okunmaz (2902: istasyon konumu artık baştan açık).
export const kaliteBekleyenIstasyonKonumu = async (db: Db, istasyonId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `SELECT k.id FROM stok_konum k WHERE k.istasyon_id = $1
       AND EXISTS (SELECT 1 FROM stok_bakiye b WHERE b.konum_id = k.id AND b.kalite_durumu <> 'serbest' AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')})`, [istasyonId]))?.id ?? null;
// Konumda bir parçanın serbest olmayan kalite durumlarındaki toplamı (üretimde uyarı, 135).
export const konumKaliteToplamlari = (db: Db, konumId: number, malzemeId: number, statuId: number | null): Promise<{ kaliteDurumu: KaliteDurumu; miktar: string }[]> =>
  db.sorgu(
    `SELECT kalite_durumu AS "kaliteDurumu", sum(miktar)::text AS miktar FROM stok_bakiye b
      WHERE konum_id = $1 AND malzeme_id = $2 AND statu_id IS NOT DISTINCT FROM $3 AND kalite_durumu <> 'serbest' AND miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')}
      GROUP BY kalite_durumu ORDER BY kalite_durumu`, [konumId, malzemeId, statuId]);
// Verilen kalite durumlarındaki bakiye her konumda (kalite kararı, 131 b): emrin partisi önce, sonra en eski giriş. Yoldaki teslime ayrılan düşülür.
export const kaliteBakiyeleri = (
  db: Db, malzemeId: number, statuId: number | null, kaliteler: readonly KaliteDurumu[], uretimEmriId: number | null,
): Promise<{ konumId: number; partiId: number | null; partiEmriId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; serbest: string }[]> =>
  db.sorgu(
    `SELECT b.konum_id AS "konumId", b.parti_id AS "partiId", p.uretim_emri_id AS "partiEmriId", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar,
            (b.miktar - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                                  AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0))::text AS serbest
       FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.statu_id IS NOT DISTINCT FROM $2 AND b.kalite_durumu = ANY($3::text[]) AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')}
      ORDER BY COALESCE(p.uretim_emri_id = $4::int, false) DESC, b.ilk_giris, b.id`,
    [malzemeId, statuId, [...kaliteler], uretimEmriId]);
// kaliteBakiyeleri satırlarında işlerin neti (kararPayi); satırı boşalmış yer de gelir, parça oradan işin adı yazılmadan taşınmıştır.
// yerinde: iş parçayı o yerde üretmiştir, başka yerden taşımamıştır.
export const kaliteNetleri = (
  db: Db, malzemeId: number, statuId: number | null, kalite: KaliteDurumu,
): Promise<{ konumId: number; partiId: number | null; uretimEmriId: number; net: string; yurutulen: string; yolda: string; yerinde: boolean }[]> =>
  db.sorgu(
    `SELECT a.konum AS "konumId", a.parti AS "partiId", a.emir AS "uretimEmriId", sum(a.m)::text AS net,
            COALESCE(sum(a.m) FILTER (WHERE NOT a.tuketim), 0)::text AS yurutulen, COALESCE(-sum(a.m) FILTER (WHERE a.id IS NULL), 0)::text AS yolda,
            bool_or(a.m > 0 AND NOT a.tasima) AS yerinde
       FROM (${EMIRLI_AKIS_SQL}) a
      WHERE a.statu IS NOT DISTINCT FROM $2 AND a.kalite = $3 AND NOT ${HATALI_PAYI_SQL('a.parti')} GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [[malzemeId], statuId, kalite]);
// 5729: işlerin lotlarında bu hâlde duran şartlı parça; yola çıkan ayrı. Karantinadaki, hurdadaki ve firmadaki parça sayan operasyona gelmiş olamaz.
export const islerinSartlisi = (
  db: Db, g: { malzemeId: number; statuId: number | null; isler: readonly number[] },
): Promise<{ konumId: number; partiId: number; serbest: string }[]> => db.sorgu(
  `SELECT b.konum_id AS "konumId", b.parti_id AS "partiId",
          (b.miktar - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                                AND t.parti_id = b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0))::text AS serbest
     FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.malzeme_id = $1 AND b.statu_id IS NOT DISTINCT FROM $2 AND b.kalite_durumu = 'sartli' AND b.miktar > 0 AND p.uretim_emri_id = ANY($3::int[])
      AND NOT k.firma_yeri AND k.tur NOT IN (${AYRILMIS_SQL})
    ORDER BY b.ilk_giris, b.id`, [g.malzemeId, g.statuId, [...g.isler]]);
// 5476: işlerin bu hâlde kırmızıyken yerinde kabul edilen parçası.
export const kabulEdilenKirmizi = async (db: Db, g: { malzemeId: number; statuId: number | null; aile: readonly number[] }): Promise<string> => (await db.tek<{ miktar: string }>(
  `SELECT COALESCE(sum(h.miktar), 0)::text AS miktar FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id
    WHERE h.malzeme_id = $1 AND h.tur = 'transfer' AND h.kaynak_statu_id IS NOT DISTINCT FROM $2 AND h.hedef_statu_id IS NOT DISTINCT FROM $2
      AND h.kaynak_kalite_durumu = 'red' AND h.hedef_kalite_durumu IN ('serbest', 'sartli') AND COALESCE(h.uretim_emri_id, p.uretim_emri_id) = ANY($3::int[])
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [g.malzemeId, g.statuId, [...g.aile]]))!.miktar;
// 5629: bu işlemde kırmızıya alınan statüsüz ürün, durduğu yer ve partisinin işiyle.
export const simdiKirmiziOlanUrunler = (db: Db): Promise<{ malzemeId: number; konumId: number; partiEmriId: number; miktar: string }[]> => db.sorgu(
  `SELECT h.malzeme_id AS "malzemeId", h.hedef_konum_id AS "konumId", p.uretim_emri_id AS "partiEmriId", sum(h.miktar)::text AS miktar
     FROM stok_hareket_fisi f JOIN stok_hareket_fisi_satiri s ON s.fis_id = f.id JOIN stok_hareketi h ON h.id = s.hareket_id JOIN stok_parti p ON p.id = h.parti_id
    WHERE f.islem_kimligi = pg_current_xact_id() AND h.tur = 'transfer' AND h.kaynak_statu_id IS NULL AND h.hedef_statu_id IS NULL
      AND h.hedef_kalite_durumu = 'red' AND h.kaynak_kalite_durumu <> 'red' AND p.uretim_emri_id IS NOT NULL
    GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`);
// 5629: işe taşınarak verilmiş ve henüz kullanılmamış statüsüz malzeme, kalitesi ne olursa olsun; ona yola çıkan da içinde. burada: verilen konumdaki.
export const iseVerilen = async (db: Db, malzemeId: number, uretimEmriId: number, konumId: number): Promise<{ hepsi: string; burada: string }> => (await db.tek<{ hepsi: string; burada: string }>(
  `WITH y AS (SELECT a.konum, sum(a.m) AS net FROM (${EMIRLI_AKIS_SQL}) a WHERE a.emir = $2 AND a.statu IS NULL AND a.id IS NOT NULL GROUP BY a.konum HAVING sum(a.m) > 0)
   SELECT (COALESCE((SELECT sum(y.net) FROM y), 0) + COALESCE((SELECT sum(t.miktar) FROM stok_teslim t
             WHERE t.malzeme_id = ANY($1::int[]) AND t.uretim_emri_id = $2 AND t.statu_id IS NULL AND t.durum = 'yolda'), 0))::text AS hepsi,
          COALESCE((SELECT y.net FROM y WHERE y.konum = $3), 0)::text AS burada`, [[malzemeId], uretimEmriId, konumId]))!;
// 5401: işin hareketlerine göre her hâlde kalan (giren eksi çıkan), yer ve kalite ayırmadan, yoldaki içinde. Yazılmadan sayılan adımın hâlinde sıfırın altındadır.
export const isinHalNetleri = (db: Db, emirler: readonly number[], malzemeIdler: readonly number[]): Promise<{ malzemeId: number; statuId: number | null; net: string }[]> =>
  db.sorgu(
    `SELECT a.malzeme AS "malzemeId", a.statu AS "statuId", sum(a.m)::text AS net FROM (${EMIRLI_AKIS_SQL}) a
      WHERE a.emir = ANY($2::int[]) AND a.id IS NOT NULL AND NOT ${HATALI_PAYI_SQL('a.parti')} GROUP BY 1, 2`, [[...malzemeIdler], [...emirler]]);
// 5612: işin bu hâlden sayımla kırmızı (red) ve bekler (bekleyen) geçirdiği, geri dönen düşülmüş.
export const haldenKusurluCikan = async (db: Db, uretimEmriId: number, h: { malzemeId: number; statuId: number | null }): Promise<{ red: string; bekleyen: string }> => (await db.tek<{ red: string; bekleyen: string }>(
  `SELECT COALESCE(sum(h.miktar) FILTER (WHERE h.kaynak_kalite_durumu = 'red'), 0)::text AS red, COALESCE(sum(h.miktar) FILTER (WHERE h.kaynak_kalite_durumu = 'karar_bekliyor'), 0)::text AS bekleyen FROM stok_hareketi h
    WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.kaynak_statu_id IS NOT DISTINCT FROM $3::int AND h.cikis_nedeni = 'uretime_sarf' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`,
  [uretimEmriId, h.malzemeId, h.statuId]))!;
// Bu hâle kırmızı ya da bekler giren: girişi ve serbestten alınanı (giren); beklerken kararla serbest kalanı (onaylanan). Yalnız işin kendi yazdıkları.
export const haleKusurluGiren = async (db: Db, uretimEmriId: number, h: { malzemeId: number; statuId: number | null }, basliklar: { giren: readonly string[]; onaylanan: readonly string[] }): Promise<{ giren: string; onaylanan: string }> => (await db.tek<{ giren: string; onaylanan: string }>(
  `WITH h AS (SELECT * FROM stok_hareketi h WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.hedef_statu_id IS NOT DISTINCT FROM $3::int AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id))
   SELECT COALESCE(sum(h.miktar) FILTER (WHERE h.hedef_kalite_durumu IN ('red', 'karar_bekliyor') AND ((h.tur = 'giris' AND h.giris_kaynagi = 'uretim') OR (h.tur = 'transfer' AND h.kaynak_kalite_durumu IN ('serbest', 'sartli')))
             AND EXISTS (SELECT 1 FROM unnest($4::text[]) b(baslik) WHERE starts_with(h.aciklama, b.baslik))), 0)::text AS giren,
          COALESCE(sum(h.miktar) FILTER (WHERE h.tur = 'transfer' AND h.kaynak_kalite_durumu = 'karar_bekliyor' AND h.hedef_kalite_durumu IN ('serbest', 'sartli') AND h.kaynak_statu_id IS NOT DISTINCT FROM $3::int
             AND EXISTS (SELECT 1 FROM unnest($5::text[]) b(baslik) WHERE starts_with(h.aciklama, b.baslik))), 0)::text AS onaylanan FROM h`,
  [uretimEmriId, h.malzemeId, h.statuId, [...basliklar.giren], [...basliklar.onaylanan]]))!;
// 5612: işin bu hâlden lotsuz ve verilen kaliteyle geçirdiği, geri alınmamış: ürüne giren önce, hurda sonra; eksiye yazılmış olan önce. hareketId null: sonraki
// statüye çevrilenlerin, geri çevrilen düşülmüş toplamı. vardigi: vardığı yerdeki kalitesi; orada beklerken karar aldıysa ondan sonraki ilk kararınki. yazilan: geçerken yazılan.
export interface LotsuzGecis {
  konumId: number; miktar: string; hareketId: number | null; neden: 'uretime_sarf' | 'fire' | null; eksi: boolean; isEmriId: number | null; aciklama: string | null; vardigi: KaliteDurumu | null; yazilan: KaliteDurumu | null;
}
export const lotsuzGecisler = (
  db: Db, uretimEmriId: number, h: { malzemeId: number; statuId: number; sonrakiStatuId: number | null; kalite: KaliteDurumu }, kararlar: readonly string[],
): Promise<LotsuzGecis[]> => db.sorgu<LotsuzGecis>(
  `WITH h AS (SELECT * FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND parti_id IS NULL)
   SELECT x."konumId", x.miktar::text AS miktar, x."hareketId", x.neden, x.eksi, x."isEmriId", x.aciklama, x.vardigi, x.yazilan FROM (
     SELECT h.id, h.kaynak_konum_id AS "konumId", h.miktar, h.id AS "hareketId", h.cikis_nedeni AS neden, h.onayli_eksi AS eksi, h.is_emri_id AS "isEmriId", h.aciklama, NULL AS vardigi, NULL AS yazilan FROM h
      WHERE h.tur = 'cikis' AND h.cikis_nedeni IN ('uretime_sarf', 'fire') AND h.kaynak_statu_id = $3 AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = $6
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AND NOT EXISTS (SELECT 1 FROM stok_refakat_istisna_dusumu i WHERE i.hareket_id = h.id)
     UNION ALL
     SELECT max(h.id), y.konum, sum(y.m), NULL, NULL, bool_or(h.onayli_eksi), NULL, NULL, k.vardigi, y.vardigi FROM h
       CROSS JOIN LATERAL (VALUES (h.kaynak_konum_id, h.miktar, h.kaynak_statu_id, h.hedef_statu_id, h.kaynak_kalite_durumu, h.hedef_kalite_durumu),
         (h.hedef_konum_id, -h.miktar, h.hedef_statu_id, h.kaynak_statu_id, h.hedef_kalite_durumu, h.kaynak_kalite_durumu)) y(konum, m, burasi, oteki, kalite, vardigi)
       CROSS JOIN LATERAL (SELECT CASE WHEN y.m > 0 AND y.vardigi = 'karar_bekliyor' THEN COALESCE((SELECT z.hedef_kalite_durumu FROM stok_hareketi z
         WHERE z.uretim_emri_id = $1 AND z.id > h.id AND z.tur = 'transfer' AND z.kaynak_kalite_durumu = 'karar_bekliyor' AND z.hedef_kalite_durumu <> 'karar_bekliyor'
           AND EXISTS (SELECT 1 FROM unnest($5::text[]) b(baslik) WHERE starts_with(z.aciklama, b.baslik)) ORDER BY z.kaynak_statu_id IS DISTINCT FROM y.oteki, z.id LIMIT 1), y.vardigi) ELSE y.vardigi END) k(vardigi)
      WHERE h.tur = 'transfer' AND y.burasi = $3 AND y.oteki = $4 AND y.kalite = $6 GROUP BY y.konum, k.vardigi, y.vardigi) x
    WHERE x.miktar > 0 ORDER BY COALESCE(x.neden = 'fire', false), NOT x.eksi, x.id DESC`, [uretimEmriId, h.malzemeId, h.statuId, h.sonrakiStatuId, [...kararlar], h.kalite]);
// Aynı hâl ve kalitedeki parçanın taşımaları: nereden, nereye, hangi işin adıyla (adsızda null).
export const kaliteTasimalari = (
  db: Db, malzemeId: number, statuId: number | null, kalite: KaliteDurumu,
): Promise<{ konumId: number; partiId: number | null; hedefKonumId: number; hedefPartiId: number | null; uretimEmriId: number | null }[]> =>
  db.sorgu(
    `SELECT DISTINCT h.kaynak_konum_id AS "konumId", h.parti_id AS "partiId", h.hedef_konum_id AS "hedefKonumId", COALESCE(h.hedef_parti_id, h.parti_id) AS "hedefPartiId", h.uretim_emri_id AS "uretimEmriId"
       FROM stok_hareketi h
      WHERE h.malzeme_id = $1 AND h.kaynak_statu_id IS NOT DISTINCT FROM $2 AND h.hedef_statu_id IS NOT DISTINCT FROM $2 AND h.kaynak_kalite_durumu = $3 AND h.hedef_kalite_durumu = $3
        AND (h.kaynak_konum_id <> h.hedef_konum_id OR h.hedef_parti_id <> h.parti_id)
        AND NOT ${HATALI_PAYI_SQL('h.parti_id')}
      ORDER BY 1, 2, 3, 4, 5`, [malzemeId, statuId, kalite]);
// 5401: işin üretimden bekler girmiş, girişinin sonunda neyi beklediği (ekler) yazmayan miktarı.
export const nedensizBekleyenGirisi = async (db: Db, malzemeId: number, statuId: number | null, emirler: readonly number[], ekler: readonly string[]): Promise<string> =>
  (await db.tek<{ miktar: string }>(
    `SELECT COALESCE(sum(h.miktar), 0)::text AS miktar FROM stok_hareketi h
      WHERE h.malzeme_id = $1 AND h.uretim_emri_id = ANY($3::int[]) AND h.hedef_statu_id IS NOT DISTINCT FROM $2 AND h.hedef_kalite_durumu = 'karar_bekliyor' AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim'
        AND NOT EXISTS (SELECT 1 FROM unnest($4::text[]) x(son) WHERE right(h.aciklama, length(x.son)) = x.son)
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [malzemeId, statuId, [...emirler], [...ekler]]))!.miktar;
// İşin sayımla, bir bölümünü kararını beklerken ya da şartlı aldığı malzeme ve parçalar; geri dönenler düşülür. bekleyen, sartli, hepsi: miktarı. Sarfın
// adımı (isEmriId) yazılıdır; çevrilenin adımı girdiği hâlden (hedefStatuId) bilinir. Lotun beklemesi sayımdan sonra kabulle bütünüyle kalkmışsa alınan da
// kabul edilmiştir (5787); bir bölümü bekliyor ya da reddedilmişse alınanın hangisi olduğu bilinmez, bekler sayılır.
// sonraSartli: sartli'nın, beklerken alınıp sonradan şartlı kabul edilmiş kadarı.
// Lotsuz eksiden, kararını bekleyen alt parçanın yerine alınan (5830): satırı serbesttir, beklediğini açıklaması söyler.
const EKSIDEN_BEKLER_SQL = `h.parti_id IS NULL AND h.kaynak_kalite_durumu = 'serbest' AND h.aciklama LIKE '%${MALZEMENIN_KARARINI_BEKLER}%'`;
export interface KusurluAlinan { malzemeId: number; statuId: number | null; isEmriId: number | null; hedefStatuId: number | null; bekleyen: string; sartli: string; sonraSartli: string; hepsi: string }
export const kusurluAlinanlar = (db: Db, emirler: readonly number[]): Promise<KusurluAlinan[]> => db.sorgu<KusurluAlinan>(
  `WITH x(id, parti, malzeme, statu, is_emri, hedef, kalite, miktar) AS (
     SELECT h.id, h.parti_id, h.malzeme_id, h.kaynak_statu_id, h.is_emri_id, NULL::int, CASE WHEN ${EKSIDEN_BEKLER_SQL} THEN 'karar_bekliyor' ELSE h.kaynak_kalite_durumu END, h.miktar FROM stok_hareketi h
      WHERE h.uretim_emri_id = ANY($1::int[]) AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
     UNION ALL
     SELECT h.id, h.parti_id, h.malzeme_id, y.statu, NULL, y.hedef, y.kalite, y.miktar FROM stok_hareketi h
       CROSS JOIN LATERAL (VALUES (h.kaynak_statu_id, h.hedef_statu_id, CASE WHEN ${EKSIDEN_BEKLER_SQL} THEN 'karar_bekliyor' ELSE h.kaynak_kalite_durumu END, h.miktar), (h.hedef_statu_id, h.kaynak_statu_id, h.hedef_kalite_durumu, -h.miktar)) y(statu, hedef, kalite, miktar)
      WHERE h.uretim_emri_id = ANY($1::int[]) AND h.tur = 'transfer' AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id
   ), y AS (
     SELECT x.*, CASE WHEN x.kalite = 'karar_bekliyor' THEN COALESCE(k.kabul, x.kalite) ELSE x.kalite END AS bugun FROM x
       LEFT JOIN LATERAL (
         SELECT CASE WHEN bool_or(c.hedef_kalite_durumu = 'sartli') THEN 'sartli' ELSE 'serbest' END AS kabul FROM stok_hareketi c
          WHERE x.kalite = 'karar_bekliyor' AND c.parti_id = x.parti AND c.malzeme_id = x.malzeme AND c.id > x.id AND c.tur = 'transfer' AND c.kaynak_kalite_durumu = 'karar_bekliyor'
            AND c.hedef_kalite_durumu <> 'karar_bekliyor' AND c.kaynak_statu_id IS NOT DISTINCT FROM x.statu AND c.hedef_statu_id IS NOT DISTINCT FROM x.statu
         HAVING bool_and(c.hedef_kalite_durumu IN ('serbest', 'sartli'))
            AND NOT EXISTS (SELECT 1 FROM stok_bakiye b WHERE b.parti_id = x.parti AND b.malzeme_id = x.malzeme AND b.statu_id IS NOT DISTINCT FROM x.statu AND b.kalite_durumu = 'karar_bekliyor' AND b.miktar > 0)
       ) k ON true
   )
   SELECT y.malzeme AS "malzemeId", y.statu AS "statuId", y.is_emri::int AS "isEmriId", y.hedef AS "hedefStatuId",
          LEAST(COALESCE(sum(y.miktar) FILTER (WHERE y.bugun = 'karar_bekliyor'), 0), sum(y.miktar))::text AS bekleyen, COALESCE(sum(y.miktar) FILTER (WHERE y.bugun = 'sartli'), 0)::text AS sartli,
          COALESCE(sum(y.miktar) FILTER (WHERE y.bugun = 'sartli' AND y.kalite = 'karar_bekliyor'), 0)::text AS "sonraSartli", sum(y.miktar)::text AS hepsi
     FROM y GROUP BY 1, 2, 3, 4 HAVING sum(y.miktar) > 0 AND sum(y.miktar) FILTER (WHERE y.bugun IN ('karar_bekliyor', 'sartli')) > 0`, [[...emirler]]);
// İşin parçası karar beklerken sonraki adıma sayılmış, hurdaya çıkmış ya da adımın hâline çevrilmiş mi; ya da reddedilmişken sonraki adıma sayılmış mı.
// Yerinde olmadan (yoldayken, ara adımı atlanarak) sayılan eksiden serbest alınır; onu verilen ek söyler.
export const kusurluIlerlediMi = async (db: Db, uretimEmriId: number, ek: string): Promise<boolean> => (await db.tek<{ var: boolean }>(
  `SELECT EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.uretim_emri_id = $1 AND ((h.kaynak_kalite_durumu = 'karar_bekliyor'
     AND (h.tur = 'cikis' OR (h.tur = 'transfer' AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id)))
     OR (h.kaynak_kalite_durumu = 'red' AND ((h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf') OR (h.tur = 'transfer' AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id)))
     OR right(h.aciklama, length($2)) = $2)) AS var`, [uretimEmriId, ek]))!.var;
// İşin ürününe sayımla ya da verilen başlıklı kararla yazılmış kırmızı, sayımla geri alınanı düşülmüş (5494). Elle yazılan çıkışın (fire, sarf) açıklaması
// sayımınkine benzese de sayılmaz: sayım ürünü yalnız giriş, geri alma ve kalite değişikliğiyle yazar.
export const urununYazilmisReddi = async (db: Db, g: { uretimEmriId: number; urunNo: number; kararlar: readonly string[] }): Promise<string> => (await db.tek<{ miktar: string }>(
  `SELECT COALESCE(sum(CASE WHEN h.hedef_kalite_durumu = 'red' THEN h.miktar ELSE -h.miktar END), 0)::text AS miktar FROM stok_hareketi h
    WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.kaynak_statu_id IS NULL AND h.hedef_statu_id IS NULL
      AND (h.kaynak_kalite_durumu = 'red') IS DISTINCT FROM (h.hedef_kalite_durumu = 'red')
      AND ((h.hedef_kalite_durumu = 'red' AND ((h.tur = 'giris' AND h.giris_kaynagi = 'uretim') OR h.tur = 'transfer') AND EXISTS (SELECT 1 FROM unnest($3::text[]) b(baslik) WHERE starts_with(h.aciklama, b.baslik)))
        OR (h.kaynak_kalite_durumu = 'red' AND h.tur IN ('geri_alma', 'transfer') AND starts_with(h.aciklama, $4)))`,
  [g.uretimEmriId, g.urunNo, [URETIM_SAYIMI, ...g.kararlar], URETIM_SAYIMI]))!.miktar;
// Kalitenin üründe elle çevirdiği (5494) ve işin onayının yazdığı hareketler, zamanıyla (mikrosaniye). cikan: bekler hâlinden çıkan; kirmizi: kırmızıya alınan;
// geri çevrilen eksidir. basliklar: işin kendi yazdıkları. Elle karar lota verilir, iş yazılı olmayabilir; uygunsuzluktan geri alma da elle açılanın dönüşüdür.
export const urundeElleCevrilenler = (
  db: Db, g: { uretimEmriId: number; urunNo: number; basliklar: readonly string[]; onay: string },
): Promise<{ zaman: string; cikan: string; kirmizi: string; onay: boolean }[]> => db.sorgu(
  `SELECT (extract(epoch FROM x.zaman) * 1000000)::bigint::text AS zaman, x.cikan::text AS cikan, x.kirmizi::text AS kirmizi, x.onay FROM (
     SELECT h.id, h.zaman, h.miktar * ((h.kaynak_kalite_durumu = 'karar_bekliyor')::int - (h.hedef_kalite_durumu = 'karar_bekliyor')::int) AS cikan,
            h.miktar * ((h.hedef_kalite_durumu = 'red')::int - (h.kaynak_kalite_durumu = 'red')::int) AS kirmizi, false AS onay
       FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id
      WHERE p.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.tur = 'transfer' AND h.kaynak_statu_id IS NULL AND h.hedef_statu_id IS NULL
        AND h.kaynak_kalite_durumu <> h.hedef_kalite_durumu AND NOT EXISTS (SELECT 1 FROM unnest($3::text[]) b(baslik) WHERE starts_with(COALESCE(h.aciklama, ''), b.baslik))
     UNION ALL SELECT max(h.id), h.zaman, 0, 0, true FROM stok_hareketi h WHERE h.uretim_emri_id = $1 AND starts_with(h.aciklama, $4) GROUP BY h.zaman) x
    ORDER BY x.zaman, x.id`, [g.uretimEmriId, g.urunNo, [...g.basliklar], g.onay]);
// Sayım hesabının bilmediği bir kusur işe girmiş mi: kırmızı ya da kararını bekleyen ham madde ve yan malzeme alınmış, ya da ürüne varmadan parçanın kalitesi
// işin kendi kararları (basliklar) dışında değişmiş (lot reddi, uygunsuzluk, fason dönüşünün reddi). Karar lota verildiyse iş yazılı olmaz, lottan bulunur.
const ISIN_ARA_PARCASI_SQL = `WITH isin AS (SELECT * FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id <> $2),
        yaptigi AS (SELECT DISTINCT malzeme_id FROM isin WHERE tur = 'giris' AND giris_kaynagi = 'uretim')`;
const KUSURLU_ALINAN_SQL = `FROM isin h WHERE h.kaynak_statu_id IS NULL AND (
             (h.kaynak_kalite_durumu IN ('red', 'karar_bekliyor') AND h.malzeme_id NOT IN (SELECT malzeme_id FROM yaptigi) AND (h.cikis_nedeni = 'uretime_sarf' OR (h.tur = 'transfer' AND h.hedef_statu_id IS NOT NULL)))
             OR (h.parti_id IS NULL AND (h.aciklama LIKE '%${MALZEMENIN_KARARINI_BEKLER}%' OR h.aciklama LIKE '%${MALZEMESI_REDDEDILMIS}%')))`;
const KUSURLU_MALZEME_SQL = `EXISTS (SELECT 1 ${KUSURLU_ALINAN_SQL})`;
// İşin kırmızı ya da kararını beklerken aldığı malzemeler.
export const kusurluMalzemeleri = async (db: Db, g: { uretimEmriId: number; urunNo: number }): Promise<number[]> =>
  (await db.sorgu<{ m: number }>(`${ISIN_ARA_PARCASI_SQL} SELECT DISTINCT h.malzeme_id::int AS m ${KUSURLU_ALINAN_SQL} ORDER BY 1`, [g.uretimEmriId, g.urunNo])).map((x) => x.m);
// malzemesiHaric: kusurlu alınan malzemenin kararı bilinir, ayrıca hesaplanır.
export const baskaKusurVar = async (db: Db, g: { uretimEmriId: number; urunNo: number; basliklar: readonly string[]; malzemesiHaric?: boolean }): Promise<boolean> => (await db.tek<{ var: boolean }>(
  `${ISIN_ARA_PARCASI_SQL}
   SELECT ${g.malzemesiHaric === true ? 'false' : KUSURLU_MALZEME_SQL}
       OR EXISTS (SELECT 1 FROM stok_hareketi h
           WHERE (h.uretim_emri_id = $1 OR h.parti_id IN (SELECT parti_id FROM isin WHERE hedef_statu_id IS NOT NULL OR malzeme_id IN (SELECT malzeme_id FROM yaptigi)))
             AND h.malzeme_id IN (SELECT malzeme_id FROM isin) AND (h.kaynak_statu_id IS NOT NULL OR h.malzeme_id IN (SELECT malzeme_id FROM yaptigi))
             AND h.tur = 'transfer' AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND h.kaynak_kalite_durumu IS DISTINCT FROM h.hedef_kalite_durumu
             AND (h.kaynak_kalite_durumu = 'red' OR h.hedef_kalite_durumu IN ('red', 'karar_bekliyor'))
             AND NOT EXISTS (SELECT 1 FROM unnest($3::text[]) b(baslik) WHERE starts_with(COALESCE(h.aciklama, ''), b.baslik))) AS var`,
  [g.uretimEmriId, g.urunNo, [...g.basliklar]]))!.var;
// O kusurların miktarı: parçanın ve ürünün işin kararları (basliklar) dışında kırmızıya ya da beklere alınanı, geri çevrilen düşülmüş, hâl hâl. null: kusurlu
// malzeme alınmış, kaç parçada olduğu yazılı değil.
export const baskaKusurlar = async (db: Db, g: { uretimEmriId: number; urunNo: number; basliklar: readonly string[] }): Promise<{ malzemeId: number; statuId: number | null; miktar: string }[] | null> => {
  if ((await db.tek<{ var: boolean }>(`${ISIN_ARA_PARCASI_SQL} SELECT ${KUSURLU_MALZEME_SQL} AS var`, [g.uretimEmriId, g.urunNo]))!.var) return null;
  return db.sorgu(
    `${ISIN_ARA_PARCASI_SQL}
     SELECT h.malzeme_id AS "malzemeId", h.kaynak_statu_id AS "statuId", sum(CASE WHEN h.hedef_kalite_durumu IN ('red', 'karar_bekliyor') THEN h.miktar ELSE -h.miktar END)::text AS miktar FROM stok_hareketi h
      WHERE (h.uretim_emri_id = $1 OR h.parti_id IN (SELECT parti_id FROM isin WHERE hedef_statu_id IS NOT NULL OR malzeme_id IN (SELECT malzeme_id FROM yaptigi)) OR h.parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1 AND malzeme_id = $2))
        AND (h.malzeme_id = $2 OR (h.malzeme_id IN (SELECT malzeme_id FROM isin) AND (h.kaynak_statu_id IS NOT NULL OR h.malzeme_id IN (SELECT malzeme_id FROM yaptigi))))
        AND h.tur = 'transfer' AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id
        AND (COALESCE(h.kaynak_kalite_durumu, 'serbest') IN ('red', 'karar_bekliyor')) <> (COALESCE(h.hedef_kalite_durumu, 'serbest') IN ('red', 'karar_bekliyor'))
        AND NOT EXISTS (SELECT 1 FROM unnest($3::text[]) b(baslik) WHERE starts_with(COALESCE(h.aciklama, ''), b.baslik))
      GROUP BY 1, 2`, [g.uretimEmriId, g.urunNo, [...g.basliklar]]);
};
// İşin parçasında ve ürününde kalitenin elle iyileştirdiği (kırmızı > bekler > şartlı > serbest), geri çevirdiği düşülmüş; işin kendi
// yazdığı (basliklar) sayılmaz. Karar lota verilir, iş yazılı olmayabilir.
export const elleIyilesenler = (db: Db, g: { uretimEmriId: number; basliklar: readonly string[] }): Promise<{ malzemeId: number; statuId: number | null; nereden: KaliteDurumu; nereye: KaliteDurumu; miktar: string }[]> =>
  db.sorgu(
    `WITH x AS (
       SELECT h.malzeme_id, h.kaynak_statu_id, h.miktar, array_position($3::text[], h.kaynak_kalite_durumu) AS k, array_position($3::text[], h.hedef_kalite_durumu) AS v FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id
        WHERE COALESCE(h.uretim_emri_id, p.uretim_emri_id) = $1 AND h.tur = 'transfer' AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND h.kaynak_kalite_durumu <> h.hedef_kalite_durumu
          AND NOT EXISTS (SELECT 1 FROM unnest($2::text[]) b(baslik) WHERE starts_with(COALESCE(h.aciklama, ''), b.baslik)))
     SELECT malzeme_id AS "malzemeId", kaynak_statu_id AS "statuId", ($3::text[])[GREATEST(k, v)] AS nereden, ($3::text[])[LEAST(k, v)] AS nereye, sum(CASE WHEN v < k THEN miktar ELSE -miktar END)::text AS miktar
       FROM x GROUP BY 1, 2, 3, 4`, [g.uretimEmriId, [...g.basliklar], ['serbest', 'sartli', 'karar_bekliyor', 'red']]);
// İşlerin bir alt parçadan aldığı, girdiği yer (sarfın adımı ya da hâl), partisi ve o andaki kalitesiyle; sayımla geri dönen düşülür. Partisi null olan
// taşınmadan sayılmıştır (5830): kalitesini eksidenKusurluAlinan'daki gibi açıklaması ve girdiği kalite söyler.
export interface AltParcaAlinani { emirId: number; isEmriId: number | null; hedefStatuId: number | null; partiId: number | null; kalite: KaliteDurumu; miktar: string }
export const altParcaAlinanlari = (db: Db, emirler: readonly number[], malzemeId: number): Promise<AltParcaAlinani[]> => db.sorgu(
  `WITH h AS (
     SELECT h.*, CASE WHEN h.kaynak_kalite_durumu <> 'serbest' OR h.parti_id IS NOT NULL THEN h.kaynak_kalite_durumu WHEN h.aciklama LIKE '%${MALZEMESI_REDDEDILMIS}%' THEN 'red'
              WHEN h.aciklama LIKE '%${MALZEMENIN_KARARINI_BEKLER}%' THEN 'karar_bekliyor' WHEN h.aciklama LIKE '%${SARTLI_GELDI}%' THEN 'sartli' WHEN h.hedef_kalite_durumu IN ('sartli', 'red') THEN h.hedef_kalite_durumu ELSE 'serbest' END AS alinan
       FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = $2
   ), x AS (
     SELECT uretim_emri_id, is_emri_id, NULL::int AS hedef, parti_id, alinan, miktar FROM h
      WHERE tur = 'cikis' AND cikis_nedeni = 'uretime_sarf' AND kaynak_statu_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
     UNION ALL SELECT uretim_emri_id, NULL, hedef_statu_id, parti_id, alinan, miktar FROM h WHERE tur = 'transfer' AND kaynak_statu_id IS NULL AND hedef_statu_id IS NOT NULL
     UNION ALL SELECT uretim_emri_id, NULL, kaynak_statu_id, parti_id, CASE WHEN parti_id IS NULL AND aciklama LIKE '%${ALT_IS_SONRA_SAYDI}%' THEN 'karar_bekliyor' WHEN parti_id IS NULL AND hedef_kalite_durumu = 'serbest' THEN kaynak_kalite_durumu ELSE hedef_kalite_durumu END, -miktar FROM h WHERE tur = 'transfer' AND kaynak_statu_id IS NOT NULL AND hedef_statu_id IS NULL
   ) SELECT uretim_emri_id::int AS "emirId", is_emri_id::int AS "isEmriId", hedef::int AS "hedefStatuId", parti_id::int AS "partiId", alinan AS kalite, sum(miktar)::text AS miktar
       FROM x GROUP BY 1, 2, 3, 4, 5 HAVING sum(miktar) <> 0 ORDER BY 1, 2, 3, 4`, [[...emirler], malzemeId]);
// İşlerin lotsuz eksiye yazılmış alınanından sağlam ya da üst işin kararıyla şartlı yazılan (bekler: false) ve kararını bekleyen; sonradan: alt iş sonradan
// saydığı için bekleyen. En yeni önce. kalite: çevrildiği yerdeki. Çevrilen, girdiği
// yerde toplanır (cikisId null); sarfın her çıkışı ayrıdır. Şartlı olan en sondadır.
export interface SonradanBekleyen { cikisId: number | null; emirId: number; isEmriId: number | null; hedefStatuId: number | null; konumId: number; kalite: 'serbest' | 'sartli' | 'karar_bekliyor'; bekler: boolean; sonradan: boolean; miktar: string; aciklama: string | null }
export const eksidenSaglamAlinan = (db: Db, emirler: readonly number[], malzemeId: number): Promise<SonradanBekleyen[]> => db.sorgu(
  `WITH h AS (
     SELECT h.*, h.aciklama LIKE '%${ALT_IS_SONRA_SAYDI}%' AS sonradan, h.aciklama LIKE '%${MALZEMENIN_KARARINI_BEKLER}%' AS bekler, CASE WHEN h.tur <> 'transfer' THEN 'serbest' WHEN h.kaynak_statu_id IS NULL THEN h.hedef_kalite_durumu ELSE h.kaynak_kalite_durumu END AS kalite FROM stok_hareketi h
      WHERE h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = $2 AND h.parti_id IS NULL AND (h.kaynak_kalite_durumu = 'serbest' OR h.hedef_kalite_durumu = 'serbest' OR h.kaynak_kalite_durumu = 'karar_bekliyor') AND h.hedef_kalite_durumu IS DISTINCT FROM 'red'
        AND NOT (h.aciklama LIKE '%${MALZEMESI_REDDEDILMIS}%' OR h.aciklama LIKE '%${SARTLI_GELDI}%')
   ), x AS (
     SELECT id, uretim_emri_id, is_emri_id, NULL::int AS hedef, kaynak_konum_id AS konum, kalite, bekler, sonradan, miktar, aciklama FROM h
      WHERE kaynak_kalite_durumu = 'serbest' AND tur = 'cikis' AND cikis_nedeni = 'uretime_sarf' AND kaynak_statu_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
     UNION ALL
     SELECT NULL, uretim_emri_id, NULL, statu, konum, kalite, bekler, sonradan, sum(miktar), NULL FROM (
       SELECT uretim_emri_id, hedef_statu_id AS statu, kaynak_konum_id AS konum, kalite, bekler OR kalite = 'karar_bekliyor' AS bekler, sonradan, miktar FROM h WHERE kaynak_kalite_durumu = 'serbest' AND tur = 'transfer' AND kaynak_statu_id IS NULL AND hedef_statu_id IS NOT NULL
       UNION ALL SELECT uretim_emri_id, kaynak_statu_id, hedef_konum_id, kalite, bekler OR kalite = 'karar_bekliyor', sonradan, -miktar FROM h WHERE tur = 'transfer' AND kaynak_statu_id IS NOT NULL AND hedef_statu_id IS NULL) t
      GROUP BY 2, 4, 5, 6, 7, 8 HAVING sum(miktar) > 0
   ) SELECT id::int AS "cikisId", uretim_emri_id::int AS "emirId", is_emri_id::int AS "isEmriId", hedef::int AS "hedefStatuId", konum::int AS "konumId", kalite, bekler, sonradan, miktar::text AS miktar, aciklama
       FROM x ORDER BY kalite = 'sartli', id DESC NULLS LAST, uretim_emri_id DESC, hedef DESC`, [[...emirler], malzemeId]);
// İşlerin kararını beklerken aldığı statüsüz malzemeler (ham madde, alt parça).
export const beklerkenAlinanlar = async (db: Db, emirler: readonly number[]): Promise<number[]> => (await db.sorgu<{ malzemeId: number }>(
  `SELECT DISTINCT h.malzeme_id::int AS "malzemeId" FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($1::int[]) AND h.kaynak_statu_id IS NULL
      AND ((h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf') OR (h.tur = 'transfer' AND h.hedef_statu_id IS NOT NULL))
      AND (h.kaynak_kalite_durumu = 'karar_bekliyor' OR (h.parti_id IS NULL AND h.aciklama LIKE '%${MALZEMENIN_KARARINI_BEKLER}%')) ORDER BY 1`, [[...emirler]])).map((x) => x.malzemeId);
// Alt işlerin bitmiş parçasından duran (üst işin lotuna geçmiş de) ve üst işlerden başka yere çıkmış olan, kalite kalite.
export const altParcaninYerleri = (db: Db, g: { malzemeId: number; altIsler: readonly number[]; ustIsler: readonly number[] }): Promise<{ cikti: boolean; kalite: KaliteDurumu; miktar: string }[]> => db.sorgu(
  `WITH p AS (SELECT id FROM stok_parti WHERE malzeme_id = $1 AND uretim_emri_id = ANY($2::int[] || $3::int[]))
   SELECT false AS cikti, b.kalite_durumu AS kalite, sum(b.miktar)::text AS miktar FROM stok_bakiye b JOIN p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.statu_id IS NULL GROUP BY 2
   UNION ALL
   SELECT true, x.kalite, sum(x.miktar)::text FROM (
     SELECT h.kaynak_kalite_durumu AS kalite, h.miktar FROM stok_hareketi h JOIN p ON p.id = h.parti_id
      WHERE h.malzeme_id = $1 AND h.kaynak_statu_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
        AND ((h.tur = 'cikis' AND NOT (h.cikis_nedeni = 'uretime_sarf' AND h.uretim_emri_id = ANY($3::int[]))) OR (h.tur = 'transfer' AND h.hedef_statu_id IS NOT NULL AND NOT (COALESCE(h.uretim_emri_id, 0) = ANY($3::int[]))))
     UNION ALL SELECT h.hedef_kalite_durumu, -h.miktar FROM stok_hareketi h JOIN p ON p.id = h.parti_id
      WHERE h.malzeme_id = $1 AND h.tur = 'transfer' AND h.kaynak_statu_id IS NOT NULL AND h.hedef_statu_id IS NULL AND NOT (COALESCE(h.uretim_emri_id, 0) = ANY($3::int[]))
   ) x GROUP BY 2`, [g.malzemeId, [...g.altIsler], [...g.ustIsler]]);
// Alt parçanın lotunda, işlerin kararları (basliklar) dışında karara geri alınan (artı) ve çözülen (eksi), olduğu sırayla.
export const altParcaninElleBekletileni = (db: Db, g: { malzemeId: number; altIsler: readonly number[]; ustIsler: readonly number[]; basliklar: readonly string[] }): Promise<{ miktar: string }[]> => db.sorgu(
  `SELECT (CASE WHEN h.hedef_kalite_durumu = 'karar_bekliyor' THEN h.miktar ELSE -h.miktar END)::text AS miktar FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id AND p.uretim_emri_id = ANY($2::int[] || $3::int[])
    WHERE h.malzeme_id = $1 AND h.tur = 'transfer' AND h.kaynak_statu_id IS NULL AND h.hedef_statu_id IS NULL AND h.kaynak_kalite_durumu <> h.hedef_kalite_durumu AND 'karar_bekliyor' IN (h.kaynak_kalite_durumu, h.hedef_kalite_durumu)
      AND NOT EXISTS (SELECT 1 FROM unnest($4::text[]) b(baslik) WHERE starts_with(COALESCE(h.aciklama, ''), b.baslik)) ORDER BY h.id`, [g.malzemeId, [...g.altIsler], [...g.ustIsler], [...g.basliklar]]);
// Bir bölümü taşınmadan sayılmış (eksiden) ya da kırmızı alınmış alt parçanın (5830) girdiği hâl ve kalite kalite alınanı; sayımla geri dönen düşülür. Eksinin satırı serbesttir: kırmızıyı ve
// bekleyeni açıklaması, şartlıyı ve işin kendi ilk parçası beklerken girmiş kırmızıyı girdiği kalite söyler.
export const eksidenKusurluAlinan = (db: Db, uretimEmriId: number): Promise<{ malzemeId: number; statuId: number; red: string; bekleyen: string; sartli: string; hepsi: string; eksiden: boolean }[]> => db.sorgu(
  `WITH x AS (
     SELECT h.malzeme_id AS malzeme, h.hedef_statu_id AS statu, h.miktar, h.parti_id IS NULL AS eksiden, CASE WHEN h.kaynak_kalite_durumu <> 'serbest' OR h.parti_id IS NOT NULL THEN h.kaynak_kalite_durumu WHEN h.aciklama LIKE '%${MALZEMESI_REDDEDILMIS}%' THEN 'red'
              WHEN h.aciklama LIKE '%${MALZEMENIN_KARARINI_BEKLER}%' THEN 'karar_bekliyor' WHEN h.aciklama LIKE '%${SARTLI_GELDI}%' THEN 'sartli' WHEN h.hedef_kalite_durumu IN ('sartli', 'red') THEN h.hedef_kalite_durumu ELSE 'serbest' END AS kalite
       FROM stok_hareketi h WHERE h.uretim_emri_id = $1 AND h.tur = 'transfer' AND h.kaynak_statu_id IS NULL AND h.hedef_statu_id IS NOT NULL
     UNION ALL
     SELECT h.malzeme_id, h.kaynak_statu_id, -h.miktar, h.parti_id IS NULL, CASE WHEN h.hedef_kalite_durumu <> 'serbest' OR h.parti_id IS NOT NULL THEN h.hedef_kalite_durumu ELSE h.kaynak_kalite_durumu END
       FROM stok_hareketi h WHERE h.uretim_emri_id = $1 AND h.tur = 'transfer' AND h.kaynak_statu_id IS NOT NULL AND h.hedef_statu_id IS NULL)
   SELECT malzeme::int AS "malzemeId", statu::int AS "statuId", GREATEST(COALESCE(sum(miktar) FILTER (WHERE kalite = 'red'), 0), 0)::text AS red, GREATEST(COALESCE(sum(miktar) FILTER (WHERE kalite = 'karar_bekliyor'), 0), 0)::text AS bekleyen,
          GREATEST(COALESCE(sum(miktar) FILTER (WHERE kalite = 'sartli'), 0), 0)::text AS sartli, sum(miktar)::text AS hepsi,
          COALESCE(sum(miktar) FILTER (WHERE eksiden AND kalite <> 'serbest'), 0) > 0 AS eksiden
     FROM x GROUP BY 1, 2 HAVING sum(miktar) > 0 AND (COALESCE(sum(miktar) FILTER (WHERE eksiden AND kalite <> 'serbest'), 0) > 0 OR COALESCE(sum(miktar) FILTER (WHERE kalite = 'red'), 0) > 0)`, [uretimEmriId]);
// 5383: işin kararla (ilk parça, ölçüm) kırmızıya alınmış miktarı, hâl hâl. haric: reddi daha önce işlenmiş ya da reddedildiği bilinmeyen parçanınkiler.
export const islenmisRetler = (db: Db, emirler: readonly number[], basliklar: readonly string[], haric: readonly string[]): Promise<{ malzemeId: number; statuId: number | null; miktar: string }[]> =>
  db.sorgu(
    `SELECT h.malzeme_id AS "malzemeId", h.kaynak_statu_id AS "statuId", sum(h.miktar)::text AS miktar FROM stok_hareketi h
      WHERE h.uretim_emri_id = ANY($1::int[]) AND h.tur = 'transfer' AND h.kaynak_kalite_durumu <> 'red' AND h.hedef_kalite_durumu = 'red'
        AND EXISTS (SELECT 1 FROM unnest($2::text[]) AS b(baslik) WHERE starts_with(h.aciklama, b.baslik))
        AND NOT EXISTS (SELECT 1 FROM unnest($3::text[]) AS b(baslik) WHERE starts_with(h.aciklama, b.baslik))
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      GROUP BY 1, 2`, [[...emirler], [...basliklar], [...haric]]);
// Verilen çıkışlardan üretime girmeyenlerin (hurda, fire, numune, sevk) anı, mikrosaniye.
export const uretimeGirmeyenCikislar = async (db: Db, hareketIdler: readonly number[]): Promise<Map<number, bigint>> =>
  new Map((await db.sorgu<{ id: number; an: string }>(
    `SELECT id::int AS id, (extract(epoch FROM zaman) * 1000000)::bigint::text AS an FROM stok_hareketi WHERE id = ANY($1::bigint[]) AND tur = 'cikis' AND cikis_nedeni <> 'uretime_sarf'`,
    [[...hareketIdler]])).map((x) => [x.id, BigInt(x.an)]));
// Onaylı kapanışın stok maddesi (1214 O-5): emirlerin onaylı eksi düşümünün yazıldığı istasyonlar, malzeme ve statüsüyle.
export const emirlerinEksiIstasyonlari = (db: Db, emirIdleri: readonly number[]): Promise<{ uretimEmriId: number; konumId: number; konumKod: string; malzemeId: number; statuId: number | null }[]> =>
  db.sorgu(
    `SELECT DISTINCT h.uretim_emri_id AS "uretimEmriId", h.kaynak_konum_id AS "konumId", k.kod AS "konumKod", h.malzeme_id AS "malzemeId", h.kaynak_statu_id AS "statuId"
       FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id
      WHERE h.uretim_emri_id = ANY($1::int[]) AND h.onayli_eksi AND h.parti_id IS NULL AND k.tur = 'istasyon' ORDER BY 1, 3, 4, 5`, [emirIdleri]);
// Aynı statünün istasyonlardaki artı bakiyesi, bütün parti ve kaliteleriyle: teslim edilmemiş parçanın muhtemel yeri.
export const statulerinIstasyonlari = (db: Db, statuIdler: readonly number[]): Promise<{ malzemeId: number; statuId: number; konumId: number; konumKod: string; miktar: string }[]> =>
  db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", b.statu_id AS "statuId", b.konum_id AS "konumId", k.kod AS "konumKod", sum(b.miktar)::text AS miktar
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.statu_id = ANY($1::int[]) AND k.tur = 'istasyon' AND ${HATALI_PAYI_DEGIL_SQL('b')}
      GROUP BY 1, 2, 3, 4 HAVING sum(b.miktar) > 0 ORDER BY k.kod`, [statuIdler]);
// K-2 a (1386): emrin istasyonlardaki parçası, satır satır: emrin hareketleriyle giren eksi çıkan (malzeme, parti, statü ve kalite başına) ve
// satırın bakiyesi. Emirsiz taşıma ya da çıkışla bakiye boşalırsa madde kapanır. ortak: lotsuz serbest satır. Getirdiği kadarını götürmüş
// emrin hammadde satırı da gelir (5283): giden ortaktansa kalan onundur.
export const emirlerinIstasyonNetleri = (
  db: Db, emirIdleri: readonly number[],
): Promise<{ uretimEmriId: number; konumId: number; konumKod: string; malzemeId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; ortak: boolean; net: string; bakiye: string }[]> =>
  db.sorgu(
    `WITH akis AS (
       SELECT h.uretim_emri_id AS emir, h.hedef_konum_id AS konum_id, h.malzeme_id, COALESCE(h.hedef_parti_id, h.parti_id) AS parti_id, h.hedef_statu_id AS statu_id, COALESCE(h.hedef_kalite_durumu, 'serbest') AS kalite, h.miktar
         FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($1::int[]) AND h.hedef_konum_id IS NOT NULL
       UNION ALL
       SELECT h.uretim_emri_id, h.kaynak_konum_id, h.malzeme_id, h.parti_id, h.kaynak_statu_id, COALESCE(h.kaynak_kalite_durumu, 'serbest'), -h.miktar
         FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($1::int[]) AND h.kaynak_konum_id IS NOT NULL
       UNION ALL
       SELECT d.emir, d.konum, d.malzeme, d.parti, d.statu, d.kalite, d.m FROM ${ARTAN_DEVRI_AKISI_SQL} d WHERE d.emir = ANY($1::int[]))
     SELECT n.emir AS "uretimEmriId", n.konum_id AS "konumId", n.kod AS "konumKod", n.malzeme_id AS "malzemeId", n.parti_id AS "partiId", n.statu_id AS "statuId", n.kalite AS "kaliteDurumu",
            n.parti_id IS NULL AND n.kalite = 'serbest' AS ortak, n.net::text AS net, COALESCE(b.miktar, 0)::text AS bakiye
       FROM (SELECT a.emir, a.konum_id, k.kod, a.malzeme_id, a.parti_id, a.statu_id, a.kalite, sum(a.miktar) AS net
               FROM akis a JOIN stok_konum k ON k.id = a.konum_id WHERE k.tur = 'istasyon' GROUP BY 1, 2, 3, 4, 5, 6, 7 HAVING sum(a.miktar) > 0 OR (a.statu_id IS NULL AND bool_or(a.miktar > 0))) n
       LEFT JOIN stok_bakiye b ON b.konum_id = n.konum_id AND b.malzeme_id = n.malzeme_id AND b.parti_id IS NOT DISTINCT FROM n.parti_id
        AND b.statu_id IS NOT DISTINCT FROM n.statu_id AND b.kalite_durumu = n.kalite
      WHERE (n.net > 0 OR b.miktar > 0) AND NOT ${HATALI_PAYI_SQL('n.parti_id')}
      ORDER BY n.emir, n.kod, n.malzeme_id, n.statu_id NULLS FIRST, n.parti_id`, [emirIdleri]);
// 4338 (Risk r1): öncülün istasyonunda emre ait kısım, emrin o konuma hareketleriyle giren eksi çıkan (parti ve kalite başına; K-2 a ile
// aynı sayım). Parça tedarikçi lotunda kalsa da emrin ürettiği miktar bulunur; aynı yerdeki başka emrin parçası sayılmaz. Emirler: emir ve
// ona birleşmiş kolları (4335). 4728: aile, aynı bölünmenin öteki emirleridir; onların oradan kendi bıraktığından fazla aldığı düşülür,
// bıraktığı sayılmaz (katılmış kol katıldığı emirle birlikte sayılır). 5771: işlenmiş parçanın emir yazılmadan verilen kalite kararı (yalnız lot yazılı
// uygunsuzluk) lotun kendi işinindir; yoksa sonraki operasyon kırmızı parçayı görmez, eksiden sayar.
export const emrinKonumdakiNeti = (
  db: Db, emirler: readonly number[], aile: readonly { emirId: number; birimId: number }[], konumId: number, malzemeId: number, statuId: number | null,
  eksiler = false,
): Promise<{ partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }[]> =>
  db.sorgu(
    `WITH e AS (
       SELECT CASE WHEN a.emir = ANY($1::int[]) THEN NULL ELSE x.birim END AS birim, a.parti_id, a.kalite, sum(a.miktar) AS miktar FROM (
         SELECT h.uretim_emri_id AS emir, COALESCE(h.hedef_parti_id, h.parti_id) AS parti_id, COALESCE(h.hedef_kalite_durumu, 'serbest') AS kalite, h.miktar FROM stok_hareketi h
          WHERE h.uretim_emri_id = ANY($1::int[] || $5::int[]) AND h.hedef_konum_id = $2 AND h.malzeme_id = $3 AND h.hedef_statu_id IS NOT DISTINCT FROM $4
         UNION ALL
         SELECT h.uretim_emri_id, h.parti_id, COALESCE(h.kaynak_kalite_durumu, 'serbest'), -h.miktar FROM stok_hareketi h
          WHERE h.uretim_emri_id = ANY($1::int[] || $5::int[]) AND h.kaynak_konum_id = $2 AND h.malzeme_id = $3 AND h.kaynak_statu_id IS NOT DISTINCT FROM $4
         UNION ALL
         SELECT r.uretim_emri_id, h.parti_id, y.kalite, h.miktar * y.yon
           FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id JOIN stok_hareketi h ON h.parti_id = p.id
          CROSS JOIN LATERAL (VALUES (COALESCE(h.hedef_kalite_durumu, 'serbest'), 1), (COALESCE(h.kaynak_kalite_durumu, 'serbest'), -1)) AS y(kalite, yon)
          WHERE r.uretim_emri_id = ANY($1::int[] || $5::int[]) AND r.lot_no IS NOT NULL AND h.uretim_emri_id IS NULL AND h.tur = 'transfer' AND h.hedef_parti_id IS NULL AND h.malzeme_id = $3
            AND h.kaynak_konum_id = $2 AND h.hedef_konum_id = $2 AND h.kaynak_statu_id = $4 AND h.hedef_statu_id = $4
         UNION ALL
         SELECT t.uretim_emri_id, t.parti_id, t.kalite_durumu, -t.miktar FROM stok_teslim t
          WHERE t.durum = 'yolda' AND t.uretim_emri_id = ANY($1::int[] || $5::int[]) AND t.kaynak_konum_id = $2 AND t.malzeme_id = $3 AND t.statu_id IS NOT DISTINCT FROM $4
         UNION ALL
         SELECT d.emir, d.parti, d.kalite, d.m FROM ${ARTAN_DEVRI_AKISI_SQL} d
          WHERE d.emir = ANY($1::int[] || $5::int[]) AND d.konum = $2 AND d.malzeme = $3 AND d.statu = $4) a
         LEFT JOIN unnest($5::int[], $6::int[]) AS x(emir, birim) ON x.emir = a.emir
        GROUP BY 1, a.parti_id, a.kalite)
     SELECT e.parti_id AS "partiId", e.kalite AS "kaliteDurumu", sum(CASE WHEN e.birim IS NULL THEN e.miktar ELSE LEAST(e.miktar, 0) END)::text AS miktar
       FROM e GROUP BY e.parti_id, e.kalite HAVING sum(CASE WHEN e.birim IS NULL THEN e.miktar ELSE LEAST(e.miktar, 0) END) > CASE WHEN $7 THEN -'Infinity'::numeric ELSE 0 END`,
    [emirler, konumId, malzemeId, statuId, aile.map((a) => a.emirId), aile.map((a) => a.birimId), eksiler]);
// Üst işlerin lotundaki parçanın konumda, yerinden oynamadan geçtiği satırlar, geçtiği sırayla: lot ayrılınca öteki parti, kalite kararıyla
// öteki kalite (5795). sahip: geçişin netine yazıldığı iş; emirlerin kendi adıyla yazılan gelmez, netlerinde zaten vardır. onceki:
// emirlerin o ana kadar eski satıra koyduğu eksi aldığı. kalan: eski satırda geçişten hemen sonra, duran: bugün duran.
export const lotunaGecenler = (
  db: Db, y: { malzemeId: number; statuId: number | null; konumId: number; emirler: readonly number[]; ustler: readonly number[] },
): Promise<{ sahip: number; eskiPartiId: number; eskiKalite: KaliteDurumu; partiId: number; kaliteDurumu: KaliteDurumu; miktar: string; onceki: string; kalan: string; duran: string }[]> =>
  db.sorgu(
    `SELECT COALESCE(h.uretim_emri_id, r.uretim_emri_id) AS sahip, h.parti_id AS "eskiPartiId", h.kaynak_kalite_durumu AS "eskiKalite", COALESCE(h.hedef_parti_id, h.parti_id) AS "partiId",
            h.hedef_kalite_durumu AS "kaliteDurumu", h.miktar::text AS miktar, o.onceki::text AS onceki, o.kalan::text AS kalan,
            COALESCE((SELECT b.miktar FROM stok_bakiye b WHERE b.malzeme_id = h.malzeme_id AND b.konum_id = h.hedef_konum_id AND b.parti_id = h.parti_id
              AND b.statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND b.kalite_durumu = h.kaynak_kalite_durumu), 0)::text AS duran
       FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      CROSS JOIN LATERAL (SELECT COALESCE(sum(y.m) FILTER (WHERE e.uretim_emri_id = ANY($5::int[])), 0) AS onceki, COALESCE(sum(y.m), 0) - h.miktar AS kalan
         FROM stok_hareketi e CROSS JOIN LATERAL (VALUES (COALESCE(e.hedef_parti_id, e.parti_id), e.hedef_konum_id, e.hedef_statu_id, COALESCE(e.hedef_kalite_durumu, 'serbest'), e.miktar),
                (e.parti_id, e.kaynak_konum_id, e.kaynak_statu_id, COALESCE(e.kaynak_kalite_durumu, 'serbest'), -e.miktar)) AS y(parti, konum, statu, kalite, m)
        WHERE (e.parti_id = h.parti_id OR e.hedef_parti_id = h.parti_id) AND e.id < h.id AND e.malzeme_id = h.malzeme_id AND y.parti = h.parti_id AND y.konum = h.kaynak_konum_id
          AND y.statu IS NOT DISTINCT FROM h.kaynak_statu_id AND y.kalite = h.kaynak_kalite_durumu) o
      WHERE h.malzeme_id = $2 AND h.kaynak_konum_id = $3 AND h.hedef_konum_id = $3 AND h.kaynak_statu_id IS NOT DISTINCT FROM $4::int AND h.hedef_statu_id IS NOT DISTINCT FROM $4::int
        AND CASE WHEN COALESCE(h.hedef_parti_id, h.parti_id) <> h.parti_id
              THEN h.uretim_emri_id = ANY($1::int[]) AND h.kaynak_kalite_durumu = h.hedef_kalite_durumu
              ELSE h.kaynak_kalite_durumu <> h.hedef_kalite_durumu AND r.uretim_emri_id = ANY($1::int[]) AND (h.uretim_emri_id IS NULL OR h.uretim_emri_id <> ALL($5::int[])) END
      ORDER BY h.id`, [y.ustler, y.malzemeId, y.konumId, y.statuId, y.emirler]);
// 5771: istasyona yoldaki, emirlerin kullanılabilir parçası ve o parça alınmadan sayılmış olanı (istasyonun lotsuz eksisindeki payları).
export const yoldakiKullanilabilir = async (db: Db, y: { malzemeId: number; statuId: number; konumId: number; emirler: readonly number[] }): Promise<{ yolda: string; eksi: string }> =>
  (await db.tek<{ yolda: string; eksi: string }>(
    `SELECT (SELECT COALESCE(sum(t.miktar), 0)::text FROM stok_teslim t
              WHERE t.durum = 'yolda' AND t.hedef_konum_id = $3 AND t.malzeme_id = $1 AND t.statu_id = $2 AND t.uretim_emri_id = ANY($4::int[]) AND t.kalite_durumu IN ('serbest', 'sartli') AND ${HATALI_TESLIMI_DEGIL_SQL('t')}) AS yolda,
            LEAST(COALESCE((SELECT -b.miktar FROM stok_bakiye b WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.konum_id = $3 AND b.parti_id IS NULL AND b.kalite_durumu = 'serbest' AND b.miktar < 0), 0),
              GREATEST((SELECT COALESCE(sum(y.m), 0) FROM (
                SELECT h.miktar AS m FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($4::int[]) AND h.malzeme_id = $1 AND h.kaynak_konum_id = $3 AND h.kaynak_statu_id = $2 AND h.parti_id IS NULL AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = 'serbest'
                UNION ALL
                SELECT -h.miktar FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($4::int[]) AND h.malzeme_id = $1 AND h.hedef_konum_id = $3 AND h.hedef_statu_id = $2 AND COALESCE(h.hedef_parti_id, h.parti_id) IS NULL AND COALESCE(h.hedef_kalite_durumu, 'serbest') = 'serbest') y), 0))::text AS eksi`,
    [y.malzemeId, y.statuId, y.konumId, y.emirler]))!;
// 5771: emirlerin bir istasyona ya da ara alana yoldaki, reddedilmemiş parçası.
export const istasyonlaraYoldakiler = (db: Db, y: { emirler: readonly number[]; malzemeId: number; statuId: number | null }): Promise<{ miktar: string }[]> =>
  db.sorgu(`SELECT t.miktar::text AS miktar FROM stok_teslim t JOIN stok_konum k ON k.id = t.hedef_konum_id AND k.tur IN ('istasyon', 'ara_alan')
             WHERE t.durum = 'yolda' AND t.malzeme_id = $1 AND t.statu_id IS NOT DISTINCT FROM $2::int AND t.uretim_emri_id = ANY($3::int[]) AND t.parti_id IS NOT NULL
               AND t.kalite_durumu IN ('serbest', 'sartli', 'karar_bekliyor') AND ${HATALI_TESLIMI_DEGIL_SQL('t')}`, [y.malzemeId, y.statuId, y.emirler]);
// 5771: emirlerin lotsuz eksiye düşen, sayımla geri alınan ve kapanan payları, olduğu sırayla. sonra: lotun kırmızı (ya da kararını beklemiş)
// parçası doğduktan sonra. Eksiyi kapatan parça lotlu satırından okunur: hangi kaliteyle kapandığı oradadır.
export const eksininAkisi = (db: Db, a: { emirler: readonly number[]; malzemeId: number; statuId: number; partiId: number }): Promise<{ tur: EksiOlayi; miktar: string; sonra: boolean }[]> =>
  db.sorgu(
    `WITH d AS (SELECT min(k.id) AS id FROM stok_hareketi k WHERE k.parti_id = $4 AND k.malzeme_id = $2 AND k.hedef_statu_id = $3::int AND k.hedef_kalite_durumu IN ('karar_bekliyor', 'red')
                   AND NOT (k.kaynak_statu_id IS NOT DISTINCT FROM k.hedef_statu_id AND k.kaynak_kalite_durumu IN ('karar_bekliyor', 'red'))),
     h AS (SELECT h.*, COALESCE(h.aciklama LIKE $5, false) AS kapanis FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = $2)
     SELECT o.tur, h.miktar::text AS miktar, COALESCE(h.id > d.id, false) AS sonra FROM h CROSS JOIN d CROSS JOIN LATERAL (SELECT CASE
         WHEN h.parti_id IS NULL AND h.onayli_eksi AND h.kaynak_statu_id = $3::int AND (h.tur = 'cikis' OR h.hedef_statu_id IS DISTINCT FROM h.kaynak_statu_id) THEN 'eksi'
         WHEN h.parti_id IS NULL AND NOT h.kapanis AND h.hedef_statu_id = $3::int
              AND (h.tur = 'transfer' AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id OR EXISTS (SELECT 1 FROM stok_hareketi e WHERE e.id = h.geri_alinan_id AND e.onayli_eksi))
         THEN CASE WHEN h.aciklama = $6 THEN 'kapanis' ELSE 'geri' END
         WHEN h.parti_id IS NOT NULL AND h.kapanis AND h.kaynak_statu_id = $3::int AND (h.tur = 'cikis' OR h.hedef_statu_id IS DISTINCT FROM h.kaynak_statu_id)
         THEN CASE WHEN h.kaynak_kalite_durumu = 'red' THEN 'kirmizi' ELSE 'kapanis' END END AS tur) o
      WHERE o.tur IS NOT NULL ORDER BY h.id`, [[...a.emirler], a.malzemeId, a.statuId, a.partiId, `%${EKSI_KAPANDI}%`, KUSURLU_GECIS]);
// 5218: emirlerin tek yerdeki serbest lot satırlarına giren (artı) ve çıkan (eksi) hareketleri, olduğu sırayla. Teslim çıktığı yerde gönderildiği andadır:
// yoldayken de alındıktan sonra da aynı sırada okunur; vardığı yerde alındığı andadır. partiId verilmezse bütün lotlar. karsi: aynı yerde hâl ya da kalite değiştiren hareketin öteki satırı;
// lot değiştiren hareket iki lotta ayrı ayrı çıkış ve giriştir. grup: aynı alıştan doğan lotlar tek satır gibi
// okunur; malzemenin bunlar arasında yerinde numara değiştirmesi (lotun doğumu ve bölünmesi) ne giriş ne çıkıştır.
// İşlenmiş parçanın emir yazılmadan verilen kalite kararı (uygunsuzluk) lotun kendi işinindir.
export const lotSatiriHareketleri = (
  db: Db, a: { emirler: readonly number[]; konumId: number; malzemeId: number; statuId: number | null; partiId?: number; grup?: readonly number[]; kalite?: 'serbest' | 'sartli' | 'karar_bekliyor' | 'red' },
): Promise<{ partiId: number; id: string | null; uretimEmriId: number; miktar: string; geriAlma: boolean; geriAlinan: string | null; karsi: string | null }[]> =>
  db.sorgu(
    `WITH y AS MATERIALIZED (
       SELECT t.hareket_id, (SELECT o.id FROM stok_hareketi o WHERE o.zaman <= t.gonderim ORDER BY o.zaman DESC, o.id DESC LIMIT 1) + 0.5 AS sira
         FROM stok_teslim t WHERE t.durum = 'teslim' AND t.uretim_emri_id = ANY($1::int[]) AND t.kaynak_konum_id = $2 AND t.malzeme_id = $3),
     h AS (
       SELECT h.id, h.parti_id, h.hedef_parti_id, h.uretim_emri_id, h.miktar, h.tur, h.geri_alinan_id, h.kaynak_konum_id, h.hedef_konum_id, h.kaynak_statu_id, h.hedef_statu_id, h.kaynak_kalite_durumu, h.hedef_kalite_durumu
         FROM stok_hareketi h
        WHERE h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = $3 AND h.parti_id IS NOT NULL AND ($5::int IS NULL OR $5::int IN (h.parti_id, h.hedef_parti_id)) AND ($6::int[] IS NULL OR h.parti_id = ANY($6::int[]) OR h.hedef_parti_id = ANY($6::int[]))
          AND NOT ($6::int[] IS NOT NULL AND h.kaynak_konum_id = h.hedef_konum_id AND h.parti_id = ANY($6::int[]) AND h.hedef_parti_id = ANY($6::int[]) AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id
                   AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = COALESCE(h.hedef_kalite_durumu, 'serbest')) AND (h.kaynak_konum_id = $2 OR h.hedef_konum_id = $2)
       UNION ALL
       SELECT h.id, h.parti_id, NULL, r.uretim_emri_id, h.miktar, h.tur, h.geri_alinan_id, h.kaynak_konum_id, h.hedef_konum_id, h.kaynak_statu_id, h.hedef_statu_id, h.kaynak_kalite_durumu, h.hedef_kalite_durumu
         FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id JOIN stok_hareketi h ON h.parti_id = p.id
        WHERE r.uretim_emri_id = ANY($1::int[]) AND r.lot_no IS NOT NULL AND h.uretim_emri_id IS NULL AND h.malzeme_id = $3 AND h.tur = 'transfer' AND h.kaynak_konum_id = $2 AND h.hedef_konum_id = $2 AND h.hedef_parti_id IS NULL
          AND $4::int IS NOT NULL AND h.kaynak_statu_id = $4::int AND h.hedef_statu_id = $4::int AND ($5::int IS NULL OR h.parti_id = $5::int) AND ($6::int[] IS NULL OR h.parti_id = ANY($6::int[]))),
     a AS (
       SELECT COALESCE(h.hedef_parti_id, h.parti_id) AS parti_id, h.id, h.id::numeric AS sira, h.uretim_emri_id, h.miktar, h.tur, h.geri_alinan_id,
              CASE WHEN h.kaynak_konum_id = $2 AND h.hedef_parti_id IS NULL THEN concat(h.kaynak_statu_id, ':', COALESCE(h.kaynak_kalite_durumu, 'serbest')) END AS karsi
         FROM h WHERE h.hedef_konum_id = $2 AND h.hedef_statu_id IS NOT DISTINCT FROM $4::int AND COALESCE(h.hedef_kalite_durumu, 'serbest') = $7::text
       UNION ALL
       SELECT h.parti_id, h.id, COALESCE(y.sira, h.id), h.uretim_emri_id, -h.miktar, h.tur, h.geri_alinan_id,
              CASE WHEN h.hedef_konum_id = $2 AND h.hedef_parti_id IS NULL THEN concat(h.hedef_statu_id, ':', COALESCE(h.hedef_kalite_durumu, 'serbest')) END
         FROM h LEFT JOIN y ON y.hareket_id = h.id WHERE h.kaynak_konum_id = $2 AND h.kaynak_statu_id IS NOT DISTINCT FROM $4::int AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = $7::text
       UNION ALL
       SELECT t.parti_id, NULL, COALESCE((SELECT o.id FROM stok_hareketi o WHERE o.zaman <= t.gonderim ORDER BY o.zaman DESC, o.id DESC LIMIT 1), 0) + 0.5, t.uretim_emri_id, -t.miktar, 'transfer', NULL, NULL
         FROM stok_teslim t WHERE t.durum = 'yolda' AND t.uretim_emri_id = ANY($1::int[]) AND t.kaynak_konum_id = $2 AND t.malzeme_id = $3 AND t.statu_id IS NOT DISTINCT FROM $4::int
          AND t.parti_id IS NOT NULL AND ($5::int IS NULL OR t.parti_id = $5::int) AND t.kalite_durumu = $7::text
       UNION ALL
       SELECT d.parti, NULL, d.id, d.emir, d.m, 'transfer', NULL, NULL FROM ${ARTAN_DEVRI_AKISI_SQL} d
        WHERE d.emir = ANY($1::int[]) AND d.konum = $2 AND d.malzeme = $3 AND d.statu = $4::int AND d.kalite = $7::text AND d.parti IS NOT NULL AND ($5::int IS NULL OR d.parti = $5::int))
     SELECT a.parti_id AS "partiId", a.id::text AS id, a.uretim_emri_id AS "uretimEmriId", a.miktar::text AS miktar, a.tur = 'geri_alma' AS "geriAlma", a.geri_alinan_id::text AS "geriAlinan", a.karsi
       FROM a WHERE ($5::int IS NULL OR a.parti_id = $5::int) AND ($6::int[] IS NULL OR a.parti_id = ANY($6::int[])) ORDER BY CASE WHEN $6::int[] IS NULL THEN a.parti_id END, a.sira, a.id, a.miktar DESC`, [[...a.emirler], a.konumId, a.malzemeId, a.statuId, a.partiId ?? null, a.grup === undefined ? null : [...a.grup], a.kalite ?? 'serbest']);
// Partinin alış lotundan doğmuş bütün lotlar, alış lotuyla birlikte; emirId numaralı lotun işidir.
export const ayniAlistanLotlar = (db: Db, malzemeId: number, partiId: number): Promise<{ partiId: number; emirId: number | null }[]> =>
  db.sorgu(
    `WITH alis AS (SELECT COALESCE((SELECT r.parti_id FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id AND r.lot_no IS NOT NULL WHERE p.id = $2), $2)::int AS id)
     SELECT a.id AS "partiId", NULL::int AS "emirId" FROM alis a
     UNION SELECT $2::int, r.uretim_emri_id FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id AND r.lot_no IS NOT NULL WHERE p.id = $2
     UNION SELECT p.id::int, r.uretim_emri_id FROM alis a JOIN stok_refakat_partisi r ON r.parti_id = a.id AND r.lot_no IS NOT NULL JOIN stok_parti p ON p.refakat_partisi_id = r.id AND p.malzeme_id = $1
     ORDER BY 1`, [malzemeId, partiId]);
// Tek lot satırında (her hâl ve kalitede) hareketi ya da yola çıkan parçası olan emirler.
export const lotSatirininEmirleri = async (db: Db, a: { konumId: number; malzemeId: number; partiler: readonly number[] }): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT h.uretim_emri_id AS id FROM stok_hareketi h WHERE (h.parti_id = ANY($3::int[]) OR h.hedef_parti_id = ANY($3::int[])) AND h.malzeme_id = $2 AND h.uretim_emri_id IS NOT NULL AND (h.kaynak_konum_id = $1 OR h.hedef_konum_id = $1)
     UNION SELECT d.emir FROM ${ARTAN_DEVRI_AKISI_SQL} d WHERE d.konum = $1 AND d.malzeme = $2 AND d.parti = ANY($3::int[]) ORDER BY id`, [a.konumId, a.malzemeId, [...a.partiler]])).map((x) => x.id);
// Bu işlemde ölçüm ayırmasından önceki adıma dönen parça (ek), satır satır.
export const simdiDonenAyrilan = (db: Db, uretimEmriId: number, ek: string): Promise<{ malzemeId: number; statuId: number | null; konumId: number; partiId: number | null; miktar: string }[]> =>
  db.sorgu(
    `SELECT h.malzeme_id::int AS "malzemeId", h.hedef_statu_id::int AS "statuId", h.hedef_konum_id::int AS "konumId", h.parti_id::int AS "partiId", sum(h.miktar)::text AS miktar FROM stok_hareketi h
      WHERE h.uretim_emri_id = $1 AND h.tur = 'transfer' AND h.zaman = now() AND right(h.aciklama, length($2)) = $2 GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`, [uretimEmriId, ek]);
// Hatalı kaydının adıyla bekletilen, bırakılmamış parça.
export const kayitlaBekleyenler = (db: Db, a: { uretimEmriId: number; malzemeId: number; statuId: number | null; bekler: string; birakildi: string }): Promise<{ konumId: number; partiId: number | null; miktar: string }[]> =>
  db.sorgu(
    `SELECT h.hedef_konum_id::int AS "konumId", h.parti_id::int AS "partiId", sum(CASE WHEN starts_with(h.aciklama, $4) THEN h.miktar ELSE -h.miktar END)::text AS miktar FROM stok_hareketi h
      WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.hedef_statu_id IS NOT DISTINCT FROM $3::int AND h.tur = 'transfer' AND (starts_with(h.aciklama, $4) OR starts_with(h.aciklama, $5))
      GROUP BY 1, 2 HAVING sum(CASE WHEN starts_with(h.aciklama, $4) THEN h.miktar ELSE -h.miktar END) > 0 ORDER BY 2, 1`, [a.uretimEmriId, a.malzemeId, a.statuId, a.bekler, a.birakildi]);
// Lotun numarası değişince parçası yeni partiye geçer: partinin bu yer ve kalitede bugün duran karşılıkları.
export const partininBugunkuleri = async (db: Db, a: { malzemeId: number; statuId: number | null; konumId: number; partiId: number | null; kalite: KaliteDurumu }): Promise<{ partiId: number | null; miktar: string }[]> => {
  const duran = await db.sorgu<{ partiId: number | null; miktar: string }>(
    `SELECT parti_id::int AS "partiId", miktar::text AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT DISTINCT FROM $2::int AND konum_id = $3 AND kalite_durumu = $4 AND miktar > 0 ORDER BY parti_id`,
    [a.malzemeId, a.statuId, a.konumId, a.kalite]);
  const sonuc: { partiId: number | null; miktar: string }[] = [];
  for (const b of duran) if (b.partiId === a.partiId || (b.partiId !== null && a.partiId !== null && (await eskiPartileriyle(db, b.partiId)).includes(a.partiId))) sonuc.push(b);
  return sonuc;
};
// Sayım düşünce geri çevrilecek parçanın eski kalitesi (1214 O-1): emrin bu istasyonda kaynak statüden adım statüsüne o kaliteyle çevirdiği ve o
// kaliteden geri çevirdiği hareketler, eskiden yeniye. kalite: parçanın kaynak statüdeki kalitesi.
export async function emrinStatuCevirmeleri(
  db: Db, a: { uretimEmriId: number; malzemeId: number; konumId: number; partiId: number | null; kaynakStatuId: number | null; hedefStatuId: number | null; hedefKalite: KaliteDurumu },
): Promise<{ ileri: boolean; miktar: string; kalite: KaliteDurumu }[]> {
  return db.sorgu(
    `SELECT * FROM (
       SELECT h.id, true AS ileri, h.miktar::text AS miktar, COALESCE(h.kaynak_kalite_durumu, 'serbest') AS kalite FROM stok_hareketi h
        WHERE h.tur = 'transfer' AND h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.hedef_konum_id = $3 AND CASE WHEN $4::int[] IS NULL THEN h.parti_id IS NULL ELSE h.parti_id = ANY($4::int[]) END
          AND h.kaynak_statu_id IS NOT DISTINCT FROM $5::int AND h.hedef_statu_id IS NOT DISTINCT FROM $6::int AND COALESCE(h.hedef_kalite_durumu, 'serbest') = $7
       UNION ALL
       SELECT h.id, false, h.miktar::text, COALESCE(h.hedef_kalite_durumu, 'serbest') FROM stok_hareketi h
        WHERE h.tur = 'transfer' AND h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.hedef_konum_id = $3 AND CASE WHEN $4::int[] IS NULL THEN h.parti_id IS NULL ELSE h.parti_id = ANY($4::int[]) END
          AND h.kaynak_konum_id = $3 AND h.kaynak_statu_id IS NOT DISTINCT FROM $6::int AND h.hedef_statu_id IS NOT DISTINCT FROM $5::int AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = $7) x
      ORDER BY x.id`, [a.uretimEmriId, a.malzemeId, a.konumId, a.partiId === null ? null : await eskiPartileriyle(db, a.partiId), a.kaynakStatuId, a.hedefStatuId, a.hedefKalite]);
}
// 4883: konumda bu hâldeki parçadan her emrin payı: emrin buraya getirdiği (çevirme, taşıma, geri alma) eksi buradan çıkardığı ve yola verdiği.
// Aynı lot birden çok emrin olabilir; bakiye payı söylemez. partiler: emrin burada hâlâ payı olan partiler (bütünü çıkmış parti emrin değildir:
// satırda duran başkasınındır). Emirsiz hareket kimsenin payı değildir.
export const statudekiEmirPaylari = (db: Db, a: { malzemeId: number; konumId: number; statuId: number | null }): Promise<{ uretimEmriId: number; miktar: string; partiler: (number | null)[] }[]> =>
  db.sorgu(
    `SELECT n.emir AS "uretimEmriId", sum(n.net)::text AS miktar, COALESCE(array_agg(n.parti::float8) FILTER (WHERE n.net > 0), '{}') AS partiler
       FROM (SELECT x.emir, x.parti, sum(x.miktar) AS net FROM (
             SELECT h.uretim_emri_id AS emir, COALESCE(h.hedef_parti_id, h.parti_id) AS parti, h.miktar FROM stok_hareketi h
              WHERE h.malzeme_id = $1 AND h.hedef_konum_id = $2 AND h.hedef_statu_id IS NOT DISTINCT FROM $3::int AND h.uretim_emri_id IS NOT NULL
             UNION ALL
             SELECT h.uretim_emri_id, h.parti_id, -h.miktar FROM stok_hareketi h
              WHERE h.malzeme_id = $1 AND h.kaynak_konum_id = $2 AND h.kaynak_statu_id IS NOT DISTINCT FROM $3::int AND h.uretim_emri_id IS NOT NULL
             UNION ALL
             SELECT t.uretim_emri_id, t.parti_id, -t.miktar FROM stok_teslim t
              WHERE t.durum = 'yolda' AND t.malzeme_id = $1 AND t.kaynak_konum_id = $2 AND t.statu_id IS NOT DISTINCT FROM $3::int AND t.uretim_emri_id IS NOT NULL
             UNION ALL
             SELECT d.emir, d.parti, d.m FROM ${ARTAN_DEVRI_AKISI_SQL} d WHERE d.malzeme = $1 AND d.konum = $2 AND d.statu = $3::int) x
              GROUP BY x.emir, x.parti) n
      GROUP BY n.emir`, [a.malzemeId, a.konumId, a.statuId]);
// 4989: konumdaki adım hâlinde, verilen partilerin (ve lotsuzun) hareketleri yazılış sırasıyla; emri yazılmamış olan da gelir. Geri alınan hareket ile
// geri alması birlikte çıkarılır; yoldaki teslim sondadır: önce emirliler. Numaralı lot tek emrindir; numarası değişince eskisine bakmak gerekmez.
export const konumdakiPartiHareketleri = (
  db: Db, a: { malzemeId: number; konumId: number; statuId: number | null; partiler: readonly number[] },
): Promise<{ partiId: number | null; kaliteDurumu: KaliteDurumu; uretimEmriId: number | null; miktar: string }[]> => db.sorgu(
  `SELECT a.parti AS "partiId", a.kalite AS "kaliteDurumu", a.emir AS "uretimEmriId", a.m::text AS miktar FROM (
     SELECT h.id, y.parti, COALESCE(y.kalite, 'serbest') AS kalite, h.uretim_emri_id AS emir, y.m
       FROM stok_hareketi h CROSS JOIN LATERAL (VALUES (h.kaynak_konum_id, h.parti_id, h.kaynak_statu_id, h.kaynak_kalite_durumu, -h.miktar),
            (h.hedef_konum_id, COALESCE(h.hedef_parti_id, h.parti_id), h.hedef_statu_id, h.hedef_kalite_durumu, h.miktar)) AS y(konum, parti, statu, kalite, m)
      WHERE h.malzeme_id = $1 AND (h.kaynak_konum_id = $2 OR h.hedef_konum_id = $2) AND y.konum = $2 AND y.statu IS NOT DISTINCT FROM $3::int
        AND h.geri_alinan_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
     UNION ALL
     SELECT NULL, t.parti_id, t.kalite_durumu, t.uretim_emri_id, -t.miktar FROM stok_teslim t
      WHERE t.durum = 'yolda' AND t.malzeme_id = $1 AND t.kaynak_konum_id = $2 AND t.statu_id IS NOT DISTINCT FROM $3::int
     UNION ALL
     SELECT d.id, d.parti, d.kalite, d.emir, d.m FROM ${ARTAN_DEVRI_AKISI_SQL} d WHERE d.malzeme = $1 AND d.konum = $2 AND d.statu = $3::int) a
    WHERE a.parti IS NULL OR a.parti = ANY($4::int[]) ORDER BY a.id NULLS LAST, a.emir NULLS LAST, a.m`, [a.malzemeId, a.konumId, a.statuId, [...a.partiler]]);
// 4883: emrin adım hâline çevirdiği net miktar, istasyon başına. Parça çevrildikten sonra durduğu yere yazılır: önceki istasyondan doğrudan
// alınan parça aynı harekette yer de değiştirir.
export const emrinNetCevirmeleri = (
  db: Db, a: { uretimEmriId: number; malzemeId: number; kaynakStatuId: number | null; hedefStatuId: number | null },
): Promise<{ konumId: number; miktar: string }[]> => db.sorgu(
  `SELECT c.konum AS "konumId", sum(c.miktar)::text AS miktar FROM (
     SELECT h.hedef_konum_id AS konum, h.miktar FROM stok_hareketi h
      WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.kaynak_konum_id IS NOT NULL AND h.hedef_konum_id IS NOT NULL
        AND h.kaynak_statu_id IS NOT DISTINCT FROM $3::int AND h.hedef_statu_id IS NOT DISTINCT FROM $4::int
     UNION ALL
     SELECT h.kaynak_konum_id, -h.miktar FROM stok_hareketi h
      WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.kaynak_konum_id IS NOT NULL AND h.hedef_konum_id IS NOT NULL
        AND h.kaynak_statu_id IS NOT DISTINCT FROM $4::int AND h.hedef_statu_id IS NOT DISTINCT FROM $3::int) c
    GROUP BY c.konum`, [a.uretimEmriId, a.malzemeId, a.kaynakStatuId, a.hedefStatuId]);
// Sayım düşünce geri alınabilecek çıkış; onayliEksi: istasyonda yetmeyen girdinin onaylı eksi çıkışı (4492: açık eksi önce kapanır).
export interface GeriAlinacakCikis { id: number; isEmriId?: number | null; miktar: string; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; onayliEksi: boolean; aciklama?: string | null }
// 4492: emrin bu istasyonda kaynak statüden adım statüsüne onaylı eksiyle çevirdiği partisiz miktar, sonradan aynı yerde partisiz geri çevrilen
// düşülmüş (en az 0; eksiden önceki geri çevirme onu kapatmaz). Partisiz gerçek stokun geri çevirmesi de düşülür: pay eksik çıkabilir, fazla
// çıkmaz. konumId null: bütün istasyonlar.
export const emrinEksiCevirmesi = async (
  db: Db, a: { uretimEmriId: number; malzemeId: number; konumId: number | null; kaynakStatuId: number | null; hedefStatuId: number | null },
): Promise<string> => (await db.tek<{ m: string }>(
  `WITH h AS (
     SELECT h.id, CASE WHEN h.kaynak_statu_id IS NOT DISTINCT FROM $5::int THEN -h.miktar WHEN h.onayli_eksi THEN h.miktar ELSE 0 END AS fark
       FROM stok_hareketi h
      WHERE h.tur = 'transfer' AND h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.kaynak_konum_id = h.hedef_konum_id AND ($3::int IS NULL OR h.kaynak_konum_id = $3::int) AND h.parti_id IS NULL
        AND ((h.kaynak_statu_id IS NOT DISTINCT FROM $4::int AND h.hedef_statu_id IS NOT DISTINCT FROM $5::int) OR (h.kaynak_statu_id IS NOT DISTINCT FROM $5::int AND h.hedef_statu_id IS NOT DISTINCT FROM $4::int))),
     t AS (SELECT sum(fark) OVER (ORDER BY id) AS toplam, id FROM h)
   SELECT COALESCE((SELECT toplam FROM t ORDER BY id DESC LIMIT 1) - LEAST((SELECT min(toplam) FROM t), 0), 0)::text AS m`,
  [a.uretimEmriId, a.malzemeId, a.konumId, a.kaynakStatuId, a.hedefStatuId]))!.m;
// 4748: emrin bir statüden lotsuz eksiye düşüp kapanmamış payları, eskiden yeniye. cikis: geri alınmamış eksi sarf ya da hurda çıkışı (hareket
// başına); null: eksiden statü çevirme (istasyon başına net, geri çevrilen düşülmüş). Lot bekleyen karta bağlı düşüm kartın işidir, gelmez.
// teslimdenOnce: eksi, verilen teslim gönderilmeden yazıldı; teslim yoksa (null) karşılık yerinde duran parçadır, hepsi öyledir.
export interface AcikEksi {
  uretimEmriId: number; konumId: number; miktar: string; teslimdenOnce: boolean; aciklama: string | null;
  cikis: { hareketId: number; neden: 'uretime_sarf' | 'fire'; isEmriId: number | null; aciklama: string | null } | null;
}
export const emirlerinAcikEksileri = async (db: Db, a: { emirler: readonly number[]; malzemeId: number; statuId: number | null; teslimId: number | null }): Promise<AcikEksi[]> =>
  (await db.sorgu<{ uretimEmriId: number; hareketId: number | null; neden: 'uretime_sarf' | 'fire'; isEmriId: number | null; aciklama: string | null; konumId: number; miktar: string; teslimdenOnce: boolean }>(
    `WITH h AS (SELECT * FROM stok_hareketi WHERE uretim_emri_id = ANY($1::int[]) AND malzeme_id = $2 AND parti_id IS NULL),
       e AS (
         SELECT h.uretim_emri_id AS emir, h.id, h.id AS "hareketId", h.cikis_nedeni AS neden, h.is_emri_id AS "isEmriId", h.aciklama, h.kaynak_konum_id AS "konumId", h.miktar, h.zaman FROM h
          WHERE h.tur = 'cikis' AND h.onayli_eksi AND h.cikis_nedeni IN ('uretime_sarf', 'fire') AND h.kaynak_statu_id IS NOT DISTINCT FROM $3::int
            AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = 'serbest' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
            AND NOT EXISTS (SELECT 1 FROM stok_refakat_istisna_dusumu i WHERE i.hareket_id = h.id)
         UNION ALL
         SELECT c.emir, c.id, NULL, NULL, NULL, (SELECT s.aciklama FROM h s WHERE s.id = c.id), c.konum, c.ileri - COALESCE((
                  SELECT sum(g.miktar) FROM h g WHERE g.uretim_emri_id = c.emir AND g.tur = 'transfer' AND g.hedef_konum_id = c.konum AND g.hedef_statu_id IS NOT DISTINCT FROM $3::int
                     AND g.kaynak_statu_id IS DISTINCT FROM g.hedef_statu_id), 0), c.zaman
           FROM (SELECT h.uretim_emri_id AS emir, max(h.id) AS id, h.kaynak_konum_id AS konum, sum(h.miktar) AS ileri, max(h.zaman) AS zaman FROM h
                  WHERE h.tur = 'transfer' AND h.onayli_eksi AND h.kaynak_statu_id IS NOT DISTINCT FROM $3::int AND h.hedef_statu_id IS DISTINCT FROM h.kaynak_statu_id
                  GROUP BY h.uretim_emri_id, h.kaynak_konum_id) c)
     SELECT emir AS "uretimEmriId", "hareketId", neden, "isEmriId", aciklama, "konumId", e.miktar::text AS miktar, COALESCE(e.zaman < (SELECT t.gonderim FROM stok_teslim t WHERE t.id = $4), true) AS "teslimdenOnce"
       FROM e WHERE e.miktar > 0 ORDER BY e.id`, [[...a.emirler], a.malzemeId, a.statuId, a.teslimId]))
    .map(({ hareketId, neden, isEmriId, ...x }) => ({ ...x, cikis: hareketId === null ? null : { hareketId, neden, isEmriId, aciklama: x.aciklama } }));
// 4940: lotsuz satır emir emir okunur: öteki emirlerin hareketlerinden orada kalan net (oteki) ve kapanmamış eksileri (eksi), yoldaki düşülmeden:
// yola çıkan parça alınana kadar satırdadır. Bakiye toplamı gösterir: birinin eksisi ötekinin parçasını, birinin parçası ötekinin eksisini gizler.
const LOTSUZ_NETLER = (konum: string, statu: string, kalite: string, aile: string): string => `(
       SELECT COALESCE(sum(n.net) FILTER (WHERE NOT n.aileden), 0) AS oteki, COALESCE(-sum(LEAST(n.net, 0)) FILTER (WHERE NOT n.aileden), 0) AS eksi, COALESCE(sum(n.net) FILTER (WHERE n.aileden), 0) AS kendi FROM (
         SELECT a.emir = ANY(${aile}) AS aileden, sum(a.m) AS net FROM (${EMIRLI_AKIS_SQL}) a
          WHERE a.id IS NOT NULL AND a.parti IS NULL AND a.konum = ${konum} AND a.statu IS NOT DISTINCT FROM ${statu} AND a.kalite = ${kalite} GROUP BY a.emir) n)`;
// kendi: ailenin aynı satırdaki neti. Bakiye aynı sorguda okunur: kilitlenecek satır yokken de dört sayı aynı andadır.
export const lotsuzSatirNetleri = async (
  db: Db, a: { malzemeId: number; konumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; aile: readonly number[] },
): Promise<{ bakiye: string; kendi: string; oteki: string; eksi: string }> => (await db.tek<{ bakiye: string; kendi: string; oteki: string; eksi: string }>(
  `SELECT COALESCE((SELECT b.miktar FROM stok_bakiye b WHERE b.malzeme_id = ANY($1::int[]) AND b.konum_id = $2::int AND b.statu_id IS NOT DISTINCT FROM $3::int AND b.parti_id IS NULL AND b.kalite_durumu = $4), 0)::text AS bakiye,
          o.kendi::text AS kendi, o.oteki::text AS oteki, o.eksi::text AS eksi
     FROM ${LOTSUZ_NETLER('$2::int', '$3::int', '$4', '$5::int[]')} o`, [[a.malzemeId], a.konumId, a.statuId, a.kaliteDurumu, [...a.aile]]))!;
// 4748 D1b: emirlerin bir malzemeyi lotsuz eksiye düşürdüğü ve ailesinin orada hâlâ açık eksisi olan (kurallar: lotsuzSatirAcigi) istasyon ve ara
// alanlar, statüsüyle. Kapanmış eski eksiler gelmez: aday kilitlenir.
export const emirlerinEksiYerleri = (
  db: Db, emirler: readonly number[], malzemeId: number, aile: readonly number[],
): Promise<{ uretimEmriId: number; konumId: number; statuId: number | null }[]> =>
  db.sorgu(
    `WITH y AS (SELECT DISTINCT h.uretim_emri_id AS emir, h.kaynak_konum_id AS konum, h.kaynak_statu_id AS statu
                  FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id AND k.tur IN ('istasyon', 'ara_alan')
                 WHERE h.uretim_emri_id = ANY($2::int[]) AND h.malzeme_id = ANY($1::int[]) AND h.parti_id IS NULL AND h.onayli_eksi)
     SELECT y.emir AS "uretimEmriId", y.konum AS "konumId", y.statu AS "statuId"
       FROM y LEFT JOIN stok_bakiye b ON b.malzeme_id = ANY($1::int[]) AND b.konum_id = y.konum AND b.statu_id IS NOT DISTINCT FROM y.statu AND b.parti_id IS NULL AND b.kalite_durumu = 'serbest'
       CROSS JOIN LATERAL ${LOTSUZ_NETLER('y.konum', 'y.statu', "'serbest'", '$3::int[]')} o
      WHERE o.kendi < 0 AND COALESCE(b.miktar, 0) < GREATEST(o.oteki, 0) ORDER BY 1, 2, 3`, [[malzemeId], [...emirler], [...aile]]);
// Partilerin istasyonda duran kullanılabilir parçasının yanında, aynı malzeme ve hâlde lotsuz eksisi olan emirler.
export const partilerinYanindakiEksiler = (db: Db, partiIdler: readonly number[]): Promise<{ uretimEmriId: number; malzemeId: number }[]> =>
  db.sorgu(
    `SELECT DISTINCT h.uretim_emri_id AS "uretimEmriId", b.malzeme_id AS "malzemeId"
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id AND k.tur IN ('istasyon', 'ara_alan')
       JOIN stok_hareketi h ON h.malzeme_id = b.malzeme_id AND h.kaynak_konum_id = b.konum_id AND h.kaynak_statu_id IS NOT DISTINCT FROM b.statu_id AND h.parti_id IS NULL AND h.onayli_eksi
      WHERE b.parti_id = ANY($1::bigint[]) AND b.kalite_durumu <> 'karar_bekliyor' AND b.miktar > 0 AND h.uretim_emri_id IS NOT NULL ORDER BY 1, 2`, [[...partiIdler]]);
// 4940: emirlerin lotsuz eksiye düşürdüğü malzemeler.
export const emirlerinEksiMalzemeleri = async (db: Db, emirler: readonly number[]): Promise<number[]> => (await db.sorgu<{ m: number }>(
  `SELECT DISTINCT malzeme_id AS m FROM stok_hareketi WHERE uretim_emri_id = ANY($1::int[]) AND parti_id IS NULL AND onayli_eksi ORDER BY 1`, [[...emirler]])).map((x) => x.m);
// İşlemin bundan sonraki kilit beklemesi verilen süreyi aşmaz; null oturumun kendi sınırına döner.
export const kilitBeklemesiniSinirla = (db: Db, ms: number | null): Promise<unknown> =>
  db.sorgu(ms === null ? 'SET LOCAL lock_timeout TO DEFAULT' : `SET LOCAL lock_timeout = ${String(ms)}`);
// Birimlerin (emir ile ona katılmış kollar; 4862) verilen statü dışında duran lotsuz statülü parçası, yer başına; emrinki: birimin oraya net
// bıraktığı, oradan yola çıkardığı düşülmüş (yoldaki pay düşülmezse satırdaki başka emrin parçası birimin sanılır). Kolun parçasını katıldığı emir
// taşır ve kullanır: tek başına kolun neti, kullanılmış parçayı durur gösterir. İlk birim eksinin sahibinindir, ötekiler onun parçasını alan
// kollardır (4917): kolun oradan kendi adıyla götürdüğü parça sahibin netinden düşer. Birimin sırası, sonra verilen konum önce.
export interface LotsuzUrun { birimId: number; konumId: number; konumTuru: string; statuId: number; kaliteDurumu: KaliteDurumu; emrinki: string }
export const birimlerinLotsuzUrunleri = (
  db: Db, a: { birimler: readonly { id: number; uyeler: readonly number[] }[]; malzemeId: number; haricStatuId: number | null; onceKonumId: number; aile: readonly number[] },
): Promise<LotsuzUrun[]> => {
  const uyeler = a.birimler.flatMap((b, sira) => b.uyeler.map((emir) => ({ emir, birim: b.id, sira })));
  return db.sorgu(
    `WITH u AS (SELECT * FROM unnest($4::int[], $2::int[], $3::int[]) AS x(emir, birim, sira)),
       akis AS (
         SELECT u.birim, u.sira, h.hedef_konum_id AS konum, h.hedef_statu_id AS statu, COALESCE(h.hedef_kalite_durumu, 'serbest') AS kalite, h.miktar AS m
           FROM u JOIN stok_hareketi h ON h.uretim_emri_id = u.emir WHERE h.malzeme_id = ANY($1::int[]) AND h.parti_id IS NULL AND h.hedef_statu_id IS NOT NULL
         UNION ALL
         SELECT u.birim, u.sira, h.kaynak_konum_id, h.kaynak_statu_id, COALESCE(h.kaynak_kalite_durumu, 'serbest'), -h.miktar
           FROM u JOIN stok_hareketi h ON h.uretim_emri_id = u.emir WHERE h.malzeme_id = ANY($1::int[]) AND h.parti_id IS NULL AND h.kaynak_statu_id IS NOT NULL
         UNION ALL
         SELECT u.birim, u.sira, t.kaynak_konum_id, t.statu_id, t.kalite_durumu, -t.miktar
           FROM u JOIN stok_teslim t ON t.uretim_emri_id = u.emir WHERE t.durum = 'yolda' AND t.malzeme_id = ANY($1::int[]) AND t.parti_id IS NULL AND t.statu_id IS NOT NULL
         UNION ALL
         SELECT u.birim, u.sira, d.konum, d.statu, d.kalite, d.m
           FROM u JOIN ${ARTAN_DEVRI_AKISI_SQL} d ON d.emir = u.emir WHERE d.malzeme = ANY($1::int[]) AND d.parti IS NULL),
       n AS (SELECT birim, sira, konum, statu, kalite, sum(m) AS net FROM akis WHERE konum IS NOT NULL GROUP BY 1, 2, 3, 4, 5),
       d AS (SELECT n.*, n.net + CASE WHEN n.sira = 0 THEN COALESCE((SELECT sum(LEAST(x.net, 0)) FROM n x WHERE x.sira > 0 AND x.konum = n.konum AND x.statu = n.statu AND x.kalite = n.kalite), 0) ELSE 0 END AS duran FROM n)
     SELECT d.birim AS "birimId", d.konum AS "konumId", k.tur AS "konumTuru", d.statu AS "statuId", d.kalite AS "kaliteDurumu", d.duran::text AS emrinki
       FROM d JOIN stok_konum k ON k.id = d.konum
       LEFT JOIN stok_bakiye b ON b.malzeme_id = ANY($1::int[]) AND b.parti_id IS NULL AND b.konum_id = d.konum AND b.statu_id = d.statu AND b.kalite_durumu = d.kalite
       CROSS JOIN LATERAL ${LOTSUZ_NETLER('d.konum', 'd.statu', 'd.kalite', '$7::int[]')} o
      WHERE d.statu IS DISTINCT FROM $5::int AND COALESCE(b.miktar, 0) + o.eksi > 0 AND d.duran > 0 AND k.tur NOT IN ('fason', 'yolda', ${TAKIM_YERI_SQL})
      ORDER BY d.sira, (d.konum = $6) DESC, b.id NULLS LAST, d.konum, d.statu, d.kalite`,
    [[a.malzemeId], uyeler.map((x) => x.birim), uyeler.map((x) => x.sira), uyeler.map((x) => x.emir), a.haricStatuId, a.onceKonumId, [...a.aile]]);
};
// 4917: emirlerin lotsuz parçasından kendi eliyle doğanı: verilen statüden kendi çevirdiği (o parça başkasından gelmemiştir) ile öteki
// statülerde açık duran kendi eksisi (o parça kendi teslimini bekler; lotsuz teslimle karşılanmışsa beklemez).
export const lotsuzKendiPaylari = (db: Db, a: { emirler: readonly number[]; malzemeId: number; statuId: number | null }): Promise<{ uretimEmriId: number; miktar: string }[]> => db.sorgu(
  `WITH h AS (SELECT * FROM stok_hareketi WHERE uretim_emri_id = ANY($1::int[]) AND malzeme_id = $2 AND parti_id IS NULL),
     c AS (SELECT uretim_emri_id AS emir, kaynak_konum_id AS konum, kaynak_statu_id AS statu, sum(miktar) AS m FROM h
            WHERE tur = 'transfer' AND hedef_statu_id IS DISTINCT FROM kaynak_statu_id AND (onayli_eksi OR kaynak_statu_id IS NOT DISTINCT FROM $3::int) GROUP BY 1, 2, 3),
     p AS (SELECT c.emir, c.konum, c.statu, c.m - COALESCE((SELECT sum(g.miktar) FROM h g WHERE g.uretim_emri_id = c.emir AND g.tur = 'transfer' AND g.hedef_konum_id = c.konum
                       AND g.hedef_statu_id IS NOT DISTINCT FROM c.statu AND g.kaynak_statu_id IS DISTINCT FROM g.hedef_statu_id), 0) AS m FROM c
           UNION ALL
           SELECT h.uretim_emri_id, h.kaynak_konum_id, h.kaynak_statu_id, h.miktar FROM h WHERE h.tur = 'cikis' AND h.onayli_eksi AND h.cikis_nedeni IN ('uretime_sarf', 'fire')
             AND h.kaynak_statu_id IS DISTINCT FROM $3::int AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)),
     y AS (SELECT emir, konum, statu, sum(m) AS m FROM p WHERE m > 0 GROUP BY 1, 2, 3),
     s AS (SELECT y.emir, CASE WHEN y.statu IS NOT DISTINCT FROM $3::int THEN y.m ELSE LEAST(y.m, (
                    SELECT COALESCE(sum(CASE WHEN h.kaynak_konum_id = y.konum AND h.kaynak_statu_id IS NOT DISTINCT FROM y.statu THEN h.miktar ELSE 0 END
                                      - CASE WHEN h.hedef_konum_id = y.konum AND h.hedef_statu_id IS NOT DISTINCT FROM y.statu THEN h.miktar ELSE 0 END), 0) FROM h WHERE h.uretim_emri_id = y.emir)) END AS m FROM y)
   SELECT emir AS "uretimEmriId", sum(m)::text AS miktar FROM s WHERE m > 0 GROUP BY emir ORDER BY emir`, [[...a.emirler], a.malzemeId, a.statuId]);
// 4748 D1b: birimin lotsuz ürününün geri alınmamış üretime sarfı ve hurdası, en yenisi önce: verilen statüden birimin lotsuz çevirmeleriyle
// (geri çevrilen düşülmüş) ulaşılan statüler; önceki adımın çıkışı girmez. Elle yazılan (iş emirsiz), devreye alma sarfı ve lot bekleyen
// kartın düşümü sayımın değildir. firmadan: fasonda hurdaya düşen parça hâlini değiştirmeden çıkar (5619).
export interface LotsuzCikis {
  uretimEmriId: number; hareketId: number; konumId: number; statuId: number; kaliteDurumu: KaliteDurumu; miktar: string; onayliEksi: boolean; neden: 'uretime_sarf' | 'fire'; isEmriId: number | null; aciklama: string | null;
}
export const birimLotsuzCikislari = (db: Db, a: { birim: readonly number[]; malzemeId: number; statuId: number | null; firmadan: boolean }): Promise<LotsuzCikis[]> =>
  db.sorgu(
    `WITH RECURSIVE h AS (SELECT * FROM stok_hareketi WHERE uretim_emri_id = ANY($1::int[]) AND malzeme_id = $2 AND parti_id IS NULL),
       y AS (SELECT kaynak_statu_id AS k, hedef_statu_id AS v, sum(miktar) AS m FROM h
              WHERE tur = 'transfer' AND kaynak_statu_id IS DISTINCT FROM hedef_statu_id GROUP BY 1, 2),
       n AS (SELECT y.k, y.v FROM y LEFT JOIN y t ON t.k IS NOT DISTINCT FROM y.v AND t.v IS NOT DISTINCT FROM y.k WHERE y.m > COALESCE(t.m, 0)),
       ileri(statu) AS (SELECT n.v FROM n WHERE n.k IS NOT DISTINCT FROM $3::int UNION SELECT n.v FROM ileri i JOIN n ON n.k IS NOT DISTINCT FROM i.statu)
     SELECT h.uretim_emri_id AS "uretimEmriId", h.id AS "hareketId", h.kaynak_konum_id AS "konumId", h.kaynak_statu_id AS "statuId", COALESCE(h.kaynak_kalite_durumu, 'serbest') AS "kaliteDurumu", h.miktar::text AS miktar,
            h.onayli_eksi AS "onayliEksi", h.cikis_nedeni AS neden, h.is_emri_id AS "isEmriId", h.aciklama
       FROM h WHERE h.tur = 'cikis' AND h.cikis_nedeni IN ('uretime_sarf', 'fire')
        AND ((h.is_emri_id IS NOT NULL AND h.kaynak_statu_id IN (SELECT statu FROM ileri WHERE statu IS DISTINCT FROM $3::int))
          OR ($4 AND h.cikis_nedeni = 'fire' AND h.kaynak_statu_id = $3::int AND EXISTS (SELECT 1 FROM stok_konum f WHERE f.id = h.kaynak_konum_id AND f.firma_yeri)))
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AND NOT EXISTS (SELECT 1 FROM stok_refakat_istisna_dusumu i WHERE i.hareket_id = h.id)
        AND NOT ${devreyeFisiSql('h')}
      ORDER BY h.id DESC`, [[...a.birim], a.malzemeId, a.statuId, a.firmadan]);
// Emre yazılmış, geri alınmamış üretime sarflar (en yenisi önce): sayım düşünce sarf bunlardan geri alınır.
// Elle sarf (iş emirsiz) ve devreye almanın sarfı (4760) sayımla geri alınmaz (denetim #1): sayım onu düşmemiştir.
export const geriAlinmamisSarflar = (db: Db, uretimEmriId: number, malzemeId: number): Promise<GeriAlinacakCikis[]> =>
  db.sorgu(
    `SELECT h.id, h.is_emri_id AS "isEmriId", h.miktar::text AS miktar, h.kaynak_konum_id AS "konumId", h.parti_id AS "partiId", h.kaynak_statu_id AS "statuId",
            COALESCE(h.kaynak_kalite_durumu, 'serbest') AS "kaliteDurumu", h.onayli_eksi AS "onayliEksi", h.aciklama FROM stok_hareketi h
      WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.is_emri_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AND NOT ${devreyeFisiSql('h')}
      ORDER BY h.id DESC`, [uretimEmriId, malzemeId]);
// Emrin (katılmış kollarıyla) statüsüz girdisinin geri alınmamış üretime sarfı: hepsi ve yalnız elle yazılanı (iş emirsiz). payli: elle
// verilenin bölmeyle geçen payı (5010) var; miktarı ellePaylari okur.
export const emrinStatusuzSarfi = async (db: Db, emirIdler: readonly number[], malzemeId: number): Promise<{ net: string; elle: string; payli: boolean }> =>
  (await db.tek<{ net: string; elle: string; payli: boolean }>(
    `SELECT COALESCE(sum(h.miktar), 0)::text AS net, COALESCE(sum(h.miktar) FILTER (WHERE h.is_emri_id IS NULL), 0)::text AS elle,
            EXISTS (SELECT 1 FROM stok_elle_payi p WHERE p.malzeme_id = $2 AND (p.kaynak_emir_id = ANY($1::int[]) OR p.hedef_emir_id = ANY($1::int[]))) AS payli
       FROM stok_hareketi h
      WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = $2 AND h.kaynak_statu_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [[...emirIdler], malzemeId]))!;
// 4235: emrin (katılmış kollarıyla) bir malzemesinin statüler arası net akışı (hareketten; sayım sırasından bağımsız). Statü değiştiren transfer
// kaynak ve hedef statü başına; geri alınmamış üretime sarf ve fire çıkışı kaynak statü başına. elle: iş emirsiz statüsüz üretime sarf
// (emrinStatusuzSarfi ile aynı tanım). Fire ve sarf iş emri kimliğine bakılmadan sayılır: 19.10 öncesi sayım fire çıkışlarında iş emri yoktur.
export const emrinHavuzAkisi = (db: Db, emirIdler: readonly number[], malzemeId: number): Promise<{ tur: 'transfer' | 'cikis'; kaynakStatuId: number | null; hedefStatuId: number | null; elle: boolean; miktar: string }[]> =>
  db.sorgu(
    `SELECT h.tur, h.kaynak_statu_id AS "kaynakStatuId", CASE WHEN h.tur = 'transfer' THEN h.hedef_statu_id END AS "hedefStatuId",
            (h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.is_emri_id IS NULL AND h.kaynak_statu_id IS NULL) AS elle, sum(h.miktar)::text AS miktar
       FROM stok_hareketi h
      WHERE h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = $2
        AND ((h.tur = 'transfer' AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id)
          OR (h.tur = 'cikis' AND h.cikis_nedeni IN ('uretime_sarf', 'fire') AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)))
      GROUP BY 1, 2, 3, 4`, [[...emirIdler], malzemeId]);
// 5758: emirlerin bu hâlde ayrılıp reddedilmiş kırmızısından stoktan elle çıkarılan (havuz akışında çekilen olarak zaten vardır). Orada başka
// nedenle kırmızı parça da durmuşsa çıkış önce ondan sayılır.
export const kirmizidanElleCikan = async (db: Db, emirIdler: readonly number[], malzemeId: number, statuId: number | null): Promise<string> =>
  (await db.tek<{ miktar: string }>(
    `WITH h AS (
       SELECT h.*, h.tur = 'cikis' AND h.cikis_nedeni IN ('uretime_sarf', 'fire') AND h.is_emri_id IS NULL AS elle FROM stok_hareketi h
        WHERE h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = $2 AND h.tur <> 'geri_alma' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)),
     t AS (
       SELECT COALESCE(sum(miktar) FILTER (WHERE elle AND kaynak_kalite_durumu = 'red' AND kaynak_statu_id IS NOT DISTINCT FROM $3::int), 0) AS elle,
              COALESCE(sum(miktar) FILTER (WHERE hedef_kalite_durumu = 'red' AND hedef_statu_id IS NOT DISTINCT FROM $3::int AND hedef_konum_id IS NOT NULL AND NOT starts_with(COALESCE(aciklama, ''), $4::text)), 0)
              - COALESCE(sum(miktar) FILTER (WHERE NOT elle AND kaynak_kalite_durumu = 'red' AND kaynak_statu_id IS NOT DISTINCT FROM $3::int AND kaynak_konum_id IS NOT NULL), 0) AS baska FROM h)
     SELECT GREATEST(elle - GREATEST(baska, 0), 0)::text AS miktar FROM t`, [[...emirIdler], malzemeId, statuId, AYRILAN_REDDI]))!.miktar;
// 5443: adımların, bir hâldeki sayılmış parçadan aldığı hurda (4866: hammaddesi yetmeyen hurda sayılmış parçadan gider).
export const adimlarinHaldenHurdasi = async (db: Db, isEmriIdler: readonly number[], malzemeId: number, statuId: number): Promise<string> =>
  (await db.tek<{ miktar: string }>(
    `SELECT COALESCE(sum(h.miktar), 0)::text AS miktar FROM stok_hareketi h
      WHERE h.is_emri_id = ANY($1::int[]) AND h.malzeme_id = $2 AND h.kaynak_statu_id = $3 AND h.tur = 'cikis' AND h.cikis_nedeni = 'fire'
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [[...isEmriIdler], malzemeId, statuId]))!.miktar;
// 4675: aynı akış, birden çok emir için tek okumada; yalnız elle verileni olan emir ve malzeme çiftleri döner (çoğu emirde yoktur).
export const emirlerinElleAkisi = (db: Db, uretimEmriIdler: readonly number[]): Promise<{ uretimEmriId: number; malzemeId: number; tur: 'transfer' | 'cikis'; kaynakStatuId: number | null; hedefStatuId: number | null; elle: boolean; miktar: string }[]> =>
  db.sorgu(
    `WITH elle AS (
       SELECT DISTINCT h.uretim_emri_id, h.malzeme_id FROM stok_hareketi h
        WHERE h.uretim_emri_id = ANY($1::int[]) AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.is_emri_id IS NULL AND h.kaynak_statu_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id))
     SELECT h.uretim_emri_id AS "uretimEmriId", h.malzeme_id AS "malzemeId", h.tur, h.kaynak_statu_id AS "kaynakStatuId",
            CASE WHEN h.tur = 'transfer' THEN h.hedef_statu_id END AS "hedefStatuId",
            (h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.is_emri_id IS NULL AND h.kaynak_statu_id IS NULL) AS elle, sum(h.miktar)::text AS miktar
       FROM elle e JOIN stok_hareketi h ON h.uretim_emri_id = e.uretim_emri_id AND h.malzeme_id = e.malzeme_id
      WHERE ((h.tur = 'transfer' AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id)
          OR (h.tur = 'cikis' AND h.cikis_nedeni IN ('uretime_sarf', 'fire') AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)))
      GROUP BY 1, 2, 3, 4, 5, 6`, [uretimEmriIdler]);
// 4967: emrin hareketleriyle her statüye net giren miktar (statuId dolu) ve emre elle verilen girdi (statuId null, emrinStatusuzSarfi ile aynı
// tanım). Elle yapılan statü değişikliği ve sayım düzeltmesi emir taşımaz, burada yoktur: emrin bildiği miktardan sapma olarak görünür.
export const emirlerinStatuNeti = (db: Db, uretimEmriIdler: readonly number[], malzemeIdler: readonly number[]): Promise<{ uretimEmriId: number; malzemeId: number; statuId: number | null; miktar: string }[]> =>
  db.sorgu(
    `WITH h AS (
       SELECT h.*, EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AS geri_alindi FROM stok_hareketi h
        WHERE h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = ANY($2::int[]))
     SELECT uretim_emri_id AS "uretimEmriId", malzeme_id AS "malzemeId", statu_id AS "statuId", sum(miktar)::text AS miktar FROM (
       SELECT uretim_emri_id, malzeme_id, hedef_statu_id AS statu_id, miktar FROM h
        WHERE hedef_statu_id IS NOT NULL AND kaynak_statu_id IS DISTINCT FROM hedef_statu_id AND (tur = 'transfer' OR (tur = 'giris' AND geri_alinan_id IS NULL AND NOT geri_alindi))
       UNION ALL
       SELECT uretim_emri_id, malzeme_id, kaynak_statu_id, -miktar FROM h
        WHERE kaynak_statu_id IS NOT NULL
          AND ((tur = 'transfer' AND kaynak_statu_id IS DISTINCT FROM hedef_statu_id) OR (tur = 'cikis' AND is_emri_id IS NOT NULL AND cikis_nedeni IN ('uretime_sarf', 'fire') AND NOT geri_alindi))
       UNION ALL
       SELECT uretim_emri_id, malzeme_id, NULL, miktar FROM h
        WHERE tur = 'cikis' AND cikis_nedeni = 'uretime_sarf' AND is_emri_id IS NULL AND kaynak_statu_id IS NULL AND NOT geri_alindi) x
      GROUP BY 1, 2, 3`, [uretimEmriIdler, malzemeIdler]);
// Terminal hurdasının geri alınmamış fire çıkışları (en yenisi önce): hurda geri alınınca bunlar geri alınır. Fason fire'ı adımsızdır, karışmaz.
// Yalnız aynı adımın (iş emri) çıkışları: başka adımın hurdası geri alınmaz (4231). Çıkış hangi yerden düştüyse oraya döner (4369:
// taşınanın hurdası öncül istasyondan da düşebilir; yer listesi sonradan değişse de bulunur). Hurda yalnız adımla yazılır.
export const geriAlinmamisHurdaCikislari = (db: Db, uretimEmriId: number, isEmriId: number, malzemeId: number, aciklamaOnEki: string): Promise<GeriAlinacakCikis[]> =>
  db.sorgu(
    `SELECT h.id, h.is_emri_id AS "isEmriId", h.miktar::text AS miktar, h.kaynak_konum_id AS "konumId", h.parti_id AS "partiId", h.kaynak_statu_id AS "statuId",
            COALESCE(h.kaynak_kalite_durumu, 'serbest') AS "kaliteDurumu", h.onayli_eksi AS "onayliEksi" FROM stok_hareketi h
      WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'fire' AND h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND starts_with(h.aciklama, $3)
        AND h.is_emri_id = $4
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      ORDER BY h.id DESC`, [uretimEmriId, malzemeId, aciklamaOnEki, isEmriId]);

// Ailenin geri alınmamış hurdaları: takas false ise hammaddeden düşülenler, true ise kardeşin parçasından düşülmüş olanlar. En yeni önce.
export const HURDA_TAKASI = ' · kardeş partinin parçasından';
export interface AileHurdasi extends GeriAlinacakCikis { isEmriId: number; uretimEmriId: number; malzemeId: number; aciklama: string }
// eksiler: lotsuz eksiye yazılmış olanlar da.
export const ailedenHurdalar = (db: Db, emirler: readonly number[], takas: boolean, eksiler = false): Promise<AileHurdasi[]> =>
  db.sorgu(
    `SELECT h.id, h.is_emri_id AS "isEmriId", h.uretim_emri_id AS "uretimEmriId", h.malzeme_id AS "malzemeId", h.miktar::text AS miktar, h.kaynak_konum_id AS "konumId", h.parti_id AS "partiId",
            h.kaynak_statu_id AS "statuId", COALESCE(h.kaynak_kalite_durumu, 'serbest') AS "kaliteDurumu", h.onayli_eksi AS "onayliEksi", h.aciklama FROM stok_hareketi h
      WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'fire' AND h.uretim_emri_id = ANY($1::int[]) AND h.is_emri_id IS NOT NULL AND starts_with(h.aciklama, $2)
        AND CASE WHEN $4 THEN h.kaynak_statu_id IS NOT NULL AND right(h.aciklama, length($3)) = $3 ELSE h.kaynak_statu_id IS NULL OR ($5 AND h.onayli_eksi AND h.parti_id IS NULL) END
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      ORDER BY h.id DESC`, [emirler, HURDA_ACIKLAMASI, HURDA_TAKASI, takas, eksiler]);
// 5737: işlerin bu hâlde reddedilmiş (ya da kararını beklerken sayılmış) parçadan harcadığı, hurdası ayrıca; duzeltme açıklamasıyla geri dönen harcanandan
// düşülür. Stoktan elle çıkarılan sayımın harcadığı değildir. birakilan: kırmızıdan yerinde serbest bırakılan.
export const kirmizidanHarcanan = async (db: Db, g: { malzemeId: number; statuId: number | null; emirler: readonly number[]; duzeltme: string }): Promise<{ harcanan: string; hurda: string; birakilan: string }> =>
  (await db.tek<{ harcanan: string; hurda: string; birakilan: string }>(
    `SELECT (COALESCE(sum(h.miktar) FILTER (WHERE NOT x.yerinde AND h.kaynak_kalite_durumu IN ('red', 'karar_bekliyor')), 0)
              - COALESCE(sum(h.miktar) FILTER (WHERE x.yerinde AND h.hedef_kalite_durumu = 'red' AND h.aciklama = $4), 0))::text AS harcanan,
            COALESCE(sum(h.miktar) FILTER (WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'fire' AND h.kaynak_kalite_durumu = 'red'), 0)::text AS hurda,
            COALESCE(sum(h.miktar) FILTER (WHERE x.yerinde AND h.kaynak_kalite_durumu = 'red' AND h.hedef_kalite_durumu = 'serbest' AND h.aciklama <> $4), 0)::text AS birakilan
       FROM stok_hareketi h CROSS JOIN LATERAL (SELECT h.tur = 'transfer' AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id AS yerinde) x
      WHERE h.malzeme_id = $1 AND h.kaynak_statu_id IS NOT DISTINCT FROM $2 AND h.uretim_emri_id = ANY($3::int[]) AND h.tur <> 'geri_alma' AND (h.tur <> 'cikis' OR h.is_emri_id IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [g.malzemeId, g.statuId, g.emirler, g.duzeltme]))!;
// Payını aşan hurdanın, kardeş partinin artanı beklenirken lotsuz eksiye yazılan çıkışı.
export const KARDESTEN_BEKLENEN = ' · kardeş partinin artanı bekleniyor';
// Hatalı parçanın döndüğü adımda sayılan hurdanın çıkışı bu ekle yazılır; eksiz çıkış eski kuralındır, yeri değiştirilmez (5334).
export const REWORK_HURDASI = ' · rework adımı';
// Kalite kararıyla yazılan harekette parçanın ayrıldığı operasyon; ardından numarası yazılır.
export const KARAR_OPU = ' · hatalı adım OP ';
// İşin sayımdan yazılmış hurda çıkışları, eki taşıyan adımlarda; kalite kararınınkiler girmez. En yeni önce.
export const reworkHurdalari = (db: Db, uretimEmriId: number): Promise<(AileHurdasi & { ekli: boolean })[]> =>
  db.sorgu(
    `WITH l AS (
       SELECT h.id, h.is_emri_id AS "isEmriId", h.uretim_emri_id AS "uretimEmriId", h.malzeme_id AS "malzemeId", h.miktar::text AS miktar, h.kaynak_konum_id AS "konumId", h.parti_id AS "partiId",
              h.kaynak_statu_id AS "statuId", COALESCE(h.kaynak_kalite_durumu, 'serbest') AS "kaliteDurumu", h.onayli_eksi AS "onayliEksi", h.aciklama, strpos(h.aciklama, $3) > 0 AS ekli
         FROM stok_hareketi h
        WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'fire' AND h.uretim_emri_id = $1 AND h.is_emri_id IS NOT NULL AND starts_with(h.aciklama, $2) AND h.aciklama NOT LIKE '% · hatalı adım OP %'
          AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id))
     SELECT * FROM l WHERE EXISTS (SELECT 1 FROM l e WHERE e."isEmriId" = l."isEmriId" AND e.ekli) ORDER BY id DESC`, [uretimEmriId, HURDA_ACIKLAMASI, REWORK_HURDASI]);
// Hurdanın yeri değişince geri alınan çıkışın yeri ve lotu.
export const tasinanHurdaninYeri = (db: Db, h: { id: number; isEmriId: number; malzemeId: number }, statuId: number | null): Promise<{ konumId: number; partiId: number | null } | null> =>
  db.tek(
    `SELECT x.kaynak_konum_id AS "konumId", x.parti_id AS "partiId" FROM stok_hareketi g JOIN stok_hareketi x ON x.id = g.geri_alinan_id
      WHERE g.id < $1 AND g.tur = 'geri_alma' AND x.cikis_nedeni = 'fire' AND x.is_emri_id = $2 AND x.malzeme_id = $3 AND x.kaynak_statu_id IS NOT DISTINCT FROM $4::int ORDER BY g.id DESC LIMIT 1`,
    [h.id, h.isEmriId, h.malzemeId, statuId]);
// Çıkıştan sonra sayılmış ya da sayım farkı onay bekleyen konumlar. Bir kısmı geri alınan çıkışın kalanı yeniden yazılır: ölçü, adımın o hâlden ilk çıkışıdır.
export const sayilanKonumlar = async (db: Db, a: { malzemeId: number; konumlar: readonly number[]; hareketId: number }): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `WITH ilk AS (SELECT x.id, x.zaman FROM stok_hareketi h JOIN stok_hareketi x ON x.is_emri_id = h.is_emri_id AND x.malzeme_id = h.malzeme_id AND x.tur = 'cikis' AND x.cikis_nedeni = 'fire'
                   AND x.kaynak_konum_id = h.kaynak_konum_id AND x.kaynak_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id WHERE h.id = $3 ORDER BY x.id LIMIT 1)
   SELECT k.id FROM stok_konum k, ilk WHERE k.id = ANY($2::int[]) AND (k.son_sayim > ilk.zaman
      OR EXISTS (SELECT 1 FROM stok_sayim_farki f WHERE f.konum_id = k.id AND f.malzeme_id = $1 AND f.durum = 'bekliyor')
      OR EXISTS (SELECT 1 FROM stok_hareketi s WHERE s.id > ilk.id AND s.malzeme_id = $1 AND s.tur IN ('sayim_fazla', 'sayim_eksik') AND k.id IN (s.kaynak_konum_id, s.hedef_konum_id)
                   AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = s.id)))`, [a.malzemeId, a.konumlar, a.hareketId])).map((x) => x.id);

/* ---------------- Statülü malzemenin emre ayrılması (rezerve) ---------------- */

export interface RezerveSatiri { malzemeId: number; statuId: number | null; uretimEmriId: number; miktar: string }

// Aynı malzemenin ayırma ve kaldırmaları sıraya girer: ikinci istek ilk işlem bitince ayrılmamış miktarı yeniden okur.
export const rezerveKilidi = async (db: Db, malzemeId: number): Promise<void> => {
  await islemKilidiAl(db, 'stok_rezerve', malzemeId);
};
export const rezerveArtir = (db: Db, r: { malzemeId: number; statuId: number | null; uretimEmriId: number; miktar: string }): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, $4)
   ON CONFLICT (malzeme_id, (coalesce(statu_id, 0)), uretim_emri_id) DO UPDATE SET miktar = stok_rezerve.miktar + EXCLUDED.miktar`,
  [r.malzemeId, r.statuId, r.uretimEmriId, r.miktar]);

// Ayrılanı en çok kendisi kadar azaltır; sıfırlanan satır silinir. Döner: düşülen miktar.
export async function rezerveAzalt(db: Db, r: { malzemeId: number; statuId: number | null; uretimEmriId: number; miktar: string }): Promise<string> {
  const silinen = await db.tek<{ miktar: string }>(
    `DELETE FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NOT DISTINCT FROM $2::int AND uretim_emri_id = $3 AND miktar <= $4 RETURNING miktar::text`,
    [r.malzemeId, r.statuId, r.uretimEmriId, r.miktar]);
  if (silinen) return silinen.miktar;
  const kalan = await db.tek<{ miktar: string }>(
    `UPDATE stok_rezerve SET miktar = miktar - $4 WHERE malzeme_id = $1 AND statu_id IS NOT DISTINCT FROM $2::int AND uretim_emri_id = $3 RETURNING $4::numeric::text AS miktar`,
    [r.malzemeId, r.statuId, r.uretimEmriId, r.miktar]);
  return kalan?.miktar ?? '0';
}

// Emrin bir statüden (null: statüsüz) net çektiği: çıkan eksi giren. Statünün yer değiştirmesi ve geri alma kendiliğinden düşer.
export const emrinStatudenTukettigi = async (db: Db, uretimEmriId: number, malzemeId: number, statuId: number | null): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(CASE WHEN h.kaynak_konum_id IS NOT NULL AND h.kaynak_statu_id IS NOT DISTINCT FROM $3::int THEN h.miktar ELSE 0 END
                       - CASE WHEN h.hedef_konum_id IS NOT NULL AND h.hedef_statu_id IS NOT DISTINCT FROM $3::int THEN h.miktar ELSE 0 END), 0)::text AS m
       FROM stok_hareketi h WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2`, [uretimEmriId, malzemeId, statuId]))?.m ?? '0';

// 5092: emrin o hâlden ileriye götürdüğü. Kendi ürettiği tüketimden düşülmez: karşı hâl başına net çıkan tüketimdir, net giren üretimdir.
export const emrinStatudenIlerlettigi = async (db: Db, uretimEmriId: number, malzemeId: number, statuId: number): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(GREATEST(x.net, 0)), 0)::text AS m FROM (
       SELECT sum(y.m) AS net FROM (
         SELECT h.hedef_statu_id AS karsi, h.hedef_konum_id IS NULL AS disari, h.miktar AS m FROM stok_hareketi h
          WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.kaynak_konum_id IS NOT NULL AND h.kaynak_statu_id = $3::int
            AND (h.hedef_konum_id IS NULL OR h.hedef_statu_id IS DISTINCT FROM $3::int)
         UNION ALL
         SELECT h.kaynak_statu_id, h.kaynak_konum_id IS NULL, -h.miktar FROM stok_hareketi h
          WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.hedef_konum_id IS NOT NULL AND h.hedef_statu_id = $3::int
            AND (h.kaynak_konum_id IS NULL OR h.kaynak_statu_id IS DISTINCT FROM $3::int)) y
        GROUP BY y.karsi, y.disari) x`, [uretimEmriId, malzemeId, statuId]))?.m ?? '0';

export const rezerveler = (db: Db, malzemeIdler: readonly number[]): Promise<RezerveSatiri[]> => db.sorgu(
  `SELECT malzeme_id AS "malzemeId", statu_id AS "statuId", uretim_emri_id AS "uretimEmriId", miktar::text AS miktar
     FROM stok_rezerve WHERE malzeme_id = ANY($1::int[]) ORDER BY malzeme_id, statu_id, uretim_emri_id`, [malzemeIdler]);

export const tumRezerveler = (db: Db): Promise<RezerveSatiri[]> => db.sorgu(
  `SELECT malzeme_id AS "malzemeId", statu_id AS "statuId", uretim_emri_id AS "uretimEmriId", miktar::text AS miktar
     FROM stok_rezerve ORDER BY malzeme_id, statu_id, uretim_emri_id`);

// Statüsüz (serbest) toplamda ayrılmış yer (hurda, karantina, sevkiyat) sayılmaz: oradaki stok kimseye ayrılamaz.
export const statuToplami = async (db: Db, malzemeId: number, statuId: number | null): Promise<string> => (await db.tek<{ miktar: string }>(
  `SELECT coalesce(sum(b.miktar), 0)::text AS miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.malzeme_id = $1 AND b.statu_id IS NOT DISTINCT FROM $2::int AND b.${KULLANILABILIR_SQL} AND ($2::int IS NOT NULL OR k.tur NOT IN (${AYRILMIS_SQL}))`,
  [malzemeId, statuId]))!.miktar;

// 5594: serbest toplamı düşüren eksi satırlar, artı sayıyla.
export const serbestEksiler = (db: Db, malzemeId: number): Promise<{ sahip: number | null; miktar: string }[]> => db.sorgu(
  `SELECT s.sahip_firma_id AS sahip, (-sum(b.miktar))::text AS miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti_sahibi s ON s.parti_id = b.parti_id
    WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND b.miktar < 0 AND b.${KULLANILABILIR_SQL} AND k.tur NOT IN (${AYRILMIS_SQL}) AND NOT k.firma_yeri
    GROUP BY 1`, [malzemeId]);
// 5594: emirlerin lotlarında duran statüsüz, kullanılabilir malzeme; statuToplami'nin saydığı yerlerden, firmadaki hariç. sahip: lotun müşterisi (5459).
export const islerinHamLotlari = (db: Db, malzemeId: number): Promise<{ uretimEmriId: number; sahip: number | null; miktar: string }[]> => db.sorgu(
  `SELECT p.uretim_emri_id::int AS "uretimEmriId", s.sahip_firma_id AS sahip, sum(b.miktar)::text AS miktar
     FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_parti_sahibi s ON s.parti_id = p.id
    WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND b.miktar > 0 AND b.${KULLANILABILIR_SQL} AND k.tur NOT IN (${AYRILMIS_SQL}) AND NOT k.firma_yeri
      AND p.uretim_emri_id IS NOT NULL GROUP BY 1, 2 ORDER BY 1, 2`, [malzemeId]);

export const serbestToplamdaMi = async (db: Db, konumId: number): Promise<boolean> =>
  (await db.tek(`SELECT 1 FROM stok_konum k WHERE k.id = $1 AND k.tur NOT IN (${AYRILMIS_SQL}) AND NOT k.firma_yeri`, [konumId])) !== null;
// 5031: işlerin partisindeki statüsüz, kullanılabilir parçadan sevkiyat alanında duranı. O yer toplama girmediğinden ayrılanından da düşülür.
export const sevkiyatAlanindakiler = async (db: Db, malzemeId: number, emirIdler: readonly number[]): Promise<Map<number, string>> => new Map((await db.sorgu<{ emir: number; m: string }>(
  `SELECT p.uretim_emri_id AS emir, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
    WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND b.miktar > 0 AND b.${KULLANILABILIR_SQL} AND k.tur = 'sevkiyat' AND p.uretim_emri_id = ANY($2::int[]) GROUP BY 1`,
  [malzemeId, emirIdler])).map((r) => [r.emir, r.m]));

// 4275 D2c: emir bu statüden onaylı eksiyle çektiyse (elle giriş Uyarıyla geçti) statünün bütün konumlardaki toplamı ve bütün emirlerin
// ayrılanı; çekmediyse null.
export const eksiliStatuAyrilani = (db: Db, malzemeId: number, statuId: number, uretimEmriId: number): Promise<{ toplam: string; ayrilan: string } | null> => db.tek(
  `SELECT (SELECT coalesce(sum(b.miktar), 0)::text FROM stok_bakiye b WHERE b.malzeme_id = $1 AND b.statu_id = $2) AS toplam,
          (SELECT coalesce(sum(r.miktar), 0)::text FROM stok_rezerve r WHERE r.malzeme_id = $1 AND r.statu_id = $2) AS ayrilan
    WHERE EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.malzeme_id = $1 AND h.uretim_emri_id = $3 AND h.kaynak_statu_id = $2 AND h.onayli_eksi)`,
  [malzemeId, statuId, uretimEmriId]);

// Kapanan emrin ayrılanları ve bekleme isteği silinir: kapalı emre ayrılmış miktar kalmaz. Döner: silinen ayrılanlar (kayıt için).
export async function emrinRezerveleriniSil(db: Db, uretimEmriId: number): Promise<RezerveSatiri[]> {
  await db.sorgu('DELETE FROM stok_emir_rezerve_istegi WHERE uretim_emri_id = $1', [uretimEmriId]);
  return db.sorgu<RezerveSatiri>(
    `DELETE FROM stok_rezerve WHERE uretim_emri_id = $1
     RETURNING malzeme_id AS "malzemeId", statu_id AS "statuId", uretim_emri_id AS "uretimEmriId", miktar::text AS miktar`, [uretimEmriId]);
}

export const emirRezerveIstegiYaz = (db: Db, uretimEmriId: number, kisiId: number): Promise<unknown> => db.sorgu(
  'INSERT INTO stok_emir_rezerve_istegi (uretim_emri_id, kisi_id) VALUES ($1, $2) ON CONFLICT (uretim_emri_id) DO NOTHING', [uretimEmriId, kisiId]);
export const rezerveIsteyenEmirler = async (db: Db): Promise<number[]> =>
  (await db.sorgu<{ id: number }>('SELECT uretim_emri_id AS id FROM stok_emir_rezerve_istegi ORDER BY uretim_emri_id')).map((x) => x.id);
// Emrin malzemeden net sarfı (çıkışlar eksi geri alınanlar) ve elle verilenin bölmeyle geçen payı (5010): karşılanmış ihtiyaçtır, yeniden ayrılmaz.
export const emrinNetSarfi = async (db: Db, uretimEmriId: number, malzemeId: number): Promise<string> => (await db.tek<{ miktar: string }>(
  `SELECT (coalesce(sum(CASE WHEN h.tur = 'cikis' THEN h.miktar ELSE -h.miktar END), 0)
           + coalesce((SELECT sum(CASE WHEN p.hedef_emir_id = $1 THEN p.miktar ELSE -p.miktar END) FROM stok_elle_payi p
                        WHERE $1 IN (p.kaynak_emir_id, p.hedef_emir_id) AND p.malzeme_id = $2 AND p.statu_id IS NULL), 0))::text AS miktar FROM stok_hareketi h
    WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2
      AND (h.cikis_nedeni = 'uretime_sarf' OR (h.tur = 'geri_alma' AND h.hedef_konum_id IS NOT NULL AND h.kaynak_konum_id IS NULL))`, [uretimEmriId, malzemeId]))!.miktar;

export const rezerveKaydiYaz = (db: Db, k: { malzemeId: number; statuId: number | null; uretimEmriId: number; tur: 'ayir' | 'kaldir'; miktar: string; neden: string | null; kisiId: number; belgeNo?: string | null }): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_rezerve_kaydi (malzeme_id, statu_id, uretim_emri_id, tur, miktar, neden, kisi_id, belge_no) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [k.malzemeId, k.statuId, k.uretimEmriId, k.tur, k.miktar, k.neden, k.kisiId, k.belgeNo ?? null]);
// 4638: Rezerve fişi numarası kullanıldı mı (numara sayacı elle geri alınırsa çakışmasın).
export const rezerveFisNoVarMi = async (db: Db, no: string): Promise<boolean> =>
  (await db.tek('SELECT 1 FROM stok_rezerve_kaydi WHERE belge_no = $1 LIMIT 1', [no])) !== null;

export const FASON_GONDERIMI = 'Fason gönderimi';
export const FASON_GIDIS_DUZELTMESI = 'Fason gidiş düzeltmesi';
// Fason gönderimiyle firmanın "Yolda" konumuna ya da firması seçilmeden gidende firmasız konuma giren toplam (emrin bu kartı); geri alma, dönüş
// ve firma seçilince yazılan geçiş bu toplama girmez. 4410: gidiş düzeltmesinin firmadan geri taşıdığı düşülür; sayaç da net gidişi sayar.
export const fasonaTasinan = async (db: Db, uretimEmriId: number, malzemeId: number, yoldaKonumId: number | null): Promise<string> =>
  (await db.tek<{ m: string }>(
    `WITH yer AS (SELECT k.id, k.id = $3 OR k.firmasiz_fason AS gidis FROM stok_konum k WHERE k.firmasiz_fason OR k.firma_id = (SELECT y.firma_id FROM stok_konum y WHERE y.id = $3))
     SELECT (COALESCE(sum(h.miktar) FILTER (WHERE h.hedef_konum_id IN (SELECT id FROM yer WHERE gidis) AND h.aciklama LIKE '${FASON_GONDERIMI}%'), 0)
           - COALESCE(sum(h.miktar) FILTER (WHERE h.aciklama LIKE '${FASON_GIDIS_DUZELTMESI}%'
               AND h.kaynak_konum_id IN (SELECT id FROM yer)), 0))::text AS m
       FROM stok_hareketi h WHERE h.tur = 'transfer' AND h.uretim_emri_id = $1 AND h.malzeme_id = $2`,
    [uretimEmriId, malzemeId, yoldaKonumId]))?.m ?? '0';
// Fason adımının dönüşlerinde firmadan şartlı kalitede çıkıp karantinaya giren toplam: GKK görevi bir sonraki dönüşte tazelenir, karar
// bekleyen önceki şartlı parça metinden düşmesin.
// statuId verilirse yalnız o hâldeki parça (birleştirmede iki dal aynı karttan olabilir).
export const sartliDonenToplami = async (db: Db, uretimEmriId: number, malzemeId: number, aciklama: string, statuId?: number | null): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(h.miktar), 0)::text AS m FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id
      WHERE h.tur = 'transfer' AND h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.aciklama = $3 AND k.firma_yeri
        AND ($4::boolean OR h.kaynak_statu_id IS NOT DISTINCT FROM $5::int) AND h.kaynak_kalite_durumu = 'sartli' AND h.hedef_kalite_durumu = 'karar_bekliyor' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`,
    [uretimEmriId, malzemeId, aciklama, statuId === undefined, statuId ?? null]))?.m ?? '0';
// 4746: yazılmış fason gidişinin parçayı aldığı yer. Kayıtta parça firmanın Yolda'sına geçer; depodan çıkana kadar durduğu yer burasıdır.
export const fasonGidisKaynaklari = (db: Db, emirIdleri: readonly number[], gidisIdleri: readonly number[]): Promise<{ gidisId: number; yer: string }[]> => db.sorgu(
  `SELECT DISTINCT g.id::int AS "gidisId", COALESCE(k.ad, k.kod) AS yer
     FROM stok_hareketi h CROSS JOIN LATERAL (SELECT substring(h.aciklama FROM '· gidis ([0-9]+)$') AS id) g JOIN stok_konum k ON k.id = h.kaynak_konum_id
    WHERE h.tur = 'transfer' AND h.uretim_emri_id = ANY($1::int[]) AND h.aciklama LIKE '${FASON_GONDERIMI}%' AND g.id = ANY($2::text[])
    ORDER BY yer`, [[...new Set(emirIdleri)], gidisIdleri.map(String)]);
// Kartın verilen konumlardaki artı bakiyesi (lot ve statü fark etmez): gidişin lotu bulunamazsa firmada parça olup olmadığını söyler.
export const konumlardakiKart = async (db: Db, malzemeId: number, konumlar: readonly number[]): Promise<string> =>
  (await db.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = ANY($2::int[]) AND miktar > 0',
    [malzemeId, [...konumlar]]))?.m ?? '0';
// 4410 (Risk k3): fason gidişinin stoğa yazdığı taşımalar, lot anahtarı başına: giden (firmanın Yolda'sına; firma seçilmeden gidende firmasız konuma) ve gidişin önceki
// düzeltmelerinin firmadan geri taşıdığı. Bağ açıklamadaki "· gidis <kimlik>" etiketidir; etiketsiz eski gidiş, taşımanın hareket fişinin
// işlem kimliği gidiş satırını yazan işlemle (xmin, alt 32 bit) aynıysa eşlenir; fiş gidişten önce ve en çok bir gün önce açılmıştır.
// Kısmi düzeltmede önce gidişe en son eklenen kalite (şartlı) döner. Parçanın kalitesi firmadayken değişmişse gidişte olmayan kaliteden
// dönmüştür; o satır giden 0 ile gelir. Onaylı eksiyle giden parça önce döner (5051): eksi kapanmadan gerçek parça geri gelmez.
export interface GidisLotu { malzemeId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; giden: string; donen: string }
export const fasonGidisLotlari = (db: Db, g: { uretimEmriId: number; gidisKonumlari: readonly number[]; gidisId: number; islem: string; zaman: string }): Promise<GidisLotu[]> =>
  db.sorgu<GidisLotu>(
    `WITH giden AS (
       SELECT h.malzeme_id, h.parti_id, h.hedef_statu_id AS statu_id, h.hedef_kalite_durumu AS kalite, sum(h.miktar) AS m, bool_or(h.onayli_eksi) AS eksi
         FROM stok_hareketi h
        WHERE h.tur = 'transfer' AND h.uretim_emri_id = $1 AND h.hedef_konum_id = ANY($2::int[]) AND h.aciklama LIKE '${FASON_GONDERIMI}%'
          AND (h.aciklama LIKE '%· gidis ' || $3::text
               OR (h.aciklama NOT LIKE '%· gidis %' AND $4 <> '' AND EXISTS (
                     SELECT 1 FROM stok_hareket_fisi_satiri hs JOIN stok_hareket_fisi f ON f.id = hs.fis_id
                      WHERE hs.hareket_id = h.id AND f.islem_kimligi IS NOT NULL
                        AND f.islem_kimligi::text::numeric % 4294967296 = $4::numeric
                        AND f.zaman <= $5::timestamptz AND f.zaman > $5::timestamptz - interval '1 day')))
        GROUP BY 1, 2, 3, 4),
     donen AS (
       SELECT h.malzeme_id, h.parti_id, h.kaynak_statu_id AS statu_id, h.kaynak_kalite_durumu AS kalite, sum(h.miktar) AS m
         FROM stok_hareketi h
        WHERE h.tur = 'transfer' AND h.uretim_emri_id = $1 AND h.aciklama LIKE '${FASON_GIDIS_DUZELTMESI}%· gidis ' || $3::text
        GROUP BY 1, 2, 3, 4)
     SELECT x.malzeme_id AS "malzemeId", x.parti_id AS "partiId", x.statu_id AS "statuId", x.kalite AS "kaliteDurumu",
            sum(x.giden)::text AS giden, sum(x.donen)::text AS donen
       FROM (SELECT malzeme_id, parti_id, statu_id, kalite, m AS giden, 0 AS donen, eksi FROM giden
             UNION ALL SELECT malzeme_id, parti_id, statu_id, kalite, 0, m, false FROM donen) x
      WHERE EXISTS (SELECT 1 FROM giden)
      GROUP BY 1, 2, 3, 4
      ORDER BY bool_or(x.eksi) DESC, array_position(ARRAY['sartli', 'serbest'], x.kalite) NULLS LAST, x.parti_id NULLS LAST, x.statu_id NULLS LAST, x.kalite`,
    [g.uretimEmriId, [...g.gidisKonumlari], String(g.gidisId), g.islem, g.zaman]);
// Emrin bu firmaya gidiş etiketi olmadan yazılmış taşıması var mı: yoksa hareketi bulunamayan gidişin parçası hiç taşınmamıştır; varsa
// taşımanın hangi gidişin olduğu bilinemez.
export const etiketsizGidisTasimasiVar = async (db: Db, uretimEmriId: number, gidisKonumlari: readonly number[]): Promise<boolean> =>
  (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM stok_hareketi WHERE tur = 'transfer' AND uretim_emri_id = $1 AND hedef_konum_id = ANY($2::int[])
                       AND COALESCE(aciklama, '') NOT LIKE '%· gidis %') AS var`, [uretimEmriId, [...gidisKonumlari]]))!.var;
export const saltOkunurMu = async (db: Db): Promise<boolean> =>
  (await db.tek<{ salt: boolean }>("SELECT current_setting('transaction_read_only') = 'on' AS salt"))?.salt === true;

// 1868: Teslim al'daki iş malzemeleri istasyondaki her adım ve girdi için ayrı okuyordu (terminal dakikada bir çağırır). Aşağıdaki iki
// okuma uretimGirdiKaynaklari ve istekleriKoktan'ın toplu biçimidir: kural ve sıra aynıdır, istek tek sorgudur. Anahtarın kolları
// (birleşmiş kol emirleri) satır sırasıyla eşlenik iki diziyle gider: dizi içinde dizi parametresi yoktur.
// istasyonKonumId: anahtarın kendi istasyonu (birçok istasyonu birden soran çağıran); verilmezse çağrınınki. yalnizIstasyon: depodaki satır gelmez.
export interface GirdiKaynagiAnahtari { malzemeId: number; statuId: number | null; uretimEmriId: number | null; kollar?: readonly number[]; besleyenler?: readonly number[]; istasyonKonumId?: number }
const TOPLU_KOLLAR = 'ARRAY(SELECT u.k FROM unnest($6::int[], $7::int[]) AS u(s, k) WHERE u.s = c.sira)';
export const uretimGirdiKaynaklariToplu = async (
  db: Db, anahtarlar: readonly GirdiKaynagiAnahtari[], istasyonKonumId: number, digerIstasyonlar = false, yalnizIstasyon = false,
): Promise<{ konumId: number; partiId: number | null; partiEmriId: number | null; donen: boolean; kaliteDurumu: KaliteDurumu; serbest: string }[][]> => {
  if (anahtarlar.length === 0) return [];
  const satirlar = await db.sorgu<{ sira: number; konumId: number; partiId: number | null; partiEmriId: number | null; donen: boolean; kaliteDurumu: KaliteDurumu; serbest: string }>(
    `SELECT c.sira::int AS sira, x.* FROM unnest($1::int[], $2::int[], $3::int[], $4::int[]) WITH ORDINALITY AS c(malzeme_id, statu_id, emir_id, istasyon_konum_id, sira)
       CROSS JOIN LATERAL (
         SELECT b.konum_id AS "konumId", b.parti_id AS "partiId", p.uretim_emri_id AS "partiEmriId", ${DONEN_SQL('c.emir_id', TOPLU_KOLLAR)} AS donen, b.kalite_durumu AS "kaliteDurumu",
                (b.miktar - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                                      AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0))::text AS serbest
           FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
          WHERE b.malzeme_id = c.malzeme_id AND b.statu_id IS NOT DISTINCT FROM c.statu_id AND b.kalite_durumu = 'serbest' AND b.miktar > 0
            AND (c.emir_id IS NULL OR p.uretim_emri_id IS NULL OR p.uretim_emri_id = c.emir_id OR p.uretim_emri_id = ANY(${TOPLU_KOLLAR})
                 OR EXISTS (SELECT 1 FROM unnest($9::int[], $10::int[]) AS u(s, k) WHERE u.s = c.sira AND u.k = p.uretim_emri_id))
            AND (NOT $8::boolean OR b.konum_id = c.istasyon_konum_id)
            AND (b.konum_id = c.istasyon_konum_id OR (c.statu_id IS NULL AND k.tur NOT IN ('istasyon', 'uretim_cikisi', 'fason', 'yolda', ${AYRILMIS_SQL}))
                 OR (c.statu_id IS NOT NULL AND k.tur = 'kabul') OR ($5 AND k.tur IN ('istasyon', 'uretim_cikisi'))
                 OR ($5 AND c.statu_id IS NOT NULL AND k.tur IN (${DEPO_YERI_SQL})))
          ORDER BY (b.konum_id = c.istasyon_konum_id) DESC, (p.uretim_emri_id IS NOT NULL AND (p.uretim_emri_id = c.emir_id OR p.uretim_emri_id = ANY(${TOPLU_KOLLAR}))) DESC, b.ilk_giris, b.id) x
      ORDER BY c.sira`,
    [anahtarlar.map((a) => a.malzemeId), anahtarlar.map((a) => a.statuId), anahtarlar.map((a) => a.uretimEmriId),
      anahtarlar.map((a) => a.istasyonKonumId ?? istasyonKonumId), digerIstasyonlar,
      anahtarlar.flatMap((a, n) => (a.kollar ?? []).map(() => n + 1)), anahtarlar.flatMap((a) => a.kollar ?? []), yalnizIstasyon,
      anahtarlar.flatMap((a, n) => (a.besleyenler ?? []).map(() => n + 1)), anahtarlar.flatMap((a) => a.besleyenler ?? [])]);
  const l = anahtarlar.map((): { konumId: number; partiId: number | null; partiEmriId: number | null; donen: boolean; kaliteDurumu: KaliteDurumu; serbest: string }[] => []);
  for (const { sira, ...x } of satirlar) l[sira - 1]!.push(x);
  return l;
};

// 4852: hâl değiştirmeyen adımın istasyonundan ileri giden parça, istenen satır başına. İleri: sonraki adımların (kolda da) bu yerden hareketi,
// hâl çevirmesi (adım kendisi çevirmez), üretim akışından gönderilen teslim ve malzeme deposu olmayan yere taşıma; yoldaki teslim dahil.
// Aynı işi başka istasyonda yapan adıma giden parça ve depoya akış dışı dönen daha işlenmemiştir. Gidilen yer ve hâl başına nettir: oradan
// geri gelen düşülür; depodan gelen hammaddedir. Emir hareketten, yoksa partiden okunur.
// Hareketler emirden, emrin partisinden ve sonraki adımdan başlayarak dizinle bulunur: yerin bütün geçmişi okunmaz.
const ilgiliHareketler = (yer: 'kaynak' | 'hedef'): string => `
             (SELECT c.id FROM stok_hareketi c WHERE c.uretim_emri_id = ANY(g.emirler) AND c.${yer}_konum_id = g."konumId"
              UNION SELECT c.id FROM stok_parti q JOIN stok_hareketi c ON c.parti_id = q.id
                     WHERE q.malzeme_id = g."malzemeId" AND q.uretim_emri_id = ANY(g.emirler) AND c.uretim_emri_id IS NULL AND c.${yer}_konum_id = g."konumId"
              ${yer === 'hedef' ? '' : `UNION SELECT c.id FROM stok_hareketi c WHERE c.is_emri_id = ANY(g.sonrakiler) AND c.kaynak_konum_id = g."konumId"
              UNION SELECT d.hareket_id FROM stok_teslim d WHERE d.is_emri_id = ANY(g.sonrakiler) AND d.durum = 'teslim' AND d.kaynak_konum_id = g."konumId"`}) i
             JOIN stok_hareketi h ON h.id = i.id`;
export interface IleriGidenIstegi { konumId: number; malzemeId: number; statuId: number | null; adimlar: readonly number[]; emirler: readonly number[]; sonrakiler: readonly number[] }
export async function ileriGidenler(db: Db, istekler: readonly IleriGidenIstegi[]): Promise<string[]> {
  if (istekler.length === 0) return [];
  const satirlar = await db.sorgu<{ miktar: string }>(
    `SELECT COALESCE((
       SELECT sum(GREATEST(y.miktar, 0)) FROM (
         SELECT sum(x.miktar) AS miktar FROM (
           SELECT h.hedef_konum_id AS yer, h.hedef_statu_id AS hal, h.miktar FROM ${ilgiliHareketler('kaynak')}
             LEFT JOIN stok_parti p ON p.id = h.parti_id LEFT JOIN stok_konum k ON k.id = h.hedef_konum_id
             LEFT JOIN LATERAL (SELECT t.is_emri_id, EXISTS (SELECT 1 FROM stok_uretim_akisi_teslimi a WHERE a.teslim_id = t.id) AS akis FROM stok_teslim t
               WHERE t.uretim_emri_id = h.uretim_emri_id AND t.kaynak_konum_id = h.kaynak_konum_id AND t.durum = 'teslim' AND t.hareket_id = h.id LIMIT 1) t ON true
            WHERE h.kaynak_konum_id = g."konumId" AND h.malzeme_id = g."malzemeId" AND h.kaynak_statu_id IS NOT DISTINCT FROM g."statuId"
              AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = 'serbest' AND h.tur IN ('cikis', 'transfer')
              AND NOT EXISTS (SELECT 1 FROM stok_hareketi r WHERE r.geri_alinan_id = h.id)
              AND (COALESCE(h.is_emri_id, t.is_emri_id) = ANY(g.sonrakiler) OR (h.tur = 'transfer' AND COALESCE(h.uretim_emri_id, p.uretim_emri_id) = ANY(g.emirler) AND (
                (h.hedef_konum_id = h.kaynak_konum_id AND h.hedef_statu_id IS DISTINCT FROM h.kaynak_statu_id)
                OR (h.hedef_konum_id <> h.kaynak_konum_id AND ((k.tur <> ALL($2::text[]) AND COALESCE(h.is_emri_id, t.is_emri_id, 0) <> ALL(g.adimlar)) OR t.akis)))))
           UNION ALL
           SELECT t.hedef_konum_id, t.statu_id, t.miktar FROM stok_teslim t LEFT JOIN stok_parti p ON p.id = t.parti_id JOIN stok_konum k ON k.id = t.hedef_konum_id
            WHERE t.durum = 'yolda' AND t.kaynak_konum_id = g."konumId" AND t.malzeme_id = g."malzemeId" AND t.statu_id IS NOT DISTINCT FROM g."statuId" AND t.kalite_durumu = 'serbest'
              AND (t.is_emri_id = ANY(g.sonrakiler) OR (COALESCE(t.uretim_emri_id, p.uretim_emri_id) = ANY(g.emirler)
                AND ((k.tur <> ALL($2::text[]) AND COALESCE(t.is_emri_id, 0) <> ALL(g.adimlar)) OR EXISTS (SELECT 1 FROM stok_uretim_akisi_teslimi a WHERE a.teslim_id = t.id))))
           UNION ALL
           SELECT h.kaynak_konum_id, h.kaynak_statu_id, -h.miktar FROM ${ilgiliHareketler('hedef')}
             LEFT JOIN stok_parti p ON p.id = h.parti_id JOIN stok_konum k ON k.id = h.kaynak_konum_id
            WHERE h.hedef_konum_id = g."konumId" AND k.tur <> ALL($2::text[]) AND h.malzeme_id = g."malzemeId" AND h.hedef_statu_id IS NOT DISTINCT FROM g."statuId"
              AND COALESCE(h.hedef_kalite_durumu, 'serbest') = 'serbest' AND h.tur = 'transfer'
              AND COALESCE(h.uretim_emri_id, p.uretim_emri_id) = ANY(g.emirler) AND NOT EXISTS (SELECT 1 FROM stok_hareketi r WHERE r.geri_alinan_id = h.id)) x
          GROUP BY x.yer, x.hal) y), 0)::text AS miktar
       FROM ROWS FROM (jsonb_to_recordset($1::jsonb) AS ("konumId" int, "malzemeId" int, "statuId" int, adimlar int[], emirler int[], sonrakiler int[])) WITH ORDINALITY
         AS g("konumId", "malzemeId", "statuId", adimlar, emirler, sonrakiler, sira) ORDER BY g.sira`, [JSON.stringify(istekler), MALZEME_YERI_TURLERI]);
  return satirlar.map((x) => x.miktar);
}
// 4826: yerden elle çıkan parça: üretim sayımının yazmadığı fire çıkışı ve hurda alanına taşıma; hurda alanından aynı yere dönen eksi
// yazılır. Geri alınan hareket sayılmaz. Yalnız serbest stoktan çıkan: ekranın istasyonda gördüğü odur. Emir hareketinkidir, elle taşıma
// emir yazmadığından partininki okunur; ikisi de yoksa emir bilinmez. baslangic: yerin ilk sorulan anı.
export interface ElleCikan { konumId: number; malzemeId: number; statuId: number | null; emirId: number | null; miktar: string; zaman: string }
export const elleCikanlar = (db: Db, yerler: readonly { konumId: number; malzemeId: number; baslangic: string }[]): Promise<ElleCikan[]> =>
  yerler.length === 0 ? Promise.resolve([]) : db.sorgu<ElleCikan>(
    `SELECT y.konum_id AS "konumId", y.malzeme_id AS "malzemeId", h.statu_id AS "statuId", COALESCE(h.uretim_emri_id, p.uretim_emri_id) AS "emirId", h.miktar::text AS miktar, ${zamanMetni('h.zaman')} AS zaman
       FROM unnest($1::int[], $2::int[], $3::timestamptz[]) AS y(konum_id, malzeme_id, baslangic)
       CROSS JOIN LATERAL (
         SELECT c.id, c.zaman, c.parti_id, c.uretim_emri_id, c.kaynak_statu_id AS statu_id, c.miktar FROM stok_hareketi c
          WHERE c.kaynak_konum_id = y.konum_id AND c.malzeme_id = y.malzeme_id AND c.zaman >= y.baslangic AND c.is_emri_id IS NULL AND COALESCE(c.kaynak_kalite_durumu, 'serbest') = 'serbest'
            AND ((c.tur = 'cikis' AND c.cikis_nedeni = 'fire') OR (c.tur = 'transfer' AND EXISTS (SELECT 1 FROM stok_konum k WHERE k.id = c.hedef_konum_id AND k.tur = 'hurda')))
         UNION ALL
         SELECT d.id, d.zaman, d.parti_id, d.uretim_emri_id, d.hedef_statu_id, -d.miktar FROM stok_hareketi d JOIN stok_konum k ON k.id = d.kaynak_konum_id AND k.tur = 'hurda'
          WHERE d.hedef_konum_id = y.konum_id AND d.malzeme_id = y.malzeme_id AND d.zaman >= y.baslangic AND d.tur = 'transfer') h
       LEFT JOIN stok_parti p ON p.id = h.parti_id
      WHERE NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      ORDER BY h.zaman, h.id`,
    [yerler.map((y) => y.konumId), yerler.map((y) => y.malzemeId), yerler.map((y) => y.baslangic)]);
// 4770 D2: verilen emirlerin `sonra` numaralı hareketten sonraki net stok değişimi, malzeme başına; konumlar arası taşıma net sıfırdır.
// İşlem sonuna ertelenmiş kısıtları (fiş, bakiye) hemen koşturur; sonraki yazmalar da ertelenmez.
export const ertelenenKisitlariKos = (db: Db): Promise<unknown> => db.sorgu('SET CONSTRAINTS ALL IMMEDIATE');
export const sonHareketNo = async (db: Db): Promise<string> => (await db.tek<{ no: string }>('SELECT COALESCE(max(id), 0)::text AS no FROM stok_hareketi'))!.no;
export const emirlerinNetDegisimi = (db: Db, emirIdleri: readonly number[], sonra: string): Promise<{ emirId: number; malzemeId: number; fark: string }[]> => db.sorgu(
  `SELECT uretim_emri_id AS "emirId", malzeme_id AS "malzemeId",
          trim_scale(sum(miktar * ((hedef_konum_id IS NOT NULL)::int - (kaynak_konum_id IS NOT NULL)::int)))::text AS fark
     FROM stok_hareketi WHERE uretim_emri_id = ANY($1::int[]) AND id > $2::bigint GROUP BY 1, 2
   HAVING sum(miktar * ((hedef_konum_id IS NOT NULL)::int - (kaynak_konum_id IS NOT NULL)::int)) <> 0 ORDER BY 1, 2`, [[...emirIdleri], sonra]);
