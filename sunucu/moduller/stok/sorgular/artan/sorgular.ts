import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// 4985: bitmiş işten artan işlenmiş parça ve onayla başka işe geçişi.
export interface ArtanYeri { malzemeId: number; konumId: number; partiId: number | null; statuId: number; kaliteDurumu: KaliteDurumu }
type Uc = Pick<ArtanYeri, 'konumId' | 'partiId' | 'statuId' | 'kaliteDurumu'>;
export interface ArtanHareketiHam {
  malzemeId: number; uretimEmriId: number | null; miktar: string; eksi: boolean; kaynak: Uc | null; hedef: Uc | null; yeniEmirId: number | null;
}
// Malzemelerin hâlli satırlarına dokunan hareketler yazılış sırasıyla, lotu bir emrin olmayan uçlarıyla; geri alınan hareket ile geri alması birlikte
// çıkarılır. Devir, son hareketinin arkasındadır: kaynak ve hedefi aynı satır, uretimEmriId eski, yeniEmirId yeni iş. Yoldaki teslim en sondadır.
// Yalnız canlı operasyonlar okunur: stokta parçası ya da onaylı eksisi olanlar ve iş yazılmadan oraya geçen parçanın geldiği operasyonlar. Ötekilerde
// artan olamaz; malzemenin yıllarca biriken geçmişi her istekte taşınmaz.
const UC = (konum: string, parti: string, statu: string, kalite: string, emirli: string, canli = statu): string =>
  `CASE WHEN ${konum} IS NOT NULL AND ${canli} IS NOT NULL AND ${emirli} IS NULL THEN json_build_object('konumId', ${konum}, 'partiId', ${parti}, 'statuId', ${statu}, 'kaliteDurumu', COALESCE(${kalite}, 'serbest')) END`;
export const artanHareketleri = (db: Db, malzemeIdler: readonly number[]): Promise<ArtanHareketiHam[]> =>
  db.sorgu(
    `WITH RECURSIVE canli(malzeme, statu) AS (
       SELECT x.* FROM (
         SELECT b.malzeme_id, b.statu_id FROM stok_bakiye b WHERE b.malzeme_id = ANY($1::int[]) AND b.statu_id IS NOT NULL AND b.miktar <> 0
         UNION SELECT h.malzeme_id, h.kaynak_statu_id FROM stok_hareketi h WHERE h.malzeme_id = ANY($1::int[]) AND h.onayli_eksi AND h.kaynak_statu_id IS NOT NULL) x
       UNION
       SELECT h.malzeme_id, h.kaynak_statu_id FROM canli c JOIN stok_hareketi h ON h.malzeme_id = c.malzeme AND h.hedef_statu_id = c.statu
        WHERE h.uretim_emri_id IS NULL AND h.kaynak_statu_id <> h.hedef_statu_id)
     SELECT a.malzeme AS "malzemeId", a.emir AS "uretimEmriId", a.m::text AS miktar, a.eksi, a.kaynak, a.hedef, a.yeni AS "yeniEmirId" FROM (
       SELECT h.id AS sira, 0 AS devir, h.malzeme_id AS malzeme, h.uretim_emri_id AS emir, h.miktar AS m, h.onayli_eksi AS eksi, NULL::int AS yeni,
              ${UC('h.kaynak_konum_id', 'h.parti_id', 'h.kaynak_statu_id', 'h.kaynak_kalite_durumu', 'p.uretim_emri_id', 'ck.statu')} AS kaynak,
              ${UC('h.hedef_konum_id', 'COALESCE(h.hedef_parti_id, h.parti_id)', 'h.hedef_statu_id', 'h.hedef_kalite_durumu', 'COALESCE(q.uretim_emri_id, CASE WHEN h.hedef_parti_id IS NULL THEN p.uretim_emri_id END)', 'ch.statu')} AS hedef
         FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id LEFT JOIN stok_parti q ON q.id = h.hedef_parti_id
              LEFT JOIN canli ck ON ck.malzeme = h.malzeme_id AND ck.statu = h.kaynak_statu_id LEFT JOIN canli ch ON ch.malzeme = h.malzeme_id AND ch.statu = h.hedef_statu_id
        WHERE h.malzeme_id = ANY($1::int[]) AND (ck.statu IS NOT NULL OR ch.statu IS NOT NULL) AND h.geri_alinan_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
       UNION ALL
       SELECT v.son_hareket_id, v.id, v.malzeme_id, v.eski_emir_id, v.miktar, false, v.yeni_emir_id, y.uc, y.uc
         FROM stok_artan_devri v CROSS JOIN LATERAL (SELECT ${UC('v.konum_id', 'v.parti_id', 'v.statu_id', 'v.kalite_durumu', 'NULL::int')} AS uc) y JOIN canli c ON c.malzeme = v.malzeme_id AND c.statu = v.statu_id
        WHERE v.malzeme_id = ANY($1::int[])
       UNION ALL
       SELECT NULL, t.id, t.malzeme_id, t.uretim_emri_id, t.miktar, false, NULL,
              ${UC('t.kaynak_konum_id', 't.parti_id', 't.statu_id', 't.kalite_durumu', 'p.uretim_emri_id')}, NULL
         FROM stok_teslim t LEFT JOIN stok_parti p ON p.id = t.parti_id WHERE t.malzeme_id = ANY($1::int[]) AND t.durum = 'yolda' AND t.statu_id IS NOT NULL) a
      WHERE a.kaynak IS NOT NULL OR a.hedef IS NOT NULL
      ORDER BY a.sira NULLS LAST, a.devir`, [malzemeIdler]);

// Kullanılabilir hâlli satırlar; malzeme verilmezse bütün malzemeler. serbest: yoldaki teslim düşülmüş. Yolda, fasonda, sevk kutusunda ve hurda alanında
// duran parça verilemez. ortulenler: lotsuz serbest satırda bir emrin eksisinin gizlediği parça; satır onunla okunur, bakiyesi sıfırsa da gelir.
export interface OrtulenParca { malzemeId: number; konumId: number; statuId: number; miktar: string }
export interface ArtanSatirHam extends ArtanYeri { konumKod: string; konumTuru: string; lotNo: string | null; uretimLotuId: number | null; lotRevizyonu: number | null; partiEmriId: number | null; serbest: string }
export const halliSatirlar = (db: Db, malzemeIdler: readonly number[] | null, ortulenler: readonly OrtulenParca[] = []): Promise<ArtanSatirHam[]> =>
  db.sorgu(
    `SELECT x.* FROM (
       SELECT b.malzeme_id AS "malzemeId", b.konum_id AS "konumId", k.kod AS "konumKod", k.tur AS "konumTuru", b.parti_id::int AS "partiId", p.lot_no AS "lotNo", p.uretim_emri_id AS "partiEmriId",
              (SELECT r.id FROM stok_refakat_partisi r WHERE r.id = p.refakat_partisi_id AND r.lot_no IS NOT NULL) AS "uretimLotuId",
              (SELECT r.rota_revizyonu_id FROM stok_refakat_partisi r WHERE r.id = p.refakat_partisi_id AND r.lot_no IS NOT NULL) AS "lotRevizyonu",
              b.statu_id AS "statuId", b.kalite_durumu AS "kaliteDurumu", b.ilk_giris, b.id,
              (b.miktar - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                                    AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id = b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0))::text AS serbest
         FROM (SELECT y.malzeme_id, y.konum_id, y.parti_id, y.statu_id, y.kalite_durumu, sum(y.miktar) AS miktar, min(y.ilk_giris) AS ilk_giris, min(y.id) AS id FROM (
                 SELECT s.malzeme_id, s.konum_id, s.parti_id, s.statu_id, s.kalite_durumu, s.miktar, s.ilk_giris, s.id FROM stok_bakiye s
                  WHERE s.statu_id IS NOT NULL AND s.kalite_durumu IN ('serbest', 'sartli') AND ($1::int[] IS NULL OR s.malzeme_id = ANY($1::int[]))
                 UNION ALL
                 SELECT o.malzeme, o.konum, NULL, o.statu, 'serbest', o.miktar, NULL, NULL FROM unnest($2::int[], $3::int[], $4::int[], $5::numeric[]) AS o(malzeme, konum, statu, miktar)) y
                GROUP BY 1, 2, 3, 4, 5) b
         JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id WHERE b.miktar > 0) x
      WHERE x.serbest::numeric > 0 ORDER BY x."malzemeId", x."statuId", x.ilk_giris, x.id`,
    [malzemeIdler === null ? null : [...malzemeIdler], ortulenler.map((o) => o.malzemeId), ortulenler.map((o) => o.konumId), ortulenler.map((o) => o.statuId), ortulenler.map((o) => o.miktar)]);
// Satırın lotu; işin kendi adına açılmamış ya da olmayan kartta ikisi de boştur.
export const partininLotu = async (db: Db, partiId: number): Promise<{ partiEmriId: number | null; lotRevizyonu: number | null }> => await db.tek<{ partiEmriId: number | null; lotRevizyonu: number | null }>(
  `SELECT p.uretim_emri_id AS "partiEmriId", r.rota_revizyonu_id AS "lotRevizyonu"
     FROM stok_parti p LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id AND r.lot_no IS NOT NULL WHERE p.id = $1`, [partiId]) ?? { partiEmriId: null, lotRevizyonu: null };
// Hâlli parçası lotsuz eksiye düşmüş malzemeler: artan yalnız bunlarda gizlenebilir.
export const halliEksiliMalzemeler = async (db: Db): Promise<number[]> => (await db.sorgu<{ m: number }>(
  'SELECT DISTINCT malzeme_id AS m FROM stok_hareketi WHERE onayli_eksi AND parti_id IS NULL AND kaynak_statu_id IS NOT NULL ORDER BY 1')).map((x) => x.m);

export interface DevirYeni extends ArtanYeri { miktar: string; eskiEmirId: number; yeniEmirId: number; geriAlinanId?: number; kisiId: number }
export const artanDevriYaz = async (db: Db, d: DevirYeni): Promise<number> => (await db.tek<{ id: number }>(
  `INSERT INTO stok_artan_devri (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, eski_emir_id, yeni_emir_id, son_hareket_id, geri_alinan_id, kisi_id)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, (SELECT max(id) FROM stok_hareketi WHERE malzeme_id = $1), $9, $10) RETURNING id`,
  [d.malzemeId, d.konumId, d.partiId, d.statuId, d.kaliteDurumu, d.miktar, d.eskiEmirId, d.yeniEmirId, d.geriAlinanId ?? null, d.kisiId]))!.id;
export interface DevirHam extends ArtanYeri {
  id: number; konumKod: string; lotNo: string | null; miktar: string; eskiEmirId: number; yeniEmirId: number; kisiId: number; zaman: string; geriAlinanId: number | null; geriAlindi: boolean;
}
const DEVIR_SECIMI = `SELECT v.id, v.malzeme_id AS "malzemeId", v.konum_id AS "konumId", k.kod AS "konumKod", v.parti_id::int AS "partiId", p.lot_no AS "lotNo", v.statu_id AS "statuId",
         v.kalite_durumu AS "kaliteDurumu", v.miktar::text AS miktar, v.eski_emir_id AS "eskiEmirId", v.yeni_emir_id AS "yeniEmirId", v.kisi_id AS "kisiId",
         ${zamanMetni('v.zaman')} AS zaman, v.geri_alinan_id AS "geriAlinanId", EXISTS (SELECT 1 FROM stok_artan_devri g WHERE g.geri_alinan_id = v.id) AS "geriAlindi"
    FROM stok_artan_devri v JOIN stok_konum k ON k.id = v.konum_id LEFT JOIN stok_parti p ON p.id = v.parti_id`;
export const artanDevriBul = (db: Db, id: number): Promise<DevirHam | null> => db.tek(`${DEVIR_SECIMI} WHERE v.id = $1`, [id]);
// Geri alınmamış devirler, en yenisi önce.
export const sonArtanDevirleri = (db: Db, adet: number): Promise<DevirHam[]> => db.sorgu(
  `${DEVIR_SECIMI} WHERE v.geri_alinan_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_artan_devri g WHERE g.geri_alinan_id = v.id) ORDER BY v.id DESC LIMIT $1`, [adet]);

// Başka işten verilmiş, geri alınmamış parçanın hâlleri: artan devri ve numaralı lotun bağlanması. Tüketilen de sayılır: sayımı geri alınırsa parça o
// hâle döner.
export const verilmisParcaHalleri = async (db: Db, uretimEmriId: number): Promise<{ statuId: number; lotla: boolean }[]> => db.sorgu<{ statuId: number; lotla: boolean }>(
  `SELECT v.statu_id AS "statuId", false AS lotla FROM stok_artan_devri v
    WHERE v.yeni_emir_id = $1 AND v.geri_alinan_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_artan_devri g WHERE g.geri_alinan_id = v.id)
   UNION
   SELECT h.hedef_statu_id, true FROM stok_parti q JOIN stok_uretim_lotu_soyu y ON y.alt_refakat_partisi_id = q.refakat_partisi_id AND y.tur = 'devir'
     JOIN stok_parti p ON p.refakat_partisi_id = y.ust_refakat_partisi_id JOIN stok_hareketi h ON h.parti_id = p.id AND h.hedef_parti_id = q.id
    WHERE q.uretim_emri_id = $1 AND p.uretim_emri_id IS DISTINCT FROM $1 AND h.hedef_statu_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [uretimEmriId]);

// Bu işlere başka işten gelmiş ya da bu işlerden başka işe verilmiş parça: numaralı lotun bağlanması (lotId: bağlanan lotun kendisi, yeniLotId: yeni işteki lotu) ve artan devri.
// Lotun birden çok malzemesi olabilir; adet lotundur, artan devrinde bilinmez.
export interface IsDeviriHam { devir: string; eskiEmirId: number; yeniEmirId: number; lotId: number | null; yeniLotId: number | null; soyMiktari: string | null; adet: number | null; malzemeId: number; statuId: number | null; miktar: string }
export const isDevirleri = (db: Db, emirler: readonly number[]): Promise<IsDeviriHam[]> => db.sorgu(
  `SELECT 'artan:' || v.id AS devir, v.eski_emir_id AS "eskiEmirId", v.yeni_emir_id AS "yeniEmirId", NULL::int AS "lotId", NULL::int AS "yeniLotId", NULL::text AS "soyMiktari", NULL::int AS adet, v.malzeme_id AS "malzemeId", v.statu_id AS "statuId", v.miktar::text AS miktar
     FROM stok_artan_devri v
    WHERE (v.yeni_emir_id = ANY($1::int[]) OR v.eski_emir_id = ANY($1::int[])) AND v.geri_alinan_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_artan_devri g WHERE g.geri_alinan_id = v.id)
   UNION ALL
   SELECT 'lot:' || y.id, u.uretim_emri_id, a.uretim_emri_id, u.id, a.id, y.miktar::text, a.adet, h.malzeme_id, h.hedef_statu_id, sum(h.miktar)::text
     FROM stok_refakat_partisi a JOIN stok_uretim_lotu_soyu y ON y.alt_refakat_partisi_id = a.id AND y.tur = 'devir' JOIN stok_refakat_partisi u ON u.id = y.ust_refakat_partisi_id AND u.birlestigi_refakat_partisi_id = a.id
     JOIN stok_parti p ON p.refakat_partisi_id = u.id JOIN stok_parti q ON q.refakat_partisi_id = a.id JOIN stok_hareketi h ON h.parti_id = p.id AND h.hedef_parti_id = q.id
    WHERE (a.uretim_emri_id = ANY($1::int[]) OR u.uretim_emri_id = ANY($1::int[])) AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
    GROUP BY y.id, u.id, a.id, h.malzeme_id, h.hedef_statu_id ORDER BY 1, 8`, [[...emirler]]);
// İş bölününce lotun partilere geçen kısımları, bölme sırasıyla: kok, verilen lot; ust, bölünen; miktar, kısma geçen.
export const baskaIseBolunenler = (db: Db, lotlar: readonly number[]): Promise<{ kok: number; ust: number; alt: number; ustEmirId: number; emirId: number; miktar: string }[]> => db.sorgu(
  `WITH RECURSIVE k AS (
     SELECT r.id AS kok, NULL::int AS ust, r.id AS alt, NULL::int AS ust_emir, r.uretim_emri_id AS emir, NULL::numeric AS miktar, 0 AS derinlik FROM stok_refakat_partisi r WHERE r.id = ANY($1::int[])
     UNION ALL
     SELECT k.kok, k.alt, a.id, k.emir, a.uretim_emri_id, y.miktar, k.derinlik + 1
       FROM k JOIN stok_uretim_lotu_soyu y ON y.ust_refakat_partisi_id = k.alt AND y.tur = 'bolme' JOIN stok_refakat_partisi a ON a.id = y.alt_refakat_partisi_id)
   SELECT kok, ust, alt, ust_emir AS "ustEmirId", emir AS "emirId", miktar::text AS miktar FROM k WHERE ust IS NOT NULL ORDER BY derinlik, alt`, [[...lotlar]]);

// Onay isteği iş, malzeme ve operasyon başına bir kez açıktır; açık olan varsa null döner.
export interface ArtanIstegiHam { id: number; uretimEmriId: number; malzemeId: number; statuId: number; zaman: string }
export const artanIstegiAc = async (db: Db, x: { uretimEmriId: number; malzemeId: number; statuId: number; kisiId: number }): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `INSERT INTO stok_artan_istegi (uretim_emri_id, malzeme_id, statu_id, kisi_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT (uretim_emri_id, malzeme_id, statu_id) WHERE kapandi IS NULL DO NOTHING RETURNING id`, [x.uretimEmriId, x.malzemeId, x.statuId, x.kisiId]))?.id ?? null;
const ISTEK_SECIMI = `SELECT id, uretim_emri_id AS "uretimEmriId", malzeme_id AS "malzemeId", statu_id AS "statuId", ${zamanMetni('zaman')} AS zaman FROM stok_artan_istegi WHERE kapandi IS NULL`;
export const emirlerinAcikArtanIstekleri = (db: Db, emirler: readonly number[]): Promise<ArtanIstegiHam[]> =>
  db.sorgu(`${ISTEK_SECIMI} AND uretim_emri_id = ANY($1::int[]) ORDER BY id`, [[...emirler]]);
export const malzemelerinAcikArtanIstekleri = (db: Db, malzemeler: readonly number[]): Promise<ArtanIstegiHam[]> =>
  db.sorgu(`${ISTEK_SECIMI} AND malzeme_id = ANY($1::int[]) ORDER BY id`, [[...malzemeler]]);
export const artanIstegiKapat = async (db: Db, idler: readonly number[]): Promise<void> => {
  await db.sorgu('UPDATE stok_artan_istegi SET kapandi = now() WHERE id = ANY($1::int[]) AND kapandi IS NULL', [[...idler]]);
};
