import type { Db } from '#cekirdek/db.ts';
import { siralamaSql } from '#cekirdek/liste.ts';
import type { Dilim, SiralamaIstegi, SiralamaTanimi } from '#cekirdek/liste.ts';
import type { EmirDurumu, EmirTuru, HataliKarari, KapanislarSorgusu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ASLI, KATILDIGI_YERDE_IS_YOK, REWORKUN_TEKRARI } from '../akis/sorgular.ts';
import type { BekleyenHatali } from '../../kurallar.ts';
import { ACIK_HATALI_KOLLAR, ARAMA, HATALI_KOLU, ISO, KAPALI, NULLU_ISO, TARIH } from '../ortak/sorgular.ts';

/* ---------------- hatalı parça (1034) ---------------- */

export interface HataliKaydiSatiri {
  id: number;
  uretimEmriId: number;
  emirNo: string;
  parcaNo: string;
  parcaAd: string;
  isEmriId: number;
  opNo: number;
  isEmriAd: string;
  hedefEmirId: number;
  hedefEmirNo: string;
  // 2757: arşiv bilgisi (hataliArsivdeMi girdisi); kök emir ile hedef (kök ya da hatalı kolu) ayrı okunur.
  kokDurum: EmirDurumu;
  kokArsiv: boolean;
  kokKapanisVar: boolean;
  hedefDurum: EmirDurumu;
  hedefArsiv: boolean;
  kaliteIsEmriId: number;
  reworkIsEmriId: number | null;
  tekrarIsEmriId: number | null;
  hurdaNedeniId: number;
  adet: number;
  aciklama: string | null;
  kisiId: number;
  makineId: number | null;
  zaman: string;
  karar: 'rework' | 'hurda' | 'red' | null;
  kararKisiId: number | null;
  kararZamani: string | null;
  kararNotu: string | null;
  ncrKimlik: string | null;
  // 4637 D6: operatörün kalite kararından önce iptal ettiği kayıt; satır kalır, sayımlarda ve listelerde yoktur.
  iptalZamani: string | null;
  iptalKisiId: number | null;
  // 4988: yazılırken önceki operasyonda sayılmamış adet; null: kayıt bu bilgiden önce.
  sayilmayanAdet: number | null;
  sayilmayanNedeni: string | null;
  // 4877: kısmi kararla ayrılan kaydın geldiği kayıt; bölünmüş kayıtta bölünmeden önceki adet (bölünmemişte null).
  bolunenKayitId: number | null;
  ilkAdet: number | null;
  // 5682: parçanın kontrol lotu; lotlara bölünmemiş operasyonda null.
  kontrolLotuNo: number | null;
}

export interface HataliKaydiYazisi {
  uretimEmriId: number; isEmriId: number; hedefEmirId: number; kaliteIsEmriId: number; reworkIsEmriId: number; tekrarIsEmriId: number | null;
  hurdaNedeniId: number; adet: number; aciklama: string | null; kisiId: number; makineId: number | null; an: string;
  // null yalnız payı yazılmamış eski kayıttan ayrılan satırdadır.
  sayilmayanAdet: number | null; sayilmayanNedeni: string | null;
  bolunenKayitId?: number;
  kontrolLotuNo?: number | null;
}

export async function hataliKaydiEkle(db: Db, y: HataliKaydiYazisi): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_hatali_kaydi
       (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, tekrar_is_emri_id, hurda_nedeni_id, adet, aciklama, kisi_id, zaman, makine_id,
        sayilmayan_adet, sayilmayan_nedeni, bolunen_kayit_id, kontrol_lotu_no)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12, $13, $14, $15, $16) RETURNING id`,
    [y.uretimEmriId, y.isEmriId, y.hedefEmirId, y.kaliteIsEmriId, y.reworkIsEmriId, y.tekrarIsEmriId, y.hurdaNedeniId, y.adet, y.aciklama, y.kisiId, y.an, y.makineId,
      y.sayilmayanAdet, y.sayilmayanNedeni, y.bolunenKayitId ?? null, y.kontrolLotuNo ?? null],
  );
  if (satir === null) throw new Error('Hatalı parça kaydı eklenemedi.');
  return satir.id;
}

// 4877: kısmi kararda ayrılan adet eski kayıttan düşer; sayılmayan payı kalan adede sığacak kadar iner (boş pay boş kalır).
// Çağıran satırı kilitlemiştir; adet arada değiştiyse yazmaz (false).
export async function hataliKaydiAzalt(db: Db, id: number, g: { eski: number; ayrilan: number }): Promise<boolean> {
  return (await db.tek(
    `UPDATE uretim_emirleri_hatali_kaydi SET ilk_adet = COALESCE(ilk_adet, adet), adet = adet - $3,
            sayilmayan_adet = CASE WHEN sayilmayan_adet IS NOT NULL THEN LEAST(sayilmayan_adet, adet - $3) END
      WHERE id = $1 AND adet = $2 AND karar IS NULL AND iptal_zamani IS NULL RETURNING id`, [id, g.eski, g.ayrilan])) !== null;
}

const HATALI = `h.id, h.uretim_emri_id AS "uretimEmriId", e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd",
  h.is_emri_id AS "isEmriId", i.op_no AS "opNo", i.ad AS "isEmriAd", h.hedef_emir_id AS "hedefEmirId", he.emir_no AS "hedefEmirNo",
  h.kalite_is_emri_id AS "kaliteIsEmriId", h.rework_is_emri_id AS "reworkIsEmriId", h.tekrar_is_emri_id AS "tekrarIsEmriId",
  h.hurda_nedeni_id AS "hurdaNedeniId", h.adet, h.aciklama,
  h.kisi_id AS "kisiId", h.makine_id AS "makineId", ${ISO('h.zaman')} AS zaman, h.karar, h.karar_kisi_id AS "kararKisiId", ${NULLU_ISO('h.karar_zamani')} AS "kararZamani",
  h.karar_notu AS "kararNotu", h.ncr_kimlik AS "ncrKimlik", e.durum AS "kokDurum", e.arsiv AS "kokArsiv",
  EXISTS (SELECT 1 FROM uretim_emirleri_kapanis kp WHERE kp.uretim_emri_id = e.id) AS "kokKapanisVar", he.durum AS "hedefDurum", he.arsiv AS "hedefArsiv",
  ${NULLU_ISO('h.iptal_zamani')} AS "iptalZamani", h.iptal_kisi_id AS "iptalKisiId", h.sayilmayan_adet AS "sayilmayanAdet", h.sayilmayan_nedeni AS "sayilmayanNedeni",
  h.bolunen_kayit_id AS "bolunenKayitId", h.ilk_adet AS "ilkAdet", h.kontrol_lotu_no AS "kontrolLotuNo"`;
const HATALI_KAYNAK = `uretim_emirleri_hatali_kaydi h JOIN uretim_emri e ON e.id = h.uretim_emri_id
  JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id JOIN uretim_emri he ON he.id = h.hedef_emir_id`;

// Kilit yalnız kayıt satırını tutar (FOR UPDATE OF h): emirler karar komutunda kendi sırasıyla kilitlenir.
export function hataliKaydiBul(db: Db, id: number, kilit = false): Promise<HataliKaydiSatiri | null> {
  return db.tek<HataliKaydiSatiri>(`SELECT ${HATALI} FROM ${HATALI_KAYNAK} WHERE h.id = $1${kilit ? ' FOR UPDATE OF h' : ''}`, [id]);
}

// 5458: emirde ya da kolda kararını bekleyen, ya da parçası kararla adımlarından çıkmış (hurda, red, kabul) hatalı kayıtlar.
export interface AdimiKapaliHatali {
  uretimEmriId: number; hedefEmirId: number; isEmriId: number; opNo: number; kaliteIsEmriId: number; reworkIsEmriId: number | null; tekrarIsEmriId: number | null; adet: number; karar: HataliKarari | null;
}
export const adimiKapaliHatalilar = (db: Db, emirId: number): Promise<AdimiKapaliHatali[]> => db.sorgu(
  `SELECT h.uretim_emri_id AS "uretimEmriId", h.hedef_emir_id AS "hedefEmirId", h.is_emri_id AS "isEmriId", i.op_no AS "opNo", h.kalite_is_emri_id AS "kaliteIsEmriId",
          h.rework_is_emri_id AS "reworkIsEmriId", h.tekrar_is_emri_id AS "tekrarIsEmriId", h.adet, h.karar
     FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
    WHERE h.hedef_emir_id = $1 AND h.karar IS DISTINCT FROM 'rework' AND h.iptal_zamani IS NULL ORDER BY h.id`, [emirId]);

// 5489: verilen emirlerin taşıdığı, kararı yazılmamış hatalı kayıtlar.
export const kararsizHatalilar = (db: Db, emirIdleri: readonly number[]): Promise<{ id: number; hedefEmirId: number; adet: number }[]> => db.sorgu(
  `SELECT id, hedef_emir_id AS "hedefEmirId", adet FROM uretim_emirleri_hatali_kaydi
    WHERE hedef_emir_id = ANY($1::int[]) AND karar IS NULL AND iptal_zamani IS NULL ORDER BY id`, [[...emirIdleri]]);

// 5346: iptal edilmemiş hatalı kayıtlarının girdisini hesaplamak için gerekenler; çok kaydı tek seferde verir. girdiIsEmriId: parçanın
// malzemesini sayacak adım; rework adımı malzeme düşmez, orada bulunan hatalının malzemesi yeniden işleneceği adımındır.
export interface HataliGirdiKaydi { id: number; uretimEmriId: number; hedefEmirId: number | null; isEmriId: number; girdiIsEmriId: number; adet: number; sayilmayanAdet: number | null; karar: string | null }
export const hataliGirdiKayitlari = (db: Db, idler: readonly number[]): Promise<HataliGirdiKaydi[]> =>
  idler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT k.id, k.uretim_emri_id AS "uretimEmriId", k.hedef_emir_id AS "hedefEmirId", k.is_emri_id AS "isEmriId", COALESCE(${REWORKUN_TEKRARI('i')}, i.id) AS "girdiIsEmriId", k.adet, k.sayilmayan_adet AS "sayilmayanAdet", k.karar
       FROM uretim_emirleri_hatali_kaydi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id
      WHERE k.id = ANY($1::int[]) AND k.iptal_zamani IS NULL ORDER BY k.id`, [[...idler]]);

// 4988: adımın bütün geçerli hatalı kayıtlarının sayılmayan payı; açık aşım bunlara dağıtılır.
export interface HataliPayi { id: number; kok: number; isEmriId: number; adet: number; sayilmayan: number | null }
export function hataliPaylari(db: Db, isEmriIdleri: readonly number[]): Promise<HataliPayi[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT id, COALESCE(bolunen_kayit_id, id) AS kok, is_emri_id AS "isEmriId", adet, sayilmayan_adet AS sayilmayan FROM uretim_emirleri_hatali_kaydi
      WHERE is_emri_id = ANY($1::int[]) AND iptal_zamani IS NULL`, [[...isEmriIdleri]]);
}

export const HATALI_LISTE_SINIRI = 500;

// Açık kayıtlar (kararsız) eskiden yeniye; bütün kayıtlar yeniden eskiye, sınırlı. Emir verilirse o emrin ya da onu taşıyan kolun kaydı.
// 1207 c: GKK adımında verilen nedenlerle (Firmada hurda, Firmadan gelmedi) yazılmış hatalı adet; kararından bağımsız.
export async function adimlarinHataliAdetleri(db: Db, isEmriIdleri: readonly number[], nedenIdleri: readonly number[]): Promise<{ isEmriId: number; adet: number }[]> {
  if (isEmriIdleri.length === 0 || nedenIdleri.length === 0) return [];
  return db.sorgu(
    `SELECT is_emri_id AS "isEmriId", sum(adet)::int AS adet FROM uretim_emirleri_hatali_kaydi
      WHERE is_emri_id = ANY($1::int[]) AND hurda_nedeni_id = ANY($2::int[]) AND iptal_zamani IS NULL GROUP BY is_emri_id`,
    [[...isEmriIdleri], [...nedenIdleri]],
  );
}

// kararli: yalnız kararı verilmiş kayıtlar (4694, inceleme sayfasının ikinci listesi).
export function hataliKayitlariGetir(db: Db, s: { acik: boolean; emirId: number | null; kararli?: boolean }): Promise<HataliKaydiSatiri[]> {
  return db.sorgu<HataliKaydiSatiri>(
    `SELECT ${HATALI} FROM ${HATALI_KAYNAK}
      WHERE h.iptal_zamani IS NULL AND (NOT $1::boolean OR h.karar IS NULL) AND ($2::int IS NULL OR h.uretim_emri_id = $2 OR h.hedef_emir_id = $2)
        AND (NOT $3::boolean OR h.karar IS NOT NULL)
      ORDER BY CASE WHEN $1::boolean THEN h.zaman END, CASE WHEN NOT $1::boolean THEN h.zaman END DESC, h.id
      LIMIT ${HATALI_LISTE_SINIRI}`,
    [s.acik, s.emirId, s.kararli ?? false],
  );
}

// Kararı verilmiş kayıtların liste satırı, son karar üstte. Sınırı çağıran verir: HATALI_LISTE_SINIRI'na kadar okuyan ayrıntılı listeler değişmez.
export interface HataliKararListeSatiri {
  id: number; uretimEmriId: number; emirNo: string; parcaNo: string; parcaAd: string; opNo: number; hurdaNedeniId: number; adet: number; karar: HataliKarari; kararKisiId: number | null; kararZamani: string; ncrKimlik: string | null;
}
export const hataliKararSatirlari = (db: Db, sinir: number): Promise<HataliKararListeSatiri[]> => db.sorgu(
  `SELECT h.id, h.uretim_emri_id AS "uretimEmriId", e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd", i.op_no AS "opNo", h.hurda_nedeni_id AS "hurdaNedeniId", h.adet, h.karar,
          h.karar_kisi_id AS "kararKisiId", ${ISO('h.karar_zamani')} AS "kararZamani", h.ncr_kimlik AS "ncrKimlik"
     FROM (SELECT * FROM uretim_emirleri_hatali_kaydi WHERE karar IS NOT NULL AND iptal_zamani IS NULL ORDER BY karar_zamani DESC, id DESC LIMIT $1) h
     JOIN uretim_emri e ON e.id = h.uretim_emri_id JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
    ORDER BY h.karar_zamani DESC, h.id DESC`, [sinir]);

// 5353: hatalı parça etiketi basılacak kayıtlar, yeniden eskiye: kararsız ile rework, hurda ve red. Kabul edilen parça sağlama döner,
// hatalı etiketi taşımaz. Kayıt kendi emri ya da onu taşıyan kol `emirler` içindeyse gelir.
const HATALI_ETIKET_KAYNAGI = `uretim_emirleri_hatali_kaydi h JOIN uretim_emri e ON e.id = h.uretim_emri_id JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
  WHERE h.iptal_zamani IS NULL AND (h.karar IS NULL OR h.karar IN ('rework', 'hurda', 'red'))`;
const HATALI_GORUNEN = '(h.uretim_emri_id = ANY($1::int[]) OR h.hedef_emir_id = ANY($1::int[]))';
export const hataliEtiketEmirleri = async (db: Db): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(`SELECT DISTINCT unnest(ARRAY[h.uretim_emri_id, h.hedef_emir_id]) AS id FROM ${HATALI_ETIKET_KAYNAGI}`)).map((x) => x.id);
export const hataliEtiketKararlari = async (db: Db, emirler: readonly number[]): Promise<HataliKaydiSatiri['karar'][]> =>
  (await db.sorgu<{ karar: HataliKaydiSatiri['karar'] }>(`SELECT DISTINCT h.karar FROM ${HATALI_ETIKET_KAYNAGI} AND ${HATALI_GORUNEN}`, [[...emirler]])).map((x) => x.karar);
export interface HataliEtiketSatiri { id: number; emirNo: string; parcaNo: string | null; parcaAd: string | null; opNo: number; hurdaNedeniId: number; adet: number; karar: HataliKaydiSatiri['karar']; toplam: number }
// karar: null süzülmez, 'bekliyor' kararsız kayıtlardır. Aranan metin emir ile operasyonda ("UE-1 OP 10") ya da parçada geçer.
export const hataliEtiketSatirlari = (db: Db, s: { emirler: readonly number[]; desen: string | null; karar: string | null; haric: readonly number[]; sinir: number }): Promise<HataliEtiketSatiri[]> =>
  db.sorgu(
    `SELECT h.id, e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd", i.op_no AS "opNo", h.hurda_nedeni_id AS "hurdaNedeniId", h.adet, h.karar,
            count(*) OVER ()::int AS toplam FROM ${HATALI_ETIKET_KAYNAGI} AND ${HATALI_GORUNEN}
        AND ($2::text IS NULL OR public.arama_sade(e.emir_no || ' OP ' || i.op_no) LIKE $2 OR public.arama_sade(e.parca_no) LIKE $2 OR public.arama_sade(e.parca_ad) LIKE $2)
        AND ($3::text IS NULL OR COALESCE(h.karar, 'bekliyor') = $3) AND NOT EXISTS (SELECT 1 FROM unnest($4::int[]) AS x(id) WHERE x.id = h.id)
      ORDER BY h.zaman DESC, h.id DESC LIMIT $5`, [[...s.emirler], s.desen, s.karar, [...s.haric], s.sinir]);

// 5349: istasyonun adımlarında ayrılmış, kararı bekleyen hatalılar; hangi işin olduğu fark etmez.
export function istasyonunBekleyenHatalilari(db: Db, istasyonId: number): Promise<HataliKaydiSatiri[]> {
  return db.sorgu<HataliKaydiSatiri>(
    `SELECT ${HATALI} FROM ${HATALI_KAYNAK} WHERE h.karar IS NULL AND h.iptal_zamani IS NULL AND i.istasyon_id = $1 ORDER BY h.zaman DESC, h.id DESC LIMIT ${HATALI_LISTE_SINIRI}`, [istasyonId]);
}

export const hataliKayitlariniBul = (db: Db, idler: readonly number[]): Promise<HataliKaydiSatiri[]> =>
  db.sorgu<HataliKaydiSatiri>(`SELECT ${HATALI} FROM ${HATALI_KAYNAK} WHERE h.id = ANY($1::int[]) AND h.iptal_zamani IS NULL ORDER BY h.zaman DESC, h.id DESC`, [[...idler]]);

// Emirlerin (kendi kaydı ya da onu taşıyan kolun kaydı) geçerli hatalı kayıtlarının kararı ve açtığı adımlar; durma hesabı okur.
export interface HataliKararSatiri {
  id: number; uretimEmriId: number; hedefEmirId: number; isEmriId: number; kaliteIsEmriId: number; reworkIsEmriId: number | null; adet: number; karar: HataliKaydiSatiri['karar'];
}
export function hataliKararlariGetir(db: Db, emirIdleri: readonly number[]): Promise<HataliKararSatiri[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<HataliKararSatiri>(
    `SELECT id, uretim_emri_id AS "uretimEmriId", hedef_emir_id AS "hedefEmirId", is_emri_id AS "isEmriId", kalite_is_emri_id AS "kaliteIsEmriId",
            rework_is_emri_id AS "reworkIsEmriId", adet, karar FROM uretim_emirleri_hatali_kaydi
      WHERE iptal_zamani IS NULL AND (uretim_emri_id = ANY($1::int[]) OR hedef_emir_id = ANY($1::int[])) ORDER BY id`,
    [[...emirIdleri]],
  );
}

// 4697: verilen kollardan hatalı parça kaydının açtıkları ve kararı. Planlamanın böldüğü kol dönmez; emrin kendisinde (kolsuz) kalan
// hatalı kaydı kol değildir.
export function hataliKolKararlari(db: Db, kolIdleri: readonly number[]): Promise<{ kolId: number; kayitId: number; karar: HataliKaydiSatiri['karar'] }[]> {
  if (kolIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT hedef_emir_id AS "kolId", id AS "kayitId", karar FROM uretim_emirleri_hatali_kaydi
      WHERE hedef_emir_id = ANY($1::int[]) AND uretim_emri_id <> hedef_emir_id AND iptal_zamani IS NULL ORDER BY id`,
    [[...kolIdleri]],
  );
}

// 4694, 4735: emirde (kendi kaydı ya da kolda) kabul edilmiş hatalı kaydın kalite adımı. Karardan sonra kalır ama parça oradan geçmez, stokta
// hatalı adımın yerinde durur; kolda hatalı adım kolun ayrıldığı emirdedir.
export const kabulEdilenKaliteAdimlari = (db: Db, emirIdleri: readonly number[]): Promise<{ kaliteIsEmriId: number; hataliIsEmriId: number; hataliEmirId: number }[]> =>
  db.sorgu(
    `SELECT kalite_is_emri_id AS "kaliteIsEmriId", is_emri_id AS "hataliIsEmriId", uretim_emri_id AS "hataliEmirId" FROM uretim_emirleri_hatali_kaydi
      WHERE hedef_emir_id = ANY($1::int[]) AND karar IN ('kabul', 'sartli_kabul') AND iptal_zamani IS NULL`,
    [[...emirIdleri]]);

// 5536: adımın hatalı parçasını yeniden işleyen adım (emirde tekrar adımı, kolda aynı OP) ise parçanın ayrıldığı adım, değilse kendisi.
export const parcaninAyrildigiAdim = async (db: Db, isEmriId: number): Promise<{ emirId: number; isEmriId: number }> => (await db.tek<{ emirId: number; isEmriId: number }>(
  `WITH RECURSIVE z(emir_id, id, op_no, derinlik) AS (
     SELECT uretim_emri_id, id, op_no, 0 FROM uretim_emirleri_is_emri WHERE id = $1
     UNION ALL SELECT a.uretim_emri_id, a.id, a.op_no, z.derinlik + 1 FROM z JOIN uretim_emirleri_hatali_kaydi h ON h.hedef_emir_id = z.emir_id AND h.iptal_zamani IS NULL
       JOIN uretim_emirleri_is_emri a ON a.id = h.is_emri_id WHERE h.tekrar_is_emri_id = z.id OR (h.uretim_emri_id <> h.hedef_emir_id AND a.op_no = z.op_no))
   SELECT emir_id AS "emirId", id AS "isEmriId" FROM z ORDER BY derinlik DESC, id LIMIT 1`, [isEmriId]))!;
// Emirlerin parçasına verilen adımdan önce verilmiş şartlı kabul, adetle.
export const oncekiSartliKabuller = async (db: Db, emirIdleri: readonly number[], opNo: number): Promise<number> => (await db.tek<{ adet: number }>(
  `SELECT COALESCE(sum(h.adet), 0)::int AS adet FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
    WHERE h.hedef_emir_id = ANY($1::int[]) AND h.karar = 'sartli_kabul' AND h.iptal_zamani IS NULL AND i.op_no < $2`, [[...emirIdleri], opNo]))!.adet;
// Adıma girip ondan ürün olarak çıkmayacak adet (hurda, kararla hurda ve ret; yeniden işlenenlerinki içinde) ve adımdan hatalı ayrılanların emirleri.
export const adimdanCikan = async (db: Db, isEmriId: number): Promise<{ adet: number; emirler: number[] }> => (await db.tek<{ adet: number; emirler: number[] }>(
  `WITH RECURSIVE z(id) AS (
     SELECT $1::int UNION SELECT COALESCE(h.tekrar_is_emri_id, a.id) FROM z JOIN uretim_emirleri_hatali_kaydi h ON h.is_emri_id = z.id AND h.iptal_zamani IS NULL
       JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
       LEFT JOIN uretim_emirleri_is_emri a ON a.uretim_emri_id = h.hedef_emir_id AND h.hedef_emir_id <> h.uretim_emri_id AND a.op_no = i.op_no),
   k AS (SELECT h.* FROM uretim_emirleri_hatali_kaydi h JOIN z ON z.id = h.is_emri_id WHERE h.iptal_zamani IS NULL)
   SELECT (COALESCE((SELECT sum(u.adet) FROM uretim_sayimi u JOIN z ON z.id = u.is_emri_id WHERE u.tur = 'hurda'), 0)
         + COALESCE((SELECT sum(k.adet) FROM k WHERE k.karar IN ('hurda', 'red')), 0))::int AS adet,
          ARRAY(SELECT DISTINCT k.hedef_emir_id FROM k) AS emirler`, [isEmriId]))!;

// 4722: hatalı parça kolunda hatalı adımın tekrarı. Parça o adımın malzemesinden yapılmıştır ve elde durur: adıma depodan yeniden malzeme
// verilmez. Kolun sonraki adımları kendi malzemesini ister.
export function hataliKolTekrarlari(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; opNo: number }[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT h.hedef_emir_id AS "emirId", i.op_no AS "opNo" FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
      WHERE h.hedef_emir_id = ANY($1::int[]) AND h.uretim_emri_id <> h.hedef_emir_id AND h.iptal_zamani IS NULL ORDER BY h.id`,
    [[...emirIdleri]],
  );
}

// 4728: adım bir başka adımın işini sürdürüyorsa parçayı o adım gibi alır: kolun ilk rota adımı üst emirde bölünen adımın, emirdeki tekrar
// adımı hatalı adımın işidir. Kökler iç içe kolda ve yinelenen hatada en yakından en üste sayılır. Derinlik sınırı bozuk veride (döngü)
// sorguyu durdurur; gerçek zincir birkaç adımdır.
export function adimKokleri(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; kokIsEmriId: number; kokEmirId: number }[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE z(adim, id, derinlik) AS (
       SELECT i.id, i.id, 0 FROM uretim_emirleri_is_emri i WHERE i.id = ANY($1::int[])
       UNION ALL
       SELECT z.adim, k.id, z.derinlik + 1 FROM z JOIN uretim_emirleri_is_emri i ON i.id = z.id JOIN uretim_emri e ON e.id = i.uretim_emri_id
         CROSS JOIN LATERAL (
           SELECT h.is_emri_id AS id FROM uretim_emirleri_hatali_kaydi h WHERE h.tekrar_is_emri_id = i.id
           UNION ALL
           SELECT u.id FROM uretim_emirleri_is_emri u WHERE u.uretim_emri_id = e.ust_emir_id AND u.sira = e.bolunme_sira AND u.op_no = i.op_no) k
        WHERE z.derinlik < 20)
     SELECT z.adim AS "isEmriId", z.id AS "kokIsEmriId", i.uretim_emri_id AS "kokEmirId"
       FROM z JOIN uretim_emirleri_is_emri i ON i.id = z.id WHERE z.derinlik > 0 ORDER BY z.adim, z.derinlik`, [[...isEmriIdleri]]);
}

// 5085: katılmış kolun adımının verilen işteki karşılığı: kolun ayrıldığı adım; o bir tekrar adımıysa yerine geçtiği, en baştaki hatalı adım. Op
// numarası kolunkinden ayrı olabilir. Kabul kararının kalite adımı hatalı adımın yerine geçer. Karşılığı olmayan adım listede yoktur. Derinlik
// sınırı bozuk veride (döngü) sorguyu durdurur.
export function istekiAdimlar(db: Db, emirId: number, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; opNo: number }[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE z(adim, id, derinlik) AS (
       SELECT i.id, i.id, 0 FROM uretim_emirleri_is_emri i WHERE i.id = ANY($2::int[])
       UNION
       SELECT z.adim, k.id, z.derinlik + 1 FROM z JOIN uretim_emirleri_is_emri i ON i.id = z.id JOIN uretim_emri e ON e.id = i.uretim_emri_id
         CROSS JOIN LATERAL (
           SELECT h.is_emri_id AS id FROM uretim_emirleri_hatali_kaydi h WHERE h.tekrar_is_emri_id = i.id
           UNION ALL
           SELECT h.is_emri_id FROM uretim_emirleri_hatali_kaydi h WHERE h.kalite_is_emri_id = i.id AND h.karar IN ('kabul', 'sartli_kabul') AND h.iptal_zamani IS NULL
           UNION ALL
           SELECT a.id FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri a ON a.id = h.is_emri_id
            WHERE h.hedef_emir_id = e.id AND h.uretim_emri_id <> e.id AND a.op_no = i.op_no
           UNION ALL
           SELECT u.id FROM uretim_emirleri_is_emri u WHERE u.uretim_emri_id = e.ust_emir_id AND u.sira >= e.bolunme_sira AND u.op_no = i.op_no) k
        WHERE z.derinlik < 20)
     SELECT DISTINCT ON (z.adim) z.adim AS "isEmriId", i.op_no AS "opNo"
       FROM z JOIN uretim_emirleri_is_emri i ON i.id = z.id WHERE i.uretim_emri_id = $1 ORDER BY z.adim, z.derinlik DESC, z.id`, [emirId, [...isEmriIdleri]]);
}

// Kalite kararı adımının ait olduğu hatalı adım; öteki adımlarda null.
export async function kararAdimininHatalisi(db: Db, isEmriId: number): Promise<number | null> {
  return (await db.tek<{ id: number }>('SELECT is_emri_id AS id FROM uretim_emirleri_hatali_kaydi WHERE kalite_is_emri_id = $1', [isEmriId]))?.id ?? null;
}
// 4852: verilen adımla aynı işi yapan adımlar: kendisi, bölünen adım, onun kollarındaki aynı operasyon ve hatalı partinin tekrar adımı.
// Katılmış ve bitmiş kol da sayılır: kol katılınca sayımı ana emre yazılmaz. islenen: verilen adımın istasyonunda sayılan, hurda olmayan
// adet ve orada kabul edilen hatalı; kaliteAdimlari: hatalının kararının (hurdada stok çıkışının) yazıldığı adım.
export interface AyniIsAdimi { isEmriId: number; adimId: number; emirId: number; islenen: number; kaliteAdimlari: number[] }
export function ayniIsAdimlari(db: Db, isEmriIdleri: readonly number[]): Promise<AyniIsAdimi[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE ust(istenen, adim) AS (
       SELECT i.id, i.id FROM uretim_emirleri_is_emri i WHERE i.id = ANY($1::int[])
       UNION
       SELECT u.istenen, k.id FROM ust u JOIN uretim_emirleri_is_emri i ON i.id = u.adim JOIN uretim_emri e ON e.id = i.uretim_emri_id
         CROSS JOIN LATERAL (
           SELECT h.is_emri_id AS id FROM uretim_emirleri_hatali_kaydi h WHERE h.tekrar_is_emri_id = i.id
           UNION ALL
           SELECT b.id FROM uretim_emirleri_is_emri b WHERE b.uretim_emri_id = e.ust_emir_id AND b.op_no = i.op_no AND b.sira >= e.bolunme_sira) k),
     z(istenen, adim) AS (
       SELECT istenen, adim FROM ust
       UNION
       SELECT z.istenen, k.id FROM z JOIN uretim_emirleri_is_emri i ON i.id = z.adim
         CROSS JOIN LATERAL (
           SELECT h.tekrar_is_emri_id AS id FROM uretim_emirleri_hatali_kaydi h WHERE h.is_emri_id = i.id AND h.tekrar_is_emri_id IS NOT NULL
           UNION ALL
           SELECT t.id FROM uretim_emri e JOIN uretim_emirleri_is_emri t ON t.uretim_emri_id = e.id AND t.op_no = i.op_no
            WHERE e.ust_emir_id = i.uretim_emri_id AND e.bolunme_sira <= i.sira) k)
     SELECT z.istenen AS "isEmriId", z.adim AS "adimId", i.uretim_emri_id AS "emirId",
            (COALESCE((SELECT sum(y.adet) FROM uretim_sayimi y WHERE y.is_emri_id = z.adim AND y.istasyon_id = o.istasyon_id AND y.tur <> 'hurda'), 0)
              + COALESCE((SELECT sum(h.adet) FROM uretim_emirleri_hatali_kaydi h WHERE h.is_emri_id = z.adim AND h.iptal_zamani IS NULL AND h.karar IN ('kabul', 'sartli_kabul') AND i.istasyon_id = o.istasyon_id), 0))::int AS islenen,
            ARRAY(SELECT h.kalite_is_emri_id FROM uretim_emirleri_hatali_kaydi h WHERE h.is_emri_id = z.adim) AS "kaliteAdimlari"
       FROM z JOIN uretim_emirleri_is_emri i ON i.id = z.adim JOIN uretim_emirleri_is_emri o ON o.id = z.istenen
      ORDER BY z.istenen, z.adim`, [[...new Set(isEmriIdleri)]]);
}

// 4826: verilen adımların hatalı kayıtları ve rework parçasının o işi yeniden yaptığı adımlar (kolda aynı operasyon, emir yolunda tekrar adımı,
// bunlardan bölünen partide aynı operasyon), kolun koluna kadar. kayitId: adımın hangi kaydın parçasını işlediği; verilen adımın kendisinde null.
// islenen: verilen adımın istasyonunda sayılan adet: malzemesi o raftan düşmüştür. Başka istasyonda sayılan bu rafı eksiltmez.
// rework: adım, kaydın rework adımıdır (ya da ondan bölünen, yinelenen); orada malzemeyi yalnız hurda düşürür, islenen o hurdadır.
export interface HataliAdimKaydi { id: number; adet: number; karar: HataliKaydiSatiri['karar']; kararZamani: string | null; hedefEmirId: number }
export interface HataliIzAdimi { kokIsEmriId: number; kayitId: number | null; rework: boolean; isEmriId: number; emirId: number; islenen: number; kayitlar: HataliAdimKaydi[] }
export function hataliIzAdimlari(db: Db, isEmriIdleri: readonly number[]): Promise<HataliIzAdimi[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE z(kok, kayit, adim, rework, derinlik) AS (
       SELECT i.id, NULL::int, i.id, false, 0 FROM uretim_emirleri_is_emri i WHERE i.id = ANY($1::int[])
       UNION
       SELECT z.kok, k.kayit, k.adim, k.rework, z.derinlik + 1 FROM z JOIN uretim_emirleri_is_emri i ON i.id = z.adim
         CROSS JOIN LATERAL (
           SELECT h.id::int AS kayit, t.id AS adim, z.rework OR t.id = h.rework_is_emri_id AS rework FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri t
               ON t.id = h.rework_is_emri_id OR CASE WHEN h.hedef_emir_id = h.uretim_emri_id THEN t.id = h.tekrar_is_emri_id ELSE t.uretim_emri_id = h.hedef_emir_id AND t.op_no = i.op_no END
            WHERE h.is_emri_id = i.id AND h.iptal_zamani IS NULL AND h.karar = 'rework'
           UNION ALL
           SELECT z.kayit, t.id, z.rework FROM uretim_emri e JOIN uretim_emirleri_is_emri t ON t.uretim_emri_id = e.id AND t.op_no = i.op_no
            WHERE z.kayit IS NOT NULL AND e.ust_emir_id = i.uretim_emri_id AND e.bolunme_sira <= i.sira
              AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE h.hedef_emir_id = e.id AND h.uretim_emri_id <> e.id)) k
        WHERE z.derinlik < 20)
     SELECT z.kok AS "kokIsEmriId", z.kayit AS "kayitId", z.rework, z.adim AS "isEmriId", i.uretim_emri_id AS "emirId",
            COALESCE((SELECT sum(y.adet) FROM uretim_sayimi y JOIN uretim_emirleri_is_emri o ON o.id = z.kok
              WHERE y.is_emri_id = z.adim AND y.istasyon_id = o.istasyon_id AND (NOT z.rework OR y.tur = 'hurda')), 0)::int AS islenen,
            COALESCE((SELECT json_agg(json_build_object('id', h.id, 'adet', h.adet, 'karar', h.karar, 'kararZamani', ${NULLU_ISO('h.karar_zamani')}, 'hedefEmirId', h.hedef_emir_id) ORDER BY h.id)
              FROM uretim_emirleri_hatali_kaydi h WHERE h.is_emri_id = z.adim AND h.iptal_zamani IS NULL), '[]'::json) AS kayitlar
       FROM z JOIN uretim_emirleri_is_emri i ON i.id = z.adim ORDER BY z.kok, z.derinlik, z.adim`, [[...new Set(isEmriIdleri)]]);
}

// 4755: parçanın gidiş yolunda yer almayan adımlar: hatalı parçanın kalite kararı ve rework adımı (parçanın hâlini değiştirmez) ve yerine
// aynı emirde tekrar adımı geçen bitmiş hatalı adım. Bitişi geri alınıp sürdürülen hatalı adımdan parça yine geçer.
export async function parcaninUgramadigiAdimlar(db: Db, emirIdleri: readonly number[]): Promise<Set<number>> {
  if (emirIdleri.length === 0) return new Set();
  const l = await db.sorgu<{ id: number }>(
    `SELECT i.id FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = ANY($1::int[]) AND EXISTS (
       SELECT 1 FROM uretim_emirleri_hatali_kaydi h LEFT JOIN uretim_emirleri_is_emri t ON t.id = h.tekrar_is_emri_id
        WHERE h.iptal_zamani IS NULL AND (i.id IN (h.kalite_is_emri_id, h.rework_is_emri_id)
          OR (h.is_emri_id = i.id AND i.durum = 'tamam' AND t.uretim_emri_id = i.uretim_emri_id)))`, [[...emirIdleri]]);
  return new Set(l.map((x) => x.id));
}

// 5091: hatalı parçası için kendi altına değil yanına (aynı üste) açılan kolun ayrıldığı kol.
export function ayrildigiKardesKol(db: Db, emirId: number): Promise<{ id: number; katildi: boolean } | null> {
  return db.tek(
    `SELECT k.id, k.birlestigi_emir_id IS NOT NULL AS katildi FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emri e ON e.id = h.hedef_emir_id
       JOIN uretim_emri k ON k.id = h.uretim_emri_id AND k.id <> e.id AND k.ust_emir_id = e.ust_emir_id
      WHERE h.hedef_emir_id = $1 ORDER BY h.id LIMIT 1`, [emirId]);
}

// 4735: hatalı adımdan kardeş açılan kola (üstü hatalı kaydın emri değil) ayrılan adet. Kol ağaçta emrin altı değildir, adıma girenden
// buradan düşer.
export function kardeseAyrilanHatalilar(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; adet: number }[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT h.is_emri_id AS "isEmriId", sum(h.adet)::int AS adet FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emri k ON k.id = h.hedef_emir_id
      WHERE h.is_emri_id = ANY($1::int[]) AND h.iptal_zamani IS NULL AND h.hedef_emir_id <> h.uretim_emri_id AND k.ust_emir_id <> h.uretim_emri_id
        AND k.parca_emir_id IS DISTINCT FROM h.uretim_emri_id
      GROUP BY h.is_emri_id`, [[...isEmriIdleri]]);
}

// 5381: emirlerden kola ayrılmış hatalı parçaların ayrıldığı adım ve kolun kapandığı an (açık kolda null). Geri alınmış kayıt da döner:
// kolu bekleyerek yarım kalan fason, kayıt sonradan geri alınınca da onu beklemiştir.
export interface AyrilanKol { emirId: number; isEmriId: number; kolId: number; kapandi: string | null }
export function ayrilanHataliKollar(db: Db, emirIdleri: readonly number[]): Promise<AyrilanKol[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT h.uretim_emri_id AS "emirId", h.is_emri_id AS "isEmriId", h.hedef_emir_id AS "kolId", ${NULLU_ISO('COALESCE(k.iptal, k.bitis)')} AS kapandi
       FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emri k ON k.id = h.hedef_emir_id
      WHERE h.uretim_emri_id = ANY($1::int[]) AND h.hedef_emir_id <> h.uretim_emri_id ORDER BY h.id`, [[...emirIdleri]]);
}

// 4823: adımda hatalı ayrılıp kararı bekleyen ya da reworke giden, kolu (ya da emrin kendisi) açık parça: kararı lot kararı değil kendi kararıdır.
// redDahil (5572): reddine karar verilenler de, kolu kapansa bile. kararli: rework. redZamani: red kararının anı.
export interface AyrilanHatali { id: number; hedefEmirId: number; adet: number; kararli: boolean; zaman: string; redZamani: string | null }
export const adimdaAyrilanHatalilar = (db: Db, isEmriId: number, redDahil = false): Promise<AyrilanHatali[]> =>
  db.sorgu(
    `SELECT h.id, h.hedef_emir_id AS "hedefEmirId", h.adet, h.karar IS NOT DISTINCT FROM 'rework' AS kararli, h.zaman::text AS zaman, CASE WHEN h.karar = 'red' THEN h.karar_zamani::text END AS "redZamani"
       FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emri k ON k.id = h.hedef_emir_id
      WHERE h.is_emri_id = $1 AND h.iptal_zamani IS NULL AND (((h.karar IS NULL OR h.karar = 'rework') AND k.durum IN ('taslak', 'planli', 'basladi')) OR ($2 AND h.karar = 'red'))
      ORDER BY h.id`, [isEmriId, redDahil]);

// 5717: işin reddedilmiş hatalı kayıtları ve parçanın ayrıldığı adımın istasyonu.
// sahipEmirId: parçanın bugünkü işi; kapanan kolun ayrılanı üst işe dönmüştür.
export interface ReddedilenHatali { kayitId: number; uretimEmriId: number; hedefEmirId: number; isEmriId: number; istasyonId: number | null; adet: number; zaman: string; sahipEmirId: number }
export const reddedilenHatalilar = (db: Db, emirIdleri: readonly number[]): Promise<ReddedilenHatali[]> =>
  emirIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT h.id::int AS "kayitId", i.uretim_emri_id AS "uretimEmriId", h.hedef_emir_id AS "hedefEmirId", h.is_emri_id AS "isEmriId", i.istasyon_id AS "istasyonId", h.adet, ${ISO('h.karar_zamani')} AS zaman,
            (WITH RECURSIVE z AS (SELECT e.id, e.ust_emir_id, e.durum, 1 AS sira FROM uretim_emri e WHERE e.id = h.hedef_emir_id
              UNION ALL SELECT u.id, u.ust_emir_id, u.durum, z.sira + 1 FROM z JOIN uretim_emri u ON u.id = z.ust_emir_id WHERE z.durum IN ('iptal', 'bitti'))
             SELECT id FROM z ORDER BY sira DESC LIMIT 1) AS "sahipEmirId"
       FROM uretim_emirleri_is_emri i JOIN uretim_emirleri_hatali_kaydi h ON h.is_emri_id = i.id
      WHERE i.uretim_emri_id = ANY($1::int[]) AND h.karar = 'red' AND h.iptal_zamani IS NULL ORDER BY h.karar_zamani, h.id`, [[...emirIdleri]]);

// 5072: hurda kararı alan parçaların kalite adımı (hurdası orada sayılır) ve parçanın ayrıldığı hatalı adım.
export const hurdaKararlari = (db: Db, emirIdleri: readonly number[]): Promise<{ isEmriId: number; hataliIsEmriId: number }[]> =>
  db.sorgu(
    `SELECT DISTINCT h.kalite_is_emri_id AS "isEmriId", h.is_emri_id AS "hataliIsEmriId"
       FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri k ON k.id = h.kalite_is_emri_id
      WHERE k.uretim_emri_id = ANY($1::int[]) AND h.karar = 'hurda' AND h.iptal_zamani IS NULL`, [[...emirIdleri]]);

// Hatalı parça için eklenen kalite, rework ve tekrar adımları ile parçanın ayrıldığı hatalı adım (kol açılmadıysa ikisi aynı emirdedir). Bölünen
// partinin kopya adımı üst emirdeki aslından okunur (5103).
export const araAdimKokleri = (db: Db, emirIdleri: readonly number[]): Promise<{ isEmriId: number; hataliIsEmriId: number }[]> =>
  db.sorgu(
    `SELECT DISTINCT k.id AS "isEmriId", h.is_emri_id AS "hataliIsEmriId"
       FROM uretim_emirleri_is_emri k CROSS JOIN LATERAL (SELECT ${ASLI('k')} AS id) asli
       JOIN uretim_emirleri_hatali_kaydi h ON asli.id IN (h.kalite_is_emri_id, h.rework_is_emri_id, h.tekrar_is_emri_id)
      WHERE k.uretim_emri_id = ANY($1::int[]) AND h.iptal_zamani IS NULL ORDER BY 1, 2`, [[...emirIdleri]]);

// 5625: emirden planlamanın böldüğü, iptal edilmemiş ve geri katılmamış kol var mı. Hatalı parçanın kolu sayılmaz: onun parçası ayrı izlenir.
export const planlamaKoluVar = async (db: Db, emirId: number): Promise<boolean> =>
  (await db.tek(`SELECT 1 FROM uretim_emri k WHERE k.ust_emir_id = $1 AND k.durum <> 'iptal' AND k.birlestigi_emir_id IS NULL AND NOT ${HATALI_KOLU('k')} LIMIT 1`, [emirId])) !== null;

// 5625: verilen emirlerden planlamanın bölmesiyle ayrılmış olanlar (hatalı parçanın kolu değil).
export const planlamaKollari = async (db: Db, emirIdleri: readonly number[]): Promise<Set<number>> =>
  new Set(emirIdleri.length === 0 ? [] : (await db.sorgu<{ id: number }>(`SELECT k.id FROM uretim_emri k WHERE k.id = ANY($1::int[]) AND k.ust_emir_id IS NOT NULL AND NOT ${HATALI_KOLU('k')}`, [[...new Set(emirIdleri)]])).map((x) => x.id));
// 5625: planlamanın bölmesiyle ayrılmış emrin üst emirleri, yakından uzağa. sinir: emre giden yoldaki en eski bölme anı; üstün ondan sonraki
// kararı bu emrin parçasına ait değildir. Hatalı parçanın kolunda durur.
export const planlamaUstleri = async (db: Db, emirId: number): Promise<{ emirId: number; sinir: string }[]> =>
  (await planlamaKollarininUstleri(db, [emirId])).map(({ ustEmirId, sinir }) => ({ emirId: ustEmirId, sinir }));
export const planlamaKollarininUstleri = (db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; ustEmirId: number; sinir: string }[]> =>
  emirIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
    `WITH RECURSIVE y(kol, id, ust, sinir, sira) AS (
       SELECT k.id, k.id, k.ust_emir_id, k.acilma, 1 FROM uretim_emri k WHERE k.id = ANY($1::int[]) AND k.ust_emir_id IS NOT NULL AND NOT ${HATALI_KOLU('k')}
       UNION ALL
       SELECT y.kol, k.id, k.ust_emir_id, LEAST(y.sinir, k.acilma), y.sira + 1 FROM y JOIN uretim_emri k ON k.id = y.ust WHERE k.ust_emir_id IS NOT NULL AND NOT ${HATALI_KOLU('k')})
     SELECT y.kol AS "emirId", y.ust AS "ustEmirId", y.sinir::text AS sinir FROM y ORDER BY y.kol, y.sira`, [[...emirIdleri]]);

// 5708: emrin bir adımındaki adedini değiştiren planlama bölmeleri ve hatalı ayırmalar, stok hareketleriyle sıralanabilsin diye mikrosaniyeyle.
// Bölme: kolun açılışı ve (iptal ya da katılmayla) işe dönüşü. Ayırma: kayıt anı ve parça kabul ya da şartlı kabulle döndüyse karar anı; kaydı iptal
// edilen hiç ayrılmamış sayılır. kolda: parça kendi kolundadır, işin adedinde değildir. islemAni: ayırmanın stok hareketleriyle ortak anı (kolu o işlemde
// açılır); kısım kısım karar verilen kaydın parçalarında ilk ayırmanınki.
export interface AdetOlayi { kolEmirId: number | null; kayitId: number | null; adet: number; an: string; donus: string | null; donusZamani: string | null; kolda: boolean; islemAni: string | null }
const MIKRO = (sutun: string): string => `(extract(epoch FROM ${sutun}) * 1000000)::bigint::text`;
export const adetOlaylari = (db: Db, emirId: number, isEmriIdleri: readonly number[]): Promise<AdetOlayi[]> =>
  db.sorgu(
    `SELECT k.id AS "kolEmirId", NULL::int AS "kayitId", 0 AS adet, ${MIKRO('k.acilma')} AS an, ${MIKRO('k.iptal')} AS donus, k.iptal::text AS "donusZamani", true AS kolda, NULL AS "islemAni"
       FROM uretim_emri k WHERE k.ust_emir_id = $1 AND NOT ${HATALI_KOLU('k')}
     UNION ALL
     SELECT NULL, h.id::int, h.adet, ${MIKRO('h.zaman')}, CASE WHEN h.karar IN ('kabul', 'sartli_kabul') THEN ${MIKRO('h.karar_zamani')} END, NULL,
            h.hedef_emir_id <> h.uretim_emri_id,
            (WITH RECURSIVE z(ust, hedef, emir) AS (
               SELECT h.bolunen_kayit_id, h.hedef_emir_id, h.uretim_emri_id
               UNION ALL SELECT u.bolunen_kayit_id, u.hedef_emir_id, u.uretim_emri_id FROM z JOIN uretim_emirleri_hatali_kaydi u ON u.id = z.ust)
             SELECT ${MIKRO('k.acilma')} FROM z JOIN uretim_emri k ON k.id = z.hedef WHERE z.ust IS NULL AND z.hedef <> z.emir)
       FROM uretim_emirleri_hatali_kaydi h WHERE h.is_emri_id = ANY($2::int[]) AND h.iptal_zamani IS NULL`, [emirId, [...isEmriIdleri]]);

// 4823: verilen kollar ve onlardan ayrılanlar: kolun kolu ya da kolda yine hatalı çıkanın kolu (son adımda kardeş açılır, üstü kol değildir).
export const kollarVeAltlari = async (db: Db, kollar: readonly number[]): Promise<number[]> =>
  kollar.length === 0 ? [] : (await db.sorgu<{ id: number }>(
    `WITH RECURSIVE z(id) AS (
       SELECT unnest($1::int[])
       UNION
       SELECT k.id FROM z CROSS JOIN LATERAL (
         SELECT e.id FROM uretim_emri e WHERE e.ust_emir_id = z.id
         UNION ALL
         SELECT h.hedef_emir_id FROM uretim_emirleri_hatali_kaydi h WHERE h.uretim_emri_id = z.id AND h.iptal_zamani IS NULL) k)
     SELECT id FROM z ORDER BY id`, [[...kollar]])).map((x) => x.id);

// 4917: emirlerin kendileri dışındaki bütün altları (kol, hatalı ayrılanın kolu, onların altları) ve dalı: emirlerden doğrudan ayrılan kol.
export const kollarinDallari = (db: Db, emirler: readonly number[]): Promise<{ emirId: number; dalId: number }[]> =>
  emirler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `WITH RECURSIVE z(id, dal) AS (
       SELECT id, NULL::int FROM unnest($1::int[]) x(id)
       UNION
       SELECT k.id, COALESCE(z.dal, k.id) FROM z CROSS JOIN LATERAL (
         SELECT e.id FROM uretim_emri e WHERE e.ust_emir_id = z.id
         UNION ALL
         SELECT h.hedef_emir_id FROM uretim_emirleri_hatali_kaydi h WHERE h.uretim_emri_id = z.id AND h.iptal_zamani IS NULL) k
        WHERE k.id <> ALL($1::int[]))
     SELECT id AS "emirId", min(dal) AS "dalId" FROM z WHERE dal IS NOT NULL GROUP BY id ORDER BY id`, [[...emirler]]);

// 4823: kararı bekleyen ya da reworkteki hatalı parçanın kolu ve parçanın ayrıldığı emir (kol kolundan ayrıldıysa ilk emir); kol olmayan emir gelmez.
// bekleyen: parça doğrudan kökten ayrılmış ve kararı bekliyorsa ayrılma anı.
export const hataliKolKokleri = (db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; kokEmirId: number; bekleyen: string | null }[]> =>
  emirIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
    `WITH RECURSIVE z(emir, kok, derinlik, bekleyen) AS (
       SELECT id, id, 0, NULL::timestamptz FROM unnest($1::int[]) AS x(id)
       UNION ALL
       SELECT z.emir, h.uretim_emri_id, z.derinlik + 1, CASE WHEN z.derinlik = 0 AND h.karar IS NULL THEN h.zaman END FROM z JOIN uretim_emirleri_hatali_kaydi h ON h.hedef_emir_id = z.kok AND h.uretim_emri_id <> h.hedef_emir_id
        WHERE h.iptal_zamani IS NULL AND (h.karar IS NULL OR h.karar = 'rework') AND z.derinlik < 20)
     SELECT DISTINCT ON (emir) emir AS "emirId", kok AS "kokEmirId", bekleyen::text AS bekleyen FROM z WHERE derinlik > 0 ORDER BY emir, derinlik DESC`, [[...emirIdleri]]);

// 5641: emirden hatalı ayrılıp bırakan kararı verilmiş parçaların kolları; kolda yine ayrılanınki de.
export const birakilanHataliKollari = (db: Db, emirId: number): Promise<{ emirId: number }[]> => db.sorgu(
  `WITH RECURSIVE z(emir) AS (
     SELECT $1::int
     UNION
     SELECT h.hedef_emir_id FROM z JOIN uretim_emirleri_hatali_kaydi h ON h.uretim_emri_id = z.emir AND h.hedef_emir_id <> h.uretim_emri_id
      WHERE h.iptal_zamani IS NULL AND h.karar <> 'red')
   SELECT emir AS "emirId" FROM z WHERE emir <> $1`, [emirId]);

// 5349: kararı bekleyen hatalı kayıtlarının kolu; bütün işi ayıran kayıtta kol yoktur, gelmez.
export const bekleyenHataliKollari = (db: Db, kayitIdleri: readonly number[]): Promise<{ kayitId: number; kolEmirId: number }[]> =>
  kayitIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT id::int AS "kayitId", hedef_emir_id AS "kolEmirId" FROM uretim_emirleri_hatali_kaydi
      WHERE id = ANY($1::int[]) AND karar IS NULL AND iptal_zamani IS NULL AND hedef_emir_id <> uretim_emri_id ORDER BY id`, [[...kayitIdleri]]);
// 4823: adımda ayrılan hatalı, ayıran kişi ve makine başına (kararından ve kola ayrılıp ayrılmadığından bağımsız); payın hatalısı bundan bulunur.
export const adimHatalilari = (db: Db, isEmriIdleri: readonly number[]): Promise<{ emirId: number; isEmriId: number; kisiId: number; makineId: number | null; adet: number }[]> =>
  db.sorgu(
    `SELECT uretim_emri_id AS "emirId", is_emri_id AS "isEmriId", kisi_id AS "kisiId", makine_id AS "makineId", sum(adet)::int AS adet
       FROM uretim_emirleri_hatali_kaydi WHERE is_emri_id = ANY($1::int[]) AND iptal_zamani IS NULL
      GROUP BY uretim_emri_id, is_emri_id, kisi_id, makine_id`, [[...isEmriIdleri]]);

// 4748: önceki adımın parçasını bu emirden alan kollar ve o adımları: kolun ilk adımı, bölünen adımın işidir (adimKokleri'nin tersi). Aynı adımdan
// yeniden bölünen kol da girer; katılmış ya da kapanmış kol da kendi adına yazdığı kaydı taşır.
// 4862: hatalı ayrılan parçanın kolu da (kararı bekleyen dahil) parçayı bu emirden almıştır; kararı onu hatalı adımdan geçirir ya da düşer.
// Parçayı hatalı adım alır: adım, adimEmriId'nindir. bolunenler false ise yalnız hatalı kolları gelir.
export interface UsttenAlanKol { emirId: number; adimEmriId: number; isEmriId: number }
export const parcayiUsttenAlanKollar = (db: Db, emirId: number, bolunenler: boolean): Promise<UsttenAlanKol[]> =>
  db.sorgu(
    `WITH RECURSIVE z(emir, adim, derinlik) AS (
       SELECT $1::int, NULL::int, 0
       UNION ALL
       SELECT e.id, i.id, z.derinlik + 1 FROM z JOIN uretim_emri e ON e.ust_emir_id = z.emir
         JOIN uretim_emirleri_is_emri u ON u.uretim_emri_id = z.emir AND u.sira = e.bolunme_sira AND (z.adim IS NULL OR u.id = z.adim)
         JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id AND i.op_no = u.op_no
        WHERE $2 AND z.derinlik < 20),
     k(emir) AS (
       SELECT emir FROM z
       UNION
       SELECT h.hedef_emir_id FROM k JOIN uretim_emirleri_hatali_kaydi h ON h.uretim_emri_id = k.emir WHERE h.iptal_zamani IS NULL)
     SELECT emir AS "emirId", emir AS "adimEmriId", adim AS "isEmriId" FROM z WHERE derinlik > 0
     UNION
     SELECT h.hedef_emir_id, h.uretim_emri_id, h.is_emri_id FROM k JOIN uretim_emirleri_hatali_kaydi h ON h.uretim_emri_id = k.emir
      WHERE h.iptal_zamani IS NULL AND h.hedef_emir_id <> h.uretim_emri_id
     ORDER BY 1, 3`, [emirId, bolunenler]);
// 4862: emrin parçasını bırakmış olabilecek emirler, yakından uzağa: kendisi, üstleri ve hatalı ayrıldığı emir (kardeş açılan kolda o emir üst
// değildir) ile üstleri.
export const parcayiBirakanEmirler = async (db: Db, emirId: number): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `WITH RECURSIVE z(id, derinlik) AS (
       SELECT $1::int, 0
       UNION
       SELECT k.id, z.derinlik + 1 FROM z CROSS JOIN LATERAL (
         SELECT e.ust_emir_id AS id FROM uretim_emri e WHERE e.id = z.id AND e.ust_emir_id IS NOT NULL
         UNION
         SELECT h.uretim_emri_id FROM uretim_emirleri_hatali_kaydi h WHERE h.hedef_emir_id = z.id AND h.uretim_emri_id <> z.id AND h.iptal_zamani IS NULL) k
        WHERE z.derinlik < 20)
     SELECT id FROM z GROUP BY id ORDER BY min(derinlik), id`, [emirId])).map((x) => x.id);

// 4728: bölünerek birbirinden doğan bütün emirler (üst, kollar, kolun kolları), verilen emir dahil. birimId: emre katılmış kolun parçası
// katıldığı emrindir; katılmamış emirde kendisi. iptalUstId (4940): iptal edilmiş kolun üstü; iptal edilmemiş emirde null.
export const bolunmeAilesi = (db: Db, emirId: number): Promise<{ emirId: number; birimId: number; iptalUstId: number | null }[]> =>
  db.sorgu(
    `WITH RECURSIVE a(id) AS (
       SELECT $1::int
       UNION
       SELECT k.id FROM a CROSS JOIN LATERAL (
         SELECT e.ust_emir_id AS id FROM uretim_emri e WHERE e.id = a.id AND e.ust_emir_id IS NOT NULL
         UNION ALL
         SELECT e.id FROM uretim_emri e WHERE e.ust_emir_id = a.id) k),
     b(id, birim, derinlik) AS (
       SELECT id, id, 0 FROM a
       UNION ALL
       SELECT b.id, e.birlestigi_emir_id, b.derinlik + 1 FROM b JOIN uretim_emri e ON e.id = b.birim WHERE e.birlestigi_emir_id IS NOT NULL AND b.derinlik < 20)
     SELECT DISTINCT ON (b.id) b.id AS "emirId", b.birim AS "birimId", CASE WHEN e.durum = 'iptal' THEN e.ust_emir_id END AS "iptalUstId"
       FROM b JOIN uretim_emri e ON e.id = b.id ORDER BY b.id, b.derinlik DESC`, [emirId]);

// 4746: verilen emirlerden bölünmüş olanların aileleri (üst, partiler, partinin partileri), tek sorguda; bölünmemiş emir gelmez.
// kollariyla (4822): kolu verilmemiş en üst emrin ailesi de gelir. ayrildigi* (4980): hatalı ayrılan kolun parçasının geldiği emir (kardeş kolda
// üst emir değildir) ve ayrıldığı adımın istasyonu; öteki kollarda null.
export interface BolunmeUyesi { id: number; ustId: number | null; ustKayit: boolean; iptal: boolean; acilma: string; ayrildigiEmirId: number | null; ayrildigiIstasyonId: number | null }
export const bolunmeAileleri = (db: Db, emirIdleri: readonly number[], kollariyla = false): Promise<BolunmeUyesi[]> =>
  emirIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
    `WITH RECURSIVE a(id) AS (
       SELECT e.id FROM uretim_emri e WHERE e.id = ANY($1::int[]) AND (e.ust_emir_id IS NOT NULL OR ($2 AND EXISTS (SELECT 1 FROM uretim_emri k WHERE k.ust_emir_id = e.id)))
       UNION
       SELECT k.id FROM a CROSS JOIN LATERAL (
         SELECT e.ust_emir_id AS id FROM uretim_emri e WHERE e.id = a.id AND e.ust_emir_id IS NOT NULL
         UNION ALL
         SELECT e.id FROM uretim_emri e WHERE e.ust_emir_id = a.id) k)
     SELECT e.id, e.ust_emir_id AS "ustId", e.ust_kayit AS "ustKayit", e.durum = 'iptal' AS iptal, e.acilma::text AS acilma, h.emir AS "ayrildigiEmirId", h.istasyon AS "ayrildigiIstasyonId"
       FROM a JOIN uretim_emri e ON e.id = a.id
       LEFT JOIN (
         SELECT DISTINCT ON (x.hedef_emir_id) x.hedef_emir_id AS kol, x.uretim_emri_id AS emir, i.istasyon_id AS istasyon
           FROM uretim_emirleri_hatali_kaydi x JOIN uretim_emirleri_is_emri i ON i.id = x.is_emri_id
          WHERE x.hedef_emir_id IN (SELECT a.id FROM a) AND x.uretim_emri_id <> x.hedef_emir_id AND x.iptal_zamani IS NULL ORDER BY x.hedef_emir_id, x.id) h ON h.kol = e.id
      ORDER BY e.id`, [[...new Set(emirIdleri)], kollariyla]);

// 4985: verilen emirlerden, kendisi ve bölünme ailesinin (üst, kollar, kolların kolları) tamamı bitmiş ya da iptal edilmiş olanlar; önce kapanan önde.
// Üst kayıt kendisi üretmez, durumuna bakılmaz.
export const kapananAileler = async (db: Db, emirIdleri: readonly number[]): Promise<number[]> => emirIdleri.length === 0 ? [] : (await db.sorgu<{ id: number }>(
  `WITH RECURSIVE a(emir, id) AS (
     SELECT e.id, e.id FROM uretim_emri e WHERE e.id = ANY($1::int[]) AND e.durum IN ('bitti', 'iptal')
     UNION
     SELECT a.emir, k.id FROM a CROSS JOIN LATERAL (
       SELECT e.ust_emir_id AS id FROM uretim_emri e WHERE e.id = a.id AND e.ust_emir_id IS NOT NULL
       UNION ALL
       SELECT e.id FROM uretim_emri e WHERE e.ust_emir_id = a.id) k)
   SELECT e.id FROM uretim_emri e
    WHERE e.id IN (SELECT a.emir FROM a JOIN uretim_emri x ON x.id = a.id GROUP BY a.emir HAVING bool_and(x.durum IN ('bitti', 'iptal') OR x.ust_kayit))
    ORDER BY COALESCE(e.bitis, e.iptal), e.id`, [[...new Set(emirIdleri)]])).map((x) => x.id);

// 4694: inceleme yazılırken satır paylaşımlı kilitlenir: karar (FOR UPDATE) inceleme bitene kadar bekler, önce gelen karar burada görünür.
export function hataliKaydiDurumuKilitle(db: Db, id: number): Promise<{ kararli: boolean; iptal: boolean } | null> {
  return db.tek('SELECT karar IS NOT NULL AS kararli, iptal_zamani IS NOT NULL AS iptal FROM uretim_emirleri_hatali_kaydi WHERE id = $1 FOR SHARE', [id]);
}

// 4694: kayıttan önceki 90 günün benzer hataları: aynı parçanın aynı operasyonu; aynı makine ve aynı neden. Kaydın kendisi ve iptaller yok.
// 4877: kısmi kararla ayrılan kayıtlar aynı hatadır: kaydın kendi parçaları sayılmaz, başkasınınki bir kez sayılır.
export interface BenzerHata { kayit: number; adet: number; sonZaman: string | null }
export async function hataliBenzerleriGetir(db: Db, id: number): Promise<{ parcaOperasyon: BenzerHata; makineNeden: BenzerHata }> {
  const r = (await db.tek<{ pKayit: number; pAdet: number; pSon: string | null; mKayit: number; mAdet: number; mSon: string | null }>(
    `WITH b AS (
       SELECT h.adet, h.zaman, h.bolunen_kayit_id IS NULL AS kok, (e.malzeme_no = ke.malzeme_no AND i.op_no = ki.op_no) IS TRUE AS parca,
              (h.makine_id = k.makine_id AND h.hurda_nedeni_id = k.hurda_nedeni_id) IS TRUE AS makine
         FROM uretim_emirleri_hatali_kaydi k JOIN uretim_emri ke ON ke.id = k.uretim_emri_id JOIN uretim_emirleri_is_emri ki ON ki.id = k.is_emri_id
         JOIN uretim_emirleri_hatali_kaydi h ON COALESCE(h.bolunen_kayit_id, h.id) <> COALESCE(k.bolunen_kayit_id, k.id) AND h.iptal_zamani IS NULL AND h.zaman <= k.zaman AND h.zaman > k.zaman - interval '90 days'
         JOIN uretim_emri e ON e.id = h.uretim_emri_id JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
        WHERE k.id = $1)
     SELECT count(*) FILTER (WHERE parca AND kok)::int AS "pKayit", COALESCE(sum(adet) FILTER (WHERE parca), 0)::int AS "pAdet", ${NULLU_ISO('max(zaman) FILTER (WHERE parca)')} AS "pSon",
            count(*) FILTER (WHERE makine AND kok)::int AS "mKayit", COALESCE(sum(adet) FILTER (WHERE makine), 0)::int AS "mAdet", ${NULLU_ISO('max(zaman) FILTER (WHERE makine)')} AS "mSon"
       FROM b`, [id],
  ))!;
  return { parcaOperasyon: { kayit: r.pKayit, adet: r.pAdet, sonZaman: r.pSon }, makineNeden: { kayit: r.mKayit, adet: r.mAdet, sonZaman: r.mSon } };
}

export function hataliKarariYaz(
  db: Db, id: number, k: { karar: HataliKarari; kisiId: number; an: string; not: string | null; ncrKimlik: string | null },
): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emirleri_hatali_kaydi
        SET karar = $2, karar_kisi_id = $3, karar_zamani = $4::timestamptz, karar_notu = $5, ncr_kimlik = $6,
            rework_is_emri_id = CASE WHEN $2 = 'rework' THEN rework_is_emri_id END, tekrar_is_emri_id = CASE WHEN $2 = 'rework' THEN tekrar_is_emri_id END
      WHERE id = $1 AND karar IS NULL AND iptal_zamani IS NULL`,
    [id, k.karar, k.kisiId, k.an, k.not, k.ncrKimlik],
  );
}

// Kararı bekleyen kalite adımı terminalden başlatılmaz (başlatma denetimi).
export async function acikKaliteAdimiMi(db: Db, isEmriId: number): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi WHERE kalite_is_emri_id = $1 AND karar IS NULL AND iptal_zamani IS NULL) AS var', [isEmriId],
  ))!.var;
}

// 4694: emirlerin kararı bekleyen kalite adımları (hatalı kaydı başına bir adım; adım kaydın hedef emrindedir).
export async function acikKaliteAdimlari(db: Db, emirIdleri: readonly number[]): Promise<Set<number>> {
  if (emirIdleri.length === 0) return new Set();
  const satirlar = await db.sorgu<{ id: number }>(
    'SELECT kalite_is_emri_id AS id FROM uretim_emirleri_hatali_kaydi WHERE hedef_emir_id = ANY($1::int[]) AND karar IS NULL AND iptal_zamani IS NULL', [emirIdleri],
  );
  return new Set(satirlar.map((x) => x.id));
}

export function reworkAdimiKaydi(db: Db, isEmriId: number): Promise<{ id: number; karar: 'rework' | 'hurda' | 'red' | null } | null> {
  return db.tek('SELECT id, karar FROM uretim_emirleri_hatali_kaydi WHERE rework_is_emri_id = $1 AND iptal_zamani IS NULL', [isEmriId]);
}

// 4637 D6: kişinin bu adımda yazdığı, iptal edilmemiş son hatalı kaydı (kararlı olsa da: kararlı son kayıt iptal edilemez, öncekine geçilmez).
export async function sonHataliKaydi(db: Db, isEmriId: number, kisiId: number): Promise<number | null> {
  return (await db.tek<{ id: number }>(
    `SELECT id FROM uretim_emirleri_hatali_kaydi WHERE is_emri_id = $1 AND kisi_id = $2 AND iptal_zamani IS NULL ORDER BY zaman DESC, id DESC LIMIT 1`,
    [isEmriId, kisiId],
  ))?.id ?? null;
}

// Kararsız ve iptalsiz satıra bir kez; tetik (karar_bir_kez) başka alanın değişmesini reddeder.
export async function hataliKaydiIptalYaz(db: Db, id: number, kisiId: number, an: string): Promise<boolean> {
  return (await db.tek(
    `UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = $3::timestamptz, iptal_kisi_id = $2
      WHERE id = $1 AND karar IS NULL AND iptal_zamani IS NULL RETURNING id`,
    [id, kisiId, an],
  )) !== null;
}

// Kolda iş izi: olay, sayım, üretim kaydı, katılım, kontrol listesi işareti ya da kolun kendi bölünmesi/birleşmesi. İz varsa kayıt
// kaliteden düzeltilir (iptal kolu geri katamaz).
export async function koldaIzVar(db: Db, kolId: number): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM uretim_olayi WHERE emir_id = $1)
         OR EXISTS (SELECT 1 FROM uretim_sayimi WHERE emir_id = $1)
         OR EXISTS (SELECT 1 FROM uretim_kaydi WHERE emir_id = $1)
         OR EXISTS (SELECT 1 FROM uretim_emirleri_katilim WHERE emir_id = $1)
         OR EXISTS (SELECT 1 FROM emir_adimi_olayi o JOIN emir_adimi a ON a.id = o.adim_id JOIN uretim_emirleri_is_emri i ON i.id = a.is_emri_id
                     WHERE i.uretim_emri_id = $1)
         OR EXISTS (SELECT 1 FROM uretim_emri k WHERE k.ust_emir_id = $1 OR k.birlestigi_emir_id = $1) AS var`,
    [kolId],
  ))!.var;
}

// ---------- Onaylı kapanış (1072 a) ----------

export interface KapanisSatiri {
  uretimEmriId: number;
  durum: 'acik' | 'tamam';
  eski: boolean;
  tur: number;
  kaliteKisiId: number | null;
  kaliteZamani: string | null;
  mudurKisiId: number | null;
  mudurZamani: string | null;
  surum: number;
}
const KAPANIS = `k.uretim_emri_id AS "uretimEmriId", k.durum, k.eski, k.tur, k.kalite_kisi_id AS "kaliteKisiId",
  ${NULLU_ISO('k.kalite_zamani')} AS "kaliteZamani", k.mudur_kisi_id AS "mudurKisiId", ${NULLU_ISO('k.mudur_zamani')} AS "mudurZamani", k.surum`;

export function kapanisBul(db: Db, id: number, kilit = false): Promise<KapanisSatiri | null> {
  return db.tek<KapanisSatiri>(`SELECT ${KAPANIS} FROM uretim_emirleri_kapanis k WHERE k.uretim_emri_id = $1${kilit ? ' FOR UPDATE' : ''}`, [id]);
}

// Emir bitince açılır; aynı emir ikinci kez bitmez, yine de var olan kayda dokunulmaz.
export function kapanisAc(db: Db, id: number): Promise<unknown> {
  return db.sorgu('INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1) ON CONFLICT (uretim_emri_id) DO NOTHING', [id]);
}

// Onay sütunları sabit eşlemeden gelir; tür SQL'e kullanıcıdan yazılmaz.
const ONAY_SUTUNU = { kalite: ['kalite_kisi_id', 'kalite_zamani'], mudur: ['mudur_kisi_id', 'mudur_zamani'] } as const;
export async function kapanisOnayYaz(db: Db, id: number, surum: number, tur: 'kalite' | 'mudur', kisiId: number): Promise<boolean> {
  const [kisi, zaman] = ONAY_SUTUNU[tur];
  return (await db.tek(
    `UPDATE uretim_emirleri_kapanis SET ${kisi} = $3, ${zaman} = now(), surum = surum + 1
      WHERE uretim_emri_id = $1 AND surum = $2 AND durum = 'acik' AND ${kisi} IS NULL RETURNING surum`, [id, surum, kisiId],
  )) !== null;
}

export async function kapanisTamamla(db: Db, id: number): Promise<boolean> {
  return (await db.tek(
    `UPDATE uretim_emirleri_kapanis SET durum = 'tamam', tamamlanma = now(), surum = surum + 1
      WHERE uretim_emri_id = $1 AND durum = 'acik' AND kalite_kisi_id IS NOT NULL AND mudur_kisi_id IS NOT NULL RETURNING surum`, [id],
  )) !== null;
}

// Ret verilmiş onayları düşürür; muafiyet ise yalnız sürümü artırır (istemcinin okuduğu kapanış eskir).
export async function kapanisOnaylariniDusur(db: Db, id: number, surum: number): Promise<boolean> {
  return (await db.tek(
    `UPDATE uretim_emirleri_kapanis SET kalite_kisi_id = NULL, kalite_zamani = NULL, mudur_kisi_id = NULL, mudur_zamani = NULL, surum = surum + 1
      WHERE uretim_emri_id = $1 AND surum = $2 AND durum = 'acik' RETURNING surum`, [id, surum],
  )) !== null;
}
export async function kapanisSurumuArtir(db: Db, id: number, surum: number): Promise<boolean> {
  return (await db.tek(
    `UPDATE uretim_emirleri_kapanis SET surum = surum + 1 WHERE uretim_emri_id = $1 AND surum = $2 AND durum = 'acik' RETURNING surum`, [id, surum],
  )) !== null;
}

// 1080 a: geri açma yeni tur başlatır; onaylar ve göç öncesi işareti düşer, iki onay yeniden gerekir.
export async function kapanisGeriAc(db: Db, id: number, surum: number): Promise<boolean> {
  return (await db.tek(
    `UPDATE uretim_emirleri_kapanis SET durum = 'acik', eski = false, tur = tur + 1, tamamlanma = NULL, kalite_kisi_id = NULL, kalite_zamani = NULL,
            mudur_kisi_id = NULL, mudur_zamani = NULL, surum = surum + 1
      WHERE uretim_emri_id = $1 AND surum = $2 AND durum = 'tamam' RETURNING surum`, [id, surum],
  )) !== null;
}

export interface KapanisMuafiyetSatiri { madde: string; kisiId: number; gerekce: string; zaman: string }
export function kapanisMuafiyetleri(db: Db, id: number, tur: number): Promise<KapanisMuafiyetSatiri[]> {
  return db.sorgu<KapanisMuafiyetSatiri>(
    `SELECT madde, kisi_id AS "kisiId", gerekce, ${ISO('zaman')} AS zaman FROM uretim_emirleri_kapanis_muafiyeti
      WHERE uretim_emri_id = $1 AND tur = $2 ORDER BY id`, [id, tur],
  );
}
export function emirlerinKapanisMuafiyetleri(db: Db, emirler: readonly { id: number; tur: number }[]): Promise<{ uretimEmriId: number; madde: string }[]> {
  return db.sorgu(
    `SELECT m.uretim_emri_id AS "uretimEmriId", m.madde FROM uretim_emirleri_kapanis_muafiyeti m
       JOIN unnest($1::int[], $2::int[]) AS e(id, tur) ON e.id = m.uretim_emri_id AND e.tur = m.tur`, [emirler.map((e) => e.id), emirler.map((e) => e.tur)],
  );
}
export function kapanisMuafiyetiEkle(db: Db, m: { id: number; tur: number; madde: string; kisiId: number; gerekce: string }): Promise<unknown> {
  return db.sorgu(
    'INSERT INTO uretim_emirleri_kapanis_muafiyeti (uretim_emri_id, tur, madde, kisi_id, gerekce) VALUES ($1, $2, $3, $4, $5)',
    [m.id, m.tur, m.madde, m.kisiId, m.gerekce],
  );
}

export interface KapanisDefterSatiri { olay: string; kisiId: number; zaman: string; gerekce: string | null; madde: string | null }
export function kapanisDefteri(db: Db, id: number): Promise<KapanisDefterSatiri[]> {
  return db.sorgu<KapanisDefterSatiri>(
    `SELECT olay, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman, gerekce, madde FROM uretim_emirleri_kapanis_defteri
      WHERE uretim_emri_id = $1 ORDER BY id`, [id],
  );
}
export function kapanisDefterineYaz(db: Db, d: { id: number; olay: string; kisiId: number; gerekce: string | null; madde: string | null }): Promise<unknown> {
  return db.sorgu(
    'INSERT INTO uretim_emirleri_kapanis_defteri (uretim_emri_id, olay, kisi_id, gerekce, madde) VALUES ($1, $2, $3, $4, $5)',
    [d.id, d.olay, d.kisiId, d.gerekce, d.madde],
  );
}

// 4695: adımı yeniden açılan emrin kapanışı emir yeniden bitene kadar listede durmaz.
// Liste: açık kapanışlar en eski biten önce (aşama maddelerle servis'te hesaplanır, bu yüzden açıklar sayfalanmadan gelir);
// tamamlananlar sayfalı, son tamamlanan önce.
export interface KapanisEmirSatiri extends KapanisSatiri {
  emirNo: string; parcaNo: string; parcaAd: string; adet: number; saglamAdet: number; bitis: string; emirTuru: EmirTuru; emirBitti: boolean; emriyleKapanir: boolean;
}
// Emrin adedi ya da sağlamı ile hatalı parça kollarınınki.
const TOPLAM = (e: string, alan: 'adet' | 'saglam_adet', sayilan: string) => `(COALESCE(${e}.${alan}, 0) + (WITH RECURSIVE t(id, n) AS (
    SELECT k.id, CASE WHEN ${sayilan} THEN COALESCE(k.${alan}, 0) ELSE 0 END FROM uretim_emri k WHERE k.ust_emir_id = ${e}.id AND ${HATALI_KOLU('k')}
    UNION
    SELECT k.id, CASE WHEN ${sayilan} THEN COALESCE(k.${alan}, 0) ELSE 0 END FROM t JOIN uretim_emri k ON k.ust_emir_id = t.id WHERE ${HATALI_KOLU('k')}
  ) SELECT COALESCE(sum(n), 0) FROM t))::int`;
const TOPLAM_SAGLAM = (e: string) => TOPLAM(e, 'saglam_adet', "k.durum = 'bitti'");
// Hatalı parça kolunun bağlı olduğu ana emir: hatalı kollar boyunca yukarı. Üstü iptal ya da üst kayıtsa kol kendi başınadır
// (üstüne katılmış kolun içindeki kol katıldığı emre bağlıdır). Kol olmayan emir kendisidir.
const HATALI_ZINCIRI = (id: string) => `WITH RECURSIVE a(id, n) AS (
       SELECT ${id}, 0
       UNION ALL
       SELECT u.id, a.n + 1 FROM a JOIN uretim_emri k ON k.id = a.id JOIN uretim_emri u ON u.id = k.ust_emir_id
        WHERE (u.durum <> 'iptal' OR u.birlestigi_emir_id IS NOT NULL) AND NOT u.ust_kayit AND ${HATALI_KOLU('k')})`;
const ANA_EMIR = (id: string) => `(${HATALI_ZINCIRI(id)}
     SELECT a.id FROM a JOIN uretim_emri ae ON ae.id = a.id WHERE a.n = 0 OR ae.durum <> 'iptal' ORDER BY a.n DESC LIMIT 1)`;
// Hatalı parça kolunun kapanışı ana emriyle verilir ve listede durmaz. Ana emrin kapanışı kol bitmeden onaylandıysa kol kendi başınadır.
const EMRIYLE_KAPANIR = `EXISTS (SELECT 1 FROM (SELECT ${ANA_EMIR('e.id')} AS id) ana LEFT JOIN uretim_emirleri_kapanis ak ON ak.uretim_emri_id = ana.id
  WHERE ana.id <> e.id AND (ak.durum IS DISTINCT FROM 'tamam' OR ak.tamamlanma = k.tamamlanma))`;
const KAPANIS_EMIR = `${KAPANIS}, e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd", ${TOPLAM('e', 'adet', "k.durum <> 'iptal'")} AS adet,
  ${TOPLAM_SAGLAM('e')} AS "saglamAdet", ${ISO('COALESCE(e.bitis, k.acilis)')} AS bitis, e.emir_turu AS "emirTuru", e.durum = 'bitti' AS "emirBitti", ${EMRIYLE_KAPANIR} AS "emriyleKapanir"
  FROM uretim_emirleri_kapanis k JOIN uretim_emri e ON e.id = k.uretim_emri_id`;
// Emrin ve kapanışı onunla verilen hatalı kollarının toplamı.
export function kapanisToplami(db: Db, id: number): Promise<{ adet: number; saglamAdet: number } | null> {
  return db.tek(`SELECT ${TOPLAM('e', 'adet', "k.durum <> 'iptal'")} AS adet, ${TOPLAM_SAGLAM('e')} AS "saglamAdet" FROM uretim_emri e WHERE e.id = $1`, [id]);
}
export function kapanisEmriBul(db: Db, id: number): Promise<KapanisEmirSatiri | null> {
  return db.tek<KapanisEmirSatiri>(`SELECT ${KAPANIS_EMIR} WHERE k.uretim_emri_id = $1`, [id]);
}
// Açık kapanışın aşaması SQL'de bilinmez; servis onu bellekte dizer.
type KapanisSiralamasi = Exclude<NonNullable<KapanislarSorgusu['sirala']>, 'asama'>;
const KAPANIS_SUTUNLARI: SiralamaTanimi<KapanisSiralamasi>['sutunlar'] = {
  emir: { sql: 'e.emir_no', tur: 'metin' }, parca: { sql: 'e.parca_ad', tur: 'metin' }, adet: { sql: 'COALESCE(e.saglam_adet, 0)', tur: 'sayi' },
  bekleme: { sql: "CASE WHEN k.durum = 'acik' THEN now() - COALESCE(e.bitis, k.acilis) END", tur: 'sayi', bosOlabilir: true },
};
const ACIK_KAPANIS_SIRALAMASI: SiralamaTanimi<KapanisSiralamasi> = { sutunlar: KAPANIS_SUTUNLARI, ikincil: 'e.id', varsayilan: { sutun: 'e.bitis', yon: 'artan' } };
const TAMAM_KAPANIS_SIRALAMASI: SiralamaTanimi<KapanisSiralamasi | 'asama'> = {
  // Tamamlananda aşama sütunu sonucu yazar: tamamlandı, sağlamsız.
  sutunlar: { ...KAPANIS_SUTUNLARI, asama: { sql: 'CASE WHEN COALESCE(e.saglam_adet, 0) = 0 THEN 1 ELSE 0 END', tur: 'sayi' } },
  ikincil: 'e.id', varsayilan: { sutun: 'k.tamamlanma', yon: 'azalan' },
};
export function acikKapanislar(db: Db, ara: string | null, sira: SiralamaIstegi<KapanisSiralamasi> = {}): Promise<KapanisEmirSatiri[]> {
  return db.sorgu<KapanisEmirSatiri>(`SELECT ${KAPANIS_EMIR} WHERE k.durum = 'acik' AND e.durum = 'bitti' AND ${KAPALI} AND NOT ${EMRIYLE_KAPANIR} AND ${ARAMA('1')} ORDER BY ${siralamaSql(ACIK_KAPANIS_SIRALAMASI, sira)}`, [ara]);
}
// Son adımı bitmiş, kapanışı onaylanmamış emirler: onaya hazır olmayan (parça bekleyen) ve kapanışı ana emriyle verilen kol da sayısı
// düzeltilebilsin diye buradadır.
export const kapanisiAcikEmirler = async (db: Db): Promise<number[]> => (await db.sorgu<{ id: number }>(
  "SELECT k.uretim_emri_id AS id FROM uretim_emirleri_kapanis k JOIN uretim_emri e ON e.id = k.uretim_emri_id WHERE k.durum = 'acik' AND e.durum = 'bitti' ORDER BY e.bitis, e.id")).map((x) => x.id);
export async function tamamKapanisSay(db: Db, ara: string | null): Promise<number> {
  return (await db.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM uretim_emirleri_kapanis k JOIN uretim_emri e ON e.id = k.uretim_emri_id WHERE k.durum = 'tamam' AND NOT ${EMRIYLE_KAPANIR} AND ${ARAMA('1')}`, [ara],
  ))?.n ?? 0;
}
export function tamamKapanislar(db: Db, ara: string | null, sira: SiralamaIstegi<KapanisSiralamasi | 'asama'>, d: Dilim): Promise<KapanisEmirSatiri[]> {
  return db.sorgu<KapanisEmirSatiri>(
    `SELECT ${KAPANIS_EMIR} WHERE k.durum = 'tamam' AND NOT ${EMRIYLE_KAPANIR} AND ${ARAMA('1')} ORDER BY ${siralamaSql(TAMAM_KAPANIS_SIRALAMASI, sira)} LIMIT $2 OFFSET $3`, [ara, d.sinir, d.atla],
  );
}

// Parti kolları (hatalı parça, bölme) bitmeden ana emrin parçası üretimdedir; kolun içindeki kol da öyle.
export function acikKolSayilari(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; sayi: number }[]> {
  return db.sorgu(
    `WITH RECURSIVE a(emir, id, durum) AS (
       SELECT ust_emir_id, id, durum FROM uretim_emri WHERE ust_emir_id = ANY($1::int[])
       UNION
       SELECT a.emir, k.id, k.durum FROM a JOIN uretim_emri k ON k.ust_emir_id = a.id)
     SELECT emir AS "emirId", count(*)::int AS sayi FROM a WHERE durum NOT IN ('bitti', 'iptal') GROUP BY emir`, [[...emirIdleri]],
  );
}
// 5439: emrin sonucu belli olmamış hatalı parçaları; bekleyeni olmayan emir dönmez. Sağlam, emrin ve bitmiş hatalı kollarınındır.
export function bekleyenHatalilar(db: Db, emirIdleri: readonly number[]): Promise<(BekleyenHatali & { emirId: number })[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT x.emir AS "emirId", ${TOPLAM_SAGLAM('e')} AS bitti,
            COALESCE(sum(k.adet) FILTER (WHERE kb.karar), 0)::int AS karar, COALESCE(sum(k.adet) FILTER (WHERE NOT kb.karar), 0)::int AS islenen
       FROM (${ACIK_HATALI_KOLLAR}) x JOIN uretim_emri e ON e.id = x.emir JOIN uretim_emri k ON k.id = x.kol
       CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE h.hedef_emir_id = k.id AND h.karar IS NULL AND h.iptal_zamani IS NULL) AS karar) kb
      WHERE x.emir = ANY($1::int[]) GROUP BY e.id, x.emir`, [[...emirIdleri]],
  );
}
// Hatalı parça kolunun bitirdiği operasyon: emrin hangi numaralı kollarında sayıldı.
export const operasyonuSayanKollar = async (db: Db, emirId: number, opNo: number): Promise<string[]> => (await db.sorgu<{ no: string }>(
  `WITH RECURSIVE a(id) AS (
     SELECT k.id FROM uretim_emri k WHERE k.ust_emir_id = $1 AND ${HATALI_KOLU('k')}
     UNION
     SELECT k.id FROM a JOIN uretim_emri k ON k.ust_emir_id = a.id WHERE ${HATALI_KOLU('k')})
   SELECT k.emir_no AS no FROM a JOIN uretim_emri k ON k.id = a.id
    WHERE EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = k.id AND i.op_no = $2 AND i.tur = 'rota' AND i.durum = 'tamam' AND i.saglam_adet > 0)
    ORDER BY k.id`, [emirId, opNo])).map((x) => x.no);
// Emirden ayrılıp rotanın kalanını kendisi yapan hatalı kollardan, bu operasyonu bitirmemiş olanların numaraları.
export const operasyonuBekleyenKollar = async (db: Db, emirId: number, opNo: number): Promise<string[]> => (await db.sorgu<{ no: string }>(
  `SELECT kolu.emir_no AS no FROM (${ACIK_HATALI_KOLLAR}) x JOIN uretim_emri kolu ON kolu.id = x.kol
    WHERE x.emir = $1 AND ${KATILDIGI_YERDE_IS_YOK('kolu.id')} AND EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = kolu.id AND i.op_no = $2 AND i.durum <> 'tamam')
    ORDER BY kolu.id`, [emirId, opNo])).map((x) => x.no);
// Emrin sonuçlanmasını bekleyen üst emirler (ACIK_HATALI_KOLLAR ile aynı kural), en üstten aşağı: aradaki kollardan biri hatalı parçanındır.
export const bekleyenUstler = async (db: Db, id: number): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `WITH RECURSIVE a(id, hatali, n) AS (
     SELECT k.ust_emir_id, ${HATALI_KOLU('k')}, 1 FROM uretim_emri k WHERE k.id = $1 AND k.ust_emir_id IS NOT NULL
     UNION ALL
     SELECT u.ust_emir_id, a.hatali OR ${HATALI_KOLU('u')}, a.n + 1 FROM a JOIN uretim_emri u ON u.id = a.id WHERE u.ust_emir_id IS NOT NULL
   ) SELECT id FROM a WHERE hatali ORDER BY n DESC`, [id])).map((x) => x.id);
export async function hataliKolunEmri(db: Db, id: number): Promise<number> {
  return (await db.tek<{ id: number }>(`SELECT ${ANA_EMIR('$1::int')} AS id`, [id]))?.id ?? id;
}
// Emriyle kapanan bitmiş kollar: kapanış onaylanınca ve geri açılınca emrinki ile birlikte yazılır.
export async function hataliKollariTamamla(db: Db, id: number): Promise<void> {
  const kollar = (await kapanistakiHataliKollar(db, [id])).map((k) => k.id);
  if (kollar.length > 0) await db.sorgu(
    `UPDATE uretim_emirleri_kapanis x SET durum = 'tamam', tamamlanma = a.tamamlanma, kalite_kisi_id = a.kalite_kisi_id, kalite_zamani = a.kalite_zamani,
            mudur_kisi_id = a.mudur_kisi_id, mudur_zamani = a.mudur_zamani, surum = x.surum + 1
       FROM uretim_emirleri_kapanis a WHERE a.uretim_emri_id = $1 AND x.uretim_emri_id = ANY($2::int[]) AND x.durum = 'acik'`, [id, kollar]);
}
// Onay anı emrinkiyle aynı olan kollar: emir geri açılmadan önce okunur.
export const emriyleKapananKollar = (db: Db, id: number): Promise<{ id: number; surum: number }[]> => db.sorgu(
  `SELECT x.uretim_emri_id AS id, x.surum FROM uretim_emirleri_kapanis x JOIN uretim_emirleri_kapanis a ON a.uretim_emri_id = $1 AND a.tamamlanma = x.tamamlanma
    WHERE x.uretim_emri_id <> $1 AND x.durum = 'tamam' AND ${ANA_EMIR('x.uretim_emri_id')} = $1 ORDER BY x.uretim_emri_id`, [id]);
// Emrin kapanışında aranan bitmiş hatalı parça kolları; kendi kapanışı onaylanmış kol aranmaz.
export function kapanistakiHataliKollar(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; id: number; emirNo: string; saglamAdet: number; emirTuru: EmirTuru; tur: number }[]> {
  return db.sorgu(
    `WITH RECURSIVE a(emir, id) AS (
       SELECT k.ust_emir_id, k.id FROM uretim_emri k WHERE k.ust_emir_id = ANY($1::int[]) AND ${HATALI_KOLU('k')}
       UNION
       SELECT a.emir, k.id FROM a JOIN uretim_emri k ON k.ust_emir_id = a.id WHERE ${HATALI_KOLU('k')})
     SELECT a.emir AS "emirId", k.id, k.emir_no AS "emirNo", COALESCE(k.saglam_adet, 0) AS "saglamAdet", k.emir_turu AS "emirTuru", COALESCE(x.tur, 1) AS tur
       FROM a JOIN uretim_emri k ON k.id = a.id LEFT JOIN uretim_emirleri_kapanis x ON x.uretim_emri_id = k.id
      WHERE k.durum = 'bitti' AND x.durum IS DISTINCT FROM 'tamam' ORDER BY k.id`, [[...emirIdleri]],
  );
}

// 1079 a: duran emir sağlamsız biter; başlama ilk iş emrinin başlamasıdır. Yalnız planlı (adımı çalışmayan) emir; sürümü çağıran
// kilitli satırda denetler (bekleyen adımların silinmesi sürümü artırabilir).
export async function saglamsizBitir(db: Db, id: number): Promise<boolean> {
  return (await db.tek(
    `UPDATE uretim_emri SET durum = 'bitti', istasyon_id = NULL, saglam_adet = 0, bitis = now(), surum = surum + 1,
            baslama = (SELECT min(baslama) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)
      WHERE id = $1 AND durum = 'planli' RETURNING id`, [id],
  )) !== null;
}

export interface KapanisDurumSatiri { uretimEmriId: number; durum: 'acik' | 'tamam'; saglamAdet: number }
export function kapanisDurumlari(db: Db, idler: readonly number[]): Promise<KapanisDurumSatiri[]> {
  return db.sorgu<KapanisDurumSatiri>(
    `SELECT k.uretim_emri_id AS "uretimEmriId", k.durum, ${TOPLAM_SAGLAM('e')} AS "saglamAdet"
       FROM uretim_emirleri_kapanis k JOIN uretim_emri e ON e.id = k.uretim_emri_id WHERE k.uretim_emri_id = ANY($1::int[])`, [idler],
  );
}

// Emir başına hatalı kayıt sayısı (hataliKayitlariGetir'in emir süzgeciyle aynı: kendi emri ya da hedef emri) ve kendi emrinin kayıtlarının
// adım başına adet toplamı; çok emirli listede emir başına sorgu atılmasın diye.
export function kararsizHataliSayilari(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; sayi: number }[]> {
  return db.sorgu(
    `SELECT x.emir_id AS "emirId", count(*)::int AS sayi
       FROM ${HATALI_KAYNAK} JOIN unnest($1::int[]) AS x(emir_id) ON h.uretim_emri_id = x.emir_id OR h.hedef_emir_id = x.emir_id
      WHERE h.iptal_zamani IS NULL AND h.karar IS NULL GROUP BY 1`,
    [[...emirIdleri]],
  );
}
export function hataliKayitSayilari(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; sayi: number }[]> {
  return db.sorgu(
    `SELECT x.emir_id AS "emirId", count(*)::int AS sayi
       FROM ${HATALI_KAYNAK} JOIN unnest($1::int[]) AS x(emir_id) ON h.uretim_emri_id = x.emir_id OR h.hedef_emir_id = x.emir_id
      WHERE h.iptal_zamani IS NULL GROUP BY 1`,
    [[...emirIdleri]],
  );
}

export function hataliAdimAdetleri(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; isEmriId: number; adet: number }[]> {
  return db.sorgu(
    `SELECT h.uretim_emri_id AS "emirId", h.is_emri_id AS "isEmriId", sum(h.adet)::int AS adet
       FROM ${HATALI_KAYNAK} WHERE h.uretim_emri_id = ANY($1::int[]) AND h.iptal_zamani IS NULL GROUP BY 1, 2`,
    [[...emirIdleri]],
  );
}

// Kola ayrılmadan emrin kendisinde kalan (adımın bütünü hatalı) kayıtların adedi, adım başına.
export function emirdeKalanHataliAdetleri(db: Db, emirIdleri: readonly number[]): Promise<{ isEmriId: number; adet: number }[]> {
  return db.sorgu(
    `SELECT h.is_emri_id AS "isEmriId", sum(h.adet)::int AS adet
       FROM ${HATALI_KAYNAK} WHERE h.uretim_emri_id = ANY($1::int[]) AND h.hedef_emir_id = h.uretim_emri_id AND h.iptal_zamani IS NULL GROUP BY 1`,
    [[...emirIdleri]],
  );
}

// 4081: listenin termin ve kapanış anı (tamamlanmış kapanış), emir başına tek sorguda.
export function listeTarihleri(db: Db, emirIdleri: readonly number[]): Promise<{ id: number; termin: string | null; kapanis: string | null }[]> {
  return db.sorgu(
    `SELECT e.id, CASE WHEN e.teslim IS NULL THEN NULL ELSE ${TARIH('e.teslim')} END AS termin,
            ${NULLU_ISO("CASE WHEN k.durum = 'tamam' THEN k.tamamlanma END")} AS kapanis
       FROM uretim_emri e LEFT JOIN uretim_emirleri_kapanis k ON k.uretim_emri_id = e.id
      WHERE e.id = ANY($1::int[])`,
    [[...emirIdleri]],
  );
}
// Hatalı parça kollarının bitirdiği rota adımlarının sağlamı, üstteki emrin operasyonuna göre; kolun içinde yeniden ayrılan parça da sayılır.
export function hataliKollarinSaglami(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; opNo: number; adet: number }[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH RECURSIVE asagi(kok, emir) AS (
       SELECT x, x FROM unnest($1::int[]) x
       UNION ALL
       SELECT a.kok, k.id FROM asagi a JOIN uretim_emri k ON k.ust_emir_id = a.emir WHERE ${HATALI_KOLU('k')}
     )
     SELECT a.kok AS "emirId", i.op_no AS "opNo", sum(i.saglam_adet)::int AS adet FROM asagi a JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = a.emir
      WHERE a.emir <> a.kok AND i.tur = 'rota' AND i.durum = 'tamam' AND i.saglam_adet > 0 GROUP BY 1, 2`, [[...new Set(emirIdleri)]]);
}
