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
