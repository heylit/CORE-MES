import type { Db } from '#cekirdek/db.ts';
import { AYRILMIS_SQL, KULLANILABILIR_SQL, SERBEST_MIKTAR_SQL } from '../ortak/sorgular.ts';

// 5459: partinin sahibi müşteri. Satırı olmayan parti bizimdir ya da sahibini kartı söyler.
export const partiSahipleri = async (db: Db, partiIdler: readonly number[]): Promise<Map<number, number>> => partiIdler.length === 0 ? new Map() : new Map((await db.sorgu<{ parti: number; sahip: number }>(
  'SELECT parti_id::int AS parti, sahip_firma_id AS sahip FROM stok_parti_sahibi WHERE parti_id = ANY($1::bigint[])', [[...new Set(partiIdler)]])).map((r) => [r.parti, r.sahip]));
export const partiSahibiYaz = async (db: Db, partiId: number, sahipFirmaId: number, kisiId: number): Promise<void> => {
  await db.sorgu('INSERT INTO stok_parti_sahibi (parti_id, sahip_firma_id, kisi_id) VALUES ($1, $2, $3)', [partiId, sahipFirmaId, kisiId]);
};
// Hareketi olmayan parti yeni açılmıştır; hareketi olup sahibi yazılmamış parti bizimdir.
export const partiHareketsizMi = async (db: Db, partiId: number): Promise<boolean> => (await db.tek<{ var: boolean }>(
  'SELECT EXISTS (SELECT 1 FROM stok_hareketi WHERE parti_id = $1 OR hedef_parti_id = $1) AS var', [partiId]))?.var !== true;

// Statünün toplamı (statuToplami ile aynı kural) ve içinden müşterilerin partilerinde duran. Tek sorgudur: sahipli partisi olmayan kart ek okuma yapmaz.
export const sahipliStatuToplami = async (db: Db, malzemeId: number, statuId: number | null): Promise<{ toplam: string; sahipli: Map<number, string> }> => {
  const satirlar = await db.sorgu<{ sahip: number | null; miktar: string; toplam: string }>(
    `SELECT s.sahip_firma_id AS sahip, sum(b.miktar)::text AS miktar, (sum(sum(b.miktar)) OVER ())::text AS toplam
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti_sahibi s ON s.parti_id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.statu_id IS NOT DISTINCT FROM $2::int AND b.${KULLANILABILIR_SQL} AND ($2::int IS NOT NULL OR k.tur NOT IN (${AYRILMIS_SQL}))
      GROUP BY s.sahip_firma_id`, [malzemeId, statuId]);
  return { toplam: satirlar[0]?.toplam ?? '0', sahipli: new Map(satirlar.flatMap((r) => (r.sahip === null ? [] : [[r.sahip, r.miktar] as const]))) };
};
// Kartın eldeki lotları: sahibi `sahip`ten başka yazılı ilk lot; lotsuz: hâli olmayan lotsuz satır (eksisi de) var mı.
export const kartinLotDurumu = async (db: Db, malzemeId: number, sahip: number | null): Promise<{ baskaninLotu: string | null; lotsuz: boolean }> => (await db.tek<{ baskaninLotu: string | null; lotsuz: boolean }>(
  `SELECT (SELECT p.lot_no FROM stok_bakiye b JOIN stok_parti_sahibi s ON s.parti_id = b.parti_id JOIN stok_parti p ON p.id = b.parti_id
            WHERE b.malzeme_id = $1 AND b.miktar <> 0 AND s.sahip_firma_id IS DISTINCT FROM $2::int ORDER BY p.id LIMIT 1) AS "baskaninLotu",
          EXISTS (SELECT 1 FROM stok_bakiye b WHERE b.malzeme_id = $1 AND b.parti_id IS NULL AND b.statu_id IS NULL AND b.miktar <> 0) AS lotsuz`, [malzemeId, sahip]))!;
// Bitmiş lotlar dahil: geçmiş ayların değeri de lotun sahibinden okunur. Sahibi yazılı lota dokunulmaz.
export const kartinLotlarinaSahipYaz = async (db: Db, malzemeId: number, sahipFirmaId: number, kisiId: number): Promise<void> => {
  await db.sorgu(`INSERT INTO stok_parti_sahibi (parti_id, sahip_firma_id, kisi_id)
                  SELECT p.id, $2, $3 FROM stok_parti p WHERE p.malzeme_id = $1 ON CONFLICT (parti_id) DO NOTHING`, [malzemeId, sahipFirmaId, kisiId]);
};
// Eldeki statüsüz stoğunda sahibi yazılı lot olan, işe de ayrılmış kartlar.
export const musteriliAyrilanKartlar = async (db: Db): Promise<number[]> => (await db.sorgu<{ m: number }>(
  `SELECT DISTINCT b.malzeme_id AS m FROM stok_parti_sahibi s JOIN stok_bakiye b ON b.parti_id = s.parti_id
    WHERE b.statu_id IS NULL AND EXISTS (SELECT 1 FROM stok_rezerve r WHERE r.malzeme_id = b.malzeme_id AND r.statu_id IS NULL AND r.miktar > 0) ORDER BY 1`)).map((x) => x.m);
// Eldeki müşteri partileri; bitmiş olan listeye girmez.
export const eldekiMusteriPartileri = (db: Db): Promise<{ partiId: number; malzemeId: number; sahip: number }[]> => db.sorgu(
  `SELECT s.parti_id::int AS "partiId", p.malzeme_id AS "malzemeId", s.sahip_firma_id AS sahip FROM stok_parti_sahibi s JOIN stok_parti p ON p.id = s.parti_id
    WHERE EXISTS (SELECT 1 FROM stok_bakiye b WHERE b.parti_id = s.parti_id AND b.miktar <> 0) ORDER BY s.parti_id`);
// İşlerin müşterilerin lotlarından harcadığı, geri alınanı düşülmüş. Harcama sayılan hareketler `emirlerinHamTuketimi` ile aynıdır.
export interface SahipliTuketim { uretimEmriId: number; partiId: number; sahip: number; malzemeId: number; lotNo: string }
export const emirlerinSahipliTuketimi = async (db: Db, emirIdler: readonly number[]): Promise<SahipliTuketim[]> => emirIdler.length === 0 ? [] : db.sorgu(
  `SELECT h.uretim_emri_id AS "uretimEmriId", s.parti_id::int AS "partiId", s.sahip_firma_id AS sahip, h.malzeme_id AS "malzemeId", p.lot_no AS "lotNo"
     FROM stok_hareketi h LEFT JOIN stok_hareketi g ON g.id = h.geri_alinan_id
     JOIN stok_parti_sahibi s ON s.parti_id = CASE WHEN h.kaynak_konum_id IS NOT NULL AND h.kaynak_statu_id IS NULL THEN h.parti_id ELSE COALESCE(h.hedef_parti_id, h.parti_id) END
     JOIN stok_parti p ON p.id = s.parti_id
    WHERE h.uretim_emri_id = ANY($1::int[])
      AND ((h.kaynak_konum_id IS NOT NULL AND h.hedef_konum_id IS NOT NULL AND (h.kaynak_statu_id IS NULL) <> (h.hedef_statu_id IS NULL))
           OR (h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.kaynak_statu_id IS NULL)
           OR (h.tur = 'geri_alma' AND h.kaynak_konum_id IS NULL AND h.hedef_statu_id IS NULL AND g.cikis_nedeni = 'uretime_sarf'))
    GROUP BY 1, 2, 3, 4, 5
   HAVING sum(CASE WHEN h.kaynak_konum_id IS NOT NULL AND h.kaynak_statu_id IS NULL THEN h.miktar ELSE -h.miktar END) > 0
    ORDER BY 1, 2`, [[...new Set(emirIdler)]]);
export const sahipliPartiVarMi = async (db: Db): Promise<boolean> => (await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM stok_parti_sahibi) AS var'))?.var === true;
// Sahibi yazılı ya da bir işin adını taşıyan lotlar; ötekiler satır dönmez.
export interface LotKunyesi { id: number; malzemeId: number; uretimEmriId: number | null; lotNo: string; sahip: number | null }
export const lotKunyeleri = (db: Db, partiIdler: readonly number[]): Promise<LotKunyesi[]> => partiIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT p.id::int AS id, p.malzeme_id AS "malzemeId", p.uretim_emri_id AS "uretimEmriId", p.lot_no AS "lotNo", s.sahip_firma_id AS sahip
     FROM stok_parti p LEFT JOIN stok_parti_sahibi s ON s.parti_id = p.id WHERE p.id = ANY($1::bigint[]) AND (s.parti_id IS NOT NULL OR p.uretim_emri_id IS NOT NULL)`, [[...new Set(partiIdler)]]);
// Kartların eldeki müşteri lotları: serbesti (malzemeToplamlari ile aynı süzgeç; başka yerde duran lotta 0) ve revizyonu.
export interface MusteriLotu { malzemeId: number; partiId: number; sahip: number; revizyon: string | null; serbest: string }
export const kartlarinMusteriLotlari = (db: Db, malzemeIdler: readonly number[]): Promise<MusteriLotu[]> => malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT b.malzeme_id AS "malzemeId", s.parti_id::int AS "partiId", s.sahip_firma_id AS sahip, p.parca_revizyonu AS revizyon, sum(${SERBEST_MIKTAR_SQL('b', 'k')})::text AS serbest
     FROM stok_parti_sahibi s JOIN stok_bakiye b ON b.parti_id = s.parti_id JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = s.parti_id
    WHERE b.malzeme_id = ANY($1::int[]) AND b.statu_id IS NULL AND b.miktar <> 0 GROUP BY 1, 2, 3, 4 ORDER BY 1, 2`, [[...new Set(malzemeIdler)]]);
