// 5702: etikette yazan ham madde lotları. Okumalar topludur, sorgu sayısı etiket sayısıyla büyümez.
import type { Db } from '#cekirdek/db.ts';

const GECERLI = 'h.geri_alinan_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)';
// Üretim lotunun kendi partisi; ürün partisinin numarası karttan ayrıdır (parti-izi sorgularındaki LOTUN_PARTISI).
const URETIM_LOTU = (p: string): string => `EXISTS (SELECT 1 FROM stok_refakat_partisi l WHERE l.id = ${p}.refakat_partisi_id AND l.lot_no = ${p}.lot_no)`;

export interface EtiketPartisi { partiId: number; malzemeId: number; uretimEmriId: number | null }
export const etiketPartileri = (db: Db, partiIdler: readonly number[]): Promise<EtiketPartisi[]> => db.sorgu(
  'SELECT id::int AS "partiId", malzeme_id AS "malzemeId", uretim_emri_id AS "uretimEmriId" FROM stok_parti WHERE id = ANY($1::bigint[]) ORDER BY id', [[...partiIdler]]);

// Emrin ham malzemeden çektiği net miktar, lot başına (lotsuz: null): işlenmiş hâle geçen ve ham hâlden düşülen. Malzemesi sayımdan sonra
// gelen parçada lotsuz çekiş geri döner, yerine lot yazılır; net yalnız bugün geçerli olanı bırakır. Fire parçaya girmez, sayılmaz.
export interface CekilenLot { emirId: number; malzemeId: number; partiId: number | null }
const CEKIS = '(CASE WHEN h.id = a.id THEN 1 ELSE -1 END) * (CASE WHEN a.kaynak_statu_id IS NULL THEN 1 ELSE -1 END) * h.miktar';
export const emirlerinCektigiLotlar = (db: Db, emirIdler: readonly number[], malzemeIdler: readonly number[]): Promise<CekilenLot[]> => db.sorgu(
  `SELECT a.uretim_emri_id AS "emirId", a.malzeme_id AS "malzemeId", a.parti_id::int AS "partiId"
     FROM stok_hareketi h JOIN stok_hareketi a ON a.id = COALESCE(h.geri_alinan_id, h.id)
    WHERE a.uretim_emri_id = ANY($1::int[]) AND a.malzeme_id = ANY($2::int[])
      AND ((a.tur = 'cikis' AND a.cikis_nedeni = 'uretime_sarf' AND a.kaynak_statu_id IS NULL)
        OR (a.tur = 'transfer' AND (a.kaynak_statu_id IS NULL) <> (a.hedef_statu_id IS NULL)))
    GROUP BY 1, 2, 3 HAVING sum(${CEKIS}) > 0 ORDER BY 1, 2, 3 NULLS LAST`, [[...emirIdler], [...malzemeIdler]]);

// İşlere verilen ham lotların üretim yerlerine girişi, çıkışı ve oradaki hareketi, sırayla. Oradaki hareket bölünme ya da bir işin
// adıyla başka istasyona gitmedir. Dönüş emirsiz yazılabildiği için lotun bütün hareketleri gelir; kime ait olduğunu kural bulur
// (uretimdeKalanlar).
export interface VerisHareketi { emirId: number | null; malzemeId: number; partiId: number; hedefPartiId: number; miktar: string; uretimden: boolean; uretime: boolean }
const YALNIZ_VERIS = "h.tur = 'transfer' AND h.kaynak_statu_id IS NULL AND h.hedef_statu_id IS NULL";
// İşlenmiş hâle geçen ve düşülen miktar da üretimden çıkış sayılır, geri dönen giriş.
const ISLENEN_DUSER = "(h.kaynak_statu_id IS NULL AND h.tur IN ('transfer', 'cikis') OR h.hedef_statu_id IS NULL AND h.tur = 'transfer')";
const VERIS_HAREKETLERI = (isin: string, secim: string): string => `WITH RECURSIVE isin(parti) AS (${isin})
   SELECT h.uretim_emri_id AS "emirId", h.malzeme_id AS "malzemeId", h.parti_id::int AS "partiId", COALESCE(h.hedef_parti_id, h.parti_id)::int AS "hedefPartiId", h.miktar::text AS miktar, y.uretimden, y.uretime
     FROM isin JOIN stok_hareketi h ON h.parti_id = isin.parti JOIN stok_konum k ON k.id = h.kaynak_konum_id LEFT JOIN stok_konum v ON v.id = h.hedef_konum_id
     CROSS JOIN LATERAL (SELECT k.tur = ANY($1::text[]) AND h.kaynak_statu_id IS NULL AS uretimden, COALESCE(v.tur = ANY($1::text[]), false) AND h.hedef_statu_id IS NULL AS uretime) y
    WHERE ${secim} AND ${GECERLI} AND (y.uretimden <> y.uretime OR (y.uretimden AND (h.hedef_parti_id <> h.parti_id OR h.uretim_emri_id IS NOT NULL)))
    ORDER BY h.id`;
export const verilenLotlarinHareketleri = (db: Db, emirIdler: readonly number[], malzemeIdler: readonly number[], uretimYerleri: readonly string[]): Promise<VerisHareketi[]> => db.sorgu(
  VERIS_HAREKETLERI(`SELECT DISTINCT x.parti FROM stok_hareketi h CROSS JOIN LATERAL (VALUES (h.parti_id), (h.hedef_parti_id)) x(parti)
      WHERE h.uretim_emri_id = ANY($2::int[]) AND h.malzeme_id = ANY($3::int[]) AND h.tur = 'transfer' AND h.kaynak_statu_id IS NULL AND x.parti IS NOT NULL`, YALNIZ_VERIS),
  [[...uretimYerleri], [...emirIdler], [...malzemeIdler]]);
// Lotların ve ayrıldıkları lotların hareketleri: üretimde bölünen lotun işi, ayrıldığı lotun girişinden bilinir.
export const lotlarinVerisHareketleri = (db: Db, partiIdler: readonly number[], uretimYerleri: readonly string[]): Promise<VerisHareketi[]> => db.sorgu(
  VERIS_HAREKETLERI(`SELECT x::bigint FROM unnest($2::bigint[]) x
      UNION SELECT h.parti_id::bigint FROM isin JOIN stok_hareketi h ON h.hedef_parti_id = isin.parti WHERE h.tur = 'transfer' AND h.kaynak_statu_id IS NULL AND h.parti_id IS NOT NULL`, ISLENEN_DUSER),
  [[...uretimYerleri], [...partiIdler]]);

// Lotun kendi işi ve üretim yerlerinde işlenmeden duran miktarı.
export interface LotunIsi { partiId: number; uretimEmriId: number | null; bakiye: string }
export const lotlarinKendiIsi = (db: Db, partiIdler: readonly number[], uretimYerleri: readonly string[]): Promise<LotunIsi[]> => db.sorgu(
  `SELECT p.id::int AS "partiId", p.uretim_emri_id AS "uretimEmriId", COALESCE((SELECT sum(b.miktar) FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
            WHERE b.parti_id = p.id AND b.statu_id IS NULL AND k.tur = ANY($2::text[])), 0)::text AS bakiye
     FROM stok_parti p WHERE p.id = ANY($1::bigint[]) ORDER BY p.id`, [[...partiIdler], [...uretimYerleri]]);
// Lotu işlenmiş hâle getiren işler.
export const lotlariIsleyenler = (db: Db, partiIdler: readonly number[]): Promise<{ partiId: number; emirId: number }[]> => db.sorgu(
  `SELECT x.parti::int AS "partiId", h.uretim_emri_id AS "emirId"
     FROM stok_hareketi h CROSS JOIN LATERAL (SELECT CASE WHEN h.kaynak_statu_id IS NULL THEN COALESCE(h.hedef_parti_id, h.parti_id) ELSE h.parti_id END AS parti) x
    WHERE (h.parti_id = ANY($1::bigint[]) OR h.hedef_parti_id = ANY($1::bigint[])) AND x.parti = ANY($1::bigint[]) AND h.uretim_emri_id IS NOT NULL
      AND h.tur = 'transfer' AND (h.kaynak_statu_id IS NULL) <> (h.hedef_statu_id IS NULL) AND ${GECERLI}
    GROUP BY 1, 2 HAVING sum(CASE WHEN h.kaynak_statu_id IS NULL THEN h.miktar ELSE -h.miktar END) > 0 ORDER BY 1, 2`, [[...partiIdler]]);

// Partinin geldiği asıl lotlar, partinin kendisi üretim lotu değilse o da dahil. Üretim lotu kartının lotuna iner: üst kartları, ona
// birleşenler ve soyu. Asıl lotta durur. gkkyeGirdi: mal kabul GKK'ya gönderdiyse doğru, kabul kaydı yoksa null. uretildi: lot bizim üretimimiz.
export interface AsilLot { sorulan: number; partiId: number; malzemeId: number; lotNo: string; malKabulSatirId: number | null; gkkyeGirdi: boolean | null; siparisSatirId: number | null; tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null; uretildi: boolean }
export const partilerinAsilLotlari = (db: Db, partiIdler: readonly number[]): Promise<AsilLot[]> => db.sorgu(
  `WITH RECURSIVE z(sorulan, parti, kart) AS (
     SELECT x.id, x.id, NULL::bigint FROM unnest($1::bigint[]) x(id)
     UNION SELECT z.sorulan, y.parti, y.kart FROM z CROSS JOIN LATERAL (
       SELECT NULL::bigint AS parti, p.refakat_partisi_id::bigint AS kart FROM stok_parti p
        WHERE p.id = z.parti AND p.refakat_partisi_id IS NOT NULL AND (p.id = z.sorulan OR ${URETIM_LOTU('p')})
       UNION ALL SELECT r.parti_id::bigint, NULL FROM stok_refakat_partisi r WHERE r.id = z.kart AND r.parti_id IS NOT NULL
       UNION ALL SELECT NULL, r.ust_refakat_partisi_id::bigint FROM stok_refakat_partisi r WHERE r.id = z.kart AND r.ust_refakat_partisi_id IS NOT NULL
       UNION ALL SELECT NULL, r.id::bigint FROM stok_refakat_partisi r WHERE r.birlestigi_refakat_partisi_id = z.kart AND r.durum <> 'iptal'
       UNION ALL SELECT NULL, s.ust_refakat_partisi_id::bigint FROM stok_uretim_lotu_soyu s WHERE s.alt_refakat_partisi_id = z.kart AND s.tur <> 'tuketim') y)
   SELECT DISTINCT z.sorulan::int AS sorulan, p.id::int AS "partiId", p.malzeme_id AS "malzemeId", p.lot_no AS "lotNo", s.id::int AS "malKabulSatirId",
          CASE WHEN s.id IS NULL THEN NULL ELSE g.hedef_kalite_durumu IS NOT NULL END AS "gkkyeGirdi",
          s.siparis_satir_id AS "siparisSatirId", p.tedarikci_parti_no AS "tedarikciPartiNo", p.dokum_no AS "dokumNo", p.sertifika_no AS "sertifikaNo",
          EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.parti_id = p.id AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND ${GECERLI}) AS uretildi
     FROM z JOIN stok_parti p ON p.id = z.parti
     LEFT JOIN LATERAL (SELECT m.id, m.hareket_id, m.siparis_satir_id FROM stok_mal_kabul_satiri m WHERE m.parti_id = p.id ORDER BY m.id LIMIT 1) s ON true
     LEFT JOIN stok_hareketi g ON g.id = s.hareket_id
    WHERE p.lot_no IS NOT NULL AND NOT ${URETIM_LOTU('p')} ORDER BY 1, 2`, [[...partiIdler]]);
