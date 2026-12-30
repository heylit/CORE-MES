import type { Db } from '#cekirdek/db.ts';
import { HATALI_PAYI_DEGIL_SQL } from '../ortak/sorgular.ts';
import { EMIRLI_AKIS_SQL } from '../uretim/sorgular.ts';

// 5432: emirlerin fasona gidecek parçasından fabrikada kırmızı ve kararını bekleyen miktar. Nerede durursa dursun sayılır (karantina, kaliteye giden
// teslim); firmadaki, hurdadaki, hatalı sayılıp ayrılan ve bu adımın dönüşüyle (donus: hareketin açıklaması) gelip yerinde duran sayılmaz. Dönenden
// sonra oradan çıkan ya da hâl değiştiren düşülür; yoksa aynı yerde duran hiç gitmemiş kırmızı dönen sanılır.
// Emrin partisinde partinin kendisi; emirsiz partide emrin kötü neti, kaliteyi emirsiz bir hareket değiştirdiyse netinin kullanılabilir kalanı aşan
// kısmı (başka emrin kötüsü düşülerek). statuId verilmezse bütün hâller.
export const fasonaGidemeyenler = async (
  db: Db, d: { malzemeId: number; statuId: number | null | undefined; emirler: readonly number[]; donus: string },
): Promise<{ red: string; bekleyen: string }> =>
  (await db.tek<{ red: string; bekleyen: string }>(
    `WITH yer AS (SELECT id FROM stok_konum WHERE NOT firma_yeri AND tur <> 'hurda'),
     b AS (
       SELECT b.konum_id AS konum, b.parti_id AS parti, b.statu_id AS statu, b.kalite_durumu AS kalite, b.miktar AS m, p.uretim_emri_id AS emir, ${HATALI_PAYI_DEGIL_SQL('b')} AS sayilir
         FROM stok_bakiye b JOIN yer ON yer.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
        WHERE b.malzeme_id = ANY($1::int[]) AND ($2::boolean OR b.statu_id IS NOT DISTINCT FROM $3::int) AND b.miktar > 0),
     net AS (
       SELECT e.parti, e.statu, sum(e.m) FILTER (WHERE e.emir = ANY($4::int[])) AS hepsi,
              sum(e.m) FILTER (WHERE e.emir = ANY($4::int[]) AND e.kotu) AS kotu, sum(e.m) FILTER (WHERE e.emir <> ALL($4::int[]) AND e.kotu AND e.m > 0) AS baska
         FROM (SELECT a.emir, a.parti, a.statu, a.kalite IN ('red', 'karar_bekliyor') AS kotu, sum(a.m) AS m FROM (${EMIRLI_AKIS_SQL}) a JOIN yer ON yer.id = a.konum
                WHERE a.id IS NOT NULL AND ($2::boolean OR a.statu IS NOT DISTINCT FROM $3::int) GROUP BY 1, 2, 3, 4) e GROUP BY 1, 2),
     lot AS (
       SELECT b.parti, b.statu, COALESCE(sum(b.m) FILTER (WHERE b.kalite IN ('serbest', 'sartli')), 0) AS acik, sum(b.m) FILTER (WHERE b.kalite IN ('red', 'karar_bekliyor')) AS kotu
         FROM b WHERE b.emir IS NULL GROUP BY 1, 2),
     pay AS (
       SELECT l.parti, l.statu, LEAST(l.kotu, GREATEST(COALESCE(n.kotu, 0), LEAST(COALESCE(n.hepsi, 0) - l.acik, l.kotu - COALESCE(n.baska, 0)))) AS m
         FROM lot l JOIN net n ON n.parti IS NOT DISTINCT FROM l.parti AND n.statu IS NOT DISTINCT FROM l.statu WHERE l.kotu > 0),
     x AS (
       SELECT b.konum, b.parti, b.statu, b.kalite, b.m FROM b WHERE b.sayilir AND b.kalite IN ('red', 'karar_bekliyor') AND b.emir = ANY($4::int[])
       UNION ALL
       SELECT s.konum, s.parti, s.statu, s.kalite, LEAST(s.m, s.pay - s.once) FROM (
         SELECT b.*, p.m AS pay, COALESCE(sum(b.m) OVER (PARTITION BY b.parti, b.statu ORDER BY b.kalite DESC, b.konum ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS once
           FROM b JOIN pay p ON p.parti IS NOT DISTINCT FROM b.parti AND p.statu IS NOT DISTINCT FROM b.statu
          WHERE b.emir IS NULL AND b.sayilir AND b.kalite IN ('red', 'karar_bekliyor')) s
        WHERE s.pay > s.once),
     donus AS (
       SELECT h.id, h.hedef_konum_id AS konum, COALESCE(h.hedef_parti_id, h.parti_id) AS parti, h.hedef_statu_id AS statu, h.miktar AS m
         FROM stok_hareketi h JOIN stok_konum f ON f.id = h.kaynak_konum_id AND f.firma_yeri
        WHERE h.malzeme_id = ANY($1::int[]) AND h.uretim_emri_id = ANY($4::int[]) AND h.tur = 'transfer' AND h.aciklama = $5
          AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)),
     donen AS (
       SELECT d.konum, d.parti, d.statu, d.m - COALESCE((
                SELECT sum(c.miktar) FROM stok_hareketi c
                 WHERE c.malzeme_id = ANY($1::int[]) AND c.uretim_emri_id = ANY($4::int[]) AND c.id > d.ilk AND c.kaynak_konum_id = d.konum
                   AND c.parti_id IS NOT DISTINCT FROM d.parti AND c.kaynak_statu_id IS NOT DISTINCT FROM d.statu AND c.tur <> 'geri_alma'
                   AND (c.hedef_konum_id IS DISTINCT FROM c.kaynak_konum_id OR c.hedef_statu_id IS DISTINCT FROM c.kaynak_statu_id)
                   AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = c.id)), 0) AS m
         FROM (SELECT konum, parti, statu, min(id) AS ilk, sum(m) AS m FROM donus GROUP BY 1, 2, 3) d),
     yerde AS (
       SELECT x.red, x.bekleyen, GREATEST(COALESCE(d.m, 0) - COALESCE((SELECT sum(b.m) FROM b WHERE b.kalite IN ('serbest', 'sartli') AND b.konum = x.konum
                AND b.parti IS NOT DISTINCT FROM x.parti AND b.statu IS NOT DISTINCT FROM x.statu), 0), 0) AS donen
         FROM (SELECT x.konum, x.parti, x.statu, COALESCE(sum(x.m) FILTER (WHERE x.kalite = 'red'), 0) AS red,
                      COALESCE(sum(x.m) FILTER (WHERE x.kalite = 'karar_bekliyor'), 0) AS bekleyen FROM x GROUP BY 1, 2, 3) x
         LEFT JOIN donen d ON d.konum = x.konum AND d.parti IS NOT DISTINCT FROM x.parti AND d.statu IS NOT DISTINCT FROM x.statu)
     SELECT COALESCE(sum(GREATEST(red - GREATEST(donen - bekleyen, 0), 0)), 0)::text AS red, COALESCE(sum(GREATEST(bekleyen - donen, 0)), 0)::text AS bekleyen FROM yerde`,
    [[d.malzemeId], d.statuId === undefined, d.statuId ?? null, [...d.emirler], d.donus]))!;

// 5695: malzemelerin fabrikada kırmızı ya da kararını bekleyen parça taşıyan hâlleri ve parçanın eline geçtiği emirler: partinin emri, emirsiz
// partide o lota hareketi olan her emir. Kötüsü olamayacak işte fasonaGidemeyenler hiç sorulmaz.
export const kotuParcaliHaller = (db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; statuId: number | null; uretimEmriId: number | null }[]> =>
  db.sorgu(
    `WITH b AS (
       SELECT DISTINCT b.malzeme_id AS malzeme, b.statu_id AS statu, b.parti_id AS parti, p.uretim_emri_id AS emir
         FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
        WHERE b.malzeme_id = ANY($1::int[]) AND b.miktar > 0 AND b.kalite_durumu IN ('red', 'karar_bekliyor') AND NOT k.firma_yeri AND k.tur <> 'hurda' AND ${HATALI_PAYI_DEGIL_SQL('b')})
     SELECT DISTINCT b.malzeme AS "malzemeId", b.statu AS "statuId", COALESCE(b.emir, a.emir) AS "uretimEmriId"
       FROM b LEFT JOIN (SELECT DISTINCT x.malzeme, x.parti, x.statu, x.emir FROM (${EMIRLI_AKIS_SQL}) x WHERE EXISTS (SELECT 1 FROM b WHERE b.emir IS NULL)) a
         ON b.emir IS NULL AND a.malzeme = b.malzeme AND a.parti IS NOT DISTINCT FROM b.parti AND a.statu IS NOT DISTINCT FROM b.statu`, [[...new Set(malzemeIdler)]]);
