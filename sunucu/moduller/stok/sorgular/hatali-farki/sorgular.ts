import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { KARSILIK_ONEKI, SAYIM_FARKI_ONEKI } from '../../hatali-farki-kurallar.ts';

const GERI_ALINMAMIS = 'NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)';

// 5395: hatalı lotun partilerine başka lottan giren eksi çıkan pay ile geri alınmamış çıkışlar, malzeme ve statü başına. Karşılık taşıması
// ayrılan pay değildir, sayımın düzeltmesidir.
export interface HataliPayHareketi { malzemeId: number; statuId: number | null; beklenen: string; cikis: string; cikisTarihi: string | null }
export const hataliPayHareketleri = (db: Db, lotId: number): Promise<HataliPayHareketi[]> =>
  db.sorgu(`WITH p AS (SELECT id FROM stok_parti WHERE refakat_partisi_id = $1),
    s AS (
      SELECT h.malzeme_id AS m, h.hedef_statu_id AS s, h.miktar AS beklenen, 0 AS cikis, NULL::timestamptz AS zaman FROM stok_hareketi h
       WHERE h.hedef_parti_id IN (SELECT id FROM p) AND h.parti_id NOT IN (SELECT id FROM p) AND h.tur <> 'geri_alma' AND ${GERI_ALINMAMIS} AND NOT starts_with(COALESCE(h.aciklama, ''), $2)
      UNION ALL
      SELECT h.malzeme_id, h.kaynak_statu_id, -h.miktar, 0, NULL FROM stok_hareketi h
       WHERE h.parti_id IN (SELECT id FROM p) AND h.hedef_parti_id NOT IN (SELECT id FROM p) AND h.tur <> 'geri_alma' AND ${GERI_ALINMAMIS} AND NOT starts_with(COALESCE(h.aciklama, ''), $2)
      UNION ALL
      SELECT h.malzeme_id, h.kaynak_statu_id, 0, h.miktar, h.zaman FROM stok_hareketi h WHERE h.parti_id IN (SELECT id FROM p) AND h.tur = 'cikis' AND ${GERI_ALINMAMIS})
    SELECT m AS "malzemeId", s AS "statuId", sum(beklenen)::text AS beklenen, sum(cikis)::text AS cikis, to_char(max(zaman) AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY') AS "cikisTarihi"
      FROM s GROUP BY m, s ORDER BY m, s`, [lotId, KARSILIK_ONEKI]);

// Hatalı lotun ayrıldığı lot ve onun sonraki numaraları.
const UST_ZINCIRI = `z(id) AS (
      SELECT ust_refakat_partisi_id FROM stok_uretim_lotu_soyu WHERE alt_refakat_partisi_id = $1 AND tur = 'karantina'
      UNION SELECT r.birlestigi_refakat_partisi_id FROM z JOIN stok_refakat_partisi r ON r.id = z.id WHERE r.birlestigi_refakat_partisi_id IS NOT NULL)`;
// Aynı sayımda üst lota ters yönde yazılan farklar. Bir sayımın bütün satırları tek işlemde yazılır: onaya giden farkın sayım zamanı ile
// doğrudan yazılan hareketin zamanı aynıdır.
export interface SayimKarsiligiHam {
  hataliHareketId: number; hataliMiktar: string; fazla: boolean; hareketId: number; malzemeId: number; statuId: number | null; konumId: number; kalite: KaliteDurumu; miktar: string; kullanilan: string;
}
export const sayimKarsiliklari = (db: Db, lotId: number): Promise<SayimKarsiligiHam[]> =>
  db.sorgu(`WITH RECURSIVE ${UST_ZINCIRI},
    p AS (SELECT id, refakat_partisi_id = $1 AS hatali FROM stok_parti WHERE refakat_partisi_id = $1 OR refakat_partisi_id IN (SELECT id FROM z)),
    s AS (
      SELECT h.id, p.hatali, h.tur, h.miktar, h.malzeme_id AS malzeme, COALESCE(h.hedef_konum_id, h.kaynak_konum_id) AS konum, COALESCE(h.hedef_statu_id, h.kaynak_statu_id) AS statu,
             COALESCE(h.hedef_kalite_durumu, h.kaynak_kalite_durumu, 'serbest') AS kalite, COALESCE(f.sayim_zamani, h.zaman) AS zaman, COALESCE(f.sayan_kisi_id, h.kisi_id) AS sayan
        FROM stok_hareketi h JOIN p ON p.id = h.parti_id LEFT JOIN stok_sayim_farki f ON f.hareket_id = h.id
       WHERE h.tur IN ('sayim_fazla', 'sayim_eksik') AND COALESCE(f.kaynak, 'sayim') = 'sayim' AND ${GERI_ALINMAMIS})
    SELECT a.id::int AS "hataliHareketId", a.miktar::text AS "hataliMiktar", a.tur = 'sayim_fazla' AS fazla, k.id::int AS "hareketId", k.malzeme AS "malzemeId", k.statu AS "statuId", k.konum AS "konumId", k.kalite,
           k.miktar::text AS miktar,
           (SELECT COALESCE(sum(t.miktar), 0) FROM stok_hareketi t WHERE t.malzeme_id = k.malzeme AND t.tur = 'transfer' AND t.id > k.id AND starts_with(t.aciklama, $2::text || k.id || ' '))::text AS kullanilan
      FROM s a JOIN s k ON a.hatali AND NOT k.hatali AND a.tur <> k.tur AND a.malzeme = k.malzeme AND a.konum = k.konum AND a.statu IS NOT DISTINCT FROM k.statu AND a.zaman = k.zaman AND a.sayan = k.sayan
     ORDER BY a.id DESC, k.id`, [lotId, KARSILIK_ONEKI]);
// Hatalı lotta eksik yazılan parçanın son durduğu yer.
export const sonEksikYeri = (db: Db, lotId: number, malzemeId: number, statuId: number | null): Promise<{ konumId: number; kalite: KaliteDurumu; partiId: number } | null> =>
  db.tek(`SELECT h.kaynak_konum_id AS "konumId", COALESCE(h.kaynak_kalite_durumu, 'serbest') AS kalite, h.parti_id::int AS "partiId" FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id
     WHERE p.refakat_partisi_id = $1 AND h.malzeme_id = $2 AND h.kaynak_statu_id IS NOT DISTINCT FROM $3::int AND h.tur IN ('sayim_eksik', 'cikis') AND ${GERI_ALINMAMIS} ORDER BY h.id DESC LIMIT 1`, [lotId, malzemeId, statuId]);

// Hareket, kararı verilmiş ya da bölünmüş hatalı lotun karardan önceki sayımı ya da çıkışı mı; ya da kararda karşılık sayılmış mı.
export const kararlaKapandiMi = async (db: Db, h: { id: number; tur: string; malzemeId: number; partiId: number | null }): Promise<boolean> =>
  h.partiId !== null && (await db.tek<{ v: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
              WHERE h.id = $1 AND h.tur IN ('sayim_fazla', 'sayim_eksik', 'cikis') AND (h.zaman <= r.kalite_karari_zamani OR r.durum = 'iptal')
                AND EXISTS (SELECT 1 FROM stok_uretim_lotu_soyu s WHERE s.alt_refakat_partisi_id = r.id AND s.tur = 'karantina'))
         OR EXISTS (SELECT 1 FROM stok_hareketi t WHERE t.malzeme_id = $2 AND t.tur = 'transfer' AND t.id > $1 AND starts_with(t.aciklama, $3::text || $1 || ' ')) AS v`, [h.id, h.malzemeId, KARSILIK_ONEKI]))!.v;
// Bekleyen fark sayıldıktan sonra aynı kökten bir hatalı lotun farkı aynı yerde kararla düzeltildiyse fark artık başka bir hâli anlatır.
export const hataliFarkiDuzeldiMi = async (db: Db, f: { konumId: number; malzemeId: number; partiId: number | null; statuId: number | null; sonHareketId: number }): Promise<boolean> =>
  f.partiId !== null && (await db.tek<{ v: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM stok_parti fp JOIN stok_refakat_partisi fr ON fr.id = fp.refakat_partisi_id
        JOIN stok_refakat_partisi r ON COALESCE(r.kok_refakat_partisi_id, r.id) = COALESCE(fr.kok_refakat_partisi_id, fr.id)
        JOIN stok_parti p ON p.refakat_partisi_id = r.id AND p.malzeme_id = $2 JOIN stok_hareketi h ON h.parti_id = p.id
       WHERE fp.id = $1 AND h.id > $3 AND h.tur IN ('sayim_fazla', 'sayim_eksik') AND starts_with(h.aciklama, $4)
         AND COALESCE(h.hedef_konum_id, h.kaynak_konum_id) = $5 AND COALESCE(h.hedef_statu_id, h.kaynak_statu_id) IS NOT DISTINCT FROM $6) AS v`,
    [f.partiId, f.malzemeId, f.sonHareketId, SAYIM_FARKI_ONEKI, f.konumId, f.statuId]))!.v;
