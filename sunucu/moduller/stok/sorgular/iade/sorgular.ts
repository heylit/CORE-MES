import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { IadeNedeni } from '#paylasilan/sozlesme/stok.ts';

// ---- Müşteri iadesi (4892) -------------------------------------------------------------------------------------------------
// Sevk çıkışından alınmış, düzeltilmemiş iadeler. Düzeltme belgesi açılınca eski belgenin iadesi sayılmaz.
const GECERLI_IADE = 'NOT EXISTS (SELECT 1 FROM stok_mal_kabul d WHERE d.duzeltilen_id = i.mal_kabul_id)';
export interface IadeSevkiHam {
  hareketId: number; zaman: string; malzemeId: number; miktar: string; iadeEdilen: string; geriAlindi: boolean; aciklama: string | null; uretimEmriId: number | null;
  partiId: number | null; lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null; partiEmirId: number | null; parcaRevizyonu: string | null; sonKullanma: string | null;
}
// $1: miktarı sayılmayacak iade belgesi (düzeltilen). Müşteriye geri gönderilen adet yine müşteridedir: aynı sevke yeniden iade alınabilir.
const SEVK_SECIMI = `SELECT h.id AS "hareketId", ${zamanMetni('h.zaman')} AS zaman, h.malzeme_id AS "malzemeId", h.miktar::text AS miktar,
    COALESCE((SELECT sum(i.sayilan_miktar - COALESCE((SELECT sum(g.miktar) FROM stok_hareketi g WHERE g.parti_id = i.parti_id AND g.tur = 'cikis' AND g.cikis_nedeni = 'musteriye_iade'), 0)) FROM stok_mal_kabul_satiri i WHERE i.iade_sevk_hareket_id = h.id AND i.mal_kabul_id IS DISTINCT FROM $1 AND ${GECERLI_IADE}), 0)::text AS "iadeEdilen",
    EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AS "geriAlindi", h.aciklama, h.uretim_emri_id AS "uretimEmriId",
    h.parti_id AS "partiId", p.lot_no AS "lotNo", p.tedarikci_parti_no AS "tedarikciPartiNo", p.dokum_no AS "dokumNo", p.uretim_emri_id AS "partiEmirId",
    p.parca_revizyonu AS "parcaRevizyonu", (SELECT s.son_kullanma::text FROM stok_parti_son_kullanma s WHERE s.parti_id = p.id) AS "sonKullanma"
  FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id
  WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'sevk'`;
export const malzemeninSevkCikislari = (db: Db, malzemeId: number, duzeltilenId: number | null, sinir: number): Promise<IadeSevkiHam[]> => db.sorgu(
  `${SEVK_SECIMI} AND h.malzeme_id = $2 AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) ORDER BY h.id DESC LIMIT $3`, [duzeltilenId, malzemeId, sinir]);
export const sevkCikislariBul = (db: Db, idler: readonly number[]): Promise<IadeSevkiHam[]> =>
  idler.length === 0 ? Promise.resolve([]) : db.sorgu(`${SEVK_SECIMI} AND h.id = ANY($2::bigint[])`, [null, [...new Set(idler)]]);
// İade ile sevkin geri alınması aynı satırda sıralanır: biri ötekinin yazdığını görür. Toplu geri alma yeniden eskiye gittiği için sıra odur.
export const sevkCikislariniKilitle = async (db: Db, idler: readonly number[]): Promise<void> => {
  if (idler.length > 0) await db.sorgu('SELECT 1 FROM stok_hareketi WHERE id = ANY($1::bigint[]) ORDER BY id DESC FOR UPDATE', [[...new Set(idler)]]);
};
export const sevkinIadeNolari = async (db: Db, hareketId: number): Promise<string[]> => (await db.sorgu<{ no: string }>(
  `SELECT DISTINCT m.no FROM stok_mal_kabul_satiri i JOIN stok_mal_kabul m ON m.id = i.mal_kabul_id WHERE i.iade_sevk_hareket_id = $1 AND ${GECERLI_IADE} ORDER BY m.no`,
  [hareketId])).map((x) => x.no);

export interface IadeSatiriHam {
  satirId: number; malKabulId: number; malKabulNo: string; malzemeId: number; miktar: string; partiId: number; lotNo: string | null; musteriFirmaId: number | null;
  neden: IadeNedeni; aciklama: string | null; sevkHareketId: number | null;
}
export const iadeSatirlari = (db: Db, satirIdler: readonly number[]): Promise<IadeSatiriHam[]> => satirIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT i.id AS "satirId", m.id AS "malKabulId", m.no AS "malKabulNo", i.malzeme_id AS "malzemeId", i.sayilan_miktar::text AS miktar, i.parti_id AS "partiId", p.lot_no AS "lotNo",
          m.musteri_firma_id AS "musteriFirmaId", i.iade_nedeni AS neden, i.iade_aciklamasi AS aciklama, i.iade_sevk_hareket_id AS "sevkHareketId"
     FROM stok_mal_kabul_satiri i JOIN stok_mal_kabul m ON m.id = i.mal_kabul_id JOIN stok_parti p ON p.id = i.parti_id
    WHERE i.id = ANY($1::bigint[]) AND i.iade_nedeni IS NOT NULL ORDER BY i.id`, [[...new Set(satirIdler)]]);
// Lotun depoda ve karantinada duran toplamı (müşteriye çıkmış ve yoldaki hariç).
export const lotEldekileri = async (db: Db, partiIdler: readonly number[]): Promise<Map<number, string>> => partiIdler.length === 0 ? new Map() : new Map((await db.sorgu<{ partiId: number; miktar: string }>(
  `SELECT b.parti_id AS "partiId", sum(b.miktar)::text AS miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.parti_id = ANY($1::int[]) AND b.miktar > 0 AND k.tur <> 'yolda' GROUP BY b.parti_id`, [[...new Set(partiIdler)]])).map((x) => [x.partiId, x.miktar]));

export interface IadeLotuHam { partiId: number; lotNo: string | null; malKabulId: number; malKabulNo: string; zaman: string; miktar: string }
const LOT_ALANLARI = `m.id AS "malKabulId", m.no AS "malKabulNo", ${zamanMetni('m.zaman')} AS zaman, i.sayilan_miktar::text AS miktar`;
export const iadeninAsilLotu = (db: Db, partiId: number): Promise<IadeLotuHam | null> => db.tek(
  `SELECT p.id AS "partiId", p.lot_no AS "lotNo", ${LOT_ALANLARI}
     FROM stok_mal_kabul_satiri i JOIN stok_mal_kabul m ON m.id = i.mal_kabul_id JOIN stok_hareketi h ON h.id = i.iade_sevk_hareket_id JOIN stok_parti p ON p.id = h.parti_id
    WHERE i.parti_id = $1 AND ${GECERLI_IADE} ORDER BY i.id DESC LIMIT 1`, [partiId]);
// 5702: etikette yazan asıl lot, iade lotu başına; iade olmayan parti yoktur.
export const iadelerinAsilLotlari = (db: Db, partiIdler: readonly number[]): Promise<{ iadePartiId: number; lotNo: string }[]> => db.sorgu(
  `SELECT DISTINCT ON (i.parti_id) i.parti_id::int AS "iadePartiId", p.lot_no AS "lotNo"
     FROM stok_mal_kabul_satiri i JOIN stok_mal_kabul m ON m.id = i.mal_kabul_id JOIN stok_hareketi h ON h.id = i.iade_sevk_hareket_id JOIN stok_parti p ON p.id = h.parti_id
    WHERE i.parti_id = ANY($1::int[]) AND p.lot_no IS NOT NULL AND ${GECERLI_IADE} ORDER BY i.parti_id, i.id DESC`, [[...new Set(partiIdler)]]);
export const lotunIadeleri = (db: Db, partiId: number): Promise<IadeLotuHam[]> => db.sorgu(
  `SELECT p.id AS "partiId", p.lot_no AS "lotNo", ${LOT_ALANLARI}
     FROM stok_hareketi h JOIN stok_mal_kabul_satiri i ON i.iade_sevk_hareket_id = h.id JOIN stok_mal_kabul m ON m.id = i.mal_kabul_id JOIN stok_parti p ON p.id = i.parti_id
    WHERE h.parti_id = $1 AND h.tur = 'cikis' AND ${GECERLI_IADE} ORDER BY i.id`, [partiId]);
// Verilen lotları açan geçerli iade satırları: satır -> lot.
export const partilerinIadeSatirlari = async (db: Db, partiIdler: readonly number[]): Promise<Map<number, number>> => partiIdler.length === 0 ? new Map() : new Map((await db.sorgu<{ id: number; partiId: number }>(
  `SELECT i.id::int AS id, i.parti_id AS "partiId" FROM stok_mal_kabul_satiri i JOIN stok_mal_kabul m ON m.id = i.mal_kabul_id
    WHERE i.parti_id = ANY($1::int[]) AND m.tur = 'iade' AND ${GECERLI_IADE} ORDER BY i.id`, [[...new Set(partiIdler)]])).map((x) => [x.id, x.partiId]));
// 5818: verilen kartların sevkine bağlı geçerli iadeleri. ilkAn: düzeltilen belge zincirinin ilk belgesinin anı; düzeltme iadeyi yeni saymaz.
export interface SevkliIadeHam {
  malKabulSatiriId: number; malKabulId: number; malKabulNo: string; an: string; ilkAn: string; lotNo: string | null; neden: IadeNedeni; aciklama: string | null;
  miktar: string; geriGonderilen: string; sevkHareketId: number; sevkAciklamasi: string | null; uretimEmriId: number | null;
}
const SEVKLI_IADE = `SELECT i.id::int AS "malKabulSatiriId", m.id AS "malKabulId", m.no AS "malKabulNo", ${zamanMetni('m.zaman')} AS an,
    (WITH RECURSIVE z AS (SELECT m.duzeltilen_id AS ust, m.zaman UNION ALL SELECT o.duzeltilen_id, o.zaman FROM z JOIN stok_mal_kabul o ON o.id = z.ust)
      SELECT ${zamanMetni('min(z.zaman)')} FROM z) AS "ilkAn",
    p.lot_no AS "lotNo", i.iade_nedeni AS neden, i.iade_aciklamasi AS aciklama, i.sayilan_miktar::text AS miktar,
    COALESCE((SELECT sum(g.miktar) FROM stok_hareketi g WHERE g.parti_id = i.parti_id AND g.tur = 'cikis' AND g.cikis_nedeni = 'musteriye_iade'
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi t WHERE t.geri_alinan_id = g.id)), 0)::text AS "geriGonderilen",
    h.id AS "sevkHareketId", h.aciklama AS "sevkAciklamasi", COALESCE(h.uretim_emri_id, sp.uretim_emri_id) AS "uretimEmriId"
  FROM stok_mal_kabul_satiri i JOIN stok_mal_kabul m ON m.id = i.mal_kabul_id JOIN stok_hareketi h ON h.id = i.iade_sevk_hareket_id
  LEFT JOIN stok_parti p ON p.id = i.parti_id LEFT JOIN stok_parti sp ON sp.id = h.parti_id
  WHERE i.iade_sevk_hareket_id IS NOT NULL AND ${GECERLI_IADE}`;
export const kartlarinSevkliIadeleri = (db: Db, malzemeNolari: readonly number[]): Promise<SevkliIadeHam[]> => malzemeNolari.length === 0 ? Promise.resolve([]) : db.sorgu(
  `${SEVKLI_IADE} AND i.malzeme_id = ANY($1::int[]) ORDER BY i.id`, [[...new Set(malzemeNolari)]]);
export const satirlarinSevkliIadeleri = (db: Db, satirIdler: readonly number[]): Promise<SevkliIadeHam[]> => satirIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `${SEVKLI_IADE} AND i.id = ANY($1::bigint[]) ORDER BY i.id`, [[...new Set(satirIdler)]]);
