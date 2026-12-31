import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// Geri alınmamış hareket: geri alma bütün miktarı çevirir ve tektir.
const GECERLI = (h: string): string => `NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = ${h}.id)`;
// Partide gerçekten üretilen parça var: geri alınmamış üretim girişi ya da başka partiden gelen parça (lot bölme, kalite ayrımı, devir).
const URETIMI_VAR = `EXISTS (SELECT 1 FROM stok_hareketi h WHERE ${GECERLI('h')} AND (
    (h.parti_id = p.id AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim') OR (h.hedef_parti_id = p.id AND h.tur = 'transfer')))`;

// Partinin parçası lotla birlikte başka partiye geçebilir. geri: parçanın geldiği partiler, ileri: gittiği partiler; verilenler dahildir.
export const parcaninPartileri = async (db: Db, partiIdler: readonly number[], yon: 'geri' | 'ileri'): Promise<number[]> => {
  const [bilinen, aranan] = yon === 'geri' ? ['hedef_parti_id', 'parti_id'] : ['parti_id', 'hedef_parti_id'];
  return (await db.sorgu<{ id: number }>(
    `WITH RECURSIVE z(id) AS (
       SELECT unnest($1::bigint[])
       UNION SELECT h.${aranan} FROM z JOIN stok_hareketi h ON h.${bilinen} = z.id
        WHERE h.tur = 'transfer' AND h.hedef_parti_id IS NOT NULL AND ${GECERLI('h')})
     SELECT id::int FROM z ORDER BY id`, [[...partiIdler]])).map((r) => r.id);
};
// 5504: üretim lotunun soyu. Lot numarasını taşıyan parti lotun kendi malzemesidir; ürün partisinin numarası kendisinindir. Doğum soy tablosunda, alış
// lotundan elle verilen malzemenin bağı yalnız harekettedir. Öteki hareket izlenmez: sayım azaltması ve hatalı ayrılanın dönüşü parçayı üst lota taşır.
const LOTUN_PARTISI = 'r.id = p.refakat_partisi_id AND r.lot_no = p.lot_no';
const VERILEN = `h.tur = 'transfer' AND h.hedef_parti_id <> h.parti_id AND ${GECERLI('h')}`;
export interface SoyPartisi { sorulan: number; partiId: number; lotNo: string; uretimEmriId: number | null }
export const lottanDoganPartiler = (db: Db, partiIdler: readonly number[]): Promise<SoyPartisi[]> => db.sorgu(
  `WITH RECURSIVE tohum AS (
     SELECT p.id, p.malzeme_id AS malzeme, r.id AS lot FROM stok_parti p LEFT JOIN stok_refakat_partisi r ON ${LOTUN_PARTISI} WHERE p.id = ANY($1::bigint[])),
   ilk(sorulan, malzeme, lot) AS (
     SELECT id, malzeme, lot FROM tohum WHERE lot IS NOT NULL
     UNION SELECT t.id, t.malzeme, r.id FROM tohum t JOIN stok_refakat_partisi r ON r.parti_id = t.id WHERE r.lot_no IS NOT NULL
     UNION SELECT t.id, t.malzeme, r.id FROM tohum t JOIN stok_hareketi h ON h.parti_id = t.id AND ${VERILEN} JOIN stok_parti p ON p.id = h.hedef_parti_id
             JOIN stok_refakat_partisi r ON ${LOTUN_PARTISI} WHERE t.lot IS NULL),
   z(sorulan, malzeme, lot) AS (
     SELECT * FROM ilk
     UNION SELECT z.sorulan, z.malzeme, s.alt_refakat_partisi_id FROM z JOIN stok_uretim_lotu_soyu s ON s.ust_refakat_partisi_id = z.lot AND s.tur <> 'tuketim')
   SELECT z.sorulan::int AS sorulan, p.id::int AS "partiId", p.lot_no AS "lotNo", p.uretim_emri_id AS "uretimEmriId"
     FROM z JOIN stok_parti p ON p.refakat_partisi_id = z.lot AND p.malzeme_id = z.malzeme JOIN stok_refakat_partisi r ON ${LOTUN_PARTISI}
    WHERE p.id <> z.sorulan ORDER BY 2, 1`, [[...partiIdler]]);
// Aynı bağın tersi: partinin geldiği lotlar.
export const lotunGeldigiPartiler = (db: Db, partiIdler: readonly number[]): Promise<SoyPartisi[]> => db.sorgu(
  `WITH RECURSIVE z(sorulan, malzeme, lot) AS (
     SELECT p.id, p.malzeme_id, r.id FROM stok_parti p JOIN stok_refakat_partisi r ON ${LOTUN_PARTISI} WHERE p.id = ANY($1::bigint[])
     UNION SELECT z.sorulan, z.malzeme, s.ust_refakat_partisi_id FROM z JOIN stok_uretim_lotu_soyu s ON s.alt_refakat_partisi_id = z.lot AND s.tur <> 'tuketim'),
   lotun AS (SELECT z.sorulan, z.malzeme, z.lot, p.id AS parti FROM z JOIN stok_parti p ON p.refakat_partisi_id = z.lot AND p.malzeme_id = z.malzeme JOIN stok_refakat_partisi r ON ${LOTUN_PARTISI}),
   gelen(sorulan, malzeme, parti) AS (
     SELECT sorulan, malzeme, parti FROM lotun
     UNION SELECT z.sorulan, z.malzeme, k.parti_id FROM z JOIN stok_refakat_partisi k ON k.id = z.lot WHERE k.parti_id IS NOT NULL
     UNION SELECT l.sorulan, l.malzeme, p.id FROM lotun l JOIN stok_hareketi h ON h.hedef_parti_id = l.parti AND ${VERILEN} JOIN stok_parti p ON p.id = h.parti_id
            WHERE NOT EXISTS (SELECT 1 FROM stok_refakat_partisi r WHERE ${LOTUN_PARTISI}))
   SELECT g.sorulan::int AS sorulan, p.id::int AS "partiId", p.lot_no AS "lotNo", p.uretim_emri_id AS "uretimEmriId"
     FROM gelen g JOIN stok_parti p ON p.id = g.parti AND p.malzeme_id = g.malzeme WHERE p.id <> g.sorulan AND p.lot_no IS NOT NULL ORDER BY 2, 1`, [[...partiIdler]]);
// 5551: işin ürün partilerinden, verilen işlerin partilerine devredilip geri dönmemiş miktar.
export const devredilenParcalar = (db: Db, g: { malzemeId: number; uretimEmriId: number }): Promise<{ partiId: number; hedefPartiId: number; hedefEmirId: number; miktar: string }[]> => db.sorgu(
  `SELECT a.id::int AS "partiId", u.id::int AS "hedefPartiId", u.uretim_emri_id AS "hedefEmirId", sum(CASE WHEN h.parti_id = a.id THEN h.miktar ELSE -h.miktar END)::text AS miktar
     FROM stok_parti a JOIN stok_hareketi h ON h.tur = 'transfer' AND (h.parti_id = a.id OR h.hedef_parti_id = a.id) AND h.parti_id <> h.hedef_parti_id AND ${GECERLI('h')}
     JOIN stok_parti u ON u.id = CASE WHEN h.parti_id = a.id THEN h.hedef_parti_id ELSE h.parti_id END
    WHERE a.malzeme_id = $1 AND a.uretim_emri_id = $2 AND u.uretim_emri_id IS NOT NULL AND u.uretim_emri_id <> $2
    GROUP BY a.id, u.id, u.uretim_emri_id HAVING sum(CASE WHEN h.parti_id = a.id THEN h.miktar ELSE -h.miktar END) > 0 ORDER BY u.id DESC, a.id DESC`, [g.malzemeId, g.uretimEmriId]);
export const partilerinEmirleri = async (db: Db, partiIdler: readonly number[]): Promise<number[]> =>
  (await db.sorgu<{ id: number }>('SELECT DISTINCT uretim_emri_id AS id FROM stok_parti WHERE id = ANY($1::bigint[]) AND uretim_emri_id IS NOT NULL ORDER BY 1', [[...partiIdler]])).map((r) => r.id);
// Partinin hareketlerindeki bütün emirler (hareket listesinin satır sınırından bağımsız).
export const partininEmirleri = async (db: Db, partiId: number): Promise<number[]> =>
  (await db.sorgu<{ id: number }>('SELECT DISTINCT uretim_emri_id AS id FROM stok_hareketi WHERE parti_id = $1 AND uretim_emri_id IS NOT NULL ORDER BY 1', [partiId])).map((r) => r.id);

const NET = "sum(CASE WHEN h.tur = 'cikis' THEN h.miktar ELSE -h.miktar END)";
// Fire (hurda) çıkışı sayılmaz: hurdaya giden malzeme ürünün içinde değildir. Miktar nettir, geri alınan düşülür.
const SARF = `stok_hareketi h JOIN stok_hareketi a ON a.id = COALESCE(h.geri_alinan_id, h.id)`;
const SARF_KOSULU = "a.tur = 'cikis' AND a.cikis_nedeni = 'uretime_sarf'";
export interface SarfLotuHam {
  emirId: number; partiId: number | null; malzemeId: number; lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null; miktar: string;
}
export const emirlerinSarfLotlari = (db: Db, emirIdler: readonly number[]): Promise<SarfLotuHam[]> => db.sorgu(
  `SELECT a.uretim_emri_id AS "emirId", h.parti_id::int AS "partiId", h.malzeme_id AS "malzemeId", p.lot_no AS "lotNo", p.tedarikci_parti_no AS "tedarikciPartiNo",
     p.dokum_no AS "dokumNo", p.sertifika_no AS "sertifikaNo", ${NET}::text AS miktar
   FROM ${SARF} LEFT JOIN stok_parti p ON p.id = h.parti_id
   WHERE a.uretim_emri_id = ANY($1::int[]) AND ${SARF_KOSULU}
   GROUP BY a.uretim_emri_id, h.parti_id, h.malzeme_id, p.lot_no, p.tedarikci_parti_no, p.dokum_no, p.sertifika_no
   HAVING ${NET} > 0 ORDER BY a.uretim_emri_id, h.malzeme_id, h.parti_id NULLS LAST`, [[...emirIdler]]);
export const partileriKullananEmirler = async (db: Db, partiIdler: readonly number[]): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT a.uretim_emri_id AS id FROM ${SARF} WHERE h.parti_id = ANY($1::bigint[]) AND a.uretim_emri_id IS NOT NULL AND ${SARF_KOSULU}
      GROUP BY a.uretim_emri_id, h.parti_id HAVING ${NET} > 0`, [[...partiIdler]])).map((r) => r.id);

export const emirlerinPartileri = async (db: Db, emirIdler: readonly number[]): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(`SELECT id::int FROM stok_parti WHERE uretim_emri_id = ANY($1::int[]) ORDER BY id`, [[...emirIdler]])).map((r) => r.id);
export interface UretilenPartiHam { partiId: number; lotNo: string; malzemeId: number; emirId: number; eldeki: string }
export const uretilenPartiler = (db: Db, partiIdler: readonly number[], sinir: number): Promise<UretilenPartiHam[]> => db.sorgu(
  `SELECT p.id::int AS "partiId", p.lot_no AS "lotNo", p.malzeme_id AS "malzemeId", p.uretim_emri_id AS "emirId",
     COALESCE((SELECT sum(b.miktar) FROM stok_bakiye b WHERE b.parti_id = p.id), 0)::text AS eldeki
   FROM stok_parti p WHERE p.id = ANY($1::bigint[]) AND p.uretim_emri_id IS NOT NULL AND ${URETIMI_VAR} ORDER BY p.id DESC LIMIT $2`, [[...partiIdler], sinir]);

// Partiyi üreten kartın kaynak lotları: kartın kendisi, üst kartları, ona birleşenler ve üretim lotunun soyu (montajda tüketilen lot
// kartın değil, emrin düşümüdür). İptal kartın lotu gelmez.
export interface KartLotuHam { emirId: number; partiId: number; malzemeId: number; lotNo: string; tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null }
export const partininKartLotlari = (db: Db, partiIdler: readonly number[]): Promise<KartLotuHam[]> => db.sorgu(
  `WITH RECURSIVE k(id) AS (
     SELECT refakat_partisi_id FROM stok_parti WHERE id = ANY($1::bigint[]) AND refakat_partisi_id IS NOT NULL
     UNION SELECT x.id FROM k CROSS JOIN LATERAL (
       SELECT r.ust_refakat_partisi_id AS id FROM stok_refakat_partisi r WHERE r.id = k.id AND r.ust_refakat_partisi_id IS NOT NULL
       UNION ALL SELECT r.id FROM stok_refakat_partisi r WHERE r.birlestigi_refakat_partisi_id = k.id
       UNION ALL SELECT s.ust_refakat_partisi_id FROM stok_uretim_lotu_soyu s WHERE s.alt_refakat_partisi_id = k.id AND s.tur <> 'tuketim') x)
   SELECT DISTINCT ON (p.id) r.uretim_emri_id AS "emirId", p.id::int AS "partiId", p.malzeme_id AS "malzemeId", p.lot_no AS "lotNo", p.tedarikci_parti_no AS "tedarikciPartiNo",
     p.dokum_no AS "dokumNo", p.sertifika_no AS "sertifikaNo"
   FROM k JOIN stok_refakat_partisi r ON r.id = k.id JOIN stok_parti p ON p.id = r.parti_id WHERE r.durum <> 'iptal' ORDER BY p.id, r.id`, [[...partiIdler]]);

// Malzemenin üretilen partileri, yeniden eskiye. Girişi geri alınan partinin kaydı kalır: listede ayrıca işaretlenir.
export const sonUretilenPartiler = (db: Db, malzemeId: number, sinir: number): Promise<{
  partiId: number; lotNo: string; tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null; kayitZamani: string; emirId: number; geriAlindi: boolean;
}[]> => db.sorgu(
  `SELECT p.id::int AS "partiId", p.lot_no AS "lotNo", p.tedarikci_parti_no AS "tedarikciPartiNo", p.dokum_no AS "dokumNo", p.sertifika_no AS "sertifikaNo",
     ${zamanMetni('p.kayit_zamani')} AS "kayitZamani", p.uretim_emri_id AS "emirId", NOT ${URETIMI_VAR} AS "geriAlindi"
   FROM (SELECT * FROM stok_parti WHERE malzeme_id = $1 AND uretim_emri_id IS NOT NULL ORDER BY kayit_zamani DESC, id DESC LIMIT $2) p
   ORDER BY p.kayit_zamani DESC, p.id DESC`, [malzemeId, sinir]);
