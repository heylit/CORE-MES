import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// 5522: lot akışına girmiş işlerin lotsuz hareketi, tutan kaydı bilinmeyen stoğu ve ürün girişi. kapsam: ailenin emirleri ve kök işleri.
export interface LotKapsami { emirler: number[]; kokler: number[] }
const dizi = (k: LotKapsami): [number[], number[]] => [k.emirler, k.kokler];
const KAPSAM = 'kapsam AS MATERIALIZED (SELECT * FROM unnest($1::int[], $2::int[]) AS t (emir, kok))';
const GERI_ALINMAMIS = 'NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)';

export const lotAkisindakiEmirler = async (db: Db, emirler: readonly number[]): Promise<number[]> => (await db.sorgu<{ id: number }>(
  'SELECT uretim_emri_id AS id FROM stok_uretim_lotu_emri WHERE uretim_emri_id = ANY($1::int[])', [[...emirler]])).map((x) => x.id);

// İşaretten sonraki, geri alınmamış lotsuz hareketler: ailenin kaç hareketi ve ilkinin kendisi. Teslim taşıması işin numarasını hareketin değil teslimin üstünde taşır.
export interface LotsuzIs { kokId: number; adet: number; tur: string; eksiOnayli: boolean; kaynakStatuId: number | null; hedefStatuId: number | null; istasyondan: boolean; elle: boolean; aciklama: string | null }
export const lotsuzHareketliIsler = (db: Db, k: LotKapsami): Promise<LotsuzIs[]> => db.sorgu(
  `WITH ${KAPSAM},
   isaret AS (SELECT k.kok, min(l.zaman) AS an FROM kapsam k JOIN stok_uretim_lotu_emri l ON l.uretim_emri_id = k.emir GROUP BY 1),
   aday AS (SELECT k.kok, h.id FROM kapsam k JOIN stok_hareketi h ON h.uretim_emri_id = k.emir
            UNION SELECT k.kok, h.id FROM kapsam k JOIN stok_teslim t ON t.uretim_emri_id = k.emir AND t.durum IN ('yolda', 'teslim') JOIN stok_hareketi h ON h.id = t.hareket_id AND h.uretim_emri_id IS NULL),
   lotsuz AS (SELECT a.kok, h.* FROM aday a JOIN isaret i ON i.kok = a.kok JOIN stok_hareketi h ON h.id = a.id
               WHERE h.zaman >= i.an AND h.tur <> 'geri_alma' AND h.parti_id IS NULL AND h.hedef_parti_id IS NULL AND ${GERI_ALINMAMIS})
   SELECT DISTINCT ON (h.kok) h.kok AS "kokId", (count(*) OVER (PARTITION BY h.kok))::int AS adet, h.tur, h.onayli_eksi AS "eksiOnayli", h.kaynak_statu_id AS "kaynakStatuId", h.hedef_statu_id AS "hedefStatuId",
          COALESCE(y.tur = 'istasyon', false) AS istasyondan, h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.is_emri_id IS NULL AS elle, h.aciklama
     FROM lotsuz h LEFT JOIN stok_konum y ON y.id = h.kaynak_konum_id ORDER BY h.kok, h.id`, dizi(k));

// Ürün kartına bu işlerden giren: geri alınmamış girişler ve hâlden ürüne geçişler. Sevk, numune ve sonraki kalite kararı girişi değiştirmez.
export interface UrunGirisi { kokId: number; giren: string; sartli: string }
export const urunGirisleri = (db: Db, k: LotKapsami & { urunler: number[] }): Promise<UrunGirisi[]> => db.sorgu(
  `SELECT x.kok AS "kokId", COALESCE(sum(x.m), 0)::text AS giren, COALESCE(sum(x.m) FILTER (WHERE x.kalite = 'sartli'), 0)::text AS sartli
     FROM (SELECT k.kok, y.m, y.kalite
             FROM unnest($1::int[], $2::int[], $3::int[]) AS k (emir, kok, urun) JOIN stok_hareketi h ON h.uretim_emri_id = k.emir AND h.malzeme_id = k.urun
             CROSS JOIN LATERAL (VALUES (h.hedef_konum_id, h.hedef_statu_id, h.miktar, h.hedef_kalite_durumu), (h.kaynak_konum_id, h.kaynak_statu_id, -h.miktar, h.kaynak_kalite_durumu)) AS y (konum, statu, m, kalite)
            WHERE h.tur IN ('giris', 'transfer') AND (h.kaynak_konum_id IS NULL OR h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id)
              AND y.konum IS NOT NULL AND y.statu IS NULL AND ${GERI_ALINMAMIS}) x GROUP BY 1`, [k.emirler, k.kokler, k.urunler]);

// Fasondan reddedilmiş parça dönmüş işler (hâli değişmeden).
export const fasonRediDonenIsler = async (db: Db, k: LotKapsami): Promise<number[]> => (await db.sorgu<{ kok: number }>(
  `WITH ${KAPSAM} SELECT DISTINCT k.kok FROM kapsam k JOIN stok_hareketi h ON h.uretim_emri_id = k.emir
    WHERE h.kaynak_kalite_durumu = 'red' AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND h.hedef_konum_id IS NOT NULL AND h.aciklama LIKE 'Fason dönüşü%'`, dizi(k))).map((x) => x.kok);

// İşlerin sıfırdan farklı stok satırları. Lotlu satır lotun işiyle bağlanır; lotsuz satır yalnız kararı bekleyen ya da reddedilense, bir de lotlu satırın
// ters işaretlisiyse alınır ve oraya lotsuz yazan işle bağlanır (birden çok iş olabilir).
export interface SayacSatiri {
  id: number; kokId: number; malzemeId: number; konumId: number; statuId: number | null; eksi: boolean; kalite: string; lotEmriId: number | null; lotlu: boolean; kayitli: boolean; ilkGiris: string;
}
export const lotSayaciSatirlari = (db: Db, k: LotKapsami): Promise<SayacSatiri[]> => db.sorgu(
  `WITH ${KAPSAM},
   lotlu AS MATERIALIZED (
     SELECT b.*, k.kok, k.emir, r.hatali_kaydi_id IS NOT NULL AS kayitli
       FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
       JOIN kapsam k ON k.emir = COALESCE(r.uretim_emri_id, p.uretim_emri_id) WHERE b.miktar <> 0),
   yer AS (SELECT DISTINCT malzeme_id, konum_id, COALESCE(statu_id, 0) AS statu, sign(miktar) AS yon FROM lotlu),
   aday AS MATERIALIZED (
     SELECT b.*, COALESCE(b.statu_id, 0) AS statu FROM stok_bakiye b WHERE b.parti_id IS NULL AND b.miktar <> 0 AND (b.kalite_durumu IN ('karar_bekliyor', 'red')
        OR (b.malzeme_id, b.konum_id, COALESCE(b.statu_id, 0), -sign(b.miktar)) IN (SELECT malzeme_id, konum_id, statu, yon FROM yer))),
   net AS MATERIALIZED (
     SELECT k.kok, h.malzeme_id, y.konum, COALESCE(y.statu, 0) AS statu, COALESCE(y.kalite, 'serbest') AS kalite, sum(y.m) AS m
       FROM stok_hareketi h LEFT JOIN stok_hareketi a ON a.id = h.geri_alinan_id JOIN kapsam k ON k.emir = COALESCE(h.uretim_emri_id, a.uretim_emri_id)
       CROSS JOIN LATERAL (VALUES (h.hedef_konum_id, h.hedef_statu_id, h.hedef_kalite_durumu, h.miktar), (h.kaynak_konum_id, h.kaynak_statu_id, h.kaynak_kalite_durumu, -h.miktar)) AS y (konum, statu, kalite, m)
      WHERE h.malzeme_id IN (SELECT malzeme_id FROM aday) AND h.parti_id IS NULL AND h.hedef_parti_id IS NULL AND y.konum IS NOT NULL GROUP BY 1, 2, 3, 4, 5),
   bag AS (
     SELECT a.id, n.kok FROM aday a JOIN net n ON n.malzeme_id = a.malzeme_id AND n.konum = a.konum_id AND n.statu = a.statu AND n.kalite = a.kalite_durumu AND sign(n.m) = sign(a.miktar))
   SELECT l.id::int AS id, l.kok AS "kokId", l.malzeme_id AS "malzemeId", l.konum_id AS "konumId", l.statu_id AS "statuId", l.miktar < 0 AS eksi, l.kalite_durumu AS kalite, l.emir AS "lotEmriId", true AS lotlu, l.kayitli,
          ${zamanMetni('l.ilk_giris')} AS "ilkGiris" FROM lotlu l
   UNION ALL
   SELECT a.id::int, b.kok, a.malzeme_id, a.konum_id, a.statu_id, a.miktar < 0, a.kalite_durumu, NULL, false, false, ${zamanMetni('a.ilk_giris')} FROM bag b JOIN aday a ON a.id = b.id
   ORDER BY 1, 2`, dizi(k));

// Kararı lota yazılmamış açık üretim lotları; hangisinin hatalı parça lotu olduğu numaranın ekinden okunur.
export interface KararsizLot { kokId: number; lotNo: string; kayitId: number | null }
export const kararsizLotlar = (db: Db, k: LotKapsami): Promise<KararsizLot[]> => db.sorgu(
  `WITH ${KAPSAM} SELECT k.kok AS "kokId", r.lot_no AS "lotNo", r.hatali_kaydi_id AS "kayitId" FROM kapsam k JOIN stok_refakat_partisi r ON r.uretim_emri_id = k.emir
    WHERE r.lot_no IS NOT NULL AND r.kalite_karari IS NULL AND r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL ORDER BY r.id`, dizi(k));
