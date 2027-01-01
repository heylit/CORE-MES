import type { Db } from '#cekirdek/db.ts';
import { EKSI_KAPANDI } from '../../kurallar.ts';
import { HATALI_PAYI_DEGIL_SQL } from '../ortak/sorgular.ts';
import { AYRILAN_REDDI } from '../../red-paylari-kurallar.ts';

// 5515: yazılım hatasından etkilenmiş olabilecek işler. Üretim emirlerinin satırları sahibinden dizi olarak gelir (v_emir, v_adim, v_sayim);
// stok kendi tablolarını onlarla birleştirir. Bir çağrı bir iş grubudur, okuma sınırını geçmez.
type Hucre = number | string | null;
export interface IsKayitlari { emirler: Hucre[][]; adimlar: Hucre[][]; sayimlar: Hucre[][] }
const VERI = `v_emir AS MATERIALIZED (SELECT * FROM unnest($1::int[], $2::int[], $3::text[], $4::int[], $5::int[]) t(id, ust_emir_id, emir_no, malzeme_no, birlestigi_emir_id)),
v_adim AS MATERIALIZED (SELECT * FROM unnest($6::int[], $7::int[], $8::int[], $9::int[], $10::text[], $11::text[], $12::int[]) t(id, uretim_emri_id, op_no, sira, dugum, tur, hatali)),
v_sayim AS MATERIALIZED (SELECT * FROM unnest($13::int[], $14::int[], $15::text[], $16::int[], $17::timestamptz[], $18::timestamptz[]) t(is_emri_id, emir_id, tur, adet, zaman, karar_zamani))`;
// Hareketin yazdığı operasyon açıklamasındadır (chr(183): orta nokta, chr(305): noktasız i). Hatalı parçanın kararında parçayı işlemiş olan operasyondur.
const YAZILAN_OP = `COALESCE(substring(h.aciklama FROM 'hatal' || chr(305) || ' ad' || chr(305) || 'm OP ([0-9]{1,6})'), substring(h.aciklama FROM chr(183) || ' OP ([0-9]{1,6})'))::int`;
const veri = (k: IsKayitlari): Hucre[][] => [...k.emirler, ...k.adimlar, ...k.sayimlar];

// Reddedilmiş ya da karar bekleyen parçanın, yanında sağlam parça dururken sonraki operasyona (karismis) ya da hurdaya (hurda) alındığı işler (5511).
export interface KarisanIs { neden: 'karismis' | 'hurda'; kok: number; opNo: number; adet: string; serbest: string; kirmizi: string; urunde: string }
export const karisanIsler = (db: Db, k: IsKayitlari): Promise<KarisanIs[]> => db.sorgu<KarisanIs>(`WITH RECURSIVE ${VERI},
aile AS (
  -- Bölünmüş emrin partileri ve ana emirden ayrılan kollar tek iş sayılır.
  SELECT id AS emir, id AS kok FROM v_emir WHERE ust_emir_id IS NULL
  UNION ALL SELECT e.id, a.kok FROM v_emir e JOIN aile a ON e.ust_emir_id = a.emir
), sayim AS (
  SELECT a.kok, i.op_no, sum(s.adet) FILTER (WHERE s.tur IN ('saglam', 'red', 'karar_bekliyor')) AS sayilan,
         COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'red'), 0) AS red, COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'karar_bekliyor'), 0) AS bekleyen
    FROM aile a JOIN v_adim i ON i.uretim_emri_id = a.emir JOIN v_sayim s ON s.is_emri_id = i.id GROUP BY 1, 2
), h AS (
  -- İşlerin, işlem görmüş parçaya dokunan hareketleri. op: hareketin yazdığı operasyon. 5777: emir yazılmadan verilen kalite kararı (yalnız lot yazılı
  -- uygunsuzluk) lotun işinindir; sayılmazsa kırmızı parça hâlâ serbest sanılır.
  SELECT h.kok, h.id, h.zaman, h.tur, h.malzeme_id AS malzeme, h.parti_id AS parti, h.hedef_parti_id, h.kaynak_konum_id, h.hedef_konum_id, h.kaynak_statu_id, h.hedef_statu_id,
         COALESCE(h.kaynak_kalite_durumu, 'serbest') AS kaynak_kalite, COALESCE(h.hedef_kalite_durumu, 'serbest') AS hedef_kalite, h.miktar, h.onayli_eksi, h.cikis_nedeni, h.geri_alinan_id,
         ${YAZILAN_OP} AS op
    FROM (SELECT a.kok, h.* FROM aile a JOIN stok_hareketi h ON h.uretim_emri_id = a.emir WHERE h.kaynak_statu_id IS NOT NULL OR h.hedef_statu_id IS NOT NULL
          UNION ALL
          SELECT a.kok, h.* FROM aile a JOIN stok_refakat_partisi r ON r.uretim_emri_id = a.emir AND r.lot_no IS NOT NULL JOIN stok_parti p ON p.refakat_partisi_id = r.id JOIN stok_hareketi h ON h.parti_id = p.id
           WHERE h.uretim_emri_id IS NULL AND h.tur = 'transfer' AND h.hedef_parti_id IS NULL AND h.kaynak_statu_id = h.hedef_statu_id AND h.kaynak_konum_id = h.hedef_konum_id) h
), adim AS (
  -- Bir hâli hangi operasyonun sayımı yazar: geri alınan sayım onu sonraki operasyonun adıyla da yazar, bu yüzden en küçüğü.
  SELECT kok, malzeme, hedef_statu_id AS statu, min(op) AS op_no FROM h
   WHERE op IS NOT NULL AND tur = 'transfer' AND hedef_statu_id IS NOT NULL AND kaynak_statu_id IS DISTINCT FROM hedef_statu_id GROUP BY 1, 2, 3
), giren AS (
  SELECT d.kok, d.malzeme, d.statu, d.op_no,
         sum(CASE WHEN h.hedef_statu_id = d.statu THEN h.miktar ELSE -h.miktar END) AS miktar
    FROM adim d JOIN h ON h.kok = d.kok AND h.malzeme = d.malzeme AND h.op = d.op_no AND h.tur = 'transfer' AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id
                       AND (h.hedef_statu_id = d.statu OR h.kaynak_statu_id = d.statu) GROUP BY 1, 2, 3, 4
), akis AS (
  SELECT kok, id, zaman, malzeme, hedef_konum_id AS konum, hedef_statu_id AS statu, hedef_kalite AS kalite, miktar AS m FROM h WHERE hedef_konum_id IS NOT NULL AND hedef_statu_id IS NOT NULL
  UNION ALL
  SELECT kok, id, zaman, malzeme, kaynak_konum_id, kaynak_statu_id, kaynak_kalite, -miktar FROM h WHERE kaynak_konum_id IS NOT NULL AND kaynak_statu_id IS NOT NULL
), aday AS (
  -- Kırmızıyı ya da bekleyeni alan sayım hareketleri; Düzelt ile geri alınmış olan hariç.
  SELECT x.*, d.op_no FROM h x JOIN adim d ON d.kok = x.kok AND d.malzeme = x.malzeme AND d.statu = x.kaynak_statu_id
   WHERE x.kaynak_kalite IN ('red', 'karar_bekliyor') AND NOT x.onayli_eksi AND x.op > d.op_no
     AND ((x.tur = 'transfer' AND x.hedef_statu_id IS DISTINCT FROM x.kaynak_statu_id) OR (x.tur = 'cikis' AND x.cikis_nedeni IN ('uretime_sarf', 'fire')))
     AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = x.id)
), alis AS (
  -- O sayım bitince aynı yerde işin duran sağlam parçası (yaninda).
  SELECT x.kok, x.id, x.zaman, x.malzeme, x.kaynak_statu_id, x.op_no, x.miktar, x.cikis_nedeni, x.kaynak_kalite, COALESCE(sum(k.m), 0) AS yaninda
    FROM aday x LEFT JOIN akis k ON k.kok = x.kok AND k.malzeme = x.malzeme AND k.statu = x.kaynak_statu_id AND k.konum = x.kaynak_konum_id AND k.kalite = 'serbest'
                                AND (k.id < x.id OR k.zaman = x.zaman) GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9
), donen AS (
  -- Düzelt ile geri alınan sayımın dönen kırmızı ve bekleyen parçası.
  SELECT d.kok, d.malzeme, d.statu, sum(h.miktar) AS miktar
    FROM adim d JOIN h ON h.kok = d.kok AND h.malzeme = d.malzeme AND h.hedef_statu_id = d.statu AND h.op > d.op_no AND h.tur = 'transfer'
                       AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id AND h.hedef_kalite IN ('red', 'karar_bekliyor') GROUP BY 1, 2, 3
), bugun AS (
  SELECT kok, malzeme, statu, GREATEST(COALESCE(sum(m) FILTER (WHERE kalite = 'serbest'), 0), 0) AS serbest, GREATEST(COALESCE(sum(m) FILTER (WHERE kalite = 'red'), 0), 0) AS kirmizi
    FROM akis GROUP BY 1, 2, 3
), kirmizi_urun AS (
  SELECT a.kok, sum(b.miktar) AS adet FROM aile a JOIN v_emir e ON e.id = a.emir JOIN stok_parti p ON p.uretim_emri_id = e.id AND p.malzeme_id = e.malzeme_no
    JOIN stok_bakiye b ON b.parti_id = p.id AND b.kalite_durumu = 'red' AND b.miktar > 0 GROUP BY 1
), toplam AS (
  SELECT a.kok, a.malzeme, a.kaynak_statu_id AS statu, a.op_no,
         GREATEST(COALESCE(sum(LEAST(a.miktar, GREATEST(a.yaninda, 0))) FILTER (WHERE a.cikis_nedeni IS DISTINCT FROM 'fire'), 0) - COALESCE(max(n.miktar), 0), 0) AS ileri,
         COALESCE(sum(LEAST(a.miktar, GREATEST(a.yaninda, 0))) FILTER (WHERE a.cikis_nedeni = 'fire'), 0) AS hurda,
         bool_or(a.kaynak_kalite = 'red') AS kirmizi_alindi, max(a.zaman) AS son
    FROM alis a LEFT JOIN donen n ON n.kok = a.kok AND n.malzeme = a.malzeme AND n.statu = a.kaynak_statu_id GROUP BY 1, 2, 3, 4
), sonuc AS (
  SELECT t.kok, t.op_no, t.son, COALESCE(u.adet, 0) AS urunde, b.serbest * COALESCE(s.sayilan / NULLIF(g.miktar, 0), 1) AS serbest, b.kirmizi * COALESCE(s.sayilan / NULLIF(g.miktar, 0), 1) AS kirmizi,
         LEAST(t.ileri, b.serbest) * COALESCE(s.sayilan / NULLIF(g.miktar, 0), 1) AS karisan, t.hurda * COALESCE(s.sayilan / NULLIF(g.miktar, 0), 1) AS hurda
    FROM toplam t JOIN bugun b ON b.kok = t.kok AND b.malzeme = t.malzeme AND b.statu = t.statu
    LEFT JOIN kirmizi_urun u ON u.kok = t.kok LEFT JOIN giren g ON g.kok = t.kok AND g.malzeme = t.malzeme AND g.statu = t.statu LEFT JOIN sayim s ON s.kok = t.kok AND s.op_no = t.op_no
   WHERE t.kirmizi_alindi OR COALESCE(s.red, 0) > 0 OR COALESCE(s.bekleyen, 0) > 0
), satir AS (
  SELECT 'karismis' AS neden, kok, op_no, round(karisan, 2) AS adet, serbest, kirmizi, urunde, son FROM sonuc WHERE karisan > 0.001
  UNION ALL
  SELECT 'hurda', kok, op_no, round(hurda, 2), serbest, kirmizi, urunde, son FROM sonuc WHERE hurda > 0.001
)
SELECT s.neden, s.kok, s.op_no AS "opNo", s.adet::text AS adet, round(s.serbest, 2)::text AS serbest, round(s.kirmizi, 2)::text AS kirmizi, round(s.urunde, 2)::text AS urunde
  FROM satir s ORDER BY s.neden, s.kok, s.op_no`, veri(k));

// İlk parça ya da ara kontrol kararı parçaya işlenmemiş işler (5401, 5386). adet: reddedilmiş (erken: kararı bekleyen) olabilecek en çok parça.
export interface GecenIsYeri { opNo: number | null; lot: string | null; yer: string | null; isler: number[] | null; cikis: 'sevk' | 'uretime_sarf' | 'yolda' | null; kalite: string; adet: string }
export interface GecenIs {
  neden: 'gecmis' | 'erken' | 'kararda' | 'takili'; kok: number; opNo: number | null; adet: string; red: number; saglam: number; bekleyen: number; bekleyenOp: number | null; yeniden: number;
  kol: string | null; oncekiAcik: boolean; yerler: GecenIsYeri[];
}
// birakan: "olduğu gibi kullan" ya da tamir kararıyla kapanmış uygunsuzlukların defterindeki hareketler.
export const gecenIsler = (db: Db, k: IsKayitlari, birakan: readonly number[]): Promise<GecenIs[]> => db.sorgu<GecenIs>(`WITH RECURSIVE ${VERI},
aile AS (
  -- Bölünmüş emrin partileri ve ana emirden ayrılan kollar tek iş sayılır.
  SELECT id AS emir, id AS kok FROM v_emir WHERE ust_emir_id IS NULL
  UNION ALL SELECT e.id, a.kok FROM v_emir e JOIN aile a ON e.ust_emir_id = a.emir
), sayim AS (
  SELECT a.kok, i.op_no, i.dugum, min(i.sira) AS sira,
         COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'saglam'), 0) AS saglam, COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'red'), 0) AS red,
         COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'karar_bekliyor'), 0) AS bekleyen, bool_or(i.hatali IS NOT NULL) AS hatalidan
    FROM aile a JOIN v_adim i ON i.uretim_emri_id = a.emir JOIN v_sayim s ON s.is_emri_id = i.id
   WHERE i.tur IN ('rota', 'ek') GROUP BY 1, 2, 3
), islem AS (
  -- Sayımın stokta yazdıkları ve hâli yazılan adım.
  SELECT a.kok, h.uretim_emri_id AS emir, h.malzeme_id AS malzeme, h.tur, h.kaynak_statu_id AS kaynak, h.hedef_statu_id AS hedef, h.miktar,
         ${YAZILAN_OP} AS yazan
    FROM stok_hareketi h JOIN aile a ON a.emir = h.uretim_emri_id
   WHERE h.aciklama ~ (chr(183) || ' OP [0-9]+') AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
     AND ((h.tur = 'transfer' AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id) OR (h.tur = 'giris' AND h.giris_kaynagi = 'uretim'))
), hal_adimi AS (
  -- Azaltılan sayım parçayı önceki hâline kendi adımının adıyla döndürür: bir hâl, onu yazan en küçük adımındır.
  SELECT kok, malzeme, hedef AS statu, min(yazan) AS op_no FROM islem WHERE hedef IS NOT NULL GROUP BY 1, 2, 3
), yon AS (
  SELECT i.*, CASE WHEN i.tur = 'transfer' AND i.yazan IS DISTINCT FROM d.op_no AND (i.kaynak IS NULL OR i.yazan <= k.op_no) THEN -1 ELSE 1 END AS yon, d.op_no AS hedef_op
    FROM islem i LEFT JOIN hal_adimi k ON k.kok = i.kok AND k.malzeme = i.malzeme AND k.statu = i.kaynak LEFT JOIN hal_adimi d ON d.kok = i.kok AND d.malzeme = i.malzeme AND d.statu = i.hedef
), giris AS (
  -- İşin parçasının durduğu hâl hangi adımın çıkışıdır.
  SELECT kok, emir, malzeme, hedef AS statu, COALESCE(hedef_op, max(yazan)) AS op_no FROM yon WHERE hedef IS NOT NULL OR yon = 1 GROUP BY kok, emir, malzeme, hedef, hedef_op
), giren AS (
  -- Adımın sayımının stoğa yazdığı net miktar: geri alınıp yeniden sayılan bir kez sayılır.
  SELECT kok, yazan AS op_no, sum(miktar * yon) AS giren FROM yon GROUP BY 1, 2
), islenen AS (
  -- Ret kararıyla stokta kırmızıya geçirilmiş miktar ("Kalite kararı: ret" ve "Sınır dışı ölçüm" başlıkları).
  SELECT g.kok, g.op_no, sum((SELECT COALESCE(sum(h.miktar), 0) FROM stok_hareketi h
            WHERE h.uretim_emri_id = g.emir AND h.malzeme_id = g.malzeme AND h.kaynak_statu_id IS NOT DISTINCT FROM g.statu AND h.tur = 'transfer'
              AND h.kaynak_kalite_durumu = 'karar_bekliyor' AND h.hedef_kalite_durumu = 'red'
              AND (starts_with(h.aciklama, 'Kalite karar' || chr(305) || ': ret') OR starts_with(h.aciklama, 'S' || chr(305) || 'n' || chr(305) || 'r d'))
              AND NOT EXISTS (SELECT 1 FROM stok_hareketi t WHERE t.geri_alinan_id = h.id))) AS ret
    FROM giris g GROUP BY 1, 2
), eksik AS (
  -- Parçası teslim alınmadan sayılan sonraki adım: girdisi eksiye düşmüş, kendisi sağlam girmiştir. Ret önceki istasyonda duran kayda işlenir.
  SELECT g.kok, g.op_no, sum(h.miktar) AS miktar
    FROM (SELECT DISTINCT kok, op_no, emir, malzeme, statu FROM giris WHERE statu IS NOT NULL) g
    JOIN stok_hareketi h ON h.uretim_emri_id = g.emir AND h.malzeme_id = g.malzeme AND h.kaynak_statu_id = g.statu AND h.parti_id IS NULL AND h.onayli_eksi
     AND (h.tur = 'cikis' OR h.hedef_statu_id IS DISTINCT FROM h.kaynak_statu_id)
   WHERE NOT EXISTS (SELECT 1 FROM stok_hareketi t WHERE t.geri_alinan_id = h.id) GROUP BY 1, 2
), hal AS (
  -- İşin her hâldeki net miktarı. cikaran: teslim alınmadan ya da adımı sayılmadan eksiye düşüren son adım.
  SELECT kok, malzeme, statu, sum(m) AS net, max(op) AS cikaran FROM (
    SELECT a.kok, h.malzeme_id AS malzeme, h.hedef_statu_id AS statu, h.miktar AS m, NULL::int AS op
      FROM stok_hareketi h JOIN aile a ON a.emir = h.uretim_emri_id WHERE h.hedef_konum_id IS NOT NULL AND h.hedef_statu_id IS NOT NULL
    UNION ALL
    SELECT a.kok, h.malzeme_id, h.kaynak_statu_id, -h.miktar, CASE WHEN h.onayli_eksi THEN substring(h.aciklama FROM chr(183) || ' OP ([0-9]{1,6})')::int END
      FROM stok_hareketi h JOIN aile a ON a.emir = h.uretim_emri_id WHERE h.kaynak_konum_id IS NOT NULL AND h.kaynak_statu_id IS NOT NULL) x
   GROUP BY 1, 2, 3
), atlanan AS (
  -- Hiç ya da eksik sayılan ara adım: sonraki adımın girdisi onun hâlinden eksiye düşer, ret önceki adımda duran kayda işlenir.
  SELECT s.kok, s.op_no, -sum(h.net) AS miktar
    FROM sayim s JOIN hal h ON h.kok = s.kok AND h.net < 0 AND h.cikaran > s.op_no
   WHERE s.red > 0 AND NOT EXISTS (SELECT 1 FROM giris g WHERE g.kok = h.kok AND g.malzeme = h.malzeme AND g.statu = h.statu AND g.op_no <= s.op_no) GROUP BY 1, 2
), oranli AS (
  SELECT y.*, COALESCE(NULLIF(y.saglam + y.red + y.bekleyen, 0) / NULLIF(GREATEST(n.giren, 0), 0), 1) AS oran FROM sayim y LEFT JOIN giren n ON n.kok = y.kok AND n.op_no = y.op_no
), op_orani AS (
  SELECT kok, op_no, max(oran) AS oran, min(sira) AS sira FROM oranli WHERE NOT hatalidan GROUP BY 1, 2
), hatali_ret AS (
  -- Reddedilen hatalı parçanın kendi lotunda ya da (lotu yoksa) durduğu satırda kırmızıya geçmiş adedi.
  SELECT kok, op_no, sum(adet) AS adet FROM (
    SELECT DISTINCT ON (i.hatali) a.kok, i.op_no, sum(h.miktar * COALESCE(o.oran, ilk.oran, 1)) AS adet
      FROM v_adim i JOIN aile a ON a.emir = i.uretim_emri_id CROSS JOIN LATERAL (
        SELECT l.id, l.malzeme_id, l.hedef_statu_id, l.miktar, l.kaynak_kalite_durumu, l.hedef_kalite_durumu FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id
          JOIN stok_hareketi l ON (l.parti_id = p.id AND l.hedef_parti_id IS NULL) OR l.hedef_parti_id = p.id WHERE r.hatali_kaydi_id = i.hatali
        UNION
        SELECT l.id, l.malzeme_id, l.hedef_statu_id, l.miktar, l.kaynak_kalite_durumu, l.hedef_kalite_durumu FROM aile f JOIN stok_hareketi l ON l.uretim_emri_id = f.emir
         WHERE f.kok = a.kok AND l.aciklama = $20::text || i.hatali) h
      LEFT JOIN hal_adimi d ON d.kok = a.kok AND d.malzeme = h.malzeme_id AND d.statu = h.hedef_statu_id LEFT JOIN op_orani o ON o.kok = a.kok AND o.op_no = d.op_no
      LEFT JOIN (SELECT DISTINCT ON (kok) kok, oran FROM op_orani ORDER BY kok, sira) ilk ON ilk.kok = a.kok
     WHERE h.hedef_kalite_durumu = 'red' AND h.kaynak_kalite_durumu IS DISTINCT FROM 'red' AND NOT EXISTS (SELECT 1 FROM stok_hareketi t WHERE t.geri_alinan_id = h.id)
     GROUP BY a.kok, i.op_no, i.hatali, h.malzeme_id ORDER BY i.hatali, adet DESC) x GROUP BY 1, 2
), adim AS (
  SELECT s.*, CASE WHEN s.hatalidan THEN GREATEST(s.red - COALESCE(round(e.adet), 0), 0)
                   ELSE LEAST(s.red, s.red - COALESCE(round(i.ret * s.oran), 0) + COALESCE(ceil((COALESCE(x.miktar, 0) + COALESCE(t.miktar, 0)) * s.oran), 0)) END AS islenmemis
    FROM oranli s LEFT JOIN hatali_ret e ON e.kok = s.kok AND e.op_no = s.op_no
    LEFT JOIN islenen i ON i.kok = s.kok AND i.op_no = s.op_no LEFT JOIN eksik x ON x.kok = s.kok AND x.op_no = s.op_no
    LEFT JOIN atlanan t ON t.kok = s.kok AND t.op_no = s.op_no
), onde AS (
  -- Sayıldığı ana göre fazla: ret verildikten sonra sağlam üretilince toplamlar yeniden eşitlenir ve geçeni saklar.
  SELECT kok, op_no, dugum, max(gecen) AS gecen, max(giren) AS giren, max(erken) AS erken FROM (
    SELECT a.kok, a.op_no, a.dugum,
           sum(CASE WHEN r.op_no = a.op_no THEN -r.saglam - r.bekleyen ELSE r.saglam END) OVER w AS gecen,
           sum(CASE WHEN r.op_no = a.op_no THEN -r.saglam - r.bekleyen ELSE r.saglam + r.bekleyen END) OVER w AS giren,
           sum(CASE WHEN r.op_no = a.op_no THEN -r.saglam ELSE r.saglam END) OVER w AS erken
      FROM bakilan a JOIN adim j ON j.kok = a.kok AND j.sira > a.sira AND j.dugum IS NOT DISTINCT FROM a.dugum
      JOIN (SELECT f.kok, i.op_no, i.dugum, s.zaman, COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'saglam'), 0) AS saglam,
                   COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'karar_bekliyor'), 0) AS bekleyen
              FROM aile f JOIN v_adim i ON i.uretim_emri_id = f.emir AND i.tur IN ('rota', 'ek') JOIN v_sayim s ON s.is_emri_id = i.id
             GROUP BY 1, 2, 3, 4) r ON r.kok = a.kok AND r.op_no IN (a.op_no, j.op_no) AND r.dugum IS NOT DISTINCT FROM a.dugum
     WHERE (a.red > 0 AND a.islenmemis > 0) OR a.bekleyen > 0
    WINDOW w AS (PARTITION BY a.kok, a.op_no, a.dugum, j.op_no ORDER BY r.zaman)) q GROUP BY 1, 2, 3
), urun AS (
  SELECT a.kok, p.id AS parti, p.lot_no AS lot, p.malzeme_id AS malzeme FROM aile a JOIN v_emir e ON e.id = a.emir JOIN stok_parti p ON p.uretim_emri_id = e.id AND p.malzeme_id = e.malzeme_no
), lotlar AS (
  SELECT a.kok, a.emir, p.id AS parti FROM aile a JOIN stok_parti p ON p.uretim_emri_id = a.emir
  UNION SELECT a.kok, a.emir, p.id FROM aile a JOIN stok_refakat_partisi r ON r.uretim_emri_id = a.emir JOIN stok_parti p ON p.refakat_partisi_id = r.id
), tutulmus AS (
  -- Kırmızı duruyor sayılmayan ama kalitenin elinden geçmiş parça: kırmızı satırından yazılmış fire ve iade, bir de "olduğu gibi kullan" ya da tamir
  -- kararıyla bırakılan ($19: o kayıtların ayırdığı hareketler). Geri alınan sayılmaz.
  SELECT x.kok, COALESCE(g.op_no, 99999) AS op_no, sum(x.miktar * COALESCE(a.oran, 1)) AS adet
    FROM (SELECT DISTINCT l.kok, l.emir, h.id, h.malzeme_id, h.miktar, CASE WHEN h.tur = 'cikis' THEN h.kaynak_statu_id ELSE h.hedef_statu_id END AS statu
            FROM lotlar l JOIN stok_hareketi h ON h.parti_id = l.parti
           WHERE ((h.tur = 'cikis' AND h.kaynak_kalite_durumu = 'red' AND h.cikis_nedeni IN ('fire', 'tedarikci_iade', 'musteriye_iade'))
                  OR (h.id = ANY($19::bigint[]) AND h.hedef_kalite_durumu = 'red'))
             AND NOT EXISTS (SELECT 1 FROM stok_hareketi t WHERE t.geri_alinan_id = h.id)) x
    LEFT JOIN (SELECT kok, malzeme, statu, max(op_no) AS op_no FROM giris WHERE statu IS NOT NULL GROUP BY 1, 2, 3) g ON g.kok = x.kok AND g.malzeme = x.malzeme_id AND g.statu = x.statu
    LEFT JOIN (SELECT kok, op_no, max(oran) AS oran FROM adim GROUP BY 1, 2) a ON a.kok = g.kok AND a.op_no = g.op_no
   WHERE g.op_no IS NOT NULL OR x.statu IS NULL AND EXISTS (SELECT 1 FROM urun u WHERE u.kok = x.kok AND u.malzeme = x.malzeme_id)
   GROUP BY 1, 2
), yerler AS (
  SELECT u.kok, 99999 AS op_no, u.lot, b.kalite_durumu AS kalite, CASE WHEN k.tur = 'yolda' THEN 'yolda' END AS cikis, k.kod AS yer, k.tur = 'karantina' AS karantina, NULL::int[] AS isler, sum(b.miktar) AS adet
    FROM urun u JOIN stok_bakiye b ON b.parti_id = u.parti AND b.miktar > 0 JOIN stok_konum k ON k.id = b.konum_id GROUP BY 1, 3, 4, 5, 6, 7
  UNION ALL
  SELECT u.kok, 99999, u.lot, 'serbest', h.cikis_nedeni,
         CASE h.cikis_nedeni WHEN 'sevk' THEN to_char(max(h.zaman), 'DD.MM.YYYY') END, false, array_agg(DISTINCT h.uretim_emri_id) FILTER (WHERE h.cikis_nedeni = 'uretime_sarf'),
         sum(h.miktar)
    FROM urun u JOIN stok_hareketi h ON h.parti_id = u.parti AND h.tur = 'cikis' AND h.cikis_nedeni IN ('sevk', 'uretime_sarf')
   WHERE NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) GROUP BY u.kok, u.lot, h.cikis_nedeni
  UNION ALL
  SELECT g.kok, g.op_no, p.lot_no, n.kalite, NULL, k.kod, k.tur = 'karantina', NULL, sum(LEAST(n.miktar, b.miktar) * a.oran)
    FROM (SELECT emir, malzeme, konum, parti, statu, kalite, sum(m) AS miktar FROM (
            SELECT h.uretim_emri_id AS emir, h.malzeme_id AS malzeme, h.hedef_konum_id AS konum, COALESCE(h.hedef_parti_id, h.parti_id) AS parti, h.hedef_statu_id AS statu,
                   COALESCE(h.hedef_kalite_durumu, 'serbest') AS kalite, h.miktar AS m
              FROM stok_hareketi h JOIN aile f ON f.emir = h.uretim_emri_id WHERE h.hedef_konum_id IS NOT NULL AND h.hedef_statu_id IS NOT NULL
            UNION ALL
            SELECT h.uretim_emri_id, h.malzeme_id, h.kaynak_konum_id, h.parti_id, h.kaynak_statu_id, COALESCE(h.kaynak_kalite_durumu, 'serbest'), -h.miktar
              FROM stok_hareketi h JOIN aile f ON f.emir = h.uretim_emri_id WHERE h.kaynak_konum_id IS NOT NULL AND h.kaynak_statu_id IS NOT NULL) x
           GROUP BY 1, 2, 3, 4, 5, 6 HAVING sum(m) > 0) n
    JOIN stok_bakiye b ON b.malzeme_id = n.malzeme AND b.konum_id = n.konum AND b.parti_id IS NOT DISTINCT FROM n.parti AND b.statu_id = n.statu AND b.kalite_durumu = n.kalite AND b.miktar > 0
    JOIN giris g ON g.emir = n.emir AND g.malzeme = n.malzeme AND g.statu = n.statu JOIN adim a ON a.kok = g.kok AND a.op_no = g.op_no
    JOIN stok_konum k ON k.id = n.konum LEFT JOIN stok_parti p ON p.id = n.parti
   GROUP BY 1, 2, 3, 4, 6, 7
), asan AS (
  -- Bir adımın çıkışında duran kırmızı ve bekleyen, o hâldeki net miktardan çok olamaz: fazlası yanındaki lotsuz eksinin parçasıdır, sayılıp geçmiştir.
  SELECT y.kok, y.op_no, GREATEST(y.kirmizi + y.bekler - GREATEST(n.net * o.oran, 0), 0) AS adet, LEAST(y.kirmizi, GREATEST(y.kirmizi + y.bekler - GREATEST(n.net * o.oran, 0), 0)) AS kirmizi
    FROM (SELECT kok, op_no, COALESCE(sum(adet) FILTER (WHERE kalite = 'red'), 0) AS kirmizi, COALESCE(sum(adet) FILTER (WHERE kalite = 'karar_bekliyor'), 0) AS bekler
            FROM yerler WHERE op_no < 99999 AND kalite IN ('red', 'karar_bekliyor') GROUP BY 1, 2) y
    JOIN (SELECT g.kok, g.op_no, sum(h.net) AS net FROM (SELECT DISTINCT kok, op_no, malzeme, statu FROM giris WHERE statu IS NOT NULL) g
            JOIN hal h ON h.kok = g.kok AND h.malzeme = g.malzeme AND h.statu = g.statu GROUP BY 1, 2) n ON n.kok = y.kok AND n.op_no = y.op_no
    JOIN (SELECT kok, op_no, max(oran) AS oran FROM adim GROUP BY 1, 2) o ON o.kok = y.kok AND o.op_no = y.op_no
), bakilan AS (
  -- Reddi stokta işlenmiş, ama kırmızı parçası sayılıp geçmiş adıma da bakılır.
  SELECT a.kok, a.op_no, a.dugum, a.sira, a.saglam, a.red, a.bekleyen, LEAST(a.red, a.islenmemis + COALESCE(sum(x.kirmizi), 0)) AS islenmemis
    FROM adim a LEFT JOIN asan x ON x.kok = a.kok AND x.op_no >= a.op_no AND NOT a.hatalidan GROUP BY a.kok, a.op_no, a.dugum, a.sira, a.saglam, a.red, a.bekleyen, a.islenmemis
), sonrasi AS (
  SELECT a.kok, a.op_no, a.dugum, a.saglam, a.red, a.bekleyen, a.islenmemis, COALESCE(max(j.saglam), 0) AS s_saglam, COALESCE(max(j.bekleyen), 0) AS s_bekleyen,
         min(j.op_no) FILTER (WHERE j.bekleyen > 0) AS bekleyen_op, COALESCE(sum(j.bekleyen), 0) AS t_bekleyen, COALESCE(sum(j.red), 0) AS t_red
    FROM bakilan a LEFT JOIN adim j ON j.kok = a.kok AND j.sira > a.sira AND j.dugum IS NOT DISTINCT FROM a.dugum
   WHERE (a.red > 0 AND a.islenmemis > 0) OR a.bekleyen > 0 GROUP BY 1, 2, 3, 4, 5, 6, 7
), duran AS (
  SELECT a.kok, a.op_no, a.dugum, COALESCE(sum(y.adet) FILTER (WHERE y.op_no = 99999 AND y.kalite IN ('serbest', 'sartli') AND a.dugum IS NULL), 0) AS urun,
         COALESCE(sum(y.adet) FILTER (WHERE y.kalite = 'karar_bekliyor'), 0) AS bekler, COALESCE(sum(y.adet) FILTER (WHERE y.kalite = 'red'), 0) AS kirmizi
    FROM sonrasi a JOIN yerler y ON y.kok = a.kok AND y.op_no > a.op_no GROUP BY 1, 2, 3
), gecen AS (
  -- Adımın işlenmemiş reddi ile sonrasını sağlam geçenin, adımın sağlamından fazlası: küçüğü. Kalitenin tuttuğu düşülür.
  SELECT x.kok, x.op_no, x.saglam, x.red, x.bekleyen, x.gecen, LEAST(x.islenmemis, GREATEST(x.gecen - x.saglam, x.o_gecen)) - x.tutulan AS adet,
         LEAST(x.islenmemis, x.s_bekleyen, GREATEST(x.s_bekleyen + x.gecen - x.saglam, x.o_giren)) AS kararda, x.bekleyen_op,
         LEAST(x.bekleyen, GREATEST(x.gecen - x.saglam, x.o_erken) - GREATEST(x.islenmemis, 0)) - x.tutulan AS erken
    FROM (SELECT a.*, GREATEST(a.s_saglam, COALESCE(d.urun, 0)) AS gecen, o.gecen AS o_gecen, o.giren AS o_giren, o.erken AS o_erken,
                 GREATEST(GREATEST(COALESCE(d.bekler, 0) - a.t_bekleyen, 0) + GREATEST(COALESCE(d.kirmizi, 0)
                     + COALESCE((SELECT sum(t.adet) FROM tutulmus t WHERE t.kok = a.kok AND t.op_no > a.op_no), 0) - a.t_red, 0)
                   - COALESCE((SELECT sum(v.adet) FROM asan v WHERE v.kok = a.kok AND v.op_no > a.op_no), 0), 0) AS tutulan
            FROM sonrasi a LEFT JOIN duran d ON d.kok = a.kok AND d.op_no = a.op_no AND d.dugum IS NOT DISTINCT FROM a.dugum
            LEFT JOIN onde o ON o.kok = a.kok AND o.op_no = a.op_no AND o.dugum IS NOT DISTINCT FROM a.dugum) x
), gecmis AS (
  SELECT DISTINCT ON (kok) * FROM gecen WHERE red > 0 AND adet > 0 ORDER BY kok, adet DESC, op_no
), gecmis_yeri AS (
  SELECT g.kok, g.op_no, y.op_no AS yer_op, y.lot, y.yer, y.isler, y.cikis, y.kalite, sum(y.adet) AS adet
    FROM (SELECT kok, op_no FROM gecmis UNION SELECT kok, op_no FROM erken) g JOIN yerler y ON y.kok = g.kok AND y.op_no > g.op_no GROUP BY 1, 2, 3, 4, 5, 6, 7, 8
), yerleri AS (
  SELECT kok, op_no, jsonb_agg(jsonb_build_object('opNo', NULLIF(yer_op, 99999), 'lot', lot, 'yer', yer, 'isler', isler, 'cikis', cikis, 'kalite', kalite, 'adet', round(adet, 2)::text)
                               ORDER BY cikis NULLS LAST, yer_op, lot, yer, kalite, adet) AS yerler
    FROM gecmis_yeri GROUP BY 1, 2
), kararda AS (
  SELECT DISTINCT ON (kok) * FROM gecen WHERE red > 0 AND kararda > 0 ORDER BY kok, kararda DESC, op_no
), erken AS (
  SELECT DISTINCT ON (kok) * FROM gecen WHERE erken > 0 ORDER BY kok, erken DESC, op_no
), bekleyen AS (
  SELECT s.emir_id AS emir, i.op_no, sum(s.adet) AS adet FROM v_sayim s LEFT JOIN v_adim i ON i.id = s.is_emri_id
   WHERE s.tur = 'karar_bekliyor' GROUP BY 1, 2 HAVING sum(s.adet) > 0
), takili AS (
  -- Stokta bekleyen, ama hiçbir adımın açık kararında olmayan. Karantinadaki fason dönüşü giriş kontrolünü bekler, takılı değildir.
  SELECT y.kok, y.op_no, y.lot, y.yer, y.adet, EXISTS (SELECT 1 FROM adim j WHERE j.kok = y.kok AND j.op_no < y.op_no AND j.bekleyen > 0) AS onceki_acik, NULL::text AS kol
    FROM yerler y WHERE y.kalite = 'karar_bekliyor' AND NOT y.karantina
     AND NOT EXISTS (SELECT 1 FROM adim j WHERE j.kok = y.kok AND j.bekleyen > 0 AND (j.op_no = y.op_no OR (y.op_no = 99999 AND j.sira = (SELECT max(m.sira) FROM adim m WHERE m.kok = y.kok))))
  UNION ALL
  SELECT ana.id, b.op_no, NULL, NULL, b.adet, false, e.emir_no FROM bekleyen b JOIN v_emir e ON e.id = b.emir JOIN v_emir ana ON ana.id = e.birlestigi_emir_id
)
SELECT q.neden, q.kok, q."opNo", q.adet::text AS adet, q.red, q.saglam, q.bekleyen, q."bekleyenOp", q.yeniden, q.kol, q."oncekiAcik", COALESCE(q.yerler, '[]'::jsonb) AS yerler
  FROM (
    SELECT 'gecmis' AS neden, g.kok, g.op_no AS "opNo", round(g.adet) AS adet, g.red::int AS red, g.saglam::int AS saglam, g.bekleyen::int AS bekleyen, NULL::int AS "bekleyenOp",
           (SELECT COALESCE(sum(s.adet), 0)::int FROM aile a JOIN v_adim i ON i.uretim_emri_id = a.emir AND i.tur IN ('rework', 'tamir') JOIN v_sayim s ON s.is_emri_id = i.id AND s.tur = 'saglam'
             WHERE a.kok = g.kok) AS yeniden, NULL AS kol, false AS "oncekiAcik", y.yerler
      FROM gecmis g LEFT JOIN yerleri y ON y.kok = g.kok AND y.op_no = g.op_no
    UNION ALL
    SELECT 'erken', r.kok, r.op_no, round(r.erken), r.red::int, r.saglam::int, r.bekleyen::int, NULL, 0, NULL, false, y.yerler
      FROM erken r LEFT JOIN yerleri y ON y.kok = r.kok AND y.op_no = r.op_no
    UNION ALL
    SELECT 'kararda', k.kok, k.op_no, round(k.kararda), k.red::int, k.saglam::int, k.bekleyen::int, k.bekleyen_op, 0, NULL, false, NULL FROM kararda k
    UNION ALL
    SELECT 'takili', t.kok, NULLIF(t.op_no, 99999), round(sum(t.adet), 2), 0, 0, 0, NULL, 0, t.kol, bool_or(t.onceki_acik),
           jsonb_agg(jsonb_build_object('opNo', NULLIF(t.op_no, 99999), 'lot', t.lot, 'yer', t.yer, 'isler', NULL, 'cikis', NULL, 'kalite', 'karar_bekliyor', 'adet', round(t.adet, 2)::text) ORDER BY t.lot, t.yer, t.adet)
      FROM takili t GROUP BY t.kok, t.op_no, t.kol) q
 ORDER BY q.neden, q.kok, q."opNo"`, [...veri(k), [...birakan], AYRILAN_REDDI]);

// Hatalı kayıtlarının parçasının durduğu lotlar; lot akışı kapalıyken hatalı parçanın kendi lotu yoktur.
export const hataliLotlari = (db: Db, kayitIdler: readonly number[]): Promise<{ kayitId: number; lot: string }[]> => db.sorgu<{ kayitId: number; lot: string }>(
  `SELECT DISTINCT r.hatali_kaydi_id AS "kayitId", p.lot_no AS lot FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id
    WHERE r.hatali_kaydi_id = ANY($1::int[]) AND p.lot_no IS NOT NULL ORDER BY 1, 2`, [[...kayitIdler]]);

// Alış lotunun numarasıyla yazılmış uygunsuzluk o lottan doğmuş üretim lotuna işlememiş (5504): lotta hâlâ kırmızı olmayan parça duruyor.
// kayitlar yeniden eskiye sıralıdır; üretim lotunun kendi kaydı varsa en yenisi geçerlidir.
export interface IslemeyenLot { uygunsuzluk: string; alisLotu: string; uretimLotu: string; emirId: number; malzemeId: number; miktar: string }
export const islemeyenLotlar = (db: Db, kayitlar: readonly { no: string; lot: string; birakti: boolean }[]): Promise<IslemeyenLot[]> => db.sorgu<IslemeyenLot>(
  `WITH kayit AS MATERIALIZED (SELECT * FROM unnest($1::text[], $2::text[], $3::boolean[]) WITH ORDINALITY t(no, lot, birakti, sira)), duran AS (
     SELECT r.lot_no AS ul, k.lot_no AS lt, r.uretim_emri_id AS emir, k.malzeme_id AS malzeme, sum(s.miktar) AS miktar
       FROM stok_refakat_partisi r JOIN stok_parti k ON k.id = r.parti_id JOIN stok_parti p ON p.refakat_partisi_id = r.id AND p.malzeme_id = k.malzeme_id
       JOIN stok_bakiye s ON s.parti_id = p.id AND s.miktar > 0 AND s.kalite_durumu <> 'red'
      WHERE r.lot_no IS NOT NULL AND upper(k.lot_no) = ANY($2::text[]) GROUP BY 1, 2, 3, 4)
   SELECT DISTINCT ON (d.ul) y.no AS uygunsuzluk, d.lt AS "alisLotu", d.ul AS "uretimLotu", d.emir AS "emirId", d.malzeme AS "malzemeId", d.miktar::text AS miktar
     FROM kayit y JOIN duran d ON y.lot = upper(d.lt)
     LEFT JOIN LATERAL (SELECT z.birakti FROM kayit z WHERE z.lot = upper(d.ul) ORDER BY z.sira LIMIT 1) u ON true
    WHERE NOT y.birakti AND NOT COALESCE(u.birakti, false) ORDER BY d.ul, y.sira`,
  [kayitlar.map((x) => x.no), kayitlar.map((x) => x.lot), kayitlar.map((x) => x.birakti)]);

// Son operasyonda sağlam sayılan parçası ürün stoğuna girmeyip istasyonda ham malzeme satırına yazılmış işler (5509). kalan: stok birimiyle; yanlış
// yazılan partinin satırında bugün durandan çok olamaz. Hareketten sonra o yerde o malzemede sayım farkı yazıldıysa satır düşer.
export interface GirmeyenUrun { emirId: number; malzemeId: number; konumKod: string; kalan: string; sayilan: number | null; giren: string }
export const girmeyenUrunler = (db: Db, isler: readonly { id: number; malzemeNo: number | null; sonSaglam: number | null }[]): Promise<GirmeyenUrun[]> => db.sorgu<GirmeyenUrun>(
  `WITH v_is AS MATERIALIZED (SELECT * FROM unnest($1::int[], $2::int[], $3::int[]) t(id, malzeme_no, son_saglam)), net AS (
     SELECT x.emir, x.malzeme_id, x.konum_id, x.parti_id, x.statu_id, sum(x.miktar) AS miktar, max(x.id) AS son
       FROM (SELECT h.id, h.uretim_emri_id AS emir, h.malzeme_id, h.hedef_konum_id AS konum_id, COALESCE(h.hedef_parti_id, h.parti_id) AS parti_id, h.kaynak_statu_id AS statu_id, h.miktar
               FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($1::int[]) AND h.kaynak_statu_id IS NOT NULL AND h.hedef_statu_id IS NULL AND h.kaynak_konum_id IS NOT NULL AND h.hedef_konum_id IS NOT NULL
             UNION ALL
             SELECT h.id, h.uretim_emri_id, h.malzeme_id, h.kaynak_konum_id, h.parti_id, h.hedef_statu_id, -h.miktar
               FROM stok_hareketi h WHERE h.uretim_emri_id = ANY($1::int[]) AND h.hedef_statu_id IS NOT NULL AND h.kaynak_statu_id IS NULL AND h.kaynak_konum_id IS NOT NULL AND h.hedef_konum_id IS NOT NULL) x
      GROUP BY 1, 2, 3, 4, 5 HAVING sum(x.miktar) > 0), kalan AS (
     SELECT n.emir, n.malzeme_id, n.konum_id, LEAST(sum(n.miktar), (SELECT COALESCE(sum(b.miktar), 0) FROM stok_bakiye b
              WHERE b.malzeme_id = n.malzeme_id AND b.konum_id = n.konum_id AND b.statu_id IS NULL AND b.parti_id IS NOT DISTINCT FROM n.parti_id)) AS miktar
       FROM net n
      WHERE NOT EXISTS (SELECT 1 FROM stok_hareketi s WHERE s.malzeme_id = n.malzeme_id AND s.id > n.son AND s.tur IN ('sayim_fazla', 'sayim_eksik') AND COALESCE(s.kaynak_konum_id, s.hedef_konum_id) = n.konum_id
                           AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = s.id))
      GROUP BY n.emir, n.malzeme_id, n.konum_id, n.parti_id)
   SELECT i.id AS "emirId", k.malzeme_id AS "malzemeId", min(y.kod) AS "konumKod", sum(k.miktar)::text AS kalan, i.son_saglam AS sayilan,
          (SELECT COALESCE(sum(CASE WHEN h.kaynak_konum_id IS NULL THEN h.miktar WHEN h.hedef_konum_id IS NULL AND h.tur <> 'cikis' THEN -h.miktar ELSE 0 END), 0)::text
             FROM stok_hareketi h WHERE h.uretim_emri_id = i.id AND h.malzeme_id = i.malzeme_no) AS giren
     FROM kalan k JOIN v_is i ON i.id = k.emir JOIN stok_konum y ON y.id = k.konum_id
    WHERE k.miktar > 0 AND k.malzeme_id IS DISTINCT FROM i.malzeme_no GROUP BY i.id, i.son_saglam, i.malzeme_no, k.malzeme_id ORDER BY i.id`,
  [isler.map((x) => x.id), isler.map((x) => x.malzemeNo), isler.map((x) => x.sonSaglam)]);

// Eksik alınan ham madde teslimin yerinde kalan parçası işin eksisine sayılıp stoktan düşülmüş (5576). Kapanış, teslimin kendi kaynağından, o yerde numara
// almış lottan çekilendir. Lot ya da üst lotu oraya başka yerden de geldiyse düşüm doğru olabilir: gelen, çekilenin hepsine yetiyorsa satır yoktur, yetmiyorsa
// miktar bilinmez. Metin eşlemesi teslim numarasıyladır. Sonra o yerde o malzemede sayım farkı yazıldıysa satır düşer.
export interface EksikTeslim { emirId: number; malzemeId: number; lot: string; teslimler: string[]; yer: string; hedef: string; miktar: string | null; orada: string }
export const eksikTeslimdenDusenler = (db: Db): Promise<EksikTeslim[]> => db.sorgu<EksikTeslim>(
  `WITH RECURSIVE kapanis AS MATERIALIZED (
     SELECT h.id, h.miktar, h.malzeme_id, h.parti_id, h.kaynak_konum_id, h.hedef_konum_id, h.uretim_emri_id AS emir, t.no
       FROM stok_hareketi h JOIN stok_teslim t ON t.no = split_part(h.aciklama, ' ', 2) AND t.durum = 'teslim' AND t.statu_id IS NULL
                                              AND t.malzeme_id = h.malzeme_id AND t.parti_id = h.parti_id AND t.kaynak_konum_id = h.kaynak_konum_id
      WHERE h.tur = 'transfer' AND h.aciklama LIKE 'Teslim % ${EKSI_KAPANDI}%' AND h.kaynak_statu_id IS NULL AND h.hedef_statu_id IS NULL AND h.hedef_parti_id IS NULL
        AND h.hedef_konum_id <> h.kaynak_konum_id AND h.uretim_emri_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
        AND EXISTS (SELECT 1 FROM stok_hareketi n JOIN stok_parti p ON p.id = n.hedef_parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
                     WHERE n.hedef_parti_id = h.parti_id AND n.tur = 'transfer' AND r.lot_no IS NOT NULL AND n.hedef_statu_id IS NULL
                       AND n.kaynak_konum_id = h.kaynak_konum_id AND n.hedef_konum_id = h.kaynak_konum_id AND n.id < h.id)
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi s WHERE s.malzeme_id = h.malzeme_id AND s.id > h.id AND s.tur IN ('sayim_fazla', 'sayim_eksik')
                           AND COALESCE(s.kaynak_konum_id, s.hedef_konum_id) = h.kaynak_konum_id AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = s.id))
   ), ata AS (
     SELECT DISTINCT k.parti_id, k.parti_id AS ata_id, k.malzeme_id, k.kaynak_konum_id FROM kapanis k
     UNION
     SELECT a.parti_id, n.parti_id, a.malzeme_id, a.kaynak_konum_id
       FROM ata a JOIN stok_hareketi n ON n.hedef_parti_id = a.ata_id AND n.tur = 'transfer' AND n.hedef_statu_id IS NULL AND n.kaynak_konum_id = a.kaynak_konum_id AND n.hedef_konum_id = a.kaynak_konum_id
       JOIN stok_parti p ON p.id = n.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id AND r.lot_no IS NOT NULL
   ), payli AS (
     SELECT k.*, sum(k.miktar) OVER (PARTITION BY k.parti_id, k.malzeme_id, k.kaynak_konum_id ORDER BY k.id) AS cekilen,
            (SELECT COALESCE(sum(n.miktar), 0) FROM ata a JOIN stok_hareketi n ON COALESCE(n.hedef_parti_id, n.parti_id) = a.ata_id
              WHERE a.parti_id = k.parti_id AND a.malzeme_id = k.malzeme_id AND a.kaynak_konum_id = k.kaynak_konum_id AND n.malzeme_id = k.malzeme_id AND n.hedef_konum_id = k.kaynak_konum_id
                AND n.hedef_statu_id IS NULL AND n.kaynak_konum_id IS DISTINCT FROM k.kaynak_konum_id AND n.tur <> 'geri_alma' AND n.id < k.id
                AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = n.id)) AS gelen
       FROM kapanis k)
   SELECT y.emir AS "emirId", y.malzeme_id AS "malzemeId", r.lot_no AS lot, array_agg(DISTINCT y.no ORDER BY y.no) AS teslimler, kk.kod AS yer, min(hk.kod) AS hedef,
          CASE WHEN bool_and(y.gelen = 0) THEN sum(y.miktar)::text END AS miktar,
          (SELECT COALESCE(sum(b.miktar), 0)::text FROM stok_bakiye b WHERE b.malzeme_id = y.malzeme_id AND b.parti_id = y.parti_id AND b.konum_id = y.kaynak_konum_id AND b.statu_id IS NULL) AS orada
     FROM payli y JOIN stok_parti p ON p.id = y.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
     JOIN stok_konum kk ON kk.id = y.kaynak_konum_id JOIN stok_konum hk ON hk.id = y.hedef_konum_id
    WHERE y.cekilen > y.gelen GROUP BY y.emir, y.malzeme_id, y.parti_id, r.lot_no, y.kaynak_konum_id, kk.kod ORDER BY y.emir, r.lot_no, kk.kod`);

// İşin istasyondan geri döndürdüğü ham madde yerinde dururken aynı alıştan teslim alınmış, işin eksisi dönenden değil gelenden kapanmış ya da açık kalmış
// (5586). Hareketler sırasıyla gelir, ne kadarının dönenden kapanması gerektiğini kurallar bulur (donenKapanmayan). alis: lotların doğduğu alış lotu.
export interface DonusHareketi { tur: 'don' | 'al' | 'kapat' | 'cik' | 'eksi' | 'azalt' | 'sayim'; miktar: string; gonderim: string | null; sira: string; no: string | null }
export interface DonusAkisi { emirId: number; malzemeId: number; yer: string; hedef: string; lotlar: string[]; orada: string; hareketler: DonusHareketi[] }
export const donusAkislari = (db: Db): Promise<DonusAkisi[]> => db.sorgu<DonusAkisi>(
  `WITH donen AS MATERIALIZED (
     SELECT d.uretim_emri_id AS emir, d.malzeme_id AS malzeme, d.hedef_konum_id AS yer, d.kaynak_konum_id AS ist, r.parti_id AS alis, min(d.id) AS ilk
       FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id JOIN stok_hareketi d ON d.parti_id = p.id AND d.tur = 'transfer' AND d.uretim_emri_id = r.uretim_emri_id
      WHERE r.lot_no IS NOT NULL AND r.parti_id IS NOT NULL AND d.kaynak_konum_id <> d.hedef_konum_id AND d.kaynak_statu_id IS NULL AND d.hedef_statu_id IS NULL AND d.aciklama LIKE 'Teslim %'
        AND EXISTS (SELECT 1 FROM stok_hareketi e WHERE e.uretim_emri_id = d.uretim_emri_id AND e.malzeme_id = d.malzeme_id AND e.parti_id IS NULL AND e.onayli_eksi AND e.kaynak_konum_id = d.kaynak_konum_id AND e.kaynak_statu_id IS NULL)
      GROUP BY 1, 2, 3, 4, 5
   ), duran AS MATERIALIZED (
     SELECT d.*, l.lotlar, l.miktar FROM donen d JOIN LATERAL (
       SELECT array_agg(r.lot_no ORDER BY r.lot_no) AS lotlar, sum(b.miktar) AS miktar FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id JOIN stok_bakiye b ON b.parti_id = p.id
        WHERE r.parti_id = d.alis AND r.uretim_emri_id = d.emir AND r.lot_no IS NOT NULL AND b.malzeme_id = d.malzeme AND b.konum_id = d.yer AND b.statu_id IS NULL AND b.kalite_durumu = 'serbest' AND b.miktar > 0) l ON l.miktar > 0
   ), h AS (
     SELECT d.emir, d.malzeme, d.yer, d.ist, d.alis, h.id, h.miktar,
            CASE WHEN h.parti_id IS NULL THEN CASE WHEN h.kaynak_konum_id = d.ist AND h.kaynak_statu_id IS NULL AND h.onayli_eksi AND (h.hedef_statu_id IS NOT NULL OR h.cikis_nedeni IN ('uretime_sarf', 'fire')) THEN 'eksi'
                                                   WHEN h.hedef_konum_id = d.ist AND h.hedef_statu_id IS NULL AND (h.kaynak_statu_id IS NOT NULL OR h.tur = 'geri_alma') AND NOT kapanis THEN 'azalt' END
                 WHEN lot.alis IS DISTINCT FROM d.alis OR h.kaynak_statu_id IS NOT NULL THEN NULL
                 WHEN h.kaynak_konum_id = d.ist AND h.hedef_konum_id = d.yer AND h.hedef_statu_id IS NULL THEN 'don'
                 WHEN h.kaynak_konum_id = d.yer AND h.hedef_konum_id = d.ist THEN CASE WHEN kapanis THEN 'kapat' ELSE 'al' END
                 WHEN h.kaynak_konum_id = d.yer AND h.hedef_konum_id IS DISTINCT FROM d.yer THEN 'cik' END AS tur, split_part(h.aciklama, ' ', 2) AS no
       FROM duran d JOIN stok_hareketi h ON h.uretim_emri_id = d.emir AND h.malzeme_id = d.malzeme CROSS JOIN LATERAL (SELECT COALESCE(h.aciklama LIKE '%${EKSI_KAPANDI}%', false) AS kapanis) k
       LEFT JOIN LATERAL (SELECT COALESCE(r.parti_id, p.id) AS alis FROM stok_parti p LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id AND r.lot_no IS NOT NULL WHERE p.id = h.parti_id) lot ON true
      WHERE h.parti_id IS NULL OR NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
     UNION ALL
     SELECT d.emir, d.malzeme, d.yer, d.ist, d.alis, s.id, s.miktar, 'sayim', NULL FROM duran d JOIN stok_hareketi s ON s.malzeme_id = d.malzeme AND s.tur IN ('sayim_fazla', 'sayim_eksik') AND s.id > d.ilk
        AND COALESCE(s.kaynak_konum_id, s.hedef_konum_id) = d.yer AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = s.id)
   )
   SELECT d.emir AS "emirId", d.malzeme AS "malzemeId", k.kod AS yer, i.kod AS hedef, d.lotlar, d.miktar::text AS orada,
          (SELECT json_agg(json_build_object('tur', h.tur, 'miktar', h.miktar::text, 'sira', h.id::text, 'no', CASE WHEN h.tur = 'al' THEN h.no END,
                    'gonderim', CASE WHEN h.tur = 'al' THEN (SELECT (SELECT max(o.id) FROM h o WHERE o.emir = d.emir AND o.malzeme = d.malzeme AND o.id < h.id AND (SELECT z.zaman FROM stok_hareketi z WHERE z.id = o.id) <= t.gonderim)::text FROM stok_teslim t WHERE t.hareket_id = h.id) END) ORDER BY h.id)
             FROM h WHERE h.tur IS NOT NULL AND (h.emir, h.malzeme, h.yer, h.ist, h.alis) = (d.emir, d.malzeme, d.yer, d.ist, d.alis)) AS hareketler
     FROM duran d JOIN stok_konum k ON k.id = d.yer JOIN stok_konum i ON i.id = d.ist ORDER BY d.emir, k.kod, i.kod, d.alis`);
// 5771: işlenmiş parçası istasyonda kırmızı duran işin (5772: bölünmüşse ailesinin) aynı hâlde açık lotsuz eksisi: kırmızı parça teslim alınmadan sayılmış,
// devamı serbest ilerlemiştir. Yoldaki sağlam parça alınınca kendi eksisini kapatır; o kadarı kırmızıdan değildir.
export interface DuranKirmizi { emirId: number; malzemeId: number; statuId: number; miktar: string; lotlar: string[]; yerler: string[] }
export const duranKirmizilar = (db: Db): Promise<DuranKirmizi[]> => db.sorgu<DuranKirmizi>(
  `SELECT r.uretim_emri_id AS "emirId", b.malzeme_id AS "malzemeId", b.statu_id AS "statuId", sum(b.miktar)::text AS miktar, array_agg(DISTINCT r.lot_no) AS lotlar, array_agg(DISTINCT k.kod) AS yerler
     FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id AND r.lot_no IS NOT NULL JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.kalite_durumu = 'red' AND b.statu_id IS NOT NULL AND b.miktar > 0 AND r.uretim_emri_id IS NOT NULL AND ${HATALI_PAYI_DEGIL_SQL('b')} GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`);
export interface IsEksisi { emirId: number; opNo: number | null; malzemeId: number; statuId: number; miktar: string }
export const islerinAcikEksileri = (db: Db, emirler: readonly number[], malzemeler: readonly number[]): Promise<IsEksisi[]> => db.sorgu<IsEksisi>(
  `WITH eksi AS (
     SELECT x.emir, x.malzeme, x.statu, sum(LEAST(-x.net, -b.miktar)) AS miktar, min(x.op) AS op FROM (
       SELECT h.uretim_emri_id AS emir, h.malzeme_id AS malzeme, y.statu, y.konum, sum(y.yon * h.miktar) AS net, min(${YAZILAN_OP}) FILTER (WHERE h.onayli_eksi AND y.yon = -1) AS op
         FROM stok_hareketi h
        CROSS JOIN LATERAL (VALUES (h.kaynak_konum_id, h.kaynak_statu_id, COALESCE(h.kaynak_kalite_durumu, 'serbest'), h.parti_id, -1),
                                   (h.hedef_konum_id, h.hedef_statu_id, COALESCE(h.hedef_kalite_durumu, 'serbest'), COALESCE(h.hedef_parti_id, h.parti_id), 1)) AS y(konum, statu, kalite, parti, yon)
        WHERE h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = ANY($2::int[]) AND y.konum IS NOT NULL AND y.statu IS NOT NULL AND y.parti IS NULL AND y.kalite = 'serbest'
        GROUP BY 1, 2, 3, 4 HAVING sum(y.yon * h.miktar) < 0) x
       JOIN stok_bakiye b ON b.malzeme_id = x.malzeme AND b.statu_id = x.statu AND b.konum_id = x.konum AND b.parti_id IS NULL AND b.kalite_durumu = 'serbest' AND b.miktar < 0 GROUP BY 1, 2, 3)
   SELECT emir AS "emirId", op AS "opNo", malzeme AS "malzemeId", statu AS "statuId", kalan::text AS miktar FROM (
     SELECT e.*, e.miktar - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.uretim_emri_id = e.emir AND t.malzeme_id = e.malzeme AND t.statu_id = e.statu AND t.kalite_durumu = 'serbest'), 0) AS kalan
       FROM eksi e) z WHERE kalan > 0 ORDER BY 1, 3, 4`, [emirler, malzemeler]);
// 5777: ailenin o hâlden ilerlettiği parçadan (sonraki hâller ve ürün) hâlâ kırmızı olmayan ya da elden çıkmış olan var mı; döneni sıra numarasıdır. Yoksa
// ilerleyen kırmızıya alınmıştır, bakılacak bir şey kalmaz. Eksi kolda, ürün kolun katıldığı işte olabilir; parça lotsuz da durabilir.
export const kirmiziOlmadanIlerleyenler = async (db: Db, l: readonly { emirler: readonly number[]; malzemeId: number; statuId: number }[]): Promise<Set<number>> => new Set((await db.sorgu<{ sira: number }>(
  `WITH RECURSIVE uye AS (SELECT * FROM unnest($1::int[], $2::int[]) t(sira, emir)),
   bas AS (SELECT * FROM unnest($3::int[], $4::int[], $5::int[]) t(sira, malzeme, statu)),
   yol AS (
     SELECT sira, malzeme, statu FROM bas
     UNION
     SELECT y.sira, y.malzeme, h.hedef_statu_id FROM yol y JOIN uye u ON u.sira = y.sira JOIN stok_hareketi h ON h.uretim_emri_id = u.emir AND h.malzeme_id = y.malzeme AND h.tur = 'transfer'
                                                                       AND h.kaynak_statu_id = y.statu AND h.hedef_statu_id <> y.statu AND h.kaynak_konum_id IS NOT NULL
      WHERE NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
   ), ileri AS (
     SELECT DISTINCT y.sira, y.malzeme, y.statu, COALESCE(h.hedef_parti_id, h.parti_id) AS parti, h.hedef_konum_id AS konum
       FROM yol y JOIN bas b ON b.sira = y.sira AND b.statu <> y.statu JOIN uye u ON u.sira = y.sira JOIN stok_hareketi h ON h.uretim_emri_id = u.emir AND h.malzeme_id = y.malzeme AND h.hedef_statu_id = y.statu
     UNION
     SELECT DISTINCT u.sira, h.malzeme_id, NULL::int, h.parti_id, h.hedef_konum_id FROM uye u JOIN stok_hareketi h ON h.uretim_emri_id = u.emir AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim')
   SELECT DISTINCT i.sira FROM ileri i
    WHERE EXISTS (SELECT 1 FROM stok_bakiye b WHERE b.malzeme_id = i.malzeme AND b.statu_id IS NOT DISTINCT FROM i.statu AND b.parti_id IS NOT DISTINCT FROM i.parti AND b.kalite_durumu <> 'red' AND b.miktar > 0
                     AND (i.parti IS NOT NULL OR b.konum_id = i.konum))
       OR (i.statu IS NULL AND EXISTS (SELECT 1 FROM stok_hareketi c WHERE c.parti_id = i.parti AND c.malzeme_id = i.malzeme AND c.tur = 'cikis' AND COALESCE(c.kaynak_kalite_durumu, 'serbest') <> 'red'))`,
  [l.flatMap((x, n) => x.emirler.map(() => n)), l.flatMap((x) => [...x.emirler]), l.map((_x, n) => n), l.map((x) => x.malzemeId), l.map((x) => x.statuId)])).map((x) => x.sira));
// 5771: kırmızı lotu geldiğinde eksisi kapanan, ürünü ise sevke ayrılmış ya da elden çıkmış olduğundan kırmızıya alınamayan işler. Kapanış notundan
// tanınır; miktar ürün adedidir: kırmızı parçanın payına düşen üründen kırmızı girmiş ya da kırmızıya alınmış olan çıkar.
export const kirmiziylaKapananlar = async (db: Db): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `SELECT DISTINCT h.uretim_emri_id AS id FROM stok_hareketi h WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.kaynak_kalite_durumu = 'red' AND h.parti_id IS NOT NULL
      AND h.uretim_emri_id IS NOT NULL AND h.aciklama LIKE $1 AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) ORDER BY 1`, [`%${EKSI_KAPANDI}%`])).map((x) => x.id);
export interface KirmizisizUrun { emirId: number; miktar: string; lotlar: string[] }
export const kirmiziyaAlinamayanlar = (db: Db, isler: readonly { emirId: number; emirler: readonly number[] }[]): Promise<KirmizisizUrun[]> => db.sorgu<KirmizisizUrun>(
  `WITH uye AS (SELECT * FROM unnest($1::int[], $2::int[]) t(asil, emir)),
   sarf AS (
     SELECT u.asil, h.malzeme_id, h.kaynak_statu_id, h.parti_id, h.kaynak_kalite_durumu AS kalite, h.aciklama, h.miktar - COALESCE((SELECT sum(g.miktar) FROM stok_hareketi g WHERE g.geri_alinan_id = h.id), 0) AS m
       FROM uye u JOIN stok_hareketi h ON h.uretim_emri_id = u.emir AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf'),
   oran AS (
     SELECT asil, max(o) AS o FROM (
       SELECT asil, COALESCE(sum(m) FILTER (WHERE kalite = 'red'), 0) / NULLIF(sum(m), 0) AS o FROM sarf
        GROUP BY asil, malzeme_id, kaynak_statu_id HAVING bool_or(m > 0 AND kalite = 'red' AND parti_id IS NOT NULL AND aciklama LIKE $3)) x GROUP BY 1),
   giris AS (
     SELECT u.asil, h.malzeme_id, h.parti_id, h.hedef_kalite_durumu AS kalite, h.miktar - COALESCE((SELECT sum(g.miktar) FROM stok_hareketi g WHERE g.geri_alinan_id = h.id), 0) AS m
       FROM uye u JOIN stok_hareketi h ON h.uretim_emri_id = u.emir AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim' WHERE EXISTS (SELECT 1 FROM oran o WHERE o.asil = u.asil)),
   kirmizi AS (
     SELECT l.asil, sum(CASE WHEN h.tur = 'geri_alma' AND h.kaynak_kalite_durumu = 'red' THEN -h.miktar
                             WHEN h.hedef_kalite_durumu = 'red' AND h.kaynak_kalite_durumu IS DISTINCT FROM 'red' THEN h.miktar ELSE 0 END) AS m
       FROM (SELECT DISTINCT asil, malzeme_id, parti_id FROM giris) l JOIN stok_hareketi h ON h.malzeme_id = l.malzeme_id AND h.parti_id = l.parti_id GROUP BY 1)
   SELECT asil AS "emirId", eksik::text AS miktar, lotlar FROM (
     SELECT g.asil, round(o.o * sum(g.m), 0) - COALESCE(k.m, 0) AS eksik, COALESCE(array_agg(DISTINCT p.lot_no) FILTER (WHERE p.lot_no IS NOT NULL), '{}') AS lotlar
       FROM giris g JOIN oran o ON o.asil = g.asil LEFT JOIN kirmizi k ON k.asil = g.asil LEFT JOIN stok_parti p ON p.id = g.parti_id GROUP BY g.asil, o.o, k.m) x
    WHERE eksik > 0 ORDER BY 1`, [isler.flatMap((x) => x.emirler.map(() => x.emirId)), isler.flatMap((x) => [...x.emirler]), `%${EKSI_KAPANDI}%`]);
