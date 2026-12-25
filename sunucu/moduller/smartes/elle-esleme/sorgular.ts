import type { Db } from '#cekirdek/db.ts';
import { ONAY_KAYNAGI, operasyonKoduSql, TEK_GIDEN } from '../sorgular.ts';

/* ---------------- 5099: elle eşleme ve bağ koparma ---------------- */

// CORE'un açtığı kayıtta null: önceki adet diye bir şey yoktur.
export async function bagZamani(db: Db, isEmriId: number): Promise<Date | null> {
  return (await db.tek<{ an: Date | null }>('SELECT bag_zamani AS an FROM smartes_giden WHERE is_emri_id = $1', [isEmriId]))?.an ?? null;
}

export interface KopukBag { smartesNo: string; smartesId: number | null; acik: boolean }
// Bağı koparılmış ve o zamandan beri SmartES'e gitmemiş, yeniden de eşlenmemiş adımlar; koparılan kaydın sonradan pasife alınması bağı geri
// getirmez. acik: aynada kapandığı görülmemiş kayıt açık sayılır.
export async function kopukBaglar(db: Db, isEmriIdleri: readonly number[] | null, no: string | null = null): Promise<Map<number, KopukBag>> {
  if (isEmriIdleri?.length === 0) return new Map();
  return new Map((await db.sorgu<KopukBag & { isEmriId: number }>(
    `SELECT b.is_emri_id AS "isEmriId", b.smartes_is_emri_no AS "smartesNo", b.smartes_id::float8 AS "smartesId",
            NOT EXISTS (SELECT 1 FROM smartes_is_emri e WHERE (e.smartes_id = b.smartes_id OR (b.smartes_id IS NULL AND e.smartes_no = b.smartes_is_emri_no)) AND (e.pasif OR e.bitti OR e.silindi)) AS acik
       FROM (SELECT DISTINCT ON (is_emri_id) * FROM smartes_bag_olayi WHERE tur <> 'pasif' AND ($1::int[] IS NULL OR is_emri_id = ANY($1::int[])) ORDER BY is_emri_id, id DESC) b
      WHERE b.tur = 'koparildi' AND ($2::text IS NULL OR btrim(b.smartes_is_emri_no) = $2)
        AND NOT EXISTS (SELECT 1 FROM smartes_giden g WHERE g.is_emri_id = b.is_emri_id AND (g.ozet IS NOT NULL OR g.durum <> 'hata'))`,
    [isEmriIdleri, no])).map(({ isEmriId, ...x }) => [isEmriId, x]));
}

// Adımın göndereceği numara başka bir adımın kapanmamış kaydındaysa o adım.
export async function numarasiBaskasinda(db: Db, istenen: readonly { isEmriId: number; no: string }[]): Promise<Map<number, number>> {
  if (istenen.length === 0) return new Map();
  return new Map((await db.sorgu<{ id: number; sahip: number }>(
    `SELECT i.id, min(g.is_emri_id) AS sahip FROM unnest($1::int[], $2::text[]) AS i (id, no)
       JOIN smartes_giden g ON g.smartes_is_emri_no = i.no AND g.is_emri_id <> i.id AND g.smartes_id IS NOT NULL GROUP BY i.id`,
    [istenen.map((x) => x.isEmriId), istenen.map((x) => x.no)])).map((x) => [x.id, x.sahip]));
}

// Elle eşlenmiş adımlardan aynı numara ve operasyonla SmartES'te ikinci kaydı olanlar; ve aynada hâlâ açık görünenler.
export async function bagHalleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { ikinci: boolean; acik: boolean }>> {
  if (isEmriIdleri.length === 0) return new Map();
  return new Map((await db.sorgu<{ id: number; ikinci: boolean; acik: boolean }>(
    `SELECT g.is_emri_id AS id,
            EXISTS (SELECT 1 FROM smartes_is_emri y WHERE y.smartes_no = g.smartes_is_emri_no AND NOT y.silindi AND y.smartes_id <> g.smartes_id
                       AND ${operasyonKoduSql('y.operasyon')} = ${operasyonKoduSql('g.operasyon')}) AS ikinci,
            EXISTS (SELECT 1 FROM smartes_is_emri y WHERE y.smartes_id = g.smartes_id AND NOT (y.pasif OR y.bitti OR y.silindi)) AS acik
       FROM smartes_giden g WHERE g.smartes_id IS NOT NULL AND g.is_emri_id = ANY($1::int[])`, [isEmriIdleri])).map((x) => [x.id, x]));
}

export type KayitSahibi = { isEmriId: number; no: string; smartesId: number | null; operasyon: string | null };
export const kayitSahipleri = (db: Db, smartesIdleri: readonly number[], nolar: readonly string[]): Promise<KayitSahibi[]> => db.sorgu<KayitSahibi>(
  `SELECT is_emri_id AS "isEmriId", smartes_is_emri_no AS no, smartes_id::float8 AS "smartesId", operasyon FROM smartes_giden
    WHERE smartes_id = ANY($1::bigint[]) OR smartes_is_emri_no = ANY($2::text[])`, [smartesIdleri, nolar]);

// Aynı numaranın herhangi bir satırı CORE'a emir olarak alınmışsa numara o emrindir.
export const emirOlanNolar = async (db: Db, nolar: readonly string[]): Promise<Set<string>> => new Set((await db.sorgu<{ no: string }>(
  "SELECT DISTINCT smartes_no AS no FROM smartes_is_emri WHERE smartes_no = ANY($1::text[]) AND (durum = 'alindi' OR adim_id IS NOT NULL)", [nolar])).map((x) => x.no));

export async function gideniKilitle(db: Db, isEmriId: number): Promise<{ no: string; smartesId: number | null; operasyon: string | null; kabul: boolean; eskiBicimOzeti: string | null } | null> {
  return db.tek(
    `SELECT smartes_is_emri_no AS no, smartes_id::float8 AS "smartesId", operasyon, (ozet IS NOT NULL OR durum <> 'hata') AS kabul, ozet AS "eskiBicimOzeti" FROM smartes_giden WHERE is_emri_id = $1 FOR UPDATE`, [isEmriId]);
}

// Hiç kabul edilmemiş denemenin satırı eşlemeyle yer değiştirir; kabul edilmiş kaydı çağıran önceden eler.
export async function bagYaz(db: Db, b: { isEmriId: number; no: string; smartesId: number; operasyon: string; ozet: string; tarih: Date | null; bagZamani: Date; zaman: Date }): Promise<void> {
  await db.sorgu('DELETE FROM smartes_giden WHERE is_emri_id = $1', [b.isEmriId]);
  await db.sorgu(
    `INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, ozet, durum, son_deneme, smartes_id, operasyon, smartes_tarihi, bag_zamani)
     VALUES ($1, $2, $3, 'gonderildi', $4, $5, $6, $7, $8)`, [b.isEmriId, b.no, b.ozet, b.zaman, b.smartesId, b.operasyon, b.tarih, b.bagZamani]);
}
export const bagiSil = (db: Db, isEmriId: number): Promise<unknown> => db.sorgu('DELETE FROM smartes_giden WHERE is_emri_id = $1', [isEmriId]);

export interface BagOlayi { isEmriId: number; tur: 'eslendi' | 'koparildi' | 'pasif' | 'silindi'; no: string; smartesId: number | null; operasyon: string | null; gerekce: string | null; kisiId: number; zaman: Date }
export const olayYaz = (db: Db, o: BagOlayi): Promise<unknown> => db.sorgu(
  'INSERT INTO smartes_bag_olayi (is_emri_id, tur, smartes_is_emri_no, smartes_id, operasyon, gerekce, kisi_id, zaman) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
  [o.isEmriId, o.tur, o.no, o.smartesId, o.operasyon, o.gerekce, o.kisiId, o.zaman]);

// Ayna okuması beklenmez: aynı numaranın satırları hemen CORE'un olur, arada koşan alım turu aynı işi yeni emir olarak açmaz.
export const aynayiBagla = (db: Db, no: string, smartesId: number, isEmriId: number): Promise<unknown> => db.sorgu(
  `UPDATE smartes_is_emri SET durum = 'core', is_emri_id = $3 WHERE smartes_no = $1 AND (smartes_id = $2 OR durum IN ('bekliyor', 'kapandi')) AND durum <> 'alindi'`, [no, smartesId, isEmriId]);
export const aynayiCoz = (db: Db, isEmriId: number): Promise<unknown> => db.sorgu(
  `UPDATE smartes_is_emri SET durum = CASE WHEN bitti OR pasif THEN 'kapandi' ELSE 'bekliyor' END, is_emri_id = NULL WHERE is_emri_id = $1 AND durum = 'core'`, [isEmriId]);
export async function aynadakiTekKayit(db: Db, no: string): Promise<{ smartesId: number; operasyon: string | null } | null> {
  const l = await db.sorgu<{ smartesId: number; operasyon: string | null }>(
    'SELECT smartes_id::float8 AS "smartesId", operasyon FROM smartes_is_emri WHERE smartes_no = $1 AND NOT silindi LIMIT 2', [no]);
  return l.length === 1 ? l[0]! : null;
}

const ACIK_ONAY = "o.durum IN ('bekliyor', 'hata')";
const ACIK_HAREKET = "h.durum IN ('bekliyor', 'kisi-bekliyor', 'hata')";
const ADIMIN_ONAYLARI = `SELECT o.id FROM smartes_adet_onayi o ${ONAY_KAYNAGI} ${TEK_GIDEN} WHERE ${ACIK_ONAY} AND g.is_emri_id = $1`;
const ADIMIN_HAREKETLERI = `SELECT h.smartes_id, h.sira FROM smartes_hareket h JOIN smartes_is_emri_durumu d ON d.smartes_id = h.smartes_id ${TEK_GIDEN} WHERE ${ACIK_HAREKET} AND g.is_emri_id = $1`;

export async function acikKuyruk(db: Db, isEmriId: number): Promise<{ adet: number; hareket: number }> {
  const a = await db.tek<{ n: number }>(`SELECT coalesce(sum(abs(o.adet)), 0)::int AS n FROM smartes_adet_onayi o WHERE o.id IN (${ADIMIN_ONAYLARI})`, [isEmriId]);
  const h = await db.tek<{ n: number }>(`SELECT count(*)::int AS n FROM (${ADIMIN_HAREKETLERI}) x`, [isEmriId]);
  return { adet: a?.n ?? 0, hareket: h?.n ?? 0 };
}

export async function kuyruguKapat(db: Db, isEmriId: number, zaman: Date): Promise<void> {
  await db.sorgu(
    `UPDATE smartes_adet_onayi SET durum = 'kapandi', kapanma = 'bag-koptu', karar_zamani = $2, bekleme = NULL, hata = NULL WHERE id IN (${ADIMIN_ONAYLARI})`, [isEmriId, zaman]);
  await db.sorgu(
    `UPDATE smartes_hareket SET durum = 'kapandi', kapanma = 'bag-koptu', hata = NULL WHERE (smartes_id, sira) IN (${ADIMIN_HAREKETLERI})`, [isEmriId]);
}

// Kayıt yeniden bağlanınca koparmada yazılmadan kapanmış adet kaybolmaz: kişi "Al" diyene dek bekler. Eksi fark ve terminal işiyle çakışan
// adet yine kendi kararını bekler.
export const kapananSayimlariAc = (db: Db, isEmriId: number): Promise<unknown> => db.sorgu(
  `UPDATE smartes_adet_onayi SET durum = 'bekliyor', kapanma = NULL, karar_zamani = NULL,
          bekleme = CASE WHEN terminal_is_emri_id IS NOT NULL THEN 'terminal-isi' WHEN adet < 0 THEN 'eksi-fark' ELSE 'bag-oncesi' END
    WHERE id IN (SELECT o.id FROM smartes_adet_onayi o ${ONAY_KAYNAGI} ${TEK_GIDEN} WHERE o.kapanma = 'bag-koptu' AND g.is_emri_id = $1)`, [isEmriId]);
// Eşleme anında açık duran sayımlar eşlemeden öncedir; sayaç sıfırlanması ve terminal çakışması kendi kararını bekler.
export const oncekiSayimlariBeklet = (db: Db, isEmriId: number): Promise<unknown> => db.sorgu(
  `UPDATE smartes_adet_onayi SET durum = 'bekliyor', bekleme = 'bag-oncesi', hata = NULL
    WHERE id IN (${ADIMIN_ONAYLARI}) AND (bekleme IS NULL OR bekleme IN ('kisi-eslenmedi', 'fire-eslenmedi'))`, [isEmriId]);
export async function oncekiSayimlariAc(db: Db, isEmriIdleri: readonly number[]): Promise<void> {
  for (const id of isEmriIdleri) await db.sorgu(`UPDATE smartes_adet_onayi SET bekleme = NULL WHERE bekleme = 'bag-oncesi' AND id IN (${ADIMIN_ONAYLARI})`, [id]);
}

