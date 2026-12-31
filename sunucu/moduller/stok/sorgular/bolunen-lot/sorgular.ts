import type { Db } from '#cekirdek/db.ts';

// İşlerin parçası bölünebilecek numaralı lotları: açık, birleşmemiş, hatalı kaydına bağlı olmayan.
export const islerinAcikLotlari = async (db: Db, emirler: readonly number[]): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = ANY($1::int[]) AND lot_no IS NOT NULL AND durum = 'acik'
        AND birlestigi_refakat_partisi_id IS NULL AND hatali_kaydi_id IS NULL ORDER BY id`, [emirler])).map((x) => x.id);

// İşlerin lotlarına dışarıdan geçen, geri dönen düşülmüş; malzeme ve statü başına. Kendi içindeki, işlenen ve hurdaya giden sayılmaz.
export const lotlaraGecen = (db: Db, emirler: readonly number[]): Promise<{ malzemeId: number; statuId: number | null; miktar: string }[]> =>
  db.sorgu(
    `WITH p AS (SELECT p.id FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE r.uretim_emri_id = ANY($1::int[]) AND r.lot_no IS NOT NULL)
     SELECT x.malzeme_id AS "malzemeId", x.statu_id AS "statuId", sum(x.miktar)::text AS miktar FROM (
       SELECT h.malzeme_id, h.hedef_statu_id AS statu_id, h.miktar FROM stok_hareketi h
        WHERE h.tur IN ('transfer', 'geri_alma') AND h.hedef_parti_id IN (SELECT id FROM p) AND h.parti_id IS NOT NULL AND h.parti_id NOT IN (SELECT id FROM p)
          AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id
       UNION ALL
       SELECT h.malzeme_id, h.kaynak_statu_id, -h.miktar FROM stok_hareketi h
        WHERE h.tur IN ('transfer', 'geri_alma') AND h.parti_id IN (SELECT id FROM p) AND h.hedef_parti_id IS NOT NULL AND h.hedef_parti_id NOT IN (SELECT id FROM p)
          AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id) x
      GROUP BY x.malzeme_id, x.statu_id`, [emirler]);

// 5795: işlerin, lotlarına geçmeden başka işin lotundan işlediği parça (kırmızı ve karar bekleyen), geri alınan düşülmüş; malzeme ve statü başına.
export const baskaLottanIslenen = (db: Db, emirler: readonly number[]): Promise<{ malzemeId: number; statuId: number; miktar: string }[]> =>
  db.sorgu(
    `SELECT h.malzeme_id AS "malzemeId", y.statu AS "statuId", sum(y.m)::text AS miktar
       FROM stok_hareketi h CROSS JOIN LATERAL (VALUES (h.parti_id, h.kaynak_statu_id, h.miktar, h.tur <> 'geri_alma'),
              (COALESCE(h.hedef_parti_id, h.parti_id), h.hedef_statu_id, -h.miktar, h.tur = 'geri_alma')) AS y(parti, statu, m, sayilir)
       JOIN stok_parti p ON p.id = y.parti JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE h.uretim_emri_id = ANY($1::int[]) AND y.sayilir AND y.statu IS NOT NULL AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id
        AND r.lot_no IS NOT NULL AND r.hatali_kaydi_id IS NULL AND r.uretim_emri_id <> ALL($1::int[])
      GROUP BY 1, 2`, [emirler]);

// Hatalı ayrılan parçaların payı hangi işin lotundan alındı; bölünen hatalı lotta zincirin başındaki ayırma.
export const ayrilanPayKaynaklari = (db: Db, kayitIdler: readonly number[]): Promise<{ kayitId: number; malzemeId: number; statuId: number | null; emirId: number }[]> =>
  kayitIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `WITH RECURSIVE z AS (
         SELECT r.hatali_kaydi_id AS kayit, r.id, r.bolunen_refakat_partisi_id AS onceki FROM stok_refakat_partisi r WHERE r.hatali_kaydi_id = ANY($1::int[])
         UNION SELECT z.kayit, r.id, r.bolunen_refakat_partisi_id FROM z JOIN stok_refakat_partisi r ON r.id = z.onceki)
     SELECT DISTINCT z.kayit::int AS "kayitId", h.malzeme_id AS "malzemeId", h.hedef_statu_id AS "statuId", k.uretim_emri_id AS "emirId"
       FROM z JOIN stok_parti p ON p.refakat_partisi_id = z.id JOIN stok_hareketi h ON h.hedef_parti_id = p.id AND h.tur = 'transfer'
       JOIN stok_parti kp ON kp.id = h.parti_id JOIN stok_refakat_partisi k ON k.id = kp.refakat_partisi_id
      WHERE z.onceki IS NULL AND k.id <> z.id AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id`, [[...kayitIdler]]);

// İşin, verilen lottan bölünerek doğmuş açık lotu.
export const lottanDoganLot = async (db: Db, ustLotId: number, uretimEmriId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `SELECT r.id FROM stok_uretim_lotu_soyu s JOIN stok_refakat_partisi r ON r.id = s.alt_refakat_partisi_id
      WHERE s.ust_refakat_partisi_id = $1 AND s.tur = 'bolme' AND r.uretim_emri_id = $2 AND r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL
        AND r.hatali_kaydi_id IS NULL ORDER BY r.id LIMIT 1`, [ustLotId, uretimEmriId]))?.id ?? null;

// İşin, başka işin lotundan bölünerek doğmuş açık lotları ve geldikleri lot.
export const bolunerekGelenLotlar = (db: Db, uretimEmriId: number): Promise<{ id: number; ustId: number }[]> =>
  db.sorgu(
    `SELECT r.id, s.ust_refakat_partisi_id AS "ustId" FROM stok_refakat_partisi r
       JOIN stok_uretim_lotu_soyu s ON s.alt_refakat_partisi_id = r.id AND s.tur = 'bolme' JOIN stok_refakat_partisi u ON u.id = s.ust_refakat_partisi_id
      WHERE r.uretim_emri_id = $1 AND u.uretim_emri_id <> $1 AND r.lot_no IS NOT NULL AND r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL
        AND r.hatali_kaydi_id IS NULL ORDER BY r.id`, [uretimEmriId]);
// Parçası geldiği lota dönen, boşalmış lotun kartı kapanır.
export const bolunenLotuKapat = (db: Db, id: number, kisiId: number): Promise<unknown> =>
  db.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_eden_kisi_id = $2, iptal_zamani = now(), surum = surum + 1 WHERE id = $1 AND durum = 'acik'", [id, kisiId]);

// İşin açık numaralı lotlarının kartlarında yazan adet.
export const isinKartAdedi = async (db: Db, uretimEmriId: number): Promise<number> =>
  (await db.tek<{ n: number }>(
    "SELECT COALESCE(sum(adet), 0)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL", [uretimEmriId]))!.n;
